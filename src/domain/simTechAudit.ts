/**
 * 科技模拟器 × 单位 PK「科技性价比体检与 0-HTK 探测器」纯域求解引擎（issue 2585）。
 * 严禁静态导入 src/data/core.ts、army_research.json 或 React。
 */
import { civByEn } from '../data';
import { SIM_RESEARCH_PRICES, type SimResearchPricesData } from '../data/simResearchPrices';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { isBallisticsActiveForUnit } from './ballistics';
import { hitCount } from './damageCore';
import { resolveFriendlyFireDamage } from './datEffects';
import { costSum, damagePerHit, fighterCanAttack, fighterFrom, oneWay, type Fighter } from './duel';
import { isDuelExcludedUnit } from './duelBudget';
import { resolveDuelSelection, resolveSideAge, verifyDuelSideLosslessExport } from './duelSideContract';
import { fmtSide, type SideSpec } from './duelState';
import { applicableTrainingTechs, quoteTraining } from './duelTrainingCost';
import { applicableUnmodeledTechIds } from './duelUnmodeled';
import { getProjectileGuidanceScope } from './duelUnmodeledEco';
import { prereqChain } from './prereq';
import { checkSim2dEligibility } from './sim2d/eligibility';
import { SIM2D_MAX_PER_SIDE } from './sim2d/types';
import { applicableSimCostTechs, mergeSimCostTechs } from './simEffectiveCost';
import { quoteSimTechPrice, summarizeSimResearch } from './simResearchCost';
import { classifyAuditTech, inspectAuditTechSignals } from './simTechAuditClassify';
import {
  AUDIT_PRESETS, formatAuditOppSpec, type AuditBudgetInfo, type AuditCostInfo, type AuditHitDirection, type AuditLinks,
  type AuditPrereqChainRow, type AuditResult, type AuditTechRow, type ResolvedAuditOpponent,
} from './simTechAuditTypes';
import { simTechs, simulate, type SimContext, type SimTech } from './simulator';
import { hasInvalidUnitCombatData, type SimReadyState } from './simWorkbench';
import { parseAuditOppToken } from './simWorkbenchCodec';
import { unitTrainCount } from './trainBatch';
import type { Cost, StatSet, Tech, Unit } from './types';
import { resolveUnitOrFormFromMap } from './unitForm';
import { upgradePlan } from './upgradeComparison';

export { AUDIT_PRESETS, formatAuditOppSpec };
export type * from './simTechAuditTypes';

const EPS = 1e-9;
const roundCost = (val: number): number => Math.round(val * 1000) / 1000;
const clampInt = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.trunc(n)));

function buildAuditFighter(
  unit: Unit, civ: string, age: number, sel: ReadonlySet<number>, selectedTechs: readonly Tech[], stats: StatSet, effectiveCost: Cost,
): Fighter {
  const ballistics = isBallisticsActiveForUnit(unit.id, sel);
  let projectileSpeedDelta = 0;
  for (const t of selectedTechs) {
    const scope = getProjectileGuidanceScope(t.en);
    if (scope?.speed && t.civs.includes(civ) && scope.units.includes(unit.id)) {
      const d = scope.unitSpeedDeltas?.[String(unit.id)];
      if (typeof d === 'number' && Number.isFinite(d) && d > 0) projectileSpeedDelta += d;
    }
  }
  const projectileGuidance =
    selectedTechs.some((t) => {
      const scope = getProjectileGuidanceScope(t.en);
      return Boolean(scope?.tracking && t.civs.includes(civ) && scope.units.includes(unit.id));
    }) || (civ === 'Spanish' && (unit.id === 420 || unit.id === 691));
  const friendlyFire = resolveFriendlyFireDamage(unit, civ, age, selectedTechs);
  return {
    ...fighterFrom(unit, stats, {
      ballistics,
      projectileGuidance,
      ...(projectileSpeedDelta > 0 ? { projectileSpeedDelta } : {}),
      friendlyFireDamage: friendlyFire.effective,
    }),
    cost: effectiveCost,
  };
}

function quoteEffectiveUnit(
  ctx: SimContext, owner: Unit, civ: string, age: number, sel: ReadonlySet<number>, availIds: ReadonlySet<number>, byId: Record<number, Unit>,
) {
  const { earlyAgeMarker } = resolveSideAge({ byId, trees: ctx.trees }, civ, owner, age, true);
  const costTechs = applicableTrainingTechs(ctx, owner, civ, age, earlyAgeMarker);
  const quote = quoteTraining(owner, civ, age, sel, costTechs, availIds, earlyAgeMarker);
  const total = roundCost(costSum(quote.price.cost));
  return {
    cost: quote.price.cost,
    total,
    trainCount: unitTrainCount(owner),
    isEstimate: quote.price.undecoded.length > 0 || quote.price.discount.unsupported.length > 0,
    isZeroCost: total <= EPS,
    costTechs,
  };
}

function selectedTechObjects(avail: readonly SimTech[], sel: ReadonlySet<number>, costTechs: readonly { tech: Tech }[]): Tech[] {
  const seen = new Set<number>();
  const out: Tech[] = [];
  for (const item of avail) if (sel.has(item.t.id) && !seen.has(item.t.id)) { seen.add(item.t.id); out.push(item.t); }
  for (const item of costTechs) if (sel.has(item.tech.id) && !seen.has(item.tech.id)) { seen.add(item.tech.id); out.push(item.tech); }
  return out;
}

export function resolveAuditOpponent(
  ctx: SimContext, unitById: Record<number, Unit>, techById: Record<number, Tech>, rawOpp: string | null | undefined, options?: { duplicate?: boolean },
): ResolvedAuditOpponent {
  if (options?.duplicate) return { status: 'error', code: 'invalid-format', raw: rawOpp ?? null };
  if (rawOpp === null || rawOpp === undefined) return { status: 'empty' };
  const parsed = parseAuditOppToken(rawOpp);
  if (!parsed.ok || !civByEn(parsed.spec.civ)) return { status: 'error', code: 'invalid-format', raw: rawOpp };
  const { spec, needsCanonicalSort } = parsed;
  const resolved = resolveUnitOrFormFromMap(unitById, spec.uid);
  if (!resolved || !resolved.owner.civs.length || hasInvalidUnitCombatData(resolved.unit)) {
    return { status: 'error', code: 'invalid-format', raw: rawOpp };
  }
  const { owner, unit } = resolved;
  if (!owner.civs.includes(spec.civ)) return { status: 'error', code: 'untrainable', raw: rawOpp, unit, owner, civ: spec.civ, age: spec.age };
  const minAge = trainingUnitAge(spec.civ, owner.id, owner.age);
  if (spec.age < minAge) return { status: 'error', code: 'age-too-low', raw: rawOpp, unit, owner, civ: spec.civ, age: spec.age, earliestAge: minAge };
  if (spec.techs === 'f' && spec.age < 4) return { status: 'error', code: 'invalid-techs', raw: rawOpp, unit, owner, civ: spec.civ, age: spec.age };

  const avail = simTechs(ctx, unit, spec.civ);
  const availIds = new Set(avail.map((x) => x.t.id));
  const { earlyAgeMarker } = resolveSideAge({ byId: unitById, trees: ctx.trees }, spec.civ, owner, spec.age, true);
  const trainingCosts = applicableTrainingTechs(ctx, owner, spec.civ, spec.age, earlyAgeMarker);
  const simCostIds = new Set((unit.formOrigin ? [] : applicableSimCostTechs(ctx, unit, spec.civ)).map((x) => x.tech.id));
  const unmodeledIds = applicableUnmodeledTechIds(avail, unit.id, unit.combatAbility ?? 0, unit.chargeType ?? 0, unit.cls);

  let sel: Set<number>;
  if (Array.isArray(spec.techs)) {
    const allowedExplicit = new Set<number>(resolveDuelSelection('c', avail, spec.age, trainingCosts, spec.civ, unit));
    for (const id of new Set<number>([...availIds, ...simCostIds, ...trainingCosts.map((c) => c.tech.id)])) {
      const t = techById[id];
      if (!t || militaryTechAge(spec.civ, id, t.age) > spec.age) continue;
      if (inspectAuditTechSignals({ tech: t, myUnit: unit, myOwner: owner, myCiv: spec.civ, myAge: spec.age, costTechIds: simCostIds, scopedUnmodeledIds: unmodeledIds, techById }).isTargetRelevant) {
        allowedExplicit.add(id);
      }
    }
    const reqSet = new Set(spec.techs);
    const invalidTechIds = [...reqSet].filter((id) => {
      const t = techById[id];
      return !t || !allowedExplicit.has(id) || militaryTechAge(spec.civ, id, t.age) > spec.age || prereqChain(t, techById).some((p) => allowedExplicit.has(p.id) && !reqSet.has(p.id));
    });
    if (invalidTechIds.length > 0) return { status: 'error', code: 'invalid-techs', raw: rawOpp, unit, owner, civ: spec.civ, age: spec.age, invalidTechIds };
    sel = reqSet;
  } else {
    sel = resolveDuelSelection(spec.techs === 'c' ? 'c' : 'f', avail, spec.age, trainingCosts, spec.civ, unit);
  }

  const selectedTechIds = [...sel].sort((a, b) => a - b);
  const selectedTechs = selectedTechObjects(avail, sel, trainingCosts);
  const stats = simulate(ctx, unit, spec.civ, spec.age, sel, new Set());
  const eff = quoteEffectiveUnit(ctx, owner, spec.civ, spec.age, sel, availIds, unitById);
  return {
    status: 'ready', spec: Array.isArray(spec.techs) ? { ...spec, techs: selectedTechIds } : spec, canonicalOpp: formatAuditOppSpec(spec),
    needsCanonicalSort, resolved, minAge, sel, selectedTechIds, selectedTechs, stats,
    fighter: buildAuditFighter(unit, spec.civ, spec.age, sel, selectedTechs, stats, eff.cost),
    effectiveCost: eff.cost, unitTotalCost: eff.total, trainCount: eff.trainCount, isCostEstimate: eff.isEstimate, isZeroCost: eff.isZeroCost,
  };
}

function measureDirection(beforeAtk: Fighter, beforeDef: Fighter, afterAtk: Fighter, afterDef: Fighter): AuditHitDirection {
  if (!fighterCanAttack(beforeAtk) && !fighterCanAttack(afterAtk)) {
    return { applicable: false, dmgBefore: 0, dmgAfter: 0, fullBefore: 0, fullAfter: 0, expBefore: 0, expAfter: 0, fullDelta: 0, expDelta: 0, timeBefore: null, timeAfter: null, dpsBefore: null, dpsAfter: null };
  }
  const dmgBefore = damagePerHit(beforeAtk, beforeDef), dmgAfter = damagePerHit(afterAtk, afterDef);
  const fullBefore = hitCount(beforeDef.hp, dmgBefore), fullAfter = hitCount(afterDef.hp, dmgAfter);
  const ow0 = oneWay(beforeAtk, beforeDef), ow1 = oneWay(afterAtk, afterDef);
  return {
    applicable: true, dmgBefore, dmgAfter, fullBefore, fullAfter, expBefore: ow0.hits, expAfter: ow1.hits,
    fullDelta: Number.isFinite(fullBefore) && Number.isFinite(fullAfter) ? fullAfter - fullBefore : 0,
    expDelta: Number.isFinite(ow0.hits) && Number.isFinite(ow1.hits) ? ow1.hits - ow0.hits : 0,
    timeBefore: ow0.time, timeAfter: ow1.time, dpsBefore: ow0.dps, dpsAfter: ow1.dps,
  };
}

function computeExchangeGain(attack: AuditHitDirection, defense: AuditHitDirection): number {
  if (!attack.applicable && !defense.applicable) return 0;
  const atkRatio = attack.applicable && attack.fullAfter > 0 && Number.isFinite(attack.fullBefore) && Number.isFinite(attack.fullAfter) ? attack.fullBefore / attack.fullAfter : 1;
  const defRatio = defense.applicable && defense.fullBefore > 0 && Number.isFinite(defense.fullBefore) && Number.isFinite(defense.fullAfter) ? defense.fullAfter / defense.fullBefore : 1;
  return defRatio * atkRatio - 1;
}

function buildSingleCostInfo(tech: Tech, civ: string, age: number, prices: SimResearchPricesData): AuditCostInfo {
  const q = quoteSimTechPrice(tech, civ, age, prices);
  return {
    state: q.state, cost: q.cost, baseCost: q.baseCost, total: q.cost === null ? null : roundCost(costSum(q.cost)),
    baseTotal: roundCost(costSum(q.baseCost)), time: tech.rt, reason: q.reason,
    unverifiedCount: q.cost === null ? 1 : 0, freeCount: q.state === 'free' ? 1 : 0,
  };
}

function buildChainCostInfo(avail: readonly SimTech[], chainIds: ReadonlySet<number>, civ: string, age: number, prices: SimResearchPricesData): AuditCostInfo {
  const s = summarizeSimResearch(avail, chainIds, civ, age, prices);
  return {
    state: s.unverifiedCount > 0 ? 'unverified' : s.allFree ? 'free' : s.discounted ? 'discounted' : 'normal',
    cost: s.unverifiedCount > 0 ? null : s.cost, baseCost: s.baseCost,
    total: s.unverifiedCount > 0 ? null : roundCost(costSum(s.cost)), baseTotal: roundCost(costSum(s.baseCost)),
    time: s.time, reason: s.unverifiedCount > 0 ? '部分前置科技研究费用未核实' : '', unverifiedCount: s.unverifiedCount, freeCount: s.freeCount,
  };
}

function computeBudgetInfo(requestedN: number, myP: number, myTc: number, oppQ: number, oppTc: number, researchTotal: number | null): AuditBudgetInfo {
  const isMyPair = myTc > 1;
  const clamped = clampInt(requestedN, 1, SIM2D_MAX_PER_SIDE);
  const effectiveN = isMyPair ? Math.max(myTc, Math.floor(clamped / myTc) * myTc) : clamped;
  const nAdjustedForPair = isMyPair && effectiveN !== clamped;
  const zeroCostBlocked: AuditBudgetInfo['zeroCostBlocked'] = myP <= EPS ? 'self' : oppQ <= EPS ? 'opp' : 'none';
  if (researchTotal === null || zeroCostBlocked !== 'none') {
    return { effectiveN, nAdjustedForPair, myTrainCount: myTc, oppTrainCount: oppTc, totalBudget: null, oppM: null, oppClampedMax: false, oppClampedMin: false, theoreticalK: null, theoreticalPairs: null, theoreticalRem: null, actualL: null, actualPairs: null, actualRem: null, cappedAtMax: false, zeroCostBlocked };
  }
  const myBatches = effectiveN / myTc, maxMyBatches = Math.floor(SIM2D_MAX_PER_SIDE / myTc);
  const totalBudget = roundCost(myBatches * myP + researchTotal);
  const kBatches = Math.floor((researchTotal + EPS) / myP);
  const lBatches = Math.min(kBatches, Math.max(0, maxMyBatches - myBatches));
  const rawOppBatches = Math.round(totalBudget / oppQ), maxOppBatches = Math.floor(SIM2D_MAX_PER_SIDE / oppTc);
  const oppBatches = Math.max(1, Math.min(maxOppBatches, rawOppBatches));
  return {
    effectiveN, nAdjustedForPair, myTrainCount: myTc, oppTrainCount: oppTc, totalBudget,
    oppM: oppBatches * oppTc, oppClampedMax: rawOppBatches > maxOppBatches, oppClampedMin: rawOppBatches < 1,
    theoreticalK: kBatches * myTc, theoreticalPairs: isMyPair ? kBatches : null, theoreticalRem: roundCost(Math.max(0, researchTotal - kBatches * myP)),
    actualL: lBatches * myTc, actualPairs: isMyPair ? lBatches : null, actualRem: roundCost(Math.max(0, researchTotal - lBatches * myP)),
    cappedAtMax: lBatches < kBatches, zeroCostBlocked: 'none',
  };
}

function buildAuditLinks(input: {
  ctx: SimContext; unitById: Record<number, Unit>; techById: Record<number, Tech>; state: SimReadyState;
  beforeIds: readonly number[]; afterIds: readonly number[]; afterFighter: Fighter; beforeFighter: Fighter;
  opp: Extract<ResolvedAuditOpponent, { status: 'ready' }>; budget: AuditBudgetInfo; pkApplicable: boolean;
}): AuditLinks {
  const { ctx, unitById, techById, state, beforeIds, afterIds, afterFighter, beforeFighter, opp, budget, pkApplicable } = input;
  if (!pkApplicable) return { pkApplicable: false, twoDTechHref: null, twoDExtraHref: null, twoDFallbackMessage: null, oneVOneHref: null, oneVOneDisabledReason: null };
  const myUnit = state.resolved.unit, oppUnit = opp.resolved.unit;
  const beforeSpec: SideSpec = { uid: myUnit.id, civ: state.civ, age: state.age, ageSet: true, techs: [...beforeIds] };
  const afterSpec: SideSpec = { uid: myUnit.id, civ: state.civ, age: state.age, ageSet: true, techs: [...afterIds] };
  const oppSpec: SideSpec = { uid: oppUnit.id, civ: opp.spec.civ, age: opp.spec.age, ageSet: true, techs: [...opp.selectedTechIds] };
  const relicCount = state.relicBonus && state.relics > 0 ? state.relics : 0;

  let twoDTechHref: string | null = null, twoDExtraHref: string | null = null, twoDFallbackMessage: string | null = null;
  const lossA = verifyDuelSideLosslessExport(ctx, unitById, techById, afterSpec);
  const lossB = verifyDuelSideLosslessExport(ctx, unitById, techById, oppSpec);
  if (!lossA.ok || !lossB.ok) {
    twoDFallbackMessage = lossA.reason ?? lossB.reason ?? '单位 PK 无法完整带入当前方案。';
  } else if (budget.oppM !== null && budget.zeroCostBlocked === 'none') {
    const elig1 = checkSim2dEligibility({ a: [{ uid: myUnit.id, count: budget.effectiveN, fighter: afterFighter }], b: [{ uid: oppUnit.id, count: budget.oppM, fighter: opp.fighter }] });
    if (elig1) twoDFallbackMessage = elig1.message;
    else {
      const p1 = new URLSearchParams({ a: fmtSide(afterSpec), b: fmtSide(oppSpec), m: 'n', na: String(budget.effectiveN), nb: String(budget.oppM) });
      if (relicCount > 0) p1.set('ra', String(relicCount));
      twoDTechHref = `/duel?${p1.toString()}`;
      if (budget.actualL !== null && budget.actualL >= 1) {
        const extraN = budget.effectiveN + budget.actualL;
        if (!checkSim2dEligibility({ a: [{ uid: myUnit.id, count: extraN, fighter: beforeFighter }], b: [{ uid: oppUnit.id, count: budget.oppM, fighter: opp.fighter }] })) {
          const p2 = new URLSearchParams({ a: fmtSide(beforeSpec), b: fmtSide(oppSpec), m: 'n', na: String(extraN), nb: String(budget.oppM) });
          if (relicCount > 0) p2.set('ra', String(relicCount));
          twoDExtraHref = `/duel?${p2.toString()}`;
        }
      }
    }
  }

  let oneVOneHref: string | null = null, oneVOneDisabledReason: string | null = null;
  if (isDuelExcludedUnit(myUnit.id) || isDuelExcludedUnit(state.resolved.owner.id) || isDuelExcludedUnit(oppUnit.id) || isDuelExcludedUnit(opp.resolved.owner.id)) {
    oneVOneDisabledReason = '该免费召唤单位在单位 PK 中不支持直接导出。';
  } else {
    const upBefore = upgradePlan(ctx, unitById, { uid: myUnit.id, civ: state.civ, age: state.age, techs: [...beforeIds], ...(relicCount > 0 ? { relics: relicCount } : {}) });
    const upAfter = upgradePlan(ctx, unitById, { uid: myUnit.id, civ: state.civ, age: state.age, techs: [...afterIds], ...(relicCount > 0 ? { relics: relicCount } : {}) });
    const upOpp = upgradePlan(ctx, unitById, { uid: oppUnit.id, civ: opp.spec.civ, age: opp.spec.age, techs: [...opp.selectedTechIds] });
    if (upBefore.ok && upAfter.ok && upOpp.ok) {
      const p = new URLSearchParams({ a: fmtSide(afterSpec), b: fmtSide(oppSpec), m: '1', base: fmtSide(beforeSpec), fixed: fmtSide(oppSpec), basev: '188329' });
      if (relicCount > 0) { p.set('ra', String(relicCount)); p.set('baser', String(relicCount)); }
      oneVOneHref = `/duel?${p.toString()}`;
    } else {
      oneVOneDisabledReason = !upAfter.ok ? `我方升级后：${upAfter.reason}` : !upBefore.ok ? `我方基准：${upBefore.reason}` : !upOpp.ok ? `对手配置：${upOpp.reason}` : '1v1 升级对比不支持这项科技。';
    }
  }
  return { pkApplicable: true, twoDTechHref, twoDExtraHref, twoDFallbackMessage, oneVOneHref, oneVOneDisabledReason };
}

export function runSimTechAudit(input: {
  ctx: SimContext; unitById: Record<number, Unit>; techById: Record<number, Tech>; buildingById?: Readonly<Record<number, { zh: string }>>;
  state: SimReadyState; opponent: Extract<ResolvedAuditOpponent, { status: 'ready' }>; requestedN?: number; prices?: SimResearchPricesData;
}): AuditResult {
  const { ctx, unitById, techById, buildingById, state, opponent, requestedN = 20, prices = SIM_RESEARCH_PRICES } = input;
  const myUnit = state.resolved.unit, myOwner = state.resolved.owner;
  const myAvail = mergeSimCostTechs(simTechs(ctx, myUnit, state.civ), state.costTechs);
  const myAvailIds = new Set(myAvail.map((x) => x.t.id));
  const myCostIds = new Set(state.costTechs.map((x) => x.tech.id));
  const myUnmodeledIds = applicableUnmodeledTechIds(myAvail, myUnit.id, myUnit.combatAbility ?? 0, myUnit.chargeType ?? 0, myUnit.cls);
  const myRelics = state.relicBonus ? state.relics : 0;
  const myBaseSel = new Set(state.sel);
  const myStats = simulate(ctx, myUnit, state.civ, state.age, myBaseSel, new Set(), undefined, myRelics);
  const myEff = quoteEffectiveUnit(ctx, myOwner, state.civ, state.age, myBaseSel, myAvailIds, unitById);
  const myFighter = buildAuditFighter(myUnit, state.civ, state.age, myBaseSel, selectedTechObjects(myAvail, myBaseSel, myEff.costTechs), myStats, myEff.cost);
  const myCanAttack = fighterCanAttack(myFighter), oppCanAttack = fighterCanAttack(opponent.fighter);
  const myTc = myEff.trainCount;
  const clampedReq = clampInt(requestedN, 1, SIM2D_MAX_PER_SIDE);
  const effectiveN = myTc > 1 ? Math.max(myTc, Math.floor(clampedReq / myTc) * myTc) : clampedReq;
  const beforeIds = [...myBaseSel].sort((a, b) => a - b);

  const seen = new Set<number>();
  const candidates: { tech: Tech; catalogIndex: number }[] = [];
  myAvail.forEach((item, catalogIndex) => {
    if (seen.has(item.t.id) || myBaseSel.has(item.t.id) || militaryTechAge(state.civ, item.t.id, item.t.age) > state.age) return;
    seen.add(item.t.id);
    candidates.push({ tech: item.t, catalogIndex });
  });

  const directRows: AuditTechRow[] = [];
  const prereqRows: AuditPrereqChainRow[] = [];
  const evalSide = (sel: ReadonlySet<number>) => {
    const s = simulate(ctx, myUnit, state.civ, state.age, sel, new Set(), undefined, myRelics);
    const e = quoteEffectiveUnit(ctx, myOwner, state.civ, state.age, sel, myAvailIds, unitById);
    return buildAuditFighter(myUnit, state.civ, state.age, sel, selectedTechObjects(myAvail, sel, e.costTechs), s, e.cost);
  };
  const flagsOf = (atk: AuditHitDirection, def: AuditHitDirection) => ({
    fullImproved: (atk.applicable && atk.fullDelta < 0) || (def.applicable && def.fullDelta > 0),
    expectedImproved: (atk.applicable && atk.expDelta < 0) || (def.applicable && def.expDelta > 0),
    fullUnchanged: (!atk.applicable || atk.fullDelta === 0) && (!def.applicable || def.fullDelta === 0),
    expectedUnchanged: (!atk.applicable || atk.expDelta === 0) && (!def.applicable || def.expDelta === 0),
  });

  const auditSelectablePool = new Set<number>([...state.selectableAll, ...myUnmodeledIds]);
  for (const { tech, catalogIndex } of candidates) {
    const missingPrereqs = prereqChain(tech, techById).filter((p) => auditSelectablePool.has(p.id) && !myBaseSel.has(p.id)).reverse();
    const signals = inspectAuditTechSignals({ tech, myUnit, myOwner, myCiv: state.civ, myAge: state.age, costTechIds: myCostIds, scopedUnmodeledIds: myUnmodeledIds, techById, buildingById });
    if (missingPrereqs.length === 0) {
      const nextSel = new Set(myBaseSel); nextSel.add(tech.id);
      const afterFighter = evalSide(nextSel);
      const attack = measureDirection(myFighter, opponent.fighter, afterFighter, opponent.fighter);
      const defense = measureDirection(opponent.fighter, myFighter, opponent.fighter, afterFighter);
      const exchangeGain = computeExchangeGain(attack, defense);
      const classification = classifyAuditTech({ signals, myCanAttack, oppCanAttack, ...flagsOf(attack, defense), exchangeGain });
      const cost = buildSingleCostInfo(tech, state.civ, state.age, prices);
      const roiPer100 = cost.total === null || cost.total === 0 ? null : (100 * exchangeGain) / (cost.total / 100);
      const budget = computeBudgetInfo(effectiveN, myEff.total, myTc, opponent.unitTotalCost, opponent.trainCount, cost.total);
      const links = buildAuditLinks({ ctx, unitById, techById, state, beforeIds, afterIds: [...nextSel].sort((a, b) => a - b), afterFighter, beforeFighter: myFighter, opp: opponent, budget, pkApplicable: classification.pkApplicable });
      directRows.push({ tech, catalogIndex, classification, cost, attack, defense, exchangeGain, roiPer100, budget, links });
    } else {
      const preIds = missingPrereqs.map((p) => p.id);
      const preFighter = evalSide(new Set([...myBaseSel, ...preIds]));
      const fullFighter = evalSide(new Set([...myBaseSel, ...preIds, tech.id]));
      const chainAttack = measureDirection(myFighter, opponent.fighter, fullFighter, opponent.fighter);
      const chainDefense = measureDirection(opponent.fighter, myFighter, opponent.fighter, fullFighter);
      const marginalAttack = measureDirection(preFighter, opponent.fighter, fullFighter, opponent.fighter);
      const marginalDefense = measureDirection(opponent.fighter, preFighter, opponent.fighter, fullFighter);
      const marginalExchangeGain = computeExchangeGain(marginalAttack, marginalDefense);
      prereqRows.push({
        tech, catalogIndex, missingPrereqs,
        chainCost: buildChainCostInfo(myAvail, new Set([...preIds, tech.id]), state.civ, state.age, prices),
        chainAttack, chainDefense, chainExchangeGain: computeExchangeGain(chainAttack, chainDefense),
        marginalCost: buildSingleCostInfo(tech, state.civ, state.age, prices),
        marginalAttack, marginalDefense, marginalExchangeGain,
        marginalClassification: classifyAuditTech({ signals, myCanAttack, oppCanAttack, ...flagsOf(marginalAttack, marginalDefense), exchangeGain: marginalExchangeGain }),
        isMusketeerArmorNote: (tech.id === 212 || tech.id === 219) && preIds.includes(211) && chainDefense.fullDelta === 1 && marginalDefense.fullDelta === 0 && myUnit.id === 5 && opponent.resolved.unit.id === 567,
      });
    }
  }

  const upgrade = directRows.filter((r) => r.classification.bucket === 'upgrade').sort((a, b) => {
    const cmpFree = (a.cost.total === 0 ? 0 : 1) - (b.cost.total === 0 ? 0 : 1);
    if (cmpFree !== 0) return cmpFree;
    const cmpExp = (a.classification.onlyExpectedGain ? 1 : 0) - (b.classification.onlyExpectedGain ? 1 : 0);
    if (cmpExp !== 0) return cmpExp;
    const cmpUnv = (a.cost.total === null ? 1 : 0) - (b.cost.total === null ? 1 : 0);
    if (cmpUnv !== 0) return cmpUnv;
    if (a.roiPer100 !== null && b.roiPer100 !== null && Math.abs(b.roiPer100 - a.roiPer100) > EPS) return b.roiPer100 - a.roiPer100;
    return a.catalogIndex - b.catalogIndex;
  });
  const trap = directRows.filter((r) => r.classification.bucket === 'trap').sort((a, b) => {
    const cmpUnv = (a.cost.total === null ? 1 : 0) - (b.cost.total === null ? 1 : 0);
    if (cmpUnv !== 0) return cmpUnv;
    if (a.cost.total !== null && b.cost.total !== null && Math.abs(b.cost.total - a.cost.total) > EPS) return b.cost.total - a.cost.total;
    return a.catalogIndex - b.catalogIndex;
  });

  return {
    myUnit, myOwner, myCiv: state.civ, myAge: state.age, myStats,
    myEffectiveCost: myEff.cost, myUnitTotalCost: myEff.total, myTrainCount: myTc,
    myIsSubform: state.resolved.isSubform, myIsCostEstimate: myEff.isEstimate, myIsZeroCost: myEff.isZeroCost,
    myCanAttack, oppCanAttack, bothNoAttack: !myCanAttack && !oppCanAttack, requestedN, effectiveN, opp: opponent,
    directRows,
    buckets: {
      upgrade, trap,
      other: directRows.filter((r) => r.classification.bucket === 'other').sort((a, b) => a.catalogIndex - b.catalogIndex),
      special: directRows.filter((r) => r.classification.bucket === 'special').sort((a, b) => a.catalogIndex - b.catalogIndex),
    },
    prereqRows, totalCandidateCount: candidates.length,
  };
}
