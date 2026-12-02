import { useEffect, useMemo, useState } from 'react';
import { FileCode2, Sparkles } from 'lucide-react';
import { parseScript, serializeScene } from '../../shared/parser.js';
import { mergeSceneText, type SceneChange } from '../lib/sceneMerge';
import { useStore } from '../lib/store';
import type { Beat, Scene } from '../types';
import { cn } from '../lib/utils';
import { Button, Chip, Modal, ModalHeader, useToast } from './ui';

const KIND_STYLE: Record<SceneChange['kind'], { label: string; className: string }> = {
  added: { label: '新增', className: 'bg-[#15803d]/10 text-[#15803d] dark:text-[#7ddba4]' },
  removed: { label: '删除', className: 'bg-danger/10 text-danger' },
  changed: { label: '修改', className: 'bg-[#b45309]/10 text-[#b45309] dark:text-[#f0b357]' },
};

export function SceneTextDialog({
  open,
  scene,
  onClose,
}: {
  open: boolean;
  scene: Scene;
  onClose: () => void;
}) {
  const { actions } = useStore();
  const toast = useToast();
  const [text, setText] = useState('');

  useEffect(() => {
    if (!open) return;
    setText(serializeScene(scene));
    // 只在本场变化时重置，避免输入过程中被 store 的其它更新覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scene.id]);

  const parsed = useMemo(() => {
    if (!text.trim()) return { error: '内容为空，至少保留场景标题与一行正文。', scene: null, warnings: [] as string[] };
    const result = parseScript(text);
    if (result.scenes.length === 0) {
      return { error: '没有解析出场景，请检查标题行是否为「## 标题」。', scene: null, warnings: [] };
    }
    if (result.scenes.length > 1) {
      return {
        error: `一次只能编辑一场，当前解析出 ${result.scenes.length} 场。`,
        scene: null,
        warnings: [] as string[],
      };
    }
    return { error: '', scene: result.scenes[0], warnings: result.warnings };
  }, [text]);

  const merge = useMemo(
    () => (parsed.scene ? mergeSceneText(scene, parsed.scene) : null),
    [parsed.scene, scene],
  );

  const stats = merge?.stats;
  const totalChanges = stats ? stats.added + stats.removed + stats.changed : 0;
  const structuralChanges = stats ? stats.beatsAdded + stats.beatsRemoved : 0;
  const metaChanges = merge?.metaChanges ?? [];
  const hasChanges = totalChanges > 0 || structuralChanges > 0 || metaChanges.length > 0;

  const lineCount = parsed.scene
    ? (parsed.scene.beats as Beat[]).reduce((total, beat) => total + beat.lines.length, 0)
    : 0;

  const apply = () => {
    if (!merge || !hasChanges) return;
    actions.replaceScene(merge.scene);
    onClose();
    toast(
      `已应用到本场：修改 ${stats?.changed ?? 0} · 新增 ${stats?.added ?? 0} · 删除 ${stats?.removed ?? 0}，记得保存`,
    );
  };

  const reset = () => setText(serializeScene(scene));

  return (
    <Modal open={open} onClose={onClose} width="max-w-[1120px]" label="整场文本编辑">
      <ModalHeader
        title="整场文本"
        desc="把这一场当作纯文本来改，适合大段增删；应用后仍按原有保存流程写盘，分镜与行的 id 会尽量复用，历史对比不会变成整场重写。"
        onClose={onClose}
        icon={<FileCode2 size={15} />}
      />

      <div className="grid max-h-[76vh] grid-cols-1 overflow-y-auto md:h-[640px] md:max-h-[74vh] md:grid-cols-[1.28fr_0.72fr] md:overflow-hidden">
        <div className="flex min-h-0 flex-col border-b border-line p-4 md:border-b-0 md:border-r">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">本场文本</span>
            <span className="font-mono text-[9px] text-ink-4">{text.length} 字符</span>
          </div>

          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                apply();
              }
            }}
            spellCheck={false}
            aria-label="整场文本"
            className="field min-h-[320px] flex-1 resize-none !bg-surface-2 !font-mono !text-[12px] !leading-[1.9]"
          />

          <p className="mt-2 text-[9.5px] leading-[1.7] text-ink-4">
            格式与导入一致：<span className="font-mono">## 标题（时间）</span>、
            <span className="font-mono">地点：</span>、<span className="font-mono">时间：</span>、
            <span className="font-mono">备注：</span>、<span className="font-mono">人物：A、B</span>、
            <span className="font-mono">--- 分镜</span>、
            <span className="font-mono">角色（括注）：台词</span>、
            <span className="font-mono">[音频] 名称 → 地址</span>、
            <span className="font-mono">[玩法] 战斗</span>
          </p>
        </div>

        <div className="min-h-0 overflow-y-auto p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">改动预览</span>
            {parsed.scene ? (
              <span className="font-mono text-[9px] text-ink-4">
                {parsed.scene.beats.length} 镜 · {lineCount} 行
              </span>
            ) : null}
          </div>

          {parsed.error ? (
            <div className="mt-3 rounded-lg border border-danger/25 bg-danger/5 px-3 py-2 text-[11px] leading-relaxed text-danger">
              {parsed.error}
            </div>
          ) : null}

          {parsed.warnings.length ? (
            <div className="mt-3 rounded-lg border border-[#d97706]/30 bg-[#d97706]/[0.06] px-3 py-2 text-[10.5px] leading-relaxed text-[#b45309] dark:text-[#f0b357]">
              {parsed.warnings.join('；')}
            </div>
          ) : null}

          {merge && stats ? (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Chip tone={stats.changed ? 'accent' : 'default'}>修改 {stats.changed}</Chip>
                <Chip tone={stats.added ? 'accent' : 'default'}>新增 {stats.added}</Chip>
                <Chip tone={stats.removed ? 'accent' : 'default'}>删除 {stats.removed}</Chip>
                {stats.beatsAdded || stats.beatsRemoved ? (
                  <span className="font-mono text-[9px] text-ink-4">
                    分镜 {stats.beatsAdded ? `+${stats.beatsAdded}` : ''}
                    {stats.beatsRemoved ? ` −${stats.beatsRemoved}` : ''}
                  </span>
                ) : null}
                {metaChanges.length ? (
                  <span className="font-mono text-[9px] text-ink-4">属性 {metaChanges.length}</span>
                ) : null}
              </div>

              {metaChanges.length ? (
                <div className="mt-2 space-y-1">
                  {metaChanges.map((change, index) => (
                    <div
                      key={`meta-${index}`}
                      className="flex items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-2.5 py-1.5 text-[10.5px]"
                    >
                      <span className="shrink-0 rounded bg-accent/10 px-1.5 py-[1px] font-mono text-[8.5px] text-accent">
                        属性
                      </span>
                      <span className="shrink-0 text-ink-4">{change.label}</span>
                      <span className="truncate text-ink-4 line-through">{change.from}</span>
                      <span className="shrink-0 text-ink-4">→</span>
                      <span className="truncate text-ink-2">{change.to}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {!hasChanges ? (
                <p className="mt-4 rounded-lg border border-dashed border-line-strong bg-surface-2/50 px-3 py-6 text-center text-[11px] leading-relaxed text-ink-3">
                  文本与当前内容一致，还没有可应用的改动。
                </p>
              ) : (
                <div className="mt-3 space-y-1">
                  {merge.changes.slice(0, 12).map((change, index) => {
                    const style = KIND_STYLE[change.kind];
                    return (
                      <div
                        key={`${change.kind}-${index}`}
                        className="rounded-lg border border-line bg-surface px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              'shrink-0 rounded px-1.5 py-[1px] font-mono text-[8.5px]',
                              style.className,
                            )}
                          >
                            {style.label}
                          </span>
                          <span className="truncate text-[9.5px] text-ink-4">{change.beat}</span>
                        </div>
                        {change.kind === 'changed' ? (
                          <div className="mt-0.5 text-[10.5px] leading-relaxed">
                            <div className="truncate text-ink-4 line-through">{change.prevText || '（空）'}</div>
                            <div className="truncate text-ink-2">{change.text || '（空）'}</div>
                          </div>
                        ) : (
                          <div
                            className={cn(
                              'mt-0.5 truncate text-[10.5px]',
                              change.kind === 'removed' ? 'text-ink-4 line-through' : 'text-ink-2',
                            )}
                          >
                            {change.text || '（空）'}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {merge.changes.length > 12 ? (
                    <p className="pt-1 text-center font-mono text-[9px] text-ink-4">
                      … 还有 {merge.changes.length - 12} 处改动
                    </p>
                  ) : null}
                </div>
              )}

              <p className="mt-3 border-t border-line pt-3 text-[10px] leading-relaxed text-ink-4">
                <Sparkles size={10} className="mr-1 inline" />
                应用后仍然需要保存；改动会作为一次编辑记录，可撤销。历史对比会按「修改 / 新增 / 删除」显示，
                不会整场重写。
              </p>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <Button variant="ghost" size="sm" onClick={reset}>
          还原为当前内容
        </Button>
        <span className="text-[10px] text-ink-4">⌘ / Ctrl + Enter 应用</span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={apply} disabled={!hasChanges}>
            <FileCode2 size={13} />
            应用到本场
          </Button>
        </div>
      </div>
    </Modal>
  );
}
