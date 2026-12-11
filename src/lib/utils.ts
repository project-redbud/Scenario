import type { Beat, Character, Identity, Scene, Script, ScriptLine, Stats } from '../types';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export const uid = (prefix: string): string =>
  prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

export function countChars(text: string | undefined): number {
  return (text || '').replace(/\s/g, '').length;
}

/** 把分镜按「普通 / 分支组 / 条件」分组，供场景页与打印稿共用 */
export function groupBeats(beats: Beat[]): Array<{
  key: string;
  branch?: string;
  condition?: boolean;
  items: Array<{ beat: Beat; index: number }>;
}> {
  const groups: Array<{
    key: string;
    branch?: string;
    condition?: boolean;
    items: Array<{ beat: Beat; index: number }>;
  }> = [];
  beats.forEach((beat, index) => {
    const item = { beat, index };
    const last = groups[groups.length - 1];
    if (beat.branchGroup) {
      if (last?.branch === beat.branchGroup) last.items.push(item);
      else groups.push({ key: beat.branchGroup, branch: beat.branchGroup, items: [item] });
    } else if (beat.condition) {
      groups.push({ key: beat.id, condition: true, items: [item] });
    } else {
      groups.push({ key: beat.id, items: [item] });
    }
  });
  return groups;
}

export function sceneStats(scene: Scene): Stats {
  const stats: Stats = {
    scenes: 1,
    beats: scene.beats.length,
    lines: 0,
    dialogue: 0,
    narration: 0,
    action: 0,
    words: 0,
  };
  for (const beat of scene.beats) {
    for (const line of beat.lines) {
      stats.lines += 1;
      stats.words += countChars(line.text) + countChars(line.cue);
      if (line.type === 'dialogue') stats.dialogue += 1;
      else if (line.type === 'narration') stats.narration += 1;
      else stats.action += 1;
    }
  }
  return stats;
}

export function scriptStats(script: Script): Stats {
  const total: Stats = {
    scenes: script.scenes.length,
    beats: 0,
    lines: 0,
    dialogue: 0,
    narration: 0,
    action: 0,
    words: 0,
  };
  for (const scene of script.scenes) {
    const s = sceneStats(scene);
    total.beats += s.beats;
    total.lines += s.lines;
    total.dialogue += s.dialogue;
    total.narration += s.narration;
    total.action += s.action;
    total.words += s.words;
  }
  return total;
}

export function characterByName(script: Script | null, name: string): Character | undefined {
  return script?.characters.find((c) => c.name === name);
}

export interface RankedCharacter {
  character: Character;
  lines: number;
  words: number;
  scenes: number;
  /** 第一句有正文的台词，用于档案卡引用 */
  quote: string;
  /** 档案里的原始位置，台词数相同时保持稳定顺序 */
  index: number;
}

/**
 * 按台词数从多到少排列角色；同台词数时比字数，再相同则保持档案顺序。
 * 一次遍历统计所有台词，避免每个角色都扫一遍全剧。
 */
export function rankCharacters(script: Script): RankedCharacter[] {
  const counters = new Map<string, { lines: number; words: number; quote: string }>();
  for (const scene of script.scenes) {
    for (const beat of scene.beats) {
      for (const line of beat.lines) {
        const name = line.speaker;
        if (!name) continue;
        const entry = counters.get(name) || { lines: 0, words: 0, quote: '' };
        entry.lines += 1;
        entry.words += countChars(line.text);
        if (!entry.quote && line.type === 'dialogue' && line.text.trim()) {
          entry.quote = line.text.trim();
        }
        counters.set(name, entry);
      }
    }
  }

  const castCount = new Map<string, number>();
  for (const scene of script.scenes) {
    for (const name of scene.cast) {
      castCount.set(name, (castCount.get(name) || 0) + 1);
    }
  }

  return script.characters
    .map((character, index) => {
      const counter = counters.get(character.name) || { lines: 0, words: 0, quote: '' };
      return {
        character,
        lines: counter.lines,
        words: counter.words,
        quote: counter.quote,
        scenes: castCount.get(character.name) || 0,
        index,
      };
    })
    .sort((a, b) => b.lines - a.lines || b.words - a.words || a.index - b.index);
}

export function characterColor(script: Script | null, name: string): string {
  return characterByName(script, name)?.color || '#7d7668';
}

/** 读取身份轨迹；兼容只有旧版 role 字段的数据 */
export function identitiesOf(character?: Character | null): Identity[] {
  if (!character) return [];
  if (Array.isArray(character.identities)) return character.identities;
  const legacy = (character as unknown as { role?: string }).role || '';
  return legacy.trim()
    ? [{ id: `legacy-${character.id}`, name: character.name, role: legacy, note: '' }]
    : [];
}

/** 主身份：身份轨迹里第一条写了「身份」的记录 */
export function primaryRole(character?: Character | null): string {
  return identitiesOf(character).find((identity) => identity.role.trim())?.role.trim() || '';
}

/** 台词上的显示称呼；为空或与真名相同都视为未设置 */
export function aliasOf(line: ScriptLine): string {
  const value = (line.display || '').trim();
  return value && value !== line.speaker ? value : '';
}

const ALIAS_PALETTE = [
  '#7a6a58',
  '#6f6a5f',
  '#7d6257',
  '#6b6b5a',
  '#75606b',
  '#5f6b60',
  '#8a6d3b',
  '#6a6470',
];

/** 给「场景内称呼」一个稳定的中性色：同一称呼同色，不与真名撞色而泄露身份 */
export function aliasColor(name: string): string {
  let hash = 0;
  const text = name || '?';
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 100003;
  }
  return ALIAS_PALETTE[hash % ALIAS_PALETTE.length];
}

/** 某个角色在本场用过的第一个场景称呼 */
export function sceneAlias(scene: Scene, name: string): string {
  for (const beat of scene.beats) {
    for (const line of beat.lines) {
      if (line.speaker === name) {
        const alias = aliasOf(line);
        if (alias) return alias;
      }
    }
  }
  return '';
}

export function tint(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function initial(name: string): string {
  return (name || '?').trim().slice(0, 1);
}

export function formatDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function truncate(text: string, max: number): string {
  const t = text || '';
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function newBeat(): Beat {
  return { id: uid('b'), title: '', lines: [] };
}

export function newScene(title = '未命名场景'): Scene {
  return {
    id: uid('s'),
    title,
    location: '',
    time: '',
    summary: '',
    cast: [],
    beats: [newBeat()],
  };
}

/* 搜索跳转后需要高亮的行 */
let pendingLineId: string | null = null;

export function setPendingLine(id: string): void {
  pendingLineId = id;
}

export function takePendingLine(): string | null {
  const id = pendingLineId;
  pendingLineId = null;
  return id;
}

export function flashElement(el: HTMLElement | null): void {
  if (!el) return;
  // 用 data 属性而不是 class：React 重渲染重置 className 时不会把动画冲掉
  el.removeAttribute('data-flash');
  void el.offsetWidth;
  el.setAttribute('data-flash', '1');
  window.setTimeout(() => el.removeAttribute('data-flash'), 2300);
}

/* 新建剧本后自动进入编辑模式（跨路由重置） */
let autoEditScriptId: string | null = null;

export function requestAutoEdit(scriptId: string): void {
  autoEditScriptId = scriptId;
}

export function consumeAutoEdit(scriptId: string): boolean {
  if (autoEditScriptId !== scriptId) return false;
  autoEditScriptId = null;
  return true;
}
