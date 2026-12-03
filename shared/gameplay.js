/**
 * 玩法卡定义（前端 / 服务端 / 解析器 / MCP 共用）
 *
 * 每种玩法有自己的字段，字段值一律是文本：
 * 写剧本时够用，序列化进文本也简单（`玩法胜利条件：击败全部敌人`）。
 * 多行字段在文本里会拆成多行同名前缀，解析时再拼回去。
 */

const field = (key, label, placeholder, multiline = false) => ({
  key,
  label,
  placeholder,
  multiline,
});

export const GAMEPLAY_TYPES = [
  {
    key: 'sandbox',
    label: '箱庭',
    en: 'SANDBOX',
    summary: '可自由探索的区域',
    color: '#0f9488',
    fields: [
      field('scope', '区域范围', '上城区三条街 · 可进入店铺 6 间'),
      field('goals', '探索目标', '找到诊所\n收集 3 份证词', true),
      field('interact', '可交互点', '告示板、流浪汉、自动贩卖机', true),
      field('exit', '离开条件', '拿到门禁卡 / 主动离开'),
    ],
  },
  {
    key: 'scene',
    label: '场景',
    en: 'SCENE',
    summary: '受限的局部空间',
    color: '#2f6feb',
    fields: [
      field('bounds', '空间限制', '只能在这一间审讯室内活动'),
      field('actions', '可行动作', '对话、查看档案、离开'),
      field('triggers', '触发点', '拿起录音笔 → 进入询问', true),
      field('exit', '离开条件', '对话结束 / 被带离'),
    ],
  },
  {
    key: 'battle',
    label: '战斗',
    en: 'BATTLE',
    summary: '以胜负为结果的战斗',
    color: '#c2410c',
    fields: [
      field('enemies', '敌方配置', '2 只影狼 + 1 名弓手', true),
      field('win', '胜利条件', '击败全部敌人 / 撑过 3 回合'),
      field('lose', '失败条件', '凌霜倒下'),
      field('terrain', '场地环境', '狭窄回廊，护栏可破坏'),
      field('reward', '奖励', '冰晶 ×3、好感 +1'),
    ],
  },
  {
    key: 'boss',
    label: 'BOSS战',
    en: 'BOSS',
    summary: '首领战',
    color: '#b91c1c',
    fields: [
      field('boss', '首领', '影主·夜阑'),
      field('phases', '阶段设计', '① 人形 · ② 影化 · ③ 濒死反扑', true),
      field('mechanics', '核心机制', '暗影标记叠满 3 层即秒杀', true),
      field('win', '胜利条件', '击破第三阶段'),
      field('lose', '失败条件', '队伍全灭'),
      field('reward', '奖励', '星盘碎片、解锁终章'),
    ],
  },
  {
    key: 'prepare',
    label: '整备',
    en: 'PREPARE',
    summary: '商店、装备、系统教学',
    color: '#b45309',
    fields: [
      field('mode', '功能类型', '商店 / 装备 / 教学'),
      field('goods', '商品或可装配', '冰系饰品、回复药、地图', true),
      field('tutorial', '教学要点', '首次进入时讲解装备词条', true),
      field('exit', '离开条件', '完成教学 / 关闭界面'),
    ],
  },
  {
    key: 'craft',
    label: '制作',
    en: 'CRAFT',
    summary: '按图示或工序完成的手工玩法',
    color: '#7c3aed',
    fields: [
      field('recipe', '图纸或配方', '冰晶护符图纸'),
      field('materials', '所需材料', '冰晶 ×2、银线 ×1、兽筋 ×1'),
      field('steps', '工序步骤', '熔炼 → 拉丝 → 镶嵌 → 冷却', true),
      field('judge', '成功判定', '每步 QTE 成功 ≥ 2 次'),
      field('output', '产出', '冰晶护符（品质按成功次数）'),
    ],
  },
  {
    key: 'arena',
    label: '擂台',
    en: 'ARENA',
    summary: '有额外判定条件的战斗',
    color: '#be123c',
    fields: [
      field('opponent', '对手', '擂主·赤霄'),
      field('base', '基础胜负', '三局两胜'),
      field('extra', '额外判定', '禁用道具、不得离开擂台边线', true),
      field('score', '评分规则', '剩余血量 + 连击数计入评分', true),
      field('reward', '奖励', '擂主腰带、声望 +5'),
    ],
  },
  {
    key: 'maze',
    label: '迷宫',
    en: 'MAZE',
    summary: '回廊式探索空间',
    color: '#4f46e5',
    fields: [
      field('floors', '层数或区域', '地下三层 · 每层 6 个房间'),
      field('layout', '路线结构', '环状回廊 + 中庭捷径', true),
      field('traps', '机关陷阱', '落石、镜像分身、毒雾', true),
      field('exit', '出口条件', '集齐 3 枚钥匙 / 找到隐藏门'),
    ],
  },
  {
    key: 'inquiry',
    label: '询问',
    en: 'INQUIRY',
    summary: '问答节点',
    color: '#15803d',
    fields: [
      field('subject', '提问对象', '苏晚 / 守卫'),
      field('questions', '问题列表', '那天晚上你在哪？\n你认识 K-07 吗？', true),
      field('options', '选项与判定', '如实回答 / 回避 / 反问（需证据）', true),
      field('outcome', '结果影响', '拿到证词 → 解锁指认；失败则信任 -1', true),
    ],
  },
  {
    key: 'reward',
    label: '奖励',
    en: 'REWARD',
    summary: '直接发放游戏奖励',
    color: '#a16207',
    fields: [
      field('content', '奖励内容', '结晶 ×500\n稀有图纸 ×1\n好感 +2', true),
      field('condition', '奖励条件', '完成本场战斗 / 首次进入据点 / 收集 3 份证词', true),
      field('delivery', '发放方式', '结算后自动发放 / 与 NPC 对话领取'),
      field('note', '备注', '仅首次发放，不可重复领取'),
    ],
  },
];

export const GAMEPLAY_BY_KEY = Object.fromEntries(GAMEPLAY_TYPES.map((type) => [type.key, type]));

export const GAMEPLAY_BY_LABEL = Object.fromEntries(
  GAMEPLAY_TYPES.map((type) => [type.label, type]),
);

export const GAMEPLAY_KEYS = GAMEPLAY_TYPES.map((type) => type.key);

/** 新建一张空玩法卡 */
export function emptyGameplay(kind) {
  return { kind, title: '', params: {} };
}

/** 类型显示名；未知类型返回空串 */
export function gameplayLabel(gameplay) {
  const type = gameplay && GAMEPLAY_BY_KEY[gameplay.kind];
  return type ? type.label : '';
}

/** 已填写的字段（保持定义顺序） */
export function gameplayFields(gameplay) {
  const type = gameplay && GAMEPLAY_BY_KEY[gameplay.kind];
  if (!type) return [];
  return type.fields
    .map((item) => ({ ...item, value: String(gameplay.params?.[item.key] || '').trim() }))
    .filter((item) => item.value);
}

/** 稳定签名：字段按键排序，用于合并 / 差分比较 */
export function gameplaySignature(gameplay) {
  if (!gameplay || !GAMEPLAY_BY_KEY[gameplay.kind]) return '';
  return [
    gameplay.kind,
    gameplay.title || '',
    ...Object.keys(gameplay.params || {})
      .sort()
      .map((key) => `${key}=${gameplay.params[key]}`),
  ].join('\u0001');
}

/** 一行摘要：战斗 · 第一波 */
export function gameplaySummary(gameplay) {
  const type = gameplay && GAMEPLAY_BY_KEY[gameplay.kind];
  if (!type) return '';
  return gameplay.title ? `${type.label} · ${gameplay.title}` : type.label;
}

/** 两个玩法块之间的差异，用于历史对比 */
export function gameplayDiffText(prev, next) {
  const before = prev && GAMEPLAY_BY_KEY[prev.kind];
  const after = next && GAMEPLAY_BY_KEY[next.kind];
  if (!before || !after || prev.kind !== next.kind) {
    return `${gameplaySummary(prev) || '—'} → ${gameplaySummary(next) || '—'}`;
  }
  const parts = [];
  if ((prev.title || '') !== (next.title || '')) {
    parts.push(`标题 ${prev.title || '—'} → ${next.title || '—'}`);
  }
  for (const field of after.fields) {
    const a = String(prev.params?.[field.key] || '').trim();
    const b = String(next.params?.[field.key] || '').trim();
    if (a !== b) parts.push(`${field.label} ${a || '—'} → ${b || '—'}`);
  }
  return parts.join('；') || gameplaySummary(next);
}

/** 按标签找字段定义（解析文本用） */
export function gameplayFieldByLabel(kind, label) {
  const type = GAMEPLAY_BY_KEY[kind];
  if (!type) return null;
  return type.fields.find((item) => item.label === label) || null;
}
