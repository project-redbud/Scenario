import type { Scene, Script } from '../types';
import { uid } from './utils';

/** 合并导入：每条导入场景覆盖到哪个现有场景，null 表示作为新场景追加 */
export interface MergePlanItem {
  sourceId: string;
  targetSceneId: string | null;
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

/**
 * 把 incoming 合并进 prev：
 * - 覆盖：保留目标场景 id（链接、搜索定位不变），正文 / 分镜换成导入版本；
 *   导入里没写的场景属性（时间 / 地点 / 摘要 / 出场）沿用旧值
 * - 新增：追加到末尾，所有 id 重新生成
 * - 角色按名字合并，只补不删
 */
export function mergeIntoScript(
  prev: Script,
  incoming: Script,
  plan: MergePlanItem[],
): Script {
  const characters = prev.characters.slice();
  for (const character of incoming.characters) {
    if (!characters.some((item) => item.name === character.name)) {
      characters.push({ ...character });
    }
  }

  const scenes = prev.scenes.slice();
  for (const item of plan) {
    const source = incoming.scenes.find((scene) => scene.id === item.sourceId);
    if (!source) continue;

    if (!item.targetSceneId) {
      scenes.push(reidScene(source));
      continue;
    }

    const index = scenes.findIndex((scene) => scene.id === item.targetSceneId);
    if (index < 0) continue;
    const target = scenes[index];
    scenes[index] = {
      ...target,
      title: source.title || target.title,
      time: source.time || target.time,
      location: source.location || target.location,
      summary: source.summary || target.summary,
      cast: source.cast.length ? source.cast : target.cast,
      beats: source.beats.map((beat) => ({
        ...beat,
        id: uid('b'),
        lines: beat.lines.map((line) => ({ ...line, id: uid('l') })),
      })),
    };
  }

  return { ...prev, characters, scenes };
}
