/**
 * 零依赖剧本服务
 *  - 鉴权：单一访问密钥 + 签名 Cookie
 *  - 目录：站点 → 项目 → 剧本，支持归档 / 恢复
 *  - 剧本：保存带 baseUpdatedAt 并发校验，自动备份
 *  - 历史版本：列表 / 预览 / 恢复（data/backups/<scriptId>）
 *  - 其余路径托管 dist/ 静态资源
 */
import http from 'node:http';
import { createReadStream, readFileSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { CHARACTER_COLORS, serializeScript } from './shared/parser.js';
import { GAMEPLAY_BY_KEY } from './shared/gameplay.js';
import * as wiki from './wiki.mjs';
import { mergeCharacterLists, unionCharacters } from './shared/characters.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(ROOT, 'dist');
const DATA_DIR = path.join(ROOT, 'data');
const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');
const LORE_FILE = path.join(DATA_DIR, 'lore.json');
const APP_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
})();
const SCRIPTS_DIR = path.join(DATA_DIR, 'scripts');
const LEGACY_SCRIPT_FILE = path.join(DATA_DIR, 'script.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const SAMPLE_FILE = path.join(ROOT, 'scripts', 'sample-script.txt');
const KEY_FILE = path.join(DATA_DIR, '.access-key');
const SECRET_FILE = path.join(DATA_DIR, '.auth-secret');
const PORT = Number(process.env.PORT || 5175);
const HOST = process.env.HOST || '127.0.0.1';
/* ---------------- 负载保护：并发上限 / 写入限流 / 事件循环监控 ---------------- */
const MAX_ACTIVE_REQUESTS = Number(process.env.SCENARIO_MAX_ACTIVE || 6);
const WRITE_PER_MINUTE = Number(process.env.SCENARIO_WRITE_PER_MIN || 60);
let activeRequests = 0;
const activeWaiters = [];
let maxEventLoopBlock = 0;
let writeWindow = [];

function acquireSlot() {
  if (activeRequests < MAX_ACTIVE_REQUESTS) {
    activeRequests += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => activeWaiters.push(resolve));
}

function releaseSlot() {
  const next = activeWaiters.shift();
  if (next) next();
  else activeRequests = Math.max(0, activeRequests - 1);
}

/** 写请求按分钟限流：防止一次性几十个保存把单核 CPU 占满 */
function allowWrite() {
  const now = Date.now();
  writeWindow = writeWindow.filter((stamp) => now - stamp < 60000);
  if (writeWindow.length >= WRITE_PER_MINUTE) return false;
  writeWindow.push(now);
  return true;
}

setInterval(() => {
  const started = Date.now();
  setImmediate(() => {
    const block = Date.now() - started;
    if (block > 200) {
      maxEventLoopBlock = Math.max(maxEventLoopBlock, block);
      console.warn(`[scenario] 事件循环阻塞 ${block}ms（同期请求会排队）`);
    }
  });
}, 2000).unref();

const MAX_BODY = 8 * 1024 * 1024;
const AUDIO_MAX = 30 * 1024 * 1024;
const AUDIO_MIME = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
};
const AUDIO_EXT = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
};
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

function isRefArchived(ref) {
  return Boolean(ref?.entry?.archivedAt || ref?.project?.archivedAt || ref?.site?.archivedAt);
}

/** 复制剧本：重新生成所有 id，避免与源剧本互相引用 */
function cloneScript(source, title) {
  const script = JSON.parse(JSON.stringify(source));
  script.meta = {
    ...script.meta,
    title: title || `${asText(script.meta?.title, 80) || '未命名剧本'}（副本）`,
    updatedAt: nowIso(),
  };
  // 角色档案属于项目，剧本副本不再携带
  delete script.characters;
  script.scenes = (script.scenes || []).map((scene) => ({
    ...scene,
    id: newId('s_'),
    beats: (scene.beats || []).map((beat) => ({
      ...beat,
      id: newId('b_'),
      lines: (beat.lines || []).map((line) => ({ ...line, id: newId('l_') })),
    })),
  }));
  return script;
}

/** 工作区树：剔除已归档的站点 / 项目 / 剧本，但保留原始顺序 */
function activeTree(library) {
  return {
    ...library,
    sites: (library.sites || [])
      .filter((site) => !site.archivedAt)
      .map((site) => ({
        ...site,
        projects: (site.projects || [])
          .filter((project) => !project.archivedAt)
          .map((project) => ({
            ...project,
            scripts: (project.scripts || []).filter((script) => !script.archivedAt),
          })),
      })),
  };
}

/** 归档页只列「最外层被归档」的节点，子级随父级一起隐藏 */
function buildTrash(library) {
  const items = [];
  for (const site of library.sites || []) {
    const projects = site.projects || [];
    if (site.archivedAt) {
      const scripts = projects.reduce((count, project) => count + (project.scripts || []).length, 0);
      const words = projects.reduce(
        (count, project) =>
          count +
          (project.scripts || []).reduce((sum, script) => sum + (script.stats?.words || 0), 0),
        0,
      );
      items.push({
        kind: 'site',
        id: site.id,
        name: site.name,
        archivedAt: site.archivedAt,
        path: [],
        counts: { projects: projects.length, scripts, words },
      });
      continue;
    }

    for (const project of projects) {
      const scripts = project.scripts || [];
      if (project.archivedAt) {
        items.push({
          kind: 'project',
          id: project.id,
          name: project.name,
          archivedAt: project.archivedAt,
          path: [site.name],
          counts: {
            scripts: scripts.length,
            scenes: scripts.reduce((sum, script) => sum + (script.stats?.scenes || 0), 0),
            words: scripts.reduce((sum, script) => sum + (script.stats?.words || 0), 0),
          },
        });
        continue;
      }

      for (const script of scripts) {
        if (!script.archivedAt) continue;
        items.push({
          kind: 'script',
          id: script.id,
          name: script.title,
          archivedAt: script.archivedAt,
          path: [site.name, project.name],
          counts: {
            scripts: 1,
            scenes: script.stats?.scenes || 0,
            words: script.stats?.words || 0,
          },
        });
      }
    }
  }

  return items.sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
}

const BACKUP_FILE_RE = /^script-[0-9A-Za-z._-]+\.json$/;

function backupFilePath(scriptId, file) {
  if (!BACKUP_FILE_RE.test(file)) throw new HttpError(400, '备份文件名不合法');
  const dir = path.resolve(BACKUP_DIR, scriptId);
  const full = path.resolve(dir, file);
  if (!full.startsWith(`${dir}${path.sep}`)) throw new HttpError(400, '备份路径不合法');
  return full;
}

async function listBackups(scriptId) {
  const dir = path.join(BACKUP_DIR, scriptId);
  let files = [];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }

  const items = [];
  for (const file of files) {
    if (!BACKUP_FILE_RE.test(file)) continue;
    try {
      const stat = await fs.stat(path.join(dir, file));
      items.push({ file, size: stat.size, updatedAt: stat.mtime.toISOString() });
    } catch {
      /* 文件在读取过程中被清理时忽略 */
    }
  }
  return items.sort((a, b) => b.file.localeCompare(a.file));
}

let libraryCache = null;
let libraryLoading = null;

/* ---------------- 项目锁：导出 / 导入期间禁止其它写入 ----------------
 * 单用户本地服务，锁只在内存里；TTL 到期自动释放，避免页面崩溃后永久锁死。
 */
const PROJECT_LOCK_TTL = 5 * 60 * 1000;
const projectLocks = new Map();

function getProjectLock(projectId) {
  const lock = projectLocks.get(projectId);
  if (!lock) return null;
  if (lock.expiresAt <= Date.now()) {
    projectLocks.delete(projectId);
    return null;
  }
  return lock;
}

/** 有锁时要求带正确的 x-project-lock 头；带对了就续期 */
function requireUnlocked(projectId, req) {
  const lock = getProjectLock(projectId);
  if (!lock) return;
  const token = String(req.headers['x-project-lock'] || '');
  if (token && token === lock.token) {
    lock.expiresAt = Date.now() + PROJECT_LOCK_TTL;
    return;
  }
  throw new HttpError(
    423,
    lock.kind === 'import' ? '项目正在导入，暂时只读' : '项目正在导出，暂时只读',
  );
}

const lockKindLabel = (kind) => (kind === 'import' ? '导入' : '导出');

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

let loreCache = null;

async function getLore() {
  if (loreCache) return loreCache;
  try {
    const raw = JSON.parse(await fs.readFile(LORE_FILE, 'utf8'));
    loreCache = raw && Array.isArray(raw.entries) ? raw : { version: 1, updatedAt: '', entries: [] };
  } catch {
    loreCache = { version: 1, updatedAt: '', entries: [] };
  }
  return loreCache;
}

async function saveLore(next) {
  next.updatedAt = nowIso();
  loreCache = next;
  await atomicWrite(LORE_FILE, next);
}

function normalizeLoreFields(input, prev = null) {
  const title = asText(input?.title ?? prev?.title, 120).trim() || '未命名设定';
  const body = asText(input?.body ?? prev?.body, 200000);
  const rawTags = input?.tags ?? prev?.tags ?? [];
  const tags = Array.isArray(rawTags)
    ? [...new Set(rawTags.map((tag) => asText(tag, 40).trim()).filter(Boolean))].slice(0, 12)
    : [];
  return { title, body, tags };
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

/** 直接读原始二进制（音频上传用），超过上限立即中断 */
async function readBinaryBody(req, limit) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared && declared > limit) {
    throw new HttpError(413, `文件过大，上限 ${Math.round(limit / 1024 / 1024)} MB`);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      throw new HttpError(413, `文件过大，上限 ${Math.round(limit / 1024 / 1024)} MB`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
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

/** 项目级角色档案：规范化、限量 */
function normalizeProjectCharacters(list) {
  return (Array.isArray(list) ? list : []).slice(0, 500).map(normalizeCharacter);
}

const RELATION_DIRECTIONS = ['directed', 'symmetric', 'mutual'];
const EVIDENCE_KINDS = ['scene', 'line', 'note'];

/** 项目角色关系：有向、带类型、可重边；强度 0-100，置信度 0-1，证据指向场次/行 */
function normalizeRelation(input, previous = null) {
  const from = asText(input?.from, 64);
  const to = asText(input?.to, 64);
  if (!from || !to || from === to) return null;
  const direction = RELATION_DIRECTIONS.includes(input?.direction)
    ? input.direction
    : 'directed';
  const strengthRaw = Number(input?.strength);
  const confidenceRaw = Number(input?.confidence);
  const evidence = (Array.isArray(input?.evidence) ? input.evidence : [])
    .slice(0, 50)
    .map((item) => ({
      kind: EVIDENCE_KINDS.includes(item?.kind) ? item.kind : 'note',
      scriptId: asText(item?.scriptId, 64),
      sceneId: asText(item?.sceneId, 64),
      lineId: asText(item?.lineId, 64),
      note: asText(item?.note, 300),
    }))
    .filter((item) => item.scriptId || item.sceneId || item.lineId || item.note);
  const stamp = nowIso();
  return {
    id: asText(input?.id, 64) || newId('rel_'),
    from,
    to,
    type: asText(input?.type, 40) || 'custom',
    direction,
    strength: Number.isFinite(strengthRaw)
      ? Math.min(100, Math.max(0, Math.round(strengthRaw)))
      : 50,
    confidence: Number.isFinite(confidenceRaw)
      ? Math.min(1, Math.max(0, Math.round(confidenceRaw * 100) / 100))
      : 1,
    evidence,
    note: asText(input?.note, 300),
    createdAt: previous?.createdAt || stamp,
    updatedAt: stamp,
  };
}

function normalizeRelations(list, characters, previousList = []) {
  const known = new Set((characters || []).map((character) => character.id));
  const byId = new Map((previousList || []).map((relation) => [relation.id, relation]));
  const seen = new Set();
  const result = [];
  for (const input of Array.isArray(list) ? list : []) {
    const relation = normalizeRelation(input, byId.get(input?.id));
    if (!relation) continue;
    if (!known.has(relation.from) || !known.has(relation.to)) continue;
    if (seen.has(relation.id)) continue;
    seen.add(relation.id);
    result.push(relation);
    if (result.length >= 1000) break;
  }
  return result;
}

/** 剧本引用到的角色名（cast 与说话人） */
function referencedCharacterNames(script) {
  const names = new Set();
  for (const scene of script?.scenes || []) {
    for (const name of scene.cast || []) if (name) names.add(name);
    for (const beat of scene.beats || []) {
      for (const line of beat.lines || []) if (line.speaker) names.add(line.speaker);
    }
  }
  return names;
}

/** 把项目里的角色档案并进目标项目（跨项目复制/移动时补齐引用到的角色） */
function absorbReferencedCharacters(sourceProject, targetProject, script) {
  const referenced = referencedCharacterNames(script);
  const extras = (sourceProject.characters || []).filter((character) =>
    referenced.has(character.name),
  );
  if (!extras.length) return false;
  targetProject.characters = mergeCharacterLists(
    targetProject.characters || [],
    extras,
    (prefix) => newId(prefix),
  ).characters;
  return true;
}

/* ---------------- 角色统计缓存：按剧本 updatedAt + 角色名做指纹，自动失效 ---------------- */
const charStatsCache = new Map();
const CHAR_STATS_CACHE_MAX = 50;

function charStatsFingerprint(project) {
  const scripts = (project.scripts || [])
    .map((script) => `${script.id}:${script.updatedAt || ''}`)
    .join('|');
  const characters = (project.characters || [])
    .map((character) => `${character.id}:${character.name}`)
    .join(',');
  return `${scripts}#${characters}`;
}

/**
 * 写入项目角色档案，并把改名级联到项目内剧本的 cast / 说话人。
 * skipScriptId：保存剧本时跳过正在写入的那一部，避免重复写盘。
 */
async function saveProjectCharacters(ref, incomingCharacters, skipScriptId = '') {
  const previous = ref.project.characters || [];
  const renames = new Map();
  for (const character of incomingCharacters) {
    const before = previous.find((item) => item.id === character.id);
    if (before && before.name.trim() && before.name !== character.name) {
      renames.set(before.name, character.name);
    }
  }

  let renamedScripts = 0;
  if (renames.size) {
    for (const other of ref.project.scripts || []) {
      if (other.id === skipScriptId) continue;
      let otherScript;
      try {
        otherScript = JSON.parse(await fs.readFile(scriptFile(other.id), 'utf8'));
      } catch {
        continue;
      }
      let changed = false;
      for (const scene of otherScript.scenes || []) {
        scene.cast = (scene.cast || []).map((name) => {
          const to = renames.get(name);
          if (to && to !== name) {
            changed = true;
            return to;
          }
          return name;
        });
        for (const beat of scene.beats || []) {
          for (const line of beat.lines || []) {
            const to = renames.get(line.speaker);
            if (to && to !== line.speaker) {
              line.speaker = to;
              changed = true;
            }
          }
        }
      }
      if (!changed) continue;
      await backupScript(other.id);
      await atomicWrite(scriptFile(other.id), otherScript);
      other.updatedAt = nowIso();
      renamedScripts += 1;
    }
  }

  ref.project.characters = incomingCharacters;
  return renamedScripts;
}

/**
 * 自动迁移：旧版角色档案挂在剧本上，这里把每个项目下各剧本的角色并成项目级档案，
 * 并从剧本文件里移除 characters（迁移前写历史版本）。
 */
async function migrateCharactersToProjects(library) {
  let libraryChanged = false;
  for (const site of library.sites || []) {
    for (const project of site.projects || []) {
      let archive = Array.isArray(project.characters) ? project.characters : [];
      let touched = false;
      for (const entry of project.scripts || []) {
        let script;
        try {
          script = JSON.parse(await fs.readFile(scriptFile(entry.id), 'utf8'));
        } catch {
          continue;
        }
        if (!Array.isArray(script.characters) || script.characters.length === 0) continue;
        await backupScript(entry.id);
        archive = unionCharacters([archive, script.characters], (prefix) => newId(prefix));
        delete script.characters;
        await atomicWrite(scriptFile(entry.id), script);
        touched = true;
      }
      if (touched || !Array.isArray(project.characters)) {
        project.characters = normalizeProjectCharacters(archive);
        libraryChanged = true;
      }
    }
  }
  if (libraryChanged) await saveLibrary(library);
  return libraryChanged;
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

function normalizeGameplay(input) {
  if (!input || typeof input !== 'object') return null;
  const type = GAMEPLAY_BY_KEY[asText(input.kind, 24)];
  if (!type) return null;
  const params = {};
  for (const field of type.fields) {
    const value = asText(input.params?.[field.key], 3000).trim();
    if (value) params[field.key] = value;
  }
  return { kind: type.key, title: asText(input.title, 120).trim(), params };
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
      ...(asText(beat?.branchGroup, 64).trim()
        ? { branchGroup: asText(beat?.branchGroup, 64).trim() }
        : {}),
      ...(beat?.condition === true ? { condition: true } : {}),
      lines: (Array.isArray(beat?.lines) ? beat.lines : []).map((line) => {
        const type = ['stage', 'action', 'dialogue', 'narration', 'audio', 'gameplay'].includes(line?.type)
          ? line.type
          : 'action';
        const src = asText(line?.src, 600).trim();
        const gameplay = type === 'gameplay' ? normalizeGameplay(line?.gameplay) : null;
        return {
          id: asText(line?.id, 64) || newId('l'),
          type,
          speaker: asText(line?.speaker, 60),
          display: asText(line?.display, 60),
          cue: asText(line?.cue, 2000),
          text: asText(line?.text, 8000),
          ...(src ? { src } : {}),
          ...(gameplay ? { gameplay } : {}),
        };
      }),
    }));

    const cast = Array.isArray(scene?.cast)
      ? [...new Set(scene.cast.map((n) => asText(n, 60)).filter(Boolean))]
      : [];
    const castRoles = {};
    if (scene?.castRoles && typeof scene.castRoles === 'object') {
      for (const [name, role] of Object.entries(scene.castRoles)) {
        const key = asText(name, 60).trim();
        const value = asText(role, 120).trim();
        if (key && value && cast.includes(key)) castRoles[key] = value;
      }
    }

    return {
      id: asText(scene?.id, 64) || newId('s'),
      title: asText(scene?.title, 120) || '未命名场景',
      location: asText(scene?.location, 120),
      time: asText(scene?.time, 60),
      summary: asText(scene?.summary, 800),
      cast,
      ...(Object.keys(castRoles).length ? { castRoles } : {}),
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
try {
  const migrated = await migrateCharactersToProjects(bootstrapLibrary);
  if (migrated) console.log('[scenario] 角色档案已迁移到项目级');
} catch (error) {
  console.error('[scenario] 角色档案迁移失败', error);
}
try {
  await syncSearchIndex(false);
  console.log(`[scenario] 搜索索引 ${searchDocs.size} 条 / ${searchPostings.size} 词条`);
} catch (error) {
  console.error('[scenario] 搜索索引构建失败', error);
}

const server = http.createServer(async (req, res) => {
  const startedAt = Date.now();
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  // 负载保护：API 并发上限 + 写请求限流（防止一次批量调用把单核占满）
  if (pathname.startsWith('/api')) {
    await acquireSlot();
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      releaseSlot();
    };
    res.on('close', release);
    res.on('finish', release);
    if (
      ['POST', 'PUT', 'DELETE'].includes(req.method) &&
      pathname !== '/api/auth/login' &&
      !allowWrite()
    ) {
      res.setHeader('Retry-After', '10');
      sendJson(res, 429, { error: '写入过于频繁，请稍后再试（已触发限流保护）' });
      return;
    }
  }

  res.on('finish', () => {
    const ms = Date.now() - startedAt;
    if (!pathname.startsWith('/api')) return;
    // SCENARIO_LOG=quiet：只记录慢请求与错误，避免长期运行把日志写满
    if (process.env.SCENARIO_LOG === 'quiet' && res.statusCode < 400 && ms < 500) return;
    console.log(`${req.method} ${pathname} → ${res.statusCode} (${ms}ms)`);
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
      const memory = process.memoryUsage();
      sendJson(res, 200, {
        ok: true,
        service: 'scenario-studio',
        version: APP_VERSION,
        time: new Date().toISOString(),
        pid: process.pid,
        node: process.version,
        uptime: Math.round(process.uptime()),
        memory: {
          rssMB: Math.round(memory.rss / 1024 / 1024),
          heapMB: Math.round(memory.heapUsed / 1024 / 1024),
        },
        logMode: process.env.SCENARIO_LOG || 'all',
        limits: {
          maxActiveRequests: MAX_ACTIVE_REQUESTS,
          activeRequests,
          writesPerMinute: WRITE_PER_MINUTE,
          writesLastMinute: writeWindow.length,
          maxEventLoopBlockMs: maxEventLoopBlock,
        },
      });
      return;
    }

    if (pathname.startsWith('/api/') && !isAuthorized(req)) {
      throw new HttpError(401, '未授权：请先输入访问密钥');
    }

    /* ---------------- 设定集：MediaWiki 与本地条目 ---------------- */

    if (pathname === '/api/wiki/status' && req.method === 'GET') {
      const verify = url.searchParams.get('verify') === '1';
      sendJson(res, 200, await wiki.getStatus({ verify }));
      return;
    }

    if (pathname === '/api/wiki/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      try {
        sendJson(res, 200, await wiki.login(body));
      } catch (error) {
        throw new HttpError(400, error.message || '登录失败');
      }
      return;
    }

    if (pathname === '/api/wiki/logout' && req.method === 'POST') {
      sendJson(res, 200, await wiki.logout());
      return;
    }

    if (pathname === '/api/wiki/search' && req.method === 'GET') {
      const q = url.searchParams.get('q') || '';
      try {
        sendJson(res, 200, { results: await wiki.searchPages(q) });
      } catch (error) {
        throw new HttpError(502, error.message || '搜索失败');
      }
      return;
    }

    if (pathname === '/api/wiki/file' && req.method === 'GET') {
      const name = url.searchParams.get('name') || '';
      try {
        const file = await wiki.fetchFile(name);
        res.writeHead(200, {
          'Content-Type': file.contentType,
          'Cache-Control': 'private, max-age=600',
        });
        res.end(file.body);
      } catch (error) {
        throw new HttpError(404, error.message || '取图失败');
      }
      return;
    }

    if (pathname === '/api/wiki/page' && req.method === 'GET') {
      const title = url.searchParams.get('title') || '';
      try {
        sendJson(res, 200, await wiki.fetchPage(title));
      } catch (error) {
        throw new HttpError(502, error.message || '取词条失败');
      }
      return;
    }

    if (pathname === '/api/lore' && req.method === 'GET') {
      const lore = await getLore();
      sendJson(res, 200, { entries: lore.entries, updatedAt: lore.updatedAt });
      return;
    }

    if (pathname === '/api/lore' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const lore = await getLore();
      const stamp = nowIso();
      const entry = {
        id: newId('lore_'),
        source: 'local',
        ...normalizeLoreFields(body),
        createdAt: stamp,
        updatedAt: stamp,
      };
      await saveLore({ ...lore, entries: [entry, ...lore.entries] });
      sendJson(res, 201, entry);
      return;
    }

    if (pathname === '/api/lore/import' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const pageTitle = String(body.title || '').trim();
      if (!pageTitle) throw new HttpError(400, '请填写词条名');
      let page;
      try {
        page = await wiki.fetchPage(pageTitle);
      } catch (error) {
        throw new HttpError(502, error.message || '取词条失败');
      }
      const status = await wiki.getStatus();
      const lore = await getLore();
      const stamp = nowIso();
      const existing = lore.entries.find(
        (entry) =>
          entry.source === 'wiki' &&
          entry.wiki?.page === page.title &&
          entry.wiki?.baseUrl === status.siteRoot,
      );
      if (existing) {
        const next = {
          ...existing,
          title: page.title,
          body: page.wikitext,
          wiki: {
            ...existing.wiki,
            page: page.title,
            target: page.redirected ? page.resolvedTitle : undefined,
            revisionId: page.revisionId,
            fetchedAt: stamp,
          },
          updatedAt: stamp,
        };
        await saveLore({
          ...lore,
          entries: lore.entries.map((entry) => (entry.id === next.id ? next : entry)),
        });
        sendJson(res, 200, next);
        return;
      }
      const entry = {
        id: newId('lore_'),
        source: 'wiki',
        title: page.title,
        body: page.wikitext,
        tags: [],
        wiki: {
          page: page.title,
          target: page.redirected ? page.resolvedTitle : undefined,
          baseUrl: status.siteRoot,
          revisionId: page.revisionId,
          fetchedAt: stamp,
        },
        createdAt: stamp,
        updatedAt: stamp,
      };
      await saveLore({ ...lore, entries: [entry, ...lore.entries] });
      sendJson(res, 201, entry);
      return;
    }

    const loreMatch = pathname.match(/^\/api\/lore\/([^/]+)(\/sync)?$/);
    if (loreMatch) {
      const loreId = decodeURIComponent(loreMatch[1]);
      const wantSync = Boolean(loreMatch[2]);
      const lore = await getLore();
      const entry = lore.entries.find((item) => item.id === loreId);
      if (!entry) throw new HttpError(404, '设定不存在');

      if (wantSync) {
        if (req.method !== 'POST') throw new HttpError(405, '同步请用 POST');
        if (entry.source !== 'wiki' || !entry.wiki?.page) {
          throw new HttpError(409, '本地设定不能从 MediaWiki 同步');
        }
        let page;
        try {
          page = await wiki.fetchPage(entry.wiki.page);
        } catch (error) {
          throw new HttpError(502, error.message || '同步失败');
        }
        const stamp = nowIso();
        const status = await wiki.getStatus();
        const next = {
          ...entry,
          title: page.title,
          body: page.wikitext,
          wiki: {
            ...entry.wiki,
            page: page.title,
            target: page.redirected ? page.resolvedTitle : undefined,
            baseUrl: status.siteRoot || entry.wiki.baseUrl,
            revisionId: page.revisionId,
            fetchedAt: stamp,
          },
          updatedAt: stamp,
        };
        await saveLore({
          ...lore,
          entries: lore.entries.map((item) => (item.id === loreId ? next : item)),
        });
        sendJson(res, 200, next);
        return;
      }

      if (req.method === 'PUT') {
        if (entry.source === 'wiki') {
          throw new HttpError(409, 'MediaWiki 词条是只读的，请到 wiki 修改后再同步');
        }
        const body = await readJsonBody(req);
        const next = { ...entry, ...normalizeLoreFields(body, entry), updatedAt: nowIso() };
        await saveLore({
          ...lore,
          entries: lore.entries.map((item) => (item.id === loreId ? next : item)),
        });
        sendJson(res, 200, next);
        return;
      }

      if (req.method === 'DELETE') {
        await saveLore({ ...lore, entries: lore.entries.filter((item) => item.id !== loreId) });
        sendJson(res, 200, { ok: true });
        return;
      }

      throw new HttpError(405, '不支持的方法');
    }

    // 音频上传：请求体就是文件本身（不发 multipart），按 content-type / 文件名判断格式
    if (pathname === '/api/audio' && req.method === 'POST') {
      const type = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      let ext = AUDIO_EXT[type] || '';
      if (!ext) {
        const name = String(req.headers['x-filename'] || '');
        const match = name.match(/\.([a-z0-9]{2,5})$/i);
        if (match && AUDIO_MIME[match[1].toLowerCase()]) ext = match[1].toLowerCase();
      }
      if (!ext) {
        throw new HttpError(415, '不支持的音频格式（支持 mp3 / wav / ogg / m4a / webm / flac）');
      }
      const buffer = await readBinaryBody(req, AUDIO_MAX);
      if (!buffer.length) throw new HttpError(400, '音频内容为空');
      await fs.mkdir(AUDIO_DIR, { recursive: true });
      const file = `${newId('a_')}.${ext}`;
      await fs.writeFile(path.join(AUDIO_DIR, file), buffer);
      sendJson(res, 200, {
        ok: true,
        url: `/api/audio/${file}`,
        size: buffer.length,
        type: AUDIO_MIME[ext],
      });
      return;
    }

    const audioMatch = pathname.match(/^\/api\/audio\/([^/]+)$/);
    if (audioMatch && (req.method === 'GET' || req.method === 'HEAD')) {
      const file = decodeURIComponent(audioMatch[1]);
      if (!/^[A-Za-z0-9_.-]+$/.test(file)) throw new HttpError(400, '文件名不合法');
      const full = path.join(AUDIO_DIR, file);
      let stat;
      try {
        stat = await fs.stat(full);
      } catch {
        throw new HttpError(404, '音频不存在');
      }
      const ext = (file.split('.').pop() || '').toLowerCase();
      const mime = AUDIO_MIME[ext] || 'application/octet-stream';
      const total = stat.size;
      const range = String(req.headers.range || '');

      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!match) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        let start = match[1] ? Number(match[1]) : 0;
        let end = match[2] ? Number(match[2]) : total - 1;
        if (!match[1] && match[2]) {
          start = Math.max(0, total - Number(match[2]));
          end = total - 1;
        }
        if (start >= total || end >= total || start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Length': end - start + 1,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, max-age=3600',
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        await pipeline(createReadStream(full, { start, end }), res);
        return;
      }

      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      await pipeline(createReadStream(full), res);
      return;
    }

    if (pathname === '/api/tree' && req.method === 'GET') {
      const library = await getLibrary();
      sendJson(res, 200, activeTree(library));
      return;
    }

    // 全库搜索：只扫未归档的剧本；命中行附带站点 / 项目 / 剧本上下文

/* ---------------- 搜索索引：中文 2-gram + 英文词，懒同步 ---------------- */
const searchDocs = new Map();
const searchPostings = new Map();
const searchByScript = new Map();
const searchByProject = new Map();
const indexedScriptStamps = new Map();
const indexedProjectSigs = new Map();
let indexedLoreStamp = '';
let searchBuildMs = 0;
let searchBuiltAt = 0;

function tokenizeSearch(text) {
  const raw = String(text || '').toLowerCase();
  const tokens = new Set();
  for (const word of raw.match(/[a-z0-9_]+/g) || []) tokens.add(word);
  for (const run of raw.match(/[\u3400-\u9fff]+/g) || []) {
    if (run.length === 1) tokens.add(run);
    for (let index = 0; index < run.length - 1; index += 1) {
      tokens.add(run.slice(index, index + 2));
    }
  }
  return tokens;
}

function removeSearchDoc(docId) {
  const doc = searchDocs.get(docId);
  if (!doc) return;
  for (const token of doc.tokens) {
    const set = searchPostings.get(token);
    if (!set) continue;
    set.delete(docId);
    if (!set.size) searchPostings.delete(token);
  }
  searchDocs.delete(docId);
  if (doc.scriptId) {
    const set = searchByScript.get(doc.scriptId);
    if (set) {
      set.delete(docId);
      if (!set.size) searchByScript.delete(doc.scriptId);
    }
  }
  if (doc.kind === 'character' && doc.projectId) {
    const set = searchByProject.get(doc.projectId);
    if (set) {
      set.delete(docId);
      if (!set.size) searchByProject.delete(doc.projectId);
    }
  }
}

function addSearchDoc(doc) {
  doc.tokens = tokenizeSearch(doc.haystack);
  if (!doc.tokens.size) return;
  searchDocs.set(doc.id, doc);
  for (const token of doc.tokens) {
    let set = searchPostings.get(token);
    if (!set) {
      set = new Set();
      searchPostings.set(token, set);
    }
    set.add(doc.id);
  }
  if (doc.scriptId) {
    let set = searchByScript.get(doc.scriptId);
    if (!set) {
      set = new Set();
      searchByScript.set(doc.scriptId, set);
    }
    set.add(doc.id);
  }
  if (doc.kind === 'character' && doc.projectId) {
    let set = searchByProject.get(doc.projectId);
    if (!set) {
      set = new Set();
      searchByProject.set(doc.projectId, set);
    }
    set.add(doc.id);
  }
}

function clearScriptDocs(scriptId) {
  for (const docId of [...(searchByScript.get(scriptId) || [])]) removeSearchDoc(docId);
}

function clearProjectCharDocs(projectId) {
  for (const docId of [...(searchByProject.get(projectId) || [])]) removeSearchDoc(docId);
}

async function indexScriptDocs(scriptId) {
  clearScriptDocs(scriptId);
  const library = await getLibrary();
  const ref = findScript(library, scriptId);
  if (!ref) return;
  let script;
  try {
    script = await readScriptFile(scriptId);
  } catch {
    return;
  }
  (script.scenes || []).forEach((scene, sceneIndex) => {
    (scene.beats || []).forEach((beat, beatIndex) => {
      (beat.lines || []).forEach((line, lineIndex) => {
        const haystack = [
          line.speaker,
          line.display,
          line.cue,
          line.text,
          scene.title,
          scene.location,
          beat.title,
          script.meta?.title,
        ]
          .filter(Boolean)
          .join(' ');
        if (!haystack.trim()) return;
        addSearchDoc({
          id: `line:${scriptId}:${line.id}`,
          kind: 'line',
          scriptId,
          projectId: ref.project.id,
          siteId: ref.site.id,
          sceneId: scene.id,
          beatId: beat.id,
          lineId: line.id,
          sceneIndex,
          beatIndex,
          lineIndex,
          sceneTitle: scene.title || '',
          beatTitle: beat.title || '',
          lineType: line.type,
          speaker: line.speaker || '',
          display: line.display || '',
          cue: line.cue || '',
          text: line.text || '',
          haystack,
        });
      });
    });
  });
}

function indexProjectCharacters(project) {
  clearProjectCharDocs(project.id);
  for (const character of project.characters || []) {
    const identities = (character.identities || [])
      .map((identity) => `${identity.name || ''}${identity.role ? ` ${identity.role}` : ''}`)
      .join(' ');
    const haystack = [character.name, character.desc, identities].filter(Boolean).join(' ');
    if (!haystack.trim()) continue;
    addSearchDoc({
      id: `char:${project.id}:${character.id}`,
      kind: 'character',
      projectId: project.id,
      siteId: '',
      characterId: character.id,
      name: character.name,
      color: character.color,
      role: (character.identities || [])[0]?.role || '',
      desc: character.desc || '',
      haystack,
    });
  }
}

function indexLore(lore) {
  for (const doc of [...searchDocs.values()]) {
    if (doc.kind === 'lore') removeSearchDoc(doc.id);
  }
  for (const entry of lore.entries || []) {
    const haystack = [entry.title, entry.body].filter(Boolean).join(' ');
    if (!haystack.trim()) continue;
    addSearchDoc({
      id: `lore:${entry.id}`,
      kind: 'lore',
      entryId: entry.id,
      title: entry.title,
      haystack,
      plain: plainWiki(haystack),
    });
  }
}

/** 懒同步：只重建 updatedAt 变化的剧本 / 角色签名变化的项目 / 变化的设定集 */
async function syncSearchIndex(auto = true) {
  const started = Date.now();
  const library = await getLibrary();
  const tree = activeTree(library);
  const seenScripts = new Set();
  const seenProjects = new Set();

  for (const site of tree.sites) {
    for (const project of site.projects) {
      seenProjects.add(project.id);
      const sig = `${project.updatedAt}|${(project.characters || [])
        .map((character) => `${character.id}:${character.name}`)
        .join(',')}`;
      if (indexedProjectSigs.get(project.id) !== sig) {
        indexProjectCharacters(project);
        indexedProjectSigs.set(project.id, sig);
      }
      for (const entry of project.scripts || []) {
        seenScripts.add(entry.id);
        if (indexedScriptStamps.get(entry.id) !== entry.updatedAt) {
          await indexScriptDocs(entry.id);
          indexedScriptStamps.set(entry.id, entry.updatedAt);
        }
      }
    }
  }

  for (const scriptId of [...indexedScriptStamps.keys()]) {
    if (seenScripts.has(scriptId)) continue;
    clearScriptDocs(scriptId);
    indexedScriptStamps.delete(scriptId);
  }
  for (const projectId of [...indexedProjectSigs.keys()]) {
    if (seenProjects.has(projectId)) continue;
    clearProjectCharDocs(projectId);
    indexedProjectSigs.delete(projectId);
  }

  const lore = await getLore();
  if (lore.updatedAt !== indexedLoreStamp) {
    indexLore(lore);
    indexedLoreStamp = lore.updatedAt || '';
  }

  searchBuildMs = Date.now() - started;
  searchBuiltAt = Date.now();
  return auto;
}

function plainWiki(text) {
  return String(text || '')
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/^=+\s*(.*?)\s*=+$/gm, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function snippetAround(text, needle, max = 80) {
  const plain = String(text || '');
  const index = plain.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return plain.slice(0, max);
  const start = Math.max(0, index - 24);
  const end = Math.min(plain.length, start + max);
  return `${start > 0 ? '…' : ''}${plain.slice(start, end)}${end < plain.length ? '…' : ''}`;
}

/** 查询：多词 AND；单字走前缀扫描 */
function querySearchIndex(query, limit) {
  const tokens = tokenizeSearch(query);
  if (!tokens.size) return [];

  let idSet = null;
  const only = tokens.size === 1 ? [...tokens][0] : '';
  if (only && only.length === 1) {
    idSet = new Set();
    for (const [token, set] of searchPostings) {
      if (!token.startsWith(only)) continue;
      for (const id of set) idSet.add(id);
    }
  } else {
    for (const token of tokens) {
      const set = searchPostings.get(token);
      if (!set) return [];
      idSet = idSet ? new Set([...idSet].filter((id) => set.has(id))) : new Set(set);
      if (!idSet.size) return [];
    }
  }

  const needle = query.toLowerCase();
  const scored = [];
  for (const id of idSet || []) {
    const doc = searchDocs.get(id);
    if (!doc) continue;
    const score = tokens.size * 10 + (doc.haystack.includes(needle) ? 5 : 0);
    scored.push({ doc, score });
  }
  const priority = { line: 0, character: 1, lore: 2 };
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      (priority[a.doc.kind] ?? 3) - (priority[b.doc.kind] ?? 3) ||
      a.doc.haystack.length - b.doc.haystack.length,
  );
  return scored.slice(0, limit);
}

    if (pathname === '/api/search' && req.method === 'GET') {
      const url = new URL(req.url || '/', 'http://localhost');
      const q = (url.searchParams.get('q') || '').trim();
      const limit = Math.min(200, Number(url.searchParams.get('limit')) || 80);
      if (!q) {
        sendJson(res, 200, {
          hits: [],
          characters: [],
          lore: [],
          total: 0,
          scanned: 0,
          truncated: false,
          took: 0,
        });
        return;
      }
      const startedAt = Date.now();
      await syncSearchIndex();
      const scored = querySearchIndex(q, limit * 2);
      const library = await getLibrary();
      const hits = [];
      const characters = [];
      const lore = [];
      let total = 0;

      for (const { doc } of scored) {
        if (doc.kind === 'line') {
          const ref = findScript(library, doc.scriptId);
          if (!ref || isRefArchived(ref)) continue;
          total += 1;
          if (hits.length >= limit) continue;
          hits.push({
            script: { id: doc.scriptId, title: ref.script?.meta?.title || ref.entry?.title || '' },
            site: { id: ref.site.id, name: ref.site.name },
            project: { id: ref.project.id, name: ref.project.name },
            scene: {
              id: doc.sceneId,
              title: doc.sceneTitle,
              index: doc.sceneIndex,
            },
            beat: { id: doc.beatId, title: doc.beatTitle, index: doc.beatIndex },
            line: {
              id: doc.lineId,
              type: doc.lineType,
              speaker: doc.speaker,
              display: doc.display,
              cue: doc.cue,
              text: doc.text,
            },
            color:
              (ref.project.characters || []).find((item) => item.name === doc.speaker)?.color || '',
          });
          continue;
        }

        if (doc.kind === 'character') {
          const ref = findProject(library, doc.projectId);
          if (!ref || isRefArchived(ref)) continue;
          const character = (ref.project.characters || []).find(
            (item) => item.id === doc.characterId,
          );
          if (!character) continue;
          total += 1;
          if (characters.length >= limit) continue;
          characters.push({
            project: { id: ref.project.id, name: ref.project.name },
            site: { id: ref.site.id, name: ref.site.name },
            character: {
              id: character.id,
              name: character.name,
              color: character.color,
              role: (character.identities || [])[0]?.role || '',
              desc: character.desc || '',
            },
            snippet: snippetAround(character.desc || character.name, q, 90),
          });
          continue;
        }

        if (doc.kind === 'lore') {
          total += 1;
          if (lore.length >= limit) continue;
          lore.push({
            id: doc.entryId,
            title: doc.title,
            snippet: snippetAround(doc.plain || doc.haystack, q, 90),
          });
        }
      }

      sendJson(res, 200, {
        hits,
        characters,
        lore,
        total,
        scanned: searchDocs.size,
        truncated: total > hits.length + characters.length + lore.length,
        took: Date.now() - startedAt,
      });
      return;
    }

    if (pathname === '/api/search/stats' && req.method === 'GET') {
      await syncSearchIndex();
      sendJson(res, 200, {
        documents: searchDocs.size,
        tokens: searchPostings.size,
        builtAt: searchBuiltAt,
        buildMs: searchBuildMs,
      });
      return;
    }

    if (pathname === '/api/search/reindex' && req.method === 'POST') {
      const startedAt = Date.now();
      for (const docId of [...searchDocs.keys()]) removeSearchDoc(docId);
      indexedScriptStamps.clear();
      indexedProjectSigs.clear();
      indexedLoreStamp = '';
      await syncSearchIndex(false);
      sendJson(res, 200, {
        ok: true,
        documents: searchDocs.size,
        ms: Date.now() - startedAt,
      });
      return;
    }

    // 从全库备份还原：整库覆盖，先写一份 pre-restore 快照
    if (pathname === '/api/restore' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body?.confirm !== 'RESTORE') {
        throw new HttpError(400, '缺少确认标记：请传 confirm: "RESTORE"');
      }
      const backup = body.backup;
      if (
        !backup ||
        backup.format !== 'scenario-backup' ||
        !backup.library ||
        !Array.isArray(backup.library.sites)
      ) {
        throw new HttpError(400, '这不是有效的全库备份文件');
      }
      if (Number(backup.version) > 2) {
        throw new HttpError(400, '备份来自更新的版本，请先升级本服务');
      }

      const stamp = nowIso().replace(/[:.]/g, '-');
      const snapshotDir = path.join(DATA_DIR, `pre-restore-${stamp}`);
      try {
        await fs.mkdir(snapshotDir, { recursive: true });
        await fs.copyFile(LIBRARY_FILE, path.join(snapshotDir, 'library.json')).catch(() => {});
        await fs.copyFile(LORE_FILE, path.join(snapshotDir, 'lore.json')).catch(() => {});
        await fs.cp(SCRIPTS_DIR, path.join(snapshotDir, 'scripts'), { recursive: true }).catch(() => {});
      } catch (error) {
        console.error('[scenario] 还原前快照失败', error);
      }

      await atomicWrite(LIBRARY_FILE, backup.library);
      const keep = new Set();
      for (const [id, script] of Object.entries(backup.scripts || {})) {
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) continue;
        keep.add(id);
        await atomicWrite(scriptFile(id), script);
      }
      let removed = 0;
      try {
        for (const file of await fs.readdir(SCRIPTS_DIR)) {
          if (!file.endsWith('.json')) continue;
          const id = file.slice(0, -5);
          if (keep.has(id)) continue;
          await fs.unlink(path.join(SCRIPTS_DIR, file)).catch(() => {});
          removed += 1;
        }
      } catch {
        /* 目录不存在时跳过 */
      }

      if (backup.lore && Array.isArray(backup.lore.entries)) {
        await atomicWrite(LORE_FILE, backup.lore);
        loreCache = backup.lore;
      }

      libraryCache = backup.library;
      charStatsCache.clear();
      for (const docId of [...searchDocs.keys()]) removeSearchDoc(docId);
      indexedScriptStamps.clear();
      indexedProjectSigs.clear();
      indexedLoreStamp = '';
      await syncSearchIndex(false);

      sendJson(res, 200, {
        ok: true,
        sites: backup.library.sites.length,
        scripts: keep.size,
        removed,
        lore: Boolean(backup.lore),
        snapshot: path.basename(snapshotDir),
      });
      return;
    }

    // 全库备份：library + 所有剧本正文（含已归档），用于迁移或清库前存档
    if (pathname === '/api/backup.json' && req.method === 'GET') {
      const library = await getLibrary();
      const scripts = {};
      for (const site of library.sites || []) {
        for (const project of site.projects || []) {
          for (const entry of project.scripts || []) {
            try {
              scripts[entry.id] = await readScriptFile(entry.id);
            } catch {
              /* 文件缺失时跳过，备份仍可用 */
            }
          }
        }
      }
      let lore = null;
      try {
        lore = await getLore();
      } catch {
        lore = null;
      }
      const payload = {
        format: 'scenario-backup',
        version: 2,
        exportedAt: nowIso(),
        library,
        scripts,
        lore,
      };
      const stamp = payload.exportedAt.slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
      const body = JSON.stringify(payload, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="scenario-backup-${stamp}.json"`,
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }

    if (pathname === '/api/trash' && req.method === 'GET') {
      const library = await getLibrary();
      const items = buildTrash(library);
      for (const item of items) {
        if (item.kind !== 'script') continue;
        try {
          item.backups = (await fs.readdir(path.join(BACKUP_DIR, item.id))).filter((file) =>
            BACKUP_FILE_RE.test(file),
          ).length;
        } catch {
          item.backups = 0;
        }
      }
      sendJson(res, 200, { items });
      return;
    }

    const archiveMatch = pathname.match(
      /^\/api\/(sites|projects|scripts)\/([^/]+)\/(archive|restore)$/,
    );
    if (archiveMatch && req.method === 'POST') {
      const kind = archiveMatch[1];
      const id = decodeURIComponent(archiveMatch[2]);
      const action = archiveMatch[3];
      const library = await getLibrary();

      let node = null;
      let site = null;
      let project = null;
      if (kind === 'sites') {
        node = findSite(library, id);
        site = node;
      } else if (kind === 'projects') {
        const ref = findProject(library, id);
        if (ref) {
          node = ref.project;
          site = ref.site;
        }
      } else {
        const ref = findScript(library, id);
        if (ref) {
          node = ref.entry;
          site = ref.site;
          project = ref.project;
        }
      }
      if (!node) throw new HttpError(404, '目标不存在');

      if (kind === 'projects') requireUnlocked(id, req);
      if (kind === 'scripts' && project) requireUnlocked(project.id, req);
      if (kind === 'sites' && action === 'archive') {
        const locked = (site.projects || []).find((item) => getProjectLock(item.id));
        if (locked) throw new HttpError(423, '站点内有项目正在导出 / 导入，请稍后再试');
      }

      if (action === 'archive') {
        if (!node.archivedAt) node.archivedAt = nowIso();
        if (project) project.updatedAt = nowIso();
        if (site) site.updatedAt = nowIso();
      } else {
        // 子级不能越过仍在归档中的父级单独恢复
        if (kind === 'scripts' && (project?.archivedAt || site?.archivedAt)) {
          throw new HttpError(409, '请先恢复所属项目或站点');
        }
        if (kind === 'projects' && site?.archivedAt) {
          throw new HttpError(409, '请先恢复所属站点');
        }
        if (node.archivedAt) delete node.archivedAt;
        if (project) project.updatedAt = nowIso();
        if (site) site.updatedAt = nowIso();
      }

      await saveLibrary(library);
      sendJson(res, 200, {
        ok: true,
        kind,
        id,
        archivedAt: node.archivedAt || null,
      });
      return;
    }

    // 永久删除站点 / 项目：必须先归档，级联删除其下剧本与历史版本
    const purgeMatch = pathname.match(/^\/api\/(sites|projects)\/([^/]+)$/);
    if (purgeMatch && req.method === 'DELETE') {
      const kind = purgeMatch[1];
      const id = decodeURIComponent(purgeMatch[2]);
      const library = await getLibrary();

      let node = null;
      let site = null;
      if (kind === 'sites') {
        node = findSite(library, id);
        site = node;
      } else {
        const ref = findProject(library, id);
        if (ref) {
          node = ref.project;
          site = ref.site;
        }
      }
      if (!node) throw new HttpError(404, '目标不存在');
      if (!node.archivedAt) throw new HttpError(409, '请先把目标移到归档，再永久删除');

      const projects = kind === 'sites' ? node.projects || [] : [node];
      const locked = projects.find((project) => getProjectLock(project.id));
      if (locked) throw new HttpError(423, '有项目正在导出 / 导入，请稍后再试');

      const scriptIds = projects.flatMap((project) =>
        (project.scripts || []).map((script) => script.id),
      );

      if (kind === 'sites') {
        library.sites = library.sites.filter((item) => item.id !== id);
      } else if (site) {
        site.projects = (site.projects || []).filter((item) => item.id !== id);
      }
      if (site) site.updatedAt = nowIso();
      await saveLibrary(library);

      let backups = 0;
      for (const scriptId of scriptIds) {
        try {
          await fs.unlink(scriptFile(scriptId));
        } catch {
          /* 文件可能已被手动删掉 */
        }
        const backupDir = path.join(BACKUP_DIR, scriptId);
        try {
          backups += (await fs.readdir(backupDir)).filter((file) => BACKUP_FILE_RE.test(file)).length;
          await fs.rm(backupDir, { recursive: true, force: true });
        } catch {
          /* 没有历史版本 */
        }
      }

      sendJson(res, 200, {
        ok: true,
        projects: projects.length,
        scripts: scriptIds.length,
        backups,
      });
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
      if (site.archivedAt) throw new HttpError(410, '站点已归档，请先从归档中恢复');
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
      if (site.archivedAt) throw new HttpError(409, '站点已归档，无法新增项目');
      const body = await readJsonBody(req);
      const stamp = nowIso();
      const createdCharacters = normalizeProjectCharacters(body.characters);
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
        characters: createdCharacters,
        relations: normalizeRelations(body.relations, createdCharacters, []),
        scripts: [],
      };
      site.projects.unshift(project);
      site.updatedAt = stamp;
      await saveLibrary(library);
      sendJson(res, 200, { ok: true, project });
      return;
    }

    const projCharsMatch = pathname.match(/^\/api\/projects\/([^/]+)\/characters$/);
    if (projCharsMatch) {
      const projectId = decodeURIComponent(projCharsMatch[1]);
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      if (req.method === 'GET') {
        const characters = ref.project.characters || [];
        if (url.searchParams.get('stats') === '1') {
          const fingerprint = charStatsFingerprint(ref.project);
          const cached = charStatsCache.get(projectId);
          if (cached && cached.fingerprint === fingerprint) {
            sendJson(res, 200, { characters, stats: cached.stats, cached: true });
            return;
          }
          // 统计全项目：每个角色的台词句数与出场场次
          const stats = {};
          for (const character of characters) {
            stats[character.name] = { lines: 0, scenes: 0 };
          }
          for (const entry of ref.project.scripts || []) {
            let script;
            try {
              script = JSON.parse(await fs.readFile(scriptFile(entry.id), 'utf8'));
            } catch {
              continue;
            }
            for (const scene of script.scenes || []) {
              const seen = new Set();
              for (const beat of scene.beats || []) {
                for (const line of beat.lines || []) {
                  if (line.type !== 'dialogue') continue;
                  const bucket = stats[line.speaker];
                  if (!bucket) continue;
                  bucket.lines += 1;
                  seen.add(line.speaker);
                }
              }
              for (const name of scene.cast || []) {
                if (stats[name]) seen.add(name);
              }
              for (const name of seen) stats[name].scenes += 1;
            }
          }
          charStatsCache.set(projectId, { fingerprint, stats });
          if (charStatsCache.size > CHAR_STATS_CACHE_MAX) {
            const oldest = charStatsCache.keys().next().value;
            charStatsCache.delete(oldest);
          }
          sendJson(res, 200, { characters, stats, cached: false });
          return;
        }
        sendJson(res, 200, { characters });
        return;
      }
      if (req.method === 'DELETE') {
        charStatsCache.delete(projectId);
        sendJson(res, 200, { ok: true });
        return;
      }
      if (req.method === 'PUT') {
        if (ref.project.archivedAt || ref.site.archivedAt) {
          throw new HttpError(409, '项目已归档，无法修改角色档案');
        }
        if (getProjectLock(projectId)) {
          throw new HttpError(423, '项目正在导出 / 导入，请稍后再试');
        }
        const body = await readJsonBody(req);
        if (!Array.isArray(body.characters)) {
          throw new HttpError(400, '缺少 characters 数组');
        }
        const characters = body.characters.map(normalizeCharacter);
        const renamedScripts = await saveProjectCharacters(ref, characters);
        if (Array.isArray(ref.project.relations) && ref.project.relations.length) {
          const known = new Set(characters.map((character) => character.id));
          ref.project.relations = ref.project.relations.filter(
            (relation) => known.has(relation.from) && known.has(relation.to),
          );
        }
        const stamp = nowIso();
        ref.project.updatedAt = stamp;
        ref.site.updatedAt = stamp;
        await saveLibrary(library);
        sendJson(res, 200, { ok: true, characters, renamedScripts });
        return;
      }
      throw new HttpError(405, '不支持的方法');
    }

    const relationsMatch = pathname.match(
      /^\/api\/projects\/([^/]+)\/relations(\/cooccurrence)?$/,
    );
    if (relationsMatch) {
      const projectId = decodeURIComponent(relationsMatch[1]);
      const wantCooccurrence = Boolean(relationsMatch[2]);
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      if (ref.project.archivedAt || ref.site.archivedAt) throw new HttpError(409, '项目已归档');

      if (wantCooccurrence && req.method === 'GET') {
        if (getProjectLock(projectId)) throw new HttpError(423, '项目正在导出 / 导入，请稍后再试');
        const byName = new Map(
          (ref.project.characters || []).map((character) => [character.name, character]),
        );
        const pairMap = new Map();
        let scanned = 0;
        for (const entry of ref.project.scripts || []) {
          let script;
          try {
            script = JSON.parse(await fs.readFile(scriptFile(entry.id), 'utf8'));
          } catch {
            continue;
          }
          scanned += 1;
          for (const scene of script.scenes || []) {
            const names = new Set(scene.cast || []);
            for (const beat of scene.beats || []) {
              for (const line of beat.lines || []) {
                if (line.type === 'dialogue' && line.speaker) names.add(line.speaker);
              }
            }
            const present = [...names].filter((name) => byName.has(name));
            for (let i = 0; i < present.length; i += 1) {
              for (let j = i + 1; j < present.length; j += 1) {
                const [a, b] = [present[i], present[j]].sort();
                const key = `${a}\u0000${b}`;
                let bucket = pairMap.get(key);
                if (!bucket) {
                  bucket = { names: [a, b], count: 0, scenes: [] };
                  pairMap.set(key, bucket);
                }
                bucket.count += 1;
                if (bucket.scenes.length < 20) {
                  bucket.scenes.push({
                    scriptId: entry.id,
                    scriptTitle: entry.title,
                    sceneId: scene.id,
                    sceneTitle: scene.title || '',
                  });
                }
              }
            }
          }
        }
        const pairs = [...pairMap.values()].map((bucket) => ({
          a: byName.get(bucket.names[0]).id,
          b: byName.get(bucket.names[1]).id,
          nameA: bucket.names[0],
          nameB: bucket.names[1],
          count: bucket.count,
          scenes: bucket.scenes,
        }));
        pairs.sort((left, right) => right.count - left.count);
        sendJson(res, 200, { pairs, scanned });
        return;
      }

      if (req.method === 'GET') {
        sendJson(res, 200, { relations: ref.project.relations || [] });
        return;
      }

      if (req.method === 'PUT') {
        if (getProjectLock(projectId)) throw new HttpError(423, '项目正在导出 / 导入，请稍后再试');
        const body = await readJsonBody(req);
        if (!Array.isArray(body.relations)) {
          throw new HttpError(400, '缺少 relations 数组');
        }
        ref.project.relations = normalizeRelations(
          body.relations,
          ref.project.characters || [],
          ref.project.relations || [],
        );
        const stamp = nowIso();
        ref.project.updatedAt = stamp;
        ref.site.updatedAt = stamp;
        await saveLibrary(library);
        sendJson(res, 200, { ok: true, relations: ref.project.relations });
        return;
      }

      throw new HttpError(405, '不支持的方法');
    }

    const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (projectMatch) {
      const projectId = decodeURIComponent(projectMatch[1]);
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      if (ref.project.archivedAt || ref.site.archivedAt) {
        throw new HttpError(410, '项目已归档，请先从归档中恢复');
      }
      if (req.method === 'GET') {
        sendJson(res, 200, ref.project);
        return;
      }
      if (req.method === 'PUT') {
        requireUnlocked(projectId, req);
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

    const projectLockMatch = pathname.match(/^\/api\/projects\/([^/]+)\/lock$/);
    if (projectLockMatch && req.method === 'POST') {
      const projectId = decodeURIComponent(projectLockMatch[1]);
      const library = await getLibrary();
      if (!findProject(library, projectId)) throw new HttpError(404, '项目不存在');
      const existing = getProjectLock(projectId);
      if (existing) {
        throw new HttpError(
          409,
          `项目正在${lockKindLabel(existing.kind)}，请稍后再试`,
        );
      }
      const body = await readJsonBody(req);
      const kind = body.kind === 'import' ? 'import' : 'export';
      const token = randomBytes(9).toString('hex');
      const expiresAt = Date.now() + PROJECT_LOCK_TTL;
      projectLocks.set(projectId, { token, kind, startedAt: Date.now(), expiresAt });
      sendJson(res, 200, {
        ok: true,
        token,
        kind,
        expiresAt: new Date(expiresAt).toISOString(),
      });
      return;
    }

    const projectUnlockMatch = pathname.match(/^\/api\/projects\/([^/]+)\/unlock$/);
    if (projectUnlockMatch && req.method === 'POST') {
      const projectId = decodeURIComponent(projectUnlockMatch[1]);
      const body = await readJsonBody(req);
      const lock = getProjectLock(projectId);
      if (lock && String(body.token || '') === lock.token) {
        projectLocks.delete(projectId);
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    // 导入项目时逐个写入剧本；项目需先被同一次操作锁定，token 用于放行
    const scriptImportMatch = pathname.match(/^\/api\/projects\/([^/]+)\/scripts\/import$/);
    if (scriptImportMatch && req.method === 'POST') {
      const projectId = decodeURIComponent(scriptImportMatch[1]);
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      if (ref.project.archivedAt || ref.site.archivedAt) {
        throw new HttpError(409, '项目已归档，无法导入');
      }
      requireUnlocked(projectId, req);

      const body = await readJsonBody(req);
      const payload = body.script;
      if (!payload || !Array.isArray(payload.scenes)) {
        throw new HttpError(400, '剧本内容不合法');
      }
      const source = migrateScript(payload);
      if (Array.isArray(source.characters) && source.characters.length) {
        ref.project.characters = mergeCharacterLists(
          ref.project.characters || [],
          source.characters.map(normalizeCharacter),
          (prefix) => newId(prefix),
        ).characters;
      }
      const script = cloneScript(source, asText(source.meta?.title, 80) || undefined);
      const scriptId = newId('scr_');
      await atomicWrite(scriptFile(scriptId), script);
      const entry = scriptEntry(scriptId, script);
      ref.project.scripts.push(entry);
      ref.project.updatedAt = script.meta.updatedAt;
      ref.site.updatedAt = script.meta.updatedAt;
      await saveLibrary(library);
      sendJson(res, 200, { ok: true, entry });
      return;
    }

    // 项目内剧本排序
    const reorderMatch = pathname.match(/^\/api\/projects\/([^/]+)\/scripts\/reorder$/);
    if (reorderMatch && req.method === 'POST') {
      const projectId = decodeURIComponent(reorderMatch[1]);
      const body = await readJsonBody(req);
      const scriptId = String(body.scriptId || '');
      const dir = body.dir === 1 ? 1 : -1;
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      if (ref.project.archivedAt || ref.site.archivedAt) throw new HttpError(409, '项目已归档');
      const list = ref.project.scripts || [];
      const index = list.findIndex((item) => item.id === scriptId);
      if (index < 0) throw new HttpError(404, '剧本不存在');
      const target = index + dir;
      if (target < 0 || target >= list.length) {
        sendJson(res, 200, { ok: true, moved: false });
        return;
      }
      [list[index], list[target]] = [list[target], list[index]];
      ref.project.updatedAt = nowIso();
      await saveLibrary(library);
      sendJson(res, 200, { ok: true, moved: true });
      return;
    }

    const scriptCreateMatch = pathname.match(/^\/api\/projects\/([^/]+)\/scripts$/);
    if (scriptCreateMatch && req.method === 'POST') {
      const projectId = decodeURIComponent(scriptCreateMatch[1]);
      const library = await getLibrary();
      const ref = findProject(library, projectId);
      if (!ref) throw new HttpError(404, '项目不存在');
      if (ref.project.archivedAt || ref.site.archivedAt) {
        throw new HttpError(409, '项目已归档，无法新增剧本');
      }
      requireUnlocked(projectId, req);
      const body = await readJsonBody(req);
      const script = buildBlankScript(body);
      const provided = Array.isArray(script.characters) ? script.characters : [];
      if (provided.length) {
        ref.project.characters = mergeCharacterLists(
          ref.project.characters || [],
          provided,
          (prefix) => newId(prefix),
        ).characters;
      }
      delete script.characters;
      const scriptId = newId('scr_');
      script.meta.updatedAt = nowIso();
      await atomicWrite(scriptFile(scriptId), script);
      const entry = scriptEntry(scriptId, script);
      ref.project.scripts.unshift(entry);
      ref.project.updatedAt = script.meta.updatedAt;
      ref.site.updatedAt = script.meta.updatedAt;
      await saveLibrary(library);
      sendJson(res, 200, {
        ok: true,
        script: { ...script, characters: ref.project.characters || [] },
        entry,
      });
      return;
    }

    const scriptExportMatch = pathname.match(/^\/api\/scripts\/([^/]+)\/export\.md$/);
    if (scriptExportMatch && req.method === 'GET') {
      const scriptId = decodeURIComponent(scriptExportMatch[1]);
      const library = await getLibrary();
      const ref = findScript(library, scriptId);
      if (!ref) throw new HttpError(404, '剧本不存在');
      if (isRefArchived(ref)) throw new HttpError(410, '剧本已归档，请先从归档中恢复');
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

    const backupListMatch = pathname.match(/^\/api\/scripts\/([^/]+)\/backups$/);
    if (backupListMatch && req.method === 'GET') {
      const scriptId = decodeURIComponent(backupListMatch[1]);
      const library = await getLibrary();
      const ref = findScript(library, scriptId);
      if (!ref) throw new HttpError(404, '剧本不存在');
      if (isRefArchived(ref)) throw new HttpError(410, '剧本已归档，请先从归档中恢复');
      sendJson(res, 200, { items: await listBackups(scriptId) });
      return;
    }

    const backupRestoreMatch = pathname.match(
      /^\/api\/scripts\/([^/]+)\/backups\/([^/]+)\/restore$/,
    );
    if (backupRestoreMatch && req.method === 'POST') {
      const scriptId = decodeURIComponent(backupRestoreMatch[1]);
      const file = decodeURIComponent(backupRestoreMatch[2]);
      const library = await getLibrary();
      const ref = findScript(library, scriptId);
      if (!ref) throw new HttpError(404, '剧本不存在');
      if (isRefArchived(ref)) throw new HttpError(410, '剧本已归档，请先从归档中恢复');

      requireUnlocked(ref.project.id, req);
      const full = backupFilePath(scriptId, file);
      let parsed;
      try {
        parsed = JSON.parse(await fs.readFile(full, 'utf8'));
      } catch {
        throw new HttpError(400, '备份文件缺失或已损坏');
      }
      const script = normalizeScript(migrateScript(parsed));
      await backupScript(scriptId);
      await atomicWrite(scriptFile(scriptId), script);
      const entry = scriptEntry(scriptId, script, ref.entry);
      ref.project.scripts = ref.project.scripts.map((item) =>
        item.id === scriptId ? entry : item,
      );
      ref.project.updatedAt = script.meta.updatedAt;
      ref.site.updatedAt = script.meta.updatedAt;
      await saveLibrary(library);
      sendJson(res, 200, { ok: true, script, entry, restoredFrom: file });
      return;
    }

    const backupFileMatch = pathname.match(
      /^\/api\/scripts\/([^/]+)\/backups\/([^/]+)$/,
    );
    if (backupFileMatch && req.method === 'GET') {
      const scriptId = decodeURIComponent(backupFileMatch[1]);
      const file = decodeURIComponent(backupFileMatch[2]);
      const library = await getLibrary();
      const ref = findScript(library, scriptId);
      if (!ref) throw new HttpError(404, '剧本不存在');
      if (isRefArchived(ref)) throw new HttpError(410, '剧本已归档，请先从归档中恢复');

      const full = backupFilePath(scriptId, file);
      let parsed;
      try {
        parsed = JSON.parse(await fs.readFile(full, 'utf8'));
      } catch {
        throw new HttpError(400, '备份文件缺失或已损坏');
      }
      const stat = await fs.stat(full);
      sendJson(res, 200, {
        file,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
        script: migrateScript(parsed),
      });
      return;
    }

    const scriptMoveMatch = pathname.match(/^\/api\/scripts\/([^/]+)\/move$/);
    if (scriptMoveMatch && req.method === 'POST') {
      const scriptId = decodeURIComponent(scriptMoveMatch[1]);
      const library = await getLibrary();
      const ref = findScript(library, scriptId);
      if (!ref) throw new HttpError(404, '剧本不存在');
      if (isRefArchived(ref)) throw new HttpError(410, '剧本已归档，请先从归档中恢复');

      const body = await readJsonBody(req);
      const projectId = asText(body.projectId, 64).trim();
      const target = findProject(library, projectId);
      if (!target) throw new HttpError(404, '目标项目不存在');
      if (target.project.archivedAt || target.site.archivedAt) {
        throw new HttpError(409, '目标项目已归档，无法移入');
      }
      if (target.project.id === ref.project.id) {
        throw new HttpError(400, '剧本已经在这个项目里');
      }

      requireUnlocked(ref.project.id, req);
      requireUnlocked(target.project.id, req);

      let movedScript = null;
      try {
        movedScript = await readScriptFile(scriptId);
      } catch {
        movedScript = null;
      }
      if (movedScript) absorbReferencedCharacters(ref.project, target.project, movedScript);

      ref.project.scripts = (ref.project.scripts || []).filter((item) => item.id !== scriptId);
      target.project.scripts.unshift(ref.entry);
      const stamp = nowIso();
      ref.project.updatedAt = stamp;
      ref.site.updatedAt = stamp;
      target.project.updatedAt = stamp;
      target.site.updatedAt = stamp;
      await saveLibrary(library);
      sendJson(res, 200, {
        ok: true,
        entry: ref.entry,
        project: { id: target.project.id, name: target.project.name },
        site: { id: target.site.id, name: target.site.name },
      });
      return;
    }

    const scriptCopyMatch = pathname.match(/^\/api\/scripts\/([^/]+)\/copy$/);
    if (scriptCopyMatch && req.method === 'POST') {
      const sourceId = decodeURIComponent(scriptCopyMatch[1]);
      const library = await getLibrary();
      const ref = findScript(library, sourceId);
      if (!ref) throw new HttpError(404, '剧本不存在');
      if (isRefArchived(ref)) throw new HttpError(410, '剧本已归档，请先从归档中恢复');

      const body = await readJsonBody(req);
      const projectId = asText(body.projectId, 64).trim() || ref.project.id;
      const target = findProject(library, projectId);
      if (!target) throw new HttpError(404, '目标项目不存在');
      if (target.project.archivedAt || target.site.archivedAt) {
        throw new HttpError(409, '目标项目已归档，无法复制到此处');
      }
      requireUnlocked(target.project.id, req);

      const source = await readScriptFile(sourceId);
      absorbReferencedCharacters(ref.project, target.project, source);
      const script = cloneScript(source, asText(body.title, 80).trim());
      const scriptId = newId('scr_');
      await atomicWrite(scriptFile(scriptId), script);
      const entry = scriptEntry(scriptId, script);
      target.project.scripts.unshift(entry);
      target.project.updatedAt = script.meta.updatedAt;
      target.site.updatedAt = script.meta.updatedAt;
      await saveLibrary(library);
      sendJson(res, 200, {
        ok: true,
        script: { ...script, characters: target.project.characters || [] },
        entry,
      });
      return;
    }

    const scriptMatch = pathname.match(/^\/api\/scripts\/([^/]+)$/);
    if (scriptMatch) {
      const scriptId = decodeURIComponent(scriptMatch[1]);
      const library = await getLibrary();
      const ref = findScript(library, scriptId);
      if (!ref) throw new HttpError(404, '剧本不存在');

      // 永久删除：只允许删已归档的剧本，文件与历史版本一起清掉
      if (req.method === 'DELETE') {
        requireUnlocked(ref.project.id, req);
        if (!ref.entry.archivedAt) {
          throw new HttpError(409, '请先把剧本移到归档，再永久删除');
        }
        let backups = 0;
        const backupDir = path.join(BACKUP_DIR, scriptId);
        try {
          backups = (await fs.readdir(backupDir)).filter((file) => BACKUP_FILE_RE.test(file)).length;
        } catch {
          backups = 0;
        }
        ref.project.scripts = (ref.project.scripts || []).filter((item) => item.id !== scriptId);
        ref.project.updatedAt = nowIso();
        ref.site.updatedAt = ref.project.updatedAt;
        await fs.rm(scriptFile(scriptId), { force: true });
        await fs.rm(backupDir, { recursive: true, force: true });
        await saveLibrary(library);
        sendJson(res, 200, { ok: true, backups });
        return;
      }

      if (isRefArchived(ref)) throw new HttpError(410, '剧本已归档，请先从归档中恢复');
      if (req.method === 'GET') {
        const script = await readScriptFile(scriptId);
        // 角色档案属于项目：读取时注入，前端仍按 script.characters 使用
        script.characters = ref.project.characters || [];
        sendJson(res, 200, script);
        return;
      }
      if (req.method === 'PUT') {
        requireUnlocked(ref.project.id, req);
        const body = await readJsonBody(req);
        const baseUpdatedAt = asText(body.baseUpdatedAt, 64).trim();
        if (body.force !== true && baseUpdatedAt) {
          let current = null;
          try {
            current = JSON.parse(await fs.readFile(scriptFile(scriptId), 'utf8'));
          } catch {
            current = null;
          }
          const currentUpdatedAt = asText(current?.meta?.updatedAt, 64).trim();
          if (currentUpdatedAt && currentUpdatedAt !== baseUpdatedAt) {
            throw new HttpError(409, '剧本已在别处更新，请重新载入后再保存');
          }
        }
        const script = normalizeScript(body);
        script.meta.updatedAt = nowIso();

        let renamedScripts = 0;
        if (Array.isArray(body.characters)) {
          renamedScripts = await saveProjectCharacters(
            ref,
            body.characters.map(normalizeCharacter),
            scriptId,
          );
        }
        // 剧本文件不再保存角色档案
        delete script.characters;

        await backupScript(scriptId);
        await atomicWrite(scriptFile(scriptId), script);
        const entry = scriptEntry(scriptId, script, ref.entry);
        ref.project.scripts = ref.project.scripts.map((item) =>
          item.id === scriptId ? entry : item,
        );
        ref.project.updatedAt = script.meta.updatedAt;
        ref.site.updatedAt = script.meta.updatedAt;
        await saveLibrary(library);
        sendJson(res, 200, {
          ok: true,
          updatedAt: script.meta.updatedAt,
          script: { ...script, characters: ref.project.characters || [] },
          entry,
          renamedScripts,
        });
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
  const active = activeTree(bootstrapLibrary);
  const projectCount = active.sites.reduce(
    (total, site) => total + site.projects.length,
    0,
  );
  const scriptCount = active.sites.reduce(
    (total, site) =>
      total + site.projects.reduce((count, project) => count + project.scripts.length, 0),
    0,
  );
  console.log(`[scenario] http://${HOST}:${PORT}`);
  console.log(`[scenario] 访问密钥：${ACCESS_KEY}`);
  console.log('[scenario] 更换密钥：编辑 data/.access-key 后重启，或设置 SCENARIO_KEY');
  console.log(
    `[scenario] 数据 data/library.json · ${active.sites.length} 站点 / ${projectCount} 项目 / ${scriptCount} 剧本`,
  );
});

process.on('unhandledRejection', (reason) => {
  console.error('[scenario] unhandledRejection', reason);
});
process.on('uncaughtException', (error) => {
  console.error('[scenario] uncaughtException', error);
});

process.on('SIGINT', () => {
  console.log('\n[scenario] 关闭服务');
  server.close(() => process.exit(0));
});
