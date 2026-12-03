import type { Beat, Scene, Script, ScriptLine } from '../types';
import { gameplaySignature } from '../../shared/gameplay.js';

export type LineField = 'type' | 'speaker' | 'display' | 'cue' | 'text' | 'src' | 'gameplay';
export type ChangeKind = 'added' | 'removed' | 'changed' | 'same';

export interface LineDiff {
  id: string;
  kind: Exclude<ChangeKind, 'same'>;
  /** 备份里的旧版本（删除 / 修改时存在） */
  prev?: ScriptLine;
  /** 当前版本（新增 / 修改时存在） */
  next?: ScriptLine;
  fields: LineField[];
}

export interface BeatDiff {
  id: string;
  kind: ChangeKind;
  title: string;
  prevTitle: string;
  lines: LineDiff[];
}

export interface SceneDiff {
  id: string;
  kind: ChangeKind;
  title: string;
  prevTitle: string;
  /** 场景级差异，例如「时间：黄昏 → 深夜」 */
  meta: string[];
  beats: BeatDiff[];
}

export interface DiffStats {
  scenesAdded: number;
  scenesRemoved: number;
  beatsAdded: number;
  beatsRemoved: number;
  linesAdded: number;
  linesRemoved: number;
  linesChanged: number;
}

export interface ScriptDiff {
  scenes: SceneDiff[];
  stats: DiffStats;
  empty: boolean;
}

const FIELD_LABEL: Record<LineField, string> = {
  type: '类型',
  speaker: '说话人',
  display: '显示为',
  cue: '括注',
  text: '正文',
  src: '音频',
  gameplay: '玩法',
};

export const LINE_FIELD_LABEL = FIELD_LABEL;

function diffLine(prev: ScriptLine, next: ScriptLine): LineDiff | null {
  const fields: LineField[] = [];
  if (prev.type !== next.type) fields.push('type');
  if ((prev.speaker || '') !== (next.speaker || '')) fields.push('speaker');
  if ((prev.display || '') !== (next.display || '')) fields.push('display');
  if ((prev.cue || '') !== (next.cue || '')) fields.push('cue');
  if ((prev.text || '') !== (next.text || '')) fields.push('text');
  if ((prev.src || '') !== (next.src || '')) fields.push('src');
  if (gameplaySignature(prev.gameplay) !== gameplaySignature(next.gameplay)) fields.push('gameplay');
  if (fields.length === 0) return null;
  return { id: next.id, kind: 'changed', prev, next, fields };
}

function diffBeat(prev: Beat, next: Beat): BeatDiff {
  const prevLines = new Map(prev.lines.map((line) => [line.id, line]));
  const lines: LineDiff[] = [];

  for (const line of next.lines) {
    const old = prevLines.get(line.id);
    if (!old) {
      lines.push({ id: line.id, kind: 'added', next: line, fields: [] });
      continue;
    }
    prevLines.delete(line.id);
    const changed = diffLine(old, line);
    if (changed) lines.push(changed);
  }
  for (const line of prevLines.values()) {
    lines.push({ id: line.id, kind: 'removed', prev: line, fields: [] });
  }

  const titleChanged = (prev.title || '') !== (next.title || '');
  const changedLines = lines.length > 0;
  return {
    id: next.id,
    kind: titleChanged || changedLines ? 'changed' : 'same',
    title: next.title || '',
    prevTitle: prev.title || '',
    lines,
  };
}

function diffScene(prev: Scene, next: Scene): SceneDiff {
  const meta: string[] = [];
  if ((prev.title || '') !== (next.title || '')) {
    meta.push(`标题：${prev.title || '—'} → ${next.title || '—'}`);
  }
  if ((prev.time || '') !== (next.time || '')) {
    meta.push(`时间：${prev.time || '—'} → ${next.time || '—'}`);
  }
  if ((prev.location || '') !== (next.location || '')) {
    meta.push(`地点：${prev.location || '—'} → ${next.location || '—'}`);
  }
  if ((prev.summary || '') !== (next.summary || '')) {
    meta.push('分场摘要已修改');
  }
  const prevRoles = prev.castRoles || {};
  const nextRoles = next.castRoles || {};
  for (const name of new Set([...Object.keys(prevRoles), ...Object.keys(nextRoles)])) {
    const before = (prevRoles[name] || '').trim();
    const after = (nextRoles[name] || '').trim();
    if (before !== after) meta.push(`身份：${name} ${before || '—'} → ${after || '—'}`);
  }

  const prevCast = new Set(prev.cast || []);
  const nextCast = new Set(next.cast || []);
  const castIn = [...nextCast].filter((name) => !prevCast.has(name));
  const castOut = [...prevCast].filter((name) => !nextCast.has(name));
  if (castIn.length) meta.push(`出场人物增加：${castIn.join('、')}`);
  if (castOut.length) meta.push(`出场人物移除：${castOut.join('、')}`);

  const prevBeats = new Map(prev.beats.map((beat) => [beat.id, beat]));
  const beats: BeatDiff[] = [];
  for (const beat of next.beats) {
    const old = prevBeats.get(beat.id);
    if (!old) {
      beats.push({
        id: beat.id,
        kind: 'added',
        title: beat.title || '',
        prevTitle: '',
        lines: beat.lines.map((line) => ({
          id: line.id,
          kind: 'added' as const,
          next: line,
          fields: [],
        })),
      });
      continue;
    }
    prevBeats.delete(beat.id);
    beats.push(diffBeat(old, beat));
  }
  for (const beat of prevBeats.values()) {
    beats.push({
      id: beat.id,
      kind: 'removed',
      title: beat.title || '',
      prevTitle: beat.title || '',
      lines: beat.lines.map((line) => ({
        id: line.id,
        kind: 'removed' as const,
        prev: line,
        fields: [],
      })),
    });
  }

  const changed = meta.length > 0 || beats.some((beat) => beat.kind !== 'same');
  return {
    id: next.id,
    kind: changed ? 'changed' : 'same',
    title: next.title || '',
    prevTitle: prev.title || '',
    meta,
    beats,
  };
}

function emptyDiff(): ScriptDiff {
  return {
    scenes: [],
    stats: {
      scenesAdded: 0,
      scenesRemoved: 0,
      beatsAdded: 0,
      beatsRemoved: 0,
      linesAdded: 0,
      linesRemoved: 0,
      linesChanged: 0,
    },
    empty: true,
  };
}

/** 按 id 对齐比较两版剧本；返回的 scenes 已过滤掉完全没变化的场景 */
export function diffScripts(prev: Script, next: Script): ScriptDiff {
  if (!prev || !next) return emptyDiff();

  const prevScenes = new Map((prev.scenes || []).map((scene) => [scene.id, scene]));
  const scenes: SceneDiff[] = [];
  const stats: DiffStats = {
    scenesAdded: 0,
    scenesRemoved: 0,
    beatsAdded: 0,
    beatsRemoved: 0,
    linesAdded: 0,
    linesRemoved: 0,
    linesChanged: 0,
  };

  for (const scene of next.scenes || []) {
    const old = prevScenes.get(scene.id);
    if (!old) {
      const beats: BeatDiff[] = (scene.beats || []).map((beat) => ({
        id: beat.id,
        kind: 'added' as const,
        title: beat.title || '',
        prevTitle: '',
        lines: (beat.lines || []).map((line) => ({
          id: line.id,
          kind: 'added' as const,
          next: line,
          fields: [],
        })),
      }));
      scenes.push({
        id: scene.id,
        kind: 'added',
        title: scene.title || '',
        prevTitle: '',
        meta: [],
        beats,
      });
      stats.scenesAdded += 1;
      stats.beatsAdded += beats.length;
      stats.linesAdded += beats.reduce((count, beat) => count + beat.lines.length, 0);
      continue;
    }
    prevScenes.delete(scene.id);
    const diff = diffScene(old, scene);
    if (diff.kind === 'same') continue;
    scenes.push(diff);
    for (const beat of diff.beats) {
      if (beat.kind === 'added') stats.beatsAdded += 1;
      if (beat.kind === 'removed') stats.beatsRemoved += 1;
      for (const line of beat.lines) {
        if (line.kind === 'added') stats.linesAdded += 1;
        else if (line.kind === 'removed') stats.linesRemoved += 1;
        else stats.linesChanged += 1;
      }
    }
  }

  for (const scene of prevScenes.values()) {
    const beats: BeatDiff[] = (scene.beats || []).map((beat) => ({
      id: beat.id,
      kind: 'removed' as const,
      title: beat.title || '',
      prevTitle: beat.title || '',
      lines: (beat.lines || []).map((line) => ({
        id: line.id,
        kind: 'removed' as const,
        prev: line,
        fields: [],
      })),
    }));
    scenes.push({
      id: scene.id,
      kind: 'removed',
      title: scene.title || '',
      prevTitle: scene.title || '',
      meta: [],
      beats,
    });
    stats.scenesRemoved += 1;
    stats.beatsRemoved += beats.length;
    stats.linesRemoved += beats.reduce((count, beat) => count + beat.lines.length, 0);
  }

  const empty =
    scenes.length === 0 &&
    Object.values(stats).every((value) => value === 0);

  return { scenes, stats, empty };
}

/* ---------------- 行内字符级差异 ---------------- */

export type InlineKind = 'same' | 'add' | 'del';
export interface InlinePart {
  type: InlineKind;
  text: string;
}

function mergeParts(parts: InlinePart[]): InlinePart[] {
  const out: InlinePart[] = [];
  for (const part of parts) {
    if (!part.text) continue;
    const last = out[out.length - 1];
    if (last && last.type === part.type) last.text += part.text;
    else out.push({ ...part });
  }
  return out;
}

function lcsParts(a: string, b: string): InlinePart[] {
  if (!a) return b ? [{ type: 'add', text: b }] : [];
  if (!b) return [{ type: 'del', text: a }];
  // 改动很大时不做 LCS，直接整段替换，避免卡住界面
  if (a.length * b.length > 40000) {
    return [
      { type: 'del', text: a },
      { type: 'add', text: b },
    ];
  }

  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const dp = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * width + j] =
        a[i] === b[j]
          ? dp[(i + 1) * width + j + 1] + 1
          : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }

  const parts: InlinePart[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      parts.push({ type: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      parts.push({ type: 'del', text: a[i] });
      i += 1;
    } else {
      parts.push({ type: 'add', text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    parts.push({ type: 'del', text: a[i] });
    i += 1;
  }
  while (j < m) {
    parts.push({ type: 'add', text: b[j] });
    j += 1;
  }
  return mergeParts(parts);
}

/**
 * 行内差异：先剥掉公共前后缀，只对中间变动部分做 LCS，
 * 这样正常改几个字的开销可以忽略。
 */
export function inlineDiff(before: string, after: string): InlinePart[] {
  const a = before || '';
  const b = after || '';
  if (a === b) return a ? [{ type: 'same', text: a }] : [];

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const parts: InlinePart[] = [];
  if (start > 0) parts.push({ type: 'same', text: a.slice(0, start) });
  parts.push(...lcsParts(a.slice(start, endA), b.slice(start, endB)));
  if (endA < a.length) parts.push({ type: 'same', text: a.slice(endA) });
  return mergeParts(parts);
}
