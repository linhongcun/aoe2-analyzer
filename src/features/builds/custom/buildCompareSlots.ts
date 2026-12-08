/** 双方案对照槽位类型与快照解析（自由推演 / 经典开局模板，issue 2005 精简收口）。 */
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { ECO } from '../../../data/eco';
import type { BuildHarassmentReport, HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { cloneHarassmentEvents, extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, getSandboxMapPhysicalModel, mapNominalMineCaps } from '../../../domain/buildMapEnv';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { evaluateBuildMineDepletion, type BuildMineDepletionReport } from '../../../domain/buildMineDepletion';
import {
  simulateBuild,
  type BuildTimeline,
  type Res,
  type SimParams,
  type SimulateBuildCustom,
  type Stock,
  type UpgradeData,
} from '../../../domain/buildSim';
import { simSupport } from '../../../domain/simSupport';
import type { CustomBuildOverrides, CustomBuildPlanResult, NormalizedCustomBuildGoal, PopSnapshot } from '../../../domain/customBuildPlanner';
import { mmss } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import { planDraft, type PlannerContext } from './plannerAdapter';

type CompareSlotSource =
  | { kind: 'template'; boId: string; civ: string; mapId?: string | null; tier?: DistanceTier; dist?: number; house?: boolean; harassmentEvents?: readonly HarassmentEvent[] }
  | { kind: 'sandbox_custom'; draft: CustomBuildDraft; label?: string };

interface TemplateSnapshotEnv {
  readonly mapId?: string | null;
  readonly tier?: DistanceTier;
  readonly dist?: number;
  readonly house?: boolean;
  readonly harassmentEvents?: readonly HarassmentEvent[];
}

export interface CompareSlotSnapshot {
  source: CompareSlotSource;
  kind: 'template' | 'sandbox_custom';
  label: string;
  calcBasisLabel: '经典步骤实算' | '自由推演求解';
  targetAge: 2 | 3 | 4;
  feasible: boolean;
  mineReport: BuildMineDepletionReport | null;
  ages: { feudal: number | null; castle: number | null; imperial: number | null };
  clickPops: { feudal: PopSnapshot | null; castle: PopSnapshot | null; imperial: PopSnapshot | null };
  milestones: { buildingStartAt: number | null; buildingDoneAt: number | null; feudalLastUnitDoneAt: number | null; imperialFirstUnitDoneAt: number | null };
  tcIdleSec: number;
  market: { enabled: boolean; executedLots: number; fee: number | null; netDelta: Stock };
  stockAtTarget: { stepNumber: number; pointLabel: string; values: Stock } | null;
  villagers: { basis: 'steady' | 'template-step'; basisLabel: string; split: Record<Res, number> };
  harassmentEvents?: readonly HarassmentEvent[];
  harassmentReport?: BuildHarassmentReport | null;
  readonly timeline?: BuildTimeline | null;
}

export type CompareTone = 'good' | 'warn' | 'neutral';

export const COMPARE_RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
export const COMPARE_RES_ZH: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };
const AGE_LABEL: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };
const AGE_KEY = { 2: 'feudal', 3: 'castle', 4: 'imperial' } as const;
const ZERO_STOCK: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
const civZhOf = (en: string) => (en === 'Generic' ? '通用文明' : (civByEn(en)?.zh ?? en));

function stockAtAge(tl: BuildTimeline, targetAge: 2 | 3 | 4) {
  const ageRow = tl.ageUps.find((x) => x.age === AGE_KEY[targetAge]);
  if (!ageRow) return null;
  let idx = tl.steps.findIndex((s) => s.startAt >= ageRow.reachAt - 1e-6);
  if (idx < 0) idx = tl.steps.length - 1;
  const st = tl.steps[idx];
  return st ? { stepIndex: idx, at: ageRow.reachAt, stock: { ...st.stock }, villagers: { food: st.villagers.food, wood: st.villagers.wood, gold: st.villagers.gold, stone: st.villagers.stone } } : null;
}

/** 统计手动微调项数（供自由推演结果区 CustomBuildResult.tsx 消费）。 */
export function countDraftOverrides(ov: CustomBuildOverrides | undefined): number {
  if (!ov) return 0;
  const scalar = [ov.feudalClickVils, ov.feudalAddedVils, ov.castleAddedVils, ov.stoneStartVil, ov.goldStartVil, ov.heavyBuilders].filter((v) => v !== undefined).length;
  return scalar + Object.keys(ov.phaseSplits ?? {}).length;
}

function snapshotFromCustom(source: CompareSlotSource, label: string, res: CustomBuildPlanResult): CompareSlotSnapshot {
  const goal = res.goal as NormalizedCustomBuildGoal;
  const tl = res.timeline;
  const m = res.milestones;
  const targetAge = (goal.targetAge ?? 3) as 2 | 3 | 4;
  const targetSnap = tl ? stockAtAge(tl, targetAge) : null;
  const mkt = m?.marketSummary;
  const landing = m?.landingVillagers ?? res.steadyState?.landingVillagers ?? ZERO_STOCK;
  const marketStrategy = goal.market?.strategy ?? 'none';
  const mapId = goal.mapContext?.mapId ?? null;
  const mapModel = getSandboxMapPhysicalModel(mapId);
  const obsEnd = res.trace?.observationEndAt ?? tl?.steps.at(-1)?.doneAt ?? 0;
  const mineReport = mapModel && tl?.mineralExtraction
    ? evaluateBuildMineDepletion({
        mapId: mapModel.mapId,
        mapName: mapModel.name,
        extraction: tl.mineralExtraction,
        allowExtrapolation: true,
        observationEndAt: obsEnd,
        landingMiners: landing,
        grossDrainPerVilPerMin: res.steadyState?.mineGrossDrainPerVilPerMin,
      })
    : null;

  return {
    source,
    kind: 'sandbox_custom',
    label,
    calcBasisLabel: '自由推演求解',
    targetAge,
    feasible: res.status === 'feasible',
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
    market: { enabled: marketStrategy !== 'none' || (mkt?.executedLots ?? 0) > 0, executedLots: mkt?.executedLots ?? 0, fee: mkt?.fee ?? null, netDelta: mkt?.netDelta ?? { ...ZERO_STOCK } },
    stockAtTarget: targetSnap ? { stepNumber: targetSnap.stepIndex + 1, pointLabel: `到${AGE_LABEL[targetAge]}约 ${mmss(targetSnap.at)}`, values: targetSnap.stock } : null,
    villagers: { basis: 'steady', basisLabel: '自由推演稳态目标分民', split: { ...landing } },
    harassmentEvents: cloneHarassmentEvents(goal.simParams?.harassmentEvents),
    harassmentReport: tl?.harassmentReport ?? null,
    timeline: tl,
  };
}

export function snapshotFromTemplate(ctx: PlannerContext, boId: string, civ: string, env?: TemplateSnapshotEnv): CompareSlotSnapshot | null {
  const bo = buildOrders.find((x) => x.id === boId);
  if (!bo) return null;
  const targetAge = (bo.target.age === 2 ? 2 : bo.target.age === 4 ? 4 : 3) as 2 | 3 | 4;
  const simCiv = civ && civ !== 'Generic' && simSupport(civ) ? civ : 'Generic';
  const mapModel = getSandboxMapPhysicalModel(env?.mapId);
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
  const runOpts: SimulateBuildCustom = { includeAgeClickPop: true, ...(mineCaps ? { mineCaps } : {}) };
  const upgrades = Object.fromEntries(ctx.core.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
  const tl = simulateBuild(bo, simCiv, ctx.eco ?? ECO, upgrades, simParams, runOpts);
  const ageOf = (k: 'feudal' | 'castle' | 'imperial') => tl.ageUps.find((x) => x.age === k);
  const popOf = (k: 'feudal' | 'castle' | 'imperial'): PopSnapshot | null => {
    const r = ageOf(k);
    return r && r.clickVils !== undefined && r.clickPop !== undefined ? { villagers: r.clickVils, military: Math.max(0, r.clickPop - r.clickVils), totalPop: r.clickPop } : null;
  };
  const snap = stockAtAge(tl, targetAge);
  const fallbackStep = tl.steps.at(-1);
  const stepNum = (snap?.stepIndex ?? Math.max(0, tl.steps.length - 1)) + 1;
  const stepAt = snap?.at ?? fallbackStep?.doneAt ?? 0;
  const split = snap?.villagers ?? fallbackStep?.villagers ?? ZERO_STOCK;

  return {
    source: { kind: 'template', boId, civ, mapId, tier, dist: walkTiles, house: autoHouses, ...(harassmentEvents.length > 0 ? { harassmentEvents } : {}) },
    kind: 'template',
    label: `${bo.name.zh}（${civZhOf(civ)}）`,
    calcBasisLabel: '经典步骤实算',
    targetAge,
    feasible: !tl.anomalies.some((a) => a.type === 'timeout'),
    mineReport: mapModel && tl.mineralExtraction ? evaluateBuildMineDepletion({ mapId: mapModel.mapId, mapName: mapModel.name, extraction: tl.mineralExtraction, allowExtrapolation: false }) : null,
    ages: { feudal: ageOf('feudal')?.reachAt ?? null, castle: ageOf('castle')?.reachAt ?? null, imperial: ageOf('imperial')?.reachAt ?? null },
    clickPops: { feudal: popOf('feudal'), castle: popOf('castle'), imperial: popOf('imperial') },
    milestones: { buildingStartAt: null, buildingDoneAt: null, feudalLastUnitDoneAt: null, imperialFirstUnitDoneAt: null },
    tcIdleSec: tl.tcIdleTotal,
    market: { enabled: false, executedLots: 0, fee: null, netDelta: { ...ZERO_STOCK } },
    stockAtTarget: snap ? { stepNumber: stepNum, pointLabel: `第 ${stepNum} 步约 ${mmss(stepAt)}`, values: snap.stock } : null,
    villagers: { basis: 'template-step', basisLabel: `经典开局第 ${stepNum} 步（约 ${mmss(stepAt)}）实际分民`, split: { food: split.food, wood: split.wood, gold: split.gold, stone: split.stone } },
    harassmentEvents,
    harassmentReport: tl.harassmentReport ?? null,
    timeline: tl,
  };
}

export function resolveCompareSlot(input: { ctx: PlannerContext; source: CompareSlotSource }): CompareSlotSnapshot | null {
  const { ctx, source } = input;
  if (source.kind === 'sandbox_custom') {
    const fallbackLabel = source.draft.civ === 'Generic' ? '自由推演（通用文明）' : `自由推演（${civZhOf(source.draft.civ)}）`;
    return snapshotFromCustom(source, source.label ?? fallbackLabel, planDraft(ctx, source.draft));
  }
  return snapshotFromTemplate(ctx, source.boId, source.civ, {
    mapId: source.mapId ?? null,
    tier: source.tier ?? 'typical',
    dist: source.dist ?? 4,
    house: source.house ?? true,
    harassmentEvents: source.harassmentEvents,
  });
}
