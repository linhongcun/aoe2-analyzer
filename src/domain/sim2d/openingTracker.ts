/**
 * 单边远程先手窗口真源追踪器：统一消费攻击释放、近战接敌、盲区、脱离接战与活跃交战结束信号。
 * 本模块只依赖 2D 运行时纯类型与距离工具，不依赖 React、数据载荷或 Worker 宿主。
 */
import { compareMirrorTie, edgeDistance, isAboveMinRange } from './targeting';
import type { Sim2dEvent, Sim2dKeyTimes, Sim2dRuntimeUnit, Sim2dSide } from './types';

const EPS = 1e-6;

/** 单边远程先手窗口的五类规范截止原因。 */
export type Sim2dOpeningEndReason = 'return-fire' | 'melee-contact' | 'all-blind' | 'disengaged' | 'enemy-annihilated';

/** 引擎直出的单边远程先手真源摘要；有无逐帧回放时完全同源。 */
export interface Sim2dOpeningWindow {
  readonly side: Sim2dSide;
  readonly startAt: number;
  readonly endAt: number;
  readonly duration: number;
  readonly endReason: Sim2dOpeningEndReason;
  readonly volleys: number;
  readonly volleyTimes: readonly number[];
  readonly releaseCount: number;
  readonly isMixedRof: boolean;
}

interface ReleaseRecord {
  readonly t: number;
  readonly entityId: number;
  readonly side: Sim2dSide;
  readonly baseRof: number;
}

/** 判定指定侧全部存活且具开火能力的远程实体是否同时陷入最小射程盲区。 */
export function isSideAllBlind(units: readonly Sim2dRuntimeUnit[], side: Sim2dSide): boolean {
  let shooterCount = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive || u.side !== side) continue;
    const isShooter = u.entityKind === 'building' ? Boolean(u.canFire) : u.fighter.ranged;
    if (!isShooter) continue;
    shooterCount++;
    if (!(u.minRange > EPS)) return false;
    let hasTooClose = false;
    let hasInBand = false;
    for (let j = 0; j < units.length; j++) {
      const foe = units[j]!;
      if (!foe.alive || foe.side === side) continue;
      const d = edgeDistance(u, foe);
      if (isAboveMinRange(u.minRange, d) && d <= u.fighter.rng + EPS) {
        hasInBand = true;
        break;
      }
      if (d < u.minRange - EPS) hasTooClose = true;
    }
    if (!hasTooClose || hasInBand) return false;
  }
  return shooterCount > 0;
}

function betterMirrorUnit(cur: Sim2dRuntimeUnit | null, cand: Sim2dRuntimeUnit): Sim2dRuntimeUnit {
  return cur === null || compareMirrorTie(cand, cur) < 0 ? cand : cur;
}

export class Sim2dOpeningTracker {
  private firstFireAt: number | null = null;
  private firstFireSide: Sim2dSide | 'both' | null = null;
  private firstFireAtA: number | null = null;
  private firstFireAtB: number | null = null;
  private returnFireAt: number | null = null;
  private returnFireSide: Sim2dSide | null = null;
  private meleeContactAt: number | null = null;
  private allBlindAt: number | null = null;
  private disengagedAt: number | null = null;
  private activeCombatEndAt: number | null = null;
  private readonly releases: ReleaseRecord[] = [];
  private tickFirstA: Sim2dRuntimeUnit | null = null;
  private tickFirstB: Sim2dRuntimeUnit | null = null;
  private tickMeleeUnit: Sim2dRuntimeUnit | null = null;
  private firedThisTickA = false;
  private firedThisTickB = false;
  private emittedFirstFire = false;
  private emittedReturnFire = false;
  private emittedMelee = false;

  recordRangedRelease(u: Sim2dRuntimeUnit, time: number): void {
    if (u.side === 'a') {
      if (this.firstFireAtA === null) this.firstFireAtA = time;
      this.tickFirstA = betterMirrorUnit(this.tickFirstA, u);
      this.firedThisTickA = true;
    } else {
      if (this.firstFireAtB === null) this.firstFireAtB = time;
      this.tickFirstB = betterMirrorUnit(this.tickFirstB, u);
      this.firedThisTickB = true;
    }
    if (!this.hasCutoffBefore(time)) {
      this.releases.push({ t: time, entityId: u.id, side: u.side, baseRof: u.fighter.rof });
    }
  }

  recordMeleeContact(u: Sim2dRuntimeUnit, time: number): void {
    if (this.meleeContactAt !== null) return;
    this.meleeContactAt = time;
    this.tickMeleeUnit = u;
  }

  finishPhase2Tick(time: number, units: readonly Sim2dRuntimeUnit[], recordEvent: (ev: Sim2dEvent) => void, pinEventFrame: (eventTime: number) => void): void {
    this.refreshFirstFire();
    if (!this.emittedFirstFire && this.firstFireAt !== null && this.firstFireSide !== null) {
      const unit = this.firstFireSide === 'both' ? this.pickBothFireUnit() : this.firstFireSide === 'a' ? this.tickFirstA : this.tickFirstB;
      recordEvent({
        kind: 'first_fire',
        t: this.firstFireAt,
        side: this.firstFireSide,
        ...(unit ? { rowIndex: unit.rowIndex, uid: unit.uid, x: unit.x, y: unit.y } : {}),
      });
      this.emittedFirstFire = true;
    }

    if (!this.emittedMelee && this.meleeContactAt !== null) {
      const u = this.tickMeleeUnit;
      recordEvent({
        kind: 'melee_contact',
        t: this.meleeContactAt,
        ...(u ? { side: u.side, rowIndex: u.rowIndex, uid: u.uid, x: u.x, y: u.y } : {}),
      });
      this.emittedMelee = true;
    }

    if (
      this.firstFireAt !== null &&
      (this.firstFireSide === 'a' || this.firstFireSide === 'b') &&
      time > this.firstFireAt + EPS &&
      this.allBlindAt === null &&
      !(this.firstFireSide === 'a' ? this.firedThisTickA : this.firedThisTickB) &&
      isSideAllBlind(units, this.firstFireSide)
    ) {
      this.allBlindAt = time;
    }

    this.refreshReturnFire();
    if (
      !this.emittedReturnFire &&
      this.returnFireAt !== null &&
      this.returnFireSide !== null &&
      Math.abs(this.returnFireAt - time) <= EPS &&
      this.meleeContactAt === null &&
      this.allBlindAt === null &&
      this.disengagedAt === null
    ) {
      const u = this.returnFireSide === 'a' ? this.tickFirstA : this.tickFirstB;
      recordEvent({
        kind: 'return_fire',
        t: this.returnFireAt,
        side: this.returnFireSide,
        ...(u ? { rowIndex: u.rowIndex, uid: u.uid, x: u.x, y: u.y } : {}),
      });
      pinEventFrame(this.returnFireAt);
      this.emittedReturnFire = true;
    }

    this.tickFirstA = null;
    this.tickFirstB = null;
    this.tickMeleeUnit = null;
    this.firedThisTickA = false;
    this.firedThisTickB = false;
  }

  markCombatEnded(time: number): void {
    if (this.activeCombatEndAt === null) this.activeCombatEndAt = time;
  }

  markDisengaged(time: number): void {
    if (this.disengagedAt === null) this.disengagedAt = time;
  }

  finalize(finalTime: number): { readonly keyTimes: Sim2dKeyTimes; readonly opening: Sim2dOpeningWindow | null } {
    this.refreshFirstFire();
    this.refreshReturnFire();
    const keyTimes: Sim2dKeyTimes = {
      firstFireAt: this.firstFireAt,
      firstFireSide: this.firstFireSide,
      firstFireAtA: this.firstFireAtA,
      firstFireAtB: this.firstFireAtB,
      returnFireAt: this.returnFireAt,
      returnFireSide: this.returnFireSide,
      meleeContactAt: this.meleeContactAt,
      disengagedAt: this.disengagedAt,
    };
    if (this.firstFireAt === null || (this.firstFireSide !== 'a' && this.firstFireSide !== 'b')) return { keyTimes, opening: null };
    if (this.meleeContactAt !== null && this.meleeContactAt <= this.firstFireAt + EPS) return { keyTimes, opening: null };

    const side = this.firstFireSide;
    const combatEndAt = this.activeCombatEndAt ?? finalTime;
    const candidates: readonly { readonly t: number; readonly reason: Sim2dOpeningEndReason; readonly rank: number }[] = [
      ...(this.meleeContactAt !== null ? [{ t: this.meleeContactAt, reason: 'melee-contact' as const, rank: 0 }] : []),
      ...(this.disengagedAt !== null ? [{ t: this.disengagedAt, reason: 'disengaged' as const, rank: 1 }] : []),
      { t: combatEndAt, reason: 'enemy-annihilated' as const, rank: 2 },
      ...(this.allBlindAt !== null ? [{ t: this.allBlindAt, reason: 'all-blind' as const, rank: 3 }] : []),
      ...(this.returnFireAt !== null ? [{ t: this.returnFireAt, reason: 'return-fire' as const, rank: 4 }] : []),
    ];
    let endAt = Number.POSITIVE_INFINITY;
    let endReason: Sim2dOpeningEndReason = 'enemy-annihilated';
    let bestRank = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      if (c.t < endAt - EPS || (Math.abs(c.t - endAt) <= EPS && c.rank < bestRank)) {
        endAt = c.t;
        endReason = c.reason;
        bestRank = c.rank;
      }
    }
    if (!Number.isFinite(endAt) || endAt <= this.firstFireAt + EPS) return { keyTimes, opening: null };

    const filtered = this.releases.filter((r) => r.side === side && r.t < endAt - EPS);
    if (filtered.length === 0) return { keyTimes, opening: null };
    const byEntity = new Map<number, number[]>();
    const rofs: number[] = [];
    for (const r of filtered) {
      const list = byEntity.get(r.entityId);
      if (list) list.push(r.t);
      else byEntity.set(r.entityId, [r.t]);
      if (!rofs.some((x) => Math.abs(x - r.baseRof) <= EPS)) rofs.push(r.baseRof);
    }
    const entityTimes = [...byEntity.values()].map((list) => list.sort((x, y) => x - y));
    const volleys = entityTimes.reduce((m, list) => Math.max(m, list.length), 0);
    const volleyTimes: number[] = [];
    for (let k = 0; k < volleys; k++) {
      let t = Number.POSITIVE_INFINITY;
      for (const list of entityTimes) if (list.length > k) t = Math.min(t, list[k]!);
      if (!Number.isFinite(t)) break;
      volleyTimes.push(Number(t.toFixed(6)));
    }
    if (volleyTimes.length !== volleys || volleys <= 0) return { keyTimes, opening: null };
    return {
      keyTimes,
      opening: {
        side,
        startAt: this.firstFireAt,
        endAt,
        duration: Number(Math.max(0, endAt - this.firstFireAt).toFixed(6)),
        endReason,
        volleys,
        volleyTimes,
        releaseCount: filtered.length,
        isMixedRof: rofs.length >= 2,
      },
    };
  }

  private refreshFirstFire(): void {
    if (this.firstFireAt !== null) return;
    if (this.firstFireAtA === null && this.firstFireAtB === null) return;
    if (this.firstFireAtA !== null && this.firstFireAtB !== null && Math.abs(this.firstFireAtA - this.firstFireAtB) <= EPS) {
      this.firstFireAt = Math.min(this.firstFireAtA, this.firstFireAtB);
      this.firstFireSide = 'both';
      return;
    }
    if (this.firstFireAtA !== null && (this.firstFireAtB === null || this.firstFireAtA < this.firstFireAtB - EPS)) {
      this.firstFireAt = this.firstFireAtA;
      this.firstFireSide = 'a';
      return;
    }
    if (this.firstFireAtB !== null) {
      this.firstFireAt = this.firstFireAtB;
      this.firstFireSide = 'b';
    }
  }

  private refreshReturnFire(): void {
    if (this.returnFireAt !== null || this.firstFireAt === null || (this.firstFireSide !== 'a' && this.firstFireSide !== 'b')) return;
    const otherSide: Sim2dSide = this.firstFireSide === 'a' ? 'b' : 'a';
    const otherAt = otherSide === 'a' ? this.firstFireAtA : this.firstFireAtB;
    if (otherAt !== null && otherAt > this.firstFireAt + EPS) {
      this.returnFireAt = otherAt;
      this.returnFireSide = otherSide;
    }
  }

  private pickBothFireUnit(): Sim2dRuntimeUnit | null {
    if (this.tickFirstA && this.tickFirstB) return compareMirrorTie(this.tickFirstA, this.tickFirstB) <= 0 ? this.tickFirstA : this.tickFirstB;
    return this.tickFirstA ?? this.tickFirstB;
  }

  private hasCutoffBefore(time: number): boolean {
    const cutoff = [this.meleeContactAt, this.allBlindAt, this.disengagedAt, this.activeCombatEndAt, this.returnFireAt]
      .filter((t): t is number => t !== null)
      .reduce((m, t) => Math.min(m, t), Number.POSITIVE_INFINITY);
    return cutoff < time - EPS;
  }
}
