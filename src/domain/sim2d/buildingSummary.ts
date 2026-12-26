/**
 * Issue 2074：三段式战损账本（野战 + 防御建筑 + 驻军）零双算汇总与 Batch 均值聚合。
 */
import type { Cost } from '../types';
import { costSum } from './formation';
import type { BuildingRuntimeState } from './buildingCombat';
import { snapshotCombatBreakdown } from './combatMeleeBlast';
import { collectRamGarrisonSummaries } from './ramGarrisonRuntime';
import type { KiteSideState } from './steering';
import { buildSideSummary, type RowCombatStats } from './summary';
import type {
  Sim2dBatchSample,
  Sim2dBatchSummary,
  Sim2dBuildingSlotInput,
  Sim2dBuildingSummary,
  Sim2dCostBreakdown,
  Sim2dGarrisonSummary,
  Sim2dRowInput,
  Sim2dRuntimeUnit,
  Sim2dSide,
  Sim2dSideSummary,
  Sim2dSummary,
} from './types';

function makeCost(cost: Cost, count: number): Sim2dCostBreakdown {
  if (count <= 0) return { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
  return {
    Food: (cost.Food ?? 0) * count,
    Wood: (cost.Wood ?? 0) * count,
    Gold: (cost.Gold ?? 0) * count,
    Stone: (cost.Stone ?? 0) * count,
    total: costSum(cost) * count,
  };
}

function addCostBreakdown(
  acc: { Food: number; Wood: number; Gold: number; Stone: number; total: number },
  c: Sim2dCostBreakdown,
): void {
  acc.Food += c.Food;
  acc.Wood += c.Wood;
  acc.Gold += c.Gold;
  acc.Stone += c.Stone;
  acc.total += c.total;
}

export function buildSideSummaryWithBuildings(
  side: Sim2dSide,
  rowsInput: readonly Sim2dRowInput[],
  units: readonly Sim2dRuntimeUnit[],
  rowStats: readonly RowCombatStats[],
  kite: KiteSideState,
  buildingState: BuildingRuntimeState,
): Sim2dSideSummary {
  const base = buildSideSummary(side, rowsInput, units, rowStats, kite);
  const slots: readonly Sim2dBuildingSlotInput[] = side === 'a' ? buildingState.slotsA : buildingState.slotsB;
  const hasRamGar = side === 'a' ? buildingState.hasRamGarrisonA : buildingState.hasRamGarrisonB;
  if (!slots.length && !hasRamGar) return base;

  const bStats = side === 'a' ? buildingState.buildingStatsA : buildingState.buildingStatsB;
  const gStats = side === 'a' ? buildingState.garrisonStatsA : buildingState.garrisonStatsB;
  const gOffsets = side === 'a' ? buildingState.garrisonGroupOffsetA : buildingState.garrisonGroupOffsetB;
  const ejectedByBld = side === 'a' ? buildingState.ejectedByBuildingA : buildingState.ejectedByBuildingB;

  const bldUnitByIdx = new Map<number, Sim2dRuntimeUnit>();
  const garAliveCount = new Int32Array(gStats.length);
  const garAliveHp = new Float64Array(gStats.length);
  const garAliveMaxHp = new Float64Array(gStats.length);
  const garDismountedAlive = new Int32Array(gStats.length);
  const garDismountedTotal = new Int32Array(gStats.length);

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.side !== side) continue;
    if (u.entityKind === 'building' && u.buildingIndex !== undefined) {
      bldUnitByIdx.set(u.buildingIndex, u);
    } else if (u.entityKind === 'garrison' && u.garrisonGroupIndex !== undefined) {
      const gi = u.garrisonGroupIndex;
      const isDis = u.spawnKind === 'dismount';
      if (isDis) garDismountedTotal[gi]! += 1;
      if (u.alive) {
        garAliveCount[gi]! += 1;
        garAliveHp[gi]! += u.hp;
        garAliveMaxHp[gi]! += u.maxHp;
        if (isDis) garDismountedAlive[gi]! += 1;
      }
    }
  }

  const buildings: Sim2dBuildingSummary[] = [];
  const garrison: Sim2dGarrisonSummary[] = [];

  let bldAliveCount = 0;
  let bldDestroyedCount = 0;
  let bldHp = 0;
  let bldMaxHp = 0;
  let bldAliveMaxHp = 0;
  let bldDmg = 0;
  let bldFfDmg = 0;
  let bldFfKills = 0;
  const bldLostCostAcc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };

  let garInitTotal = 0;
  let garAliveTotal = 0;
  let garLostTotal = 0;
  let garHpTotal = 0;
  let garMaxHpTotal = 0;
  let garAliveMaxHpTotal = 0;
  let garDmgTotal = 0;
  let garFfDmgTotal = 0;
  let garFfKillsTotal = 0;
  let garHasDismountAny = false;
  let garDisAliveTotal = 0;
  let garDisTotalSum = 0;
  const garLostCostAcc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
  const garMountedLostCostAcc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };

  for (let bIdx = 0; bIdx < slots.length; bIdx++) {
    const slot = slots[bIdx]!;
    const bu = bldUnitByIdx.get(bIdx);
    const alive = bu ? bu.alive : false;
    const hp = bu && bu.alive ? bu.hp : 0;
    const maxHp = bu ? bu.maxHp : slot.fighter.hp;
    const cost = makeCost(slot.fighter.cost, 1);
    const lostCost = alive ? makeCost(slot.fighter.cost, 0) : cost;
    const st = bStats[bIdx]!;
    const groups = slot.garrison ?? [];
    const garrisonInitial = groups.reduce((s, g) => s + g.count, 0);
    const garrisonEjected = ejectedByBld[bIdx] ?? 0;

    buildings.push({
      buildingIndex: bIdx,
      bid: slot.bid,
      name: slot.fighter.name,
      placement: slot.placement,
      alive,
      hp,
      maxHp,
      cost,
      lostCost,
      damageDealt: st.damageDealt,
      friendlyFireDamage: st.friendlyFireDamage,
      friendlyFireKills: st.friendlyFireKills,
      shotsFired: st.shotsFired,
      shotsHit: st.shotsHit,
      strayHits: st.strayHits,
      garrisonInitial,
      garrisonEjected,
      relicCount: slot.relicCount ?? 0,
      ...(bu?.chokepointDeferred ? { chokepointDeferred: true } : {}),
    });

    if (alive) {
      bldAliveCount += 1;
      bldHp += hp;
      bldAliveMaxHp += maxHp;
    } else {
      bldDestroyedCount += 1;
      addCostBreakdown(bldLostCostAcc, lostCost);
    }
    bldMaxHp += maxHp;
    bldDmg += st.damageDealt;
    bldFfDmg += st.friendlyFireDamage;
    bldFfKills += st.friendlyFireKills;

    const gBase = gOffsets[bIdx] ?? 0;
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const g = groups[gIdx]!;
      const flatIdx = gBase + gIdx;
      const gs = gStats[flatIdx]!;
      const shelteredAlive = alive ? g.count : 0;
      const ejected = alive ? 0 : g.count;
      const ejectedAlive = alive ? 0 : garAliveCount[flatIdx]!;
      const lost = Math.max(0, ejected - ejectedAlive);
      const gAlive = shelteredAlive + ejectedAlive;
      const gHp = shelteredAlive * g.fighter.hp + (alive ? 0 : garAliveHp[flatIdx]!);
      const gMaxHp = g.count * g.fighter.hp;
      const gAliveMaxHp = shelteredAlive * g.fighter.hp + (alive ? 0 : garAliveMaxHp[flatIdx]!);
      const gLostCost = makeCost(g.fighter.cost, lost);

      const gDisAlive = alive ? 0 : garDismountedAlive[flatIdx]!;
      const gDisTotal = alive ? 0 : garDismountedTotal[flatIdx]!;
      const gHasDismount = Boolean(g.special?.dismount) || gDisTotal > 0;
      const gMountedLostCount = gHasDismount ? Math.min(g.count, lost + gDisAlive) : lost;
      const gMountedLostCost = makeCost(g.fighter.cost, gMountedLostCount);

      garrison.push({
        sourceType: 'building',
        garrisonGroupIndex: flatIdx,
        unitMaxHp: g.fighter.hp,
        buildingIndex: bIdx,
        bid: slot.bid,
        uid: g.uid,
        name: g.fighter.name,
        initial: g.count,
        shelteredAlive,
        ejected,
        ejectedAlive,
        lost,
        alive: gAlive,
        hp: gHp,
        maxHpTotal: gMaxHp,
        lostCost: gLostCost,
        damageDealt: gs.damageDealt,
        friendlyFireDamage: gs.friendlyFireDamage,
        friendlyFireKills: gs.friendlyFireKills,
        shotsFired: gs.shotsFired,
        shotsHit: gs.shotsHit,
        strayHits: gs.strayHits,
        combatBreakdown: snapshotCombatBreakdown(gs.combatBreakdown),
        ...(gHasDismount ? { hasDismount: true, dismountedAlive: gDisAlive, dismountedTotal: gDisTotal } : {}),
      });

      if (gHasDismount) garHasDismountAny = true;
      garDisAliveTotal += gDisAlive;
      garDisTotalSum += gDisTotal;
      garInitTotal += g.count;
      garAliveTotal += gAlive;
      garLostTotal += lost;
      garHpTotal += gHp;
      garMaxHpTotal += gMaxHp;
      garAliveMaxHpTotal += gAliveMaxHp;
      garDmgTotal += gs.damageDealt;
      garFfDmgTotal += gs.friendlyFireDamage;
      garFfKillsTotal += gs.friendlyFireKills;
      addCostBreakdown(garLostCostAcc, gLostCost);
      addCostBreakdown(garMountedLostCostAcc, gMountedLostCost);
    }
  }

  if (hasRamGar) {
    const ramTotals = collectRamGarrisonSummaries(
      side, units, buildingState, garAliveCount, garAliveHp, garAliveMaxHp, garDismountedAlive, garDismountedTotal,
    );
    garrison.push(...ramTotals.garrison);
    if (ramTotals.hasDismount) garHasDismountAny = true;
    garDisAliveTotal += ramTotals.dismountedAlive;
    garDisTotalSum += ramTotals.dismountedTotal;
    garInitTotal += ramTotals.initial;
    garAliveTotal += ramTotals.alive;
    garLostTotal += ramTotals.lost;
    garHpTotal += ramTotals.hp;
    garMaxHpTotal += ramTotals.maxHpTotal;
    garAliveMaxHpTotal += ramTotals.aliveMaxHpTotal;
    garDmgTotal += ramTotals.damageDealt;
    garFfDmgTotal += ramTotals.friendlyFireDamage;
    garFfKillsTotal += ramTotals.friendlyFireKills;
    addCostBreakdown(garLostCostAcc, ramTotals.lostCost);
    addCostBreakdown(garMountedLostCostAcc, ramTotals.mountedLostCost);
  }

  const totalLostCost = { ...base.total.lostCost };
  addCostBreakdown(totalLostCost, bldLostCostAcc);
  addCostBreakdown(totalLostCost, garLostCostAcc);

  const totalMountedLostCost = { ...base.total.mountedLostCost };
  addCostBreakdown(totalMountedLostCost, bldLostCostAcc);
  addCostBreakdown(totalMountedLostCost, garMountedLostCostAcc);

  return {
    rows: base.rows,
    ...(slots.length > 0 ? { buildings } : {}),
    ...(garrison.length > 0 ? { garrison } : {}),
    total: {
      initial: base.total.initial + slots.length + garInitTotal,
      spawned: base.total.spawned + garDisTotalSum,
      lost: base.total.lost + bldDestroyedCount + garLostTotal,
      alive: base.total.alive + bldAliveCount + garAliveTotal,
      hp: base.total.hp + bldHp + garHpTotal,
      maxHpTotal: base.total.maxHpTotal + bldMaxHp + garMaxHpTotal,
      lostCost: totalLostCost,
      damageDealt: base.total.damageDealt + bldDmg + garDmgTotal,
      hasDismount: base.total.hasDismount || garHasDismountAny,
      dismountedAlive: base.total.dismountedAlive + garDisAliveTotal,
      dismountedTotal: base.total.dismountedTotal + garDisTotalSum,
      mountedLostCost: totalMountedLostCost,
      aliveMaxHpTotal: base.total.aliveMaxHpTotal + bldAliveMaxHp + garAliveMaxHpTotal,
      friendlyFireDamage: base.total.friendlyFireDamage + bldFfDmg + garFfDmgTotal,
      friendlyFireKills: base.total.friendlyFireKills + bldFfKills + garFfKillsTotal,
    },
    kite: base.kite,
  };
}

function sumBuildingsAlive(side: Sim2dSideSummary): number {
  return (side.buildings ?? []).reduce((acc, b) => acc + (b.alive ? 1 : 0), 0);
}

function sumGarrisonAlive(side: Sim2dSideSummary): number {
  return (side.garrison ?? []).reduce((acc, g) => acc + g.alive, 0);
}

function sumBuildingLostTotal(side: Sim2dSideSummary): number {
  return (side.buildings ?? []).reduce((acc, b) => acc + b.lostCost.total, 0);
}

function sumGarrisonLostTotal(side: Sim2dSideSummary): number {
  return (side.garrison ?? []).reduce((acc, g) => acc + g.lostCost.total, 0);
}

export function augmentBatchSampleWithBuildings(sample: Sim2dBatchSample, s: Sim2dSummary): Sim2dBatchSample {
  if (s.a.buildings === undefined && s.b.buildings === undefined && s.a.garrison === undefined && s.b.garrison === undefined) return sample;
  return {
    ...sample,
    aBuildingsAlive: sumBuildingsAlive(s.a),
    bBuildingsAlive: sumBuildingsAlive(s.b),
    aGarrisonAlive: sumGarrisonAlive(s.a),
    bGarrisonAlive: sumGarrisonAlive(s.b),
    aBuildingLostTotal: sumBuildingLostTotal(s.a),
    bBuildingLostTotal: sumBuildingLostTotal(s.b),
    aGarrisonLostTotal: sumGarrisonLostTotal(s.a),
    bGarrisonLostTotal: sumGarrisonLostTotal(s.b),
  };
}

export function augmentBatchSummaryWithBuildings(summary: Sim2dBatchSummary, samples: readonly Sim2dBatchSample[]): Sim2dBatchSummary {
  if (!samples.length || (samples[0]!.aBuildingsAlive === undefined && samples[0]!.aGarrisonAlive === undefined)) return summary;
  const runs = samples.length;
  let aBldAlive = 0;
  let bBldAlive = 0;
  let aGarAlive = 0;
  let bGarAlive = 0;
  let aBldLost = 0;
  let bBldLost = 0;
  let aGarLost = 0;
  let bGarLost = 0;
  for (let i = 0; i < runs; i++) {
    const s = samples[i]!;
    aBldAlive += s.aBuildingsAlive ?? 0;
    bBldAlive += s.bBuildingsAlive ?? 0;
    aGarAlive += s.aGarrisonAlive ?? 0;
    bGarAlive += s.bGarrisonAlive ?? 0;
    aBldLost += s.aBuildingLostTotal ?? 0;
    bBldLost += s.bBuildingLostTotal ?? 0;
    aGarLost += s.aGarrisonLostTotal ?? 0;
    bGarLost += s.bGarrisonLostTotal ?? 0;
  }
  return {
    ...summary,
    aBuildingsAliveMean: aBldAlive / runs,
    bBuildingsAliveMean: bBldAlive / runs,
    aGarrisonAliveMean: aGarAlive / runs,
    bGarrisonAliveMean: bGarAlive / runs,
    aBuildingLostTotalMean: aBldLost / runs,
    bBuildingLostTotalMean: bBldLost / runs,
    aGarrisonLostTotalMean: aGarLost / runs,
    bGarrisonLostTotalMean: bGarLost / runs,
  };
}
