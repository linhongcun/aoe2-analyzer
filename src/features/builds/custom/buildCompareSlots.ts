/** 双方案对照槽位类型与快照解析（自定义当前方案 / 本地收藏 / 社区模板）。 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { ECO } from '../../../data/eco';
import { getMapPhysicalModel } from '../../../data/mapModels';
import type { BuildOrder } from '../../../domain/buildOrder';
import type { BuildHarassmentReport, HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { cloneHarassmentEvents, extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { formatMapEnvLabel, extractMapSiteDistances, mapNominalMineCaps } from '../../../domain/buildMapEnv';
import { isMapHerdPresetId } from '../../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { evaluateBuildMineDepletion, type BuildMineDepletionReport } from '../../../domain/buildMineDepletion';
import {
  MODEL_VERSION,
  simulateBuild,
  type BuildTimeline,
  type Res,
  type SimParams,
  type SimulateBuildCustom,
  type Stock,
  type UpgradeData,
} from '../../../domain/buildSim';
import { simSupport } from '../../../domain/simSupport';
import {
  planCustomBuild,
  type CustomBuildOverrides,
  type CustomBuildPlanResult,
  type MarketStrategy,
  type NormalizedCustomBuildGoal,
  type PopSnapshot,
} from '../../../domain/customBuildPlanner';
import { mmss } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import { planDraft, type PlannerContext } from './plannerAdapter';
import { currentDataPatchLabel, isSavedBuildVersionMismatch, type SavedCustomBuild } from './savedBuildsStore';

export type CompareMilestoneState =
  | { readonly state: 'reached'; readonly atSec: number }
  | { readonly state: 'not_reached' }
  | { readonly state: 'not_applicable' }
  | { readonly state: 'beyond_window'; readonly windowEndSec: number };

export type CompareMilestoneBadgeKind = 'not_reached' | 'not_applicable' | 'beyond_window';

export type CompareSlotSource =
  | { kind: 'current' }
  | { kind: 'saved'; id: string }
  | {
      kind: 'template';
      boId: string;
      civ: string;
      mapId?: string | null;
      tier?: DistanceTier;
      dist?: number;
      house?: boolean;
      harassmentEvents?: readonly HarassmentEvent[];
    }
  | { kind: 'sandbox_custom'; draft: CustomBuildDraft; label?: string; savedId?: string };

export interface ComparableConditions {
  civ: string;
  civZh: string;
  mapId: string | null;
  mapLabel: string;
  walkTiles: number;
  naturalFood: string;
  herd?: MapHerdPresetId;
  herdDisplay?: string;
  naturalFoodBaseKey?: string;
  autoHouses: boolean;
  marketStrategy: string;
}

export interface CompareSlotSnapshot {
  source: CompareSlotSource;
  kind: 'current' | 'saved' | 'template' | 'sandbox_custom';
  label: string;
  calcBasisLabel?: string;
  targetAge: 2 | 3 | 4;
  feasible: boolean;
  versionMismatch: boolean;
  savedDataPatch?: string;
  conditions: ComparableConditions;
  mineReport: BuildMineDepletionReport | null;
  ages: { feudal: number | null; castle: number | null; imperial: number | null };
  clickPops: { feudal: PopSnapshot | null; castle: PopSnapshot | null; imperial: PopSnapshot | null };
  milestones: { buildingStartAt: number | null; buildingDoneAt: number | null; feudalLastUnitDoneAt: number | null; imperialFirstUnitDoneAt: number | null };
  tcIdleSec: number;
  bottleneckCount: number;
  market: { enabled: boolean; executedLots: number; fee: number | null; netDelta: Stock };
  stockAtTarget: { stepNumber: number; pointLabel: string; values: Stock } | null;
  villagers: { basis: 'steady' | 'template-step'; basisLabel: string; split: Record<Res, number> };
  harassmentEvents?: readonly HarassmentEvent[];
  harassmentReport?: BuildHarassmentReport | null;
  ageClicks?: { feudal: number | null; castle: number | null; imperial: number | null };
  milestoneStates?: {
    buildingDone: CompareMilestoneState;
    firstUnitDone: CompareMilestoneState;
  };
  observationEndAt?: number;
  marketMissingReason?: string | null;
  readonly timeline?: BuildTimeline | null;
  replayContext?: {
    readonly order: BuildOrder;
    readonly simCiv: string;
    readonly simParams: Partial<SimParams>;
    readonly custom?: SimulateBuildCustom;
  };
}

export type CompareTone = 'good' | 'warn' | 'neutral';

export interface CompareMetricRow {
  id: string;
  label: string;
  valueA: string;
  valueB: string;
  diff: string;
  tone: CompareTone;
  note?: string;
  badgeA?: CompareMilestoneBadgeKind;
  badgeB?: CompareMilestoneBadgeKind;
}

export type BuiltinCompareMetricGroupId = 'mineCap' | 'ages' | 'clickPop' | 'milestones' | 'idle' | 'market' | 'stock' | 'villagers';
export type CompareMetricGroupId = BuiltinCompareMetricGroupId | 'harassment' | 'macroHorizon' | (string & {});

export interface CompareMetricGroup {
  id: CompareMetricGroupId;
  title: string;
  summaryDiff: string;
  summaryTone: CompareTone;
  basisMismatch?: boolean;
  basisNote?: string;
  rows: CompareMetricRow[];
}

export interface BuildComparisonReport {
  slotA: CompareSlotSnapshot;
  slotB: CompareSlotSnapshot;
  hasConditionDiff: boolean;
  conditionDiffs: string[];
  groups: CompareMetricGroup[];
}

export const COMPARE_RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
export const COMPARE_RES_ZH: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };

const MARKET_STRATEGY_ZH: Record<MarketStrategy, string> = {
  none: '不使用市场',
  'buy-stone-castle': '用金买石拍堡',
  'sell-stone-fast-castle': '卖初始石抢升城',
  custom: '自定义买卖批次',
};
const AGE_LABEL: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };
const AGE_KEY = { 2: 'feudal', 3: 'castle', 4: 'imperial' } as const;

const civZhOf = (en: string) => (en === 'Generic' ? '通用文明' : (civByEn(en)?.zh ?? en));

function stockAtAge(tl: BuildTimeline, targetAge: 2 | 3 | 4): { stepIndex: number; at: number; stock: Stock; villagers: Record<Res, number> } | null {
  const key = AGE_KEY[targetAge];
  const ageRow = tl.ageUps.find((x) => x.age === key);
  if (!ageRow) return null;
  let idx = tl.steps.findIndex((s) => s.startAt >= ageRow.reachAt - 1e-6);
  if (idx < 0) idx = tl.steps.length - 1;
  const st = tl.steps[idx];
  if (!st) return null;
  return {
    stepIndex: idx,
    at: ageRow.reachAt,
    stock: { ...st.stock },
    villagers: { food: st.villagers.food, wood: st.villagers.wood, gold: st.villagers.gold, stone: st.villagers.stone },
  };
}

export function countDraftOverrides(ov: CustomBuildOverrides | undefined): number {
  if (!ov) return 0;
  let count = 0;
  if (ov.feudalClickVils !== undefined) count += 1;
  if (ov.feudalAddedVils !== undefined) count += 1;
  if (ov.castleAddedVils !== undefined) count += 1;
  if (ov.stoneStartVil !== undefined) count += 1;
  if (ov.goldStartVil !== undefined) count += 1;
  if (ov.heavyBuilders !== undefined) count += 1;
  count += Object.keys(ov.phaseSplits ?? {}).length;
  return count;
}

function snapshotFromCustom(
  source: CompareSlotSource,
  kind: 'current' | 'saved' | 'sandbox_custom',
  label: string,
  res: CustomBuildPlanResult,
  versionMismatch = false,
  savedDataPatch?: string,
  calcBasisLabel?: string,
): CompareSlotSnapshot {
  const goal = res.goal as NormalizedCustomBuildGoal;
  const tl = res.timeline;
  const m = res.milestones;
  const targetAge = (goal.targetAge ?? 3) as 2 | 3 | 4;
  const targetSnap = tl ? stockAtAge(tl, targetAge) : null;
  const bottlenecks = tl ? tl.anomalies.filter((a) => (a.waitSec ?? a.to - a.from) >= 2).length : res.blockers.length;
  const mkt = m?.marketSummary;
  const landing = m?.landingVillagers ?? res.steadyState?.landingVillagers ?? { food: 0, wood: 0, gold: 0, stone: 0 };
  const marketStrategy = goal.market?.strategy ?? 'none';
  const mapId = goal.mapContext?.mapId ?? null;
  const mapLabel = formatMapEnvLabel(mapId, goal.mapContext?.tier ?? 'typical');
  const mapModel = mapId ? getMapPhysicalModel(mapId) : null;
  const mineReport =
    mapModel && tl?.mineralExtraction
      ? evaluateBuildMineDepletion({
          mapId: mapModel.mapId,
          mapName: mapModel.name,
          extraction: tl.mineralExtraction,
          allowExtrapolation: true,
          observationEndAt: res.trace?.observationEndAt ?? tl.steps.at(-1)?.doneAt ?? 0,
          landingMiners: landing,
          grossDrainPerVilPerMin: res.steadyState?.mineGrossDrainPerVilPerMin,
        })
      : null;

  const herd: MapHerdPresetId = isMapHerdPresetId(goal.mapFood?.herd)
    ? goal.mapFood.herd
    : isMapHerdPresetId(goal.mapContext?.herd)
      ? goal.mapContext.herd
      : 'sheep';
  const herdCount = goal.mapFood?.sheep ?? (herd === 'cow' ? 7 : 8);
  const herdUnit = herd === 'cow' ? '牛' : '羊';
  const boarCount = goal.mapFood?.boar ?? 2;
  const berriesCount = goal.mapFood?.berries ?? 6;
  const deerCount = goal.mapFood?.deerCount ?? 0;

  const ovCount = countDraftOverrides(goal.overrides);
  const resolvedBasis = calcBasisLabel ?? (ovCount > 0 ? `自由推演 · 含手动微调（${ovCount} 项）` : '自由推演 · 引擎求解');

  const obsEnd = res.trace?.observationEndAt ?? tl?.steps.at(-1)?.doneAt ?? 0;
  const hasTimeout = Boolean(tl?.anomalies.some((a) => a.type === 'timeout'));
  const targetReachAt = m?.targetAgeReachedAt ?? null;
  const hasBuildingGoal = (goal.milestoneBuildings.length ? goal.milestoneBuildings : goal.requiredBuildings).length > 0;
  const buildingDoneState: CompareMilestoneState = !hasBuildingGoal
    ? { state: 'not_applicable' }
    : m?.milestonesCompletedAt != null
      ? { state: 'reached', atSec: m.milestonesCompletedAt }
      : hasTimeout || tl === null || targetReachAt === null
        ? { state: 'not_reached' }
        : { state: 'beyond_window', windowEndSec: obsEnd };
  const hasFirstUnitGoal = goal.steadyProduction.some((x) => x.unitId !== 83);
  const firstUnitDoneState: CompareMilestoneState = !hasFirstUnitGoal
    ? { state: 'not_applicable' }
    : m?.firstUnitDoneAt != null
      ? { state: 'reached', atSec: m.firstUnitDoneAt }
      : hasTimeout || tl === null || targetReachAt === null
        ? { state: 'not_reached' }
        : { state: 'beyond_window', windowEndSec: obsEnd };
  const marketMissingReason = tl?.marketFailures?.find((f) => f.reason === 'missing_market')?.reasonZh ?? null;
  const harassmentEvents = cloneHarassmentEvents(goal.simParams?.harassmentEvents);

  return {
    source,
    kind,
    label,
    calcBasisLabel: resolvedBasis,
    targetAge,
    feasible: res.status === 'feasible',
    versionMismatch,
    savedDataPatch,
    conditions: {
      civ: goal.civ,
      civZh: civZhOf(goal.civ),
      mapId,
      mapLabel,
      walkTiles: goal.simParams?.walkTiles ?? 4,
      naturalFood: `${herdCount}${herdUnit} ${boarCount}猪 ${berriesCount}浆果 + ${deerCount}鹿`,
      herd,
      herdDisplay: `${herdCount} ${herdUnit}`,
      naturalFoodBaseKey: `${boarCount}:${berriesCount}:${deerCount}`,
      autoHouses: goal.simParams?.autoHouses ?? true,
      marketStrategy: MARKET_STRATEGY_ZH[marketStrategy],
    },
    mineReport,
    ages: { feudal: m?.feudalReach?.at ?? null, castle: m?.castleReach?.at ?? null, imperial: m?.imperialReach?.at ?? null },
    ageClicks: { feudal: m?.feudalClick?.at ?? null, castle: m?.castleClick?.at ?? null, imperial: m?.imperialClick?.at ?? null },
    clickPops: { feudal: m?.feudalClick?.pop ?? null, castle: m?.castleClick?.pop ?? null, imperial: m?.imperialClick?.pop ?? null },
    milestones: {
      buildingStartAt: m?.milestonesStartedAt ?? null,
      buildingDoneAt: m?.milestonesCompletedAt ?? null,
      feudalLastUnitDoneAt: m?.feudalTransition?.lastUnitDoneAt ?? null,
      imperialFirstUnitDoneAt: targetAge === 4 ? (m?.fastImperial?.firstUnitDoneAt ?? null) : null,
    },
    milestoneStates: {
      buildingDone: buildingDoneState,
      firstUnitDone: firstUnitDoneState,
    },
    tcIdleSec: tl?.tcIdleTotal ?? 0,
    bottleneckCount: bottlenecks,
    market: {
      enabled: marketStrategy !== 'none' || (mkt?.executedLots ?? 0) > 0,
      executedLots: mkt?.executedLots ?? 0,
      fee: mkt?.fee ?? null,
      netDelta: mkt?.netDelta ?? { food: 0, wood: 0, gold: 0, stone: 0 },
    },
    stockAtTarget: targetSnap
      ? { stepNumber: targetSnap.stepIndex + 1, pointLabel: `到${AGE_LABEL[targetAge]}约 ${mmss(targetSnap.at)}`, values: targetSnap.stock }
      : null,
    villagers: { basis: 'steady', basisLabel: '自定义稳态目标分民', split: { ...landing } },
    harassmentEvents,
    harassmentReport: tl?.harassmentReport ?? null,
    observationEndAt: obsEnd,
    marketMissingReason,
    timeline: tl,
    replayContext:
      res.order && tl
        ? {
            order: res.order,
            simCiv: res.civSupport?.simulatedEcoCiv ?? goal.civ,
            simParams: goal.simParams ?? {},
            ...(res.simOptions ? { custom: res.simOptions } : {}),
          }
        : undefined,
  };
}

function buildUpgrades(ctx: PlannerContext): UpgradeData {
  return Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
}

export interface TemplateSnapshotEnv {
  readonly mapId?: string | null;
  readonly tier?: DistanceTier;
  readonly dist?: number;
  readonly house?: boolean;
  readonly harassmentEvents?: readonly HarassmentEvent[];
}

export function snapshotFromTemplate(ctx: PlannerContext, boId: string, civ: string, env?: TemplateSnapshotEnv): CompareSlotSnapshot | null {
  const bo = buildOrders.find((x) => x.id === boId);
  if (!bo) return null;
  const targetAge = (bo.target.age === 2 ? 2 : bo.target.age === 4 ? 4 : 3) as 2 | 3 | 4;
  const simCiv = civ && civ !== 'Generic' && simSupport(civ) ? civ : 'Generic';
  const mapModel = env?.mapId ? (getMapPhysicalModel(env.mapId) ?? null) : null;
  const mapId = mapModel ? mapModel.mapId : null;
  const tier: DistanceTier = mapModel ? (env?.tier ?? 'typical') : 'typical';
  const walkTiles = env?.dist ?? 4;
  const autoHouses = env?.house ?? true;
  const siteDistances = extractMapSiteDistances(mapModel, tier);
  const mineCaps = mapNominalMineCaps(mapModel);
  const harassmentEvents = cloneHarassmentEvents(env?.harassmentEvents);
  const harassmentMapGoldDefaults = extractMapGoldRelocateDefaults(mapModel, tier);
  const simParams: Partial<SimParams> = {
    walkTiles,
    autoHouses,
    ...(siteDistances ? { siteDistances } : {}),
    ...(harassmentEvents.length > 0 ? { harassmentEvents } : {}),
    ...(harassmentMapGoldDefaults ? { harassmentMapGoldDefaults } : {}),
  };
  const runOpts: SimulateBuildCustom = {
    includeAgeClickPop: true,
    ...(mineCaps ? { mineCaps } : {}),
  };
  const tl = simulateBuild(bo, simCiv, ctx.eco ?? ECO, buildUpgrades(ctx), simParams, runOpts);
  const mineReport =
    mapModel && tl.mineralExtraction
      ? evaluateBuildMineDepletion({
          mapId: mapModel.mapId,
          mapName: mapModel.name,
          extraction: tl.mineralExtraction,
          allowExtrapolation: false,
        })
      : null;
  const ageOf = (k: 'feudal' | 'castle' | 'imperial') => tl.ageUps.find((x) => x.age === k);
  const popOf = (k: 'feudal' | 'castle' | 'imperial'): PopSnapshot | null => {
    const row = ageOf(k);
    if (!row || row.clickVils === undefined || row.clickPop === undefined) return null;
    return { villagers: row.clickVils, military: Math.max(0, row.clickPop - row.clickVils), totalPop: row.clickPop };
  };
  const snap = stockAtAge(tl, targetAge);
  const fallbackStep = tl.steps.at(-1);
  const stepNum = (snap?.stepIndex ?? Math.max(0, tl.steps.length - 1)) + 1;
  const stepAt = snap?.at ?? fallbackStep?.doneAt ?? 0;
  const split = snap?.villagers ?? fallbackStep?.villagers ?? { food: 0, wood: 0, gold: 0, stone: 0 };
  const bottlenecks = tl.anomalies.filter((a) => (a.waitSec ?? a.to - a.from) >= 2).length;
  const obsEnd = fallbackStep?.doneAt ?? 0;

  return {
    source: {
      kind: 'template',
      boId,
      civ,
      mapId,
      tier,
      dist: walkTiles,
      house: autoHouses,
      ...(harassmentEvents.length > 0 ? { harassmentEvents } : {}),
    },
    kind: 'template',
    label: `${bo.name.zh}（${civZhOf(civ)}）`,
    calcBasisLabel: '经典步骤实算',
    targetAge,
    feasible: !tl.anomalies.some((a) => a.type === 'timeout'),
    versionMismatch: false,
    conditions: {
      civ,
      civZh: civZhOf(civ),
      mapId,
      mapLabel: formatMapEnvLabel(mapId, tier),
      walkTiles,
      naturalFood: '社区模板默认流程',
      autoHouses: tl.noHouses ? false : autoHouses,
      marketStrategy: '不使用市场',
    },
    mineReport,
    ages: { feudal: ageOf('feudal')?.reachAt ?? null, castle: ageOf('castle')?.reachAt ?? null, imperial: ageOf('imperial')?.reachAt ?? null },
    ageClicks: { feudal: ageOf('feudal')?.clickAt ?? null, castle: ageOf('castle')?.clickAt ?? null, imperial: ageOf('imperial')?.clickAt ?? null },
    clickPops: { feudal: popOf('feudal'), castle: popOf('castle'), imperial: popOf('imperial') },
    milestones: { buildingStartAt: null, buildingDoneAt: null, feudalLastUnitDoneAt: null, imperialFirstUnitDoneAt: null },
    milestoneStates: {
      buildingDone: { state: 'not_applicable' },
      firstUnitDone: { state: 'not_applicable' },
    },
    tcIdleSec: tl.tcIdleTotal,
    bottleneckCount: bottlenecks,
    market: { enabled: false, executedLots: 0, fee: null, netDelta: { food: 0, wood: 0, gold: 0, stone: 0 } },
    stockAtTarget: snap ? { stepNumber: stepNum, pointLabel: `第 ${stepNum} 步约 ${mmss(stepAt)}`, values: snap.stock } : null,
    villagers: {
      basis: 'template-step',
      basisLabel: `社区模板第 ${stepNum} 步（约 ${mmss(stepAt)}）实际分民`,
      split: { food: split.food, wood: split.wood, gold: split.gold, stone: split.stone },
    },
    harassmentEvents,
    harassmentReport: tl.harassmentReport ?? null,
    observationEndAt: obsEnd,
    marketMissingReason: null,
    timeline: tl,
    replayContext: {
      order: bo,
      simCiv,
      simParams,
      custom: runOpts,
    },
  };
}

export function resolveCompareSlot(input: {
  ctx: PlannerContext;
  source: CompareSlotSource;
  currentResult: CustomBuildPlanResult | null;
  currentLabel?: string;
  savedItems: readonly SavedCustomBuild[];
}): CompareSlotSnapshot | null {
  const { ctx, source, currentResult, currentLabel = '当前编辑方案', savedItems } = input;
  if (source.kind === 'current') {
    if (!currentResult) return null;
    return snapshotFromCustom(source, 'current', currentLabel, currentResult, false);
  }
  if (source.kind === 'saved') {
    const item = savedItems.find((x) => x.id === source.id);
    if (!item) return null;
    const goal =
      !item.goal.mapContext && item.mapEnv
        ? {
            ...item.goal,
            mapContext: {
              mapId: item.mapEnv.mapId,
              tier: item.mapEnv.tier,
              ...(item.mapEnv.herd === 'cow' ? { herd: 'cow' as const } : {}),
            },
          }
        : item.goal;
    const result = planCustomBuild({ core: ctx.core, trees: ctx.trees, eco: ctx.eco ?? ECO }, goal);
    const mismatch = isSavedBuildVersionMismatch(item, MODEL_VERSION, currentDataPatchLabel());
    return snapshotFromCustom(source, 'saved', item.name, result, mismatch, item.savedDataPatch);
  }
  if (source.kind === 'sandbox_custom') {
    const result = planDraft(ctx, source.draft);
    const ovCount = countDraftOverrides(source.draft.overrides);
    const basis = ovCount > 0 ? `自由推演 · 含手动微调（${ovCount} 项）` : '自由推演 · 引擎求解';
    const fallbackLabel = source.draft.civ === 'Generic' ? '自由推演（通用文明）' : `自由推演（${civZhOf(source.draft.civ)}）`;
    return snapshotFromCustom(source, 'sandbox_custom', source.label ?? fallbackLabel, result, false, undefined, basis);
  }
  return snapshotFromTemplate(ctx, source.boId, source.civ, {
    mapId: source.mapId ?? null,
    tier: source.tier ?? 'typical',
    dist: source.dist ?? 4,
    house: source.house ?? true,
    harassmentEvents: source.harassmentEvents,
  });
}
