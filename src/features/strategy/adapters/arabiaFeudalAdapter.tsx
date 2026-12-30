/** 阿拉伯半岛专题二「开放快攻转金」纯单方懒加载适配器（issue 2666 / issue 2682）。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ARABIA_FEUDAL_OWN_QUERY_KEYS,
  computeArabiaFeudal,
  createDefaultArabiaFeudalState,
  defaultArabiaRaiderForCiv,
  encodeArabiaFeudalQuery,
  parseArabiaFeudalQuery,
  patchArabiaFeudalCiv,
  raiderTrainingBuildingId,
  sanitizeArabiaFeudalForCiv,
  type ArabiaFeudalState,
} from '../../../domain/strategyArabiaFeudal';
import {
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategySandboxHref,
} from '../../../domain/strategyDeepLinks';
import { findSpatialRouteMetric, readKnownWalkableMetric } from '../../../domain/strategyMatrixHelpers';
import {
  assembleArabiaFeudalComparisonModel,
  computeArabiaFeudalStage1,
} from '../comparison/arabiaFeudalComparison';
import { StrategyArabiaFeudalControls, StrategyArabiaFeudalResults } from '../components/StrategyArabiaFeudalPanel';
import { StrategyArabiaPhysicalGrid } from '../components/StrategyArabiaPhysicalGrid';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { buildCalibrationMeta, fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
  StrategyToolLinkItem,
} from '../strategyWorkbenchContract';

function buildModel(
  state: ArabiaFeudalState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ } = shared;
  const topicContent = getTopicContent('arabia', 'feudal-pressure')!;
  const comp = computeArabiaFeudal(state, size, civ, model, core, trees);

  const marchRaw = size === '1v1' ? model?.distances.ownTcToEnemyTcTiles : findSpatialRouteMetric(model, 'flank_to_direct_enemy_tc');
  const marchWalk = readKnownWalkableMetric(marchRaw);
  const relocWalk = readKnownWalkableMetric(model?.distances.mainGoldToSecondaryGoldTiles);
  const hunt = model?.opennessProfile?.huntBranchSplit;
  const openArc = model?.opennessProfile?.maxContiguousOpenArcDeg;

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'ar-march',
      label: size === '1v1' ? '接敌城中心距离' : '边家接敌路线',
      valueText: marchWalk ? `${fmt2(marchWalk.range.typical)} 格` : '—',
      rangeOrCountText: marchWalk ? `P10–P90：${fmt2(marchWalk.range.min)}–${fmt2(marchWalk.range.max)} 格` : '',
      metricTag: marchWalk ? '可通行' : undefined,
      missingReason: model && !marchWalk ? '缺少可通行距离，暂不估算行军时间。' : undefined,
    },
    {
      id: 'ar-g2g',
      label: '主金至次金',
      valueText: relocWalk ? `${fmt2(relocWalk.range.typical)} 格` : '—',
      rangeOrCountText: relocWalk ? `P10–P90：${fmt2(relocWalk.range.min)}–${fmt2(relocWalk.range.max)} 格` : '',
      metricTag: relocWalk ? '可通行' : undefined,
      missingReason: model && !relocWalk ? '缺少转矿路线，暂不估算转矿损失。' : undefined,
    },
    {
      id: 'ar-open',
      label: '基地最大开口',
      valueText: openArc ? `${fmt1(openArc.p50)}°` : '—',
      rangeOrCountText: openArc ? `P10–P90：${fmt1(openArc.p10)}–${fmt1(openArc.p90)}°` : '读取中',
    },
    {
      id: 'ar-hunt',
      label: '鹿 / 鸡分支',
      valueText: hunt ? `${fmt1(hunt.deerRatio.ratio * 100)}% / ${fmt1(hunt.chickenRatio.ratio * 100)}%` : '—',
      rangeOrCountText: hunt ? `${hunt.deerRatio.count} / ${hunt.chickenRatio.count}（共 ${hunt.deerRatio.total}）` : '读取中',
    },
  ];

  const calMeta = buildCalibrationMeta('阿拉伯', size, model, size === '1v1' ? '可通行接敌路线' : '边家接敌路线');
  const maps = buildStrategyMapsLink('arabia', size, 'feudal-pressure', size === '1v1' ? 'solo_to_enemy_tc' : 'flank_to_direct_enemy_tc');
  const sandbox = buildStrategySandboxHref({ mapId: 'arabia', civ, size });
  const prod = comp.raiderUsable
    ? buildStrategyProductionLink(core, trees, civ, 2, state.raiderId, raiderTrainingBuildingId(state.raiderId), [])
    : { href: null, disabledReason: '当前文明无法训练所选快攻兵种。' };
  const selfZh = civByEn(civ)?.zh ?? civ;

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（阿拉伯）', ...maps },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh}）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
    { key: 'production', tool: 'production', label: `持续生产（${comp.raider?.zh ?? '快攻兵'}）`, ...prod },
  ];

  const rt = getStrategyAdapterRuntimeCtx();
  const invalidFields = rt.invalidFields ?? [];
  const badParams = new Set(invalidFields.map((f) => f.param));
  const hasBadOther = invalidFields.some((f) => !['raider', 'miners', 'act', 'hide', 'gm'].includes(f.param));
  const conditionSummary = hasBadOther
    ? `${selfZh} · 待修正条件`
    : `${selfZh} · ${badParams.has('miners') ? '人数待修正' : `${state.miners} 人`} · ${badParams.has('act') ? '应对待修正' : state.action === 'hide' ? (badParams.has('hide') ? '躲城待修正' : `躲 ${state.hideSeconds} 秒`) : '转次金'}`;
  const conditionSummaryAriaLabel = hasBadOther
    ? `当前条件：${selfZh}，请先修正无效参数`
    : `当前条件：${selfZh}，封建时代，${size}，${badParams.has('raider') ? '快攻兵种待修正' : (comp.raider?.zh ?? '快攻兵')}，${badParams.has('miners') ? '矿工人数待修正' : `${state.miners} 名受扰矿工`}，${badParams.has('act') ? '应对方案待修正' : state.action === 'hide' ? (badParams.has('hide') ? '躲避秒数待修正' : `高亮躲城 ${state.hideSeconds} 秒`) : '高亮转赴次金'}，${badParams.has('gm') ? '采金术待修正' : (state.goldMining || civ === 'Bohemians' ? '含采金术' : '未研采金术')}`;

  return {
    physicalCards,
    physicalSectionTitle: '路程与基地开口',
    physicalCustomBody: <StrategyArabiaPhysicalGrid cards={physicalCards} />,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...topicContent.boundaries, ...calMeta.warningLines],
    matrixRows56: [],
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    conditionSummary,
    conditionSummaryAriaLabel,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

function ArabiaFeudalComparisonSlot({
  shared,
  deps,
  baselineModel,
  baselineStatus,
  onRetryBaseline,
  onAssignCiv,
  onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<ArabiaFeudalState>) {
  // P1-3：同规模（1v1）由外壳主失败横幅恢复，绝不透传空目标 onRetryBaseline
  const isCrossSize = shared.size !== '1v1';
  const effective1v1Model = isCrossSize ? (baselineModel ?? null) : deps.model;
  const effective1v1Status = isCrossSize ? baselineStatus : deps.modelStatus;

  const stage1 = useMemo(
    () => computeArabiaFeudalStage1(deps.core, deps.trees, effective1v1Model),
    [deps.core, deps.trees, effective1v1Model],
  );
  const evidenceByCiv = useMemo(() => {
    const topicContent = getTopicContent('arabia', 'feudal-pressure')!;
    return groupEvidenceByCiv(topicContent.highlights, deps.core, deps.trees, 2);
  }, [deps.core, deps.trees]);

  const retryHandler = isCrossSize ? onRetryBaseline : undefined;
  const model = useMemo(
    () => assembleArabiaFeudalComparisonModel({
      stage1,
      currentSize: shared.size,
      effective1v1Status,
      isCrossSize,
      onRetryBaseline: retryHandler,
      evidenceByCiv,
    }),
    [stage1, shared.size, effective1v1Status, isCrossSize, retryHandler, evidenceByCiv],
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

export const arabiaFeudalAdapter: StrategyTopicAdapter<ArabiaFeudalState> = {
  mapId: 'arabia',
  topicSlug: 'feudal-pressure',
  requiresRelicData: false,
  supportedAges: [2],
  defaultAge: 2,
  defaultCiv: 'Franks',
  ownQueryKeys: ARABIA_FEUDAL_OWN_QUERY_KEYS,
  createDefaultState: () => createDefaultArabiaFeudalState(),
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return parseArabiaFeudalQuery(sp, rt.core, rt.trees, shared.civ);
  },
  encodeQuery: (state, _size, _model, shared) => {
    const rt = getStrategyAdapterRuntimeCtx();
    return encodeArabiaFeudalQuery(state, defaultArabiaRaiderForCiv(rt.core, rt.trees, shared.civ));
  },
  onSizeChange: (prev) => prev,
  onCivOrAgeChange(prev, nextShared, deps) {
    return sanitizeArabiaFeudalForCiv(prev, nextShared.civ, deps.core, deps.trees);
  },
  patchSharedUrl(currentSp, patch, deps) {
    if (patch.civ === undefined) return { nextSp: new URLSearchParams(currentSp), removedLabels: [] };
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? currentSp.get('civ') ?? 'Franks';
    return patchArabiaFeudalCiv(currentSp, patch.civ, prevCiv, deps.core, deps.trees);
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyArabiaFeudalControls
      core={props.deps.core} trees={props.deps.trees}
      civ={props.shared.civ}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery}
    />
  ),
  renderResults: (props) => (
    <StrategyArabiaFeudalResults
      core={props.deps.core} trees={props.deps.trees}
      model={props.deps.model} size={props.shared.size}
      civ={props.shared.civ}
      state={props.state} invalidFields={props.invalidFields}
      onResetTopic={props.onResetTopic}
    />
  ),
  renderCivComparison: (props) => <ArabiaFeudalComparisonSlot {...props} />,
};
