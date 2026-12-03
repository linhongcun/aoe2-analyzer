import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { DashboardViewMeta } from '../../domain/dashboardUrl';

export interface DashboardViewProps {
  /** Canonical query string after shell normalization. */
  search: string;
  /** Push user-owned view params; replace is reserved for normalization. */
  onViewParamsChange: (params: Record<string, string | undefined>, options?: { replace?: boolean }) => void;
}

export interface DashboardViewDef extends DashboardViewMeta {
  readonly component: ComponentType<DashboardViewProps> | LazyExoticComponent<ComponentType<DashboardViewProps>>;
}

const LazyWindowsView = lazy(() => import('./views/WindowsView'));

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
]);
