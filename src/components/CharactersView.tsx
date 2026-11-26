import { Plus, Trash2 } from 'lucide-react';
import { CHARACTER_COLORS } from '../../shared/parser.js';
import { useStore } from '../lib/store';
import type { Character } from '../types';
import { cn, countChars, pad2, tint, truncate } from '../lib/utils';
import { Avatar, Button, EmptyHint, useToast } from './ui';

export function CharactersView({ editing }: { editing: boolean }) {
  const { script, actions } = useStore();
  const toast = useToast();

  if (!script) return null;

  const statsFor = (character: Character) => {
    let lines = 0;
    let words = 0;
    let quote = '';
    for (const scene of script.scenes) {
      for (const beat of scene.beats) {
        for (const line of beat.lines) {
          if (line.speaker !== character.name) continue;
          lines += 1;
          words += countChars(line.text);
          if (!quote && line.type === 'dialogue' && line.text.trim()) quote = line.text.trim();
        }
      }
    }
    const scenes = script.scenes.filter((scene) => scene.cast.includes(character.name)).length;
    return { lines, words, scenes, quote };
  };

  const addCharacter = () => {
    const id = actions.addCharacter();
    window.setTimeout(() => {
      document.getElementById(`char-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const removeCharacter = (character: Character) => {
    const used = statsFor(character).lines;
    const message = used
      ? `「${character.name}」还有 ${used} 行台词引用该名字。删除角色不会删除台词，确定继续？`
      : `删除角色「${character.name}」？`;
    if (!window.confirm(message)) return;
    actions.removeCharacter(character.id);
    toast('角色已删除');
  };

  return (
    <div className="anim-in mx-auto w-full max-w-[1040px]">
      <div className="font-mono text-[9.5px] tracking-[0.3em] text-accent">CAST · 角色档案</div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[29px] font-semibold tracking-[-0.02em] text-ink sm:text-[32px]">
            角色档案
          </h1>
          <p className="mt-2 max-w-[560px] text-[11.5px] leading-[1.85] text-ink-3">
            角色名就是台词中的说话人。改名会同步更新全部台词与出场记录；标识色用于区分每一句台词。
          </p>
        </div>
        {editing ? (
          <Button variant="primary" onClick={addCharacter}>
            <Plus size={13} />
            添加角色
          </Button>
        ) : (
          <span className="rounded-full border border-line bg-surface px-3 py-1 text-[10.5px] text-ink-4">
            进入编辑模式可修改
          </span>
        )}
      </div>

      <div className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {script.characters.map((character, index) => {
          const stats = statsFor(character);
          return (
            <div
              key={character.id}
              id={`char-${character.id}`}
              className="relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface p-5 scroll-mt-24"
            >
              <span
                className="absolute inset-x-0 top-0 h-[2px]"
                style={{ background: tint(character.color, 0.75) }}
              />

              {editing ? (
                <div className="space-y-2.5">
                  <div className="flex items-start gap-3">
                    <Avatar name={character.name} color={character.color} size={40} />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <input
                        className="field !text-[13px] !font-medium"
                        value={character.name}
                        onChange={(event) =>
                          actions.patchCharacter(character.id, { name: event.target.value })
                        }
                        placeholder="角色名"
                      />
                      <input
                        className="field !text-[11.5px]"
                        value={character.role}
                        onChange={(event) =>
                          actions.patchCharacter(character.id, { role: event.target.value })
                        }
                        placeholder="身份 / 定位"
                      />
                    </div>
                  </div>

                  <textarea
                    className="field !text-[12px] !leading-[1.8]"
                    rows={2}
                    value={character.desc}
                    onChange={(event) =>
                      actions.patchCharacter(character.id, { desc: event.target.value })
                    }
                    placeholder="一句话注脚：性格、动机、记忆点……"
                  />

                  <div>
                    <div className="mb-1.5 font-mono text-[9px] tracking-[0.16em] text-ink-4">
                      标识色
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(CHARACTER_COLORS as string[]).map((color) => (
                        <button
                          key={color}
                          type="button"
                          aria-label={`选择颜色 ${color}`}
                          onClick={() => actions.patchCharacter(character.id, { color })}
                          className={cn(
                            'h-5 w-5 rounded-full ring-offset-2 ring-offset-surface transition-all',
                            character.color === color
                              ? 'scale-110 ring-2 ring-ink/30'
                              : 'hover:scale-105',
                          )}
                          style={{ background: color }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="font-mono text-[9px] text-ink-4">
                      {stats.lines} LINES · {stats.words} 字
                    </span>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => removeCharacter(character)}
                    >
                      <Trash2 size={11} />
                      删除
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start gap-3">
                    <Avatar name={character.name} color={character.color} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-semibold text-ink">
                        {character.name}
                      </div>
                      <div className="mt-0.5 truncate text-[10.5px] text-ink-4">
                        {character.role || '未标注身份'}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[8.5px] text-ink-4">
                      CAST {pad2(index + 1)}
                    </span>
                  </div>

                  <p className="mt-3 text-[11.5px] leading-[1.8] text-ink-3">
                    {character.desc || '还没有写下这个角色的注脚。'}
                  </p>

                  {stats.quote ? (
                    <blockquote
                      className="mt-3 rounded-r-lg bg-surface-2 px-3 py-2 text-[11px] leading-[1.8] text-ink-2"
                      style={{ borderLeft: `2px solid ${tint(character.color, 0.4)}` }}
                    >
                      「{truncate(stats.quote, 54)}」
                    </blockquote>
                  ) : null}

                  <div className="mt-auto flex items-center justify-between border-t border-line pt-3 font-mono text-[9.5px] text-ink-4">
                    <span>{stats.lines} LINES</span>
                    <span>{stats.scenes} SCENES</span>
                    <span>{stats.words} 字</span>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {script.characters.length === 0 ? (
        <div className="mt-7">
          <EmptyHint
            action={
              <Button variant="soft" onClick={addCharacter}>
                <Plus size={13} />
                添加第一个角色
              </Button>
            }
          >
            还没有角色。添加角色后，在场景里写台词时就能直接选择说话人。
          </EmptyHint>
        </div>
      ) : null}

      <p className="mt-8 pb-4 text-[10.5px] leading-[1.8] text-ink-4">
        台词的字数、出场场次会实时统计。删除角色不会连带删除台词，正文里的说话人名字会保留。
      </p>
    </div>
  );
}
