/** 单位详情核心属性差值来源归因与 0.01 分制最大余数守恒调和（issue 1932 / issue 1941）。 */
import { formatHp } from './hpFormat';
import type { SimStep } from './simulator';
import type { StatSet, Unit } from './types';

export type UnitCoreDeltaTone = 'good' | 'bad';
export type UnitCoreDeltaSource = 'age-auto' | 'civ' | 'own-team' | 'tech';
export type DeltaNumberFormat = 'trim2' | 'fixed2' | 'hp';

export interface UnitCoreDeltaPart {
  source: UnitCoreDeltaSource;
  delta: number;
  deltaText: string;
  tone: UnitCoreDeltaTone;
}

export interface UnitCoreStatDelta {
  delta: number;
  deltaText: string;
  tone: UnitCoreDeltaTone;
  baseText: string;
  parts: UnitCoreDeltaPart[];
}

export type SourceTotals = Partial<Record<UnitCoreDeltaSource, number>>;

export const EPSILON = 1e-9;
export const DELTA_SOURCE_ORDER: readonly UnitCoreDeltaSource[] = ['age-auto', 'civ', 'own-team', 'tech'];

const SCALAR_TRACE_KEYS = ['hp', 'atk', 'ma', 'pa', 'spd', 'rng', 'los', 'minr', 'acc', 'gar', 'bt'] as const;

const AUTO_LABELS: Record<string, string> = {
  hp: '生命值',
  atk: '攻击力',
  ma: '近战护甲',
  pa: '穿刺护甲',
  rng: '射程',
  spd: '移动速度',
  los: '视野',
  acc: '准确度',
  minr: '最小射程',
  gar: '运输载量',
  bt: '训练时间',
};

/** 锁定与 SimPanel / UnitCivRank 同源的两位小数舍入。 */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const v = Number(value.toFixed(2));
  return Object.is(v, -0) ? 0 : v;
}

/** 两位小数去尾零格式化。 */
export function fmtTrim2(value: number): string {
  return Number.isFinite(value) ? String(round2(value)) : '—';
}

/** 固定两位小数格式化（用于裸 DPS 与攻击间隔）。 */
export function fmtFixed2(value: number): string {
  return Number.isFinite(value) ? round2(value).toFixed(2) : '—';
}

export function formatDeltaText(delta: number, suffix = '', format: DeltaNumberFormat = 'trim2'): string {
  const v = round2(delta);
  const prefix = v > 0 ? '+' : '';
  if (format === 'hp') return `${prefix}${formatHp(v)}${suffix}`;
  if (format === 'fixed2') return `${prefix}${fmtFixed2(v)}${suffix}`;
  return `${prefix}${fmtTrim2(v)}${suffix}`;
}

export function unionKeys(base: Record<string, number>, value: Record<string, number>): string[] {
  const out = Object.keys(base);
  for (const key of Object.keys(value).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))) {
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

function mapEqual(a: Record<string, number>, b: Record<string, number>): boolean {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (Math.abs((a[key] ?? 0) - (b[key] ?? 0)) > EPSILON) return false;
  }
  return true;
}

/** 以未舍入实算值加 EPS 过滤 simulate trace 中的零可见变化噪声。 */
export function visibleStatsEqual(unit: Unit, before: StatSet, after: StatSet): boolean {
  const hasAttack = unit.atk > 0 || unit.atks.some(([, amount]) => amount > 0);
  for (const key of ['hp', 'ma', 'pa', 'rng', 'spd', 'los', 'acc', 'minr', 'gar', 'ca', 'bdr'] as const) {
    if (Math.abs(before[key] - after[key]) > EPSILON) return false;
  }
  if (hasAttack && Math.abs(before.atk - after.atk) > EPSILON) return false;
  if (!unit.formOrigin && Math.abs(before.bt - after.bt) > EPSILON) return false;
  if (unit.rof > 0 && Math.abs(before.rof / before.rofx - after.rof / after.rofx) > EPSILON) return false;
  return mapEqual(before.bonus, after.bonus) && mapEqual(before.armc, after.armc);
}

/** 将 simulate 步级来源映射至四类标准差值来源。 */
export function stepDeltaSource(step: SimStep): UnitCoreDeltaSource | null {
  if (step.source === '时代与单位特殊规则') return 'age-auto';
  if (step.source.startsWith('文明加成：') || step.source.startsWith('科技触发的文明加成：')) return 'civ';
  if (step.source.startsWith('本方常驻团队加成：')) return 'own-team';
  return step.techId !== undefined ? 'tech' : null;
}

/** 计算模拟步快照上的有效攻击间隔。 */
export function snapEffectiveRof(stat: Pick<StatSet, 'rof' | 'rofx'>): number {
  return stat.rof > 0 && stat.rofx > 0 ? stat.rof / stat.rofx : 0;
}

/** 计算模拟步快照上的瞬时裸 DPS（单次主攻击 / 有效攻击间隔）。 */
export function snapBareDps(stat: Pick<StatSet, 'atk' | 'rof' | 'rofx'>): number {
  const effRof = snapEffectiveRof(stat);
  return effRof > 0 ? stat.atk / effRof : 0;
}

function addSourceDelta(bucket: SourceTotals, source: UnitCoreDeltaSource, diff: number): void {
  if (Math.abs(diff) > EPSILON) bucket[source] = (bucket[source] ?? 0) + diff;
}

/** 按步归因各属性（含 rof 与裸 dps）以及克制/护甲类别的四源原始累计增量。 */
export function collectStatSourceTotals(steps: readonly SimStep[]) {
  const scalar: Record<string, SourceTotals> = {};
  const bonus: Record<string, SourceTotals> = {};
  const armc: Record<string, SourceTotals> = {};
  for (const step of steps) {
    const source = stepDeltaSource(step);
    if (!source) continue;
    for (const key of SCALAR_TRACE_KEYS) {
      const diff = step.after[key] - step.before[key];
      if (Math.abs(diff) > EPSILON) addSourceDelta((scalar[key] ??= {}), source, diff);
    }
    if (step.before.rofx > 0 && step.after.rofx > 0) {
      const rofDiff = step.after.rof / step.after.rofx - step.before.rof / step.before.rofx;
      if (Math.abs(rofDiff) > EPSILON) addSourceDelta((scalar.rof ??= {}), source, rofDiff);
      if (step.before.rof > 0 && step.after.rof > 0) {
        const dpsDiff = snapBareDps(step.after) - snapBareDps(step.before);
        if (Math.abs(dpsDiff) > EPSILON) addSourceDelta((scalar.dps ??= {}), source, dpsDiff);
      }
    }
    for (const key of unionKeys(step.before.bonus, step.after.bonus)) {
      const diff = (step.after.bonus[key] ?? 0) - (step.before.bonus[key] ?? 0);
      if (Math.abs(diff) > EPSILON) addSourceDelta((bonus[key] ??= {}), source, diff);
    }
    for (const key of unionKeys(step.before.armc, step.after.armc)) {
      const diff = (step.after.armc[key] ?? 0) - (step.before.armc[key] ?? 0);
      if (Math.abs(diff) > EPSILON) addSourceDelta((armc[key] ??= {}), source, diff);
    }
  }
  return { scalar, bonus, armc };
}

/** 按最大余数法（Hamilton / 0.01 分制）调和四源分项差值，保证分项之和与总净差值严格守恒。 */
export function reconcileDeltaParts(
  totals: SourceTotals | undefined,
  totalDelta: number,
  inverse: boolean,
  suffix: string,
  format: DeltaNumberFormat = 'trim2',
): UnitCoreDeltaPart[] {
  const positiveGood = !inverse;
  const toPart = (source: UnitCoreDeltaSource, delta: number): UnitCoreDeltaPart => ({
    source,
    delta,
    deltaText: formatDeltaText(delta, suffix, format),
    tone: delta > 0 === positiveGood ? 'good' : 'bad',
  });
  const active: { source: UnitCoreDeltaSource; rawCents: number; cents: number; inexact: boolean }[] = [];
  for (const source of DELTA_SOURCE_ORDER) {
    const raw = totals?.[source] ?? 0;
    if (Math.abs(raw) <= EPSILON) continue;
    const rawCents = raw * 100;
    active.push({
      source,
      rawCents,
      cents: Math.round(round2(raw) * 100),
      inexact: Math.abs(rawCents - Math.round(rawCents)) > 1e-6,
    });
  }
  const totalCents = Math.round(totalDelta * 100);
  if (active.length === 0 || totalCents === 0) return [];
  if (active.length === 1) return [toPart(active[0]!.source, totalDelta)];
  let diff = totalCents - active.reduce((sum, item) => sum + item.cents, 0);
  while (diff !== 0) {
    const step = diff > 0 ? 1 : -1;
    let bestIdx = -1;
    let bestRank = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < active.length; i++) {
      const item = active[i]!;
      const aligned = (item.rawCents - item.cents) * step;
      const rank = item.inexact && aligned > 1e-6 ? 2 : item.inexact ? 1 : 0;
      if (rank > bestRank || (rank === bestRank && aligned > bestScore + 1e-9)) {
        bestRank = rank;
        bestScore = aligned;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    active[bestIdx]!.cents += step;
    diff -= step;
  }
  return active.filter((item) => item.cents !== 0).map((item) => toPart(item.source, round2(item.cents / 100)));
}

/** 计算单属性净差额与守恒四源拆解；零可见变化时返回 null。 */
export function deltaOf(
  before: number,
  after: number,
  totals: SourceTotals | undefined,
  inverse = false,
  suffix = '',
  format: DeltaNumberFormat = 'trim2',
): UnitCoreStatDelta | null {
  if (Math.abs(after - before) <= EPSILON) return null;
  const delta = round2(round2(after) - round2(before));
  if (delta === 0) return null;
  const positiveGood = !inverse;
  const baseStr = format === 'hp' ? formatHp(round2(before)) : format === 'fixed2' ? fmtFixed2(before) : fmtTrim2(before);
  return {
    delta,
    deltaText: formatDeltaText(delta, suffix, format),
    tone: delta > 0 === positiveGood ? 'good' : 'bad',
    baseText: `${baseStr}${suffix}`,
    parts: reconcileDeltaParts(totals, delta, inverse, suffix, format),
  };
}

/** 聚合 trace 中的时代自动规则净差额，按步累加避免混入穿插的文明或团队加成。 */
export function ageAutoLinesFromSteps(
  steps: readonly SimStep[],
  opts?: { isSubform?: boolean; hasAttack?: boolean; hasRof?: boolean },
): string[] {
  const scalar = new Map<string, number>();
  const bonus = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, diff: number) => {
    if (Math.abs(diff) <= EPSILON) return;
    map.set(key, (map.get(key) ?? 0) + diff);
  };
  for (const step of steps) {
    for (const key of Object.keys(AUTO_LABELS)) {
      if (key === 'bt' && opts?.isSubform) continue;
      if (key === 'atk' && opts?.hasAttack === false) continue;
      const k = key as keyof StatSet;
      if (typeof step.before[k] === 'number' && typeof step.after[k] === 'number') {
        add(scalar, key, (step.after[k] as number) - (step.before[k] as number));
      }
    }
    if (opts?.hasRof !== false && step.before.rofx > 0 && step.after.rofx > 0) {
      add(scalar, 'rof', step.after.rof / step.after.rofx - step.before.rof / step.before.rofx);
    }
    for (const key of unionKeys(step.before.bonus, step.after.bonus)) {
      add(bonus, key, (step.after.bonus[key] ?? 0) - (step.before.bonus[key] ?? 0));
    }
  }
  const out: string[] = [];
  for (const key of [...Object.keys(AUTO_LABELS), 'rof']) {
    const raw = scalar.get(key);
    if (raw === undefined) continue;
    const delta = round2(raw);
    if (delta === 0) continue;
    const label = key === 'rof' ? '攻击间隔' : AUTO_LABELS[key]!;
    out.push(`${label} ${formatDeltaText(delta)}${key === 'bt' || key === 'rof' ? ' 秒' : ''}`);
  }
  for (const key of [...bonus.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))) {
    const delta = round2(bonus.get(key)!);
    if (delta !== 0) out.push(`对${key}加成 ${formatDeltaText(delta)}`);
  }
  return out;
}
