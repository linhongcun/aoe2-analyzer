/** 阿拉伯半岛专题一「高地控坡」纯单方懒加载适配器（issue 2666）。 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ARABIA_HILL_OWN_QUERY_KEYS,
  buildArabiaHillMatrix56,
  buildArabiaHillRowEvidence,
  computeArabiaHill,
  createDefaultArabiaHillState,
  encodeArabiaHillQuery,
  HILL_NEUTRAL_TARGET_CIV,
  hillPosToElevation,
  parseArabiaHillQuery,
  patchArabiaHillShared,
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
import { buildCalibrationMeta, fmt1, groupEvidenceByCiv } from '../strategyFormatHelpers';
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
  const { size, civ, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('arabia', 'hill-control')!;
  const comp = computeArabiaHill(state, civ, age, core, trees);
  const matrixRaw = buildArabiaHillMatrix56(core, trees, age);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, age);
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => {
    const hl = evMap.get(r.civEn) ?? [];
    return {
      civEn: r.civEn, civZh: r.civZh, cols: r.cols,
      evidenceItems: hl.length > 0 ? hl : [buildArabiaHillRowEvidence(r)],
    };
  });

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
  const techSpec = state.techTier === 'full' ? ('c' as const) : [];
  const duel = comp.ok && comp.selfUnit && comp.canRun2dDuel
    ? buildStrategyDuelLink(core, trees, {
        a: { uid: comp.selfUnit.id, civ, age, techs: techSpec },
        b: { uid: comp.selfUnit.id, civ: HILL_NEUTRAL_TARGET_CIV, age, techs: techSpec },
        elevation: hillPosToElevation(state.hillPos),
        note: comp.hasRandomAccuracy
          ? '同兵种对通用标靶（中国，100% 双零加成），可运行 10 局蒙特卡洛复验。'
          : '同兵种对通用标靶（中国，100% 双零加成），可进入单位 PK 复验。',
      })
    : {
        href: null,
        disabledReason: !comp.targetCheck.neutral
          ? (comp.targetCheck.reason ?? comp.unavailableReason ?? '此组合尚未核实通用标靶，暂不复验。')
          : comp.activeScenario?.simStatus === 'both-no-attack'
            ? '双方均无法普攻，无法进行 2D 战斗复核。'
            : '当前单位无法进行 2D 战斗复核。',
      };
  const formations = buildStrategyFormationsLink(civ, age, 0, undefined, rt.formationRoutes);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（阿拉伯）', ...maps },
    { key: 'duel', tool: 'duel', label: '在单位 PK 复验', ...duel },
    { key: 'formations', tool: 'formations', label: `阵容推荐（${civByEn(civ)?.zh ?? civ}）`, ...formations },
  ];

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...topicContent.boundaries, ...calMeta.warningLines],
    matrixRows56,
    matrixSummaryLine: '全 56 国均已派生居高输出/承伤倍率、远程与扳指弹道准入及反远程攻城主力依据。',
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
  ownQueryKeys: ARABIA_HILL_OWN_QUERY_KEYS,
  createDefaultState: () => createDefaultArabiaHillState(),
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return parseArabiaHillQuery(sp, rt.core, rt.trees, shared.civ, shared.age);
  },
  encodeQuery: (state) => encodeArabiaHillQuery(state),
  onSizeChange: (prev) => prev,
  onCivOrAgeChange(prev, nextShared, deps) {
    return sanitizeArabiaHillForCivOrAge(prev, nextShared.civ, nextShared.age, deps.core, deps.trees);
  },
  patchSharedUrl(currentSp, patch, deps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? currentSp.get('civ') ?? 'Tatars';
    const prevAge = rt.prevShared?.age ?? ((Number(currentSp.get('age')) || 3) as 2 | 3 | 4);
    return patchArabiaHillShared(currentSp, patch, prevCiv, prevAge, deps.core, deps.trees);
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyArabiaHillControls
      core={props.deps.core} trees={props.deps.trees}
      civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery}
    />
  ),
  renderResults: (props) => (
    <StrategyArabiaHillResults
      core={props.deps.core} trees={props.deps.trees}
      civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onResetTopic={props.onResetTopic}
    />
  ),
};
