import { useEffect, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { Button, Modal, ModalHeader, useToast } from './ui';

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { script, actions } = useStore();
  const toast = useToast();
  const [draft, setDraft] = useState({ title: '', subtitle: '', logline: '', author: '' });

  useEffect(() => {
    if (!open || !script) return;
    setDraft({
      title: script.meta.title,
      subtitle: script.meta.subtitle,
      logline: script.meta.logline,
      author: script.meta.author,
    });
  }, [open, script]);

  if (!script) return null;

  const apply = () => {
    actions.patchMeta(draft);
    toast('项目信息已应用，记得保存');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[560px]" label="项目设置">
      <ModalHeader
        title="剧本设置"
        desc="标题、副标题与一句话简介，会出现在剧本总览与导出文件里。"
        onClose={onClose}
        icon={<Settings2 size={15} />}
      />

      <div className="space-y-3 px-5 py-4">
        <label className="block">
          <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
            剧本标题
          </span>
          <input
            className="field !text-[13px]"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            placeholder="例如：星盘"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
              副标题
            </span>
            <input
              className="field !text-[13px]"
              value={draft.subtitle}
              onChange={(event) => setDraft({ ...draft, subtitle: event.target.value })}
              placeholder="第一章 · 天象楼"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
              署名
            </span>
            <input
              className="field !text-[13px]"
              value={draft.author}
              onChange={(event) => setDraft({ ...draft, author: event.target.value })}
              placeholder="编剧 / 团队"
            />
          </label>
        </div>

        <label className="block">
          <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
            一句话简介
          </span>
          <textarea
            className="field !text-[12.5px] !leading-[1.85]"
            rows={3}
            value={draft.logline}
            onChange={(event) => setDraft({ ...draft, logline: event.target.value })}
            placeholder="这段故事的核心矛盾，一句话。"
          />
        </label>
      </div>

      <div className="flex items-center justify-between border-t border-line px-5 py-3">
        <span className="font-mono text-[9px] text-ink-4">
          {script.scenes.length} 场 · {script.characters.length} 角色
        </span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={apply}>
            应用
          </Button>
        </div>
      </div>
    </Modal>
  );
}
