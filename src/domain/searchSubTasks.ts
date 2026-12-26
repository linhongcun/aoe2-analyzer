/**
 * 全局搜索直达子任务与懒层页面别名/说明索引（issue 2643）。
 * 零运行时重依赖：仅含静态字面量与手写拼音，严禁导入 core、mapModels、sandboxMapCapability 或 features。
 */
import type { SearchItem } from './search';

export interface PageSearchExtra {
  readonly sub?: string;
  readonly aliases?: readonly string[];
}

export const PAGE_SEARCH_EXTRAS: Readonly<Record<string, PageSearchExtra>> = Object.freeze({
  sandbox: {
    sub: '核心 3 项自由推演开局与经济曲线',
    aliases: ['开局', 'Build Orders', 'build order', 'build-orders', 'kaiju', 'kjlc', '自由推演', '新手', '快攻'],
  },
  strategy: {
    sub: '按地图推演墙外圣物争夺与隔墙拍堡',
    aliases: ['战略', '战术', '打法', '地图战略', '圣物争夺', 'strategy'],
  },
  simulator: {
    sub: '勾选科技，查看单位属性变化与累计研究费用。',
    aliases: ['研究费用'],
  },
  duel: {
    sub: '两个单位（含科技与文明加成）对战：击杀次数、用时、群战与等资源',
  },
  formations: {
    sub: '按文明查看配兵建议、核心短板和测算入口',
    aliases: ['推荐阵容', '配兵', 'formations'],
  },
  production: {
    sub: '查看生产供给、训练费用和跨文明训练对照。',
  },
  'relic-income': {
    sub: '固定收入：按已生效圣物数与时长，分开估算金币和食物',
    aliases: ['圣物收入', '遗物收益', 'relic income'],
  },
  construction: {
    sub: '比较施工人数、完工时间、村民工时与停采估算',
    aliases: ['建造', '拍城堡', '建造时间', '施工时间', '盖建筑', 'construction'],
  },
  'garrison-healing': {
    sub: '核对治疗资格、草药效果与单目标理论恢复时间',
    aliases: ['回血', '治疗', '草药', '驻扎回血', '驻军治疗', 'garrison healing'],
  },
  'eco-payoff': {
    sub: '按人数与距离比较营地、推车、农田和文明独特科技的收益',
    aliases: ['经济回本', '科技回本', '采集回本', '伐木回本', '回本', 'jjhb', 'eco payoff'],
  },
  market: {
    sub: '即时换资源：逐笔估算市场买卖报价、库存预算与方案收支',
    aliases: ['市场', '买卖', '换资源', '市场价格', '市场预算', 'market'],
  },
  'dash-ceilings': {
    sub: '科技树资料 · 射程与单项第一',
    aliases: ['射程最远', '单项第一', '满科第一', '数据看板', '策略看板', '策略数据看板', '看板', '数据洞察', 'dashboard', 'insights', 'highlights'],
  },
  'dash-early-unlocks': {
    sub: '科技树资料 · 按时代查解锁',
    aliases: ['早一时代', '提前科技'],
  },
  'dash-team-bonuses': {
    sub: '科技树资料 · 全 56 国团队加成',
    aliases: ['本方团队加成', '1v1团队加成', '团战团队加成', '西班牙贸易', '孟加拉贸易', '波希米亚市场'],
  },
  'dash-breakpoints': {
    sub: '条件实算 · 升级少打几下',
    aliases: ['实战冷知识', '升级少打几下', '战斗断点', '0-HTK'],
  },
  'dash-mechanisms': {
    sub: '条件实算 · 克制与特殊机制',
    aliases: ['高倍克制与负护甲', '高倍克制', '负护甲', '特殊机制'],
  },
  'dash-gathering': {
    sub: '条件实算 · 农田与林线实效',
    aliases: ['农田与林线', '采集实效'],
  },
  'dash-gold-and-cost': {
    sub: '条件实算 · 造价、圣物与商路',
    aliases: ['非金矿产金与圣物杠杆', '圣物收益', '非金矿产金', '圣物杠杆', '被动产金', '三圣物', '团战商路'],
  },
  'dash-eco-benchmarks': {
    sub: '条件实算 · 回本、爆兵与建城',
    aliases: ['经济与爆兵', '经济科技回本排行', '经济回本', '科技回本'],
  },
  'dash-civ-model': {
    sub: '模型评分 · 1v1 无贸易参考，不代表实战胜率',
    aliases: ['各时代强势', '时代窗口', '封建谁强', '极化度', '无金残局', '剪刀差', '没金', '垃圾兵', '数据看板', '策略看板', '策略数据看板', '看板', '数据洞察', 'dashboard', 'insights', 'highlights'],
  },
});

export const SEARCH_SUB_TASKS: readonly SearchItem[] = Object.freeze([
  // ── 看板 7 条核心子任务直达 ──
  {
    kind: 'page',
    id: 'dash-econ-farm',
    zh: '多圈农田实效榜',
    en: '',
    py: 'duoquannongtianshixiaobang',
    pyi: 'dqntsxb',
    href: '/dashboards/gathering#dash-econ-farm',
    sub: '采集与农田 · 农田净食',
    aliases: ['农田', '多圈农田', '农田实效', '农田榜'],
    badge: '看板',
  },
  {
    kind: 'page',
    id: 'dash-econ-woodline',
    zh: '林线退 2 格实效榜',
    en: '',
    py: 'linxiantuigeshixiaobang',
    pyi: 'lxtgsxb',
    href: '/dashboards/gathering#dash-econ-woodline',
    sub: '采集与农田 · 移营净收益',
    aliases: ['林线', '林线实效', '伐木场刷新', '林线退后'],
    badge: '看板',
  },
  {
    kind: 'page',
    id: 'dash-econ-pop-hybrid',
    zh: '200 人口采集与混合图',
    en: '',
    py: 'renkoucaijiyuhunhetu',
    pyi: 'rkcjyhht',
    href: '/dashboards/gathering?sub=pop-hybrid',
    sub: '采集与农田 · 人口与混合图',
    aliases: ['200人口', '混合图', '深海鱼'],
    badge: '看板',
  },
  {
    kind: 'page',
    id: 'dash-econ-resources',
    zh: '无粮兵与免金科技',
    en: '',
    py: 'wuliangbingyumianjinkeji',
    pyi: 'wlbymjkj',
    href: '/dashboards/gold-and-cost?sub=resources',
    sub: '造价与金流 · 省钱与免金',
    aliases: ['无粮兵', '无金转化', '免金科技', '造价折扣'],
    badge: '看板',
  },
  {
    kind: 'page',
    id: 'dash-econ-production',
    zh: '双建筑爆兵对比',
    en: '',
    py: 'shuangjianzhubaobingduibi',
    pyi: 'sjzbbdb',
    href: '/dashboards/eco-benchmarks?sub=production',
    sub: '回本与爆兵 · 生产门槛',
    aliases: ['爆兵门槛'],
    badge: '看板',
  },
  {
    kind: 'page',
    id: 'dash-econ-construction',
    zh: '建城速度与建筑血量',
    en: '',
    py: 'jianchengsuduyujianzhuxueliang',
    pyi: 'jcsdyjzxl',
    href: '/dashboards/eco-benchmarks?sub=construction',
    sub: '回本与爆兵 · 建城与血量',
    aliases: ['前置施工', '建城速度', '省石'],
    badge: '看板',
  },
  {
    kind: 'page',
    id: 'dash-nogold',
    zh: '后期缺金榜',
    en: '',
    py: 'houqiquejinbang',
    pyi: 'hqqjb',
    href: '/dashboards/civ-model?sub=nogold',
    sub: '模型评分 · 1v1 无贸易参考',
    aliases: ['后期缺金', '无金残局', '剪刀差', '没金', '垃圾兵'],
    badge: '看板',
  },

  // ── 关于数据 & 阵容补给 ──
  {
    kind: 'page',
    id: 'about-data',
    zh: '关于数据',
    en: '',
    py: 'guanyushuju',
    pyi: 'gysj',
    href: '/about-data',
    sub: '查看数据来源与补丁版本',
    aliases: ['数据版本', '数据来源', '补丁版本', 'about data'],
    badge: '资料',
  },
  {
    kind: 'page',
    id: 'production-army-supply',
    zh: '阵容补给',
    en: '',
    py: 'zhenrongbuji',
    pyi: 'zrbj',
    href: '/production?mode=army-supply',
    sub: '从阵容账本规划持续生产',
    aliases: ['补给规划', '持续供给', 'army-supply'],
    badge: '子模式',
  },

  // ── 四大常驻地图沙盘建模开局入口（黑森林与标准游牧必带 size=1v1，不写 v=1） ──
  {
    kind: 'page',
    id: 'sandbox-arena',
    zh: '沙盘 · 竞技场',
    en: '',
    py: 'shapanjingjichang',
    pyi: 'spjjc',
    href: '/sandbox?map=arena',
    sub: '配置 1v1 开局',
    aliases: ['竞技场', '竞技场开局', '竞技场沙盘', 'arena'],
    badge: '沙盘',
  },
  {
    kind: 'page',
    id: 'sandbox-black-forest',
    zh: '沙盘 · 黑森林',
    en: '',
    py: 'shapanheisenlin',
    pyi: 'sphsl',
    href: '/sandbox?map=black-forest&size=1v1',
    sub: '配置 1v1 开局',
    aliases: ['黑森林', '黑森林开局', '黑森林沙盘', 'black-forest', 'black forest'],
    badge: '沙盘',
  },
  {
    kind: 'page',
    id: 'sandbox-arabia',
    zh: '沙盘 · 阿拉伯半岛',
    en: '',
    py: 'shapanalabobandao',
    pyi: 'spalbbd',
    href: '/sandbox?map=arabia',
    sub: '配置 1v1 开局',
    aliases: ['阿拉伯', '阿拉伯半岛', '阿拉伯开局', '阿拉伯沙盘', 'arabia'],
    badge: '沙盘',
  },
  {
    kind: 'page',
    id: 'sandbox-nomad',
    zh: '沙盘 · 标准游牧',
    en: '',
    py: 'shapanbiaozhunyoumu',
    pyi: 'spbzym',
    href: '/sandbox?map=nomad&size=1v1',
    sub: '配置 1v1 开局',
    aliases: ['游牧', '标准游牧', '游牧开局', '游牧沙盘', 'nomad'],
    badge: '沙盘',
  },

  // ── 战略模块一期竞技场双专题直达（issue 2644） ──
  {
    kind: 'page',
    id: 'strategy-arena-relics',
    zh: '战略 · 竞技场墙外 5 圣物争夺',
    en: '',
    py: 'zhanlvejingjichangqiangwaishengwuzhengduo',
    pyi: 'zljjcqwswzd',
    href: '/strategy?map=arena&topic=relics',
    sub: '算交存收益、投入与回本',
    aliases: ['竞技场战略', '墙外圣物', '圣物争夺', '传教士抢圣物', '牧师战士抢圣物'],
    badge: '战略',
  },
  {
    kind: 'page',
    id: 'strategy-arena-castle-drop',
    zh: '战略 · 竞技场隔墙拍堡与破墙攻防',
    en: '',
    py: 'zhanlvejingjichanggeqiangpaibaoyupoqianggongfang',
    pyi: 'zljjcgqpbypqgf',
    href: '/strategy?map=arena&topic=castle-drop',
    sub: '算施工、压金与破墙时间',
    aliases: ['竞技场战略', '隔墙拍堡', '前置拍堡', '破墙攻防'],
    badge: '战略',
  },
]);
