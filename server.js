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
const DATA_FILE = path.join(DATA_DIR, 'script.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const ARCHIVE_DIR = path.join(DATA_DIR, 'archive');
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

/* ---------------- 新建 / 归档 ---------------- */

async function archiveCurrentScript() {
  try {
    const text = await fs.readFile(DATA_FILE, 'utf8');
    const data = JSON.parse(text);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const slug = (asText(data.meta?.title, 40) || 'script').replace(/[\\/:*?"<>|\s]+/g, '-');
    await fs.mkdir(ARCHIVE_DIR, { recursive: true });
    await fs.writeFile(path.join(ARCHIVE_DIR, `${stamp}-${slug}.json`), text, 'utf8');
  } catch {
    /* 没有旧稿时跳过 */
  }
}

function buildBlankScript(input = {}) {
  const meta = input.meta && typeof input.meta === 'object' ? input.meta : input;
  const scene = input.scene && typeof input.scene === 'object' ? input.scene : {};
  const template = input.template === 'board' ? 'board' : 'blank';
  const beatTitles = template === 'board' ? ['开场', '冲突', '转折', '收束'] : [''];

  const characters = (Array.isArray(input.characters) ? input.characters : [])
    .map((character) => ({
      name: asText(character?.name, 60).trim(),
      role: asText(character?.role, 80).trim(),
    }))
    .filter((character) => character.name)
    .map((character, index) => ({
      id: newId('c'),
      name: character.name,
      role: character.role,
      color: CHARACTER_COLORS[index % CHARACTER_COLORS.length],
      desc: '',
    }));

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

function normalizeScript(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.scenes)) {
    throw new HttpError(400, '剧本数据格式不正确：缺少 scenes 数组');
  }

  const meta = input.meta && typeof input.meta === 'object' ? input.meta : {};
  const characters = (Array.isArray(input.characters) ? input.characters : []).map((c) => ({
    id: asText(c?.id, 64) || newId('c'),
    name: asText(c?.name, 60) || '未命名角色',
    role: asText(c?.role, 80),
    color: asText(c?.color, 32) || '#2f6feb',
    desc: asText(c?.desc, 1000),
  }));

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

async function pruneBackups() {
  try {
    const files = (await fs.readdir(BACKUP_DIR))
      .filter((f) => f.startsWith('script-') && f.endsWith('.json'))
      .sort();
    const extra = files.length - MAX_BACKUPS;
    for (let i = 0; i < extra; i += 1) {
      await fs.unlink(path.join(BACKUP_DIR, files[i])).catch(() => {});
    }
  } catch {
    /* ignore */
  }
}

async function writeScript(script) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(BACKUP_DIR, { recursive: true });
  try {
    const previous = await fs.readFile(DATA_FILE, 'utf8');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fs.writeFile(path.join(BACKUP_DIR, `script-${stamp}.json`), previous, 'utf8');
    await pruneBackups();
  } catch {
    /* 首次写入时没有旧文件 */
  }
  const tmp = path.join(DATA_DIR, `.script-${process.pid}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(script, null, 2), 'utf8');
  await fs.rename(tmp, DATA_FILE);
}

async function readScriptText() {
  try {
    return await fs.readFile(DATA_FILE, 'utf8');
  } catch {
    const { buildSeedScript } = await import('./scripts/seed.mjs');
    const script = await buildSeedScript();
    await writeScript(script);
    return JSON.stringify(script, null, 2);
  }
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

    if (pathname === '/api/script/new' && req.method === 'POST') {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || '{}');
      } catch {
        throw new HttpError(400, '请求体不是合法 JSON');
      }
      const script = buildBlankScript(body);
      await archiveCurrentScript();
      await writeScript(script);
      sendJson(res, 200, { ok: true, script });
      return;
    }

    if (pathname === '/api/script') {
      if (req.method === 'GET') {
        const text = await readScriptText();
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(text);
        return;
      }
      if (req.method === 'PUT') {
        const raw = await readBody(req);
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new HttpError(400, '请求体不是合法 JSON');
        }
        const script = normalizeScript(parsed);
        await writeScript(script);
        sendJson(res, 200, { ok: true, updatedAt: script.meta.updatedAt, script });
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

    if (pathname === '/api/characters' && req.method === 'GET') {
      const data = JSON.parse(await readScriptText());
      sendJson(res, 200, data.characters || []);
      return;
    }

    if (pathname === '/api/scenes' && req.method === 'GET') {
      const data = JSON.parse(await readScriptText());
      sendJson(res, 200, data.scenes || []);
      return;
    }

    const sceneMatch = pathname.match(/^\/api\/scenes\/([^/]+)$/);
    if (sceneMatch && req.method === 'GET') {
      const data = JSON.parse(await readScriptText());
      const scene = (data.scenes || []).find(
        (item) => item.id === decodeURIComponent(sceneMatch[1]),
      );
      if (!scene) throw new HttpError(404, '场景不存在');
      sendJson(res, 200, scene);
      return;
    }

    if (pathname === '/api/export.md') {
      const data = JSON.parse(await readScriptText());
      const filename = `${data.meta?.title || 'script'}.md`;
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="script.md"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store',
      });
      res.end(serializeScript(data));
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
  console.log(`[scenario] http://${HOST}:${PORT}`);
  console.log(`[scenario] 访问密钥：${ACCESS_KEY}`);
  console.log('[scenario] 更换密钥：编辑 data/.access-key 后重启，或设置 SCENARIO_KEY');
  console.log(`[scenario] 数据文件 data/script.json · 静态目录 dist/`);
});

process.on('SIGINT', () => {
  console.log('\n[scenario] 关闭服务');
  server.close(() => process.exit(0));
});
