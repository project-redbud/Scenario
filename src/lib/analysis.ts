import type { Character, Scene, Script } from '../types';

/** 项目里按 id 拉下来的剧本（Script 本身不含 id，id 就是文件名） */
export type ScriptWithId = Script & { id: string };

/** 语速（字 / 分钟），存 localStorage，配音表与体检共用 */
export function getSpeechRate(): number {
  const raw = Number(localStorage.getItem('scenario:wpm'));
  return Number.isFinite(raw) && raw >= 60 && raw <= 600 ? raw : 220;
}

export function setSpeechRate(value: number): void {
  const next = Math.min(600, Math.max(60, Math.round(value)));
  localStorage.setItem('scenario:wpm', String(next));
}

export const charCount = (text?: string) => (text || '').replace(/\s+/g, '').length;

export function estimateMinutes(chars: number, wpm = getSpeechRate()): number {
  if (!chars) return 0;
  return Math.round((chars / wpm) * 10) / 10;
}

export type IssueSeverity = 'error' | 'warn';

export interface Issue {
  id: string;
  severity: IssueSeverity;
  kind: string;
  title: string;
  detail: string;
  scriptId: string;
  scriptTitle: string;
  sceneId: string;
  sceneTitle: string;
  sceneIndex: number;
  beatId?: string;
  beatTitle?: string;
  lineId?: string;
  lineIndex?: number;
}

const MAX_LINE_CHARS = 120;

/**
 * 剧本体检：项目内全部剧本 + 角色档案。
 * 规则刻意保守——只报「几乎肯定是问题」的，避免噪音。
 */
export function auditProject(scripts: ScriptWithId[], characters: Character[]): Issue[] {
  const issues: Issue[] = [];
  const archive = new Map(characters.map((character) => [character.name, character]));
  const speakerNames = new Set<string>();
  const castNames = new Set<string>();
  const linesByName = new Map<string, number>();
  let order = 0;
  const push = (issue: Omit<Issue, 'id'>) => {
    issues.push({ ...issue, id: `issue-${order++}` });
  };

  for (const script of scripts) {
    const scriptTitle = script.meta.title || '未命名剧本';
    (script.scenes || []).forEach((scene, sceneIndex) => {
      const sceneTitle = scene.title || '未命名场次';
      for (const name of scene.cast || []) {
        castNames.add(name);
        if (!archive.has(name)) {
          push({
            severity: 'error',
            kind: 'cast-unknown',
            title: '出场人物不在角色档案',
            detail: `场次「${sceneTitle}」的出场里有「${name}」，项目角色档案里没有这个名字`,
            scriptId: script.id,
            scriptTitle,
            sceneId: scene.id,
            sceneTitle,
            sceneIndex: sceneIndex + 1,
          });
        }
      }

      const beatTitles = new Map<string, number>();
      let dialogueInScene = 0;

      (scene.beats || []).forEach((beat, beatIndex) => {
        const beatTitle = beat.title || '未命名分镜';
        const lines = beat.lines || [];
        if (!lines.length) {
          push({
            severity: 'warn',
            kind: 'empty-beat',
            title: '空分镜',
            detail: `「${sceneTitle}」里的分镜「${beatTitle}」没有任何行`,
            scriptId: script.id,
            scriptTitle,
            sceneId: scene.id,
            sceneTitle,
            sceneIndex: sceneIndex + 1,
            beatId: beat.id,
            beatTitle,
            lineIndex: beatIndex + 1,
          });
        }
        const key = beatTitle.trim();
        if (key) beatTitles.set(key, (beatTitles.get(key) || 0) + 1);

        lines.forEach((line, lineIndex) => {
          const text = line.text || '';
          if (line.type === 'dialogue') {
            dialogueInScene += 1;
            const speaker = line.speaker.trim();
            if (speaker) {
              speakerNames.add(speaker);
              linesByName.set(speaker, (linesByName.get(speaker) || 0) + 1);
              if (!archive.has(speaker)) {
                push({
                  severity: 'error',
                  kind: 'speaker-unknown',
                  title: '说话人不在角色档案',
                  detail: `「${speaker}」说了「${text.slice(0, 18)}${text.length > 18 ? '…' : ''}」，但项目角色档案里没有这个名字`,
                  scriptId: script.id,
                  scriptTitle,
                  sceneId: scene.id,
                  sceneTitle,
                  sceneIndex: sceneIndex + 1,
                  beatId: beat.id,
                  beatTitle,
                  lineId: line.id,
                  lineIndex: lineIndex + 1,
                });
              }
            }
          }

          if (line.type === 'audio' && !line.src) {
            push({
              severity: 'warn',
              kind: 'audio-missing-src',
              title: '音频提示没有文件',
              detail: `「${text || line.cue || '音频行'}」没有绑定音频地址`,
              scriptId: script.id,
              scriptTitle,
              sceneId: scene.id,
              sceneTitle,
              sceneIndex: sceneIndex + 1,
              beatId: beat.id,
              beatTitle,
              lineId: line.id,
              lineIndex: lineIndex + 1,
            });
          }

          const display = (line.display || '').trim();
          if (display && line.type === 'dialogue') {
            const character = archive.get(line.speaker.trim());
            const known = (character?.identities || []).some(
              (identity) => identity.name.trim() === display,
            );
            if (character && !known) {
              push({
                severity: 'warn',
                kind: 'display-unknown',
                title: '显示名没有对应身份',
                detail: `「${line.speaker}」的这句显示为「${display}」，但身份轨迹里没有这条称呼`,
                scriptId: script.id,
                scriptTitle,
                sceneId: scene.id,
                sceneTitle,
                sceneIndex: sceneIndex + 1,
                beatId: beat.id,
                beatTitle,
                lineId: line.id,
                lineIndex: lineIndex + 1,
              });
            }
          }

          if (charCount(text) > MAX_LINE_CHARS) {
            push({
              severity: 'warn',
              kind: 'line-too-long',
              title: '单句过长',
              detail: `这句 ${charCount(text)} 字（超过 ${MAX_LINE_CHARS} 字），配音可能要拆分`,
              scriptId: script.id,
              scriptTitle,
              sceneId: scene.id,
              sceneTitle,
              sceneIndex: sceneIndex + 1,
              beatId: beat.id,
              beatTitle,
              lineId: line.id,
              lineIndex: lineIndex + 1,
            });
          }
        });
      });

      for (const [title, count] of beatTitles) {
        if (count < 2) continue;
        push({
          severity: 'warn',
          kind: 'duplicate-beat',
          title: '分镜重名',
          detail: `「${sceneTitle}」里有 ${count} 个分镜都叫「${title}」`,
          scriptId: script.id,
          scriptTitle,
          sceneId: scene.id,
          sceneTitle,
          sceneIndex: sceneIndex + 1,
        });
      }

      if (dialogueInScene > 0 && (scene.cast || []).length === 0) {
        push({
          severity: 'warn',
          kind: 'cast-empty',
          title: '场次没有列出出场',
          detail: `「${sceneTitle}」有 ${dialogueInScene} 句台词，但场次出场为空`,
          scriptId: script.id,
          scriptTitle,
          sceneId: scene.id,
          sceneTitle,
          sceneIndex: sceneIndex + 1,
        });
      }
    });
  }

  for (const character of characters) {
    const lines = linesByName.get(character.name) || 0;
    if (lines > 0 || castNames.has(character.name)) continue;
    push({
      severity: 'warn',
      kind: 'character-unused',
      title: '角色从未出场',
      detail: `「${character.name}」在项目里没有任何台词，也不在任何场次的出场名单里`,
      scriptId: '',
      scriptTitle: '',
      sceneId: '',
      sceneTitle: '',
      sceneIndex: 0,
    });
  }

  const severityRank = { error: 0, warn: 1 };
  return issues.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      a.scriptTitle.localeCompare(b.scriptTitle, 'zh'),
  );
}

export interface MatrixColumn {
  key: string;
  scriptId: string;
  scriptTitle: string;
  sceneId: string;
  sceneTitle: string;
  index: number;
}

export interface Matrix {
  columns: MatrixColumn[];
  rows: Array<{ character: Character; total: number; cells: number[] }>;
}

/** 角色 × 场次矩阵：每格是该角色在该场的台词数 */
export function buildMatrix(scripts: ScriptWithId[], characters: Character[]): Matrix {
  const columns: MatrixColumn[] = [];
  const counters = new Map<string, number>();

  for (const script of scripts) {
    (script.scenes || []).forEach((scene, sceneIndex) => {
      const key = `${script.id}:${scene.id}`;
      columns.push({
        key,
        scriptId: script.id,
        scriptTitle: script.meta.title || '',
        sceneId: scene.id,
        sceneTitle: scene.title || `第 ${sceneIndex + 1} 场`,
        index: sceneIndex + 1,
      });
      for (const beat of scene.beats || []) {
        for (const line of beat.lines || []) {
          if (line.type !== 'dialogue' || !line.speaker) continue;
          const cellKey = `${line.speaker}\u0000${key}`;
          counters.set(cellKey, (counters.get(cellKey) || 0) + 1);
        }
      }
    });
  }

  const rows = characters
    .map((character) => {
      const cells = columns.map(
        (column) => counters.get(`${character.name}\u0000${column.key}`) || 0,
      );
      const total = cells.reduce((sum, value) => sum + value, 0);
      return { character, total, cells };
    })
    .sort((a, b) => b.total - a.total || a.character.name.localeCompare(b.character.name, 'zh'));

  return { columns, rows };
}

/** 场次时长：台词 + 动作/旁白字数，按语速估算 */
export function sceneMinutes(scene: Scene, wpm = getSpeechRate()): number {
  let chars = 0;
  for (const beat of scene.beats || []) {
    for (const line of beat.lines || []) {
      chars += charCount(line.text);
    }
  }
  return estimateMinutes(chars, wpm);
}

export function scriptMinutes(script: Script, wpm = getSpeechRate()): number {
  let chars = 0;
  for (const scene of script.scenes || []) {
    for (const beat of scene.beats || []) {
      for (const line of beat.lines || []) chars += charCount(line.text);
    }
  }
  return estimateMinutes(chars, wpm);
}
