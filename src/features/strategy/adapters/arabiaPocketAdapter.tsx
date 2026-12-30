/**
 * 阿拉伯半岛第 4 专题「中路斥候与骑兵支援」懒加载适配器（issue 2674 / issue 2682）。
 * 严禁静态导入 sim2d-runtime；独立消费 arabia/4v4 固定基线；同规模 4v4 失败绝不传空目标 onRetryBaseline；
 * 双时代依据恒以 age = 2 起算；footerExtra 显式 fail-closed。
 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent, type StrategyCivHighlight } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ARABIA_POCKET_OWN_QUERY_KEYS,
  computeArabiaPocket,
  createDefaultArabiaPocketState,
  encodeArabiaPocketQuery,
  parseArabiaPocketQuery,
  patchArabiaPocketShared,
  patchArabiaPocketSize,
  sanitizeArabiaPocketTransition,
  type ArabiaPocketState,
} from '../../../domain/strategyArabiaPocket';
import {
  assembleArabiaPocketComparisonModel,
  computeArabiaPocketStage1,
} from '../comparison/arabiaPocketComparison';
import { StrategyArabiaPhysicalGrid } from '../components/StrategyArabiaPhysicalGrid';
import { StrategyArabiaPocketControls } from '../components/StrategyArabiaPocketControls';
import { StrategyArabiaPocketDuelCases } from '../components/StrategyArabiaPocketDuelCases';
import { StrategyArabiaPocketResults } from '../components/StrategyArabiaPocketResults';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { buildCalibrationMeta, fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyEvidenceDisclosureItem,
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
  StrategyToolLinkItem,
} from '../strategyWorkbenchContract';

function refinePocketHighlightEvidence(
  item: StrategyEvidenceDisclosureItem,
  hl: StrategyCivHighlight,
): StrategyEvidenceDisclosureItem {
  const hasUnit = (hl.evidenceRef.unitIds?.length ?? 0) > 0;
  if (!hasUnit || item.dataBasis.includes('基础面板')) return item;
  const mixedAges = item.dataBasis.includes('（封建时代）') && item.dataBasis.includes('（城堡时代）');
  const prefix = mixedAges
    ? '基础面板（未研铁匠与马厩/兵营科技，按各对象适用时代取数）：'
    : '基础面板（未研铁匠与马厩/兵营科技）：';
  return {
    ...item,
    dataBasis: `${prefix}${item.dataBasis}`,
  };
}

function buildModel(
  state: ArabiaPocketState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model, modelStatus } = deps;
  const { size, civ, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const invalidFields = rt.invalidFields ?? [];
  const topicContent = getTopicContent('arabia', 'pocket-cavalry')!;
  const calc = computeArabiaPocket(state, civ, age, size, model, core, trees);
  const { mapMetrics } = calc;

  const huntText = mapMetrics.deerRatio !== null && mapMetrics.chickenRatio !== null
    ? `鹿 ${fmt1(mapMetrics.deerRatio * 100)}% · 野鸡 ${fmt1(mapMetrics.chickenRatio * 100)}%`
    : '读取中';

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'pk-open',
      label: '基地最大开口',
      valueText: mapMetrics.openArcP50 !== null ? `${fmt1(mapMetrics.openArcP50)}°` : '—',
      rangeOrCountText: mapMetrics.blockedRatioP50 !== null
        ? `林缘遮挡 ${fmt1(mapMetrics.blockedRatioP50 * 100)}% · 10–20 格环带`
        : '读取中',
    },
    {
      id: 'pk-route-1',
      label: mapMetrics.card2Label,
      valueText: mapMetrics.card2Range ? `${fmt2(mapMetrics.card2Range.typical)} 格` : '—',
      rangeOrCountText: mapMetrics.card2Range
        ? `P10–P90：${fmt2(mapMetrics.card2Range.min)}–${fmt2(mapMetrics.card2Range.max)} 格`
        : '',
      metricTag: mapMetrics.card2Range ? '可通行' : undefined,
      missingReason: model && !mapMetrics.card2Range ? '缺少可通行路线。' : undefined,
    },
    size === '1v1'
      ? {
          id: 'pk-route-2',
          label: mapMetrics.card3Label,
          valueText: mapMetrics.card3ScoutSavedSec !== null ? `${fmt1(mapMetrics.card3ScoutSavedSec)} 秒` : '—',
          rangeOrCountText: '切至 3v3 或 4v4 查看双线支援',
        }
      : {
          id: 'pk-route-2',
          label: mapMetrics.card3Label,
          valueText: mapMetrics.card3Range ? `${fmt2(mapMetrics.card3Range.typical)} 格` : '—',
          rangeOrCountText: mapMetrics.card3Range
            ? `P10–P90：${fmt2(mapMetrics.card3Range.min)}–${fmt2(mapMetrics.card3Range.max)} 格`
            : '',
          metricTag: mapMetrics.card3Range ? '可通行' : undefined,
          missingReason: model && !mapMetrics.card3Range ? '缺少可通行路线。' : undefined,
        },
    {
      id: 'pk-elev',
      label: '中场高差',
      valueText: mapMetrics.midfieldElevP50 !== null ? `${fmt0Int(mapMetrics.midfieldElevP50)} 级` : '—',
      rangeOrCountText: huntText,
    },
  ];

  const modelNotReady = modelStatus !== 'ready';
  const modelWaitReason = modelStatus === 'error' ? '地图资料加载失败，请重试后使用。' : '正在读取地图资料…';
  const guardLink = (link: StrategyToolLinkItem): StrategyToolLinkItem =>
    modelNotReady ? { ...link, href: null, disabledReason: modelWaitReason } : link;

  const calMeta = buildCalibrationMeta(
    '阿拉伯',
    size,
    model,
    mapMetrics.enemyPocketP50 !== null
      ? `可通行中位数 · 对位敌内 ${fmt2(mapMetrics.enemyPocketP50)} 格`
      : '可通行中位数',
  );

  const toolLinks: readonly StrategyToolLinkItem[] = [
    guardLink({ key: 'maps', tool: 'maps', label: '阿拉伯地图', ...calc.links.maps }),
    guardLink({ key: 'flank', tool: 'strategy', label: '边路步弓', ...calc.links.flank }),
    guardLink({ key: 'production', tool: 'production', label: '持续生产', ...calc.links.production }),
    guardLink({ key: 'sandbox', tool: 'sandbox', label: '开局沙盘', ...calc.links.sandbox }),
  ];

  const duelDisabled = invalidFields.length > 0 || modelNotReady;
  const duelDisabledReason = invalidFields.length > 0
    ? '请先修正或重置无效条件。'
    : modelNotReady
      ? modelWaitReason
      : undefined;

  const selfZh = civByEn(civ)?.zh ?? civ;
  const badParams = new Set(invalidFields.map((f) => f.param));
  const hasBadOther = invalidFields.some((f) => f.param !== 'pt' && f.param !== 'u' && f.param !== 'mt' && f.param !== 'bldg');
  const unitMasked = hasBadOther || badParams.has('u') || badParams.has('mt');
  const ptMasked = hasBadOther || badParams.has('pt');
  const bldgMasked = hasBadOther || badParams.has('bldg');
  const conditionSummary = hasBadOther
    ? `${selfZh} · 待修正条件`
    : `${selfZh} · ${unitMasked ? '主力待修正' : calc.panel.zh} · ${ptMasked ? '分位待修正' : state.pt.toUpperCase()}`;
  const conditionSummaryAriaLabel = hasBadOther
    ? `当前条件：${selfZh}，请先修正无效参数`
    : `当前条件：${selfZh}，${age === 3 ? '城堡' : '封建'}时代，${size}，${unitMasked ? '主力兵种或科技待修正' : calc.panel.zh}，${bldgMasked ? '建筑数量待修正' : `${state.buildings} 座${calc.panel.buildingZh}`}，${ptMasked ? '行军分位待修正' : `分位 ${state.pt.toUpperCase()}`}`;

  return {
    physicalCards,
    physicalSectionTitle: '中路距离与基地开口',
    physicalCustomBody: <StrategyArabiaPhysicalGrid cards={physicalCards} />,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...topicContent.boundaries, ...calMeta.warningLines],
    matrixRows56: [],
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    conditionSummary,
    conditionSummaryAriaLabel,
    footerExtra: <StrategyArabiaPocketDuelCases disabled={duelDisabled} disabledReason={duelDisabledReason} />,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: modelNotReady,
  };
}

const fmt0Int = (n: number) => String(Math.round(n));

function ArabiaPocketComparisonSlot({
  shared,
  deps,
  baselineModel,
  baselineStatus,
  onRetryBaseline,
  onAssignCiv,
  onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<ArabiaPocketState>) {
  // P1-3：同规模（4v4）由外壳主失败横幅恢复，绝不透传空目标 onRetryBaseline
  const isCrossSize = shared.size !== '4v4';
  const effective4v4Model = isCrossSize ? (baselineModel ?? null) : deps.model;
  const effective4v4Status = isCrossSize ? baselineStatus : deps.modelStatus;

  const stage1 = useMemo(
    () => computeArabiaPocketStage1(deps.core, deps.trees, effective4v4Model),
    [deps.core, deps.trees, effective4v4Model],
  );
  // P2-1：固定双时代比较表统一以 age = 2 作依据起算时代，消除冷开 3 / 2->3 / 3->2 漂移
  const evidenceByCiv = useMemo(() => {
    const topicContent = getTopicContent('arabia', 'pocket-cavalry')!;
    const rawMap = groupEvidenceByCiv(topicContent.highlights, deps.core, deps.trees, 2);
    const hlByKey = new Map(topicContent.highlights.map((h) => [`${h.column}:${h.civ}`, h]));
    const refined = new Map<string, StrategyEvidenceDisclosureItem[]>();
    for (const [civEn, items] of rawMap.entries()) {
      refined.set(
        civEn,
        items.map((ev) => {
          const meta = hlByKey.get(ev.id);
          return meta ? refinePocketHighlightEvidence(ev, meta) : ev;
        }),
      );
    }
    return refined;
  }, [deps.core, deps.trees]);

  const retryHandler = isCrossSize ? onRetryBaseline : undefined;
  const model = useMemo(
    () => assembleArabiaPocketComparisonModel({
      stage1,
      currentSize: shared.size,
      effective4v4Status,
      isCrossSize,
      onRetryBaseline: retryHandler,
      evidenceByCiv,
    }),
    [stage1, shared.size, effective4v4Status, isCrossSize, retryHandler, evidenceByCiv],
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

export const arabiaPocketAdapter: StrategyTopicAdapter<ArabiaPocketState> = {
  mapId: 'arabia',
  topicSlug: 'pocket-cavalry',
  requiresRelicData: false,
  supportedAges: [2, 3],
  defaultAge: 2,
  defaultCiv: 'Magyars',
  ownQueryKeys: ARABIA_POCKET_OWN_QUERY_KEYS,
  createDefaultState(_size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return { buildings: shared.age === 3 ? 2 : 1, unitId: shared.age === 3 ? 38 : 448, paidTechs: [], pt: 'p50' };
    }
    return createDefaultArabiaPocketState(rt.core, rt.trees, shared.civ, shared.age);
  },
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return {
        state: { buildings: shared.age === 3 ? 2 : 1, unitId: shared.age === 3 ? 38 : 448, paidTechs: [], pt: 'p50' },
        invalidFields: [],
        droppedNotices: [],
      };
    }
    return parseArabiaPocketQuery(sp, rt.core, rt.trees, shared.civ, shared.age);
  },
  encodeQuery(state: ArabiaPocketState, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) return {};
    return encodeArabiaPocketQuery(state, rt.core, rt.trees, shared.civ, shared.age);
  },
  onSizeChange: (prev) => prev,
  onCivOrAgeChange(prev, nextShared, deps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? nextShared.civ;
    const prevAge = rt.prevShared?.age ?? nextShared.age;
    return sanitizeArabiaPocketTransition(prev, new Set(), prevCiv, prevAge, nextShared.civ, nextShared.age, deps.core, deps.trees);
  },
  patchSharedUrl(currentSp, patch, deps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? currentSp.get('civ') ?? 'Magyars';
    const rawAge = currentSp.get('age');
    const prevAge = rt.prevShared?.age ?? (rawAge === '3' ? 3 : 2);
    return patchArabiaPocketShared(currentSp, patch, prevCiv, prevAge, deps.core, deps.trees);
  },
  patchSizeUrl(currentSp, nextSize) {
    return patchArabiaPocketSize(currentSp, nextSize);
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyArabiaPocketControls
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
    const calc = computeArabiaPocket(props.state, props.shared.civ, props.shared.age, props.shared.size, props.deps.model, props.deps.core, props.deps.trees);
    return (
      <StrategyArabiaPocketResults
        core={props.deps.core}
        state={props.state}
        calc={calc}
        hasInvalid={props.invalidFields.length > 0}
        invalidFields={props.invalidFields}
        onResetTopic={props.onResetTopic}
      />
    );
  },
  renderCivComparison: (props) => <ArabiaPocketComparisonSlot {...props} />,
};
