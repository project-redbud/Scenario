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

export type Route =
  | { name: 'overview' }
  | { name: 'characters' }
  | { name: 'scene'; id: string; beatId?: string };

export interface Stats {
  scenes: number;
  beats: number;
  lines: number;
  dialogue: number;
  narration: number;
  action: number;
  words: number;
}
