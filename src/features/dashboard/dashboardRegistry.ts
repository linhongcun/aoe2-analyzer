import { createElement, Fragment, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import type { ToolRelatedLink } from '../../shared/ui/ToolPageHeader';
import { DASHBOARD_RESERVED_LABELS, type DashboardViewMeta } from '../../domain/dashboardUrl';
import type { IconName } from '../../shared/ui/Icon';
import { DATA_SOURCES } from '../../shared/utils/dataInfo';

export interface DashboardViewProps {
  /** Canonical query string after shell normalization. */
  search: string;
  /** Push user-owned view params; replace is reserved for normalization. */
  onViewParamsChange: (params: Record<string, string | undefined>, options?: { replace?: boolean }) => void;
}

export interface DashboardScopeBanner {
  readonly title: string;
  readonly icon?: IconName;
  readonly renderBody: (patch: number) => ReactNode;
}

export interface DashboardViewDef extends DashboardViewMeta {
  readonly scopeBanner?: DashboardScopeBanner;
  readonly component: ComponentType<DashboardViewProps> | LazyExoticComponent<ComponentType<DashboardViewProps>>;
  /** Optional view-specific shell copy; absent values keep the launch-shell wording. */
  readonly headerDesc?: ReactNode;
  readonly scopeBody?: ReactNode;
  readonly relatedLinks?: readonly ToolRelatedLink[];
}

const LazyWindowsView = lazy(() => import('./views/WindowsView'));
const LazyCeilingsView = lazy(() => import('./views/CeilingsView'));
const LazyEconomyView = lazy(() => import('./views/EconomyView'));
const LazyCombatView = lazy(() => import('./views/CombatView'));
const nw = (text: string) => createElement('span', { className: 'num nw' }, text);

const ECONOMY_SCOPE_BANNER: DashboardScopeBanner = {
  title: '1v1 经济与施工口径声明',
  icon: 'info',
  renderBody: (patch) =>
    createElement(
      Fragment,
      null,
      '基于 DE ',
      nw(String(patch)),
      '（',
      nw('56 文明'),
      ' / ',
      nw('248 单位'),
      ' / ',
      nw('38 建筑'),
      '）',
      nw('100%'),
      ' 确定性复用站内经济、持续生产、多人施工、建筑模拟与单人圣物引擎派生；严守 ',
      nw('1v1'),
      ' 单排净口径（零团战商路、零队友槽）；每条突出点均支持带完整参数直达对应工具 ',
      nw('100%'),
      ' 复现，所有数值仅供策略对照，不代表实战胜率。',
    ),
};

const patchBuild = DATA_SOURCES.patch?.build ?? 188329;
const ceilingsHeaderDesc = createElement(
  'span',
  null,
  '由 DE ',
  nw(String(patchBuild)),
  ' 固定数据 ',
  nw('100%'),
  ' 确定性派生，聚合 ',
  nw('1v1'),
  ' 排位策略突出点与站内带参验算闭环。',
);
const ceilingsScopeBody = createElement(
  'span',
  null,
  nw('1v1'),
  ' 口径声明：基于 DE ',
  nw(String(patchBuild)),
  ' 确定性派生，满科含本方常驻团队加成且不含他方盟友加成；仅 ',
  nw('1v1'),
  ' 单排口径（排除贸易船、贸易车、商队旅馆与单文明专属实体），建筑不含异步驻军箭数；所有数值仅供策略对照，不代表实战胜率。',
);
const combatHeaderDesc = createElement(
  'span',
  null,
  '基于 DE ',
  createElement('span', { className: 'num nw' }, DATA_SOURCES.patch?.build ?? 188329),
  ' 现网域层与原始目录数据，聚焦 ',
  createElement('span', { className: 'num nw' }, '1v1'),
  ' 关键击杀阈值断点、高倍类别克制与负甲机制、以及 ',
  createElement('span', { className: 'num nw' }, '54/56 国'),
  ' 原生生效的本方常驻团队加成红利。',
);
const combatScopeBody = createElement(
  'span',
  null,
  '本视图全部击杀阈值、类别克制倍率、负护甲单位与本方团队加成均由现网共享域层与目录实时算出，零手写结果表与主观胜率评分；每条突出点均附带精确参数的站内工具验证入口。',
);
const combatRelatedLinks: readonly ToolRelatedLink[] = Object.freeze([
  { to: '/duel', label: '继续验证：单位 PK（1v1 / 群战 / 等资源）' },
  { to: '/compare', label: '双文明对比' },
  { to: '/bonuses', label: '文明加成总表' },
  { to: '/civs', label: '56 国文明百科' },
]);

/**
 * Declarative dashboard view registry. Views append entries here without changing the shell or URL coordinator.
 */
export const DASHBOARD_VIEWS: readonly DashboardViewDef[] = Object.freeze([
  {
    key: 'windows',
    label: '时代窗口与无金剪刀差',
    shortDesc: '跨时代权力窗口、有金至缺金剪刀差、7 维极化度与海战 6 维窗口',
    ownedParams: ['theater'],
    component: LazyWindowsView,
  },
  {
    key: 'ceilings',
    label: '破阈值天花板与早一时代解锁',
    shortDesc: '全游射程破线榜、满科 #1 霸主汇总与 56 国早一时代解锁清单',
    ownedParams: [],
    component: LazyCeilingsView,
    headerDesc: ceilingsHeaderDesc,
    scopeBody: ceilingsScopeBody,
  },
  {
    key: 'economy',
    label: '资源与经济杠杆',
    shortDesc: '资源结构异类、经济回本、爆兵门槛、前置施工与 1v1 圣物金流',
    ownedParams: [],
    scopeBanner: ECONOMY_SCOPE_BANNER,
    component: LazyEconomyView,
  },
  {
    key: 'combat',
    label: DASHBOARD_RESERVED_LABELS.combat,
    shortDesc: '关键击杀阈值断点、高倍类别克制与负甲机制、54/56 国 1v1 本方团队加成红利',
    ownedParams: [],
    component: LazyCombatView,
    headerDesc: combatHeaderDesc,
    scopeBody: combatScopeBody,
    relatedLinks: combatRelatedLinks,
  },
]);
