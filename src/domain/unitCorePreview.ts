/** 单位详情核心属性三态预览的纯领域计算（issue 1850）。 */
import { civByEn } from '../data';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { discountedCost } from './costDiscount';
import { clampBonusDamageResistance, formatBdrPercent, hasIgnoreArmor } from './damageCore';
import { applicableUnmodeledTechIds, detectUnitUnmodeled } from './duelUnmodeled';
import { CIV_TECH_EXTRAS, unitRelicBonus, type CivRelicBonus } from './effects';
import { formatHp } from './hpFormat';
import { RES_ZH } from './ratings';
import {
  applicableSimCostTechs,
  buildSimEffectiveCost,
  mergeSimCostTechs,
  presetCostTechIds,
  type CostDelta,
  type SimEffectiveCostView,
} from './simEffectiveCost';
import { allNumeric, baseStats, simTechs, simulate, type SimContext, type SimStep } from './simulator';
import { unitTrainCount } from './trainBatch';
import type { Cost, SimStats, StatSet, Tech, Unit } from './types';

export type UnitCoreMode = 'base' | 'civ-bonus' | 'full-tech';
export type UnitCoreGridStatKey = 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los';
export type UnitCoreDeltaTone = 'good' | 'bad';
export type UnitCoreDeltaSource = 'age-auto' | 'civ' | 'own-team' | 'tech';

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
export interface UnitCoreGridStat {
  key: UnitCoreGridStatKey;
  value: number;
  valueText: string;
  delta: UnitCoreStatDelta | null;
}
export interface UnitCoreRofPreview {
  applicable: boolean;
  value: number;
  valueText: string;
  delta: UnitCoreStatDelta | null;
}
export interface UnitCoreAppliedTech {
  id: number;
  en: string;
  zh: string;
  pic: Tech['pic'];
  age: number;
  isUnique: boolean;
  kind: 'stat' | 'cost' | 'both';
}
export type UnitCoreExtendedChange =
  | { kind: 'minr'; base: number; value: number; delta: number; tone: UnitCoreDeltaTone; parts: UnitCoreDeltaPart[] }
  | { kind: 'acc'; base: number; value: number; delta: number; tone: UnitCoreDeltaTone; parts: UnitCoreDeltaPart[] }
  | { kind: 'bonus'; vs: string; base: number; value: number; delta: number; tone: UnitCoreDeltaTone; parts: UnitCoreDeltaPart[] }
  | { kind: 'armc'; cls: string; base: number; value: number; delta: number; tone: UnitCoreDeltaTone; parts: UnitCoreDeltaPart[] }
  | { kind: 'ignore-armor' }
  | { kind: 'bdr'; rate: number; labelText: string }
  | { kind: 'gar'; base: number; value: number; delta: number; tone: UnitCoreDeltaTone; parts: UnitCoreDeltaPart[] }
  | { kind: 'cost'; base: Cost; cost: Cost; deltas: CostDelta[]; trainCount: number }
  | { kind: 'bt'; base: number; value: number; delta: number; tone: UnitCoreDeltaTone; parts: UnitCoreDeltaPart[] };
export interface UnitCoreUnmodeledItem {
  kind: 'mechanism' | 'relic' | 'undecoded-cost' | 'unsupported-discount';
  pill: string;
  detail: string;
}
export interface UnitCorePreviewInput {
  ctx: SimContext;
  unit: Unit;
  owner: Unit;
  civ: string;
  mode: Exclude<UnitCoreMode, 'base'>;
  requestedAge?: number;
}
export interface UnitCorePreviewResult {
  mode: Exclude<UnitCoreMode, 'base'>;
  civ: string;
  civZh: string;
  isSubform: boolean;
  natAge: number;
  activeAge: number;
  availableAges: number[];
  grid: Record<UnitCoreGridStatKey, UnitCoreGridStat>;
  rngB: number | null;
  minr: number;
  rof: UnitCoreRofPreview;
  timingHeading: string;
  fullTechSummary: { hasTechs: boolean; techCount: number; qualifier: string; text: string } | null;
  sources: { civPassives: string[]; ownTeam: string[]; ageAuto: string[]; appliedTechs: UnitCoreAppliedTech[] };
  extendedChanges: UnitCoreExtendedChange[];
  hasCostOrTrainTimeChange: boolean;
  unmodeled: UnitCoreUnmodeledItem[];
  isZeroChangeEmpty: boolean;
  isAgeAutoOnlyEmpty: boolean;
  hasHigherAgeCivPassive: boolean;
  simTechIds: number[];
  baseStats: StatSet;
  simStats: SimStats;
  effectiveCost: SimEffectiveCostView | null;
  relicBonus: CivRelicBonus | null;
}

const EPSILON = 1e-9;
const GRID_KEYS: readonly UnitCoreGridStatKey[] = ['hp', 'atk', 'ma', 'pa', 'spd', 'rng', 'los'];
const DELTA_SOURCE_ORDER: readonly UnitCoreDeltaSource[] = ['age-auto', 'civ', 'own-team', 'tech'];
const SCALAR_TRACE_KEYS = ['hp', 'atk', 'ma', 'pa', 'spd', 'rng', 'los', 'minr', 'acc', 'gar', 'bt'] as const;

type SourceTotals = Partial<Record<UnitCoreDeltaSource, number>>;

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
export function unitCoreNaturalAge(civ: string, owner: Pick<Unit, 'id' | 'age'>): number {
  return Math.max(1, Math.min(4, trainingUnitAge(civ, owner.id, owner.age)));
}
export function unitCoreAvailableAges(natAge: number): number[] {
  if (natAge >= 4) return [];
  return Array.from({ length: 4 - natAge + 1 }, (_, i) => natAge + i);
}

function signedText(delta: number, suffix = ''): string {
  const v = round2(delta);
  return `${v > 0 ? '+' : ''}${fmtTrim2(v)}${suffix}`;
}
function mapEqual(a: Record<string, number>, b: Record<string, number>): boolean {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (Math.abs((a[key] ?? 0) - (b[key] ?? 0)) > EPSILON) return false;
  }
  return true;
}
function statVisibleEqual(unit: Unit, before: StatSet, after: StatSet): boolean {
  const hasAttack = unit.atk > 0 || unit.atks.some(([, amount]) => amount > 0);
  for (const key of ['hp', 'ma', 'pa', 'rng', 'spd', 'los', 'acc', 'minr', 'gar', 'ca', 'bdr'] as const) {
    if (Math.abs(before[key] - after[key]) > EPSILON) return false;
  }
  if (hasAttack && Math.abs(before.atk - after.atk) > EPSILON) return false;
  if (!unit.formOrigin && Math.abs(before.bt - after.bt) > EPSILON) return false;
  if (unit.rof > 0 && Math.abs(before.rof / before.rofx - after.rof / after.rofx) > EPSILON) return false;
  return mapEqual(before.bonus, after.bonus) && mapEqual(before.armc, after.armc);
}
/** 以未舍入实算值加 EPS 过滤 simulate trace 中的零可见变化噪声。 */
export function visibleStatsEqual(unit: Unit, before: StatSet, after: StatSet): boolean {
  return statVisibleEqual(unit, before, after);
}

function stepDeltaSource(step: SimStep): UnitCoreDeltaSource | null {
  if (step.source === '时代与单位特殊规则') return 'age-auto';
  if (step.source.startsWith('文明加成：') || step.source.startsWith('科技触发的文明加成：')) return 'civ';
  if (step.source.startsWith('本方常驻团队加成：')) return 'own-team';
  return step.techId !== undefined ? 'tech' : null;
}
function addSourceDelta(bucket: SourceTotals, source: UnitCoreDeltaSource, diff: number): void {
  if (Math.abs(diff) > EPSILON) bucket[source] = (bucket[source] ?? 0) + diff;
}
function collectStatSourceTotals(steps: readonly SimStep[]) {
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
      const diff = step.after.rof / step.after.rofx - step.before.rof / step.before.rofx;
      if (Math.abs(diff) > EPSILON) addSourceDelta((scalar.rof ??= {}), source, diff);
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
function formatDeltaText(delta: number, suffix: string, hp: boolean): string {
  return hp ? `${delta > 0 ? '+' : ''}${formatHp(delta)}${suffix}` : signedText(delta, suffix);
}
/** 按最大余数法（0.01 分制）调和各来源分项差值，保证分项之和与总净差值严格守恒。 */
function reconcileDeltaParts(totals: SourceTotals | undefined, totalDelta: number, inverse: boolean, suffix: string, hp: boolean): UnitCoreDeltaPart[] {
  const positiveGood = !inverse;
  const toPart = (source: UnitCoreDeltaSource, delta: number): UnitCoreDeltaPart => ({
    source,
    delta,
    deltaText: formatDeltaText(delta, suffix, hp),
    tone: delta > 0 === positiveGood ? 'good' : 'bad',
  });
  const active: { source: UnitCoreDeltaSource; rawCents: number; cents: number; inexact: boolean }[] = [];
  for (const source of DELTA_SOURCE_ORDER) {
    const raw = totals?.[source] ?? 0;
    if (Math.abs(raw) <= EPSILON) continue;
    const rawCents = raw * 100;
    active.push({ source, rawCents, cents: Math.round(round2(raw) * 100), inexact: Math.abs(rawCents - Math.round(rawCents)) > 1e-6 });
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
function deltaOf(before: number, after: number, totals: SourceTotals | undefined, inverse = false, suffix = '', hp = false): UnitCoreStatDelta | null {
  if (Math.abs(after - before) <= EPSILON) return null;
  const delta = round2(round2(after) - round2(before));
  if (delta === 0) return null;
  const positiveGood = !inverse;
  return {
    delta,
    deltaText: formatDeltaText(delta, suffix, hp),
    tone: delta > 0 === positiveGood ? 'good' : 'bad',
    baseText: `${hp ? formatHp(round2(before)) : fmtTrim2(before)}${suffix}`,
    parts: reconcileDeltaParts(totals, delta, inverse, suffix, hp),
  };
}
function simpleChange(
  kind: 'minr' | 'acc' | 'gar' | 'bt',
  before: number,
  after: number,
  totals: SourceTotals | undefined,
): Extract<UnitCoreExtendedChange, { kind: typeof kind }> | null {
  const inverse = kind === 'minr' || kind === 'bt';
  const suffix = kind === 'acc' ? '%' : kind === 'bt' ? ' 秒' : '';
  const d = deltaOf(before, after, totals, inverse, suffix);
  if (!d) return null;
  return { kind, base: before, value: after, delta: d.delta, tone: d.tone, parts: d.parts } as Extract<UnitCoreExtendedChange, { kind: typeof kind }>;
}
function unionKeys(base: Record<string, number>, value: Record<string, number>): string[] {
  const out = Object.keys(base);
  for (const key of Object.keys(value).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))) if (!out.includes(key)) out.push(key);
  return out;
}
function dictChanges(
  kind: 'bonus' | 'armc',
  base: Record<string, number>,
  value: Record<string, number>,
  totalsByKey: Record<string, SourceTotals>,
): UnitCoreExtendedChange[] {
  const out: UnitCoreExtendedChange[] = [];
  for (const key of unionKeys(base, value)) {
    const d = deltaOf(base[key] ?? 0, value[key] ?? 0, totalsByKey[key]);
    if (!d) continue;
    out.push(
      kind === 'bonus'
        ? { kind, vs: key, base: base[key] ?? 0, value: value[key] ?? 0, delta: d.delta, tone: d.tone, parts: d.parts }
        : { kind, cls: key, base: base[key] ?? 0, value: value[key] ?? 0, delta: d.delta, tone: d.tone, parts: d.parts },
    );
  }
  return out;
}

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
/** 聚合 trace 中的时代自动规则净差额，按步累加避免混入穿插的文明或团队加成。 */
export function ageAutoLinesFromSteps(steps: readonly SimStep[], opts?: { isSubform?: boolean; hasAttack?: boolean; hasRof?: boolean }): string[] {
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
    out.push(`${label} ${signedText(delta)}${key === 'bt' || key === 'rof' ? ' 秒' : ''}`);
  }
  for (const key of [...bonus.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))) {
    const delta = round2(bonus.get(key)!);
    if (delta !== 0) out.push(`对${key}加成 ${signedText(delta)}`);
  }
  return out;
}

function stripOwnTeamPrefix(text: string, civZh: string): string {
  return text.startsWith(`${civZh}：`) ? text.slice(civZh.length + 1) : text;
}
function techSort(a: Tech, b: Tech): number {
  return a.age - b.age || Number(a.type === 'UniqueTech') - Number(b.type === 'UniqueTech') || a.id - b.id;
}
function dedupe<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** 核心计算主入口（纯函数，无副作用）。 */
export function buildUnitCorePreview(input: UnitCorePreviewInput): UnitCorePreviewResult {
  const { ctx, unit, owner, civ, mode } = input;
  const civInfo = civByEn(civ);
  const civZh = civInfo?.zh ?? civ;
  const isSubform = Boolean(unit.formOrigin);
  const natAge = unitCoreNaturalAge(civ, owner);
  const availableAges = mode === 'civ-bonus' ? unitCoreAvailableAges(natAge) : [];
  const activeAge = mode === 'full-tech' ? 4 : Math.max(natAge, Math.min(4, Math.floor(input.requestedAge ?? natAge)));

  const avail = simTechs(ctx, unit, civ);
  const costTechs = isSubform ? [] : applicableSimCostTechs(ctx, unit, civ);
  const numericIds = allNumeric(avail);
  const presetCostIds = isSubform ? new Set<number>() : presetCostTechIds(costTechs, 'all');
  const fullSel = mode === 'full-tech' ? new Set<number>([...numericIds, ...presetCostIds]) : new Set<number>();
  const steps: SimStep[] = [];
  const simStats = simulate(ctx, unit, civ, activeAge, fullSel, new Set<number>(), (step) => steps.push(step), 0);
  const base = baseStats(unit);
  const effectiveCost = isSubform ? null : buildSimEffectiveCost(unit, 'unit', civ, activeAge, fullSel, costTechs, simStats.bt);
  const discount = isSubform ? null : discountedCost(unit, civ, Math.max(unit.age, activeAge));

  const visible = steps.filter((step) => !visibleStatsEqual(unit, step.before, step.after));
  const civSteps = visible.filter((step) => step.source.startsWith('文明加成：'));
  const teamSteps = visible.filter((step) => step.source.startsWith('本方常驻团队加成：'));
  const techSteps = visible.filter((step) => step.techId !== undefined);
  const civPassives = [...new Set(civSteps.map((step) => step.source.slice('文明加成：'.length)))];
  if (!isSubform && effectiveCost?.deltas.length && discount) {
    for (const a of discount.applied) {
      civPassives.push(`${a.label} −${a.pct}%${a.res ? `（仅${a.res.map((r) => RES_ZH[r] ?? r).join('、')}）` : ''}`);
    }
  }
  const hasAttack = unit.atk > 0 || unit.atks.some(([, amount]) => amount > 0);
  const numericAppliedIds = new Set(techSteps.map((step) => step.techId!).filter((id) => fullSel.has(id)));
  const costAppliedIds = mode === 'full-tech' && !isSubform && effectiveCost?.deltas.length ? new Set([...presetCostIds]) : new Set<number>();
  const mergedTechs = mergeSimCostTechs(avail, costTechs);
  const techById = new Map<number, Tech>(mergedTechs.map((row) => [row.t.id, row.t]));
  if (mode === 'full-tech') {
    for (const id of numericAppliedIds) {
      const tech = techById.get(id);
      if (!tech) continue;
      for (const x of CIV_TECH_EXTRAS[civ]?.[tech.en] ?? []) {
        if (!x.b && x.pred(unit) && x.age <= activeAge && x.idx !== null) {
          const text = civInfo?.bon[x.idx];
          if (text) civPassives.push(text);
        }
      }
    }
  }
  const ownTeam = [...new Set(teamSteps.map((step) => stripOwnTeamPrefix(step.source.slice('本方常驻团队加成：'.length), civZh)))];
  const ageAuto = ageAutoLinesFromSteps(
    visible.filter((step) => step.source === '时代与单位特殊规则'),
    { isSubform, hasAttack, hasRof: unit.rof > 0 },
  );
  const effectiveIds = new Set<number>([...numericAppliedIds, ...costAppliedIds]);
  const appliedTechs = [...effectiveIds]
    .map((id) => techById.get(id))
    .filter((tech): tech is Tech => tech !== undefined)
    .sort(techSort)
    .map((tech) => ({
      id: tech.id,
      en: tech.en,
      zh: tech.zh,
      pic: tech.pic,
      age: tech.age,
      isUnique: tech.type === 'UniqueTech',
      kind:
        numericAppliedIds.has(tech.id) && costAppliedIds.has(tech.id)
          ? ('both' as const)
          : numericAppliedIds.has(tech.id)
            ? ('stat' as const)
            : ('cost' as const),
    }));
  const uniqueCivPassives = [...new Set(civPassives)];

  const sourceTotals = collectStatSourceTotals(steps);
  const grid = {} as Record<UnitCoreGridStatKey, UnitCoreGridStat>;
  for (const key of GRID_KEYS) {
    const value = simStats[key];
    grid[key] = {
      key,
      value,
      valueText: key === 'hp' ? formatHp(value) : fmtTrim2(value),
      delta: key === 'atk' && !hasAttack ? null : deltaOf(base[key], value, sourceTotals.scalar[key], false, '', key === 'hp'),
    };
  }
  const rofApplicable = hasAttack && unit.rof > 0;
  const rofSuffix = unit.id === 331 ? '秒' : ' 秒';
  const rof = {
    applicable: rofApplicable,
    value: simStats.rof,
    valueText: fmtTrim2(simStats.rof),
    delta: rofApplicable ? deltaOf(base.rof, simStats.rof, sourceTotals.scalar.rof, true, rofSuffix) : null,
  };

  const extendedChanges: UnitCoreExtendedChange[] = [];
  for (const row of [
    simpleChange('minr', base.minr, simStats.minr, sourceTotals.scalar.minr),
    simpleChange('acc', base.acc, simStats.acc, sourceTotals.scalar.acc),
    ...dictChanges('bonus', base.bonus, simStats.bonus, sourceTotals.bonus),
    ...dictChanges('armc', base.armc, simStats.armc, sourceTotals.armc),
  ]) {
    if (row) extendedChanges.push(row);
  }
  if (!hasIgnoreArmor(base.ca) && hasIgnoreArmor(simStats.ca)) extendedChanges.push({ kind: 'ignore-armor' });
  if (clampBonusDamageResistance(simStats.bdr) > clampBonusDamageResistance(base.bdr) + EPSILON) {
    extendedChanges.push({ kind: 'bdr', rate: simStats.bdr, labelText: formatBdrPercent(simStats.bdr) });
  }
  const gar = simpleChange('gar', base.gar, simStats.gar, sourceTotals.scalar.gar);
  if (gar) extendedChanges.push(gar);
  if (!isSubform && effectiveCost?.deltas.length) {
    extendedChanges.push({
      kind: 'cost',
      base: { ...effectiveCost.base },
      cost: { ...effectiveCost.cost },
      deltas: effectiveCost.deltas,
      trainCount: unitTrainCount(unit),
    });
  }
  const bt = !isSubform && base.bt > 0 ? simpleChange('bt', base.bt, simStats.bt, sourceTotals.scalar.bt) : null;
  if (bt) extendedChanges.push(bt);

  const qualifier =
    ownTeam.length > 0
      ? '含本方常驻团队加成'
      : !isSubform && effectiveCost?.deltas.length && discount?.applied.length
        ? discount.applied.some((a) => a.label.includes('步弓手'))
          ? '含步弓手费用折扣'
          : '含单位费用折扣'
        : '不含征招与未建模机制';
  const fullTechSummary =
    mode === 'full-tech'
      ? appliedTechs.length === 0
        ? { hasTechs: false, techCount: 0, qualifier: '', text: `帝王时代 · 本单位在${civZh}无已建模数值或造价科技` }
        : { hasTechs: true, techCount: appliedTechs.length, qualifier, text: `帝王时代 · 已计入${civZh}全部 ${appliedTechs.length} 项生效科技（${qualifier}）` }
      : null;

  const unmodeledSet = applicableUnmodeledTechIds(avail, unit.id, unit.combatAbility ?? 0, unit.chargeType ?? 0, unit.cls);
  const activeUnmodeledIds = new Set<number>();
  if (mode === 'full-tech') {
    for (const row of avail) {
      if (unmodeledSet.has(row.t.id) && militaryTechAge(civ, row.t.id, row.t.age) <= activeAge) activeUnmodeledIds.add(row.t.id);
    }
  }
  const selectedIds = mode === 'full-tech' ? new Set<number>([...fullSel, ...activeUnmodeledIds]) : new Set<number>();
  const selectedTechs = [...selectedIds].map((id) => techById.get(id)).filter((tech): tech is Tech => tech !== undefined);
  const unmodeled: UnitCoreUnmodeledItem[] = detectUnitUnmodeled({ unit, civ, age: activeAge, selectedTechs }).map((item) => ({
    kind: 'mechanism',
    pill: item.pill,
    detail: item.detail,
  }));
  const relicBonus = unitRelicBonus(civ, unit);
  if (relicBonus && activeAge >= relicBonus.minAge) {
    unmodeled.push({ kind: 'relic', pill: `${civZh}圣物加攻：当前按 0 件基线计算`, detail: `${relicBonus.label}；自定义圣物件数请前往下方科技模拟器。` });
  }
  if (!isSubform && effectiveCost) {
    for (const name of effectiveCost.undecodedTechNames) {
      unmodeled.push({ kind: 'undecoded-cost', pill: `含未解码费用科技：${name}`, detail: '该科技含当前版本未能完整解码的费用效果，面板只计入已解码部分。' });
    }
    for (const label of effectiveCost.unsupportedDiscountLabels) {
      unmodeled.push({ kind: 'unsupported-discount', pill: `未计入文明折扣：${label}`, detail: '该文明折扣暂未与固定数据精确对齐，造价仍按目录价展示。' });
    }
  }

  const hasGridOrRofDelta = Object.values(grid).some((cell) => cell.delta !== null) || rof.delta !== null;
  const hasMinrDelta = Math.abs(simStats.minr - base.minr) > EPSILON;
  const hasAnyChange = hasGridOrRofDelta || hasMinrDelta || extendedChanges.length > 0;
  const hasCivOrTeamOrCostPassive = uniqueCivPassives.length > 0 || ownTeam.length > 0 || Boolean(effectiveCost?.deltas.length);
  const isZeroChangeEmpty = mode === 'civ-bonus' && !hasAnyChange;
  const isAgeAutoOnlyEmpty = mode === 'civ-bonus' && hasAnyChange && !hasCivOrTeamOrCostPassive && ageAuto.length > 0;
  let hasHigherAgeCivPassive = false;
  if (mode === 'civ-bonus' && activeAge < 4 && (isZeroChangeEmpty || isAgeAutoOnlyEmpty)) {
    const probe: SimStep[] = [];
    simulate(ctx, unit, civ, 4, new Set<number>(), new Set<number>(), (step) => probe.push(step), 0);
    const discount4 = isSubform ? null : discountedCost(unit, civ, Math.max(unit.age, 4));
    hasHigherAgeCivPassive =
      probe.some(
        (step) => (step.source.startsWith('文明加成：') || step.source.startsWith('本方常驻团队加成：')) && !visibleStatsEqual(unit, step.before, step.after),
      ) || Boolean(discount4?.applied.length);
  }

  return {
    mode,
    civ,
    civZh,
    isSubform,
    natAge,
    activeAge,
    availableAges,
    grid,
    rngB: simStats.rngB !== undefined && simStats.rngB !== simStats.rng ? simStats.rngB : null,
    minr: simStats.minr,
    rof,
    timingHeading:
      mode === 'civ-bonus'
        ? `攻击节奏（含${civZh}${activeAge === 1 ? '黑暗' : activeAge === 2 ? '封建' : activeAge === 3 ? '城堡' : '帝王'}加成）`
        : '攻击节奏（帝王满科技）',
    fullTechSummary,
    sources: { civPassives: uniqueCivPassives, ownTeam, ageAuto, appliedTechs: mode === 'full-tech' ? appliedTechs : [] },
    extendedChanges,
    hasCostOrTrainTimeChange: extendedChanges.some((row) => row.kind === 'cost' || row.kind === 'bt'),
    unmodeled: dedupe(unmodeled, (row) => row.pill),
    isZeroChangeEmpty,
    isAgeAutoOnlyEmpty,
    hasHigherAgeCivPassive,
    simTechIds: mode === 'full-tech' ? appliedTechs.map((tech) => tech.id).sort((a, b) => a - b) : [],
    baseStats: base,
    simStats,
    effectiveCost,
    relicBonus,
  };
}
