import { unitCountLabel } from '../utils/unitCountLabel';
import type { IconName } from '../ui/Icon';

export interface SectionSubgroupDef {
  readonly key: string;
  readonly title: string;
  readonly keys: readonly string[];
}

export const SECTION_GROUPS = [
  { key: 'combat', title: '战斗模拟', desc: '单位对战、满科属性、拆建筑与驻军回血。', order: ['duel', 'simulator', 'siege', 'garrison-healing'] },
  {
    key: 'economy',
    title: '经济与建造',
    desc: '沙盘推演、产能配比、科技回本、施工、圣物与市场。',
    order: ['sandbox', 'production', 'eco-payoff', 'construction', 'relic-income', 'market'],
    subgroups: [
      { key: 'capacity', title: '沙盘与产能', keys: ['sandbox', 'production', 'eco-payoff'] },
      { key: 'build-gold', title: '建造与金流', keys: ['construction', 'relic-income', 'market'] },
    ] as readonly SectionSubgroupDef[],
  },
  {
    key: 'reference',
    title: '资料与对比',
    desc: '对照文明差异与能力评估，查文明、单位、建筑、科技、加成与地图。',
    order: ['compare', 'dashboard', 'civs', 'units', 'buildings', 'techs', 'maps', 'bonuses'],
  },
] as const;
export type SectionGroup = (typeof SECTION_GROUPS)[number]['key'];

/** 全局搜索空态直达的高频页面（Issue 1282），名称与图标均从 PAGES 单源派生。 */
export const SEARCH_QUICK_KEYS = ['sandbox', 'duel', 'production', 'simulator', 'compare', 'civs'] as const;

/** 首页核心入口 01-04 的 UX 选择顺序；路径、名称、图标和说明仍全部由 PAGES 单源派生（issue 1777）。 */
export const HOME_CORE_KEYS = ['civs', 'units', 'production', 'compare'] as const;

/** 懒加载页面组件 id。真正的 import() 在 src/app/pageRegistry.tsx（shared 不能引用 features）。 */
export const LAZY_COMPONENTS = [
  'CivList',
  'CivDetail',
  'BonusDetail',
  'BonusList',
  'UnitList',
  'UnitDetail',
  'TechList',
  'TechDetail',
  'Compare',
  'Dashboard',
  'BuildingList',
  'BuildingDetail',
  'Duel',
  'Siege',
  'Production',
  'EcoPayoff',
  'Market',
  'Construction',
  'GarrisonHealing',
  'RelicIncome',
  'AboutData',
  'SimulatorWorkbench',
  'BuildOrderList',
  'Maps',
] as const;
export type LazyComponentId = (typeof LAZY_COMPONENTS)[number];
export type ComponentId = 'Home' | LazyComponentId;

/** about-data 通过顶栏版本徽章与页脚进入，不进首页或工具目录（issue 272 / issue 1760）。 */
export const PLACEMENT_ALLOWLIST = ['about-data'] as const;

export type PageLane = 'wiki' | 'tool' | 'secondary' | 'future';

/** 全站页面登记（issue 283）。新增页面只改这里，再在 src/app/pageRegistry.tsx 补上同名懒加载。 */
export interface PageDef {
  key: string;
  path: string;
  kind: 'page' | 'redirect' | 'detail';
  lane?: PageLane;
  group?: SectionGroup;
  label?: string;
  en?: string;
  icon?: IconName;
  desc?: string;
  match?: RegExp;
  status?: 'planned';
  hideNav?: boolean;
  primaryNav?: true;
  searchEntry?: true;
  searchSub?: string;
  homeCoreDesc?: string;
  aliases?: readonly string[];
  searchAliases?: readonly string[];
  searchPy?: { py: string; pyi: string };
  metaTitle?: string;
  metaDescription?: string;
  component?: ComponentId;
  redirectTo?: string;
  redirectCivTree?: boolean;
  redirectKeepSearch?: boolean;
  entry?: 'none';
  entryReason?: string;
}

type RedirectTuple = readonly [key: string, path: string, to: string, reason: string, keepSearch?: true];

const R_GUIDE = '已下线的入门科普页，旧书签回到首页';
const R_MATCHUP = '对局助手及过时情境卡子页已下线，旧书签回到首页';

const redirect = ([key, path, redirectTo, entryReason, redirectKeepSearch]: RedirectTuple): PageDef => ({
  key,
  path,
  kind: 'redirect',
  redirectTo,
  ...(redirectKeepSearch ? { redirectKeepSearch } : {}),
  entry: 'none',
  entryReason,
});

const detail = (key: string, path: string, component: ComponentId, entryReason: string): PageDef => ({
  key,
  path,
  kind: 'detail',
  component,
  entry: 'none',
  entryReason,
});

const ACTIVE_PAGES: readonly PageDef[] = [
  {
    key: 'civs',
    path: '/civs',
    kind: 'page',
    lane: 'wiki',
    group: 'reference',
    label: '文明',
    en: 'Civilizations',
    icon: 'shield',
    desc: `${__CATALOG_COUNTS__.civs} 个文明的定位、加成、特色单位与科技`,
    homeCoreDesc: '查文明加成、特色单位和科技',
    match: /^\/(civs|civ\/.*)$/,
    component: 'CivList',
    metaTitle: '文明百科',
    metaDescription: '查看全部文明的加成、特色科技、单位与开局建议。',
  },
  {
    key: 'units',
    path: '/units',
    kind: 'page',
    lane: 'wiki',
    group: 'reference',
    label: '单位',
    en: 'Units',
    icon: 'users',
    desc: `${unitCountLabel(__UNIT_COUNT__)}的属性、克制与升级路线`,
    homeCoreDesc: '查属性、克制和升级路线',
    match: /^\/units?(\/.*)?$/,
    component: 'UnitList',
    metaTitle: '单位百科',
    metaDescription: '查询单位属性、费用、克制关系与升级路线。',
  },
  {
    key: 'buildings',
    path: '/buildings',
    kind: 'page',
    lane: 'wiki',
    group: 'reference',
    label: '建筑',
    en: 'Buildings',
    icon: 'castle',
    desc: `${__CATALOG_COUNTS__.buildings} 种建筑的属性、可生产单位与科技`,
    match: /^\/buildings?(\/.*)?$/,
    component: 'BuildingList',
    metaTitle: '建筑百科',
    metaDescription: '查询建筑属性、可生产单位和科技。',
  },
  {
    key: 'techs',
    path: '/techs',
    kind: 'page',
    lane: 'wiki',
    group: 'reference',
    label: '科技',
    en: 'Technologies',
    icon: 'flask-conical',
    desc: `${__CATALOG_COUNTS__.techs} 项科技的效果、费用与前置`,
    match: /^\/techs?(\/.*)?$/,
    component: 'TechList',
    metaTitle: '科技百科',
    metaDescription: '查询科技效果、费用、前置要求与适用文明。',
  },
  {
    key: 'maps',
    path: '/maps',
    kind: 'page',
    lane: 'wiki',
    group: 'reference',
    label: '地图',
    en: 'Maps',
    icon: 'map',
    desc: `${__CATALOG_COUNTS__.maps} 张标准随机地图的预览、地形与特点`,
    match: /^\/maps$/,
    component: 'Maps',
    metaTitle: '标准随机地图',
    metaDescription: '按中英文名称、缩写或地形分类查找 83 张标准随机地图，查看预览图、地图特点、地形侦察与已建模地图物理空间模型。',
  },
  {
    key: 'bonuses',
    path: '/bonuses',
    kind: 'page',
    lane: 'wiki',
    group: 'reference',
    label: '文明加成',
    en: 'Civ Bonuses',
    icon: 'crown',
    desc: '全部文明与团队加成：效果、作用对象与数值示例',
    match: /^\/bonuses$/,
    hideNav: true,
    component: 'BonusList',
    metaTitle: '文明加成百科',
    metaDescription: '查看文明与团队加成的数值效果和适用对象。',
  },
  {
    key: 'sandbox',
    path: '/sandbox',
    kind: 'page',
    lane: 'tool',
    group: 'economy',
    primaryNav: true,
    label: '沙盘',
    en: 'Sandbox',
    icon: 'compass',
    desc: '预置经典场景、目标导向自由推演与一键单变量 A/B 控制变量对照实验台',
    searchSub: '预置经典场景、自由推演与一键单变量 A/B 对照',
    match: /^\/sandbox$/,
    aliases: ['builds', 'buildorder', 'build-orders', 'buildorders', 'build-order'],
    searchAliases: [
      '开局流程',
      '开局',
      'Build Orders',
      'build order',
      'build-orders',
      'kaiju',
      'kjlc',
      '推演',
      '自由推演',
      '控制变量',
      'A/B 对照',
      'AB对照',
      '新手',
      '快攻',
    ],
    searchPy: { py: 'shapan', pyi: 'sp' },
    component: 'BuildOrderList',
    metaTitle: '沙盘',
    metaDescription: '基于 DE 188329 固定数据的 1v1 经济与开局沙盘：浏览 8 套预置经典场景、自定义目标推演并一键做单变量 A/B 对照。',
  },
  {
    key: 'compare',
    path: '/compare',
    kind: 'page',
    lane: 'tool',
    group: 'reference',
    label: '文明对比',
    en: 'Compare',
    icon: 'scale',
    desc: '对照文明差异、参考开局与陆战、海战客观能力',
    homeCoreDesc: '对照文明差异、开局与陆海能力',
    match: /^\/compare$/,
    component: 'Compare',
    metaTitle: '文明对比',
    metaDescription:
      '对照两个文明的资料差异、特色兵种、科技、团队加成、参考开局与基于游戏数据派生的陆战 7 维与海战 6 维客观能力及证据明细。各项指数不是胜率或精确战力。',
  },
  {
    key: 'dashboard',
    path: '/dashboard',
    kind: 'page',
    lane: 'tool',
    group: 'reference',
    label: '1v1 数据看板',
    en: '1v1 Dashboard',
    icon: 'chart-scatter',
    desc: '按 6 个常用专题速查 1v1 各时代强势、后期缺金、满科第一、提前解锁、经济爆兵与实战冷知识',
    match: /^\/dashboard\/?$/,
    aliases: ['insights', 'highlights', 'strategy-dashboard'],
    searchAliases: [
      '策略数据看板',
      '策略看板',
      '数据看板',
      '时代窗口',
      '无金残局',
      '剪刀差',
      '极化度',
      '数据洞察',
      'insights',
      'highlights',
      'dashboard',
      '无粮兵',
      '无金转化',
      '经济回本',
      '爆兵门槛',
      '前置施工',
      '圣物收益',
      '各时代强势',
      '后期缺金',
      '后期缺金榜',
      '满科之最',
      '提前解锁',
      '经济与爆兵',
      '实战冷知识',
      '没金',
      '垃圾兵',
      '封建谁强',
      '射程最远',
    ],
    component: 'Dashboard',
    metaTitle: '1v1 数据看板',
    metaDescription:
      '面向《帝国时代 II：决定版》1v1 玩家的 6 专题数据看板：速查各时代强势文明、后期缺金垃圾兵、满科射程与单项第一、提前解锁清单、经济爆兵与实战冷知识。所有分值仅供备战对照，不代表实战胜率。',
  },
  {
    key: 'simulator',
    path: '/simulator',
    kind: 'page',
    lane: 'tool',
    group: 'combat',
    label: '科技模拟器',
    en: 'Simulator',
    icon: 'flask-conical',
    desc: '打开即可勾选科技，查看单位属性变化与累计研究费用',
    searchAliases: ['研究费用'],
    match: /^\/simulator$/,
    component: 'SimulatorWorkbench',
    metaTitle: '科技模拟器',
    metaDescription: '计算文明与科技作用后的单位属性和投入费用。',
  },
  {
    key: 'duel',
    path: '/duel',
    kind: 'page',
    lane: 'tool',
    group: 'combat',
    label: '单位 PK',
    en: 'Unit Duel',
    icon: 'swords',
    desc: '两个单位（含科技与文明加成）对战：击杀次数、用时、群战与等资源',
    match: /^\/duel$/,
    component: 'Duel',
    metaTitle: '单位 PK',
    metaDescription: '设置单位、文明、科技和数量，比较击杀时间与模拟结果。',
  },
  {
    key: 'siege',
    path: '/siege',
    kind: 'page',
    lane: 'tool',
    group: 'combat',
    label: '攻城拆建筑',
    en: 'Siege',
    searchAliases: ['冲车'],
    searchPy: { py: 'gongchengchaijianzhu', pyi: 'gccjz' },
    icon: 'hammer',
    desc: '几台攻城单位拆一座建筑要多久',
    match: /^\/siege\/?$/,
    component: 'Siege',
    metaTitle: '攻城拆建筑',
    metaDescription: '按攻城单位、数量和目标建筑计算理想齐射的击数、游戏秒与现实秒，标明未核实的数据。',
  },
  {
    key: 'production',
    path: '/production',
    kind: 'page',
    lane: 'tool',
    group: 'economy',
    label: '生产与费用',
    en: 'Production',
    icon: 'factory',
    desc: '计算持续生产、训练总价、跨文明训练对照与阵容新增费用',
    searchSub: '查看生产供给、训练费用和跨文明训练对照。',
    homeCoreDesc: '算持续生产开销和训练总价',
    match: /^\/production$/,
    component: 'Production',
    metaTitle: '生产与费用',
    metaDescription: '按文明与时代计算持续生产、训练总价、跨文明训练对照，以及多兵种新增训练与研究费用。',
  },
  {
    key: 'relic-income',
    path: '/relic-income',
    kind: 'page',
    lane: 'secondary',
    group: 'economy',
    label: '圣物收益',
    en: 'Relic Income',
    icon: 'sparkles',
    desc: '固定收入：按已生效圣物数与时长，分开估算金币和食物',
    match: /^\/relic-income$/,
    searchAliases: ['圣物收入', '遗物收益', 'relic income'],
    component: 'RelicIncome',
    metaTitle: '圣物收益',
    metaDescription: '按 1v1 已生效圣物数量和固定期间，分别核对黄金、食物速率与本方加成来源。',
  },
  {
    key: 'construction',
    path: '/construction',
    kind: 'page',
    lane: 'secondary',
    group: 'economy',
    label: '多人施工',
    en: 'Construction',
    icon: 'castle',
    desc: '比较施工人数、完工时间、村民工时与停采估算',
    match: /^\/construction$/,
    searchAliases: ['建造', '拍城堡', '建造时间', '施工时间', '盖建筑', 'construction'],
    component: 'Construction',
    metaTitle: '多人施工',
    metaDescription: '比较建筑施工人数、理论完工时间、村民工时和显式采集条件下的停采估算。',
  },
  {
    key: 'garrison-healing',
    path: '/garrison-healing',
    kind: 'page',
    lane: 'secondary',
    group: 'combat',
    label: '驻军回血',
    en: 'Garrison Healing',
    icon: 'heart-pulse',
    desc: '核对治疗资格、草药效果与单目标理论恢复时间',
    match: /^\/garrison-healing$/,
    searchAliases: ['回血', '治疗', '草药', '驻扎回血', '驻军治疗', 'garrison healing'],
    component: 'GarrisonHealing',
    metaTitle: '驻军回血',
    metaDescription: '核对驻留与治疗资格，按草药和单位生命科技估算单目标理论恢复时间。',
  },
  {
    key: 'eco-payoff',
    path: '/eco-payoff',
    kind: 'page',
    lane: 'secondary',
    group: 'economy',
    label: '经济科技收益',
    en: 'Economic Technology Payoff',
    icon: 'trending-up',
    desc: '固定村民与距离，对比单项采集科技的研究投入与回本收益',
    match: /^\/eco-payoff$/,
    searchAliases: ['经济回本', '科技回本', '采集回本', '伐木回本', '回本', 'jjhb', 'eco payoff'],
    component: 'EcoPayoff',
    metaTitle: '经济科技收益',
    metaDescription: '固定村民人数与采集条件，比较伐木、采矿科技的研究投入、增量收入和等采集时间收支平衡。',
  },
  {
    key: 'market',
    path: '/market',
    kind: 'page',
    lane: 'secondary',
    group: 'economy',
    label: '市场买卖',
    en: 'Market',
    icon: 'store',
    desc: '即时换资源：逐笔估算市场买卖报价、库存预算与方案收支',
    match: /^\/market$/,
    searchAliases: ['市场', '买卖', '换资源', '市场价格', '市场预算', 'market'],
    component: 'Market',
    metaTitle: '市场买卖预算',
    metaDescription: '按文明、库存、行情和交易顺序估算逐笔买卖报价，比较两份方案的资源收支。',
  },
  {
    key: 'home',
    path: '/',
    kind: 'page',
    component: 'Home',
    entry: 'none',
    entryReason: '首页本身，不放进首页卡片或工具导航',
    metaTitle: '帝国时代 II 分析器',
    metaDescription: '查看决定版文明、单位、科技与沙盘推演，比较单位对战和文明加成。',
  },
  {
    key: 'about-data',
    path: '/about-data',
    kind: 'page',
    component: 'AboutData',
    metaTitle: '关于数据',
    metaDescription: '查看游戏数据版本、固定来源与可复现校验。',
  },
];

const REDIRECT_TUPLES: readonly RedirectTuple[] = [
  ['events', '/events', '/', '赛事公告已移除，旧地址回到首页'],
  ['players', '/players', '/', '职业选手资料已移除，旧地址回到首页'],
  ['player-detail', '/players/:id', '/', '选手详情已移除，旧地址回到首页'],
  ['glossary', '/glossary', '/', R_GUIDE],
  ['tree', '/tree', '/civs', '科技树已并入文明详情，不带文明的旧地址转向 /civs'],
  ['dlc', '/dlc', '/civs', 'DLC 目录已下线，旧地址转向文明列表'],
  ['legacy-patches', '/patches', '/', '版本总览已移除，旧地址回到首页'],
  ['builds-redirect', '/builds', '/sandbox', '开局流程已升格为沙盘，旧地址透传全部查询参数重定向至 /sandbox', true],
  ['start', '/start', '/', '开一局中转页已下线，旧地址回到首页'],
  ['matchup', '/matchup', '/', R_MATCHUP],
  ['game-guide', '/game-guide', '/', R_GUIDE],
  ['match-review', '/match-review', '/', '手填复盘已下线，旧地址回到首页'],
  ['scouting', '/matchup/scouting', '/', R_MATCHUP],
  ['content-guide', '/content-guide', '/', '内容与购买导航已下线，旧地址回到首页'],
  ['mixed-army', '/matchup/mixed-army', '/', R_MATCHUP],
  ['team-plan', '/team-plan', '/', '团战分工计划已下线，旧地址回到首页'],
  ['campaigns', '/campaigns', '/', R_GUIDE],
  ['game-clock', '/game-clock', '/', R_GUIDE],
  ['hotkeys', '/hotkeys', '/', R_GUIDE],
  ['castle-defense', '/matchup/castle-defense', '/', R_MATCHUP],
  ['trade-income', '/trade-income', '/', '团战商路供给已下线，旧地址回到首页'],
  ['team-fit', '/team-fit', '/', '团队搭配已下线，旧地址回到首页'],
  ['team-bonuses', '/team-bonuses', '/', '团队加成汇总页已下线，旧地址回到首页'],
  ['ladder', '/ladder', '/', '天梯数据已下线，旧地址回到首页'],
  ['scouting-redirect', '/scouting', '/', R_MATCHUP],
  ['mixed-army-redirect', '/mixed-army', '/', R_MATCHUP],
  ['castle-defense-redirect', '/castle-defense', '/', R_MATCHUP],
  ['list-redirect', '/list', '/civs', '旧路径 /list，跳到文明列表'],
  ['trade-redirect', '/trade', '/', '旧路径 /trade，商路供给已下线，回到首页'],
  ['garrison-redirect', '/garrison', '/garrison-healing', '旧路径 /garrison，跳到驻军回血'],
  ['garrison-general-redirect', '/garrison-general', '/garrison-healing', '旧路径 /garrison-general，跳到驻军回血'],
  ['glossary-term', '/glossary/:id', '/', R_GUIDE],
  ['legacy-patch-detail', '/patches/:id', '/', '已移除的版本页旧地址返回首页'],
];

const DETAIL_PAGES: readonly PageDef[] = [
  detail('civ-detail', '/civ/:en', 'CivDetail', '文明详情，入口在文明列表'),
  detail('civ-bonus', '/civ/:en/bonus/:idx', 'BonusDetail', '单条加成，入口在文明详情'),
  detail('unit-detail', '/unit/*', 'UnitDetail', '单位详情，入口在单位列表'),
  detail('tech-detail', '/tech/:id', 'TechDetail', '科技详情，入口在科技列表'),
  {
    key: 'tree-civ',
    path: '/tree/:civ',
    kind: 'redirect',
    redirectCivTree: true,
    entry: 'none',
    entryReason: '科技树已并入文明详情，旧地址转向 /civ/:civ?tab=techtree',
  },
  detail('building-detail', '/building/:id', 'BuildingDetail', '建筑详情，入口在建筑列表'),
];

export const PAGES: readonly PageDef[] = [...ACTIVE_PAGES, ...REDIRECT_TUPLES.map(redirect), ...DETAIL_PAGES];

/** 有首页或导航位置，或显式 entry: 'none' 并写了原因。允许清单里的已知缺口另计。 */
export function hasEntryPlacement(page: PageDef): boolean {
  if (page.entry === 'none') return Boolean(page.entryReason?.trim());
  return Boolean(page.lane && page.group);
}
