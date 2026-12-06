/** Issue 224/1526: garrison static index, building production scope, rule snapshot, and candidate eligibility. */
import { freeGarrisonTechs, implicitShapeTechs } from '../garrisonTechs';
import type { Building, Tech } from '../types';
import { civStatus } from '../simulator';
import { productionTechAge } from '../production';
import { disabledTechSet, isCivTechEnabled, trainingUnitAge } from '../availabilityAge';
import { AGE_TECH_IDS, CUMAN_MERCENARY_KIPCHAK_ID, ELITE_KIPCHAK_ID, FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../gameIds';
import { requiredTrainingUnlockTech, TRAINING_UNLOCK_TECH_ID_SET } from '../trainingUnlocks';
import type { GeneralGarrisonConfig } from '../garrisonUrl';
import { hasMergedCatalogProduction, SECONDARY_GARRISON_PRIMARY, suppressedHerdableIds } from './variants';
import {
  cachedEmptyRowsFreeTechs,
  cloneGarrisonUnit,
  computeStage0,
  getStage0CacheMap,
  getUnitAvailableMap,
  type Stage0Snapshot,
} from './stage0';
import {
  acceptsTask,
  categoryNames,
  garrisonUnitMask,
  GENERAL_GARRISON_DATA,
  technologyData,
  unique,
  type BuildingProductionScope,
  type GarrisonCandidate,
  type GeneralGarrisonContext,
  type GeneralGarrisonData,
  type GeneralGarrisonRule,
  type GeneralGarrisonUnit,
  type Snapshot,
  type StaticGarrisonIndex,
} from './types';

export function unitAge(ctx: GeneralGarrisonContext, id: number, civ: string, data: GeneralGarrisonData) {
  const u = ctx.core.unitById[id];
  if (id === FEMALE_VILLAGER_ID) return 1;
  return trainingUnitAge(civ, id, u?.age ?? ctx.core.buildingById[id]?.age ?? data.units[id]?.catalog?.age ?? 1, data.herdableIds.includes(id) ? 1 : 0);
}

function existingUnitAge(ctx: GeneralGarrisonContext, id: number, civ: string, data: GeneralGarrisonData) {
  // Civ.resources[263] names an existing starting unit, independently of its production unlock.
  // Keep the normal training age separate (see issue224-engine.md).
  return data.civs[civ]?.startingScoutId === id ? 1 : unitAge(ctx, id, civ, data);
}

export function unitAvailable(
  ctx: GeneralGarrisonContext,
  id: number,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
  status: Record<string, number> = civStatus(ctx.trees, config.civ),
): boolean {
  const cache = getUnitAvailableMap(ctx, config, data);
  if (cache) {
    const hit = cache.get(id);
    if (hit !== undefined) return hit;
  }
  const u = ctx.core.unitById[id] ?? (id === FEMALE_VILLAGER_ID ? ctx.core.unitById[VILLAGER_UNIT_ID] : undefined) ?? ctx.core.buildingById[id];
  let ok: boolean;
  if (u && !u.civs.includes(config.civ)) ok = false;
  else if (!u && !data.herdableIds.includes(id) && !(data.specialOccupantIds ?? []).includes(id) && !(data.relicIds ?? []).includes(id)) ok = false;
  else if (!u && data.units[id]?.catalog?.civs.length && !data.units[id]!.catalog!.civs.includes(config.civ)) ok = false;
  else if (existingUnitAge(ctx, id, config.civ, data) > config.age) ok = false;
  else ok = status['u' + (id === FEMALE_VILLAGER_ID ? VILLAGER_UNIT_ID : id)] !== 0;
  cache?.set(id, ok);
  return ok;
}

const EMPTY_AVAIL_DISABLED_KEY: object = {};
const availableTechsCache = new WeakMap<
  GeneralGarrisonContext['core'],
  WeakMap<GeneralGarrisonContext['trees'], WeakMap<GeneralGarrisonData['techs'], WeakMap<object, Map<string, Tech[]>>>>
>();

export function availableTechs(
  ctx: GeneralGarrisonContext,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
  status: Record<string, number> = civStatus(ctx.trees, config.civ),
): Tech[] {
  const disabledArr = data.civs[config.civ]?.disabled;
  let byKey: Map<string, Tech[]> | undefined;
  const cacheKey = `${config.civ}:${config.age}`;
  if (Object.isFrozen(ctx.core) && Object.isFrozen(data.techs) && (!disabledArr || Object.isFrozen(disabledArr))) {
    let byTrees = availableTechsCache.get(ctx.core);
    if (!byTrees) {
      byTrees = new WeakMap();
      availableTechsCache.set(ctx.core, byTrees);
    }
    let byTechs = byTrees.get(ctx.trees);
    if (!byTechs) {
      byTechs = new WeakMap();
      byTrees.set(ctx.trees, byTechs);
    }
    let byDis = byTechs.get(data.techs);
    if (!byDis) {
      byDis = new WeakMap();
      byTechs.set(data.techs, byDis);
    }
    const dk: object = disabledArr ?? EMPTY_AVAIL_DISABLED_KEY;
    byKey = byDis.get(dk);
    if (!byKey) {
      byKey = new Map();
      byDis.set(dk, byKey);
    }
    const cached = byKey.get(cacheKey);
    if (cached) return [...cached];
  }
  const disabled = disabledTechSet(data.civs, config.civ);
  const result = ctx.core.techs.filter(
    (t) => isCivTechEnabled(t, config.civ, status, disabled) && productionTechAge(t, config.civ) <= config.age && !!data.techs[t.id],
  );
  byKey?.set(cacheKey, result);
  return [...result];
}

function buildStaticIndex(data: GeneralGarrisonData): StaticGarrisonIndex {
  const upgradeData = technologyData(data);
  const relicIds = data.relicIds ?? [];
  const eligibleIds = unique([...data.rosterIds, ...data.herdableIds, ...(data.specialOccupantIds ?? []).filter((id) => id !== 286), ...relicIds]);
  const eligiblePool = new Set<number>(eligibleIds);
  const shapeUpgrades = new Set(Object.values(upgradeData.unitUpgradeTechs ?? {}).flat());
  // Keep only conditional rules that have effects/trainingLocations or transitively feed a rule that does.
  const allRules: GeneralGarrisonRule[] = [...data.conditional];
  for (const c of Object.values(data.civs)) allRules.push(...c.automatic);
  const usefulIds = new Set<number>();
  const queue: number[] = [];
  const byId = new Map<number, GeneralGarrisonRule[]>();
  for (const r of allRules) {
    if (r.effects.length > 0 || (r.trainingLocations?.length ?? 0) > 0 || TRAINING_UNLOCK_TECH_ID_SET.has(r.id) || !!data.techs[r.id]) {
      if (!usefulIds.has(r.id)) {
        usefulIds.add(r.id);
        queue.push(r.id);
      }
    }
    let list = byId.get(r.id);
    if (!list) {
      list = [];
      byId.set(r.id, list);
    }
    list.push(r);
  }
  for (let i = 0; i < queue.length; i++) {
    const rid = queue[i]!;
    for (const r of byId.get(rid) ?? []) {
      for (const req of r.requires) {
        if (!usefulIds.has(req) && byId.has(req)) {
          usefulIds.add(req);
          queue.push(req);
        }
      }
    }
  }
  const usefulConditional = data.conditional.filter((r) => usefulIds.has(r.id));
  const conditionalByReq = new Map<number, number[]>();
  const conditionalZeroReq: number[] = [];
  for (let i = 0; i < data.conditional.length; i++) {
    const r = data.conditional[i]!;
    if (!usefulIds.has(r.id)) continue;
    if (r.count <= 0) {
      conditionalZeroReq.push(i);
    } else {
      for (const req of r.requires) {
        let list = conditionalByReq.get(req);
        if (!list) {
          list = [];
          conditionalByReq.set(req, list);
        }
        list.push(i);
      }
    }
  }
  let maxUnitId = -1;
  let denseOk = true;
  for (const key of Object.keys(data.units)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 0 || id > 65536 || String(id) !== key) {
      denseOk = false;
      break;
    }
    if (id > maxUnitId) maxUnitId = id;
  }
  let baseUnits: (GeneralGarrisonUnit | undefined)[] | null = null;
  if (denseOk && maxUnitId >= 0) {
    baseUnits = new Array<GeneralGarrisonUnit | undefined>(maxUnitId + 1).fill(undefined);
    for (const [key, unit] of Object.entries(data.units)) baseUnits[Number(key)] = unit;
  }
  return { eligibleIds, eligiblePool, shapeUpgrades, usefulConditional, conditionalByReq, conditionalZeroReq, baseUnits, scopeByBuilding: new Map() };
}

const EMPTY_UPGRADES: object = {};
const staticIndexCache = new WeakMap<
  GeneralGarrisonData['units'],
  WeakMap<GeneralGarrisonData['conditional'], WeakMap<GeneralGarrisonData['buildings'], WeakMap<object, StaticGarrisonIndex>>>
>();
export const getStaticIndex = (data: GeneralGarrisonData): StaticGarrisonIndex => {
  if (!Object.isFrozen(data.units) || !Object.isFrozen(data.conditional) || !Object.isFrozen(data.buildings)) {
    return buildStaticIndex(data);
  }
  let byCond = staticIndexCache.get(data.units);
  if (!byCond) {
    byCond = new WeakMap();
    staticIndexCache.set(data.units, byCond);
  }
  let byBld = byCond.get(data.conditional);
  if (!byBld) {
    byBld = new WeakMap();
    byCond.set(data.conditional, byBld);
  }
  let byUpg = byBld.get(data.buildings);
  if (!byUpg) {
    byUpg = new WeakMap();
    byBld.set(data.buildings, byUpg);
  }
  const upgKey: object = data.unitUpgradeTechs ?? EMPTY_UPGRADES;
  let cached = byUpg.get(upgKey);
  if (!cached) {
    cached = buildStaticIndex(data);
    byUpg.set(upgKey, cached);
  }
  return cached;
};

/**
 * Buildings with their own catalog `produces` list (e.g. Archery Range 87, Fortified Church 1806)
 * only accept catalog entries from their own aliases, plus predecessor IDs that actually host those
 * catalog units' `trainLocations` (e.g. 104 for 1806, without leaking Barracks 12 into Archery Range 87).
 * Replacement buildings with empty `produces` (e.g. Harbor 1189) inherit from `predecessors`.
 */
export function buildingProductionScope(b: Building, data: GeneralGarrisonData, index?: StaticGarrisonIndex): BuildingProductionScope {
  const cached = index?.scopeByBuilding.get(b.id);
  if (cached) return cached;
  const info = data.buildings[b.id];
  const aliases = info?.aliases ?? [b.id];
  const predecessors = info?.predecessors ?? aliases;
  let scope: BuildingProductionScope;
  if (!info || info.produces.length === 0) {
    scope = { aliases, predecessors, catalogSources: predecessors, trainSources: predecessors };
  } else {
    const ownTrainLocs = new Set<number>();
    for (const uid of info.produces) {
      for (const loc of data.units[uid]?.trainLocations ?? []) ownTrainLocs.add(loc.unitId);
    }
    const trainSources = unique([...aliases, ...predecessors.filter((id) => ownTrainLocs.has(id))]);
    scope = { aliases, predecessors, catalogSources: aliases, trainSources };
  }
  if (index) index.scopeByBuilding.set(b.id, scope);
  return scope;
}

export function snapshot(
  ctx: GeneralGarrisonContext,
  b: Building,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
  status: Record<string, number> = civStatus(ctx.trees, config.civ),
  index: StaticGarrisonIndex = getStaticIndex(data),
  unitFilter?: ReadonlySet<number>,
): Snapshot {
  const civ = data.civs[config.civ];
  const techData = technologyData(data);
  const freeList =
    config.rows.length === 0 && config.techs.length === 0
      ? cachedEmptyRowsFreeTechs(ctx, b, config, techData, status, index.shapeUpgrades)
      : freeGarrisonTechs(ctx, b, config, techData, status, index.shapeUpgrades);
  const selected = config.techs.length === 0 ? freeList.slice() : freeList.length === 0 ? unique(config.techs) : unique([...config.techs, ...freeList]);
  const disabled = disabledTechSet(data.civs, config.civ);
  const implied = implicitShapeTechs(ctx, b, config, techData, index.shapeUpgrades);
  const automatic = civ?.automatic ?? [];

  let units: Record<string, GeneralGarrisonUnit>;
  let baseUnitsRef: Record<string, GeneralGarrisonUnit | undefined> = data.units;
  let unitsSharedWithS0 = false;
  let productionLocations: Record<number, number[]>;
  let known: Set<number>;
  let knownBeforeStage0: Set<number>;
  let knownAfterStage0: Set<number>;
  let applied: Set<number>;
  let appliedRules: GeneralGarrisonRule[];
  let clonedTrain: Set<number> | null = null;

  const writableUnit = (unitId: number): GeneralGarrisonUnit | undefined => {
    const cur = units[unitId];
    if (!cur) return undefined;
    if (unitsSharedWithS0) {
      units = (units as unknown as (GeneralGarrisonUnit | undefined)[]).slice() as unknown as Record<string, GeneralGarrisonUnit>;
      unitsSharedWithS0 = false;
    }
    if (cur === baseUnitsRef[unitId]) {
      const copy = cloneGarrisonUnit(cur);
      units[unitId] = copy;
      return copy;
    }
    return cur;
  };
  const writableTrain = (unitId: number): GeneralGarrisonUnit | undefined => {
    const unit = writableUnit(unitId);
    if (!unit) return undefined;
    if (!clonedTrain) clonedTrain = new Set<number>();
    if (!clonedTrain.has(unitId)) {
      unit.trainLocations = unit.trainLocations.map((x) => ({ ...x }));
      clonedTrain.add(unitId);
    }
    return unit;
  };
  const apply = (rule: GeneralGarrisonRule) => {
    for (const e of rule.effects) {
      if (unitFilter && !unitFilter.has(e.unit) && units[e.unit]?.type !== 60 && e.unit !== units[b.id]?.secondaryProjectile) continue;
      const u = writableUnit(e.unit);
      if (u) u[e.stat] = e.op === 'set' ? e.value : e.op === 'mul' ? u[e.stat] * e.value : u[e.stat] + e.value;
    }
    for (const e of rule.trainingLocations ?? []) {
      if (unitFilter && !unitFilter.has(e.unit)) continue;
      const unit = writableTrain(e.unit);
      if (!unit) continue;
      const previous = unit.trainLocations[e.slot];
      if (previous) previous.unitId = e.location;
      else unit.trainLocations[e.slot] = { unitId: e.location, time: unit.trainLocations[0]?.time ?? 0 };
      (productionLocations[e.unit] ??= []).push(e.location);
    }
  };
  const ready = (rule: GeneralGarrisonRule) => {
    if (rule.count <= 0) return true;
    let hits = 0;
    for (const id of rule.requires) if (known.has(id) && ++hits >= rule.count) return true;
    return false;
  };

  let s0Hit: Stage0Snapshot | null = null;
  const s0Map = index.baseUnits ? getStage0CacheMap(data, civ) : null;
  if (s0Map) {
    const key = implied.length ? `${b.id}:${config.civ}:${config.age}:${implied.join(',')}` : `${b.id}:${config.civ}:${config.age}`;
    let s0 = s0Map.get(key);
    if (!s0) {
      s0 = computeStage0(b.id, config.civ, config.age, implied, data, index, disabled);
      s0Map.set(key, s0);
    }
    s0Hit = s0;
    units = s0.units as unknown as Record<string, GeneralGarrisonUnit>;
    baseUnitsRef = s0.units as unknown as Record<string, GeneralGarrisonUnit | undefined>;
    unitsSharedWithS0 = true;
    knownBeforeStage0 = s0.knownBeforeStage0;
    knownAfterStage0 = s0.knownAfterStage0;
    known = new Set(s0.knownAfterStage0);
    applied = new Set(s0.applied);
    appliedRules = s0.appliedRules.slice();
    productionLocations = {};
    for (let i = 0; i < s0.productionLocations.length; i++) {
      const [k, v] = s0.productionLocations[i]!;
      productionLocations[k] = v.slice();
    }
  } else {
    units = index.baseUnits ? (index.baseUnits.slice() as unknown as Record<string, GeneralGarrisonUnit>) : { ...data.units };
    baseUnitsRef = index.baseUnits ? (index.baseUnits as unknown as Record<string, GeneralGarrisonUnit | undefined>) : data.units;
    if (civ) {
      for (const [key, ov] of Object.entries(civ.baseOverrides)) {
        if (units[key]) {
          units[key] = { ...units[key]!, ...ov };
        }
      }
    }
    const actual = data.buildings[b.id]?.eraForms[config.age - 1] ?? b.id;
    if (units[actual]) {
      units[b.id] = { ...units[actual]!, id: b.id };
    }
    productionLocations = {};
    known = new Set([104]);
    for (const tid of implied) known.add(tid);
    // Exact tower shape means the line upgrade has already been researched.
    if (b.id === 234 || b.id === 235) known.add(140);
    if (b.id === 235) known.add(63);
    for (const [indexAge, id] of AGE_TECH_IDS.entries())
      if (config.age >= indexAge + 2) {
        if (data.ageRules[id]) apply(data.ageRules[id]!);
        known.add(id);
      }
    applied = new Set<number>();
    appliedRules = [];
    knownBeforeStage0 = new Set(known);
    let changed0 = true;
    while (changed0) {
      changed0 = false;
      for (const rule of automatic)
        if (!applied.has(rule.id) && !disabled.has(rule.id) && ready(rule)) {
          apply(rule);
          applied.add(rule.id);
          appliedRules.push(rule);
          known.add(rule.id);
          changed0 = true;
        }
    }
    knownAfterStage0 = new Set(known);
  }
  const stage0RuleCount = appliedRules.length;
  for (const id of implied)
    if (!selected.includes(id) && data.techs[id]) {
      const rule = data.techs[id]!;
      apply({ ...rule, trainingLocations: [], effects: rule.effects.filter((e) => units[e.unit]?.type === 60) });
    }
  for (const id of selected) {
    known.add(id);
    if (data.techs[id]) apply(data.techs[id]!);
  }
  const condSeen = s0Hit ? s0Hit.condSeen.slice() : new Uint8Array(data.conditional.length);
  const activeCond: number[] = s0Hit ? s0Hit.activeCond.slice() : [];
  let condScanPos = -1;
  const insertCondIdx = (idx: number) => {
    if (condSeen[idx]) return;
    condSeen[idx] = 1;
    let lo = 0;
    let hi = activeCond.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (activeCond[mid]! < idx) lo = mid + 1;
      else hi = mid;
    }
    activeCond.splice(lo, 0, idx);
    if (condScanPos >= 0 && lo <= condScanPos) condScanPos++;
  };
  const activateCond = (id: number) => {
    const list = index.conditionalByReq.get(id);
    if (list) for (let i = 0; i < list.length; i++) insertCondIdx(list[i]!);
  };
  if (s0Hit) {
    for (const id of selected) activateCond(id);
  } else {
    for (let i = 0; i < index.conditionalZeroReq.length; i++) insertCondIdx(index.conditionalZeroReq[i]!);
    for (const id of known) activateCond(id);
  }
  const stage1Automatic = s0Hit ? s0Hit.remainingAutomatic : automatic;
  let changed = true;
  while (changed) {
    changed = false;
    for (const rule of stage1Automatic)
      if (!applied.has(rule.id) && !disabled.has(rule.id) && ready(rule)) {
        apply(rule);
        applied.add(rule.id);
        appliedRules.push(rule);
        known.add(rule.id);
        activateCond(rule.id);
        changed = true;
      }
    for (condScanPos = 0; condScanPos < activeCond.length; condScanPos++) {
      const rule = data.conditional[activeCond[condScanPos]!]!;
      if (!applied.has(rule.id) && !disabled.has(rule.id) && ready(rule)) {
        apply(rule);
        applied.add(rule.id);
        appliedRules.push(rule);
        known.add(rule.id);
        activateCond(rule.id);
        changed = true;
      }
    }
    condScanPos = -1;
  }
  return {
    units,
    building: units[b.id],
    known,
    knownBeforeStage0,
    knownAfterStage0,
    stage0RuleCount,
    selected,
    productionLocations,
    appliedRules,
  };
}

/**
 * Issue 1547: 判定单位 ID 在当前文明与时代下是否应被驻军候选收口剔除：
 * - 圣物搬运占位（286）与库曼雇佣兵限量免费召唤精锐钦察（1260）；
 * - 瞿折罗磨坊同源牲畜的非最小代表皮肤 ID；
 * - 11 个跨建筑次要变体在对应规范主 ID 当前时代可用时统一收口至主 ID（西西里封建 age=2 仅 1660 可用故保留）。
 */
export function isSuppressedGarrisonUnit(
  ctx: GeneralGarrisonContext,
  id: number,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
  status: Record<string, number> = civStatus(ctx.trees, config.civ),
): boolean {
  if (id === 286 || id === CUMAN_MERCENARY_KIPCHAK_ID) return true;
  if (suppressedHerdableIds(data).has(id)) return true;
  const primaryId = SECONDARY_GARRISON_PRIMARY.get(id);
  return primaryId !== undefined && unitAvailable(ctx, primaryId, config, data, status);
}

/** Issue 1547: 将次要跨建筑变体与库曼雇佣兵（1260）解析为当前 (civ, age) 下的规范驻军单位 ID。 */
export function canonicalGarrisonUnitId(
  ctx: GeneralGarrisonContext,
  unitId: number,
  civ: string,
  age: number,
  data: GeneralGarrisonData = GENERAL_GARRISON_DATA,
  status: Record<string, number> = civStatus(ctx.trees, civ),
): number {
  if (unitId === CUMAN_MERCENARY_KIPCHAK_ID) return ELITE_KIPCHAK_ID;
  const primaryId = SECONDARY_GARRISON_PRIMARY.get(unitId);
  if (primaryId !== undefined && unitAvailable(ctx, primaryId, { civ, age, techs: [], rows: [] }, data, status)) {
    return primaryId;
  }
  return unitId;
}

export function candidate(
  ctx: GeneralGarrisonContext,
  b: Building,
  config: GeneralGarrisonConfig,
  id: number,
  state: Snapshot,
  data: GeneralGarrisonData,
  scope = buildingProductionScope(b, data),
  status: Record<string, number> = civStatus(ctx.trees, config.civ),
): GarrisonCandidate | null {
  if (isSuppressedGarrisonUnit(ctx, id, config, data, status)) return null;
  const u = state.units[id],
    B = state.building;
  if (!u || !B || !unitAvailable(ctx, id, config, data, status)) return null;
  const mask = garrisonUnitMask(u);
  const { aliases, predecessors, catalogSources, trainSources } = scope;
  const canEnter = B.capacity > 0 && mask !== null && (B.garrisonType & mask) !== 0 && acceptsTask(u, B, aliases);
  // Scenario/editor defaults can have a train location without being part of the normal production roster (e.g. sheep at TC).
  // Female villagers share the normal villager production slot rather than a separate raw train-location record.
  const productionId = id === FEMALE_VILLAGER_ID ? VILLAGER_UNIT_ID : id;
  const producer = state.units[productionId];
  const catalogProduction = hasMergedCatalogProduction(catalogSources, data, productionId);
  const relocatedProduction = state.productionLocations[productionId]?.some((location) => trainSources.includes(location)) ?? false;
  let canCreate =
    B.capacity > 0 &&
    unitAge(ctx, id, config.civ, data) <= config.age &&
    (catalogProduction || relocatedProduction) &&
    !!producer?.trainLocations.some((t) => trainSources.includes(t.unitId));
  const relic = (data.relicIds ?? []).includes(id);
  const carrier = state.units[286];
  const canDeposit =
    B.capacity > 0 &&
    relic &&
    !!carrier?.specialTasks?.some((t) => t.action === 136 && (predecessors.includes(t.unitId) || (t.unitId < 0 && t.classId === B.class)));
  if (relic) canCreate = false;
  // A present unit is a completed shape. Its prerequisite unlock must still be selected for a production-only route.
  const requiredUnlock = requiredTrainingUnlockTech(id, b.id);
  if (requiredUnlock !== undefined && !state.known.has(requiredUnlock)) canCreate = false;
  const core = ctx.core.unitById[id] ?? (id === FEMALE_VILLAGER_ID ? ctx.core.unitById[VILLAGER_UNIT_ID] : undefined) ?? ctx.core.buildingById[id];
  return {
    id,
    zh: id === FEMALE_VILLAGER_ID ? '女村民' : u.zh,
    en: u.en,
    age: existingUnitAge(ctx, id, config.civ, data),
    pic: core?.pic ?? u.catalog?.pic ?? 0,
    category: relic ? '圣物' : mask === null ? '其他单位' : (categoryNames[mask] ?? '其他单位'),
    canEnter,
    canCreate,
    canDeposit,
    reason: canDeposit
      ? '通过持有圣物的僧侣存放；此预览不估算圣物资源收益。'
      : canEnter
        ? config.age < unitAge(ctx, id, config.civ, data)
          ? '初始单位可从外部进入；当前时代尚不能生产该单位。'
          : '可从外部进入驻军。'
        : canCreate
          ? '仅支持在此建筑生产后留驻；离开后不能重新进入。'
          : '当前建筑、时代或科技不允许该入驻方式。',
  };
}

export function getGarrisonCandidates(
  ctx: GeneralGarrisonContext,
  b: Building,
  config: GeneralGarrisonConfig,
  data = GENERAL_GARRISON_DATA,
): GarrisonCandidate[] {
  const status = civStatus(ctx.trees, config.civ);
  const index = getStaticIndex(data);
  const state = snapshot(ctx, b, config, data, status, index);
  const scope = buildingProductionScope(b, data, index);
  return index.eligibleIds
    .map((id) => candidate(ctx, b, config, id, state, data, scope, status))
    .filter((u): u is GarrisonCandidate => u !== null && (u.canEnter || u.canCreate || u.canDeposit));
}
