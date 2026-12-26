/**
 * issue 2628：冲车驻军运行时状态、Phase 4 车毁满血同心环弹出（镜像对称种子）与无建筑汇总路由。
 */
import type { Cost } from '../types';
import { clampChokeY } from './battleEnv';
import type { BuildingRuntimeState } from './buildingCombat';
import type { CombatContext } from './combat';
import { snapshotCombatBreakdown } from './combatMeleeBlast';
import { effectiveCollisionRadius, effectiveOutlineRadius } from './eligibility';
import { costSum, createRuntimeUnit, toUnitMeta } from './formation';
import { unitInitialSeed } from './rng';
import type { RowCombatStats } from './summary';
import {
  SIM2D_EFFECT_KIND,
  SIM2D_RAM_GARRISON_MAX_PER_RAM,
  type Sim2dCostBreakdown,
  type Sim2dGarrisonSummary,
  type Sim2dRamGarrisonInput,
  type Sim2dRowInput,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dUnitMeta,
} from './types';

export interface RamGarrisonSlot {
  readonly rowIndex: number;
  readonly ramUid: number;
  readonly ramCount: number;
  readonly countPerRam: number;
  readonly unitMaxHp: number;
  readonly group: Sim2dRamGarrisonInput;
  readonly garrisonGroupIndex: number;
}

export function initSideRamGarrisonSlots(
  rows: readonly Sim2dRowInput[],
  garrisonStats: RowCombatStats[],
  createEmptyStats: () => RowCombatStats,
): { ramSlots: (RamGarrisonSlot | null)[]; ejectedByRamRow: number[]; hasRamGarrison: boolean } {
  const ramSlots: (RamGarrisonSlot | null)[] = [];
  const ejectedByRamRow: number[] = [];
  let hasRamGarrison = false;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    ejectedByRamRow.push(0);
    if (row.ramGarrison) {
      hasRamGarrison = true;
      const gIdx = garrisonStats.length;
      garrisonStats.push(createEmptyStats());
      ramSlots.push({
        rowIndex: r,
        ramUid: row.uid,
        ramCount: row.count,
        countPerRam: row.ramGarrison.countPerRam,
        unitMaxHp: row.ramGarrison.fighter.hp,
        group: row.ramGarrison,
        garrisonGroupIndex: gIdx,
      });
    } else {
      ramSlots.push(null);
    }
  }
  return { ramSlots, ejectedByRamRow, hasRamGarrison };
}

export interface RamDestroyedParams {
  readonly ctx: CombatContext;
  readonly victim: Sim2dRuntimeUnit;
  readonly battleSeed: number;
  readonly chokeHalfWidth?: number;
  readonly unitsA: Sim2dRuntimeUnit[];
  readonly unitsB: Sim2dRuntimeUnit[];
  readonly metas: Sim2dUnitMeta[];
  readonly onRadiusExpand: (combatR: number, outlineR: number) => void;
}

/** Phase 4 同步冲车被毁弹出乘员（早于全灭判定与 onRowDepleted；镜像种子绝不依赖 victim.id）。 */
export function handleRamDestroyed(params: RamDestroyedParams): void {
  const { ctx, victim, battleSeed, chokeHalfWidth, unitsA, unitsB, metas, onRadiusExpand } = params;
  const bs = ctx.buildingState;
  if (!bs || victim.entityKind !== 'field' || victim.rowIndex < 0) return;
  const slot = (victim.side === 'a' ? bs.ramSlotsA : bs.ramSlotsB)[victim.rowIndex];
  if (!slot) return;

  const rg = slot.group;
  const totalN = slot.countPerRam;
  const rColl = effectiveCollisionRadius(rg.fighter);
  const rOut = effectiveOutlineRadius(rg.fighter);
  const r1 = Math.max(0.5, victim.outlineRadius * 0.65);
  const unitPitch = Math.max(0.45, 2 * rOut * 1.1);
  const facing = victim.side === 'a' ? 0 : Math.PI;
  let placed = 0;
  let ring = 1;
  while (placed < totalN) {
    const rm = r1 + (ring - 1) * 0.7;
    const cap = Math.max(6, Math.floor((2 * Math.PI * rm) / unitPitch));
    const nm = Math.min(totalN - placed, cap);
    for (let j = 0; j < nm; j++) {
      const k = placed + j;
      const alpha = (2 * Math.PI * j) / nm;
      const gx = victim.x + victim.sideSign * rm * Math.cos(alpha);
      const rawY = victim.y + rm * Math.sin(alpha);
      const gy = chokeHalfWidth !== undefined ? clampChokeY(rawY, rColl, chokeHalfWidth) : rawY;
      const u = createRuntimeUnit({
        id: ctx.units.length,
        side: victim.side,
        rowIndex: -1,
        slotInRow: 3000 + victim.rowIndex * 1000 + victim.slotInRow * SIM2D_RAM_GARRISON_MAX_PER_RAM + k,
        uid: rg.uid,
        fighter: rg.fighter,
        pic: rg.pic,
        datClass: rg.datClass,
        x: gx,
        y: gy,
        facing,
        battleSeed,
        isDynamicSpawn: true,
        spawnKind: 'garrison',
        entityKind: 'garrison',
        buildingIndex: -1,
        garrisonGroupIndex: slot.garrisonGroupIndex,
        sourceGarrisonType: 'ram',
        sourceRowIndex: victim.rowIndex,
        sourceCarrierUnitId: victim.id,
        nextAttackStartAt: ctx.time + 0.1,
      });
      // issue 2628 镜像对称：种子严禁引入 victim.id 或 side，仅用 rowIndex / slotInRow / k。
      u.rngState = unitInitialSeed(battleSeed, 300 + victim.rowIndex, SIM2D_RAM_GARRISON_MAX_PER_RAM * victim.slotInRow + k, rg.fighter);
      ctx.units.push(u);
      metas.push(toUnitMeta(u, rg.special));
      if (u.side === 'a') unitsA.push(u);
      else unitsB.push(u);
      onRadiusExpand(u.combatRadius, u.outlineRadius);
      for (let h = 0; h < ctx.hooks.length; h++) ctx.hooks[h]!.onSpawn?.(ctx.hookCtx, u);
    }
    placed += nm;
    ring++;
  }

  const ejectedArr = victim.side === 'a' ? bs.ejectedByRamRowA : bs.ejectedByRamRowB;
  ejectedArr[victim.rowIndex] = (ejectedArr[victim.rowIndex] ?? 0) + totalN;

  ctx.emitEffect({
    kind: SIM2D_EFFECT_KIND.GarrisonEject,
    x: victim.x,
    y: victim.y,
    radius: victim.outlineRadius * 0.9,
    duration: 0.45,
  });
  ctx.hookCtx.recordEvent?.({
    kind: 'garrison_ejected',
    t: ctx.time,
    side: victim.side,
    sourceType: 'ram',
    rowIndex: victim.rowIndex,
    uid: rg.uid,
    ramUid: victim.uid,
    carrierUnitId: victim.id,
    ejectedCount: totalN,
    x: victim.x,
    y: victim.y,
  });
  ctx.hookCtx.requestForceCapture?.();
}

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

export interface RamGarrisonSummaryTotals {
  readonly garrison: Sim2dGarrisonSummary[];
  readonly spawned: number;
  readonly lost: number;
  readonly alive: number;
  readonly initial: number;
  readonly hp: number;
  readonly maxHpTotal: number;
  readonly aliveMaxHpTotal: number;
  readonly damageDealt: number;
  readonly friendlyFireDamage: number;
  readonly friendlyFireKills: number;
  readonly hasDismount: boolean;
  readonly dismountedAlive: number;
  readonly dismountedTotal: number;
  readonly lostCost: Sim2dCostBreakdown;
  readonly mountedLostCost: Sim2dCostBreakdown;
}

export function collectRamGarrisonSummaries(
  side: Sim2dSide,
  units: readonly Sim2dRuntimeUnit[],
  buildingState: BuildingRuntimeState,
  garAliveCount: Int32Array,
  garAliveHp: Float64Array,
  garAliveMaxHp: Float64Array,
  garDismountedAlive: Int32Array,
  garDismountedTotal: Int32Array,
): RamGarrisonSummaryTotals {
  const ramSlots = side === 'a' ? buildingState.ramSlotsA : buildingState.ramSlotsB;
  const gStats = side === 'a' ? buildingState.garrisonStatsA : buildingState.garrisonStatsB;
  const ejectedByRamRow = side === 'a' ? buildingState.ejectedByRamRowA : buildingState.ejectedByRamRowB;
  const ramAliveByRow = new Int32Array(ramSlots.length);
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.side === side && u.entityKind === 'field' && !u.isDynamicSpawn && u.alive && u.rowIndex >= 0 && u.rowIndex < ramSlots.length) {
      ramAliveByRow[u.rowIndex]! += 1;
    }
  }

  const garrison: Sim2dGarrisonSummary[] = [];
  let initial = 0, spawned = 0, lost = 0, alive = 0, hp = 0, maxHpTotal = 0, aliveMaxHpTotal = 0;
  let damageDealt = 0, friendlyFireDamage = 0, friendlyFireKills = 0;
  let hasDismount = false, dismountedAlive = 0, dismountedTotal = 0;
  const lostCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
  const mountedLostCost = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };

  for (let r = 0; r < ramSlots.length; r++) {
    const slot = ramSlots[r];
    if (!slot) continue;
    const rg = slot.group;
    const flatIdx = slot.garrisonGroupIndex;
    const gs = gStats[flatIdx]!;
    const gInitial = slot.ramCount * slot.countPerRam;
    const aliveRams = ramAliveByRow[r]!;
    const shelteredAlive = aliveRams * slot.countPerRam;
    const ejected = ejectedByRamRow[r] ?? 0;
    const ejectedAlive = garAliveCount[flatIdx]!;
    const gLost = Math.max(0, ejected - ejectedAlive);
    const gAlive = shelteredAlive + ejectedAlive;
    const gHp = shelteredAlive * slot.unitMaxHp + garAliveHp[flatIdx]!;
    const gMaxHp = gInitial * slot.unitMaxHp;
    const gAliveMaxHp = shelteredAlive * slot.unitMaxHp + garAliveMaxHp[flatIdx]!;
    const gLostCost = makeCost(rg.fighter.cost, gLost);
    const gDisAlive = garDismountedAlive[flatIdx]!;
    const gDisTotal = garDismountedTotal[flatIdx]!;
    const gHasDismount = Boolean(rg.special?.dismount) || gDisTotal > 0;
    const gMountedLostCost = makeCost(rg.fighter.cost, gHasDismount ? Math.min(gInitial, gLost + gDisAlive) : gLost);

    garrison.push({
      sourceType: 'ram',
      garrisonGroupIndex: flatIdx,
      unitMaxHp: slot.unitMaxHp,
      buildingIndex: -1,
      bid: -1,
      sourceRowIndex: r,
      sourceRamUid: slot.ramUid,
      countPerRam: slot.countPerRam,
      uid: rg.uid,
      name: rg.fighter.name,
      initial: gInitial,
      shelteredAlive,
      ejected,
      ejectedAlive,
      lost: gLost,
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

    if (gHasDismount) hasDismount = true;
    dismountedAlive += gDisAlive;
    dismountedTotal += gDisTotal;
    initial += gInitial;
    spawned += gDisTotal;
    lost += gLost;
    alive += gAlive;
    hp += gHp;
    maxHpTotal += gMaxHp;
    aliveMaxHpTotal += gAliveMaxHp;
    damageDealt += gs.damageDealt;
    friendlyFireDamage += gs.friendlyFireDamage;
    friendlyFireKills += gs.friendlyFireKills;
    lostCost.Food += gLostCost.Food; lostCost.Wood += gLostCost.Wood; lostCost.Gold += gLostCost.Gold; lostCost.Stone += gLostCost.Stone; lostCost.total += gLostCost.total;
    mountedLostCost.Food += gMountedLostCost.Food; mountedLostCost.Wood += gMountedLostCost.Wood; mountedLostCost.Gold += gMountedLostCost.Gold; mountedLostCost.Stone += gMountedLostCost.Stone; mountedLostCost.total += gMountedLostCost.total;
  }

  return { garrison, spawned, lost, alive, initial, hp, maxHpTotal, aliveMaxHpTotal, damageDealt, friendlyFireDamage, friendlyFireKills, hasDismount, dismountedAlive, dismountedTotal, lostCost, mountedLostCost };
}
