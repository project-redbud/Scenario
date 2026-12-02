import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { serializeScript } from '../../shared/parser.js';
import { fetchBackup, fetchBackups, restoreBackup, type BackupInfo } from '../lib/api';
import { diffScripts, inlineDiff, type ChangeKind, type LineDiff, type ScriptDiff } from '../lib/diff';
import { useStore } from '../lib/store';
import { useWorkspace } from '../lib/workspace';
import type { Gameplay, LineType, Script } from '../types';
import { gameplayDiffText, gameplaySummary } from '../../shared/gameplay.js';
import { cn, scriptStats } from '../lib/utils';
import { Button, Chip, Modal, ModalHeader, useToast } from './ui';

interface Preview {
  file: string;
  size: number;
  updatedAt: string;
  script: Script;
}

type Mode = 'preview' | 'diff';

const TYPE_LABEL: Record<LineType, string> = {
  gameplay: '玩法',
  dialogue: '台词',
  action: '动作',
  narration: '旁白',
  stage: '场景',
  audio: '音频',
};

const CHANGE_STYLE: Record<Exclude<ChangeKind, 'same'>, { label: string; className: string }> = {
  added: { label: '新增', className: 'bg-[#15803d]/10 text-[#15803d] dark:text-[#7ddba4]' },
  removed: { label: '删除', className: 'bg-danger/10 text-danger' },
  changed: { label: '修改', className: 'bg-[#b45309]/10 text-[#b45309] dark:text-[#f0b357]' },
};

/** 保存可能连续发生在同一分钟，历史列表要精确到秒 */
function formatBackupTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function ChangeTag({ kind }: { kind: ChangeKind }) {
  if (kind === 'same') return null;
  const style = CHANGE_STYLE[kind];
  return (
    <span
      className={cn(
        'shrink-0 rounded px-1.5 py-[1px] font-mono text-[8.5px] leading-[1.6]',
        style.className,
      )}
    >
      {style.label}
    </span>
  );
}

function Inline({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => inlineDiff(before, after), [before, after]);
  if (!before && !after) return <span className="text-ink-4">（空）</span>;
  return (
    <span className="break-words">
      {parts.map((part, index) =>
        part.type === 'same' ? (
          <span key={index}>{part.text}</span>
        ) : part.type === 'del' ? (
          <del
            key={index}
            className="rounded-[2px] bg-danger/10 px-0.5 text-danger/85 decoration-danger/40"
          >
            {part.text}
          </del>
        ) : (
          <ins
            key={index}
            className="rounded-[2px] bg-[#15803d]/12 px-0.5 text-[#15803d] no-underline dark:bg-[#7ddba4]/15 dark:text-[#7ddba4]"
          >
            {part.text}
          </ins>
        ),
      )}
    </span>
  );
}

function lineBody(line: { speaker: string; cue: string; text: string; gameplay?: Gameplay }): string {
  if (line.gameplay) return gameplaySummary(line.gameplay) || '玩法';
  const body = line.text || '';
  const cue = line.cue ? `（${line.cue}）` : '';
  return `${cue}${body}`;
}

function DiffLine({ item }: { item: LineDiff }) {
  if (item.kind === 'added' || item.kind === 'removed') {
    const line = (item.next || item.prev)!;
    const removed = item.kind === 'removed';
    return (
      <div
        className={cn(
          'flex items-start gap-2 rounded-md px-2 py-1 text-[11.5px] leading-[1.8]',
          removed ? 'bg-danger/[0.05]' : 'bg-[#15803d]/[0.05]',
        )}
      >
        <span className={cn('mt-[1px] w-3 shrink-0 font-mono', removed ? 'text-danger' : 'text-[#15803d] dark:text-[#7ddba4]')}>
          {removed ? '−' : '+'}
        </span>
        {line.speaker ? (
          <span className={cn('shrink-0 font-medium text-ink-2', removed && 'line-through opacity-70')}>
            {line.speaker}
          </span>
        ) : null}
        <span className={cn('min-w-0 flex-1 break-words text-ink-2', removed && 'text-ink-3 line-through')}>
          {lineBody(line) || '（空行）'}
        </span>
      </div>
    );
  }

  const prev = item.prev!;
  const next = item.next!;
  return (
    <div className="rounded-md bg-[#b45309]/[0.04] px-2 py-1.5 text-[11.5px] leading-[1.8]">
      <div className="flex items-start gap-2">
        <span className="mt-[1px] w-3 shrink-0 font-mono text-[#b45309] dark:text-[#f0b357]">~</span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-medium text-ink">
              {next.speaker || (next.type === 'narration' ? '旁白' : '无说话人')}
            </span>
            {item.fields.includes('speaker') ? (
              <span className="text-[10.5px] text-ink-4">
                说话人：<span className="line-through">{prev.speaker || '—'}</span> → {next.speaker || '—'}
              </span>
            ) : null}
            {item.fields.includes('type') ? (
              <span className="text-[10.5px] text-ink-4">
                类型：{TYPE_LABEL[prev.type] || prev.type} → {TYPE_LABEL[next.type] || next.type}
              </span>
            ) : null}
            {item.fields.includes('display') ? (
              <span className="text-[10.5px] text-ink-4">
                显示为：<span className="line-through">{prev.display || '—'}</span> → {next.display || '—'}
              </span>
            ) : null}
            {item.fields.includes('src') ? (
              <span className="text-[10.5px] text-ink-4">
                音频：<span className="line-through">{prev.src || '未绑定'}</span> → {next.src || '未绑定'}
              </span>
            ) : null}
            {item.fields.includes('gameplay') ? (
              <span className="text-[10.5px] text-ink-4">
                玩法：{gameplayDiffText(prev.gameplay, next.gameplay)}
              </span>
            ) : null}
          </div>

          {item.fields.includes('cue') ? (
            <div className="text-ink-2">
              <span className="mr-1 font-mono text-[9px] text-ink-4">括注</span>
              <Inline before={prev.cue} after={next.cue} />
            </div>
          ) : null}
          {item.fields.includes('text') ? (
            <div className="text-ink-2">
              <span className="mr-1 font-mono text-[9px] text-ink-4">正文</span>
              <Inline before={prev.text} after={next.text} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DiffView({ diff, dirty }: { diff: ScriptDiff; dirty: boolean }) {
  if (diff.empty) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-line-strong bg-surface-2/50 px-4 py-10 text-center">
        <p className="text-[12px] text-ink-3">这一版与当前内容完全一致。</p>
        <p className="mt-1 text-[10.5px] text-ink-4">换个时间点，或者先改几笔再看。</p>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[10.5px] text-ink-3">
        <span>
          对比：这一版 → 当前{dirty ? '（含未保存修改）' : ''}
        </span>
        <span className="ml-auto flex items-center gap-2 font-mono text-[10px]">
          <span className="text-[#15803d] dark:text-[#7ddba4]">+{diff.stats.linesAdded}</span>
          <span className="text-danger">−{diff.stats.linesRemoved}</span>
          <span className="text-[#b45309] dark:text-[#f0b357]">~{diff.stats.linesChanged}</span>
        </span>
      </div>

      <div className="mt-3 space-y-3">
        {diff.scenes.map((scene) => {
          const beats = scene.beats.filter((beat) => beat.kind !== 'same');
          return (
            <section key={scene.id} className="overflow-hidden rounded-xl border border-line">
              <header className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-2">
                <ChangeTag kind={scene.kind} />
                <span className="text-[12px] font-medium text-ink">
                  {scene.title || '未命名场景'}
                </span>
                {scene.kind === 'changed' && scene.prevTitle && scene.prevTitle !== scene.title ? (
                  <span className="text-[10.5px] text-ink-4 line-through">{scene.prevTitle}</span>
                ) : null}
              </header>

              <div className="space-y-2 px-3 py-2.5">
                {scene.meta.map((item) => (
                  <p key={item} className="text-[10.5px] leading-relaxed text-ink-3">
                    <span className="mr-1 font-mono text-ink-4">场</span>
                    {item}
                  </p>
                ))}

                {beats.map((beat) => (
                  <div key={beat.id}>
                    <div className="flex flex-wrap items-center gap-1.5 pb-1">
                      <ChangeTag kind={beat.kind} />
                      <span className="text-[10.5px] font-medium text-ink-2">
                        {beat.title || '未命名分镜'}
                      </span>
                      {beat.kind === 'changed' && beat.prevTitle && beat.prevTitle !== beat.title ? (
                        <span className="text-[10px] text-ink-4 line-through">{beat.prevTitle}</span>
                      ) : null}
                    </div>
                    <div className="space-y-0.5">
                      {beat.lines.map((line) => (
                        <DiffLine key={`${line.kind}-${line.id}`} item={line} />
                      ))}
                    </div>
                  </div>
                ))}

                {scene.meta.length === 0 && beats.length === 0 ? (
                  <p className="text-[10.5px] text-ink-4">（场景属性有调整）</p>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>

      <p className="mt-3 flex flex-wrap items-center gap-3 font-mono text-[9px] text-ink-4">
        <span className="text-[#15803d] dark:text-[#7ddba4]">+ 新增</span>
        <span className="text-danger">− 删除</span>
        <span className="text-[#b45309] dark:text-[#f0b357]">~ 修改</span>
        <span>场景 {diff.stats.scenesAdded + diff.stats.scenesRemoved} 处结构变化</span>
      </p>
    </div>
  );
}

export function HistoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { script, scriptId, dirty, reload } = useStore();
  const { refresh } = useWorkspace();
  const toast = useToast();

  const [items, setItems] = useState<BackupInfo[] | null>(null);
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('preview');

  const openPreview = useCallback(
    async (file: string) => {
      if (!scriptId) return;
      setSelected(file);
      setPreviewLoading(true);
      setError('');
      try {
        const data = await fetchBackup(scriptId, file);
        setPreview(data);
      } catch (err) {
        setPreview(null);
        setError(err instanceof Error ? err.message : '读取备份失败');
      } finally {
        setPreviewLoading(false);
      }
    },
    [scriptId],
  );

  useEffect(() => {
    if (!open || !scriptId) return;
    let cancelled = false;
    setItems(null);
    setSelected('');
    setPreview(null);
    setError('');
    setMode('preview');

    fetchBackups(scriptId)
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        if (list[0]) void openPreview(list[0].file);
      })
      .catch((err) => {
        if (cancelled) return;
        setItems([]);
        setError(err instanceof Error ? err.message : '读取历史版本失败');
      });

    return () => {
      cancelled = true;
    };
  }, [open, scriptId, openPreview]);

  const stats = preview ? scriptStats(preview.script) : null;
  const text = useMemo(() => (preview ? serializeScript(preview.script) : ''), [preview]);
  const diff = useMemo(
    () => (preview && script ? diffScripts(preview.script, script) : null),
    [preview, script],
  );

  const restore = async () => {
    if (!scriptId || !selected || !preview) return;
    if (dirty && !window.confirm('当前剧本有未保存的修改，恢复历史版本会丢弃它们。继续？')) {
      return;
    }
    setRestoring(true);
    try {
      await restoreBackup(scriptId, selected);
      await reload();
      await refresh();
      toast('已恢复该历史版本');
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : '恢复失败', 'error');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[1080px]" label="历史版本">
      <ModalHeader
        title="历史版本"
        desc="每次保存前都会把旧版本留在这里；可以预览、对比当前内容，或恢复某个版本。"
        onClose={onClose}
        icon={<History size={15} />}
      />

      <div className="grid max-h-[76vh] grid-cols-1 overflow-y-auto md:h-[640px] md:max-h-[74vh] md:grid-cols-[264px_1fr] md:overflow-hidden">
        <div className="min-h-0 max-h-[240px] overflow-y-auto border-b border-line p-3 md:max-h-none md:border-b-0 md:border-r">
          <div className="flex items-center justify-between px-1 pb-2">
            <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">保存记录</span>
            <span className="font-mono text-[9px] text-ink-4">{items?.length ?? 0}</span>
          </div>

          {items === null ? (
            <div className="space-y-1.5">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="h-[52px] animate-pulse rounded-lg bg-surface-2" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="px-1 py-4 text-[11px] leading-[1.9] text-ink-4">
              还没有历史版本。每次保存后，上一个版本会出现在这里。
            </p>
          ) : (
            <div className="space-y-1">
              {items.map((item, index) => (
                <button
                  key={item.file}
                  type="button"
                  onClick={() => void openPreview(item.file)}
                  className={cn(
                    'w-full rounded-lg px-2.5 py-2 text-left transition-colors',
                    selected === item.file ? 'bg-accent-soft' : 'hover:bg-ink/5',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        'text-[11.5px]',
                        selected === item.file ? 'font-medium text-accent' : 'text-ink-2',
                      )}
                    >
                      {formatBackupTime(item.updatedAt)}
                    </span>
                    {index === 0 ? (
                      <span className="rounded-full bg-accent/10 px-1.5 py-[1px] font-mono text-[7.5px] text-accent">
                        最近
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 font-mono text-[9px] text-ink-4">
                    {(item.size / 1024).toFixed(1)} KB
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-h-0 overflow-y-auto p-4">
          {error ? (
            <div className="rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[11px] text-danger">
              {error}
            </div>
          ) : null}

          {previewLoading ? (
            <p className="text-[11px] text-ink-4">读取中…</p>
          ) : preview && stats ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold text-ink">
                    {preview.script.meta.title || '未命名剧本'}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-ink-4">
                    {preview.script.meta.subtitle || '无副标题'} · 该版本更新于{' '}
                    {formatBackupTime(preview.script.meta.updatedAt)} · 备份于{' '}
                    {formatBackupTime(preview.updatedAt)}
                  </div>
                </div>

                <div className="flex shrink-0 items-center rounded-lg border border-line bg-surface-2 p-0.5 text-[11px]">
                  {(
                    [
                      ['preview', '预览'],
                      ['diff', '对比当前'],
                    ] as Array<[Mode, string]>
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setMode(value)}
                      className={cn(
                        'rounded-[6px] px-2 py-0.5 transition-colors',
                        mode === value
                          ? 'bg-surface text-ink shadow-sm'
                          : 'text-ink-4 hover:text-ink-2',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                <Chip>{stats.scenes} 场</Chip>
                <Chip>{stats.beats} 分镜</Chip>
                <Chip>{stats.lines} 行</Chip>
                <Chip>{stats.words} 字</Chip>
              </div>

              {mode === 'preview' ? (
                <textarea
                  readOnly
                  value={text}
                  spellCheck={false}
                  aria-label="历史版本预览"
                  className="field mt-3 h-[220px] w-full resize-none !bg-surface-2 !font-mono !text-[11.5px] !leading-[1.85] sm:h-[380px]"
                />
              ) : diff ? (
                <DiffView diff={diff} dirty={dirty} />
              ) : null}

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                {dirty ? (
                  <span className="text-[10.5px] text-[#b45309]">
                    当前有未保存的修改，恢复会丢弃它们
                  </span>
                ) : null}
                <Button
                  variant="primary"
                  className="ml-auto"
                  onClick={() => void restore()}
                  disabled={restoring}
                >
                  <RotateCcw size={13} />
                  {restoring ? '恢复中…' : '恢复此版本'}
                </Button>
              </div>
            </>
          ) : !error && items && items.length > 0 ? (
            <p className="text-[11px] text-ink-4">从左侧选择一个历史版本查看。</p>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
