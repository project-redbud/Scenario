import { useEffect, useMemo, useState } from 'react';
import { Link2, Loader2, Plus, Trash2, X } from 'lucide-react';
import type { Character, CooccurrencePair, Relation, RelationDirection } from '../types';
import {
  fetchProjectCharacters,
  fetchProjectRelations,
  fetchRelationCooccurrence,
  saveProjectRelations,
} from '../lib/api';
import {
  DIRECTION_LABEL,
  RELATION_TYPES,
  candidatePairs,
  edgeOffset,
  layoutGraph,
  relationType,
} from '../lib/relations';
import { Modal, ModalHeader, useToast } from './ui';

const W = 880;
const H = 540;

type Selection = { kind: 'relation'; id: string } | { kind: 'candidate'; key: string } | null;

export function RelationGraphDialog({
  open,
  onClose,
  projectId,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
}) {
  const toast = useToast();
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [relations, setRelations] = useState<Relation[]>([]);
  const [pairs, setPairs] = useState<CooccurrencePair[]>([]);
  const [showCandidates, setShowCandidates] = useState(true);
  const [selected, setSelected] = useState<Selection>(null);
  const [adding, setAdding] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    from: '',
    to: '',
    type: 'ally',
    direction: 'symmetric' as RelationDirection,
    strength: 60,
    confidence: 1,
    note: '',
  });

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setCharacters(null);
    setSelected(null);
    setAdding(false);
    setError('');
    (async () => {
      try {
        const [chars, rels, co] = await Promise.all([
          fetchProjectCharacters(projectId),
          fetchProjectRelations(projectId),
          fetchRelationCooccurrence(projectId),
        ]);
        if (!alive) return;
        setCharacters(chars.characters);
        setRelations(rels);
        setPairs(co.pairs);
      } catch (err) {
        if (alive) {
          setCharacters([]);
          setError(err instanceof Error ? err.message : '读取关系失败');
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, projectId]);

  const candidates = useMemo(() => candidatePairs(relations, pairs), [relations, pairs]);
  const visibleCandidates = showCandidates ? candidates : [];

  const nodes = useMemo(() => {
    const chars = characters || [];
    const edges = [
      ...relations.map((relation) => ({ a: relation.from, b: relation.to })),
      ...visibleCandidates.map((pair) => ({ a: pair.a, b: pair.b })),
    ];
    return layoutGraph(
      chars.map((character) => ({
        id: character.id,
        name: character.name,
        color: character.color,
      })),
      edges,
      W,
      H,
    );
  }, [characters, relations, visibleCandidates]);

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const nameById = useMemo(
    () => new Map((characters || []).map((character) => [character.id, character.name])),
    [characters],
  );

  const pairGroups = useMemo(() => {
    const groups = new Map<string, Relation[]>();
    for (const relation of relations) {
      const key = [relation.from, relation.to].sort().join('|');
      const list = groups.get(key) || [];
      list.push(relation);
      groups.set(key, list);
    }
    return groups;
  }, [relations]);

  const persist = async (next: Relation[]) => {
    setSaving(true);
    try {
      const saved = await saveProjectRelations(projectId, next);
      setRelations(saved);
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openAdd = (pair?: CooccurrencePair) => {
    const first = characters?.[0]?.id || '';
    const second = characters?.[1]?.id || '';
    setAdding(true);
    setSelected(null);
    setForm({
      from: pair?.a || first,
      to: pair?.b || second,
      type: pair ? 'ally' : 'ally',
      direction: 'symmetric',
      strength: pair ? Math.min(100, 30 + pair.count * 8) : 60,
      confidence: pair ? 0.6 : 1,
      note: '',
    });
  };

  const submitAdd = async () => {
    if (!form.from || !form.to || form.from === form.to) {
      toast('请选择两个不同的角色', 'error');
      return;
    }
    const draft: Relation = {
      id: '',
      from: form.from,
      to: form.to,
      type: form.type,
      direction: form.direction,
      strength: form.strength,
      confidence: form.confidence,
      evidence: [],
      note: form.note,
    };
    if (await persist([...relations, draft])) {
      setAdding(false);
      toast('关系已保存');
    }
  };

  const confirmCandidate = async (pair: CooccurrencePair) => {
    const draft: Relation = {
      id: '',
      from: pair.a,
      to: pair.b,
      type: form.type,
      direction: form.direction,
      strength: Math.min(100, 30 + pair.count * 8),
      confidence: 0.6,
      evidence: pair.scenes.slice(0, 5).map((scene) => ({
        kind: 'scene' as const,
        scriptId: scene.scriptId,
        sceneId: scene.sceneId,
        lineId: '',
        note: scene.sceneTitle,
      })),
      note: '',
    };
    if (await persist([...relations, draft])) {
      setSelected(null);
      toast('已确认为正式关系');
    }
  };

  const updateRelation = async (relation: Relation, patch: Partial<Relation>) => {
    await persist(
      relations.map((item) => (item.id === relation.id ? { ...item, ...patch } : item)),
    );
  };

  const removeRelation = async (relation: Relation) => {
    if (await persist(relations.filter((item) => item.id !== relation.id))) {
      setSelected(null);
      toast('关系已删除');
    }
  };

  const selectedRelation =
    selected?.kind === 'relation'
      ? relations.find((relation) => relation.id === selected.id) || null
      : null;
  const selectedCandidate =
    selected?.kind === 'candidate'
      ? candidates.find((pair) => `${pair.a}|${pair.b}` === selected.key) || null
      : null;

  const dimmed = (id: string) => Boolean(selected && selected.kind === 'relation' && id !== selectedRelation?.from && id !== selectedRelation?.to);

  return (
    <Modal open={open} onClose={onClose} width="max-w-[1180px]" label="角色关系图">
      <ModalHeader
        title="角色关系图"
        desc="实线是确认关系，虚线是只同场出现过的候选；方向、颜色、粗细、透明度分别表示类型、方向、亲疏与置信度。"
        onClose={onClose}
      />
      <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row">
        <div className="min-w-0 flex-1">
          {error ? (
            <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[11.5px] text-danger">
              {error}
            </p>
          ) : null}
          {characters === null ? (
            <div className="flex h-[420px] items-center justify-center text-[11.5px] text-ink-4">
              <Loader2 size={16} className="mr-2 animate-spin" />
              读取角色与共现…
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-xl border border-line bg-surface-2/40">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="block h-auto w-full select-none"
                role="img"
                aria-label="角色关系图"
              >
                <defs>
                  {RELATION_TYPES.map((type) => (
                    <marker
                      key={type.key}
                      id={`arrow-${type.key}`}
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 0 L 10 5 L 0 10 z" fill={type.color} />
                    </marker>
                  ))}
                </defs>
                <g transform={`translate(${W / 2} ${H / 2}) scale(${zoom}) translate(${-W / 2} ${-H / 2})`}>
                  {visibleCandidates.map((pair) => {
                    const a = nodeById.get(pair.a);
                    const b = nodeById.get(pair.b);
                    if (!a || !b) return null;
                    const active =
                      selected?.kind === 'candidate' && selected.key === `${pair.a}|${pair.b}`;
                    return (
                      <g key={`c-${pair.a}-${pair.b}`}>
                        <line
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={active ? '#b45309' : '#9a9384'}
                          strokeWidth={active ? 2 : 1.2}
                          strokeDasharray="4 5"
                          opacity={active ? 0.9 : 0.45}
                        />
                        <text
                          x={(a.x + b.x) / 2}
                          y={(a.y + b.y) / 2 - 4}
                          textAnchor="middle"
                          className="cursor-pointer"
                          fontSize="9"
                          fill="#8d8578"
                          onClick={() =>
                            setSelected({ kind: 'candidate', key: `${pair.a}|${pair.b}` })
                          }
                        >
                          {pair.count} 场
                        </text>
                      </g>
                    );
                  })}

                  {[...pairGroups.entries()].map(([key, group]) =>
                    group.map((relation, index) => {
                      const a = nodeById.get(relation.from);
                      const b = nodeById.get(relation.to);
                      if (!a || !b) return null;
                      const type = relationType(relation.type);
                      const offset = edgeOffset(index, group.length);
                      const mx = (a.x + b.x) / 2;
                      const my = (a.y + b.y) / 2;
                      const dx = b.x - a.x;
                      const dy = b.y - a.y;
                      const length = Math.max(1, Math.hypot(dx, dy));
                      const cx = mx + (-dy / length) * offset;
                      const cy = my + (dx / length) * offset;
                      const active = selected?.kind === 'relation' && selected.id === relation.id;
                      const width = 1.4 + (relation.strength / 100) * 3.2;
                      const opacity = 0.25 + relation.confidence * 0.7;
                      return (
                        <g key={relation.id}>
                          <path
                            d={`M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`}
                            fill="none"
                            stroke={type.color}
                            strokeWidth={active ? width + 1.2 : width}
                            opacity={active ? 1 : opacity}
                            markerEnd={
                              relation.direction === 'directed' ||
                              relation.direction === 'mutual'
                                ? `url(#arrow-${type.key})`
                                : undefined
                            }
                            markerStart={
                              relation.direction === 'mutual'
                                ? `url(#arrow-${type.key})`
                                : undefined
                            }
                            className="cursor-pointer"
                            onClick={() =>
                              setSelected({ kind: 'relation', id: relation.id })
                            }
                          />
                          <text
                            x={cx}
                            y={cy - 4}
                            textAnchor="middle"
                            fontSize="9"
                            fill={type.color}
                            opacity={active ? 1 : 0.8}
                            className="cursor-pointer"
                            onClick={() =>
                              setSelected({ kind: 'relation', id: relation.id })
                            }
                          >
                            {type.label}
                          </text>
                        </g>
                      );
                    }),
                  )}

                  {nodes.map((node) => {
                    const active =
                      (selected?.kind === 'relation' &&
                        (selectedRelation?.from === node.id || selectedRelation?.to === node.id)) ||
                      (selected?.kind === 'candidate' &&
                        (selectedCandidate?.a === node.id || selectedCandidate?.b === node.id));
                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x} ${node.y})`}
                        opacity={dimmed(node.id) ? 0.35 : 1}
                      >
                        <circle
                          r={active ? 25 : 22}
                          fill={node.color}
                          stroke={active ? '#1f2937' : '#ffffff'}
                          strokeWidth={active ? 2.5 : 2}
                        />
                        <text
                          textAnchor="middle"
                          dy="4.5"
                          fontSize="12"
                          fontWeight="600"
                          fill="#ffffff"
                        >
                          {node.name.slice(0, 1)}
                        </text>
                        <text
                          textAnchor="middle"
                          y="40"
                          fontSize="10.5"
                          fill="#5f5a50"
                        >
                          {node.name}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>

              <div className="absolute left-3 top-3 flex items-center gap-1 rounded-lg border border-line bg-surface/90 px-1.5 py-1 text-[10px] text-ink-3 backdrop-blur">
                <button
                  type="button"
                  onClick={() => setZoom((value) => Math.max(0.6, value - 0.15))}
                  className="px-1 hover:text-ink"
                  aria-label="缩小"
                >
                  −
                </button>
                <span className="font-mono text-[9px]">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((value) => Math.min(2.2, value + 0.15))}
                  className="px-1 hover:text-ink"
                  aria-label="放大"
                >
                  ＋
                </button>
              </div>

              <label className="absolute right-3 top-3 flex items-center gap-1.5 rounded-lg border border-line bg-surface/90 px-2 py-1 text-[10px] text-ink-3 backdrop-blur">
                <input
                  type="checkbox"
                  checked={showCandidates}
                  onChange={(event) => setShowCandidates(event.target.checked)}
                />
                显示共现候选
              </label>
            </div>
          )}
        </div>

        <aside className="w-full shrink-0 rounded-xl border border-line bg-surface p-3 lg:w-[300px]">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-ink">关系</span>
            <button
              type="button"
              onClick={() => (adding ? setAdding(false) : openAdd())}
              className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[10px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent"
            >
              {adding ? <X size={10} /> : <Plus size={10} />}
              {adding ? '取消' : '新增'}
            </button>
          </div>
          <p className="mt-1 font-mono text-[9px] text-ink-4">
            {relations.length} 确认 · {candidates.length} 候选
          </p>

          {adding ? (
            <div className="mt-3 space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={form.from}
                  onChange={(event) => setForm({ ...form, from: event.target.value })}
                  className="field !py-1 !text-[10.5px]"
                  aria-label="起点角色"
                >
                  {(characters || []).map((character) => (
                    <option key={character.id} value={character.id}>
                      {character.name}
                    </option>
                  ))}
                </select>
                <select
                  value={form.to}
                  onChange={(event) => setForm({ ...form, to: event.target.value })}
                  className="field !py-1 !text-[10.5px]"
                  aria-label="终点角色"
                >
                  {(characters || []).map((character) => (
                    <option key={character.id} value={character.id}>
                      {character.name}
                    </option>
                  ))}
                </select>
              </div>
              <select
                value={form.type}
                onChange={(event) => {
                  const type = relationType(event.target.value);
                  setForm({ ...form, type: type.key, direction: type.direction });
                }}
                className="field !py-1 !text-[10.5px]"
                aria-label="关系类型"
              >
                {RELATION_TYPES.map((type) => (
                  <option key={type.key} value={type.key}>
                    {type.label}（{DIRECTION_LABEL[type.direction]}）
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-[10px] text-ink-4">
                方向
                <select
                  value={form.direction}
                  onChange={(event) =>
                    setForm({ ...form, direction: event.target.value as RelationDirection })
                  }
                  className="field !py-1 !text-[10.5px]"
                >
                  {(['directed', 'symmetric', 'mutual'] as RelationDirection[]).map((value) => (
                    <option key={value} value={value}>
                      {DIRECTION_LABEL[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[10px] text-ink-4">
                亲疏 {form.strength}
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={form.strength}
                  onChange={(event) => setForm({ ...form, strength: Number(event.target.value) })}
                  className="mt-1 w-full"
                />
              </label>
              <label className="block text-[10px] text-ink-4">
                置信度 {form.confidence.toFixed(2)}
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={form.confidence}
                  onChange={(event) =>
                    setForm({ ...form, confidence: Number(event.target.value) })
                  }
                  className="mt-1 w-full"
                />
              </label>
              <input
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                placeholder="备注（可选）"
                className="field !py-1 !text-[10.5px]"
              />
              <button
                type="button"
                disabled={saving}
                onClick={() => void submitAdd()}
                className="w-full rounded-md bg-accent px-2 py-1.5 text-[11px] text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                保存关系
              </button>
            </div>
          ) : selectedRelation ? (
            <div className="mt-3 space-y-2">
              <div className="text-[11.5px] font-medium text-ink">
                {nameById.get(selectedRelation.from)} {DIRECTION_LABEL[selectedRelation.direction]}{' '}
                {nameById.get(selectedRelation.to)}
              </div>
              <select
                value={selectedRelation.type}
                onChange={(event) => {
                  const type = relationType(event.target.value);
                  void updateRelation(selectedRelation, {
                    type: type.key,
                    direction: type.direction,
                  });
                }}
                className="field !py-1 !text-[10.5px]"
                aria-label="关系类型"
              >
                {RELATION_TYPES.map((type) => (
                  <option key={type.key} value={type.key}>
                    {type.label}
                  </option>
                ))}
              </select>
              <label className="block text-[10px] text-ink-4">
                亲疏 {selectedRelation.strength}
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={selectedRelation.strength}
                  onChange={(event) =>
                    void updateRelation(selectedRelation, {
                      strength: Number(event.target.value),
                    })
                  }
                  className="mt-1 w-full"
                />
              </label>
              <label className="block text-[10px] text-ink-4">
                置信度 {selectedRelation.confidence.toFixed(2)}
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedRelation.confidence}
                  onChange={(event) =>
                    void updateRelation(selectedRelation, {
                      confidence: Number(event.target.value),
                    })
                  }
                  className="mt-1 w-full"
                />
              </label>
              <p className="text-[9.5px] leading-relaxed text-ink-4">
                证据 {selectedRelation.evidence.length} 条
                {selectedRelation.evidence[0]?.note
                  ? ` · ${selectedRelation.evidence[0].note}`
                  : ''}
              </p>
              {selectedRelation.note ? (
                <p className="text-[10px] text-ink-3">{selectedRelation.note}</p>
              ) : null}
              <button
                type="button"
                disabled={saving}
                onClick={() => void removeRelation(selectedRelation)}
                className="inline-flex items-center gap-1 text-[10px] text-danger transition-opacity hover:opacity-80"
              >
                <Trash2 size={10} />
                删除这条关系
              </button>
            </div>
          ) : selectedCandidate ? (
            <div className="mt-3 space-y-2">
              <div className="text-[11.5px] font-medium text-ink">
                {selectedCandidate.nameA} · {selectedCandidate.nameB}
              </div>
              <p className="text-[10px] text-ink-4">
                同场 {selectedCandidate.count} 次：
                {selectedCandidate.scenes
                  .slice(0, 3)
                  .map((scene) => scene.sceneTitle || scene.sceneTitle)
                  .join('、')}
              </p>
              <p className="text-[9.5px] leading-relaxed text-ink-4">
                共现只是证据，不自动成为正式关系；确认时需要类型、方向、亲疏与置信度。
              </p>
              <select
                value={form.type}
                onChange={(event) => {
                  const type = relationType(event.target.value);
                  setForm({ ...form, type: type.key, direction: type.direction });
                }}
                className="field !py-1 !text-[10.5px]"
                aria-label="确认关系类型"
              >
                {RELATION_TYPES.map((type) => (
                  <option key={type.key} value={type.key}>
                    {type.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={saving}
                onClick={() => void confirmCandidate(selectedCandidate)}
                className="w-full rounded-md bg-accent px-2 py-1.5 text-[11px] text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                确认为正式关系
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="space-y-1">
                {RELATION_TYPES.filter((type) => type.key !== 'custom').map((type) => (
                  <div key={type.key} className="flex items-center gap-1.5 text-[10px] text-ink-3">
                    <span
                      className="inline-block h-0.5 w-5 rounded"
                      style={{ background: type.color }}
                    />
                    {type.label}
                    <span className="text-[9px] text-ink-4">{DIRECTION_LABEL[type.direction]}</span>
                  </div>
                ))}
              </div>
              <p className="border-t border-line pt-2 text-[9.5px] leading-relaxed text-ink-4">
                点角色或连线查看详情；虚线是「只同场出现过」的候选，确认后才成为实线。
              </p>
              <button
                type="button"
                onClick={() => openAdd()}
                className="inline-flex items-center gap-1 text-[10px] text-accent hover:underline"
              >
                <Link2 size={10} />
                手动新增一条关系
              </button>
            </div>
          )}
        </aside>
      </div>
    </Modal>
  );
}
