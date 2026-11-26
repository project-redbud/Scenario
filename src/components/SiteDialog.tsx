import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { CHARACTER_COLORS } from '../../shared/parser.js';
import { useWorkspace } from '../lib/workspace';
import type { SiteNode } from '../types';
import { cn } from '../lib/utils';
import { Button, Modal, ModalHeader, useToast } from './ui';

const COLORS = CHARACTER_COLORS as string[];

export function SiteDialog({
  open,
  site,
  onClose,
  onSaved,
}: {
  open: boolean;
  site?: SiteNode | null;
  onClose: () => void;
  onSaved?: (siteId: string, created: boolean) => void;
}) {
  const { createSite, updateSite } = useWorkspace();
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(site?.name || '');
    setDescription(site?.description || '');
    setColor(site?.color || COLORS[0]);
    setBusy(false);
  }, [open, site]);

  if (!open) return null;

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const result = site
      ? await updateSite(site.id, { name, description, color })
      : await createSite({ name, description, color });
    setBusy(false);

    if (!result.ok) {
      toast(result.error || '保存失败', 'error');
      return;
    }
    toast(site ? '站点设置已保存' : '站点已创建');
    onClose();
    const id = site ? site.id : (result as { site?: SiteNode }).site?.id;
    if (id) onSaved?.(id, !site);
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[540px]" label="站点设置">
      <ModalHeader
        title={site ? '站点设置' : '新增站点'}
        desc={site ? '修改站点的名称、说明与标识色。' : '站点是最外层的容器，用来装多个项目。'}
        onClose={onClose}
        icon={<Building2 size={15} />}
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
            站点名称 <span className="text-danger">*</span>
          </span>
          <input
            autoFocus
            className="field !text-[13px]"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：天象宇宙"
            maxLength={80}
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
            站点说明
          </span>
          <textarea
            className="field !text-[12.5px] !leading-[1.8]"
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="这个站点装的是什么：世界观、系列，或某个团队的全部项目。"
            maxLength={400}
          />
        </label>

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
            {busy ? '保存中…' : site ? '保存设置' : '创建站点'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
