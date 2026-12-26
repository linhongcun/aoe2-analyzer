/** 游牧专题一「抢海渔业账」懒加载适配器实现（issue 2645，零 buildSimPhysics 依赖）。 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategySandboxHref,
} from '../../../domain/strategyDeepLinks';
import {
  buildNomadDockMatrix56,
  computeNomadDock,
  createDefaultNomadDockState,
  encodeNomadDockQuery,
  NOMAD_DOCK_OWN_QUERY_KEYS,
  parseNomadDockQuery,
  resolveNomadFishSampleDist,
  type NomadDockState,
} from '../../../domain/strategyNomadDock';
import { StrategyNomadDockControls, StrategyNomadDockResults } from '../components/StrategyNomadDockPanel';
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
  state: NomadDockState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, opp } = shared;
  const topicContent = getTopicContent('nomad', 'dock-boom')!;
  const comp = computeNomadDock(state, civ, opp, model, core, trees);
  const matrixRaw = buildNomadDockMatrix56(core, trees);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, 1);
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => ({
    civEn: r.civEn, civZh: r.civZh, cols: r.cols, evidenceItems: evMap.get(r.civEn) ?? [],
  }));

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

  const calMeta = buildCalibrationMeta('游牧', size, model, '渔业资源与水路中位数');
  const maps = buildStrategyMapsLink('nomad', size, 'dock-boom');
  const sandbox = buildStrategySandboxHref({ mapId: 'nomad', civ, size });
  const prod = buildStrategyProductionLink(core, trees, civ, 1, 13, 45, []);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（游牧）', ...maps },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${civByEn(civ)?.zh ?? civ}）` : `沙盘（${civByEn(civ)?.zh ?? civ} · 改用 1v1）`, ...sandbox },
    { key: 'production', tool: 'production', label: '生产与费用（渔船 · 1 座船坞）', ...prod },
  ];

  const pairSummary = [
    { label: '船坞木费', selfValue: `${comp.selfCivRow.dockWood} 木`, oppValue: `${comp.oppCivRow.dockWood} 木` },
    { label: '渔船木费', selfValue: `${comp.selfCivRow.boatWood} 木`, oppValue: `${comp.oppCivRow.boatWood} 木` },
    {
      label: '单船鱼食/分',
      selfValue: comp.selfCivRow.foodPerShipPerMin !== null ? `${fmt2(comp.selfCivRow.foodPerShipPerMin)} 食` : '待加载',
      oppValue: comp.oppCivRow.foodPerShipPerMin !== null ? `${fmt2(comp.oppCivRow.foodPerShipPerMin)} 食` : '待加载',
    },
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

export const nomadDockAdapter: StrategyTopicAdapter<NomadDockState> = {
  mapId: 'nomad',
  topicSlug: 'dock-boom',
  requiresRelicData: false,
  supportedAges: [1],
  defaultAge: 1,
  defaultCiv: 'Spanish',
  defaultOpp: 'Italians',
  ownQueryKeys: NOMAD_DOCK_OWN_QUERY_KEYS,
  createDefaultState: (_size: MapMatchSize, model: MapPhysicalModel | null) => createDefaultNomadDockState(model),
  parseQuery: (sp, _size, model) => parseNomadDockQuery(sp, model),
  encodeQuery: (state) => encodeNomadDockQuery(state),
  onSizeChange: (prev, _nextSize, nextModel) => {
    if (prev.fishDist.source === 'custom') return prev;
    return { ...prev, fishDist: { value: resolveNomadFishSampleDist(nextModel, prev.fishTier), source: 'sample_default' } };
  },
  onCivOrAgeChange: (prev) => ({ state: prev, removedLabels: [] }),
  compute: buildModel,
  renderControls: (props) => (
    <StrategyNomadDockControls
      model={props.deps.model} civ={props.shared.civ} opp={props.shared.opp}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
    />
  ),
  renderResults: (props) => (
    <StrategyNomadDockResults
      core={props.deps.core} trees={props.deps.trees} model={props.deps.model}
      modelStatus={props.deps.modelStatus} onRetryModel={props.onRetryModel}
      civ={props.shared.civ} opp={props.shared.opp}
      state={props.state} invalidFields={props.invalidFields}
      onResetTopic={props.onResetTopic}
    />
  ),
};
