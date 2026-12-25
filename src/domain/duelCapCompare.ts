/** 单兵种群战超 2D 单侧上限时的最高合法边界档与同模型快速解析对照（纯同步领域计算，只调用既有 groupFight）。 */
import type { KiteOptions } from './contactKite';
import { FIGHT_CAP } from './contactValidate';
import { costSum, groupFight, type GroupOutcome, type GroupResult } from './duel';
import { resolveSideBudgetCount } from './duelBudget';
import type { Fighter } from './duelFighter';
import { clamp } from './shared/formatNumbers';
import { checkSim2dEligibility } from './sim2d/eligibility';
import { SIM2D_MAX_PER_SIDE, type Sim2dFormation, type Sim2dTerrain } from './sim2d/types';
import type { Cost } from './types';
import { fit2dWeightedBudget, WEIGHTED_BUDGET_MAX, WEIGHTED_BUDGET_MIN } from './weightedCost';

const EPS = 1e-9;

export type DuelCapMode = 'n' | 'r' | 'w' | 't';
export interface DuelCapSideInput {
  readonly fighter: Fighter; readonly cost: Cost; readonly unitSec: number; readonly trainCount: number; readonly count: number;
}
export interface DuelCapPatch { readonly na?: number; readonly nb?: number; readonly bud?: number; readonly vil?: number; readonly min?: number; }
export interface DuelCapFitInput {
  readonly mode: DuelCapMode; readonly a: DuelCapSideInput; readonly b: DuelCapSideInput;
  readonly bud: number; readonly vils: number; readonly mins: number;
  readonly formation?: Sim2dFormation; readonly formationA?: Sim2dFormation; readonly formationB?: Sim2dFormation; readonly terrain?: Sim2dTerrain;
}
export type DuelCapUnavailableReason = 'zero-side' | 'not-2d-eligible';

export interface DuelCapGearValid {
  readonly status: 'valid'; readonly mode: DuelCapMode; readonly currentA: number; readonly currentB: number;
  readonly refA: number; readonly refB: number; readonly patch: DuelCapPatch;
  readonly currentBud: number; readonly currentVils: number; readonly currentMins: number;
  readonly fitBud?: number; readonly fitVils?: number; readonly fitMins?: number;
}
export interface DuelCapGearUnavailable {
  readonly status: 'unavailable'; readonly mode: DuelCapMode; readonly currentA: number; readonly currentB: number;
  readonly reason: DuelCapUnavailableReason;
}
export type DuelCapGear = DuelCapGearValid | DuelCapGearUnavailable;

export type DuelCapTrend =
  | { readonly kind: 'same-winner'; readonly winner: 'a' | 'b'; readonly refAlive: number; readonly currentAlive: number; readonly diff: number }
  | { readonly kind: 'winner-flip'; readonly from: 'a' | 'b'; readonly to: 'a' | 'b'; readonly refAlive: number; readonly currentAlive: number }
  | { readonly kind: 'stopped'; readonly refStatus: GroupOutcome['status']; readonly currentStatus: GroupOutcome['status']; readonly sameStatus: boolean };

export type DuelCapComparison =
  | { readonly status: 'ok'; readonly gear: DuelCapGearValid; readonly reference: GroupOutcome; readonly current: GroupOutcome; readonly trend: DuelCapTrend }
  | { readonly status: 'unavailable'; readonly reason: DuelCapUnavailableReason | 'reference-error'; readonly gear?: DuelCapGearValid };

const validPos = (v: number) => Number.isInteger(v) && v >= 1;
const batchCap = (trainCount: number, cap = SIM2D_MAX_PER_SIDE) => Math.floor(cap / (Number.isInteger(trainCount) && trainCount > 1 ? trainCount : 1));
const usableCost = (cost: Cost) => { const c = costSum(cost); return Number.isFinite(c) && c > EPS ? c : null; };

/** 纯总资源口径的最高整数边界预算：按每方完整批次总价的较低者上取整，再钳位到既有预算范围。 */
export function fit2dRawBudget(costA: Cost, trainCountA: number, costB: Cost, trainCountB: number, cap = SIM2D_MAX_PER_SIDE): number | null {
  const sides = [{ cost: usableCost(costA), batches: batchCap(trainCountA, cap) }, { cost: usableCost(costB), batches: batchCap(trainCountB, cap) }];
  if (sides.some((s) => s.cost === null || s.batches < 1)) return null;
  let budget = Math.min(...sides.map((s) => Math.ceil(s.batches * s.cost! - EPS)));
  while (budget > WEIGHTED_BUDGET_MIN && sides.some((s) => Math.floor((budget + EPS) / s.cost!) > s.batches)) budget -= 1;
  return budget < WEIGHTED_BUDGET_MIN ? null : clamp(budget, WEIGHTED_BUDGET_MIN, WEIGHTED_BUDGET_MAX);
}

type TimeSide = Pick<DuelCapSideInput, 'cost' | 'unitSec' | 'trainCount'>;

function timeCountsValid(a: TimeSide, b: TimeSide, vils: number, mins: number, cap: number): [number, number] | null {
  const bud = { bud: WEIGHTED_BUDGET_MIN, vils, mins };
  const cA = resolveSideBudgetCount('t', a.cost, a.unitSec, bud, a.trainCount).count;
  const cB = resolveSideBudgetCount('t', b.cost, b.unitSec, bud, b.trainCount).count;
  return validPos(cA ?? NaN) && validPos(cB ?? NaN) && cA! <= cap && cB! <= cap ? [cA!, cB!] : null;
}

/** 等采集时间最高合法档：优先固定分钟下调村民；若 1 村民仍超限，再固定 1 村民下调分钟。 */
export function fit2dGatherTime(a: TimeSide, b: TimeSide, vils: number, mins: number, cap = SIM2D_MAX_PER_SIDE): { vils: number; mins: number } | null {
  const fitSide = (s: TimeSide) => { const batches = batchCap(s.trainCount, cap); return Number.isFinite(s.unitSec) && s.unitSec > EPS && batches >= 1 ? { unitSec: s.unitSec, batches } : null; };
  const sA = fitSide(a), sB = fitSide(b);
  if (!sA || !sB) return null;
  const sides = [sA, sB], curVils = Math.max(1, Math.floor(vils)), curMins = Math.max(1, Math.floor(mins));

  const maxVils = Math.min(curVils, ...sides.map((s) => Math.ceil(((s.batches + 1 - EPS) * s.unitSec) / 60 / curMins) - 1));
  if (maxVils >= 1) {
    let fitVils = maxVils;
    while (fitVils > 1 && !timeCountsValid(a, b, fitVils, curMins, cap)) fitVils -= 1;
    if (timeCountsValid(a, b, fitVils, curMins, cap)) return { vils: fitVils, mins: curMins };
  }
  const maxMins = Math.min(curMins, ...sides.map((s) => Math.ceil(((s.batches + 1 - EPS) * s.unitSec) / 60) - 1));
  if (maxMins < 1) return null;
  let fitMins = maxMins;
  while (fitMins > 1 && !timeCountsValid(a, b, 1, fitMins, cap)) fitMins -= 1;
  return timeCountsValid(a, b, 1, fitMins, cap) ? { vils: 1, mins: fitMins } : null;
}

/** 计算最高可进入 2D 上限边界档；未超限时返回 null，合法档不可用或缩减后仍不适合 2D 时返回不可用原因。 */
export function fitDuelCapGear(input: DuelCapFitInput, cap = SIM2D_MAX_PER_SIDE): DuelCapGear | null {
  const currentA = input.a.count, currentB = input.b.count;
  if (!validPos(currentA) || !validPos(currentB) || (currentA <= cap && currentB <= cap)) return null;
  const unavail = (reason: DuelCapUnavailableReason): DuelCapGearUnavailable => ({ status: 'unavailable', mode: input.mode, currentA, currentB, reason });

  let refA: number, refB: number, patch: DuelCapPatch;
  let fitBud: number | undefined, fitVils: number | undefined, fitMins: number | undefined;

  if (input.mode === 'n') {
    refA = Math.min(currentA, cap); refB = Math.min(currentB, cap); patch = { na: refA, nb: refB };
  } else if (input.mode === 'r' || input.mode === 'w') {
    const fitted = input.mode === 'r'
      ? fit2dRawBudget(input.a.cost, input.a.trainCount, input.b.cost, input.b.trainCount, cap)
      : fit2dWeightedBudget(input.a.cost, input.a.trainCount, input.b.cost, input.b.trainCount, cap);
    if (fitted === null) return unavail('zero-side');
    fitBud = fitted; patch = { bud: fitted };
    const bud = { bud: fitted, vils: input.vils, mins: input.mins };
    const cA = resolveSideBudgetCount(input.mode, input.a.cost, input.a.unitSec, bud, input.a.trainCount).count;
    const cB = resolveSideBudgetCount(input.mode, input.b.cost, input.b.unitSec, bud, input.b.trainCount).count;
    if (!validPos(cA ?? NaN) || !validPos(cB ?? NaN)) return unavail('zero-side');
    if (cA! > cap || cB! > cap) return unavail('not-2d-eligible');
    refA = cA!; refB = cB!;
  } else {
    const fitted = fit2dGatherTime(input.a, input.b, input.vils, input.mins, cap);
    const counts = fitted ? timeCountsValid(input.a, input.b, fitted.vils, fitted.mins, cap) : null;
    if (!fitted || !counts) return unavail('zero-side');
    fitVils = fitted.vils; fitMins = fitted.mins; [refA, refB] = counts;
    patch = fitted.mins === input.mins ? { vil: fitted.vils } : { vil: 1, min: fitted.mins };
  }

  if (!validPos(refA) || !validPos(refB)) return unavail('zero-side');
  if (refA > cap || refB > cap) return unavail('not-2d-eligible');
  const eligibility = checkSim2dEligibility({
    a: [{ uid: 1, count: refA, fighter: input.a.fighter }], b: [{ uid: 1, count: refB, fighter: input.b.fighter }],
    options: {
      ...(input.formation ? { formation: input.formation } : {}),
      ...(input.formationA ? { formationA: input.formationA } : {}),
      ...(input.formationB ? { formationB: input.formationB } : {}),
      ...(input.terrain ? { terrain: input.terrain } : {}),
    },
  });
  if (eligibility) return unavail('not-2d-eligible');

  return {
    status: 'valid', mode: input.mode, currentA, currentB, refA, refB, patch,
    currentBud: input.bud, currentVils: input.vils, currentMins: input.mins,
    ...(fitBud !== undefined ? { fitBud } : {}), ...(fitVils !== undefined ? { fitVils } : {}), ...(fitMins !== undefined ? { fitMins } : {}),
  };
}

/** 同模型两档趋势；停止态只报告状态，不虚构胜方或获益方向。 */
export function summarizeDuelCapTrend(reference: GroupOutcome, current: GroupOutcome): DuelCapTrend {
  if (reference.status === 'win' && current.status === 'win' && (reference.winner === 'a' || reference.winner === 'b') && (current.winner === 'a' || current.winner === 'b')) {
    const refAlive = reference.winner === 'a' ? reference.aAlive : reference.bAlive;
    const currentAlive = current.winner === 'a' ? current.aAlive : current.bAlive;
    return reference.winner === current.winner
      ? { kind: 'same-winner', winner: current.winner, refAlive, currentAlive, diff: currentAlive - refAlive }
      : { kind: 'winner-flip', from: reference.winner, to: current.winner, refAlive, currentAlive };
  }
  return { kind: 'stopped', refStatus: reference.status, currentStatus: current.status, sameStatus: reference.status === current.status };
}

/** 用当前已经算出的快速解析结果和同步参照档组成同模型对照。 */
export function buildDuelCapComparison(
  input: DuelCapFitInput & { readonly current: GroupResult; readonly kite?: KiteOptions },
  fight: typeof groupFight = groupFight,
): DuelCapComparison | null {
  if (input.current.status === 'error' || input.a.count > FIGHT_CAP || input.b.count > FIGHT_CAP) return null;
  const gear = fitDuelCapGear(input);
  if (!gear) return null;
  if (gear.status === 'unavailable') return { status: 'unavailable', reason: gear.reason };
  const reference = fight(input.a.fighter, gear.refA, input.b.fighter, gear.refB, { recordReplay: false, ...(input.kite ? { kite: input.kite } : {}) });
  if (reference.status === 'error') return { status: 'unavailable', reason: 'reference-error', gear };
  return { status: 'ok', gear, reference, current: input.current, trend: summarizeDuelCapTrend(reference, input.current) };
}
