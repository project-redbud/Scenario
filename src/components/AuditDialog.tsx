import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import type { Character } from '../types';
import { fetchProjectCharacters, fetchScript } from '../lib/api';
import { auditProject, type Issue, type ScriptWithId } from '../lib/analysis';
import { href, navigate } from '../lib/hooks';
import { setPendingLine } from '../lib/utils';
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

  const openIssue = (issue: Issue) => {
    onClose();
    if (!issue.scriptId || !issue.sceneId) {
      navigate(href.projectCharacters(projectId));
      return;
    }
    const target = href.scene(issue.scriptId, issue.sceneId, issue.beatId);
    if (issue.lineId) setPendingLine(issue.lineId);
    navigate(target);
  };

  const errors = (issues || []).filter((issue) => issue.severity === 'error').length;
  const warns = (issues || []).length - errors;

  return (
    <Modal open={open} onClose={onClose} width="max-w-[680px]" label="剧本体检">
      <ModalHeader
        title="剧本体检"
        desc={
          issues === null
            ? '正在扫描…'
            : `扫过 ${scripts} 部剧本 / ${characters} 位角色：${errors} 个错误 · ${warns} 条提醒`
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
        ) : issues.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <CheckCircle2 size={26} className="text-[#15803d] dark:text-[#7ddba4]" />
            <p className="text-[13px] font-medium text-ink">没有发现问题</p>
            <p className="text-[10.5px] text-ink-4">说话人、出场、音频与分镜命名都齐整。</p>
          </div>
        ) : (
          <div className="max-h-[58vh] space-y-1.5 overflow-y-auto pr-1">
            {issues.map((issue) => (
              <button
                key={issue.id}
                type="button"
                onClick={() => openIssue(issue)}
                className="flex w-full items-start gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-surface-2"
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
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-5 py-3">
        <span className="text-[10px] text-ink-4">点击任意一条可跳到对应场次 / 台词</span>
        <Button variant="outline" size="sm" onClick={() => void run()} disabled={busy}>
          <RefreshCw size={12} className={busy ? 'animate-spin' : undefined} />
          重新检查
        </Button>
      </div>
    </Modal>
  );
}
