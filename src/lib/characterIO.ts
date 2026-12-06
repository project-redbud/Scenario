import { CHARACTER_COLORS } from '../../shared/parser.js';
import { mergeCharacterLists } from '../../shared/characters.js';
import type { Character, Identity, Script } from '../types';
import { uid } from './utils';

/**
 * 角色档案的导入导出：导出的文件只带内容（名字 / 颜色 / 简介 / 身份轨迹），
 * id 在导入时重新生成，避免与目标剧本里的角色冲突。
 */

export interface IncomingIdentity {
  name?: string;
  role?: string;
  note?: string;
}

export interface IncomingCharacter {
  name: string;
  color?: string;
  desc?: string;
  identities?: IncomingIdentity[];
}

export interface MergeSummary {
  characters: Character[];
  added: number;
  merged: number;
  mergedNames: string[];
}

export function buildCharacterExport(script: Script): Record<string, unknown> {
  return {
    app: 'scenario-studio',
    kind: 'characters',
    version: 1,
    exportedAt: new Date().toISOString(),
    script: script.meta.title,
    count: script.characters.length,
    characters: script.characters.map((character) => ({
      name: character.name,
      color: character.color,
      desc: character.desc,
      identities: character.identities.map((identity) => ({
        name: identity.name,
        role: identity.role,
        note: identity.note,
      })),
    })),
  };
}

export function downloadCharacterExport(script: Script): void {
  const safeTitle = (script.meta.title || '未命名剧本').replace(/[\\/:*?"<>|]/g, '_');
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const blob = new Blob([JSON.stringify(buildCharacterExport(script), null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `角色档案-${safeTitle}-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function parseCharacterFile(text: string): { characters: IncomingCharacter[]; error?: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { characters: [], error: '文件不是合法的 JSON' };
  }
  const list = Array.isArray(data)
    ? data
    : Array.isArray((data as { characters?: unknown })?.characters)
      ? (data as { characters: unknown[] }).characters
      : null;
  if (!list) return { characters: [], error: '文件里没有 characters 数组' };

  const characters: IncomingCharacter[] = [];
  for (const raw of list.slice(0, 500)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const name = String(item.name ?? '').trim();
    if (!name) continue;
    const identities = Array.isArray(item.identities)
      ? item.identities
          .filter((identity) => identity && typeof identity === 'object')
          .map((identity) => {
            const entry = identity as Record<string, unknown>;
            return {
              name: String(entry.name ?? '').trim(),
              role: String(entry.role ?? '').trim(),
              note: String(entry.note ?? '').trim(),
            };
          })
          .filter((identity) => identity.name || identity.role)
      : [];
    characters.push({
      name,
      color: typeof item.color === 'string' ? item.color : undefined,
      desc: typeof item.desc === 'string' ? item.desc : '',
      identities,
    });
  }
  if (!characters.length) return { characters: [], error: '文件里没有带名字的角色' };
  return { characters };
}

/** 同名合并：与项目级同步共用 shared/characters.js 的实现 */
export function mergeCharacters(
  current: Character[],
  incoming: IncomingCharacter[],
): MergeSummary {
  return mergeCharacterLists(current, incoming, uid) as MergeSummary;
}
