/** 自定义开局 UI 与纯领域求解引擎之间的唯一适配边界。 */
import { ECO } from '../../../data/eco';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { cloneHarassmentEvents, extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import type { Res } from '../../../domain/buildSim';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../../domain/buildMapEnv';
import { hasMapHerdChoice, isMapHerdPresetId } from '../../../domain/mapHerdPresets';
import type { MapHerdPresetId } from '../../../domain/mapModelTypes';
import { projectMapToNaturalFoodConfig } from '../../../domain/mapModel';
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
  type PopSnapshot,
  type SteadyStateSummary,
  type ValidationResult,
} from '../../../domain/customBuildPlanner';
import type { CustomBuildDraft, ProductionGoalRow } from './customBuildCodec';
import { cloneFeudalTransition, cloneMarketGoal } from './customBuildCodecAdvanced';
import type { CustomPlannerDataContext } from './customBuildCatalog';
import type { SavedCustomBuild } from './savedBuildsStore';

export interface PlannerContext extends CustomPlannerDataContext {
  eco?: CustomBuildPlannerContext['eco'];
}
export interface BaselineRecommendations {
  feudalClickVils: number;
  feudalAddedVils: number;
  castleAddedVils: number;
  stoneStartVil: number;
  goldStartVil: number;
  heavyBuilders: number;
  phaseSplits: Partial<Record<CustomPhase, Record<Res, number>>>;
}

function clonePlannerOverrides(ov: CustomBuildOverrides): CustomBuildOverrides {
  return {
    ...ov,
    phaseSplits: Object.fromEntries(Object.entries(ov.phaseSplits ?? {}).map(([phase, split]) => [phase, { ...(split ?? {}) }])),
  };
}

function productionRowsFromDraft(draft: CustomBuildDraft): ProductionGoalRow[] {
  return [...(draft.tcVillagers > 0 ? [{ unitId: 83, buildingId: 109, count: draft.tcVillagers }] : []), ...draft.militaryProduction.map((x) => ({ ...x }))];
}

/** 表单草稿到领域目标；经济科技显式透传，停农纯军事时过滤 count 为 0 的 TC 行。 */
export function goalFromDraft(draft: CustomBuildDraft): CustomBuildGoal {
  const production = productionRowsFromDraft(draft).filter((row) => row.count > 0);
  const market = cloneMarketGoal(draft.market);
  const model = draft.mapId ? getMapPhysicalModel(draft.mapId) : null;
  const activeHerd: MapHerdPresetId = model && hasMapHerdChoice(model) && draft.herd === 'cow' ? 'cow' : 'sheep';
  const foodCfg = model ? projectMapToNaturalFoodConfig(model, { deerCount: draft.deer, herd: activeHerd }) : null;
  const mapFood = foodCfg
    ? {
        herd: activeHerd,
        sheep: foodCfg.sheep,
        sheepUnitFood: foodCfg.animalFood.sheep,
        boar: foodCfg.boar,
        berries: foodCfg.berries,
        deerCount: draft.deer,
      }
    : { herd: 'sheep' as const, sheep: 8, boar: 2, berries: 6, deerCount: draft.deer };
  const siteDistances = model ? extractMapSiteDistances(model, draft.tier) : undefined;
  const harassmentMapGoldDefaults = extractMapGoldRelocateDefaults(model, draft.tier);
  const harassmentEvents = cloneHarassmentEvents(draft.harassmentEvents);
  return {
    schemaVersion: CUSTOM_BUILD_SCHEMA_VERSION,
    civ: draft.civ,
    targetAge: draft.targetAge,
    milestoneBuildings: draft.buildings.map((x) => ({ ...x })),
    steadyProduction: production.length ? production : [{ unitId: 83, buildingId: 109, count: 1 }],
    maintenance: { includeHouses: draft.maintenance, includeFarmReseed: draft.maintenance },
    techs: { loom: draft.loom, ecoTechs: [...draft.ecoTechs] },
    mapFood,
    simParams: {
      walkTiles: draft.dist,
      nearTiles: 2,
      autoHouses: draft.house,
      ...(siteDistances ? { siteDistances } : {}),
      ...(harassmentEvents.length > 0 ? { harassmentEvents } : {}),
      ...(harassmentMapGoldDefaults ? { harassmentMapGoldDefaults } : {}),
    },
    overrides: clonePlannerOverrides(draft.overrides),
    ...(model
      ? {
          mapContext: {
            mapId: model.mapId,
            tier: draft.tier,
            ...(activeHerd !== 'sheep' ? { herd: activeHerd } : {}),
            hasWater: model.topology.hasWater,
            mineCaps: mapNominalMineCaps(model) ?? { gold: null, stone: null },
          },
        }
      : {}),
    ...(market.strategy !== 'none' ? { market } : {}),
    ...(draft.targetAge === 3 && draft.feudalTransition ? { feudalTransition: cloneFeudalTransition(draft.feudalTransition) } : {}),
    ...(draft.horizonMin !== null ? { horizonSec: draft.horizonMin * 60 } : {}),
  };
}

/** 从本地收藏条目还原为可编辑表单草稿。 */
export function draftFromSavedBuild(saved: SavedCustomBuild): CustomBuildDraft {
  const g = saved.goal;
  const prod = g.steadyProduction ?? [];
  const tcRow = prod.find((x) => x.unitId === 83 && x.buildingId === 109);
  const mil = prod.filter((x) => !(x.unitId === 83 && x.buildingId === 109)).map((x) => ({ ...x }));
  const sim = { ...(g.simParams ?? {}), ...(saved.simParams ?? {}) };
  const rawDeer = g.mapFood?.deerCount ?? 0;
  const deer = (rawDeer === 1 || rawDeer === 2 || rawDeer === 3 ? rawDeer : 0) as 0 | 1 | 2 | 3;
  const targetAge = (g.targetAge === 2 || g.targetAge === 3 || g.targetAge === 4 ? g.targetAge : 3) as 2 | 3 | 4;
  const rawMapId = saved.mapEnv?.mapId ?? g.mapContext?.mapId ?? null;
  const model = rawMapId ? getMapPhysicalModel(rawMapId) : undefined;
  const mapId = model ? rawMapId : null;
  const tier = mapId ? (saved.mapEnv?.tier ?? g.mapContext?.tier ?? 'typical') : 'typical';
  const rawHerd = saved.mapEnv?.herd ?? g.mapContext?.herd ?? g.mapFood?.herd;
  const herd = model && hasMapHerdChoice(model) && isMapHerdPresetId(rawHerd) ? rawHerd : 'sheep';
  const maxHorizonMin = targetAge === 4 ? 35 : 30;
  const rawHorizonMin = typeof g.horizonSec === 'number' && Number.isFinite(g.horizonSec) ? Math.round(g.horizonSec / 60) : null;
  const horizonMin = rawHorizonMin !== null ? Math.max(12, Math.min(maxHorizonMin, rawHorizonMin)) : null;
  return {
    civ: g.civ,
    mapId,
    tier,
    herd,
    targetAge,
    buildings: (g.milestoneBuildings ?? []).map((x) => ({ ...x })),
    ecoTechs: [...(g.techs?.ecoTechs ?? [202])],
    loom: g.techs?.loom ?? 'dark',
    tcVillagers: tcRow ? tcRow.count : mil.length ? 0 : 1,
    militaryProduction: mil,
    maintenance: g.maintenance?.includeHouses !== false && g.maintenance?.includeFarmReseed !== false,
    deer,
    dist: typeof sim.walkTiles === 'number' ? Math.max(1, Math.min(10, Math.round(sim.walkTiles))) : 4,
    house: sim.autoHouses !== false,
    step: null,
    overrides: clonePlannerOverrides(g.overrides ?? {}),
    market: cloneMarketGoal(g.market),
    feudalTransition: g.targetAge === 3 ? cloneFeudalTransition(g.feudalTransition) : null,
    harassmentEvents: cloneHarassmentEvents(sim.harassmentEvents),
    horizonMin,
  };
}

const plannerCtx = (ctx: PlannerContext): CustomBuildPlannerContext => ({ core: ctx.core, trees: ctx.trees, eco: ctx.eco ?? ECO });
function validateDraft(ctx: PlannerContext, draft: CustomBuildDraft): ValidationResult {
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

/** 纯训练稳态四资源分民（不含房屋扩容与农田续种维护木耗），供右侧稳态卡首行分列。 */
export function pureTrainingVillagersCeil(steady: SteadyStateSummary): Record<Res, number> {
  const calc = (r: Res) => {
    const spend = steady.trainingSpendPerMin[r];
    const income = steady.incomePerVilPerMin[r];
    return spend > 0 && income > 0 ? Math.ceil(spend / income - 1e-9) : 0;
  };
  return { food: calc('food'), wood: calc('wood'), gold: calc('gold'), stone: calc('stone') };
}

const splitOfStep = (result: CustomBuildPlanResult, phase: 'feudal-click' | 'castle-click' | 'imperial-click'): Record<Res, number> | null => {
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

/** 从一次求解结果提取实际选用的参数与各阶段分民；优先读取 bestAttempt.params。 */
export function recommendationsFromResult(result: CustomBuildPlanResult): BaselineRecommendations {
  const chosen = result.bestAttempt?.params;
  const last = result.iterationTrace?.at(-1);
  const goal = result.goal as NormalizedCustomBuildGoal;
  const landing = cleanLanding(result.milestones?.landingVillagers ?? result.steadyState?.landingVillagers);
  const dark = splitOfStep(result, 'feudal-click');
  const feudalClick = splitOfStep(result, 'castle-click');
  const imperialClick = splitOfStep(result, 'imperial-click');
  const castleClick = goal.targetAge === 2 ? null : feudalClick;
  const phaseSplits: BaselineRecommendations['phaseSplits'] = {};
  if (dark) phaseSplits.dark = dark;
  if (castleClick) phaseSplits.feudal = castleClick;
  else if (goal.targetAge === 2) phaseSplits.feudal = landing;
  if (goal.targetAge === 3) phaseSplits.castle = landing;
  if (goal.targetAge === 4) {
    phaseSplits.castle = imperialClick ?? landing;
    phaseSplits.imperial = landing;
  }
  const impAddedFallback = Math.max(0, (result.milestones?.imperialClick?.pop.villagers ?? 32) - (result.milestones?.castleClick?.pop.villagers ?? 28));
  return {
    feudalClickVils: chosen?.feudalClickVils ?? last?.feudalClickVils ?? result.order?.target.vils ?? 25,
    feudalAddedVils: chosen?.feudalAddedVils ?? last?.feudalAddedVils ?? 0,
    castleAddedVils: chosen?.castleAddedVils ?? goal.overrides?.castleAddedVils ?? impAddedFallback,
    stoneStartVil: chosen?.stoneStartVil ?? last?.stoneStartVil ?? 60,
    goldStartVil: chosen?.goldStartVil ?? last?.goldStartVil ?? 60,
    heavyBuilders: chosen?.heavyBuilders ?? goal.overrides?.heavyBuilders ?? 4,
    phaseSplits,
  };
}

export function stripDraftOverrides(draft: CustomBuildDraft): CustomBuildDraft {
  return {
    ...draft,
    overrides: {},
    militaryProduction: draft.militaryProduction.map((x) => ({ ...x })),
    buildings: draft.buildings.map((x) => ({ ...x })),
    ecoTechs: [...draft.ecoTechs],
    market: cloneMarketGoal(draft.market),
    feudalTransition: cloneFeudalTransition(draft.feudalTransition),
    harassmentEvents: cloneHarassmentEvents(draft.harassmentEvents),
  };
}

export function targetAgeTiming(result: CustomBuildPlanResult): {
  at: number | null;
  click: number | null;
  clickPop: PopSnapshot | null;
  reachPop: PopSnapshot | null;
} {
  const milestones = result.milestones;
  if (!milestones) return { at: null, click: null, clickPop: null, reachPop: null };
  const targetAge = (result.goal as NormalizedCustomBuildGoal).targetAge;
  const row = targetAge === 2 ? milestones.feudalReach : targetAge === 3 ? milestones.castleReach : milestones.imperialReach;
  const click = targetAge === 2 ? milestones.feudalClick : targetAge === 3 ? milestones.castleClick : milestones.imperialClick;
  return {
    at: row?.at ?? milestones.targetAgeReachedAt,
    click: click?.at ?? null,
    clickPop: click?.pop ?? row?.pop ?? null,
    reachPop: row?.pop ?? click?.pop ?? null,
  };
}

export function resultUsesResource(result: CustomBuildPlanResult, res: Res, baseline?: CustomBuildPlanResult | null): boolean {
  const check = (r: CustomBuildPlanResult | null | undefined) =>
    !!r && ((r.milestones?.landingVillagers[res] ?? 0) > 0 || !!r.timeline?.steps.some((step) => step.villagers[res] > 0));
  return check(result) || check(baseline);
}

interface HeavyDurationRow {
  buildingId: number;
  baseSeconds: number;
  seconds: number;
  builders: number;
  villagerSeconds: number;
}
/** 多人合建采用与领域求解器相同的 3n/(b+2) 口径，供高级微调实时说明。 */
export function resolveHeavyBuildDuration(
  ctx: PlannerContext,
  buildings: readonly { buildingId: number; count: number }[],
  builders: number,
): HeavyDurationRow[] {
  const eco = ctx.eco ?? ECO;
  return buildings
    .filter((x) => [82, 109, 1251].includes(x.buildingId) && x.count > 0)
    .map((x) => {
      const base = eco.buildings[x.buildingId]?.buildTime ?? (x.buildingId === 82 ? 200 : 150);
      const seconds = (base * 3) / (builders + 2);
      return { buildingId: x.buildingId, baseSeconds: base, seconds, builders, villagerSeconds: seconds * builders };
    });
}
