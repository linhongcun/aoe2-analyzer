import { createElement, Fragment, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import type { DashboardViewMeta } from '../../domain/dashboardUrl';
import type { IconName } from '../../shared/ui/Icon';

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
}

const LazyWindowsView = lazy(() => import('./views/WindowsView'));
const LazyEconomyView = lazy(() => import('./views/EconomyView'));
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
    key: 'economy',
    label: '资源与经济杠杆',
    shortDesc: '资源结构异类、经济回本、爆兵门槛、前置施工与 1v1 圣物金流',
    ownedParams: [],
    scopeBanner: ECONOMY_SCOPE_BANNER,
    component: LazyEconomyView,
  },
]);
