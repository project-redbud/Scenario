import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import { useStore } from '../lib/store';
import type { Beat, Scene, ScriptLine } from '../types';
import { href, navigate } from '../lib/hooks';
import { aliasColor, aliasOf, characterByName, flashElement, pad2, setPendingLine, takePendingLine, truncate } from '../lib/utils';
import { Modal } from './ui';

interface Hit {
  scene: Scene;
  beat: Beat;
  line: ScriptLine;
  si: number;
  bi: number;
  haystack: string;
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

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { script, scriptId, spoilerGuard } = useStore();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const index = useMemo<Hit[]>(() => {
    if (!script) return [];
    const items: Hit[] = [];
    script.scenes.forEach((scene, si) => {
      scene.beats.forEach((beat, bi) => {
        beat.lines.forEach((line) => {
          items.push({
            scene,
            beat,
            line,
            si,
            bi,
            haystack: [line.speaker, line.display, line.cue, line.text, scene.title, beat.title]
              .join(' ')
              .toLowerCase(),
          });
        });
      });
    });
    return items;
  }, [script]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return index.filter((item) => item.haystack.includes(q)).slice(0, 40);
  }, [index, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    document.getElementById(`search-hit-${cursor}`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const go = (hit: Hit) => {
    if (!scriptId) return;
    const target = href.scene(scriptId, hit.scene.id, hit.beat.id);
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

  return (
    <Modal open={open} onClose={onClose} width="max-w-[660px]" label="搜索剧本">
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3.5">
        <Search size={16} className="shrink-0 text-ink-4" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="搜索角色、台词、动作或分镜…"
          className="min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-4 focus:outline-none"
        />
        <kbd className="kbd">ESC</kbd>
      </div>

      <div className="max-h-[58vh] overflow-y-auto p-2">
        {!query.trim() ? (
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
        ) : results.length === 0 ? (
          <div className="px-4 py-10 text-center text-[12px] text-ink-3">
            没有找到与「{query.trim()}」相关的内容
          </div>
        ) : (
          results.map((hit, index) => {
            const character = characterByName(script, hit.line.speaker);
            const alias = spoilerGuard ? aliasOf(hit.line) : '';
            const shownSpeaker = alias || hit.line.speaker;
            const active = index === cursor;
            const body = hit.line.text || hit.line.cue;
            return (
              <button
                key={`${hit.line.id}-${index}`}
                id={`search-hit-${index}`}
                type="button"
                onMouseEnter={() => setCursor(index)}
                onClick={() => go(hit)}
                className={`flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors ${
                  active ? 'bg-accent-soft' : 'hover:bg-ink/5'
                }`}
              >
                <span className="mt-0.5 w-5 shrink-0 text-center font-mono text-[9px] text-ink-4">
                  {pad2(hit.si + 1)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-[9.5px] text-ink-4">
                    <span className="truncate">{hit.scene.title}</span>
                    <span className="opacity-50">/</span>
                    <span>{hit.beat.title || `分镜 ${pad2(hit.bi + 1)}`}</span>
                    {hit.line.speaker ? (
                      <span
                        className="dlg-name font-medium"
                        style={
                          {
                            '--c': alias ? aliasColor(alias) : character?.color || '#7d7668',
                          } as CSSProperties
                        }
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
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-4 py-2 font-mono text-[9px] text-ink-4">
        <span>↑↓ 选择 · ↵ 跳转</span>
        <span>{query.trim() ? `${results.length} 条结果` : `共 ${index.length} 行正文`}</span>
      </div>
    </Modal>
  );
}
