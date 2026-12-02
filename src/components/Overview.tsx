import { ArrowDown, ArrowUp, ArrowUpRight, BookOpen, FileUp, PenLine, Sparkles } from 'lucide-react';
import { href } from '../lib/hooks';
import { useStore } from '../lib/store';
import { useWorkspace } from '../lib/workspace';
import { characterByName, cn, formatDate, pad2, primaryRole, rankCharacters, sceneStats, scriptStats, tint } from '../lib/utils';
import { Avatar, Button, Chip, IconButton } from './ui';
import { GAMEPLAY_BY_KEY } from '../../shared/gameplay.js';

export function Overview({
  onImport,
  onToggleEdit,
  editing,
}: {
  onImport: () => void;
  onToggleEdit: () => void;
  editing: boolean;
}) {
  const { script, scriptId, actions } = useStore();
  const { findScript } = useWorkspace();
  if (!script || !scriptId) return null;

  const ref = findScript(scriptId);
  const stats = scriptStats(script);
  const firstScene = script.scenes[0];

  const rankedCharacters = rankCharacters(script);
  const previewCharacters = rankedCharacters.slice(0, 6);
  const hiddenCharacters = rankedCharacters.length - previewCharacters.length;

  return (
    <div className="anim-in mx-auto w-full max-w-[1040px]">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[22px] border border-line bg-surface px-6 py-9 shadow-[0_1px_0_rgba(255,255,255,0.6)_inset] sm:px-11 sm:py-12">
        <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-accent via-[#8b5cf6] to-[#d97706]" />
        <div className="pointer-events-none absolute right-10 top-12 hidden gap-1.5 sm:flex">
          {script.characters.map((character) => (
            <span
              key={character.id}
              className="h-16 w-[3px] rounded-full"
              style={{ background: tint(character.color, 0.55) }}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.26em] text-accent">
          <Sparkles size={11} />
          {ref ? `${ref.site.name} / ${ref.project.name}` : 'GAME SCRIPT'}
        </div>

        <h1 className="mt-4 max-w-[720px] text-[38px] font-semibold leading-[1.12] tracking-[-0.025em] text-ink sm:text-[46px]">
          {script.meta.title || '未命名剧本'}
        </h1>
        {script.meta.subtitle ? (
          <div className="mt-2 font-mono text-[10px] tracking-[0.08em] text-ink-4">
            {script.meta.subtitle}
          </div>
        ) : null}

        {script.meta.logline ? (
          <p className="mt-4 max-w-[560px] text-[13.5px] leading-[1.95] text-ink-2">
            {script.meta.logline}
          </p>
        ) : null}

        <div className="mt-7 flex flex-wrap items-center gap-2.5">
          {firstScene && stats.lines > 0 ? (
            <Button
              variant="primary"
              onClick={() => {
                window.location.hash = href.scene(scriptId, firstScene.id);
              }}
            >
              <BookOpen size={14} />
              开始阅读
            </Button>
          ) : null}
          {firstScene && stats.lines === 0 ? (
            <Button variant="primary" onClick={onToggleEdit}>
              <PenLine size={14} />
              开始写作
            </Button>
          ) : null}
          <Button variant="outline" onClick={onImport}>
            <FileUp size={14} />
            导入剧本
          </Button>
          <Button variant="ghost" onClick={onToggleEdit}>
            <PenLine size={14} />
            编辑剧本
          </Button>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[10px] tracking-wide text-ink-4">
          <span>SCENES {pad2(stats.scenes)}</span>
          <span className="h-3 w-px bg-line" />
          <span>SHOTS {pad2(stats.beats)}</span>
          <span className="h-3 w-px bg-line" />
          <span>LINES {pad2(stats.lines)}</span>
          <span className="h-3 w-px bg-line" />
          <span>更新于 {formatDate(script.meta.updatedAt)}</span>
        </div>
      </section>

      {/* Stats */}
      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
        {[
          { label: '场景', value: stats.scenes, unit: 'SCENES' },
          { label: '分镜', value: stats.beats, unit: 'SHOTS' },
          { label: '台词', value: stats.dialogue, unit: 'DIALOGUE' },
          { label: '字数', value: stats.words, unit: 'CHARS' },
        ].map((cell) => (
          <div key={cell.label} className="bg-surface px-5 py-4">
            <div className="font-mono text-[9px] tracking-[0.2em] text-ink-4">{cell.unit}</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-[24px] font-semibold leading-none tracking-tight text-ink">
                {cell.value}
              </span>
              <span className="text-[10.5px] text-ink-4">{cell.label}</span>
            </div>
          </div>
        ))}
      </div>

      {/* 空剧本引导 */}
      {stats.lines === 0 ? (
        <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-dashed border-line-strong bg-surface-2/50 p-5 sm:flex-row sm:items-center">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <PenLine size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-ink">这张纸还是空的</div>
            <p className="mt-1 text-[11px] leading-[1.8] text-ink-3">
              进入编辑模式，给第一场加分镜、写台词。输入新的说话人名字会自动创建角色。
            </p>
          </div>
          <Button variant="outline" className="shrink-0" onClick={onToggleEdit}>
            开始写作
          </Button>
        </div>
      ) : null}

      {/* Characters */}
      <div className="mt-14 flex items-end justify-between gap-4">
        <div>
          <div className="rule-label">角色档案</div>
          <h2 className="mt-2.5 flex flex-wrap items-baseline gap-2 text-[20px] font-semibold tracking-tight text-ink">
            {script.characters.length
              ? `${script.characters.length} 位角色贯穿其中`
              : '还没有角色'}
            {script.characters.length > 1 ? (
              <span className="font-mono text-[9px] font-normal tracking-[0.16em] text-ink-4">
                按台词数排序
              </span>
            ) : null}
          </h2>
        </div>
        <a
          href={href.characters(scriptId)}
          className="group flex shrink-0 items-center gap-1 text-[11.5px] text-ink-3 transition-colors hover:text-accent"
        >
          全部角色
          <ArrowUpRight size={12} className="transition-transform group-hover:-translate-y-0.5" />
        </a>
      </div>

      {script.characters.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-line-strong bg-surface-2/40 px-6 py-8 text-center">
          <p className="text-[12px] leading-[1.8] text-ink-3">
            写台词时输入新的说话人名字，会自动创建角色并分配标识色。
          </p>
          <a
            href={href.characters(scriptId)}
            className="mt-2.5 inline-flex text-[11.5px] text-accent hover:underline"
          >
            去角色档案添加 →
          </a>
        </div>
      ) : null}

      <div
        className={cn(
          'mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3',
          script.characters.length === 0 && 'hidden',
        )}
      >
        {previewCharacters.map(({ character, lines, scenes }) => {
          return (
            <a
              key={character.id}
              href={href.characters(scriptId)}
              className="group relative overflow-hidden rounded-2xl border border-line bg-surface p-5 transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_14px_34px_-22px_rgba(20,18,12,0.4)]"
            >
              <span
                className="absolute inset-x-0 top-0 h-[2px]"
                style={{ background: tint(character.color, 0.75) }}
              />
              <div className="flex items-center gap-3">
                <Avatar name={character.name} color={character.color} size={34} />
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold text-ink">
                    {character.name}
                  </div>
                  <div className="mt-0.5 truncate text-[10.5px] text-ink-4">
                    {primaryRole(character) || '未标注身份'}
                  </div>
                </div>
              </div>
              <p className="mt-3 min-h-[38px] text-[11.5px] leading-[1.75] text-ink-3">
                {character.desc || '还没有写下这个角色的注脚。'}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 font-mono text-[9.5px] text-ink-4">
                <span>{lines} LINES</span>
                <span>{scenes} SCENES</span>
              </div>
            </a>
          );
        })}
      </div>

      {hiddenCharacters > 0 ? (
        <a
          href={href.characters(scriptId)}
          className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-surface-2/40 px-4 py-3 text-[11.5px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent"
        >
          还有 {hiddenCharacters} 位角色 · 查看完整档案
          <ArrowUpRight size={12} />
        </a>
      ) : null}

      {/* Scenes */}
      <div className="mt-14">
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="rule-label">SCENES</div>
            <h2 className="mt-2.5 text-[20px] font-semibold tracking-tight text-ink">场次目录</h2>
          </div>
          <span className="font-mono text-[10px] tracking-wide text-ink-4">
            {script.scenes.length} 场{editing ? ' · 可调整顺序' : ''}
          </span>
        </div>
        <div className="mt-5 space-y-2.5">
          {script.scenes.map((scene, index) => {
            const sStats = sceneStats(scene);
            const gameplayKinds = [
              ...new Set(
                scene.beats
                  .flatMap((beat) => beat.lines)
                  .filter((line) => line.type === 'gameplay' && line.gameplay)
                  .map((line) => line.gameplay!.kind),
              ),
            ];
            return (
              <div
                key={scene.id}
                className="group flex items-center rounded-2xl border border-line bg-surface transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_14px_34px_-22px_rgba(20,18,12,0.4)]"
              >
                <a
                  href={href.scene(scriptId, scene.id)}
                  className="flex min-w-0 flex-1 items-center gap-4 px-4 py-4 sm:px-5"
                >
                <div className="w-[42px] shrink-0 font-mono text-[26px] leading-none text-ink-4 transition-colors group-hover:text-accent">
                  {pad2(index + 1)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h3 className="truncate text-[14.5px] font-medium text-ink">{scene.title}</h3>
                    {scene.time ? (
                      <span className="shrink-0 font-mono text-[9.5px] tracking-wide text-ink-4">
                        {scene.time}
                      </span>
                    ) : null}
                    {gameplayKinds.slice(0, 3).map((kind) => {
                      const type = GAMEPLAY_BY_KEY[kind];
                      if (!type) return null;
                      return (
                        <span
                          key={kind}
                          className="shrink-0 rounded-full px-1.5 py-[1px] font-mono text-[8.5px] tracking-wide"
                          style={{ background: tint(type.color, 0.11), color: type.color }}
                        >
                          {type.label}
                        </span>
                      );
                    })}
                    {gameplayKinds.length > 3 ? (
                      <span className="shrink-0 font-mono text-[8.5px] text-ink-4">
                        +{gameplayKinds.length - 3}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-ink-3">
                    <span className="font-mono">{pad2(sStats.beats)} SHOTS</span>
                    <span className="text-line-strong">/</span>
                    <span>{sStats.lines} 行</span>
                    <span className="text-line-strong">/</span>
                    <span>{sStats.words} 字</span>
                    {scene.cast.length ? (
                      <span className="ml-1 flex -space-x-1.5">
                        {scene.cast.slice(0, 4).map((name) => {
                          const character = characterByName(script, name);
                          return (
                            <Avatar
                              key={name}
                              name={name}
                              color={character?.color || '#7d7668'}
                              size={18}
                              className="ring-2 ring-surface"
                            />
                          );
                        })}
                      </span>
                    ) : null}
                  </div>
                </div>
                </a>
                {editing ? (
                  <div className="flex shrink-0 items-center gap-0.5 pr-3">
                    <IconButton
                      className="!h-7 !w-7"
                      onClick={() => actions.moveScene(scene.id, -1)}
                      disabled={index === 0}
                      title="上移这一场"
                    >
                      <ArrowUp size={12} />
                    </IconButton>
                    <IconButton
                      className="!h-7 !w-7"
                      onClick={() => actions.moveScene(scene.id, 1)}
                      disabled={index === script.scenes.length - 1}
                      title="下移这一场"
                    >
                      <ArrowDown size={12} />
                    </IconButton>
                  </div>
                ) : (
                  <ArrowUpRight
                    size={15}
                    className="mr-4 shrink-0 text-ink-4 transition-all group-hover:-translate-y-0.5 group-hover:text-accent"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Import CTA */}
      <div className="mt-12 flex flex-col items-start gap-4 rounded-2xl border border-line bg-surface-2/60 p-6 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
            <FileUp size={14} className="text-accent" />
            手上已有剧本文本？
          </div>
          <p className="mt-1.5 text-[11.5px] leading-[1.8] text-ink-3">
            支持「人物：凌霜（冰系主角）、夜阑」与「角色（括注）：台词」的写法，粘贴后自动拆分场景、分镜、动作与台词。
          </p>
        </div>
        <Button variant="outline" className="shrink-0 sm:ml-auto" onClick={onImport}>
          导入文本
        </Button>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-2 pb-2">
        <Chip>场景 → 多个分镜</Chip>
        <Chip>分镜 → 动作与台词</Chip>
        <Chip>括注随台词同步演出</Chip>
        <span className={cn('text-[10px] text-ink-4')}>· 数据保存在 data/library.json 与 data/scripts/</span>
      </div>
    </div>
  );
}
