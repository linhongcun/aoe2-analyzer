import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import Home from '../features/home/components/Home';
import { PAGES, type LazyComponentId, type PageDef } from '../shared/nav/pageRegistry';

const LOADERS: Record<LazyComponentId, LazyExoticComponent<ComponentType>> = {
  CivList: lazy(() => import('../features/civs/components/CivList')),
  CivDetail: lazy(() => import('./CivDetailPage')),
  BonusDetail: lazy(() => import('../features/bonuses/components/BonusDetail')),
  BonusList: lazy(() => import('../features/bonuses/components/BonusList')),
  UnitList: lazy(() => import('../features/units/components/UnitList')),
  UnitDetail: lazy(() => import('../features/units/components/UnitDetail')),
  TechList: lazy(() => import('../features/techs/components/TechList')),
  TechDetail: lazy(() => import('../features/techs/components/TechDetail')),
  Compare: lazy(() => import('../features/compare/components/Compare')),
  Dashboard: lazy(() => import('../features/dashboard/DashboardPage')),
  BuildingList: lazy(() => import('../features/buildings/components/BuildingList')),
  BuildingDetail: lazy(() => import('../features/buildings/components/BuildingDetail')),
  Duel: lazy(() => import('../features/duel/components/Duel')),
  Siege: lazy(() => import('../features/siege/Siege')),
  Production: lazy(() => import('../features/production/Production')),
  EcoPayoff: lazy(() => import('../features/ecoPayoff/EcoPayoff')),
  Market: lazy(() => import('../features/market/Market')),
  Construction: lazy(() => import('../features/construction/Construction')),
  GarrisonHealing: lazy(() => import('../features/garrisonHealing/GarrisonHealing')),
  RelicIncome: lazy(() => import('../features/relicIncome/RelicIncome')),
  AboutData: lazy(() => import('../features/about/AboutData')),
  SimulatorWorkbench: lazy(() => import('../features/simulator/components/SimulatorWorkbench')),
  BuildOrderList: lazy(() => import('../features/builds/BuildOrderList')),
  Maps: lazy(() => import('../features/maps/Maps')),
  Formations: lazy(() => import('../features/formations/FormationsPage')),
};

export interface RegisteredPage extends PageDef {
  /** 首页同步打进入口包；其余页面按登记表懒加载。重定向没有组件。 */
  Component?: ComponentType | LazyExoticComponent<ComponentType>;
}

export const PAGE_REGISTRY: readonly RegisteredPage[] = PAGES.map((page) => {
  if (page.component === 'Home') return { ...page, Component: Home };
  if (page.component) return { ...page, Component: LOADERS[page.component] };
  return page;
});
