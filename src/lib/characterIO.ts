import { CHARACTER_COLORS } from '../../shared/parser.js';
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

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const identityKey = (identity: IncomingIdentity | Identity) =>
  `${String(identity.name ?? '').trim().toLowerCase()}\u0000${String(identity.role ?? '').trim().toLowerCase()}`;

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

/**
 * 同名合并：以现有角色为准，只补进新的身份轨迹；颜色保留现有，
 * 简介为空时用导入的补上；不新增重复角色。
 */
export function mergeCharacters(current: Character[], incoming: IncomingCharacter[]): MergeSummary {
  const next = current.slice();
  let added = 0;
  let merged = 0;
  const mergedNames: string[] = [];

  for (const item of incoming) {
    const name = item.name.trim();
    if (!name) continue;
    const existing = next.find((character) => nameKey(character.name) === nameKey(name));
    const identities = (item.identities || []).filter(
      (identity) => identity.name?.trim() || identity.role?.trim(),
    );

    if (!existing) {
      next.push({
        id: uid('c'),
        name,
        color: item.color || CHARACTER_COLORS[next.length % CHARACTER_COLORS.length],
        desc: (item.desc || '').trim(),
        identities: identities.map((identity) => ({
          id: uid('i'),
          name: (identity.name || '').trim(),
          role: (identity.role || '').trim(),
          note: (identity.note || '').trim(),
        })),
      });
      added += 1;
      continue;
    }

    const seen = new Set(existing.identities.map(identityKey));
    const extras = identities
      .filter((identity) => !seen.has(identityKey(identity)))
      .map((identity) => ({
        id: uid('i'),
        name: (identity.name || '').trim(),
        role: (identity.role || '').trim(),
        note: (identity.note || '').trim(),
      }));
    const desc = existing.desc.trim() ? existing.desc : (item.desc || '').trim();
    const index = next.findIndex((character) => character.id === existing.id);
    next[index] = {
      ...existing,
      desc,
      identities: extras.length ? [...existing.identities, ...extras] : existing.identities,
    };
    merged += 1;
    mergedNames.push(existing.name);
  }

  return { characters: next, added, merged, mergedNames };
}
