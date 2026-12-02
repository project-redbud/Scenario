import { useEffect, useMemo, useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { parseScript } from '../../shared/parser.js';
import { useStore } from '../lib/store';
import type { Beat, Scene } from '../types';
import { cn } from '../lib/utils';
import { Button, Modal, ModalHeader, useToast } from './ui';

const TEMPLATE = `## 新场次（黄昏）
地点：
时间：黄昏
人物：

--- 第一镜
`;

export function AddSceneDialog({
  open,
  afterSceneId,
  afterSceneTitle,
  onClose,
}: {
  open: boolean;
  afterSceneId?: string;
  afterSceneTitle?: string;
  onClose: () => void;
}) {
  const { actions } = useStore();
  const toast = useToast();
  const [text, setText] = useState('');
  const [position, setPosition] = useState<'after' | 'end'>('end');

  useEffect(() => {
    if (!open) return;
    setText(TEMPLATE);
    setPosition(afterSceneId ? 'after' : 'end');
  }, [open, afterSceneId]);

  const parsed = useMemo(() => {
    if (!text.trim()) return { scenes: [] as Scene[], warnings: [] as string[], error: '' };
    const result = parseScript(text);
    return {
      scenes: result.scenes,
      warnings: result.warnings,
      error: result.scenes.length ? '' : '没有解析出场景，请用「## 场景标题」开头。',
    };
  }, [text]);

  const lines = parsed.scenes.reduce(
    (total, scene) => total + scene.beats.reduce((sum: number, beat: Beat) => sum + beat.lines.length, 0),
    0,
  );
  const canInsert = parsed.scenes.length > 0 && !parsed.error;

  const insert = () => {
    if (!canInsert) return;
    actions.insertScenes(parsed.scenes, position === 'after' ? afterSceneId : undefined);
    onClose();
    toast(
      `已插入 ${parsed.scenes.length} 场（${lines} 行），记得保存`,
    );
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[900px]" label="新增场次">
      <ModalHeader
        title="新增场次"
        desc="用纯文本写一场或多场，插入后仍按原来的保存流程写盘；分镜与行的 id 会自动生成。"
        onClose={onClose}
        icon={<FilePlus2 size={15} />}
      />

      <div className="grid max-h-[72vh] grid-cols-1 overflow-y-auto md:h-[560px] md:max-h-[70vh] md:grid-cols-[1.2fr_0.8fr] md:overflow-hidden">
        <div className="flex min-h-0 flex-col border-b border-line p-4 md:border-b-0 md:border-r">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">场次文本</span>
            <span className="font-mono text-[9px] text-ink-4">{text.length} 字符</span>
          </div>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                insert();
              }
            }}
            spellCheck={false}
            aria-label="新增场次文本"
            className="field min-h-[280px] flex-1 resize-none !bg-surface-2 !font-mono !text-[12px] !leading-[1.9]"
          />
          <p className="mt-2 text-[9.5px] leading-[1.7] text-ink-4">
            格式同导入：<span className="font-mono">## 标题（时间）</span>、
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
            <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">插入预览</span>
            <span className="font-mono text-[9px] text-ink-4">
              {parsed.scenes.length} 场 · {lines} 行
            </span>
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

          <div className="mt-3 space-y-1.5">
            {parsed.scenes.slice(0, 6).map((scene, index) => (
              <div key={scene.id} className="rounded-lg border border-line bg-surface px-2.5 py-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-[9px] text-ink-4">{String(index + 1).padStart(2, '0')}</span>
                  <span className="truncate text-[11.5px] font-medium text-ink">{scene.title}</span>
                </div>
                <div className="mt-0.5 font-mono text-[9px] text-ink-4">
                  {scene.beats.length} 镜 · {scene.beats.reduce((sum: number, beat: Beat) => sum + beat.lines.length, 0)} 行
                  {scene.cast.length ? ` · ${scene.cast.join(' / ')}` : ''}
                </div>
              </div>
            ))}
            {parsed.scenes.length > 6 ? (
              <p className="text-center font-mono text-[9px] text-ink-4">
                … 还有 {parsed.scenes.length - 6} 场
              </p>
            ) : null}
          </div>

          <div className="mt-4">
            <div className="font-mono text-[9px] tracking-[0.18em] text-ink-4">插入位置</div>
            <div className="mt-1.5 space-y-1.5">
              {afterSceneId ? (
                <button
                  type="button"
                  onClick={() => setPosition('after')}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors',
                    position === 'after'
                      ? 'border-accent/40 bg-accent-soft text-accent'
                      : 'border-line bg-surface text-ink-3 hover:border-line-strong',
                  )}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                  插到「{afterSceneTitle || '当前场'}」之后
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPosition('end')}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors',
                  position === 'end'
                    ? 'border-accent/40 bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-3 hover:border-line-strong',
                )}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                放到剧本末尾
              </button>
            </div>
          </div>

          <p className="mt-4 border-t border-line pt-3 text-[10px] leading-relaxed text-ink-4">
            插入后仍需要保存；这是一次编辑，可以撤销。一次可以粘贴多场，按文本顺序依次插入。
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <span className="text-[10px] text-ink-4">⌘ / Ctrl + Enter 插入</span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={insert} disabled={!canInsert}>
            <FilePlus2 size={13} />
            插入 {parsed.scenes.length || ''} 场
          </Button>
        </div>
      </div>
    </Modal>
  );
}
