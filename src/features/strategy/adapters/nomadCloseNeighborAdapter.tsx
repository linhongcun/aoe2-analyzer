/** 游牧专题二「近邻前置拍堡与拆城」纯单方懒加载适配器（issue 2666 / issue 2683）。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  buildStrategyConstructionLink,
  buildStrategyMapsLink,
  buildStrategySiegeLink,
} from '../../../domain/strategyDeepLinks';
import {
  computeNomadClose,
  createDefaultNomadCloseState,
  encodeNomadCloseQuery,
  NOMAD_CLOSE_OWN_QUERY_KEYS,
  parseNomadCloseQuery,
  patchNomadCloseShared,
  resolveDropWindow,
  type NomadCloseState,
} from '../../../domain/strategyNomadCloseNeighbor';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import {
  buildNomadCloseComparisonModel,
  buildNomadCloseComparisonStage1,
} from '../components/nomadCloseNeighborComparison';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { StrategyNomadCloseControls, StrategyNomadCloseResults } from '../components/StrategyNomadCloseNeighborPanel';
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

const fmtGap = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(Number(n.toFixed(2))));

function buildModel(
  state: NomadCloseState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, age } = shared;
  const topicContent = getTopicContent('nomad', 'close-neighbor')!;
  const comp = computeNomadClose(state, civ, age, model, core, trees);

  const np = model?.nomadProfile;
  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'nm-drop',
      label: '3 民落基 P50',
      valueText: np ? `${fmt2(np.tcDropFoundationSec.p50)} 秒` : '—',
      rangeOrCountText: np ? `范围 ${fmt2(np.tcDropFoundationSec.min)}–${fmt2(np.tcDropFoundationSec.max)} 秒` : '读取中',
    },
    {
      id: 'nm-enemy-tc',
      label: '最近敌 TC 可通行',
      valueText: np ? `${fmt2(np.nearestEnemyTcWalkableTiles.p50)} 格` : '—',
      rangeOrCountText: np ? `直线 P50：${fmt2(np.nearestEnemyTcTiles.p50)} 格` : '读取中',
      metricTag: np ? '可通行' : undefined,
    },
    {
      id: 'nm-close-rate',
      label: '<18 / <25 格贴脸率',
      valueText: np ? `${fmt1(np.closeDropRates.under18PlayerRatio.ratio * 100)}% / ${fmt1(np.closeDropRates.under25PlayerRatio.ratio * 100)}%` : '—',
      rangeOrCountText: np ? `${np.closeDropRates.under18PlayerRatio.count} / ${np.closeDropRates.under25PlayerRatio.count}（共 ${np.closeDropRates.under18PlayerRatio.total}）` : '读取中',
    },
    {
      id: 'nm-stone15',
      label: 'TC 15 格内有石',
      valueText: np ? `${fmt1(np.tc15TileReachable.stonePresenceRatio.ratio * 100)}%` : '—',
      rangeOrCountText: np ? `${np.tc15TileReachable.stonePresenceRatio.count}/${np.tc15TileReachable.stonePresenceRatio.total} 出生位` : '读取中',
    },
  ];

  const civZh = civByEn(civ)?.zh ?? civ;
  const ageZh = age === 2 ? '封建' : '城堡';
  const d1Src = state.selfDropSec.source === 'custom' ? '自定义' : '样本默认';
  const conditionSummary = `${civZh} · ${fmtGap(state.gapTiles)} 格 · ${ageZh} · ${state.builders} 民`;
  const conditionSummaryAriaLabel = `当前条件：${size}，${civZh}，预设近邻间距 ${fmtGap(state.gapTiles)} 格，落基时刻来源${d1Src}，${ageZh}时代，${state.builders} 名施工村民`;

  const calMeta = buildCalibrationMeta('游牧', size, model, '近邻落基与贴脸分布');
  const maps = buildStrategyMapsLink('nomad', size, 'close-neighbor');
  const targetBuild = state.building === 'castle' && comp.selfCastle ? comp.selfCastle : (comp.selfTower.usable ? comp.selfTower : comp.selfDonjon);
  const cons = buildStrategyConstructionLink(targetBuild?.constructionConfig ?? null);
  const siege = age >= 3 && comp.siegeExample?.siegeConfig
    ? buildStrategySiegeLink(comp.siegeExample.siegeConfig, true)
    : { href: null, disabledReason: '封建时代暂无城堡拆城链接，请切至城堡时代。' };

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（游牧）', ...maps },
    { key: 'construction', tool: 'construction', label: `多人施工（${state.builders} 名村民）`, ...cons },
    { key: 'siege', tool: 'siege', label: '攻城复算（通用城镇中心）', ...siege },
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

function NomadCloseComparisonSlot({
  shared, deps, invalidFields, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<NomadCloseState>) {
  // 两阶段 useMemo：Stage 1 缓存固定施工与城堡/封建库曼拆城；Stage 2 仅随时代切换拆城列。
  const stage1 = useMemo(
    () => buildNomadCloseComparisonStage1(deps.core, deps.trees),
    [deps.core, deps.trees],
  );
  const ageInvalid = invalidFields.some((f) => f.param === 'age');
  const model = useMemo(
    () => buildNomadCloseComparisonModel(stage1, shared.age, ageInvalid),
    [stage1, shared.age, ageInvalid],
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

export const nomadCloseNeighborAdapter: StrategyTopicAdapter<NomadCloseState> = {
  mapId: 'nomad',
  topicSlug: 'close-neighbor',
  requiresRelicData: false,
  supportedAges: [2, 3],
  defaultAge: 3,
  defaultCiv: 'Spanish',
  ownQueryKeys: NOMAD_CLOSE_OWN_QUERY_KEYS,
  createDefaultState: (_size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) => createDefaultNomadCloseState(model, shared.age),
  parseQuery: (sp, _size, model, shared) => parseNomadCloseQuery(sp, model, shared.age),
  encodeQuery: (state, _size, _model, shared) => encodeNomadCloseQuery(state, shared.age),
  onSizeChange: (prev, _nextSize, nextModel) => {
    const win = resolveDropWindow(nextModel);
    return {
      ...prev,
      selfDropSec: prev.selfDropSec.source === 'custom' ? prev.selfDropSec : { value: win?.p50 ?? null, source: 'sample_default' },
    };
  },
  onCivOrAgeChange: (prev, nextShared) => {
    if (nextShared.age === 2 && prev.building === 'castle') {
      return { state: { ...prev, building: 'tower' }, removedLabels: ['城堡（封建不可建，已改为箭塔）'] };
    }
    return { state: prev, removedLabels: [] };
  },
  patchSharedUrl(currentSp, patch) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevAge = rt.prevShared?.age ?? ((Number(currentSp.get('age')) || 3) as 2 | 3);
    return patchNomadCloseShared(currentSp, patch, prevAge);
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyNomadCloseControls
      model={props.deps.model} civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery}
    />
  ),
  renderResults: (props) => (
    <StrategyNomadCloseResults
      core={props.deps.core} trees={props.deps.trees} model={props.deps.model}
      civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onResetTopic={props.onResetTopic}
    />
  ),
  renderCivComparison: (props) => <NomadCloseComparisonSlot {...props} />,
};
