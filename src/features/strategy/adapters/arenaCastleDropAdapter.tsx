/** 竞技场专题二「隔墙拍堡破墙」冻结适配器实现（issue 2644 P1-6，零 relicIncome 依赖）。 */
import { civByEn } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  CASTLE_OWN_QUERY_KEYS,
  computeArenaCastleDropLedger,
  createDefaultArenaCastleDropState,
  encodeArenaCastleDropQuery,
  parseArenaCastleDropQuery,
  sanitizeArenaCastleDropForCivOrAge,
  type ArenaCastleDropState,
} from '../../../domain/strategyArenaCastleDrop';
import { buildArenaCastleDropMatrix56 } from '../../../domain/strategyArenaMatrix';
import {
  buildStrategyConstructionLink,
  buildStrategyDuelLink,
  buildStrategyMapsLink,
  buildStrategySandboxHref,
  buildStrategySiegeLink,
} from '../../../domain/strategyDeepLinks';
import { resolveHighlightEvidence } from '../../../domain/strategyEvidence';
import { getStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { StrategyCastleDropControls } from '../components/StrategyCastleDropControls';
import { StrategyCastleDropResults } from '../components/StrategyCastleDropResults';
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

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function buildCastleDropModel(
  state: ArenaCastleDropState,
  shared: StrategyTopicSharedContext,
  deps: StrategyTopicDataDeps,
): StrategyTopicRenderModel {
  const { core, trees, model } = deps;
  const { size, civ, opp, age } = shared;
  const topicContent = getTopicContent('arena', 'castle-drop')!;
  const ledger = computeArenaCastleDropLedger(state, size, civ, opp, age, model, core, trees);
  const matrixRaw = buildArenaCastleDropMatrix56(core, trees, age, state.builders);
  const evidenceByCiv = new Map<string, ReturnType<typeof resolveHighlightEvidence>[]>();
  for (const h of topicContent.highlights) {
    const list = evidenceByCiv.get(h.civ) ?? [];
    list.push(resolveHighlightEvidence(h, core, trees, age, null));
    evidenceByCiv.set(h.civ, list);
  }
  const matrixRows56: StrategyMatrixCivRow[] = matrixRaw.map((r) => ({
    civEn: r.civEn,
    civZh: r.civZh,
    cols: r.cols,
    evidenceItems: evidenceByCiv.get(r.civEn) ?? [],
  }));

  const insideStone = model ? model.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.stone.perTileAmount, 0) : 1750;
  const tcRaw = model?.distances.ownTcToEnemyWallTiles;
  const gateRaw = model?.distances.ownGateToEnemyGateTiles;
  const tcR = tcRaw?.status === 'known' ? (tcRaw.walkableCompanion?.range ?? tcRaw.range) : null;
  const gateR = gateRaw?.status === 'known' ? (gateRaw.walkableCompanion?.range ?? gateRaw.range) : null;
  const ge = ledger.goldExposure;

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = [
    { id: 'cd-wall', label: '预置防线', valueText: '石墙与城门', rangeOrCountText: `墙内主石 ${fmt0(insideStone)}` },
    { id: 'cd-gold', label: '主金朝前', valueText: ge ? `${fmt1(ge.forwardRatioPct)}%` : '—', rangeOrCountText: ge ? `${ge.forwardCount}/${ge.totalSpawns} · 墙外 10 格内 ${ge.within10Count}/${ge.within10Total}` : '读取中' },
    { id: 'cd-tc', label: '城镇中心至敌墙', valueText: tcR ? `${fmt2(tcR.typical)} 格` : '—', rangeOrCountText: tcR ? `P10–P90：${fmt2(tcR.min)}–${fmt2(tcR.max)} 格` : '', metricTag: tcRaw?.status === 'known' && tcRaw.walkableCompanion ? '可通行' : undefined },
    { id: 'cd-gate', label: '己门至敌墙', valueText: gateR ? `${fmt2(gateR.typical)} 格` : '—', rangeOrCountText: gateR ? `P10–P90：${fmt2(gateR.min)}–${fmt2(gateR.max)} 格` : '', metricTag: gateRaw?.status === 'known' && gateRaw.walkableCompanion ? '可通行' : undefined },
  ];

  const sampleMetaLine = model
    ? `${size === '1v1' ? '单挑' : size} · 敌墙含最近的敌方前墙或城门 · 可通行中位数与 P10–P90`
    : `正在读取竞技场 ${size} 物理数据…`;

  const selfZh = civByEn(civ)?.zh ?? civ;
  const maps = buildStrategyMapsLink('arena', size, 'castle-drop');
  const cons = buildStrategyConstructionLink(ledger.forwardDrop.constructionConfig);
  const siegeWall = buildStrategySiegeLink(ledger.breachWall.siegeConfig, ledger.breachWall.siegeToolSupported);
  const siegeGate = buildStrategySiegeLink(ledger.breachGate.siegeConfig, ledger.breachGate.siegeToolSupported);
  const sandbox = buildStrategySandboxHref({ mapId: 'arena', civ, size, buildingId: 82, buildingCount: 1 });
  const duel = buildStrategyDuelLink(core, trees, {
    a: { uid: 38, civ, age, techs: [] },
    b: { uid: 93, civ: opp, age, techs: [] },
    note: '示例：单位对战不含城堡火力。',
  });
  const toolLinks: readonly StrategyToolLinkItem[] = [
    { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...maps },
    { key: 'construction', tool: 'construction', label: `多人施工（${state.builders} 名村民 · 不含跑图）`, ...cons },
    { key: 'siege-wall', tool: 'siege', label: '复算破石墙', ...siegeWall },
    { key: 'siege-gate', tool: 'siege', label: '复算拆城门', ...siegeGate },
    { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 拍堡）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
    { key: 'duel', tool: 'duel', label: '单位 PK（骑士对长枪兵）', ...duel },
  ];

  const fd = ledger.forwardDrop;
  const oppRow = matrixRaw.find((r) => r.civEn === opp);
  const selfRow = matrixRaw.find((r) => r.civEn === civ);
  const pairSummary = [
    { label: `建堡 · ${state.builders} 名村民`, selfValue: fd.buildSeconds !== null ? `约 ${fmt2(fd.buildSeconds)} 秒` : '不可建造', oppValue: oppRow?.cols[0] ?? '—' },
    { label: '城堡射程', selfValue: ledger.rangeCoverage.effectiveRange !== null ? `${ledger.rangeCoverage.effectiveRange} 格` : '—', oppValue: '按通用墙血估算' },
    { label: '救赎', selfValue: selfRow?.cols[2] ?? '—', oppValue: oppRow?.cols[2] ?? '—' },
  ];

  return {
    physicalCards,
    sampleMetaLine,
    sampleLimitsLines: [
      ...topicContent.boundaries,
      size === '1v1'
        ? '单挑主金朝前的 16 个出生位均在墙外缘 10 格内。'
        : '团战前置攻城厂至敌墙距离尚缺实测，破墙表仅保留纯攻击时间。',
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

function CastleDropControlsSlot({ shared, state, deps, invalidFields, onChangeShared, onChangeState }: StrategyTopicSlotProps<ArenaCastleDropState>) {
  return (
    <StrategyCastleDropControls
      core={deps.core}
      trees={deps.trees}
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

function CastleDropResultsSlot({ shared, state, deps, invalidFields, onChangeState, onResetTopic }: StrategyTopicSlotProps<ArenaCastleDropState>) {
  const blocked = invalidFields.length > 0;
  const ledger = computeArenaCastleDropLedger(state, shared.size, shared.civ, shared.opp, shared.age, deps.model, deps.core, deps.trees);
  return (
    <StrategyCastleDropResults
      core={deps.core}
      ledger={ledger}
      state={state}
      blocked={blocked}
      onChangeState={onChangeState}
      onResetTopic={onResetTopic}
    />
  );
}

export const arenaCastleDropAdapter: StrategyTopicAdapter<ArenaCastleDropState> = {
  mapId: 'arena',
  topicSlug: 'castle-drop',
  requiresRelicData: false,
  supportedAges: [3, 4],
  defaultAge: 3,
  defaultCiv: 'Spanish',
  defaultOpp: 'Teutons',
  ownQueryKeys: CASTLE_OWN_QUERY_KEYS,
  createDefaultState(_size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    return createDefaultArenaCastleDropState(rt.core ?? undefined, rt.trees ?? undefined, shared.civ, shared.age);
  },
  parseQuery(sp: URLSearchParams, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) {
      return { state: createDefaultArenaCastleDropState(undefined, undefined, shared.civ, shared.age), invalidFields: [], droppedNotices: [] };
    }
    return parseArenaCastleDropQuery(sp, rt.core, rt.trees, shared.civ, shared.age);
  },
  encodeQuery(state: ArenaCastleDropState, _size: MapMatchSize, _model: MapPhysicalModel | null, shared: StrategyTopicSharedContext) {
    const rt = getStrategyAdapterRuntimeCtx();
    if (!rt.core || !rt.trees) return {};
    return encodeArenaCastleDropQuery(state, rt.core, rt.trees, shared.civ, shared.age);
  },
  onSizeChange(prev: ArenaCastleDropState) {
    return prev;
  },
  onCivOrAgeChange(prev: ArenaCastleDropState, nextShared: StrategyTopicSharedContext, deps: StrategyTopicDataDeps) {
    const rt = getStrategyAdapterRuntimeCtx();
    const prevCiv = rt.prevShared?.civ ?? nextShared.civ;
    return sanitizeArenaCastleDropForCivOrAge(prev, prevCiv, nextShared.civ, nextShared.age, deps.core, deps.trees);
  },
  compute: buildCastleDropModel,
  renderControls: (props) => <CastleDropControlsSlot {...props} />,
  renderResults: (props) => <CastleDropResultsSlot {...props} />,
};
