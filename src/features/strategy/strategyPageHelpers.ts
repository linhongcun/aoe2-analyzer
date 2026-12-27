/**
 * StrategyPage 辅助常量与纯派生函数（issue 2659 自 StrategyPage 无损拆出，严禁反引 StrategyPage）。
 */
import type { Core } from '../../data';
import type { StrategyTopicContent } from '../../data/mapStrategies';
import { formatRevealBreakdownZh, resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import type { StrategyAge, StrategyInvalidField, StrategyMapId, StrategyTopicSlug } from '../../domain/strategyRoute';
import type { Trees } from '../../domain/types';
import { setStrategyAdapterRuntimeCtx } from './strategyAdapterRegistry';
import type {
  StrategyLoadFailureBanner,
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
} from './strategyWorkbenchContract';

export interface SavedTopicEntry {
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly extra: Readonly<Record<string, string | undefined>>;
}

export function resolveTopicSwitchPayload(opts: {
  readonly map: StrategyMapId;
  readonly nextTopic: StrategyTopicSlug;
  readonly size: MapMatchSize;
  readonly age: StrategyAge;
  readonly explicitCiv: string | null;
  readonly explicitOpp: string | null;
  readonly nextContent: StrategyTopicContent | undefined;
  readonly targetAdapter: StrategyTopicAdapter<unknown> | null;
  readonly saved: SavedTopicEntry | undefined;
  readonly deps: StrategyTopicDataDeps | null;
  readonly core: Core | null;
  readonly trees: Trees | null;
  readonly model: MapPhysicalModel | null;
}): {
  readonly keepCiv: string | undefined;
  readonly keepOpp: string | undefined;
  readonly keepAge: StrategyAge;
  readonly restoreExtra: Readonly<Record<string, string | undefined>>;
  readonly topicNote: string;
} {
  const nextIsSingle = (opts.targetAdapter?.civMode ?? opts.nextContent?.civMode ?? 'dual') === 'single';
  const targetDefaultCiv = opts.targetAdapter?.defaultCiv ?? opts.nextContent?.defaultCiv ?? 'Spanish';
  const targetDefaultOpp = opts.targetAdapter?.defaultOpp ?? opts.nextContent?.defaultOpp ?? 'Britons';
  const keepCiv = opts.explicitCiv ?? undefined;
  // 同图切入单文明专题强制剥离 opp；切回双文明专题优先恢复同会话 saved.opp（若等于默认则留空 URL），否则回退默认。
  const restoredOpp = opts.saved && opts.saved.opp && opts.saved.opp !== targetDefaultOpp ? opts.saved.opp : undefined;
  const keepOpp = nextIsSingle ? undefined : (opts.explicitOpp ?? restoredOpp);
  const keepAge = opts.nextContent && opts.nextContent.supportedAges.includes(opts.age) ? opts.age : (opts.nextContent?.defaultAge ?? 3);
  let restoreExtra: Readonly<Record<string, string | undefined>> = {};
  let topicNote = '';
  if (opts.saved && opts.saved.size === opts.size) {
    const targetShared: StrategyTopicSharedContext = {
      map: opts.map, topic: opts.nextTopic, size: opts.size,
      civ: keepCiv ?? targetDefaultCiv,
      opp: nextIsSingle ? '' : (keepOpp ?? targetDefaultOpp),
      age: keepAge, civExplicit: keepCiv !== undefined, oppExplicit: !nextIsSingle && keepOpp !== undefined,
      civMode: nextIsSingle ? 'single' : 'dual',
    };
    const sharedChanged = opts.saved.civ !== targetShared.civ || (!nextIsSingle && opts.saved.opp !== targetShared.opp) || opts.saved.age !== targetShared.age;
    if (sharedChanged && opts.targetAdapter && opts.deps && opts.core && opts.trees) {
      const oldShared: StrategyTopicSharedContext = { ...targetShared, civ: opts.saved.civ, opp: opts.saved.opp, age: opts.saved.age };
      const spOld = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.saved.extra)) if (v !== undefined) spOld.set(k, v);
      setStrategyAdapterRuntimeCtx({ core: opts.core, trees: opts.trees, prevShared: oldShared });
      const parsedOld = opts.targetAdapter.parseQuery(spOld, opts.size, opts.model, oldShared);
      const cleaned = opts.targetAdapter.onCivOrAgeChange(parsedOld.state, targetShared, opts.deps);
      restoreExtra = opts.targetAdapter.encodeQuery(cleaned.state, opts.size, opts.model, targetShared);
      if (cleaned.removedLabels.length) topicNote = `已同步清理不适用条件：${cleaned.removedLabels.join('、')}。`;
    } else if (!sharedChanged) {
      restoreExtra = opts.saved.extra;
    }
  }
  return { keepCiv, keepOpp, keepAge, restoreExtra, topicNote };
}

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

export function mergeStrategyInvalidFields(opts: {
  readonly isSingleCiv: boolean;
  readonly hasOppParam: boolean;
  readonly topicTitle: string;
  readonly baseInvalid: readonly StrategyInvalidField[];
  readonly ageInvalid: boolean;
  readonly supportedAges: readonly StrategyAge[];
  readonly parsedInvalid?: readonly StrategyInvalidField[];
  readonly draftBucket?: Readonly<Record<string, StrategyInvalidField>>;
}): readonly StrategyInvalidField[] {
  const list: StrategyInvalidField[] = [];
  if (opts.isSingleCiv && opts.hasOppParam) {
    list.push({ param: 'opp', label: '对手文明', reason: `${opts.topicTitle}为单方战略，不支持对手文明参数。` });
  }
  for (const f of opts.baseInvalid) {
    if (opts.isSingleCiv && opts.hasOppParam && f.param === 'opp') continue;
    list.push(f);
  }
  if (opts.ageInvalid && !list.some((f) => f.param === 'age')) {
    const ageLabel = (a: StrategyAge) => (a === 1 ? '黑暗时代' : a === 2 ? '封建时代' : a === 3 ? '城堡时代' : '帝王时代');
    list.push({ param: 'age', fieldId: 'strategy-age', label: '时代', reason: `当前专题仅支持${opts.supportedAges.map(ageLabel).join('、')}。` });
  }
  if (opts.parsedInvalid?.length) list.push(...opts.parsedInvalid);
  if (opts.draftBucket) {
    for (const f of Object.values(opts.draftBucket)) list.push(f);
  }
  return list;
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
