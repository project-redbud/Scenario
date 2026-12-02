import { useState } from 'react';
import {
  Crown,
  DoorOpen,
  Hammer,
  Map,
  MessageCircleQuestion,
  Route,
  ShoppingBag,
  Swords,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  GAMEPLAY_BY_KEY,
  GAMEPLAY_TYPES,
  emptyGameplay,
  gameplayFields,
} from '../../shared/gameplay.js';
import { useStore } from '../lib/store';
import type { GameplayKind, Scene } from '../types';
import { cn, tint } from '../lib/utils';
import { AutoTextarea } from './ui';

interface GameplayFieldDef {
  key: string;
  label: string;
  placeholder: string;
  multiline: boolean;
}

interface GameplayTypeDef {
  key: GameplayKind;
  label: string;
  en: string;
  summary: string;
  color: string;
  fields: GameplayFieldDef[];
}

const TYPES = GAMEPLAY_TYPES as GameplayTypeDef[];
const TYPE_BY_KEY = GAMEPLAY_BY_KEY as Record<string, GameplayTypeDef>;

const ICONS: Record<GameplayKind, typeof Map> = {
  sandbox: Map,
  scene: DoorOpen,
  battle: Swords,
  boss: Crown,
  prepare: ShoppingBag,
  craft: Hammer,
  arena: Trophy,
  maze: Route,
  inquiry: MessageCircleQuestion,
};

export function GameplayCard({ scene, editing }: { scene: Scene; editing: boolean }) {
  const { actions } = useStore();
  const gameplay = scene.gameplay;
  const type = gameplay ? TYPE_BY_KEY[gameplay.kind] : undefined;
  const [confirmKind, setConfirmKind] = useState<GameplayKind | ''>('');

  const patch = (value: Scene['gameplay']) => actions.patchScene(scene.id, { gameplay: value });
  const setParam = (key: string, value: string) => {
    if (!gameplay) return;
    patch({ ...gameplay, params: { ...gameplay.params, [key]: value } });
  };

  // 编辑态且还没有玩法：显示类型选择
  if (!gameplay || !type) {
    if (!editing) return null;
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-line-strong bg-surface-2/40 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-mono text-[9px] tracking-[0.2em] text-ink-4">GAMEPLAY · 玩法</span>
          <span className="text-[10px] text-ink-4">选一种玩法，给这一场加上玩法卡</span>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {TYPES.map((item) => {
            const Icon = ICONS[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => patch(emptyGameplay(item.key))}
                className="flex items-start gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-left transition-colors hover:border-accent/40 hover:bg-surface-2"
              >
                <span
                  className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md"
                  style={{ background: tint(item.color, 0.12), color: item.color }}
                >
                  <Icon size={11} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-medium text-ink">{item.label}</span>
                  <span className="block truncate text-[9.5px] text-ink-4">{item.summary}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const Icon = ICONS[gameplay.kind];
  const filled = gameplayFields(gameplay) as Array<GameplayFieldDef & { value: string }>;

  if (!editing) {
    return (
      <section
        className="mt-6 overflow-hidden rounded-2xl border border-line bg-surface print:hidden"
        aria-label={`玩法：${type.label}`}
      >
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-2.5"
          style={{ background: tint(type.color, 0.06) }}
        >
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-[2px] font-mono text-[9px] tracking-[0.12em]"
            style={{ background: tint(type.color, 0.13), color: type.color }}
          >
            <Icon size={11} />
            {type.label}
          </span>
          {gameplay.title ? (
            <span className="text-[13px] font-medium text-ink">{gameplay.title}</span>
          ) : null}
          <span className="ml-auto font-mono text-[8.5px] tracking-[0.2em] text-ink-4">
            GAMEPLAY · {type.en}
          </span>
        </div>

        {filled.length ? (
          <dl className="grid gap-x-6 gap-y-2.5 px-4 py-3 sm:grid-cols-2">
            {filled.map((item) => (
              <div key={item.key} className={cn(item.multiline && 'sm:col-span-2')}>
                <dt className="font-mono text-[8.5px] tracking-[0.16em] text-ink-4">{item.label}</dt>
                <dd className="mt-0.5 whitespace-pre-line text-[11.5px] leading-[1.8] text-ink-2">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="px-4 py-3 text-[10.5px] text-ink-4">
            还没有填写玩法参数 · 进入编辑态可以补上
          </p>
        )}
      </section>
    );
  }

  const changeKind = (kind: GameplayKind) => {
    const hasContent =
      gameplay.title.trim() || Object.values(gameplay.params).some((value) => String(value).trim());
    if (hasContent && kind !== gameplay.kind) {
      if (!window.confirm('切换玩法类型会清空已填写的参数，确定继续？')) return;
    }
    patch({ kind, title: gameplay.title, params: {} });
  };

  return (
    <section className="mt-6 rounded-2xl border border-line bg-surface p-4" aria-label="编辑玩法卡">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2 py-[2px] font-mono text-[9px] tracking-[0.12em]"
          style={{ background: tint(type.color, 0.13), color: type.color }}
        >
          <Icon size={11} />
          玩法
        </span>
        <select
          value={gameplay.kind}
          onChange={(event) => changeKind(event.target.value as GameplayKind)}
          className="field !w-auto !py-1 !text-[11px]"
          aria-label="玩法类型"
        >
          {TYPES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
        <input
          className="field min-w-[140px] flex-1 !py-1 !text-[11.5px] sm:max-w-[260px]"
          value={gameplay.title}
          onChange={(event) => patch({ ...gameplay, title: event.target.value })}
          placeholder="卡片标题 / 关卡名（可留空）"
          aria-label="玩法标题"
        />
        <button
          type="button"
          onClick={() => patch(undefined)}
          className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] text-ink-4 transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <Trash2 size={11} />
          移除玩法
        </button>
      </div>

      <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
        {type.fields.map((field) => (
          <label key={field.key} className={cn('block', field.multiline && 'sm:col-span-2')}>
            <span className="mb-1 block font-mono text-[8.5px] tracking-[0.16em] text-ink-4">
              {field.label}
            </span>
            {field.multiline ? (
              <AutoTextarea
                className="field !py-1.5 !text-[11.5px] !leading-[1.8]"
                rows={2}
                minHeight={40}
                value={gameplay.params[field.key] || ''}
                onChange={(event) => setParam(field.key, event.target.value)}
                placeholder={field.placeholder}
              />
            ) : (
              <input
                className="field !py-1 !text-[11.5px]"
                value={gameplay.params[field.key] || ''}
                onChange={(event) => setParam(field.key, event.target.value)}
                placeholder={field.placeholder}
              />
            )}
          </label>
        ))}
      </div>

      <p className="mt-3 border-t border-line pt-2 text-[9.5px] leading-relaxed text-ink-4">
        玩法卡跟着这一场保存，也会写进剧本文本（导出 / MCP 都能读到）；多行字段在文本里会拆成多行「玩法字段：」。
      </p>
    </section>
  );
}
