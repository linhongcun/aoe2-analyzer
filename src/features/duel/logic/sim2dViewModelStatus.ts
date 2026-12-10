/**
 * issue 2046：2D 回放视图模型状态扩展（动态图例触发门控、阵营实时胶囊 [15..24] 与事件节点去重）。
 * 从 sim2dViewModel.ts / sim2dViewModelHelpers.ts 抽离以守住 ESLint 500/600 行线。
 */
import type { Sim2dEvent, Sim2dSide, Sim2dSpecialMechId, Sim2dSpecialTelemetry } from '../../../domain/sim2d/types';
import type { Sim2dReplayMarker, Sim2dSideSpecialPill } from './sim2dViewModel';

export function collectStatusLegendMechs(spTel: Sim2dSpecialTelemetry | undefined, mechSet: Set<Sim2dSpecialMechId>): void {
  if (!spTel) return;
  const a = spTel.a;
  const b = spTel.b;
  if (a.bleedTriggers + a.poisonTriggers + b.bleedTriggers + b.poisonTriggers > 0) {
    mechSet.add('on-hit-dot');
  }
  if (a.slowTriggers + a.rangedChargeSlows + b.slowTriggers + b.rangedChargeSlows > 0) {
    mechSet.add('on-hit-slow');
  }
  if (a.lowHpTransformUnits + b.lowHpTransformUnits > 0) {
    mechSet.add('low-hp-transform');
  }
  if ((a.deathHealZones > 0 && Math.round(a.deathHealHealed) > 0) || (b.deathHealZones > 0 && Math.round(b.deathHealHealed) > 0)) {
    mechSet.add('death-heal');
  }
  if (a.rangedChargeShots + b.rangedChargeShots > 0) {
    mechSet.add('ranged-charge');
  }
}

export function appendStatusSpecialPills(sf: Float32Array, sOff: number, pills: Sim2dSideSpecialPill[]): void {
  const bleedDmg = Math.round(sf[sOff + 15] ?? 0);
  const poisonDmg = Math.round(sf[sOff + 16] ?? 0);
  const slowedNow = Math.round(sf[sOff + 17] ?? 0);
  const atkSpeedPeak = Math.round(sf[sOff + 18] ?? 0);
  const atkSpeedMinRof = sf[sOff + 19] ?? 0;
  const konaDmg = Math.round(sf[sOff + 20] ?? 0);
  const hamaskDmg = Math.round(sf[sOff + 21] ?? 0);
  const transformUnits = Math.round(sf[sOff + 22] ?? 0);
  const deathHeal = Math.round(sf[sOff + 23] ?? 0);
  const rangedChargeShots = Math.round(sf[sOff + 24] ?? 0);

  if (bleedDmg >= 1) pills.push({ key: 'bleed', label: `流血累计 ${bleedDmg} 点`, tone: 'bad' });
  if (poisonDmg >= 1) pills.push({ key: 'poison', label: `箭毒累计 ${poisonDmg} 点`, tone: 'bad' });
  if (slowedNow > 0) pills.push({ key: 'slowed', label: `受减速 ${slowedNow} 人`, tone: 'link' });
  if (atkSpeedPeak > 0 && atkSpeedMinRof > 0) {
    pills.push({ key: 'atk-speed', label: `叠攻速最高 ${atkSpeedPeak} 层（${atkSpeedMinRof.toFixed(1)}s）`, tone: 'warn' });
  }
  if (konaDmg >= 1) pills.push({ key: 'damaged-bonus', label: `伤员增伤 +${konaDmg}`, tone: 'warn' });
  if (hamaskDmg >= 1) pills.push({ key: 'hamask-bonus', label: `失血增伤 +${hamaskDmg}`, tone: 'warn' });
  if (transformUnits > 0) pills.push({ key: 'low-hp-transform', label: `破盾变身 ${transformUnits} 人`, tone: 'warn' });
  if (deathHeal >= 1) pills.push({ key: 'death-heal', label: `阵亡回血 +${deathHeal}`, tone: 'good' });
  if (rangedChargeShots > 0) pills.push({ key: 'ranged-charge', label: `充能远程 ${rangedChargeShots} 次`, tone: 'warn' });
}

export interface StatusMarkerSeen {
  readonly lowHpTransform: Set<Sim2dSide>;
  readonly deathHeal: Set<Sim2dSide>;
  readonly rangedCharge: Set<Sim2dSide>;
}

export function pushStatusReplayMarker(
  ev: Sim2dEvent,
  f: number,
  t: number,
  ts: string,
  lastFrame: number,
  seen: StatusMarkerSeen,
  markers: Sim2dReplayMarker[],
): boolean {
  if (ev.kind === 'first_low_hp_transform' && (ev.side === 'a' || ev.side === 'b') && !seen.lowHpTransform.has(ev.side) && f > 0 && f < lastFrame) {
    seen.lowHpTransform.add(ev.side);
    markers.push({
      id: `first-low-hp-transform-${ev.side}`,
      kind: 'first-low-hp-transform',
      frameIndex: f,
      t,
      label: `${ev.side.toUpperCase()} 首次低血变身 ${ts}s`,
      side: ev.side,
    });
    return true;
  }
  if (ev.kind === 'first_death_heal' && (ev.side === 'a' || ev.side === 'b') && !seen.deathHeal.has(ev.side) && f > 0 && f < lastFrame) {
    seen.deathHeal.add(ev.side);
    markers.push({
      id: `first-death-heal-${ev.side}`,
      kind: 'first-death-heal',
      frameIndex: f,
      t,
      label: `${ev.side.toUpperCase()} 首次阵亡回血 ${ts}s`,
      side: ev.side,
    });
    return true;
  }
  if (ev.kind === 'first_ranged_charge' && (ev.side === 'a' || ev.side === 'b') && !seen.rangedCharge.has(ev.side) && f > 0 && f < lastFrame) {
    seen.rangedCharge.add(ev.side);
    markers.push({
      id: `first-ranged-charge-${ev.side}`,
      kind: 'first-ranged-charge',
      frameIndex: f,
      t,
      label: `${ev.side.toUpperCase()} 充能齐射 ${ts}s`,
      side: ev.side,
    });
    return true;
  }
  return false;
}

/** 同侧 first-ranged-charge 与 first-fire / opening-start 间隔 <= 0.15s 时合并去重，不出现双按钮。 */
export function dedupRangedChargeMarkers(markers: Sim2dReplayMarker[]): Sim2dReplayMarker[] {
  return markers.filter((m) => {
    if (m.kind !== 'first-ranged-charge') return true;
    return !markers.some(
      (other) =>
        (other.kind === 'first-fire' || other.kind === 'opening-start') &&
        (other.side === undefined || other.side === m.side) &&
        Math.abs(other.t - m.t) <= 0.15 + 1e-6,
    );
  });
}
