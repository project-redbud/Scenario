/**
 * MediaWiki 客户端：机器人账号登录、按标题取词条、搜索。
 *
 * 设计要点：
 * - 凭据与 Cookie 都存在本地 data/ 里（不进版本库），密码不回传前端
 * - 所有请求都走服务端代理，浏览器不直接碰 wiki，避免 CORS 与跨域 Cookie
 * - 登录用 bot password（账号形如 Bot@Script），MediaWiki 走的仍是 action=login
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(ROOT, 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'wiki.json');
const SESSION_FILE = path.join(DATA_DIR, 'wiki-session.json');

const UA = 'ScenarioStudio/0.1 (lore import; local tool)';

/** @type {{baseUrl?: string, username?: string, password?: string}} */
let config = {};
/** @type {{cookies: Record<string,string>, user: string, at: string}} */
let session = { cookies: {}, user: '', at: '' };
let loaded = false;

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
}

async function ensureLoaded() {
  if (loaded) return;
  config = (await readJson(CONFIG_FILE, {})) || {};
  session = (await readJson(SESSION_FILE, { cookies: {}, user: '', at: '' })) || {
    cookies: {},
    user: '',
    at: '',
  };
  loaded = true;
}

/** 站点根地址（去掉 api.php / 末尾斜杠），给图片等普通链接用 */
export function siteRoot(baseUrl = config.baseUrl) {
  if (!baseUrl) return '';
  try {
    const url = new URL(baseUrl);
    url.pathname = url.pathname.replace(/\/api\.php\/?$/i, '').replace(/\/+$/, '');
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

function apiUrl(baseUrl = config.baseUrl) {
  const url = new URL(baseUrl);
  if (!/\/api\.php$/i.test(url.pathname)) {
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/api.php`;
  }
  return url;
}

function cookieHeader() {
  return Object.entries(session.cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

function absorbCookies(headers) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const line of list) {
    const pair = String(line).split(';')[0];
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (name) session.cookies[name] = value;
  }
}

async function apiCall(params, { method = 'GET' } = {}) {
  if (!config.baseUrl) throw new Error('还没有配置 MediaWiki 地址');
  const url = apiUrl();
  const headers = { 'User-Agent': UA, Accept: 'application/json' };
  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;

  let response;
  if (method === 'GET') {
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    response = await fetch(url, { headers, redirect: 'follow' });
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: new URLSearchParams(
        Object.entries(params).map(([key, value]) => [key, String(value)]),
      ),
      redirect: 'follow',
    });
  }
  absorbCookies(response.headers);

  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`MediaWiki 返回的不是 JSON（HTTP ${response.status}）`);
  }
  if (!response.ok && !data?.error) {
    throw new Error(`MediaWiki 请求失败（HTTP ${response.status}）`);
  }
  return data;
}

function normalizeBase(input) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('请填写 MediaWiki 地址');
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const url = new URL(withProtocol);
  return url.toString();
}

export async function getStatus({ verify = false } = {}) {
  await ensureLoaded();
  const status = {
    configured: Boolean(config.baseUrl),
    baseUrl: config.baseUrl || '',
    siteRoot: siteRoot(),
    username: config.username || '',
    hasPassword: Boolean(config.password),
    loggedIn: Boolean(session.user && Object.keys(session.cookies).length),
    user: session.user || '',
    checkedAt: session.at || '',
  };
  if (verify && status.loggedIn) {
    try {
      const data = await apiCall({
        action: 'query',
        meta: 'userinfo',
        format: 'json',
        formatversion: '2',
      });
      const info = data?.query?.userinfo;
      status.loggedIn = Boolean(info && !info.anon && info.name);
      status.user = info?.name || '';
    } catch {
      status.loggedIn = false;
    }
  }
  return status;
}

export async function login({ baseUrl, username, password }) {
  await ensureLoaded();
  const nextBase = normalizeBase(baseUrl);
  const name = String(username || '').trim();
  if (!name) throw new Error('请填写机器人账号（形如 Bot@Script）');
  const pass = String(password || '').trim() || config.password || '';
  if (!pass) throw new Error('请填写机器人密码');

  // 换站点先清掉旧 Cookie，避免把上一个站点的会话带过去
  if (config.baseUrl !== nextBase) session.cookies = {};
  config = { ...config, baseUrl: nextBase, username: name, password: pass };
  await writeJson(CONFIG_FILE, config);

  const tokenData = await apiCall({
    action: 'query',
    meta: 'tokens',
    type: 'login',
    format: 'json',
    formatversion: '2',
  });
  const token = tokenData?.query?.tokens?.logintoken;
  if (!token) throw new Error('拿不到登录 token，请确认地址指向 MediaWiki 的 api.php');

  const data = await apiCall(
    {
      action: 'login',
      lgname: name,
      lgpassword: pass,
      lgtoken: token,
      format: 'json',
      formatversion: '2',
    },
    { method: 'POST' },
  );
  const result = data?.login?.result;
  if (result !== 'Success') {
    const reason = data?.login?.reason || data?.error?.info || '账号或密码不正确';
    throw new Error(`登录失败：${reason}`);
  }

  session.user = data.login.lgusername || name;
  session.at = new Date().toISOString();
  await writeJson(SESSION_FILE, session);
  return getStatus();
}

export async function logout() {
  await ensureLoaded();
  if (config.baseUrl && Object.keys(session.cookies).length) {
    try {
      await apiCall(
        { action: 'logout', format: 'json', formatversion: '2' },
        { method: 'POST' },
      );
    } catch {
      /* 本地会话照样清掉 */
    }
  }
  session = { cookies: {}, user: '', at: '' };
  await writeJson(SESSION_FILE, session);
  return getStatus();
}

export async function fetchPage(title) {
  await ensureLoaded();
  const name = String(title || '').trim();
  if (!name) throw new Error('请填写词条名');
  const data = await apiCall({
    action: 'parse',
    page: name,
    prop: 'wikitext|revid|displaytitle',
    format: 'json',
    formatversion: '2',
    redirects: '1',
  });
  if (data?.error) {
    const info = data.error.info || '取词条失败';
    if (data.error.code === 'missingtitle') throw new Error(`词条「${name}」不存在`);
    throw new Error(info);
  }
  const parse = data?.parse;
  if (typeof parse?.wikitext !== 'string') throw new Error('MediaWiki 没有返回词条内容');

  // action=parse&redirects=1 会把重定向解析到目标页；标题不同就说明这个词条是重定向
  const resolved = parse.title || name;
  const same = resolved.replace(/_/g, ' ').trim().toLowerCase() === name.replace(/_/g, ' ').trim().toLowerCase();
  return {
    // 绑定仍用请求的标题（别名），这样 [[别名]] 能在本地命中
    title: name,
    resolvedTitle: resolved,
    redirected: !same,
    wikitext: String(parse.wikitext ?? ''),
    revisionId: parse.revid ?? null,
  };
}

/** 图片代理：私有 wiki 的文件也能显示，浏览器只跟本服务打交道 */
export async function fetchFile(name) {
  await ensureLoaded();
  const root = siteRoot();
  if (!root) throw new Error('还没有配置 MediaWiki 地址');
  const clean = String(name || '').trim().replace(/^文件\s*:/i, '');
  if (!clean) throw new Error('缺少文件名');
  const target = `${root}/Special:Redirect/file/${encodeURIComponent(clean.replace(/\s+/g, '_'))}`;
  const headers = { 'User-Agent': UA };
  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(target, { headers, redirect: 'follow' });
  if (!response.ok) throw new Error(`取图失败（HTTP ${response.status}）`);
  const type = response.headers.get('content-type') || 'application/octet-stream';
  if (!/^image\//i.test(type)) throw new Error('该文件不是图片');
  const body = Buffer.from(await response.arrayBuffer());
  if (body.byteLength > 8 * 1024 * 1024) throw new Error('图片超过 8 MB');
  return { body, contentType: type };
}

export async function searchPages(query) {
  await ensureLoaded();
  const q = String(query || '').trim();
  if (!q) return [];
  const data = await apiCall({
    action: 'query',
    list: 'search',
    srsearch: q,
    srlimit: '8',
    format: 'json',
    formatversion: '2',
  });
  if (data?.error) throw new Error(data.error.info || '搜索失败');
  return (data?.query?.search || []).map((item) => ({
    title: item.title,
    snippet: String(item.snippet || '')
      .replace(/<[^>]+>/g, '')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&'),
  }));
}
