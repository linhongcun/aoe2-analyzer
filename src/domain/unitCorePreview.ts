/** 单位详情核心属性与实时战力画像的纯领域计算（issue 1850 / issue 1932 / issue 1941）。 */
import { civByEn } from '../data';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { discountedCost } from './costDiscount';
import { clampBonusDamageResistance, formatBdrPercent, hasIgnoreArmor } from './damageCore';
import { applicableUnmodeledTechIds, detectUnitUnmodeled } from './duelUnmodeled';
import { CIV_TECH_EXTRAS, unitRelicBonus, type CivRelicBonus } from './effects';
import { formatHp } from './hpFormat';
import { RES_ZH } from './ratings';
import { applicableSimCostTechs, buildSimEffectiveCost, mergeSimCostTechs, presetCostTechIds, type CostDelta, type SimEffectiveCostView } from './simEffectiveCost';
import { allNumeric, baseStats, simTechs, simulate, type SimContext, type SimStep } from './simulator';
import { unitTrainCount } from './trainBatch';
import type { Cost, SimStats, StatSet, Tech, Trees, Unit } from './types';
import { ageAutoLinesFromSteps, collectStatSourceTotals, deltaOf, EPSILON, fmtFixed2, fmtTrim2, unionKeys, visibleStatsEqual, type SourceTotals, type UnitCoreDeltaPart, type UnitCoreDeltaTone, type UnitCoreStatDelta } from './unitCoreDelta';
import { buildSelectableTechGroups, buildUnitPortraitDps, buildUnitPortraitRadar, unitHasAttack, type UnitCoreSelectableGroup, type UnitPortraitDpsView, type UnitPortraitRadarModel } from './unitPortrait';

export { ageAutoLinesFromSteps, collectStatSourceTotals, DELTA_SOURCE_ORDER, deltaOf, EPSILON, fmtFixed2, fmtTrim2, reconcileDeltaParts, round2, snapBareDps, snapEffectiveRof, stepDeltaSource, visibleStatsEqual, type DeltaNumberFormat, type SourceTotals, type UnitCoreDeltaPart, type UnitCoreDeltaSource, type UnitCoreDeltaTone, type UnitCoreStatDelta } from './unitCoreDelta';

export type UnitCoreMode = 'base' | 'civ-bonus' | 'full-tech' | 'custom';
export type UnitCoreGridStatKey = 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los';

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
  selectedTechIds?: Iterable<number>;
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
  dps: UnitPortraitDpsView;
  rawBaseDps: number | null;
  rawCurDps: number | null;
  radar: UnitPortraitRadarModel;
  selectableGroups: UnitCoreSelectableGroup[];
  selectedTechIds: number[];
  fullTechIds: number[];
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

export interface SanitizedCivSelection {
  nextAge: number;
  keptIds: number[];
  removedIds: number[];
  removedTechs: Tech[];
}

const GRID_KEYS: readonly UnitCoreGridStatKey[] = ['hp', 'atk', 'ma', 'pa', 'spd', 'rng', 'los'];
const AGE_NAME: Record<number, string> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };

export function unitCoreNaturalAge(civ: string, owner: Pick<Unit, 'id' | 'age'>): number {
  return Math.max(1, Math.min(4, trainingUnitAge(civ, owner.id, owner.age)));
}
export function unitCoreAvailableAges(natAge: number): number[] {
  if (natAge >= 4) return [];
  return Array.from({ length: 4 - natAge + 1 }, (_, i) => natAge + i);
}

const fullTechIdsCache = new WeakMap<Trees, WeakMap<Tech[], WeakMap<Unit, Map<string, number[]>>>>();

/** 计算该单位在指定文明帝王满科技下实际生效的去噪科技 ID 升序列表（与 full-tech.simTechIds 100% 同源）。 */
export function resolveUnitCoreFullTechIds(ctx: SimContext, unit: Unit, _owner: Unit, civ: string): number[] {
  let byTechs = fullTechIdsCache.get(ctx.trees);
  if (!byTechs) fullTechIdsCache.set(ctx.trees, (byTechs = new WeakMap()));
  let byUnit = byTechs.get(ctx.techs);
  if (!byUnit) byTechs.set(ctx.techs, (byUnit = new WeakMap()));
  let byCiv = byUnit.get(unit);
  if (!byCiv) byUnit.set(unit, (byCiv = new Map()));
  const cached = byCiv.get(civ);
  if (cached) return [...cached];

  const isSubform = Boolean(unit.formOrigin);
  const avail = simTechs(ctx, unit, civ);
  const costTechs = isSubform ? [] : applicableSimCostTechs(ctx, unit, civ);
  const numericIds = allNumeric(avail);
  const presetCostIds = isSubform ? new Set<number>() : presetCostTechIds(costTechs, 'all');
  const fullSel = new Set<number>([...numericIds, ...presetCostIds]);
  if (fullSel.size === 0) {
    byCiv.set(civ, []);
    return [];
  }
  const steps: SimStep[] = [];
  const simStats = simulate(ctx, unit, civ, 4, fullSel, new Set<number>(), (step) => steps.push(step), 0);
  const effectiveCost = isSubform ? null : buildSimEffectiveCost(unit, 'unit', civ, 4, fullSel, costTechs, simStats.bt);
  const numericAppliedIds = new Set(
    steps
      .filter((step) => step.techId !== undefined && !visibleStatsEqual(unit, step.before, step.after))
      .map((step) => step.techId!)
      .filter((id) => fullSel.has(id)),
  );
  const costAppliedIds = !isSubform && effectiveCost?.deltas.length ? new Set([...presetCostIds]) : new Set<number>();
  const result = [...new Set<number>([...numericAppliedIds, ...costAppliedIds])].sort((a, b) => a - b);
  byCiv.set(civ, result);
  return [...result];
}

/** 切文明时同步钳制自然时代并按新文明科技树重新校验已选科技（与 useSimState 100% 同源）。 */
export function sanitizeUnitSelectionForCiv(
  ctx: SimContext,
  unit: Unit,
  owner: Unit,
  nextCiv: string,
  currentAge: number,
  selectedIds: readonly number[],
  techById?: Record<number, Tech>,
): SanitizedCivSelection {
  const natAge = unitCoreNaturalAge(nextCiv, owner);
  const nextAge = Math.max(natAge, Math.min(4, Math.floor(currentAge)));
  const isSubform = Boolean(unit.formOrigin);
  const avail = simTechs(ctx, unit, nextCiv);
  const costTechs = isSubform ? [] : applicableSimCostTechs(ctx, unit, nextCiv);
  const costTechIds = new Set(costTechs.map((item) => item.tech.id));
  const merged = mergeSimCostTechs(avail, costTechs);
  const ok = new Set(
    merged
      .filter((row) => (row.ef !== null || costTechIds.has(row.t.id)) && militaryTechAge(nextCiv, row.t.id, row.t.age) <= nextAge)
      .map((row) => row.t.id),
  );
  const unique = [...new Set(selectedIds)];
  const keptIds = unique.filter((id) => ok.has(id)).sort((a, b) => a - b);
  const removedIds = unique.filter((id) => !ok.has(id)).sort((a, b) => a - b);
  const lookup = techById ?? Object.fromEntries(ctx.techs.map((t) => [t.id, t]));
  const removedTechs = removedIds.map((id) => lookup[id]).filter((tech): tech is Tech => tech !== undefined);
  return { nextAge, keptIds, removedIds, removedTechs };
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
  const availableAges = unitCoreAvailableAges(natAge);
  const activeAge = mode === 'full-tech' ? 4 : Math.max(natAge, Math.min(4, Math.floor(input.requestedAge ?? natAge)));

  const avail = simTechs(ctx, unit, civ);
  const costTechs = isSubform ? [] : applicableSimCostTechs(ctx, unit, civ);
  const costTechIds = new Set(costTechs.map((item) => item.tech.id));
  const mergedTechs = mergeSimCostTechs(avail, costTechs);
  const techById = new Map<number, Tech>(mergedTechs.map((row) => [row.t.id, row.t]));
  const numericIds = allNumeric(avail);
  const presetCostIds = isSubform ? new Set<number>() : presetCostTechIds(costTechs, 'all');

  let fullSel: Set<number>;
  if (mode === 'full-tech') {
    fullSel = new Set<number>([...numericIds, ...presetCostIds]);
  } else if (mode === 'custom') {
    const okIds = new Set<number>([...numericIds, ...costTechIds]);
    fullSel = new Set<number>();
    for (const id of input.selectedTechIds ?? []) {
      const tech = techById.get(id);
      if (tech && okIds.has(id) && militaryTechAge(civ, id, tech.age) <= activeAge) fullSel.add(id);
    }
  } else {
    fullSel = new Set<number>();
  }

  const steps: SimStep[] = [];
  const simStats = simulate(ctx, unit, civ, activeAge, fullSel, new Set<number>(), (step) => steps.push(step), 0);
  const base = baseStats(unit);
  const effectiveCost = isSubform ? null : buildSimEffectiveCost(unit, 'unit', civ, activeAge, fullSel, costTechs, simStats.bt);
  const discount = isSubform ? null : discountedCost(unit, civ, Math.max(unit.age, activeAge));

  const visible = steps.filter((step) => !visibleStatsEqual(unit, step.before, step.after));
  const civPassives = [...new Set(visible.filter((s) => s.source.startsWith('文明加成：')).map((s) => s.source.slice('文明加成：'.length)))];
  if (!isSubform && effectiveCost?.deltas.length && discount) {
    for (const a of discount.applied) {
      civPassives.push(`${a.label} −${a.pct}%${a.res ? `（仅${a.res.map((r) => RES_ZH[r] ?? r).join('、')}）` : ''}`);
    }
  }
  const hasAttack = unitHasAttack(unit);
  const numericAppliedIds = new Set(visible.filter((s) => s.techId !== undefined).map((s) => s.techId!).filter((id) => fullSel.has(id)));
  const costAppliedIds =
    !isSubform && effectiveCost?.deltas.length
      ? mode === 'full-tech'
        ? new Set([...presetCostIds])
        : mode === 'custom'
          ? new Set(
              costTechs
                .filter((item) => item.supported && militaryTechAge(civ, item.tech.id, item.tech.age) <= activeAge && fullSel.has(item.tech.id))
                .map((item) => item.tech.id),
            )
          : new Set<number>()
      : new Set<number>();

  if (mode === 'full-tech' || mode === 'custom') {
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
  const ownTeam = [
    ...new Set(visible.filter((s) => s.source.startsWith('本方常驻团队加成：')).map((s) => stripOwnTeamPrefix(s.source.slice('本方常驻团队加成：'.length), civZh))),
  ];
  const ageAuto = ageAutoLinesFromSteps(
    visible.filter((s) => s.source === '时代与单位特殊规则'),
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
      kind: numericAppliedIds.has(tech.id) && costAppliedIds.has(tech.id) ? ('both' as const) : numericAppliedIds.has(tech.id) ? ('stat' as const) : ('cost' as const),
    }));
  const uniqueCivPassives = [...new Set(civPassives)];

  const sourceTotals = collectStatSourceTotals(steps);
  const grid = {} as Record<UnitCoreGridStatKey, UnitCoreGridStat>;
  const gridDeltas: Partial<Record<UnitCoreGridStatKey, UnitCoreStatDelta | null>> = {};
  for (const key of GRID_KEYS) {
    const value = simStats[key];
    const delta = key === 'atk' && !hasAttack ? null : deltaOf(base[key], value, sourceTotals.scalar[key], false, '', key === 'hp' ? 'hp' : 'trim2');
    grid[key] = { key, value, valueText: key === 'hp' ? formatHp(value) : fmtTrim2(value), delta };
    gridDeltas[key] = delta;
  }
  const rofApplicable = hasAttack && unit.rof > 0;
  const rofSuffix = unit.id === 331 ? '秒' : ' 秒';
  const rof: UnitCoreRofPreview = {
    applicable: rofApplicable,
    value: simStats.rof,
    valueText: fmtFixed2(simStats.rof),
    delta: rofApplicable ? deltaOf(base.rof, simStats.rof, sourceTotals.scalar.rof, true, rofSuffix, 'fixed2') : null,
  };
  const dps = buildUnitPortraitDps(unit, base, simStats, sourceTotals.scalar.dps, true);
  const radar = buildUnitPortraitRadar(unit, base, simStats, dps, true, gridDeltas);

  const extendedChanges: UnitCoreExtendedChange[] = [];
  for (const row of [simpleChange('minr', base.minr, simStats.minr, sourceTotals.scalar.minr), simpleChange('acc', base.acc, simStats.acc, sourceTotals.scalar.acc), ...dictChanges('bonus', base.bonus, simStats.bonus, sourceTotals.bonus), ...dictChanges('armc', base.armc, simStats.armc, sourceTotals.armc)]) {
    if (row) extendedChanges.push(row);
  }
  if (!hasIgnoreArmor(base.ca) && hasIgnoreArmor(simStats.ca)) extendedChanges.push({ kind: 'ignore-armor' });
  if (clampBonusDamageResistance(simStats.bdr) > clampBonusDamageResistance(base.bdr) + EPSILON) {
    extendedChanges.push({ kind: 'bdr', rate: simStats.bdr, labelText: formatBdrPercent(simStats.bdr) });
  }
  const gar = simpleChange('gar', base.gar, simStats.gar, sourceTotals.scalar.gar);
  if (gar) extendedChanges.push(gar);
  if (!isSubform && effectiveCost?.deltas.length) {
    extendedChanges.push({ kind: 'cost', base: { ...effectiveCost.base }, cost: { ...effectiveCost.cost }, deltas: effectiveCost.deltas, trainCount: unitTrainCount(unit) });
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
  const selectedIds = mode === 'full-tech' ? new Set<number>([...fullSel, ...activeUnmodeledIds]) : mode === 'custom' ? new Set<number>(fullSel) : new Set<number>();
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

  const hasAnyChange =
    Object.values(grid).some((cell) => cell.delta !== null) || rof.delta !== null || Math.abs(simStats.minr - base.minr) > EPSILON || extendedChanges.length > 0;
  const hasCivOrTeamOrCostPassive = uniqueCivPassives.length > 0 || ownTeam.length > 0 || Boolean(effectiveCost?.deltas.length);
  const isZeroChangeEmpty = mode === 'civ-bonus' && !hasAnyChange;
  const isAgeAutoOnlyEmpty = mode === 'civ-bonus' && hasAnyChange && !hasCivOrTeamOrCostPassive && ageAuto.length > 0;
  let hasHigherAgeCivPassive = false;
  if (mode === 'civ-bonus' && activeAge < 4 && (isZeroChangeEmpty || isAgeAutoOnlyEmpty)) {
    const probe: SimStep[] = [];
    simulate(ctx, unit, civ, 4, new Set<number>(), new Set<number>(), (step) => probe.push(step), 0);
    const discount4 = isSubform ? null : discountedCost(unit, civ, Math.max(unit.age, 4));
    hasHigherAgeCivPassive =
      probe.some((s) => (s.source.startsWith('文明加成：') || s.source.startsWith('本方常驻团队加成：')) && !visibleStatsEqual(unit, s.before, s.after)) ||
      Boolean(discount4?.applied.length);
  }

  const simTechIds =
    mode === 'full-tech' ? appliedTechs.map((t) => t.id).sort((a, b) => a - b) : mode === 'custom' ? [...fullSel].sort((a, b) => a - b) : [];
  const fullTechIds = mode === 'full-tech' ? simTechIds : resolveUnitCoreFullTechIds(ctx, unit, owner, civ);
  const selectedTechIds = mode === 'civ-bonus' ? [] : simTechIds;
  const selectableGroups = buildSelectableTechGroups(avail, costTechs, civ, activeAge, new Set(selectedTechIds));
  const ageLabel = AGE_NAME[activeAge] ?? `${activeAge}`;
  const timingHeading =
    mode === 'civ-bonus'
      ? `攻击节奏（含${civZh}${ageLabel}加成）`
      : mode === 'custom'
        ? `攻击节奏（含${civZh}${ageLabel}自选配置）`
        : '攻击节奏（帝王满科技）';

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
    dps,
    rawBaseDps: dps.baseValue,
    rawCurDps: dps.value,
    radar,
    selectableGroups,
    selectedTechIds,
    fullTechIds,
    timingHeading,
    fullTechSummary,
    sources: { civPassives: uniqueCivPassives, ownTeam, ageAuto, appliedTechs: mode === 'civ-bonus' ? [] : appliedTechs },
    extendedChanges,
    hasCostOrTrainTimeChange: extendedChanges.some((row) => row.kind === 'cost' || row.kind === 'bt'),
    unmodeled: dedupe(unmodeled, (row) => row.pill),
    isZeroChangeEmpty,
    isAgeAutoOnlyEmpty,
    hasHigherAgeCivPassive,
    simTechIds,
    baseStats: base,
    simStats,
    effectiveCost,
    relicBonus,
  };
}
