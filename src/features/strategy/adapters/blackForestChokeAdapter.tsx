/** 黑森林专题一「窄口封墙决战」懒加载适配器实现（issue 2645）。 */
import { civByEn } from '../../../data';
import { DATA_SOURCES } from '../../../data/sources';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { MIXED_RULE } from '../../../domain/mixedFight';
import {
  BF_CHOKE_OWN_QUERY_KEYS,
  buildBfChokeMatrix56,
  buildStrategyMixedDuelHref,
  computeBfChoke,
  createDefaultBfChokeState,
  encodeBfChokeQuery,
  parseBfChokeQuery,
  type BfChokeState,
} from '../../../domain/strategyBlackForestChoke';
import {
  buildStrategyConstructionLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
} from '../../../domain/strategyDeepLinks';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyBlackForestChokeControls, StrategyBlackForestChokeResults } from '../components/StrategyBlackForestChokePanel';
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
  state: BfChokeState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, opp, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('black-forest', 'chokepoint')!;
  const comp = computeBfChoke(state, civ, age, model, core, trees);
  const matrixRaw = buildBfChokeMatrix56(core, trees, age, state.builders);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, age);
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => ({
    civEn: r.civEn, civZh: r.civZh, cols: r.cols, evidenceItems: evMap.get(r.civEn) ?? [],
  }));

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
    : { href: null, disabledReason: '当前文明无法建造石墙，请改选木栅栏。' };
  const formations = buildStrategyFormationsLink(civ, age, 0, undefined, rt.formationRoutes);
  const mixHref = buildStrategyMixedDuelHref(
    {
      rule: MIXED_RULE,
      terrain: 'chokepoint',
      a: { civ, age: String(age) as '2' | '3' | '4', techs: [], rows: [{ uid: '93', qty: '5' }] },
      b: { civ: opp, age: String(age) as '2' | '3' | '4', techs: [], rows: [{ uid: '93', qty: '5' }] },
    },
    DATA_SOURCES,
  );

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（黑森林）', ...maps },
    { key: 'construction', tool: 'construction', label: `多人施工（单段 · ${state.builders} 名村民）`, ...cons },
    { key: 'duel-mix', tool: 'duel', label: '混编对战（窄口）', href: mixHref, note: '窄口模式固定为窄口地形（4 格）。' },
    { key: 'formations', tool: 'formations', label: `阵容推荐（${civByEn(civ)?.zh ?? civ}）`, ...formations },
  ];

  const selfRow = matrixRaw.find((r) => r.civEn === civ);
  const oppRow = matrixRaw.find((r) => r.civEn === opp);
  const pairSummary = [
    { label: `石墙 · ${state.builders} 名村民`, selfValue: selfRow?.cols[0] ?? '—', oppValue: oppRow?.cols[0] ?? '—' },
    { label: '重型投石车', selfValue: selfRow?.hasSiegeOnager ? '可训练' : '不可训练', oppValue: oppRow?.hasSiegeOnager ? '可训练' : '不可训练' },
    { label: '手推炮', selfValue: selfRow?.hasBombardCannon ? '可训练' : '不可训练', oppValue: oppRow?.hasBombardCannon ? '可训练' : '不可训练' },
  ];

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...calMeta.warningLines, ...topicContent.boundaries],
    pairSummary,
    matrixRows56,
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

export const blackForestChokeAdapter: StrategyTopicAdapter<BfChokeState> = {
  mapId: 'black-forest',
  topicSlug: 'chokepoint',
  requiresRelicData: false,
  supportedAges: [2, 3, 4],
  defaultAge: 4,
  defaultCiv: 'Celts',
  defaultOpp: 'Britons',
  ownQueryKeys: BF_CHOKE_OWN_QUERY_KEYS,
  createDefaultState: (_size: MapMatchSize, model: MapPhysicalModel | null) => createDefaultBfChokeState(model),
  parseQuery: (sp, _size, model) => parseBfChokeQuery(sp, model),
  encodeQuery: (state) => encodeBfChokeQuery(state),
  onSizeChange: (prev, _nextSize, nextModel) => {
    if (prev.width.source === 'custom') return prev;
    const p50 = nextModel?.chokepointProfile?.mainChokeWidthTiles?.p50;
    const val = typeof p50 === 'number' && Number.isFinite(p50) ? Math.min(12, Math.max(5, Math.round(p50))) : null;
    return { ...prev, width: { value: val, source: 'sample_default' } };
  },
  onCivOrAgeChange: (prev) => ({ state: prev, removedLabels: [] }),
  compute: buildModel,
  renderControls: (props) => (
    <StrategyBlackForestChokeControls
      civ={props.shared.civ} opp={props.shared.opp} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields} model={props.deps.model}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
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
};
