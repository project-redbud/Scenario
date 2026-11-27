import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { CHARACTER_COLORS, NARRATOR_LABELS } from '../../shared/parser.js';
import type { Character, LineType, Scene, Script, ScriptLine } from '../types';
import {
  ApiError,
  fetchScript,
  saveScript as apiSave,
} from './api';
import { useWorkspace } from './workspace';
import { newBeat, newScene, uid } from './utils';

type SaveResult = { ok: boolean; error?: string; conflict?: boolean };
export type ImportMode = 'replace' | 'append';

interface Actions {
  patchMeta: (patch: Partial<Script['meta']>) => void;
  patchScene: (sceneId: string, patch: Partial<Scene>) => void;
  patchBeat: (sceneId: string, beatId: string, patch: Partial<Omit<Scene['beats'][number], 'lines'>>) => void;
  patchLine: (sceneId: string, beatId: string, lineId: string, patch: Partial<ScriptLine>) => void;
  patchCharacter: (id: string, patch: Partial<Character>) => void;
  addCharacter: () => string;
  removeCharacter: (id: string) => void;
  addScene: () => string;
  removeScene: (id: string) => void;
  moveScene: (id: string, dir: -1 | 1) => void;
  addBeat: (sceneId: string, afterBeatId?: string) => string;
  removeBeat: (sceneId: string, beatId: string) => void;
  moveBeat: (sceneId: string, beatId: string, dir: -1 | 1) => void;
  addLine: (sceneId: string, beatId: string, type: LineType, afterLineId?: string) => string;
  removeLine: (sceneId: string, beatId: string, lineId: string) => void;
  moveLine: (sceneId: string, beatId: string, lineId: string, dir: -1 | 1) => void;
  importScript: (incoming: Script, mode: ImportMode) => void;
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
      setScript(null);
      setBaseline(null);
      setDirty(false);
      setError('');
      setConflict(false);
      setPhase('ready');
      return;
    }
    setPhase('loading');
    setError('');
    setConflict(false);
    try {
      const data = await fetchScript(scriptId);
      setScript(data);
      setBaseline(data);
      setDirty(false);
      setPhase('ready');
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取剧本');
      setPhase('error');
    }
  }, [scriptId]);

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

  const mutate = useCallback((producer: (prev: Script) => Script) => {
    setScript((prev) => {
      if (!prev) return prev;
      return producer(prev);
    });
    setDirty(true);
  }, []);

  const patchMeta = useCallback<Actions['patchMeta']>(
    (patch) => mutate((prev) => ({ ...prev, meta: { ...prev.meta, ...patch } })),
    [mutate],
  );

  const patchScene = useCallback<Actions['patchScene']>(
    (sceneId, patch) =>
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) => (scene.id === sceneId ? { ...scene, ...patch } : scene)),
      })),
    [mutate],
  );

  const patchBeat = useCallback<Actions['patchBeat']>(
    (sceneId, beatId, patch) =>
      mutate((prev) => ({
        ...prev,
        scenes: prev.scenes.map((scene) =>
          scene.id === sceneId
            ? {
                ...scene,
                beats: scene.beats.map((beat) => (beat.id === beatId ? { ...beat, ...patch } : beat)),
              }
            : scene,
        ),
      })),
    [mutate],
  );

  const patchLine = useCallback<Actions['patchLine']>(
    (sceneId, beatId, lineId, patch) =>
      mutate((prev) => ({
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
      })),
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
      }),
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

  const addScene = useCallback<Actions['addScene']>(() => {
    const scene = newScene();
    mutate((prev) => ({ ...prev, scenes: [...prev.scenes, scene] }));
    return scene.id;
  }, [mutate]);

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
      setScript(saved);
      setBaseline(saved);
      setDirty(false);
      setConflict(false);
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
    if (!baseline) return;
    setScript(baseline);
    setDirty(false);
    setConflict(false);
  }, [baseline]);

  const clearConflict = useCallback(() => setConflict(false), []);

  const actions = useMemo<Actions>(
    () => ({
      patchMeta,
      patchScene,
      patchBeat,
      patchLine,
      patchCharacter,
      addCharacter,
      removeCharacter,
      addScene,
      removeScene,
      moveScene,
      addBeat,
      removeBeat,
      moveBeat,
      addLine,
      removeLine,
      moveLine,
      importScript,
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
      addScene,
      removeScene,
      moveScene,
      addBeat,
      removeBeat,
      moveBeat,
      addLine,
      removeLine,
      moveLine,
      importScript,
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
      actions,
      save,
      discard,
      reload: load,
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
      actions,
      save,
      discard,
      load,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore 必须在 StoreProvider 内部使用');
  return value;
}
