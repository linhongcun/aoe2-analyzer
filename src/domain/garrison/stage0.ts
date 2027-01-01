import { freeGarrisonTechs } from '../garrisonTechs';
import { AGE_TECH_IDS } from '../gameIds';
import type { GeneralGarrisonConfig } from '../garrisonUrl';
import type { Building } from '../types';
import {
  GENERAL_GARRISON_DATA,
  type GeneralGarrisonContext,
  type GeneralGarrisonData,
  type GeneralGarrisonRule,
  type GeneralGarrisonUnit,
  type StaticGarrisonIndex,
  technologyData,
} from './types';

export function cloneGarrisonUnit(u: GeneralGarrisonUnit): GeneralGarrisonUnit {
  return {
    id: u.id,
    class: u.class,
    type: u.type,
    en: u.en,
    zh: u.zh,
    attack: u.attack,
    meleeAttack: u.meleeAttack,
    reload: u.reload,
    capacity: u.capacity,
    firepower: u.firepower,
    total: u.total,
    max: u.max,
    projectile: u.projectile,
    secondaryProjectile: u.secondaryProjectile,
    secondaryAttack: u.secondaryAttack,
    garrisonType: u.garrisonType,
    sizeClass: u.sizeClass,
    trait: u.trait,
    combatAbility: u.combatAbility,
    chargeType: u.chargeType,
    chargeEvent: u.chargeEvent,
    chargeProjectile: u.chargeProjectile,
    maxCharge: u.maxCharge,
    rechargeRate: u.rechargeRate,
    specialAbility: u.specialAbility,
    food: u.food,
    catalog: u.catalog,
    garrisonTasks: u.garrisonTasks,
    specialTasks: u.specialTasks,
    trainLocations: u.trainLocations,
  };
}

export interface Stage0Snapshot {
  units: (GeneralGarrisonUnit | undefined)[];
  knownBeforeStage0: Set<number>;
  knownAfterStage0: Set<number>;
  applied: Set<number>;
  appliedRules: GeneralGarrisonRule[];
  remainingAutomatic: GeneralGarrisonRule[];
  productionLocations: [number, number[]][];
  condSeen: Uint8Array;
  activeCond: number[];
}

const EMPTY_STAGE0_KEY: object = {};
const stage0Cache = new WeakMap<
  GeneralGarrisonData['units'],
  WeakMap<
    GeneralGarrisonData['buildings'],
    WeakMap<GeneralGarrisonData['ageRules'], WeakMap<object, WeakMap<object, WeakMap<object, Map<string, Stage0Snapshot>>>>>
  >
>();

export function getStage0CacheMap(data: GeneralGarrisonData, civ: GeneralGarrisonData['civs'][string] | undefined): Map<string, Stage0Snapshot> | null {
  if (!Object.isFrozen(data.units) || !Object.isFrozen(data.buildings) || !Object.isFrozen(data.ageRules) || !Object.isFrozen(data.conditional)) return null;
  if (civ && (!Object.isFrozen(civ.baseOverrides) || !Object.isFrozen(civ.automatic) || !Object.isFrozen(civ.disabled))) return null;
  let m1 = stage0Cache.get(data.units);
  if (!m1) {
    m1 = new WeakMap();
    stage0Cache.set(data.units, m1);
  }
  let m2 = m1.get(data.buildings);
  if (!m2) {
    m2 = new WeakMap();
    m1.set(data.buildings, m2);
  }
  let m3 = m2.get(data.ageRules);
  if (!m3) {
    m3 = new WeakMap();
    m2.set(data.ageRules, m3);
  }
  const k4: object = civ?.baseOverrides ?? EMPTY_STAGE0_KEY;
  let m4 = m3.get(k4);
  if (!m4) {
    m4 = new WeakMap();
    m3.set(k4, m4);
  }
  const k5: object = civ?.automatic ?? EMPTY_STAGE0_KEY;
  let m5 = m4.get(k5);
  if (!m5) {
    m5 = new WeakMap();
    m4.set(k5, m5);
  }
  const k6: object = civ?.disabled ?? EMPTY_STAGE0_KEY;
  let byKey = m5.get(k6);
  if (!byKey) {
    byKey = new Map();
    m5.set(k6, byKey);
  }
  return byKey;
}

export function computeStage0(
  bId: number,
  civName: string,
  age: number,
  implied: readonly number[],
  data: GeneralGarrisonData,
  index: StaticGarrisonIndex,
  disabled: ReadonlySet<number>,
): Stage0Snapshot {
  const civ = Object.hasOwn(data.civs, civName) ? data.civs[civName] : undefined;
  const units = index.baseUnits!.slice();
  const baseUnits = index.baseUnits!;
  const clonedTrain = new Set<number>();
  if (civ) {
    for (const [key, ov] of Object.entries(civ.baseOverrides)) {
      const id = Number(key);
      if (units[id]) {
        units[id] = { ...units[id]!, ...ov };
      }
    }
  }
  const actual = data.buildings[bId]?.eraForms[age - 1] ?? bId;
  if (units[actual]) {
    units[bId] = { ...units[actual]!, id: bId };
  }
  const productionLocationsMap: Record<number, number[]> = {};
  const known = new Set([104]);
  for (const tid of implied) known.add(tid);
  if (bId === 234 || bId === 235) known.add(140);
  if (bId === 235) known.add(63);
  const apply0 = (rule: GeneralGarrisonRule) => {
    for (const e of rule.effects) {
      let u = units[e.unit];
      if (!u) continue;
      if (u === baseUnits[e.unit]) {
        u = cloneGarrisonUnit(u);
        units[e.unit] = u;
      }
      u[e.stat] = e.op === 'set' ? e.value : e.op === 'mul' ? u[e.stat] * e.value : u[e.stat] + e.value;
    }
    for (const e of rule.trainingLocations ?? []) {
      let u = units[e.unit];
      if (!u) continue;
      if (u === baseUnits[e.unit]) {
        u = cloneGarrisonUnit(u);
        units[e.unit] = u;
      }
      if (!clonedTrain.has(e.unit)) {
        u.trainLocations = u.trainLocations.map((x) => ({ ...x }));
        clonedTrain.add(e.unit);
      }
      const previous = u.trainLocations[e.slot];
      if (previous) previous.unitId = e.location;
      else u.trainLocations[e.slot] = { unitId: e.location, time: u.trainLocations[0]?.time ?? 0 };
      (productionLocationsMap[e.unit] ??= []).push(e.location);
    }
  };
  for (const [indexAge, id] of AGE_TECH_IDS.entries())
    if (age >= indexAge + 2) {
      if (data.ageRules[id]) apply0(data.ageRules[id]!);
      known.add(id);
    }
  const applied = new Set<number>();
  const appliedRules: GeneralGarrisonRule[] = [];
  const automatic = civ?.automatic ?? [];
  const knownBeforeStage0 = new Set(known);
  let changed = true;
  while (changed) {
    changed = false;
    for (const rule of automatic) {
      if (applied.has(rule.id) || disabled.has(rule.id)) continue;
      let ok = rule.count <= 0;
      if (!ok) {
        let hits = 0;
        for (const id of rule.requires) {
          if (known.has(id) && ++hits >= rule.count) {
            ok = true;
            break;
          }
        }
      }
      if (ok) {
        apply0(rule);
        applied.add(rule.id);
        appliedRules.push(rule);
        known.add(rule.id);
        changed = true;
      }
    }
  }
  const knownAfterStage0 = new Set(known);
  const remainingAutomatic = automatic.filter((rule) => !applied.has(rule.id) && !disabled.has(rule.id));
  const productionLocations = Object.entries(productionLocationsMap).map(([k, v]) => [Number(k), v] as [number, number[]]);
  const condSeen = new Uint8Array(data.conditional.length);
  const activeCond: number[] = [];
  const addCond0 = (idx: number) => {
    if (condSeen[idx]) return;
    const rule = data.conditional[idx]!;
    if (disabled.has(rule.id)) {
      condSeen[idx] = 1;
      return;
    }
    let ok = rule.count <= 0;
    if (!ok) {
      let hits = 0;
      for (const req of rule.requires) {
        if (knownAfterStage0.has(req) && ++hits >= rule.count) {
          ok = true;
          break;
        }
      }
    }
    if (!ok) return;
    condSeen[idx] = 1;
    activeCond.push(idx);
  };
  for (let i = 0; i < index.conditionalZeroReq.length; i++) addCond0(index.conditionalZeroReq[i]!);
  for (const id of knownAfterStage0) {
    const list = index.conditionalByReq.get(id);
    if (list) for (let i = 0; i < list.length; i++) addCond0(list[i]!);
  }
  activeCond.sort((a, z) => a - z);
  return { units, knownBeforeStage0, knownAfterStage0, applied, appliedRules, remainingAutomatic, productionLocations, condSeen, activeCond };
}

const EMPTY_FREE_KEY: object = {};
const emptyRowsFreeCache = new WeakMap<GeneralGarrisonContext['core'], WeakMap<GeneralGarrisonContext['trees'], WeakMap<object, Map<string, number[]>>>>();

export function cachedEmptyRowsFreeTechs(
  ctx: GeneralGarrisonContext,
  b: Building,
  config: GeneralGarrisonConfig,
  techData: ReturnType<typeof technologyData>,
  status: Record<string, number>,
  shapeUpgrades: ReadonlySet<number>,
): number[] {
  if (!Object.isFrozen(ctx.core)) return freeGarrisonTechs(ctx, b, config, techData, status, shapeUpgrades);
  const freeArr = Object.hasOwn(techData.civs, config.civ) ? techData.civs[config.civ]?.free : undefined;
  if (freeArr && !Object.isFrozen(freeArr)) return freeGarrisonTechs(ctx, b, config, techData, status, shapeUpgrades);
  let byTrees = emptyRowsFreeCache.get(ctx.core);
  if (!byTrees) {
    byTrees = new WeakMap();
    emptyRowsFreeCache.set(ctx.core, byTrees);
  }
  let byFree = byTrees.get(ctx.trees);
  if (!byFree) {
    byFree = new WeakMap();
    byTrees.set(ctx.trees, byFree);
  }
  const fk: object = freeArr ?? EMPTY_FREE_KEY;
  let byKey = byFree.get(fk);
  if (!byKey) {
    byKey = new Map();
    byFree.set(fk, byKey);
  }
  const key = `${b.id}:${config.civ}:${config.age}`;
  let cached = byKey.get(key);
  if (!cached) {
    cached = freeGarrisonTechs(ctx, b, config, techData, status, shapeUpgrades);
    byKey.set(key, cached);
  }
  return cached;
}

const unitAvailableCache = new WeakMap<
  GeneralGarrisonContext['core'],
  WeakMap<GeneralGarrisonContext['trees'], WeakMap<GeneralGarrisonData['units'], Map<string, Map<number, boolean>>>>
>();

export function getUnitAvailableMap(
  ctx: GeneralGarrisonContext,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
): Map<number, boolean> | null {
  if (!Object.isFrozen(ctx.core) || !Object.isFrozen(data.units)) return null;
  if (
    data !== GENERAL_GARRISON_DATA &&
    (data.herdableIds !== GENERAL_GARRISON_DATA.herdableIds ||
      data.specialOccupantIds !== GENERAL_GARRISON_DATA.specialOccupantIds ||
      data.relicIds !== GENERAL_GARRISON_DATA.relicIds)
  ) {
    return null;
  }
  let byTrees = unitAvailableCache.get(ctx.core);
  if (!byTrees) {
    byTrees = new WeakMap();
    unitAvailableCache.set(ctx.core, byTrees);
  }
  let byUnits = byTrees.get(ctx.trees);
  if (!byUnits) {
    byUnits = new WeakMap();
    byTrees.set(ctx.trees, byUnits);
  }
  let byKey = byUnits.get(data.units);
  if (!byKey) {
    byKey = new Map();
    byUnits.set(data.units, byKey);
  }
  const scout = Object.hasOwn(data.civs, config.civ) ? (data.civs[config.civ]?.startingScoutId ?? '') : '';
  const key = `${config.civ}:${config.age}:${scout}`;
  let cached = byKey.get(key);
  if (!cached) {
    cached = new Map();
    byKey.set(key, cached);
  }
  return cached;
}
