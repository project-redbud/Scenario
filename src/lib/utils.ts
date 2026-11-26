import type { Beat, Character, Scene, Script, Stats } from '../types';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export const uid = (prefix: string): string =>
  prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

export function countChars(text: string | undefined): number {
  return (text || '').replace(/\s/g, '').length;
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

export function characterColor(script: Script | null, name: string): string {
  return characterByName(script, name)?.color || '#7d7668';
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
  el.classList.remove('hit-flash');
  void el.offsetWidth;
  el.classList.add('hit-flash');
  window.setTimeout(() => el.classList.remove('hit-flash'), 2300);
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
