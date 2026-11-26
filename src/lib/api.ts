import type { Script } from '../types';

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

/* ---------------- 剧本 ---------------- */

export async function fetchScript(): Promise<Script> {
  const response = await fetch('/api/script', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  return parseJson<Script>(response);
}

export async function saveScript(
  script: Script,
): Promise<{ ok: boolean; updatedAt: string; script?: Script }> {
  const response = await fetch('/api/script', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(script),
  });
  return parseJson<{ ok: boolean; updatedAt: string; script?: Script }>(response);
}

export interface CreateScriptPayload {
  meta: { title: string; subtitle: string; logline: string; author: string };
  scene: { title: string; location: string; time: string };
  template: 'blank' | 'board';
}

export async function createScript(payload: CreateScriptPayload): Promise<Script> {
  const response = await fetch('/api/script/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ ok: boolean; script: Script }>(response);
  return data.script;
}

export async function fetchSample(): Promise<string> {
  const response = await fetch('/api/sample');
  if (response.status === 401) notifyUnauthorized();
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  return response.text();
}
