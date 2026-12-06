/** 双方案对照槽位类型与快照解析（自定义当前方案 / 本地收藏 / 社区模板）。 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { ECO } from '../../../data/eco';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { formatMapEnvLabel } from '../../../domain/buildMapEnv';
import { isMapHerdPresetId } from '../../../domain/mapHerdPresets';
import type { MapHerdPresetId } from '../../../domain/mapModelTypes';
import { evaluateBuildMineDepletion, type BuildMineDepletionReport } from '../../../domain/buildMineDepletion';
import { MODEL_VERSION, simulateBuild, type BuildTimeline, type Res, type Stock, type UpgradeData } from '../../../domain/buildSim';
import {
  planCustomBuild,
  type CustomBuildPlanResult,
  type MarketStrategy,
  type NormalizedCustomBuildGoal,
  type PopSnapshot,
} from '../../../domain/customBuildPlanner';
import { mmss } from '../timelineModel';
import type { PlannerContext } from './plannerAdapter';
import { currentDataPatchLabel, isSavedBuildVersionMismatch, type SavedCustomBuild } from './savedBuildsStore';

export type CompareSlotSource = { kind: 'current' } | { kind: 'saved'; id: string } | { kind: 'template'; boId: string; civ: string };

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
  kind: 'current' | 'saved' | 'template';
  label: string;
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
}

export interface CompareMetricGroup {
  id: 'mineCap' | 'ages' | 'clickPop' | 'milestones' | 'idle' | 'market' | 'stock' | 'villagers';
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

function snapshotFromCustom(
  source: CompareSlotSource,
  kind: 'current' | 'saved',
  label: string,
  res: CustomBuildPlanResult,
  versionMismatch = false,
  savedDataPatch?: string,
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

  return {
    source,
    kind,
    label,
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
    clickPops: { feudal: m?.feudalClick?.pop ?? null, castle: m?.castleClick?.pop ?? null, imperial: m?.imperialClick?.pop ?? null },
    milestones: {
      buildingStartAt: m?.milestonesStartedAt ?? null,
      buildingDoneAt: m?.milestonesCompletedAt ?? null,
      feudalLastUnitDoneAt: m?.feudalTransition?.lastUnitDoneAt ?? null,
      imperialFirstUnitDoneAt: targetAge === 4 ? (m?.fastImperial?.firstUnitDoneAt ?? null) : null,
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
  };
}

function buildUpgrades(ctx: PlannerContext): UpgradeData {
  return Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
}

function snapshotFromTemplate(ctx: PlannerContext, boId: string, civ: string): CompareSlotSnapshot | null {
  const bo = buildOrders.find((x) => x.id === boId);
  if (!bo) return null;
  const targetAge = (bo.target.age === 2 ? 2 : bo.target.age === 4 ? 4 : 3) as 2 | 3 | 4;
  const tl = simulateBuild(bo, civ, ctx.eco ?? ECO, buildUpgrades(ctx), { walkTiles: 4, autoHouses: true }, { includeAgeClickPop: true });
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

  return {
    source: { kind: 'template', boId, civ },
    kind: 'template',
    label: `${bo.name.zh}（${civZhOf(civ)}）`,
    targetAge,
    feasible: !tl.anomalies.some((a) => a.type === 'timeout'),
    versionMismatch: false,
    conditions: {
      civ,
      civZh: civZhOf(civ),
      mapId: null,
      mapLabel: '通用标准陆图',
      walkTiles: 4,
      naturalFood: '社区模板默认流程',
      autoHouses: true,
      marketStrategy: '不使用市场',
    },
    mineReport: null,
    ages: { feudal: ageOf('feudal')?.reachAt ?? null, castle: ageOf('castle')?.reachAt ?? null, imperial: ageOf('imperial')?.reachAt ?? null },
    clickPops: { feudal: popOf('feudal'), castle: popOf('castle'), imperial: popOf('imperial') },
    milestones: { buildingStartAt: null, buildingDoneAt: null, feudalLastUnitDoneAt: null, imperialFirstUnitDoneAt: null },
    tcIdleSec: tl.tcIdleTotal,
    bottleneckCount: bottlenecks,
    market: { enabled: false, executedLots: 0, fee: null, netDelta: { food: 0, wood: 0, gold: 0, stone: 0 } },
    stockAtTarget: snap ? { stepNumber: stepNum, pointLabel: `第 ${stepNum} 步约 ${mmss(stepAt)}`, values: snap.stock } : null,
    villagers: {
      basis: 'template-step',
      basisLabel: `社区模板第 ${stepNum} 步（约 ${mmss(stepAt)}）实际分民`,
      split: { food: split.food, wood: split.wood, gold: split.gold, stone: split.stone },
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
  return snapshotFromTemplate(ctx, source.boId, source.civ);
}
