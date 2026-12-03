import { createElement, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import type { ToolRelatedLink } from '../../shared/ui/ToolPageHeader';
import { DASHBOARD_RESERVED_LABELS, type DashboardViewMeta } from '../../domain/dashboardUrl';
import { DATA_SOURCES } from '../../shared/utils/dataInfo';

export interface DashboardViewProps {
  /** Canonical query string after shell normalization. */
  search: string;
  /** Push user-owned view params; replace is reserved for normalization. */
  onViewParamsChange: (params: Record<string, string | undefined>, options?: { replace?: boolean }) => void;
}

export interface DashboardViewDef extends DashboardViewMeta {
  readonly component: ComponentType<DashboardViewProps> | LazyExoticComponent<ComponentType<DashboardViewProps>>;
  /** Optional view-specific shell copy; absent values keep the launch-shell wording. */
  readonly headerDesc?: ReactNode;
  readonly scopeBody?: ReactNode;
  readonly relatedLinks?: readonly ToolRelatedLink[];
}

const LazyWindowsView = lazy(() => import('./views/WindowsView'));
const LazyCombatView = lazy(() => import('./views/CombatView'));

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
 * Declarative dashboard view registry. The launch issue registers only windows;
 * later views append entries here without changing the shell or URL coordinator.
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
