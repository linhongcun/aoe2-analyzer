/** 阿拉伯半岛专题二「开放快攻转金」纯单方懒加载适配器（issue 2666）。 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ARABIA_FEUDAL_OWN_QUERY_KEYS,
  buildArabiaFeudalMatrix56,
  buildArabiaFeudalRowEvidence,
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
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyArabiaFeudalControls, StrategyArabiaFeudalResults } from '../components/StrategyArabiaFeudalPanel';
import { buildCalibrationMeta, fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyMatrixCivRow,
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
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
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('arabia', 'feudal-pressure')!;
  const comp = computeArabiaFeudal(state, size, civ, model, core, trees);
  const matrixModel = size === '1v1' ? model : (rt.baselineModel ?? null);
  const matrixRaw = buildArabiaFeudalMatrix56(core, trees, matrixModel);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, 2);
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => {
    const hl = evMap.get(r.civEn) ?? [];
    return {
      civEn: r.civEn, civZh: r.civZh, cols: r.cols,
      evidenceItems: hl.length > 0 ? hl : [buildArabiaFeudalRowEvidence(r)],
    };
  });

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

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（阿拉伯）', ...maps },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${civByEn(civ)?.zh ?? civ}）` : `沙盘（${civByEn(civ)?.zh ?? civ} · 改用 1v1）`, ...sandbox },
    { key: 'production', tool: 'production', label: `持续生产（${comp.raider?.zh ?? '快攻兵'}）`, ...prod },
  ];

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...topicContent.boundaries, ...calMeta.warningLines],
    matrixRows56,
    matrixSummaryLine: '全 56 国均已派生封建侦察主力与单挑接敌秒数、含免费经济科的采金率及自身转矿损失依据。',
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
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
};
