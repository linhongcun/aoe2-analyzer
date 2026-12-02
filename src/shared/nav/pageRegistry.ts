import { unitCountLabel } from '../utils/unitCountLabel';
import type { IconName } from '../ui/Icon';

export interface SectionSubgroupDef {
  readonly key: string;
  readonly title: string;
  readonly keys: readonly string[];
}

export const SECTION_GROUPS = [
  {
    key: 'combat',
    title: '战斗模拟',
    desc: '单位对战、满科属性、拆建筑与驻军回血。',
    order: ['duel', 'simulator', 'siege', 'garrison-healing'],
  },
  {
    key: 'economy',
    title: '经济与建造',
    desc: '核算产能配比、科技回本、开局时点、施工、圣物与市场。',
    order: ['production', 'eco-payoff', 'builds', 'construction', 'relic-income', 'market'],
    subgroups: [
      { key: 'capacity', title: '产能与开局', keys: ['production', 'eco-payoff', 'builds'] },
      { key: 'build-gold', title: '建造与金流', keys: ['construction', 'relic-income', 'market'] },
    ] as readonly SectionSubgroupDef[],
  },
  {
    key: 'reference',
    title: '资料与对比',
    desc: '对照文明差异与能力评估，查文明、单位、建筑、科技、加成与地图。',
    order: ['compare', 'civs', 'units', 'buildings', 'techs', 'maps', 'bonuses'],
  },
] as const;
export type SectionGroup = (typeof SECTION_GROUPS)[number]['key'];

/** 全局搜索空态直达的高频页面（Issue 1282），名称与图标均从 PAGES 单源派生。 */
export const SEARCH_QUICK_KEYS = ['duel', 'production', 'simulator', 'compare', 'civs'] as const;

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
  'SimulatorHub',
  'BuildOrderList',
  'Maps',
] as const;
export type LazyComponentId = (typeof LAZY_COMPONENTS)[number];
export type ComponentId = 'Home' | LazyComponentId;

/** about-data 通过顶栏版本徽章与页脚进入，不进首页或工具目录（issue 272 / issue 1760）。 */
export const PLACEMENT_ALLOWLIST = ['about-data'] as const;

export type PageLane = 'wiki' | 'tool' | 'secondary' | 'future';

/**
 * 全站页面登记（issue 283）。新增页面只改这里，再在 src/app/pageRegistry.tsx 补上同名懒加载。
 * 首页分组和导航分组目前是同一个 group，不在这里拆（issue 272）。
 */
export interface PageDef {
  key: string;
  /** 路由 pattern，与 <Route path> 一致 */
  path: string;
  kind: 'page' | 'redirect' | 'detail';
  /** 有 lane 才进入导航、首页和搜索里的页面结果 */
  lane?: PageLane;
  group?: SectionGroup;
  label?: string;
  en?: string;
  icon?: IconName;
  desc?: string;
  match?: RegExp;
  status?: 'planned';
  /** 不作为顶部百科快捷入口；分组工具菜单仍收录 */
  hideNav?: boolean;
  /** 不进首页/导航，但作为独立搜索子页收录 */
  searchEntry?: true;
  /** 全局搜索里的短用途；缺省用 desc */
  searchSub?: string;
  /** 404「你是不是要找」的常见写法 / 旧路径 */
  aliases?: readonly string[];
  /** 全局搜索俗称 */
  searchAliases?: readonly string[];
  /** 新页面可随登记表提供拼音，无需改动实体生成数据。 */
  searchPy?: { py: string; pyi: string };
  metaTitle?: string;
  metaDescription?: string;
  component?: ComponentId;
  redirectTo?: string;
  /** /tree/:civ 转到该文明详情的科技树章节 */
  redirectCivTree?: boolean;
  /** 旧地址跳到新分区时保留原查询，不把指南参数并进别的页面。 */
  redirectKeepSearch?: boolean;
  /** 不进首页也不进导航时必须写原因。缺省且无 lane 的页面只能出现在 PLACEMENT_ALLOWLIST。 */
  entry?: 'none';
  entryReason?: string;
}

export const PAGES: readonly PageDef[] = [
  {
    key: 'events',
    path: '/events',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '赛事公告已移除，旧地址回到首页',
  },
  {
    key: 'players',
    path: '/players',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '职业选手资料已移除，旧地址回到首页',
  },
  {
    key: 'player-detail',
    path: '/players/:id',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '选手详情已移除，旧地址回到首页',
  },
  {
    key: 'glossary',
    path: '/glossary',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '已下线的入门科普页，旧书签回到首页',
  },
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
    key: 'tree',
    path: '/tree',
    kind: 'redirect',
    redirectTo: '/civs',
    entry: 'none',
    entryReason: '科技树已并入文明详情，不带文明的旧地址转向 /civs',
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
    metaDescription: '按中英文名称、缩写或地形分类查找 83 张标准随机地图，查看预览图、地图特点、地形侦察与开局参考。',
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
    key: 'dlc',
    path: '/dlc',
    kind: 'redirect',
    redirectTo: '/civs',
    entry: 'none',
    entryReason: 'DLC 目录已下线，旧地址转向文明列表',
  },
  {
    key: 'legacy-patches',
    path: '/patches',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '版本总览已移除，旧地址回到首页',
  },
  {
    key: 'builds',
    path: '/builds',
    kind: 'page',
    lane: 'tool',
    group: 'economy',
    label: '开局流程',
    en: 'Build Orders',
    icon: 'list-ordered',
    desc: '主流开局分步骤时间线：几分几秒到封建、卡在哪一步',
    match: /^\/builds$/,
    aliases: ['buildorder', 'build-orders', 'buildorders'],
    searchAliases: ['新手', '快攻'],
    component: 'BuildOrderList',
    metaTitle: '开局流程',
    metaDescription: '查看主流开局的分步时间线、资源分配与卡点估算。',
  },
  {
    key: 'start',
    path: '/start',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '开一局中转页已下线，旧地址回到首页',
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
    match: /^\/compare$/,
    component: 'Compare',
    metaTitle: '文明对比',
    metaDescription:
      '对照两个文明的资料差异、特色兵种、科技、团队加成、参考开局与基于游戏数据派生的陆战 7 维与海战 6 维客观能力及证据明细。各项指数不是胜率或精确战力。',
  },
  {
    key: 'matchup',
    path: '/matchup',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '对局助手及过时情境卡子页已下线，旧书签回到首页',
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
    desc: '选择单位与科技，计算满科技属性与累计费用',
    searchAliases: ['研究费用'],
    match: /^\/simulator$/,
    component: 'SimulatorHub',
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
    match: /^\/production$/,
    component: 'Production',
    metaTitle: '生产与费用',
    metaDescription: '按文明与时代计算持续生产、训练总价、跨文明训练对照，以及多兵种新增训练与研究费用。',
  },
  {
    key: 'game-guide',
    path: '/game-guide',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '已下线的入门科普页，旧书签回到首页',
  },
  {
    key: 'match-review',
    path: '/match-review',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '手填复盘已下线，旧地址回到首页',
  },
  {
    key: 'scouting',
    path: '/matchup/scouting',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '对局助手及过时情境卡子页已下线，旧书签回到首页',
  },
  {
    key: 'content-guide',
    path: '/content-guide',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '内容与购买导航已下线，旧地址回到首页',
  },
  {
    key: 'mixed-army',
    path: '/matchup/mixed-army',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '对局助手及过时情境卡子页已下线，旧书签回到首页',
  },
  {
    key: 'team-plan',
    path: '/team-plan',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '团战分工计划已下线，旧地址回到首页',
  },
  {
    key: 'campaigns',
    path: '/campaigns',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '已下线的入门科普页，旧书签回到首页',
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
    key: 'game-clock',
    path: '/game-clock',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '已下线的入门科普页，旧书签回到首页',
  },
  {
    key: 'hotkeys',
    path: '/hotkeys',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '已下线的入门科普页，旧书签回到首页',
  },
  {
    key: 'castle-defense',
    path: '/matchup/castle-defense',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '对局助手及过时情境卡子页已下线，旧书签回到首页',
  },
  {
    key: 'trade-income',
    path: '/trade-income',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '团战商路供给已下线，旧地址回到首页',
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
    key: 'team-fit',
    path: '/team-fit',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '团队搭配已下线，旧地址回到首页',
  },
  {
    key: 'team-bonuses',
    path: '/team-bonuses',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '团队加成汇总页已下线，旧地址回到首页',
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
    key: 'ladder',
    path: '/ladder',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '天梯数据已下线，旧地址回到首页',
  },
  {
    key: 'home',
    path: '/',
    kind: 'page',
    component: 'Home',
    entry: 'none',
    entryReason: '首页本身，不放进首页卡片或工具导航',
    metaTitle: '帝国时代 II 分析器',
    metaDescription: '查看决定版文明、单位、科技与开局流程，比较单位对战和文明加成。',
  },
  {
    key: 'about-data',
    path: '/about-data',
    kind: 'page',
    component: 'AboutData',
    metaTitle: '关于数据',
    metaDescription: '查看游戏数据版本、固定来源与可复现校验。',
  },
  {
    key: 'scouting-redirect',
    path: '/scouting',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '对局助手及过时情境卡子页已下线，旧书签回到首页',
  },
  {
    key: 'mixed-army-redirect',
    path: '/mixed-army',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '对局助手及过时情境卡子页已下线，旧书签回到首页',
  },
  {
    key: 'castle-defense-redirect',
    path: '/castle-defense',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '对局助手及过时情境卡子页已下线，旧书签回到首页',
  },
  {
    key: 'list-redirect',
    path: '/list',
    kind: 'redirect',
    redirectTo: '/civs',
    entry: 'none',
    entryReason: '旧路径 /list，跳到文明列表',
  },
  {
    key: 'trade-redirect',
    path: '/trade',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '旧路径 /trade，商路供给已下线，回到首页',
  },
  {
    key: 'garrison-redirect',
    path: '/garrison',
    kind: 'redirect',
    redirectTo: '/garrison-healing',
    entry: 'none',
    entryReason: '旧路径 /garrison，跳到驻军回血',
  },
  {
    key: 'garrison-general-redirect',
    path: '/garrison-general',
    kind: 'redirect',
    redirectTo: '/garrison-healing',
    entry: 'none',
    entryReason: '旧路径 /garrison-general，跳到驻军回血',
  },
  {
    key: 'civ-detail',
    path: '/civ/:en',
    kind: 'detail',
    component: 'CivDetail',
    entry: 'none',
    entryReason: '文明详情，入口在文明列表',
  },
  {
    key: 'civ-bonus',
    path: '/civ/:en/bonus/:idx',
    kind: 'detail',
    component: 'BonusDetail',
    entry: 'none',
    entryReason: '单条加成，入口在文明详情',
  },
  {
    key: 'unit-detail',
    path: '/unit/*',
    kind: 'detail',
    component: 'UnitDetail',
    entry: 'none',
    entryReason: '单位详情，入口在单位列表',
  },
  {
    key: 'tech-detail',
    path: '/tech/:id',
    kind: 'detail',
    component: 'TechDetail',
    entry: 'none',
    entryReason: '科技详情，入口在科技列表',
  },
  {
    key: 'tree-civ',
    path: '/tree/:civ',
    kind: 'redirect',
    redirectCivTree: true,
    entry: 'none',
    entryReason: '科技树已并入文明详情，旧地址转向 /civ/:civ?tab=techtree',
  },
  {
    key: 'building-detail',
    path: '/building/:id',
    kind: 'detail',
    component: 'BuildingDetail',
    entry: 'none',
    entryReason: '建筑详情，入口在建筑列表',
  },
  {
    key: 'glossary-term',
    path: '/glossary/:id',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '已下线的入门科普页，旧书签回到首页',
  },
  {
    key: 'legacy-patch-detail',
    path: '/patches/:id',
    kind: 'redirect',
    redirectTo: '/',
    entry: 'none',
    entryReason: '已移除的版本页旧地址返回首页',
  },
];

/** 有首页或导航位置，或显式 entry: 'none' 并写了原因。允许清单里的已知缺口另计。 */
export function hasEntryPlacement(page: PageDef): boolean {
  if (page.entry === 'none') return Boolean(page.entryReason?.trim());
  return Boolean(page.lane && page.group);
}
