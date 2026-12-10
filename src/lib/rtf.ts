import type { Character, Script } from '../types';
import { getSpeechRate, scriptMinutes } from './analysis';

/** 把任意文本转成 RTF 安全片段（中文用 \uN 转义） */
function esc(text: string): string {
  let out = '';
  for (const char of String(text || '')) {
    if (char === '\\' || char === '{' || char === '}') {
      out += `\\${char}`;
    } else if (char === '\n') {
      out += '\\par\n';
    } else if (char.charCodeAt(0) > 127) {
      const code = char.charCodeAt(0);
      out += `\\u${code > 32767 ? code - 65536 : code}?`;
    } else {
      out += char;
    }
  }
  return out;
}

function para(
  text: string,
  options: { size?: number; bold?: boolean; italic?: boolean; space?: number; indent?: number } = {},
): string {
  const { size = 22, bold = false, italic = false, space = 100, indent = 0 } = options;
  return `\\pard\\sa${space}\\f0\\fs${size}${bold ? '\\b' : ''}${italic ? '\\i' : ''}${
    indent ? `\\li${indent}` : ''
  } ${esc(text)}\\par\n`;
}

/**
 * 阅读版剧情 → RTF。Word / WPS 可直接打开，零依赖。
 * 结构与「导出剧情」一致：角色档案 → 剧本 → 场次 → 分镜/分支/条件 → 台词。
 */
export function buildStoryRtf(
  title: string,
  characters: Character[],
  scripts: Script[],
  description = '',
): string {
  const head =
    `{\\rtf1\\ansi\\ansicpg936\\deff0{\\fonttbl{\\f0\\fnil\\fcharset134 \\'ce\\'c2\\'cc\\'e5;}}\\viewkind4\\uc1\n`;
  const parts: string[] = [head];

  parts.push(para(title, { size: 40, bold: true, space: 160 }));
  const meta: string[] = [
    `生成 ${new Date().toLocaleDateString('zh-CN', { hour12: false })}`,
    `${scripts.length} 部剧本`,
    `约 ${scripts.reduce((sum, script) => sum + scriptMinutes(script), 0).toFixed(1)} 分钟（${getSpeechRate()} 字/分）`,
  ];
  parts.push(para(meta.join(' · '), { size: 18, space: 160 }));
  if (description) parts.push(para(description, { size: 20, space: 200 }));

  if (characters.length) {
    parts.push(para('角色档案', { size: 28, bold: true, space: 120 }));
    for (const character of characters) {
      const desc = character.desc?.trim();
      parts.push(para(`${character.name}${desc ? ` —— ${desc}` : ''}`, { size: 22, bold: true }));
      for (const identity of character.identities) {
        const text = [identity.name, identity.role].filter(Boolean).join(' · ');
        if (text) parts.push(para(text, { size: 18, space: 40, indent: 300 }));
      }
    }
  }

  for (const script of scripts) {
    parts.push(para(`剧本 · ${script.meta.title || '未命名剧本'}`, { size: 32, bold: true, space: 200 }));
    if (script.meta.logline) {
      parts.push(para(script.meta.logline, { size: 20, italic: true, space: 160 }));
    }

    (script.scenes || []).forEach((scene, sceneIndex) => {
      parts.push(
        para(`第 ${sceneIndex + 1} 场 · ${scene.title || '未命名场次'}`, { size: 26, bold: true, space: 120 }),
      );
      const meta2 = [scene.time && `时间：${scene.time}`, scene.location && `地点：${scene.location}`]
        .filter(Boolean)
        .join(' · ');
      if (meta2) parts.push(para(meta2, { size: 18, space: 60 }));
      if (scene.cast?.length) parts.push(para(`出场：${scene.cast.join('、')}`, { size: 18, space: 60 }));
      if (scene.summary) parts.push(para(scene.summary, { size: 20, space: 100 }));

      for (const beat of scene.beats || []) {
        const label = beat.branchGroup
          ? `【分支】${beat.title || '分支'}`
          : beat.condition
            ? `【条件】${beat.title || '条件'}`
            : `【分镜】${beat.title || '未命名分镜'}`;
        parts.push(para(label, { size: 22, bold: true, space: 100 }));

        for (const line of beat.lines || []) {
          if (line.type === 'dialogue') {
            if (!(line.text || '').trim()) continue;
            const speaker = (line.display || line.speaker || '？').trim();
            const cue = (line.cue || '').trim();
            parts.push(para(`${speaker}${cue ? `（${cue}）` : ''}：${line.text}`, { size: 22 }));
          } else if (line.type === 'narration') {
            if (!(line.text || '').trim()) continue;
            parts.push(para(`${line.cue ? `${line.cue}：` : ''}${line.text}`, { size: 22, italic: true }));
          } else if (line.type === 'audio') {
            if (!(line.text || line.cue)) continue;
            parts.push(para(`♪ ${line.text}${line.cue ? `（${line.cue}）` : ''}`, { size: 20, space: 60 }));
          } else if (line.type === 'gameplay') {
            parts.push(para('【玩法】', { size: 20, space: 60 }));
          } else if ((line.text || '').trim()) {
            parts.push(para(line.text, { size: 22 }));
          }
        }
      }
    });
  }

  parts.push('}\n');
  return parts.join('');
}
