/** Issue 1404/1526: Phase 4 of garrison tech filtering (Part 3A branch control, Part 3B pure stat, and Part 3C free control evaluation). */
import { VILLAGER_UNIT_ID } from '../gameIds';
import type { GeneralGarrisonConfig } from '../garrisonUrl';
import { civStatus } from '../simulator';
import { TRAINING_UNLOCK_GATES } from '../trainingUnlocks';
import type { Building, Tech } from '../types';
import { snapshot } from './snapshot';
import { buildControlAndStateSpace, type EvalState } from './techFilterControl';
import { BUILDING_SHOOTING_STATS, isTrivialNoop, MAX_EXACT_STATES, MAX_PEER_PROBES_PER_TECH, nestedWeakMap, POWER_STATS, walkTechPrereqs } from './techFilterMath';
import { createTechFilterProbes } from './techFilterProbes';
import { prepareTechFilterReachability } from './techFilterReachability';
import { acceptsTask, GENERAL_GARRISON_DATA, unique, type GeneralGarrisonContext, type GeneralGarrisonData, type GeneralGarrisonRule } from './types';

/** Covers the whole eligible roster so removing a row never invalidates its selected technologies. */
export function getGarrisonTechs(ctx: GeneralGarrisonContext, b: Building, config: GeneralGarrisonConfig, data = GENERAL_GARRISON_DATA): Tech[] {
  return computeGarrisonTechs(ctx, b, config, data, civStatus(ctx.trees, config.civ));
}

const EMPTY_CACHE_KEY: object = {};
const garrisonTechsCache = new WeakMap<object, unknown>();
const derivedGarrisonTechsCache = new WeakMap<object, unknown>();

function getGarrisonTechsCacheBucket(
  ctx: GeneralGarrisonContext,
  b: Building,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
): { bucket: Map<string, Tech[]>; key: string } | null {
  if (!Object.isFrozen(ctx.core)) return null;
  if (Object.isFrozen(data)) {
    const bucket = nestedWeakMap(garrisonTechsCache, [ctx.core, ctx.trees, data, b], () => new Map<string, Tech[]>());
    return { bucket, key: `${config.civ}:${config.age}` };
  }
  const civ = Object.hasOwn(data.civs, config.civ) ? data.civs[config.civ] : undefined;
  if (
    data.units !== GENERAL_GARRISON_DATA.units ||
    data.buildings !== GENERAL_GARRISON_DATA.buildings ||
    data.techs !== GENERAL_GARRISON_DATA.techs ||
    data.ageRules !== GENERAL_GARRISON_DATA.ageRules ||
    data.conditional !== GENERAL_GARRISON_DATA.conditional ||
    data.rosterIds !== GENERAL_GARRISON_DATA.rosterIds ||
    data.herdableIds !== GENERAL_GARRISON_DATA.herdableIds ||
    data.specialOccupantIds !== GENERAL_GARRISON_DATA.specialOccupantIds ||
    data.relicIds !== GENERAL_GARRISON_DATA.relicIds ||
    (data.unitUpgradeTechs && !Object.isFrozen(data.unitUpgradeTechs)) ||
    (civ && (!Object.isFrozen(civ.automatic) || !Object.isFrozen(civ.disabled) || !Object.isFrozen(civ.baseOverrides)))
  ) {
    return null;
  }
  const bucket = nestedWeakMap(
    derivedGarrisonTechsCache,
    [ctx.core, ctx.trees, data.unitUpgradeTechs ?? EMPTY_CACHE_KEY, civ?.automatic ?? EMPTY_CACHE_KEY, civ?.disabled ?? EMPTY_CACHE_KEY, civ?.baseOverrides ?? EMPTY_CACHE_KEY, b],
    () => new Map<string, Tech[]>(),
  );
  const freeSig = civ ? `${civ.startingScoutId ?? ''}:${civ.free.join(',')}` : 'none';
  return { bucket, key: `${config.civ}:${config.age}:${freeSig}` };
}

export function computeGarrisonTechs(
  ctx: GeneralGarrisonContext,
  b: Building,
  config: GeneralGarrisonConfig,
  data: GeneralGarrisonData,
  status: Record<string, number>,
): Tech[] {
  const cacheSlot = getGarrisonTechsCacheBucket(ctx, b, config, data);
  const byKey = cacheSlot?.bucket;
  const cacheKey = cacheSlot?.key ?? '';
  const cached = byKey?.get(cacheKey);
  if (cached) return [...cached];

  const reach = prepareTechFilterReachability(ctx, b, config, data, status);
  if (!reach) {
    byKey?.set(cacheKey, []);
    return [];
  }
  const space = buildControlAndStateSpace(reach);
  const probes = createTechFilterProbes(reach, space);

  const {
    eligibleIds, pool, poolIds, civFreeSet, baseState, baseB, scope, baseFree, isRelicPowerHost, isPowerUnit, availFreeShapeRules,
    activeShadowedDynRules, canBuildingProduceUnit, fpSignFlipUnits, isNoopEffect, baseShooting, shootingCanFlip,
  } = reach;
  const {
    controlSet, autoFreeControl, branchTechs, branchPrereqs, prereqChainInPool, legalSubsets, shapeStateCount, stateSpaceOverflow, allShapeUids,
    statesByTechKey, unprunedTechKeys, allReachableStates, relevantSecProjs, hasDynamicSecProjOp, makeEvalState, isOccupantIn, validStatesForTechs,
  } = space;
  const {
    nonControlTechs, nonCtrlPrereqIds, missingNonCtrlPrereqsIn, isSelectedPrereqValid, uniquePeerClosures, statesObservableDiff,
    effectCouldTouchState, interactingPeersIn, pruneToValidState, unlocksRelevantNonControl, makeWithoutFree,
  } = probes;

  const kept = new Set<number>();

  // Part 3A: Evaluate each branch control tech across exact (T, T union {t}) transitions.
  for (const tid of branchTechs) {
    if (stateSpaceOverflow) {
      kept.add(tid);
      continue;
    }
    const reqs = branchPrereqs.get(tid)!;
    let relevant = false;
    for (const T of legalSubsets) {
      if (T.includes(tid) || !reqs.every((p) => T.includes(p))) continue;
      const TWith = [...T, tid].sort((a, z) => a - z);
      const listA = statesByTechKey.get(T.join(','))!;
      const listB = statesByTechKey.get(TWith.join(','));
      if (!listB) continue;
      const mapA = new Map(listA.map((es) => [es.rowKey, es]));
      const mapB = new Map(listB.map((es) => [es.rowKey, es]));
      for (const rk of new Set([...mapA.keys(), ...mapB.keys()])) {
        const esA = mapA.get(rk);
        const esB = mapB.get(rk);
        const curA = esA ?? makeEvalState(T, esB!.rowIds);
        const curB = esB ?? makeEvalState(TWith, esA!.rowIds);
        if (!isSelectedPrereqValid(curB.snapshot)) continue;
        if (!esB && pruneToValidState(TWith, curA.rowIds).techs.length !== TWith.length) continue;
        if (esA && isSelectedPrereqValid(curA.snapshot)) {
          if (statesObservableDiff(curA, curB, true) || (esB && unlocksRelevantNonControl(curA, curB))) {
            relevant = true;
            break;
          }
        } else if (esB) {
          const esBase = pruneToValidState(T, curB.rowIds);
          if (esBase.rowIds.length < curB.rowIds.length || statesObservableDiff(esBase, curB, true) || unlocksRelevantNonControl(esBase, curB)) {
            relevant = true;
            break;
          }
        }
      }
      if (relevant) break;
    }
    if (relevant) kept.add(tid);
  }

  // Part 3B: Evaluate pure non-control techs via real snapshot() comparisons (conservative fallback on state-space or peer overflow).
  if (stateSpaceOverflow) {
    if (baseShooting || shootingCanFlip) {
      for (const t of nonControlTechs) {
        if (
          data.techs[t.id]!.effects.some((e) => {
            if (isNoopEffect(e)) return false;
            if (e.unit === b.id && BUILDING_SHOOTING_STATS.has(e.stat)) return true;
            if (e.stat === 'attack' && (relevantSecProjs.has(e.unit) || hasDynamicSecProjOp)) return true;
            if (!isPowerUnit(e.unit) || (e.stat !== 'attack' && e.stat !== 'reload' && e.stat !== 'firepower')) return false;
            const u = baseState.units[e.unit];
            if (!u || (u.firepower === 0 && !fpSignFlipUnits.has(e.unit))) return false;
            return canBuildingProduceUnit(e.unit) || (e.unit === VILLAGER_UNIT_ID && isRelicPowerHost) || acceptsTask(u, baseB, scope.aliases);
          })
        ) {
          kept.add(t.id);
        }
      }
    }
  } else {
    const sortedNonCtrlPrereqIds = [...nonCtrlPrereqIds].sort((a, z) => a - z);
    const powerSelectedIds = new Set<number>(sortedNonCtrlPrereqIds);
    const touchesPower = (rule: GeneralGarrisonRule | undefined) => !!rule?.effects.some((e) => !isTrivialNoop(e) && POWER_STATS.has(e.stat));
    for (const id of [...controlSet, ...baseFree]) if (touchesPower(data.techs[id])) powerSelectedIds.add(id);
    for (const r of availFreeShapeRules) if (touchesPower(r)) powerSelectedIds.add(r.id);

    const part3BStates: EvalState[] = [];
    {
      const seenPart3B = new Set<string>();
      const ruleInstanceIds = new Map<GeneralGarrisonRule, number>();
      const ruleInstanceId = (r: GeneralGarrisonRule): number => {
        let id = ruleInstanceIds.get(r);
        if (id === undefined) ruleInstanceIds.set(r, (id = ruleInstanceIds.size));
        return id;
      };
      for (const es of allReachableStates) {
        const st = es.snapshot;
        if (!isSelectedPrereqValid(st)) continue;
        const B = st.building;
        let unlockMask = 0;
        for (let i = 0; i < TRAINING_UNLOCK_GATES.length; i++) if (st.known.has(TRAINING_UNLOCK_GATES[i]!.techId)) unlockMask |= 1 << i;
        const unitDiffs: string[] = [];
        for (const uid of eligibleIds) {
          const u = st.units[uid],
            bu = baseState.units[uid];
          if (u === bu || (u?.sizeClass === bu?.sizeClass && u?.trainLocations === bu?.trainLocations)) continue;
          unitDiffs.push(`${uid}:${u?.sizeClass ?? ''}:${u?.trainLocations !== bu?.trainLocations ? (u?.trainLocations.map((x) => x.unitId).join('.') ?? '') : ''}`);
        }
        const prodSig = Object.keys(st.productionLocations)
          .map(Number)
          .sort((a, z) => a - z)
          .map((k) => `${k}:${st.productionLocations[k]!.join('.')}`)
          .join(';');
        const key = `${es.rowKey}|${B && B.capacity > 0 ? 1 : 0}|${B ? B.garrisonType : -1}|${unlockMask}|${sortedNonCtrlPrereqIds.filter((id) => st.known.has(id)).join(',')}|${st.selected.filter((id) => powerSelectedIds.has(id)).join(',')}|${st.stage0RuleCount}:${st.appliedRules.map(ruleInstanceId).join(',')}|${unitDiffs.join(',')}|${prodSig}`;
        if (!seenPart3B.has(key)) {
          seenPart3B.add(key);
          part3BStates.push(es);
        }
      }
    }

    const part3BUnitFilter = new Set<number>([b.id, VILLAGER_UNIT_ID, 286, ...reach.powerUnitIds, ...reach.relicIds, ...part3BStates.flatMap((es) => es.rowIds)]);

    for (const t of nonControlTechs) {
      const effects = data.techs[t.id]!.effects;
      if (!effects.length) continue;
      const freeCtx = baseFree.has(t.id) ? makeWithoutFree(t.id) : null;
      let relevant = false;
      const peerCandidateStates: { es: EvalState; reqNonCtrl: number[]; esWithout?: EvalState }[] = [];

      for (const es of part3BStates) {
        const reqNonCtrl = missingNonCtrlPrereqsIn(t.id, es);
        if (reqNonCtrl === null) continue;
        if (freeCtx && es.snapshot.selected.includes(t.id)) {
          const snapWithout = snapshot(ctx, b, es.config, freeCtx.withoutData, status, freeCtx.withoutIndex, part3BUnitFilter);
          const esWithout = makeEvalState(es.techs, es.rowIds, snapWithout, freeCtx.withoutData, freeCtx.withoutIndex);
          if (!effects.some((e) => effectCouldTouchState(e, es) || effectCouldTouchState(e, esWithout))) continue;
          if (statesObservableDiff(esWithout, es, false)) {
            relevant = true;
            break;
          }
          peerCandidateStates.push({ es, reqNonCtrl, esWithout });
          continue;
        }
        if (!effects.some((e) => effectCouldTouchState(e, es))) continue;
        const baseTechs = reqNonCtrl.length > 0 ? unique([...es.techs, ...reqNonCtrl]) : es.techs;
        const esBase = reqNonCtrl.length > 0 ? makeEvalState(baseTechs, es.rowIds, undefined, data, reach.staticIndex, part3BUnitFilter) : es;
        const esWith = makeEvalState(unique([...baseTechs, t.id]), es.rowIds, undefined, data, reach.staticIndex, part3BUnitFilter);
        if (statesObservableDiff(esBase, esWith, false)) {
          relevant = true;
          break;
        }
        peerCandidateStates.push({ es, reqNonCtrl });
      }

      if (!relevant && peerCandidateStates.length > 0) {
        let peerProbes = 0;
        for (const { es, reqNonCtrl, esWithout } of peerCandidateStates) {
          const isFreeProbe = !!(freeCtx && esWithout && es.snapshot.selected.includes(t.id));
          const baseTechs = isFreeProbe || reqNonCtrl.length === 0 ? es.techs : unique([...es.techs, ...reqNonCtrl]);
          const { peers: rawPeers, reqMap } = interactingPeersIn(t, es, isFreeProbe ? esWithout : undefined);
          const peers = isFreeProbe ? rawPeers : rawPeers.filter((pid) => !baseTechs.includes(pid) && !reqMap.get(pid)!.includes(t.id));
          const closures = uniquePeerClosures(peers, (pid) => reqMap.get(pid)!);
          if (closures === null) {
            relevant = true;
            break;
          }
          for (const closed of closures) {
            if (++peerProbes > MAX_PEER_PROBES_PER_TECH) {
              relevant = true;
              break;
            }
            const techs = unique([...baseTechs, ...closed]);
            if (!isFreeProbe && techs.includes(t.id)) continue;
            const esLeft = isFreeProbe
              ? makeEvalState(techs, es.rowIds, undefined, freeCtx!.withoutData, freeCtx!.withoutIndex, part3BUnitFilter)
              : makeEvalState(techs, es.rowIds, undefined, data, reach.staticIndex, part3BUnitFilter);
            const esRight = isFreeProbe
              ? makeEvalState(techs, es.rowIds, undefined, data, reach.staticIndex, part3BUnitFilter)
              : makeEvalState(unique([...techs, t.id]), es.rowIds, undefined, data, reach.staticIndex, part3BUnitFilter);
            if (statesObservableDiff(esLeft, esRight, false)) {
              relevant = true;
              break;
            }
          }
          if (relevant) break;
        }
      }
      if (relevant) kept.add(t.id);
    }
  }

  const shadowedDynIds = new Set(activeShadowedDynRules.map((r) => r.id));
  const closePrereqs = () => {
    for (const id of [...kept]) {
      walkTechPrereqs(ctx.core.techById, ctx.core.techById[id]?.pre, (pre) => {
        if (!poolIds.has(pre) || (baseState.known.has(pre) && !baseFree.has(pre) && !shadowedDynIds.has(pre))) return false;
        kept.add(pre);
      });
    }
  };
  closePrereqs();

  // Part 3C: Evaluate free control techs (baseFree, autoFreeControl, or shape-gated free control techs).
  let part3CMirrorProbes = 0;
  for (let changed = true; changed; ) {
    changed = false;
    const freeControlCandidates = [...controlSet].filter(
      (id) => !kept.has(id) && (baseFree.has(id) || (civFreeSet.has(id) && prereqChainInPool(id).every((p) => kept.has(p) || baseFree.has(p) || autoFreeControl.has(p)))),
    );
    for (const fid of freeControlCandidates) {
      if (stateSpaceOverflow) {
        kept.add(fid);
        changed = true;
        continue;
      }
      const { withoutData, withoutIndex } = makeWithoutFree(fid);
      let relevant = false;
      for (const es of allReachableStates) {
        if (!es.snapshot.selected.includes(fid) || !isSelectedPrereqValid(es.snapshot)) continue;
        if (!baseFree.has(fid) && !es.techs.every((tid) => kept.has(tid))) continue;
        const snapWithout = snapshot(ctx, b, es.config, withoutData, status, withoutIndex);
        const esWithout = makeEvalState(es.techs, es.rowIds, snapWithout, withoutData, withoutIndex);
        const valid = esWithout.rowIds.every((uid) => isOccupantIn(esWithout, uid)) && isSelectedPrereqValid(esWithout.snapshot);
        const esBase = valid ? esWithout : pruneToValidState(es.techs, es.rowIds, withoutData, withoutIndex);
        if ((!valid && esBase.rowIds.length < es.rowIds.length) || statesObservableDiff(esBase, es, true) || unlocksRelevantNonControl(esBase, es)) {
          relevant = true;
          break;
        }
      }
      if (!relevant && allShapeUids.length > 0) {
        for (const T of legalSubsets) {
          if (!baseFree.has(fid) && !T.every((tid) => kept.has(tid))) continue;
          const techKey = T.join(',');
          if (unprunedTechKeys.has(techKey)) continue;
          if ((part3CMirrorProbes += shapeStateCount) > MAX_EXACT_STATES) {
            relevant = true;
            break;
          }
          const knownRowKeys = new Set((statesByTechKey.get(techKey) ?? []).map((es) => es.rowKey));
          for (const esW of validStatesForTechs(T, withoutData, withoutIndex)) {
            if (!esW.rowIds.length || knownRowKeys.has(esW.rowKey) || !isSelectedPrereqValid(esW.snapshot)) continue;
            const esWith = makeEvalState(T, esW.rowIds);
            if (!esWith.snapshot.selected.includes(fid) || !isSelectedPrereqValid(esWith.snapshot)) continue;
            if (pruneToValidState(T, esW.rowIds).techs.length === T.length && statesObservableDiff(esW, esWith, true)) {
              relevant = true;
              break;
            }
          }
          if (relevant) break;
        }
      }
      if (relevant) {
        kept.add(fid);
        changed = true;
      }
    }
    if (changed) closePrereqs();
  }

  const result = pool.filter((t) => kept.has(t.id));
  byKey?.set(cacheKey, result);
  return [...result];
}
