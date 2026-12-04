import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  Bot,
  CloudDownload,
  ExternalLink,
  Link2,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unplug,
} from 'lucide-react';
import {
  createLore,
  deleteLore,
  fetchLore,
  fetchWikiStatus,
  importLore,
  syncLore,
  updateLore,
  wikiLogin,
  wikiLogout,
  wikiSearch,
} from '../lib/api';
import { href, navigate } from '../lib/hooks';
import type { LoreEntry, WikiSearchResult, WikiStatus } from '../types';
import { cn, formatDate } from '../lib/utils';
import { WikiText, normalizeWikiTitle, type WikiLinkResolver } from './WikiText';
import { Button, IconButton, Modal, ModalHeader, useToast } from './ui';

const BODY_PLACEHOLDER = [
  '== 小节 ==',
  "'''重点''' 与 ''斜体''",
  '[[另一个词条|显示文字]]',
  '* 列表项',
  '{| class="wikitable"',
  '! 列 !! 说明',
  '|-',
  '| 值 || 说明',
  '|}',
].join('\n');

const SYNTAX_HINT =
  "== 标题 == · '''粗体''' · ''斜体'' · [[词条|显示]] · [https://链接 文字] · * 列表 · {| 表格 |} · {{模板}} 显示为占位";

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'wiki', label: '来自 Wiki' },
  { key: 'local', label: '本地' },
] as const;

function wikiPageUrl(wiki: { baseUrl: string; page: string }): string {
  const base = wiki.baseUrl.replace(/\/+$/, '');
  return `${base}/index.php?title=${encodeURIComponent(wiki.page.replace(/\s+/g, '_'))}`;
}

function excerpt(body: string): string {
  return body
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'''|''/g, '')
    .replace(/[=*#:|!{}[\]<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 52);
}

export function LoreView({ entryId }: { entryId?: string }) {
  const toast = useToast();
  const [entries, setEntries] = useState<LoreEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all');
  const [status, setStatus] = useState<WikiStatus | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editFor, setEditFor] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', body: '', tags: '' });
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchLore();
      setEntries(data.entries);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取设定集失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    fetchWikiStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [refresh]);

  const selected = entries.find((entry) => entry.id === entryId) || null;
  const editing = Boolean(selected && editFor === selected.id);

  const localLinks = useMemo(() => {
    const map = new Map<string, LoreEntry>();
    for (const entry of entries) map.set(normalizeWikiTitle(entry.title), entry);
    return map;
  }, [entries]);

  const resolveLink = useCallback<WikiLinkResolver>(
    (title) => {
      const hit = localLinks.get(normalizeWikiTitle(title));
      return hit ? { href: href.lore(hit.id), title: hit.title } : null;
    },
    [localLinks],
  );

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [entryId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter !== 'all' && entry.source !== filter) return false;
      if (!q) return true;
      return entry.title.toLowerCase().includes(q) || entry.body.toLowerCase().includes(q);
    });
  }, [entries, filter, query]);

  const startEdit = (entry: LoreEntry) => {
    setDraft({ title: entry.title, body: entry.body, tags: entry.tags.join('、') });
    setEditFor(entry.id);
  };

  const createLocal = async () => {
    setBusy(true);
    try {
      const entry = await createLore({ title: '未命名设定', body: '' });
      await refresh();
      navigate(href.lore(entry.id));
      setDraft({ title: entry.title, body: '', tags: '' });
      setEditFor(entry.id);
      toast('已新建设定，写完记得保存');
    } catch (err) {
      toast(err instanceof Error ? err.message : '新建设定失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await updateLore(selected.id, {
        title: draft.title.trim() || '未命名设定',
        body: draft.body,
        tags: draft.tags
          .split(/[、,，\s]+/)
          .map((tag) => tag.trim())
          .filter(Boolean),
      });
      await refresh();
      setEditFor(null);
      toast('已保存');
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const sync = async (entry: LoreEntry) => {
    setBusy(true);
    try {
      await syncLore(entry.id);
      await refresh();
      toast(`已从「${entry.wiki?.page}」重新拉取`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '同步失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (entry: LoreEntry) => {
    if (!window.confirm(`删除设定「${entry.title}」？这一操作不会影响 MediaWiki 上的原词条。`)) return;
    try {
      await deleteLore(entry.id);
      await refresh();
      navigate(href.lore());
      toast('已删除');
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  return (
    <div className="anim-in mx-auto w-full max-w-[1280px]">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
        <div>
          <div className="rule-label">LORE</div>
          <h1 className="mt-2 text-[24px] font-semibold tracking-tight text-ink">设定集</h1>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-3">
            MediaWiki 词条作为只读镜像同步过来，也可以手写本地条目；两种都用同一套 Wiki 语法。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConnectOpen(true)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors',
              status?.loggedIn
                ? 'border-accent/30 bg-accent-soft text-accent'
                : 'border-line bg-surface text-ink-3 hover:border-line-strong',
            )}
            title="配置 MediaWiki 地址与机器人账号"
          >
            <Bot size={12} />
            {status?.loggedIn ? `已连接 · ${status.user}` : status?.configured ? '未登录' : '连接 Wiki'}
          </button>
          <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
            <CloudDownload size={12} />
            从 Wiki 拉取
          </Button>
          <Button size="sm" variant="primary" onClick={() => void createLocal()} disabled={busy}>
            <Plus size={12} />
            新建
          </Button>
        </div>
      </header>

      <div className="mt-6 grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="min-w-0">
          <div className="relative">
            <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索标题或正文"
              className="field !py-1.5 !pl-8 !text-[11.5px]"
            />
          </div>
          <div className="mt-2 flex gap-1">
            {FILTERS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className={cn(
                  'rounded-md px-2 py-1 text-[10.5px] transition-colors',
                  filter === item.key
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-3 hover:bg-ink/5 hover:text-ink',
                )}
              >
                {item.label}
              </button>
            ))}
            <span className="ml-auto self-center font-mono text-[9px] text-ink-4">
              {filtered.length} 条
            </span>
          </div>

          <div className="mt-3 space-y-1">
            {loading ? (
              <p className="px-2 py-6 text-center text-[11px] text-ink-4">读取中…</p>
            ) : null}
            {!loading && filtered.length === 0 ? (
              <p className="px-2 py-6 text-center text-[11px] text-ink-4">
                {entries.length ? '没有匹配的设定' : '还没有设定 · 从 Wiki 拉取或新建一条'}
              </p>
            ) : null}
            {filtered.map((entry) => (
              <a
                key={entry.id}
                href={href.lore(entry.id)}
                className={cn(
                  'block rounded-lg border px-2.5 py-2 transition-colors',
                  entry.id === entryId
                    ? 'border-accent/35 bg-accent-soft/60'
                    : 'border-transparent hover:border-line hover:bg-surface',
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      'rounded px-1 py-[1px] font-mono text-[8px] tracking-[0.1em]',
                      entry.source === 'wiki'
                        ? 'bg-[#0f9488]/12 text-[#0f9488]'
                        : 'bg-ink/5 text-ink-4',
                    )}
                  >
                    {entry.source === 'wiki' ? 'WIKI' : 'LOCAL'}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-ink-2">
                    {entry.title}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[9.5px] text-ink-4">
                  {excerpt(entry.body) || '（空）'}
                </div>
              </a>
            ))}
          </div>
        </aside>

        <main className="min-w-0">
          {error ? (
            <div className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-3 text-[11.5px] text-danger">
              {error}
            </div>
          ) : null}

          {!selected ? (
            <div className="grid h-full min-h-[320px] place-items-center rounded-2xl border border-dashed border-line-strong bg-surface-2/40 px-6 py-10 text-center">
              <div>
                <BookMarked size={20} className="mx-auto text-ink-4" />
                <p className="mt-3 text-[13px] text-ink-3">选择左侧条目，或新建一条</p>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-4">
                  Wiki 词条只读，改完在 wiki 上改，再点「同步」重新拉取。
                </p>
              </div>
            </div>
          ) : editing ? (
            <LoreEditor
              draft={draft}
              onChange={setDraft}
              busy={busy}
              resolveLink={resolveLink}
              onCancel={() => setEditFor(null)}
              onSave={() => void save()}
            />
          ) : (
            <article className="rounded-2xl border border-line bg-surface">
              <div className="border-b border-line px-6 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[20px] font-semibold tracking-tight text-ink">
                      {selected.title}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-ink-4">
                      {selected.source === 'wiki' ? (
                        <>
                          <span className="inline-flex items-center gap-1 rounded bg-[#0f9488]/12 px-1.5 py-[2px] font-mono text-[8.5px] tracking-[0.1em] text-[#0f9488]">
                            <Link2 size={9} />
                            WIKI
                          </span>
                          <span>词条：{selected.wiki?.page}</span>
                          {selected.wiki?.target ? (
                            <span className="text-[#b45309]">
                              · 重定向到 {selected.wiki.target}
                            </span>
                          ) : null}
                          {selected.wiki?.revisionId ? <span>· rev {selected.wiki.revisionId}</span> : null}
                          {selected.wiki?.fetchedAt ? (
                            <span>· 拉取于 {formatDate(selected.wiki.fetchedAt)}</span>
                          ) : null}
                        </>
                      ) : (
                        <span>本地设定 · 更新于 {formatDate(selected.updatedAt)}</span>
                      )}
                    </div>
                    {selected.tags.length ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {selected.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full border border-line px-1.5 py-[1px] text-[9.5px] text-ink-4"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {selected.source === 'wiki' ? (
                      <Button size="sm" variant="soft" onClick={() => void sync(selected)} disabled={busy}>
                        <RefreshCw size={11} className={cn(busy && 'animate-spin')} />
                        同步
                      </Button>
                    ) : (
                      <Button size="sm" variant="soft" onClick={() => startEdit(selected)}>
                        <PencilLine size={11} />
                        编辑
                      </Button>
                    )}
                    {selected.source === 'wiki' && selected.wiki?.baseUrl && selected.wiki?.page ? (
                      <a
                        href={wikiPageUrl(selected.wiki)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border border-line-strong bg-surface px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:border-ink-4 hover:bg-surface-2 hover:text-ink"
                        title={`在 wiki 打开：${selected.wiki.page}`}
                      >
                        <ExternalLink size={11} />
                        访问源
                      </a>
                    ) : null}
                    <IconButton
                      className="!h-7 !w-7 hover:!text-danger"
                      title="删除这条设定"
                      onClick={() => void remove(selected)}
                    >
                      <Trash2 size={12} />
                    </IconButton>
                  </div>
                </div>
              </div>

              <div className="px-6 py-5">
                {selected.body.trim() ? (
                  <WikiText text={selected.body} baseUrl={selected.wiki?.baseUrl} resolveLink={resolveLink} />
                ) : (
                  <p className="text-[11.5px] text-ink-4">
                    {selected.source === 'wiki' ? '词条没有内容' : '还没有写内容 · 点右上「编辑」'}
                  </p>
                )}
              </div>
            </article>
          )}
        </main>
      </div>

      <WikiConnectDialog
        open={connectOpen}
        status={status}
        onClose={() => setConnectOpen(false)}
        onStatus={(next) => setStatus(next)}
      />
      <WikiImportDialog
        open={importOpen}
        status={status}
        onClose={() => setImportOpen(false)}
        onConnect={() => {
          setImportOpen(false);
          setConnectOpen(true);
        }}
        onImported={async (entry) => {
          setImportOpen(false);
          await refresh();
          navigate(href.lore(entry.id));
          toast(`已拉取「${entry.title}」`);
        }}
      />
    </div>
  );
}

function LoreEditor({
  draft,
  onChange,
  busy,
  resolveLink,
  onCancel,
  onSave,
}: {
  draft: { title: string; body: string; tags: string };
  onChange: (value: { title: string; body: string; tags: string }) => void;
  busy: boolean;
  resolveLink?: WikiLinkResolver;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <input
          className="field min-w-[180px] flex-1 !py-1.5 !text-[14px] !font-medium"
          value={draft.title}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
          placeholder="设定标题"
          aria-label="设定标题"
        />
        <input
          className="field !w-[200px] !py-1.5 !text-[11px]"
          value={draft.tags}
          onChange={(event) => onChange({ ...draft, tags: event.target.value })}
          placeholder="标签，用、分隔"
          aria-label="标签"
        />
      </div>
      <div className="grid min-h-[420px] gap-0 lg:grid-cols-2">
        <div className="border-b border-line p-3 lg:border-b-0 lg:border-r">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.18em] text-ink-4">WIKI 语法</span>
            <span className="text-[9px] text-ink-4">{draft.body.length} 字符</span>
          </div>
          <textarea
            className="field min-h-[360px] w-full resize-none !bg-surface-2 !font-mono !text-[12px] !leading-[1.85]"
            value={draft.body}
            onChange={(event) => onChange({ ...draft, body: event.target.value })}
            placeholder={BODY_PLACEHOLDER}
            aria-label="设定正文"
            spellCheck={false}
          />
          <p className="mt-2 text-[9.5px] leading-[1.7] text-ink-4">{SYNTAX_HINT}</p>
        </div>
        <div className="min-h-0 overflow-y-auto p-4">
          <div className="mb-2 font-mono text-[9px] tracking-[0.18em] text-ink-4">预览</div>
          {draft.body.trim() ? (
            <WikiText text={draft.body} resolveLink={resolveLink} />
          ) : (
            <p className="text-[11px] text-ink-4">左边写内容，这里实时预览。</p>
          )}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
        <Button variant="ghost" onClick={onCancel}>
          取消
        </Button>
        <Button variant="primary" onClick={onSave} disabled={busy}>
          保存
        </Button>
      </div>
    </div>
  );
}

function WikiConnectDialog({
  open,
  status,
  onClose,
  onStatus,
}: {
  open: boolean;
  status: WikiStatus | null;
  onClose: () => void;
  onStatus: (next: WikiStatus) => void;
}) {
  const toast = useToast();
  const [baseUrl, setBaseUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBaseUrl(status?.baseUrl || '');
    setUsername(status?.username || '');
    setPassword('');
  }, [open, status]);

  const login = async () => {
    setBusy(true);
    try {
      const next = await wikiLogin({ baseUrl, username, password });
      onStatus(next);
      toast(`已连接：${next.user || username}`);
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : '登录失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    try {
      const next = await wikiLogout();
      onStatus(next);
      toast('已退出 Wiki 登录');
    } catch (err) {
      toast(err instanceof Error ? err.message : '退出失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[520px]" label="连接 MediaWiki">
      <ModalHeader
        title="连接 MediaWiki"
        desc="用机器人账号登录；凭据只保存在本地 data/ 目录，不会提交到仓库。"
        onClose={onClose}
        icon={<Bot size={15} />}
      />
      <div className="space-y-3 px-5 py-4">
        <label className="block">
          <span className="mb-1.5 block font-mono text-[9px] tracking-[0.16em] text-ink-4">
            站点地址
          </span>
          <input
            className="field !py-1.5 !text-[12px]"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="https://wiki.example.com（或 .../api.php）"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block font-mono text-[9px] tracking-[0.16em] text-ink-4">
              机器人账号
            </span>
            <input
              className="field !py-1.5 !text-[12px]"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="Bot@Script"
              autoComplete="username"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block font-mono text-[9px] tracking-[0.16em] text-ink-4">
              Bot 密码
            </span>
            <input
              type="password"
              className="field !py-1.5 !text-[12px]"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={status?.hasPassword ? '已保存，留空沿用' : 'bot password'}
              autoComplete="current-password"
            />
          </label>
        </div>
        <p className="text-[10px] leading-relaxed text-ink-4">
          机器人账号在 wiki 的「Special:BotPasswords」里创建，账号名形如 <span className="font-mono">Bot@Script</span>，
          密码是那一串随机字符。私有 wiki 也能用，只要该账号有读权限。
        </p>
        {status?.loggedIn ? (
          <div className="flex items-center gap-2 rounded-lg border border-accent/25 bg-accent-soft/60 px-3 py-2 text-[11px] text-accent">
            <Bot size={12} />
            已登录：{status.user}（{status.baseUrl}）
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        {status?.loggedIn ? (
          <Button variant="ghost" onClick={() => void logout()} disabled={busy} className="!text-ink-3">
            <Unplug size={12} />
            退出登录
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void login()} disabled={busy || !baseUrl.trim() || !username.trim()}>
            登录并保存
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function WikiImportDialog({
  open,
  status,
  onClose,
  onConnect,
  onImported,
}: {
  open: boolean;
  status: WikiStatus | null;
  onClose: () => void;
  onConnect: () => void;
  onImported: (entry: LoreEntry) => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [results, setResults] = useState<WikiSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setResults([]);
  }, [open]);

  const ready = Boolean(status?.configured && status?.loggedIn);

  const search = async () => {
    setSearching(true);
    try {
      setResults(await wikiSearch(title));
    } catch (err) {
      toast(err instanceof Error ? err.message : '搜索失败', 'error');
    } finally {
      setSearching(false);
    }
  };

  const pull = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      onImported(await importLore(title.trim()));
    } catch (err) {
      toast(err instanceof Error ? err.message : '拉取失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width="max-w-[560px]" label="从 MediaWiki 拉取">
      <ModalHeader
        title="从 Wiki 拉取设定"
        desc="按词条名拉取；拉取后是只读镜像，wiki 更新后点「同步」即可。"
        onClose={onClose}
        icon={<CloudDownload size={15} />}
      />

      {!ready ? (
        <div className="px-5 py-6">
          <p className="text-[12px] leading-relaxed text-ink-3">
            还没有连接 MediaWiki。先配置站点地址和机器人账号，再回来拉取。
          </p>
          <Button variant="primary" className="mt-3" onClick={onConnect}>
            <Bot size={12} />
            去连接 Wiki
          </Button>
        </div>
      ) : (
        <>
          <div className="px-5 py-4">
            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] tracking-[0.16em] text-ink-4">
                词条名
              </span>
              <div className="flex gap-1.5">
                <input
                  className="field !py-1.5 !text-[12px]"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="例如：星盘 / 夜阑 / 天象楼"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void search();
                  }}
                />
                <Button variant="outline" onClick={() => void search()} disabled={searching || !title.trim()}>
                  <Search size={12} />
                  搜索
                </Button>
              </div>
            </label>

            {results.length ? (
              <div className="mt-3 max-h-[220px] space-y-1 overflow-y-auto rounded-xl border border-line bg-surface-2/40 p-1.5">
                {results.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => setTitle(item.title)}
                    className={cn(
                      'block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface',
                      item.title === title && 'bg-accent-soft/70',
                    )}
                  >
                    <span className="block text-[11.5px] text-ink-2">{item.title}</span>
                    {item.snippet ? (
                      <span className="mt-0.5 block truncate text-[9.5px] text-ink-4">{item.snippet}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}

            <p className="mt-3 text-[10px] leading-relaxed text-ink-4">
              拉取会绑定词条名；之后 wiki 有改动，在设定页点「同步」重新拉取。本地不会改动 wiki。
            </p>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
            <Button variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button variant="primary" onClick={() => void pull()} disabled={busy || !title.trim()}>
              拉取
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
