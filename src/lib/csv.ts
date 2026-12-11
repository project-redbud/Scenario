import type { Character, Script, ScriptLine } from '../types';
import { getSpeechRate } from './analysis';

const BOM = '\ufeff';

const escapeCell = (value: unknown): string => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function csvText(rows: Array<Array<string | number>>): string {
  return rows.map((row) => row.map(escapeCell).join(',')).join('\r\n') + '\r\n';
}

export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([BOM + content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const charCount = (text?: string) => (text || '').replace(/\s+/g, '').length;

const TYPE_LABEL: Record<string, string> = {
  dialogue: '台词',
  action: '动作',
  narration: '旁白',
  stage: '场景',
  audio: '音频',
  gameplay: '玩法',
};

export function csvDate(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

export function safeFileName(name: string): string {
  return (name || '未命名').replace(/[\\/:*?"<>|]/g, '_');
}

interface LineAt {
  script: Script;
  sceneIndex: number;
  sceneTitle: string;
  beatIndex: number;
  beatTitle: string;
  group: string;
  line: ScriptLine;
}

/** 按剧本顺序展开所有行，附带场次/分镜定位 */
function walkLines(scripts: Script[]): LineAt[] {
  const rows: LineAt[] = [];
  for (const script of scripts) {
    (script.scenes || []).forEach((scene, sceneIndex) => {
      (scene.beats || []).forEach((beat, beatIndex) => {
        const group = beat.branchGroup ? '分支' : beat.condition ? '条件' : '';
        for (const line of beat.lines || []) {
          rows.push({
            script,
            sceneIndex: sceneIndex + 1,
            sceneTitle: scene.title || '',
            beatIndex: beatIndex + 1,
            beatTitle: beat.title || '',
            group,
            line,
          });
        }
      });
    });
  }
  return rows;
}

/** 配音表：角色汇总 + 台词明细（同一份 CSV，两个区块） */
export function buildVoiceCsv(scripts: Script[], characters: Character[], wpm = 220): string {
  const rows = walkLines(scripts).filter((item) => item.line.type === 'dialogue');

  // 身份轨迹里的别名（影主 / 暗处的男人）也算「用过的显示名」，说话人写别名时归回真名
  const aliasToName = new Map<string, string>();
  for (const character of characters) {
    for (const identity of character.identities || []) {
      const name = (identity.name || '').trim();
      if (name && name !== character.name) aliasToName.set(name, character.name);
    }
  }

  const perCharacter = new Map<
    string,
    { lines: number; chars: number; scenes: Set<string>; displays: Set<string> }
  >();
  for (const character of characters) {
    perCharacter.set(character.name, {
      lines: 0,
      chars: 0,
      scenes: new Set(),
      displays: new Set(),
    });
  }
  for (const item of rows) {
    const rawSpeaker = item.line.speaker;
    const speaker = aliasToName.get(rawSpeaker) || rawSpeaker;
    if (!perCharacter.has(speaker)) {
      perCharacter.set(speaker, {
        lines: 0,
        chars: 0,
        scenes: new Set(),
        displays: new Set(),
      });
    }
    const bucket = perCharacter.get(speaker)!;
    bucket.lines += 1;
    bucket.chars += charCount(item.line.text);
    bucket.scenes.add(`${item.script.meta.title}:${item.sceneIndex}`);
    const usedDisplay = (item.line.display || (speaker !== rawSpeaker ? rawSpeaker : '')).trim();
    if (usedDisplay && usedDisplay !== speaker) bucket.displays.add(usedDisplay);
  }
  for (const script of scripts) {
    (script.scenes || []).forEach((scene, index) => {
      for (const name of scene.cast || []) {
        perCharacter.get(name)?.scenes.add(`${script.meta.title}:${index + 1}`);
      }
    });
  }

  const ordered = [...perCharacter.entries()].sort((a, b) => {
    if (b[1].lines !== a[1].lines) return b[1].lines - a[1].lines;
    return a[0].localeCompare(b[0], 'zh');
  });

  const summary: Array<Array<string | number>> = [
    ['角色汇总'],
    ['角色', '台词句数', '字数', '估计时长(分)', '出场场次', '曾用显示名'],
  ];
  for (const [name, stat] of ordered) {
    summary.push([
      name,
      stat.lines,
      stat.chars,
      stat.chars ? Math.round((stat.chars / wpm) * 10) / 10 : 0,
      stat.scenes.size,
      [...stat.displays].join('、'),
    ]);
  }

  const detail: Array<Array<string | number>> = [
    [],
    ['台词明细'],
    ['角色', '剧本', '场次', '分镜', '显示名', '括注', '正文', '字数', '音频'],
  ];
  for (const [name] of ordered) {
    for (const item of rows) {
      const rawSpeaker = item.line.speaker;
      const speaker = aliasToName.get(rawSpeaker) || rawSpeaker;
      if (speaker !== name) continue;
      detail.push([
        name,
        item.script.meta.title || '',
        `${item.sceneIndex} ${item.sceneTitle}`.trim(),
        `${item.beatIndex} ${item.beatTitle}`.trim(),
        item.line.display || (speaker !== rawSpeaker ? rawSpeaker : ''),
        item.line.cue || '',
        item.line.text || '',
        charCount(item.line.text),
        item.line.src || '',
      ]);
    }
  }

  return csvText([...summary, ...detail]);
}

/** 分镜表：一行一个分镜行，标注分支 / 条件 */
export function buildShotCsv(scripts: Script[]): string {
  const rows: Array<Array<string | number>> = [
    ['分镜表'],
    [
      '剧本',
      '场次序号',
      '场次标题',
      '分镜序号',
      '分镜标题',
      '分支/条件',
      '行序号',
      '类型',
      '说话人',
      '显示名',
      '括注',
      '正文',
      '字数',
      '音频',
    ],
  ];

  for (const script of scripts) {
    (script.scenes || []).forEach((scene, sceneIndex) => {
      (scene.beats || []).forEach((beat, beatIndex) => {
        const group = beat.branchGroup ? '分支' : beat.condition ? '条件' : '';
        (beat.lines || []).forEach((line, lineIndex) => {
          const empty =
            !(line.text || '').trim() &&
            !(line.cue || '').trim() &&
            !(line.display || '').trim() &&
            !line.src &&
            !line.gameplay;
          if (empty) return;
          rows.push([
            script.meta.title || '',
            sceneIndex + 1,
            scene.title || '',
            beatIndex + 1,
            beat.title || '',
            group,
            lineIndex + 1,
            TYPE_LABEL[line.type] || line.type,
            line.speaker || '',
            line.display || '',
            line.cue || '',
            line.text || '',
            charCount(line.text),
            line.src || '',
          ]);
        });
      });
    });
  }

  return csvText(rows);
}
