import { useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, FileJson, Loader2, Upload } from 'lucide-react';
import { restoreLibraryBackup } from '../lib/api';
import { Button, Modal, ModalHeader, useToast } from './ui';

interface BackupShape {
  format: string;
  version?: number;
  exportedAt?: string;
  library: { sites: Array<{ projects?: Array<{ scripts?: unknown[] }> }> };
  scripts?: Record<string, unknown>;
  lore?: { entries?: unknown[] } | null;
}

interface Preview {
  version: number;
  exportedAt: string;
  sites: number;
  projects: number;
  scripts: number;
  lore: number;
}

function summarize(data: unknown): Preview | string {
  const backup = data as BackupShape;
  if (!backup || backup.format !== 'scenario-backup' || !backup.library?.sites) {
    return '这不是全库备份文件：format 应为 scenario-backup';
  }
  const sites = backup.library.sites;
  const projects = sites.reduce((sum, site) => sum + (site.projects?.length || 0), 0);
  const scripts = Object.keys(backup.scripts || {}).length;
  const lore = backup.lore?.entries?.length || 0;
  return {
    version: Number(backup.version) || 1,
    exportedAt: backup.exportedAt || '',
    sites: sites.length,
    projects,
    scripts,
    lore,
  };
}

export function RestoreBackupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<unknown>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setPayload(null);
    setFileName('');
    setPreview(null);
    setError('');
    setAck(false);
  };

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFileName(file.name);
    try {
      const parsed = JSON.parse(await file.text());
      const summary = summarize(parsed);
      if (typeof summary === 'string') {
        setError(summary);
        setPreview(null);
        setPayload(null);
        return;
      }
      setError('');
      setPreview(summary);
      setPayload(parsed);
    } catch {
      setError('文件不是合法 JSON');
      setPreview(null);
      setPayload(null);
    }
  };

  const restore = async () => {
    if (!payload || !ack || busy) return;
    setBusy(true);
    try {
      const result = await restoreLibraryBackup(payload);
      toast(
        `已还原 ${result.sites} 个站点 / ${result.scripts} 部剧本；还原前快照：${result.snapshot}`,
      );
      onClose();
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      toast(err instanceof Error ? err.message : '还原失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (busy) return;
        reset();
        onClose();
      }}
      width="max-w-[560px]"
      label="从备份还原"
    >
      <ModalHeader
        title="从备份还原"
        desc="整库覆盖当前数据；还原前会自动把现在的数据复制一份到 data/pre-restore-*。"
        onClose={() => {
          if (busy) return;
          reset();
          onClose();
        }}
      />
      <div className="space-y-3 px-5 py-4">
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => void pickFile(event)}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex w-full items-center gap-3 rounded-xl border border-dashed border-line-strong bg-surface-2/40 px-4 py-4 text-left transition-colors hover:border-accent/40 hover:bg-surface-2"
        >
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-soft text-accent">
            <Upload size={15} />
          </span>
          <span className="min-w-0">
            <span className="block text-[12.5px] font-medium text-ink">
              {fileName || '选择备份文件（scenario-backup-*.json）'}
            </span>
            <span className="mt-0.5 block text-[10.5px] text-ink-4">
              从「⋯ → 导出全库备份」得到的文件
            </span>
          </span>
        </button>

        {error ? (
          <p className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[11px] text-danger">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            {error}
          </p>
        ) : null}

        {preview ? (
          <div className="rounded-xl border border-line bg-surface-2/50 p-3">
            <div className="flex items-center gap-1.5 font-mono text-[9px] tracking-[0.18em] text-ink-4">
              <FileJson size={12} />
              备份内容 · v{preview.version}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-ink-2">
              <span>站点 {preview.sites}</span>
              <span>项目 {preview.projects}</span>
              <span>剧本 {preview.scripts}</span>
              <span>设定集 {preview.lore} 条</span>
            </div>
            {preview.exportedAt ? (
              <p className="mt-2 text-[10px] text-ink-4">
                导出时间：{new Date(preview.exportedAt).toLocaleString('zh-CN', { hour12: false })}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1 rounded-xl border border-line px-3 py-2.5 text-[10px] leading-relaxed text-ink-4">
          <p className="font-medium text-ink-3">还原会覆盖：</p>
          <p>· 站点 / 项目 / 剧本 / 角色档案 / 关系 / 历史条目的目录（library.json）</p>
          <p>· 全部剧本正文（不在备份里的剧本文件会被删除）</p>
          <p>· 备份里的设定集（旧版备份不含设定集，保持现状）</p>
          <p className="pt-1 text-ink-3">不会包含：音频文件、历史版本（data/backups）。</p>
        </div>

        <label className="flex items-start gap-2 text-[11px] text-ink-3">
          <input
            type="checkbox"
            checked={ack}
            onChange={(event) => setAck(event.target.checked)}
            className="mt-0.5"
          />
          我明白这会覆盖当前全部数据；如需回退，可在 data/pre-restore-* 找到还原前的副本。
        </label>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
        <Button
          variant="ghost"
          onClick={() => {
            reset();
            onClose();
          }}
          disabled={busy}
        >
          取消
        </Button>
        <Button variant="danger" onClick={() => void restore()} disabled={!payload || !ack || busy}>
          {busy ? <Loader2 size={12} className="animate-spin" /> : null}
          覆盖并还原
        </Button>
      </div>
    </Modal>
  );
}
