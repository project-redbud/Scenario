/**
 * 剧本解析器（前端与 Node 共用，纯 ESM，无依赖）
 *
 * 目标：把"松散的剧本文本"解析成「场景 → 分镜 → 行」的结构化数据。
 *
 * 支持的写法：
 *   ## 天象楼·顶层天台（黄昏）      -> 新场景，末尾括注自动识别为时间
 *   游戏剧本场景：xxx（黄昏）        -> 同上（宽松写法）
 *   地点：xxx / 时间：黄昏           -> 场景元信息
 *   人物：凌霜（冰系主角）、夜阑      -> 人物表，括号内为身份；可用 ｜ 追加别名：夜阑（反派｜影主：暗影身份）
 *   --- 分镜名                      -> 新分镜（不写分镜名则自动编号）
 *   凌霜（从阴影中现身，一挥手）：    -> 台词；括号内为动作/心理括注；无正文即"纯动作台词"
 *   【显示：黑衣人的声音】夜阑（冷笑）：…… -> 为该行指定场景称呼（防剧透模式下替代真名）
 *   （旁白，低沉）：……              -> 旁白 / 画外音
 *   [音频] 雨夜主题（淡入 2s）        -> 音频提示行，可在后面用 → 接音频地址
 *   其他段落                        -> 动作 / 心理 / 环境描写
 *
 * 没有显式 `---` 时，按"台词后接动作断句"的规则自动切分镜。
 */

import { GAMEPLAY_BY_KEY, GAMEPLAY_BY_LABEL, gameplayFieldByLabel } from './gameplay.js';

export const NARRATOR_LABELS = ['旁白', '画外音', '独白', '心声', 'VO'];

export const CHARACTER_COLORS = [
  '#2f6feb',
  '#8b5cf6',
  '#d97706',
  '#0f9488',
  '#db2777',
  '#4d7c0f',
  '#0284c7',
  '#a16207',
];

const META_RE = /^(地点|时间|氛围|气氛|备注)\s*[:：]\s*(.+)$/;
const CAST_RE = /^(人物|人物表|出场人物|角色|登场人物)\s*[:：]\s*(.+)$/;
const SCENE_RE = /^(?:(?:游戏)?剧本)?场景\s*[:：]\s*(.+)$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const BREAK_RE = /^(?:[-*=_—]{3,})\s*(.*)$/;
/** 单行前缀：【显示：黑衣人的声音】夜阑（冷笑）：…… */
const ALIAS_RE = /^【(?:显示|代称|别名)\s*[:：]\s*([^】]+)】\s*/;
/** 场景/舞台指示行：【场景】二人从四楼下到一楼大厅……（导出时也会带上这个前缀） */
const STAGE_LINE_RE = /^[[【]\s*场景\s*[\]】]\s*(.*)$/;
const STAGE_PREFIX_RE = /^[[【]\s*场景\s*[\]】]/;

/** 音频提示行：[音频] 雨夜主题（淡入 2s） → /api/audio/xxx.mp3 */
const AUDIO_RE = /^[[【]\s*音频\s*[\]】]\s*(.*)$/;
const AUDIO_SRC_RE = /\s*(?:→|->)\s*(\S+)\s*$/;
const AUDIO_SRC_LIKE = /^(https?:\/\/|\/api\/audio\/|\/|\.\.?\/)/i;
/** 玩法行：[玩法] 战斗（天台遭遇），后面可跟「玩法胜利条件：…」字段行 */
const GAMEPLAY_LINE_RE = /^[[【]\s*玩法\s*[\]】]\s*(.*)$/;
const GAMEPLAY_FIELD_RE = /^玩法([^:：]{1,8})\s*[:：]\s*(.*)$/;

const pad2 = (n) => String(n).padStart(2, '0');

let idSeq = 0;
function createId(prefix) {
  idSeq = (idSeq + 1) % 100000;
  return `${prefix}${Date.now().toString(36).slice(-4)}${idSeq.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 4)}`;
}

function splitCastItems(raw) {
  return String(raw || '')
    .split(/[、,，;；/]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((item) => {
      const m = item.match(/^(.+?)\s*[（(]([^（）()]*)[）)]$/);
      if (!m) return { name: item, role: '', identities: [] };

      const name = m[1].trim();
      // 一个括号里可以写多条身份：凌霜（冰系主角｜冰羽：展开冰翼时的姿态）
      // 首位留空表示「没有主身份」，只列别名：夜阑（｜影主：暗影身份）
      const segments = m[2].split('｜').map((s) => s.trim());
      const role = segments[0] || '';
      const identities = [];
      if (name) identities.push({ name, role });
      for (const segment of segments.slice(1)) {
        if (!segment) continue;
        const pair = segment.match(/^(.+?)\s*[:：]\s*(.*)$/);
        if (pair) identities.push({ name: pair[1].trim(), role: pair[2].trim() });
        else identities.push({ name: segment, role: '' });
      }
      return { name, role, identities: identities.filter((p) => p.name || p.role) };
    })
    .filter((p) => p.name);
}

/** "天象楼·顶层天台（黄昏）" -> { title: "天象楼·顶层天台", time: "黄昏" } */
function splitTitle(raw) {
  let title = String(raw || '').trim().replace(/^[「『]|[」』]$/g, '');
  let time = '';
  const m = title.match(/[（(]([^（）()]{1,12})[）)]\s*$/);
  if (m) {
    const inner = m[1].trim();
    const looksLikeRole = /(主角|配角|反派|人质|角色|身份|声音)/.test(inner);
    if (!looksLikeRole) {
      time = inner;
      title = title.slice(0, m.index).trim();
    }
  }
  return { title, time };
}

/**
 * 识别一句话是不是台词 / 旁白。
 * @returns {{type:'dialogue'|'narration', speaker:string, cue:string, text:string} | null}
 */
function matchSpeech(raw, known) {
  const text = raw.trim();
  if (!text) return null;

  // A. 整句以括注开头：（旁白，低沉）：…… / （凌霜，低声）：……
  let m = text.match(/^[（(]([^（）()]{1,48})[）)]\s*[：:]\s*([\s\S]*)$/);
  if (m) {
    const parts = m[1].split(/[，,]/).map((s) => s.trim()).filter(Boolean);
    const head = parts[0] || '';
    const cue = parts.slice(1).join('，');
    if (NARRATOR_LABELS.includes(head)) {
      return { type: 'narration', speaker: head, cue, text: m[2].trim() };
    }
    if (known.has(head)) {
      return { type: 'dialogue', speaker: head, cue, text: m[2].trim() };
    }
    return null;
  }

  // B. 名字（括注）：正文
  m = text.match(/^([^（(：:\n]{1,12}?)\s*(?:[（(]([^（）()]*)[）)])?\s*[：:]\s*([\s\S]*)$/);
  if (m) {
    const name = m[1].trim();
    if (NARRATOR_LABELS.includes(name)) {
      return { type: 'narration', speaker: name, cue: (m[2] || '').trim(), text: m[3].trim() };
    }
    if (known.has(name)) {
      return { type: 'dialogue', speaker: name, cue: (m[2] || '').trim(), text: m[3].trim() };
    }
  }
  return null;
}

/** 没有显式分镜标记时的自动切分规则 */
function autoSplit(lines) {
  const groups = [];
  let cur = [];
  for (const line of lines) {
    const speech = line.type === 'dialogue' || line.type === 'narration';
    if (cur.length) {
      const prev = cur[cur.length - 1];
      const prevSpeech = prev.type === 'dialogue' || prev.type === 'narration';
      const shouldCut =
        (!speech && prevSpeech) || // 台词结束后转动作：天然的分镜切口
        (!speech && cur.length >= 3) || // 动作段落过长：切分，避免单镜臃肿
        (speech && cur.length >= 6); // 长台词串兜底
      if (shouldCut) {
        groups.push(cur);
        cur = [];
      }
    }
    cur.push(line);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

/**
 * @param {string} text
 * @param {{ knownNames?: string[] }} [options]
 */
export function parseScript(text, options = {}) {
  const source = String(text || '').replace(/\r\n?/g, '\n');
  const known = new Set((options.knownNames || []).map((s) => String(s).trim()).filter(Boolean));
  const warnings = [];
  const lineCounts = new Map();
  /** 别名 / 代号 -> 真名，导入时把「影主：……」直接归到夜阑名下 */
  const aliasOwner = new Map();

  // 预扫描人物表，避免"人物"声明出现在台词之后时识别失败
  for (const rawLine of source.split('\n')) {
    const m = rawLine.trim().match(CAST_RE);
    if (!m) continue;
    for (const person of splitCastItems(m[2])) {
      known.add(person.name);
      for (const identity of person.identities) {
        if (identity.name && identity.name !== person.name) {
          known.add(identity.name);
          aliasOwner.set(identity.name, person.name);
        }
      }
    }
  }

  /** @type {any} */
  let current = null;
  /** 最近一条玩法行，后续「玩法字段：」都挂在它下面 */
  let lastGameplay = null;
  const scenes = [];
  const castRoles = new Map();
  const castIdentities = new Map();

  const nextLineId = (prefix) => createId(prefix);

  function startScene(rawTitle) {
    if (current) finalizeScene();
    const t = splitTitle(rawTitle);
    current = {
      title: t.title || '未命名场景',
      location: t.title || '',
      time: t.time || '',
      summary: '',
      cast: [],
      castRoles: {},
      explicit: false,
      groups: [{ title: '', lines: [] }],
    };
  }

  function startBeat(rawTitle) {
    if (!current) startScene('');
    const groups = current.groups;
    const last = groups[groups.length - 1];
    current.explicit = true;

    let title = (rawTitle || '').trim();
    let branchGroup = '';
    let condition = false;
    const branch = title.match(/^[[【]\s*分支\s*[\]】]\s*(.*)$/);
    const cond = title.match(/^[[【]\s*条件\s*[\]】]\s*(.*)$/);
    if (branch) {
      title = branch[1].trim() || '分支';
      // 紧挨着的分支沿用同一组；遇到普通分镜则另起一组
      branchGroup = last.branchGroup || createId('g');
    } else if (cond) {
      title = cond[1].trim() || '条件';
      condition = true;
    }

    if (last.lines.length === 0 && !last.title && !last.branchGroup && !last.condition) {
      last.title = title;
      if (branchGroup) last.branchGroup = branchGroup;
      if (condition) last.condition = true;
    } else {
      groups.push({
        title,
        lines: [],
        ...(branchGroup ? { branchGroup } : {}),
        ...(condition ? { condition: true } : {}),
      });
    }
  }

  function pushLine(line) {
    if (!current) startScene('');
    const groups = current.groups;
    const last = groups[groups.length - 1];
    last.lines.push(line);
    lineCounts.set(line.type, (lineCounts.get(line.type) || 0) + 1);
  }

  /** [音频] 雨夜主题（淡入 2s） → /api/audio/xxx.mp3 */
  function handleAudio(raw) {
    let body = String(raw || '').trim();
    let src = '';
    const srcMatch = body.match(AUDIO_SRC_RE);
    if (srcMatch && AUDIO_SRC_LIKE.test(srcMatch[1])) {
      src = srcMatch[1];
      body = body.slice(0, srcMatch.index).trim();
    }
    let cue = '';
    const note = body.match(/^(.*?)[（(]([^（）()]*)[）)]\s*$/);
    if (note) {
      body = note[1].trim();
      cue = note[2].trim();
    }
    pushLine({
      id: nextLineId('l'),
      type: 'audio',
      speaker: '',
      display: '',
      cue,
      text: body,
      ...(src ? { src } : {}),
    });
  }

  /** [玩法] 战斗（天台遭遇） */
  function handleGameplay(raw) {
    const body = String(raw || '').trim();
    const matched = body.match(/^(.+?)(?:[（(](.+?)[）)])?$/);
    const type = matched ? GAMEPLAY_BY_LABEL[matched[1].trim()] : null;
    if (!type) {
      warnings.push(`未知的玩法类型「${body}」，已忽略`);
      return;
    }
    const line = {
      id: nextLineId('l'),
      type: 'gameplay',
      speaker: '',
      display: '',
      cue: '',
      text: '',
      gameplay: { kind: type.key, title: (matched[2] || '').trim(), params: {} },
    };
    pushLine(line);
    lastGameplay = line;
  }

  function handleParagraph(raw, display = '') {
    const text = raw.trim();
    if (!text) return;
    if (!current) startScene('');

    // 显式场景标记：【场景】…，导出后再次导入仍保持 stage
    const stage = text.match(STAGE_LINE_RE);
    if (stage) {
      pushLine({
        id: nextLineId('l'),
        type: 'stage',
        speaker: '',
        display: '',
        cue: '',
        text: stage[1].trim(),
      });
      return;
    }

    const speech = matchSpeech(text, known);
    if (speech) {
      let speaker = speech.speaker;
      let alias = display;
      // 台词直接用化名/代号时，归回真名，并把该化名记为显示名
      if (speaker && !NARRATOR_LABELS.includes(speaker) && aliasOwner.has(speaker)) {
        alias = display || speaker;
        speaker = aliasOwner.get(speaker);
      }
      if (speaker && !NARRATOR_LABELS.includes(speaker)) {
        if (!current.cast.includes(speaker)) current.cast.push(speaker);
        if (!castRoles.has(speaker)) castRoles.set(speaker, '');
      }
      pushLine({
        id: nextLineId('l'),
        type: speech.type,
        speaker,
        display: alias || '',
        cue: speech.cue || '',
        text: speech.text || '',
      });
      return;
    }

    pushLine({
      id: nextLineId('l'),
      type: 'action',
      speaker: '',
      display: '',
      cue: '',
      text,
    });
  }

  function finalizeScene() {
    if (!current) return;

    const rawLines = current.groups.flatMap((g) => g.lines);
    let built;
    if (current.explicit) {
      built = current.groups
        .filter((g) => g.lines.length > 0 || g.title)
        .map((g) => ({
          id: createId('b'),
          title: g.title || '',
          lines: g.lines,
          ...(g.branchGroup ? { branchGroup: g.branchGroup } : {}),
          ...(g.condition ? { condition: true } : {}),
        }));
    } else {
      built = autoSplit(rawLines).map((group) => ({ id: createId('b'), title: '', lines: group }));
    }

    if (built.length === 0) {
      built = [{ id: createId('b'), title: '', lines: [] }];
    }

    // 场景第一条非台词内容视为环境/舞台指示
    const firstLine = built[0].lines[0];
    if (firstLine && firstLine.type === 'action') firstLine.type = 'stage';

    /** @type {any} */
    const scene = {
      id: createId('s'),
      title: current.title,
      location: current.location || '',
      time: current.time || '',
      summary: current.summary || '',
      cast: current.cast.slice(),
      beats: built,
    };
    if (Object.keys(current.castRoles).length) scene.castRoles = current.castRoles;

    scenes.push(scene);
    current = null;
  }

  const lines = source.split('\n');
  for (const rawLine of lines) {
    let line = rawLine.trim();

    if (!line) {
      continue;
    }

    // 先摘掉「显示为」前缀，再按正常行解析
    let display = '';
    const aliasMatch = line.match(ALIAS_RE);
    if (aliasMatch) {
      display = aliasMatch[1].trim();
      line = line.slice(aliasMatch[0].length).trim();
      if (!line) continue;
    }

    let m = line.match(GAMEPLAY_LINE_RE);
    if (m) {
      handleGameplay(m[1]);
      continue;
    }

    m = line.match(AUDIO_RE);
    if (m) {
      handleAudio(m[1]);
      continue;
    }

    m = line.match(HEADING_RE);
    if (m) {
      startScene(m[2]);
      continue;
    }

    m = line.match(SCENE_RE);
    if (m) {
      startScene(m[1]);
      continue;
    }

    m = line.match(BREAK_RE);
    if (m) {
      startBeat(m[1].replace(/^[\s·•—–-]+/, '').trim());
      continue;
    }

    m = line.match(CAST_RE);
    if (m) {
      if (!current) startScene('');
      splitCastItems(m[2]).forEach((p) => {
        if (!current.cast.includes(p.name)) current.cast.push(p.name);
        // 本场身份：只影响这一场
        if (p.role) current.castRoles[p.name] = p.role;
        // 角色档案的基础身份：以第一次出现为准，避免最后一场覆盖
        if (p.role && !castRoles.has(p.name)) castRoles.set(p.name, p.role);
        if (p.identities && p.identities.length && !castIdentities.has(p.name)) {
          castIdentities.set(p.name, p.identities);
        }
        for (const identity of p.identities || []) {
          if (identity.name && identity.name !== p.name) {
            known.add(identity.name);
            aliasOwner.set(identity.name, p.name);
          }
        }
        known.add(p.name);
      });
      continue;
    }

    m = line.match(GAMEPLAY_FIELD_RE);
    if (m) {
      if (!lastGameplay) {
        warnings.push(`玩法字段「${m[1].trim()}」前面没有 [玩法] 行，已忽略`);
        continue;
      }
      const label = m[1].trim();
      const value = m[2].trim();
      if (label === '标题' || label === '名称') {
        lastGameplay.gameplay.title = value;
      } else {
        const field = gameplayFieldByLabel(lastGameplay.gameplay.kind, label);
        if (field) {
          const prev = lastGameplay.gameplay.params[field.key] || '';
          lastGameplay.gameplay.params[field.key] = prev ? `${prev}\n${value}` : value;
        } else {
          warnings.push(`未知的玩法字段「${label}」，已忽略`);
        }
      }
      continue;
    }

    m = line.match(META_RE);
    if (m) {
      if (!current) startScene('');
      const key = m[1];
      const value = m[2].trim();
      if (key === '地点') current.location = value;
      else if (key === '时间') current.time = value;
      else if (key === '备注') current.summary = value;
      continue;
    }

    handleParagraph(line, display);
  }

  finalizeScene();

  // 合并人物表
  const characters = [];
  const byName = new Map();
  for (const scene of scenes) {
    for (const name of scene.cast) {
      if (NARRATOR_LABELS.includes(name)) continue;
      if (!byName.has(name)) {
        const role = castRoles.get(name) || '';
        const declared = castIdentities.get(name) || [];
        const identities = declared.length
          ? declared.map((identity) => ({
              id: createId('i'),
              name: identity.name,
              role: identity.role,
              note: '',
            }))
          : role
            ? [{ id: createId('i'), name, role, note: '' }]
            : [];
        const character = {
          id: createId('c'),
          name,
          color: CHARACTER_COLORS[characters.length % CHARACTER_COLORS.length],
          desc: '',
          identities,
        };
        byName.set(name, character);
        characters.push(character);
      }
    }
  }

  const stats = {
    scenes: scenes.length,
    beats: scenes.reduce((n, s) => n + s.beats.length, 0),
    lines: scenes.reduce((n, s) => n + s.beats.reduce((k, b) => k + b.lines.length, 0), 0),
    dialogue: lineCounts.get('dialogue') || 0,
    narration: lineCounts.get('narration') || 0,
    action: (lineCounts.get('action') || 0) + (lineCounts.get('stage') || 0),
    characters: characters.length,
  };

  if (scenes.length === 0) warnings.push('没有解析出任何场景，请检查文本格式。');

  return { characters, scenes, stats, warnings };
}

/** 单行 -> 文本（导出与整场编辑共用） */
function serializeLine(line) {
  const alias = line.display ? `【显示：${line.display}】` : '';
  if (line.type === 'dialogue') {
    return `${alias}${line.speaker}${line.cue ? `（${line.cue}）` : ''}：${line.text || ''}`;
  }
  if (line.type === 'narration') {
    const head = line.speaker || '旁白';
    return `${alias}（${head}${line.cue ? `，${line.cue}` : ''}）：${line.text || ''}`;
  }
  if (line.type === 'audio') {
    const note = line.cue ? `（${line.cue}）` : '';
    const src = line.src ? ` → ${line.src}` : '';
    return `[音频] ${line.text || ''}${note}${src}`.trimEnd();
  }
  if (line.type === 'stage') {
    // 舞台指示带显式前缀，避免再次导入时被当成动作
    const body = line.text || '';
    return STAGE_PREFIX_RE.test(body) ? body : `【场景】${body}`;
  }
  return line.text || '';
}

/**
 * 单场 -> 文本。
 * 传 characters + written 时人物会带上身份；不传则只写名字（整场文本编辑用）。
 */
export function serializeScene(scene, options = {}) {
  const characters = Array.isArray(options.characters) ? options.characters : null;
  const written = options.written instanceof Set ? options.written : new Set();
  const out = [];

  out.push(`## ${scene.title}${scene.time ? `（${scene.time}）` : ''}`);
  if (scene.location) out.push(`地点：${scene.location}`);
  if (scene.time) out.push(`时间：${scene.time}`);
  if (scene.summary) out.push(`备注：${scene.summary}`);

  const cast = scene.cast || [];
  if (cast.length) {
    const items = cast.map((name) => {
      const sceneRole = String(scene.castRoles?.[name] || '').trim();
      const first = !written.has(name);
      if (!characters) {
        written.add(name);
        return sceneRole ? `${name}（${sceneRole}）` : name;
      }
      const c = characters.find((x) => x.name === name);
      const identities = c && Array.isArray(c.identities) ? c.identities : [];
      const self = identities.find((identity) => identity.name === name);
      const primary = (self ? self.role : '') || (c && c.role) || '';
      // 别名只在首次出现时列出，避免每场重复
      const extras = first
        ? identities
            .filter((identity) => identity !== self && identity.name)
            .map((identity) => `${identity.name}${identity.role ? `：${identity.role}` : ''}`)
            .join('｜')
        : '';
      written.add(name);

      // 本场身份优先；没有本场身份时，首次出现写档案里的基础身份
      const main = sceneRole || (first ? primary : '');
      const inside = main ? [main, extras].filter(Boolean).join('｜') : extras ? `｜${extras}` : '';
      return inside ? `${name}（${inside}）` : name;
    });
    out.push(`人物：${items.join('、')}`);
  }

  (scene.beats || []).forEach((beat, index) => {
    const label = beat.branchGroup
      ? `[分支] ${beat.title || '分支'}`
      : beat.condition
        ? `[条件] ${beat.title || '条件'}`
        : beat.title || `分镜 ${pad2(index + 1)}`;
    out.push(`--- ${label}`);
    for (const line of beat.lines || []) {
      if (line.type === 'gameplay' && line.gameplay && GAMEPLAY_BY_KEY[line.gameplay.kind]) {
        const type = GAMEPLAY_BY_KEY[line.gameplay.kind];
        out.push(`[玩法] ${type.label}${line.gameplay.title ? `（${line.gameplay.title}）` : ''}`);
        for (const item of type.fields) {
          const value = String(line.gameplay.params?.[item.key] || '').trim();
          if (!value) continue;
          for (const piece of value.split(/\r?\n/)) out.push(`玩法${item.label}：${piece}`);
        }
      } else {
        out.push(serializeLine(line));
      }
    }
    out.push('');
  });

  return out.join('\n');
}

/** 结构化数据 -> 可再次导入的剧本文本 */
export function serializeScript(script) {
  const written = new Set();
  const blocks = (script.scenes || []).map((scene) =>
    serializeScene(scene, { characters: script.characters || [], written }),
  );
  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
