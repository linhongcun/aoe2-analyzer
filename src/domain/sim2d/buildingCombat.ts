/**
 * Issue 2074：防御建筑主/副弹丸齐射、倒塌同步同心环满血弹兵、跨实体统计路由（entityStatsOf）。
 */
import { activePassThrough, activeRangedSplash } from '../contactValidate';
import { clampChokeY } from './battleEnv';
import type { CombatContext } from './combat';
import { inferProjectileKind } from './combatDamage';
import { solveInterceptForSpeed } from './combatRangedCharge';
import { effectiveCollisionRadius, effectiveOutlineRadius } from './eligibility';
import { createRuntimeUnit, toUnitMeta } from './formation';
import { initSideRamGarrisonSlots, type RamGarrisonSlot } from './ramGarrisonRuntime';
import { nextRand, unitInitialSeed } from './rng';
import { createEmptyRowCombatStats, type RowCombatStats } from './summary';
import {
  SIM2D_EFFECT_KIND,
  SIM2D_PHYSICS,
  SIM2D_PROJ_KIND,
  type Sim2dBuildingsBySide,
  type Sim2dBuildingSlotInput,
  type Sim2dGarrisonGroupInput,
  type Sim2dRowInput,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dUnitMeta,
} from './types';

export interface BuildingRuntimeState {
  readonly hasBuildingsA: boolean;
  readonly hasBuildingsB: boolean;
  readonly hasRamGarrisonA: boolean;
  readonly hasRamGarrisonB: boolean;
  readonly slotsA: readonly Sim2dBuildingSlotInput[];
  readonly slotsB: readonly Sim2dBuildingSlotInput[];
  readonly ramSlotsA: readonly (RamGarrisonSlot | null)[];
  readonly ramSlotsB: readonly (RamGarrisonSlot | null)[];
  readonly buildingStatsA: RowCombatStats[];
  readonly buildingStatsB: RowCombatStats[];
  readonly garrisonStatsA: RowCombatStats[];
  readonly garrisonStatsB: RowCombatStats[];
  readonly garrisonGroupOffsetA: number[];
  readonly garrisonGroupOffsetB: number[];
  readonly ejectedByBuildingA: number[];
  readonly ejectedByBuildingB: number[];
  readonly ejectedByRamRowA: number[];
  readonly ejectedByRamRowB: number[];
}

function emptyStats(): RowCombatStats {
  return createEmptyRowCombatStats();
}

function initSideBuildingState(slots: readonly Sim2dBuildingSlotInput[]): {
  buildingStats: RowCombatStats[];
  garrisonStats: RowCombatStats[];
  garrisonGroupOffset: number[];
  ejectedByBuilding: number[];
} {
  const buildingStats: RowCombatStats[] = [];
  const garrisonStats: RowCombatStats[] = [];
  const garrisonGroupOffset: number[] = [];
  const ejectedByBuilding: number[] = [];
  for (let i = 0; i < slots.length; i++) {
    buildingStats.push(emptyStats());
    garrisonGroupOffset.push(garrisonStats.length);
    ejectedByBuilding.push(0);
    for (let g = 0; g < (slots[i]!.garrison?.length ?? 0); g++) {
      garrisonStats.push(emptyStats());
    }
  }
  return { buildingStats, garrisonStats, garrisonGroupOffset, ejectedByBuilding };
}

export function createBuildingRuntimeState(
  buildings?: Sim2dBuildingsBySide,
  rowsA: readonly Sim2dRowInput[] = [],
  rowsB: readonly Sim2dRowInput[] = [],
): BuildingRuntimeState {
  const slotsA = buildings?.a ?? [];
  const slotsB = buildings?.b ?? [];
  const a = initSideBuildingState(slotsA);
  const b = initSideBuildingState(slotsB);
  // issue 2628：冲车驻军统计槽紧接建筑驻军槽之后，下标严格对齐 unitSpecial.ts 展平顺序。
  const ramA = initSideRamGarrisonSlots(rowsA, a.garrisonStats, emptyStats);
  const ramB = initSideRamGarrisonSlots(rowsB, b.garrisonStats, emptyStats);
  return {
    hasBuildingsA: slotsA.length > 0,
    hasBuildingsB: slotsB.length > 0,
    hasRamGarrisonA: ramA.hasRamGarrison,
    hasRamGarrisonB: ramB.hasRamGarrison,
    slotsA,
    slotsB,
    ramSlotsA: ramA.ramSlots,
    ramSlotsB: ramB.ramSlots,
    buildingStatsA: a.buildingStats,
    buildingStatsB: b.buildingStats,
    garrisonStatsA: a.garrisonStats,
    garrisonStatsB: b.garrisonStats,
    garrisonGroupOffsetA: a.garrisonGroupOffset,
    garrisonGroupOffsetB: b.garrisonGroupOffset,
    ejectedByBuildingA: a.ejectedByBuilding,
    ejectedByBuildingB: b.ejectedByBuilding,
    ejectedByRamRowA: ramA.ejectedByRamRow,
    ejectedByRamRowB: ramB.ejectedByRamRow,
  };
}

/** Issue 2074 §4.1：按实体类别路由统计槽（野战行 rowIndex >= 0；建筑与弹出驻军经 attackerId 精确分账） */
export function entityStatsOf(
  ctx: Pick<CombatContext, 'units' | 'statsA' | 'statsB' | 'buildingState'>,
  attackerId: number,
  side: Sim2dSide,
  rowIndex: number,
): RowCombatStats | undefined {
  if (rowIndex >= 0) return side === 'a' ? ctx.statsA[rowIndex] : ctx.statsB[rowIndex];
  const bs = ctx.buildingState;
  if (!bs || attackerId < 0 || attackerId >= ctx.units.length) return undefined;
  const u = ctx.units[attackerId]!;
  if (u.entityKind === 'building' && u.buildingIndex !== undefined) {
    return side === 'a' ? bs.buildingStatsA[u.buildingIndex] : bs.buildingStatsB[u.buildingIndex];
  }
  if (u.entityKind === 'garrison' && u.garrisonGroupIndex !== undefined) {
    return side === 'a' ? bs.garrisonStatsA[u.garrisonGroupIndex] : bs.garrisonStatsB[u.garrisonGroupIndex];
  }
  return undefined;
}

function emitBuildingVolleyShot(
  ctx: CombatContext,
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  aimX: number,
  aimY: number,
  shotIdx: number,
  totalShots: number,
  speed: number,
  kind: Sim2dRuntimeProjectile['kind'],
  tier: Sim2dRuntimeProjectile['tier'],
  isSecondary: boolean,
  attackOverride?: Readonly<Record<string, number>>,
  passThroughRatioOverride?: number,
): void {
  const [s0, roll] = nextRand(u.rngState);
  u.rngState = s0;
  if (u.fighter.accuracyMode !== 'assume-hit' && u.fighter.acc < 1) ctx.recordStochasticRoll?.();
  const isAccurate = u.fighter.accuracyMode === 'assume-hit' || roll < u.fighter.acc;
  let landX = aimX;
  let landY = aimY;
  if (!isAccurate) {
    const [s1, u1] = nextRand(u.rngState);
    const [s2, u2] = nextRand(s1);
    u.rngState = s2;
    const distAim = Math.hypot(aimX - u.x, aimY - u.y);
    const minRDisp = target.outlineRadius + 0.35;
    const rDisp =
      u.accuracyDispersion > 0 ? Math.max(minRDisp, u.accuracyDispersion * distAim * 0.5) : Math.max(minRDisp, (0.45 * distAim) / Math.max(1, u.fighter.rng));
    const r = rDisp * Math.sqrt(u1);
    const theta = u2 * Math.PI * 2;
    landX = aimX + r * Math.cos(theta) * u.sideSign;
    landY = aimY + r * Math.sin(theta);
  }
  if (totalShots > 1) {
    const spread = (shotIdx - (totalShots - 1) / 2) * 0.02 * u.sideSign;
    const rx = landX - u.x;
    const ry = landY - u.y;
    const cs = Math.cos(spread);
    const sn = Math.sin(spread);
    landX = u.x + rx * cs - ry * sn;
    landY = u.y + rx * sn + ry * cs;
  }
  const dx = landX - u.x;
  const dy = landY - u.y;
  const flightDist = Math.max(1e-6, Math.hypot(dx, dy));
  const maxTravelDist =
    tier === 'pass-through'
      ? Math.min(u.fighter.rng + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST, flightDist + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST)
      : flightDist;
  const proj: Sim2dRuntimeProjectile = {
    id: ctx.nextProjId(),
    attackerId: u.id,
    attackerSide: u.side,
    attackerRowIndex: -1,
    attackerFighter: u.fighter,
    attackerBlastLevel: u.blastAttackLevel,
    primaryTargetId: target.id,
    startX: u.x,
    startY: u.y,
    landX,
    landY,
    dirX: dx / flightDist,
    dirY: dy / flightDist,
    flightDist,
    maxTravelDist,
    speed,
    kind,
    tier,
    isAccurate,
    isSecondary,
    ...(isSecondary ? { exemptFromElevation: true } : {}),
    ...(attackOverride ? { attackOverride } : {}),
    ...(passThroughRatioOverride !== undefined ? { passThroughRatioOverride } : {}),
    damageMultiplier: 1,
    x: u.x,
    y: u.y,
    traveled: 0,
    active: true,
    hitCount: 0,
    hitUnitIds: new Set<number>(),
  };
  ctx.projectiles.push(proj);
  for (let h = 0; h < ctx.hooks.length; h++) ctx.hooks[h]!.onProjectileSpawn?.(ctx.hookCtx, u, proj);
}

/** 建筑主/副弹丸同轮齐射（主弹吃高地，副弹高地豁免，支持炮塔希腊之火/火绳枪与斯万穿透） */
export function releaseBuildingAttack(ctx: CombatContext, u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit): void {
  const bs = ctx.buildingState;
  if (!bs || !u.canFire || u.buildingIndex === undefined) return;
  const slot = (u.side === 'a' ? bs.slotsA : bs.slotsB)[u.buildingIndex];
  if (!slot) return;
  const sec = slot.secondary;
  const primaryCount = Math.max(0, slot.primaryShots);
  const secondaryCount = sec ? Math.max(0, sec.count) : 0;
  const totalShots = primaryCount + secondaryCount;
  if (totalShots <= 0) return;

  const rs = entityStatsOf(ctx, u.id, u.side, -1);
  ctx.onRangedRelease(u.side, u);

  let shotIdx = 0;
  if (primaryCount > 0) {
    const tier: Sim2dRuntimeProjectile['tier'] = activeRangedSplash(u.fighter)
      ? 'ranged-splash'
      : activePassThrough(u.fighter)
        ? 'pass-through'
        : 'single';
    const kind = slot.bid === 236 ? SIM2D_PROJ_KIND.Stone : inferProjectileKind(u.fighter);
    const [aimX, aimY] = solveInterceptForSpeed(u, target, u.projectileSpeed, u.hasGuidance);
    for (let k = 0; k < primaryCount; k++) {
      if (rs) rs.shotsFired++;
      emitBuildingVolleyShot(ctx, u, target, aimX, aimY, shotIdx++, totalShots, u.projectileSpeed, kind, tier, false);
    }
  }

  if (sec && secondaryCount > 0) {
    const secTier: Sim2dRuntimeProjectile['tier'] = sec.passThroughRatio && sec.passThroughRatio > 0 ? 'pass-through' : 'single';
    const secKind = sec.kind ?? SIM2D_PROJ_KIND.Secondary;
    const [aimX, aimY] = solveInterceptForSpeed(u, target, sec.speed, u.hasGuidance);
    for (let k = 0; k < secondaryCount; k++) {
      if (rs) rs.shotsFired++;
      emitBuildingVolleyShot(
        ctx,
        u,
        target,
        aimX,
        aimY,
        shotIdx++,
        totalShots,
        sec.speed,
        secKind,
        secTier,
        true,
        sec.attacks,
        sec.passThroughRatio,
      );
    }
  }
}

export interface BuildingCollapseParams {
  readonly ctx: CombatContext;
  readonly victim: Sim2dRuntimeUnit;
  readonly battleSeed: number;
  readonly chokeHalfWidth?: number;
  readonly unitsA: Sim2dRuntimeUnit[];
  readonly unitsB: Sim2dRuntimeUnit[];
  readonly metas: Sim2dUnitMeta[];
  readonly onRadiusExpand: (combatR: number, outlineR: number) => void;
}

/** 建筑倒塌同步处理（Phase 4 内部同步执行，先于胜负统计，防最后建筑倒塌误判全灭） */
export function handleBuildingCollapse(params: BuildingCollapseParams): void {
  const { ctx, victim, battleSeed, chokeHalfWidth, unitsA, unitsB, metas, onRadiusExpand } = params;
  const bs = ctx.buildingState;
  if (!bs || victim.buildingIndex === undefined) return;
  const bIdx = victim.buildingIndex;
  const slot = (victim.side === 'a' ? bs.slotsA : bs.slotsB)[bIdx];
  if (!slot) return;

  ctx.emitEffect({
    kind: SIM2D_EFFECT_KIND.BuildingCollapse,
    x: victim.x,
    y: victim.y,
    radius: victim.outlineRadius * 1.2,
    duration: 0.6,
  });
  ctx.hookCtx.recordEvent?.({
    kind: 'building_destroyed',
    t: ctx.time,
    side: victim.side,
    buildingIndex: bIdx,
    bid: slot.bid,
    x: victim.x,
    y: victim.y,
  });

  const groups = slot.garrison ?? [];
  const baseGroupOffset = (victim.side === 'a' ? bs.garrisonGroupOffsetA : bs.garrisonGroupOffsetB)[bIdx] ?? 0;
  const flat: Array<{ group: Sim2dGarrisonGroupInput; garrisonGroupIndex: number; rColl: number; rOut: number }> = [];
  let maxGarOut = 0.2;
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx]!;
    const rColl = effectiveCollisionRadius(group.fighter);
    const rOut = effectiveOutlineRadius(group.fighter);
    if (rOut > maxGarOut) maxGarOut = rOut;
    for (let c = 0; c < group.count; c++) {
      flat.push({ group, garrisonGroupIndex: baseGroupOffset + gIdx, rColl, rOut });
    }
  }

  const totalN = flat.length;
  if (totalN > 0) {
    const r1 = Math.max(0.6, victim.outlineRadius * 0.65);
    const unitPitch = Math.max(0.45, 2 * maxGarOut * 1.1);
    const facing = victim.side === 'a' ? 0 : Math.PI;
    let placed = 0;
    let ring = 1;
    while (placed < totalN) {
      const rm = r1 + (ring - 1) * 0.75;
      const cap = Math.max(6, Math.floor((2 * Math.PI * rm) / unitPitch));
      const nm = Math.min(totalN - placed, cap);
      for (let j = 0; j < nm; j++) {
        const k = placed + j;
        const item = flat[k]!;
        const alpha = (2 * Math.PI * j) / nm;
        const gx = victim.x + victim.sideSign * rm * Math.cos(alpha);
        const rawY = victim.y + rm * Math.sin(alpha);
        const gy = chokeHalfWidth !== undefined ? clampChokeY(rawY, item.rColl, chokeHalfWidth) : rawY;
        const u = createRuntimeUnit({
          id: ctx.units.length,
          side: victim.side,
          rowIndex: -1,
          slotInRow: 2000 + bIdx * 100 + k,
          uid: item.group.uid,
          fighter: item.group.fighter,
          pic: item.group.pic,
          ...(item.group.datClass !== undefined ? { datClass: item.group.datClass } : {}),
          x: gx,
          y: gy,
          facing,
          battleSeed,
          isDynamicSpawn: true,
          spawnKind: 'garrison',
          entityKind: 'garrison',
          buildingIndex: bIdx,
          garrisonGroupIndex: item.garrisonGroupIndex,
          nextAttackStartAt: ctx.time + 0.1,
        });
        u.rngState = unitInitialSeed(battleSeed, 200 + bIdx, k, item.group.fighter);
        ctx.units.push(u);
        metas.push(toUnitMeta(u, item.group.special));
        if (u.side === 'a') unitsA.push(u);
        else unitsB.push(u);
        onRadiusExpand(u.combatRadius, u.outlineRadius);
        for (let h = 0; h < ctx.hooks.length; h++) ctx.hooks[h]!.onSpawn?.(ctx.hookCtx, u);
      }
      placed += nm;
      ring++;
    }

    if (victim.side === 'a') bs.ejectedByBuildingA[bIdx] = totalN;
    else bs.ejectedByBuildingB[bIdx] = totalN;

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
      buildingIndex: bIdx,
      bid: slot.bid,
      ejectedCount: totalN,
      x: victim.x,
      y: victim.y,
    });
  }

  ctx.hookCtx.requestForceCapture?.();
}
