/** 阿拉伯半岛专题一「高地控坡」懒加载适配器实现（issue 2645）。 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ARABIA_HILL_OWN_QUERY_KEYS,
  buildArabiaHillMatrix56,
  computeArabiaHill,
  createDefaultArabiaHillState,
  encodeArabiaHillQuery,
  parseArabiaHillQuery,
  sanitizeArabiaHillForCivOrAge,
  type ArabiaHillState,
} from '../../../domain/strategyArabiaHill';
import {
  buildStrategyDuelLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
} from '../../../domain/strategyDeepLinks';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyArabiaHillControls, StrategyArabiaHillResults } from '../components/StrategyArabiaHillPanel';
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
  state: ArabiaHillState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, opp, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('arabia', 'hill-control')!;
  const comp = computeArabiaHill(state, civ, opp, age, core, trees);
  const matrixRaw = buildArabiaHillMatrix56(core, trees, age);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, age);
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => ({
    civEn: r.civEn, civZh: r.civZh, cols: r.cols, evidenceItems: evMap.get(r.civEn) ?? [],
  }));

  const mid = model?.elevationProfile?.midfieldMaxElevationRange;
  const lower = model?.elevationProfile?.mainGoldElevationContrast;
  const fwd = model?.goldExposureStats?.sectorCounts;
  const totalSpawns = model?.goldExposureStats?.totalSpawns;
  const openArc = model?.opennessProfile?.maxContiguousOpenArcDeg;

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'ar-mid-elev',
      label: '中场高差',
      valueText: mid ? `${fmt1(mid.p50)} 级` : '—',
      rangeOrCountText: mid ? `P10–P90：${fmt1(mid.p10)}–${fmt1(mid.p90)} 级` : '读取中',
    },
    {
      id: 'ar-gold-low',
      label: '主金低洼',
      valueText: lower ? `${fmt1(lower.lowerRatio * 100)}%` : '—',
      rangeOrCountText: lower ? `${lower.lowerCount}/${lower.totalSpawns} 出生位` : '读取中',
    },
    {
      id: 'ar-gold-fwd',
      label: '主金三扇区前露',
      valueText: fwd && totalSpawns ? `${fmt1((fwd.forward / totalSpawns) * 100)}%` : '—',
      rangeOrCountText: fwd && totalSpawns ? `${fwd.forward}/${totalSpawns}（±60°）` : '读取中',
    },
    {
      id: 'ar-open-arc',
      label: '基地最大开口',
      valueText: openArc ? `${fmt1(openArc.p50)}°` : '—',
      rangeOrCountText: openArc ? `P10–P90：${fmt1(openArc.p10)}–${fmt1(openArc.p90)}°` : '读取中',
    },
  ];

  const calMeta = buildCalibrationMeta('阿拉伯', size, model, '三扇区前露与高地统计');
  const maps = buildStrategyMapsLink('arabia', size, 'hill-control');
  const duel = comp.ok && comp.selfUnit && comp.oppUnit
    ? buildStrategyDuelLink(core, trees, {
        a: { uid: comp.selfUnit.id, civ, age, techs: [] },
        b: { uid: comp.oppUnit.id, civ: opp, age, techs: [] },
        elevation: state.hillSide === 'self' ? 'a' : 'b',
        note: `带入当前高地优势方（${state.hillSide === 'self' ? '己方' : '对手'}居高）。`,
      })
    : { href: null, disabledReason: comp.unavailableReason ?? '当前单位不可导出。' };
  const formations = buildStrategyFormationsLink(civ, age, 0, undefined, rt.formationRoutes);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（阿拉伯）', ...maps },
    { key: 'duel', tool: 'duel', label: '单位 PK（高地对照）', ...duel },
    { key: 'formations', tool: 'formations', label: `阵容推荐（${civByEn(civ)?.zh ?? civ}）`, ...formations },
  ];

  const selfRow = matrixRaw.find((r) => r.civEn === civ);
  const oppRow = matrixRaw.find((r) => r.civEn === opp);
  const pairSummary = [
    { label: '居高输出', selfValue: selfRow ? `×${fmt2(selfRow.highDmgMul)}` : '—', oppValue: oppRow ? `×${fmt2(oppRow.highDmgMul)}` : '—' },
    { label: '居高承伤', selfValue: selfRow ? `×${fmt2(selfRow.highDefMul)}` : '—', oppValue: oppRow ? `×${fmt2(oppRow.highDefMul)}` : '—' },
    { label: '弩手准入', selfValue: selfRow?.hasXbow ? '可训练' : '不可训练', oppValue: oppRow?.hasXbow ? '可训练' : '不可训练' },
  ];

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...topicContent.boundaries, ...calMeta.warningLines],
    pairSummary,
    matrixRows56,
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

export const arabiaHillAdapter: StrategyTopicAdapter<ArabiaHillState> = {
  mapId: 'arabia',
  topicSlug: 'hill-control',
  requiresRelicData: false,
  supportedAges: [2, 3, 4],
  defaultAge: 3,
  defaultCiv: 'Tatars',
  defaultOpp: 'Georgians',
  ownQueryKeys: ARABIA_HILL_OWN_QUERY_KEYS,
  createDefaultState: () => createDefaultArabiaHillState(),
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return parseArabiaHillQuery(sp, rt.core, rt.trees, shared.civ, shared.opp, shared.age);
  },
  encodeQuery: (state) => encodeArabiaHillQuery(state),
  onSizeChange: (prev) => prev,
  onCivOrAgeChange(prev, nextShared, deps) {
    return sanitizeArabiaHillForCivOrAge(prev, nextShared.civ, nextShared.opp, nextShared.age, deps.core, deps.trees);
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyArabiaHillControls
      core={props.deps.core} trees={props.deps.trees}
      civ={props.shared.civ} opp={props.shared.opp} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
    />
  ),
  renderResults: (props) => (
    <StrategyArabiaHillResults
      core={props.deps.core} trees={props.deps.trees}
      civ={props.shared.civ} opp={props.shared.opp} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onResetTopic={props.onResetTopic}
    />
  ),
};
