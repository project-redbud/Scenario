export type LineType = 'stage' | 'action' | 'dialogue' | 'narration' | 'audio' | 'gameplay';

export interface ScriptLine {
  id: string;
  type: LineType;
  speaker: string;
  /** 防剧透模式下替代真名显示的称呼（别名 / 代号 / 声音）；留空则显示真名 */
  display: string;
  cue: string;
  text: string;
  /** 音频行：音频地址（/api/audio/xxx 或外链）；留空表示只写提示、不绑定文件 */
  src?: string;
  /** 玩法行：类型 + 参数，一场里可以出现多次，中间可穿插对话 */
  gameplay?: Gameplay;
}

export interface Beat {
  id: string;
  title: string;
  /** 分支分组：同一组内的分镜是并列分支，阅读时折叠，标题即分支名 */
  branchGroup?: string;
  /** 条件分镜：满足条件才播放，阅读时折叠，标题即条件 */
  condition?: boolean;
  lines: ScriptLine[];
}

export type GameplayKind =
  | 'sandbox'
  | 'scene'
  | 'battle'
  | 'boss'
  | 'prepare'
  | 'craft'
  | 'arena'
  | 'maze'
  | 'inquiry'
  | 'reward';

/** 玩法块：类型 + 参数，字段随类型变化 */
export interface Gameplay {
  kind: GameplayKind;
  /** 卡片标题 / 关卡名，可留空 */
  title: string;
  /** 类型专属字段，key 见 shared/gameplay.js */
  params: Record<string, string>;
}

export interface Scene {
  id: string;
  title: string;
  location: string;
  time: string;
  summary: string;
  cast: string[];
  /** 本场身份：name -> 这一场里的身份（覆盖角色档案里的基础身份，不写回档案） */
  castRoles?: Record<string, string>;
  beats: Beat[];
}

/** 角色在剧情某一阶段的称呼与身份 */
export interface Identity {
  id: string;
  /** 这一阶段被称作什么：真名、化名、代号、只闻其声的称呼 */
  name: string;
  /** 身份 / 定位，例如「伪装：转学生」「暗影组织执行者」 */
  role: string;
  /** 备注：谁知道、何时揭示、为何不能暴露 */
  note: string;
}

export interface Character {
  id: string;
  name: string;
  color: string;
  desc: string;
  /** 身份轨迹，按剧情先后排列 */
  identities: Identity[];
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
  /** 移入归档的时间；有值时不出现在工作区，可在归档页恢复 */
  archivedAt?: string;
  stats: ScriptStats;
}

export type RelationDirection = 'directed' | 'symmetric' | 'mutual';

export interface RelationEvidence {
  kind: 'scene' | 'line' | 'note';
  scriptId: string;
  sceneId: string;
  lineId: string;
  note: string;
}

export interface Relation {
  id: string;
  from: string;
  to: string;
  /** 关系类型 key，见 lib/relations.ts 的注册表 */
  type: string;
  direction: RelationDirection;
  /** 亲疏 / 强度 0-100 */
  strength: number;
  /** 置信度 0-1 */
  confidence: number;
  evidence: RelationEvidence[];
  note: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CooccurrencePair {
  a: string;
  b: string;
  nameA: string;
  nameB: string;
  count: number;
  scenes: Array<{ scriptId: string; scriptTitle: string; sceneId: string; sceneTitle: string }>;
}

export interface ProjectNode {
  /** 项目级角色关系（有向、带类型、可重边） */
  relations?: Relation[];
  /** 项目级角色档案（列表接口会带回来；详情用于预览） */
  characters?: Character[];
  id: string;
  name: string;
  description: string;
  status: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  scripts: ScriptSummary[];
}

export interface SiteNode {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  projects: ProjectNode[];
}

export interface Library {
  version: number;
  updatedAt: string;
  sites: SiteNode[];
}

export interface TrashCounts {
  projects?: number;
  scripts?: number;
  scenes?: number;
  words?: number;
}

export interface TrashItem {
  kind: 'site' | 'project' | 'script';
  id: string;
  name: string;
  archivedAt: string;
  /** 上级名称，例如 ["天象宇宙", "第一章 · 天象楼"] */
  path: string[];
  counts: TrashCounts;
  /** 剧本项：磁盘上保留的历史版本份数 */
  backups?: number;
}

export type Route =
  | { name: 'sites' }
  | { name: 'lore'; entryId?: string }
  | { name: 'trash' }
  | { name: 'site'; siteId: string }
  | { name: 'project'; projectId: string; view?: 'characters' }
  | {
      name: 'script';
      scriptId: string;
      view: 'overview' | 'scene' | 'characters' | 'print';
      sceneId?: string;
      beatId?: string;
      /** 链接里的 ?line=：打开后滚动并闪烁这一行 */
      focus?: string;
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

/* ---------------- 设定集 ---------------- */

export interface LoreWikiRef {
  page: string;
  /** 词条是重定向时，解析后的目标词条 */
  target?: string;
  baseUrl: string;
  revisionId?: number | null;
  fetchedAt: string;
}

export interface LoreEntry {
  id: string;
  title: string;
  source: 'wiki' | 'local';
  body: string;
  tags: string[];
  wiki?: LoreWikiRef;
  createdAt: string;
  updatedAt: string;
}

export interface WikiStatus {
  configured: boolean;
  baseUrl: string;
  siteRoot: string;
  username: string;
  hasPassword: boolean;
  loggedIn: boolean;
  user: string;
  checkedAt: string;
}

export interface WikiSearchResult {
  title: string;
  snippet: string;
}
