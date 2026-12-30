/** 游牧专题一「抢海渔业账与省木回本」纯单方懒加载适配器（issue 2666 / issue 2683，零 buildSimPhysics 依赖）。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategySandboxHref,
} from '../../../domain/strategyDeepLinks';
import {
  createDefaultNomadDockState,
  encodeNomadDockQuery,
  NOMAD_DOCK_OWN_QUERY_KEYS,
  parseNomadDockQuery,
  resolveNomadFishSampleDist,
  type NomadDockState,
} from '../../../domain/strategyNomadDock';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { buildNomadDockComparisonModel } from '../components/nomadDockComparison';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { StrategyNomadDockControls, StrategyNomadDockResults } from '../components/StrategyNomadDockPanel';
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

function focusDockFishDistField() {
  const panel = document.getElementById('st-controls-panel');
  if (panel?.hidden) {
    document.getElementById('st-cond-toggle')?.click();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const input = document.getElementById('st-dock-fdist');
        input?.scrollIntoView({ behavior: 'auto', block: 'center' });
        input?.focus({ preventScroll: true });
      });
    });
    return;
  }
  const input = document.getElementById('st-dock-fdist');
  input?.scrollIntoView({ behavior: 'auto', block: 'center' });
  input?.focus({ preventScroll: true });
}

function buildModel(
  state: NomadDockState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ } = shared;
  const topicContent = getTopicContent('nomad', 'dock-boom')!;

  const np = model?.nomadProfile;
  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'nm-sea',
      label: '海域占比',
      valueText: np ? `${fmt1(np.seaAreaRatio.p50 * 100)}%` : '—',
      rangeOrCountText: np ? `P10–P90：${fmt1(np.seaAreaRatio.p10 * 100)}–${fmt1(np.seaAreaRatio.p90 * 100)}%` : '读取中',
    },
    {
      id: 'nm-fish',
      label: '人均深海 / 岸鱼',
      valueText: np ? `${fmt1(np.fisheryPerPlayer.deepFishPerPlayer.p50)} / ${fmt1(np.fisheryPerPlayer.shoreFishPerPlayer.p50)}` : '—',
      rangeOrCountText: np ? '按有效出生位统计' : '读取中',
    },
    {
      id: 'nm-dock-ratio',
      label: '首坞率（360s 内）',
      valueText: np?.firstDockBuildRatio ? `${fmt1(np.firstDockBuildRatio.ratio * 100)}%` : '—',
      rangeOrCountText: np?.firstDockBuildRatio ? `${np.firstDockBuildRatio.count}/${np.firstDockBuildRatio.total} 出生位` : '读取中',
    },
    {
      id: 'nm-fish-dist',
      label: '前三近深海鱼',
      valueText: np ? `${fmt2(np.dockToDeepFishWaterTiles.nearest1.p50)} 格` : '—',
      rangeOrCountText: np
        ? `第 2/3 近：${fmt2(np.dockToDeepFishWaterTiles.nearest2?.p50 ?? 0)} / ${fmt2(np.dockToDeepFishWaterTiles.nearest3?.p50 ?? 0)} 格`
        : '读取中',
    },
  ];

  const civZh = civByEn(civ)?.zh ?? civ;
  const rtInvalid = getStrategyAdapterRuntimeCtx().invalidFields ?? [];
  const sizeInvalid = rtInvalid.some((f) => f.param === 'size');
  const usesSampleDist = state.fishDist.source !== 'custom' || state.fishDist.value === null;
  const effectiveDist = state.fishDist.source === 'custom'
    ? state.fishDist.value
    : sizeInvalid
      ? null
      : resolveNomadFishSampleDist(model, state.fishTier);
  const distText = sizeInvalid && usesSampleDist
    ? '规模待修正'
    : effectiveDist !== null
      ? `${fmt2(effectiveDist)}\u00A0格`
      : '缺样本';
  const distSrc = state.fishDist.source === 'custom' ? '自定义' : '样本默认';
  const conditionSummary = `${civZh} · ${state.boats}\u00A0艘 · ${state.minutes}\u00A0分 · ${distText}`;
  const conditionSummaryAriaLabel = `当前条件：${size}，黑暗时代，${civZh}，${state.boats}\u00A0艘渔船，观察时长 ${state.minutes}\u00A0分钟，深海鱼水路距离 ${distText}（${distSrc}）`;

  const calMeta = buildCalibrationMeta('游牧', size, model, '渔业资源与水路中位数');
  const maps = buildStrategyMapsLink('nomad', size, 'dock-boom');
  const sandbox = buildStrategySandboxHref({ mapId: 'nomad', civ, size });
  const prod = buildStrategyProductionLink(core, trees, civ, 1, 13, 45, []);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（游牧）', ...maps },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${civZh}）` : `沙盘（${civZh} · 改用 1v1）`, ...sandbox },
    { key: 'production', tool: 'production', label: '生产与费用（渔船 · 1 座船坞）', ...prod },
  ];

  return {
    physicalCards,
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

function NomadDockComparisonSlot({
  shared, state, deps, invalidFields, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<NomadDockState>) {
  // 明传当前有效水路距离（缺样本或依赖样本但规模无效时传 null，绝不硬回退 3.71）。
  const distInvalid = invalidFields.some((f) => f.param === 'fdist' || f.param === 'fsrc' || f.param === 'ftier');
  const sizeInvalid = invalidFields.some((f) => f.param === 'size');
  const usesSampleDist = state.fishDist.source !== 'custom' || state.fishDist.value === null;
  const sizeBlocksDist = sizeInvalid && usesSampleDist;
  const effectiveFishDist = state.fishDist.source === 'custom'
    ? state.fishDist.value
    : sizeInvalid
      ? null
      : resolveNomadFishSampleDist(deps.model, state.fishTier);

  const model = useMemo(
    () =>
      buildNomadDockComparisonModel({
        core: deps.core,
        trees: deps.trees,
        effectiveFishDist,
        distInvalid,
        sizeInvalid: sizeBlocksDist,
        onFocusFishDist: focusDockFishDistField,
      }),
    [deps.core, deps.trees, effectiveFishDist, distInvalid, sizeBlocksDist],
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

export const nomadDockAdapter: StrategyTopicAdapter<NomadDockState> = {
  mapId: 'nomad',
  topicSlug: 'dock-boom',
  requiresRelicData: false,
  supportedAges: [1],
  defaultAge: 1,
  defaultCiv: 'Spanish',
  ownQueryKeys: NOMAD_DOCK_OWN_QUERY_KEYS,
  createDefaultState: (_size: MapMatchSize, model: MapPhysicalModel | null) => createDefaultNomadDockState(model),
  parseQuery: (sp, _size, model) => parseNomadDockQuery(sp, model),
  encodeQuery: (state) => encodeNomadDockQuery(state),
  onSizeChange: (prev, _nextSize, nextModel) => {
    if (prev.fishDist.source === 'custom') return prev;
    return { ...prev, fishDist: { value: resolveNomadFishSampleDist(nextModel, prev.fishTier), source: 'sample_default' } };
  },
  onCivOrAgeChange: (prev) => ({ state: prev, removedLabels: [] }),
  patchSharedUrl(currentSp, patch) {
    const nextSp = new URLSearchParams(currentSp);
    if (patch.civ !== undefined) nextSp.set('civ', patch.civ);
    return { nextSp, removedLabels: [] };
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyNomadDockControls
      model={props.deps.model} civ={props.shared.civ}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery}
    />
  ),
  renderResults: (props) => (
    <StrategyNomadDockResults
      core={props.deps.core} trees={props.deps.trees} model={props.deps.model}
      modelStatus={props.deps.modelStatus} onRetryModel={props.onRetryModel}
      civ={props.shared.civ}
      state={props.state} invalidFields={props.invalidFields}
      onChangeState={props.onChangeState} onPatchQuery={props.onPatchQuery}
      onResetTopic={props.onResetTopic}
      onFocusFishDist={focusDockFishDistField}
    />
  ),
  renderCivComparison: (props) => <NomadDockComparisonSlot {...props} />,
};
