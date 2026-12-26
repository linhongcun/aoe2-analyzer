/**
 * StrategyPage 辅助常量与纯派生函数（issue 2659 自 StrategyPage 无损拆出，严禁反引 StrategyPage）。
 */
import { formatRevealBreakdownZh, resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { MapPhysicalModel } from '../../domain/mapModelTypes';
import type {
  StrategyLoadFailureBanner,
  StrategyPhysicalCardItem,
  StrategyTopicRenderModel,
} from './strategyWorkbenchContract';

export const EMPTY_PHYSICAL_CARDS: readonly [
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
] = [
  { id: 'pending-1', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-2', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-3', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-4', label: '加载中', valueText: '—', rangeOrCountText: '' },
];

export const PENDING_RENDER_MODEL: StrategyTopicRenderModel = {
  physicalCards: EMPTY_PHYSICAL_CARDS,
  sampleMetaLine: '正在加载战略专题…',
  sampleLimitsLines: [],
  pairSummary: [],
  matrixRows56: [],
  methodologyNotes: [],
  toolLinks: [],
  firstErrorFieldId: null,
  statusAnnouncement: '',
  copyDisabled: true,
};

const FORMATIONS_ADAPTER_KEYS: ReadonlySet<string> = new Set([
  'arena:relics',
  'arena:fast-imperial',
  'arabia:hill-control',
  'black-forest:chokepoint',
  'black-forest:tree-cut',
]);

export function topicNeedsFormations(adapterKey: string): boolean {
  return FORMATIONS_ADAPTER_KEYS.has(adapterKey);
}

export function formatStrategySourceSummaryLine(model: MapPhysicalModel | null): string {
  if (!model) return '数值源自固定游戏数据 DE Update 188329 与对应地图物理切片。';
  const cal = resolveMapCalibrationSummary(model);
  if (cal.evidenceIntegrity === 'unranked_standard_2p') {
    return `数值源自固定游戏数据 DE Update 188329 与官方非排位标准 2 人局录像物理切片（${formatRevealBreakdownZh(cal).replace(/\u3000/g, ' / ')}）。`;
  }
  if (cal.evidenceIntegrity === 'ranked') return '数值源自固定游戏数据 DE Update 188329 与官方排位录像物理切片。';
  return '数值源自固定游戏数据 DE Update 188329 与对应地图物理切片（录像来源待核实）。';
}

export function resolveStrategyFailureBanner(opts: {
  readonly adapterError: boolean;
  readonly modelError: boolean;
  readonly mapShortTitle: string;
  readonly needsRelic: boolean;
  readonly relicError: boolean;
  readonly needsFormations: boolean;
  readonly formationsError: boolean;
}): (Pick<StrategyLoadFailureBanner, 'scope' | 'message'> & { readonly kind: 'adapter' | 'model' | 'relic' | 'formations'; readonly hasReset: boolean }) | null {
  if (opts.adapterError) {
    return {
      kind: 'adapter',
      scope: 'model',
      message: '当前战略专题模块加载失败。已保留当前条件，请重试。',
      hasReset: true,
    };
  }
  if (opts.modelError) {
    return {
      kind: 'model',
      scope: 'model',
      message: `${opts.mapShortTitle}的地图数据加载失败。已保留当前条件，请重试。`,
      hasReset: true,
    };
  }
  if (opts.needsRelic && opts.relicError) {
    return {
      kind: 'relic',
      scope: 'relic',
      message: '圣物数据加载失败。请重试。',
      hasReset: false,
    };
  }
  if (opts.needsFormations && opts.formationsError) {
    return {
      kind: 'formations',
      scope: 'model',
      message: '阵容路线加载失败，链接已降级为文明与时代入口。可重试加载具体路线。',
      hasReset: false,
    };
  }
  return null;
}
