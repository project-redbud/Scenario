import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, EyeOff, RefreshCw, XCircle } from 'lucide-react';
import type { Character } from '../types';
import { fetchProjectCharacters, fetchScript } from '../lib/api';
import { auditProject, type Issue, type ScriptWithId } from '../lib/analysis';
import { href } from '../lib/hooks';
import { useWorkspace } from '../lib/workspace';
import { Button, Modal, ModalHeader } from './ui';

export function AuditDialog({
  open,
  onClose,
  projectId,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
}) {
  const { findProject } = useWorkspace();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [scripts, setScripts] = useState(0);
  const [characters, setCharacters] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ignored, setIgnored] = useState<string[]>([]);

  const run = useCallback(async () => {
    const ref = findProject(projectId);
    if (!ref) return;
    setBusy(true);
    setError('');
    try {
      const list: ScriptWithId[] = [];
      for (const entry of ref.project.scripts || []) {
        const script = await fetchScript(entry.id);
        list.push({ ...script, id: entry.id });
      }
      const result = await fetchProjectCharacters(projectId).catch(() => ({
        characters: [] as Character[],
        stats: {},
      }));
      const found = auditProject(list, result.characters);
      setIssues(found);
      setScripts(list.length);
      setCharacters(result.characters.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : '检查失败');
      setIssues([]);
    } finally {
      setBusy(false);
    }
  }, [findProject, projectId]);

  useEffect(() => {
    if (open) void run();
  }, [open, run]);

  useEffect(() => {
    if (!open) return;
    try {
      const raw = JSON.parse(localStorage.getItem('scenario:audit:ignored') || '[]');
      setIgnored(Array.isArray(raw) ? raw.filter((item) => typeof item === 'string') : []);
    } catch {
      setIgnored([]);
    }
  }, [open]);

  const ignore = (key: string) => {
    const next = [...new Set([...ignored, key])];
    setIgnored(next);
    localStorage.setItem('scenario:audit:ignored', JSON.stringify(next));
  };

  const restoreAll = () => {
    setIgnored([]);
    localStorage.removeItem('scenario:audit:ignored');
  };

  const visibleIssues = (issues || []).filter((issue) => !ignored.includes(issue.key));

  // 在新窗口打开：带上 ?line=，新页面会滚动并闪烁那一行
  const openIssue = (issue: Issue) => {
    const url =
      issue.scriptId && issue.sceneId
        ? href.scene(issue.scriptId, issue.sceneId, issue.beatId, issue.lineId)
        : href.projectCharacters(projectId);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const errors = visibleIssues.filter((issue) => issue.severity === 'error').length;
  const warns = visibleIssues.length - errors;

  return (
    <Modal open={open} onClose={onClose} width="max-w-[680px]" label="剧本体检">
      <ModalHeader
        title="剧本体检"
        desc={
          issues === null
            ? '正在扫描…'
            : `扫过 ${scripts} 部剧本 / ${characters} 位角色：${errors} 个错误 · ${warns} 条提醒${
                ignored.length ? ` · 已忽略 ${ignored.length}` : ''
              }`
        }
        onClose={onClose}
      />

      <div className="px-5 py-4">
        {error ? (
          <p className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[11.5px] text-danger">
            {error}
          </p>
        ) : null}

        {issues === null || busy ? (
          <p className="py-8 text-center text-[11.5px] text-ink-4">读取全部剧本中…</p>
        ) : visibleIssues.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <CheckCircle2 size={26} className="text-[#15803d] dark:text-[#7ddba4]" />
            <p className="text-[13px] font-medium text-ink">
              {(issues || []).length ? '所有问题都已忽略' : '没有发现问题'}
            </p>
            <p className="text-[10.5px] text-ink-4">
              {(issues || []).length
                ? '在底部点「全部恢复」可以重新显示。'
                : '说话人、出场、音频与分镜命名都齐整。'}
            </p>
            {(issues || []).length ? (
              <button
                type="button"
                onClick={restoreAll}
                className="mt-1 text-[10.5px] text-accent hover:underline"
              >
                恢复已忽略的 {ignored.length} 条
              </button>
            ) : null}
          </div>
        ) : (
          <div className="max-h-[58vh] space-y-1.5 overflow-y-auto pr-1">
            {visibleIssues.map((issue) => (
              <div
                key={issue.id}
                className="group flex items-start gap-1 rounded-xl border border-line bg-surface pr-1 transition-colors hover:border-line-strong hover:bg-surface-2"
              >
                <button
                  type="button"
                  onClick={() => openIssue(issue)}
                  title="在新窗口打开"
                  className="flex min-w-0 flex-1 items-start gap-2.5 px-3 py-2.5 text-left"
                >
                {issue.severity === 'error' ? (
                  <XCircle size={14} className="mt-0.5 shrink-0 text-danger" />
                ) : (
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-[#b45309]" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[12px] font-medium text-ink">{issue.title}</span>
                    <span className="font-mono text-[9px] text-ink-4">
                      {issue.scriptTitle}
                      {issue.sceneIndex ? ` · 第 ${issue.sceneIndex} 场` : ''}
                      {issue.lineIndex ? ` · 第 ${issue.lineIndex} 行` : ''}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-relaxed text-ink-4">
                    {issue.detail}
                  </span>
                </span>
                </button>
                <button
                  type="button"
                  onClick={() => ignore(issue.key)}
                  title="忽略这一条（可在底部恢复）"
                  className="mt-2 shrink-0 rounded-md p-1 text-ink-4 opacity-0 transition-all hover:bg-ink/5 hover:text-ink group-hover:opacity-100"
                  aria-label="忽略这一条"
                >
                  <EyeOff size={12} />
                </button>
              </div>
            ))}
            {ignored.length ? (
              <button
                type="button"
                onClick={restoreAll}
                className="w-full rounded-lg border border-dashed border-line px-3 py-2 text-[10px] text-ink-4 transition-colors hover:border-line-strong hover:text-ink"
              >
                已忽略 {ignored.length} 条 · 全部恢复
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-5 py-3">
        <span className="text-[10px] text-ink-4">点击任意一条会在新窗口打开</span>
        <Button variant="outline" size="sm" onClick={() => void run()} disabled={busy}>
          <RefreshCw size={12} className={busy ? 'animate-spin' : undefined} />
          重新检查
        </Button>
      </div>
    </Modal>
  );
}
