import { Fragment, useState } from 'react';
import { ChevronLeft, ChevronRight, Filter, GitBranch, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import type { Beat, LineType, Scene } from '../types';
import { characterByName, cn, pad2, uid } from '../lib/utils';
import { LineEditor, LineView } from './Line';
import { IconButton } from './ui';

const LINE_TYPES: Array<[LineType, string]> = [
  ['dialogue', '台词'],
  ['action', '动作'],
  ['narration', '旁白'],
  ['stage', '场景'],
  ['audio', '音频'],
  ['gameplay', '玩法'],
];

/** 行与行之间的细线，悬停出现「＋」，点开选类型后在该行之后插入 */
function InsertLineDivider({ onPick }: { onPick: (type: LineType) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="group/insert relative flex h-5 items-center"
      onMouseLeave={() => setOpen(false)}
    >
      <span className="h-px flex-1 bg-line/50 transition-colors group-hover/insert:bg-line" />
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="mx-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-4 opacity-60 transition-all hover:border-accent/50 hover:text-accent hover:opacity-100 group-hover/insert:opacity-100"
        title="在这一行后插入"
        aria-label="在这一行后插入新行"
      >
        <Plus size={10} />
      </button>
      <span className="h-px flex-1 bg-line/50 transition-colors group-hover/insert:bg-line" />
      {open ? (
        <div className="absolute left-1/2 top-[18px] z-30 flex -translate-x-1/2 flex-wrap gap-1 rounded-lg border border-line bg-surface p-1.5 shadow-[0_12px_30px_-16px_rgba(20,18,12,0.45)]">
          {LINE_TYPES.map(([type, label]) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setOpen(false);
                onPick(type);
              }}
              className="rounded-md px-2 py-1 text-[10.5px] text-ink-3 transition-colors hover:bg-accent-soft hover:text-accent"
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function BeatBlock({
  scene,
  beat,
  index,
  editing,
  sceneRoles,
  hideTitle,
  hideMove,
  hideHeader,
}: {
  scene: Scene;
  beat: Beat;
  index: number;
  editing: boolean;
  sceneRoles: Record<string, { role: string; sceneId: string }>;
  /** 分支内：标题已经在分支行里编辑 */
  hideTitle?: boolean;
  /** 分支内：不允许上下移动（会拆散分组） */
  hideMove?: boolean;
  /** 分支内：阅读态不再重复显示 SHOT / 标题（分支行已经有） */
  hideHeader?: boolean;
}) {
  const { script, actions, spoilerGuard } = useStore();

  const addLine = (target: Beat, type: LineType, afterId?: string) => {
    const last = target.lines[target.lines.length - 1];
    const id = actions.addLine(scene.id, target.id, type, afterId ?? last?.id);
    window.setTimeout(() => {
      const el = document.getElementById(`line-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (el) {
        const field = el.querySelector('textarea') as HTMLTextAreaElement | null;
        field?.focus();
      }
    }, 60);
  };

  const toggleBranch = () => {
    if (beat.branchGroup) {
      actions.patchBeat(scene.id, beat.id, { branchGroup: undefined });
      return;
    }
    actions.patchBeat(scene.id, beat.id, {
      branchGroup: uid('g'),
      condition: undefined,
      ...(beat.title.trim() ? {} : { title: '新分支' }),
    });
  };

  const toggleCondition = () => {
    if (beat.condition) {
      actions.patchBeat(scene.id, beat.id, { condition: undefined });
      return;
    }
    actions.patchBeat(scene.id, beat.id, {
      condition: true,
      branchGroup: undefined,
      ...(beat.title.trim() ? {} : { title: '条件' }),
    });
  };

  return (
    <section id={`beat-${beat.id}`} className="scroll-mt-24">
      {editing ? (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2 py-1.5">
          <span className="shrink-0 pl-1 font-mono text-[9px] tracking-[0.16em] text-accent">
            SHOT {pad2(index + 1)}
          </span>
          {hideTitle ? null : (
            <input
              className="field min-w-0 flex-1 !py-1 !text-[11.5px]"
              placeholder={`分镜 ${pad2(index + 1)}（可命名）`}
              value={beat.title}
              onChange={(event) =>
                actions.patchBeat(scene.id, beat.id, { title: event.target.value })
              }
            />
          )}
          <div className="flex shrink-0 items-center">
            {hideMove ? null : (
              <>
                <IconButton
                  className="!h-6 !w-6"
                  onClick={() => actions.moveBeat(scene.id, beat.id, -1)}
                  disabled={index === 0}
                  title="上移分镜"
                >
                  <ChevronLeft size={12} className="rotate-90" />
                </IconButton>
                <IconButton
                  className="!h-6 !w-6"
                  onClick={() => actions.moveBeat(scene.id, beat.id, 1)}
                  disabled={index === scene.beats.length - 1}
                  title="下移分镜"
                >
                  <ChevronRight size={12} className="rotate-90" />
                </IconButton>
              </>
            )}
            <IconButton
              className={cn('!h-6 !w-6', beat.branchGroup && '!text-accent')}
              title={beat.branchGroup ? '取消分支（变回普通分镜）' : '设为分支'}
              onClick={toggleBranch}
            >
              <GitBranch size={12} />
            </IconButton>
            {hideMove ? null : (
              <IconButton
                className={cn('!h-6 !w-6', beat.condition && '!text-[#b45309]')}
                title={beat.condition ? '取消条件（变回普通分镜）' : '设为条件分镜'}
                onClick={toggleCondition}
              >
                <Filter size={12} />
              </IconButton>
            )}
            <IconButton
              className="!h-6 !w-6 hover:!text-danger"
              title="删除分镜"
              onClick={() => {
                if (!window.confirm(`删除分镜「${beat.title || `分镜 ${index + 1}`}」？`)) return;
                actions.removeBeat(scene.id, beat.id);
              }}
            >
              <Trash2 size={12} />
            </IconButton>
          </div>
        </div>
      ) : hideHeader ? null : (
        <div className="flex items-center gap-3">
          <span className="shrink-0 font-mono text-[9px] tracking-[0.2em] text-accent">
            SHOT {pad2(index + 1)}
          </span>
          {beat.title ? (
            <span className="shrink-0 text-[11px] tracking-[0.06em] text-ink-2">{beat.title}</span>
          ) : null}
          <span className="h-px flex-1 bg-line" />
          <span className="shrink-0 font-mono text-[8.5px] text-ink-4">
            {pad2(beat.lines.length)} LINES
          </span>
        </div>
      )}

      <div className={cn('mt-4', editing ? 'space-y-2' : 'space-y-3')}>
        {beat.lines.map((line, lineIndex) => (
          <Fragment key={line.id}>
            {editing ? (
              <LineEditor
                line={line}
                index={lineIndex}
                total={beat.lines.length}
                sceneId={scene.id}
                beatId={beat.id}
                cast={scene.cast}
              />
            ) : (
              <LineView
                line={line}
                character={characterByName(script, line.speaker)}
                sceneRole={sceneRoles[line.speaker]?.role}
                guard={spoilerGuard}
              />
            )}
            {editing ? (
              <InsertLineDivider onPick={(type) => addLine(beat, type, line.id)} />
            ) : null}
          </Fragment>
        ))}
        {!editing && beat.lines.length === 0 ? (
          <p className="text-[11.5px] text-ink-4">（本镜暂无内容）</p>
        ) : null}
        {editing && beat.lines.length === 0 ? (
          <p className="text-[10.5px] text-ink-4">空分镜 · 从下面添加第一行</p>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[8px] tracking-[0.18em] text-ink-4">ADD</span>
          {(
            [
              ['dialogue', '台词'],
              ['action', '动作'],
              ['narration', '旁白'],
              ['stage', '场景'],
              ['audio', '音频'],
              ['gameplay', '玩法'],
            ] as const
          ).map(([type, label]) => (
            <button
              key={type}
              type="button"
              onClick={() => addLine(beat, type)}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[10.5px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <Plus size={9} />
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
