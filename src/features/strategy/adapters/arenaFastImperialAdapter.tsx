/** 竞技场专题三「直帝火药推进」纯单方冻结适配器（issue 2661 / issue 2681）。 */
import { useMemo } from 'react';
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computeFastImperialSiege,
  computePrereqWoodLedger,
  computeSafeRangeDiff,
  computeTimelineAndProduction,
  createDefaultFastImperialState,
  encodeFastImperialQuery,
  FAST_IMPERIAL_OWN_QUERY_KEYS,
  getArenaGoldExposureSnapshot,
  getArenaGoldSources,
  getArenaRouteSnapshot,
  getFastImperialAccess,
  parseFastImperialQuery,
  sanitizeFastImperialForCiv,
  type FastImperialState,
} from '../../../domain/strategyArenaFastImperial';
import { buildFastImperialComparisonModel } from '../../../domain/strategyArenaFastImperialComparison';
import {
  computeSelfVillagerRef,
  computeWallGoldLedger,
} from '../../../domain/strategyArenaFastImperialEco';
import {
  patchFastImperialCiv,
  patchFastImperialSize,
} from '../../../domain/strategyArenaFastImperialCodec';
import {
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionMultiLink,
  buildStrategySandboxHref,
  buildStrategySiegeLink,
} from '../../../domain/strategyDeepLinks';
import { fmt0, fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyCivComparisonTable } from '../components/StrategyCivComparisonTable';
import { StrategyFastImperialControls } from '../components/StrategyFastImperialControls';
import { StrategyFastImperialResults } from '../components/StrategyFastImperialResults';
import { StrategyFastImperialSelfChecks } from '../components/StrategyFastImperialSelfChecks';
import type {
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
  StrategyTopicSlotProps,
  StrategyToolLinkItem,
} from '../strategyWorkbenchContract';

function computeAll(state: FastImperialState, shared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps, invalidParams: ReadonlySet<string>) {
  const { core, trees, model } = deps;
  const { size, civ } = shared;
  const access = getFastImperialAccess(core, trees, civ);
  const ageUp = computeAgeUpLedger(civ);
  const prereqWood = computePrereqWoodLedger(civ, core, trees);
  const chem = computeChemAndGoldLedger(civ, core, trees, ageUp);
  const bbcSpeed = core.unitById[36]?.spd ?? 0.7;
  const routeInvalid = invalidParams.has('dtier') || invalidParams.has('drole');
  const route = getArenaRouteSnapshot(model, size, state.drole, state.dtier, bbcSpeed, routeInvalid);
  const goldSources = getArenaGoldSources(model);
  const goldExp = getArenaGoldExposureSnapshot(model, size, state.drole);
  const timeValid = !invalidParams.has('aimp');
  const arValid = !invalidParams.has('ar');
  const swValid = !invalidParams.has('sw');
  const postValid = !invalidParams.has('post');
  const preValid = !invalidParams.has('pre');
  const seValid = !invalidParams.has('se');
  const gartValid = !invalidParams.has('gart');
  const timeline = computeTimelineAndProduction(state, civ, core, trees, ageUp, chem, route, access, {
    timeValid, arValid, swValid, postValid, preValid, seValid, gartValid,
  });
  const armyValid = postValid && (!access.hasHc || (arValid && preValid)) && (!access.hasBbc || swValid);
  const wallGold = computeWallGoldLedger(civ, core, state, ageUp, chem, timeline, access, goldSources, {
    armyValid, arValid, swValid,
  });
  const selfVil = computeSelfVillagerRef(civ, state.aimp, state.post, core);
  const rangeDiff = computeSafeRangeDiff(core, state.se, state.gart, state.gsu, access);
  const siege = computeFastImperialSiege(state, civ, core, trees, access);
  return { access, ageUp, prereqWood, chem, route, goldSources, goldExp, timeline, wallGold, selfVil, rangeDiff, siege };
}

function buildRenderModel(
  state: FastImperialState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('arena', 'fast-imperial')!;
  const invalidParams = new Set((rt.invalidFields ?? []).map((f) => f.param));
  const calc = computeAll(state, shared, deps, invalidParams);

  const gs = calc.goldSources;
  const ge = calc.goldExp;
  const r = calc.route.range;

  const goldExpText = ge ? `${fmt1(ge.forwardPct)}%` : '—';
  const goldExpSub = ge
    ? (ge.roleForwardCount !== null && ge.roleTotalSpawns !== null && ge.roleForwardPct !== null
        ? `全图 ${ge.forwardCount}/${ge.totalSpawns} · 本位 ${ge.roleForwardCount}/${ge.roleTotalSpawns}（${fmt1(ge.roleForwardPct)}%）`
        : `${ge.forwardCount}/${ge.totalSpawns}${ge.frontWallNetP50 !== null ? ` · 净距中位 ${fmt2(ge.frontWallNetP50)} 格` : ''}`)
    : '读取中';

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    { id: 'fi-wall', label: '预置防线', valueText: '石墙与城门', rangeOrCountText: '黑暗时代起围住基地' },
    {
      id: 'fi-gold',
      label: '墙内安全金',
      valueText: gs.insideGold !== null ? `${fmt0(gs.insideGold)} 金` : '—',
      rangeOrCountText: gs.mainGold !== null && gs.secondaryGold !== null && gs.insideStone !== null
        ? `主金 ${fmt0(gs.mainGold)}\u3000次金 ${fmt0(gs.secondaryGold)}\u3000主石 ${fmt0(gs.insideStone)}`
        : '读取中',
    },
    { id: 'fi-exp', label: '主金朝前', valueText: goldExpText, rangeOrCountText: goldExpSub },
    {
      id: 'fi-route',
      label: calc.route.label,
      valueText: r ? `${fmt2(calc.route.selectedTiles!)} 格` : '—',
      rangeOrCountText: r ? `P10–P90：${fmt2(r.min)}–${fmt2(r.max)} 格` : '',
      metricTag: r ? '可通行' : undefined,
    },
  ];

  const mapsLink = buildStrategyMapsLink('arena', size, 'fast-imperial', calc.route.routeId);
  const prodRows: { unit: number; building: number; count: number }[] = [];
  if (calc.access.hasHc) prodRows.push({ unit: 5, building: 87, count: state.ar });
  if (calc.access.hasBbc) prodRows.push({ unit: 36, building: 49, count: state.sw });
  const prodStr = prodRows.length ? prodRows.map((x) => `${x.unit}:${x.building}:${x.count}`).join(',') : undefined;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const sandboxNoteParts: string[] = [];
  if (size !== '1v1') sandboxNoteParts.push('沙盘仅支持单挑推演，团战人数不带入。');
  if (calc.access.teamSpeedApplied) sandboxNoteParts.push('带入帝王火药队列。沙盘单挑默认不计团队加速。');
  if (!prodStr) sandboxNoteParts.push('只带入帝王时代目标，不设产兵队列。');
  const sandbox = buildStrategySandboxHref({
    mapId: 'arena', civ, size, age: 4, prod: prodStr,
    noteOverride: sandboxNoteParts.length ? sandboxNoteParts.join(' ') : undefined,
  });
  const production = buildStrategyProductionMultiLink(core, trees, civ, 4, prodRows, [47]);
  const siegeLink = buildStrategySiegeLink(calc.siege.siegeConfig, calc.siege.supported);
  const siegeDisabledReason = !calc.access.hasBbc ? '当前文明无手推炮。' : siegeLink.disabledReason;
  const formations = buildStrategyFormationsLink(civ, 4, 0, undefined, rt.formationRoutes);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...mapsLink },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 直帝）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
    { key: 'production', tool: 'production', label: '持续生产（火药供给）', ...production },
    { key: 'siege', tool: 'siege', label: '攻城复算（通用建筑）', href: siegeLink.href, note: '通用城堡建筑，首击 0 秒起算，不带入火炮术。', disabledReason: siegeDisabledReason },
    { key: 'formations', tool: 'formations', label: '阵容推荐（帝王稳态）', href: formations.href, note: '对照帝王时代 200 人口稳态阵容。', disabledReason: formations.disabledReason },
  ];

  const conditionSummary = `${selfZh} · 抵帝 ${state.aimp} 分 · +${state.post} 分`;

  const selfCheckNotReady = deps.modelStatus !== 'ready';
  const selfCheckReason = invalidParams.size > 0
    ? '修正条件后可用。'
    : selfCheckNotReady
      ? (deps.modelStatus === 'error' ? '地图资料加载失败，请在上方重试。' : '正在读取地图资料…')
      : undefined;

  return {
    physicalCards,
    sampleMetaLine: model
      ? `${size === '1v1' ? '单挑' : size} · 32 局排位实测 · 可通行中位数与 P10–P90`
      : '正在读取地图样本…',
    sampleLimitsLines: [
      '主金朝前按出生点统计。不同规模样本为 25.0% 至 35.2%，不等于金矿一定受压。',
      '行军取可通行路线，未计绕行、堵路或护送。前置攻城厂到墙的距离未纳入本次推演。',
      ...(size === '1v1' ? [] : ['内家至己边的参考距离不代表骑兵支援耗时。']),
    ],
    matrixRows56: [],
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
    conditionSummary,
    footerExtra: <StrategyFastImperialSelfChecks disabled={invalidParams.size > 0 || selfCheckNotReady} disabledReason={selfCheckReason} />,
    firstErrorFieldId: null,
    statusAnnouncement: '',
    copyDisabled: false,
  };
}

function ControlsSlot({ shared, state, deps, invalidFields, onChangeShared }: StrategyTopicSlotProps<FastImperialState>) {
  const access = getFastImperialAccess(deps.core, deps.trees, shared.civ);
  const conflicts = invalidFields
    .filter((f): f is typeof f & { param: 'pre' | 'gsu' | 'se' | 'gart' } => f.param === 'pre' || f.param === 'gsu' || f.param === 'se' || f.param === 'gart')
    .filter((f) => f.fieldId?.startsWith('fi-conflict-'))
    .map((f) => ({
      param: f.param,
      label: f.label,
      reason: f.reason,
      actionLabel: f.param === 'gsu' ? '切回手推炮' : f.param === 'se' ? '移除不适用的攻城技师' : f.param === 'gart' ? '移除不适用的火炮术' : '移除不适用的预攒参数',
    }));

  return (
    <StrategyFastImperialControls
      size={shared.size}
      civ={shared.civ}
      state={state}
      access={access}
      conflicts={conflicts}
      invalidFields={invalidFields}
      onChangeShared={onChangeShared}
    />
  );
}

function ResultsSlot({ shared, state, deps, invalidFields }: StrategyTopicSlotProps<FastImperialState>) {
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const calc = computeAll(state, shared, deps, invalidParams);
  return (
    <StrategyFastImperialResults
      core={deps.core}
      civ={shared.civ}
      state={state}
      access={calc.access}
      ageUp={calc.ageUp}
      prereqWood={calc.prereqWood}
      chem={calc.chem}
      route={calc.route}
      goldExp={calc.goldExp}
      timeline={calc.timeline}
      wallGold={calc.wallGold}
      selfVil={calc.selfVil}
      rangeDiff={calc.rangeDiff}
      siege={calc.siege}
      invalidParams={invalidParams}
    />
  );
}

function FastImperialComparisonSlot({
  shared, state, deps, invalidFields, onAssignCiv, onBackToWorkbench,
}: StrategyTopicCivComparisonSlotProps<FastImperialState>) {
  // 当前为波希米亚取实际 state.pre，其他文明按切回波希米亚默认 true 评估；不依赖 state.post。
  const effectiveBohemiansPre = shared.civ === 'Bohemians' ? state.pre : true;
  const invalidKey = invalidFields.map((f) => f.param).sort().join(',');

  const evidenceByCiv = useMemo(() => {
    const topicContent = getTopicContent('arena', 'fast-imperial')!;
    return groupEvidenceByCiv(topicContent.highlights, deps.core, deps.trees, 4);
  }, [deps.core, deps.trees]);

  const model = useMemo(
    () =>
      buildFastImperialComparisonModel({
        state,
        core: deps.core,
        trees: deps.trees,
        model: deps.model,
        size: shared.size,
        effectiveBohemiansPre,
        invalidFields,
        evidenceByCiv,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deps.core, deps.trees, deps.model, shared.size, state.dtier, state.drole, state.ar, state.sw, state.se, effectiveBohemiansPre, invalidKey, evidenceByCiv],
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

export const arenaFastImperialAdapter: StrategyTopicAdapter<FastImperialState> = {
  mapId: 'arena',
  topicSlug: 'fast-imperial',
  requiresRelicData: false,
  supportedAges: [4],
  defaultAge: 4,
  defaultCiv: 'Turks',
  ownQueryKeys: FAST_IMPERIAL_OWN_QUERY_KEYS,
  createDefaultState() {
    return createDefaultFastImperialState();
  },
  parseQuery(sp: URLSearchParams, size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return { state: createDefaultFastImperialState(), invalidFields: [], droppedNotices: [] };
    }
    const res = parseFastImperialQuery(sp, size, rt.core, rt.trees, shared.civ);
    return { state: res.state, invalidFields: res.invalidFields, droppedNotices: res.droppedNotices };
  },
  encodeQuery(state: FastImperialState, size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return encodeFastImperialQuery(state, size, shared.civ);
  },
  onSizeChange(prev: FastImperialState, nextSize: MapMatchSize) {
    return nextSize === '3v3' || nextSize === '4v4' ? prev : { ...prev, drole: 'flank' };
  },
  onCivOrAgeChange(prev: FastImperialState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps) {
    return sanitizeFastImperialForCiv(prev, nextShared.civ, deps.core, deps.trees);
  },
  patchSharedUrl(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>, deps: StrategyTopicDataDeps) {
    if (patch.civ !== undefined) return patchFastImperialCiv(currentSp, patch.civ, deps.core, deps.trees);
    return { nextSp: new URLSearchParams(currentSp), removedLabels: [] };
  },
  patchSizeUrl(currentSp: URLSearchParams, nextSize: MapMatchSize) {
    return patchFastImperialSize(currentSp, nextSize);
  },
  compute: buildRenderModel,
  renderControls: (props) => <ControlsSlot {...props} />,
  renderResults: (props) => <ResultsSlot {...props} />,
  renderCivComparison: (props) => <FastImperialComparisonSlot {...props} />,
};
