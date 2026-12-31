/**
 * 战略专题适配器懒加载注册表（issue 2644 / issue 2645）。
 * 按 mapId:topicSlug 动态 import 对应适配器，保证壳层零静态依赖 relicIncome、mapModels 与 civFormations。
 */
import type { Core } from '../../data';
import type { MapPhysicalModel } from '../../domain/mapModelTypes';
import type { StrategyInvalidField, StrategyMapId, StrategyTopicSlug } from '../../domain/strategyRoute';
import type { Trees } from '../../domain/types';
import type { StrategyLoadStatus, StrategyTopicAdapter, StrategyTopicSharedContext } from './strategyWorkbenchContract';

export type StrategyAdapterLoader = () => Promise<StrategyTopicAdapter<unknown>>;

export interface StrategyAdapterRuntimeCtx {
  readonly core: Core | null;
  readonly trees: Trees | null;
  readonly prevShared: StrategyTopicSharedContext | null;
  readonly baselineModel?: MapPhysicalModel | null;
  readonly baselineStatus?: StrategyLoadStatus;
  readonly onRetryBaseline?: () => void;
  readonly formationRoutes?: readonly { readonly id: string }[] | null;
  readonly invalidFields?: readonly StrategyInvalidField[];
}

let activeRuntimeCtx: StrategyAdapterRuntimeCtx = { core: null, trees: null, prevShared: null, formationRoutes: null };

export function setStrategyAdapterRuntimeCtx(ctx: StrategyAdapterRuntimeCtx): void {
  activeRuntimeCtx = ctx;
}

export function getStrategyAdapterRuntimeCtx(): StrategyAdapterRuntimeCtx {
  return activeRuntimeCtx;
}

export function strategyAdapterKey(mapId: StrategyMapId, topicSlug: StrategyTopicSlug): string {
  return `${mapId}:${topicSlug}`;
}

export const DEFAULT_STRATEGY_ADAPTER_LOADERS: Readonly<Record<string, StrategyAdapterLoader>> = {
  'arena:relics': () => import('./adapters/arenaRelicsAdapter').then((m) => m.arenaRelicsAdapter as StrategyTopicAdapter<unknown>),
  'arena:castle-drop': () => import('./adapters/arenaCastleDropAdapter').then((m) => m.arenaCastleDropAdapter as StrategyTopicAdapter<unknown>),
  'arena:fast-imperial': () => import('./adapters/arenaFastImperialAdapter').then((m) => m.arenaFastImperialAdapter as StrategyTopicAdapter<unknown>),
  'arena:anti-fast-imperial': () => import('./adapters/arenaAntiFastImperialAdapter').then((m) => m.arenaAntiFastImperialAdapter as StrategyTopicAdapter<unknown>),
  'arena:flank-anti-ram': () => import('./adapters/arenaFlankAntiRamAdapter').then((m) => m.arenaFlankAntiRamAdapter as StrategyTopicAdapter<unknown>),
  'arabia:hill-control': () => import('./adapters/arabiaHillAdapter').then((m) => m.arabiaHillAdapter as StrategyTopicAdapter<unknown>),
  'arabia:feudal-pressure': () => import('./adapters/arabiaFeudalAdapter').then((m) => m.arabiaFeudalAdapter as StrategyTopicAdapter<unknown>),
  'arabia:flank-archer': () => import('./adapters/arabiaFlankAdapter').then((m) => m.arabiaFlankAdapter as StrategyTopicAdapter<unknown>),
  'arabia:pocket-cavalry': () => import('./adapters/arabiaPocketAdapter').then((m) => m.arabiaPocketAdapter as StrategyTopicAdapter<unknown>),
  'black-forest:chokepoint': () => import('./adapters/blackForestChokeAdapter').then((m) => m.blackForestChokeAdapter as StrategyTopicAdapter<unknown>),
  'black-forest:tree-cut': () => import('./adapters/blackForestTreeCutAdapter').then((m) => m.blackForestTreeCutAdapter as StrategyTopicAdapter<unknown>),
  'nomad:dock-boom': () => import('./adapters/nomadDockAdapter').then((m) => m.nomadDockAdapter as StrategyTopicAdapter<unknown>),
  'nomad:close-neighbor': () => import('./adapters/nomadCloseNeighborAdapter').then((m) => m.nomadCloseNeighborAdapter as StrategyTopicAdapter<unknown>),
};
