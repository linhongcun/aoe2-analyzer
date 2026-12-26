/**
 * 战略专题适配器懒加载注册表（issue 2644 P1-6）。
 * 按 mapId:topicSlug 动态 import 对应适配器，保证壳层零静态依赖 relicIncome 与 mapModels。
 */
import type { Core } from '../../data';
import type { StrategyMapId, StrategyTopicSlug } from '../../domain/strategyRoute';
import type { Trees } from '../../domain/types';
import type { StrategyTopicAdapter, StrategyTopicSharedContext } from './strategyWorkbenchContract';

export type StrategyAdapterLoader = () => Promise<StrategyTopicAdapter<unknown>>;

export interface StrategyAdapterRuntimeCtx {
  readonly core: Core | null;
  readonly trees: Trees | null;
  readonly prevShared: StrategyTopicSharedContext | null;
}

let activeRuntimeCtx: StrategyAdapterRuntimeCtx = { core: null, trees: null, prevShared: null };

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
};
