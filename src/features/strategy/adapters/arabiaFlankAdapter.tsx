/**
 * 阿拉伯半岛第 3 专题「边路步弓体系与封建压制」懒加载适配器（issue 2673）。
 * 严禁静态导入 sim2d-runtime；footerExtra 显式对非法态与 modelStatus !== 'ready' 禁用。
 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ARABIA_FLANK_OWN_QUERY_KEYS,
  computeArabiaFlank,
  createDefaultArabiaFlankState,
  encodeArabiaFlankQuery,
  normalizeFlankAge,
  parseArabiaFlankQuery,
  patchArabiaFlankShared,
  sanitizeArabiaFlankTransition,
  type ArabiaFlankState,
} from '../../../domain/strategyArabiaFlank';
import { buildArabiaFlankMatrix56, buildArabiaFlankRowEvidence } from '../../../domain/strategyArabiaFlankMatrix';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyArabiaFlankControls } from '../components/StrategyArabiaFlankControls';
import { StrategyArabiaFlankDuelCases } from '../components/StrategyArabiaFlankDuelCases';
import { StrategyArabiaFlankResults } from '../components/StrategyArabiaFlankResults';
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
  state: ArabiaFlankState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model, modelStatus } = deps;
  const { size, civ, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const invalidFields = rt.invalidFields ?? [];
  const topicContent = getTopicContent('arabia', 'flank-archer')!;
  const calc = computeArabiaFlank(state, civ, age, size, model, core, trees);
  const { mapMetrics } = calc;

  const matrixRaw = buildArabiaFlankMatrix56(core, trees);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, normalizeFlankAge(age));
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => {
    const hl = evMap.get(r.civEn) ?? [];
    const baseEv = buildArabiaFlankRowEvidence(r);
    return {
      civEn: r.civEn,
      civZh: r.civZh,
      cols: r.cols,
      evidenceItems: hl.length > 0 ? [...hl, baseEv] : [baseEv],
    };
  });

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'af-open',
      label: '基地最大开口 / 林遮',
      valueText: mapMetrics.openArcP50 !== null ? `${fmt1(mapMetrics.openArcP50)}°` : '—',
      rangeOrCountText:
        mapMetrics.openArcP10 !== null && mapMetrics.openArcP90 !== null
          ? `P10–P90：${fmt1(mapMetrics.openArcP10)}–${fmt1(mapMetrics.openArcP90)}°${mapMetrics.blockedRatioP50 !== null ? ` · 林遮 ${fmt1(mapMetrics.blockedRatioP50 * 100)}%` : ''}`
          : '读取中',
    },
    {
      id: 'af-route',
      label: mapMetrics.routeLabel,
      valueText: mapMetrics.routeRange ? `${fmt2(mapMetrics.routeRange.typical)} 格` : '—',
      rangeOrCountText: mapMetrics.routeRange ? `P10–P90：${fmt2(mapMetrics.routeRange.min)}–${fmt2(mapMetrics.routeRange.max)} 格` : '',
      metricTag: mapMetrics.routeRange ? '可通行' : undefined,
      missingReason: mapMetrics.marchMissingReason ?? undefined,
    },
    {
      id: 'af-gold-exp',
      label: mapMetrics.goldForwardIsFlank ? '边家主金正前 / 低洼' : '主金正前 / 低洼',
      valueText: mapMetrics.goldForwardRatio !== null ? `${fmt1(mapMetrics.goldForwardRatio * 100)}%` : '—',
      rangeOrCountText:
        mapMetrics.goldLowerRatio !== null
          ? `低洼 ${fmt1(mapMetrics.goldLowerRatio * 100)}%${mapMetrics.goldForwardIsFlank ? '（边家样本）' : '（三扇区正前扇）'}`
          : '读取中',
    },
    {
      id: 'af-site-g2g',
      label: mapMetrics.g2gIsFlank ? '边家主金至次金' : '主金至次金',
      valueText: mapMetrics.g2gTiles !== null ? `${fmt2(mapMetrics.g2gTiles)} 格` : '—',
      rangeOrCountText:
        mapMetrics.siteGoldTiles !== null && mapMetrics.siteWoodTiles !== null
          ? `主金 ${fmt2(mapMetrics.siteGoldTiles)} / 主木 ${fmt2(mapMetrics.siteWoodTiles)} 格${mapMetrics.g2gIsFlank && mapMetrics.g2gAllTiles !== null ? ` · 全图 ${fmt2(mapMetrics.g2gAllTiles)}` : ''}`
          : '读取中',
      metricTag: mapMetrics.g2gTiles !== null ? '可通行' : undefined,
    },
  ];

  const calMeta = buildCalibrationMeta('阿拉伯', size, model, size === '1v1' ? '单挑可通行路线' : '边家接敌与资源位');
  const selfZh = civByEn(civ)?.zh ?? civ;
  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（阿拉伯）', ...calc.links.maps },
    {
      key: 'production',
      tool: 'production',
      label: `持续生产（${calc.panel.zh}）`,
      ...calc.links.production,
    },
    {
      key: 'sandbox',
      tool: 'sandbox',
      label: size === '1v1' ? `沙盘（${selfZh}）` : `沙盘（${selfZh} · 改用 1v1）`,
      ...calc.links.sandbox,
    },
  ];

  const duelDisabled = invalidFields.length > 0 || modelStatus !== 'ready';
  const duelDisabledReason = invalidFields.length > 0
    ? '请先修正或重置无效条件。'
    : modelStatus !== 'ready'
      ? '等待地图物理模型就绪后可用。'
      : undefined;

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...topicContent.boundaries, ...calMeta.warningLines],
    matrixRows56,
    matrixSummaryLine: '全 56 国均已派生封建步弓单价/产速/近远甲、A1–A5 延续档位与双靶场木金采集位依据。',
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    footerExtra: <StrategyArabiaFlankDuelCases disabled={duelDisabled} disabledReason={duelDisabledReason} />,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

export const arabiaFlankAdapter: StrategyTopicAdapter<ArabiaFlankState> = {
  mapId: 'arabia',
  topicSlug: 'flank-archer',
  requiresRelicData: false,
  supportedAges: [2, 3],
  defaultAge: 2,
  defaultCiv: 'Britons',
  ownQueryKeys: ARABIA_FLANK_OWN_QUERY_KEYS,
  createDefaultState(_size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return { ranges: 2, tc: true, dtier: 'p50', ctech: [199, 211], etech: [202], stc: shared.civ === 'Saxons' ? 1 : 0 };
    }
    return createDefaultArabiaFlankState(rt.core, rt.trees, shared.civ, shared.age);
  },
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return { state: { ranges: 2, tc: true, dtier: 'p50', ctech: [199, 211], etech: [202], stc: 0 }, invalidFields: [], droppedNotices: [] };
    }
    return parseArabiaFlankQuery(sp, rt.core, rt.trees, shared.civ, shared.age);
  },
  encodeQuery(state: ArabiaFlankState, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) return {};
    return encodeArabiaFlankQuery(state, rt.core, rt.trees, shared.civ, shared.age);
  },
  onSizeChange: (prev) => prev,
  onCivOrAgeChange(prev, nextShared, deps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? nextShared.civ;
    const prevAge = rt.prevShared?.age ?? nextShared.age;
    return sanitizeArabiaFlankTransition(prev, new Set(), prevCiv, prevAge, nextShared.civ, nextShared.age, deps.core, deps.trees, prevCiv === 'Saxons' && prev.stc !== 1);
  },
  patchSharedUrl(currentSp, patch, deps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? currentSp.get('civ') ?? 'Britons';
    const rawAge = currentSp.get('age');
    const prevAge = rt.prevShared?.age ?? (rawAge === '3' ? 3 : 2);
    return patchArabiaFlankShared(currentSp, patch, prevCiv, prevAge, deps.core, deps.trees);
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyArabiaFlankControls
      core={props.deps.core}
      trees={props.deps.trees}
      civ={props.shared.civ}
      age={props.shared.age}
      state={props.state}
      invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared}
      onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery}
    />
  ),
  renderResults: (props) => {
    const calc = computeArabiaFlank(props.state, props.shared.civ, props.shared.age, props.shared.size, props.deps.model, props.deps.core, props.deps.trees);
    return (
      <StrategyArabiaFlankResults
        state={props.state}
        calc={calc}
        hasInvalid={props.invalidFields.length > 0}
        onResetTopic={props.onResetTopic}
      />
    );
  },
};
