/**
 * 角色合并的公共逻辑：客户端导入角色档案、服务端项目级同步都用这一份。
 * uid 由调用方传入（浏览器与 Node 的 id 生成器不同）。
 */

export function characterNameKey(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function identityKey(identity) {
  return `${String(identity?.name ?? '').trim().toLowerCase()}\u0000${String(
    identity?.role ?? '',
  )
    .trim()
    .toLowerCase()}`;
}

function normalizeIdentities(list, uid) {
  return (Array.isArray(list) ? list : [])
    .filter((identity) => String(identity?.name ?? '').trim() || String(identity?.role ?? '').trim())
    .map((identity) => ({
      id: uid('i'),
      name: String(identity.name ?? '').trim(),
      role: String(identity.role ?? '').trim(),
      note: String(identity.note ?? '').trim(),
    }));
}

/** 同名合并：保留现有颜色，补充新身份；简介为空时用新数据补上 */
export function mergeCharacterLists(current, incoming, uid) {
  const next = Array.isArray(current) ? current.slice() : [];
  let added = 0;
  let merged = 0;
  let changed = 0;
  const mergedNames = [];

  for (const item of Array.isArray(incoming) ? incoming : []) {
    const name = String(item?.name ?? '').trim();
    if (!name) continue;
    const existing = next.find(
      (character) => characterNameKey(character.name) === characterNameKey(name),
    );
    const identities = (Array.isArray(item.identities) ? item.identities : []).filter(
      (identity) => String(identity?.name ?? '').trim() || String(identity?.role ?? '').trim(),
    );

    if (!existing) {
      next.push({
        id: uid('c'),
        name,
        color: item.color || '#7d7668',
        desc: String(item.desc ?? '').trim(),
        identities: normalizeIdentities(identities, uid),
      });
      added += 1;
      changed += 1;
      continue;
    }

    const seen = new Set((existing.identities || []).map(identityKey));
    const extras = identities
      .filter((identity) => !seen.has(identityKey(identity)))
      .map((identity) => ({
        id: uid('i'),
        name: String(identity.name ?? '').trim(),
        role: String(identity.role ?? '').trim(),
        note: String(identity.note ?? '').trim(),
      }));
    const desc = String(existing.desc || '').trim()
      ? existing.desc
      : String(item.desc ?? '').trim();
    const changedHere = extras.length > 0 || desc !== existing.desc;
    if (changedHere) {
      const index = next.findIndex((character) => character.id === existing.id);
      next[index] = {
        ...existing,
        desc,
        identities: extras.length ? [...(existing.identities || []), ...extras] : existing.identities,
      };
      changed += 1;
    }
    merged += 1;
    mergedNames.push(existing.name);
  }

  return { characters: next, added, merged, changed, mergedNames };
}

/** 把多个剧本的角色并成一份项目级档案（同名合并，先出现的颜色为准） */
export function unionCharacters(lists, uid) {
  const byKey = new Map();
  const union = [];

  for (const list of Array.isArray(lists) ? lists : []) {
    for (const character of Array.isArray(list) ? list : []) {
      const name = String(character?.name ?? '').trim();
      if (!name) continue;
      const key = characterNameKey(name);
      const existing = byKey.get(key);
      if (!existing) {
        const copy = {
          id: uid('c'),
          name,
          color: character.color || '#7d7668',
          desc: String(character.desc ?? '').trim(),
          identities: normalizeIdentities(character.identities, uid),
        };
        byKey.set(key, copy);
        union.push(copy);
        continue;
      }

      const seen = new Set(existing.identities.map(identityKey));
      for (const identity of character.identities || []) {
        if (!String(identity?.name ?? '').trim() && !String(identity?.role ?? '').trim()) continue;
        if (seen.has(identityKey(identity))) continue;
        seen.add(identityKey(identity));
        existing.identities.push({
          id: uid('i'),
          name: String(identity.name ?? '').trim(),
          role: String(identity.role ?? '').trim(),
          note: String(identity.note ?? '').trim(),
        });
      }
      if (!existing.desc && String(character.desc ?? '').trim()) {
        existing.desc = String(character.desc).trim();
      }
    }
  }

  return union;
}
