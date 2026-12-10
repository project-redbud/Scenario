import type { CooccurrencePair, Relation, RelationDirection } from '../types';

export interface RelationTypeDef {
  key: string;
  label: string;
  color: string;
  /** 该类型的默认方向；每条边可单独覆盖 */
  direction: RelationDirection;
}

/** 关系类型注册表：方向按类型声明，不全局一刀切 */
export const RELATION_TYPES: RelationTypeDef[] = [
  { key: 'mentor', label: '师徒', color: '#2f6feb', direction: 'directed' },
  { key: 'ally', label: '同伴', color: '#0f9488', direction: 'symmetric' },
  { key: 'family', label: '家人', color: '#a16207', direction: 'symmetric' },
  { key: 'lover', label: '恋人', color: '#db2777', direction: 'mutual' },
  { key: 'enemy', label: '敌对', color: '#b91c1c', direction: 'symmetric' },
  { key: 'rival', label: '对手', color: '#8b5cf6', direction: 'mutual' },
  { key: 'serve', label: '从属', color: '#0284c7', direction: 'directed' },
  { key: 'use', label: '利用', color: '#64748b', direction: 'directed' },
  { key: 'custom', label: '其他', color: '#7a6a58', direction: 'directed' },
];

export const RELATION_TYPE_MAP = new Map(RELATION_TYPES.map((type) => [type.key, type]));

export function relationType(key: string): RelationTypeDef {
  return RELATION_TYPE_MAP.get(key) || RELATION_TYPES[RELATION_TYPES.length - 1];
}

export const DIRECTION_LABEL: Record<RelationDirection, string> = {
  directed: '单向 →',
  symmetric: '对称 —',
  mutual: '双向 ↔',
};

export interface GraphNode {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
}

/**
 * 简易力导向布局（确定性：环形初值 + 迭代，无随机）。
 * 兼容同一对角色之间的多条边：弹簧只按最少连接算一次。
 */
export function layoutGraph(
  nodes: Array<{ id: string; name: string; color: string }>,
  edges: Array<{ a: string; b: string }>,
  width: number,
  height: number,
): GraphNode[] {
  const count = nodes.length;
  if (!count) return [];
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.32;
  const points = nodes.map((node, index) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return {
      ...node,
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
    };
  });
  const byId = new Map(points.map((point) => [point.id, point]));
  const springs: Array<{ a: (typeof points)[number]; b: (typeof points)[number] }> = [];
  const seen = new Set<string>();
  for (const edge of edges) {
    if (!byId.has(edge.a) || !byId.has(edge.b)) continue;
    const key = [edge.a, edge.b].sort().join('\u0000');
    if (seen.has(key)) continue;
    seen.add(key);
    springs.push({ a: byId.get(edge.a)!, b: byId.get(edge.b)! });
  }

  for (let step = 0; step < 240; step += 1) {
    // 斥力
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        const a = points[i];
        const b = points[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) {
          dx = 0.01;
          dy = 0.01;
          dist = 0.01;
        }
        const force = 2600 / (dist * dist);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }
    // 弹簧
    for (const spring of springs) {
      const dx = spring.b.x - spring.a.x;
      const dy = spring.b.y - spring.a.y;
      const dist = Math.max(0.01, Math.hypot(dx, dy));
      const target = 150;
      const force = (dist - target) * 0.012;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      spring.a.vx += fx;
      spring.a.vy += fy;
      spring.b.vx -= fx;
      spring.b.vy -= fy;
    }
    // 向心 + 阻尼 + 边界
    for (const point of points) {
      point.vx += (cx - point.x) * 0.0025;
      point.vy += (cy - point.y) * 0.0025;
      point.vx *= 0.82;
      point.vy *= 0.82;
      point.x = Math.min(width - 48, Math.max(48, point.x + point.vx));
      point.y = Math.min(height - 52, Math.max(52, point.y + point.vy));
    }
  }

  return points.map(({ id, name, color, x, y }) => ({ id, name, color, x, y }));
}

/** 同一对角色之间的多条边：按序号给出垂直偏移，画成弧线 */
export function edgeOffset(index: number, total: number): number {
  if (total <= 1) return 0;
  return (index - (total - 1) / 2) * 26;
}

/** pair 是否已有正式关系（任一类型） */
export function hasFormalRelation(relations: Relation[], a: string, b: string): boolean {
  return relations.some(
    (relation) =>
      (relation.from === a && relation.to === b) || (relation.from === b && relation.to === a),
  );
}

export function candidatePairs(relations: Relation[], pairs: CooccurrencePair[]): CooccurrencePair[] {
  return pairs.filter((pair) => !hasFormalRelation(relations, pair.a, pair.b));
}
