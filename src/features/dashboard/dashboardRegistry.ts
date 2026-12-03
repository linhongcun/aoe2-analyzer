import { createElement as h, Fragment, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import type { DashboardViewMeta } from '../../domain/dashboardUrl';

export interface DashboardViewProps {
  /** Canonical query string after shell normalization. */
  search: string;
  /** Push user-owned view params; replace is reserved for normalization. */
  onViewParamsChange: (params: Record<string, string | undefined>, options?: { replace?: boolean }) => void;
}

export interface DashboardViewDef extends DashboardViewMeta {
  readonly component: ComponentType<DashboardViewProps> | LazyExoticComponent<ComponentType<DashboardViewProps>>;
  /** 可选：覆盖页头副标题；省略时沿用默认 windows 文案。 */
  readonly headDesc?: (patch: number) => ReactNode;
  /** 可选：覆盖 1v1 口径声明条正文；省略时沿用默认 windows 口径文案。 */
  readonly scopeNote?: (patch: number) => ReactNode;
}

const num = (text: string | number) => h('span', { className: 'num nw' }, String(text));
const LazyWindowsView = lazy(() => import('./views/WindowsView'));
const LazyCeilingsView = lazy(() => import('./views/CeilingsView'));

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
    headDesc: (patch) =>
      h(Fragment, null, '由 DE ', num(patch), ' 固定数据 ', num('100%'), ' 确定性派生，聚合 ', num('1v1'), ' 排位策略突出点与站内带参验算闭环。'),
    scopeNote: (patch) =>
      h(
        Fragment,
        null,
        num('1v1'),
        ' 口径声明：基于 DE ',
        num(patch),
        ' 确定性派生，满科含本方常驻团队加成且不含他方盟友加成；仅 ',
        num('1v1'),
        ' 单排口径（排除贸易船、贸易车、商队旅馆与单文明专属实体），建筑不含异步驻军箭数；所有数值仅供策略对照，不代表实战胜率。',
      ),
  },
]);
