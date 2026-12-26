/**
 * issue 2015：单局阵营摘要与多局批跑统计汇总（供 engine.ts 与 worker.ts 共用）。
 */
import type { Cost } from '../types';
import { augmentBatchSampleWithBuildings, augmentBatchSummaryWithBuildings } from './buildingSummary';
import { createMutableCombatBreakdown, snapshotCombatBreakdown, type MutableCombatBreakdown } from './combatMeleeBlast';
import { costSum } from './formation';
import type { KiteSideState } from './steering';
import {
  SIM2D_ENGINE_VERSION,
  type Sim2dBatchSample,
  type Sim2dBatchSummary,
  type Sim2dCostBreakdown,
  type Sim2dRowInput,
  type Sim2dRowSummary,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSideSummary,
  type Sim2dSummary,
} from './types';

export interface RowCombatStats {
  damageDealt: number;
  friendlyFireDamage: number;
  friendlyFireKills: number;
  shotsFired: number;
  shotsHit: number;
  strayHits: number;
  combatBreakdown: MutableCombatBreakdown;
}

export function createEmptyRowCombatStats(): RowCombatStats {
  return {
    damageDealt: 0,
    friendlyFireDamage: 0,
    friendlyFireKills: 0,
    shotsFired: 0,
    shotsHit: 0,
    strayHits: 0,
    combatBreakdown: createMutableCombatBreakdown(),
  };
}

function zeroCost(): Sim2dCostBreakdown {
  return { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
}

function addCost(acc: { Food: number; Wood: number; Gold: number; Stone: number; total: number }, cost: Cost, count: number): void {
  if (count <= 0) return;
  acc.Food += (cost.Food ?? 0) * count;
  acc.Wood += (cost.Wood ?? 0) * count;
  acc.Gold += (cost.Gold ?? 0) * count;
  acc.Stone += (cost.Stone ?? 0) * count;
  acc.total += costSum(cost) * count;
}

export function buildSideSummary(
  side: Sim2dSide,
  rowsInput: readonly Sim2dRowInput[],
  units: readonly Sim2dRuntimeUnit[],
  stats: readonly RowCombatStats[],
  kite: KiteSideState,
): Sim2dSideSummary {
  const rowCount = rowsInput.length;
  const aliveArr = new Int32Array(rowCount);
  const spawnedArr = new Int32Array(rowCount);
  const hasDismountArr = new Uint8Array(rowCount);
  const dismountedAliveArr = new Int32Array(rowCount);
  const dismountedTotalArr = new Int32Array(rowCount);
  const hpArr = new Float64Array(rowCount);
  const maxHpArr = new Float64Array(rowCount);
  const aliveMaxHpArr = new Float64Array(rowCount);

  for (let r = 0; r < rowCount; r++) {
    if (rowsInput[r]?.special?.dismount) hasDismountArr[r] = 1;
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.side !== side || u.rowIndex < 0 || u.rowIndex >= rowCount) continue;
    if (u.isDynamicSpawn) {
      spawnedArr[u.rowIndex]! += 1;
      if (u.spawnKind === 'dismount') {
        hasDismountArr[u.rowIndex] = 1;
        dismountedTotalArr[u.rowIndex]! += 1;
        if (u.alive) dismountedAliveArr[u.rowIndex]! += 1;
      }
    } else {
      maxHpArr[u.rowIndex]! += u.maxHp;
    }
    if (u.alive) {
      aliveArr[u.rowIndex]! += 1;
      hpArr[u.rowIndex]! += u.hp;
      aliveMaxHpArr[u.rowIndex]! += u.maxHp;
    }
  }

  const totalCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
  const totalMountedCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
  let totalInit = 0;
  let totalSpawned = 0;
  let totalLost = 0;
  let totalAlive = 0;
  let totalHp = 0;
  let totalMaxHp = 0;
  let totalAliveMaxHp = 0;
  let totalDismountedAlive = 0;
  let totalDismountedTotal = 0;
  let totalHasDismount = false;
  let totalDmg = 0;
  let totalFfDmg = 0;
  let totalFfKills = 0;

  const rows: Sim2dRowSummary[] = [];
  for (let r = 0; r < rowCount; r++) {
    const inp = rowsInput[r]!;
    const initial = inp.count;
    const spawned = spawnedArr[r]!;
    const alive = aliveArr[r]!;
    const isDismountRow = hasDismountArr[r] === 1;
    const dismountedAlive = dismountedAliveArr[r]!;
    const dismountedTotal = dismountedTotalArr[r]!;
    const lost = isDismountRow ? Math.max(0, initial - alive) : Math.max(0, initial + spawned - alive);
    const lostInitial = isDismountRow ? lost : Math.min(initial, lost);
    const mountedLostCount = isDismountRow ? Math.min(initial, lostInitial + dismountedAlive) : lostInitial;
    const lc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
    const mlc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
    addCost(lc, inp.fighter.cost, lostInitial);
    addCost(totalCost, inp.fighter.cost, lostInitial);
    addCost(mlc, inp.fighter.cost, mountedLostCount);
    addCost(totalMountedCost, inp.fighter.cost, mountedLostCount);
    const st = stats[r]!;
    const hp = hpArr[r]!;
    const maxHpTotal = maxHpArr[r]!;
    const aliveMaxHpTotal = aliveMaxHpArr[r]!;
    rows.push({
      uid: inp.uid,
      name: inp.fighter.name,
      initial,
      spawned,
      lost,
      alive,
      hp,
      maxHpTotal,
      lostCost: lc,
      damageDealt: st.damageDealt,
      friendlyFireDamage: st.friendlyFireDamage,
      friendlyFireKills: st.friendlyFireKills,
      shotsFired: st.shotsFired,
      shotsHit: st.shotsHit,
      strayHits: st.strayHits,
      hasDismount: isDismountRow,
      dismountedAlive,
      dismountedTotal,
      mountedLostCost: mlc,
      aliveMaxHpTotal,
      combatBreakdown: snapshotCombatBreakdown(st.combatBreakdown),
    });
    totalInit += initial;
    totalSpawned += spawned;
    totalLost += lost;
    totalAlive += alive;
    totalHp += hp;
    totalMaxHp += maxHpTotal;
    totalAliveMaxHp += aliveMaxHpTotal;
    totalDismountedAlive += dismountedAlive;
    totalDismountedTotal += dismountedTotal;
    if (isDismountRow) totalHasDismount = true;
    totalDmg += st.damageDealt;
    totalFfDmg += st.friendlyFireDamage;
    totalFfKills += st.friendlyFireKills;
  }

  const normalizeCost = (c: Sim2dCostBreakdown): Sim2dCostBreakdown =>
    c.total > 0 || c.Food > 0 || c.Wood > 0 || c.Gold > 0 || c.Stone > 0 ? c : zeroCost();

  return {
    rows,
    total: {
      initial: totalInit,
      spawned: totalSpawned,
      lost: totalLost,
      alive: totalAlive,
      hp: totalHp,
      maxHpTotal: totalMaxHp,
      lostCost: normalizeCost(totalCost),
      damageDealt: totalDmg,
      hasDismount: totalHasDismount,
      dismountedAlive: totalDismountedAlive,
      dismountedTotal: totalDismountedTotal,
      mountedLostCost: normalizeCost(totalMountedCost),
      aliveMaxHpTotal: totalAliveMaxHp,
      friendlyFireDamage: totalFfDmg,
      friendlyFireKills: totalFfKills,
    },
    kite: {
      enabled: kite.enabled,
      triggered: kite.triggered,
      retreated: kite.retreated,
      capHit: kite.capHit,
      capHitAt: kite.capHitAt,
    },
  };
}

export function sampleFromSummary(seed: number, s: Sim2dSummary): Sim2dBatchSample {
  return augmentBatchSampleWithBuildings(
    {
      seed,
      status: s.status,
      winner: s.winner,
      duration: s.duration,
      aAlive: s.a.total.alive,
      bAlive: s.b.total.alive,
      aHp: s.a.total.hp,
      bHp: s.b.total.hp,
      aLostTotal: s.a.total.lostCost.total,
      bLostTotal: s.b.total.lostCost.total,
      aDismountedAlive: s.a.total.dismountedAlive,
      bDismountedAlive: s.b.total.dismountedAlive,
      aMountedLostTotal: s.a.total.mountedLostCost.total,
      bMountedLostTotal: s.b.total.mountedLostCost.total,
    },
    s,
  );
}

export function aggregateBatchSamples(
  baseSeed: number,
  samples: readonly Sim2dBatchSample[],
  computeMs: number,
  meta?: { deterministic?: boolean; requestedRuns?: number },
): Sim2dBatchSummary {
  const runs = samples.length;
  const denom = Math.max(1, runs);
  let aWins = 0;
  let bWins = 0;
  let draws = 0;
  let incomplete = 0;
  const durations: number[] = [];
  let durSum = 0;
  let aAliveSum = 0;
  let aAliveMin = Number.POSITIVE_INFINITY;
  let aAliveMax = 0;
  let bAliveSum = 0;
  let bAliveMin = Number.POSITIVE_INFINITY;
  let bAliveMax = 0;
  let aHpSum = 0;
  let bHpSum = 0;
  let aLostSum = 0;
  let bLostSum = 0;
  let aDisAliveSum = 0;
  let bDisAliveSum = 0;
  let aMountedLostSum = 0;
  let bMountedLostSum = 0;

  for (let i = 0; i < runs; i++) {
    const s = samples[i]!;
    if (s.winner === 'a') aWins++;
    else if (s.winner === 'b') bWins++;
    else if (s.winner === 'draw') draws++;
    else incomplete++;
    durations.push(s.duration);
    durSum += s.duration;
    aAliveSum += s.aAlive;
    if (s.aAlive < aAliveMin) aAliveMin = s.aAlive;
    if (s.aAlive > aAliveMax) aAliveMax = s.aAlive;
    bAliveSum += s.bAlive;
    if (s.bAlive < bAliveMin) bAliveMin = s.bAlive;
    if (s.bAlive > bAliveMax) bAliveMax = s.bAlive;
    aHpSum += s.aHp;
    bHpSum += s.bHp;
    aLostSum += s.aLostTotal;
    bLostSum += s.bLostTotal;
    aDisAliveSum += s.aDismountedAlive;
    bDisAliveSum += s.bDismountedAlive;
    aMountedLostSum += s.aMountedLostTotal;
    bMountedLostSum += s.bMountedLostTotal;
  }

  durations.sort((x, y) => x - y);
  const mid = Math.floor(durations.length / 2);
  const median = runs === 0 ? 0 : durations.length % 2 === 1 ? durations[mid]! : (durations[mid - 1]! + durations[mid]!) / 2;
  const finiteMin = (v: number) => (Number.isFinite(v) ? v : 0);

  return augmentBatchSummaryWithBuildings(
    {
      engine: SIM2D_ENGINE_VERSION,
      baseSeed,
      runs,
      requestedRuns: meta?.requestedRuns ?? runs,
      deterministic: meta?.deterministic ?? false,
      aWins,
      bWins,
      draws,
      incomplete,
      aWinRate: aWins / denom,
      bWinRate: bWins / denom,
      duration: { mean: durSum / denom, median, min: durations[0] ?? 0, max: durations[durations.length - 1] ?? 0 },
      aAlive: { mean: aAliveSum / denom, min: finiteMin(aAliveMin), max: aAliveMax },
      bAlive: { mean: bAliveSum / denom, min: finiteMin(bAliveMin), max: bAliveMax },
      aHpMean: aHpSum / denom,
      bHpMean: bHpSum / denom,
      aLostTotalMean: aLostSum / denom,
      bLostTotalMean: bLostSum / denom,
      aDismountedAliveMean: aDisAliveSum / denom,
      bDismountedAliveMean: bDisAliveSum / denom,
      aMountedLostTotalMean: aMountedLostSum / denom,
      bMountedLostTotalMean: bMountedLostSum / denom,
      samples,
      computeMs,
    },
    samples,
  );
}
