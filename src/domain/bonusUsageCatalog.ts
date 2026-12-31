/**
 * 文明与团队加成附加工具覆盖声明目录（issue 2623）。
 * 严格保持零运行时导入，供构建期 bonusSimEval.ts 与轻量运行时 bonusUsage.ts 同源消费。
 */
import type { BonusUsageLine } from './bonusUsage';
import type { CivBonusEnt } from './civBonus';

export const EXTRA_TOOL_ZH = {
  duel2d: '单位 PK（二维）',
  production: '持续生产',
  supply: '持续生产供给',
  garrison: '建筑驻军火力',
  garrisonHeal: '建筑驻军回血',
  buildingCost: '建筑折后造价',
  ecoPayoff: '经济科技收益',
  market: '市场买卖',
  sandboxFree: '沙盘（自由推演）',
  earlyAge: '提前时代解锁',
  formations: '阵容推荐',
} as const;

type ExtraTool = keyof typeof EXTRA_TOOL_ZH;
type CatalogTool = ExtraTool | 'sim';

export interface ExtraUsageEntry {
  readonly tool: CatalogTool;
  readonly on: boolean;
  readonly note: string;
  readonly href?: string;
  readonly partial?: true;
}

/** 仅在开局采集模型与构建期求值中补齐的三条文明采集科技（issue 2623）。 */
export const EXTRA_ECO_TECHS: Readonly<Record<string, readonly number[]>> = {
  'Britons-0': [383],
  'Franks-0': [524],
  'Mongols-0': [389],
};

const SIM_TOOL_NAME = '沙盘（开局模拟）';
const DUEL_2D_REGEN_TAIL = '静态对照未计入';
const TEAM_PROD_NOTE = '1v1 本方常驻生效，训练耗时按对应建筑速率缩短';
const EARLY_AGE_NOTE = '生产与费用、单位 PK、科技模拟器与沙盘均按提前时代开放计算';

const EARLY_AGE_ENTRY: readonly ExtraUsageEntry[] = [{ tool: 'earlyAge', on: true, note: EARLY_AGE_NOTE }];
const TEAM_PROD_ENTRY: readonly ExtraUsageEntry[] = [{ tool: 'production', on: true, note: TEAM_PROD_NOTE }];

export const EXTRA_USAGE: Readonly<Record<string, readonly ExtraUsageEntry[]>> = {
  'Franks-0': [{ tool: 'supply', on: true, note: '浆果采集速度 +15% 计入食物供给估算' }],
  'Britons-0': [{ tool: 'supply', on: true, note: '牧羊采集速度 +25% 计入食物供给估算' }],
  'Mongols-0': [{ tool: 'supply', on: true, note: '打猎采集速度 +40% 计入食物供给估算' }],
  'Bengalis-4': [{ tool: 'duel2d', on: true, note: `二维推演（含单挑、群战与混编）按每分钟恢复 15 生命值计算船舰，${DUEL_2D_REGEN_TAIL}` }],
  'Georgians-2': [{ tool: 'duel2d', on: true, note: `二维推演（含单挑、群战与混编）按每分钟恢复 2/8/14 生命值计算骑乘单位，${DUEL_2D_REGEN_TAIL}` }],
  'Poles-1': [{ tool: 'duel2d', on: true, note: `二维推演（含单挑、群战与混编）按每分钟恢复 10/15/20 生命值计算村民，${DUEL_2D_REGEN_TAIL}` }],
  'Wu-1': [{ tool: 'duel2d', on: true, note: `二维推演（含单挑、群战与混编）按每分钟恢复 10/15/30 生命值计算步兵，${DUEL_2D_REGEN_TAIL}` }],
  'Georgians-1': [{ tool: 'duel2d', on: true, note: `开启高地环境时，二维推演（含单挑、群战与混编）按高地受击伤害 -15% 计算，${DUEL_2D_REGEN_TAIL}` }],
  'Tatars-1': [{ tool: 'duel2d', on: true, note: `开启高地环境时，二维推演（含单挑、群战与混编）按高地输出伤害 +25% 计算，${DUEL_2D_REGEN_TAIL}` }],
  'Jurchens-4': [{ tool: 'duel2d', on: true, note: `二维推演按友军远程溅射伤害 -50% 计算，${DUEL_2D_REGEN_TAIL}` }],
  'Spanish-4': [{ tool: 'duel2d', on: true, note: `二维推演计入炮舰追踪移动目标，${DUEL_2D_REGEN_TAIL}` }],
  'Saxons-0': [
    { tool: 'supply', on: true, note: '磨坊、伐木场或采矿场每建成 1 座，返 10 石料和 35 食物。在多元供给中设置建成节奏。' },
    { tool: 'sim', on: false, note: '未计入资源点建成返还。' },
  ],
  'Saxons-1': [
    { tool: 'production', on: true, note: '已控 0–4 座城镇中心或城堡影响徒步士兵单价，训练总价与阵容推荐也计入。' },
    { tool: 'sim', on: false, note: '未计入已控建筑折扣。' },
    { tool: 'duel2d', on: false, note: '战损费用未计入已控建筑折扣。' },
  ],
  'Saxons-2': [
    { tool: 'garrison', on: true, note: '城堡时代起塔楼与城堡基础箭矢按 +100% 计算', href: '/building/82?civ=Saxons&tab=garrison' },
    { tool: 'duel2d', on: true, note: '混编防御建筑火力同步按双倍基础箭矢计算' },
  ],
  'Portuguese-2': [{ tool: 'supply', on: true, note: '帝王时代可勾选大商站，按 20 人口与四资源持续产出计入' }],
  'Franks-3': [
    { tool: 'buildingCost', on: true, note: '城堡在城堡/帝王时代石料折后价 -15/25%', href: '/building/82?civ=Franks' },
    { tool: 'sandboxFree', on: true, note: '自由推演规划城堡时按对应时代折后石料扣费' },
  ],
  'Armenians-2': EARLY_AGE_ENTRY,
  'Bohemians-4': EARLY_AGE_ENTRY,
  'Burgundians-2': EARLY_AGE_ENTRY,
  'Cumans-3': EARLY_AGE_ENTRY,
  'Jurchens-2': EARLY_AGE_ENTRY,
  'Persians-2': EARLY_AGE_ENTRY,
  'Armenians-4': [{ tool: 'duel2d', on: true, partial: true, note: '箭船系额外副炮弹在静态对照、快速解析与二维推演均已计入；德罗蒙战舰未建模' }],
  'Britons-team': TEAM_PROD_ENTRY,
  'Celts-team': TEAM_PROD_ENTRY,
  'Goths-team': TEAM_PROD_ENTRY,
  'Huns-team': TEAM_PROD_ENTRY,
  'Lithuanians-team': TEAM_PROD_ENTRY,
  'Bohemians-team': [{ tool: 'production', on: true, note: '1v1 本方常驻生效，市场贸易车训练速率按 +80% 计入' }],
  'Portuguese-team': [{ tool: 'ecoPayoff', on: true, note: '1v1 本方常驻生效，经济科技研究耗时按 +25% 速率缩短' }],
  'Poles-2': [
    { tool: 'supply', on: true, note: '采石副产黄金比例计入持续生产供给' },
    { tool: 'sandboxFree', on: true, note: '自由推演安排采石时同步计入副产黄金' },
  ],
  'Georgians-3': [
    { tool: 'supply', on: true, note: '勾选强化教堂光环后，对应资源村民工作效率按 +10% 计入' },
    { tool: 'sim', on: false, note: '经典开局模板未建模强化教堂光环' },
  ],
  'Vietnamese-3': [{ tool: 'production', on: true, note: '帝王时代自动免费生效征招训练提速' }],
  'Muisca-1': [{ tool: 'buildingCost', on: true, partial: true, note: '聚落木材折后价 -33%；治疗附近单位未建模', href: '/building/2556?civ=Muisca' }],
  'Malay-3': [
    { tool: 'buildingCost', on: true, note: '养鱼场木材折后价 -33%', href: '/building/199?civ=Malay' },
    { tool: 'supply', on: false, note: '养鱼场食物储量 +200% 与续建省木未计入持续生产供给' },
  ],
  'Byzantines-3': [{ tool: 'sandboxFree', on: true, note: '自由推演规划帝王时代时按 -33% 费用扣费' }],
  'Teutons-4': [
    { tool: 'garrisonHeal', on: true, note: '城堡时代起自动按免费草药计算驻军回血' },
    { tool: 'garrison', on: true, note: '建筑驻军默认勾选免费草药；近射孔未自动生效', href: '/building/82?civ=Teutons&tab=garrison' },
  ],
  'Cumans-0': [
    { tool: 'sandboxFree', on: true, note: '自由推演支持封建时代规划额外城镇中心，按 270 秒工期施工' },
    { tool: 'sim', on: false, note: '经典 8 套单城镇中心模板未涉及封建多城镇中心' },
  ],
  'Goths-4': [
    { tool: 'formations', on: true, note: '帝王稳态人口上限按 210 人口与 190 村民上限计入' },
    { tool: 'sim', on: false, note: '沙盘开局模拟人口上限仍封顶 200 人口，未计入' },
  ],
  'Chinese-team': [{ tool: 'formations', on: true, note: '1v1 本方常驻生效，帝王稳态农田补种按单田食物 +10% 计入' }],
  'Sicilians-1': [{ tool: 'formations', on: true, note: '帝王稳态农田补种按农田升级食物储量 +125% 计入木耗估算' }],
  'Gurjaras-1': [{ tool: 'supply', on: true, note: '可在持续生产供给中按磨坊驻畜数量估算被动食物产出' }],
  'Mapuche-1': [{ tool: 'production', on: true, note: '长矛兵系与掷矛手可在聚落按对应训练耗时计算' }],
  'Khitans-0': [
    { tool: 'formations', on: true, partial: true, note: '帝王稳态补种木耗按 110 木材 / 1035 食物计入；产食速率暂按农田代理' },
    { tool: 'sandboxFree', on: true, partial: true, note: '自由推演稳态补种木耗按各时代 345/460/690/1035 食物计入；排产与产食速率暂按农田代理' },
    { tool: 'sim', on: false, note: '经典开局模板与双牧民稳态产食速率未建模' },
  ],
  'Khitans-3': EARLY_AGE_ENTRY,
  'Khmer-1': [{ tool: 'supply', on: true, note: '持续生产供给按高棉农田免回仓效率计算食物产出' }],
  'Koreans-0': [{ tool: 'sandboxFree', on: true, note: '自由推演安排采石时按 +20% 速率计算' }],
  'Turks-2': [{ tool: 'sandboxFree', on: true, note: '自由推演到达帝王时代时化学免费生效' }],
  'Saracens-0': [{ tool: 'market', on: true, note: '市场买卖默认按 5% 交易税率报价' }],
};

function defaultHref(tool: CatalogTool, civ: string): string | undefined {
  const enc = encodeURIComponent(civ);
  switch (tool) {
    case 'duel2d':
      return '/duel';
    case 'production':
    case 'supply':
    case 'earlyAge':
      return `/production?civ=${enc}`;
    case 'garrisonHeal':
      return `/building/82?tab=garrison&gmode=heal&civ=${enc}&age=3`;
    case 'ecoPayoff':
      return `/eco-payoff?civ=${enc}`;
    case 'market':
      return '/market';
    case 'sandboxFree':
      return `/sandbox?civ=${enc}`;
    case 'formations':
      return '/formations';
    default:
      return undefined;
  }
}

export function extraUsageLines(b: CivBonusEnt): BonusUsageLine[] {
  const entries = EXTRA_USAGE[b.id];
  if (!entries) return [];
  return entries.map((e) => {
    const href = e.href ?? defaultHref(e.tool, b.civ);
    return {
      tool: e.tool,
      name: e.tool === 'sim' ? SIM_TOOL_NAME : EXTRA_TOOL_ZH[e.tool],
      on: e.on,
      note: e.note,
      ...(href ? { href } : {}),
      ...(e.partial ? { partial: true } : {}),
    };
  });
}
