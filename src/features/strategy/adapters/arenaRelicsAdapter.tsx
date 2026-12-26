/** 竞技场专题一「墙外圣物争夺」冻结适配器实现（issue 2644 P1-6）。 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  basePoolForSize,
  computeArenaRelicsLedger,
  computeWarriorPriestBenchmarks,
  createDefaultArenaRelicsState,
  defaultOwnCount,
  encodeArenaRelicsQuery,
  parseArenaRelicsQuery,
  RELIC_OWN_QUERY_KEYS,
  sanitizeArenaRelicsForCivOrAge,
  type ArenaRelicsState,
  type RelicDistSlot,
  type RelicMetricMode,
} from '../../../domain/strategyArenaRelics';
import { buildArenaRelicsMatrix56 } from '../../../domain/strategyArenaMatrix';
import {
  buildStrategyDuelLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategySandboxHref,
} from '../../../domain/strategyDeepLinks';
import { resolveHighlightEvidence } from '../../../domain/strategyEvidence';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyRelicControls } from '../components/StrategyRelicControls';
import { StrategyRelicResults } from '../components/StrategyRelicResults';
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

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近圣物', median: '中位圣物', farthest: '最远圣物' };

function formatRangeCard(model: MapPhysicalModel | null, slot: RelicDistSlot, metric: RelicMetricMode): StrategyPhysicalCardItem {
  const id = `relic-${slot}`;
  const label = `己门至${DIST_LABEL[slot]}`;
  if (!model) return { id, label, valueText: '—', rangeOrCountText: '读取中' };
  const raw = slot === 'nearest' ? model.distances.ownGateToRelicNearestTiles : slot === 'median' ? model.distances.ownGateToRelicMedianTiles : model.distances.ownGateToRelicFarthestTiles;
  if (raw.status !== 'known') return { id, label, valueText: '—', rangeOrCountText: '', missingReason: '样本不足，暂无法估算。' };
  const r = metric === 'walk' && raw.walkableCompanion?.range ? raw.walkableCompanion.range : raw.range;
  const tag = metric === 'walk' && raw.walkableCompanion?.range ? '可通行' : '直线下界';
  return { id, label, valueText: `${fmt2(r.typical)} 格`, rangeOrCountText: `P10–P90：${fmt2(r.min)}–${fmt2(r.max)} 格`, metricTag: tag };
}

function buildRelicsModel(
  state: ArenaRelicsState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model, relicData } = deps;
  const { size, civ, opp, age } = shared;
  const topicContent = getTopicContent('arena', 'relics')!;
  const pool = basePoolForSize(size, model);
  const selfArm = civ === 'Armenians', oppArm = opp === 'Armenians';
  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';
  const effectiveState = { ...state, metric };

  const ledger = relicData
    ? computeArenaRelicsLedger(effectiveState, size, civ, opp, age, model, core, trees, relicData)
    : null;
  const matrixRaw = buildArenaRelicsMatrix56(core, trees, age, relicData);
  const evidenceByCiv = new Map<string, ReturnType<typeof resolveHighlightEvidence>[]>();
  for (const h of topicContent.highlights) {
    const list = evidenceByCiv.get(h.civ) ?? [];
    list.push(resolveHighlightEvidence(h, core, trees, age, relicData));
    evidenceByCiv.set(h.civ, list);
  }
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => ({
    civEn: r.civEn,
    civZh: r.civZh,
    cols: r.cols,
    evidenceItems: evidenceByCiv.get(r.civEn) ?? [],
  }));

  const extraGift = selfArm || oppArm ? 1 : 0;
  const split = size === '1v1' ? model?.enclosureProfile?.relicSplit1v1 : undefined;
  const firstCard: StrategyPhysicalCardItem = {
    id: 'relic-pool',
    label: extraGift ? '圣物总池' : '墙外圣物',
    valueText: extraGift ? `${pool} + ${extraGift} 件` : `${pool} 件`,
    rangeOrCountText: extraGift
      ? `地图 ${pool} + 强化教堂 1`
      : split
        ? `3:2 ${Math.round(split.split32Ratio.ratio * 1000) / 10}% · 4:1 ${Math.round(split.split41Ratio.ratio * 1000) / 10}%`
        : '墙内总金 8,800',
  };
  const physicalCards = [
    firstCard,
    formatRangeCard(model, 'nearest', metric),
    formatRangeCard(model, 'median', metric),
    formatRangeCard(model, 'farthest', metric),
  ] as const;

  const sampleMetaLine = model
    ? `${size === '1v1' ? '单挑' : size} · ${model.distances.ownGateToRelicNearestTiles.status === 'known' ? model.distances.ownGateToRelicNearestTiles.samples?.sampleMatchCount ?? 32 : 32} 局 · ${model.distances.ownGateToRelicNearestTiles.status === 'known' ? model.distances.ownGateToRelicNearestTiles.samples?.observedCount ?? 64 : 64} 个出生位 · ${metric === 'walk' ? '可通行' : '直线下界'}中位数与 P10–P90`
    : `正在读取竞技场 ${size} 物理数据…`;

  const selfZh = civByEn(civ)?.zh ?? civ;
  const selfSite = ledger?.self.buildingId ?? (state.cua === 1811 ? 1806 : 104);
  const mirrorPending = Boolean(ledger?.mirrorGiftPending);

  const maps = buildStrategyMapsLink('arena', size, 'relics');
  const sandbox = buildStrategySandboxHref({ mapId: 'arena', civ, size, buildingId: selfSite, buildingCount: 1 });
  const hasLitSide = civ === 'Lithuanians' || opp === 'Lithuanians';
  const duelLit = hasLitSide && !mirrorPending
    ? buildStrategyDuelLink(core, trees, {
        a: { uid: 38, civ, age, techs: [] },
        b: { uid: 38, civ: opp, age, techs: [] },
        ra: civ === 'Lithuanians' ? ledger?.self.totalRelics : undefined,
        rb: opp === 'Lithuanians' ? ledger?.opp.totalRelics : undefined,
        note: '示例：立陶宛骑士按双方实际圣物数带入攻击加成对比（每侧封顶 +4）。',
      })
    : null;
  const duelWp = buildStrategyDuelLink(core, trees, {
    a: { uid: 1811, civ: 'Armenians', age: 3, techs: [] },
    b: { uid: 448, civ: 'Spanish', age: 3, techs: [] },
    note: '示例：空手牧师战士对斥候骑兵（无额外科技）。',
  });
  const formations = mirrorPending
    ? { href: null, disabledReason: '请先选择亚美尼亚镜像赠送圣物归属。' }
    : buildStrategyFormationsLink(civ, age, ledger?.self.totalRelics ?? 0, undefined, getStrategyAdapterRuntimeCtx().formationRoutes);
  const prod = buildStrategyProductionLink(core, trees, civ, age, state.cua, selfSite, []);

  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...maps },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 直城开局）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
    { key: 'duel', tool: 'duel', label: duelLit ? '单位 PK（立陶宛骑士圣物对照）' : '单位 PK（牧师战士对斥候）', ...(duelLit ?? duelWp) },
    { key: 'formations', tool: 'formations', label: age === 4 ? `阵容推荐（帝王时代 · ${Math.min(20, ledger?.self.totalRelics ?? 0)} 件圣物）` : `阵容推荐（${selfZh}）`, ...formations },
    { key: 'production', tool: 'production', label: `生产与费用（${core.buildingById[selfSite]?.zh ?? '修道院'} · 1 座）`, ...prod },
  ];

  const pairSummary = [
    { label: '携带移速', selfValue: ledger ? `${fmt2(ledger.self.carryingSpeed)} 格/秒` : '—', oppValue: ledger ? `${fmt2(ledger.opp.carryingSpeed)} 格/秒` : '—' },
    { label: '每件基础产金', selfValue: ledger?.self.perRelicGoldPerMin !== null && ledger ? `${fmt2(ledger.self.perRelicGoldPerMin)} 金/分` : '暂停/待核实', oppValue: ledger?.opp.perRelicGoldPerMin !== null && ledger ? `${fmt2(ledger.opp.perRelicGoldPerMin)} 金/分` : '暂停/待核实' },
    { label: '额外圣物', selfValue: ledger ? (mirrorPending ? '待选归属' : `${ledger.self.giftRelics} 件`) : '—', oppValue: ledger ? (mirrorPending ? '待选归属' : `${ledger.opp.giftRelics} 件`) : '—' },
  ];

  return {
    physicalCards,
    sampleMetaLine,
    sampleLimitsLines: [
      ...topicContent.boundaries,
      size === '1v1'
        ? '按距离划分的地图样本，3:2 占 84.4%、4:1 占 15.6%、5:0 占 0%。不代表实战归属。'
        : '团战没有单挑的分布样本。商路可补充黄金，本账只算圣物。',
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

function RelicControlsSlot({ shared, state, deps, invalidFields, onChangeShared, onChangeState }: StrategyTopicSlotProps<ArenaRelicsState>) {
  const metric: RelicMetricMode = shared.size === '1v1' ? state.metric : 'walk';
  const ledger = deps.relicData
    ? computeArenaRelicsLedger({ ...state, metric }, shared.size, shared.civ, shared.opp, shared.age, deps.model, deps.core, deps.trees, deps.relicData)
    : null;
  return (
    <StrategyRelicControls
      core={deps.core}
      trees={deps.trees}
      model={deps.model}
      ledger={ledger}
      size={shared.size}
      civ={shared.civ}
      opp={shared.opp}
      age={shared.age}
      state={state}
      invalidFields={invalidFields}
      onChangeShared={onChangeShared}
      onChangeState={onChangeState}
    />
  );
}

function RelicResultsSlot({ shared, state, deps, invalidFields, onResetTopic }: StrategyTopicSlotProps<ArenaRelicsState>) {
  const metric: RelicMetricMode = shared.size === '1v1' ? state.metric : 'walk';
  const blocked = invalidFields.length > 0;
  const ledger = !blocked && deps.relicData
    ? computeArenaRelicsLedger({ ...state, metric }, shared.size, shared.civ, shared.opp, shared.age, deps.model, deps.core, deps.trees, deps.relicData)
    : null;
  const wpBenchmarks = !blocked && (shared.civ === 'Armenians' || shared.opp === 'Armenians')
    ? computeWarriorPriestBenchmarks(deps.core, deps.trees)
    : [];
  return (
    <StrategyRelicResults
      ledger={ledger}
      state={state}
      model={deps.model}
      metric={metric}
      civ={shared.civ}
      opp={shared.opp}
      blocked={blocked}
      wpBenchmarks={wpBenchmarks}
      onResetTopic={onResetTopic}
    />
  );
}

export const arenaRelicsAdapter: StrategyTopicAdapter<ArenaRelicsState> = {
  mapId: 'arena',
  topicSlug: 'relics',
  requiresRelicData: true,
  supportedAges: [3, 4],
  defaultAge: 3,
  defaultCiv: 'Spanish',
  defaultOpp: 'Britons',
  ownQueryKeys: RELIC_OWN_QUERY_KEYS,
  createDefaultState(size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return createDefaultArenaRelicsState(size, model, shared.civ, shared.opp);
  },
  parseQuery(sp: URLSearchParams, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return parseArenaRelicsQuery(sp, size, model, shared.civ, shared.opp, {
      age: shared.age,
      ...(rt.core && rt.trees ? { core: rt.core, trees: rt.trees } : {}),
    });
  },
  encodeQuery(state: ArenaRelicsState, size: MapMatchSize, model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    return encodeArenaRelicsQuery(state, size, model, shared.civ, shared.opp);
  },
  onSizeChange(prev: ArenaRelicsState, nextSize: MapMatchSize, nextModel: MapPhysicalModel | null) {
    const nextPool = basePoolForSize(nextSize, nextModel);
    return {
      ...prev,
      metric: nextSize === '1v1' ? prev.metric : 'walk',
      own: defaultOwnCount(nextSize, nextPool),
    };
  },
  onCivOrAgeChange(prev: ArenaRelicsState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? nextShared.civ;
    const prevOpp = rt.prevShared?.opp ?? nextShared.opp;
    return sanitizeArenaRelicsForCivOrAge(prev, prevCiv, prevOpp, nextShared.civ, nextShared.opp, nextShared.age, deps.core, deps.trees);
  },
  compute: buildRelicsModel,
  renderControls: (props) => <RelicControlsSlot {...props} />,
  renderResults: (props) => <RelicResultsSlot {...props} />,
};
