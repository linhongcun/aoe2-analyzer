/**
 * 1v1 地图物理建模纯领域模型与下游投影契约（Issue 1866）。
 * 对外冻结入口之一：统一转出 mapModelTypes 全部类型，并提供 56 文明壁垒、斥候/护送、
 * 三分区资源账本（含 rowApplication 5 国黑暗食物修正）及开局规划约束投影。
 */
import { civByEn, type Core } from '../data';
import { ECO } from '../data/eco';
import { availableUnitAge, hasLitTreeNode, treeNodeEarliestAge } from './availabilityAge';
import type { EcoData, Res } from './buildSim';
import { hasUniqueMayanTree } from './buildSimCivRules';
import { simScope, techAtomicOk } from './buildSimCoverage';
import { applyEffects, baseMods, RES_START, type Mods } from './buildSimEffects';
import { civMechanism, mechanismRowAllowed, mechanismTeamRowAllowed, rowApplication } from './buildSimMechanisms';
import { FORAGE_BUSH_FOOD } from './customBuildPlanner/steadyState';
import type { NaturalFoodConfig } from './customBuildPlanner/types';
import { DEFAULT_MAP_HERD_PRESET_ID, resolveLivestockUnitFood, resolveMapHerdPreset } from './mapHerdPresets';
import type {
  BuildingFootprint,
  KnownDistanceMetric,
  MapBarrierPermissions,
  MapBuildConstraints,
  MapHerdPresetId,
  MapHerdPresetSummary,
  MapPhysicalModel,
  MapStartingAssetSummary,
  MapZoneMineralSpec,
  MapZoneResourceSummary,
  NaturalFoodAmountRef,
  NaturalFoodDecayRates,
  Provenance,
  ResolvedRelicEscortUnit,
  TileRange,
  ZoneFoodItemSummary,
  ZoneMineralSummary,
} from './mapModelTypes';
import type { Trees } from './types';

export * from './mapModelTypes';
export * from './mapHerdPresets';

export const STARTING_SCOUT_PRIORITY_IDS: readonly [2550, 1755, 751, 448] = [2550, 1755, 751, 448];

export const DEFAULT_NATURAL_FOOD_DECAY: Readonly<NaturalFoodDecayRates> = {
  sheep: 0.1,
  boar: 0.12,
  berries: 0,
  deer: 0.12,
};

const RELIC_ESCORT_CASTLE_IDS = [546, 753, 2552, 448] as const;
const RELIC_ESCORT_EARLY_IDS = [1755, 751, 2550, 448] as const;
const BASE_START_RESOURCES = { food: 200, wood: 200, gold: 100, stone: 200 } as const;

function buildDecayProvenance(herd: MapHerdPresetId): Provenance {
  const herdWord = herd === 'cow' ? '牛' : '羊';
  return {
    kind: 'modeled_estimate',
    version: 'DE Update 188329',
    sourceRef: 'customBuildPlanner:DEFAULT_NATURAL_FOOD_DECAY',
    unit: 'ratio',
    conditions: `常规自然食物采集腐败参考比例（${herdWord} 10%、野猪 12%、浆果 0%、鹿 12%）`,
    summary: '采用与自定义开局规划器一致的默认腐败率估算可采净食物，实际损耗随微操变化。',
    assumptions: [`${herdWord}按 10% 腐败、野猪按 12% 腐败、鹿按 12% 腐败、浆果 0% 腐败估算。`],
  };
}

function clampDecay(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function mergeDecayRates(decay?: Partial<NaturalFoodDecayRates>): NaturalFoodDecayRates {
  return {
    sheep: clampDecay(decay?.sheep, DEFAULT_NATURAL_FOOD_DECAY.sheep),
    boar: clampDecay(decay?.boar, DEFAULT_NATURAL_FOOD_DECAY.boar),
    berries: clampDecay(decay?.berries, DEFAULT_NATURAL_FOOD_DECAY.berries),
    deer: clampDecay(decay?.deer, DEFAULT_NATURAL_FOOD_DECAY.deer),
  };
}

interface DarkAgeCivEcoState {
  mods: Mods;
  startingVillagers: number | undefined;
}

/**
 * 与 buildSim.ts:393-454 100% 同源的黑暗时代文明经济效果推导：
 * 经 simScope + mechanismRowAllowed + mechanismTeamRowAllowed + techAtomicOk 过滤，
 * 并显式传入 rowApplication(civ, r, scope, 'timeline', () => true)。
 */
function computeDarkAgeCivEco(civ: string): DarkAgeCivEcoState {
  const eco = ECO as unknown as EcoData;
  const m = baseMods();
  const scope = simScope(eco, [], civ);
  const mechanism = civMechanism(civ);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  const rows = (eco.civEco[civ] ?? []).filter(
    (r) =>
      r.source !== 'team' && mechanismRowAllowed(r, scope, uniqueMayanTree) && mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) && techAtomicOk(r, scope),
  );
  for (const r of rows) {
    if (r.age === 1 && !mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
      applyEffects(
        m,
        r.effects.filter((e) => e.kind !== 'freeTech'),
        rowApplication(civ, r, scope, 'timeline', () => true),
      );
    }
  }
  const startRes = new Set<Res>(
    rows.flatMap((r) => r.effects.filter((e) => e.kind === 'res' && e.res !== undefined && RES_START[e.res]).map((e) => RES_START[e.res!]!)),
  );
  for (const res of ['food', 'wood', 'gold', 'stone'] as const) {
    if (!startRes.has(res)) m.start[res] += m.grant[res];
  }
  return { mods: m, startingVillagers: mechanism.startingVillagers?.(scope) };
}

function readAnimalFood(key: 'sheep' | 'boar' | 'deer'): number {
  const amount = ECO.animals?.[key]?.food;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    throw new Error(`固定经济数据缺少动物食物量：eco.animals.${key}.food`);
  }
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
  if (overrideScoutId !== undefined) {
    return core.unitById[overrideScoutId] ? overrideScoutId : null;
  }
  if (civ === 'Generic' || civ === '') return core.unitById[448] ? 448 : null;
  if (!civByEn(civ)) return null;
  for (const id of STARTING_SCOUT_PRIORITY_IDS) {
    if (core.unitById[id]?.civs.includes(civ)) return id;
  }
  return null;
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
  const candidates = age >= 3 ? RELIC_ESCORT_CASTLE_IDS : RELIC_ESCORT_EARLY_IDS;
  for (const uid of candidates) {
    const unit = core.unitById[uid];
    if (!unit || !unit.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', uid)) continue;
    const earliest = treeNodeEarliestAge(trees, civ, 'u', uid);
    if (availableUnitAge(civ, uid, unit.age, earliest) > age) continue;
    if (age >= 3) {
      return uid === 546
        ? { unitId: uid, isFallback: false, note: null }
        : { unitId: uid, isFallback: true, note: `${civInfo.zh}无轻骑兵，按科技树回退为${unit.zh}护送。` };
    }
    return {
      unitId: uid,
      isFallback: true,
      note: age === 2 ? `封建时代轻骑兵尚未解锁，按${unit.zh}探路护送。` : `黑暗时代按可训练的${unit.zh}探路护送。`,
    };
  }
  return { unitId: null, isFallback: false, note: '当前时代暂无可训练的圣物护送单位。' };
}

export function resolveMapBarrierPermissions(
  model: MapPhysicalModel,
  civ: string,
  ctx: { core: Pick<Core, 'buildingById'>; trees: Trees },
): MapBarrierPermissions {
  void ctx.trees;
  const wallId = model.startingAssets.presetWallBuildingId;
  const gateId = model.startingAssets.presetGateBuildingId;
  // 117 石墙与 487 城门不在 trees.json 顶层建筑块中，沿用 construction.ts / validateGoal.ts 同一口径核对 building.civs
  const isGeneric = civ === 'Generic' || civ === '';
  const canBuildAdditionalWall = wallId !== null && Boolean(isGeneric ? ctx.core.buildingById[wallId] : ctx.core.buildingById[wallId]?.civs.includes(civ));
  const canBuildAdditionalGate = gateId !== null && Boolean(isGeneric ? ctx.core.buildingById[gateId] : ctx.core.buildingById[gateId]?.civs.includes(civ));
  const hasPresetGap =
    (model.startingAssets.initialPresetWall && !canBuildAdditionalWall) || (model.startingAssets.initialPresetGate && !canBuildAdditionalGate);
  return {
    civ,
    initialPresetWall: model.startingAssets.initialPresetWall,
    initialPresetGate: model.startingAssets.initialPresetGate,
    presetWallBuildingId: wallId,
    presetGateBuildingId: gateId,
    canBuildAdditionalWall,
    canBuildAdditionalGate,
    canWallRelicsWithStone: canBuildAdditionalWall,
    presetVsBuildCaveat: hasPresetGap ? '该文明开局自带地图预置石墙与城门，但科技树不可补建额外石墙或石门；破口后无法补石墙，亦不可用石墙围圣物。' : null,
  };
}

export function resolveMapStartingAssets(
  model: MapPhysicalModel,
  civ: string,
  ctx: { core: Pick<Core, 'unitById' | 'buildingById'>; trees: Trees },
  overrideScoutId?: number,
): MapStartingAssetSummary {
  const validCiv = civByEn(civ) !== undefined;
  const darkEco = validCiv ? computeDarkAgeCivEco(civ) : null;
  const start = darkEco?.mods.start ?? BASE_START_RESOURCES;
  return {
    civ,
    townCenterBuildingId: model.startingAssets.townCenterBuildingId,
    townCenterCount: model.startingAssets.townCenterCount,
    villagerUnitId: model.startingAssets.villagerUnitId,
    startingVillagers: darkEco?.startingVillagers ?? model.startingAssets.baseVillagerCount,
    startingScoutUnitId: model.startingAssets.scoutCount > 0 ? resolveStartingScoutUnitId(civ, ctx.core, overrideScoutId) : null,
    scoutCount: model.startingAssets.scoutCount,
    startingResourceDeltas: {
      food: start.food - BASE_START_RESOURCES.food,
      wood: start.wood - BASE_START_RESOURCES.wood,
      gold: start.gold - BASE_START_RESOURCES.gold,
      stone: start.stone - BASE_START_RESOURCES.stone,
    },
    noHousesRequired: (darkEco?.mods.popBonus ?? 0) >= 200,
    barriers: resolveMapBarrierPermissions(model, civ, ctx),
  };
}

export function getBuildingFootprint(model: MapPhysicalModel, buildingId: number): BuildingFootprint | null {
  const key = String(buildingId);
  return Object.hasOwn(model.buildingFootprints, key) ? model.buildingFootprints[key]! : null;
}

function summarizeMineralSpec(spec: MapZoneMineralSpec): ZoneMineralSummary {
  const clusters = spec.clusters.map((cluster) => ({
    ...cluster,
    nominalAmount: cluster.tiles * spec.perTileAmount,
  }));
  const totalTiles = clusters.reduce((sum, cluster) => sum + cluster.tiles, 0);
  return {
    gaiaEntityId: spec.gaiaEntityId,
    perTileAmount: spec.perTileAmount,
    totalTiles,
    nominalAmount: totalTiles * spec.perTileAmount,
    clusters,
    boundaryNote: spec.boundaryNote,
    perTileProvenance: spec.perTileProvenance,
    ...(spec.spilloverRatio ? { spilloverRatio: spec.spilloverRatio } : {}),
  };
}

function sumTileRanges(ranges: readonly TileRange[]): TileRange {
  return ranges.reduce(
    (acc, range) => ({
      min: acc.min + range.min,
      typical: acc.typical + range.typical,
      max: acc.max + range.max,
    }),
    { min: 0, typical: 0, max: 0 },
  );
}

export function summarizeZoneResources(
  model: MapPhysicalModel,
  options?: { civ?: string; decay?: Partial<NaturalFoodDecayRates>; herd?: MapHerdPresetId },
): MapZoneResourceSummary {
  const decayRates = mergeDecayRates(options?.decay);
  const nf = model.zones.inside.naturalFood;
  const preset = resolveMapHerdPreset(model, options?.herd);
  const activeHerd: MapHerdPresetId = preset?.id ?? DEFAULT_MAP_HERD_PRESET_ID;
  const kinds = ['sheep', 'boar', 'berries', 'deer'] as const;
  const naturalFoodItems: ZoneFoodItemSummary[] = kinds.map((kind) => {
    const baseEntry = nf[kind];
    const entityId = kind === 'sheep' && preset ? preset.gaiaUnitId : baseEntry.entityId;
    const count = kind === 'sheep' && preset ? preset.count : baseEntry.count;
    const amountRef = kind === 'sheep' && preset ? preset.amountRef : baseEntry.amountRef;
    const provenance = kind === 'sheep' && preset ? preset.provenance : baseEntry.provenance;
    const unitFood = resolveNaturalFoodUnitAmount(amountRef);
    const decayRate = decayRates[kind];
    const grossFood: TileRange = {
      min: count.min * unitFood,
      typical: count.typical * unitFood,
      max: count.max * unitFood,
    };
    const keep = 1 - decayRate;
    const estimatedGatherableFood: TileRange = {
      min: grossFood.min * keep,
      typical: grossFood.typical * keep,
      max: grossFood.max * keep,
    };
    return {
      kind,
      entityId,
      count,
      unitFood,
      decayRate,
      grossFood,
      estimatedGatherableFood,
      themeSubstitutable: baseEntry.themeSubstitutable,
      provenance,
    };
  });
  const livestockItem = naturalFoodItems[0]!;
  const herdPreset: MapHerdPresetSummary | null = preset
    ? {
        id: preset.id,
        shortLabelZh: preset.shortLabelZh,
        unitZh: preset.unitZh,
        count: preset.count.typical,
        unitFood: livestockItem.unitFood,
        grossFood: livestockItem.grossFood.typical,
        netFoodTypical: livestockItem.estimatedGatherableFood.typical,
      }
    : null;
  const grossFood = sumTileRanges(naturalFoodItems.map((item) => item.grossFood));
  const estimatedGatherableFood = sumTileRanges(naturalFoodItems.map((item) => item.estimatedGatherableFood));
  const civ = options?.civ && civByEn(options.civ) ? options.civ : null;
  let civAdjustedNetFood: TileRange | null = null;
  if (civ) {
    const { mods: m } = computeDarkAgeCivEco(civ);
    const dep = 1 + (m.depositBonus.food ?? 0);
    const multipliers: Record<ZoneFoodItemSummary['kind'], number> = {
      sheep: m.sheepFoodMul * (m.mayanProductivity.sheep ?? 1) * dep,
      boar: m.huntFoodMul * (m.mayanProductivity.hunt ?? 1) * dep,
      deer: m.huntFoodMul * (m.mayanProductivity.hunt ?? 1) * dep,
      berries: (m.mayanProductivity.berries ?? 1) * (dep + m.foragerFood),
    };
    civAdjustedNetFood = sumTileRanges(
      naturalFoodItems.map((item) => {
        const mul = multipliers[item.kind];
        return {
          min: item.estimatedGatherableFood.min * mul,
          typical: item.estimatedGatherableFood.typical * mul,
          max: item.estimatedGatherableFood.max * mul,
        };
      }),
    );
  }
  return {
    mapId: model.mapId,
    civ,
    herd: activeHerd,
    herdPreset,
    decayRates,
    decayProvenance: buildDecayProvenance(activeHerd),
    inside: {
      naturalFoodItems,
      grossFood,
      estimatedGatherableFood,
      civAdjustedNetFood,
      gold: summarizeMineralSpec(model.zones.inside.gold),
      stone: summarizeMineralSpec(model.zones.inside.stone),
      wood: model.zones.inside.wood,
    },
    outsideNear: {
      gold: summarizeMineralSpec(model.zones.outsideNear.gold),
      stone: summarizeMineralSpec(model.zones.outsideNear.stone),
      hasOuterForest: model.zones.outsideNear.hasOuterForest,
    },
    center: model.zones.center,
  };
}

export function projectMapToNaturalFoodConfig(
  model: MapPhysicalModel,
  options?: { deerCount?: number; decay?: Partial<NaturalFoodDecayRates>; herd?: MapHerdPresetId },
): NaturalFoodConfig {
  const nf = model.zones.inside.naturalFood;
  const preset = resolveMapHerdPreset(model, options?.herd);
  const decay = mergeDecayRates(options?.decay);
  const rawDeer = options?.deerCount ?? 0;
  const deerCount = Number.isFinite(rawDeer) && rawDeer >= 0 ? Math.floor(rawDeer) : 0;
  return {
    sheep: preset ? preset.count.typical : nf.sheep.count.typical,
    boar: nf.boar.count.typical,
    berries: nf.berries.count.typical,
    deerCount,
    animalFood: {
      sheep: resolveNaturalFoodUnitAmount(preset ? preset.amountRef : nf.sheep.amountRef),
      boar: resolveNaturalFoodUnitAmount(nf.boar.amountRef),
      deer: resolveNaturalFoodUnitAmount(nf.deer.amountRef),
    },
    forageBushFood: resolveNaturalFoodUnitAmount(nf.berries.amountRef),
    decay,
  };
}

export function projectMapToBuildConstraints(
  model: MapPhysicalModel,
  civ: string,
  ctx: { core: Pick<Core, 'buildingById'>; trees: Trees },
  options?: { deerCount?: number; decay?: Partial<NaturalFoodDecayRates>; herd?: MapHerdPresetId },
): MapBuildConstraints {
  const insideGold = summarizeMineralSpec(model.zones.inside.gold);
  const insideStone = summarizeMineralSpec(model.zones.inside.stone);
  const d = model.distances;
  return {
    mapId: model.mapId,
    hasWater: model.topology.hasWater,
    enclosedKind: model.topology.enclosedKind,
    freeEarlyEnclosure: model.startingAssets.freeEarlyEnclosure,
    backForestCuttable: model.topology.backForestCuttable,
    barriers: resolveMapBarrierPermissions(model, civ, ctx),
    naturalFood: projectMapToNaturalFoodConfig(model, options),
    insideGoldCap: {
      nominalAmount: insideGold.nominalAmount,
      tileCount: insideGold.totalTiles,
      perTileAmount: insideGold.perTileAmount,
      provenance: insideGold.perTileProvenance,
      boundaryNote: insideGold.boundaryNote,
    },
    insideStoneCap: {
      nominalAmount: insideStone.nominalAmount,
      tileCount: insideStone.totalTiles,
      perTileAmount: insideStone.perTileAmount,
      provenance: insideStone.perTileProvenance,
      boundaryNote: insideStone.boundaryNote,
    },
    siteDistanceTiles: {
      wood: d.siteWoodFromTcTiles,
      berries: d.siteBerriesFromTcTiles,
      gold: d.siteGoldFromTcTiles,
      stone: d.siteStoneFromTcTiles,
      boar: d.siteBoarFromTcTiles,
    },
  };
}

export function knownDistanceFromTiles(tiles: number | TileRange, provenance?: Partial<Provenance>): KnownDistanceMetric {
  const range: TileRange = typeof tiles === 'number' ? { min: tiles, typical: tiles, max: tiles } : { min: tiles.min, typical: tiles.typical, max: tiles.max };
  const kind = provenance?.kind && provenance.kind !== 'unknown' ? provenance.kind : 'modeled_estimate';
  const base: Provenance = {
    kind,
    version: provenance?.version ?? 'DE Update 188329',
    sourceRef: provenance?.sourceRef ?? 'caller_override',
    unit: provenance?.unit ?? 'tiles',
    conditions: provenance?.conditions ?? '调用方指定路径距离',
    summary: provenance?.summary ?? '由调用方传入的确定格数或区间距离。',
    ...(provenance?.assumptions
      ? { assumptions: provenance.assumptions }
      : kind === 'modeled_estimate'
        ? { assumptions: ['采用调用方给定的距离格数，不额外做寻路折算。'] }
        : {}),
  };
  return {
    status: 'known',
    range,
    unit: 'tiles',
    provenance: base,
  };
}
