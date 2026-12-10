import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, FileJson, Lock, Upload, X } from 'lucide-react';
import { archiveNode, createProject, importScriptIntoProject, lockProject, unlockProject } from '../lib/api';
import { useWorkspace } from '../lib/workspace';
import type { Script } from '../types';
import { Button, Modal, ModalHeader, ProgressBar } from './ui';

interface ProjectBundle {
  format?: string;
  version?: number;
  exportedAt?: string;
  project?: { name?: string; description?: string; status?: string; color?: string };
  /** 项目级角色档案；旧包可能只有剧本里的 characters */
  characters?: Script['characters'];
  relations?: import('../types').Relation[];
  scripts?: Script[];
}

type Phase = 'idle' | 'parsing' | 'ready' | 'working' | 'done' | 'error';

const STATUSES = ['企划中', '制作中', '已完成', '搁置'];

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function ProjectImportDialog({
  open,
  siteId,
  siteName,
  onClose,
  onImported,
}: {
  open: boolean;
  siteId: string;
  siteName: string;
  onClose: () => void;
  onImported: (projectId: string) => void;
}) {
  const { refresh } = useWorkspace();
  const [phase, setPhase] = useState<Phase>('idle');
  const [bundle, setBundle] = useState<ProjectBundle | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(0);
  const [current, setCurrent] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [createdId, setCreatedId] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);
  const tokenRef = useRef('');

  const total = bundle?.scripts?.length ?? 0;

  useEffect(() => {
    if (!open) return;
    setPhase('idle');
    setBundle(null);
    setFileName('');
    setFileSize(0);
    setName('');
    setError('');
    setDone(0);
    setCurrent('');
    setCancelled(false);
    setCreatedId('');
    cancelRef.current = false;
    tokenRef.current = '';
  }, [open]);

  // 关闭 / 卸载时兜底解锁
  useEffect(
    () => () => {
      const token = tokenRef.current;
      const projectId = createdId;
      tokenRef.current = '';
      if (token && projectId) void unlockProject(projectId, token).catch(() => {});
    },
    [createdId],
  );

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setPhase('parsing');
    setError('');
    try {
      const text = await file.text();
      const data = JSON.parse(text) as ProjectBundle;
      if (data?.format !== 'scenario-project' || !Array.isArray(data.scripts) || !data.project) {
        throw new Error('这不是剧本工作台导出的项目文件');
      }
      for (const script of data.scripts) {
        if (!script || !Array.isArray(script.scenes)) {
          throw new Error('文件里有剧本缺少正文，可能已损坏');
        }
      }
      setBundle(data);
      setName(data.project.name || file.name.replace(/\.json$/i, '') || '导入的项目');
      setFileName(file.name);
      setFileSize(file.size);
      setPhase('ready');
    } catch (err) {
      setBundle(null);
      setError(err instanceof Error ? err.message : '读取文件失败');
      setPhase('error');
    }
  };

  const start = async () => {
    if (!bundle || !siteId) return;
    cancelRef.current = false;
    setCancelled(false);
    setError('');
    setDone(0);
    setPhase('working');

    let projectId = '';
    let token = '';
    try {
      const project = await createProject(siteId, {
        name: name.trim() || bundle.project?.name || '导入的项目',
        description: bundle.project?.description || '',
        status: STATUSES.includes(bundle.project?.status || '')
          ? (bundle.project?.status as string)
          : '制作中',
        color: bundle.project?.color,
        characters: bundle.characters || [],
        relations: bundle.relations || [],
      });
      projectId = project.id;
      setCreatedId(project.id);
      if (cancelRef.current) throw new Error('cancelled');

      const lock = await lockProject(projectId, 'import');
      token = lock.token;
      tokenRef.current = token;
      if (cancelRef.current) throw new Error('cancelled');

      const scripts = bundle.scripts || [];
      for (const [index, script] of scripts.entries()) {
        if (cancelRef.current) throw new Error('cancelled');
        setCurrent(script.meta?.title || `剧本 ${index + 1}`);
        await importScriptIntoProject(projectId, script, token);
        setDone(index + 1);
      }

      await unlockProject(projectId, token).catch(() => {});
      token = '';
      tokenRef.current = '';
      setPhase('done');
      onImported(projectId);
    } catch (err) {
      if (token) await unlockProject(projectId, token).catch(() => {});
      tokenRef.current = '';
      if (projectId) {
        // 半成品不留在工作区：先解锁，再移到归档
        try {
          await archiveNode('project', projectId);
        } catch {
          /* 回滚失败时保留项目，用户可手动归档 */
        }
        await refresh().catch(() => {});
      }
      if (cancelRef.current) {
        setCancelled(true);
        setPhase('done');
        return;
      }
      setError(err instanceof Error ? err.message : '导入失败');
      setPhase('error');
    }
  };

  const cancel = () => {
    cancelRef.current = true;
    setCancelled(true);
  };

  const working = phase === 'working';
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <Modal open={open} onClose={working ? cancel : onClose} width="max-w-[560px]" label="导入项目">
      <ModalHeader
        title="导入项目"
        desc={`把项目文件导入到站点「${siteName}」，会新建一个项目并逐个写入剧本。`}
        onClose={working ? cancel : onClose}
        icon={<Upload size={15} />}
      />

      <div className="px-5 py-4">
        {phase === 'idle' || phase === 'parsing' || phase === 'error' ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface-2/50 px-4 py-8 text-center transition-colors hover:border-accent/40 hover:bg-accent-soft/40"
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-surface text-accent shadow-sm">
                <FileJson size={18} />
              </span>
              <span className="text-[12.5px] font-medium text-ink">
                {phase === 'parsing' ? '正在读取文件…' : '选择项目 JSON 文件'}
              </span>
              <span className="text-[10.5px] text-ink-4">
                由「导出项目」生成的 .project.json
              </span>
            </button>

            {phase === 'error' && error ? (
              <p className="mt-3 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[11px] leading-relaxed text-danger">
                {error}
              </p>
            ) : null}
          </>
        ) : null}

        {phase === 'ready' && bundle ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-line bg-surface-2/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] tracking-[0.18em] text-ink-4">项目文件</span>
                <span className="max-w-[60%] truncate font-mono text-[9px] text-ink-4">
                  {fileName} · {formatSize(fileSize)}
                </span>
              </div>
              <div className="mt-2 text-[12px] font-medium text-ink">
                {bundle.project?.name || '未命名项目'}
              </div>
              {bundle.project?.description ? (
                <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
                  {bundle.project.description}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] text-ink-4">
                <span>{total} 部剧本</span>
                <span>
                  {bundle.scripts?.reduce(
                    (sum, script) => sum + (script.scenes?.length || 0),
                    0,
                  ) || 0}{' '}
                  场
                </span>
                {bundle.exportedAt ? (
                  <span>
                    导出于{' '}
                    {new Date(bundle.exportedAt).toLocaleString('zh-CN', { hour12: false })}
                  </span>
                ) : null}
              </div>
            </div>

            <label className="block">
              <span className="font-mono text-[9px] tracking-[0.18em] text-ink-4">导入后的项目名</span>
              <input
                className="field mt-1.5 !text-[12.5px]"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="项目名称"
              />
            </label>

            <p className="text-[10.5px] leading-relaxed text-ink-4">
              剧本会全部重新生成 id，不会和现有项目冲突；导入完成后自动跳到新项目。
            </p>
          </div>
        ) : null}

        {phase === 'working' || (phase === 'done' && !cancelled) ? (
          <div className="rounded-xl border border-line bg-surface-2/40 p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11.5px] text-ink-2">
                {phase === 'done' ? '导入完成' : '正在写入剧本'}
              </span>
              <span className="font-mono text-[11px] text-ink-3">{pct}%</span>
            </div>
            <ProgressBar value={done} max={total} className="mt-2.5" />
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px] text-ink-4">
              {phase === 'done' ? <Check size={11} className="text-[#15803d] dark:text-[#7ddba4]" /> : null}
              <span>
                {phase === 'done'
                  ? `已写入 ${done} / ${total} 部剧本`
                  : `${done} / ${total} 部剧本`}
              </span>
              {phase === 'working' && current ? (
                <span className="truncate">· {current}</span>
              ) : null}
            </div>
          </div>
        ) : null}

        {cancelled ? (
          <p className="mt-3 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px] text-ink-3">
            已取消：项目锁已释放，未写完的项目已移入归档。
          </p>
        ) : null}

        {phase === 'error' && bundle ? (
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[11px] leading-relaxed text-danger">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            {error}
            <span className="text-danger/80">（未完成的项目已移入归档）</span>
          </p>
        ) : null}

        {working ? (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#d97706]/30 bg-[#d97706]/[0.06] px-3 py-2 text-[10.5px] leading-relaxed text-ink-3">
            <Lock size={12} className="mt-0.5 shrink-0 text-[#b45309] dark:text-[#f0b357]" />
            导入期间项目处于锁定状态：其它标签页无法打开编辑或保存，结束后自动解锁。
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
        {working ? (
          <Button variant="ghost" onClick={cancel}>
            <X size={12} />
            取消导入
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              关闭
            </Button>
            {bundle && phase !== 'done' ? (
              <Button
                variant="primary"
                onClick={() => void start()}
                disabled={phase === 'parsing'}
              >
                <Upload size={13} />
                {phase === 'error' ? '重试导入' : '开始导入'}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}
