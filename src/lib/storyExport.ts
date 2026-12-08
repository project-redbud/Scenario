import type { Character, ProjectNode, Script, ScriptLine } from '../types';
import { fetchProjectCharacters, fetchScript } from './api';
import { groupBeats } from './utils';
import { GAMEPLAY_BY_KEY } from '../../shared/gameplay.js';

/**
 * 项目级「剧情导出」：面向阅读，而不是剧本格式。
 * 不带 SHOT / 类型标注，用【场次】【分镜】【分支】【条件】做导航，开头附角色档案。
 */

const GAMEPLAY_LABEL = GAMEPLAY_BY_KEY as Record<string, { label?: string }>;

function identityText(name: string, role: string): string {
  if (name && role && name !== role) return `${name} · ${role}`;
  return name || role;
}

function renderLine(line: ScriptLine): string {
  const text = (line.text || '').trim();
  const cue = (line.cue || '').trim();
  const display = (line.display || '').trim();

  if (line.type === 'dialogue') {
    if (!text) return '';
    const speaker = display || line.speaker || '？';
    return `**${speaker}**${cue ? `（${cue}）` : ''}：${text}`;
  }
  if (line.type === 'narration') {
    if (!text) return '';
    return `*${cue ? `${cue}：` : ''}${text}*`;
  }
  if (line.type === 'audio') {
    if (!text && !cue) return '';
    return `♪ ${text}${cue ? `（${cue}）` : ''}`.trim();
  }
  if (line.type === 'gameplay') {
    const meta = line.gameplay ? GAMEPLAY_LABEL[line.gameplay.kind] : undefined;
    const title = line.gameplay?.title?.trim();
    return `**【${meta?.label || '玩法'}${title ? ` · ${title}` : ''}】**`;
  }
  if (!text) return '';
  return cue ? `${text}（${cue}）` : text;
}

function renderScript(script: Script): string[] {
  const out: string[] = [`## 剧本 · ${script.meta.title || '未命名剧本'}`];
  if (script.meta.logline) out.push('', `> ${script.meta.logline}`);

  (script.scenes || []).forEach((scene, sceneIndex) => {
    out.push('', `### 【场次 ${sceneIndex + 1}】${scene.title || '未命名场景'}`);
    const meta: string[] = [];
    if (scene.time) meta.push(`时间：${scene.time}`);
    if (scene.location) meta.push(`地点：${scene.location}`);
    if (meta.length) out.push('', `> ${meta.join(' · ')}`);
    if (scene.cast?.length) out.push('>', `> 出场：${scene.cast.join('、')}`);
    if (scene.summary) out.push('', scene.summary);

    for (const group of groupBeats(scene.beats || [])) {
      const linesOf = (beat: (typeof group.items)[number]['beat']) =>
        beat.lines.map((line) => renderLine(line)).filter(Boolean);

      if (group.branch) {
        const names = group.items.map((item) => item.beat.title || '未命名分支');
        out.push('', `#### 【分支 · ${group.items.length} 支】${names.join(' / ')}`);
        for (const { beat } of group.items) {
          const rendered = linesOf(beat);
          if (!rendered.length) continue;
          out.push('', `##### 分支 · ${beat.title || '未命名分支'}`, ...rendered);
        }
        continue;
      }
      if (group.condition) {
        const beat = group.items[0].beat;
        const rendered = linesOf(beat);
        if (rendered.length) {
          out.push('', `#### 【条件】${beat.title || '条件'}`, ...rendered);
        }
        continue;
      }
      const beat = group.items[0].beat;
      const rendered = linesOf(beat);
      if (rendered.length) {
        out.push('', `#### 【分镜】${beat.title || '未命名分镜'}`, ...rendered);
      }
    }
  });

  return out;
}

export async function buildProjectStory(
  project: ProjectNode,
  characters: Character[],
): Promise<string> {
  const parts: string[] = [`# ${project.name}`];
  if (project.description) parts.push('', project.description);

  if (characters.length) {
    parts.push('', '## 角色档案');
    for (const character of characters) {
      const desc = character.desc?.trim();
      parts.push('', `- **${character.name}**${desc ? ` —— ${desc}` : ''}`);
      for (const identity of character.identities) {
        const text = identityText(identity.name, identity.role);
        if (text) parts.push(`  - ${text}`);
      }
    }
  }

  for (const entry of project.scripts) {
    let script: Script;
    try {
      script = await fetchScript(entry.id);
    } catch {
      parts.push('', `## 剧本 · ${entry.title}`, '', '（读取失败，已跳过）');
      continue;
    }
    const hasContent = (script.scenes || []).some((scene) =>
      (scene.beats || []).some((beat) =>
        (beat.lines || []).some(
          (line) => (line.text || '').trim() || line.gameplay || line.src,
        ),
      ),
    );
    if (!hasContent) continue;
    parts.push('', '---', '', ...renderScript(script));
  }

  return parts.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

export async function exportProjectStory(project: ProjectNode): Promise<void> {
  const characters = await fetchProjectCharacters(project.id)
    .then((data) => data.characters)
    .catch(() => []);
  const markdown = await buildProjectStory(project, characters);
  const safe = (project.name || '项目').replace(/[\\/:*?"<>|]/g, '_');
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safe}-剧情.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
