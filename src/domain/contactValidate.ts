import type { Fighter, FighterPassThrough, FighterRangedSplash, FighterTrample } from './duelFighter';
import { applyPassThroughSecondary, applyRangedSplashSecondary } from './rangedAoeGeom';

export const FIGHT_CAP = 200;
export const FIGHT_TIME = 600;
export const EVENT_CAP = 20_000;
export const ATTACK_CAP = 1_000_000;
const EPS = 1e-9;
const TRAMPLE_GEOM_EPS = 1e-6;
const MAX_TRAMPLE_EXTRA_TARGETS = 6;
const DEFAULT_COLLISION_RADIUS = 0.25;

export function activeMeleeTrample(fighter: Pick<Fighter, 'ranged' | 'trample'>): FighterTrample | null {
  if (fighter.ranged || !fighter.trample) return null;
  const { radius, damage } = fighter.trample;
  if (!Number.isFinite(radius) || !Number.isFinite(damage) || radius <= EPS || Math.abs(damage) <= EPS) return null;
  return fighter.trample;
}

export function activeRangedSplash(fighter: Pick<Fighter, 'ranged' | 'rangedSplash'>): FighterRangedSplash | null {
  if (!fighter.ranged || !fighter.rangedSplash) return null;
  const { radius, damage } = fighter.rangedSplash;
  if (!Number.isFinite(radius) || !Number.isFinite(damage) || radius <= EPS || Math.abs(damage) <= EPS) return null;
  return fighter.rangedSplash;
}

export function activePassThrough(fighter: Pick<Fighter, 'ranged' | 'passThrough'>): FighterPassThrough | null {
  if (!fighter.ranged || !fighter.passThrough) return null;
  const { ratio } = fighter.passThrough;
  if (!Number.isFinite(ratio) || ratio <= EPS) return null;
  return fighter.passThrough;
}

export function fighterHasAnyAoe(fighter: Pick<Fighter, 'ranged' | 'trample' | 'rangedSplash' | 'passThrough'>): boolean {
  return activeMeleeTrample(fighter) !== null || activeRangedSplash(fighter) !== null || activePassThrough(fighter) !== null;
}

export interface ArmyRow {
  uid: number;
  count: number;
  fighter: Fighter;
}
export interface ArmyLoss {
  uid: number;
  initial: number;
  lost: number;
  alive: number;
  hp: number;
}
export interface ArmyResult {
  rows: ArmyLoss[];
  total: Omit<ArmyLoss, 'uid'>;
}

export function contactFighterError(f: Fighter): string | null {
  if (f.canAttack === false || f.contact?.repeatableAttack === false || f.rof <= 0 || !Object.values(f.attack).some((n) => n > 0))
    return '没有可重复的普通攻击。请更换该单位后重算。';
  if (!f.contact) return '缺少有效碰撞数据';
  const { radiusX, radiusY, speed, minRange, firstHitDelay } = f.contact;
  if (radiusX === undefined || radiusY === undefined || !(radiusX > 0 && radiusY > 0) || !Number.isFinite(8 * radiusX) || !Number.isFinite(30 * radiusY))
    return '缺少有效碰撞数据';
  if (
    ![f.hp, f.rof, f.acc, f.rng, speed, minRange, firstHitDelay, ...Object.values(f.attack), ...Object.values(f.armor)].every(Number.isFinite) ||
    f.hp <= EPS ||
    f.acc < 0 ||
    f.acc > 1 ||
    f.rng < 0 ||
    minRange < 0 ||
    minRange > f.rng ||
    firstHitDelay < 0
  )
    return '战斗属性无效';
  if (f.trample !== undefined && (!Number.isFinite(f.trample.radius) || f.trample.radius < 0 || !Number.isFinite(f.trample.damage))) {
    return '战斗属性无效';
  }
  if (f.rangedSplash !== undefined && (!Number.isFinite(f.rangedSplash.radius) || f.rangedSplash.radius < 0 || !Number.isFinite(f.rangedSplash.damage))) {
    return '战斗属性无效';
  }
  if (f.passThrough !== undefined && (!Number.isFinite(f.passThrough.ratio) || f.passThrough.ratio < 0)) {
    return '战斗属性无效';
  }
  return null;
}

export function validateContactInputs(a: readonly ArmyRow[], b: readonly ArmyRow[], maxTime: number, maxEvents: number, maxAttacks: number): string | null {
  if (!Number.isFinite(maxTime) || maxTime < 0 || maxTime > FIGHT_TIME) return '模拟时限无效';
  if (
    !Number.isSafeInteger(maxEvents) ||
    maxEvents < 1 ||
    maxEvents > EVENT_CAP ||
    !Number.isSafeInteger(maxAttacks) ||
    maxAttacks < 1 ||
    maxAttacks > ATTACK_CAP
  )
    return '运算资源上限无效';
  for (const [side, army] of [
    ['A', a],
    ['B', b],
  ] as const) {
    if (!army.length || army.length > 3) return `${side} 方须有 1–3 行`;
    if (new Set(army.map((r) => r.uid)).size !== army.length) return `${side} 方有重复单位`;
    if (army.some((r) => !Number.isSafeInteger(r.uid) || r.uid <= 0 || !Number.isSafeInteger(r.count) || r.count < 1)) return `${side} 方单位或数量无效`;
    if (army.reduce((s, r) => s + r.count, 0) > FIGHT_CAP) return `${side} 方超过每方 ${FIGHT_CAP} 个单位的模拟上限。请调低数量、预算或采集时间后重算。`;
    for (const row of army) {
      const reason = contactFighterError(row.fighter);
      if (reason) return `${side} 方的${row.fighter.name}${reason}`;
    }
    if (!Number.isFinite(army.reduce((sum, row) => sum + row.count * row.fighter.hp, 0))) return `${side} 方总生命超出数值范围`;
  }
  return null;
}

function safeCollisionRadius(r?: number): number {
  return typeof r === 'number' && Number.isFinite(r) && r > EPS ? r : DEFAULT_COLLISION_RADIUS;
}

/** 确定性单刀最大副目标数上限（一维前向半平面覆盖面积 / 目标碰撞包围盒，上限为等圆接吻数 6）。 */
export function trampleExtraTargetCap(radius: number, targetRadiusX?: number, targetRadiusY?: number): number {
  if (!Number.isFinite(radius) || radius <= EPS) return 0;
  const rx = safeCollisionRadius(targetRadiusX);
  const ry = safeCollisionRadius(targetRadiusY);
  const raw = Math.floor((Math.PI / 8) * ((radius * radius) / (rx * ry)) + TRAMPLE_GEOM_EPS);
  return Math.min(MAX_TRAMPLE_EXTRA_TARGETS, Math.max(1, raw));
}

/** 单兵群战单刀估算波及副目标数（敌方 <= 1 严格为 0）。 */
export function estimateTrampleExtraTargets(radius: number, targetRadiusX: number | undefined, targetRadiusY: number | undefined, enemyCount: number): number {
  if (!Number.isFinite(enemyCount) || enemyCount <= 1) return 0;
  return Math.min(Math.floor(enemyCount) - 1, trampleExtraTargetCap(radius, targetRadiusX, targetRadiusY));
}

/** 混编对战单刀估算波及副目标数峰值（空行数组或敌方总数 <= 1 严格为 0）。 */
export function estimateMixedTrampleExtraTargets(radius: number, enemyRows: readonly { rx?: number; ry?: number }[], enemyTotal: number): number {
  if (!Number.isFinite(enemyTotal) || enemyTotal <= 1 || !enemyRows.length) return 0;
  let best = 0;
  for (const row of enemyRows) {
    const cap = trampleExtraTargetCap(radius, row.rx, row.ry);
    if (cap > best) best = cap;
  }
  return Math.min(Math.floor(enemyTotal) - 1, best);
}

/** 统一行生命汇总：供 summarizeArmy 与回放逐帧/末帧共用，杜绝副伤血线还原失真。 */
export function rowTotalHp(row: { alive: number; headHp: number; unitHps?: readonly number[] | null; fighter: Pick<Fighter, 'hp'> }): number {
  if (row.alive <= 0) return 0;
  if (row.unitHps) {
    let sum = 0;
    for (let i = 0; i < row.unitHps.length; i++) sum += row.unitHps[i]!;
    return sum;
  }
  return row.headHp + (row.alive - 1) * row.fighter.hp;
}

export function summarizeArmy(
  rows: readonly { uid: number; count: number; alive: number; headHp: number; unitHps?: readonly number[] | null; fighter: Fighter }[],
): ArmyResult {
  const values = rows.map((r) => ({
    uid: r.uid,
    initial: r.count,
    lost: r.count - r.alive,
    alive: r.alive,
    hp: rowTotalHp(r),
  }));
  return {
    rows: values,
    total: values.reduce((s, r) => ({ initial: s.initial + r.initial, lost: s.lost + r.lost, alive: s.alive + r.alive, hp: s.hp + r.hp }), {
      initial: 0,
      lost: 0,
      alive: 0,
      hp: 0,
    }),
  };
}

export function meleeAcross(row: { radiusY: number }, target: { alive: number; radiusY: number }): number {
  return Math.max(1, Math.floor((Math.sqrt(target.alive) * target.radiusY) / row.radiusY + EPS));
}

function removeDeadUnits(row: { alive: number; headHp: number; unitHps: number[] | null; fighter: Pick<Fighter, 'hp'> }): void {
  const hps = row.unitHps;
  if (!hps) return;
  let write = 0;
  for (let i = 0; i < hps.length; i++) {
    const hp = hps[i]!;
    if (hp > EPS) {
      if (write !== i) hps[write] = hp;
      write++;
    }
  }
  if (write !== hps.length) hps.length = write;
  row.alive = hps.length;
  row.headHp = hps.length > 0 ? hps[0]! : row.fighter.hp;
}

export function applyVolleyAttacks<
  R extends {
    alive: number;
    headHp: number;
    unitHps: number[] | null;
    splashCursor: number;
    radiusX: number;
    radiusY: number;
    minRange: number;
    fighter: Fighter;
  },
>(
  shots: readonly (readonly { count: number; distance: number; minDist: number }[])[],
  sourceRows: readonly R[],
  targetRows: readonly R[],
  targetSetback: readonly number[],
  damage: readonly (readonly number[])[],
): void {
  let to = 0;
  attackRows: for (const [from, ranks] of shots.entries()) {
    const attacker = sourceRows[from]!;
    const trample = activeMeleeTrample(attacker.fighter);
    const rangedSplash = activeRangedSplash(attacker.fighter);
    const passThrough = activePassThrough(attacker.fighter);
    for (const { count, distance, minDist } of ranks) {
      for (let n = 0; n < count; n++) {
        while (targetRows[to] && !targetRows[to]!.alive) to++;
        const row = targetRows[to];
        if (!row) return;
        const targetDistance = distance + targetSetback[to]!;
        const targetMinDistance = minDist + targetSetback[to]!;
        if (targetDistance - attacker.fighter.rng > EPS || targetMinDistance + EPS < attacker.minRange) continue attackRows;
        const hit = damage[from]![to]!;
        if (!hit) continue attackRows;
        if (!row.unitHps) {
          row.headHp -= hit;
          if (row.headHp <= EPS) {
            row.alive--;
            row.headHp = row.fighter.hp;
          }
          continue;
        }
        const hps = row.unitHps;
        hps[0]! -= hit;
        if (!trample && !rangedSplash && !passThrough) {
          removeDeadUnits(row);
          continue;
        }
        const touchedBackRows: R[] = [];
        if (trample) {
          const primaryCap = trampleExtraTargetCap(trample.radius, row.radiusX, row.radiusY);
          let remainingSlots = primaryCap;
          const sameRowOthers = hps.length - 1;
          if (remainingSlots > 0 && sameRowOthers > 0) {
            const take = Math.min(remainingSlots, sameRowOthers);
            const windowSize = Math.min(sameRowOthers, Math.max(primaryCap, count * primaryCap));
            const secDmg = trample.damage < 0 ? Math.abs(trample.damage) : hit * trample.damage;
            const start = row.splashCursor % windowSize;
            for (let j = 0; j < take; j++) {
              const slot = 1 + ((start + j) % windowSize);
              hps[slot]! -= secDmg;
            }
            row.splashCursor = (start + take) % windowSize;
            remainingSlots -= take;
          }
          if (remainingSlots > 0) {
            const primarySetback = targetSetback[to]!;
            for (let r = to + 1; r < targetRows.length && remainingSlots > 0; r++) {
              const backRow = targetRows[r]!;
              if (!backRow.alive || !backRow.unitHps?.length) continue;
              const relDepth = targetSetback[r]! - primarySetback;
              if (relDepth > trample.radius + TRAMPLE_GEOM_EPS) break;
              const backHps = backRow.unitHps;
              const backCap = trampleExtraTargetCap(trample.radius, backRow.radiusX, backRow.radiusY);
              const take = Math.min(remainingSlots, backCap, backHps.length);
              if (take <= 0) continue;
              const backHit = damage[from]![r]!;
              const secDmg = trample.damage < 0 ? Math.abs(trample.damage) : backHit * trample.damage;
              const windowSize = Math.min(backHps.length, Math.max(backCap, count * backCap));
              const start = backRow.splashCursor % windowSize;
              for (let j = 0; j < take; j++) {
                const slot = (start + j) % windowSize;
                backHps[slot]! -= secDmg;
              }
              backRow.splashCursor = (start + take) % windowSize;
              remainingSlots -= take;
              if (!touchedBackRows.includes(backRow)) touchedBackRows.push(backRow);
            }
          }
        }
        if (rangedSplash) {
          applyRangedSplashSecondary(rangedSplash, row, targetRows, targetSetback, damage[from]!, to, count, hit, touchedBackRows);
        }
        if (passThrough) {
          applyPassThroughSecondary(passThrough, row, targetRows, damage[from]!, to, count, hit, touchedBackRows);
        }
        removeDeadUnits(row);
        for (const backRow of touchedBackRows) removeDeadUnits(backRow);
      }
    }
  }
}
