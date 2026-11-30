import { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Sparkles, Upload, X } from 'lucide-react';
import { parseScript } from '../../shared/parser.js';
import { fetchSample } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import { href } from '../lib/hooks';
import { useStore, type ImportMode } from '../lib/store';
import type { Character, Scene } from '../types';
import { cn, pad2, primaryRole, truncate } from '../lib/utils';
import { Button, Chip, Modal, ModalHeader, useToast } from './ui';

type Mode = ImportMode | 'merge';

const FORMAT_EXAMPLE = `## 天象楼·顶层天台（黄昏）
人物：凌霜（冰系主角）、夜阑（双面反派｜暗处的男人：初次交手时的代称）

--- 对峙
[音频] 雨夜主题（淡入 2s）
天台狂风呼啸，锈蚀护栏被风吹得微微震颤。
凌霜（从阴影中现身，一挥手，冰链破空）： 
【显示：暗处的男人】夜阑（冷笑，暗影之刺斩断冰链）：不自量力。`;

interface ParsedScript {
  characters: Character[];
  scenes: Scene[];
  stats: {
    scenes: number;
    beats: number;
    lines: number;
    dialogue: number;
    narration: number;
    action: number;
    characters: number;
  };
  warnings: string[];
}

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { script, scriptId, dirty, actions } = useStore();
  const toast = useToast();
  const [text, setText] = useState('');
  const [mode, setMode] = useState<Mode>('replace');
  const [targets, setTargets] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const debounced = useDebounced(text, 260);
  const parsed = useMemo<ParsedScript | null>(
    () => (debounced.trim() ? (parseScript(debounced) as ParsedScript) : null),
    [debounced],
  );

  // 默认按同名场景对齐；导入文本变化时重算
  const sceneDefaults = useMemo(() => {
    const map: Record<string, string | null> = {};
    if (!parsed || !script) return map;
    for (const scene of parsed.scenes) {
      const title = (scene.title || '').trim();
      const match = title
        ? script.scenes.find((item) => (item.title || '').trim() === title)
        : undefined;
      map[scene.id] = match?.id ?? null;
    }
    return map;
  }, [parsed, script]);

  useEffect(() => {
    setTargets(sceneDefaults);
  }, [sceneDefaults]);

  useEffect(() => {
    if (open) {
      setMode('replace');
      setTargets({});
    }
  }, [open]);

  if (!script || !scriptId) return null;

  const targetOf = (scene: Scene): string | null =>
    scene.id in targets ? targets[scene.id] : (sceneDefaults[scene.id] ?? null);

  const mergePlan = parsed
    ? parsed.scenes.map((scene) => ({ sourceId: scene.id, targetSceneId: targetOf(scene) }))
    : [];
  const overwriteCount = mergePlan.filter((item) => item.targetSceneId).length;
  const newCount = mergePlan.length - overwriteCount;

  const loadSample = async () => {
    setLoading(true);
    try {
      const sample = await fetchSample();
      setText(sample);
      toast('示例已载入，可继续编辑后再导入');
    } catch {
      toast('示例载入失败，请检查服务是否运行', 'error');
    } finally {
      setLoading(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const content = await file.text();
    setText(content);
    toast(`已读取 ${file.name}`);
  };

  const confirm = () => {
    if (!parsed || parsed.scenes.length === 0) return;
    if (mode === 'merge') {
      actions.mergeScript(
        { meta: script.meta, characters: parsed.characters, scenes: parsed.scenes },
        mergePlan,
      );
      onClose();
      window.location.hash = href.script(scriptId);
      toast(
        `已合并：覆盖 ${overwriteCount} 场、新增 ${newCount} 场，点击保存写入磁盘`,
      );
      return;
    }
    if (mode === 'replace' && dirty && !window.confirm('当前有未保存的修改，替换导入会覆盖它们。继续？')) {
      return;
    }
    actions.importScript(
      { meta: script.meta, characters: parsed.characters, scenes: parsed.scenes },
      mode,
    );
    onClose();
    window.location.hash = href.script(scriptId);
    toast(
      mode === 'replace'
        ? `已替换为 ${parsed.scenes.length} 场，点击保存写入磁盘`
        : `已追加 ${parsed.scenes.length} 场，点击保存写入磁盘`,
    );
  };

  const stats = parsed?.stats;

  return (
    <Modal open={open} onClose={onClose} width="max-w-[1000px]" label="导入剧本">
      <ModalHeader
        title="导入剧本"
        desc="粘贴纯文本剧本，自动拆分场景、分镜、动作与台词。"
        onClose={onClose}
        icon={<FileUp size={15} />}
      />

      <div className="grid max-h-[74vh] grid-cols-1 overflow-y-auto md:h-[600px] md:max-h-[72vh] md:grid-cols-[1.1fr_0.9fr] md:overflow-hidden">
        {/* 左：输入 */}
        <div className="flex min-h-0 flex-col border-b border-line p-4 md:border-b-0 md:border-r">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="soft" onClick={() => void loadSample()} disabled={loading}>
              <Sparkles size={11} />
              {loading ? '载入中' : '载入示例'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload size={11} />
              选择文件
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.markdown,text/plain"
              className="hidden"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
            {text ? (
              <Button size="sm" variant="ghost" onClick={() => setText('')}>
                <X size={11} />
                清空
              </Button>
            ) : null}
            <span className="ml-auto font-mono text-[9px] text-ink-4">
              {text.length} 字符
            </span>
          </div>

          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            spellCheck={false}
            placeholder="在此粘贴剧本……&#10;&#10;（可点击「载入示例」先看看效果）"
            className="field min-h-[240px] flex-1 resize-none !bg-surface-2 !font-mono !text-[12px] !leading-[1.9]"
          />

          <div className="mt-2 text-[9.5px] leading-[1.7] text-ink-4">
            支持 <span className="font-mono">## 场景</span>、
            <span className="font-mono">--- 分镜</span>、
            <span className="font-mono">人物：A（身份）</span>、
            <span className="font-mono">A（括注）：台词</span>、
            <span className="font-mono">[音频] 名称</span>；没有分镜标记时按台词/动作自动切分。
          </div>
        </div>

        {/* 右：预览 */}
        <div className="min-h-0 overflow-y-auto p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">
              {mode === 'merge' ? '合并预览' : '解析预览'}
            </span>
            {stats ? (
              <span className="font-mono text-[9px] text-ink-4">
                {stats.scenes} 场景 · {stats.beats} 分镜 · {stats.lines} 行
              </span>
            ) : null}
          </div>

          {!parsed ? (
            <div className="mt-3">
              <p className="text-[11.5px] leading-[1.9] text-ink-3">
                还没有内容。左侧粘贴文本，或先看看推荐的写法：
              </p>
              <pre className="mt-3 overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-[10px] leading-[1.9] text-ink-2">
                {FORMAT_EXAMPLE}
              </pre>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {parsed.warnings.length ? (
                <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[10.5px] text-danger">
                  {parsed.warnings.join('；')}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                {parsed.characters.map((character) => (
                  <span
                    key={character.name}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5 text-[10.5px] text-ink-2"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: character.color }}
                    />
                    {character.name}
                    {primaryRole(character) ? (
                      <span className="text-[9px] text-ink-4">{primaryRole(character)}</span>
                    ) : null}
                  </span>
                ))}
              </div>

              {mode === 'merge' ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                    <Chip tone={overwriteCount ? 'accent' : 'default'}>
                      覆盖 {overwriteCount} 场
                    </Chip>
                    <Chip>新增 {newCount} 场</Chip>
                    <span className="ml-auto text-[9.5px] text-ink-4">按同名场景对齐</span>
                  </div>

                  {parsed.scenes.map((scene, index) => {
                    const target = targetOf(scene);
                    const targetScene = target
                      ? script.scenes.find((item) => item.id === target)
                      : undefined;
                    const renamed =
                      targetScene && (targetScene.title || '') !== (scene.title || '');
                    const lineCount = scene.beats.reduce(
                      (count, beat) => count + beat.lines.length,
                      0,
                    );
                    return (
                      <div
                        key={scene.id}
                        className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5"
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-[9px] text-accent">
                            {pad2(index + 1)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                            {scene.title || '未命名场景'}
                          </span>
                          <span className="shrink-0 font-mono text-[9px] text-ink-4">
                            {scene.beats.length} 镜 · {lineCount} 行
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center gap-2">
                          <select
                            className="field min-w-0 flex-1 !py-1 !text-[11px]"
                            value={target ?? ''}
                            onChange={(event) =>
                              setTargets((prev) => ({
                                ...prev,
                                [scene.id]: event.target.value || null,
                              }))
                            }
                            aria-label={`导入场景「${scene.title}」的目标`}
                          >
                            <option value="">作为新场景追加</option>
                            {script.scenes.map((item, sceneIndex) => (
                              <option key={item.id} value={item.id}>
                                覆盖：{pad2(sceneIndex + 1)} {item.title || '未命名场景'}
                              </option>
                            ))}
                          </select>
                          <span
                            className={cn(
                              'shrink-0 font-mono text-[9px]',
                              target
                                ? 'text-[#b45309] dark:text-[#f0b357]'
                                : 'text-[#15803d] dark:text-[#7ddba4]',
                            )}
                          >
                            {target ? '覆盖' : '新增'}
                          </span>
                        </div>

                        {renamed ? (
                          <p className="mt-1 text-[9.5px] text-ink-4">
                            覆盖后标题会更新为「{scene.title}」
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : (
              <div className="space-y-1.5">
                {parsed.scenes.map((scene, index) => (
                  <div
                    key={scene.id}
                    className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5"
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-[9px] text-accent">{pad2(index + 1)}</span>
                      <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                        {scene.title}
                      </span>
                      <span className="shrink-0 font-mono text-[9px] text-ink-4">
                        {scene.beats.length} 镜
                      </span>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {scene.beats.slice(0, 4).map((beat, beatIndex) => (
                        <div
                          key={beat.id}
                          className="flex items-baseline gap-1.5 text-[10px] text-ink-3"
                        >
                          <span className="font-mono text-[8.5px] text-ink-4">
                            {pad2(beatIndex + 1)}
                          </span>
                          <span className="truncate">
                            {beat.title || '未命名分镜'} ·{' '}
                            {truncate(beat.lines[0]?.text || '（空）', 26)}
                          </span>
                        </div>
                      ))}
                      {scene.beats.length > 4 ? (
                        <div className="pl-5 font-mono text-[8.5px] text-ink-4">
                          … 还有 {scene.beats.length - 4} 个分镜
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <div className="flex items-center rounded-lg border border-line bg-surface-2 p-0.5">
          {(
            [
              ['replace', '替换全部'],
              ['append', '追加到末尾'],
              ['merge', '合并场景'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              className={cn(
                'rounded-[6px] px-2.5 py-1 text-[11px] transition-colors',
                mode === value ? 'bg-surface text-ink shadow-sm' : 'text-ink-4 hover:text-ink-2',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="min-w-0 flex-1 truncate text-[10px] text-ink-4">
          {mode === 'replace'
            ? '当前剧本会被整体替换'
            : mode === 'append'
              ? '保留现有内容，新场景追加到末尾'
              : '同名场景默认覆盖，可在右侧逐场改目标'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            onClick={confirm}
            disabled={!parsed || parsed.scenes.length === 0}
          >
            {mode === 'merge' ? '确认合并' : '确认导入'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
