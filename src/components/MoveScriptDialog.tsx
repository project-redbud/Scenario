import { useEffect, useState } from 'react';
import { ArrowRight, FolderInput } from 'lucide-react';
import { moveScript } from '../lib/api';
import { useWorkspace } from '../lib/workspace';
import { cn } from '../lib/utils';
import { Button, Modal, ModalHeader } from './ui';

export function MoveScriptDialog({
  open,
  scriptId,
  scriptTitle,
  currentProjectId,
  onClose,
  onMoved,
}: {
  open: boolean;
  scriptId: string;
  scriptTitle: string;
  currentProjectId: string;
  onClose: () => void;
  onMoved: (projectName: string) => void;
}) {
  const { tree } = useWorkspace();
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTarget('');
    setError('');
    setBusy(false);
  }, [open]);

  const submit = async () => {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await moveScript(scriptId, target);
      onMoved(result.project?.name || '目标项目');
    } catch (err) {
      setError(err instanceof Error ? err.message : '移动失败');
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[560px]" label="移动剧本">
      <ModalHeader
        title="移动剧本"
        desc={`把《${scriptTitle}》移到另一个项目；剧本正文、角色与历史版本都会保留。`}
        onClose={onClose}
        icon={<FolderInput size={15} />}
      />

      <div className="max-h-[46vh] overflow-y-auto px-4 py-3">
        {tree?.sites.map((site) => (
          <div key={site.id} className="mb-3 last:mb-0">
            <div className="px-1 pb-1.5 font-mono text-[9px] tracking-[0.18em] text-ink-4">
              {site.name}
            </div>
            <div className="space-y-1">
              {site.projects.map((project) => {
                const disabled = project.id === currentProjectId;
                const active = target === project.id;
                return (
                  <button
                    key={project.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setTarget(project.id)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors',
                      active
                        ? 'border-accent/40 bg-accent-soft'
                        : 'border-line bg-surface hover:border-line-strong',
                      disabled && 'cursor-not-allowed opacity-45',
                    )}
                  >
                    <span
                      className={cn(
                        'grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border',
                        active ? 'border-accent' : 'border-line-strong',
                      )}
                    >
                      {active ? <span className="h-1.5 w-1.5 rounded-full bg-accent" /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] text-ink">
                        {project.name}
                      </span>
                      <span className="block truncate text-[10px] text-ink-4">
                        {project.scripts.length} 部剧本
                        {disabled ? ' · 当前所在项目' : ''}
                      </span>
                    </span>
                  </button>
                );
              })}
              {site.projects.length === 0 ? (
                <p className="px-1 py-1 text-[10.5px] text-ink-4">这个站点还没有项目</p>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {error ? (
        <p className="mx-4 mb-2 rounded-lg bg-danger/10 px-3 py-2 text-[11.5px] text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <span className="text-[10.5px] text-ink-4">移动后仍会停留在当前剧本</span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void submit()} disabled={!target || busy}>
            {busy ? '移动中…' : '移动到这里'}
            {busy ? null : <ArrowRight size={13} />}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
