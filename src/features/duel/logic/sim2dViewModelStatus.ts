/** 2D 回放视图模型状态扩展（动态图例触发门控、阵营实时胶囊与事件节点去重）。 */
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
  let peakSideHpA = 0, peakSideHpB = 0;
  for (let f = 0; f < replay.frameCount; f++) {
    const base = f * totalRowsAll;
    let sumA = 0, sumB = 0;
    for (let i = 0; i < totalRowsAll; i++) {
      const h = replay.rowHp[base + i] ?? 0;
      if (h > peakRowHp[i]!) peakRowHp[i] = h;
      if (i < replay.aRowCount) sumA += h;
      else sumB += h;
    }
    if (sumA > peakSideHpA) peakSideHpA = sumA;
    if (sumB > peakSideHpB) peakSideHpB = sumB;
  }
  return { peakRowHp, peakSideHpA, peakSideHpB };
}

/** 二分查找最接近时刻 t 的帧索引。 */
export function findSim2dFrameIndex(times: Float64Array, t: number): number {
  const n = times.length;
  if (n <= 1 || !Number.isFinite(t) || t <= 0) return 0;
  if (t >= (times[n - 1] ?? 0) - PHASE_EPS) return n - 1;
  let lo = 0, hi = n - 1;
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
  if (f === last) return summary.status === 'timeout' ? { label: '模拟已停止', tone: 'link', icon: 'info' } : { label: '战斗结束', tone: 'good', icon: 'check' };

  let anyKiting = false, anyMoving = false, anyMeleeCombat = false, anyRangedCombat = false, aliveA = 0, aliveB = 0;
  const base = f * replay.unitCount;
  for (let i = 0; i < replay.unitCount; i++) {
    const state = replay.unitFrames[(base + i) * SIM2D_UNIT_FRAME_STRIDE + 4];
    if (state === SIM2D_UNIT_STATE.Dead || state === SIM2D_UNIT_STATE.Unborn) continue;
    if (replay.units[i]!.side === 'a') aliveA++;
    else aliveB++;
    if (state === SIM2D_UNIT_STATE.Kiting) anyKiting = true;
    else if (state === SIM2D_UNIT_STATE.Moving) anyMoving = true;
    else if (state === SIM2D_UNIT_STATE.Windup || state === SIM2D_UNIT_STATE.Attacking) {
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
  if (opening && openingVolley >= 1 && (opening.side === 'a' ? aliveA : aliveB) > 0) {
    return { label: opening.isMixedRof ? `远程先手 · 主射手第 ${openingVolley} 轮` : `远程先手齐射 · 第 ${openingVolley} 轮`, tone: 'warn', icon: 'bow-arrow' };
  }
  if (kind === 'mixed' && anyMeleeCombat && (anyRangedCombat || hasProj)) return { label: '混编接敌 · 前后协同交锋', tone: 'bad', icon: 'swords' };
  if ((summary.keyTimes.meleeContactAt !== null && t >= summary.keyTimes.meleeContactAt - PHASE_EPS) || anyMeleeCombat) {
    return { label: kind === 'one' ? '近战接敌 · 换血中' : '近战接敌 · 包抄交锋中', tone: 'bad', icon: 'swords' };
  }
  const { firstFireAt: ffAt, returnFireAt: rfAt, firstFireSide } = summary.keyTimes;
  if (anyRangedCombat || hasProj || (rfAt !== null && t >= rfAt - PHASE_EPS) || (firstFireSide === 'both' && ffAt !== null && t >= ffAt - PHASE_EPS)) {
    return { label: '远程对射 · 换血中', tone: 'bad', icon: 'bow-arrow' };
  }
  return vm.frameAllBlindSide[f] !== null ? { label: '盲区停火', tone: 'warn', icon: 'triangle-alert' } : { label: '前进接敌', tone: 'link', icon: 'footprints' };
}

const AURA_LABELS: Readonly<Record<string, string>> = {
  centurion: '百夫长光环',
  'elite-centurion': '百夫长光环',
  caocao: '曹操攻速光环',
  liubei: '刘备回血光环',
  sunjian: '孙坚移速光环',
};

export function auraShortLabelOf(rows: readonly Pick<Sim2dRowInput, 'special'>[]): string | null {
  for (const r of rows) {
    const label = r.special?.unitAura?.kind ? AURA_LABELS[r.special.unitAura.kind] : undefined;
    if (label) return label;
  }
  return null;
}

export const formationKindOf = (rows: readonly Pick<Sim2dRowInput, 'special'>[]): 'monaspa' | 'coiled-serpent' | 'shield-wall' | null =>
  rows.find((r) => r.special?.formationAura?.kind)?.special?.formationAura?.kind ?? null;

export function collectActiveLegendMechs(allRowsIn: readonly Pick<Sim2dRowInput, 'special'>[], spTel: Sim2dSpecialTelemetry | undefined): Sim2dSpecialMechId[] {
  const mechSet = new Set<Sim2dSpecialMechId>();
  const simpleFlags: readonly [keyof NonNullable<Sim2dRowInput['special']>, Sim2dSpecialMechId][] = [
    ['charge', 'charge-attack'], ['dismount', 'dismount'], ['regen', 'regen'], ['armorStrip', 'armor-strip'],
    ['killScaling', 'kill-scaling'], ['secondaryProjectile', 'secondary-projectile'], ['dodgeShield', 'dodge-shield'],
    ['meleeShield', 'melee-shield'], ['hussiteCover', 'hussite-cover'], ['meleePassThrough', 'melee-pass-through'],
  ];
  for (const r of allRowsIn) {
    const sp = r.special;
    if (!sp) continue;
    if (sp.unitAura && ((spTel?.a.auraPeakCovered ?? 0) > 0 || (spTel?.b.auraPeakCovered ?? 0) > 0)) mechSet.add('unit-aura');
    if (sp.formationAura && ((spTel?.a.formationPeakValue ?? 0) > 0 || (spTel?.b.formationPeakValue ?? 0) > 0)) mechSet.add('formation-aura');
    if (sp.meleeReflection && ((spTel?.a.meleeReflectionHits ?? 0) > 0 || (spTel?.b.meleeReflectionHits ?? 0) > 0)) mechSet.add('melee-reflection');
    for (const [prop, id] of simpleFlags) if (sp[prop]) mechSet.add(id);
  }
  collectStatusLegendMechs(spTel, mechSet);
  return SIM2D_SPECIAL_MECH_ORDER.filter((id) => mechSet.has(id));
}

export function collectStatusLegendMechs(spTel: Sim2dSpecialTelemetry | undefined, mechSet: Set<Sim2dSpecialMechId>): void {
  if (!spTel) return;
  const { a, b } = spTel;
  if (a.bleedTriggers + a.poisonTriggers + b.bleedTriggers + b.poisonTriggers > 0) mechSet.add('on-hit-dot');
  if (a.slowTriggers + a.rangedChargeSlows + b.slowTriggers + b.rangedChargeSlows > 0) mechSet.add('on-hit-slow');
  if (a.lowHpTransformUnits + b.lowHpTransformUnits > 0) mechSet.add('low-hp-transform');
  if ((a.deathHealZones > 0 && Math.round(a.deathHealHealed) > 0) || (b.deathHealZones > 0 && Math.round(b.deathHealHealed) > 0)) mechSet.add('death-heal');
  if (a.rangedChargeShots + b.rangedChargeShots > 0) mechSet.add('ranged-charge');
}

export function appendStatusSpecialPills(sf: Float32Array, sOff: number, pills: Sim2dSideSpecialPill[]): void {
  const specs: readonly [number, string, Sim2dSideSpecialPill['tone'], (v: number) => string][] = [
    [15, 'bleed', 'bad', (v) => `流血累计 ${v} 点`],
    [16, 'poison', 'bad', (v) => `箭毒累计 ${v} 点`],
    [17, 'slowed', 'link', (v) => `受减速 ${v} 人`],
    [20, 'damaged-bonus', 'warn', (v) => `伤员增伤 +${v}`],
    [21, 'hamask-bonus', 'warn', (v) => `失血增伤 +${v}`],
    [22, 'low-hp-transform', 'warn', (v) => `破盾变身 ${v} 人`],
    [23, 'death-heal', 'good', (v) => `阵亡回血 +${v}`],
    [24, 'ranged-charge', 'warn', (v) => `充能远程 ${v} 次`],
  ];
  for (const [idx, key, tone, fmt] of specs) {
    const val = Math.round(sf[sOff + idx] ?? 0);
    if (val >= 1) pills.push({ key, label: fmt(val), tone });
    if (idx === 17) {
      const peak = Math.round(sf[sOff + 18] ?? 0), minRof = sf[sOff + 19] ?? 0;
      if (peak > 0 && minRof > 0) pills.push({ key: 'atk-speed', label: `叠攻速最高 ${peak} 层（${minRof.toFixed(1)}s）`, tone: 'warn' });
    }
  }
}

export interface StatusMarkerSeen {
  readonly lowHpTransform: Set<Sim2dSide>;
  readonly deathHeal: Set<Sim2dSide>;
  readonly rangedCharge: Set<Sim2dSide>;
}

const STATUS_MARKER_SPECS: Readonly<Record<string, { bucket: keyof StatusMarkerSeen; kind: Sim2dReplayMarker['kind']; text: string }>> = {
  first_low_hp_transform: { bucket: 'lowHpTransform', kind: 'first-low-hp-transform', text: '首次低血变身' },
  first_death_heal: { bucket: 'deathHeal', kind: 'first-death-heal', text: '首次阵亡回血' },
  first_ranged_charge: { bucket: 'rangedCharge', kind: 'first-ranged-charge', text: '充能齐射' },
};

export function pushStatusReplayMarker(
  ev: Sim2dEvent, f: number, t: number, ts: string, lastFrame: number, seen: StatusMarkerSeen, markers: Sim2dReplayMarker[],
): boolean {
  const spec = STATUS_MARKER_SPECS[ev.kind];
  if (!spec || (ev.side !== 'a' && ev.side !== 'b') || seen[spec.bucket].has(ev.side) || f <= 0 || f >= lastFrame) return false;
  seen[spec.bucket].add(ev.side);
  markers.push({ id: `${spec.kind}-${ev.side}`, kind: spec.kind, frameIndex: f, t, label: `${ev.side.toUpperCase()} ${spec.text} ${ts}s`, side: ev.side });
  return true;
}

/** 同侧充能齐射与首次开火、先手或还击节点间隔 <= 0.15s 时合并去重，不出现双按钮。 */
export function dedupRangedChargeMarkers(markers: Sim2dReplayMarker[]): Sim2dReplayMarker[] {
  return markers.filter(
    (m) =>
      m.kind !== 'first-ranged-charge' ||
      !markers.some(
        (other) =>
          (other.kind === 'first-fire' || other.kind === 'opening-start' || other.kind === 'return-fire') &&
          (other.side === undefined || other.side === m.side) &&
          Math.abs(other.t - m.t) <= 0.15 + 1e-6,
      ),
  );
}
