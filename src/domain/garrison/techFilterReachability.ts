/** Issue 1404/1526: Phase 1 of garrison tech filtering (rule reachability, relocation scope, and sign/shooting flip bounds). */
import { AGE_TECH_IDS, FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../gameIds';
import { implicitShapeTechs } from '../garrisonTechs';
import type { GeneralGarrisonConfig } from '../garrisonUrl';
import { productionTechAge } from '../production';
import { TRAINING_UNLOCK_GATES } from '../trainingUnlocks';
import type { Building, Tech } from '../types';
import { availableTechs, buildingProductionScope, getStaticIndex, isSuppressedGarrisonUnit, snapshot, unitAge, unitAvailable } from './snapshot';
import {
  canExtremeFlip,
  collectSecProjFromRules,
  hasMinHits,
  inspectStatFlipBounds,
  isShootingBuilding,
  isTrivialNoop,
  nestedWeakMap,
  pushMapList,
  walkTechPrereqs,
} from './techFilterMath';
import {
  FORTIFIED_CHURCH_IDS,
  technologyData,
  unique,
  type BuildingProductionScope,
  type GarrisonStat,
  type GeneralGarrisonContext,
  type GeneralGarrisonData,
  type GeneralGarrisonEffect,
  type GeneralGarrisonRule,
  type GeneralGarrisonUnit,
  type Snapshot,
  type StaticGarrisonIndex,
} from './types';
import { hasMergedCatalogProduction } from './variants';

export interface TechFilterReachability {
  ctx: GeneralGarrisonContext;
  b: Building;
  config: GeneralGarrisonConfig;
  data: GeneralGarrisonData;
  status: Record<string, number>;
  civData: GeneralGarrisonData['civs'][string];
  upgradeData: ReturnType<typeof technologyData>;
  staticIndex: StaticGarrisonIndex;
  eligibleIds: number[];
  shapeUpgrades: Set<number>;
  pool: Tech[];
  poolIds: Set<number>;
  civFreeSet: Set<number>;
  baseState: Snapshot;
  baseB: GeneralGarrisonUnit;
  scope: BuildingProductionScope;
  relicIds: number[];
  baseFree: Set<number>;
  baseImplicitShapes: Set<number>;
  isAvailEligible: (uid: number) => boolean;
  isRelicPowerHost: boolean;
  isPowerUnit: (uid: number) => boolean;
  powerUnitIds: number[];
  availShapeTechs: Set<number>;
  shapeTriggerPoolTechs: Map<number, number[]>;
  availFreeShapeRules: GeneralGarrisonRule[];
  availFreeShapeIds: Set<number>;
  availImpliedType60Rules: GeneralGarrisonRule[];
  initUnitField: <K extends keyof GeneralGarrisonUnit>(uid: number, field: K) => GeneralGarrisonUnit[K] | undefined;
  initBuildingSecProj: number;
  activeAgeRules: GeneralGarrisonRule[];
  allEnabledDynRules: GeneralGarrisonRule[];
  dynKnownPoolIds: Set<number>;
  activeDynRules: GeneralGarrisonRule[];
  activeShadowedDynRules: GeneralGarrisonRule[];
  canBuildingProduceUnit: (uid: number) => boolean;
  relocTouchesBuilding: (loc: { unit: number; slot: number; location: number }) => boolean;
  allBuildingEffects: GeneralGarrisonEffect[];
  negFpCapableUnits: Set<number>;
  reloadTouchedUnits: Set<number>;
  reloadInvalidFlipUnits: Set<number>;
  fpSignFlipUnits: Set<number>;
  multiProjCandidates: Set<number>;
  isNoopEffect: (e: GeneralGarrisonEffect) => boolean;
  baseShooting: boolean;
  shootingCanFlip: boolean;
}

const EMPTY_UPG_KEY: object = {};
const civAgeAvailCache = new WeakMap<object, unknown>();
const enabledDynRulesCache = new WeakMap<object, unknown>();

function collectAvailShapeTechs(
  ctx: GeneralGarrisonContext,
  unitUpgradeTechs: Record<string, number[]> | undefined,
  shapeUpgrades: Set<number>,
  hasUnit: (uid: number) => boolean,
): Set<number> {
  const out = new Set<number>();
  if (!unitUpgradeTechs) return out;
  for (const [k, seeds] of Object.entries(unitUpgradeTechs)) {
    if (!seeds.length || !hasUnit(Number(k))) continue;
    for (const sid of seeds) {
      walkTechPrereqs(ctx.core.techById, sid, (cur) => {
        if (!shapeUpgrades.has(cur) || out.has(cur)) return false;
        out.add(cur);
      });
    }
  }
  return out;
}

function getCivAgeAvail(
  ctx: GeneralGarrisonContext,
  baseConfig: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
  status: Record<string, number>,
  staticIndex: StaticGarrisonIndex,
  upgradeData: ReturnType<typeof technologyData>,
): { availEligible: ReadonlySet<number>; availShapeTechs: ReadonlySet<number> } | null {
  if (!Object.isFrozen(ctx.core) || !Object.isFrozen(data.units) || (upgradeData.unitUpgradeTechs && !Object.isFrozen(upgradeData.unitUpgradeTechs))) return null;
  const byKey = nestedWeakMap(civAgeAvailCache, [ctx.core, ctx.trees, data.units, upgradeData.unitUpgradeTechs ?? EMPTY_UPG_KEY], () => new Map<string, { availEligible: ReadonlySet<number>; availShapeTechs: ReadonlySet<number> }>());
  const key = `${baseConfig.civ}:${baseConfig.age}:${(Object.hasOwn(data.civs, baseConfig.civ) ? data.civs[baseConfig.civ]?.startingScoutId : undefined) ?? ''}`;
  let entry = byKey.get(key);
  if (!entry) {
    const availEligible = new Set<number>();
    for (const uid of staticIndex.eligibleIds) {
      if (!isSuppressedGarrisonUnit(ctx, uid, baseConfig, data, status) && unitAvailable(ctx, uid, baseConfig, data, status)) availEligible.add(uid);
    }
    entry = { availEligible, availShapeTechs: collectAvailShapeTechs(ctx, upgradeData.unitUpgradeTechs, staticIndex.shapeUpgrades, (uid) => availEligible.has(uid)) };
    byKey.set(key, entry);
  }
  return entry;
}

function getEnabledDynRules(data: GeneralGarrisonData, civData: GeneralGarrisonData['civs'][string], staticIndex: StaticGarrisonIndex, disabled: ReadonlySet<number>) {
  const build = () => {
    const ea = civData.automatic.filter((r) => !disabled.has(r.id));
    const ec = staticIndex.usefulConditional.filter((r) => !disabled.has(r.id));
    return { allEnabledDynRules: [...ea, ...ec], enabledAutoPos: ea.filter((r) => r.count > 0), enabledCondPos: ec.filter((r) => r.count > 0) };
  };
  if (!Object.isFrozen(data.conditional) || !Object.isFrozen(civData.automatic) || !Object.isFrozen(civData.disabled)) return build();
  return nestedWeakMap(enabledDynRulesCache, [data.conditional, civData.automatic, civData.disabled], build);
}

export function prepareTechFilterReachability(
  ctx: GeneralGarrisonContext,
  b: Building,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
  status: Record<string, number>,
): TechFilterReachability | null {
  const buildingInfo = data.buildings[b.id];
  const civData = Object.hasOwn(data.civs, config.civ) ? data.civs[config.civ] : undefined;
  if (!buildingInfo || !civData || !b.civs.includes(config.civ)) return null;

  const upgradeData = technologyData(data);
  const staticIndex = getStaticIndex(data);
  const { eligibleIds, eligiblePool, shapeUpgrades } = staticIndex;
  const pool = availableTechs(ctx, config, data, status).filter((t) => !shapeUpgrades.has(t.id));
  if (!pool.length) return null;

  const poolIds = new Set(pool.map((t) => t.id));
  const civFreeSet = new Set(civData.free);
  const disabled = new Set(civData.disabled);
  const baseConfig: GeneralGarrisonConfig = { civ: config.civ, age: config.age, techs: [], rows: [] };
  const baseState = snapshot(ctx, b, baseConfig, data, status, staticIndex);
  const baseB = baseState.building;
  if (!baseB) return null;

  const scope = buildingProductionScope(b, data, staticIndex);
  const { catalogSources, trainSources } = scope;
  const relicIds = data.relicIds ?? [];
  const baseFree = new Set(baseState.selected);
  const baseImplicitShapes = new Set(implicitShapeTechs(ctx, b, baseConfig, upgradeData, shapeUpgrades));

  const cachedAvail = getCivAgeAvail(ctx, baseConfig, data, status, staticIndex, upgradeData);
  const availUnitCache = cachedAvail ? null : new Map<number, boolean>();
  const isAvailEligible = cachedAvail
    ? (uid: number): boolean => cachedAvail.availEligible.has(uid)
    : (uid: number): boolean => {
        const cached = availUnitCache!.get(uid);
        if (cached !== undefined) return cached;
        const ok = eligiblePool.has(uid) && !isSuppressedGarrisonUnit(ctx, uid, baseConfig, data, status) && unitAvailable(ctx, uid, baseConfig, data, status);
        availUnitCache!.set(uid, ok);
        return ok;
      };
  const isRelicPowerHost = FORTIFIED_CHURCH_IDS.has(b.id) && !!data.units[VILLAGER_UNIT_ID] && relicIds.some((rid) => unitAvailable(ctx, rid, baseConfig, data, status));
  const isPowerUnit = (uid: number): boolean => isAvailEligible(uid) || (uid === VILLAGER_UNIT_ID && isRelicPowerHost);
  const powerUnitIds = isRelicPowerHost && !eligiblePool.has(VILLAGER_UNIT_ID) ? unique([...eligibleIds, VILLAGER_UNIT_ID]) : eligibleIds;

  const availShapeTechs = cachedAvail
    ? (cachedAvail.availShapeTechs as Set<number>)
    : collectAvailShapeTechs(ctx, upgradeData.unitUpgradeTechs, shapeUpgrades, isAvailEligible);
  const poolTriggeredShapes = new Set<number>();
  const shapeTriggerPoolTechs = new Map<number, number[]>();
  for (const t of pool) {
    walkTechPrereqs(ctx.core.techById, ctx.core.techById[t.id]?.pre, (sid) => {
      if (!shapeUpgrades.has(sid)) return false;
      poolTriggeredShapes.add(sid);
      pushMapList(shapeTriggerPoolTechs, sid, t.id);
    });
  }
  const availFreeShapeRules: GeneralGarrisonRule[] = [];
  const availFreeShapeIds = new Set<number>();
  for (const fid of civData.free) {
    if (!shapeUpgrades.has(fid) || disabled.has(fid) || !data.techs[fid]) continue;
    if (!baseImplicitShapes.has(fid) && !availShapeTechs.has(fid) && !poolTriggeredShapes.has(fid)) continue;
    const t = ctx.core.techById[fid];
    if (!t || !t.civs.includes(config.civ) || status['t' + t.id] !== 1 || productionTechAge(t, config.civ) > config.age) continue;
    availFreeShapeIds.add(fid);
    availFreeShapeRules.push(data.techs[fid]!);
  }
  const availImpliedType60Rules: GeneralGarrisonRule[] = [];
  for (const tid of new Set([...baseImplicitShapes, ...availShapeTechs])) {
    const rule = data.techs[tid];
    const effects = rule?.effects.filter((e) => baseState.units[e.unit]?.type === 60);
    if (rule && effects?.length) availImpliedType60Rules.push({ ...rule, trainingLocations: [], effects });
  }
  const actualBuildingId = buildingInfo.eraForms[config.age - 1] ?? b.id;
  const rawBuildingKey = data.units[actualBuildingId] ? actualBuildingId : b.id;
  const initUnitField = <K extends keyof GeneralGarrisonUnit>(uid: number, field: K): GeneralGarrisonUnit[K] | undefined =>
    civData.baseOverrides[uid]?.[field] ?? data.units[uid]?.[field];
  const activeAgeRules = AGE_TECH_IDS.flatMap((id, idx) => (config.age >= idx + 2 && data.ageRules[id] ? [data.ageRules[id]!] : []));
  const { allEnabledDynRules, enabledAutoPos, enabledCondPos } = getEnabledDynRules(data, civData, staticIndex, disabled);
  const candidateDynRules = [
    ...enabledAutoPos.filter((r) => !hasMinHits(r.requires, r.count, baseState.knownBeforeStage0)),
    ...enabledCondPos.filter((r) => !hasMinHits(r.requires, r.count, baseState.knownAfterStage0)),
  ];
  const knownUpper = new Set<number>([...baseState.known, ...poolIds, ...availShapeTechs, ...availFreeShapeIds]);
  const reachableDynRules: GeneralGarrisonRule[] = [];
  const reachableDynSet = new Set<GeneralGarrisonRule>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const r of candidateDynRules) {
      if (!reachableDynSet.has(r) && hasMinHits(r.requires, r.count, knownUpper)) {
        reachableDynSet.add(r);
        knownUpper.add(r.id);
        reachableDynRules.push(r);
        changed = true;
      }
    }
  }
  const reachableDynIds = new Set(reachableDynRules.map((r) => r.id));
  const shadowedBaseDynRules = allEnabledDynRules.filter((r) => reachableDynIds.has(r.id) && !reachableDynSet.has(r));

  const everRelocatedIntoB = new Set<number>();
  const poolRules = pool.map((t) => data.techs[t.id]!);
  for (const list of [poolRules, reachableDynRules, shadowedBaseDynRules, availFreeShapeRules]) {
    for (const rule of list) {
      for (const loc of rule.trainingLocations ?? []) if (trainSources.includes(loc.location)) everRelocatedIntoB.add(loc.unit);
    }
  }

  const hasTrainSource = (uid: number) =>
    !!baseState.units[uid]?.trainLocations.some((t) => trainSources.includes(t.unitId)) ||
    !!initUnitField(uid, 'trainLocations')?.some((t) => trainSources.includes(t.unitId));

  const canBuildingProduceUnit = (uid: number): boolean => {
    if (!isAvailEligible(uid) || relicIds.includes(uid) || unitAge(ctx, uid, config.civ, data) > config.age) return false;
    const prodId = uid === FEMALE_VILLAGER_ID ? VILLAGER_UNIT_ID : uid;
    return (
      everRelocatedIntoB.has(prodId) ||
      !!baseState.productionLocations[prodId]?.some((loc) => trainSources.includes(loc)) ||
      (hasMergedCatalogProduction(catalogSources, data, prodId) && hasTrainSource(prodId))
    );
  };

  const relocTouchesBuilding = (loc: { unit: number; slot: number; location: number }): boolean => {
    const unitOk =
      (isAvailEligible(loc.unit) && !relicIds.includes(loc.unit) && unitAge(ctx, loc.unit, config.civ, data) <= config.age) ||
      (loc.unit === VILLAGER_UNIT_ID && isAvailEligible(FEMALE_VILLAGER_ID));
    return (
      unitOk &&
      (trainSources.includes(loc.location) ||
        everRelocatedIntoB.has(loc.unit) ||
        !!baseState.productionLocations[loc.unit]?.some((l) => trainSources.includes(l)) ||
        hasTrainSource(loc.unit))
    );
  };

  const prelimSecProjs = new Set<number>();
  const initBuildingSecProj = initUnitField(rawBuildingKey, 'secondaryProjectile') ?? -1;
  if (baseB.secondaryProjectile >= 0) prelimSecProjs.add(baseB.secondaryProjectile);
  if (initBuildingSecProj >= 0) prelimSecProjs.add(initBuildingSecProj);
  for (const id of powerUnitIds) {
    if (!isPowerUnit(id)) continue;
    const sec = baseState.units[id]?.secondaryProjectile ?? -1;
    const initSec = initUnitField(id, 'secondaryProjectile') ?? -1;
    if (sec >= 0) prelimSecProjs.add(sec);
    if (initSec >= 0) prelimSecProjs.add(initSec);
  }
  const allRuleLists = [activeAgeRules, poolRules, allEnabledDynRules, availFreeShapeRules, availImpliedType60Rules];
  const prelimDynamicSecProj = collectSecProjFromRules(allRuleLists, (unit) => unit === b.id || isPowerUnit(unit), prelimSecProjs);

  const poolPrereqIds = new Set(pool.map((t) => t.pre).filter((pre): pre is number => !!pre && poolIds.has(pre)));
  const dynKnownPoolIds = new Set(allEnabledDynRules.map((r) => r.id).filter((id) => poolIds.has(id)));

  const ruleDirectlyRelevant = (r: GeneralGarrisonRule): boolean =>
    poolPrereqIds.has(r.id) ||
    r.effects.some(
      (e) => e.unit === b.id || isPowerUnit(e.unit) || baseState.units[e.unit]?.type === 60 || (e.stat === 'attack' && (prelimDynamicSecProj || prelimSecProjs.has(e.unit))),
    ) ||
    (r.trainingLocations ?? []).some(relocTouchesBuilding) ||
    TRAINING_UNLOCK_GATES.some((gate) => gate.techId === r.id && (gate.buildingId === undefined || gate.buildingId === b.id) && gate.unitIds.some(canBuildingProduceUnit));

  const activeDynIds = new Set<number>();
  {
    const byId = new Map<number, GeneralGarrisonRule[]>();
    const queue: number[] = [];
    const enqueue = (r: GeneralGarrisonRule) => {
      if (ruleDirectlyRelevant(r) && !activeDynIds.has(r.id)) {
        activeDynIds.add(r.id);
        queue.push(r.id);
      }
    };
    for (const r of reachableDynRules) {
      pushMapList(byId, r.id, r);
      enqueue(r);
    }
    for (const r of shadowedBaseDynRules) enqueue(r);
    for (let i = 0; i < queue.length; i++) {
      for (const r of byId.get(queue[i]!) ?? []) {
        for (const req of r.requires) {
          if (!activeDynIds.has(req) && byId.has(req)) {
            activeDynIds.add(req);
            queue.push(req);
          }
        }
      }
    }
  }
  const activeDynRules = reachableDynRules.filter((r) => activeDynIds.has(r.id));
  const activeShadowedDynRules = shadowedBaseDynRules.filter((r) => activeDynIds.has(r.id));

  const { allBuildingEffects, negFpCapableUnits, reloadTouchedUnits, reloadInvalidFlipUnits, fpSignFlipUnits, multiProjCandidates, shadowedBuildingFlip } =
    inspectStatFlipBounds({
      buildingId: b.id,
      baseState,
      powerUnitIds,
      isPowerUnit,
      initUnitField,
      activeAgeRules,
      stageAdvanceRules: [...new Set([...baseState.appliedRules, ...activeDynRules, ...activeShadowedDynRules])],
      poolRules,
      availFreeShapeRules,
      availImpliedType60Rules,
      activeShadowedDynRules,
    });

  const statValuesVary = new Set<string>();
  const statBaseCache = new Map<string, number | undefined>();
  const getConstantStatBase = (unit: number, stat: GarrisonStat): number | undefined => {
    const key = `${unit}:${stat}`;
    if (statBaseCache.has(key)) return statBaseCache.get(key);
    const baseVal = baseState.units[unit]?.[stat];
    const val = typeof baseVal === 'number' && baseVal === initUnitField(unit === b.id ? rawBuildingKey : unit, stat) ? baseVal : undefined;
    statBaseCache.set(key, val);
    return val;
  };
  for (const ruleList of allRuleLists) {
    for (const r of ruleList) {
      for (const e of r.effects) {
        if (isTrivialNoop(e)) continue;
        const key = `${e.unit}:${e.stat}`;
        if (statValuesVary.has(key)) continue;
        const constBase = getConstantStatBase(e.unit, e.stat);
        if (constBase === undefined || e.op !== 'set' || e.value !== constBase) statValuesVary.add(key);
      }
    }
  }
  const isNoopEffect = (e: GeneralGarrisonEffect): boolean =>
    isTrivialNoop(e) || (e.op === 'set' && !statValuesVary.has(`${e.unit}:${e.stat}`) && getConstantStatBase(e.unit, e.stat) === e.value);

  const initBAttack = initUnitField(rawBuildingKey, 'attack') ?? baseB.attack;
  const initBReload = initUnitField(rawBuildingKey, 'reload') ?? baseB.reload;
  const initBProj = initUnitField(rawBuildingKey, 'projectile') ?? baseB.projectile;
  const initBShooting = initBAttack > 0 && initBReload > 0 && (initBProj >= 0 || initBuildingSecProj >= 0);
  const baseShooting = isShootingBuilding(baseB);
  const shootingCanFlip =
    shadowedBuildingFlip ||
    initBShooting !== baseShooting ||
    (!baseShooting
      ? allBuildingEffects.some((e) => e.stat === 'attack' || e.stat === 'reload' || e.stat === 'projectile' || e.stat === 'secondaryProjectile')
      : allBuildingEffects.some(
          (e) =>
            ((e.stat === 'attack' || e.stat === 'reload') &&
              ((e.op === 'set' && e.value <= 0) || (e.op === 'add' && e.value < 0) || (e.op === 'mul' && e.value <= 0))) ||
            ((e.stat === 'projectile' || e.stat === 'secondaryProjectile') && e.value < 0),
        ) ||
        (
          [
            ['attack', baseB.attack, initBAttack],
            ['reload', baseB.reload, initBReload],
            ['projectile', baseB.projectile, initBProj],
            ['secondaryProjectile', baseB.secondaryProjectile, initBuildingSecProj],
          ] as const
        ).some(([stat, baseV, initV]) => canExtremeFlip([baseV, initV], allBuildingEffects.filter((e) => e.stat === stat))));

  return {
    ctx, b, config, data, status, civData, upgradeData, staticIndex, eligibleIds, shapeUpgrades, pool, poolIds, civFreeSet, baseState, baseB, scope, relicIds,
    baseFree, baseImplicitShapes, isAvailEligible, isRelicPowerHost, isPowerUnit, powerUnitIds, availShapeTechs, shapeTriggerPoolTechs, availFreeShapeRules,
    availFreeShapeIds, availImpliedType60Rules, initUnitField, initBuildingSecProj, activeAgeRules, allEnabledDynRules, dynKnownPoolIds, activeDynRules,
    activeShadowedDynRules, canBuildingProduceUnit, relocTouchesBuilding, allBuildingEffects, negFpCapableUnits, reloadTouchedUnits, reloadInvalidFlipUnits,
    fpSignFlipUnits, multiProjCandidates, isNoopEffect, baseShooting, shootingCanFlip,
  };
}
