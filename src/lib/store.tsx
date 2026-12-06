import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { CHARACTER_COLORS, NARRATOR_LABELS } from '../../shared/parser.js';
import { emptyGameplay } from '../../shared/gameplay.js';
import type { Character, LineType, Scene, Script, ScriptLine } from '../types';
import {
  ApiError,
  fetchScript,
  saveScript as apiSave,
} from './api';
import { useWorkspace } from './workspace';
import { mergeIntoScript, type MergePlanItem } from './merge';
import { newBeat, newScene, uid } from './utils';

type SaveResult = { ok: boolean; error?: string; conflict?: boolean };
export type ImportMode = 'replace' | 'append';

export type { MergePlanItem } from './merge';

/** 撤销栈上限。快照共享未改动部分，单条成本很低 */
const HISTORY_LIMIT = 80;
/** 同一定位在此时长内的连续输入合并成一步撤销 */
const MERGE_MS = 700;
/** 停止输入多久后把草稿写入 localStorage */
const DRAFT_DELAY = 900;
const DRAFT_PREFIX = 'scenario:draft:';

export interface DraftSnapshot {
  scriptId: string;
  savedAt: string;
  /** 草稿基于哪个磁盘版本，用于提示是否需要处理冲突 */
  baseUpdatedAt: string;
  script: Script;
}

function sameScript(a: Script | null, b: Script | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function readDraft(scriptId: string): DraftSnapshot | null {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + scriptId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftSnapshot;
    if (!parsed || typeof parsed !== 'object' || !parsed.script || !parsed.script.scenes) {
      return null;
    }
    return { ...parsed, scriptId };
  } catch {
    return null;
  }
}

function writeDraft(snapshot: DraftSnapshot): boolean {
  try {
    localStorage.setItem(DRAFT_PREFIX + snapshot.scriptId, JSON.stringify(snapshot));
    return true;
  } catch {
    // 隐私模式 / 配额用尽：草稿不可用，但仍不能影响正常编辑
    return false;
  }
}

function dropDraft(scriptId: string): void {
  try {
    localStorage.removeItem(DRAFT_PREFIX + scriptId);
  } catch {
    /* ignore */
  }
}

interface Actions {
  patchMeta: (patch: Partial<Script['meta']>) => void;
  patchScene: (sceneId: string, patch: Partial<Scene>) => void;
  patchBeat: (sceneId: string, beatId: string, patch: Partial<Omit<Scene['beats'][number], 'lines'>>) => void;
  patchLine: (sceneId: string, beatId: string, lineId: string, patch: Partial<ScriptLine>) => void;
  patchCharacter: (id: string, patch: Partial<Character>) => void;
  addCharacter: () => string;
  removeCharacter: (id: string) => void;
  /** 整表替换角色（导入合并用），一次 mutation 一步撤销 */
  replaceCharacters: (characters: Character[]) => void;
  addScene: () => string;
  /** 插入一批已解析好的场景（新增场次对话框 / MCP 共用思路），自动补齐出场角色 */
  insertScenes: (scenes: Scene[], afterSceneId?: string) => void;
  removeScene: (id: string) => void;
  moveScene: (id: string, dir: -1 | 1) => void;
  addBeat: (sceneId: string, afterBeatId?: string) => string;
  /** 在某个分支组末尾追加一个分支分镜 */
  addBranchBeat: (sceneId: string, groupId: string) => string;
  removeBeat: (sceneId: string, beatId: string) => void;
  moveBeat: (sceneId: string, beatId: string, dir: -1 | 1) => void;
  addLine: (sceneId: string, beatId: string, type: LineType, afterLineId?: string) => string;
  removeLine: (sceneId: string, beatId: string, lineId: string) => void;
  moveLine: (sceneId: string, beatId: string, lineId: string, dir: -1 | 1) => void;
  importScript: (incoming: Script, mode: ImportMode) => void;
  mergeScript: (incoming: Script, plan: MergePlanItem[]) => void;
  /** 批量设置/清除某角色在若干场次里的本场身份（一次 mutation，一步撤销） */
  setCastRole: (sceneIds: string[], name: string, role: string | null) => void;
  /** 整场文本编辑：用解析结果替换某场，保留场景 id，并补齐新出现的角色 */
  replaceScene: (next: Scene) => void;
  ensureCharacter: (name: string, sceneId?: string) => void;
}

interface StoreValue {
  scriptId: string | null;
  script: Script | null;
  dirty: boolean;
  saving: boolean;
  phase: 'loading' | 'ready' | 'error';
  error: string;
  /** 防剧透：开启后，台词优先显示「显示为」里的场景称呼 */
  spoilerGuard: boolean;
  toggleSpoilerGuard: () => void;
  /** 保存时检测到磁盘版本更新 */
  conflict: boolean;
  clearConflict: () => void;
  /** 本次会话内的撤销 / 重做 */
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** 刷新 / 崩溃后残留的本地草稿 */
  draft: DraftSnapshot | null;
  /** 草稿写入成功的时间 */
  draftSavedAt: string | null;
  restoreDraft: () => void;
  dismissDraft: () => void;
  actions: Actions;
  save: (options?: { force?: boolean }) => Promise<SaveResult>;
  discard: () => void;
  reload: () => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

function moveInArray<T>(items: T[], index: number, dir: -1 | 1): T[] {
  const target = index + dir;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const next = items.slice();
  const tmp = next[index];
  next[index] = next[target];
  next[target] = tmp;
  return next;
}

function reidScene(scene: Scene): Scene {
  return {
    ...scene,
    id: uid('s'),
    beats: scene.beats.map((beat) => ({
      ...beat,
      id: uid('b'),
      lines: beat.lines.map((line) => ({ ...line, id: uid('l') })),
    })),
  };
}

/** 保存前兜底：把只出现在正文里、还没建档的说话人补成角色，并补进本场出场表 */
function withAllSpeakers(script: Script): Script {
  const labels = new Set<string>(NARRATOR_LABELS as string[]);
  const missing: string[] = [];

  const scenes = script.scenes.map((scene) => {
    const used: string[] = [];
    for (const beat of scene.beats) {
      for (const line of beat.lines) {
        const name = (line.speaker || '').trim();
        if (!name || labels.has(name)) continue;
        if (!used.includes(name)) used.push(name);
        if (!script.characters.some((character) => character.name === name) && !missing.includes(name)) {
          missing.push(name);
        }
      }
    }
    const extra = used.filter((name) => !scene.cast.includes(name));
    return extra.length ? { ...scene, cast: [...scene.cast, ...extra] } : scene;
  });

  const scenesChanged = scenes.some((scene, index) => scene !== script.scenes[index]);
  if (missing.length === 0 && !scenesChanged) return script;

  const characters = [...script.characters];
  for (const name of missing) {
    characters.push({
      id: uid('c'),
      name,
      color: CHARACTER_COLORS[characters.length % CHARACTER_COLORS.length],
      desc: '',
      identities: [],
    });
  }
  return { ...script, characters, scenes };
}

export function StoreProvider({
  scriptId,
  children,
}: {
  scriptId: string | null;
  children: ReactNode;
}) {
  const { refresh: refreshTree } = useWorkspace();
  const [script, setScript] = useState<Script | null>(null);
  const [baseline, setBaseline] = useState<Script | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>(
    scriptId ? 'loading' : 'ready',
  );
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [draft, setDraft] = useState<DraftSnapshot | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  /** 用来让 canUndo / canRedo 在每次入栈后重新计算 */
  const [historyTick, setHistoryTick] = useState(0);

  const scriptRef = useRef<Script | null>(null);
  const baselineRef = useRef<Script | null>(null);
  const historyRef = useRef<{ past: Script[]; future: Script[]; key: string; at: number }>({
    past: [],
    future: [],
    key: '',
    at: 0,
  });
  const latestRef = useRef({
    scriptId,
    script,
    baseline,
    dirty,
  });
  latestRef.current = { scriptId, script, baseline, dirty };

  const syncScript = useCallback((next: Script | null) => {
    scriptRef.current = next;
    setScript(next);
  }, []);

  const syncBaseline = useCallback((next: Script | null) => {
    baselineRef.current = next;
    setBaseline(next);
  }, []);

  const resetHistory = useCallback(() => {
    historyRef.current = { past: [], future: [], key: '', at: 0 };
    setHistoryTick((tick) => tick + 1);
  }, []);
  const [spoilerGuard, setSpoilerGuard] = useState<boolean>(() => {
    try {
      return localStorage.getItem('scenario:spoiler-guard') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('scenario:spoiler-guard', spoilerGuard ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [spoilerGuard]);

  const toggleSpoilerGuard = useCallback(() => setSpoilerGuard((value) => !value), []);

  const load = useCallback(async () => {
    if (!scriptId) {
      syncScript(null);
      syncBaseline(null);
      setDirty(false);
      setError('');
      setConflict(false);
      setDraft(null);
      setDraftSavedAt(null);
      resetHistory();
      setPhase('ready');
      return;
    }
    setPhase('loading');
    setError('');
    setConflict(false);
    try {
      const data = await fetchScript(scriptId);
      syncScript(data);
      syncBaseline(data);
      setDirty(false);
      resetHistory();
      setDraftSavedAt(null);
      setPhase('ready');

      // 有本地草稿就先别丢：内容与磁盘一致时直接清掉，否则交给界面提示
      const snapshot = readDraft(scriptId);
      if (snapshot && !sameScript(snapshot.script, data)) {
        setDraft(snapshot);
      } else {
        if (snapshot) dropDraft(scriptId);
        setDraft(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取剧本');
      setPhase('error');
    }
  }, [scriptId, syncScript, syncBaseline, resetHistory]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  // 停止输入一会儿后把草稿落到 localStorage（刷新 / 崩溃后还能捞回来）
  useEffect(() => {
    if (!scriptId || !script || !dirty) return;
    const timer = window.setTimeout(() => {
      const snapshot: DraftSnapshot = {
        scriptId,
        savedAt: new Date().toISOString(),
        baseUpdatedAt: baselineRef.current?.meta.updatedAt || script.meta.updatedAt,
        script,
      };
      if (writeDraft(snapshot)) setDraftSavedAt(snapshot.savedAt);
    }, DRAFT_DELAY);
    return () => window.clearTimeout(timer);
  }, [script, scriptId, dirty]);

  // 关标签 / 切剧本时同步补一次，别让最后 900ms 的输入丢掉
  useEffect(() => {
    const flush = () => {
      const latest = latestRef.current;
      if (!latest.scriptId || !latest.script || !latest.dirty) return;
      writeDraft({
        scriptId: latest.scriptId,
        savedAt: new Date().toISOString(),
        baseUpdatedAt: latest.baseline?.meta.updatedAt || latest.script.meta.updatedAt,
        script: latest.script,
      });
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // 撤销回存档状态后（或本来就没有改动），残留草稿应清掉；待恢复的草稿除外
  useEffect(() => {
    // 必须等 load 完成：它在同一个批次里把待恢复草稿放进 state
    if (phase !== 'ready' || !scriptId || dirty || draft) return;
    dropDraft(scriptId);
    setDraftSavedAt(null);
  }, [phase, scriptId, dirty, draft]);

  /**
   * 所有编辑都从这里过：先取当前快照入历史栈，再写新值。
   * mergeKey 相同的连续编辑在 MERGE_MS 内合并成一步撤销（打字不会一字一步）。
   */
  const mutate = useCallback((producer: (prev: Script) => Script, mergeKey?: string) => {
    const prev = scriptRef.current;
    if (!prev) return;
    const next = producer(prev);
    if (!next || next === prev) return;

    const history = historyRef.current;
    const now = Date.now();
    const continuing =
      Boolean(mergeKey) && history.key === mergeKey && now - history.at < MERGE_MS;
    if (!continuing) {
      history.past.push(prev);
      if (history.past.length > HISTORY_LIMIT) history.past.shift();
    }
    history.future.length = 0;
    history.key = mergeKey || '';
    history.at = now;

    scriptRef.current = next;
    setScript(next);
    setDirty(true);
    setDraft(null);
    setHistoryTick((tick) => tick + 1);
  }, []);

  // historyTick 只用于在入栈 / 出栈后触发重新渲染，长度仍以 ref 为准
  const canUndo = historyTick >= 0 && historyRef.current.past.length > 0;
  const canRedo = historyTick >= 0 && historyRef.current.future.length > 0;

  const undo = useCallback(() => {
    const history = historyRef.current;
    const current = scriptRef.current;
    const previous = history.past.pop();
    if (!current || !previous) return;
    history.future.push(current);
    history.key = '';
    history.at = 0;
    scriptRef.current = previous;
    setScript(previous);
    setDirty(!sameScript(previous, baselineRef.current));
    setHistoryTick((tick) => tick + 1);
  }, []);

  const redo = useCallback(() => {
    const history = historyRef.current;
    const current = scriptRef.current;
    const next = history.future.pop();
    if (!current || !next) return;
    history.past.push(current);
    if (history.past.length > HISTORY_LIMIT) history.past.shift();
    history.key = '';
    history.at = 0;
    scriptRef.current = next;
    setScript(next);
    setDirty(!sameScript(next, baselineRef.current));
    setHistoryTick((tick) => tick + 1);
  }, []);

  const patchMeta = useCallback<Actions['patchMeta']>(
    (patch) => mutate((prev) => ({ ...prev, meta: { ...prev.meta, ...patch } }), 'meta'),
    [mutate],
  );

  const patchScene = useCallback<Actions['patchScene']>(
    (sceneId, patch) =>
      mutate(
        (prev) => ({
          ...prev,
          scenes: prev.scenes.map((scene) =>
            scene.id === sceneId ? { ...scene, ...patch } : scene,
          ),
        }),
        `scene:${sceneId}`,
      ),
    [mutate],
  );

  const patchBeat = useCallback<Actions['patchBeat']>(
    (sceneId, beatId, patch) =>
      mutate(
        (prev) => ({
          ...prev,
          scenes: prev.scenes.map((scene) =>
            scene.id === sceneId
              ? {
                  ...scene,
                  beats: scene.beats.map((beat) =>
                    beat.id === beatId ? { ...beat, ...patch } : beat,
                  ),
                }
              : scene,
          ),
        }),
        `beat:${sceneId}:${beatId}`,
      ),
    [mutate],
  );

  const patchLine = useCallback<Actions['patchLine']>(
    (sceneId, beatId, lineId, patch) =>
      mutate(
        (prev) => ({
          ...prev,
          scenes: prev.scenes.map((scene) =>
            scene.id === sceneId
              ? {
                  ...scene,
                  beats: scene.beats.map((beat) =>
                    beat.id === beatId
                      ? {
                          ...beat,
                          lines: beat.lines.map((line) =>
                            line.id === lineId ? { ...line, ...patch } : line,
                          ),
                        }
                      : beat,
                  ),
                }
              : scene,
          ),
        }),
        `line:${lineId}`,
      ),
    [mutate],
  );

  const patchCharacter = useCallback<Actions['patchCharacter']>(
    (id, patch) =>
      mutate((prev) => {
        const target = prev.characters.find((c) => c.id === id);
        if (!target) return prev;
        const nextName = patch.name !== undefined ? patch.name : target.name;
        const rename = nextName.trim() !== '' && nextName !== target.name;

        const characters = prev.characters.map((character) => {
          if (character.id !== id) return character;
          // 真名即身份的记录跟着改名，别把旧名字留在身份轨迹里
          const identities = (patch.identities ?? character.identities ?? []).map((identity) =>
            rename && identity.name === target.name ? { ...identity, name: nextName } : identity,
          );
          return {
            ...character,
            ...patch,
            name: rename ? nextName : character.name,
            identities,
          };
        });
        if (!rename) return { ...prev, characters };

        const from = target.name;
        const to = nextName;
        const scenes = prev.scenes.map((scene) => ({
          ...scene,
          cast: scene.cast.map((name) => (name === from ? to : name)),
          beats: scene.beats.map((beat) => ({
            ...beat,
            lines: beat.lines.map((line) =>
              line.speaker === from ? { ...line, speaker: to } : line,
            ),
          })),
        }));
        return { ...prev, characters, scenes };
      }, `char:${id}`),
    [mutate],
  );

  const addCharacter = useCallback<Actions['addCharacter']>(() => {
    const id = uid('c');
    mutate((prev) => {
      const index = prev.characters.length;
      const character: Character = {
        id,
        name: `角色 ${index + 1}`,
        color: CHARACTER_COLORS[index % CHARACTER_COLORS.length],
        desc: '',
        identities: [],
      };
      return { ...prev, characters: [...prev.characters, character] };
    });
    return id;
  }, [mutate]);

  const removeCharacter = useCallback<Actions['removeCharacter']>(
    (id) =>
      mutate((prev) => {
        const target = prev.characters.find((c) => c.id === id);
        if (!target) return prev;
        return {
          ...prev,
          characters: prev.characters.filter((c) => c.id !== id),
          scenes: prev.scenes.map((scene) => ({
            ...scene,
            cast: scene.cast.filter((name) => name !== target.name),
          })),
        };
      }),
    [mutate],
  );

  const replaceCharacters = useCallback<Actions['replaceCharacters']>(
    (characters) => mutate((prev) => ({ ...prev, characters })),
    [mutate],
  );

  const addScene = useCallback<Actions['addScene']>(() => {
    const scene = newScene();
    mutate((prev) => ({ ...prev, scenes: [...prev.scenes, scene] }));
    return scene.id;
  }, [mutate]);

  const insertScenes = useCallback<Actions['insertScenes']>(
    (incoming, afterSceneId) =>
      mutate((prev) => {
        if (!incoming.length) return prev;
        const scenes = prev.scenes.slice();
        const anchorIndex = afterSceneId
          ? scenes.findIndex((scene) => scene.id === afterSceneId)
          : -1;
        const at = anchorIndex >= 0 ? anchorIndex + 1 : scenes.length;
        scenes.splice(at, 0, ...incoming);
        return { ...prev, characters: withCastCharacters(prev.characters, incoming), scenes };
      }),
    [mutate],
  );

  const removeScene = useCallback<Actions['removeScene']>(
    (id) =>
      mutate((prev) => {
        const scenes = prev.scenes.filter((scene) => scene.id !== id);
        return { ...prev, scenes: scenes.length ? scenes : [newScene('第一场')] };
      }),
    [mutate],
  );

  const moveScene = useCallback<Actions['moveScene']>(
    (id, dir) =>
      mutate((prev) => {
        const index = prev.scenes.findIndex((scene) => scene.id === id);
        return { ...prev, scenes: moveInArray(prev.scenes, index, dir) };
      }),
    [mutate],
  );

  const addBeat = useCallback<Actions['addBeat']>(
    (sceneId, afterBeatId) => {
      const beat = newBeat();
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          const beats = scene.beats.slice();
          const index = afterBeatId
            ? beats.findIndex((b) => b.id === afterBeatId) + 1
            : beats.length;
          beats.splice(index > 0 ? index : beats.length, 0, beat);
          return { ...scene, beats };
        }),
      }));
      return beat.id;
    },
    [mutate],
  );

  const addBranchBeat = useCallback<Actions['addBranchBeat']>((sceneId, groupId) => {
    const beat = { ...newBeat(), title: '新分支', branchGroup: groupId };
    mutate((prev) => ({
      ...prev,
      scenes: prev.scenes.map((scene) => {
        if (scene.id !== sceneId) return scene;
        const beats = scene.beats.slice();
        let last = -1;
        beats.forEach((item, index) => {
          if (item.branchGroup === groupId) last = index;
        });
        beats.splice(last >= 0 ? last + 1 : beats.length, 0, beat);
        return { ...scene, beats };
      }),
    }));
    return beat.id;
  }, [mutate]);

  const removeBeat = useCallback<Actions['removeBeat']>(
    (sceneId, beatId) =>
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          const beats = scene.beats.filter((beat) => beat.id !== beatId);
          return { ...scene, beats: beats.length ? beats : [newBeat()] };
        }),
      })),
    [mutate],
  );

  const moveBeat = useCallback<Actions['moveBeat']>(
    (sceneId, beatId, dir) =>
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          const index = scene.beats.findIndex((beat) => beat.id === beatId);
          return { ...scene, beats: moveInArray(scene.beats, index, dir) };
        }),
      })),
    [mutate],
  );

  const addLine = useCallback<Actions['addLine']>(
    (sceneId, beatId, type, afterLineId) => {
      const id = uid('l');
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (scene.id !== sceneId) return scene;
          const defaultSpeaker =
            type === 'narration' ? '旁白' : scene.cast[0] || prev.characters[0]?.name || '角色';
          const line: ScriptLine = {
            id,
            type,
            speaker: type === 'dialogue' ? defaultSpeaker : type === 'narration' ? '旁白' : '',
            display: '',
            cue: '',
            text: '',
            ...(type === 'gameplay'
              ? { gameplay: emptyGameplay('battle') as NonNullable<ScriptLine['gameplay']> }
              : {}),
          };
          return {
            ...scene,
            beats: scene.beats.map((beat) => {
              if (beat.id !== beatId) return beat;
              const lines = beat.lines.slice();
              const index = afterLineId
                ? lines.findIndex((item) => item.id === afterLineId) + 1
                : lines.length;
              lines.splice(index > 0 ? index : lines.length, 0, line);
              return { ...beat, lines };
            }),
          };
        }),
      }));
      return id;
    },
    [mutate],
  );

  const removeLine = useCallback<Actions['removeLine']>(
    (sceneId, beatId, lineId) =>
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) =>
          scene.id === sceneId
            ? {
                ...scene,
                beats: scene.beats.map((beat) =>
                  beat.id === beatId
                    ? { ...beat, lines: beat.lines.filter((line) => line.id !== lineId) }
                    : beat,
                ),
              }
            : scene,
        ),
      })),
    [mutate],
  );

  const moveLine = useCallback<Actions['moveLine']>(
    (sceneId, beatId, lineId, dir) =>
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) =>
          scene.id === sceneId
            ? {
                ...scene,
                beats: scene.beats.map((beat) => {
                  if (beat.id !== beatId) return beat;
                  const index = beat.lines.findIndex((line) => line.id === lineId);
                  return { ...beat, lines: moveInArray(beat.lines, index, dir) };
                }),
              }
            : scene,
        ),
      })),
    [mutate],
  );

  const ensureCharacter = useCallback<Actions['ensureCharacter']>(
    (rawName, sceneId) => {
      const name = rawName.trim();
      if (!name || (NARRATOR_LABELS as string[]).includes(name) || !script) return;

      const exists = script.characters.some((character) => character.name === name);
      const scene = sceneId ? script.scenes.find((item) => item.id === sceneId) : null;
      const inCast = !scene || scene.cast.includes(name);
      if (exists && inCast) return;

      mutate((prev) => {
        const characters = prev.characters.some((character) => character.name === name)
          ? prev.characters
          : [
              ...prev.characters,
              {
                id: uid('c'),
                name,
                color: CHARACTER_COLORS[prev.characters.length % CHARACTER_COLORS.length],
                desc: '',
                identities: [],
              },
            ];
        const scenes = sceneId
          ? prev.scenes.map((item) =>
              item.id === sceneId && !item.cast.includes(name)
                ? { ...item, cast: [...item.cast, name] }
                : item,
            )
          : prev.scenes;
        return { ...prev, characters, scenes };
      });
    },
    [script, mutate],
  );

  const importScript = useCallback<Actions['importScript']>(
    (incoming, mode) =>
      mutate((prev) => {
        if (mode === 'replace') {
          return {
            meta: { ...prev.meta, updatedAt: new Date().toISOString() },
            characters: incoming.characters,
            scenes: incoming.scenes,
          };
        }
        const characters = prev.characters.slice();
        for (const character of incoming.characters) {
          if (!characters.some((c) => c.name === character.name)) characters.push(character);
        }
        return {
          ...prev,
          characters,
          scenes: [...prev.scenes, ...incoming.scenes.map(reidScene)],
        };
      }),
    [mutate],
  );

  const mergeScript = useCallback<Actions['mergeScript']>(
    (incoming, plan) => mutate((prev) => mergeIntoScript(prev, incoming, plan)),
    [mutate],
  );

  const setCastRole = useCallback<Actions['setCastRole']>(
    (sceneIds, name, role) => {
      const targets = new Set(sceneIds);
      if (!targets.size || !name.trim()) return;
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => {
          if (!targets.has(scene.id)) return scene;
          const castRoles = { ...(scene.castRoles || {}) };
          const value = String(role || '').trim();
          if (value) castRoles[name] = value;
          else delete castRoles[name];
          return { ...scene, castRoles };
        }),
      }));
    },
    [mutate],
  );

  const replaceScene = useCallback<Actions['replaceScene']>(
    (next) =>
      mutate((prev) => {
        const index = prev.scenes.findIndex((scene) => scene.id === next.id);
        if (index < 0) return prev;

        const scenes = prev.scenes.slice();
        scenes[index] = next;
        return { ...prev, characters: withCastCharacters(prev.characters, [next]), scenes };
      }),
    [mutate],
  );

  const save = useCallback<StoreValue['save']>(async (options = {}) => {
    if (!script || !scriptId) return { ok: false, error: '剧本尚未加载' };
    const prepared = withAllSpeakers(script);
    setSaving(true);
    try {
      const result = await apiSave(scriptId, prepared, {
        baseUpdatedAt: script.meta.updatedAt,
        force: options.force,
      });
      const saved = result.script || {
        ...prepared,
        meta: { ...prepared.meta, updatedAt: result.updatedAt },
      };
      syncScript(saved);
      syncBaseline(saved);
      setDirty(false);
      setConflict(false);
      // 存档后历史基线变了，旧快照再撤回去会让 updatedAt 过期
      resetHistory();
      setDraft(null);
      setDraftSavedAt(null);
      if (scriptId) dropDraft(scriptId);
      await refreshTree();
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflict(true);
        return {
          ok: false,
          conflict: true,
          error: err.message || '剧本已在别处更新',
        };
      }
      return { ok: false, error: err instanceof Error ? err.message : '保存失败' };
    } finally {
      setSaving(false);
    }
  }, [script, scriptId, refreshTree]);

  const discard = useCallback(() => {
    const base = baselineRef.current;
    if (!base) return;
    syncScript(base);
    setDirty(false);
    setConflict(false);
    resetHistory();
    setDraft(null);
    setDraftSavedAt(null);
    if (scriptId) dropDraft(scriptId);
  }, [scriptId, syncScript, resetHistory]);

  const clearConflict = useCallback(() => setConflict(false), []);

  /** 把本地草稿灌回编辑器；基线仍是磁盘版本，保存时会走冲突流程 */
  const restoreDraft = useCallback(() => {
    if (!draft) return;
    syncScript(draft.script);
    setDirty(true);
    resetHistory();
    setDraft(null);
    setDraftSavedAt(draft.savedAt);
    writeDraft(draft);
  }, [draft, syncScript, resetHistory]);

  const dismissDraft = useCallback(() => {
    if (scriptId) dropDraft(scriptId);
    setDraft(null);
    setDraftSavedAt(null);
  }, [scriptId]);

  /** 主动从磁盘重载：草稿一并作废 */
  const reload = useCallback(async () => {
    if (scriptId) dropDraft(scriptId);
    setDraft(null);
    setDraftSavedAt(null);
    await load();
  }, [load, scriptId]);

  const actions = useMemo<Actions>(
    () => ({
      patchMeta,
      patchScene,
      patchBeat,
      patchLine,
      patchCharacter,
      addCharacter,
      removeCharacter,
      replaceCharacters,
      addScene,
      insertScenes,
      removeScene,
      moveScene,
      addBeat,
      addBranchBeat,
      removeBeat,
      moveBeat,
      addLine,
      removeLine,
      moveLine,
      importScript,
      mergeScript,
      replaceScene,
      setCastRole,
      ensureCharacter,
    }),
    [
      patchMeta,
      patchScene,
      patchBeat,
      patchLine,
      patchCharacter,
      addCharacter,
      removeCharacter,
      replaceCharacters,
      addScene,
      insertScenes,
      removeScene,
      moveScene,
      addBeat,
      addBranchBeat,
      removeBeat,
      moveBeat,
      addLine,
      removeLine,
      moveLine,
      importScript,
      mergeScript,
      replaceScene,
      setCastRole,
      ensureCharacter,
    ],
  );

  const value = useMemo<StoreValue>(
    () => ({
      scriptId,
      script,
      dirty,
      saving,
      phase,
      error,
      spoilerGuard,
      toggleSpoilerGuard,
      conflict,
      clearConflict,
      canUndo,
      canRedo,
      undo,
      redo,
      draft,
      draftSavedAt,
      restoreDraft,
      dismissDraft,
      actions,
      save,
      discard,
      reload,
    }),
    [
      scriptId,
      script,
      dirty,
      saving,
      phase,
      error,
      spoilerGuard,
      toggleSpoilerGuard,
      conflict,
      clearConflict,
      canUndo,
      canRedo,
      undo,
      redo,
      draft,
      draftSavedAt,
      restoreDraft,
      dismissDraft,
      actions,
      save,
      discard,
      reload,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

/** 场景里出现的新名字补进角色档案 */
function withCastCharacters(characters: Character[], scenes: Scene[]): Character[] {
  const next = characters.slice();
  for (const scene of scenes) {
    for (const rawName of scene.cast || []) {
      const name = rawName.trim();
      if (!name || (NARRATOR_LABELS as string[]).includes(name)) continue;
      if (next.some((character) => character.name === name)) continue;
      next.push({
        id: uid('c'),
        name,
        color: CHARACTER_COLORS[next.length % CHARACTER_COLORS.length],
        desc: '',
        identities: [],
      });
    }
  }
  return next;
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore 必须在 StoreProvider 内部使用');
  return value;
}
