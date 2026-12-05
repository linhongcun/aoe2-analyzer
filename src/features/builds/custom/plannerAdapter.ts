/** 自定义开局 UI 与纯领域求解引擎之间的唯一适配边界。 */
import { ECO } from '../../../data/eco';
import type { Res, Stock } from '../../../domain/buildSim';
import {
  computeSteadyState,
  CUSTOM_BUILD_SCHEMA_VERSION,
  planCustomBuild,
  validateCustomBuildGoal,
  type CustomBuildGoal,
  type CustomBuildOverrides,
  type CustomBuildPlanResult,
  type CustomBuildPlannerContext,
  type CustomPhase,
  type NormalizedCustomBuildGoal,
  type SteadyStateSummary,
  type ValidationResult,
} from '../../../domain/customBuildPlanner';
import type { CustomBuildDraft, ProductionGoalRow } from './customBuildCodec';
import type { CustomPlannerDataContext } from './customBuildCatalog';

export interface PlannerContext extends CustomPlannerDataContext {
  eco?: CustomBuildPlannerContext['eco'];
}
export interface BaselineRecommendations {
  feudalClickVils: number;
  feudalAddedVils: number;
  stoneStartVil: number;
  goldStartVil: number;
  heavyBuilders: number;
  phaseSplits: Partial<Record<CustomPhase, Record<Res, number>>>;
}
export interface SteadyPreview {
  ok: true;
  normalized: NormalizedCustomBuildGoal;
  steady: SteadyStateSummary;
}
export type SteadyPreviewResult = SteadyPreview | { ok: false; errors: ValidationResult extends { ok: false; errors: infer E } ? E : never };

const RES4: Res[] = ['food', 'wood', 'gold', 'stone'];
const emptyStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });

export function clonePlannerOverrides(ov: CustomBuildOverrides): CustomBuildOverrides {
  return {
    ...ov,
    phaseSplits: Object.fromEntries(Object.entries(ov.phaseSplits ?? {}).map(([phase, split]) => [phase, { ...(split ?? {}) }])),
  };
}

export function productionRowsFromDraft(draft: CustomBuildDraft): ProductionGoalRow[] {
  return [
    ...(draft.tcVillagers > 0 ? [{ unitId: 83, buildingId: 109, count: draft.tcVillagers }] : []),
    ...draft.militaryProduction.map((x) => ({ ...x })),
  ];
}

/** 表单草稿到领域目标；经济科技显式透传，停农纯军事时过滤 count 为 0 的 TC 行。 */
export function goalFromDraft(draft: CustomBuildDraft): CustomBuildGoal {
  const production = productionRowsFromDraft(draft).filter((row) => row.count > 0);
  return {
    schemaVersion: CUSTOM_BUILD_SCHEMA_VERSION,
    civ: draft.civ,
    targetAge: draft.targetAge,
    milestoneBuildings: draft.buildings.map((x) => ({ ...x })),
    steadyProduction: production.length ? production : [{ unitId: 83, buildingId: 109, count: 1 }],
    maintenance: { includeHouses: draft.maintenance, includeFarmReseed: draft.maintenance },
    techs: { loom: draft.loom, ecoTechs: [...draft.ecoTechs] },
    mapFood: { sheep: 8, boar: 2, berries: 6, deerCount: draft.deer },
    simParams: { walkTiles: draft.dist, nearTiles: 2, autoHouses: draft.house },
    overrides: clonePlannerOverrides(draft.overrides),
  };
}

const plannerCtx = (ctx: PlannerContext): CustomBuildPlannerContext => ({ core: ctx.core, trees: ctx.trees, eco: ctx.eco ?? ECO });
export function validateDraft(ctx: PlannerContext, draft: CustomBuildDraft): ValidationResult {
  return validateCustomBuildGoal(plannerCtx(ctx), goalFromDraft(draft));
}
export function planDraft(ctx: PlannerContext, draft: CustomBuildDraft): CustomBuildPlanResult {
  return planCustomBuild(plannerCtx(ctx), goalFromDraft(draft));
}

/** 表单右侧稳态实时预览；不复制稳态公式，直接消费领域同源实现。 */
export function previewSteadyState(ctx: PlannerContext, draft: CustomBuildDraft): { ok: true; steady: SteadyStateSummary } | { ok: false; errors: string[] } {
  const validation = validateDraft(ctx, draft);
  if (!validation.ok) return { ok: false, errors: validation.errors.map((x) => x.messageZh) };
  const context = plannerCtx(ctx);
  return { ok: true, steady: computeSteadyState(context, validation.normalized, context.eco ?? ECO) };
}

const splitOfStep = (result: CustomBuildPlanResult, phase: 'feudal-click' | 'castle-click'): Record<Res, number> | null => {
  const split = result.order?.steps.find((step) => step.phase === phase)?.split;
  if (!split) return null;
  return { food: split.food, wood: split.wood, gold: split.gold, stone: split.stone };
};
const cleanLanding = (stock: Partial<Record<Res, number>> | undefined): Record<Res, number> => ({
  food: stock?.food ?? 0,
  wood: stock?.wood ?? 0,
  gold: stock?.gold ?? 0,
  stone: stock?.stone ?? 0,
});

/** 从一次无覆写基准解提取推荐参数；迭代轨迹保留收敛后的最终人口与采矿切入。 */
export function recommendationsFromResult(result: CustomBuildPlanResult): BaselineRecommendations {
  const last = result.iterationTrace?.at(-1);
  const goal = result.goal as NormalizedCustomBuildGoal;
  const landing = cleanLanding(result.milestones?.landingVillagers ?? result.steadyState?.landingVillagers);
  const dark = splitOfStep(result, 'feudal-click');
  const feudalClick = splitOfStep(result, 'castle-click');
  const castleClick = goal.targetAge === 2 ? null : feudalClick;
  const phaseSplits: BaselineRecommendations['phaseSplits'] = {};
  if (dark) phaseSplits.dark = dark;
  if (castleClick) phaseSplits.feudal = castleClick;
  else if (goal.targetAge === 2) phaseSplits.feudal = landing;
  if (goal.targetAge === 3) phaseSplits.castle = landing;
  return {
    feudalClickVils: last?.feudalClickVils ?? result.order?.target.vils ?? 25,
    feudalAddedVils: last?.feudalAddedVils ?? 0,
    stoneStartVil: last?.stoneStartVil ?? 60,
    goldStartVil: last?.goldStartVil ?? 60,
    heavyBuilders: goal.overrides?.heavyBuilders ?? 4,
    phaseSplits,
  };
}

export function stripDraftOverrides(draft: CustomBuildDraft): CustomBuildDraft {
  return { ...draft, overrides: {}, militaryProduction: draft.militaryProduction.map((x) => ({ ...x })), buildings: draft.buildings.map((x) => ({ ...x })), ecoTechs: [...draft.ecoTechs] };
}

export function targetAgeTiming(result: CustomBuildPlanResult): { at: number | null; click: number | null; pop: { villagers: number; military: number; totalPop: number } | null } {
  const milestones = result.milestones;
  if (!milestones) return { at: null, click: null, pop: null };
  const row = (result.goal as NormalizedCustomBuildGoal).targetAge === 2 ? milestones.feudalReach : milestones.castleReach;
  const click = (result.goal as NormalizedCustomBuildGoal).targetAge === 2 ? milestones.feudalClick : milestones.castleClick;
  return { at: row?.at ?? milestones.targetAgeReachedAt, click: click?.at ?? null, pop: row?.pop ?? click?.pop ?? null };
}

export function resultUsesResource(result: CustomBuildPlanResult, res: Res): boolean {
  if ((result.milestones?.landingVillagers[res] ?? 0) > 0) return true;
  return !!result.timeline?.steps.some((step) => step.villagers[res] > 0);
}

export interface HeavyDurationRow {
  buildingId: number;
  baseSeconds: number;
  seconds: number;
  builders: number;
  villagerSeconds: number;
}
/** 多人合建采用与领域求解器相同的 3n/(b+2) 口径，供高级微调实时说明。 */
export function resolveHeavyBuildDuration(ctx: PlannerContext, buildings: readonly { buildingId: number; count: number }[], builders: number): HeavyDurationRow[] {
  const eco = ctx.eco ?? ECO;
  return buildings
    .filter((x) => [82, 109, 1251].includes(x.buildingId) && x.count > 0)
    .map((x) => {
      const base = eco.buildings[x.buildingId]?.buildTime ?? (x.buildingId === 82 ? 200 : 150);
      const seconds = (base * 3) / (builders + 2);
      return { buildingId: x.buildingId, baseSeconds: base, seconds, builders, villagerSeconds: seconds * builders };
    });
}

export function stockHasAny(stock: Stock | undefined): boolean {
  return !!stock && RES4.some((res) => stock[res] > 0);
}
export function zeroStock(): Stock {
  return emptyStock();
}
