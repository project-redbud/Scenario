import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { serializeScript } from '../../shared/parser.js';
import { fetchBackup, fetchBackups, restoreBackup, type BackupInfo } from '../lib/api';
import { useStore } from '../lib/store';
import { useWorkspace } from '../lib/workspace';
import type { Script } from '../types';
import { cn, scriptStats } from '../lib/utils';
import { Button, Chip, Modal, ModalHeader, useToast } from './ui';

interface Preview {
  file: string;
  size: number;
  updatedAt: string;
  script: Script;
}

/** 保存可能连续发生在同一分钟，历史列表要精确到秒 */
function formatBackupTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function HistoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scriptId, dirty, reload } = useStore();
  const { refresh } = useWorkspace();
  const toast = useToast();

  const [items, setItems] = useState<BackupInfo[] | null>(null);
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');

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
    <Modal open={open} onClose={onClose} width="max-w-[1040px]" label="历史版本">
      <ModalHeader
        title="历史版本"
        desc="每次保存前都会把旧版本留在这里；恢复前会再备份当前版本，恢复后仍可撤回。"
        onClose={onClose}
        icon={<History size={15} />}
      />

      <div className="grid max-h-[74vh] grid-cols-1 overflow-y-auto md:h-[600px] md:max-h-[72vh] md:grid-cols-[280px_1fr] md:overflow-hidden">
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
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div>
                  <div className="text-[16px] font-semibold text-ink">
                    {preview.script.meta.title || '未命名剧本'}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-ink-4">
                    {preview.script.meta.subtitle || '无副标题'} · 该版本更新于{' '}
                    {formatBackupTime(preview.script.meta.updatedAt)}
                  </div>
                </div>
                <span className="font-mono text-[9px] text-ink-4">
                  {formatBackupTime(preview.updatedAt)} 备份
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                <Chip>{stats.scenes} 场</Chip>
                <Chip>{stats.beats} 分镜</Chip>
                <Chip>{stats.lines} 行</Chip>
                <Chip>{stats.words} 字</Chip>
              </div>

              <textarea
                readOnly
                value={text}
                spellCheck={false}
                aria-label="历史版本预览"
                className="field mt-3 h-[220px] w-full resize-none !bg-surface-2 !font-mono !text-[11.5px] !leading-[1.85] sm:h-[360px]"
              />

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
