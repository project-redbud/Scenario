import { useEffect, useState } from 'react';
import { FilePlus2, List, Square } from 'lucide-react';
import { useWorkspace } from '../lib/workspace';
import { cn } from '../lib/utils';
import { Button, Modal, ModalHeader, useToast } from './ui';

interface Draft {
  title: string;
  subtitle: string;
  author: string;
  logline: string;
  sceneTitle: string;
  location: string;
  time: string;
}

const EMPTY: Draft = {
  title: '',
  subtitle: '',
  author: '',
  logline: '',
  sceneTitle: '第一场',
  location: '',
  time: '',
};

const TEMPLATES = [
  {
    id: 'blank' as const,
    name: '空白一镜',
    desc: '一场、一个空分镜，从第一句开始写。',
    icon: Square,
  },
  {
    id: 'board' as const,
    name: '四镜骨架',
    desc: '开场 / 冲突 / 转折 / 收束，先搭结构。',
    icon: List,
  },
];

export function CreateDialog({
  open,
  projectId,
  projectName,
  onClose,
  onCreated,
}: {
  open: boolean;
  projectId: string;
  projectName?: string;
  onClose: () => void;
  onCreated: (scriptId: string, sceneId?: string) => void;
}) {
  const { createScript } = useWorkspace();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [template, setTemplate] = useState<'blank' | 'board'>('blank');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(EMPTY);
    setTemplate('blank');
    setBusy(false);
  }, [open]);

  if (!open) return null;

  const patch = (value: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...value }));

  const submit = async () => {
    if (!draft.title.trim() || busy) return;
    setBusy(true);
    const result = await createScript(projectId, {
      meta: {
        title: draft.title,
        subtitle: draft.subtitle,
        logline: draft.logline,
        author: draft.author,
      },
      scene: {
        title: draft.sceneTitle || '第一场',
        location: draft.location,
        time: draft.time,
      },
      template,
    });
    setBusy(false);

    if (!result.ok || !result.scriptId) {
      toast(result.error || '创建剧本失败', 'error');
      return;
    }
    toast('剧本已创建，开始写第一场');
    onClose();
    onCreated(result.scriptId, result.sceneId);
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[660px]" label="新增剧本">
      <ModalHeader
        title="新增剧本"
        desc={
          projectName
            ? `会创建在项目「${projectName}」下；每个剧本有独立的角色与场次。`
            : '每个剧本有独立的角色与场次。'
        }
        onClose={onClose}
        icon={<FilePlus2 size={15} />}
      />

      <form
        id="create-script-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="max-h-[68vh] space-y-4 overflow-y-auto px-5 py-4"
      >
        <div>
          <div className="mb-2 font-mono text-[8.5px] tracking-[0.2em] text-ink-4">剧本信息</div>
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
                剧本标题 <span className="text-danger">*</span>
              </span>
              <input
                autoFocus
                className="field !text-[13.5px]"
                value={draft.title}
                onChange={(event) => patch({ title: event.target.value })}
                placeholder="例如：星盘"
                maxLength={80}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-[1.4fr_0.9fr]">
              <label className="block">
                <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
                  副标题
                </span>
                <input
                  className="field !text-[13px]"
                  value={draft.subtitle}
                  onChange={(event) => patch({ subtitle: event.target.value })}
                  placeholder="第一章 · 天象楼"
                  maxLength={120}
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
                  署名
                </span>
                <input
                  className="field !text-[13px]"
                  value={draft.author}
                  onChange={(event) => patch({ author: event.target.value })}
                  placeholder="编剧 / 团队"
                  maxLength={60}
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
                一句话简介
              </span>
              <textarea
                className="field !text-[12.5px] !leading-[1.85]"
                rows={2}
                value={draft.logline}
                onChange={(event) => patch({ logline: event.target.value })}
                placeholder="这段故事的核心矛盾，一句话。"
                maxLength={400}
              />
            </label>
          </div>
        </div>

        <div className="h-px bg-line" />

        <div>
          <div className="mb-2 font-mono text-[8.5px] tracking-[0.2em] text-ink-4">第一场</div>
          <div className="grid gap-3 sm:grid-cols-[1.2fr_0.8fr]">
            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
                场景标题
              </span>
              <input
                className="field !text-[13px]"
                value={draft.sceneTitle}
                onChange={(event) => patch({ sceneTitle: event.target.value })}
                placeholder="第一场"
                maxLength={120}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
                时间 / 气氛
              </span>
              <input
                className="field !text-[13px]"
                value={draft.time}
                onChange={(event) => patch({ time: event.target.value })}
                placeholder="黄昏"
                maxLength={60}
              />
            </label>
          </div>
          <label className="mt-3 block">
            <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
              地点
            </span>
            <input
              className="field !text-[13px]"
              value={draft.location}
              onChange={(event) => patch({ location: event.target.value })}
              placeholder="天象楼 · 顶层天台"
              maxLength={120}
            />
          </label>
        </div>

        <div>
          <div className="mb-2 font-mono text-[8.5px] tracking-[0.2em] text-ink-4">起始结构</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {TEMPLATES.map((item) => {
              const Icon = item.icon;
              const active = template === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTemplate(item.id)}
                  className={cn(
                    'rounded-xl border p-3 text-left transition-all',
                    active
                      ? 'border-accent/40 bg-accent-soft'
                      : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2',
                  )}
                >
                  <div
                    className={cn(
                      'flex items-center gap-1.5 text-[12px] font-medium',
                      active ? 'text-accent' : 'text-ink-2',
                    )}
                  >
                    <Icon size={12} />
                    {item.name}
                  </div>
                  <p className="mt-1 text-[10px] leading-[1.7] text-ink-3">{item.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[10.5px] leading-[1.75] text-ink-3">
          创建后会直接进入第一场的编辑模式。角色可以稍后在角色档案里添加，也可以在写台词时直接输入新名字自动建档。
        </div>
      </form>

      <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
        <span className="hidden font-mono text-[9px] text-ink-4 sm:block">
          {projectName ? `PROJECT · ${projectName}` : 'NEW SCRIPT'}
        </span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            type="submit"
            form="create-script-form"
            variant="primary"
            disabled={busy || !draft.title.trim()}
          >
            <FilePlus2 size={13} />
            {busy ? '创建中…' : '创建并开始写作'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
