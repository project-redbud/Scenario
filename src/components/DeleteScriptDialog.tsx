import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { deleteScriptPermanently } from '../lib/api';
import type { TrashItem } from '../types';
import { formatDate } from '../lib/utils';
import { Button, Modal, ModalHeader, useToast } from './ui';

export function DeleteScriptDialog({
  open,
  item,
  onClose,
  onDeleted,
}: {
  open: boolean;
  item: TrashItem | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setConfirmText('');
    setError('');
    setBusy(false);
  }, [open, item?.id]);

  if (!item) return null;

  const expected = item.name.trim();
  const matched = confirmText.trim() === expected && expected.length > 0;

  const remove = async () => {
    if (!matched || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await deleteScriptPermanently(item.id);
      toast(
        result.backups > 0
          ? `已永久删除「${item.name}」，同时清理 ${result.backups} 份历史版本`
          : `已永久删除「${item.name}」`,
      );
      onDeleted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} width="max-w-[560px]" label="永久删除剧本">
      <ModalHeader
        title={step === 1 ? '永久删除剧本' : '再次确认'}
        desc={
          step === 1
            ? '这一步会从磁盘移除剧本与它的全部历史版本，删除后无法恢复。'
            : '请输入剧本标题完成二次确认，避免误删。'
        }
        onClose={busy ? () => {} : onClose}
        icon={<Trash2 size={15} />}
      />

      <div className="px-5 py-4">
        <div className="rounded-xl border border-line bg-surface-2/60 px-4 py-3">
          <div className="text-[13px] font-medium text-ink">{item.name}</div>
          <div className="mt-1 text-[10.5px] text-ink-4">
            {item.path.length ? item.path.join(' / ') : '顶层站点'} · 归档于{' '}
            {formatDate(item.archivedAt)}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] text-ink-4">
            <span>{item.counts.scenes ?? 0} 场</span>
            <span>{item.counts.words ?? 0} 字</span>
            <span>历史版本 {item.backups ?? 0} 份</span>
          </div>
        </div>

        {step === 1 ? (
          <>
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2.5 text-[11px] leading-relaxed text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>
                剧本文件与 <strong>{item.backups ?? 0}</strong> 份历史版本会被直接删除，不会进入回收站，
                也无法通过提交记录恢复。引用过的音频文件不会被删除。
              </span>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-4">
              只是想隐藏它？关掉这个对话框，用「恢复」把剧本放回项目后再归档即可。
            </p>
          </>
        ) : (
          <>
            <label className="mt-4 block">
              <span className="text-[11px] text-ink-3">
                输入剧本标题 <span className="font-mono text-ink-2">「{expected}」</span> 以确认：
              </span>
              <input
                className="field mt-1.5 !text-[13px]"
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && matched) void remove();
                }}
                placeholder={expected}
                autoFocus
                aria-label="确认剧本标题"
              />
            </label>
            <p className="mt-1.5 text-[10px] text-ink-4">
              标题必须完全一致，包括标点与空格。
            </p>
          </>
        )}

        {error ? (
          <p className="mt-3 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[11px] text-danger">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
        {step === 1 ? (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button variant="danger" onClick={() => setStep(2)}>
              下一步
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep(1)} disabled={busy}>
              上一步
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={!matched || busy}>
              <Trash2 size={13} />
              {busy ? '删除中…' : '永久删除'}
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
