/** 黑森林专题一「窄口封墙与决战推进」纯单方懒加载适配器（issue 2666 / issue 2683）。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { DATA_SOURCES } from '../../../data/sources';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  BF_CHOKE_OWN_QUERY_KEYS,
  computeBfChoke,
  createDefaultBfChokeState,
  encodeBfChokeQuery,
  parseBfChokeQuery,
  patchBfChokeShared,
  resolveChokeSampleWidth,
  sanitizeBfChokeForCiv,
  type BfChokeState,
} from '../../../domain/strategyBlackForestChoke';
import { buildBfChokeMixPlan } from '../../../domain/strategyBlackForestChokeMix';
import {
  buildStrategyConstructionLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
} from '../../../domain/strategyDeepLinks';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { buildBlackForestChokeComparisonModel } from '../components/blackForestChokeComparison';
import { BfChokeMixPreview } from '../components/StrategyBlackForestChokeFirepowerCard';
import { StrategyBlackForestChokeControls, StrategyBlackForestChokeResults } from '../components/StrategyBlackForestChokePanel';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { buildCalibrationMeta, fmt1, fmt2 } from '../strategyFormatHelpers';
import type {
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
  StrategyToolLinkItem,
} from '../strategyWorkbenchContract';

const AGE_ZH: Readonly<Record<2 | 3 | 4, string>> = { 2: '封建', 3: '城堡', 4: '帝王' };

function buildModel(
  state: BfChokeState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('black-forest', 'chokepoint')!;
  const comp = computeBfChoke(state, civ, age, model, core, trees);

  const cp = model?.chokepointProfile;
  const isSingleSample = cp?.sampleMatchCount === 1;
  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'bf-choke-w',
      label: '主隘口宽',
      valueText: cp ? `${fmt1(cp.mainChokeWidthTiles.p50)} 格` : '—',
      rangeOrCountText: cp ? (isSingleSample ? '单局观测值' : `P10–P90：${fmt1(cp.mainChokeWidthTiles.p10)}–${fmt1(cp.mainChokeWidthTiles.p90)} 格`) : '读取中',
    },
    {
      id: 'bf-extra-ch',
      label: '额外通道率',
      valueText: cp ? `${fmt1(cp.extraChannelOccurrenceRatio.ratio * 100)}%` : '—',
      rangeOrCountText: cp ? `${cp.extraChannelOccurrenceRatio.count}/${cp.extraChannelOccurrenceRatio.total} 前线对` : '读取中',
    },
    {
      id: 'bf-detour',
      label: '绕路比',
      valueText: cp ? `${fmt2(cp.detourRatio.p50)}` : '—',
      rangeOrCountText: cp ? (isSingleSample ? '单局观测值' : `P10–P90：${fmt2(cp.detourRatio.p10)}–${fmt2(cp.detourRatio.p90)}`) : '读取中',
    },
    {
      id: 'bf-pond',
      label: '家池率',
      valueText: cp ? `${fmt1(cp.homePondPresenceRatio.ratio * 100)}%` : '—',
      rangeOrCountText: cp ? `${cp.homePondPresenceRatio.count}/${cp.homePondPresenceRatio.total} 出生位` : '读取中',
    },
  ];

  const calMeta = buildCalibrationMeta('黑森林', size, model, '主隘口与通道分布');
  const maps = buildStrategyMapsLink('black-forest', size, 'chokepoint');
  const selWall = comp.selectedWall;
  const cons = selWall.usable
    ? buildStrategyConstructionLink({
        buildingId: selWall.buildingId,
        civ,
        age,
        techs: [],
        builders: String(state.builders),
        baseline: '1',
        hasTownCenter: true,
        task: '',
        walk: '3',
        farm: '0',
      })
    : { href: null, disabledReason: '本文明不能修建石墙，已选木栅栏。' };
  const civZh = civByEn(civ)?.zh ?? civ;
  const formations = buildStrategyFormationsLink(civ, age, 0, undefined, rt.formationRoutes);
  const mixPlan = buildBfChokeMixPlan(core, trees, civ, age, DATA_SOURCES);
  const wallZh = state.wall === 'stone' ? '石墙' : '木栅栏';
  const widthText = comp.effectiveWidth !== null ? `${comp.effectiveWidth} 格` : '—';
  const srcText = state.width.source === 'custom' ? '自定义' : '样本默认';
  const conditionSummary = `${civZh} · ${wallZh} · ${widthText} · ${state.builders} 民`;
  const conditionSummaryAriaLabel = `当前条件：${size}，${AGE_ZH[age as 2 | 3 | 4] ?? '帝王'}时代，${civZh}，${wallZh}，窄口宽度 ${widthText}（${srcText}），${state.builders} 名施工村民`;

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（黑森林）', ...maps },
    { key: 'construction', tool: 'construction', label: `多人施工（单段 · ${state.builders} 名村民）`, ...cons },
    {
      key: 'duel-mix',
      tool: 'duel',
      label: '混编对战（窄口）',
      href: mixPlan.ok ? mixPlan.href : null,
      note: mixPlan.ok ? mixPlan.previewText : mixPlan.reason,
      noteContent: <BfChokeMixPreview plan={mixPlan} />,
      ...(mixPlan.ok ? {} : { disabledReason: mixPlan.reason }),
    },
    { key: 'formations', tool: 'formations', label: `阵容推荐（${civZh}）`, ...formations },
  ];

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...calMeta.warningLines, ...topicContent.boundaries],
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

function BlackForestChokeComparisonSlot({
  shared, deps, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<BfChokeState>) {
  // 跨时代 3 民单段石墙 0/56 差异，顶层 useMemo 仅依赖 [core, trees]。
  const model = useMemo(
    () => buildBlackForestChokeComparisonModel(deps.core, deps.trees),
    [deps.core, deps.trees],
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

export const blackForestChokeAdapter: StrategyTopicAdapter<BfChokeState> = {
  mapId: 'black-forest',
  topicSlug: 'chokepoint',
  requiresRelicData: false,
  supportedAges: [2, 3, 4],
  defaultAge: 4,
  defaultCiv: 'Celts',
  ownQueryKeys: BF_CHOKE_OWN_QUERY_KEYS,
  createDefaultState: (_size: MapMatchSize, model: MapPhysicalModel | null) => createDefaultBfChokeState(model),
  parseQuery: (sp, _size, model, shared) => {
    const rt = getStrategyAdapterRuntimeCtx();
    return parseBfChokeQuery(sp, model, { core: rt.core, trees: rt.trees, civ: shared.civ, age: shared.age });
  },
  encodeQuery: (state) => encodeBfChokeQuery(state),
  onSizeChange: (prev, _nextSize, nextModel) => {
    if (prev.width.source === 'custom') return prev;
    return { ...prev, width: { value: resolveChokeSampleWidth(nextModel), source: 'sample_default' } };
  },
  onCivOrAgeChange: (prev, nextShared, deps) => sanitizeBfChokeForCiv(prev, nextShared.civ, nextShared.age, deps.core, deps.trees),
  patchSharedUrl(currentSp, patch, deps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? currentSp.get('civ') ?? 'Celts';
    const prevAge = rt.prevShared?.age ?? ((Number(currentSp.get('age')) || 4) as 2 | 3 | 4);
    return patchBfChokeShared(currentSp, patch, prevCiv, prevAge, deps.core, deps.trees);
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyBlackForestChokeControls
      core={props.deps.core} trees={props.deps.trees}
      civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields} model={props.deps.model}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery}
    />
  ),
  renderResults: (props) => (
    <StrategyBlackForestChokeResults
      core={props.deps.core} trees={props.deps.trees}
      model={props.deps.model} size={props.shared.size}
      civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onResetTopic={props.onResetTopic}
    />
  ),
  renderCivComparison: (props) => <BlackForestChokeComparisonSlot {...props} />,
};
