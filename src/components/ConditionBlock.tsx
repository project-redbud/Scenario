import { useState } from 'react';
import { ChevronDown, ChevronRight, Filter } from 'lucide-react';
import { useStore } from '../lib/store';
import type { Beat, Scene } from '../types';
import { cn } from '../lib/utils';
import { BeatBlock } from './BeatBlock';

export function ConditionBlock({
  scene,
  beat,
  index,
  editing,
  sceneRoles,
}: {
  scene: Scene;
  beat: Beat;
  index: number;
  editing: boolean;
  sceneRoles: Record<string, { role: string; sceneId: string }>;
}) {
  const { actions } = useStore();
  const [open, setOpen] = useState(false);

  return (
    <section className="scroll-mt-24 rounded-2xl border border-dashed border-line-strong bg-surface-2/30 p-2.5">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <Filter size={12} className="shrink-0 text-[#b45309]" />
        <span className="font-mono text-[9.5px] tracking-[0.2em] text-[#b45309]">CONDITION</span>
        <span className="text-[10px] text-ink-4">满足条件才播放 · 默认折叠</span>
      </div>

      <div className="mt-2 overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="shrink-0 rounded bg-[#b45309]/10 px-1.5 py-[2px] font-mono text-[9.5px] tracking-[0.14em] text-[#b45309]">
            条件
          </span>
          {editing ? (
            <input
              className="field min-w-0 flex-1 !py-1 !text-[13px]"
              value={beat.title}
              onChange={(event) =>
                actions.patchBeat(scene.id, beat.id, { title: event.target.value })
              }
              placeholder="例如：若持有证词 / 好感 ≥ 3"
              aria-label="条件"
            />
          ) : (
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink-2">
              {beat.title || '未命名条件'}
            </span>
          )}
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] transition-colors',
              open
                ? 'border-[#b45309]/35 bg-[#b45309]/10 text-[#b45309]'
                : 'border-line bg-surface text-ink-3 hover:border-[#b45309]/35 hover:text-[#b45309]',
            )}
            title={open ? '收起条件分镜' : '展开条件分镜'}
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
              hideHeader
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
