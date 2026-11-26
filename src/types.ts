export type LineType = 'stage' | 'action' | 'dialogue' | 'narration';

export interface ScriptLine {
  id: string;
  type: LineType;
  speaker: string;
  cue: string;
  text: string;
}

export interface Beat {
  id: string;
  title: string;
  lines: ScriptLine[];
}

export interface Scene {
  id: string;
  title: string;
  location: string;
  time: string;
  summary: string;
  cast: string[];
  beats: Beat[];
}

export interface Character {
  id: string;
  name: string;
  role: string;
  color: string;
  desc: string;
}

export interface Meta {
  title: string;
  subtitle: string;
  logline: string;
  author: string;
  updatedAt: string;
}

export interface Script {
  meta: Meta;
  characters: Character[];
  scenes: Scene[];
}

/* ---------------- 站点 / 项目 / 剧本 ---------------- */

export interface ScriptStats {
  scenes: number;
  beats: number;
  lines: number;
  dialogue?: number;
  words: number;
}

export interface ScriptSummary {
  id: string;
  title: string;
  subtitle: string;
  createdAt: string;
  updatedAt: string;
  stats: ScriptStats;
}

export interface ProjectNode {
  id: string;
  name: string;
  description: string;
  status: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  scripts: ScriptSummary[];
}

export interface SiteNode {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  projects: ProjectNode[];
}

export interface Library {
  version: number;
  updatedAt: string;
  sites: SiteNode[];
}

export type Route =
  | { name: 'sites' }
  | { name: 'site'; siteId: string }
  | { name: 'project'; projectId: string }
  | {
      name: 'script';
      scriptId: string;
      view: 'overview' | 'scene' | 'characters';
      sceneId?: string;
      beatId?: string;
    };

export interface Stats {
  scenes: number;
  beats: number;
  lines: number;
  dialogue: number;
  narration: number;
  action: number;
  words: number;
}
