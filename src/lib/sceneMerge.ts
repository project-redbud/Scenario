import type { Scene } from '../types';
import { mergeSceneText as mergeSceneTextImpl } from '../../shared/scene-merge.js';
import { GAMEPLAY_BY_KEY } from '../../shared/gameplay.js';

export interface SceneMergeStats {
  added: number;
  removed: number;
  changed: number;
  kept: number;
  beatsAdded: number;
  beatsRemoved: number;
}

export interface SceneChange {
  kind: 'added' | 'removed' | 'changed';
  beat: string;
  text: string;
  prevText?: string;
}

export interface SceneMetaChange {
  label: string;
  from: string;
  to: string;
}

export interface SceneMergeResult {
  scene: Scene;
  stats: SceneMergeStats;
  changes: SceneChange[];
  /** 标题 / 时间 / 地点 / 备注 / 出场人物 / 分镜名的变化 */
  metaChanges: SceneMetaChange[];
}

/**
 * 把「整场文本」解析出来的新场景合并回旧场景（实现在 shared/scene-merge.js，前后端与 MCP 共用）：
 * - 场景 id 保留
 * - 分镜 / 行按内容锚点 + 位置配对复用 id，供历史 diff 与定位使用
 * - 没配上的分镜 / 行才生成新 id
 */
export function mergeSceneText(oldScene: Scene, nextScene: Scene): SceneMergeResult {
  return mergeSceneTextImpl(oldScene, nextScene) as SceneMergeResult;
}

/** 玩法卡摘要，用于「属性变化」展示 */
export function gameplayLabelOf(gameplay?: Scene['gameplay']): string {
  if (!gameplay) return '—';
  const type = GAMEPLAY_BY_KEY[gameplay.kind];
  if (!type) return '—';
  return gameplay.title ? `${type.label} · ${gameplay.title}` : type.label;
}
