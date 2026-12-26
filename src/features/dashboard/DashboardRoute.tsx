/** Single lazy dispatcher for the 9 atomic dashboards and legacy redirects (issue 2643). */
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { useLocation } from 'react-router-dom';
import { dashboardSlugFromPath, type DashboardSlug } from '../../domain/dashboardUrl';
import { SliceStateGuard } from '../../shared/ui/DashboardSectionShell';

const BOARD_PAGES: Readonly<Record<DashboardSlug, LazyExoticComponent<ComponentType>>> = {
  ceilings: lazy(() => import('./pages/CeilingsPage')),
  'early-unlocks': lazy(() => import('./pages/EarlyUnlocksPage')),
  'team-bonuses': lazy(() => import('./pages/TeamBonusesPage')),
  breakpoints: lazy(() => import('./pages/BreakpointsPage')),
  mechanisms: lazy(() => import('./pages/MechanismsPage')),
  gathering: lazy(() => import('./pages/GatheringPage')),
  'gold-and-cost': lazy(() => import('./pages/GoldAndCostPage')),
  'eco-benchmarks': lazy(() => import('./pages/EcoBenchmarksPage')),
  'civ-model': lazy(() => import('./pages/CivModelPage')),
};

const LegacyRedirect = lazy(() => import('./DashboardLegacyRedirect'));

export default function DashboardRoute() {
  const { pathname } = useLocation();
  const slug = dashboardSlugFromPath(pathname);
  const Page = slug ? BOARD_PAGES[slug] : LegacyRedirect;
  return (
    <Suspense key={slug ?? 'legacy'} fallback={<SliceStateGuard status="loading" label="数据看板" />}>
      <Page />
    </Suspense>
  );
}
