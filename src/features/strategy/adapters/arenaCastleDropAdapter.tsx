/** 竞技场专题二「隔墙拍堡破墙」纯单方懒加载适配器（issue 2665 / issue 2681）。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  CASTLE_OWN_QUERY_KEYS,
  computeArenaCastleDropLedger,
  createDefaultArenaCastleDropState,
  encodeArenaCastleDropQuery,
  parseArenaCastleDropQuery,
  patchArenaCastleDropCiv,
  sanitizeArenaCastleDropForCivOrAge,
  type ArenaCastleDropState,
} from '../../../domain/strategyArenaCastleDrop';
import {
  buildCastleDropComparisonModel,
  buildCastleDropStage1,
  readCastleDropTravelDistTiles,
} from '../../../domain/strategyArenaCastleDropMatrix';
import {
  buildStrategyConstructionLink,
  buildStrategyMapsLink,
  buildStrategySandboxHref,
  buildStrategySiegeLink,
} from '../../../domain/strategyDeepLinks';
import { resolveHighlightEvidence } from '../../../domain/strategyEvidence';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyCastleDropControls } from '../components/StrategyCastleDropControls';
import { StrategyCastleDropResults } from '../components/StrategyCastleDropResults';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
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

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function buildCastleDropModel(
  state: ArenaCastleDropState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, age } = shared;
  const topicContent = getTopicContent('arena', 'castle-drop')!;
  const ledger = computeArenaCastleDropLedger(state, size, civ, age, model, core, trees);

  const insideStone = model ? model.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.stone.perTileAmount, 0) : 1750;
  const tcRaw = model?.distances.ownTcToEnemyWallTiles;
  const gateRaw = model?.distances.ownGateToEnemyGateTiles;
  const tcR = tcRaw?.status === 'known' ? (tcRaw.walkableCompanion?.range ?? tcRaw.range) : null;
  const gateR = gateRaw?.status === 'known' ? (gateRaw.walkableCompanion?.range ?? gateRaw.range) : null;
  const ge = ledger.goldExposure;

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    { id: 'cd-wall', label: '预置防线', valueText: '石墙与城门', rangeOrCountText: `墙内主石 ${fmt0(insideStone)}` },
    { id: 'cd-gold', label: '主金朝前', valueText: ge ? `${fmt1(ge.forwardRatioPct)}%` : '—', rangeOrCountText: ge ? `${ge.forwardCount}/${ge.totalSpawns} · 墙外 10 格内 ${ge.within10Count}/${ge.within10Total}` : '读取中' },
    { id: 'cd-tc', label: '城镇中心至敌墙', valueText: tcR ? `${fmt2(tcR.typical)} 格` : '—', rangeOrCountText: tcR ? `P10–P90：${fmt2(tcR.min)}–${fmt2(tcR.max)} 格` : '', metricTag: tcRaw?.status === 'known' && tcRaw.walkableCompanion ? '可通行' : undefined },
    { id: 'cd-gate', label: '己门至敌墙', valueText: gateR ? `${fmt2(gateR.typical)} 格` : '—', rangeOrCountText: gateR ? `P10–P90：${fmt2(gateR.min)}–${fmt2(gateR.max)} 格` : '', metricTag: gateRaw?.status === 'known' && gateRaw.walkableCompanion ? '可通行' : undefined },
  ];

  const sampleMetaLine = model
    ? `${size === '1v1' ? '单挑' : size} · 敌墙含最近的敌方前墙或城门 · 可通行中位数与 P10–P90`
    : '正在读取地图样本…';

  const selfZh = civByEn(civ)?.zh ?? civ;
  const maps = buildStrategyMapsLink('arena', size, 'castle-drop');
  const cons = buildStrategyConstructionLink(ledger.forwardDrop.constructionConfig);
  const siegeWall = buildStrategySiegeLink(ledger.breachWall.siegeConfig, ledger.breachWall.siegeToolSupported);
  const siegeGate = buildStrategySiegeLink(ledger.breachGate.siegeConfig, ledger.breachGate.siegeToolSupported);
  const sandbox = buildStrategySandboxHref({ mapId: 'arena', civ, size, buildingId: 82, buildingCount: 1 });
  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...maps },
    { key: 'construction', tool: 'construction', label: `多人施工（${state.builders} 名村民 · 不含跑图）`, ...cons },
    { key: 'siege-wall', tool: 'siege', label: '复算破石墙', ...siegeWall },
    { key: 'siege-gate', tool: 'siege', label: '复算拆城门', ...siegeGate },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 拍堡）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
  ];

  const conditionSummary = `${selfZh} · ${state.builders} 民 · ${state.from === 'tc' ? '中心' : '己门'} · ${state.tier === 'min' ? '偏近' : state.tier === 'max' ? '偏远' : '典型'}`;

  return {
    physicalCards,
    sampleMetaLine,
    sampleLimitsLines: [
      ...topicContent.boundaries,
      size === '1v1'
        ? '单挑主金朝前的 16 个出生位均在墙外缘 10 格内。'
        : '团战前置攻城厂至敌墙距离尚缺实测，破墙表仅保留纯攻击时间。',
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

function CastleDropControlsSlot({ shared, state, deps, invalidFields, onChangeShared }: StrategyTopicSlotProps<ArenaCastleDropState>) {
  return (
    <StrategyCastleDropControls
      core={deps.core}
      trees={deps.trees}
      civ={shared.civ}
      age={shared.age}
      state={state}
      invalidFields={invalidFields}
      onChangeShared={onChangeShared}
    />
  );
}

function CastleDropResultsSlot({ shared, state, deps, invalidFields, onResetTopic }: StrategyTopicSlotProps<ArenaCastleDropState>) {
  const blocked = invalidFields.length > 0;
  const ledger = computeArenaCastleDropLedger(state, shared.size, shared.civ, shared.age, deps.model, deps.core, deps.trees);
  return (
    <StrategyCastleDropResults
      core={deps.core}
      trees={deps.trees}
      civ={shared.civ}
      age={shared.age}
      ledger={ledger}
      state={state}
      blocked={blocked}
      onResetTopic={onResetTopic}
    />
  );
}

function CastleDropComparisonSlot({
  shared, state, deps, invalidFields, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<ArenaCastleDropState>) {
  const ctKey = state.ct.join(',');
  const invalidKey = invalidFields.map((f) => f.param).sort().join(',');
  const travelDistTiles = readCastleDropTravelDistTiles(deps.model, state.from, state.tier);

  // 两阶段合法 useMemo：Stage 1 仅随 (core, trees, age) 变，Stage 2 仅随施工影响项变。
  const stage1 = useMemo(
    () => buildCastleDropStage1(deps.core, deps.trees, shared.age),
    [deps.core, deps.trees, shared.age],
  );

  const evidenceByCiv = useMemo(() => {
    const topicContent = getTopicContent('arena', 'castle-drop')!;
    const out = new Map<string, ReturnType<typeof resolveHighlightEvidence>[]>();
    for (const h of topicContent.highlights) {
      const list = out.get(h.civ) ?? [];
      list.push(resolveHighlightEvidence(h, deps.core, deps.trees, shared.age, null));
      out.set(h.civ, list);
    }
    return out;
  }, [deps.core, deps.trees, shared.age]);

  const model = useMemo(
    () =>
      buildCastleDropComparisonModel({
        stage1,
        core: deps.core,
        trees: deps.trees,
        size: shared.size,
        age: shared.age,
        from: state.from,
        tier: state.tier,
        builders: state.builders,
        ct: state.ct,
        task: state.task,
        travelDistTiles,
        invalidFields,
        evidenceByCiv,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stage1, deps.core, deps.trees, shared.size, shared.age, state.from, state.tier, state.builders, ctKey, state.task, travelDistTiles, invalidKey, evidenceByCiv],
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

export const arenaCastleDropAdapter: StrategyTopicAdapter<ArenaCastleDropState> = {
  mapId: 'arena',
  topicSlug: 'castle-drop',
  requiresRelicData: false,
  supportedAges: [3, 4],
  defaultAge: 3,
  defaultCiv: 'Spanish',
  ownQueryKeys: CASTLE_OWN_QUERY_KEYS,
  createDefaultState(_size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return createDefaultArenaCastleDropState(rt.core ?? undefined, rt.trees ?? undefined, shared.civ, shared.age);
  },
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return { state: createDefaultArenaCastleDropState(undefined, undefined, shared.civ, shared.age), invalidFields: [], droppedNotices: [] };
    }
    return parseArenaCastleDropQuery(sp, rt.core, rt.trees, shared.civ, shared.age);
  },
  encodeQuery(state: ArenaCastleDropState, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) return {};
    return encodeArenaCastleDropQuery(state, rt.core, rt.trees, shared.civ, shared.age);
  },
  onSizeChange(prev: ArenaCastleDropState) {
    return prev;
  },
  onCivOrAgeChange(prev: ArenaCastleDropState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? nextShared.civ;
    return sanitizeArenaCastleDropForCivOrAge(prev, prevCiv, nextShared.civ, nextShared.age, deps.core, deps.trees);
  },
  patchSharedUrl(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>, deps: StrategyTopicDataDeps) {
    if (patch.civ !== undefined) {
      const rawAge = currentSp.get('age');
      const age: 3 | 4 = rawAge === '4' ? 4 : 3;
      const prevCiv = currentSp.get('civ') ?? 'Spanish';
      return patchArenaCastleDropCiv(currentSp, patch.civ, age, deps.core, deps.trees, prevCiv);
    }
    return { nextSp: new URLSearchParams(currentSp), removedLabels: [] };
  },
  patchSizeUrl(currentSp: URLSearchParams, nextSize: MapMatchSize) {
    const nextSp = new URLSearchParams(currentSp);
    if (nextSize === '1v1') nextSp.delete('size');
    else nextSp.set('size', nextSize);
    return { nextSp, removedLabels: [] };
  },
  compute: buildCastleDropModel,
  renderControls: (props) => <CastleDropControlsSlot {...props} />,
  renderResults: (props) => <CastleDropResultsSlot {...props} />,
  renderCivComparison: (props) => <CastleDropComparisonSlot {...props} />,
};
