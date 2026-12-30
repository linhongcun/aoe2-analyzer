/** 竞技场专题一「墙外圣物争夺」纯单方懒加载适配器（issue 2665 / issue 2681）。 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import { getLoadedMapModel } from '../../../data/mapModelsLoader';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  basePoolForSize,
  computeArenaRelicsLedger,
  createDefaultArenaRelicsState,
  defaultOwnCount,
  encodeArenaRelicsQuery,
  encodeCanonicalRelicsShareQuery,
  parseArenaRelicsQuery,
  patchArenaRelicsCiv,
  patchArenaRelicsDuration,
  patchArenaRelicsSize,
  RELIC_OWN_QUERY_KEYS,
  sanitizeArenaRelicsForCivOrAge,
  WARRIOR_PRIEST_BENCHMARKS,
  type ArenaRelicsState,
  type RelicDistSlot,
  type RelicMetricMode,
} from '../../../domain/strategyArenaRelics';
import { buildArenaRelicsComparisonModel } from '../../../domain/strategyArenaRelicsComparison';
import {
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategySandboxHref,
} from '../../../domain/strategyDeepLinks';
import { resolveHighlightEvidence } from '../../../domain/strategyEvidence';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { StrategyRelicControls } from '../components/StrategyRelicControls';
import { StrategyRelicDistanceChart } from '../components/StrategyRelicDistanceChart';
import { StrategyRelicResults } from '../components/StrategyRelicResults';
import type {
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
  StrategyTopicSlotProps,
  StrategyToolLinkItem,
} from '../strategyWorkbenchContract';

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近圣物', median: '中位圣物', farthest: '最远圣物' };

function formatRangeCard(model: MapPhysicalModel | null, slot: RelicDistSlot, metric: RelicMetricMode): StrategyPhysicalCardItem {
  const id = `relic-${slot}`;
  const label = `己门至${DIST_LABEL[slot]}`;
  if (!model) return { id, label, valueText: '—', rangeOrCountText: '读取中' };
  const raw = slot === 'nearest'
    ? model.distances.ownGateToRelicNearestTiles
    : slot === 'median'
      ? model.distances.ownGateToRelicMedianTiles
      : model.distances.ownGateToRelicFarthestTiles;
  if (raw.status !== 'known') return { id, label, valueText: '—', rangeOrCountText: '', missingReason: '样本不足，暂无法估算。' };
  const r = metric === 'walk' && raw.walkableCompanion?.range ? raw.walkableCompanion.range : raw.range;
  const tag = metric === 'walk' && raw.walkableCompanion?.range ? '可通行' : '直线下界';
  return { id, label, valueText: `${fmt2(r.typical)} 格`, rangeOrCountText: `P10–P90：${fmt2(r.min)}–${fmt2(r.max)} 格`, metricTag: tag };
}

function buildRelicsModel(
  state: ArenaRelicsState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model, relicData } = deps;
  const { size, civ, age } = shared;
  const topicContent = getTopicContent('arena', 'relics')!;
  const pool = basePoolForSize(size, model);
  const selfArm = civ === 'Armenians';
  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';
  const effectiveState: ArenaRelicsState = { ...state, metric };

  const ledger = relicData
    ? computeArenaRelicsLedger(effectiveState, size, civ, age, model, core, trees, relicData)
    : null;

  const extraGift = selfArm ? 1 : 0;
  const split = size === '1v1' ? model?.enclosureProfile?.relicSplit1v1 : undefined;
  const firstCard: StrategyPhysicalCardItem = {
    id: 'relic-pool',
    label: extraGift ? '圣物总池' : '墙外圣物',
    valueText: extraGift ? `${pool} + ${extraGift} 件` : `${pool} 件`,
    rangeOrCountText: extraGift
      ? `地图 ${pool} + 强化教堂 1`
      : split
        ? `3:2 ${Math.round(split.split32Ratio.ratio * 1000) / 10}% · 4:1 ${Math.round(split.split41Ratio.ratio * 1000) / 10}%`
        : '墙内总金 8,800',
  };
  const physicalCards = [
    firstCard,
    formatRangeCard(model, 'nearest', metric),
    formatRangeCard(model, 'median', metric),
    formatRangeCard(model, 'farthest', metric),
  ] as const;

  const sampleMetaLine = deps.modelStatus === 'loading' || deps.modelStatus === 'idle'
    ? '正在读取地图样本…'
    : model
      ? `${size === '1v1' ? '单挑' : size} · ${model.distances.ownGateToRelicNearestTiles.status === 'known' ? model.distances.ownGateToRelicNearestTiles.samples?.sampleMatchCount ?? 32 : 32} 局 · ${model.distances.ownGateToRelicNearestTiles.status === 'known' ? model.distances.ownGateToRelicNearestTiles.samples?.observedCount ?? 64 : 64} 个出生位 · ${metric === 'walk' ? '可通行' : '直线下界'}中位数与 P10–P90`
      : '地图样本暂不可用。';

  const selfZh = civByEn(civ)?.zh ?? civ;
  const selfSite = ledger?.self.buildingId ?? (state.cu === 1811 ? 1806 : 104);
  const maps = buildStrategyMapsLink('arena', size, 'relics');
  const sandbox = buildStrategySandboxHref({ mapId: 'arena', civ, size, buildingId: selfSite, buildingCount: 1 });
  const formations = buildStrategyFormationsLink(civ, age, ledger?.self.totalRelics ?? 0, undefined, getStrategyAdapterRuntimeCtx().formationRoutes);
  const prod = buildStrategyProductionLink(core, trees, civ, age, state.cu, selfSite, []);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...maps },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 直城开局）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
    { key: 'formations', tool: 'formations', label: age === 4 ? `阵容推荐（帝王时代 · ${Math.min(20, ledger?.self.totalRelics ?? 0)} 件圣物）` : `阵容推荐（${selfZh}）`, ...formations },
    { key: 'production', tool: 'production', label: `生产与费用（${core.buildingById[selfSite]?.zh ?? '修道院'} · 1 座）`, ...prod },
  ];

  const conditionSummary = `${selfZh} · ${state.c} 人 · ${Math.max(0, Math.min(pool, state.own))} 件 · ${state.durationText} 分`;
  const split32Pct = split ? Math.round(split.split32Ratio.ratio * 1000) / 10 : null;
  const split41Pct = split ? Math.round(split.split41Ratio.ratio * 1000) / 10 : null;

  return {
    physicalCards,
    physicalSectionTitle: '地图物理条件与圣物距离分布',
    physicalCustomBody: (
      <StrategyRelicDistanceChart
        model={model}
        modelStatus={deps.modelStatus}
        size={size}
        metric={metric}
        selectedDist={state.dist}
        selectedTier={state.tier}
        pool={pool}
        extraGift={extraGift}
        split32Pct={split32Pct}
        split41Pct={split41Pct}
      />
    ),
    sampleMetaLine,
    sampleLimitsLines: [
      ...topicContent.boundaries,
      size === '1v1'
        ? '按距离划分，不代表实际归属。'
        : '团战按本规模测距，不套用单挑归属分布。',
    ],
    matrixRows56: [],
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    conditionSummary,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

function RelicControlsSlot({ shared, state, deps, invalidFields, onChangeShared }: StrategyTopicSlotProps<ArenaRelicsState>) {
  const metric: RelicMetricMode = shared.size === '1v1' ? state.metric : 'walk';
  const ledger = deps.relicData
    ? computeArenaRelicsLedger({ ...state, metric }, shared.size, shared.civ, shared.age, deps.model, deps.core, deps.trees, deps.relicData)
    : null;
  return (
    <StrategyRelicControls
      core={deps.core}
      trees={deps.trees}
      model={deps.model}
      ledger={ledger}
      size={shared.size}
      civ={shared.civ}
      age={shared.age}
      state={state}
      invalidFields={invalidFields}
      onChangeShared={onChangeShared}
    />
  );
}

function RelicResultsSlot({ shared, state, deps, invalidFields, onResetTopic, onPatchQuery }: StrategyTopicSlotProps<ArenaRelicsState>) {
  const metric: RelicMetricMode = shared.size === '1v1' ? state.metric : 'walk';
  const blocked = invalidFields.length > 0;
  const ledger = !blocked && deps.relicData
    ? computeArenaRelicsLedger({ ...state, metric }, shared.size, shared.civ, shared.age, deps.model, deps.core, deps.trees, deps.relicData)
    : null;
  const wpBenchmarks = !blocked && shared.civ === 'Armenians' ? WARRIOR_PRIEST_BENCHMARKS : [];
  return (
    <StrategyRelicResults
      core={deps.core}
      trees={deps.trees}
      ledger={ledger}
      state={state}
      size={shared.size}
      model={deps.model}
      modelStatus={deps.modelStatus}
      metric={metric}
      civ={shared.civ}
      age={shared.age}
      blocked={blocked}
      wpBenchmarks={wpBenchmarks}
      onResetTopic={onResetTopic}
      onUpgradeLegacyDuration={(canonicalText) => {
        const nextSp = patchArenaRelicsDuration(new URLSearchParams({ min: canonicalText }), canonicalText);
        const durVal = nextSp.get('dur') ?? undefined;
        onPatchQuery?.({ min: undefined, dur: durVal }, '已更新为出发后计时链接。');
        window.requestAnimationFrame(() => {
          const slider = document.querySelector<HTMLElement>('#relic-timeline-chart .st-chart-slider');
          (slider ?? document.getElementById('strategy-results'))?.focus({ preventScroll: true });
        });
      }}
      onFocusDistanceField={() => {
        window.dispatchEvent(new CustomEvent('st:focus-field', { detail: { fieldId: 'relic-dist-group' } }));
      }}
    />
  );
}

function RelicComparisonSlot({
  shared, state, deps, invalidFields, onAssignCiv, onBackToWorkbench, onFocusControlsField,
}: StrategyTopicCivComparisonSlotProps<ArenaRelicsState>) {
  const [searchParams] = useSearchParams();
  const cuExplicit = searchParams.getAll('cu').length === 1 && !invalidFields.some((f) => f.param === 'cu');
  const invalidKey = invalidFields.map((f) => f.param).sort().join(',');
  const techKey = state.t.join(',');
  const escortKey = state.e ? `${state.e.unitId}:${state.e.qty}` : '';

  const evidenceByCiv = useMemo(() => {
    const topicContent = getTopicContent('arena', 'relics')!;
    const out = new Map<string, ReturnType<typeof resolveHighlightEvidence>[]>();
    for (const h of topicContent.highlights) {
      const list = out.get(h.civ) ?? [];
      list.push(resolveHighlightEvidence(h, deps.core, deps.trees, shared.age, deps.relicData));
      out.set(h.civ, list);
    }
    return out;
  }, [deps.core, deps.trees, shared.age, deps.relicData]);

  const model = useMemo(
    () =>
      buildArenaRelicsComparisonModel({
        state,
        sharedCiv: shared.civ,
        cuExplicit,
        size: shared.size,
        age: shared.age,
        model: deps.model,
        modelStatus: deps.modelStatus,
        core: deps.core,
        trees: deps.trees,
        relicData: deps.relicData,
        invalidFields,
        evidenceByCiv,
        onFocusDistanceField: () => onFocusControlsField('relic-dist-group'),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      state.metric, state.dist, state.tier, state.own, state.minutes, state.durationText,
      state.c, state.cu, techKey, escortKey, state.gtr, cuExplicit, invalidKey,
      shared.civ, shared.size, shared.age,
      deps.model, deps.modelStatus, deps.core, deps.trees, deps.relicData, evidenceByCiv,
    ],
  );

  return (
    <StrategyCivComparisonTable
      model={model}
      selfCiv={shared.civ}
      onAssignCiv={onAssignCiv}
      onBackToWorkbench={onBackToWorkbench}
    />
  );
}

export const arenaRelicsAdapter: StrategyTopicAdapter<ArenaRelicsState> = {
  mapId: 'arena',
  topicSlug: 'relics',
  requiresRelicData: true,
  supportedAges: [3, 4],
  defaultAge: 3,
  defaultCiv: 'Spanish',
  ownQueryKeys: RELIC_OWN_QUERY_KEYS,
  createDefaultState(size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return createDefaultArenaRelicsState(size, model, shared.civ);
  },
  parseQuery(sp: URLSearchParams, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return parseArenaRelicsQuery(sp, size, model, shared.civ, {
      age: shared.age,
      ...(rt.core && rt.trees ? { core: rt.core, trees: rt.trees } : {}),
    });
  },
  encodeQuery(state: ArenaRelicsState, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return encodeArenaRelicsQuery(state, size, model, shared.civ);
  },
  encodeCanonicalShareQuery(state: ArenaRelicsState, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return encodeCanonicalRelicsShareQuery(state, size, model, shared.civ);
  },
  onSizeChange(prev: ArenaRelicsState, nextSize: MapMatchSize, nextModel: MapPhysicalModel | null) {
    const nextPool = basePoolForSize(nextSize, nextModel);
    return {
      ...prev,
      metric: nextSize === '1v1' ? prev.metric : 'walk',
      own: Math.min(prev.own, nextPool) === prev.own ? prev.own : defaultOwnCount(nextSize, nextPool),
    };
  },
  onCivOrAgeChange(prev: ArenaRelicsState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? nextShared.civ;
    return sanitizeArenaRelicsForCivOrAge(prev, prevCiv, nextShared.civ, nextShared.age, deps.core, deps.trees);
  },
  patchSharedUrl(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>, deps: StrategyTopicDataDeps) {
    if (patch.civ !== undefined) {
      const rawAge = currentSp.get('age');
      const age: 3 | 4 = rawAge === '4' ? 4 : 3;
      const prevCiv = currentSp.get('civ') ?? 'Spanish';
      return patchArenaRelicsCiv(currentSp, patch.civ, age, deps.core, deps.trees, prevCiv);
    }
    return { nextSp: new URLSearchParams(currentSp), removedLabels: [] };
  },
  patchSizeUrl(currentSp: URLSearchParams, nextSize: MapMatchSize) {
    const rawSize = currentSp.get('size');
    const prevSize: MapMatchSize = rawSize === '2v2' || rawSize === '3v3' || rawSize === '4v4' ? rawSize : '1v1';
    return patchArenaRelicsSize(
      currentSp, nextSize, getLoadedMapModel('arena', nextSize) ?? null,
      prevSize, getLoadedMapModel('arena', prevSize) ?? null,
    );
  },
  compute: buildRelicsModel,
  renderControls: (props) => <RelicControlsSlot {...props} />,
  renderResults: (props) => <RelicResultsSlot {...props} />,
  renderCivComparison: (props) => <RelicComparisonSlot {...props} />,
};
