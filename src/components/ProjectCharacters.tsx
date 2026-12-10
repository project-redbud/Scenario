import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowUpRight,
  Download,
  Grid3X3,
  Network,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { CHARACTER_COLORS } from '../../shared/parser.js';
import {
  fetchLore,
  fetchProjectCharacters,
  resetProjectCharacterStats,
  saveProjectCharacters,
  type CharacterStat,
} from '../lib/api';
import { useWorkspace } from '../lib/workspace';
import { href } from '../lib/hooks';
import { mergeCharacters, parseCharacterFile, type MergeSummary } from '../lib/characterIO';
import type { Character, Identity } from '../types';
import { cn, identitiesOf, tint, uid } from '../lib/utils';
import { ConfirmDialog } from './ConfirmDialog';
import { MatrixDialog } from './MatrixDialog';
import { RelationGraphDialog } from './RelationGraphDialog';
import { normalizeWikiTitle } from './WikiText';
import { Avatar, Button, EmptyHint, IconButton, Modal, ModalHeader, useToast } from './ui';

function downloadProjectCharacters(title: string, characters: Character[]) {
  const safe = (title || '项目').replace(/[\\/:*?"<>|]/g, '_');
  const payload = {
    app: 'scenario-studio',
    kind: 'characters',
    version: 1,
    exportedAt: new Date().toISOString(),
    project: title,
    count: characters.length,
    characters: characters.map((character) => ({
      name: character.name,
      color: character.color,
      desc: character.desc,
      identities: character.identities.map((identity) => ({
        name: identity.name,
        role: identity.role,
        note: identity.note,
      })),
    })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `角色档案-${safe}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** 项目页的紧凑预览：按全项目台词数排序，点进去看完整档案 */
export function ProjectCharactersPreview({ projectId }: { projectId: string }) {
  const [data, setData] = useState<{
    characters: Character[];
    stats: Record<string, CharacterStat>;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    fetchProjectCharacters(projectId, true)
      .then((next) => {
        if (alive) setData(next);
      })
      .catch(() => {
        if (alive) setData({ characters: [], stats: {} });
      });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const characters = data?.characters || [];
  const stats = data?.stats || {};
  const sorted = [...characters].sort((a, b) => {
    const delta = (stats[b.name]?.lines || 0) - (stats[a.name]?.lines || 0);
    return delta !== 0 ? delta : a.name.localeCompare(b.name, 'zh');
  });

  return (
    <section id="p-characters" className="mt-10 scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <Users size={14} className="self-center text-ink-4" />
          <h2 className="text-[16px] font-semibold tracking-tight text-ink">角色档案</h2>
          <span className="font-mono text-[10px] text-ink-4">{characters.length} 位</span>
          <span className="text-[10px] text-ink-4">项目内剧本共用 · 按台词数排序</span>
        </div>
        <a
          href={href.projectCharacters(projectId)}
          className="group flex items-center gap-1 text-[11px] text-ink-3 transition-colors hover:text-accent"
        >
          查看完整档案
          <ArrowUpRight size={12} className="transition-transform group-hover:-translate-y-0.5" />
        </a>
      </div>

      {data === null ? (
        <p className="mt-4 text-[11px] text-ink-4">统计台词中…</p>
      ) : sorted.length === 0 ? (
        <p className="mt-4 text-[11.5px] text-ink-4">
          还没有角色。
          <a href={href.projectCharacters(projectId)} className="ml-1 text-accent hover:underline">
            去添加 →
          </a>
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {sorted.slice(0, 8).map((character) => (
            <a
              key={character.id}
              href={href.projectCharacters(projectId)}
              className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 transition-colors hover:border-line-strong hover:bg-surface-2"
              title={character.desc || character.name}
            >
              <Avatar name={character.name} color={character.color} size={22} />
              <span className="text-[11.5px] text-ink-2">{character.name}</span>
              <span className="font-mono text-[9px] text-ink-4">
                {stats[character.name]?.lines ?? 0} 句
              </span>
            </a>
          ))}
          {sorted.length > 8 ? (
            <a
              href={href.projectCharacters(projectId)}
              className="flex items-center rounded-full border border-dashed border-line-strong px-3 py-1 font-mono text-[10px] text-ink-4 transition-colors hover:border-accent/40 hover:text-accent"
            >
              +{sorted.length - 8}
            </a>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** 项目级角色档案：项目页区块与「角色档案」页共用 */
export function ProjectCharacters({
  projectId,
  projectName,
  variant = 'section',
}: {
  projectId: string;
  projectName?: string;
  variant?: 'section' | 'page';
}) {
  const toast = useToast();
  const { refresh } = useWorkspace();
  const fileRef = useRef<HTMLInputElement>(null);
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [stats, setStats] = useState<Record<string, CharacterStat>>({});
  const [draft, setDraft] = useState<Character[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statsBusy, setStatsBusy] = useState(false);
  const [detail, setDetail] = useState<Character | null>(null);
  const [filter, setFilter] = useState('');
  const [onlyVoiced, setOnlyVoiced] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [loreIds, setLoreIds] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<(MergeSummary & { fileName: string }) | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchProjectCharacters(projectId, true);
      setCharacters(data.characters);
      setStats(data.stats);
    } catch (err) {
      toast(err instanceof Error ? err.message : '读取角色档案失败', 'error');
      setCharacters([]);
    }
  }, [projectId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    fetchLore()
      .then((data) => {
        if (!alive) return;
        const map: Record<string, string> = {};
        for (const entry of data.entries || []) map[normalizeWikiTitle(entry.title)] = entry.id;
        setLoreIds(map);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const startEdit = () => {
    setDraft(JSON.parse(JSON.stringify(characters || [])));
    setEditing(true);
  };

  const patch = (id: string, next: Partial<Character>) => {
    setDraft((prev) =>
      (prev || []).map((character) =>
        character.id === id ? { ...character, ...next } : character,
      ),
    );
  };

  const patchIdentities = (id: string, identities: Identity[]) => patch(id, { identities });

  const addCharacter = () => {
    if (!draft) return;
    setDraft([
      ...draft,
      {
        id: uid('c'),
        name: '新角色',
        color: CHARACTER_COLORS[draft.length % CHARACTER_COLORS.length],
        desc: '',
        identities: [],
      },
    ]);
  };

  const save = async () => {
    if (!draft) return;
    const cleaned = draft
      .map((character) => ({
        ...character,
        name: character.name.trim() || '未命名角色',
        identities: character.identities.filter(
          (identity) => identity.name.trim() || identity.role.trim(),
        ),
      }))
      .filter((character) => character.name);
    setBusy(true);
    try {
      const result = await saveProjectCharacters(projectId, cleaned);
      setCharacters(result.characters);
      setEditing(false);
      setDraft(null);
      await refresh();
      await load();
      toast(
        result.renamedScripts
          ? `角色档案已保存，${result.renamedScripts} 个剧本同步了改名`
          : '角色档案已保存',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !draft) return;
    const parsed = parseCharacterFile(await file.text());
    if (parsed.error) {
      toast(parsed.error, 'error');
      return;
    }
    setPending({ ...mergeCharacters(draft, parsed.characters), fileName: file.name });
  };

  const applyImport = () => {
    if (!pending) return;
    setDraft(pending.characters);
    toast(`已并入 ${pending.added + pending.merged} 个角色，记得保存`);
    setPending(null);
  };

  const refreshStats = async () => {
    setStatsBusy(true);
    try {
      await resetProjectCharacterStats(projectId);
      await load();
      toast('统计已重算');
    } catch (err) {
      toast(err instanceof Error ? err.message : '重算失败', 'error');
    } finally {
      setStatsBusy(false);
    }
  };

  const list = characters || [];
  const rawShown = editing ? draft || [] : list;
  // 按全项目台词数从多到少排序（同数按名字）
  const keyword = filter.trim().toLowerCase();
  const filteredShown = rawShown.filter((character) => {
    if (onlyVoiced && (stats[character.name]?.lines || 0) === 0) return false;
    if (!keyword) return true;
    return [
      character.name,
      character.desc,
      ...(character.identities || []).map(
        (identity) => `${identity.name} ${identity.role} ${identity.note}`,
      ),
    ]
      .join(' ')
      .toLowerCase()
      .includes(keyword);
  });

  const shown = [...filteredShown].sort((a, b) => {
    const delta = (stats[b.name]?.lines || 0) - (stats[a.name]?.lines || 0);
    return delta !== 0 ? delta : a.name.localeCompare(b.name, 'zh');
  });
  const isPage = variant === 'page';

  return (
    <section id="p-characters" className={cn('scroll-mt-24', isPage ? '' : 'mt-10')}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-baseline gap-2">
          {isPage ? (
            <span className="text-[11px] text-ink-4">
              {shown.length} 位角色 · 项目内剧本共用 · 按台词数排序
            </span>
          ) : (
            <>
              <Users size={14} className="self-center text-ink-4" />
              <h2 className="text-[16px] font-semibold tracking-tight text-ink">角色档案</h2>
              <span className="font-mono text-[10px] text-ink-4">{shown.length}</span>
              <span className="hidden text-[10px] text-ink-4 sm:inline">项目内剧本共用 · 按台词数排序</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(event) => void pickFile(event)}
            aria-label="导入项目角色档案"
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setGraphOpen(true)}
            title="角色关系图：实线确认、虚线候选"
          >
            <Network size={12} />
            关系图
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setMatrixOpen(true)}
            title="按场次查看每个角色说了多少句"
          >
            <Grid3X3 size={12} />
            出场矩阵
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void refreshStats()}
            disabled={statsBusy || characters === null}
            title="重新读取全部剧本，重算台词数与出场场次"
          >
            <RefreshCw size={12} className={statsBusy ? 'animate-spin' : undefined} />
            重算统计
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => downloadProjectCharacters(projectName || '项目', shown)}
          >
            <Download size={12} />
            导出
          </Button>
          {editing ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
                <Upload size={12} />
                导入
              </Button>
              <Button size="sm" variant="ghost" onClick={addCharacter}>
                <Plus size={12} />
                添加角色
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setDraft(null);
                }}
                disabled={busy}
              >
                取消
              </Button>
              <Button size="sm" variant="primary" onClick={() => void save()} disabled={busy}>
                保存
              </Button>
            </>
          ) : (
            <Button size="sm" variant="soft" onClick={startEdit}>
              <PencilLine size={12} />
              编辑档案
            </Button>
          )}
        </div>
      </div>

      {characters && characters.length > 3 ? (
        <div className="mt-3 flex items-center gap-2">
          <div className="relative w-full max-w-[320px]">
            <Search
              size={12}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4"
            />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="搜索角色 / 身份 / 简介"
              aria-label="搜索角色档案"
              className="field !py-1.5 !pl-7 !text-[11.5px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyVoiced((value) => !value)}
            className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
              onlyVoiced
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-line text-ink-4 hover:text-ink'
            }`}
          >
            只看有台词
          </button>
          {keyword ? (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="text-[10px] text-ink-4 transition-colors hover:text-ink"
            >
              清除
            </button>
          ) : null}
          {keyword ? (
            <span className="font-mono text-[9.5px] text-ink-4">
              {filteredShown.length} / {rawShown.length}
            </span>
          ) : null}
        </div>
      ) : null}

      {characters === null ? (
        <p className="py-6 text-[11px] text-ink-4">读取中…</p>
      ) : shown.length === 0 ? (
        <div className="mt-4">
          <EmptyHint>
            {keyword ? '没有匹配的角色，换个词试试。' : '还没有角色。添加角色后，项目内所有剧本都能选到这个名字。'}
          </EmptyHint>
        </div>
      ) : (
        <div
          className={cn(
            'mt-4 grid gap-3',
            isPage ? 'sm:grid-cols-2 xl:grid-cols-3' : 'sm:grid-cols-2 xl:grid-cols-3',
          )}
        >
          {shown.map((character) => {
            const identities = identitiesOf(character);
            return (
              <div
                key={character.id}
                className="relative flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5"
              >
                <span
                  className="absolute inset-x-0 top-0 h-[2px]"
                  style={{ background: tint(character.color, 0.75) }}
                />
                {!editing && stats[character.name] ? (
                  <span className="absolute right-3 top-2.5 rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11.5px] leading-none text-ink-3">
                    {stats[character.name].lines} 句 · {stats[character.name].scenes} 场
                  </span>
                ) : null}
                <div className="flex items-start gap-2.5">
                  <Avatar name={character.name} color={character.color} size={30} />
                  {editing ? (
                    <input
                      className="field !py-1 !text-[12.5px] !font-medium"
                      value={character.name}
                      onChange={(event) => patch(character.id, { name: event.target.value })}
                      aria-label="角色名"
                    />
                  ) : (
                    <div className="min-w-0 flex-1 pr-16">
                      <div className="truncate text-[13px] font-medium text-ink">
                        {character.name}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-ink-4">
                        {identities[0]?.role || '未标注身份'}
                      </div>
                    </div>
                  )}
                  {editing ? (
                    <IconButton
                      className="!h-7 !w-7 hover:!text-danger"
                      title="删除角色"
                      onClick={() =>
                        setDraft((prev) => (prev || []).filter((item) => item.id !== character.id))
                      }
                    >
                      <Trash2 size={12} />
                    </IconButton>
                  ) : null}
                </div>

                {editing ? (
                  <div className="flex flex-wrap gap-1">
                    {(CHARACTER_COLORS as string[]).map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`选择颜色 ${color}`}
                        onClick={() => patch(character.id, { color })}
                        className={cn(
                          'h-3.5 w-3.5 rounded-full ring-offset-2 ring-offset-surface transition-transform',
                          character.color === color ? 'scale-110 ring-2 ring-ink/30' : 'hover:scale-105',
                        )}
                        style={{ background: color }}
                      />
                    ))}
                  </div>
                ) : null}

                {identities.length ? (
                  <div className="flex flex-wrap gap-1">
                    {identities.map((identity) => (
                      <span
                        key={identity.id}
                        className="rounded-full border border-line px-1.5 py-[1px] text-[9.5px] text-ink-4"
                        title={identity.note || undefined}
                      >
                        {identity.name}
                        {identity.role ? ` · ${identity.role}` : ''}
                      </span>
                    ))}
                  </div>
                ) : null}

                {editing ? (
                  <div className="space-y-1">
                    {identities.map((identity) => (
                      <div key={identity.id} className="flex gap-1">
                        <input
                          className="field !py-1 !text-[10.5px]"
                          value={identity.name}
                          placeholder="称呼"
                          onChange={(event) =>
                            patchIdentities(
                              character.id,
                              identities.map((item) =>
                                item.id === identity.id ? { ...item, name: event.target.value } : item,
                              ),
                            )
                          }
                        />
                        <input
                          className="field !py-1 !text-[10.5px]"
                          value={identity.role}
                          placeholder="身份"
                          onChange={(event) =>
                            patchIdentities(
                              character.id,
                              identities.map((item) =>
                                item.id === identity.id ? { ...item, role: event.target.value } : item,
                              ),
                            )
                          }
                        />
                        <IconButton
                          className="!h-7 !w-7"
                          title="删除这条身份"
                          onClick={() =>
                            patchIdentities(
                              character.id,
                              identities.filter((item) => item.id !== identity.id),
                            )
                          }
                        >
                          <Trash2 size={11} />
                        </IconButton>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        patchIdentities(character.id, [
                          ...identities,
                          { id: uid('i'), name: '', role: '', note: '' },
                        ])
                      }
                      className="text-[10px] text-ink-4 transition-colors hover:text-accent"
                    >
                      ＋ 添加身份
                    </button>
                  </div>
                ) : character.desc ? (
                  <button
                    type="button"
                    onClick={() => setDetail(character)}
                    className="group/desc -mx-1 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-ink/5"
                    title="查看完整描述"
                  >
                    <p className="line-clamp-2 text-[10.5px] leading-[1.7] text-ink-4">
                      {character.desc}
                    </p>
                    {character.desc.length > 48 ? (
                      <span className="mt-1 inline-flex items-center gap-0.5 text-[9.5px] text-ink-4 transition-colors group-hover/desc:text-accent">
                        阅读全文
                        <ArrowUpRight size={9} />
                      </span>
                    ) : null}
                  </button>
                ) : null}

                {editing ? (
                  <textarea
                    className="field !py-1 !text-[10.5px] !leading-[1.7]"
                    rows={1}
                    value={character.desc}
                    placeholder="简介（可选）"
                    onChange={(event) => patch(character.id, { desc: event.target.value })}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <RelationGraphDialog
        open={graphOpen}
        onClose={() => setGraphOpen(false)}
        projectId={projectId}
      />

      <MatrixDialog
        open={matrixOpen}
        onClose={() => setMatrixOpen(false)}
        projectId={projectId}
      />

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        width="max-w-[560px]"
        label="角色详情"
      >
        <ModalHeader
          title={detail?.name || ''}
          desc={detail ? identitiesOf(detail)[0]?.role || '未标注身份' : undefined}
          onClose={() => setDetail(null)}
        />
        <div className="px-5 py-4">
          {detail && stats[detail.name] ? (
            <div className="font-mono text-[10px] tracking-[0.1em] text-ink-4">
              {stats[detail.name].lines} 句 · {stats[detail.name].scenes} 场
            </div>
          ) : null}
          {detail?.identities.length ? (
            <div className="mt-3 flex flex-wrap gap-1">
              {detail.identities.map((identity) => (
                <span
                  key={identity.id}
                  className="rounded-full border border-line px-1.5 py-[1px] text-[9.5px] text-ink-4"
                  title={identity.note || undefined}
                >
                  {identity.name}
                  {identity.role ? ` · ${identity.role}` : ''}
                </span>
              ))}
            </div>
          ) : null}
          {detail && loreIds[normalizeWikiTitle(detail.name)] ? (
            <a
              href={href.lore(loreIds[normalizeWikiTitle(detail.name)])}
              onClick={() => setDetail(null)}
              className="mt-3 inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
            >
              在设定集里查看「{detail.name}」
              <ArrowUpRight size={11} />
            </a>
          ) : null}
          <p className="mt-3 whitespace-pre-wrap text-[12.5px] leading-[1.9] text-ink-2">
            {detail?.desc || '（没有简介）'}
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(pending)}
        title="导入角色档案"
        description={pending ? `来自文件 ${pending.fileName}` : undefined}
        confirmLabel="并入"
        tone="primary"
        onConfirm={applyImport}
        onClose={() => setPending(null)}
      >
        {pending ? (
          <div className="space-y-2">
            <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5 font-mono text-[10.5px] text-ink-3">
              新增 {pending.added} · 同名合并 {pending.merged}
            </div>
            <p className="text-[10.5px] leading-relaxed text-ink-4">
              同名角色保留现有颜色，只补进新的身份轨迹；还需要点「保存」才会写回项目。
            </p>
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
