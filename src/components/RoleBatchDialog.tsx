import { useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { effectiveCastRoles } from '../../shared/cast-roles.js';
import { useStore } from '../lib/store';
import type { Scene } from '../types';
import { identitiesOf, pad2, primaryRole } from '../lib/utils';
import { Button, Modal, ModalHeader, useToast } from './ui';

export function RoleBatchDialog({
  open,
  onClose,
  initialCharacter,
}: {
  open: boolean;
  onClose: () => void;
  initialCharacter?: string;
}) {
  const { script, actions } = useStore();
  const toast = useToast();
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [value, setValue] = useState('');

  const scenes = script?.scenes || [];
  const effective = useMemo(() => effectiveCastRoles(scenes), [scenes]);
  const characters = (script?.characters || []).filter((character) =>
    scenes.some((scene) => (scene.cast || []).includes(character.name)),
  );

  const rows = useMemo(
    () =>
      scenes
        .map((scene, index) => ({ scene, index }))
        .filter(({ scene }) => (scene.cast || []).includes(name)),
    [scenes, name],
  );

  useEffect(() => {
    if (!open) return;
    setName(initialCharacter || characters[0]?.name || '');
    setPicked([]);
    setValue('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialCharacter]);

  useEffect(() => {
    setPicked([]);
    setValue('');
  }, [name]);

  if (!script) return null;

  const character = script.characters.find((item) => item.name === name);
  const identities = identitiesOf(character).filter((identity) => identity.role.trim());
  const allSelected = picked.length === rows.length && rows.length > 0;

  const toggle = (sceneId: string) => {
    setPicked((current) =>
      current.includes(sceneId) ? current.filter((id) => id !== sceneId) : [...current, sceneId],
    );
  };

  const toggleAll = () => {
    setPicked(allSelected ? [] : rows.map(({ scene }) => scene.id));
  };

  const apply = () => {
    const role = value.trim();
    if (!picked.length || !role) return;
    actions.setCastRole(picked, name, role);
    toast(`已给 ${picked.length} 场设置「${name}：${role}」`);
    onClose();
  };

  const clear = () => {
    if (!picked.length) return;
    actions.setCastRole(picked, name, null);
    toast(`已清除 ${picked.length} 场的「${name}」身份覆盖`);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[620px]" label="批量设置本场身份">
      <ModalHeader
        title="批量设置本场身份"
        desc="身份会沿场次自动延续；这里可以把若干场一次改成同一个身份，或清除覆盖让它重新继承。"
        onClose={onClose}
        icon={<Users size={15} />}
      />

      <div className="px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[9px] tracking-[0.16em] text-ink-4">角色</span>
          <select
            className="field !w-auto !py-1 !text-[12px]"
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label="选择角色"
          >
            {characters.map((item) => (
              <option key={item.id} value={item.name}>
                {item.name}
              </option>
            ))}
          </select>
          <span className="text-[10.5px] text-ink-4">
            出场 {rows.length} 场
          </span>
          <button
            type="button"
            onClick={toggleAll}
            className="ml-auto text-[10.5px] text-ink-3 transition-colors hover:text-accent"
          >
            {allSelected ? '取消全选' : '全选'}
          </button>
        </div>

        <div className="mt-3 max-h-[280px] space-y-1 overflow-y-auto rounded-xl border border-line bg-surface-2/40 p-1.5">
          {rows.map(({ scene, index }) => {
            const roleInfo = effective[scene.id]?.[name];
            const explicit = Boolean(String(scene.castRoles?.[name] || '').trim());
            const checked = picked.includes(scene.id);
            return (
              <label
                key={scene.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-surface"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(scene.id)}
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span className="w-7 shrink-0 font-mono text-[9.5px] text-ink-4">
                  {pad2(index + 1)}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-2">
                  {scene.title || '未命名场景'}
                </span>
                <span className="shrink-0 text-[10px] text-ink-4">
                  {roleInfo?.role
                    ? `${explicit ? '' : '继承 '}${roleInfo.role}`
                    : primaryRole(character) || '未设置'}
                </span>
                {explicit ? (
                  <span className="shrink-0 rounded bg-accent/10 px-1 py-[1px] font-mono text-[8px] text-accent">
                    本场
                  </span>
                ) : null}
              </label>
            );
          })}
          {rows.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11px] text-ink-4">这个角色还没有出场场次。</p>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-[180px] flex-1">
            <span className="mb-1 block font-mono text-[9px] tracking-[0.16em] text-ink-4">
              统一设为
            </span>
            <input
              className="field !py-1.5 !text-[12px]"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              list="role-identities"
              placeholder="输入或选择身份，例如：叛徒"
              aria-label="统一身份"
            />
            <datalist id="role-identities">
              {identities.map((identity) => (
                <option key={identity.id} value={identity.role}>
                  {identity.name}
                </option>
              ))}
            </datalist>
          </label>
          <span className="text-[9.5px] leading-relaxed text-ink-4">
            留空 = 自动继承
            <br />
            只写入选中的场次
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <span className="text-[10px] text-ink-4">已选 {picked.length} 场</span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="outline"
            onClick={clear}
            disabled={!picked.length}
            className="!text-danger hover:!bg-danger/10"
          >
            清除覆盖
          </Button>
          <Button variant="primary" onClick={apply} disabled={!picked.length || !value.trim()}>
            应用到选中场次
          </Button>
        </div>
      </div>
    </Modal>
  );
}
