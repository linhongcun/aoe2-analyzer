/**
 * issue 2046：2D 回放视图模型状态扩展（动态图例触发门控、阵营实时胶囊 [15..24] 与事件节点去重）。
 * 从 sim2dViewModel.ts / sim2dViewModelHelpers.ts 抽离以守住 ESLint 500/600 行线。
 */
import {
  SIM2D_SPECIAL_MECH_ORDER,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dEvent,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dSide,
  type Sim2dSpecialMechId,
  type Sim2dSpecialTelemetry,
} from '../../../domain/sim2d/types';
import { resolveOpeningVolleyAt } from './sim2dAdapter';
import type { Sim2dPhaseInfo, Sim2dReplayMarker, Sim2dReplayViewModel, Sim2dSideSpecialPill } from './sim2dViewModel';

const PHASE_EPS = 1e-6;

export function computePeakRowHp(replay: Sim2dReplay): { peakRowHp: Float64Array; peakSideHpA: number; peakSideHpB: number } {
  const totalRowsAll = replay.aRowCount + replay.bRowCount;
  const peakRowHp = new Float64Array(totalRowsAll);
  let peakSideHpA = 0;
  let peakSideHpB = 0;
  for (let f = 0; f < replay.frameCount; f++) {
    const base = f * totalRowsAll;
    let sumA = 0;
    let sumB = 0;
    for (let i = 0; i < replay.aRowCount; i++) {
      const h = replay.rowHp[base + i] ?? 0;
      if (h > peakRowHp[i]!) peakRowHp[i] = h;
      sumA += h;
    }
    for (let i = 0; i < replay.bRowCount; i++) {
      const flat = replay.aRowCount + i;
      const h = replay.rowHp[base + flat] ?? 0;
      if (h > peakRowHp[flat]!) peakRowHp[flat] = h;
      sumB += h;
    }
    if (sumA > peakSideHpA) peakSideHpA = sumA;
    if (sumB > peakSideHpB) peakSideHpB = sumB;
  }
  return { peakRowHp, peakSideHpA, peakSideHpB };
}

/** 二分查找最接近时刻 t 的帧索引。 */
export function findSim2dFrameIndex(times: Float64Array, t: number): number {
  const n = times.length;
  if (n <= 1) return 0;
  if (!Number.isFinite(t) || t <= 0) return 0;
  if (t >= (times[n - 1] ?? 0) - PHASE_EPS) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if ((times[mid] ?? 0) <= t + PHASE_EPS) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** 顶栏实时阶段状态机：终局、拉扯、先手、接敌、对射、盲区停火与前进接敌。 */
export function deriveSim2dPhase(vm: Sim2dReplayViewModel, frameIndex: number): Sim2dPhaseInfo {
  const { summary, replay, kind, opening, nonLastRowClearedTimes } = vm;
  const last = Math.max(0, replay.frameCount - 1);
  const f = Math.min(Math.max(0, frameIndex), last);
  const t = replay.times[f] ?? 0;

  if (summary.status === 'disengaged' && (f === last || (summary.keyTimes.disengagedAt !== null && t >= summary.keyTimes.disengagedAt - PHASE_EPS))) {
    return { label: '双方脱离接战', tone: 'link', icon: 'info' };
  }
  if (f === last && summary.status === 'timeout') return { label: '模拟已停止', tone: 'link', icon: 'info' };
  if (f === last) return { label: '战斗结束', tone: 'good', icon: 'check' };

  let anyKiting = false,
    anyMoving = false,
    anyMeleeCombat = false,
    anyRangedCombat = false,
    aliveA = 0,
    aliveB = 0;
  const base = f * replay.unitCount;
  for (let i = 0; i < replay.unitCount; i++) {
    const state = replay.unitFrames[(base + i) * SIM2D_UNIT_FRAME_STRIDE + 4];
    if (state === SIM2D_UNIT_STATE.Dead || state === SIM2D_UNIT_STATE.Unborn) continue;
    if (replay.units[i]!.side === 'a') aliveA++;
    else aliveB++;
    if (state === SIM2D_UNIT_STATE.Kiting) anyKiting = true;
    if (state === SIM2D_UNIT_STATE.Moving) anyMoving = true;
    if (state === SIM2D_UNIT_STATE.Windup || state === SIM2D_UNIT_STATE.Attacking) {
      if (replay.units[i]!.ranged) anyRangedCombat = true;
      else anyMeleeCombat = true;
    }
  }
  const hasProj = (replay.projFrameOffsets[f + 1] ?? 0) > (replay.projFrameOffsets[f] ?? 0);

  if (anyKiting) return { label: '远程拉扯后撤', tone: 'warn', icon: 'footprints' };
  if (kind === 'mixed' && nonLastRowClearedTimes.some((ct) => ct <= t + PHASE_EPS) && anyMoving && !anyMeleeCombat) {
    return { label: '前排清空 · 推进换行', tone: 'warn', icon: 'footprints' };
  }
  const openingVolley = resolveOpeningVolleyAt(opening, t);
  const openingSideAlive = opening ? (opening.side === 'a' ? aliveA : aliveB) > 0 : false;
  if (opening && openingVolley >= 1 && openingSideAlive) {
    const label = opening.isMixedRof ? `远程先手 · 主射手第 ${openingVolley} 轮` : `远程先手齐射 · 第 ${openingVolley} 轮`;
    return { label, tone: 'warn', icon: 'bow-arrow' };
  }
  if (kind === 'mixed' && anyMeleeCombat && (anyRangedCombat || hasProj)) return { label: '混编接敌 · 前后协同交锋', tone: 'bad', icon: 'swords' };
  const inMelee = (summary.keyTimes.meleeContactAt !== null && t >= summary.keyTimes.meleeContactAt - PHASE_EPS) || anyMeleeCombat;
  if (kind === 'one' && inMelee) return { label: '近战接敌 · 换血中', tone: 'bad', icon: 'swords' };
  if (kind !== 'one' && inMelee) return { label: '近战接敌 · 包抄交锋中', tone: 'bad', icon: 'swords' };
  const ffAt = summary.keyTimes.firstFireAt;
  const rfAt = summary.keyTimes.returnFireAt;
  const enteredMutualRanged =
    (rfAt !== null && t >= rfAt - PHASE_EPS) || (summary.keyTimes.firstFireSide === 'both' && ffAt !== null && t >= ffAt - PHASE_EPS);
  if (anyRangedCombat || hasProj || enteredMutualRanged) return { label: '远程对射 · 换血中', tone: 'bad', icon: 'bow-arrow' };
  if (vm.frameAllBlindSide[f] !== null) return { label: '盲区停火', tone: 'warn', icon: 'triangle-alert' };
  return { label: '前进接敌', tone: 'link', icon: 'footprints' };
}

export function auraShortLabelOf(rows: readonly Sim2dRowInput[]): string | null {
  for (const r of rows) {
    const kind = r.special?.unitAura?.kind;
    if (!kind) continue;
    if (kind === 'centurion' || kind === 'elite-centurion') return '百夫长光环';
    if (kind === 'caocao') return '曹操攻速光环';
    if (kind === 'liubei') return '刘备回血光环';
    if (kind === 'sunjian') return '孙坚移速光环';
  }
  return null;
}

export function formationKindOf(rows: readonly Sim2dRowInput[]): 'monaspa' | 'coiled-serpent' | 'shield-wall' | null {
  for (const r of rows) {
    const kind = r.special?.formationAura?.kind;
    if (kind) return kind;
  }
  return null;
}

export function collectActiveLegendMechs(allRowsIn: readonly Sim2dRowInput[], spTel: Sim2dSpecialTelemetry | undefined): Sim2dSpecialMechId[] {
  const mechSet = new Set<Sim2dSpecialMechId>();
  for (const r of allRowsIn) {
    const sp = r.special;
    if (!sp) continue;
    if (sp.unitAura && ((spTel?.a.auraPeakCovered ?? 0) > 0 || (spTel?.b.auraPeakCovered ?? 0) > 0)) mechSet.add('unit-aura');
    if (sp.formationAura && ((spTel?.a.formationPeakValue ?? 0) > 0 || (spTel?.b.formationPeakValue ?? 0) > 0)) mechSet.add('formation-aura');
    if (sp.charge) mechSet.add('charge-attack');
    if (sp.dismount) mechSet.add('dismount');
    if (sp.regen) mechSet.add('regen');
    if (sp.armorStrip) mechSet.add('armor-strip');
    if (sp.killScaling) mechSet.add('kill-scaling');
    if (sp.secondaryProjectile) mechSet.add('secondary-projectile');
    if (sp.dodgeShield) mechSet.add('dodge-shield');
    if (sp.meleeShield) mechSet.add('melee-shield');
    if (sp.meleeReflection && ((spTel?.a.meleeReflectionHits ?? 0) > 0 || (spTel?.b.meleeReflectionHits ?? 0) > 0)) mechSet.add('melee-reflection');
    if (sp.hussiteCover) mechSet.add('hussite-cover');
  }
  collectStatusLegendMechs(spTel, mechSet);
  return SIM2D_SPECIAL_MECH_ORDER.filter((id) => mechSet.has(id));
}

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

/** 同侧充能齐射与首次开火、先手或还击节点间隔 <= 0.15s 时合并去重，不出现双按钮。 */
export function dedupRangedChargeMarkers(markers: Sim2dReplayMarker[]): Sim2dReplayMarker[] {
  return markers.filter((m) => {
    if (m.kind !== 'first-ranged-charge') return true;
    return !markers.some(
      (other) =>
        (other.kind === 'first-fire' || other.kind === 'opening-start' || other.kind === 'return-fire') &&
        (other.side === undefined || other.side === m.side) &&
        Math.abs(other.t - m.t) <= 0.15 + 1e-6,
    );
  });
}
