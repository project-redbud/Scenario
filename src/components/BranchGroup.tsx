import { useState } from 'react';
import { ChevronDown, ChevronRight, GitBranch, Plus } from 'lucide-react';
import { useStore } from '../lib/store';
import type { Beat, Scene } from '../types';
import { cn, pad2 } from '../lib/utils';
import { BeatBlock } from './BeatBlock';

export function BranchGroup({
  scene,
  items,
  editing,
  sceneRoles,
}: {
  scene: Scene;
  items: Array<{ beat: Beat; index: number }>;
  editing: boolean;
  sceneRoles: Record<string, { role: string; sceneId: string }>;
}) {
  const { actions } = useStore();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const groupId = items[0]?.beat.branchGroup || '';

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addBranch = () => {
    const id = actions.addBranchBeat(scene.id, groupId);
    setExpanded((prev) => new Set(prev).add(id));
    window.setTimeout(() => {
      document.getElementById(`beat-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  return (
    <section className="scroll-mt-24 rounded-2xl border border-dashed border-line-strong bg-surface-2/30 p-2.5">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <GitBranch size={12} className="shrink-0 text-accent" />
        <span className="font-mono text-[9.5px] tracking-[0.2em] text-accent">BRANCHES</span>
        <span className="text-[10px] text-ink-4">{items.length} 个分支 · 默认折叠</span>
        {editing ? (
          <button
            type="button"
            onClick={addBranch}
            className="ml-auto inline-flex items-center gap-1 text-[10.5px] text-accent transition-colors hover:underline"
          >
            <Plus size={10} />
            添加分支
          </button>
        ) : null}
      </div>

      <div className="mt-2 space-y-1.5">
        {items.map(({ beat, index }) => {
          const open = expanded.has(beat.id);
          return (
            <div key={beat.id} className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="flex items-center gap-2 px-3 py-2">
                <span className="shrink-0 font-mono text-[9.5px] text-ink-4">{pad2(index + 1)}</span>
                {editing ? (
                  <input
                    className="field min-w-0 flex-1 !py-1 !text-[13px]"
                    value={beat.title}
                    onChange={(event) =>
                      actions.patchBeat(scene.id, beat.id, { title: event.target.value })
                    }
                    placeholder="分支名"
                    aria-label="分支名"
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink-2">
                    {beat.title || '未命名分支'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => toggle(beat.id)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] transition-colors',
                    open
                      ? 'border-accent/35 bg-accent-soft text-accent'
                      : 'border-line bg-surface text-ink-3 hover:border-accent/35 hover:text-accent',
                  )}
                  title={open ? '收起分支' : '展开分支'}
                  aria-expanded={open}
                >
                  {open ? '收起' : '点击展开'}
                  {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                </button>
              </div>
              {open ? (
                <div className="border-t border-line px-3 pb-3 pt-3">
                  <BeatBlock
                    scene={scene}
                    beat={beat}
                    index={index}
                    editing={editing}
                    sceneRoles={sceneRoles}
                    hideTitle
                    hideMove
                    hideHeader
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
