import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseScript } from '../shared/parser.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_FILE = path.join(ROOT, 'scripts', 'sample-script.txt');
const DATA_DIR = path.join(ROOT, 'data');
const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');
const SCRIPTS_DIR = path.join(DATA_DIR, 'scripts');

const CHARACTER_NOTES = {
  凌霜: '冰系魔法使用者。习惯把情绪压进沉默里，直到冰翼展开的那一刻。',
  夜阑: '双面反派。操控暗影与空间魔法，擅长把局面变成对自己有利的证据。',
  苏晚: '被挟持的人质，也是唯一知道星盘下落的人。',
};

/** 示例角色的身份轨迹：同一角色在不同阶段被怎么称呼 */
const CHARACTER_IDENTITIES = {
  凌霜: [
    { name: '凌霜', role: '冰系主角 · 天象楼学生', note: '公开身份。冰系魔法使用者。' },
    { name: '冰羽', role: '展开冰翼时的姿态', note: '夜阑拍下照片后，这个称呼成了通缉令上的代号。' },
  ],
  夜阑: [
    { name: '夜阑', role: '双面反派 · 台面上的身份', note: '所有人都认识的那一面。' },
    { name: '暗处的男人', role: '初次交手时的代称', note: '凌霜还没看清他的脸，台词先以这个称呼出现。' },
    { name: '影主', role: '暗影魔法的真实身份', note: '剧本尚未揭晓，只有作者知道。' },
  ],
  苏晚: [
    { name: '苏晚', role: '人质', note: '被夜阑扣在天台护栏边。' },
    { name: '星盘的知情者', role: '关键线索的持有者', note: '直到最后一刻才说出星盘的位置。' },
  ],
};

const SCENE_SUMMARY = {
  1: '黄昏的天台，冰与影的第一次碰撞。一次被折射的杀招，改变了三个人的结局。',
};

const newId = (prefix) => prefix + randomBytes(5).toString('hex');
const nowIso = () => new Date().toISOString();

export async function buildSeedScript() {
  const text = await fs.readFile(SAMPLE_FILE, 'utf8');
  const parsed = parseScript(text);

  return {
    meta: {
      title: '星盘',
      subtitle: '第一章 · 天象楼',
      logline: '一个人质，一台星盘，一桩必须查清的旧案。凌霜在失去同伴的那个黄昏，接过了真相。',
      author: '剧本工作台',
      updatedAt: nowIso(),
    },
    characters: parsed.characters.map((character) => {
      const identities = (CHARACTER_IDENTITIES[character.name] || []).map((identity) => ({
        id: newId('i_'),
        ...identity,
      }));
      return {
        ...character,
        desc: CHARACTER_NOTES[character.name] || '',
        identities: identities.length ? identities : character.identities || [],
      };
    }),
    scenes: parsed.scenes.map((scene, index) => ({
      ...scene,
      summary: SCENE_SUMMARY[index + 1] || '',
    })),
  };
}

function countScript(script) {
  let beats = 0;
  let lines = 0;
  let words = 0;
  for (const scene of script.scenes || []) {
    for (const beat of scene.beats || []) {
      beats += 1;
      for (const line of beat.lines || []) {
        lines += 1;
        words += (line.text || '').replace(/\s/g, '').length;
        words += (line.cue || '').replace(/\s/g, '').length;
      }
    }
  }
  return { scenes: (script.scenes || []).length, beats, lines, words };
}

/** 重置为一份示例站点 / 项目 / 剧本（会覆盖 library.json，旧剧本文件保留在 data/scripts） */
export async function writeSeed() {
  const script = await buildSeedScript();
  const scriptId = newId('scr_');
  const stamp = nowIso();
  script.meta.updatedAt = stamp;

  await fs.mkdir(SCRIPTS_DIR, { recursive: true });
  await fs.writeFile(
    path.join(SCRIPTS_DIR, `${scriptId}.json`),
    JSON.stringify(script, null, 2),
    'utf8',
  );

  const library = {
    version: 1,
    updatedAt: stamp,
    sites: [
      {
        id: newId('site_'),
        name: '我的站点',
        description: '默认站点，可在站点设置中修改。',
        color: '#2f6feb',
        createdAt: stamp,
        updatedAt: stamp,
        projects: [
          {
            id: newId('proj_'),
            name: '默认项目',
            description: '',
            status: '制作中',
            color: '#8b5cf6',
            createdAt: stamp,
            updatedAt: stamp,
            scripts: [
              {
                id: scriptId,
                title: script.meta.title,
                subtitle: script.meta.subtitle,
                createdAt: stamp,
                updatedAt: stamp,
                stats: countScript(script),
              },
            ],
          },
        ],
      },
    ],
  };

  await fs.writeFile(LIBRARY_FILE, JSON.stringify(library, null, 2), 'utf8');
  return { script, library, file: LIBRARY_FILE, scriptFile: path.join(SCRIPTS_DIR, `${scriptId}.json`) };
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  const { script, library, file, scriptFile } = await writeSeed();
  const beats = script.scenes.reduce((n, s) => n + s.beats.length, 0);
  const lines = script.scenes.reduce(
    (n, s) => n + s.beats.reduce((k, b) => k + b.lines.length, 0),
    0,
  );
  console.log(`[seed] 写入 ${path.relative(ROOT, file)}`);
  console.log(`[seed] 写入 ${path.relative(ROOT, scriptFile)}`);
  console.log(
    `[seed] ${library.sites.length} 站点 / ${library.sites[0].projects.length} 项目 / 1 剧本 · ${script.scenes.length} 场景 / ${beats} 分镜 / ${lines} 行`,
  );
}
