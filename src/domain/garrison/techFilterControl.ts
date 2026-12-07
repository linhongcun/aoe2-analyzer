/** Issue 1404/1526: Phase 2 of garrison tech filtering (control-tech partitioning, legal subset DAG, and shape state-space materialization). */
import { VILLAGER_UNIT_ID } from '../gameIds';
import type { GeneralGarrisonConfig, GeneralGarrisonRow } from '../garrisonUrl';
import { TRAINING_UNLOCK_GATES } from '../trainingUnlocks';
import { candidate, snapshot } from './snapshot';
import { collectSecProjFromRules, enumerateBranchSubsets, partitionShapeGroups, walkTechPrereqs } from './techFilterMath';
import type { TechFilterReachability } from './techFilterReachability';
import {
  FORTIFIED_CHURCH_IDS,
  type GarrisonCandidate,
  type GeneralGarrisonData,
  type Snapshot,
  type StaticGarrisonIndex,
} from './types';

export interface EvalState {
  techs: number[];
  rowIds: number[];
  rowKey: string;
  config: GeneralGarrisonConfig;
  snapshot: Snapshot;
  data: GeneralGarrisonData;
  index: StaticGarrisonIndex;
  candCache: Map<number, GarrisonCandidate | null>;
  relicDeposit: boolean | null;
}

export interface TechFilterStateSpace {
  controlSet: Set<number>;
  autoFreeControl: Set<number>;
  branchTechs: number[];
  branchSet: Set<number>;
  branchPrereqs: Map<number, number[]>;
  prereqChainInPool: (tid: number) => number[];
  legalSubsets: number[][];
  shapeStateCount: number;
  stateSpaceOverflow: boolean;
  allShapeUids: number[];
  statesByTechKey: Map<string, EvalState[]>;
  unprunedTechKeys: Set<string>;
  allReachableStates: EvalState[];
  relevantSecProjs: Set<number>;
  hasDynamicSecProjOp: boolean;
  makeEvalState: (
    techs: number[],
    rowIds: number[],
    snap?: Snapshot,
    stateData?: GeneralGarrisonData,
    stateIndex?: StaticGarrisonIndex,
    unitFilter?: ReadonlySet<number>,
  ) => EvalState;
  candOf: (es: EvalState, uid: number) => GarrisonCandidate | null;
  isOccupantIn: (es: EvalState, uid: number) => boolean;
  isPowerContributorIn: (es: EvalState, uid: number) => boolean;
  validStatesForTechs: (techs: number[], stateData?: GeneralGarrisonData, stateIndex?: StaticGarrisonIndex, outUnpruned?: { value: boolean }) => EvalState[];
}

export function buildControlAndStateSpace(reach: TechFilterReachability): TechFilterStateSpace {
  const {
    ctx, b, config, data, status, civData, upgradeData, staticIndex, shapeUpgrades, pool, poolIds, civFreeSet, baseState, baseB, scope, relicIds,
    baseFree, baseImplicitShapes, isAvailEligible, isPowerUnit, powerUnitIds, availShapeTechs, shapeTriggerPoolTechs, availFreeShapeRules,
    availFreeShapeIds, availImpliedType60Rules, initUnitField, initBuildingSecProj, activeAgeRules, allEnabledDynRules, dynKnownPoolIds, activeDynRules,
    canBuildingProduceUnit, relocTouchesBuilding, allBuildingEffects, negFpCapableUnits, reloadTouchedUnits, reloadInvalidFlipUnits, fpSignFlipUnits,
    multiProjCandidates, isNoopEffect, baseShooting, shootingCanFlip,
  } = reach;

  const controlSet = new Set<number>();
  const shapeHooks = new Set<number>();
  const prereqChainInPool = (tid: number): number[] => {
    const out: number[] = [];
    walkTechPrereqs(ctx.core.techById, ctx.core.techById[tid]?.pre, (pre) => {
      if (!poolIds.has(pre)) return false;
      out.push(pre);
    });
    return out;
  };
  const hasUnmetShapePrereq = (tid: number): boolean => {
    let found = false;
    walkTechPrereqs(ctx.core.techById, ctx.core.techById[tid]?.pre, (pre) => {
      if (shapeUpgrades.has(pre) && !baseImplicitShapes.has(pre)) {
        found = true;
        return false;
      }
    });
    return found;
  };
  const hookShape = (sid: number) => {
    if (!baseImplicitShapes.has(sid)) {
      shapeHooks.add(sid);
      for (const tid of shapeTriggerPoolTechs.get(sid) ?? []) controlSet.add(tid);
    }
  };

  for (const r of activeDynRules) {
    for (const req of r.requires) {
      if (poolIds.has(req)) controlSet.add(req);
      if (shapeUpgrades.has(req) && !baseState.knownBeforeStage0.has(req)) shapeHooks.add(req);
    }
  }
  for (const fid of civData.free) {
    if (shapeUpgrades.has(fid)) {
      if (!availFreeShapeIds.has(fid)) continue;
      hookShape(fid);
      for (const p of prereqChainInPool(fid)) controlSet.add(p);
      continue;
    }
    if (!poolIds.has(fid) || baseFree.has(fid)) continue;
    controlSet.add(fid);
    for (const p of prereqChainInPool(fid)) controlSet.add(p);
    walkTechPrereqs(ctx.core.techById, ctx.core.techById[fid]?.pre, (pre) => {
      if (!shapeUpgrades.has(pre)) return false;
      hookShape(pre);
    });
  }

  const relevantSecProjs = new Set<number>();
  let hasDynamicSecProjOp = false;
  if (baseShooting || shootingCanFlip) {
    if (baseB.secondaryProjectile >= 0) relevantSecProjs.add(baseB.secondaryProjectile);
    if (initBuildingSecProj >= 0) relevantSecProjs.add(initBuildingSecProj);
    for (const e of allBuildingEffects) {
      if (e.stat !== 'secondaryProjectile') continue;
      if (e.op === 'set' && e.value >= 0) relevantSecProjs.add(e.value);
      else if (e.op !== 'set') hasDynamicSecProjOp = true;
    }
    for (const uid of multiProjCandidates) {
      const sec = baseState.units[uid]?.secondaryProjectile ?? -1;
      const initSec = initUnitField(uid, 'secondaryProjectile') ?? -1;
      if (sec >= 0) relevantSecProjs.add(sec);
      if (initSec >= 0) relevantSecProjs.add(initSec);
    }
    const poolRules = pool.map((t) => data.techs[t.id]!);
    if (
      collectSecProjFromRules(
        [activeAgeRules, poolRules, allEnabledDynRules, availFreeShapeRules, availImpliedType60Rules],
        (unit) => unit === b.id || multiProjCandidates.has(unit),
        relevantSecProjs,
      )
    ) {
      hasDynamicSecProjOp = true;
    }
  }
  for (const tid of availShapeTechs) {
    if (baseImplicitShapes.has(tid)) continue;
    const rule = data.techs[tid];
    if (
      rule?.effects.some(
        (e) =>
          baseState.units[e.unit]?.type === 60 &&
          !isNoopEffect(e) &&
          (e.unit === b.id || isPowerUnit(e.unit) || ((baseShooting || shootingCanFlip) && (hasDynamicSecProjOp || relevantSecProjs.has(e.unit)))),
      )
    ) {
      shapeHooks.add(tid);
    }
  }

  for (const t of pool) {
    const rule = data.techs[t.id]!;
    const isControl =
      rule.effects.some(
        (e) =>
          !isNoopEffect(e) &&
          (e.unit === b.id
            ? e.stat === 'capacity' ||
              e.stat === 'garrisonType' ||
              e.stat === 'secondaryProjectile' ||
              (shootingCanFlip && (e.stat === 'attack' || e.stat === 'reload' || e.stat === 'projectile'))
            : isPowerUnit(e.unit) &&
              ((e.stat === 'sizeClass' && isAvailEligible(e.unit)) ||
                e.stat === 'secondaryProjectile' ||
                (e.stat === 'firepower' && fpSignFlipUnits.has(e.unit)) ||
                (e.stat === 'reload' && reloadInvalidFlipUnits.has(e.unit)) ||
                e.stat === 'total' ||
                (e.stat === 'attack' && negFpCapableUnits.has(e.unit) && reloadTouchedUnits.has(e.unit)))),
      ) ||
      (rule.trainingLocations ?? []).some(relocTouchesBuilding) ||
      TRAINING_UNLOCK_GATES.some((gate) => gate.techId === t.id && (gate.buildingId === undefined || gate.buildingId === b.id) && gate.unitIds.some(canBuildingProduceUnit));
    if (isControl) controlSet.add(t.id);
  }
  for (const cid of [...controlSet]) for (const p of prereqChainInPool(cid)) controlSet.add(p);

  const hasDynPrereq = (tid: number): boolean => prereqChainInPool(tid).some((p) => dynKnownPoolIds.has(p) || (baseState.known.has(p) && !baseFree.has(p)));
  const autoFreeControl = new Set<number>([...controlSet].filter((id) => !baseFree.has(id) && civFreeSet.has(id) && !hasUnmetShapePrereq(id) && !hasDynPrereq(id)));
  const rawBranchTechs = [...controlSet].filter((id) => !baseFree.has(id) && !autoFreeControl.has(id)).sort((a, z) => a - z);
  const { branchTechs, branchSet, branchPrereqs, legalSubsets, subsetOverflow } = enumerateBranchSubsets(
    rawBranchTechs,
    ctx.core.techById,
    poolIds,
    (id) => baseState.known.has(id) || dynKnownPoolIds.has(id),
  );

  const shapeCandidates: { uid: number; hookTechs: number[]; hookSig: string }[] = [];
  if (shapeHooks.size > 0 && upgradeData.unitUpgradeTechs) {
    for (const [key, seeds] of Object.entries(upgradeData.unitUpgradeTechs)) {
      const uid = Number(key);
      if (!seeds.length || !isAvailEligible(uid)) continue;
      const found = new Set<number>();
      for (const sid of seeds) {
        walkTechPrereqs(ctx.core.techById, sid, (cur) => {
          if (!shapeUpgrades.has(cur) || found.has(cur)) return false;
          found.add(cur);
        });
      }
      const hitHooks = [...found].filter((tid) => shapeHooks.has(tid));
      if (hitHooks.length) shapeCandidates.push({ uid, hookTechs: hitHooks, hookSig: hitHooks.join(',') });
    }
  }

  const makeEvalState = (
    techs: number[],
    rowIds: number[],
    snap?: Snapshot,
    stateData: GeneralGarrisonData = data,
    stateIndex: StaticGarrisonIndex = staticIndex,
    unitFilter?: ReadonlySet<number>,
  ): EvalState => {
    const rows: GeneralGarrisonRow[] = rowIds.map((uid) => ({ unitId: uid, count: '0', entry: 'enter' }));
    const cfgEval: GeneralGarrisonConfig = { civ: config.civ, age: config.age, techs, rows };
    return {
      techs,
      rowIds,
      rowKey: rowIds.join(','),
      config: cfgEval,
      snapshot: snap ?? snapshot(ctx, b, cfgEval, stateData, status, stateIndex, unitFilter),
      data: stateData,
      index: stateIndex,
      candCache: new Map(),
      relicDeposit: null,
    };
  };

  const candOf = (es: EvalState, uid: number): GarrisonCandidate | null => {
    if (es.candCache.has(uid)) return es.candCache.get(uid)!;
    const c = candidate(ctx, b, es.config, uid, es.snapshot, es.data, scope, status);
    es.candCache.set(uid, c);
    return c;
  };
  const isOccupantIn = (es: EvalState, uid: number): boolean => {
    const c = candOf(es, uid);
    return !!c && (c.canEnter || c.canCreate || c.canDeposit);
  };
  const hasRelicDepositIn = (es: EvalState): boolean =>
    (es.relicDeposit ??= FORTIFIED_CHURCH_IDS.has(b.id) && relicIds.some((rid) => !!candOf(es, rid)?.canDeposit));
  const isPowerContributorIn = (es: EvalState, uid: number): boolean => {
    const c = isAvailEligible(uid) ? candOf(es, uid) : null;
    return (!!c && (c.canEnter || c.canCreate)) || (uid === VILLAGER_UNIT_ID && hasRelicDepositIn(es));
  };

  const pruneToValidRows = (techs: number[], startIds: number[], stateData = data, stateIndex = staticIndex): EvalState => {
    let cur = startIds;
    while (true) {
      const es = makeEvalState(techs, cur, undefined, stateData, stateIndex);
      if (!cur.length) return es;
      const next = cur.filter((uid) => isOccupantIn(es, uid));
      if (next.length === cur.length) return es;
      cur = next;
    }
  };

  const { shapeGroupUnits, sensitiveGroupIndices, commGroupIndices, shapeStateCount, stateSpaceOverflow, sensitivePerms } = partitionShapeGroups({
    shapeCandidates,
    baseFree,
    baseState,
    data,
    isNoopEffect,
    legalSubsetCount: legalSubsets.length,
    subsetOverflow,
  });
  const allShapeUids = shapeCandidates.map((sc) => sc.uid);

  const validStatesForTechs = (techs: number[], stateData = data, stateIndex = staticIndex, outUnpruned?: { value: boolean }): EvalState[] => {
    const emptyState = makeEvalState(techs, [], techs.length === 0 && stateData === data ? baseState : undefined, stateData, stateIndex);
    if (!allShapeUids.length) {
      if (outUnpruned) outUnpruned.value = true;
      return [emptyState];
    }
    const byKey = new Map<string, EvalState>([['', emptyState]]);
    let allUnpruned = true;
    const addPruned = (ids: number[]) => {
      const pruned = pruneToValidRows(techs, ids, stateData, stateIndex);
      if (pruned.rowIds.length < ids.length) allUnpruned = false;
      if (!byKey.has(pruned.rowKey)) byKey.set(pruned.rowKey, pruned);
    };
    if (sensitiveGroupIndices.length === 0) {
      addPruned(allShapeUids);
      if (shapeGroupUnits.length > 1) {
        const totalMasks = 1 << shapeGroupUnits.length;
        for (let mask = 1; mask < totalMasks - 1; mask++) {
          const subsetIds: number[] = [];
          for (let i = 0; i < shapeGroupUnits.length; i++) if ((mask >> i) & 1) subsetIds.push(...shapeGroupUnits[i]!);
          addPruned(subsetIds);
        }
      }
    } else {
      const totalCommMasks = 1 << commGroupIndices.length;
      for (let mask = 0; mask < totalCommMasks; mask++) {
        const commIds: number[] = [];
        for (let i = 0; i < commGroupIndices.length; i++) if ((mask >> i) & 1) commIds.push(...shapeGroupUnits[commGroupIndices[i]!]!);
        for (const perm of sensitivePerms) {
          if (mask === 0 && perm.length === 0) continue;
          const subsetIds = [...commIds];
          for (const gi of perm) subsetIds.push(...shapeGroupUnits[gi]!);
          addPruned(subsetIds);
        }
      }
    }
    if (outUnpruned) outUnpruned.value = allUnpruned;
    return [...byKey.values()];
  };

  const statesByTechKey = new Map<string, EvalState[]>();
  const unprunedTechKeys = new Set<string>();
  const allReachableStates: EvalState[] = [];
  if (!stateSpaceOverflow) {
    for (const techs of legalSubsets) {
      const unpruned = { value: false };
      const list = validStatesForTechs(techs, data, staticIndex, unpruned);
      const techKey = techs.join(',');
      statesByTechKey.set(techKey, list);
      if (unpruned.value) unprunedTechKeys.add(techKey);
      allReachableStates.push(...list);
    }
  }
  for (const es of allReachableStates) {
    const secB = es.snapshot.building?.secondaryProjectile ?? -1;
    if (secB >= 0) relevantSecProjs.add(secB);
    for (const uid of powerUnitIds) {
      const u = es.snapshot.units[uid];
      if (!u || !isPowerUnit(uid) || u.total <= 1) continue;
      multiProjCandidates.add(uid);
      if (u.secondaryProjectile >= 0) relevantSecProjs.add(u.secondaryProjectile);
    }
  }

  return {
    controlSet, autoFreeControl, branchTechs, branchSet, branchPrereqs, prereqChainInPool, legalSubsets, shapeStateCount, stateSpaceOverflow, allShapeUids,
    statesByTechKey, unprunedTechKeys, allReachableStates, relevantSecProjs, hasDynamicSecProjOp, makeEvalState, candOf, isOccupantIn, isPowerContributorIn,
    validStatesForTechs,
  };
}
