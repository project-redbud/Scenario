/**
 * 剧本解析器（前端与 Node 共用，纯 ESM，无依赖）
 *
 * 目标：把"松散的剧本文本"解析成「场景 → 分镜 → 行」的结构化数据。
 *
 * 支持的写法：
 *   ## 天象楼·顶层天台（黄昏）      -> 新场景，末尾括注自动识别为时间
 *   游戏剧本场景：xxx（黄昏）        -> 同上（宽松写法）
 *   地点：xxx / 时间：黄昏           -> 场景元信息
 *   人物：凌霜（冰系主角）、夜阑      -> 人物表，括号内为身份
 *   --- 分镜名                      -> 新分镜（不写分镜名则自动编号）
 *   凌霜（从阴影中现身，一挥手）：    -> 台词；括号内为动作/心理括注；无正文即"纯动作台词"
 *   （旁白，低沉）：……              -> 旁白 / 画外音
 *   其他段落                        -> 动作 / 心理 / 环境描写
 *
 * 没有显式 `---` 时，按"台词后接动作断句"的规则自动切分镜。
 */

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
      if (m) return { name: m[1].trim(), role: m[2].trim() };
      return { name: item, role: '' };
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

  // 预扫描人物表，避免"人物"声明出现在台词之后时识别失败
  for (const rawLine of source.split('\n')) {
    const m = rawLine.trim().match(CAST_RE);
    if (m) splitCastItems(m[2]).forEach((p) => known.add(p.name));
  }

  /** @type {any} */
  let current = null;
  const scenes = [];
  const castRoles = new Map();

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
      explicit: false,
      groups: [{ title: '', lines: [] }],
    };
  }

  function startBeat(title) {
    if (!current) startScene('');
    const groups = current.groups;
    const last = groups[groups.length - 1];
    current.explicit = true;
    if (last.lines.length === 0 && !last.title) {
      last.title = (title || '').trim();
    } else {
      groups.push({ title: (title || '').trim(), lines: [] });
    }
  }

  function pushLine(line) {
    if (!current) startScene('');
    const groups = current.groups;
    const last = groups[groups.length - 1];
    last.lines.push(line);
    lineCounts.set(line.type, (lineCounts.get(line.type) || 0) + 1);
  }

  function handleParagraph(raw) {
    const text = raw.trim();
    if (!text) return;
    if (!current) startScene('');

    const speech = matchSpeech(text, known);
    if (speech) {
      if (speech.speaker && !NARRATOR_LABELS.includes(speech.speaker)) {
        if (!current.cast.includes(speech.speaker)) current.cast.push(speech.speaker);
        if (!castRoles.has(speech.speaker)) castRoles.set(speech.speaker, '');
      }
      pushLine({
        id: nextLineId('l'),
        type: speech.type,
        speaker: speech.speaker,
        cue: speech.cue || '',
        text: speech.text || '',
      });
      return;
    }

    pushLine({
      id: nextLineId('l'),
      type: 'action',
      speaker: '',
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
        .map((g) => ({ id: createId('b'), title: g.title || '', lines: g.lines }));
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
    scenes.push(scene);
    current = null;
  }

  const lines = source.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    let m = line.match(HEADING_RE);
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
        if (p.role) castRoles.set(p.name, p.role);
        known.add(p.name);
      });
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

    handleParagraph(line);
  }

  finalizeScene();

  // 合并人物表
  const characters = [];
  const byName = new Map();
  for (const scene of scenes) {
    for (const name of scene.cast) {
      if (NARRATOR_LABELS.includes(name)) continue;
      if (!byName.has(name)) {
        const character = {
          id: createId('c'),
          name,
          role: castRoles.get(name) || '',
          color: CHARACTER_COLORS[characters.length % CHARACTER_COLORS.length],
          desc: '',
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

/** 结构化数据 -> 可再次导入的剧本文本 */
export function serializeScript(script) {
  const out = [];
  for (const scene of script.scenes || []) {
    out.push(`## ${scene.title}${scene.time ? `（${scene.time}）` : ''}`);
    if (scene.location) out.push(`地点：${scene.location}`);
    if (scene.time) out.push(`时间：${scene.time}`);
    if (scene.cast && scene.cast.length) {
      const items = scene.cast.map((name) => {
        const c = (script.characters || []).find((x) => x.name === name);
        return c && c.role ? `${name}（${c.role}）` : name;
      });
      out.push(`人物：${items.join('、')}`);
    }
    out.push('');

    (scene.beats || []).forEach((beat, index) => {
      out.push(`--- ${beat.title || `分镜 ${pad2(index + 1)}`}`);
      for (const line of beat.lines || []) {
        if (line.type === 'dialogue') {
          out.push(`${line.speaker}${line.cue ? `（${line.cue}）` : ''}：${line.text || ''}`);
        } else if (line.type === 'narration') {
          const head = line.speaker || '旁白';
          out.push(`（${head}${line.cue ? `，${line.cue}` : ''}）：${line.text || ''}`);
        } else {
          out.push(line.text || '');
        }
      }
      out.push('');
    });
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
