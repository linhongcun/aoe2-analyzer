/**
 * 阿拉伯半岛第 4 专题「中路斥候与骑兵支援」懒加载适配器（issue 2674）。
 * 严禁静态导入 sim2d-runtime；独立消费 arabia/4v4 固定基线模型，footerExtra 显式 fail-closed。
 */
import { getTopicContent, type StrategyCivHighlight } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  ARABIA_POCKET_OWN_QUERY_KEYS,
  computeArabiaPocket,
  createDefaultArabiaPocketState,
  encodeArabiaPocketQuery,
  normalizePocketAge,
  parseArabiaPocketQuery,
  patchArabiaPocketShared,
  patchArabiaPocketSize,
  sanitizeArabiaPocketTransition,
  type ArabiaPocketState,
} from '../../../domain/strategyArabiaPocket';
import { buildArabiaPocketMatrix56, buildArabiaPocketRowEvidence } from '../../../domain/strategyArabiaPocketMatrix';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyArabiaPocketControls } from '../components/StrategyArabiaPocketControls';
import { StrategyArabiaPocketDuelCases } from '../components/StrategyArabiaPocketDuelCases';
import { StrategyArabiaPocketResults } from '../components/StrategyArabiaPocketResults';
import { buildCalibrationMeta, fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyEvidenceDisclosureItem,
  StrategyMatrixCivRow,
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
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

  // 56 国固定基线矩阵只消费独立的 arabia/4v4 模型，严禁泄漏当前 1v1/2v2/3v3 实时模型
  const baseline4v4Model: MapPhysicalModel | null = size === '4v4' ? model : (rt.baselineModel ?? null);
  const baselineStatus = size === '4v4' ? modelStatus : (rt.baselineStatus ?? (baseline4v4Model ? 'ready' : 'loading'));
  const onRetryBaseline = rt.onRetryBaseline;

  const matrixRaw = buildArabiaPocketMatrix56(core, trees, baseline4v4Model);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, normalizePocketAge(age));
  const hlByKey = new Map(topicContent.highlights.map((h) => [`${h.column}:${h.civ}`, h]));
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => {
    const hl = (evMap.get(r.civEn) ?? []).map((ev) => {
      const meta = hlByKey.get(ev.id);
      return meta ? refinePocketHighlightEvidence(ev, meta) : ev;
    });
    const baseEv = buildArabiaPocketRowEvidence(r);
    return {
      civEn: r.civEn,
      civZh: r.civZh,
      cols: r.cols,
      evidenceItems: hl.length > 0 ? [...hl, baseEv] : [baseEv],
    };
  });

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

  const baselineNotice = size !== '4v4' && baselineStatus === 'error' ? (
    <div className="st-form-retry" role="note" data-testid="pocket-baseline-retry">
      <span>4v4 基线地图切片加载失败，逐国矩阵驰援用时暂待定。</span>
      {onRetryBaseline && (
        <button type="button" className="st-btn st-btn-secondary" onClick={onRetryBaseline}>
          重试 4v4 基线
        </button>
      )}
    </div>
  ) : size !== '4v4' && baselineStatus === 'loading' ? (
    <p className="st-muted-xs" role="status">正在读取 4v4 基线地图切片以补全逐国矩阵驰援用时…</p>
  ) : null;

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...topicContent.boundaries, ...calMeta.warningLines],
    matrixRows56,
    matrixSummaryLine: baseline4v4Model
      ? '全 56 国矩阵均基于独立的阿拉伯 4v4 固定基线模型派生，与上方实时规模互不干扰。'
      : '4v4 基线切片尚未就绪，矩阵驰援用时暂待定（不以当前规模替代）。',
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    footerExtra: (
      <>
        {baselineNotice}
        <StrategyArabiaPocketDuelCases disabled={duelDisabled} disabledReason={duelDisabledReason} />
      </>
    ),
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: modelNotReady,
  };
}

const fmt0Int = (n: number) => String(Math.round(n));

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
      />
    );
  },
};
