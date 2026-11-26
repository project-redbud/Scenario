import { useEffect, useState } from 'react';
import { FolderKanban } from 'lucide-react';
import { CHARACTER_COLORS } from '../../shared/parser.js';
import { useWorkspace } from '../lib/workspace';
import type { ProjectNode } from '../types';
import { cn } from '../lib/utils';
import { Button, Modal, ModalHeader, useToast } from './ui';

const COLORS = CHARACTER_COLORS as string[];
const STATUSES = ['企划中', '制作中', '已完成', '搁置'];

export function ProjectDialog({
  open,
  project,
  siteId,
  onClose,
  onSaved,
}: {
  open: boolean;
  project?: ProjectNode | null;
  siteId: string;
  onClose: () => void;
  onSaved?: (projectId: string, created: boolean) => void;
}) {
  const { createProject, updateProject } = useWorkspace();
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('制作中');
  const [color, setColor] = useState(COLORS[1]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(project?.name || '');
    setDescription(project?.description || '');
    setStatus(project?.status || '制作中');
    setColor(project?.color || COLORS[1]);
    setBusy(false);
  }, [open, project]);

  if (!open) return null;

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const result = project
      ? await updateProject(project.id, { name, description, status, color })
      : await createProject(siteId, { name, description, status, color });
    setBusy(false);

    if (!result.ok) {
      toast(result.error || '保存失败', 'error');
      return;
    }
    toast(project ? '项目设置已保存' : '项目已创建');
    onClose();
    const id = project ? project.id : (result as { project?: ProjectNode }).project?.id;
    if (id) onSaved?.(id, !project);
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[560px]" label="项目设置">
      <ModalHeader
        title={project ? '项目设置' : '新增项目'}
        desc={project ? '项目名称、状态与说明。' : '项目用来归类同一批剧本，比如一章或一条支线。'}
        onClose={onClose}
        icon={<FolderKanban size={15} />}
      />

      <form
        className="space-y-3 px-5 py-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block">
          <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
            项目名称 <span className="text-danger">*</span>
          </span>
          <input
            autoFocus
            className="field !text-[13px]"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：第一章 · 天象楼"
            maxLength={80}
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
            项目说明
          </span>
          <textarea
            className="field !text-[12.5px] !leading-[1.8]"
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="这一批剧本的共同目标、时间线或范围。"
            maxLength={400}
          />
        </label>

        <div>
          <div className="mb-1.5 font-mono text-[9px] tracking-[0.18em] text-ink-4">状态</div>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setStatus(item)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                  status === item
                    ? 'border-accent/35 bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-3 hover:border-line-strong hover:text-ink-2',
                )}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 font-mono text-[9px] tracking-[0.18em] text-ink-4">标识色</div>
          <div className="flex flex-wrap gap-1.5">
            {COLORS.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={`选择颜色 ${item}`}
                onClick={() => setColor(item)}
                className={cn(
                  'h-6 w-6 rounded-full ring-offset-2 ring-offset-surface transition-all',
                  color === item ? 'scale-110 ring-2 ring-ink/30' : 'hover:scale-105',
                )}
                style={{ background: item }}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {busy ? '保存中…' : project ? '保存设置' : '创建项目'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
