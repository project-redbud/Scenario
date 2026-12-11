import type {
  Character,
  CooccurrencePair,
  Library,
  LoreEntry,
  Relation,
  WikiSearchResult,
  WikiStatus,
  ProjectNode,
  Script,
  ScriptSummary,
  SiteNode,
  TrashItem,
} from '../types';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const data = await response.json();
    return data?.error || `请求失败（${response.status}）`;
  } catch {
    return `请求失败（${response.status}）`;
  }
}

function notifyUnauthorized(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('scenario:unauthorized'));
  }
}

async function parseJson<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    notifyUnauthorized();
    throw new ApiError(await readError(response), 401);
  }
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  return (await response.json()) as T;
}

/* ---------------- 访问密钥 ---------------- */

export async function checkSession(): Promise<{ authed: boolean; required: boolean }> {
  const response = await fetch('/api/auth/session', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  return (await response.json()) as { authed: boolean; required: boolean };
}

export async function login(key: string): Promise<void> {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  });
  await parseJson<{ ok: boolean }>(response);
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' });
}

/* ---------------- 站点 / 项目 ---------------- */

export interface SiteInput {
  name: string;
  description: string;
  color?: string;
}

export interface ProjectInput {
  name: string;
  description: string;
  status: string;
  color?: string;
  /** 项目级角色档案（导入项目时随包带入） */
  characters?: import('../types').Character[];
  relations?: import('../types').Relation[];
}

export async function fetchTree(): Promise<Library> {
  const response = await fetch('/api/tree', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return parseJson<Library>(response);
}

export type ArchiveKind = 'site' | 'project' | 'script';

const ARCHIVE_PATH: Record<ArchiveKind, string> = {
  site: 'sites',
  project: 'projects',
  script: 'scripts',
};

export async function fetchTrash(): Promise<{ items: TrashItem[] }> {
  const response = await fetch('/api/trash', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return parseJson<{ items: TrashItem[] }>(response);
}

export async function archiveNode(kind: ArchiveKind, id: string): Promise<void> {
  const response = await fetch(
    `/api/${ARCHIVE_PATH[kind]}/${encodeURIComponent(id)}/archive`,
    { method: 'POST' },
  );
  await parseJson<{ ok: boolean }>(response);
}

export interface PurgeResult {
  ok: boolean;
  projects: number;
  scripts: number;
  backups: number;
}

/** 永久删除已归档的站点 / 项目 / 剧本（站点、项目会级联删除下属剧本与历史版本） */
export async function purgeNode(
  kind: ArchiveKind,
  id: string,
): Promise<PurgeResult> {
  const path = kind === 'site' ? 'sites' : kind === 'project' ? 'projects' : 'scripts';
  const response = await fetch(`/api/${path}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const data = await parseJson<{ ok: boolean; backups?: number; projects?: number; scripts?: number }>(
    response,
  );
  return {
    ok: data.ok,
    projects: data.projects ?? 0,
    scripts: data.scripts ?? (kind === 'script' ? 1 : 0),
    backups: data.backups ?? 0,
  };
}

/** 永久删除已归档的剧本（连同历史版本） */
export async function deleteScriptPermanently(id: string): Promise<{ backups: number }> {
  const response = await fetch(`/api/scripts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const data = await parseJson<{ ok: boolean; backups: number }>(response);
  return { backups: data.backups ?? 0 };
}

export async function restoreNode(kind: ArchiveKind, id: string): Promise<void> {
  const response = await fetch(
    `/api/${ARCHIVE_PATH[kind]}/${encodeURIComponent(id)}/restore`,
    { method: 'POST' },
  );
  await parseJson<{ ok: boolean }>(response);
}

export async function createSite(input: SiteInput): Promise<SiteNode> {
  const response = await fetch('/api/sites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ site: SiteNode }>(response);
  return data.site;
}

export async function updateSite(
  siteId: string,
  input: Partial<SiteInput>,
): Promise<SiteNode> {
  const response = await fetch(`/api/sites/${encodeURIComponent(siteId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ site: SiteNode }>(response);
  return data.site;
}

export async function createProject(
  siteId: string,
  input: ProjectInput,
): Promise<ProjectNode> {
  const response = await fetch(`/api/sites/${encodeURIComponent(siteId)}/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ project: ProjectNode }>(response);
  return data.project;
}

export async function updateProject(
  projectId: string,
  input: Partial<ProjectInput>,
): Promise<ProjectNode> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ project: ProjectNode }>(response);
  return data.project;
}

/* ---------------- 剧本 ---------------- */

export interface NewScriptPayload {
  meta: { title: string; subtitle: string; logline: string; author: string };
  scene: { title: string; location: string; time: string };
  template: 'blank' | 'board';
}

export async function createScript(
  projectId: string,
  payload: NewScriptPayload,
): Promise<{ script: Script; entry: ScriptSummary }> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/scripts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ script: Script; entry: ScriptSummary }>(response);
}

export async function fetchScript(scriptId: string): Promise<Script> {
  const response = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return parseJson<Script>(response);
}

export async function saveScript(
  scriptId: string,
  script: Script,
  options: { baseUpdatedAt?: string; force?: boolean } = {},
): Promise<{ ok: boolean; updatedAt: string; script?: Script; entry?: ScriptSummary }> {
  const response = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...script,
      baseUpdatedAt: options.baseUpdatedAt,
      force: options.force === true ? true : undefined,
    }),
  });
  return parseJson<{ ok: boolean; updatedAt: string; script?: Script; entry?: ScriptSummary }>(
    response,
  );
}

export interface BackupInfo {
  file: string;
  size: number;
  updatedAt: string;
}

export async function fetchBackups(scriptId: string): Promise<BackupInfo[]> {
  const response = await fetch(
    `/api/scripts/${encodeURIComponent(scriptId)}/backups`,
    { headers: { Accept: 'application/json' }, cache: 'no-store' },
  );
  const data = await parseJson<{ items: BackupInfo[] }>(response);
  return data.items;
}

export async function fetchBackup(
  scriptId: string,
  file: string,
): Promise<{ file: string; size: number; updatedAt: string; script: Script }> {
  const response = await fetch(
    `/api/scripts/${encodeURIComponent(scriptId)}/backups/${encodeURIComponent(file)}`,
    { headers: { Accept: 'application/json' }, cache: 'no-store' },
  );
  return parseJson<{ file: string; size: number; updatedAt: string; script: Script }>(response);
}

export async function restoreBackup(
  scriptId: string,
  file: string,
): Promise<{ ok: boolean; script: Script; entry: ScriptSummary }> {
  const response = await fetch(
    `/api/scripts/${encodeURIComponent(scriptId)}/backups/${encodeURIComponent(file)}/restore`,
    { method: 'POST' },
  );
  return parseJson<{ ok: boolean; script: Script; entry: ScriptSummary }>(response);
}

export function exportMarkdownUrl(scriptId: string): string {
  return `/api/scripts/${encodeURIComponent(scriptId)}/export.md`;
}

/* ---------------- 全库搜索 / 移动 / 复制 / 备份 ---------------- */

export interface SearchHitLine {
  id: string;
  type: string;
  speaker: string;
  display: string;
  cue: string;
  text: string;
}

export interface LibrarySearchHit {
  script: { id: string; title: string };
  site: { id: string; name: string };
  project: { id: string; name: string };
  scene: { id: string; title: string; index: number };
  beat: { id: string; title: string; index: number };
  line: SearchHitLine;
  color: string;
}

export interface LibrarySearchCharacterHit {
  project: { id: string; name: string };
  site: { id: string; name: string };
  character: { id: string; name: string; color: string; role: string; desc: string };
  snippet: string;
}

export interface LibrarySearchLoreHit {
  id: string;
  title: string;
  snippet: string;
}

export interface LibrarySearchResult {
  hits: LibrarySearchHit[];
  characters?: LibrarySearchCharacterHit[];
  lore?: LibrarySearchLoreHit[];
  total: number;
  scanned: number;
  truncated: boolean;
  took?: number;
}

export async function restoreLibraryBackup(backup: unknown): Promise<{
  ok: boolean;
  sites: number;
  scripts: number;
  removed: number;
  lore: boolean;
  snapshot: string;
}> {
  const response = await fetch('/api/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ backup, confirm: 'RESTORE' }),
  });
  return parseJson<{
    ok: boolean;
    sites: number;
    scripts: number;
    removed: number;
    lore: boolean;
    snapshot: string;
  }>(response);
}

export async function reindexSearch(): Promise<{ documents: number; ms: number }> {
  const response = await fetch('/api/search/reindex', { method: 'POST' });
  return parseJson<{ documents: number; ms: number }>(response);
}

export async function searchLibrary(query: string): Promise<LibrarySearchResult> {
  const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return parseJson<LibrarySearchResult>(response);
}

export async function moveScript(
  scriptId: string,
  projectId: string,
): Promise<{ ok: boolean; project: { id: string; name: string }; site: { id: string; name: string } }> {
  const response = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId }),
  });
  return parseJson(response);
}

export async function copyScript(
  scriptId: string,
  input: { projectId?: string; title?: string } = {},
): Promise<{ ok: boolean; script: Script; entry: ScriptSummary }> {
  const response = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}/copy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJson<{ ok: boolean; script: Script; entry: ScriptSummary }>(response);
}

/** 全库备份（library + 所有剧本正文） */
export async function fetchBackupBundle(): Promise<Blob> {
  const response = await fetch('/api/backup.json', { cache: 'no-store' });
  if (response.status === 401) notifyUnauthorized();
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  return response.blob();
}

/* ---------------- 项目导出 / 导入 ---------------- */

export interface ProjectLock {
  token: string;
  kind: 'export' | 'import';
  expiresAt: string;
}

export async function lockProject(
  projectId: string,
  kind: 'export' | 'import',
): Promise<ProjectLock> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/lock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind }),
  });
  const data = await parseJson<{ token: string; kind: 'export' | 'import'; expiresAt: string }>(
    response,
  );
  return { token: data.token, kind: data.kind, expiresAt: data.expiresAt };
}

export async function unlockProject(projectId: string, token: string): Promise<void> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  await parseJson<{ ok: boolean }>(response);
}

/** 把一部剧本写进已锁定的项目（导入项目时逐个调用，便于显示进度） */
export async function importScriptIntoProject(  projectId: string,
  script: Script,
  token: string,
): Promise<ScriptSummary> {
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/scripts/import`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-project-lock': token },
      body: JSON.stringify({ script }),
    },
  );
  const data = await parseJson<{ ok: boolean; entry: ScriptSummary }>(response);
  return data.entry;
}

export async function fetchSample(): Promise<string> {
  const response = await fetch('/api/sample');
  if (response.status === 401) notifyUnauthorized();
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  return response.text();
}

/* ---------------- 音频 ---------------- */

/** 直接把文件放进请求体上传（不走 multipart），返回可播放的地址 */
export async function uploadAudio(file: File): Promise<{ url: string; size: number }> {
  const response = await fetch('/api/audio', {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'x-filename': encodeURIComponent(file.name),
    },
    body: file,
  });
  const data = await parseJson<{ ok: boolean; url: string; size: number }>(response);
  return { url: data.url, size: data.size };
}

/* ---------------- 设定集 / MediaWiki ---------------- */

export async function fetchLore(): Promise<{ entries: LoreEntry[]; updatedAt: string }> {
  const response = await fetch('/api/lore', { headers: { Accept: 'application/json' }, cache: 'no-store' });
  return parseJson<{ entries: LoreEntry[]; updatedAt: string }>(response);
}

export async function createLore(input: {
  title: string;
  body: string;
  tags?: string[];
}): Promise<LoreEntry> {
  const response = await fetch('/api/lore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJson<LoreEntry>(response);
}

export async function updateLore(
  id: string,
  input: { title: string; body: string; tags?: string[] },
): Promise<LoreEntry> {
  const response = await fetch(`/api/lore/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJson<LoreEntry>(response);
}

export async function deleteLore(id: string): Promise<void> {
  const response = await fetch(`/api/lore/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await parseJson<{ ok: boolean }>(response);
}

export async function importLore(title: string): Promise<LoreEntry> {
  const response = await fetch('/api/lore/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  return parseJson<LoreEntry>(response);
}

export async function syncLore(id: string): Promise<LoreEntry> {
  const response = await fetch(`/api/lore/${encodeURIComponent(id)}/sync`, { method: 'POST' });
  return parseJson<LoreEntry>(response);
}

export async function fetchWikiStatus(verify = false): Promise<WikiStatus> {
  const response = await fetch(`/api/wiki/status${verify ? '?verify=1' : ''}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return parseJson<WikiStatus>(response);
}

export async function wikiLogin(input: {
  baseUrl: string;
  username: string;
  password?: string;
}): Promise<WikiStatus> {
  const response = await fetch('/api/wiki/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJson<WikiStatus>(response);
}

export async function wikiLogout(): Promise<WikiStatus> {
  const response = await fetch('/api/wiki/logout', { method: 'POST' });
  return parseJson<WikiStatus>(response);
}

export async function wikiSearch(q: string): Promise<WikiSearchResult[]> {
  const response = await fetch(`/api/wiki/search?q=${encodeURIComponent(q)}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const data = await parseJson<{ results: WikiSearchResult[] }>(response);
  return data.results || [];
}

/* ---------------- 项目级角色同步 / 剧本排序 ---------------- */

export interface CharacterStat {
  lines: number;
  scenes: number;
}

export async function fetchProjectCharacters(
  projectId: string,
  withStats = false,
): Promise<{
  characters: import('../types').Character[];
  stats: Record<string, CharacterStat>;
}> {
  const query = withStats ? '?stats=1' : '';
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/characters${query}`,
    { headers: { Accept: 'application/json' }, cache: 'no-store' },
  );
  const data = await parseJson<{
    characters: import('../types').Character[];
    stats?: Record<string, CharacterStat>;
  }>(response);
  return { characters: data.characters || [], stats: data.stats || {} };
}

export async function resetProjectCharacterStats(projectId: string): Promise<void> {
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/characters`,
    { method: 'DELETE' },
  );
  await parseJson<{ ok: boolean }>(response);
}

export async function fetchProjectRelations(projectId: string): Promise<Relation[]> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/relations`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const data = await parseJson<{ relations: Relation[] }>(response);
  return data.relations || [];
}

export async function saveProjectRelations(
  projectId: string,
  relations: Relation[],
): Promise<Relation[]> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/relations`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ relations }),
  });
  const data = await parseJson<{ relations: Relation[] }>(response);
  return data.relations || [];
}

export async function fetchRelationCooccurrence(
  projectId: string,
): Promise<{ pairs: CooccurrencePair[]; scanned: number }> {
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/relations/cooccurrence`,
    { headers: { Accept: 'application/json' }, cache: 'no-store' },
  );
  return parseJson<{ pairs: CooccurrencePair[]; scanned: number }>(response);
}

export async function saveProjectCharacters(
  projectId: string,
  characters: Character[],
): Promise<{ characters: Character[]; renamedScripts: number }> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/characters`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ characters }),
  });
  return parseJson<{ characters: Character[]; renamedScripts: number }>(response);
}

export async function reorderScript(
  projectId: string,
  scriptId: string,
  dir: -1 | 1,
): Promise<{ ok: boolean; moved: boolean }> {
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/scripts/reorder`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scriptId, dir }),
    },
  );
  return parseJson<{ ok: boolean; moved: boolean }>(response);
}
