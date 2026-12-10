#!/usr/bin/env node
/**
 * Scenario Studio MCP Server（stdio，零依赖）
 *
 * 让 AI 读取与更新剧本、场景。通过 HTTP 调用本机的剧本服务，
 * 复用同一套解析器与「按 id 复用」的合并逻辑，所以更新后历史 diff 仍然准确。
 *
 * 配置（环境变量）：
 *   SCENARIO_URL  默认 http://127.0.0.1:5175
 *   SCENARIO_KEY  默认读取仓库 data/.access-key
 */
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHARACTER_COLORS, parseScript, serializeScene, serializeScript } from '../shared/parser.js';
import { mergeSceneText } from '../shared/scene-merge.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CONFIG_FILE = path.join(HERE, 'config.json');
const SERVER_NAME = 'scenario-studio';
const SERVER_VERSION = '0.1.0';
const PROTOCOL_VERSION = '2025-06-18';

/** 读取 mcp/config.json（可选的个人配置，已在 .gitignore 里） */
function readConfig() {
  try {
    const raw = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

const FILE_CONFIG = readConfig();
const BASE_URL = String(
  process.env.SCENARIO_URL || FILE_CONFIG.url || 'http://127.0.0.1:5175',
).replace(/\/+$/, '');

/**
 * 密钥来源优先级：环境变量 > mcp/config.json > 本机 data/.access-key（仅本机地址）
 * 远程地址不会回落到本机密钥，避免拿错钥匙还以为能连上。
 */
function resolveKey() {
  if (process.env.SCENARIO_KEY) {
    return { key: process.env.SCENARIO_KEY.trim(), source: '环境变量 SCENARIO_KEY' };
  }
  const fromFile = typeof FILE_CONFIG.key === 'string' ? FILE_CONFIG.key.trim() : '';
  if (fromFile) return { key: fromFile, source: 'mcp/config.json' };
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(BASE_URL)) {
    try {
      return {
        key: readFileSync(path.join(ROOT, 'data', '.access-key'), 'utf8').trim(),
        source: 'data/.access-key',
      };
    } catch {
      /* 本地首次运行还没有密钥文件 */
    }
  }
  return { key: '', source: '' };
}

const { key: ACCESS_KEY, source: KEY_SOURCE } = resolveKey();

function log(...args) {
  // stdout 只能走 JSON-RPC，日志一律写 stderr
  process.stderr.write(`[scenario-mcp] ${args.join(' ')}\n`);
}

async function api(pathname, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (ACCESS_KEY) headers['x-access-key'] = ACCESS_KEY;
  if (options.body) headers['Content-Type'] = 'application/json';

  let response;
  try {
    // 超时保护：服务卡住时不要把调用无限挂起（也避免调用方反复重试堆积）
    response = await fetch(`${BASE_URL}${pathname}`, {
      ...options,
      headers,
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new Error(`剧本服务 ${BASE_URL} 超过 30 秒没有响应，请检查服务状态`);
    }
    throw new Error(
      `无法连接剧本服务 ${BASE_URL}，请先启动（npm start）。原始错误：${error.message}`,
    );
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        ACCESS_KEY
          ? '访问密钥被拒绝：检查 mcp/config.json 里的 key 是否与目标服务一致'
          : `还没有配置访问密钥：在 ${CONFIG_FILE} 里填 "key"，或设置环境变量 SCENARIO_KEY`,
      );
    }
    if ([502, 503, 504].includes(response.status)) {
      throw new Error(
        `HTTP ${response.status}：网关连不上剧本服务。请确认服务器上的 Node 进程还在运行（宝塔 Node 项目 / pm2 状态），必要时看系统日志是否 OOM`,
      );
    }
    const detail = data && typeof data === 'object' ? data.error : String(data || '');
    throw new Error(`HTTP ${response.status}${detail ? `：${detail}` : ''}`);
  }
  return data;
}

const textResult = (value) => ({
  content: [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    },
  ],
  isError: false,
});

const errorResult = (message) => ({
  content: [{ type: 'text', text: `错误：${message}` }],
  isError: true,
});

function sceneLocator(args) {
  return {
    sceneId: typeof args.sceneId === 'string' ? args.sceneId.trim() : '',
    sceneIndex: Number.isFinite(args.sceneIndex) ? Number(args.sceneIndex) : 0,
    sceneTitle: typeof args.sceneTitle === 'string' ? args.sceneTitle.trim() : '',
  };
}

function findScene(script, locator) {
  if (locator.sceneId) {
    return script.scenes.find((scene) => scene.id === locator.sceneId);
  }
  if (locator.sceneIndex > 0) {
    return script.scenes[locator.sceneIndex - 1];
  }
  if (locator.sceneTitle) {
    const exact = script.scenes.filter((scene) => (scene.title || '').trim() === locator.sceneTitle);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) {
      throw new Error(`有 ${exact.length} 场同名「${locator.sceneTitle}」，请改用 sceneId 或 sceneIndex`);
    }
    return undefined;
  }
  return undefined;
}

function sceneStats(scene) {
  return {
    id: scene.id,
    title: scene.title,
    time: scene.time,
    location: scene.location,
    cast: scene.cast || [],
    beats: (scene.beats || []).length,
    lines: (scene.beats || []).reduce((total, beat) => total + (beat.lines || []).length, 0),
  };
}

/** 场景里出现的新名字补进角色档案，保持与界面保存的行为一致 */
function ensureCharacters(script, scene) {
  const characters = Array.isArray(script.characters) ? script.characters : (script.characters = []);
  for (const rawName of scene.cast || []) {
    const name = String(rawName || '').trim();
    if (!name) continue;
    if (characters.some((character) => character.name === name)) continue;
    characters.push({
      id: `c_${Math.random().toString(36).slice(2, 8)}`,
      name,
      color: CHARACTER_COLORS[characters.length % CHARACTER_COLORS.length],
      desc: '',
      identities: [],
    });
  }
}

async function loadScript(scriptId) {
  if (!scriptId) throw new Error('缺少 scriptId');
  return api(`/api/scripts/${encodeURIComponent(scriptId)}`);
}

async function saveScript(scriptId, script) {
  return api(`/api/scripts/${encodeURIComponent(scriptId)}`, {
    method: 'PUT',
    body: JSON.stringify({ ...script, baseUpdatedAt: script.meta?.updatedAt }),
  });
}

const MAX_SCENE_TEXT = 200_000;
const MAX_SCENE_LINES = 5000;

function parseSingleScene(text, label) {
  if (!text || !String(text).trim()) throw new Error(`${label} 为空`);
  const raw = String(text);
  if (raw.length > MAX_SCENE_TEXT) {
    throw new Error(`${label} 过长（${raw.length} 字符），单场上限 ${MAX_SCENE_TEXT}，请拆分后再写`);
  }
  if (raw.split('\n').length > MAX_SCENE_LINES) {
    throw new Error(`${label} 行数过多（上限 ${MAX_SCENE_LINES} 行），请拆分后再写`);
  }
  const parsed = parseScript(String(text));
  if (parsed.scenes.length === 0) {
    throw new Error('没有解析出场景，请确认文本以「## 场景标题」开头');
  }
  if (parsed.scenes.length > 1) {
    throw new Error(`一次只能处理一场，当前解析出 ${parsed.scenes.length} 场`);
  }
  return parsed;
}

/* ------------------------------- 工具实现 ------------------------------- */

async function listScripts(args = {}) {
  const tree = await api('/api/tree');
  const siteFilter = String(args.site || '').toLowerCase();
  const projectFilter = String(args.project || '').toLowerCase();
  const rows = [];

  for (const site of tree.sites || []) {
    if (siteFilter && !site.name.toLowerCase().includes(siteFilter)) continue;
    for (const project of site.projects || []) {
      if (projectFilter && !project.name.toLowerCase().includes(projectFilter)) continue;
      for (const script of project.scripts || []) {
        if (!args.includeArchived && script.archivedAt) continue;
        rows.push({
          scriptId: script.id,
          title: script.title,
          siteId: site.id,
          projectId: project.id,
          site: site.name,
          project: project.name,
          scenes: script.stats?.scenes ?? 0,
          beats: script.stats?.beats ?? 0,
          lines: script.stats?.lines ?? 0,
          words: script.stats?.words ?? 0,
          updatedAt: script.updatedAt,
          archived: Boolean(script.archivedAt),
        });
      }
    }
  }

  if (rows.length === 0) return textResult('没有找到剧本。');
  return textResult({
    count: rows.length,
    scripts: rows,
  });
}

async function getScript(args = {}) {
  const script = await loadScript(args.scriptId);
  const payload = {
    scriptId: args.scriptId,
    title: script.meta?.title || '',
    subtitle: script.meta?.subtitle || '',
    logline: script.meta?.logline || '',
    author: script.meta?.author || '',
    updatedAt: script.meta?.updatedAt || '',
    scenes: (script.scenes || []).map((scene, index) => ({
      index: index + 1,
      ...sceneStats(scene),
    })),
  };
  if (args.format === 'json') {
    payload.script = script;
  } else {
    payload.text = serializeScript(script);
  }
  return textResult(payload);
}

async function getScene(args = {}) {
  const script = await loadScript(args.scriptId);
  const scene = findScene(script, sceneLocator(args));
  if (!scene) {
    throw new Error('没有找到指定场景，请先调用 get_script 查看 sceneId / sceneIndex');
  }
  const index = script.scenes.findIndex((item) => item.id === scene.id) + 1;
  return textResult({
    scriptId: args.scriptId,
    index,
    ...sceneStats(scene),
    summary: scene.summary || '',
    updatedAt: script.meta?.updatedAt || '',
    text: serializeScene(scene),
  });
}

async function updateScene(args = {}) {
  const script = await loadScript(args.scriptId);
  const scene = findScene(script, sceneLocator(args));
  if (!scene) {
    throw new Error('没有找到指定场景，请先调用 get_script 查看 sceneId / sceneIndex');
  }

  const parsed = parseSingleScene(args.text, 'text');
  const result = mergeSceneText(scene, parsed.scenes[0]);
  const stats = result.stats;
  if (
    stats.added === 0 &&
    stats.removed === 0 &&
    stats.changed === 0 &&
    stats.beatsAdded === 0 &&
    stats.beatsRemoved === 0 &&
    (result.metaChanges || []).length === 0
  ) {
    return textResult({ ok: true, changed: false, message: '文本与现有内容一致，未写入。' });
  }

  const index = script.scenes.findIndex((item) => item.id === scene.id);
  script.scenes[index] = result.scene;
  ensureCharacters(script, result.scene);
  const saved = await saveScript(args.scriptId, script);

  return textResult({
    ok: true,
    changed: true,
    scene: { id: result.scene.id, index: index + 1, title: result.scene.title },
    stats,
    metaChanges: result.metaChanges || [],
    diffPreview: (result.changes || []).slice(0, 20),
    updatedAt: saved.updatedAt,
    note: '已在服务端保存，并自动生成一份历史版本。',
  });
}

async function appendScene(args = {}) {
  const script = await loadScript(args.scriptId);
  const parsed = parseSingleScene(args.text, 'text');
  const scene = parsed.scenes[0];
  script.scenes = [...(script.scenes || []), scene];
  ensureCharacters(script, scene);
  const saved = await saveScript(args.scriptId, script);
  return textResult({
    ok: true,
    scene: { id: scene.id, index: script.scenes.length, title: scene.title },
    scenes: script.scenes.length,
    updatedAt: saved.updatedAt,
  });
}

async function updateScriptMeta(args = {}) {
  const script = await loadScript(args.scriptId);
  const fields = ['title', 'subtitle', 'logline', 'author'];
  const changed = {};
  for (const field of fields) {
    if (typeof args[field] === 'string' && args[field] !== script.meta?.[field]) {
      changed[field] = args[field];
      script.meta[field] = args[field];
    }
  }
  if (Object.keys(changed).length === 0) {
    return textResult({ ok: true, changed: false, message: '没有需要更新的字段。' });
  }
  const saved = await saveScript(args.scriptId, script);
  return textResult({
    ok: true,
    changed,
    meta: saved.script?.meta || script.meta,
    updatedAt: saved.updatedAt,
  });
}


/* ------------------------- 行级 / 角色 / 设定集工具 ------------------------- */

const LINE_TYPES = ['dialogue', 'action', 'narration', 'stage', 'audio', 'gameplay'];

function newLineId() {
  return `l_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function findBeat(script, args) {
  const scene = findScene(script, sceneLocator(args));
  if (!scene) {
    throw new Error('没有找到场景：用 sceneId / sceneIndex / sceneTitle 指定，或先调用 get_script');
  }
  let beat;
  if (args.beatId) {
    beat = (scene.beats || []).find((item) => item.id === args.beatId);
  } else if (Number.isFinite(args.beatIndex) && args.beatIndex > 0) {
    beat = (scene.beats || [])[args.beatIndex - 1];
  }
  if (!beat) {
    throw new Error('没有找到分镜：用 beatId 或 beatIndex（从 1 开始）指定，或先调用 get_scene');
  }
  return { scene, beat };
}

function linePatch(args) {
  const patch = {};
  for (const key of ['speaker', 'display', 'cue', 'text']) {
    if (typeof args[key] === 'string') patch[key] = args[key];
  }
  if (typeof args.type === 'string') {
    if (!LINE_TYPES.includes(args.type)) {
      throw new Error(`不支持的 type「${args.type}」，可选：${LINE_TYPES.join(' / ')}`);
    }
    if (args.type === 'gameplay') {
      throw new Error('玩法行请用 update_scene 的文本格式更新（需要玩法类型与参数）');
    }
    patch.type = args.type;
  }
  return patch;
}

async function getBeat(args = {}) {
  const script = await loadScript(args.scriptId);
  const { scene, beat } = findBeat(script, args);
  return textResult({
    scriptId: args.scriptId,
    scene: { id: scene.id, title: scene.title },
    beat: {
      id: beat.id,
      title: beat.title,
      branchGroup: beat.branchGroup || '',
      condition: Boolean(beat.condition),
      lines: (beat.lines || []).map((line, index) => ({
        index: index + 1,
        id: line.id,
        type: line.type,
        speaker: line.speaker,
        display: line.display,
        cue: line.cue,
        text: line.text,
      })),
    },
  });
}

async function updateLine(args = {}) {
  const script = await loadScript(args.scriptId);
  const { beat } = findBeat(script, args);
  const lines = beat.lines || [];
  const index = args.lineId
    ? lines.findIndex((line) => line.id === args.lineId)
    : Number.isFinite(args.lineIndex) && args.lineIndex > 0
      ? args.lineIndex - 1
      : -1;
  if (index < 0 || !lines[index]) {
    throw new Error('没有找到要改的行：用 lineId 或 lineIndex（从 1 开始）');
  }
  const patch = linePatch(args);
  if (!Object.keys(patch).length) throw new Error('没有需要修改的字段');
  lines[index] = { ...lines[index], ...patch };
  const saved = await saveScript(args.scriptId, script);
  return textResult({ ok: true, line: lines[index], updatedAt: saved.updatedAt });
}

async function insertLine(args = {}) {
  const script = await loadScript(args.scriptId);
  const { beat } = findBeat(script, args);
  const lines = beat.lines || [];
  let index = lines.length;
  if (args.afterLineId) {
    const found = lines.findIndex((line) => line.id === args.afterLineId);
    if (found < 0) throw new Error(`没有找到 afterLineId「${args.afterLineId}」`);
    index = found + 1;
  } else if (Number.isFinite(args.position) && args.position > 0) {
    index = Math.min(args.position - 1, lines.length);
  }
  const line = {
    id: newLineId(),
    type: args.type || 'dialogue',
    speaker: typeof args.speaker === 'string' ? args.speaker : '',
    display: typeof args.display === 'string' ? args.display : '',
    cue: typeof args.cue === 'string' ? args.cue : '',
    text: typeof args.text === 'string' ? args.text : '',
  };
  if (!LINE_TYPES.includes(line.type)) {
    throw new Error(`不支持的 type「${line.type}」，可选：${LINE_TYPES.join(' / ')}`);
  }
  if (line.type === 'gameplay') {
    throw new Error('玩法行请用 update_scene 的文本格式写入');
  }
  lines.splice(index, 0, line);
  const saved = await saveScript(args.scriptId, script);
  return textResult({ ok: true, index: index + 1, line, updatedAt: saved.updatedAt });
}

async function deleteLine(args = {}) {
  const script = await loadScript(args.scriptId);
  const { beat } = findBeat(script, args);
  const lines = beat.lines || [];
  const index = args.lineId
    ? lines.findIndex((line) => line.id === args.lineId)
    : Number.isFinite(args.lineIndex) && args.lineIndex > 0
      ? args.lineIndex - 1
      : -1;
  if (index < 0 || !lines[index]) throw new Error('没有找到要删的行');
  const [removed] = lines.splice(index, 1);
  const saved = await saveScript(args.scriptId, script);
  return textResult({ ok: true, removed, updatedAt: saved.updatedAt });
}

async function renameBeat(args = {}) {
  const script = await loadScript(args.scriptId);
  const { beat } = findBeat(script, args);
  if (typeof args.title !== 'string') throw new Error('缺少 title');
  beat.title = args.title;
  const saved = await saveScript(args.scriptId, script);
  return textResult({ ok: true, beatId: beat.id, title: beat.title, updatedAt: saved.updatedAt });
}

async function moveBeat(args = {}) {
  const script = await loadScript(args.scriptId);
  const { scene, beat } = findBeat(script, args);
  const list = scene.beats || [];
  const index = list.findIndex((item) => item.id === beat.id);
  const target = index + (args.dir === 1 ? 1 : -1);
  if (target < 0 || target >= list.length) {
    return textResult({ ok: true, moved: false, message: '已经在边界上，没有移动。' });
  }
  [list[index], list[target]] = [list[target], list[index]];
  const saved = await saveScript(args.scriptId, script);
  return textResult({ ok: true, moved: true, index: target + 1, updatedAt: saved.updatedAt });
}

async function listCharacters(args = {}) {
  if (!args.projectId) throw new Error('缺少 projectId：先调用 list_scripts 拿到');
  const data = await api(`/api/projects/${encodeURIComponent(args.projectId)}/characters?stats=1`);
  return textResult({
    projectId: args.projectId,
    count: (data.characters || []).length,
    characters: (data.characters || []).map((character) => ({
      id: character.id,
      name: character.name,
      color: character.color,
      desc: character.desc,
      identities: (character.identities || []).map((identity) => ({
        name: identity.name,
        role: identity.role,
        note: identity.note,
      })),
      lines: data.stats?.[character.name]?.lines ?? 0,
      scenes: data.stats?.[character.name]?.scenes ?? 0,
    })),
  });
}

async function updateCharacter(args = {}) {
  if (!args.projectId) throw new Error('缺少 projectId');
  if (!args.characterId && !args.name) throw new Error('需要用 characterId 或 name 指定角色');
  const data = await api(`/api/projects/${encodeURIComponent(args.projectId)}/characters`);
  const characters = data.characters || [];
  const target = characters.find(
    (character) =>
      character.id === args.characterId ||
      (args.name && character.name.trim() === String(args.name).trim()),
  );
  if (!target) throw new Error('没有找到这个角色');
  const next = characters.map((character) =>
    character.id === target.id
      ? {
          ...character,
          ...(typeof args.newName === 'string' && args.newName.trim()
            ? { name: args.newName.trim() }
            : {}),
          ...(typeof args.desc === 'string' ? { desc: args.desc } : {}),
          ...(typeof args.color === 'string' ? { color: args.color } : {}),
        }
      : character,
  );
  const saved = await api(`/api/projects/${encodeURIComponent(args.projectId)}/characters`, {
    method: 'PUT',
    body: JSON.stringify({ characters: next }),
  });
  return textResult({
    ok: true,
    character: saved.characters.find((character) => character.id === target.id) || target,
    renamedScripts: saved.renamedScripts,
    note: saved.renamedScripts
      ? `改名已同步到 ${saved.renamedScripts} 部剧本的出场与说话人`
      : undefined,
  });
}

async function searchLore(args = {}) {
  const q = String(args.q || '').trim();
  if (!q) throw new Error('缺少 q');
  const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
  return textResult({
    query: q,
    count: (data.lore || []).length,
    lore: (data.lore || []).map((item) => ({
      id: item.id,
      title: item.title,
      snippet: item.snippet,
    })),
  });
}

async function updateLore(args = {}) {
  if (!args.id) throw new Error('缺少 id');
  const body = {};
  if (typeof args.title === 'string') body.title = args.title;
  if (typeof args.body === 'string') body.body = args.body;
  if (!Object.keys(body).length) throw new Error('没有需要修改的字段');
  const entry = await api(`/api/lore/${encodeURIComponent(args.id)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return textResult({ ok: true, entry: { id: entry.id, title: entry.title, updatedAt: entry.updatedAt } });
}

/* ------------------------------- 工具清单 ------------------------------- */

const TOOLS = [
  {
    name: 'list_scripts',
    description:
      '列出所有剧本（含 scriptId、所属站点/项目、场次/分镜/行数、更新时间）。更新前先用它找到目标 scriptId。',
    inputSchema: {
      type: 'object',
      properties: {
        site: { type: 'string', description: '按站点名筛选（包含匹配，可选）' },
        project: { type: 'string', description: '按项目名筛选（包含匹配，可选）' },
        includeArchived: { type: 'boolean', description: '是否包含已归档剧本，默认 false' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_script',
    description:
      '读取一部剧本：返回场次列表（sceneId / 标题 / 时间 / 地点 / 出场 / 镜数 / 行数）与完整文本。改场景前先调用它拿到 sceneId。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string', description: '剧本 id，例如 scr_xxx' },
        format: {
          type: 'string',
          enum: ['text', 'json'],
          description: 'text（默认）返回整篇文本；json 额外附带原始脚本 JSON',
        },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_scene',
    description:
      '读取单场：返回该场结构信息 + 可直接编辑的纯文本（导入格式）。用 sceneId 精确指定，也可以用 sceneIndex（从 1 开始）或 sceneTitle。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number', description: '第几场，从 1 开始' },
        sceneTitle: { type: 'string', description: '场景标题，必须唯一' },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_scene',
    description:
      '用纯文本替换某一整场。文本格式与「整场文本编辑」一致：## 标题（时间）、地点：、时间：、备注：、人物：A、B、[玩法] 战斗（后面可跟 玩法胜利条件：… 等字段）、--- [分支] 名称 / --- [条件] 条件、角色（括注）：台词、[音频] 名称 → 地址。只影响这一场，其他场景不变；分镜与行的 id 会尽量复用，历史 diff 显示为修改/新增/删除而不是整场重写。注意：文本里不写某条 [玩法] 行，就等于删掉那条玩法块；人物括号里的身份从这一场开始生效，后面场次会自动继承（不会改角色档案的基础身份）。保存后自动生成历史版本。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number' },
        sceneTitle: { type: 'string' },
        text: { type: 'string', description: '这一场的完整纯文本，必须只包含一个 ## 场景' },
      },
      required: ['scriptId', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'append_scene',
    description:
      '在剧本末尾追加一场（纯文本，格式同 update_scene）。用于新增剧情段落。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        text: { type: 'string', description: '要追加的场景文本，只包含一个 ## 场景' },
      },
      required: ['scriptId', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_beat',
    description: '读取一个分镜：返回行 id、类型、说话人与正文。行级修改前先用它拿 lineId。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number', description: '第几场，从 1 开始' },
        beatId: { type: 'string' },
        beatIndex: { type: 'number', description: '场景内第几个分镜，从 1 开始' },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_line',
    description:
      '改一行（台词/动作/旁白/场景/音频）的字段：type、speaker、display、cue、text。用 lineId 或 lineIndex 定位；只传需要改的字段，其余不动。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number' },
        beatId: { type: 'string' },
        beatIndex: { type: 'number' },
        lineId: { type: 'string' },
        lineIndex: { type: 'number', description: '分镜内第几行，从 1 开始' },
        type: {
          type: 'string',
          enum: ['dialogue', 'action', 'narration', 'stage', 'audio'],
        },
        speaker: { type: 'string' },
        display: { type: 'string' },
        cue: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'insert_line',
    description:
      '在分镜里插入一行。用 afterLineId 插在指定行之后，或用 position（从 1 开始）指定位置；都不传则追加到末尾。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number' },
        beatId: { type: 'string' },
        beatIndex: { type: 'number' },
        afterLineId: { type: 'string' },
        position: { type: 'number' },
        type: {
          type: 'string',
          enum: ['dialogue', 'action', 'narration', 'stage', 'audio'],
          description: '默认 dialogue',
        },
        speaker: { type: 'string' },
        display: { type: 'string' },
        cue: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_line',
    description: '删除分镜里的一行（用 lineId 或 lineIndex 定位）。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number' },
        beatId: { type: 'string' },
        beatIndex: { type: 'number' },
        lineId: { type: 'string' },
        lineIndex: { type: 'number' },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'rename_beat',
    description: '改分镜标题。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number' },
        beatId: { type: 'string' },
        beatIndex: { type: 'number' },
        title: { type: 'string' },
      },
      required: ['scriptId', 'title'],
      additionalProperties: false,
    },
  },
  {
    name: 'move_beat',
    description: '在同场景内上移（dir=-1）或下移（dir=1）一个分镜。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        sceneId: { type: 'string' },
        sceneIndex: { type: 'number' },
        beatId: { type: 'string' },
        beatIndex: { type: 'number' },
        dir: { type: 'number', enum: [-1, 1] },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_characters',
    description: '列出项目的角色档案（含台词数、出场场次）。projectId 从 list_scripts 拿。',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_character',
    description:
      '修改角色档案：改名（newName，会级联同步所有剧本的出场与说话人）、简介 desc、颜色 color。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        characterId: { type: 'string' },
        name: { type: 'string', description: '用当前名字定位（与 characterId 二选一）' },
        newName: { type: 'string' },
        desc: { type: 'string' },
        color: { type: 'string' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_lore',
    description: '在设定集里搜索词条，返回 id、标题与摘要；改词条前先拿到 id。',
    inputSchema: {
      type: 'object',
      properties: { q: { type: 'string' } },
      required: ['q'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_lore',
    description: '修改本地设定集词条（MediaWiki 同步来的词条只读）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_script_meta',
    description: '修改剧本元信息（标题 / 副标题 / 一句话简介 / 作者）。只传需要改的字段。',
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        title: { type: 'string' },
        subtitle: { type: 'string' },
        logline: { type: 'string' },
        author: { type: 'string' },
      },
      required: ['scriptId'],
      additionalProperties: false,
    },
  },
];

const HANDLERS = {
  list_scripts: listScripts,
  get_script: getScript,
  get_scene: getScene,
  update_scene: updateScene,
  append_scene: appendScene,
  update_script_meta: updateScriptMeta,
  get_beat: getBeat,
  update_line: updateLine,
  insert_line: insertLine,
  delete_line: deleteLine,
  rename_beat: renameBeat,
  move_beat: moveBeat,
  list_characters: listCharacters,
  update_character: updateCharacter,
  search_lore: searchLore,
  update_lore: updateLore,
};

/* ------------------------------- 协议层 ------------------------------- */

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

async function handleRequest(message) {
  const { id, method, params } = message;

  if (method === 'initialize') {
    return {
      protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call') {
    const name = params?.name;
    const handler = HANDLERS[name];
    if (!handler) {
      return errorResult(`未知工具：${name}`);
    }
    const startedAt = Date.now();
    try {
      const result = await handler(params?.arguments || {});
      log(`tool ${name} ok ${Date.now() - startedAt}ms`);
      return result;
    } catch (error) {
      log(`tool ${name} fail ${Date.now() - startedAt}ms · ${error?.message || error}`);
      return errorResult(error instanceof Error ? error.message : String(error));
    }
  }
  if (method === 'resources/list') return { resources: [] };
  if (method === 'prompts/list') return { prompts: [] };

  const error = new Error(`未支持的方法：${method}`);
  error.code = -32601;
  throw error;
}

function start() {
  const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue = Promise.resolve();

  reader.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      log('收到非 JSON 行，已忽略');
      return;
    }
    if (message.id === undefined) return; // 通知，不需要回复

    // 串行处理，保证同一连接内写入顺序可控
    queue = queue
      .then(async () => {
        try {
          const result = await handleRequest(message);
          send({ jsonrpc: '2.0', id: message.id, result });
        } catch (error) {
          try {
            send({
              jsonrpc: '2.0',
              id: message.id,
              error: { code: error.code || -32603, message: error.message || '内部错误' },
            });
          } catch (sendError) {
            log(`回写失败：${sendError.message}`);
          }
        }
      })
      .catch((error) => log(`队列异常：${error?.message || error}`));
  });

  reader.on('close', () => process.exit(0));

  // 客户端断开时写 stdout 会 EPIPE：直接退出，避免残留进程越积越多
  process.stdout.on('error', (error) => {
    log(`stdout 已关闭：${error.message}`);
    process.exit(0);
  });
  log(
    `ready · ${BASE_URL} · ${ACCESS_KEY ? `密钥来自 ${KEY_SOURCE}` : '未配置密钥（见 mcp/config.json）'}`,
  );
}

/** --check：不开 MCP，只验证地址与密钥，方便配置后自检 */
async function selfCheck() {
  const line = (text) => process.stdout.write(`${text}\n`);
  line(`服务地址  ${BASE_URL}`);
  line(`密钥来源  ${KEY_SOURCE || '未配置'}`);
  if (!ACCESS_KEY) {
    line('');
    line(`没有找到访问密钥。请在 ${CONFIG_FILE} 里填写：`);
    line('  { "url": "https://your-server.example.com", "key": "你的访问密钥" }');
    line('也可以临时用环境变量 SCENARIO_KEY 覆盖。');
    process.exit(1);
  }
  try {
    const tree = await api('/api/tree');
    const sites = tree.sites || [];
    const scripts = sites.reduce(
      (total, site) =>
        total + (site.projects || []).reduce((sum, project) => sum + (project.scripts || []).length, 0),
      0,
    );
    line(`连接成功  ${sites.length} 个站点 · ${scripts} 部剧本`);
  } catch (error) {
    line(`连接失败  ${error.message}`);
    process.exit(1);
  }
}

if (process.argv.includes('--check')) {
  await selfCheck();
} else {
  start();
}
