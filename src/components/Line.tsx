import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Character, LineType, ScriptLine } from '../types';
import { useStore } from '../lib/store';
import { aliasColor, aliasOf, cn, pad2, primaryRole, tint } from '../lib/utils';
import { AutoTextarea, IconButton, TypeSwitch } from './ui';

export function LineView({
  line,
  character,
  guard,
}: {
  line: ScriptLine;
  character?: Character;
  guard: boolean;
}) {
  const id = `line-${line.id}`;
  const alias = aliasOf(line);
  const masked = guard && Boolean(alias);
  const shown = masked ? alias : line.speaker;
  const color = masked ? aliasColor(alias) : character?.color || '#7d7668';
  const role = masked ? '' : primaryRole(character);

  if (line.type === 'stage') {
    if (!line.text.trim()) return null;
    return (
      <div
        id={id}
        className="relative scroll-mt-28 overflow-hidden rounded-xl border border-line bg-surface-2 px-5 py-4"
      >
        <span className="absolute bottom-4 left-0 top-4 w-[2px] rounded-r bg-accent/40" />
        <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[8.5px] tracking-[0.24em] text-ink-4">
          <span className="inline-block h-1 w-1 rounded-full bg-ink-4" />
          SETTING
        </div>
        <p className="script-action leading-[2] text-ink-2">{line.text}</p>
      </div>
    );
  }

  if (line.type === 'narration') {
    if (!line.text.trim()) return null;
    return (
      <div
        id={id}
        className="scroll-mt-28 rounded-xl border border-dashed border-line-strong bg-surface/50 px-5 py-4"
      >
        <div className="flex items-center gap-2">
          <span className="rounded bg-ink px-1.5 py-[2px] font-mono text-[8.5px] tracking-[0.16em] text-paper dark:text-[#0b0d12]">
            VO
          </span>
          <span className="text-[10px] text-ink-4">
            {shown || '旁白'}
            {line.cue ? ` · ${line.cue}` : ''}
          </span>
          {masked ? (
            <span className="font-mono text-[8px] tracking-[0.14em] text-ink-4">ALIAS</span>
          ) : null}
        </div>
        <p className="script-action mt-2 leading-[2] text-ink-2">{line.text}</p>
      </div>
    );
  }

  if (line.type === 'dialogue') {
    if (!line.text.trim() && !line.cue.trim()) return null;
    return (
      <div
        id={id}
        className="group relative scroll-mt-28 rounded-lg py-1 pl-4"
      >
        <span
          className="absolute bottom-2 left-0 top-2 w-[2px] rounded-full"
          style={{ background: tint(color, 0.55) }}
        />
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            className="dlg-name text-[12.5px] font-semibold tracking-[0.01em]"
            style={{ '--c': color } as CSSProperties}
          >
            {shown}
          </span>
          {role ? <span className="text-[9.5px] text-ink-4">{role}</span> : null}
          {masked ? (
            <span className="font-mono text-[8px] tracking-[0.14em] text-ink-4">ALIAS</span>
          ) : null}
          <span className="ml-auto hidden max-w-[240px] truncate font-mono text-[8.5px] tracking-[0.14em] text-ink-4 group-hover:inline">
            {!masked && alias
              ? `ALIAS · ${alias}`
              : line.text.trim()
                ? 'DIALOGUE'
                : 'ACTION IN CUE'}
          </span>
        </div>
        {line.cue.trim() ? (
          <p
            className={cn(
              'mt-1 leading-[1.95]',
              line.text.trim() ? 'script-cue text-ink-3' : 'script-action text-ink-2',
            )}
          >
            （{line.cue}）
          </p>
        ) : null}
        {line.text.trim() ? (
          <p className="script-say mt-1 leading-[2.05] text-ink">{line.text}</p>
        ) : null}
      </div>
    );
  }

  if (!line.text.trim()) return null;
  return (
    <p id={id} className="script-action scroll-mt-28 -mx-3 rounded-lg px-3 py-0.5 leading-[2.05] text-ink-2">
      {line.text}
    </p>
  );
}

export function LineEditor({
  line,
  index,
  total,
  sceneId,
  beatId,
  cast,
}: {
  line: ScriptLine;
  index: number;
  total: number;
  sceneId: string;
  beatId: string;
  cast: string[];
}) {
  const { script, actions } = useStore();
  if (!script) return null;

  const patch = (value: Partial<ScriptLine>) =>
    actions.patchLine(sceneId, beatId, line.id, value);

  const speakers = Array.from(
    new Set(
      [
        ...(line.type === 'narration' ? ['旁白', '画外音', '独白'] : []),
        ...cast,
        ...script.characters.map((character) => character.name),
        line.speaker,
      ].filter(Boolean),
    ),
  );

  const speakerCharacter = script.characters.find(
    (character) => character.name === line.speaker,
  );
  const speakerColor = speakerCharacter?.color;

  const aliasOptions = Array.from(
    new Set(
      [
        ...(speakerCharacter?.identities || []).map((identity) => identity.name.trim()),
        ...script.characters.flatMap((character) =>
          (character.identities || []).map((identity) => identity.name.trim()),
        ),
      ].filter(Boolean),
    ),
  );

  const changeType = (type: LineType) => {
    if (type === 'dialogue') {
      patch({
        type,
        speaker: line.speaker || cast[0] || script.characters[0]?.name || '角色',
      });
    } else if (type === 'narration') {
      patch({ type, speaker: line.speaker || '旁白' });
    } else {
      patch({ type });
    }
  };

  return (
    <div className="rounded-xl border border-line bg-surface p-2 transition-colors focus-within:border-line-strong">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-5 shrink-0 text-center font-mono text-[9px] text-ink-4">
          {pad2(index + 1)}
        </span>
        <TypeSwitch value={line.type} onChange={changeType} />

        {line.type === 'dialogue' || line.type === 'narration' ? (
          <span className="flex items-center gap-1.5">
            {speakerColor ? (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: speakerColor }}
              />
            ) : null}
            <input
              className="field !w-[100px] !py-1 !text-[11.5px]"
              list={`speakers-${line.id}`}
              value={line.speaker}
              onChange={(event) => patch({ speaker: event.target.value })}
              onBlur={() => {
                if (line.type === 'dialogue') {
                  actions.ensureCharacter(line.speaker, sceneId);
                }
              }}
              placeholder="说话人"
              aria-label="说话人"
            />
            <datalist id={`speakers-${line.id}`}>
              {speakers.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <input
              className="field !w-[104px] !py-1 !text-[11.5px]"
              list={`aliases-${line.id}`}
              value={line.display}
              onChange={(event) => patch({ display: event.target.value })}
              placeholder="显示为"
              aria-label="防剧透显示名"
              title="开启防剧透后，用这里的称呼替代真名；留空则显示真名"
            />
            <datalist id={`aliases-${line.id}`}>
              {aliasOptions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </span>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center">
          <IconButton
            className="!h-6 !w-6"
            onClick={() => actions.moveLine(sceneId, beatId, line.id, -1)}
            disabled={index === 0}
            title="上移"
          >
            <ArrowUp size={12} />
          </IconButton>
          <IconButton
            className="!h-6 !w-6"
            onClick={() => actions.moveLine(sceneId, beatId, line.id, 1)}
            disabled={index === total - 1}
            title="下移"
          >
            <ArrowDown size={12} />
          </IconButton>
          <IconButton
            className="!h-6 !w-6 hover:!text-danger"
            onClick={() => actions.removeLine(sceneId, beatId, line.id)}
            title="删除这一行"
          >
            <Trash2 size={12} />
          </IconButton>
        </div>
      </div>

      {line.type === 'dialogue' || line.type === 'narration' ? (
        <AutoTextarea
          className="field mt-1.5 !bg-surface-2/60 !text-[11.5px] !leading-[1.8]"
          rows={1}
          minHeight={30}
          value={line.cue}
          onChange={(event) => patch({ cue: event.target.value })}
          placeholder="括注：动作 / 心理 / 语气（可留空，会随台词同步呈现）"
        />
      ) : null}

      <AutoTextarea
        className="field mt-1.5 !text-[13px] !leading-[1.85]"
        rows={1}
        minHeight={40}
        value={line.text}
        onChange={(event) => patch({ text: event.target.value })}
        placeholder={
          line.type === 'dialogue'
            ? '台词正文。若动作已写进括注，这里可以留空。'
            : line.type === 'narration'
              ? '旁白 / 画外音内容……'
              : line.type === 'stage'
                ? '开场环境、光线、氛围……'
                : '动作、心理或环境描写……'
        }
      />
    </div>
  );
}
