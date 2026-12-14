/** 自定义开局 UI 与纯领域求解引擎之间的唯一适配边界。 */
import { ECO } from '../../../data/eco';
import { cloneHarassmentEvents, extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import type { Res } from '../../../domain/buildSim';
import { extractMapSiteDistances, getSandboxEconomyMapModel, mapNominalMineCaps } from '../../../domain/buildMapEnv';
import { hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import type { MapHerdPresetId, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { projectMapToNaturalFoodConfig } from '../../../domain/mapModel';
import { resolveSandboxMapCapability, type SandboxMapCapability } from '../../../domain/sandboxMapCapability';
import {
  cloneInitialSetupConfig,
  computeSteadyState,
  CUSTOM_BUILD_SCHEMA_VERSION,
  getNomadModelProvider,
  planCustomBuild,
  resolveOpeningState,
  validateCustomBuildGoal,
  type CustomBuildGoal,
  type CustomBuildOverrides,
  type CustomBuildPlanResult,
  type CustomBuildPlannerContext,
  type CustomPhase,
  type GoalValidationError,
  type NomadTrialResolution,
  type NormalizedCustomBuildGoal,
  type PopSnapshot,
  type ResolvedOpeningState,
  type SteadyStateSummary,
  type ValidationResult,
} from '../../../domain/customBuildPlanner';
import type { CustomBuildDraft, ProductionGoalRow } from './customBuildCodec';
import { cloneFeudalTransition, cloneMarketGoal } from './customBuildCodecAdvanced';
import type { CustomPlannerDataContext } from './customBuildCatalog';

export interface PlannerContext extends CustomPlannerDataContext {
  eco?: CustomBuildPlannerContext['eco'];
  readonly mapModelOverride?: MapPhysicalModel;
}

export type PlannerPreview =
  | {
      readonly mode: 'plan';
      readonly ok: true;
      readonly steady: SteadyStateSummary;
      readonly normalized: NormalizedCustomBuildGoal;
      readonly capability: SandboxMapCapability;
    }
  | {
      readonly mode: 'plan';
      readonly ok: false;
      readonly errors: readonly string[];
      readonly structuredErrors: readonly GoalValidationError[];
      readonly capability: SandboxMapCapability;
    }
  | {
      readonly mode: 'nomad_trial';
      readonly ok: true;
      readonly opening: ResolvedOpeningState;
      readonly resolution: NomadTrialResolution;
      readonly capability: SandboxMapCapability;
    }
  | {
      readonly mode: 'blocked';
      readonly ok: false;
      readonly blockSource: 'map_request' | 'opening_draft' | 'opening_playability';
      readonly errors: readonly string[];
      readonly capability: SandboxMapCapability;
    };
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
  const { phaseSplits, ...rest } = ov;
  const entries = phaseSplits ? Object.entries(phaseSplits) : [];
  if (entries.length === 0) return { ...rest };
  return {
    ...rest,
    phaseSplits: Object.fromEntries(entries.map(([phase, split]) => [phase, { ...(split ?? {}) }])),
  };
}

function productionRowsFromDraft(draft: CustomBuildDraft): ProductionGoalRow[] {
  return [...(draft.tcVillagers > 0 ? [{ unitId: 83, buildingId: 109, count: draft.tcVillagers }] : []), ...draft.militaryProduction.map((x) => ({ ...x }))];
}

/** 草稿对应的自然食物配置；供求解输入与初始情况只读摘要共用同一推导。 */
export function naturalFoodConfigFromDraft(draft: CustomBuildDraft, modelOverride?: MapPhysicalModel) {
  const model =
    modelOverride && modelOverride.mapId === draft.mapId ? modelOverride : getSandboxEconomyMapModel(draft.mapId);
  const activeHerd: MapHerdPresetId = model && hasMapHerdChoice(model) && draft.herd === 'cow' ? 'cow' : 'sheep';
  const foodCfg = model ? projectMapToNaturalFoodConfig(model, { deerCount: draft.deer, herd: activeHerd }) : null;
  return foodCfg
    ? {
        herd: activeHerd,
        sheep: foodCfg.sheep,
        sheepUnitFood: foodCfg.animalFood.sheep,
        boar: foodCfg.boar,
        berries: foodCfg.berries,
        deerCount: draft.deer,
      }
    : { herd: 'sheep' as const, sheep: 8, boar: 2, berries: 6, deerCount: draft.deer };
}

/** 表单草稿到领域目标；经济科技显式透传，停农纯军事时过滤 count 为 0 的 TC 行。 */
export function goalFromDraft(draft: CustomBuildDraft, modelOverride?: MapPhysicalModel): CustomBuildGoal {
  const production = productionRowsFromDraft(draft).filter((row) => row.count > 0);
  const market = cloneMarketGoal(draft.market);
  const model =
    modelOverride && modelOverride.mapId === draft.mapId ? modelOverride : getSandboxEconomyMapModel(draft.mapId);
  const isForestChoke = model?.topology.enclosedKind === 'forest_choke';
  const effectiveTier = isForestChoke ? 'typical' : draft.tier;
  const activeHerd: MapHerdPresetId = model && hasMapHerdChoice(model) && draft.herd === 'cow' ? 'cow' : 'sheep';
  const mapFood = naturalFoodConfigFromDraft(draft, modelOverride);
  const siteDistances = model ? extractMapSiteDistances(model, effectiveTier) : undefined;
  const harassmentMapGoldDefaults = extractMapGoldRelocateDefaults(model, effectiveTier);
  const harassmentEvents = cloneHarassmentEvents(draft.harassmentEvents);
  return {
    schemaVersion: CUSTOM_BUILD_SCHEMA_VERSION,
    civ: draft.civ,
    targetAge: draft.targetAge,
    opening: cloneInitialSetupConfig(draft.opening),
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
            tier: effectiveTier,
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

function previewOpeningOrNomad(
  ctx: PlannerContext,
  draft: CustomBuildDraft,
  capability: SandboxMapCapability,
  options?: { readonly hasMapRequestError?: boolean; readonly hasOpeningDraftErrors?: boolean },
): PlannerPreview | null {
  if (options?.hasMapRequestError) {
    return { mode: 'blocked', ok: false, blockSource: 'map_request', errors: ['请先处理当前地图条件限制。'], capability };
  }
  if (options?.hasOpeningDraftErrors) {
    return { mode: 'blocked', ok: false, blockSource: 'opening_draft', errors: ['请先修正开局条件中的输入错误。'], capability };
  }
  const eco = ctx.eco ?? ECO;
  const opening = resolveOpeningState({
    config: draft.opening,
    civ: draft.civ,
    effectiveMapId: draft.mapId,
    core: ctx.core,
    eco,
    tier: draft.tier,
  });
  if (opening.playability.kind !== 'playable') {
    const errText =
      opening.playability.kind === 'restricted_nomad' || opening.playability.kind === 'map_conflict'
        ? opening.playability.reasonZh
        : (opening.playability.missingItemsZh[0] ?? '开局条件暂不满足求解要求。');
    return { mode: 'blocked', ok: false, blockSource: 'opening_playability', errors: [errText], capability };
  }
  if (capability.kind === 'nomad_first_vil_trial' && opening.playability.mode === 'nomad_first_vil_trial') {
    const provider = getNomadModelProvider();
    const res = provider?.resolveNomadTrial({ civ: opening.civ, opening, tier: draft.tier, eco });
    if (res && res.supported) {
      return { mode: 'nomad_trial', ok: true, opening, resolution: res, capability };
    }
    return {
      mode: 'blocked',
      ok: false,
      blockSource: 'opening_playability',
      errors: [res && !res.supported ? res.reasonZh : '散民汇合与首城建造尚未开放。'],
      capability,
    };
  }
  return null;
}

const plannerCtx = (ctx: PlannerContext): CustomBuildPlannerContext => ({
  core: ctx.core,
  trees: ctx.trees,
  eco: ctx.eco ?? ECO,
  ...(ctx.mapModelOverride ? { mapModelOverride: ctx.mapModelOverride } : {}),
});
function validateDraft(ctx: PlannerContext, draft: CustomBuildDraft): ValidationResult {
  return validateCustomBuildGoal(plannerCtx(ctx), goalFromDraft(draft, ctx.mapModelOverride));
}
export function planDraft(ctx: PlannerContext, draft: CustomBuildDraft): CustomBuildPlanResult {
  return planCustomBuild(plannerCtx(ctx), goalFromDraft(draft, ctx.mapModelOverride));
}

/** 表单右侧稳态实时预览；标准游牧 1v1 绕过完整目标规划器直走首民试算预览。 */
export function previewSteadyState(
  ctx: PlannerContext,
  draft: CustomBuildDraft,
  options?: { readonly hasMapRequestError?: boolean; readonly hasOpeningDraftErrors?: boolean },
): PlannerPreview {
  const capability = resolveSandboxMapCapability(draft.mapId, draft.mapId ? '1v1' : null, {
    modelOverride: ctx.mapModelOverride && ctx.mapModelOverride.mapId === draft.mapId ? ctx.mapModelOverride : undefined,
  });
  const early = previewOpeningOrNomad(ctx, draft, capability, options);
  if (early) return early;

  const validation = validateDraft(ctx, draft);
  if (!validation.ok) {
    return {
      mode: 'plan',
      ok: false,
      errors: validation.errors.map((x) => x.messageZh),
      structuredErrors: validation.errors,
      capability,
    };
  }
  const context = plannerCtx(ctx);
  return {
    mode: 'plan',
    ok: true,
    steady: computeSteadyState(context, validation.normalized, context.eco ?? ECO),
    normalized: validation.normalized,
    capability,
  };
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
    opening: cloneInitialSetupConfig(draft.opening),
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
