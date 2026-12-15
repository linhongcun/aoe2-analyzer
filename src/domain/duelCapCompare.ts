/**
 * issue 2154：单兵种群战超 2D 单侧上限时的最高合法边界档与同模型快速解析对照。
 * 纯同步领域计算；只调用既有 groupFight，绝不启动或伪装 2D 仿真。
 */
import { FIGHT_CAP } from './contactValidate';
import type { KiteOptions } from './contactKite';
import { costSum, groupFight, type GroupOutcome, type GroupResult } from './duel';
import { resolveSideBudgetCount } from './duelBudget';
import type { Fighter } from './duelFighter';
import { checkSim2dEligibility } from './sim2d/eligibility';
import { SIM2D_MAX_PER_SIDE, type Sim2dFormation, type Sim2dTerrain } from './sim2d/types';
import type { Cost } from './types';
import { fit2dWeightedBudget, WEIGHTED_BUDGET_MAX, WEIGHTED_BUDGET_MIN } from './weightedCost';

const EPS = 1e-9;

export type DuelCapMode = 'n' | 'r' | 'w' | 't';

export interface DuelCapSideInput {
  readonly fighter: Fighter;
  readonly cost: Cost;
  /** 等采集时间模式下整批训练秒数；其余模式可为 0。 */
  readonly unitSec: number;
  readonly trainCount: number;
  /** 当前配置换算后的实际派出人数。 */
  readonly count: number;
}

export interface DuelCapPatch {
  readonly na?: number;
  readonly nb?: number;
  readonly bud?: number;
  readonly vil?: number;
  readonly min?: number;
}

export interface DuelCapFitInput {
  readonly mode: DuelCapMode;
  readonly a: DuelCapSideInput;
  readonly b: DuelCapSideInput;
  readonly bud: number;
  readonly vils: number;
  readonly mins: number;
  readonly formation?: Sim2dFormation;
  readonly terrain?: Sim2dTerrain;
}

export type DuelCapUnavailableReason = 'zero-side' | 'not-2d-eligible';

export interface DuelCapGearValid {
  readonly status: 'valid';
  readonly mode: DuelCapMode;
  readonly currentA: number;
  readonly currentB: number;
  readonly refA: number;
  readonly refB: number;
  readonly patch: DuelCapPatch;
  readonly currentBud: number;
  readonly currentVils: number;
  readonly currentMins: number;
  readonly fitBud?: number;
  readonly fitVils?: number;
  readonly fitMins?: number;
}

export interface DuelCapGearUnavailable {
  readonly status: 'unavailable';
  readonly mode: DuelCapMode;
  readonly currentA: number;
  readonly currentB: number;
  readonly reason: DuelCapUnavailableReason;
}

export type DuelCapGear = DuelCapGearValid | DuelCapGearUnavailable;

export type DuelCapTrend =
  | {
      readonly kind: 'same-winner';
      readonly winner: 'a' | 'b';
      readonly refAlive: number;
      readonly currentAlive: number;
      readonly diff: number;
    }
  | {
      readonly kind: 'winner-flip';
      readonly from: 'a' | 'b';
      readonly to: 'a' | 'b';
      readonly refAlive: number;
      readonly currentAlive: number;
    }
  | {
      readonly kind: 'stopped';
      readonly refStatus: GroupOutcome['status'];
      readonly currentStatus: GroupOutcome['status'];
      readonly sameStatus: boolean;
    };

export type DuelCapComparison =
  | {
      readonly status: 'ok';
      readonly gear: DuelCapGearValid;
      readonly reference: GroupOutcome;
      readonly current: GroupOutcome;
      readonly trend: DuelCapTrend;
    }
  | {
      readonly status: 'unavailable';
      readonly reason: DuelCapUnavailableReason | 'reference-error';
      readonly gear?: DuelCapGearValid;
    };

function clampBudget(v: number): number {
  return Math.min(WEIGHTED_BUDGET_MAX, Math.max(WEIGHTED_BUDGET_MIN, v));
}

function validPositiveCount(v: number): boolean {
  return Number.isInteger(v) && v >= 1;
}

function batchCap(trainCount: number, cap = SIM2D_MAX_PER_SIDE): number {
  const tc = Number.isInteger(trainCount) && trainCount > 1 ? trainCount : 1;
  return Math.floor(cap / tc);
}

function usableCost(cost: Cost): number | null {
  const unitCost = costSum(cost);
  return Number.isFinite(unitCost) && unitCost > EPS ? unitCost : null;
}

/**
 * 纯总资源口径的最高整数边界预算：按每方完整批次总价的较低者上取整，再钳位到既有预算范围。
 * 不使用按人数比例缩放的虚假预算；成对训练也始终购买完整批次。
 */
export function fit2dRawBudget(costA: Cost, trainCountA: number, costB: Cost, trainCountB: number, cap = SIM2D_MAX_PER_SIDE): number | null {
  const sides = [
    { cost: usableCost(costA), batches: batchCap(trainCountA, cap) },
    { cost: usableCost(costB), batches: batchCap(trainCountB, cap) },
  ];
  if (sides.some((s) => s.cost === null || s.batches < 1)) return null;
  const fullBudgets = sides.map((s) => Math.ceil(s.batches * s.cost! - EPS));
  let budget = Math.min(...fullBudgets);
  while (budget > WEIGHTED_BUDGET_MIN && sides.some((s) => Math.floor((budget + EPS) / s.cost!) > s.batches)) budget -= 1;
  // 最低输入预算是 100；若收紧后仍低于 100，说明输入范围内不存在合法满编边界档。
  if (budget < WEIGHTED_BUDGET_MIN) return null;
  return clampBudget(budget);
}

interface TimeSideFit {
  readonly unitSec: number;
  readonly batches: number;
}

function timeSideFit(unitSec: number, trainCount: number, cap = SIM2D_MAX_PER_SIDE): TimeSideFit | null {
  const batches = batchCap(trainCount, cap);
  if (!Number.isFinite(unitSec) || unitSec <= EPS || batches < 1) return null;
  return { unitSec, batches };
}

function resolveTimeCount(cost: Cost, unitSec: number, vils: number, mins: number, trainCount: number): number | null {
  const res = resolveSideBudgetCount('t', cost, unitSec, { bud: WEIGHTED_BUDGET_MIN, vils, mins }, trainCount);
  return res.count;
}

function timeCountsValid(
  a: Pick<DuelCapSideInput, 'cost' | 'unitSec' | 'trainCount'>,
  b: Pick<DuelCapSideInput, 'cost' | 'unitSec' | 'trainCount'>,
  vils: number,
  mins: number,
  cap: number,
): [number, number] | null {
  const countA = resolveTimeCount(a.cost, a.unitSec, vils, mins, a.trainCount);
  const countB = resolveTimeCount(b.cost, b.unitSec, vils, mins, b.trainCount);
  if (!validPositiveCount(countA ?? NaN) || !validPositiveCount(countB ?? NaN) || countA! > cap || countB! > cap) return null;
  return [countA!, countB!];
}

/**
 * 等采集时间最高合法档：优先固定分钟下调村民；若 1 村民仍超限，再固定 1 村民下调分钟。
 * 阈值使用下一批次所需村民分钟数，并用 resolveSideBudgetCount 做最终精确核验。
 */
export function fit2dGatherTime(
  a: Pick<DuelCapSideInput, 'cost' | 'unitSec' | 'trainCount'>,
  b: Pick<DuelCapSideInput, 'cost' | 'unitSec' | 'trainCount'>,
  vils: number,
  mins: number,
  cap = SIM2D_MAX_PER_SIDE,
): { vils: number; mins: number } | null {
  const sideA = timeSideFit(a.unitSec, a.trainCount, cap);
  const sideB = timeSideFit(b.unitSec, b.trainCount, cap);
  if (!sideA || !sideB) return null;
  const sides = [sideA, sideB];
  const curVils = Math.max(1, Math.floor(vils));
  const curMins = Math.max(1, Math.floor(mins));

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

function resolveBudgetCounts(input: DuelCapFitInput, mode: 'r' | 'w' | 't', bud: number, vils: number, mins: number): [number, number] | null {
  const budget = { bud, vils, mins };
  const countA = resolveSideBudgetCount(mode, input.a.cost, input.a.unitSec, budget, input.a.trainCount).count;
  const countB = resolveSideBudgetCount(mode, input.b.cost, input.b.unitSec, budget, input.b.trainCount).count;
  return validPositiveCount(countA ?? NaN) && validPositiveCount(countB ?? NaN) ? [countA!, countB!] : null;
}

/** 计算最高可进入 2D 上限边界档；未超限时返回 null，合法档不可用或缩减后仍不适合 2D 时返回不可用原因。 */
export function fitDuelCapGear(input: DuelCapFitInput, cap = SIM2D_MAX_PER_SIDE): DuelCapGear | null {
  const currentA = input.a.count;
  const currentB = input.b.count;
  if (!validPositiveCount(currentA) || !validPositiveCount(currentB)) return null;
  if (currentA <= cap && currentB <= cap) return null;

  let refA = 0;
  let refB = 0;
  let patch: DuelCapPatch = {};
  let fitBud: number | undefined;
  let fitVils: number | undefined;
  let fitMins: number | undefined;
  let zeroSide = false;
  let stillOverCap = false;

  if (input.mode === 'n') {
    refA = Math.min(currentA, cap);
    refB = Math.min(currentB, cap);
    patch = { na: refA, nb: refB };
  } else if (input.mode === 'r' || input.mode === 'w') {
    const fitted =
      input.mode === 'r'
        ? fit2dRawBudget(input.a.cost, input.a.trainCount, input.b.cost, input.b.trainCount, cap)
        : fit2dWeightedBudget(input.a.cost, input.a.trainCount, input.b.cost, input.b.trainCount, cap);
    if (fitted === null) zeroSide = true;
    else {
      fitBud = fitted;
      const counts = resolveBudgetCounts(input, input.mode, fitted, input.vils, input.mins);
      if (!counts) zeroSide = true;
      else if (counts.some((n) => n > cap)) stillOverCap = true;
      else [refA, refB] = counts;
      patch = { bud: fitted };
    }
  } else {
    const fitted = fit2dGatherTime(input.a, input.b, input.vils, input.mins, cap);
    if (!fitted) zeroSide = true;
    else {
      fitVils = fitted.vils;
      fitMins = fitted.mins;
      const counts = timeCountsValid(input.a, input.b, fitted.vils, fitted.mins, cap);
      if (!counts) zeroSide = true;
      else [refA, refB] = counts;
      patch = fitted.mins === input.mins ? { vil: fitted.vils } : { vil: 1, min: fitted.mins };
    }
  }

  if (zeroSide || !validPositiveCount(refA) || !validPositiveCount(refB)) {
    return { status: 'unavailable', mode: input.mode, currentA, currentB, reason: 'zero-side' };
  }
  if (stillOverCap || refA > cap || refB > cap) {
    return { status: 'unavailable', mode: input.mode, currentA, currentB, reason: 'not-2d-eligible' };
  }

  const eligibility = checkSim2dEligibility({
    a: [{ uid: 1, count: refA, fighter: input.a.fighter }],
    b: [{ uid: 1, count: refB, fighter: input.b.fighter }],
    options: {
      ...(input.formation ? { formation: input.formation } : {}),
      ...(input.terrain ? { terrain: input.terrain } : {}),
    },
  });
  if (eligibility) return { status: 'unavailable', mode: input.mode, currentA, currentB, reason: 'not-2d-eligible' };

  return {
    status: 'valid',
    mode: input.mode,
    currentA,
    currentB,
    refA,
    refB,
    patch,
    currentBud: input.bud,
    currentVils: input.vils,
    currentMins: input.mins,
    ...(fitBud !== undefined ? { fitBud } : {}),
    ...(fitVils !== undefined ? { fitVils } : {}),
    ...(fitMins !== undefined ? { fitMins } : {}),
  };
}

/** 同模型两档趋势；停止态只报告状态，不虚构胜方或获益方向。 */
export function summarizeDuelCapTrend(reference: GroupOutcome, current: GroupOutcome): DuelCapTrend {
  if (
    reference.status === 'win' &&
    current.status === 'win' &&
    (reference.winner === 'a' || reference.winner === 'b') &&
    (current.winner === 'a' || current.winner === 'b')
  ) {
    const refAlive = reference.winner === 'a' ? reference.aAlive : reference.bAlive;
    const currentAlive = current.winner === 'a' ? current.aAlive : current.bAlive;
    if (reference.winner === current.winner) {
      return { kind: 'same-winner', winner: current.winner, refAlive, currentAlive, diff: currentAlive - refAlive };
    }
    return { kind: 'winner-flip', from: reference.winner, to: current.winner, refAlive, currentAlive };
  }
  return { kind: 'stopped', refStatus: reference.status, currentStatus: current.status, sameStatus: reference.status === current.status };
}

/**
 * 用当前已经算出的快速解析结果和同步参照档组成同模型对照。
 * fight 参数仅供单测核对调用次数与拉扯入参；生产调用始终使用既有 groupFight。
 */
export function buildDuelCapComparison(
  input: DuelCapFitInput & { readonly current: GroupResult; readonly kite?: KiteOptions },
  fight: typeof groupFight = groupFight,
): DuelCapComparison | null {
  if (input.current.status === 'error') return null;
  if (input.a.count > FIGHT_CAP || input.b.count > FIGHT_CAP) return null;
  const gear = fitDuelCapGear(input);
  if (!gear) return null;
  if (gear.status === 'unavailable') return { status: 'unavailable', reason: gear.reason };
  const reference = fight(input.a.fighter, gear.refA, input.b.fighter, gear.refB, {
    recordReplay: false,
    ...(input.kite ? { kite: input.kite } : {}),
  });
  if (reference.status === 'error') return { status: 'unavailable', reason: 'reference-error', gear };
  return { status: 'ok', gear, reference, current: input.current, trend: summarizeDuelCapTrend(reference, input.current) };
}
