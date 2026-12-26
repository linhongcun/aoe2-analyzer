/** Metadata and shared view props for the 9 atomic dashboards (issue 2643). */
import { createElement, Fragment, type ReactNode } from 'react';
import { civs } from '../../data';
import type { DashboardSlug } from '../../shared/nav/pageRegistry';
import type { ToolRelatedLink } from '../../shared/ui/ToolPageHeader';

export type DashboardBasisKind = 'model' | 'reference' | 'calc';

export interface DashboardViewParamsOptions {
  readonly replace?: boolean;
  readonly resetEntryKeys?: readonly string[];
}

export interface DashboardViewProps {
  search: string;
  subTab?: string;
  onSubTabChange: (sub: string) => void;
  onViewParamsChange: (params: Record<string, string | undefined>, options?: DashboardViewParamsOptions) => void;
}

export interface DashboardBoardMeta {
  readonly slug: DashboardSlug;
  readonly path: string;
  readonly shortLabel: string;
  readonly title: string;
  readonly headerDesc: string;
  readonly basisKind: DashboardBasisKind;
  readonly scopeBrief: string;
  readonly defaultScopeOpen: boolean;
  readonly renderScopeDetail: (patch: number) => ReactNode;
  readonly relatedLinks: readonly ToolRelatedLink[];
}

const nw = (text: string) => createElement('span', { className: 'num nw' }, text);
const scope = (...parts: readonly ReactNode[]) => createElement(Fragment, null, ...parts);

export const BOARD_META: Readonly<Record<DashboardSlug, DashboardBoardMeta>> = Object.freeze({
  ceilings: {
    slug: 'ceilings',
    path: '/dashboards/ceilings',
    shortLabel: '满科之最',
    title: '满科之最',
    headerDesc: '比较同一时代的满科技射程和单项属性。',
    basisKind: 'reference',
    scopeBrief: '科技树资料 · DE 188329 固定统计',
    defaultScopeOpen: false,
    renderScopeDetail: (patch) =>
      scope('按全游 ', nw('56 国'), ' DE ', nw(String(patch)), ' 数据统计满科技属性；含本方自带团队加成，不含队友加成、贸易单位与建筑驻军额外箭矢。'),
    relatedLinks: [
      { to: '/dashboards/early-unlocks', label: '提前解锁：早一个时代解锁的单位、建筑与科技' },
      { to: '/dashboards/mechanisms', label: '克制与机制：高倍克制倍率与特殊伤害机制' },
    ],
  },
  'early-unlocks': {
    slug: 'early-unlocks',
    path: '/dashboards/early-unlocks',
    shortLabel: '提前解锁',
    title: '提前解锁',
    headerDesc: '按解锁时代和类型，查哪些文明可以更早使用。',
    basisKind: 'reference',
    scopeBrief: '科技树资料 · DE 188329 固定统计',
    defaultScopeOpen: false,
    renderScopeDetail: (patch) =>
      scope('按全游 ', nw('56 国'), ' DE ', nw(String(patch)), ' 科技树与建筑解锁时代统计；含本方自带团队加成，不含贸易单位与单文明专属单位。'),
    relatedLinks: [
      { to: '/dashboards/ceilings', label: '满科之最：同代满科技射程与单项第一' },
      { to: '/dashboards/team-bonuses', label: '团队加成：全 56 国团队加成用途与场景' },
    ],
  },
  'team-bonuses': {
    slug: 'team-bonuses',
    path: '/dashboards/team-bonuses',
    shortLabel: '团队加成',
    title: '全文明团队加成',
    headerDesc: '查阅全 56 国团队加成的用途分类、适用场景、水图与时代限制。',
    basisKind: 'reference',
    scopeBrief: '科技树资料 · DE 188329 全 56 国',
    defaultScopeOpen: false,
    renderScopeDetail: () =>
      scope('收录全部 ', nw(`${civs.length} 国`), '团队加成；包含单挑也生效（', nw('54 国'), '）、团战商路（', nw('3 国'), '）与共享兵种/科技（', nw('3 国'), '）。「已计入 / 部分计入 / 仅文本」只说明站内工具建模覆盖度，不代表实战强弱。'),
    relatedLinks: [
      { to: '/dashboards/gold-and-cost#dash-econ-trade', label: '造价与金流：团战商路机制对照' },
      { to: '/dashboards/early-unlocks', label: '提前解锁：早一个时代解锁清单' },
    ],
  },
  breakpoints: {
    slug: 'breakpoints',
    path: '/dashboards/breakpoints',
    shortLabel: '升级断点',
    title: '关键升级断点',
    headerDesc: '查升级前后需要出手几次，再去单位单挑 PK 验算。',
    basisKind: 'calc',
    scopeBrief: '条件实算 · DE 188329 单兵对拼实算',
    defaultScopeOpen: false,
    renderScopeDetail: (patch) =>
      scope('所有击杀次数均按 DE ', nw(String(patch)), ' 站内伤害公式实时算出，不限 1v1 赛制；点每张卡片的「单位单挑 PK」即可在固定条件下亲自验算。'),
    relatedLinks: [
      { to: '/dashboards/mechanisms', label: '克制与机制：高倍克制与负护甲' },
      { to: '/dashboards/ceilings', label: '满科之最：同代满科技射程与单项第一' },
    ],
  },
  mechanisms: {
    slug: 'mechanisms',
    path: '/dashboards/mechanisms',
    shortLabel: '克制与机制',
    title: '高倍克制与特殊机制',
    headerDesc: '查高倍克制倍率、负护甲及站内已建模的特殊伤害机制。',
    basisKind: 'calc',
    scopeBrief: '条件实算 · DE 188329 护甲与机制实算',
    defaultScopeOpen: false,
    renderScopeDetail: (patch) =>
      scope('所有额外伤害倍率、负护甲与特殊机制均按 DE ', nw(String(patch)), ' 站内伤害公式实时算出；实际团战结果还受走位、阵型与队友科技影响。'),
    relatedLinks: [
      { to: '/dashboards/breakpoints', label: '升级断点：关键升级少打几下' },
      { to: '/dashboards/ceilings', label: '满科之最：同代满科技射程与单项第一' },
    ],
  },
  gathering: {
    slug: 'gathering',
    path: '/dashboards/gathering',
    shortLabel: '采集与农田',
    title: '采集与农田实效',
    headerDesc: '查多圈农田净食、林线退 2 格实效与 200 人口采集对比。',
    basisKind: 'calc',
    scopeBrief: '条件实算 · DE 188329 物理与采集实算',
    defaultScopeOpen: false,
    renderScopeDetail: () =>
      scope('按相同采集距离、农田圈数与人口口径复算；物理与混合图数据均按站内固定基准呈现，不限 1v1 赛制，可直接点链接进入对应工具复算。'),
    relatedLinks: [
      { to: '/dashboards/eco-benchmarks', label: '回本与爆兵：科技回本与双建筑爆兵' },
      { to: '/dashboards/gold-and-cost', label: '造价与金流：圣物产金与团战商路' },
    ],
  },
  'gold-and-cost': {
    slug: 'gold-and-cost',
    path: '/dashboards/gold-and-cost',
    shortLabel: '造价与金流',
    title: '造价折扣与多元金流',
    headerDesc: '查圣物产金、按人口非贸易金源、团战商路机制与无粮免金折扣。',
    basisKind: 'calc',
    scopeBrief: '条件实算 · DE 188329 造价与产金实算',
    defaultScopeOpen: false,
    renderScopeDetail: () =>
      scope('涵盖零人口圣物、按人口非贸易可再生金源、团战商路固定机制（含篷车 ', nw('+20%'), '）以及无粮兵、免金科技与造价折扣。团战商路与单挑金源严格分栏展示。'),
    relatedLinks: [
      { to: '/dashboards/team-bonuses', label: '团队加成：全 56 国团队加成与商路标签' },
      { to: '/dashboards/eco-benchmarks', label: '回本与爆兵：科技回本与双建筑爆兵' },
      { to: '/strategy?map=arena&topic=relics', label: '战略 · 竞技场墙外圣物争夺：算双方净金差与抢点回本', spanFull: true },
    ],
  },
  'eco-benchmarks': {
    slug: 'eco-benchmarks',
    path: '/dashboards/eco-benchmarks',
    shortLabel: '回本与爆兵',
    title: '科技回本与爆兵基建',
    headerDesc: '固定标杆横排：经济科技回本、双建筑爆兵、建城速度与建筑血量。',
    basisKind: 'calc',
    scopeBrief: '条件实算 · DE 188329 固定标杆横排',
    defaultScopeOpen: false,
    renderScopeDetail: () =>
      scope('采用相同固定条件横排各文明经济科技回本、双建筑爆兵门槛与建城血量；不限 1v1 赛制。需要自定义人数与距离时请使用「经济科技收益」计算器。'),
    relatedLinks: [
      { to: '/dashboards/gathering', label: '采集与农田：农田净食与林线实效' },
      { to: '/dashboards/gold-and-cost', label: '造价与金流：圣物产金与造价折扣' },
    ],
  },
  'civ-model': {
    slug: 'civ-model',
    path: '/dashboards/civ-model',
    shortLabel: '时代与缺金模型',
    title: '时代与缺金模型（1v1 参考）',
    headerDesc: '1v1 无贸易启发式模型：比较各时代强势能力与后期缺金表现。',
    basisKind: 'model',
    scopeBrief: '模型评分 · 1v1 无贸易启发式模型，不代表实战胜率',
    defaultScopeOpen: true,
    renderScopeDetail: () =>
      scope('陆战按 ', nw('7 类能力'), '、海战按 ', nw('6 类能力'), '给 ', nw(`${civs.length} 国`), '打 ', nw('0–10 分'), '，反映 1v1 无贸易下的面板与科技树覆盖度。启发式模型评分仅供参考，不代表实战胜率，也不适用于团战商路对局。'),
    relatedLinks: [
      { to: '/dashboards/ceilings', label: '满科之最：客观满科技属性对比' },
      { to: '/dashboards/gold-and-cost', label: '造价与金流：圣物产金与团战商路' },
    ],
  },
});
