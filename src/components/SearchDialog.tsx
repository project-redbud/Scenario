import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { CornerDownLeft, Layers, Loader2, Search } from 'lucide-react';
import {
  reindexSearch,
  searchLibrary,
  type LibrarySearchCharacterHit,
  type LibrarySearchHit,
  type LibrarySearchLoreHit,
} from '../lib/api';
import { useStore } from '../lib/store';
import type { LineType, ScriptLine } from '../types';
import { href, navigate } from '../lib/hooks';
import {
  aliasColor,
  aliasOf,
  characterByName,
  flashElement,
  pad2,
  setPendingLine,
  takePendingLine,
  truncate,
} from '../lib/utils';
import { Avatar, Modal, useToast } from './ui';

type Scope = 'current' | 'all';

interface Hit {
  key: string;
  scriptId: string;
  scriptTitle: string;
  context: string;
  sceneId: string;
  sceneTitle: string;
  sceneIndex: number;
  beatId: string;
  beatTitle: string;
  beatIndex: number;
  line: ScriptLine;
  color: string;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const index = text.toLowerCase().indexOf(q.toLowerCase());
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded-[3px] bg-accent/20 px-0.5 text-ink">{text.slice(index, index + q.length)}</mark>
      {text.slice(index + q.length)}
    </>
  );
}

function snippet(text: string, query: string, max = 74): string {
  const q = query.trim().toLowerCase();
  if (!q) return truncate(text, max);
  const index = text.toLowerCase().indexOf(q);
  if (index < 0) return truncate(text, max);
  const start = Math.max(0, index - 24);
  const end = Math.min(text.length, start + max);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

function fromRemote(hit: LibrarySearchHit): Hit {
  return {
    key: `${hit.script.id}-${hit.line.id}`,
    scriptId: hit.script.id,
    scriptTitle: hit.script.title,
    context: [hit.site.name, hit.project.name].filter(Boolean).join(' / '),
    sceneId: hit.scene.id,
    sceneTitle: hit.scene.title,
    sceneIndex: hit.scene.index,
    beatId: hit.beat.id,
    beatTitle: hit.beat.title,
    beatIndex: hit.beat.index,
    line: {
      id: hit.line.id,
      type: hit.line.type as LineType,
      speaker: hit.line.speaker,
      display: hit.line.display,
      cue: hit.line.cue,
      text: hit.line.text,
    },
    color: hit.color || '#7d7668',
  };
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { script, scriptId, spoilerGuard } = useStore();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [scope, setScope] = useState<Scope>('current');
  const [remote, setRemote] = useState<Hit[]>([]);
  const [remoteCharacters, setRemoteCharacters] = useState<LibrarySearchCharacterHit[]>([]);
  const [remoteLore, setRemoteLore] = useState<LibrarySearchLoreHit[]>([]);
  const [remoteTotal, setRemoteTotal] = useState(0);
  const [remoteScanned, setRemoteScanned] = useState(0);
  const [loading, setLoading] = useState(false);
  const [remoteError, setRemoteError] = useState('');
  const [rebuilding, setRebuilding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);

  const localIndex = useMemo<Hit[]>(() => {
    if (!script || !scriptId) return [];
    const items: Hit[] = [];
    script.scenes.forEach((scene, si) => {
      scene.beats.forEach((beat, bi) => {
        beat.lines.forEach((line) => {
          items.push({
            key: `${scriptId}-${line.id}`,
            scriptId,
            scriptTitle: script.meta.title || '当前剧本',
            context: '',
            sceneId: scene.id,
            sceneTitle: scene.title,
            sceneIndex: si,
            beatId: beat.id,
            beatTitle: beat.title,
            beatIndex: bi,
            line,
            color: characterByName(script, line.speaker)?.color || '#7d7668',
          });
        });
      });
    });
    return items;
  }, [script, scriptId]);

  const results = useMemo(() => {
    if (scope === 'all') return remote;
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return localIndex
      .filter((item) =>
        [item.line.speaker, item.line.display, item.line.cue, item.line.text, item.sceneTitle, item.beatTitle]
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 40);
  }, [scope, query, localIndex, remote]);

  // 全库搜索走后端，输入停下 250ms 才发请求
  useEffect(() => {
    if (!open || scope !== 'all') return;
    const q = query.trim();
    if (!q) {
      setRemote([]);
      setRemoteCharacters([]);
      setRemoteLore([]);
      setRemoteTotal(0);
      setRemoteScanned(0);
      setLoading(false);
      setRemoteError('');
      return;
    }
    setLoading(true);
    setRemoteError('');
    const token = ++requestRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const data = await searchLibrary(q);
        if (token !== requestRef.current) return;
        setRemote(data.hits.map(fromRemote));
        setRemoteCharacters(data.characters || []);
        setRemoteLore(data.lore || []);
        setRemoteTotal(data.total);
        setRemoteScanned(data.scanned);
      } catch (error) {
        if (token !== requestRef.current) return;
        setRemote([]);
        setRemoteCharacters([]);
        setRemoteLore([]);
        setRemoteTotal(0);
        setRemoteError(error instanceof Error ? error.message : '搜索失败');
      } finally {
        if (token === requestRef.current) setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, scope, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    // 没有当前剧本时只能搜全库
    setScope(scriptId ? 'current' : 'all');
    const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [open, scriptId]);

  useEffect(() => {
    setCursor(0);
  }, [query, scope]);

  useEffect(() => {
    document.getElementById(`search-hit-${cursor}`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const go = (hit: Hit) => {
    const target = href.scene(hit.scriptId, hit.sceneId, hit.beatId);
    const current = window.location.hash;
    onClose();
    if (current === target) {
      takePendingLine();
      const el = document.getElementById(`line-${hit.line.id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        flashElement(el);
      }
      return;
    }
    setPendingLine(hit.line.id);
    navigate(target);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setCursor((value) => Math.min(value + 1, Math.max(results.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setCursor((value) => Math.max(value - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const hit = results[cursor];
      if (hit) go(hit);
    }
  };

  const allScope = scope === 'all';

  return (
    <Modal open={open} onClose={onClose} width="max-w-[700px]" label="搜索剧本">
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3.5">
        <Search size={16} className="shrink-0 text-ink-4" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={allScope ? '在全部剧本中搜索角色、台词、动作…' : '搜索角色、台词、动作或分镜…'}
          className="min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-4 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setScope(allScope ? 'current' : 'all')}
          title={allScope ? '切换为只搜当前剧本' : '切换为搜索全部剧本'}
          className={`flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[10.5px] transition-colors ${
            allScope
              ? 'border-accent/35 bg-accent-soft text-accent'
              : 'border-line bg-surface-2 text-ink-3 hover:text-ink'
          }`}
        >
          <Layers size={10} />
          {allScope ? '全部剧本' : '当前剧本'}
        </button>
        <kbd className="kbd">ESC</kbd>
      </div>

      <div className="max-h-[58vh] overflow-y-auto p-2">
        {!query.trim() ? (
          allScope ? (
            <div className="px-3 py-8 text-center">
              <div className="font-mono text-[9px] tracking-[0.22em] text-ink-4">LIBRARY SEARCH</div>
              <p className="mt-2 text-[12px] text-ink-3">输入关键词，跨站点、项目与剧本一起搜索。</p>
              <p className="mt-1.5 text-[10.5px] text-ink-4">结果会标出所属剧本，点一下就能跳过去。</p>
            </div>
          ) : (
            <div className="px-2 py-3">
              <div className="px-1 pb-2 font-mono text-[9px] tracking-[0.2em] text-ink-4">
                场次跳转
              </div>
              <div className="space-y-0.5">
                {script?.scenes.map((scene, index) => (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      if (scriptId) navigate(href.scene(scriptId, scene.id));
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-ink/5"
                  >
                    <span className="font-mono text-[10px] text-ink-4">{pad2(index + 1)}</span>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-2">
                      {scene.title}
                    </span>
                    <span className="font-mono text-[9px] text-ink-4">
                      {pad2(scene.beats.length)} SHOTS
                    </span>
                  </button>
                ))}
              </div>
              <p className="px-1 pt-3 text-[10.5px] leading-relaxed text-ink-4">
                也可以直接输入台词片段，例如「星盘」「不自量力」。
              </p>
            </div>
          )
        ) : loading && allScope ? (
          <div className="flex items-center justify-center gap-2 px-4 py-10 text-[12px] text-ink-3">
            <Loader2 size={13} className="animate-spin" />
            正在搜索全部剧本…
          </div>
        ) : remoteError && allScope ? (
          <div className="px-4 py-10 text-center text-[12px] text-danger">{remoteError}</div>
        ) : results.length === 0 ? (
          <div className="px-4 py-10 text-center text-[12px] text-ink-3">
            没有找到与「{query.trim()}」相关的内容
          </div>
        ) : (
          results.map((hit, index) => {
            const alias = spoilerGuard ? aliasOf(hit.line) : '';
            const shownSpeaker = alias || hit.line.speaker;
            const color = alias ? aliasColor(alias) : hit.color;
            const active = index === cursor;
            const body = hit.line.text || hit.line.cue;
            const newGroup = allScope && (index === 0 || results[index - 1].scriptId !== hit.scriptId);
            return (
              <div key={hit.key}>
                {newGroup ? (
                  <div className="mt-1 flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[10px] text-ink-4">
                    <Layers size={10} />
                    <span className="truncate font-medium text-ink-2">{hit.scriptTitle}</span>
                    {hit.context ? <span className="truncate">· {hit.context}</span> : null}
                  </div>
                ) : null}
                <button
                  id={`search-hit-${index}`}
                  type="button"
                  onMouseEnter={() => setCursor(index)}
                  onClick={() => go(hit)}
                  className={`flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors ${
                    active ? 'bg-accent-soft' : 'hover:bg-ink/5'
                  }`}
                >
                  <span className="mt-0.5 w-5 shrink-0 text-center font-mono text-[9px] text-ink-4">
                    {pad2(hit.sceneIndex + 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5 text-[9.5px] text-ink-4">
                      <span className="truncate">{hit.sceneTitle}</span>
                      <span className="opacity-50">/</span>
                      <span>{hit.beatTitle || `分镜 ${pad2(hit.beatIndex + 1)}`}</span>
                      {hit.line.speaker ? (
                        <span
                          className="dlg-name font-medium"
                          style={{ '--c': color } as CSSProperties}
                        >
                          {shownSpeaker}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] leading-[1.7] text-ink-2">
                      <Highlight text={snippet(body, query)} query={query} />
                    </span>
                  </span>
                  {active ? (
                    <CornerDownLeft size={12} className="mt-1 shrink-0 text-accent/70" />
                  ) : null}
                </button>
              </div>
            );
          })
        )}
      </div>

      {allScope && query.trim() && (remoteCharacters.length > 0 || remoteLore.length > 0) ? (
        <div className="space-y-2 border-t border-line px-3 py-2.5">
          {remoteCharacters.length ? (
            <div>
              <div className="px-1 font-mono text-[9px] tracking-[0.18em] text-ink-4">
                角色档案 · {remoteCharacters.length}
              </div>
              <div className="mt-1 space-y-0.5">
                {remoteCharacters.map((item) => (
                  <button
                    key={`${item.project.id}-${item.character.id}`}
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(href.projectCharacters(item.project.id));
                    }}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-ink/5"
                  >
                    <Avatar
                      name={item.character.name}
                      color={item.character.color || '#7d7668'}
                      size={22}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-1.5 text-[12px] font-medium text-ink-2">
                        {item.character.name}
                        <span className="text-[9.5px] font-normal text-ink-4">
                          {item.project.name}
                          {item.character.role ? ` · ${item.character.role}` : ''}
                        </span>
                      </span>
                      {item.snippet ? (
                        <span className="mt-0.5 block truncate text-[10.5px] text-ink-4">
                          <Highlight text={item.snippet} query={query} />
                        </span>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {remoteLore.length ? (
            <div>
              <div className="px-1 font-mono text-[9px] tracking-[0.18em] text-ink-4">
                设定集 · {remoteLore.length}
              </div>
              <div className="mt-1 space-y-0.5">
                {remoteLore.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(href.lore(item.id));
                    }}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-ink/5"
                  >
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md bg-surface-2 text-[9px] text-ink-4">
                      词
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-medium text-ink-2">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[10.5px] text-ink-4">
                        <Highlight text={item.snippet} query={query} />
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between border-t border-line px-4 py-2 font-mono text-[9px] text-ink-4">
        <span className="flex items-center gap-2">
          {allScope ? (
            <button
              type="button"
              disabled={rebuilding}
              onClick={async () => {
                setRebuilding(true);
                try {
                  const result = await reindexSearch();
                  toast(`索引已重建：${result.documents} 条 / ${result.ms}ms`);
                  setQuery((value) => value);
                } catch (error) {
                  toast(error instanceof Error ? error.message : '重建失败', 'error');
                } finally {
                  setRebuilding(false);
                }
              }}
              className="rounded border border-line px-1.5 py-0.5 transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              {rebuilding ? '重建中…' : '重建索引'}
            </button>
          ) : null}
          <span>↑↓ 选择 · ↵ 跳转 · 点右上角切换搜索范围</span>
        </span>
        <span>
          {query.trim()
            ? allScope
              ? `${results.length} / ${remoteTotal} 条结果 · 扫过 ${remoteScanned} 部`
              : `${results.length} 条结果`
            : allScope
              ? '全库搜索'
              : `共 ${localIndex.length} 行正文`}
        </span>
      </div>
    </Modal>
  );
}
