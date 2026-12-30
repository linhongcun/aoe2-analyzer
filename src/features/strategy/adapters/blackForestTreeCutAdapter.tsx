/** 黑森林专题二「薄林切林路线与突入」纯单方懒加载适配器（issue 2666 / issue 2683）。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  BF_TREE_CUT_OWN_QUERY_KEYS,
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
import { buildBlackForestTreeCutComparisonModel } from '../components/blackForestTreeCutComparison';
import { StrategyBlackForestTreeCutControls, StrategyBlackForestTreeCutResults } from '../components/StrategyBlackForestTreeCutPanel';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { buildCalibrationMeta, fmt2 } from '../strategyFormatHelpers';
import type {
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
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

  const civZh = civByEn(civ)?.zh ?? civ;
  const ageZh = age === 3 ? '城堡' : '帝王';
  const unitLabel = selected ? selected.unitZh : '无路线';
  const conditionSummary = `${civZh} · ${ageZh} · ${unitLabel}`;
  const conditionSummaryAriaLabel = `当前条件：${size}，${civZh}，${ageZh}时代，${selected ? `切林单位 ${selected.unitZh}` : '当前时代无可用切林路线'}`;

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
  toolLinks.push({ key: 'formations', tool: 'formations', label: `阵容推荐（${civZh}）`, ...formations });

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

function BlackForestTreeCutComparisonSlot({
  shared, deps, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<BfTreeCutState>) {
  // 固定帝王 Age 4 统一比价，顶层 useMemo 仅依赖 [core, trees]，隔离切单位/切时代/己方重算。
  const model = useMemo(
    () => buildBlackForestTreeCutComparisonModel(deps.core, deps.trees),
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
  renderCivComparison: (props) => <BlackForestTreeCutComparisonSlot {...props} />,
};
