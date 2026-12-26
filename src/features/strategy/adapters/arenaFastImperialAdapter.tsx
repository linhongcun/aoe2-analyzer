/** 竞技场专题三「直帝火药推进与时间窗博弈」冻结适配器实现（issue 2659，零 relicIncome/mapModels/sim2d 引擎依赖）。 */
import { useSearchParams } from 'react-router-dom';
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
  getArenaRouteSnapshot,
  getFastImperialAccess,
  parseFastImperialQuery,
  sanitizeFastImperialForCiv,
  type FastImperialState,
} from '../../../domain/strategyArenaFastImperial';
import {
  buildFastImperialMatrix56,
  computeVillagerDeficitLedger,
  FAST_IMPERIAL_DUEL_SCENARIOS,
  resolveDefenderMatchedScenarioIds,
} from '../../../domain/strategyArenaFastImperialEco';
import {
  patchFastImperialCiv,
  patchFastImperialQuery,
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
import { StrategyFastImperialControls } from '../components/StrategyFastImperialControls';
import { StrategyFastImperialResults } from '../components/StrategyFastImperialResults';
import type {
  StrategyMatrixCivRow,
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
  StrategyTopicSlotProps,
  StrategyToolLinkItem,
} from '../strategyWorkbenchContract';

function computeAll(state: FastImperialState, shared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps, invalidParams: ReadonlySet<string>) {
  const { core, trees, model } = deps;
  const { size, civ, opp } = shared;
  const access = getFastImperialAccess(core, trees, civ);
  const ageUp = computeAgeUpLedger(civ);
  const prereqWood = computePrereqWoodLedger(civ, core, trees);
  const chem = computeChemAndGoldLedger(civ, core, trees, ageUp);
  const bbcSpeed = core.unitById[36]?.spd ?? 0.7;
  const routeInvalid = invalidParams.has('dtier') || invalidParams.has('drole');
  const route = getArenaRouteSnapshot(model, size, state.drole, state.dtier, bbcSpeed, routeInvalid);
  const goldExp = getArenaGoldExposureSnapshot(model, size, state.drole);
  const timeline = computeTimelineAndProduction(state, civ, core, trees, ageUp, chem, route, access, {
    timeValid: !invalidParams.has('aimp') && !invalidParams.has('dimp'),
    arValid: !invalidParams.has('ar'),
    swValid: !invalidParams.has('sw'),
    postValid: !invalidParams.has('post'),
    preValid: !invalidParams.has('pre'),
  });
  const deficit = computeVillagerDeficitLedger(civ, opp, state.aimp, state.dimp, state.dtcs, state.post, core);
  const rangeDiff = computeSafeRangeDiff(core, trees, opp, state.se, state.gart, state.gsu, access);
  const siege = computeFastImperialSiege(state, civ, opp, core, trees, access);
  return { access, ageUp, prereqWood, chem, route, goldExp, timeline, deficit, rangeDiff, siege };
}

function buildRenderModel(
  state: FastImperialState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, opp, age } = shared;
  const rt = getStrategyAdapterRuntimeCtx();
  const topicContent = getTopicContent('arena', 'fast-imperial')!;
  const invalidParams = new Set((rt.invalidFields ?? []).map((f) => f.param));
  const calc = computeAll(state, shared, deps, invalidParams);
  const matrixRaw = buildFastImperialMatrix56(core, trees);
  const evByCiv = groupEvidenceByCiv(topicContent.highlights, core, trees, age);
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => ({
    civEn: r.civEn,
    civZh: r.civZh,
    cols: r.cols,
    evidenceItems: evByCiv.get(r.civEn) ?? [],
  }));

  const insideGold = model
    ? model.zones.inside.gold.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.gold.perTileAmount, 0)
    : 8800;
  const insideStone = model
    ? model.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.stone.perTileAmount, 0)
    : 1750;
  const ge = calc.goldExp;
  const r = calc.route.range;

  const goldExpText = ge ? `${fmt1(ge.forwardPct)}%` : '—';
  const goldExpSub = ge
    ? (ge.roleForwardCount !== null && ge.roleTotalSpawns !== null && ge.roleForwardPct !== null
        ? `全图 ${ge.forwardCount}/${ge.totalSpawns} · 本位 ${ge.roleForwardCount}/${ge.roleTotalSpawns}（${fmt1(ge.roleForwardPct)}%）`
        : `${ge.forwardCount}/${ge.totalSpawns}${ge.frontWallNetP50 !== null ? ` · 净距中位 ${fmt2(ge.frontWallNetP50)} 格` : ''}`)
    : '读取中';

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    { id: 'fi-wall', label: '预置防线', valueText: '石墙与城门', rangeOrCountText: `黑暗与封建免近战骚扰` },
    { id: 'fi-gold', label: '墙内安全金', valueText: `${fmt0(insideGold)} 金`, rangeOrCountText: `主金 7 + 次金 4 · 主石 ${fmt0(insideStone)}` },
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
  if (calc.access.teamSpeedApplied) sandboxNoteParts.push('沙盘默认 1v1 不计团队加成，火药训时加速仅在本页与持续生产计入。');
  if (!prodStr) sandboxNoteParts.push('只带入帝王时代目标，不设产兵队列。');
  const sandbox = buildStrategySandboxHref({
    mapId: 'arena',
    civ,
    size,
    age: 4,
    prod: prodStr,
    noteOverride: sandboxNoteParts.length ? sandboxNoteParts.join(' ') : undefined,
  });
  const production = buildStrategyProductionMultiLink(core, trees, civ, 4, prodRows, [47]);
  const siegeLink = buildStrategySiegeLink(calc.siege.siegeConfig, calc.siege.supported);
  const siegeDisabledReason = !calc.access.hasBbc ? '当前文明无手推炮。' : siegeLink.disabledReason;
  const formations = buildStrategyFormationsLink(civ, 4, 0, undefined, rt.formationRoutes);
  const defaultScenarioId = resolveDefenderMatchedScenarioIds(opp, core, trees)[0] ?? 6;
  const scenario = FAST_IMPERIAL_DUEL_SCENARIOS.find((s) => s.id === (state.ctr ?? defaultScenarioId)) ?? FAST_IMPERIAL_DUEL_SCENARIOS[5]!;
  const duelHref = scenario.buildHrefA(core, trees);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...mapsLink },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 直帝）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
    { key: 'production', tool: 'production', label: '持续生产（火药供给）', ...production },
    { key: 'siege', tool: 'siege', label: '攻城复算（不含火炮术）', href: siegeLink.href, note: '首击从 0 秒算起，不带入火炮术。', disabledReason: siegeDisabledReason },
    { key: 'formations', tool: 'formations', label: '阵容推荐（帝王稳态）', href: formations.href, note: '对照帝王时代 200 人口稳态阵容。', disabledReason: formations.disabledReason },
    { key: 'duel', tool: 'duel', label: `单位 PK（示例 ${scenario.id}）`, href: duelHref, note: '带入固定战局，可另跑 10 局。', disabledReason: duelHref ? undefined : '当前组合无法完整带入单位 PK。' },
  ];

  const selfRow = matrixRaw.find((x) => x.civEn === civ);
  const oppRow = matrixRaw.find((x) => x.civEn === opp);
  const pairSummary = [
    { label: '火药与化学', selfValue: selfRow?.cols[0] ?? '—', oppValue: oppRow?.cols[0] ?? '—' },
    { label: '门槛与木税', selfValue: selfRow?.cols[1] ?? '—', oppValue: oppRow?.cols[1] ?? '—' },
    { label: '反制与救赎', selfValue: selfRow?.cols[2] ?? '—', oppValue: oppRow?.cols[2] ?? '—' },
  ];

  return {
    physicalCards,
    sampleMetaLine: model
      ? `${size === '1v1' ? '单挑' : size} · 32 局排位实测 · 可通行中位数与 P10–P90`
      : `正在读取竞技场 ${size} 物理数据…`,
    sampleLimitsLines: [
      ...topicContent.boundaries,
      ...(size === '1v1' ? [] : ['前置攻城厂至敌墙距离未采样，暂无法估算；内家至己边参考距不代表友军骑兵支援耗时。']),
    ],
    pairSummary,
    matrixRows56,
    methodologyNotes: topicContent.methodologyNotes ?? [],
    toolLinks,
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
      opp={shared.opp}
      state={state}
      access={access}
      conflicts={conflicts}
      invalidFields={invalidFields}
      onChangeShared={onChangeShared}
    />
  );
}

function ResultsSlot({ shared, state, deps, invalidFields }: StrategyTopicSlotProps<FastImperialState>) {
  const [, setSearchParams] = useSearchParams();
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const calc = computeAll(state, shared, deps, invalidParams);
  return (
    <StrategyFastImperialResults
      core={deps.core}
      trees={deps.trees}
      civ={shared.civ}
      opp={shared.opp}
      state={state}
      access={calc.access}
      ageUp={calc.ageUp}
      prereqWood={calc.prereqWood}
      chem={calc.chem}
      route={calc.route}
      timeline={calc.timeline}
      deficit={calc.deficit}
      rangeDiff={calc.rangeDiff}
      siege={calc.siege}
      invalidParams={invalidParams}
      onSelectCtr={(id) =>
        setSearchParams(
          (prev) => patchFastImperialQuery(prev, { ...state, ctr: id }, ['ctr'], shared.size, shared.civ),
          { replace: true },
        )
      }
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
  defaultOpp: 'Italians',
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
  patchSharedUrl(currentSp: URLSearchParams, patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'opp'>>, deps: StrategyTopicDataDeps) {
    let nextSp = new URLSearchParams(currentSp);
    const removedLabels: string[] = [];
    if (patch.civ !== undefined) {
      const res = patchFastImperialCiv(nextSp, 'civ', patch.civ, deps.core, deps.trees);
      nextSp = res.nextSp;
      removedLabels.push(...res.removedLabels);
    }
    if (patch.opp !== undefined) {
      const res = patchFastImperialCiv(nextSp, 'opp', patch.opp, deps.core, deps.trees);
      nextSp = res.nextSp;
      removedLabels.push(...res.removedLabels);
    }
    return { nextSp, removedLabels };
  },
  patchSizeUrl(currentSp: URLSearchParams, nextSize: MapMatchSize) {
    return patchFastImperialSize(currentSp, nextSize);
  },
  compute: buildRenderModel,
  renderControls: (props) => <ControlsSlot {...props} />,
  renderResults: (props) => <ResultsSlot {...props} />,
};
