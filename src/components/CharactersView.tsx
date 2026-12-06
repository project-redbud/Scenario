import { useRef, useState, type ChangeEvent } from 'react';
import { ArrowDown, ArrowUp, Download, Plus, Trash2, Upload } from 'lucide-react';
import { CHARACTER_COLORS } from '../../shared/parser.js';
import { useStore } from '../lib/store';
import {
  downloadCharacterExport,
  mergeCharacters,
  parseCharacterFile,
  type MergeSummary,
} from '../lib/characterIO';
import type { Character, Identity } from '../types';
import {
  cn,
  identitiesOf,
  pad2,
  primaryRole,
  rankCharacters,
  tint,
  truncate,
  uid,
} from '../lib/utils';
import { ConfirmDialog } from './ConfirmDialog';
import { Avatar, Button, EmptyHint, IconButton, useToast } from './ui';

export function CharactersView({ editing }: { editing: boolean }) {
  const { script, actions } = useStore();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<(MergeSummary & { fileName: string }) | null>(null);

  if (!script) return null;

  // 按台词数从多到少排列：台词多的角色通常更重要，排在前面更好找
  const ranked = rankCharacters(script);
  const lineCounts = new Map(ranked.map((entry) => [entry.character.id, entry.lines]));

  // 每个「角色 + 称呼」被多少句台词用作显示名
  const aliasUsage = new Map<string, number>();
  for (const scene of script.scenes) {
    for (const beat of scene.beats) {
      for (const line of beat.lines) {
        const alias = (line.display || '').trim();
        if (!alias) continue;
        const key = `${line.speaker}\u0000${alias}`;
        aliasUsage.set(key, (aliasUsage.get(key) || 0) + 1);
      }
    }
  }

  const addCharacter = () => {
    const id = actions.addCharacter();
    window.setTimeout(() => {
      document.getElementById(`char-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseCharacterFile(text);
    if (parsed.error) {
      toast(parsed.error, 'error');
      return;
    }
    setPending({ ...mergeCharacters(script.characters, parsed.characters), fileName: file.name });
  };

  const applyImport = () => {
    if (!pending) return;
    actions.replaceCharacters(pending.characters);
    const total = pending.added + pending.merged;
    toast(
      `已导入 ${total} 个角色：新增 ${pending.added} · 同名合并 ${pending.merged}（记得保存）`,
    );
    setPending(null);
  };

  const removeCharacter = (character: Character) => {
    const used = lineCounts.get(character.id) || 0;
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
          <h1 className="flex flex-wrap items-baseline gap-2.5 text-[29px] font-semibold tracking-[-0.02em] text-ink sm:text-[32px]">
            角色档案
            {script.characters.length > 1 ? (
              <span className="font-mono text-[9px] font-normal tracking-[0.16em] text-ink-4">
                按台词数排序
              </span>
            ) : null}
          </h1>
          <p className="mt-2 max-w-[600px] text-[11.5px] leading-[1.85] text-ink-3">
            角色档案属于整个项目，同一项目下的剧本共用一份；改名会同步所有剧本里的说话人与出场。身份轨迹按剧情顺序记录他在不同阶段被怎么称呼；台词还能单独指定「显示为」，用于身份未揭晓、化名或只闻其声的场合。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(event) => void pickFile(event)}
            aria-label="导入角色档案文件"
          />
          <Button variant="outline" onClick={() => downloadCharacterExport(script)}>
            <Download size={13} />
            导出
          </Button>
          {editing ? (
            <>
              <Button variant="outline" onClick={() => fileRef.current?.click()}>
                <Upload size={13} />
                导入
              </Button>
              <Button variant="primary" onClick={addCharacter}>
                <Plus size={13} />
                添加角色
              </Button>
            </>
          ) : (
            <span className="rounded-full border border-line bg-surface px-3 py-1 text-[10.5px] text-ink-4">
              进入编辑模式可修改
            </span>
          )}
        </div>
      </div>

      <div
        className={cn(
          'mt-7 grid gap-3 sm:grid-cols-2',
          editing ? 'xl:grid-cols-2' : 'xl:grid-cols-3',
        )}
      >
        {ranked.map(({ character, lines, words, scenes, quote, index }) => {
          const stats = { lines, words, scenes, quote };
          const identities = identitiesOf(character);

          const patchIdentities = (next: Identity[]) =>
            actions.patchCharacter(character.id, { identities: next });
          const patchIdentity = (target: number, patch: Partial<Identity>) =>
            patchIdentities(
              identities.map((identity, position) =>
                position === target ? { ...identity, ...patch } : identity,
              ),
            );
          const addIdentity = () =>
            patchIdentities([
              ...identities,
              { id: uid('i_'), name: '', role: '', note: '' },
            ]);
          const removeIdentity = (target: number) =>
            patchIdentities(identities.filter((_, position) => position !== target));
          const moveIdentity = (target: number, direction: -1 | 1) => {
            const destination = target + direction;
            if (destination < 0 || destination >= identities.length) return;
            const next = identities.slice();
            [next[target], next[destination]] = [next[destination], next[target]];
            patchIdentities(next);
          };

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
                <div className="flex flex-1 flex-col gap-2.5">
                  <div className="flex items-start gap-3">
                    <Avatar name={character.name} color={character.color} size={40} />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <input
                        className="field !text-[13px] !font-medium"
                        value={character.name}
                        onChange={(event) =>
                          actions.patchCharacter(character.id, { name: event.target.value })
                        }
                        placeholder="角色名（台词里的真名）"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(CHARACTER_COLORS as string[]).map((color) => (
                          <button
                            key={color}
                            type="button"
                            aria-label={`选择颜色 ${color}`}
                            onClick={() => actions.patchCharacter(character.id, { color })}
                            className={cn(
                              'h-4 w-4 rounded-full ring-offset-2 ring-offset-surface transition-all',
                              character.color === color
                                ? 'scale-110 ring-2 ring-ink/30'
                                : 'hover:scale-105',
                            )}
                            style={{ background: color }}
                          />
                        ))}
                      </div>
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

                  <div className="rounded-xl border border-line bg-surface-2/50 p-2">
                    <div className="flex items-baseline justify-between">
                      <span className="font-mono text-[8.5px] tracking-[0.18em] text-ink-4">
                        身份轨迹
                      </span>
                      <span className="text-[9px] text-ink-4">按剧情先后排列</span>
                    </div>

                    <div className="mt-1.5 space-y-1.5">
                      {identities.map((identity, position) => (
                        <div
                          key={identity.id}
                          className="rounded-lg border border-line bg-surface p-1.5"
                        >
                          <div className="flex items-center gap-1">
                            <span className="w-4 shrink-0 text-center font-mono text-[8px] text-ink-4">
                              {pad2(position + 1)}
                            </span>
                            <input
                              className="field !w-[84px] !py-1 !text-[11px]"
                              value={identity.name}
                              onChange={(event) =>
                                patchIdentity(position, { name: event.target.value })
                              }
                              placeholder="称呼 / 别名"
                            />
                            <input
                              className="field min-w-0 flex-1 !py-1 !text-[11px]"
                              value={identity.role}
                              onChange={(event) =>
                                patchIdentity(position, { role: event.target.value })
                              }
                              placeholder="身份 / 定位"
                            />
                            <div className="flex shrink-0 items-center">
                              <IconButton
                                className="!h-5 !w-5"
                                onClick={() => moveIdentity(position, -1)}
                                disabled={position === 0}
                                title="上移"
                              >
                                <ArrowUp size={10} />
                              </IconButton>
                              <IconButton
                                className="!h-5 !w-5"
                                onClick={() => moveIdentity(position, 1)}
                                disabled={position === identities.length - 1}
                                title="下移"
                              >
                                <ArrowDown size={10} />
                              </IconButton>
                              <IconButton
                                className="!h-5 !w-5 hover:!text-danger"
                                onClick={() => removeIdentity(position)}
                                title="删除这条身份"
                              >
                                <Trash2 size={10} />
                              </IconButton>
                            </div>
                          </div>
                          <input
                            className="field mt-1 !py-1 !text-[10px]"
                            value={identity.note}
                            onChange={(event) =>
                              patchIdentity(position, { note: event.target.value })
                            }
                            placeholder="备注：谁知道 / 何时揭示 / 只闻其声……"
                          />
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={addIdentity}
                      className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong py-1.5 text-[10.5px] text-ink-3 transition-colors hover:border-accent/40 hover:text-accent"
                    >
                      <Plus size={10} />
                      添加身份 / 称呼
                    </button>

                    {identities.length === 0 ? (
                      <p className="mt-1.5 text-[9.5px] leading-relaxed text-ink-4">
                        给同一角色补上不同阶段的称呼，台词里的「显示为」就能直接选。
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-auto flex items-center justify-between pt-2">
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
                      <div className="flex items-baseline gap-1.5">
                        <span className="truncate text-[15px] font-semibold text-ink">
                          {character.name}
                        </span>
                        {identities.length > 1 ? (
                          <span className="shrink-0 font-mono text-[8px] text-ink-4">
                            {identities.length} 身份
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 truncate text-[10.5px] text-ink-4">
                        {primaryRole(character) || '未标注身份'}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[8.5px] text-ink-4">
                      CAST {pad2(index + 1)}
                    </span>
                  </div>

                  <p className="mt-3 text-[11.5px] leading-[1.8] text-ink-3">
                    {character.desc || '还没有写下这个角色的注脚。'}
                  </p>

                  {identities.length ? (
                    <div className="mt-4">
                      <div className="font-mono text-[8.5px] tracking-[0.18em] text-ink-4">
                        身份轨迹
                      </div>
                      <ol className="mt-2 border-l border-line pl-3">
                        {identities.map((identity, position) => {
                          const used =
                            aliasUsage.get(`${character.name}\u0000${identity.name}`) || 0;
                          return (
                            <li key={identity.id} className="relative pb-2 last:pb-0">
                              <span
                                className="absolute -left-[15px] top-[5px] h-1.5 w-1.5 rounded-full ring-2 ring-surface"
                                style={{
                                  background:
                                    position === 0
                                      ? character.color
                                      : tint(character.color, 0.5),
                                }}
                              />
                              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                <span className="text-[11.5px] font-medium text-ink-2">
                                  {identity.name || '未命名称呼'}
                                </span>
                                {identity.role ? (
                                  <span className="text-[10px] text-ink-4">{identity.role}</span>
                                ) : null}
                                {used ? (
                                  <span className="font-mono text-[8.5px] text-ink-4">
                                    · {used} 句
                                  </span>
                                ) : null}
                              </div>
                              {identity.note ? (
                                <p className="mt-0.5 text-[10.5px] leading-[1.7] text-ink-4">
                                  {identity.note}
                                </p>
                              ) : null}
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  ) : (
                    <p className="mt-4 text-[10.5px] leading-relaxed text-ink-4">
                      还没有记录身份变化。进入编辑模式，可以补上他在不同阶段的称呼。
                    </p>
                  )}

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

      <ConfirmDialog
        open={Boolean(pending)}
        title="导入角色档案"
        description={pending ? `来自文件 ${pending.fileName}` : undefined}
        confirmLabel="导入"
        tone="primary"
        onConfirm={applyImport}
        onClose={() => setPending(null)}
      >
        {pending ? (
          <div className="space-y-2">
            <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5 font-mono text-[10.5px] text-ink-3">
              新增 {pending.added} · 同名合并 {pending.merged}
            </div>
            {pending.mergedNames.length ? (
              <p className="text-[11px] leading-relaxed text-ink-3">
                同名角色：
                {pending.mergedNames.slice(0, 8).join('、')}
                {pending.mergedNames.length > 8 ? ` 等 ${pending.mergedNames.length} 个` : ''}
              </p>
            ) : null}
            <p className="text-[10.5px] leading-relaxed text-ink-4">
              同名角色不会重复创建：颜色沿用现有，只补充新的身份轨迹；简介为空时用导入的补上。
            </p>
          </div>
        ) : null}
      </ConfirmDialog>

      <p className="mt-8 pb-4 text-[10.5px] leading-[1.8] text-ink-4">
        身份轨迹不影响台词归属：《显示为》只改变防剧透模式下的称呼，统计与角色仍按真实名字计算。删除角色不会连带删除台词。
      </p>
    </div>
  );
}
