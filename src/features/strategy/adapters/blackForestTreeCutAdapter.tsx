/** 黑森林专题二「薄林切林」纯单方懒加载适配器（issue 2666）。 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  BF_TREE_CUT_OWN_QUERY_KEYS,
  buildBfTreeCutMatrix56,
  buildBfTreeCutRowEvidence,
  computeTreeCutCoverageStats,
  createDefaultBfTreeCutState,
  encodeBfTreeCutQuery,
  listTreeCutRoutesForCivAge,
  parseBfTreeCutQuery,
  type BfTreeCutState,
} from '../../../domain/strategyBlackForestTreeCut';
import {
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionLink,
} from '../../../domain/strategyDeepLinks';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyBlackForestTreeCutControls, StrategyBlackForestTreeCutResults } from '../components/StrategyBlackForestTreeCutPanel';
import { buildCalibrationMeta, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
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
  state: BfTreeCutState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('black-forest', 'tree-cut')!;
  const routes = listTreeCutRoutesForCivAge(core, trees, civ, age);
  const selected = routes.find((r) => r.unitId === state.unitId) ?? routes[0] ?? null;
  const cov = computeTreeCutCoverageStats(core, trees, age);
  const matrixRaw = buildBfTreeCutMatrix56(core, trees, age);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, age);
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => {
    const hl = evMap.get(r.civEn) ?? [];
    return {
      civEn: r.civEn, civZh: r.civZh, cols: r.cols,
      evidenceItems: hl.length > 0 ? hl : [buildBfTreeCutRowEvidence(r)],
    };
  });

  const wall = model?.chokepointProfile?.thinForestWallTiles;
  const isSingleSample = model?.chokepointProfile?.sampleMatchCount === 1;
  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    {
      id: 'bf-thin-wall',
      label: '最薄林壁',
      valueText: wall ? `${fmt2(wall.p50)} 格` : '—',
      rangeOrCountText: wall ? (isSingleSample ? '单局观测值' : `P10–P90：${fmt2(wall.p10)}–${fmt2(wall.p90)} 格`) : '读取中',
    },
    {
      id: 'bf-cut-depth',
      label: '后林切深',
      valueText: '未知',
      rangeOrCountText: '绝不推算发数与开路秒数',
    },
    {
      id: 'bf-cut-cov',
      label: age === 3 ? '城堡切林文明' : '帝王切林文明',
      valueText: `${cov.unionCivs.length} / 56 国`,
      rangeOrCountText: age === 3 ? '仅高棉重弩战象可用' : '全文明至少一条路线',
    },
    {
      id: 'bf-boar',
      label: '额外野猪',
      valueText: model?.chokepointProfile ? `${model.chokepointProfile.extraBoarCount.p50} 头` : '—',
      rangeOrCountText: model?.zones.center ? `地图圣物池 ${model.zones.center.relicCount} 件` : '读取中',
    },
  ];

  const calMeta = buildCalibrationMeta('黑森林', size, model, '最薄林壁与切林覆盖');
  const maps = buildStrategyMapsLink('black-forest', size, 'tree-cut');
  const formations = buildStrategyFormationsLink(civ, age, 0, undefined, rt.formationRoutes);
  const toolLinks: StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（黑森林）', ...maps },
  ];
  if (selected) {
    const prod = buildStrategyProductionLink(core, trees, civ, age, selected.unitId, selected.buildingId, []);
    toolLinks.push({ key: 'production', tool: 'production', label: `生产与费用（${selected.unitZh} · 1 座）`, ...prod });
  }
  toolLinks.push({ key: 'formations', tool: 'formations', label: `阵容推荐（${civByEn(civ)?.zh ?? civ}）`, ...formations });

  return {
    physicalCards,
    sampleMetaLine: calMeta.metaLine,
    sampleLimitsLines: [...calMeta.warningLines, ...topicContent.boundaries],
    matrixRows56,
    matrixSummaryLine: '全 56 国均已派生精确 7 种切林单位路线、升级时长与单台折扣价及切口突入主力依据。',
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

export const blackForestTreeCutAdapter: StrategyTopicAdapter<BfTreeCutState> = {
  mapId: 'black-forest',
  topicSlug: 'tree-cut',
  requiresRelicData: false,
  supportedAges: [3, 4],
  defaultAge: 3,
  defaultCiv: 'Khmer',
  ownQueryKeys: BF_TREE_CUT_OWN_QUERY_KEYS,
  createDefaultState: () => createDefaultBfTreeCutState(),
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return parseBfTreeCutQuery(sp, rt.core, rt.trees, shared.civ, shared.age);
  },
  encodeQuery: (state) => encodeBfTreeCutQuery(state),
  onSizeChange: (prev) => prev,
  onCivOrAgeChange(prev, nextShared, deps) {
    if (prev.unitId === null) return { state: prev, removedLabels: [] };
    const routes = listTreeCutRoutesForCivAge(deps.core, deps.trees, nextShared.civ, nextShared.age);
    if (routes.some((r) => r.unitId === prev.unitId)) return { state: prev, removedLabels: [] };
    return { state: { unitId: null }, removedLabels: [deps.core.unitById[prev.unitId]?.zh ?? String(prev.unitId)] };
  },
  patchSharedUrl(currentSp, patch, deps) {
    const nextSp = new URLSearchParams(currentSp);
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? currentSp.get('civ') ?? 'Khmer';
    const prevAge = rt.prevShared?.age ?? ((Number(currentSp.get('age')) || 3) as 3 | 4);
    const nextCiv = patch.civ ?? prevCiv;
    const nextAge = patch.age ?? prevAge;
    if (patch.civ !== undefined) nextSp.set('civ', patch.civ);
    if (patch.age !== undefined) nextSp.set('age', String(patch.age));

    const removedLabels: string[] = [];
    const uVals = currentSp.getAll('u');
    if (uVals.length === 1 && /^\d+$/u.test((uVals[0] ?? '').trim())) {
      const prevU = Number((uVals[0] ?? '').trim());
      const wasValid = listTreeCutRoutesForCivAge(deps.core, deps.trees, prevCiv, prevAge).some((r) => r.unitId === prevU);
      if (wasValid && !listTreeCutRoutesForCivAge(deps.core, deps.trees, nextCiv, nextAge).some((r) => r.unitId === prevU)) {
        nextSp.delete('u');
        removedLabels.push(deps.core.unitById[prevU]?.zh ?? String(prevU));
      }
    }
    return { nextSp, removedLabels };
  },
  compute: buildModel,
  renderControls: (props) => (
    <StrategyBlackForestTreeCutControls
      core={props.deps.core} trees={props.deps.trees}
      civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery}
    />
  ),
  renderResults: (props) => (
    <StrategyBlackForestTreeCutResults
      core={props.deps.core} trees={props.deps.trees}
      model={props.deps.model} size={props.shared.size}
      civ={props.shared.civ} age={props.shared.age}
      state={props.state} invalidFields={props.invalidFields}
      onChangeShared={props.onChangeShared} onChangeState={props.onChangeState}
      onPatchQuery={props.onPatchQuery} onResetTopic={props.onResetTopic}
    />
  ),
};
