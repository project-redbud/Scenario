import { ArrowDown, ArrowUp, Pause, Play, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import type { Character, Gameplay, LineType, ScriptLine } from '../types';
import { emptyGameplay } from '../../shared/gameplay.js';
import { uploadAudio } from '../lib/api';
import { useStore } from '../lib/store';
import { aliasColor, aliasOf, cn, pad2, primaryRole, tint } from '../lib/utils';
import { AutoTextarea, IconButton, TypeSwitch } from './ui';
import { GameplayLineEditor, GameplayLineView } from './GameplayLine';

/** 同一时间只让一条音频在播 */
let activeAudio: HTMLAudioElement | null = null;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function AudioCueLine({ line, id }: { line: ScriptLine; id: string }) {
  const elementRef = useRef<HTMLAudioElement | null>(null);
  const loadedRef = useRef('');
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);

  /** 只有第一次点播放时才创建 audio 元素，页面打开不会预载任何音频 */
  const ensureElement = () => {
    if (elementRef.current) return elementRef.current;
    const element = new Audio();
    element.preload = 'metadata';
    element.addEventListener('play', () => setPlaying(true));
    element.addEventListener('pause', () => setPlaying(false));
    element.addEventListener('ended', () => {
      setPlaying(false);
      setCurrent(0);
    });
    element.addEventListener('timeupdate', () => setCurrent(element.currentTime));
    element.addEventListener('loadedmetadata', () => setDuration(element.duration));
    element.addEventListener('error', () => setFailed(true));
    elementRef.current = element;
    return element;
  };

  const release = () => {
    const element = elementRef.current;
    if (!element) return;
    element.pause();
    element.removeAttribute('src');
    element.load();
    if (activeAudio === element) activeAudio = null;
    loadedRef.current = '';
  };

  useEffect(() => release, []);

  // 编辑时换了地址：释放旧资源，下次播放重新加载
  useEffect(() => {
    if (loadedRef.current && loadedRef.current !== line.src) {
      release();
      setPlaying(false);
      setCurrent(0);
      setDuration(0);
      setFailed(false);
    }
  }, [line.src]);

  const toggle = async () => {
    if (!line.src) return;
    const element = ensureElement();
    if (!loadedRef.current) {
      element.src = line.src;
      loadedRef.current = line.src;
    }
    if (element.paused) {
      if (activeAudio && activeAudio !== element) activeAudio.pause();
      activeAudio = element;
      try {
        await element.play();
      } catch {
        setFailed(true);
      }
    } else {
      element.pause();
    }
  };

  const seek = (event: MouseEvent<HTMLDivElement>) => {
    const element = elementRef.current;
    if (!element || !Number.isFinite(element.duration) || element.duration <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    element.currentTime = ratio * element.duration;
    setCurrent(element.currentTime);
  };

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  return (
    <>
      <p className="hidden text-[12px] leading-[1.9] text-ink-2 print:block">
        ♪ {line.text || '音频'}
        {line.cue ? `（${line.cue}）` : ''}
      </p>
      <div
        id={id}
        className="scroll-mt-28 rounded-xl border border-line bg-surface-2/50 px-4 py-3 print:hidden"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void toggle()}
            disabled={!line.src}
            title={line.src ? (playing ? '暂停' : '播放') : '还没有绑定音频'}
            aria-label={playing ? '暂停音频' : '播放音频'}
            className={cn(
              'grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors',
              line.src
                ? 'border-accent/40 bg-accent-soft text-accent hover:bg-accent/15'
                : 'cursor-not-allowed border-line bg-surface text-ink-4',
            )}
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-[12.5px] font-medium text-ink">{line.text || '未命名音频'}</span>
              {line.cue ? <span className="text-[10.5px] text-ink-3">{line.cue}</span> : null}
              {failed ? <span className="text-[10px] text-danger">无法播放</span> : null}
            </div>

            {line.src ? (
              <div className="mt-1.5 flex items-center gap-2">
                <div
                  className="h-[3px] flex-1 cursor-pointer rounded-full bg-ink/10"
                  onClick={seek}
                  role="presentation"
                  title="点击跳转"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <span className="shrink-0 font-mono text-[9px] text-ink-4">
                  {duration > 0 ? `${formatTime(current)} / ${formatTime(duration)}` : '--:--'}
                </span>
              </div>
            ) : (
              <div className="mt-0.5 text-[10.5px] text-ink-4">
                未绑定音频 · 在编辑模式下可上传或填地址
              </div>
            )}
          </div>

          <span className="shrink-0 font-mono text-[8.5px] tracking-[0.2em] text-ink-4">AUDIO</span>
        </div>
      </div>
    </>
  );
}

export function LineView({
  line,
  character,
  sceneRole,
  guard,
}: {
  line: ScriptLine;
  character?: Character;
  /** 这一场里的身份，优先于角色档案的基础身份 */
  sceneRole?: string;
  guard: boolean;
}) {
  const id = `line-${line.id}`;
  const alias = aliasOf(line);
  const masked = guard && Boolean(alias);
  const shown = masked ? alias : line.speaker;
  const color = masked ? aliasColor(alias) : character?.color || '#7d7668';
  const role = masked ? '' : (sceneRole || '').trim() || primaryRole(character);

  if (line.type === 'audio') {
    return <AudioCueLine line={line} id={id} />;
  }

  if (line.type === 'gameplay') {
    return <GameplayLineView line={line} id={id} />;
  }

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
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  if (!script) return null;

  const patch = (value: Partial<ScriptLine>) =>
    actions.patchLine(sceneId, beatId, line.id, value);

  const onAudioFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const { url } = await uploadAudio(file);
      patch({ src: url });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : '上传失败');
    } finally {
      setUploading(false);
    }
  };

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
    } else if (type === 'gameplay') {
      patch({ type, gameplay: line.gameplay || (emptyGameplay('battle') as Gameplay) });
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

      {line.type === 'gameplay' ? (
        <GameplayLineEditor line={line} patch={patch} />
      ) : line.type === 'audio' ? (
        <div className="mt-1.5 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              className="field !w-[190px] !py-1 !text-[12px]"
              value={line.text}
              onChange={(event) => patch({ text: event.target.value })}
              placeholder="音频名称，如「雨夜主题」"
              aria-label="音频名称"
            />
            <input
              className="field min-w-[150px] flex-1 !py-1 !font-mono !text-[10.5px]"
              value={line.src || ''}
              onChange={(event) => patch({ src: event.target.value })}
              placeholder="音频地址：/api/audio/… 或 https://…"
              aria-label="音频地址"
            />
            <label
              className={cn(
                'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[10.5px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent',
                uploading && 'cursor-wait opacity-60',
              )}
            >
              <Upload size={10} />
              {uploading ? '上传中…' : '上传'}
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                disabled={uploading}
                onChange={(event) => void onAudioFile(event.target.files?.[0])}
              />
            </label>
            {line.src ? (
              <IconButton
                className="!h-6 !w-6"
                onClick={() => patch({ src: '' })}
                title="清除音频"
              >
                <X size={12} />
              </IconButton>
            ) : null}
          </div>
          <input
            className="field !py-1 !text-[11.5px]"
            value={line.cue}
            onChange={(event) => patch({ cue: event.target.value })}
            placeholder="备注：淡入 2s / 循环 / 停"
            aria-label="音频备注"
          />
          {uploadError ? (
            <p className="text-[10.5px] text-danger">{uploadError}</p>
          ) : (
            <p className="text-[9.5px] text-ink-4">
              支持 mp3 / wav / ogg / m4a / webm / flac，单个文件上限 30 MB；上传后保存在本机 data/audio。
            </p>
          )}
        </div>
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
