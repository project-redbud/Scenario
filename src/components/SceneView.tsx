import { useEffect, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  EyeOff,
  FileCode2,
  MapPin,
  Plus,
  Trash2,
} from 'lucide-react';
import { useStore } from '../lib/store';
import type { Beat, LineType, Scene } from '../types';
import {
  aliasColor,
  aliasOf,
  characterByName,
  cn,
  flashElement,
  identitiesOf,
  pad2,
  primaryRole,
  sceneAlias,
  sceneStats,
  takePendingLine,
} from '../lib/utils';
import { href } from '../lib/hooks';
import { effectiveCastRoles } from '../../shared/cast-roles.js';
import { Avatar, Button, Chip, IconButton, useToast } from './ui';
import { LineEditor, LineView } from './Line';
import { SceneTextDialog } from './SceneTextDialog';
import { RoleBatchDialog } from './RoleBatchDialog';

interface Props {
  sceneId: string;
  beatId?: string;
  editing: boolean;
}

export function SceneView({ sceneId, beatId, editing }: Props) {
  const { script, scriptId, actions, spoilerGuard, toggleSpoilerGuard } = useStore();
  const toast = useToast();
  const [textOpen, setTextOpen] = useState(false);
  const [roleBatchOpen, setRoleBatchOpen] = useState(false);
  const scene = script?.scenes.find((item) => item.id === sceneId);
  const effectiveRoles = script ? effectiveCastRoles(script.scenes) : {};
  const sceneRoles = (scene ? effectiveRoles[scene.id] : null) || {};
  const index = script ? script.scenes.findIndex((item) => item.id === sceneId) : -1;

  useEffect(() => {
    if (!scene) return;
    if (beatId) {
      const el = document.getElementById(`beat-${beatId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    window.scrollTo(0, 0);
  }, [scene?.id, beatId]);

  useEffect(() => {
    if (!scene) return;
    const pending = takePendingLine();
    if (!pending) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`line-${pending}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        flashElement(el);
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [scene?.id, beatId]);

  if (!script || !scriptId || !scene) {
    return (
      <div className="mx-auto max-w-[820px] py-24 text-center">
        <div className="font-mono text-[9.5px] tracking-[0.3em] text-ink-4">SCENE NOT FOUND</div>
        <h1 className="mt-3 text-[24px] font-semibold tracking-tight text-ink">找不到这一场</h1>
        <p className="mt-2 text-[12.5px] text-ink-3">它可能已被删除，或者链接不完整。</p>
        <Button className="mt-5" onClick={() => (window.location.hash = href.sites())}>
          返回站点
        </Button>
      </div>
    );
  }

  const stats = sceneStats(scene);
  const prev = script.scenes[index - 1];
  const next = script.scenes[index + 1];
  const aliasCount = scene.beats.reduce(
    (total, beat) => total + beat.lines.filter((line) => aliasOf(line)).length,
    0,
  );

  const addBeat = () => {
    const id = actions.addBeat(scene.id);
    window.setTimeout(() => {
      document.getElementById(`beat-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const addScene = () => {
    const sceneId = actions.addScene();
    window.setTimeout(() => {
      window.location.hash = href.scene(scriptId, sceneId);
    }, 30);
  };

  const deleteScene = () => {
    if (!window.confirm(`删除「${scene.title}」及其 ${scene.beats.length} 个分镜？`)) return;
    actions.removeScene(scene.id);
    const remain = script.scenes.filter((item) => item.id !== scene.id);
    window.location.hash = remain[0]
      ? href.scene(scriptId, remain[0].id)
      : href.script(scriptId);
    toast('场景已删除');
  };

  const addLine = (beat: Beat, type: LineType) => {
    const last = beat.lines[beat.lines.length - 1];
    const id = actions.addLine(scene.id, beat.id, type, last?.id);
    window.setTimeout(() => {
      const el = document.getElementById(`line-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (el) {
        const field = el.querySelector('textarea') as HTMLTextAreaElement | null;
        field?.focus();
      }
    }, 60);
  };

  return (
    <div className="anim-in mx-auto w-full max-w-[820px]">
      <header>
        <div className="flex items-center gap-1.5 text-[10.5px] text-ink-4">
          <a href={href.script(scriptId)} className="transition-colors hover:text-ink">
            剧本
          </a>
          <ChevronRight size={11} />
          <span>第 {pad2(index + 1)} 场</span>
          {editing ? (
            <span className="ml-2 rounded bg-accent-soft px-1.5 py-[2px] font-mono text-[8.5px] tracking-[0.14em] text-accent">
              EDITING
            </span>
          ) : null}
        </div>

        <div className="mt-4 font-mono text-[9.5px] tracking-[0.3em] text-accent">
          SCENE {pad2(index + 1)}
        </div>

        {editing ? (
          <SceneForm scene={scene} roles={sceneRoles} onOpenBatch={() => setRoleBatchOpen(true)} />
        ) : (
          <>
            <h1 className="mt-2.5 text-[31px] font-semibold leading-[1.18] tracking-[-0.022em] text-ink sm:text-[38px]">
              {scene.title}
            </h1>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {scene.time ? <Chip icon={<Clock size={10} />}>{scene.time}</Chip> : null}
              {scene.location ? <Chip icon={<MapPin size={10} />}>{scene.location}</Chip> : null}
              <Chip>{scene.beats.length} 个分镜</Chip>
              <Chip>
                {stats.lines} 行 · {stats.words} 字
              </Chip>
            </div>

            {scene.summary ? (
              <p className="mt-5 max-w-[640px] border-l-2 border-accent/30 pl-3.5 text-[12.5px] leading-[1.9] text-ink-3">
                {scene.summary}
              </p>
            ) : null}

            {scene.cast.length ? (
              <div className="mt-5 flex flex-wrap items-center gap-1.5">
                {scene.cast.map((name) => {
                  const character = characterByName(script, name);
                  const alias = spoilerGuard ? sceneAlias(scene, name) : '';
                  const shown = alias || name;
                  const color = alias ? aliasColor(alias) : character?.color || '#7d7668';
                  const role = alias ? '' : sceneRoles[name]?.role || primaryRole(character);
                  return (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface py-[3px] pl-[3px] pr-2.5"
                    >
                      <Avatar name={shown} color={color} size={20} />
                      <span className="text-[11px] font-medium text-ink-2">{shown}</span>
                      {role ? <span className="text-[9px] text-ink-4">{role}</span> : null}
                    </span>
                  );
                })}
              </div>
            ) : null}
          </>
        )}
      </header>

      {spoilerGuard && !editing ? (
        <div className="mt-7 flex flex-wrap items-center gap-2 rounded-lg border border-accent/25 bg-accent-soft/70 px-3 py-2">
          <EyeOff size={12} className="shrink-0 text-accent" />
          <p className="min-w-0 flex-1 text-[10.5px] leading-relaxed text-accent">
            防剧透模式：
            {aliasCount
              ? `本场 ${aliasCount} 句台词以场景称呼显示`
              : '本场台词没有设置场景称呼，仍显示真名'}
          </p>
          <button
            type="button"
            onClick={toggleSpoilerGuard}
            className="shrink-0 text-[10.5px] text-accent underline decoration-accent/40 underline-offset-2 transition-colors hover:decoration-accent"
          >
            关闭
          </button>
        </div>
      ) : null}

      <div className="script-body mt-8 space-y-12">
        {scene.beats.map((beat, beatIndex) => (
          <section key={beat.id} id={`beat-${beat.id}`} className="scroll-mt-24">
            {editing ? (
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2 py-1.5">
                <span className="shrink-0 pl-1 font-mono text-[9px] tracking-[0.16em] text-accent">
                  SHOT {pad2(beatIndex + 1)}
                </span>
                <input
                  className="field min-w-0 flex-1 !py-1 !text-[11.5px]"
                  placeholder={`分镜 ${pad2(beatIndex + 1)}（可命名）`}
                  value={beat.title}
                  onChange={(event) =>
                    actions.patchBeat(scene.id, beat.id, { title: event.target.value })
                  }
                />
                <div className="flex shrink-0 items-center">
                  <IconButton
                    className="!h-6 !w-6"
                    onClick={() => actions.moveBeat(scene.id, beat.id, -1)}
                    disabled={beatIndex === 0}
                    title="上移分镜"
                  >
                    <ChevronLeft size={12} className="rotate-90" />
                  </IconButton>
                  <IconButton
                    className="!h-6 !w-6"
                    onClick={() => actions.moveBeat(scene.id, beat.id, 1)}
                    disabled={beatIndex === scene.beats.length - 1}
                    title="下移分镜"
                  >
                    <ChevronRight size={12} className="rotate-90" />
                  </IconButton>
                  <IconButton
                    className="!h-6 !w-6 hover:!text-danger"
                    title="删除分镜"
                    onClick={() => {
                      if (!window.confirm(`删除分镜「${beat.title || `分镜 ${beatIndex + 1}`}」？`)) return;
                      actions.removeBeat(scene.id, beat.id);
                    }}
                  >
                    <Trash2 size={12} />
                  </IconButton>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <span className="shrink-0 font-mono text-[9px] tracking-[0.2em] text-accent">
                  SHOT {pad2(beatIndex + 1)}
                </span>
                {beat.title ? (
                  <span className="shrink-0 text-[11px] tracking-[0.06em] text-ink-2">
                    {beat.title}
                  </span>
                ) : null}
                <span className="h-px flex-1 bg-line" />
                <span className="shrink-0 font-mono text-[8.5px] text-ink-4">
                  {pad2(beat.lines.length)} LINES
                </span>
              </div>
            )}

            <div className={cn('mt-4', editing ? 'space-y-2' : 'space-y-3')}>
              {beat.lines.map((line, lineIndex) =>
                editing ? (
                  <LineEditor
                    key={line.id}
                    line={line}
                    index={lineIndex}
                    total={beat.lines.length}
                    sceneId={scene.id}
                    beatId={beat.id}
                    cast={scene.cast}
                  />
                ) : (
                  <LineView
                    key={line.id}
                    line={line}
                    character={characterByName(script, line.speaker)}
                    sceneRole={sceneRoles[line.speaker]?.role}
                    guard={spoilerGuard}
                  />
                ),
              )}
              {!editing && beat.lines.length === 0 ? (
                <p className="text-[11.5px] text-ink-4">（本镜暂无内容）</p>
              ) : null}
              {editing && beat.lines.length === 0 ? (
                <p className="text-[10.5px] text-ink-4">空分镜 · 从下面添加第一行</p>
              ) : null}
            </div>

            {editing ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[8px] tracking-[0.18em] text-ink-4">ADD</span>
                {(
                  [
                    ['dialogue', '台词'],
                    ['action', '动作'],
                    ['narration', '旁白'],
                    ['stage', '场景'],
                    ['audio', '音频'],
                    ['gameplay', '玩法'],
                  ] as const
                ).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => addLine(beat, type)}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[10.5px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <Plus size={9} />
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </section>
        ))}
      </div>

      {editing ? (
        <div className="mt-10 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface-2/50 p-3">
          <Button size="sm" variant="soft" onClick={addBeat}>
            <Plus size={12} />
            添加分镜
          </Button>
          <Button size="sm" variant="outline" onClick={addScene}>
            <Plus size={12} />
            新建场景
          </Button>
          <Button size="sm" variant="outline" onClick={() => setTextOpen(true)} title="把本场当作纯文本批量修改">
            <FileCode2 size={12} />
            整场文本
          </Button>
          <Button
            size="sm"
            variant="danger"
            className="ml-auto"
            onClick={deleteScene}
          >
            <Trash2 size={12} />
            删除本场
          </Button>
        </div>
      ) : null}

      {prev || next ? (
        <nav className="mt-14 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
          {prev ? (
            <a
              href={href.scene(scriptId, prev.id)}
              className="group rounded-xl border border-line bg-surface p-4 transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_12px_30px_-20px_rgba(20,18,12,0.4)]"
            >
              <div className="flex items-center gap-1 font-mono text-[8.5px] tracking-[0.18em] text-ink-4">
                <ChevronLeft size={10} />
                上一场
              </div>
              <div className="mt-1.5 truncate text-[13px] font-medium text-ink-2 transition-colors group-hover:text-accent">
                {prev.title}
              </div>
            </a>
          ) : (
            <span />
          )}
          {next ? (
            <a
              href={href.scene(scriptId, next.id)}
              className="group rounded-xl border border-line bg-surface p-4 text-right transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_12px_30px_-20px_rgba(20,18,12,0.4)]"
            >
              <div className="flex items-center justify-end gap-1 font-mono text-[8.5px] tracking-[0.18em] text-ink-4">
                下一场
                <ChevronRight size={10} />
              </div>
              <div className="mt-1.5 truncate text-[13px] font-medium text-ink-2 transition-colors group-hover:text-accent">
                {next.title}
              </div>
            </a>
          ) : (
            <span />
          )}
        </nav>
      ) : (
        <div className="mt-14 flex items-center justify-between border-t border-line pt-6">
          <span className="font-mono text-[9px] tracking-[0.18em] text-ink-4">END OF SCRIPT</span>
          <a
            href={href.script(scriptId)}
            className="text-[11.5px] text-ink-3 transition-colors hover:text-accent"
          >
            返回剧本总览 →
          </a>
        </div>
      )}

      <p className="mt-8 pb-2 text-center font-mono text-[9px] tracking-[0.18em] text-ink-4">
        {script.meta.title} · {script.meta.subtitle}
      </p>

      <SceneTextDialog open={textOpen} scene={scene} onClose={() => setTextOpen(false)} />

      <RoleBatchDialog
        open={roleBatchOpen}
        initialCharacter={scene.cast[0]}
        onClose={() => setRoleBatchOpen(false)}
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-mono text-[9px] tracking-[0.18em] text-ink-4">
        {label}
      </span>
      {children}
    </label>
  );
}

function SceneForm({
  scene,
  roles,
  onOpenBatch,
}: {
  scene: Scene;
  roles: Record<string, { role: string; sceneId: string }>;
  onOpenBatch: () => void;
}) {
  const { script, scriptId, actions } = useStore();
  if (!script) return null;

  const patch = (value: Partial<Scene>) => actions.patchScene(scene.id, value);

  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-line bg-surface p-4">
      <div className="grid gap-3 sm:grid-cols-[1.6fr_0.7fr]">
        <Field label="场景标题">
          <input
            className="field !text-[13px]"
            value={scene.title}
            onChange={(event) => patch({ title: event.target.value })}
            placeholder="例如：天象楼·顶层天台"
          />
        </Field>
        <Field label="时间 / 气氛">
          <input
            className="field !text-[13px]"
            value={scene.time}
            onChange={(event) => patch({ time: event.target.value })}
            placeholder="黄昏 / 深夜 / 雨"
          />
        </Field>
      </div>

      <Field label="地点">
        <input
          className="field !text-[13px]"
          value={scene.location}
          onChange={(event) => patch({ location: event.target.value })}
          placeholder="场景发生的位置"
        />
      </Field>

      <Field label="分场摘要">
        <input
          className="field !text-[13px]"
          value={scene.summary}
          onChange={(event) => patch({ summary: event.target.value })}
          placeholder="一句话概括这一场"
        />
      </Field>

      <Field label="出场人物">
        <div className="flex flex-wrap gap-1.5">
          {script.characters.map((character) => {
            const active = scene.cast.includes(character.name);
            return (
              <button
                key={character.id}
                type="button"
                onClick={() => {
                  const cast = active
                    ? scene.cast.filter((name) => name !== character.name)
                    : [...scene.cast, character.name];
                  const castRoles = { ...(scene.castRoles || {}) };
                  if (active) delete castRoles[character.name];
                  patch({ cast, castRoles });
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] transition-colors',
                  active
                    ? 'border-accent/30 bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-3 hover:border-line-strong hover:text-ink-2',
                )}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: character.color }}
                />
                {character.name}
              </button>
            );
          })}
          {script.characters.length === 0 ? (
            <span className="text-[10.5px] leading-relaxed text-ink-4">
              还没有角色。写台词时输入新的说话人名字会自动建档，也可以稍后去角色档案细调。
            </span>
          ) : null}
        </div>

        {scene.cast.length ? (
          <div className="mt-3 space-y-1.5 rounded-xl border border-line bg-surface-2/40 p-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-mono text-[8.5px] tracking-[0.16em] text-ink-4">本场身份</span>
              <div className="flex items-center gap-2">
                <span className="text-[9.5px] text-ink-4">留空自动沿用上一场</span>
                <button
                  type="button"
                  onClick={onOpenBatch}
                  className="text-[9.5px] text-accent transition-colors hover:underline"
                >
                  批量设置…
                </button>
              </div>
            </div>
            {scene.cast.map((name) => {
              const character = characterByName(script, name);
              const base = primaryRole(character);
              const inherited = roles[name];
              const sourceIndex = inherited
                ? script.scenes.findIndex((item) => item.id === inherited.sceneId)
                : -1;
              const explicit = Boolean(String(scene.castRoles?.[name] || '').trim());
              const placeholder = explicit
                ? ''
                : inherited
                  ? `继承第 ${pad2(sourceIndex + 1)} 场：${inherited.role}`
                  : base
                    ? `档案：${base}`
                    : '未设置身份';
              const suggestions = identitiesOf(character).filter((identity) =>
                identity.role.trim(),
              );
              return (
                <label key={name} className="flex items-center gap-2">
                  <span className="w-[76px] shrink-0 truncate text-[11px] text-ink-2">{name}</span>
                  <input
                    className="field !py-1 !text-[11.5px]"
                    value={scene.castRoles?.[name] || ''}
                    placeholder={placeholder}
                    list={`role-options-${name}`}
                    onChange={(event) => {
                      const value = event.target.value;
                      const next = { ...(scene.castRoles || {}) };
                      if (value.trim()) next[name] = value;
                      else delete next[name];
                      patch({ castRoles: next });
                    }}
                  />
                  <datalist id={`role-options-${name}`}>
                    {suggestions.map((identity) => (
                      <option key={identity.id} value={identity.role}>
                        {identity.name}
                      </option>
                    ))}
                  </datalist>
                </label>
              );
            })}
          </div>
        ) : null}
      </Field>

    </div>
  );
}
