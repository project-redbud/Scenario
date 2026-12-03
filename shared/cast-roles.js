/**
 * 本场身份的「状态机」：按剧本顺序推进，某场设定后一直生效，直到下一次改动。
 * 没有显式设定的场次不存数据，渲染时自动继承——新建场次不需要手填。
 */

/**
 * @param {Array} scenes 按顺序排列的场景
 * @returns {Record<string, Record<string, { role: string, sceneId: string }>>} sceneId -> name -> 身份与来源场次
 */
export function effectiveCastRoles(scenes) {
  const last = new Map();
  const result = {};
  for (const scene of scenes || []) {
    const roles = {};
    for (const name of scene.cast || []) {
      const explicit = String(scene.castRoles?.[name] || '').trim();
      if (explicit) last.set(name, { role: explicit, sceneId: scene.id });
      const current = last.get(name);
      if (current) roles[name] = { role: current.role, sceneId: current.sceneId };
    }
    result[scene.id] = roles;
  }
  return result;
}

/** 是否本场显式设定了这个角色的身份 */
export function hasExplicitRole(scene, name) {
  return Boolean(String(scene?.castRoles?.[name] || '').trim());
}
