import { useEffect, useMemo, useState } from 'react';
import type { Character } from '../types';
import { fetchProjectCharacters, fetchScript } from '../lib/api';
import { buildMatrix, type ScriptWithId } from '../lib/analysis';
import { href, navigate } from '../lib/hooks';
import { tint } from '../lib/utils';
import { useWorkspace } from '../lib/workspace';
import { Avatar, Modal, ModalHeader } from './ui';

export function MatrixDialog({
  open,
  onClose,
  projectId,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
}) {
  const { findProject } = useWorkspace();
  const [scripts, setScripts] = useState<ScriptWithId[] | null>(null);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setScripts(null);
    setError('');
    (async () => {
      const ref = findProject(projectId);
      if (!ref) return;
      try {
        const list: ScriptWithId[] = [];
        for (const entry of ref.project.scripts || []) {
          const script = await fetchScript(entry.id);
          list.push({ ...script, id: entry.id });
        }
        const result = await fetchProjectCharacters(projectId).catch(() => ({
          characters: [] as Character[],
          stats: {},
        }));
        if (!alive) return;
        setScripts(list);
        setCharacters(result.characters);
      } catch (err) {
        if (alive) {
          setScripts([]);
          setError(err instanceof Error ? err.message : '读取失败');
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, findProject, projectId]);

  const matrix = useMemo(() => {
    const list = scripts || [];
    const scoped = filter ? list.filter((script) => script.id === filter) : list;
    return buildMatrix(scoped, characters);
  }, [scripts, characters, filter]);

  const groups = useMemo(() => {
    const runs: Array<{ scriptId: string; title: string; count: number }> = [];
    for (const column of matrix.columns) {
      const last = runs[runs.length - 1];
      if (last && last.scriptId === column.scriptId) last.count += 1;
      else runs.push({ scriptId: column.scriptId, title: column.scriptTitle, count: 1 });
    }
    return runs;
  }, [matrix.columns]);

  const openScene = (column: (typeof matrix.columns)[number]) => {
    onClose();
    navigate(href.scene(column.scriptId, column.sceneId));
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[1100px]" label="角色出场矩阵">
      <ModalHeader
        title="角色出场矩阵"
        desc="行是角色、列是场次，格子里的数字是该场的台词数；点格子跳到该场。"
        onClose={onClose}
      />
      <div className="px-5 py-4">
        {error ? (
          <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[11.5px] text-danger">
            {error}
          </p>
        ) : null}

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="field !py-1.5 !text-[11px]"
            aria-label="按剧本筛选"
          >
            <option value="">全部剧本</option>
            {(scripts || []).map((script) => (
              <option key={script.id} value={script.id}>
                {script.meta.title || '未命名剧本'}
              </option>
            ))}
          </select>
          <span className="font-mono text-[9.5px] text-ink-4">
            {matrix.rows.length} 角色 × {matrix.columns.length} 场
          </span>
        </div>

        {scripts === null ? (
          <p className="py-10 text-center text-[11.5px] text-ink-4">读取剧本中…</p>
        ) : matrix.columns.length === 0 ? (
          <p className="py-10 text-center text-[11.5px] text-ink-4">还没有场次。</p>
        ) : (
          <div className="max-h-[58vh] overflow-auto rounded-xl border border-line">
            <table className="border-separate border-spacing-0 text-[10px]">
              <thead>
                <tr>
                  <th
                    className="sticky left-0 top-0 z-30 w-[168px] border-b border-r border-line bg-surface px-2 py-1.5 text-left font-mono text-[9px] font-normal tracking-[0.18em] text-ink-4"
                    rowSpan={2}
                  >
                    角色 / 场次
                  </th>
                  {groups.map((group) => (
                    <th
                      key={group.scriptId}
                      colSpan={group.count}
                      className="sticky top-0 z-20 border-b border-r border-line bg-surface px-2 py-1 text-left text-[10px] font-medium text-ink-3"
                    >
                      <span className="truncate">{group.title}</span>
                    </th>
                  ))}
                </tr>
                <tr>
                  {matrix.columns.map((column) => (
                    <th
                      key={column.key}
                      title={`${column.scriptTitle} · 第 ${column.index} 场 ${column.sceneTitle}`}
                      className="sticky top-[26px] z-20 w-[34px] border-b border-r border-line bg-surface px-1 py-1 text-center font-mono text-[8.5px] font-normal text-ink-4"
                    >
                      {String(column.index).padStart(2, '0')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map((row) => (
                  <tr key={row.character.id}>
                    <th className="sticky left-0 z-10 border-b border-r border-line bg-surface px-2 py-1.5 text-left font-normal">
                      <span className="flex items-center gap-1.5">
                        <Avatar
                          name={row.character.name}
                          color={row.character.color}
                          size={16}
                        />
                        <span className="truncate text-[11px] text-ink-2">
                          {row.character.name}
                        </span>
                        <span className="ml-auto font-mono text-[8.5px] text-ink-4">
                          {row.total}
                        </span>
                      </span>
                    </th>
                    {matrix.columns.map((column, index) => {
                      const count = row.cells[index];
                      return (
                        <td
                          key={column.key}
                          className="border-b border-r border-line p-0 text-center"
                        >
                          <button
                            type="button"
                            onClick={() => openScene(column)}
                            title={`${row.character.name} · ${column.sceneTitle}：${count} 句`}
                            className="h-7 w-[34px] font-mono text-[9px] text-ink-3 transition-colors hover:ring-1 hover:ring-accent/40"
                            style={
                              count
                                ? { background: tint(row.character.color, Math.min(0.1 + count * 0.12, 0.7)) }
                                : undefined
                            }
                          >
                            {count || ''}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}
