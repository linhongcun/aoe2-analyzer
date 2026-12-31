/** 1v1 地图物理建模纯领域模型与下游投影契约：56 文明壁垒、斥候/护送、三分区资源账本与开局规划约束投影。 */
import { civByEn, type Core } from '../data';
import { ECO } from '../data/eco';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import type { EcoData, Res } from './buildSim';
import { hasUniqueMayanTree } from './buildSimCivRules';
import { simScope, techAtomicOk } from './buildSimCoverage';
import { applyEffects, baseMods, RES_START, type Mods } from './buildSimEffects';
import { civMechanism, mechanismRowAllowed, mechanismTeamRowAllowed, rowApplication } from './buildSimMechanisms';
import { isGsEcoRow } from './gameIds';
import { FORAGE_BUSH_FOOD } from './naturalFoodConstants';
import { DEFAULT_NATURAL_FOOD_DECAY, mergeDecayRates, scaleTileRange, summarizeMineralSpecPure, summarizeZoneResourcesPure, sumTileRanges } from './mapZoneSummary';
import type { NaturalFoodConfig } from './customBuildPlanner/types';
import { resolveLivestockUnitFood, resolveMapHerdPreset } from './mapHerdPresets';
import type {
  BuildingFootprint, KnownDistanceMetric, MapBarrierPermissions, MapBuildConstraints, MapHerdPresetId,
  MapPhysicalModel, MapStartingAssetSummary, MapZoneResourceSummary,
  NaturalFoodAmountRef, NaturalFoodDecayRates, Provenance, ResolvedRelicEscortUnit, TileRange, ZoneMineralSummary,
} from './mapModelTypes';
import type { Trees } from './types';

export * from './mapModelTypes';
export * from './mapHerdPresets';
export { DEFAULT_NATURAL_FOOD_DECAY };

export const STARTING_SCOUT_PRIORITY_IDS: readonly [2550, 1755, 751, 448] = [2550, 1755, 751, 448];

const RELIC_ESCORT_CASTLE_IDS = [546, 753, 2552, 448] as const;
const RELIC_ESCORT_EARLY_IDS = [1755, 751, 2550, 448] as const;
const BASE_START_RESOURCES = { food: 200, wood: 200, gold: 100, stone: 200 } as const;

/** 与 buildSim 同源的黑暗时代文明经济效果推导。 */
function computeDarkAgeCivEco(civ: string): { mods: Mods; startingVillagers: number | undefined } {
  const eco = ECO as unknown as EcoData, m = baseMods(), scope = simScope(eco, [], civ), mechanism = civMechanism(civ);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((r) => r.source === 'team').length === 1;
  const rows = (eco.civEco[civ] ?? []).filter(
    (r) => r.source !== 'team' && !isGsEcoRow(r) && mechanismRowAllowed(r, scope, uniqueMayanTree) && mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) && techAtomicOk(r, scope),
  );
  for (const r of rows) {
    if (r.age === 1 && !mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
      applyEffects(m, r.effects.filter((e) => e.kind !== 'freeTech'), rowApplication(civ, r, scope, 'timeline', () => true));
    }
  }
  const startRes = new Set<Res>(rows.flatMap((r) => r.effects.filter((e) => e.kind === 'res' && e.res !== undefined && RES_START[e.res]).map((e) => RES_START[e.res!]!)));
  for (const res of ['food', 'wood', 'gold', 'stone'] as const) if (!startRes.has(res)) m.start[res] += m.grant[res];
  return { mods: m, startingVillagers: mechanism.startingVillagers?.(scope) };
}

function readAnimalFood(key: 'sheep' | 'boar' | 'deer'): number {
  const amount = ECO.animals?.[key]?.food;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) throw new Error(`固定经济数据缺少动物食物量：eco.animals.${key}.food`);
  return amount;
}

export function resolveNaturalFoodUnitAmount(ref: NaturalFoodAmountRef): number {
  if (ref === 'eco.animals.sheep.food') return resolveLivestockUnitFood(ECO as unknown as EcoData, 'sheep');
  if (ref === 'eco.civSupply.gurjaraMill.livestock.cow.food') return resolveLivestockUnitFood(ECO as unknown as EcoData, 'cow');
  if (ref === 'eco.animals.boar.food') return readAnimalFood('boar');
  if (ref === 'eco.animals.deer.food') return readAnimalFood('deer');
  return FORAGE_BUSH_FOOD;
}

export function resolveStartingScoutUnitId(civ: string, core: Pick<Core, 'unitById'>, overrideScoutId?: number): number | null {
  if (overrideScoutId !== undefined) return core.unitById[overrideScoutId] ? overrideScoutId : null;
  if (civ === 'Generic' || civ === '') return core.unitById[448] ? 448 : null;
  if (!civByEn(civ)) return null;
  return STARTING_SCOUT_PRIORITY_IDS.find((id) => core.unitById[id]?.civs.includes(civ)) ?? null;
}

/** 按 availableUnitAge <= age 解析护送单位：age >= 3 走 [546, 753, 2552, 448]，age <= 2 走 [1755, 751, 2550, 448]。 */
export function resolveRelicEscortUnit(civ: string, age: 1 | 2 | 3 | 4, core: Pick<Core, 'unitById'>, trees: Trees): ResolvedRelicEscortUnit {
  const civInfo = civByEn(civ);
  if (civ === 'Generic' || civ === '') {
    if (age >= 3 && core.unitById[546]) return { unitId: 546, isFallback: false, note: null };
    if (age === 2 && core.unitById[448]) return { unitId: 448, isFallback: true, note: '封建时代轻骑兵尚未解锁，按斥候骑兵探路护送。' };
    return { unitId: null, isFallback: false, note: '当前时代暂无可训练的圣物护送单位。' };
  }
  if (!civInfo) return { unitId: null, isFallback: false, note: '文明无效，无法解析圣物护送单位。' };
  for (const uid of age >= 3 ? RELIC_ESCORT_CASTLE_IDS : RELIC_ESCORT_EARLY_IDS) {
    const unit = core.unitById[uid];
    if (!unit || !unit.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', uid)) continue;
    if (availableUnitAge(civ, uid, unit.age, treeNodeEarliestAge(trees, civ, 'u', uid)) > age) continue;
    if (age >= 3) {
      return uid === 546
        ? { unitId: uid, isFallback: false, note: null }
        : { unitId: uid, isFallback: true, note: `${civInfo.zh}无轻骑兵，按科技树回退为${unit.zh}护送。` };
    }
    return { unitId: uid, isFallback: true, note: age === 2 ? `封建时代轻骑兵尚未解锁，按${unit.zh}探路护送。` : `黑暗时代按可训练的${unit.zh}探路护送。` };
  }
  return { unitId: null, isFallback: false, note: '当前时代暂无可训练的圣物护送单位。' };
}

export function resolveMapBarrierPermissions(
  model: MapPhysicalModel, civ: string, ctx: { core: Pick<Core, 'buildingById'>; trees: Trees },
): MapBarrierPermissions {
  void ctx.trees;
  const { presetWallBuildingId: wallId, presetGateBuildingId: gateId, initialPresetWall, initialPresetGate } = model.startingAssets;
  const isGeneric = civ === 'Generic' || civ === '';
  const canBuild = (id: number | null) => id !== null && Boolean(isGeneric ? ctx.core.buildingById[id] : ctx.core.buildingById[id]?.civs.includes(civ));
  const canBuildAdditionalWall = canBuild(wallId), canBuildAdditionalGate = canBuild(gateId);
  const hasPresetGap = (initialPresetWall && !canBuildAdditionalWall) || (initialPresetGate && !canBuildAdditionalGate);
  return {
    civ, initialPresetWall, initialPresetGate, presetWallBuildingId: wallId, presetGateBuildingId: gateId,
    canBuildAdditionalWall, canBuildAdditionalGate, canWallRelicsWithStone: canBuildAdditionalWall,
    presetVsBuildCaveat: hasPresetGap ? '该文明开局自带地图预置石墙与城门，但科技树不可补建额外石墙或石门；破口后无法补石墙，亦不可用石墙围圣物。' : null,
  };
}

export function resolveMapStartingAssets(
  model: MapPhysicalModel, civ: string, ctx: { core: Pick<Core, 'unitById' | 'buildingById'>; trees: Trees }, overrideScoutId?: number,
): MapStartingAssetSummary {
  const darkEco = civByEn(civ) ? computeDarkAgeCivEco(civ) : null;
  const start = darkEco?.mods.start ?? BASE_START_RESOURCES;
  const sa = model.startingAssets;
  return {
    civ, townCenterBuildingId: sa.townCenterBuildingId, townCenterCount: sa.townCenterCount, villagerUnitId: sa.villagerUnitId,
    startingVillagers: darkEco?.startingVillagers ?? sa.baseVillagerCount,
    startingScoutUnitId: sa.scoutCount > 0 ? resolveStartingScoutUnitId(civ, ctx.core, overrideScoutId) : null,
    scoutCount: sa.scoutCount,
    startingResourceDeltas: {
      food: start.food - BASE_START_RESOURCES.food, wood: start.wood - BASE_START_RESOURCES.wood,
      gold: start.gold - BASE_START_RESOURCES.gold, stone: start.stone - BASE_START_RESOURCES.stone,
    },
    noHousesRequired: (darkEco?.mods.popBonus ?? 0) >= 200,
    barriers: resolveMapBarrierPermissions(model, civ, ctx),
  };
}

export const getBuildingFootprint = (model: MapPhysicalModel, buildingId: number): BuildingFootprint | null => {
  const key = String(buildingId);
  return Object.hasOwn(model.buildingFootprints, key) ? model.buildingFootprints[key]! : null;
};

export function summarizeZoneResources(
  model: MapPhysicalModel, options?: { civ?: string; decay?: Partial<NaturalFoodDecayRates>; herd?: MapHerdPresetId },
): MapZoneResourceSummary {
  const baseSummary = summarizeZoneResourcesPure(model, options, resolveNaturalFoodUnitAmount);
  const civ = options?.civ && civByEn(options.civ) ? options.civ : null;
  if (!civ) return baseSummary;
  const { mods: m } = computeDarkAgeCivEco(civ), dep = 1 + (m.depositBonus.food ?? 0);
  const mul: Record<MapZoneResourceSummary['inside']['naturalFoodItems'][number]['kind'], number> = {
    sheep: m.sheepFoodMul * (m.mayanProductivity.sheep ?? 1) * dep,
    boar: m.huntFoodMul * (m.mayanProductivity.hunt ?? 1) * dep,
    deer: m.huntFoodMul * (m.mayanProductivity.hunt ?? 1) * dep,
    berries: (m.mayanProductivity.berries ?? 1) * (dep + m.foragerFood),
  };
  const civAdjustedNetFood = sumTileRanges(baseSummary.inside.naturalFoodItems.map((i) => scaleTileRange(i.estimatedGatherableFood, mul[i.kind])));
  return { ...baseSummary, civ, inside: { ...baseSummary.inside, civAdjustedNetFood } };
}

export function projectMapToNaturalFoodConfig(
  model: MapPhysicalModel, options?: { deerCount?: number; decay?: Partial<NaturalFoodDecayRates>; herd?: MapHerdPresetId },
): NaturalFoodConfig {
  const nf = model.zones.inside.naturalFood, preset = resolveMapHerdPreset(model, options?.herd);
  const rawDeer = options?.deerCount ?? 0;
  return {
    sheep: preset ? preset.count.typical : nf.sheep.count.typical, boar: nf.boar.count.typical, berries: nf.berries.count.typical,
    deerCount: Number.isFinite(rawDeer) && rawDeer >= 0 ? Math.floor(rawDeer) : 0,
    animalFood: {
      sheep: resolveNaturalFoodUnitAmount(preset ? preset.amountRef : nf.sheep.amountRef),
      boar: resolveNaturalFoodUnitAmount(nf.boar.amountRef), deer: resolveNaturalFoodUnitAmount(nf.deer.amountRef),
    },
    forageBushFood: resolveNaturalFoodUnitAmount(nf.berries.amountRef), decay: mergeDecayRates(options?.decay),
  };
}

export function projectMapToBuildConstraints(
  model: MapPhysicalModel, civ: string, ctx: { core: Pick<Core, 'buildingById'>; trees: Trees },
  options?: { deerCount?: number; decay?: Partial<NaturalFoodDecayRates>; herd?: MapHerdPresetId },
): MapBuildConstraints {
  const capOf = (s: ZoneMineralSummary) => ({ nominalAmount: s.nominalAmount, tileCount: s.totalTiles, perTileAmount: s.perTileAmount, provenance: s.perTileProvenance, boundaryNote: s.boundaryNote });
  const d = model.distances;
  return {
    mapId: model.mapId, hasWater: model.topology.hasWater, enclosedKind: model.topology.enclosedKind,
    freeEarlyEnclosure: model.startingAssets.freeEarlyEnclosure, backForestCuttable: model.topology.backForestCuttable,
    barriers: resolveMapBarrierPermissions(model, civ, ctx), naturalFood: projectMapToNaturalFoodConfig(model, options),
    insideGoldCap: capOf(summarizeMineralSpecPure(model.zones.inside.gold)), insideStoneCap: capOf(summarizeMineralSpecPure(model.zones.inside.stone)),
    siteDistanceTiles: { wood: d.siteWoodFromTcTiles, berries: d.siteBerriesFromTcTiles, gold: d.siteGoldFromTcTiles, stone: d.siteStoneFromTcTiles, boar: d.siteBoarFromTcTiles },
  };
}

export function knownDistanceFromTiles(tiles: number | TileRange, provenance?: Partial<Provenance>): KnownDistanceMetric {
  const range: TileRange = typeof tiles === 'number' ? { min: tiles, typical: tiles, max: tiles } : { min: tiles.min, typical: tiles.typical, max: tiles.max };
  const kind = provenance?.kind && provenance.kind !== 'unknown' ? provenance.kind : 'modeled_estimate';
  return {
    status: 'known', range, unit: 'tiles',
    provenance: {
      kind, version: provenance?.version ?? 'DE Update 188329', sourceRef: provenance?.sourceRef ?? 'caller_override',
      unit: provenance?.unit ?? 'tiles', conditions: provenance?.conditions ?? '调用方指定路径距离',
      summary: provenance?.summary ?? '由调用方传入的确定格数或区间距离。',
      ...(provenance?.assumptions ? { assumptions: provenance.assumptions } : kind === 'modeled_estimate' ? { assumptions: ['采用调用方给定的距离格数，不额外做寻路折算。'] } : {}),
    },
  };
}
