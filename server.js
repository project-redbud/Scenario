/**
 * 零依赖剧本服务
 *  - POST /api/auth/login    校验单一访问密钥，签发会话 Cookie
 *  - GET  /api/auth/session  查询登录状态
 *  - POST /api/auth/logout   退出
 *  - GET  /api/script        读取剧本
 *  - PUT  /api/script        保存剧本（自动备份，原子写入）
 *  - POST /api/script/new    新建剧本（旧稿归档）
 *  - GET  /api/sample        读取示例剧本原文
 *  - GET  /api/health        健康检查（无需登录）
 *  - 其余路径托管 dist/ 静态资源
 */
import http from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CHARACTER_COLORS, serializeScript } from './shared/parser.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(ROOT, 'dist');
const DATA_DIR = path.join(ROOT, 'data');
const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');
const SCRIPTS_DIR = path.join(DATA_DIR, 'scripts');
const LEGACY_SCRIPT_FILE = path.join(DATA_DIR, 'script.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const SAMPLE_FILE = path.join(ROOT, 'scripts', 'sample-script.txt');
const KEY_FILE = path.join(DATA_DIR, '.access-key');
const SECRET_FILE = path.join(DATA_DIR, '.auth-secret');
const PORT = Number(process.env.PORT || 5175);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 8 * 1024 * 1024;
const MAX_BACKUPS = 20;
const COOKIE_NAME = 'scenario_session';
const SESSION_TTL = 7 * 24 * 60 * 60;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const newId = (prefix) => prefix + randomBytes(5).toString('hex');

function asText(value, max = 4000) {
  if (value == null) return '';
  const text = typeof value === 'string' ? value : String(value);
  return text.length > max ? text.slice(0, max) : text;
}

/* ---------------- 访问密钥 ---------------- */

let ACCESS_KEY = '';
let AUTH_SECRET = '';

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

async function loadAccessKey() {
  const fromEnv = (process.env.SCENARIO_KEY || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const existing = (await fs.readFile(KEY_FILE, 'utf8')).trim();
    if (existing) return existing;
  } catch {
    /* 尚未生成 */
  }
  const generated = randomBytes(9).toString('base64url');
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(KEY_FILE, `${generated}\n`, 'utf8');
  return generated;
}

async function loadAuthSecret() {
  try {
    const existing = (await fs.readFile(SECRET_FILE, 'utf8')).trim();
    if (existing) return existing;
  } catch {
    /* 尚未生成 */
  }
  const generated = randomBytes(32).toString('hex');
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(SECRET_FILE, `${generated}\n`, 'utf8');
  return generated;
}

function signSession() {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL;
  const signature = createHmac('sha256', AUTH_SECRET).update(String(expires)).digest('base64url');
  return `${expires}.${signature}`;
}

function verifySession(token) {
  if (!token || typeof token !== 'string') return false;
  const split = token.indexOf('.');
  if (split < 1) return false;
  const expires = token.slice(0, split);
  const signature = token.slice(split + 1);
  if (!/^\d{1,12}$/.test(expires)) return false;
  if (Number(expires) < Math.floor(Date.now() / 1000)) return false;
  const expected = createHmac('sha256', AUTH_SECRET).update(expires).digest('base64url');
  return safeEqual(signature, expected);
}

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (key === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return '';
}

function isAuthorized(req) {
  const headerKey = req.headers['x-access-key'];
  if (typeof headerKey === 'string' && headerKey && safeEqual(headerKey, ACCESS_KEY)) return true;
  return verifySession(getCookie(req, COOKIE_NAME));
}

/* 登录失败限流：同一 IP 连续 5 次错误后锁 60 秒 */
const loginAttempts = new Map();

function loginLockRemaining(ip) {
  const record = loginAttempts.get(ip);
  if (!record) return 0;
  if (record.until <= Date.now()) return 0;
  return Math.ceil((record.until - Date.now()) / 1000);
}

function registerLoginFailure(ip) {
  const record = loginAttempts.get(ip) || { count: 0, until: 0 };
  record.count += 1;
  if (record.count >= 5) {
    record.until = Date.now() + 60 * 1000;
    record.count = 0;
  }
  loginAttempts.set(ip, record);
}

function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

/* ---------------- 站点 / 项目 / 剧本 ---------------- */

const NODE_COLORS = ['#2f6feb', '#8b5cf6', '#d97706', '#0f9488', '#db2777', '#4d7c0f'];

const nowIso = () => new Date().toISOString();

function cleanName(value, fallback = '') {
  const text = asText(value, 80).trim();
  return text || fallback;
}

function cleanColor(value, fallback) {
  const text = asText(value, 16).trim();
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text.toLowerCase() : fallback;
}

const scriptFile = (scriptId) => path.join(SCRIPTS_DIR, `${scriptId}.json`);

async function atomicWrite(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

function countScript(script) {
  let beats = 0;
  let lines = 0;
  let dialogue = 0;
  let words = 0;
  for (const scene of script.scenes || []) {
    for (const beat of scene.beats || []) {
      beats += 1;
      for (const line of beat.lines || []) {
        lines += 1;
        if (line.type === 'dialogue') dialogue += 1;
        words += (line.text || '').replace(/\s/g, '').length;
        words += (line.cue || '').replace(/\s/g, '').length;
      }
    }
  }
  return {
    scenes: (script.scenes || []).length,
    beats,
    lines,
    dialogue,
    words,
  };
}

function scriptEntry(id, script, previous = null) {
  return {
    id,
    title: asText(script.meta?.title, 80) || '未命名剧本',
    subtitle: asText(script.meta?.subtitle, 120),
    createdAt: previous?.createdAt || nowIso(),
    updatedAt: script.meta?.updatedAt || nowIso(),
    stats: countScript(script),
  };
}

function findSite(library, siteId) {
  return (library.sites || []).find((site) => site.id === siteId) || null;
}

function findProject(library, projectId) {
  for (const site of library.sites || []) {
    const project = (site.projects || []).find((item) => item.id === projectId);
    if (project) return { site, project };
  }
  return null;
}

function findScript(library, scriptId) {
  for (const site of library.sites || []) {
    for (const project of site.projects || []) {
      const entry = (project.scripts || []).find((item) => item.id === scriptId);
      if (entry) return { site, project, entry };
    }
  }
  return null;
}

let libraryCache = null;
let libraryLoading = null;

async function getLibrary() {
  if (libraryCache) return libraryCache;
  if (!libraryLoading) {
    libraryLoading = (async () => {
      try {
        const raw = await fs.readFile(LIBRARY_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.sites)) throw new Error('library.json 格式不正确');
        libraryCache = parsed;
      } catch {
        libraryCache = await migrateToLibrary();
      }
      return libraryCache;
    })().finally(() => {
      libraryLoading = null;
    });
  }
  return libraryLoading;
}

async function saveLibrary(library) {
  library.updatedAt = nowIso();
  libraryCache = library;
  await atomicWrite(LIBRARY_FILE, library);
}

async function migrateToLibrary() {
  let script = null;
  try {
    script = JSON.parse(await fs.readFile(LEGACY_SCRIPT_FILE, 'utf8'));
  } catch {
    script = null;
  }
  if (!script || !Array.isArray(script.scenes)) {
    const { buildSeedScript } = await import('./scripts/seed.mjs');
    script = await buildSeedScript();
  }

  const stamp = nowIso();
  script.meta = { ...(script.meta || {}), updatedAt: stamp };

  const scriptId = newId('scr_');
  await atomicWrite(scriptFile(scriptId), script);

  const library = {
    version: 1,
    updatedAt: stamp,
    sites: [
      {
        id: newId('site_'),
        name: '我的站点',
        description: '默认站点，可在站点设置中修改。',
        color: NODE_COLORS[0],
        createdAt: stamp,
        updatedAt: stamp,
        projects: [
          {
            id: newId('proj_'),
            name: '默认项目',
            description: '',
            status: '制作中',
            color: NODE_COLORS[1],
            createdAt: stamp,
            updatedAt: stamp,
            scripts: [scriptEntry(scriptId, script)],
          },
        ],
      },
    ],
  };

  await saveLibrary(library);
  try {
    await fs.rename(LEGACY_SCRIPT_FILE, path.join(DATA_DIR, 'script.legacy.json'));
  } catch {
    /* 旧文件不存在时忽略 */
  }
  return library;
}

async function backupScript(scriptId) {
  try {
    const previous = await fs.readFile(scriptFile(scriptId), 'utf8');
    const dir = path.join(BACKUP_DIR, scriptId);
    await fs.mkdir(dir, { recursive: true });
    const stamp = nowIso().replace(/[:.]/g, '-');
    await fs.writeFile(path.join(dir, `script-${stamp}.json`), previous, 'utf8');
    const files = (await fs.readdir(dir)).filter((file) => file.startsWith('script-')).sort();
    const extra = files.length - MAX_BACKUPS;
    for (let index = 0; index < extra; index += 1) {
      await fs.unlink(path.join(dir, files[index])).catch(() => {});
    }
  } catch {
    /* 首次保存没有旧版本 */
  }
}

async function readScriptFile(scriptId) {
  const raw = await fs.readFile(scriptFile(scriptId), 'utf8');
  return migrateScript(JSON.parse(raw));
}

async function readJsonBody(req) {
  const raw = await readBody(req);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, '请求体不是合法 JSON');
  }
}

function buildBlankScript(input = {}) {
  const meta = input.meta && typeof input.meta === 'object' ? input.meta : input;
  const scene = input.scene && typeof input.scene === 'object' ? input.scene : {};
  const template = input.template === 'board' ? 'board' : 'blank';
  const beatTitles = template === 'board' ? ['开场', '冲突', '转折', '收束'] : [''];

  const characters = (Array.isArray(input.characters) ? input.characters : [])
    .map((character, index) => {
      const name = asText(character?.name, 60).trim();
      const role = asText(character?.role, 80).trim();
      return {
        id: newId('c_'),
        name,
        color: CHARACTER_COLORS[index % CHARACTER_COLORS.length],
        desc: '',
        identities: role && name ? [{ id: newId('i_'), name, role, note: '' }] : [],
      };
    })
    .filter((character) => character.name);

  return {
    meta: {
      title: asText(meta.title, 80).trim() || '未命名剧本',
      subtitle: asText(meta.subtitle, 120).trim(),
      logline: asText(meta.logline, 400).trim(),
      author: asText(meta.author, 60).trim(),
      updatedAt: new Date().toISOString(),
    },
    characters,
    scenes: [
      {
        id: newId('s'),
        title: asText(scene.title, 120).trim() || '第一场',
        location: asText(scene.location, 120).trim(),
        time: asText(scene.time, 60).trim(),
        summary: '',
        cast: characters.map((character) => character.name),
        beats: beatTitles.map((title) => ({ id: newId('b'), title, lines: [] })),
      },
    ],
  };
}

/** 角色规范化：把旧版的单一 role 字段迁移为身份轨迹 */
function normalizeCharacter(input) {
  const name = asText(input?.name, 60) || '未命名角色';
  const identities = (Array.isArray(input?.identities) ? input.identities : [])
    .map((identity) => ({
      id: asText(identity?.id, 64) || newId('i_'),
      name: asText(identity?.name, 60),
      role: asText(identity?.role, 80),
      note: asText(identity?.note, 300),
    }))
    .filter((identity) => identity.name || identity.role || identity.note);

  const legacyRole = asText(input?.role, 80).trim();
  if (identities.length === 0 && legacyRole) {
    identities.push({ id: newId('i_'), name, role: legacyRole, note: '' });
  }

  return {
    id: asText(input?.id, 64) || newId('c_'),
    name,
    color: asText(input?.color, 32) || '#2f6feb',
    desc: asText(input?.desc, 1000),
    identities,
  };
}

/** 只补结构、不改元信息：读取旧数据时保证前端拿到 identities / display */
function migrateScript(input) {
  if (!input || typeof input !== 'object') return input;
  return {
    ...input,
    characters: (Array.isArray(input.characters) ? input.characters : []).map(
      normalizeCharacter,
    ),
    scenes: (Array.isArray(input.scenes) ? input.scenes : []).map((scene) => ({
      ...scene,
      beats: (Array.isArray(scene?.beats) ? scene.beats : []).map((beat) => ({
        ...beat,
        lines: (Array.isArray(beat?.lines) ? beat.lines : []).map((line) => ({
          ...line,
          display: asText(line?.display, 60),
        })),
      })),
    })),
  };
}

function normalizeScript(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.scenes)) {
    throw new HttpError(400, '剧本数据格式不正确：缺少 scenes 数组');
  }

  const meta = input.meta && typeof input.meta === 'object' ? input.meta : {};
  const characters = (Array.isArray(input.characters) ? input.characters : []).map(
    normalizeCharacter,
  );

  const scenes = input.scenes.map((scene, sceneIndex) => {
    if (!scene || typeof scene !== 'object') {
      throw new HttpError(400, `第 ${sceneIndex + 1} 个场景格式不正确`);
    }
    const beats = (Array.isArray(scene.beats) ? scene.beats : []).map((beat) => ({
      id: asText(beat?.id, 64) || newId('b'),
      title: asText(beat?.title, 120),
      lines: (Array.isArray(beat?.lines) ? beat.lines : []).map((line) => {
        const type = ['stage', 'action', 'dialogue', 'narration'].includes(line?.type)
          ? line.type
          : 'action';
        return {
          id: asText(line?.id, 64) || newId('l'),
          type,
          speaker: asText(line?.speaker, 60),
          display: asText(line?.display, 60),
          cue: asText(line?.cue, 2000),
          text: asText(line?.text, 8000),
        };
      }),
    }));

    return {
      id: asText(scene?.id, 64) || newId('s'),
      title: asText(scene?.title, 120) || '未命名场景',
      location: asText(scene?.location, 120),
      time: asText(scene?.time, 60),
      summary: asText(scene?.summary, 800),
      cast: Array.isArray(scene?.cast)
        ? [...new Set(scene.cast.map((n) => asText(n, 60)).filter(Boolean))]
        : [],
      beats: beats.length ? beats : [{ id: newId('b'), title: '', lines: [] }],
    };
  });

  return {
    meta: {
      title: asText(meta.title, 80) || '未命名剧本',
      subtitle: asText(meta.subtitle, 120),
      logline: asText(meta.logline, 400),
      author: asText(meta.author, 60),
      updatedAt: new Date().toISOString(),
    },
    characters,
    scenes: scenes.length
      ? scenes
      : [{ id: newId('s'), title: '第一场', location: '', time: '', summary: '', cast: [], beats: [{ id: newId('b'), title: '', lines: [] }] }],
  };
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, '请求体过大（上限 8MB）'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function serveStatic(req, res, pathname) {
  const decoded = decodeURIComponent(pathname);
  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!filePath.startsWith(DIST_DIR)) {
    throw new HttpError(403, '禁止访问');
  }

  let stat = null;
  try {
    stat = await fs.stat(filePath);
  } catch {
    /* not found */
  }
  if (stat?.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    stat = await fs.stat(filePath).catch(() => null);
  }
  if (!stat && !path.extname(safePath)) {
    filePath = path.join(DIST_DIR, 'index.html');
    stat = await fs.stat(filePath).catch(() => null);
  }
  if (!stat) {
    const fallback = path.join(DIST_DIR, 'index.html');
    const exists = await fs.stat(fallback).catch(() => null);
    if (exists) {
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
      createReadStream(fallback).pipe(res);
      return;
    }
    throw new HttpError(404, '前端尚未构建，请先执行 npm run build');
  }

  const ext = path.extname(filePath).toLowerCase();
  const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

ACCESS_KEY = await loadAccessKey();
AUTH_SECRET = await loadAuthSecret();
const bootstrapLibrary = await getLibrary();

const server = http.createServer(async (req, res) => {
  const startedAt = Date.now();
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  res.on('finish', () => {
    const ms = Date.now() - startedAt;
    if (pathname.startsWith('/api')) {
      console.log(`${req.method} ${pathname} → ${res.statusCode} (${ms}ms)`);
    }
  });

  try {
    if (pathname === '/api/auth/session' && req.method === 'GET') {
      sendJson(res, 200, { authed: isAuthorized(req), required: true });
      return;
    }

    if (pathname === '/api/auth/login') {
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' });
        res.end();
        return;
      }
      const ip = req.socket.remoteAddress || 'unknown';
      const wait = loginLockRemaining(ip);
      if (wait > 0) {
        sendJson(
          res,
          429,
          { error: `尝试过于频繁，请 ${wait} 秒后再试` },
          { 'Retry-After': String(wait) },
        );
        return;
      }

      let key = '';
      try {
        const body = JSON.parse((await readBody(req)) || '{}');
        key = typeof body.key === 'string' ? body.key : '';
      } catch {
        throw new HttpError(400, '请求体不是合法 JSON');
      }

      if (!key || !safeEqual(key, ACCESS_KEY)) {
        registerLoginFailure(ip);
        throw new HttpError(401, '访问密钥不正确');
      }

      clearLoginFailures(ip);
      const token = signSession();
      sendJson(
        res,
        200,
        { ok: true },
        {
          'Set-Cookie': `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL}`,
        },
      );
      return;
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` },
      );
      return;
    }

    if (pathname === '/api/health') {
      sendJson(res, 200, { ok: true, service: 'scenario-studio', time: new Date().toISOString() });
      return;
    }

    if (pathname.startsWith('/api/') && !isAuthorized(req)) {
      throw new HttpError(401, '未授权：请先输入访问密钥');
    }

    if (pathname === '/api/tree' && req.method === 'GET') {
      const library = await getLibrary();
      sendJson(res, 200, library);
      return;
    }

    if (pathname === '/api/sites' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const library = await getLibrary();
      const stamp = nowIso();
      const site = {
        id: newId('site_'),
        name: cleanName(body.name, '未命名站点'),
        description: asText(body.description, 400).trim(),
        color: cleanColor(body.color, NODE_COLORS[library.sites.length % NODE_COLORS.length]),
        createdAt: stamp,
        updatedAt: stamp,
        projects: [],
      };
      library.sites.unshift(site);
      await saveLibrary(library);
      sendJson(res, 200, { ok: true, site });
      return;
    }

    const siteMatch = pathname.match(/^\/api\/sites\/([^/]+)$/);
    if (siteMatch) {
      const siteId = decodeURIComponent(siteMatch[1]);
      const library = await getLibrary();
      const site = findSite(library, siteId);
      if (!site) throw new HttpError(404, '站点不存在');
      if (req.method === 'GET') {
        sendJson(res, 200, site);
        return;
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody(req);
        if (body.name !== undefined) site.name = cleanName(body.name, site.name);
        if (body.description !== undefined) {
          site.description = asText(body.description, 400).trim();
        }
        if (body.color !== undefined) site.color = cleanColor(body.color, site.color);
        site.updatedAt = nowIso();
        await saveLibrary(library);
        sendJson(res, 200, { ok: true, site });
        return;
      }
      res.writeHead(405, { Allow: 'GET, PUT' });
      res.end();
      return;
    }

    const projectCreateMatch = pathname.match(/^\/api\/sites\/([^/]+)\/projects$/);
    if (projectCreateMatch && req.method === 'POST') {
      const siteId = decodeURIComponent(projectCreateMatch[1]);
      const library = await getLibrary();
      const site = findSite(library, siteId);
      if (!site) throw new HttpError(404, '站点不存在');
      const body = await readJsonBody(req);
      const stamp = nowIso();
      const project = {
        id: newId('proj_'),
        name: cleanName(body.name, '未命名项目'),
        description: asText(body.description, 400).trim(),
        status: asText(body.status, 20).trim() || '制作中',
        color: cleanColor(
          body.color,
          NODE_COLORS[(site.projects.length + 1) % NODE_COLORS.length],
        ),
        createdAt: stamp,
        updatedAt: stamp,
        scripts: [],
      };
      site.projects.unshift(project);
      site.updatedAt = stamp;
      await saveLibrary(library);
      sendJson(res, 200, { ok: true, project });
      return;
    }

    const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (projectMatch) {
      const projectId = decodeURIComponent(projectMatch[1]);
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      if (req.method === 'GET') {
        sendJson(res, 200, ref.project);
        return;
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody(req);
        const { project, site } = ref;
        if (body.name !== undefined) project.name = cleanName(body.name, project.name);
        if (body.description !== undefined) {
          project.description = asText(body.description, 400).trim();
        }
        if (body.status !== undefined) {
          project.status = asText(body.status, 20).trim() || project.status;
        }
        if (body.color !== undefined) project.color = cleanColor(body.color, project.color);
        const stamp = nowIso();
        project.updatedAt = stamp;
        site.updatedAt = stamp;
        await saveLibrary(library);
        sendJson(res, 200, { ok: true, project });
        return;
      }
      res.writeHead(405, { Allow: 'GET, PUT' });
      res.end();
      return;
    }

    const scriptCreateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/scripts$/);
    if (scriptCreateMatch && req.method === 'POST') {
      const projectId = decodeURIComponent(scriptCreateMatch[1]);
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      const body = await readJsonBody(req);
      const script = buildBlankScript(body);
      const scriptId = newId('scr_');
      script.meta.updatedAt = nowIso();
      await atomicWrite(scriptFile(scriptId), script);
      const entry = scriptEntry(scriptId, script);
      ref.project.scripts.unshift(entry);
      ref.project.updatedAt = script.meta.updatedAt;
      ref.site.updatedAt = script.meta.updatedAt;
      await saveLibrary(library);
      sendJson(res, 200, { ok: true, script, entry });
      return;
    }

    const scriptExportMatch = pathname.match(/^\/api\/scripts\/([^/]+)\/export\.md$/);
    if (scriptExportMatch && req.method === 'GET') {
      const scriptId = decodeURIComponent(scriptExportMatch[1]);
      const library = await getLibrary();
      if (!findScript(library, scriptId)) throw new HttpError(404, '剧本不存在');
      const data = await readScriptFile(scriptId);
      const filename = `${data.meta?.title || 'script'}.md`;
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="script.md"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store',
      });
      res.end(serializeScript(data));
      return;
    }

    const scriptMatch = pathname.match(/^\/api\/scripts\/([^/]+)$/);
    if (scriptMatch) {
      const scriptId = decodeURIComponent(scriptMatch[1]);
      const library = await getLibrary();
      const ref = findScript(library, scriptId);
      if (!ref) throw new HttpError(404, '剧本不存在');
      if (req.method === 'GET') {
        const script = await readScriptFile(scriptId);
        sendJson(res, 200, script);
        return;
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody(req);
        const script = normalizeScript(body);
        script.meta.updatedAt = nowIso();
        await backupScript(scriptId);
        await atomicWrite(scriptFile(scriptId), script);
        const entry = scriptEntry(scriptId, script, ref.entry);
        ref.project.scripts = ref.project.scripts.map((item) =>
          item.id === scriptId ? entry : item,
        );
        ref.project.updatedAt = script.meta.updatedAt;
        ref.site.updatedAt = script.meta.updatedAt;
        await saveLibrary(library);
        sendJson(res, 200, { ok: true, updatedAt: script.meta.updatedAt, script, entry });
        return;
      }
      res.writeHead(405, { Allow: 'GET, PUT' });
      res.end();
      return;
    }

    if (pathname === '/api/sample') {
      const text = await fs.readFile(SAMPLE_FILE, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(text);
      return;
    }

    if (pathname.startsWith('/api/')) {
      throw new HttpError(404, '接口不存在');
    }

    await serveStatic(req, res, pathname);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error(error);
    if (!res.headersSent) {
      sendJson(res, status, { error: error.message || '服务器内部错误' });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  const projectCount = bootstrapLibrary.sites.reduce(
    (total, site) => total + site.projects.length,
    0,
  );
  const scriptCount = bootstrapLibrary.sites.reduce(
    (total, site) =>
      total + site.projects.reduce((count, project) => count + project.scripts.length, 0),
    0,
  );
  console.log(`[scenario] http://${HOST}:${PORT}`);
  console.log(`[scenario] 访问密钥：${ACCESS_KEY}`);
  console.log('[scenario] 更换密钥：编辑 data/.access-key 后重启，或设置 SCENARIO_KEY');
  console.log(
    `[scenario] 数据 data/library.json · ${bootstrapLibrary.sites.length} 站点 / ${projectCount} 项目 / ${scriptCount} 剧本`,
  );
});

process.on('SIGINT', () => {
  console.log('\n[scenario] 关闭服务');
  server.close(() => process.exit(0));
});
