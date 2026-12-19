/** 单位详情核心属性差值来源归因与 0.01 分制最大余数守恒调和。 */
import { formatHp } from './hpFormat';
import { fmtFixed, fmtTrim, round2 } from './shared/formatNumbers';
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

export { round2 };
export const fmtTrim2 = (value: number): string => fmtTrim(value, 2);
export const fmtFixed2 = (value: number): string => fmtFixed(value, 2);

export function formatDeltaText(delta: number, suffix = '', format: DeltaNumberFormat = 'trim2'): string {
  const v = round2(delta),
    prefix = v > 0 ? '+' : '';
  const body = format === 'hp' ? formatHp(v) : format === 'fixed2' ? fmtFixed2(v) : fmtTrim2(v);
  return `${prefix}${body}${suffix}`;
}

export function unionKeys(base: Record<string, number>, value: Record<string, number>): string[] {
  const out = Object.keys(base);
  for (const key of Object.keys(value).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))) if (!out.includes(key)) out.push(key);
  return out;
}

const mapEqual = (a: Record<string, number>, b: Record<string, number>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) <= EPSILON);

/** 以未舍入实算值加 EPS 过滤 simulate trace 中的零可见变化噪声。 */
export function visibleStatsEqual(unit: Unit, before: StatSet, after: StatSet): boolean {
  const hasAttack = unit.atk > 0 || unit.atks.some(([, amount]) => amount > 0);
  if ((['hp', 'ma', 'pa', 'rng', 'spd', 'los', 'acc', 'minr', 'gar', 'ca', 'bdr'] as const).some((k) => Math.abs(before[k] - after[k]) > EPSILON)) return false;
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

export const snapEffectiveRof = (stat: Pick<StatSet, 'rof' | 'rofx'>): number => (stat.rof > 0 && stat.rofx > 0 ? stat.rof / stat.rofx : 0);
export const snapBareDps = (stat: Pick<StatSet, 'atk' | 'rof' | 'rofx'>): number => {
  const effRof = snapEffectiveRof(stat);
  return effRof > 0 ? stat.atk / effRof : 0;
};

const addSourceDelta = (bucket: SourceTotals, source: UnitCoreDeltaSource, diff: number) => {
  if (Math.abs(diff) > EPSILON) bucket[source] = (bucket[source] ?? 0) + diff;
};

/** 按步归因各属性（含 rof 与裸 dps）以及克制/护甲类别的四源原始累计增量。 */
export function collectStatSourceTotals(steps: readonly SimStep[]) {
  const scalar: Record<string, SourceTotals> = {},
    bonus: Record<string, SourceTotals> = {},
    armc: Record<string, SourceTotals> = {};
  for (const step of steps) {
    const source = stepDeltaSource(step);
    if (!source) continue;
    for (const key of SCALAR_TRACE_KEYS) addSourceDelta((scalar[key] ??= {}), source, step.after[key] - step.before[key]);
    if (step.before.rofx > 0 && step.after.rofx > 0) {
      addSourceDelta((scalar.rof ??= {}), source, step.after.rof / step.after.rofx - step.before.rof / step.before.rofx);
      if (step.before.rof > 0 && step.after.rof > 0) addSourceDelta((scalar.dps ??= {}), source, snapBareDps(step.after) - snapBareDps(step.before));
    }
    for (const key of unionKeys(step.before.bonus, step.after.bonus))
      addSourceDelta((bonus[key] ??= {}), source, (step.after.bonus[key] ?? 0) - (step.before.bonus[key] ?? 0));
    for (const key of unionKeys(step.before.armc, step.after.armc))
      addSourceDelta((armc[key] ??= {}), source, (step.after.armc[key] ?? 0) - (step.before.armc[key] ?? 0));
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
  const active = DELTA_SOURCE_ORDER.flatMap((source) => {
    const raw = totals?.[source] ?? 0;
    if (Math.abs(raw) <= EPSILON) return [];
    const rawCents = raw * 100;
    return [{ source, rawCents, cents: Math.round(round2(raw) * 100), inexact: Math.abs(rawCents - Math.round(rawCents)) > 1e-6 }];
  });
  const totalCents = Math.round(totalDelta * 100);
  if (!active.length || totalCents === 0) return [];
  if (active.length === 1) return [toPart(active[0]!.source, totalDelta)];
  let diff = totalCents - active.reduce((sum, item) => sum + item.cents, 0);
  while (diff !== 0) {
    const step = diff > 0 ? 1 : -1;
    let bestIdx = -1,
      bestRank = -1,
      bestScore = -Infinity;
    for (let i = 0; i < active.length; i++) {
      const item = active[i]!,
        aligned = (item.rawCents - item.cents) * step;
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
  const delta = round2(after - before);
  if (delta === 0) return null;
  const baseStr = format === 'hp' ? formatHp(round2(before)) : format === 'fixed2' ? fmtFixed2(before) : fmtTrim2(before);
  return {
    delta,
    deltaText: formatDeltaText(delta, suffix, format),
    tone: delta > 0 === !inverse ? 'good' : 'bad',
    baseText: `${baseStr}${suffix}`,
    parts: reconcileDeltaParts(totals, delta, inverse, suffix, format),
  };
}

/** 聚合 trace 中的时代自动规则净差额，按步累加避免混入穿插的文明或团队加成。 */
export function ageAutoLinesFromSteps(steps: readonly SimStep[], opts?: { isSubform?: boolean; hasAttack?: boolean; hasRof?: boolean }): string[] {
  const scalar = new Map<string, number>(),
    bonus = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, diff: number) => {
    if (Math.abs(diff) > EPSILON) map.set(key, (map.get(key) ?? 0) + diff);
  };
  for (const step of steps) {
    for (const key of Object.keys(AUTO_LABELS)) {
      if ((key === 'bt' && opts?.isSubform) || (key === 'atk' && opts?.hasAttack === false)) continue;
      const k = key as keyof StatSet;
      if (typeof step.before[k] === 'number' && typeof step.after[k] === 'number') add(scalar, key, (step.after[k] as number) - (step.before[k] as number));
    }
    if (opts?.hasRof !== false && step.before.rofx > 0 && step.after.rofx > 0)
      add(scalar, 'rof', step.after.rof / step.after.rofx - step.before.rof / step.before.rofx);
    for (const key of unionKeys(step.before.bonus, step.after.bonus)) add(bonus, key, (step.after.bonus[key] ?? 0) - (step.before.bonus[key] ?? 0));
  }
  const out: string[] = [];
  for (const key of [...Object.keys(AUTO_LABELS), 'rof']) {
    const delta = round2(scalar.get(key) ?? 0);
    if (delta !== 0) out.push(`${key === 'rof' ? '攻击间隔' : AUTO_LABELS[key]!} ${formatDeltaText(delta)}${key === 'bt' || key === 'rof' ? ' 秒' : ''}`);
  }
  for (const key of [...bonus.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))) {
    const delta = round2(bonus.get(key)!);
    if (delta !== 0) out.push(`对${key}加成 ${formatDeltaText(delta)}`);
  }
  return out;
}
