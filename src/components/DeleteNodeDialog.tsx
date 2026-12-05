import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import type { TrashItem } from '../types';
import { formatDate } from '../lib/utils';
import { useWorkspace } from '../lib/workspace';
import { Button, Modal, ModalHeader, useToast } from './ui';

const KIND_LABEL = { site: '站点', project: '项目', script: '剧本' } as const;

/** 永久删除：两步确认，第二步要求输入名称，站点 / 项目会级联删除下属剧本 */
export function DeleteNodeDialog({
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
  const { purgeNode } = useWorkspace();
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

  const kindLabel = KIND_LABEL[item.kind];
  const expected = item.name.trim();
  const matched = confirmText.trim() === expected && expected.length > 0;
  const projects = item.counts.projects ?? 0;
  const scripts = item.kind === 'script' ? 1 : item.counts.scripts ?? 0;
  const backups = item.backups ?? 0;

  const warning =
    item.kind === 'site'
      ? `站点、${projects} 个项目、${scripts} 个剧本，以及它们的全部历史版本会被直接删除。`
      : item.kind === 'project'
        ? `项目、${scripts} 个剧本，以及它们的全部历史版本会被直接删除。`
        : `剧本文件与 ${backups} 份历史版本会被直接删除。`;

  const remove = async () => {
    if (!matched || busy) return;
    setBusy(true);
    setError('');
    const result = await purgeNode(item.kind, item.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error || '删除失败');
      return;
    }
    const details = result.details;
    const parts: string[] = [];
    if (details) {
      if (item.kind === 'site') {
        parts.push(`${details.projects} 个项目`, `${details.scripts} 个剧本`);
      } else if (item.kind === 'project') {
        parts.push(`${details.scripts} 个剧本`);
      }
      if (details.backups > 0) parts.push(`${details.backups} 份历史版本`);
    }
    toast(`已永久删除「${item.name}」${parts.length ? `：${parts.join(' · ')}` : ''}`);
    onDeleted();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      width="max-w-[560px]"
      label={`永久删除${kindLabel}`}
    >
      <ModalHeader
        title={step === 1 ? `永久删除${kindLabel}` : '再次确认'}
        desc={
          step === 1
            ? '这一步会从磁盘移除内容，删除后无法恢复。'
            : `请输入${kindLabel}名称完成二次确认，避免误删。`
        }
        onClose={busy ? () => {} : onClose}
        icon={<Trash2 size={15} />}
      />

      <div className="px-5 py-4">
        <div className="rounded-xl border border-line bg-surface-2/60 px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="rounded-full border border-line px-1.5 py-[1px] font-mono text-[8.5px] text-ink-4">
              {kindLabel}
            </span>
            <span className="text-[13px] font-medium text-ink">{item.name}</span>
          </div>
          <div className="mt-1 text-[10.5px] text-ink-4">
            {item.path.length ? item.path.join(' / ') : '顶层站点'} · 归档于{' '}
            {formatDate(item.archivedAt)}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] text-ink-4">
            {projects > 0 ? <span>{projects} 个项目</span> : null}
            <span>{scripts} 个剧本</span>
            {item.kind !== 'site' ? <span>{item.counts.scenes ?? 0} 场</span> : null}
            {item.kind === 'script' ? (
              <>
                <span>{item.counts.words ?? 0} 字</span>
                <span>历史版本 {backups} 份</span>
              </>
            ) : (
              <span>含全部历史版本</span>
            )}
          </div>
        </div>

        {step === 1 ? (
          <>
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2.5 text-[11px] leading-relaxed text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>
                {warning}不会进入回收站，也无法通过提交记录恢复。引用过的音频文件不会被删除。
              </span>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-4">
              只是想隐藏它？关掉对话框，用「恢复」放回原位置后再归档即可。
            </p>
          </>
        ) : (
          <>
            <label className="mt-4 block">
              <span className="text-[11px] text-ink-3">
                输入{kindLabel}名称{' '}
                <span className="font-mono text-ink-2">「{expected}」</span> 以确认：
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
                aria-label={`确认${kindLabel}名称`}
              />
            </label>
            <p className="mt-1.5 text-[10px] text-ink-4">名称必须完全一致，包括标点与空格。</p>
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
