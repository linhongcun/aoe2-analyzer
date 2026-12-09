/** 双方案对照槽位类型与快照解析（纯双侧自由推演，issue 2005 / issue 2012）。 */
import { civByEn } from '../../../data';
import type { BuildHarassmentReport, HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { cloneHarassmentEvents } from '../../../domain/buildHarassment';
import { getSandboxMapPhysicalModel } from '../../../domain/buildMapEnv';
import { evaluateBuildMineDepletion, type BuildMineDepletionReport } from '../../../domain/buildMineDepletion';
import type { BuildTimeline, Res, Stock } from '../../../domain/buildSim';
import type { CustomBuildOverrides, CustomBuildPlanResult, NormalizedCustomBuildGoal, PopSnapshot } from '../../../domain/customBuildPlanner';
import { mmss } from '../timelineModel';
import type { CustomBuildDraft } from './customBuildCodec';
import { planDraft, type PlannerContext } from './plannerAdapter';

type CompareSlotSource = { kind: 'sandbox_custom'; draft: CustomBuildDraft; label?: string };

export interface CompareSlotSnapshot {
  source: CompareSlotSource;
  kind: 'sandbox_custom';
  label: string;
  targetAge: 2 | 3 | 4;
  feasible: boolean;
  mineReport: BuildMineDepletionReport | null;
  ages: { feudal: number | null; castle: number | null; imperial: number | null };
  clickPops: { feudal: PopSnapshot | null; castle: PopSnapshot | null; imperial: PopSnapshot | null };
  milestones: { buildingStartAt: number | null; buildingDoneAt: number | null; feudalLastUnitDoneAt: number | null; imperialFirstUnitDoneAt: number | null };
  tcIdleSec: number;
  market: { enabled: boolean; executedLots: number; fee: number | null; netDelta: Stock };
  stockAtTarget: { stepNumber: number; pointLabel: string; values: Stock } | null;
  villagers: { basis: 'steady'; basisLabel: string; split: Record<Res, number> };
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

export function resolveCompareSlot(input: { ctx: PlannerContext; source: CompareSlotSource }): CompareSlotSnapshot {
  const { ctx, source } = input;
  const fallbackLabel = source.draft.civ === 'Generic' ? '自由推演（通用文明）' : `自由推演（${civZhOf(source.draft.civ)}）`;
  return snapshotFromCustom(source, source.label ?? fallbackLabel, planDraft(ctx, source.draft));
}
