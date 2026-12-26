/**
 * issue 2015：2D 仿真准入校验与自动降级单一事实源（对齐 contactValidate.ts + P2-4 补全）。
 */
import type { Fighter } from '../duelFighter';
import {
  buildingCombatGarrisonCount,
  buildingSlotCanFire,
  hasAnyReachableStaticAttack,
  hasBuildingsInput,
} from './buildingPlacement';
import { buildFormations } from './formation';
import {
  SIM2D_MAX_BUILDINGS_PER_SIDE,
  SIM2D_MAX_PER_SIDE,
  SIM2D_PHYSICS,
  SIM2D_RAM_ALLOWED_DAT_CLASSES,
  SIM2D_RAM_CARRIER_IDS,
  SIM2D_RAM_GARRISON_MAX_PER_RAM,
  type Sim2dBuildingSlotInput,
  type Sim2dFallback,
  type Sim2dInput,
  type Sim2dRowInput,
  type Sim2dSide,
} from './types';

const EPS = 1e-9;

export function effectiveCollisionRadius(f: Pick<Fighter, 'contact'>): number {
  const rx = f.contact?.radiusX ?? 0.2;
  const ry = f.contact?.radiusY ?? rx;
  return Math.sqrt(Math.max(EPS, rx) * Math.max(EPS, ry));
}

export function effectiveOutlineRadius(f: Pick<Fighter, 'contact'>): number {
  const ox = f.contact?.outlineRadiusX;
  const oy = f.contact?.outlineRadiusY;
  if (typeof ox === 'number' && typeof oy === 'number' && Number.isFinite(ox) && Number.isFinite(oy) && ox > 0 && oy > 0) {
    return Math.sqrt(ox * oy);
  }
  return effectiveCollisionRadius(f);
}

/** 凸悬挑统一近战战斗体半径（issue 2023）：rColl <= combatR <= max(rColl, rOut) */
export function computeCombatRadius(collisionRadius: number, outlineRadius: number): number {
  const overhang = Math.max(0, outlineRadius - collisionRadius);
  const w = Math.min(1, overhang / SIM2D_PHYSICS.COMBAT_RADIUS_OVERHANG_REF);
  return collisionRadius + w * overhang;
}

export function effectiveCombatRadius(f: Pick<Fighter, 'contact'>): number {
  return computeCombatRadius(effectiveCollisionRadius(f), effectiveOutlineRadius(f));
}

function rowEffectiveOpenRange(row: Sim2dRowInput): number {
  const opener = row.special?.rangedCharge?.mode === 'melee-opener' ? row.special.rangedCharge.range : 0;
  return Math.max(row.fighter.rng, opener);
}

/** 开局前后阵型前沿间距（对齐现网 1 + maxRng，issue 2046 纳入近战先手远程充能射程） */
export function computeInitialGap(a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[]): number {
  let maxRng = 0;
  for (const row of a) maxRng = Math.max(maxRng, rowEffectiveOpenRange(row));
  for (const row of b) maxRng = Math.max(maxRng, rowEffectiveOpenRange(row));
  return 1 + maxRng;
}

function sideLabel(side: Sim2dSide): string {
  return side === 'a' ? 'A ' : 'B ';
}

function checkRowFighter(side: Sim2dSide, row: Sim2dRowInput): Sim2dFallback | null {
  const f = row.fighter;
  const label = sideLabel(side);
  if (
    f.canAttack === false ||
    f.contact?.repeatableAttack === false ||
    !Number.isFinite(f.rof) ||
    f.rof <= 0 ||
    !Object.values(f.attack).some((n) => Number.isFinite(n) && n > 0)
  ) {
    return {
      status: 'fallback',
      reason: 'non-repeatable-attack',
      message: `${label}方「${f.name}」无常规可重复普通攻击，已回落解析/静态口径`,
      side,
      unitName: f.name,
    };
  }
  if (!f.contact) {
    return {
      status: 'fallback',
      reason: 'missing-collision',
      message: `${label}方「${f.name}」缺少有效碰撞尺寸，已回落解析引擎`,
      side,
      unitName: f.name,
    };
  }
  const { radiusX, radiusY, speed, minRange, firstHitDelay, attackDelaySeconds, projectileSpeed } = f.contact;
  if (radiusX === undefined || radiusY === undefined || !(radiusX > 0 && radiusY > 0) || !Number.isFinite(8 * radiusX) || !Number.isFinite(30 * radiusY)) {
    return {
      status: 'fallback',
      reason: 'missing-collision',
      message: `${label}方「${f.name}」缺少有效碰撞尺寸，已回落解析引擎`,
      side,
      unitName: f.name,
    };
  }
  const nums = [f.hp, f.rof, f.acc, f.rng, speed, minRange, firstHitDelay, ...Object.values(f.attack), ...Object.values(f.armor)];
  if (
    !nums.every(Number.isFinite) ||
    f.hp <= EPS ||
    f.acc < 0 ||
    f.acc > 1 ||
    f.rng < 0 ||
    minRange < 0 ||
    minRange > f.rng ||
    firstHitDelay < 0 ||
    speed < 0
  ) {
    return {
      status: 'fallback',
      reason: 'invalid-stats',
      message: `${label}方「${f.name}」战斗属性无效`,
      side,
      unitName: f.name,
    };
  }
  if (attackDelaySeconds !== undefined && (!Number.isFinite(attackDelaySeconds) || attackDelaySeconds < 0)) {
    return {
      status: 'fallback',
      reason: 'invalid-stats',
      message: `${label}方「${f.name}」攻击前摇数值无效`,
      side,
      unitName: f.name,
    };
  }
  if (projectileSpeed !== undefined && (!Number.isFinite(projectileSpeed) || projectileSpeed <= 0)) {
    return {
      status: 'fallback',
      reason: 'invalid-stats',
      message: `${label}方「${f.name}」弹道速度数值无效`,
      side,
      unitName: f.name,
    };
  }
  if (f.trample !== undefined && (!Number.isFinite(f.trample.radius) || f.trample.radius < 0 || !Number.isFinite(f.trample.damage))) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方「${f.name}」践踏参数无效`, side, unitName: f.name };
  }
  if (f.rangedSplash !== undefined && (!Number.isFinite(f.rangedSplash.radius) || f.rangedSplash.radius < 0 || !Number.isFinite(f.rangedSplash.damage))) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方「${f.name}」溅射参数无效`, side, unitName: f.name };
  }
  if (f.passThrough !== undefined && (!Number.isFinite(f.passThrough.ratio) || f.passThrough.ratio < 0)) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方「${f.name}」穿透参数无效`, side, unitName: f.name };
  }
  return null;
}

function checkBuildingSlot(side: Sim2dSide, slot: Sim2dBuildingSlotInput): Sim2dFallback | null {
  const label = sideLabel(side);
  const f = slot.fighter;
  if (
    !Number.isSafeInteger(slot.bid) ||
    slot.bid <= 0 ||
    (slot.placement !== 'front' && slot.placement !== 'middle' && slot.placement !== 'rear') ||
    !Number.isSafeInteger(slot.capacity) ||
    slot.capacity < 0 ||
    !Number.isSafeInteger(slot.primaryShots) ||
    slot.primaryShots < 0
  ) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑槽位配置无效`, side, unitName: f.name };
  }
  const relicCount = slot.relicCount ?? 0;
  if (!Number.isSafeInteger(relicCount) || relicCount < 0) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」圣物数量无效`, side, unitName: f.name };
  }
  const combatGar = buildingCombatGarrisonCount(slot);
  if (combatGar + relicCount > slot.capacity) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」驻军数超过容量上限`, side, unitName: f.name };
  }
  if (!f.contact) {
    return { status: 'fallback', reason: 'missing-collision', message: `${label}方建筑「${f.name}」缺少有效碰撞尺寸`, side, unitName: f.name };
  }
  const { radiusX, radiusY, speed, minRange, firstHitDelay, attackDelaySeconds, projectileSpeed } = f.contact;
  if (radiusX === undefined || radiusY === undefined || !(radiusX > 0 && radiusY > 0) || !Number.isFinite(8 * radiusX) || !Number.isFinite(30 * radiusY)) {
    return { status: 'fallback', reason: 'missing-collision', message: `${label}方建筑「${f.name}」缺少有效碰撞尺寸`, side, unitName: f.name };
  }
  const nums = [f.hp, f.acc, f.rng, speed, minRange, firstHitDelay, ...Object.values(f.attack), ...Object.values(f.armor)];
  if (!nums.every(Number.isFinite) || f.hp <= EPS || speed < 0 || speed > EPS || f.acc < 0 || f.acc > 1 || f.rng < 0 || minRange < 0 || minRange > f.rng || firstHitDelay < 0) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」战斗属性无效`, side, unitName: f.name };
  }
  if (attackDelaySeconds !== undefined && (!Number.isFinite(attackDelaySeconds) || attackDelaySeconds < 0)) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」攻击前摇无效`, side, unitName: f.name };
  }
  if (projectileSpeed !== undefined && (!Number.isFinite(projectileSpeed) || projectileSpeed <= 0)) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」弹道速度无效`, side, unitName: f.name };
  }
  if (slot.secondary !== undefined) {
    const sec = slot.secondary;
    if (
      !Number.isSafeInteger(sec.count) ||
      sec.count < 1 ||
      !Number.isFinite(sec.speed) ||
      sec.speed <= 0 ||
      !Object.values(sec.attacks).every(Number.isFinite)
    ) {
      return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」副弹丸参数无效`, side, unitName: f.name };
    }
  }
  if (buildingSlotCanFire(slot)) {
    if (!Number.isFinite(f.rof) || f.rof <= 0) {
      return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」攻击间隔无效`, side, unitName: f.name };
    }
    const hasPrimaryAtk = slot.primaryShots > 0 && Object.values(f.attack).some((n) => Number.isFinite(n) && n > 0);
    const hasSecAtk = (slot.secondary?.count ?? 0) > 0 && Object.keys(slot.secondary?.attacks ?? {}).length > 0;
    if (!hasPrimaryAtk && !hasSecAtk) {
      return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」缺少有效攻击表`, side, unitName: f.name };
    }
  }
  for (const g of slot.garrison ?? []) {
    if (!Number.isSafeInteger(g.uid) || g.uid <= 0 || !Number.isSafeInteger(g.count) || g.count < 1) {
      return { status: 'fallback', reason: 'invalid-stats', message: `${label}方建筑「${f.name}」驻军组数量无效`, side, unitName: f.name };
    }
    const gErr = checkRowFighter(side, g);
    if (gErr) return gErr;
  }
  return null;
}

/** 唯一 2D 准入与自动降级判定入口；返回 null 表示通过校验 */
export function checkSim2dEligibility(
  input: Pick<Sim2dInput, 'a' | 'b' | 'buildings'> & {
    options?: Pick<NonNullable<Sim2dInput['options']>, 'formation' | 'formationA' | 'formationB' | 'terrain'>;
  },
): Sim2dFallback | null {
  const hasBlds = hasBuildingsInput(input.buildings);
  for (const [side, rows, blds] of [
    ['a', input.a, input.buildings?.a ?? []],
    ['b', input.b, input.buildings?.b ?? []],
  ] as const) {
    const label = sideLabel(side);
    if (!hasBlds) {
      if (!rows.length || rows.length > 3) {
        return { status: 'fallback', reason: 'invalid-stats', message: `${label}方须有 1–3 行单位`, side };
      }
    } else {
      if (rows.length > 3 || blds.length > SIM2D_MAX_BUILDINGS_PER_SIDE || rows.length + blds.length < 1) {
        return { status: 'fallback', reason: 'invalid-stats', message: `${label}方须有 0–3 行单位、0–3 座建筑且至少 1 个参战槽位`, side };
      }
    }
    const seen = new Set<number>();
    let totalCount = 0;
    let totalHp = 0;
    for (const row of rows) {
      if (!Number.isSafeInteger(row.uid) || row.uid <= 0 || !Number.isSafeInteger(row.count) || row.count < 1) {
        return { status: 'fallback', reason: 'invalid-stats', message: `${label}方单位 ID 或数量无效`, side };
      }
      if (seen.has(row.uid)) {
        return { status: 'fallback', reason: 'invalid-stats', message: `${label}方存在重复单位行`, side };
      }
      seen.add(row.uid);
      totalCount += row.count;
      totalHp += row.count * row.fighter.hp;
      if (row.ramGarrison) {
        const rg = row.ramGarrison;
        if (!SIM2D_RAM_CARRIER_IDS.has(row.uid)) {
          return { status: 'fallback', reason: 'invalid-stats', message: `${label}方「${row.fighter.name}」不支持冲车驻军`, side, unitName: row.fighter.name };
        }
        if (
          !Number.isSafeInteger(rg.uid) ||
          rg.uid <= 0 ||
          !Number.isSafeInteger(rg.countPerRam) ||
          rg.countPerRam < 1 ||
          rg.countPerRam > SIM2D_RAM_GARRISON_MAX_PER_RAM
        ) {
          return { status: 'fallback', reason: 'invalid-stats', message: `${label}方冲车驻军单位或人数无效`, side, unitName: row.fighter.name };
        }
        if (typeof rg.datClass !== 'number' || !SIM2D_RAM_ALLOWED_DAT_CLASSES.has(rg.datClass)) {
          return { status: 'fallback', reason: 'invalid-stats', message: `${label}方冲车乘员类别不支持搭乘冲车`, side, unitName: rg.fighter.name };
        }
        const rgTotal = row.count * rg.countPerRam;
        totalCount += rgTotal;
        totalHp += rgTotal * rg.fighter.hp;
      }
    }
    for (const bld of blds) {
      totalCount += 1 + buildingCombatGarrisonCount(bld);
      totalHp += bld.fighter.hp;
      for (const g of bld.garrison ?? []) totalHp += g.count * g.fighter.hp;
    }
    if (totalCount > SIM2D_MAX_PER_SIDE) {
      return {
        status: 'fallback',
        reason: 'over-unit-cap',
        message: `${label}方总数超过 2D 逐单位仿真单侧上限（${SIM2D_MAX_PER_SIDE} 个），已回落快速解析引擎`,
        side,
        limit: SIM2D_MAX_PER_SIDE,
      };
    }
    for (const row of rows) {
      const err = checkRowFighter(side, row);
      if (err) return err;
      if (row.ramGarrison) {
        const rg = row.ramGarrison;
        const rgErr = checkRowFighter(side, { uid: rg.uid, count: row.count * rg.countPerRam, fighter: rg.fighter });
        if (rgErr) return rgErr;
      }
    }
    for (const bld of blds) {
      const err = checkBuildingSlot(side, bld);
      if (err) return err;
    }
    if (!Number.isFinite(totalHp)) {
      return { status: 'fallback', reason: 'invalid-stats', message: `${label}方总生命超出数值范围`, side };
    }
  }
  // P2-4 / Issue 2074 §2.3：双方全部初始实体均满足 speed <= 0 时校验是否至少存在一方射程可达
  const allRows = [...input.a, ...input.b];
  const allBlds = [...(input.buildings?.a ?? []), ...(input.buildings?.b ?? [])];
  const allZeroSpeed =
    allRows.every((r) => (r.fighter.contact?.speed ?? 0) <= EPS) && allBlds.every((b) => (b.fighter.contact?.speed ?? 0) <= EPS);
  if (allZeroSpeed) {
    if (!hasBlds) {
      const gap = computeInitialGap(input.a, input.b);
      const maxRng = allRows.reduce((m, r) => Math.max(m, r.fighter.rng), 0);
      if (gap > maxRng + EPS) {
        return { status: 'fallback', reason: 'zero-speed-unreachable', message: '双方均无法移动进入射程' };
      }
    } else {
      const preview = buildFormations(
        input.a,
        input.b,
        0,
        {
          ...(input.options?.formation ? { formation: input.options.formation } : {}),
          ...(input.options?.formationA ? { formationA: input.options.formationA } : {}),
          ...(input.options?.formationB ? { formationB: input.options.formationB } : {}),
          terrain: input.options?.terrain === 'chokepoint' ? 'chokepoint' : 'open',
        },
        input.buildings,
      );
      if (!hasAnyReachableStaticAttack(preview.units)) {
        return { status: 'fallback', reason: 'zero-speed-unreachable', message: '双方均无法移动进入射程' };
      }
    }
  }
  return null;
}
