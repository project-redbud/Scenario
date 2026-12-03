import {
  Crown,
  DoorOpen,
  Gift,
  Hammer,
  Map,
  MessageCircleQuestion,
  Route,
  ShoppingBag,
  Swords,
  Trophy,
} from 'lucide-react';
import {
  GAMEPLAY_BY_KEY,
  GAMEPLAY_TYPES,
  emptyGameplay,
  gameplayFields,
} from '../../shared/gameplay.js';
import type { Gameplay, GameplayKind, ScriptLine } from '../types';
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
  reward: Gift,
};

const FALLBACK_KIND: GameplayKind = 'battle';

export function GameplayLineView({ line, id }: { line: ScriptLine; id: string }) {
  const gameplay: Gameplay = line.gameplay || (emptyGameplay(FALLBACK_KIND) as Gameplay);
  const type = TYPE_BY_KEY[gameplay.kind] || TYPES[0];
  const Icon = ICONS[type.key];
  const fields = gameplayFields(gameplay) as Array<GameplayFieldDef & { value: string }>;

  return (
    <div
      id={id}
      className="scroll-mt-28 rounded-xl border border-line bg-surface-2/40 px-4 py-3"
      style={{ borderLeft: `2px solid ${type.color}` }}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2 py-[2px] font-mono text-[10px] tracking-[0.12em]"
          style={{ background: tint(type.color, 0.13), color: type.color }}
        >
          <Icon size={11} />
          {type.label}
        </span>
        {gameplay.title ? (
          <span className="text-[15px] font-medium text-ink">{gameplay.title}</span>
        ) : null}
        <span className="ml-auto font-mono text-[9px] tracking-[0.2em] text-ink-4">
          GAMEPLAY · {type.en}
        </span>
      </div>

      {fields.length ? (
        <dl className="mt-2.5 grid gap-x-5 gap-y-2 sm:grid-cols-2">
          {fields.map((field) => (
            <div key={field.key} className={cn(field.multiline && 'sm:col-span-2')}>
              <dt className="font-mono text-[10px] tracking-[0.14em] text-ink-4">{field.label}</dt>
              <dd className="mt-1 whitespace-pre-line text-[15px] leading-[1.85] text-ink-2">
                {field.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-1 text-[12px] text-ink-4">未填写玩法参数 · 编辑态可以补上</p>
      )}
    </div>
  );
}

export function GameplayLineEditor({
  line,
  patch,
}: {
  line: ScriptLine;
  patch: (value: Partial<ScriptLine>) => void;
}) {
  const gameplay: Gameplay = line.gameplay || (emptyGameplay(FALLBACK_KIND) as Gameplay);
  const type = TYPE_BY_KEY[gameplay.kind] || TYPES[0];

  const setParam = (key: string, value: string) =>
    patch({ gameplay: { ...gameplay, params: { ...gameplay.params, [key]: value } } });

  const changeKind = (kind: GameplayKind) => {
    if (kind === gameplay.kind) return;
    const hasContent =
      gameplay.title.trim() || Object.values(gameplay.params).some((value) => String(value).trim());
    if (hasContent && !window.confirm('切换玩法类型会清空已填写的参数，继续？')) return;
    patch({ gameplay: { kind, title: gameplay.title, params: {} } });
  };

  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-[3px] font-mono text-[9px]"
          style={{ background: tint(type.color, 0.13), color: type.color }}
        >
          {type.label}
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
          className="field min-w-[120px] flex-1 !py-1 !text-[13px]"
          value={gameplay.title}
          onChange={(event) => patch({ gameplay: { ...gameplay, title: event.target.value } })}
          placeholder="玩法标题 / 关卡名（可留空）"
          aria-label="玩法标题"
        />
      </div>

      <div className="grid gap-1.5 sm:grid-cols-2">
        {type.fields.map((field) => (
          <label key={field.key} className={cn('block', field.multiline && 'sm:col-span-2')}>
            <span className="mb-0.5 block font-mono text-[10px] tracking-[0.14em] text-ink-4">
              {field.label}
            </span>
            {field.multiline ? (
              <AutoTextarea
                className="field !py-1 !text-[13px] !leading-[1.75]"
                rows={2}
                minHeight={34}
                value={gameplay.params[field.key] || ''}
                onChange={(event) => setParam(field.key, event.target.value)}
                placeholder={field.placeholder}
              />
            ) : (
              <input
                className="field !py-1 !text-[13px]"
                value={gameplay.params[field.key] || ''}
                onChange={(event) => setParam(field.key, event.target.value)}
                placeholder={field.placeholder}
              />
            )}
          </label>
        ))}
      </div>
    </div>
  );
}
