import type {
  Library,
  ProjectNode,
  Script,
  ScriptSummary,
  SiteNode,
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
}

export async function fetchTree(): Promise<Library> {
  const response = await fetch('/api/tree', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return parseJson<Library>(response);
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
): Promise<{ ok: boolean; updatedAt: string; script?: Script; entry?: ScriptSummary }> {
  const response = await fetch(`/api/scripts/${encodeURIComponent(scriptId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(script),
  });
  return parseJson<{ ok: boolean; updatedAt: string; script?: Script; entry?: ScriptSummary }>(
    response,
  );
}

export function exportMarkdownUrl(scriptId: string): string {
  return `/api/scripts/${encodeURIComponent(scriptId)}/export.md`;
}

export async function fetchSample(): Promise<string> {
  const response = await fetch('/api/sample');
  if (response.status === 401) notifyUnauthorized();
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  return response.text();
}
