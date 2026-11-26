import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseScript } from '../shared/parser.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_FILE = path.join(ROOT, 'scripts', 'sample-script.txt');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'script.json');

const CHARACTER_NOTES = {
  凌霜: '冰系魔法使用者。习惯把情绪压进沉默里，直到冰翼展开的那一刻。',
  夜阑: '双面反派。操控暗影与空间魔法，擅长把局面变成对自己有利的证据。',
  苏晚: '被挟持的人质，也是唯一知道星盘下落的人。',
};

const SCENE_SUMMARY = {
  1: '黄昏的天台，冰与影的第一次碰撞。一次被折射的杀招，改变了三个人的结局。',
};

export async function buildSeedScript() {
  const text = await fs.readFile(SAMPLE_FILE, 'utf8');
  const parsed = parseScript(text);

  return {
    meta: {
      title: '星盘',
      subtitle: '第一章 · 天象楼',
      logline: '一个人质，一台星盘，一桩必须查清的旧案。凌霜在失去同伴的那个黄昏，接过了真相。',
      author: '剧本工作台',
      updatedAt: new Date().toISOString(),
    },
    characters: parsed.characters.map((c) => ({
      ...c,
      desc: CHARACTER_NOTES[c.name] || '',
    })),
    scenes: parsed.scenes.map((scene, index) => ({
      ...scene,
      summary: SCENE_SUMMARY[index + 1] || '',
    })),
  };
}

export async function writeSeed() {
  const script = await buildSeedScript();
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(script, null, 2), 'utf8');
  return { script, file: DATA_FILE };
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  const { script, file } = await writeSeed();
  const beats = script.scenes.reduce((n, s) => n + s.beats.length, 0);
  const lines = script.scenes.reduce(
    (n, s) => n + s.beats.reduce((k, b) => k + b.lines.length, 0),
    0,
  );
  console.log(`[seed] 写入 ${path.relative(ROOT, file)}`);
  console.log(
    `[seed] ${script.scenes.length} 场景 / ${beats} 分镜 / ${lines} 行 / ${script.characters.length} 角色`,
  );
}
