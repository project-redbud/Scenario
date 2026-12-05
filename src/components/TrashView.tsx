import { useCallback, useEffect, useState } from 'react';
import {
  ArchiveRestore,
  Building2,
  FileText,
  FolderOpen,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { fetchTrash } from '../lib/api';
import { href } from '../lib/hooks';
import { useWorkspace } from '../lib/workspace';
import type { TrashItem } from '../types';
import { formatDate, tint } from '../lib/utils';
import { Button, EmptyHint, useToast } from './ui';
import { DeleteNodeDialog } from './DeleteNodeDialog';

const KIND_META = {
  site: { label: '站点', icon: Building2, color: '#2f6feb' },
  project: { label: '项目', icon: FolderOpen, color: '#8b5cf6' },
  script: { label: '剧本', icon: FileText, color: '#0f9488' },
} as const;

function countsText(item: TrashItem): string {
  const counts = item.counts;
  if (item.kind === 'site') {
    return `${counts.projects ?? 0} 项目 · ${counts.scripts ?? 0} 剧本`;
  }
  if (item.kind === 'project') {
    return `${counts.scripts ?? 0} 剧本 · ${counts.scenes ?? 0} 场`;
  }
  return `${counts.scenes ?? 0} 场 · ${counts.words ?? 0} 字`;
}

export function TrashView() {
  const { restoreNode, refresh } = useWorkspace();
  const toast = useToast();
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [deleting, setDeleting] = useState<TrashItem | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchTrash();
      setItems(data.items);
      setError('');
    } catch (err) {
      setItems([]);
      setError(err instanceof Error ? err.message : '读取归档失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const restore = async (item: TrashItem) => {
    setBusyId(item.id);
    const result = await restoreNode(item.kind, item.id);
    setBusyId('');
    if (!result.ok) {
      toast(result.error || '恢复失败', 'error');
      return;
    }
    toast(`已恢复「${item.name}」`);
    await load();
    await refresh();
  };

  return (
    <div className="anim-in mx-auto w-full max-w-[1000px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[9.5px] tracking-[0.3em] text-accent">
            ARCHIVE · 归档
          </div>
          <h1 className="mt-3 text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
            归档
          </h1>
          <p className="mt-2 max-w-[600px] text-[12px] leading-[1.9] text-ink-3">
            归档的站点、项目与剧本仍保留在磁盘上。恢复后会回到原来的位置；如果上级仍在归档中，需要先恢复上级。
          </p>
          <div className="mt-2 font-mono text-[9px] text-ink-4">
            <a href={href.sites()} className="transition-colors hover:text-ink">
              ← 返回站点
            </a>
          </div>
        </div>
        <Button variant="outline" onClick={() => void load()}>
          <RefreshCw size={13} />
          刷新
        </Button>
      </div>

      {items === null ? (
        <div className="mt-8 space-y-2.5">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-[88px] animate-pulse rounded-2xl bg-surface-2" />
          ))}
        </div>
      ) : error ? (
        <div className="mt-8 rounded-2xl border border-danger/25 bg-danger/5 p-6 text-center">
          <p className="text-[12px] text-danger">{error}</p>
          <Button variant="outline" className="mt-3" onClick={() => void load()}>
            重试
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8">
          <EmptyHint>
            归档是空的。站点、项目或剧本被移入归档后会出现在这里，可以随时恢复。
          </EmptyHint>
        </div>
      ) : (
        <div className="mt-8 space-y-2.5">
          {items.map((item) => {
            const meta = KIND_META[item.kind];
            const Icon = meta.icon;
            return (
              <div
                key={`${item.kind}-${item.id}`}
                className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center"
              >
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                  style={{ background: tint(meta.color, 0.12), color: meta.color }}
                >
                  <Icon size={17} />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span
                      className="rounded-full border px-1.5 py-[1px] font-mono text-[8.5px] leading-none"
                      style={{
                        color: meta.color,
                        borderColor: tint(meta.color, 0.28),
                        background: tint(meta.color, 0.07),
                      }}
                    >
                      {meta.label}
                    </span>
                    <span className="truncate text-[14px] font-medium text-ink">{item.name}</span>
                  </div>
                  <div className="mt-1.5 text-[10.5px] leading-relaxed text-ink-4">
                    {item.path.length ? item.path.join(' / ') : '顶层站点'} · 归档于{' '}
                    {formatDate(item.archivedAt)}
                  </div>
                  <div className="mt-0.5 font-mono text-[9.5px] text-ink-4">
                    {countsText(item)}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant="ghost"
                    className="!text-danger hover:!bg-danger/10"
                    onClick={() => setDeleting(item)}
                    disabled={busyId === item.id}
                    title={
                      item.kind === 'site'
                        ? '从磁盘彻底删除站点及其下全部项目、剧本与历史版本'
                        : item.kind === 'project'
                          ? '从磁盘彻底删除项目及其下全部剧本与历史版本'
                          : '从磁盘彻底删除剧本与历史版本'
                    }
                  >
                    <Trash2 size={13} />
                    永久删除
                  </Button>
                  <Button
                    variant="outline"
                    className="shrink-0"
                    onClick={() => void restore(item)}
                    disabled={busyId === item.id}
                  >
                    <ArchiveRestore size={13} />
                    {busyId === item.id ? '恢复中…' : '恢复'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <DeleteNodeDialog
        open={Boolean(deleting)}
        item={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          void load();
          void refresh();
        }}
      />
    </div>
  );
}
