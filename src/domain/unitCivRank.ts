/** issue 1387：单位详情「各文明满科技对照」纯领域计算引擎（CORE-free）。 */
import { civByEn } from '../data';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import {
  computeCivRankSummary, computeRankAgeBounds, extractCommonRankTags, filterCivRankRows, finiteOr,
  isCivRankBestCell, sortCivRankRows, type CivRankChampionItem, type CivRankFilterResult, type SortDir,
} from './civRankShared';
import { civStatus } from './civStatus';
import type { VisibleDiscount } from './costDiscount';
import { clampBonusDamageResistance } from './damageCore';
import { DAT } from './datEffects';
import { costSum, DPS_UNAVAILABLE_REASON, NO_NORMAL_ATTACK_REASON, unitHasNormalAttack, unitIsNonAttackingCaster } from './duel';
import { fmtSide, type SideSpec } from './duelState';
import { applicableTrainingTechs, quoteTraining, selectTrainingIds, type TrainingAgeMarker } from './duelTrainingCost';
import { applicableUnmodeledTechIds, detectUnitUnmodeled } from './duelUnmodeled';
import { TECH_EFFECTS, unitRelicBonus } from './effects';
import { collectRankSources, type AutoGroup, type RankExplanation } from './rankSource';
import { applicableSimCostTechs } from './simEffectiveCost';
import { simTechs, simulate, type SimContext } from './simulator';
import { encodeSimWorkbenchQuery } from './simWorkbenchCodec';
import type { Tech, Unit } from './types';
import type { AppliedCostOp } from './unitCost';
import { deriveUnitRankFilterTechs, type UnitCivRankFilterTech } from './unitCivRankFilter';
import { formatRankMetric, quantizeRankMetric, RANK_COL_META_BY_KEY, RANK_METRIC_COLS, type RankMetricCol } from './unitCivRankMeta';
import { deriveRowUniqueTechs, mergeUniqueTechModeledMechs, type UnitCivRankUniqueTech } from './unitCivRankUniqueTech';
import { createUnitRankTraceCollector, hasMountedReductionArmc, suppressCommonModeledMechs, type UnitCivRankModeledMech } from './unitCivRankModeled';
import { describeUnitAutoGroup, isUnitRankAttribute, projectRankTrainingQuote, unitAutoDifferences, type RankCombatKind, type RankTrainingQuote } from './unitCivRankSources';

export type { SortDir, RankCombatKind };
export { formatRankMetric, quantizeRankMetric, RANK_COL_META_BY_KEY, RANK_METRIC_COLS } from './unitCivRankMeta';
export type { RankColMeta, RankMetricCol } from './unitCivRankMeta';
export type RankSortCol = RankMetricCol | 'civ';
export interface UnitCivRankMissingTech { id: number; zh: string; age: number; }
export interface UnitCivRankRelicBonus { minAge: number; perRelicAtk: number; maxAtk: number; maxRelics: number; }
export type UnitCivRankChampion = CivRankChampionItem<RankMetricCol>;
export type UnitCivRankFilterResult = CivRankFilterResult<UnitCivRankRow>;

export interface UnitCivRankRow {
  civ: string; civZh: string; earlyUnlock: boolean; hp: number; atk: number | null; rof: number | null; dps: number | null;
  ma: number; pa: number; rng: number | null; spd: number; totalCost: number; gold: number; bt: number; estimatedCost: boolean;
  missingTechs: UnitCivRankMissingTech[]; relicBonus?: UnitCivRankRelicBonus; ignoreArmorTech?: string;
  bonusDamageReduction?: number; modeledMechs?: UnitCivRankModeledMech[]; uniqueTechs?: UnitCivRankUniqueTech[];
  autoSources?: AutoGroup[]; rankQuote?: RankTrainingQuote; unmodeledPills: string[];
  selTechIds: number[]; simTechIds: number[]; activeUnmodeledTechIds: number[];
}

export interface UnitCivRankResult {
  unitId: number; unitZh: string; age: number; minAge: number; standardAge: number; availableAges: number[];
  totalCivCount: number; combatKind: RankCombatKind; canDuel: boolean; defaultSortCol: RankMetricCol;
  applicableCols: readonly RankMetricCol[]; rows: UnitCivRankRow[]; filterTechs: UnitCivRankFilterTech[];
  bestValues: Partial<Record<RankMetricCol, number>>; champions: UnitCivRankChampion[]; commonMechanisms: string[];
  hasEstimatedCost: boolean; hasRelicBonus: boolean; hasBonusDamageReduction: boolean; hasModeledMech: boolean; hasMountedReduction: boolean;
}

export const DUEL_BUDGET_DEFAULT = 3000;
export { DPS_UNAVAILABLE_REASON, NO_NORMAL_ATTACK_REASON };

export const supportsUnitCivRank = (u: Pick<Unit, 'civs'> | null | undefined, alternate: boolean, invalidCombatProjection: boolean): boolean =>
  !!u && !alternate && !invalidCombatProjection && Array.isArray(u.civs) && u.civs.length >= 2;

export const unitRankCombatKind = (u: Pick<Unit, 'atks' | 'rof'>): RankCombatKind =>
  !unitHasNormalAttack(u) ? 'non-attacking' : Number.isFinite(u.rof) && u.rof > 0 ? 'normal' : 'suicide';

export const unitHasApplicableRange = (u: Pick<Unit, 'atks' | 'armc'>): boolean => unitHasNormalAttack(u) || unitIsNonAttackingCaster(u);

export const unitRankAgeBounds = (u: Pick<Unit, 'id' | 'age' | 'civs'>) =>
  computeRankAgeBounds(u.civs.map((c) => trainingUnitAge(c, u.id, u.age)), u.age);

export const sortUnitCivRankRows = (rows: readonly UnitCivRankRow[], col: RankSortCol, dir: SortDir): UnitCivRankRow[] =>
  sortCivRankRows(rows, col, dir, quantizeRankMetric);

const genericBattleTechsCache = new WeakMap<readonly Tech[], WeakMap<Unit, Tech[]>>();
function findGenericBattleTechCandidates(ctx: SimContext, u: Unit, age: number): Tech[] {
  const collect = (maxAge?: number) => {
    const out: Tech[] = [];
    for (const [en, rules] of Object.entries(TECH_EFFECTS)) {
      const t = ctx.techByEn[en];
      if (t && t.type !== 'UniqueTech' && (maxAge === undefined || t.age <= maxAge) && rules.some(([pred]) => pred(u))) out.push(t);
    }
    return out;
  };
  if (!Object.isFrozen(ctx.techs)) return collect(age);
  let byUnit = genericBattleTechsCache.get(ctx.techs);
  if (!byUnit) { byUnit = new WeakMap(); genericBattleTechsCache.set(ctx.techs, byUnit); }
  let all = byUnit.get(u);
  if (!all) { all = collect(); byUnit.set(u, all); }
  return all.filter((t) => t.age <= age);
}

export function buildUnitCivRank(ctx: SimContext, u: Unit, requestedAge = 4, explain?: RankExplanation): UnitCivRankResult {
  explain?.onEvent?.('build');
  const { minAge, standardAge, availableAges } = unitRankAgeBounds(u);
  const age = Math.max(minAge, Math.min(4, Math.floor(Number.isFinite(requestedAge) ? requestedAge : 4)));
  const combatKind = unitRankCombatKind(u), hasRange = unitHasApplicableRange(u), canDuel = combatKind !== 'non-attacking';
  const defaultSortCol: RankMetricCol = combatKind === 'normal' ? 'dps' : combatKind === 'suicide' ? 'atk' : 'hp';
  const applicableCols: RankMetricCol[] = RANK_METRIC_COLS.map((m) => m.col).filter((col) => {
    if (col === 'rng' && !hasRange) return false;
    if (combatKind === 'non-attacking') return col !== 'atk' && col !== 'rof' && col !== 'dps';
    return combatKind !== 'suicide' || (col !== 'rof' && col !== 'dps');
  });

  const genericBattleCandidates = findGenericBattleTechCandidates(ctx, u, age), unionGenericTechs = new Map<number, Tech>();
  const pending: { row: UnitCivRankRow; st: Record<string, number>; rawPills: string[] }[] = [];

  for (const civ of u.civs.filter((c) => trainingUnitAge(c, u.id, u.age) <= age)) {
    const civInfo = civByEn(civ), civZh = civInfo?.zh ?? civ;
    const earlyAgeMarker: TrainingAgeMarker | undefined = age < u.age ? { unitId: u.id, civ, age } : undefined;
    const avail = simTechs(ctx, u, civ), ok = new Set(avail.map((x) => x.t.id));
    const costs = applicableTrainingTechs(ctx, u, civ, age, earlyAgeMarker);
    const sel = selectTrainingIds('f', avail, age, costs, civ, u.id, u.chargeType ?? 0, u.combatAbility ?? 0, u.cls);

    const collector = createUnitRankTraceCollector(u, avail, age), sources = explain && collectRankSources(isUnitRankAttribute), team = new Set<number>();
    explain?.onEvent?.('full', civ);
    const S = simulate(ctx, u, civ, age, sel, team, collector.trace, 0, sources && { onApplied: sources.onApplied, onTraceOrigin: collector.markOrigin });
    const { ignoreArmorTech, modeledMechs } = collector.finish(S);
    const autoSources = sources?.candidates().flatMap(({ origin, fx }) => {
      explain?.onEvent?.('omit', civ, origin.key);
      const diffs = unitAutoDifferences(simulate(ctx, u, civ, age, sel, team, undefined, 0, { omit: origin.key }), S, combatKind, fx, hasRange);
      return diffs.length ? [describeUnitAutoGroup(origin, fx, diffs, age, u.zh, civInfo?.tb)] : [];
    });

    const priceEvidence = explain && { discounts: [] as VisibleDiscount[], operations: new Map<number, AppliedCostOp[]>() };
    const training = quoteTraining(u, civ, age, sel, costs, ok, earlyAgeMarker, priceEvidence && {
      discountProbe: { onVisible: (d) => priceEvidence.discounts.push(d), onOmit: (k) => explain?.onEvent?.('discount-omit', civ, k) },
      onAppliedOps: (id, ops) => priceEvidence.operations.set(id, ops),
    });
    const totalCost = finiteOr(costSum(training.price.cost)), gold = finiteOr(training.price.cost.Gold ?? 0);
    const estimatedCost = costs.some((c) => c.partial || !c.supported) || training.price.undecoded.length > 0 || training.price.discount.unsupported.length > 0;
    explain?.onEvent?.('quote', civ);
    const rankQuote = priceEvidence && projectRankTrainingQuote(u.id, civ, training, estimatedCost, priceEvidence.discounts, priceEvidence.operations);

    const simCostTechs = applicableSimCostTechs(ctx, u, civ);
    const allowedSimIds = new Set<number>([...avail.filter((x) => x.ef !== null).map((x) => x.t.id), ...simCostTechs.map((i) => i.tech.id)]);
    const selTechIds = [...sel].sort((a, b) => a - b), simTechIds = selTechIds.filter((id) => allowedSimIds.has(id));
    const unmodeledSet = applicableUnmodeledTechIds(avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
    const activeUnmodeledTechIds = avail.filter((x) => unmodeledSet.has(x.t.id) && militaryTechAge(civ, x.t.id, x.t.age) <= age).map((x) => x.t.id).sort((a, b) => a - b);

    const techById = new Map<number, Tech>([...avail.map((i) => [i.t.id, i.t] as const), ...costs.map((i) => [i.tech.id, i.tech] as const)]);
    const selectedTechsForDetect = [...new Set([...sel, ...activeUnmodeledTechIds])].map((id) => techById.get(id)).filter((t): t is Tech => Boolean(t));
    const rawPills = [...new Set(detectUnitUnmodeled({ unit: u, civ, age, selectedTechs: selectedTechsForDetect }).map((m) => m.pill))];

    const st = civStatus(ctx.trees, civ);
    const dis = DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, civ) ? DAT.treeDisabled[civ] : undefined;
    for (const t of genericBattleCandidates) if (st['t' + t.id] && !dis?.includes(t.id) && militaryTechAge(civ, t.id, t.age) <= age) unionGenericTechs.set(t.id, t);
    for (const item of costs) {
      if (item.tech.type !== 'UniqueTech' && item.tech.age <= age && item.supported && !item.partial && st['t' + item.tech.id] && !dis?.includes(item.tech.id) && militaryTechAge(civ, item.tech.id, item.tech.age) <= age) {
        unionGenericTechs.set(item.tech.id, item.tech);
      }
    }

    const hp = finiteOr(S.hp), atk = combatKind === 'non-attacking' ? null : finiteOr(S.atk);
    const rof = combatKind === 'normal' && Number.isFinite(S.rof) && S.rof > 0 ? S.rof : null;
    const dps = combatKind === 'normal' && atk !== null && rof !== null ? atk / rof : null;
    const rng = hasRange ? finiteOr(S.rng) : null, ma = finiteOr(S.ma), pa = finiteOr(S.pa), spd = finiteOr(S.spd), bt = finiteOr(S.bt);
    const rawRelic = unitRelicBonus(civ, u);
    const relicBonus = rawRelic && age >= rawRelic.minAge ? { minAge: rawRelic.minAge, perRelicAtk: rawRelic.perRelicAtk, maxAtk: rawRelic.maxAtk, maxRelics: rawRelic.maxRelics } : undefined;
    const bonusDamageReduction = clampBonusDamageResistance(S.bdr);
    const uniqueTechs = deriveRowUniqueTechs({
      ctx, unit: u, civ, age, combatKind, hasRange, avail, costs, sel, selTechIds, validTechIds: ok, earlyAgeMarker,
      automaticArmor: autoSources?.some(({ diffs }) => diffs.some(({ col }) => col === 'ma') && diffs.some(({ col }) => col === 'pa')),
      after: { hp, atk, rof, dps, ma, pa, rng, spd, totalCost, gold, bt, estimatedCost },
    });

    pending.push({
      row: {
        civ, civZh, earlyUnlock: trainingUnitAge(civ, u.id, u.age) < standardAge, hp, atk, rof, dps, ma, pa, rng, spd, totalCost, gold, bt, estimatedCost,
        missingTechs: [], ...(relicBonus ? { relicBonus } : {}), ...(ignoreArmorTech ? { ignoreArmorTech } : {}),
        ...(bonusDamageReduction > 0 ? { bonusDamageReduction } : {}), ...(modeledMechs ? { modeledMechs } : {}),
        ...(uniqueTechs.length ? { uniqueTechs } : {}), ...(autoSources?.length ? { autoSources } : {}), ...(rankQuote ? { rankQuote } : {}),
        unmodeledPills: rawPills, selTechIds, simTechIds, activeUnmodeledTechIds,
      },
      st, rawPills,
    });
  }

  const unionList = [...unionGenericTechs.values()].sort((a, b) => a.age - b.age || a.id - b.id);
  for (const entry of pending) {
    const dis = DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, entry.row.civ) ? DAT.treeDisabled[entry.row.civ] : undefined;
    entry.row.missingTechs = unionList.filter((t) => !(entry.st['t' + t.id] && !dis?.includes(t.id) && militaryTechAge(entry.row.civ, t.id, t.age) <= age)).map((t) => ({ id: t.id, zh: t.zh, age: t.age }));
  }

  const commonMechanisms = extractCommonRankTags(pending, (p) => p.rawPills, (p, next) => { p.row.unmodeledPills = next; });
  const pendingRows = pending.map((p) => p.row);
  suppressCommonModeledMechs(pendingRows);
  mergeUniqueTechModeledMechs(pendingRows);
  const hasModeledMech = pendingRows.some((r) => Boolean(r.ignoreArmorTech) || Boolean(r.modeledMechs?.length));
  const hasMountedReduction = pendingRows.some((r) => hasMountedReductionArmc(r.modeledMechs));
  if (explain) {
    for (const row of pendingRows) {
      if (!row.autoSources || !row.modeledMechs) continue;
      const groups = new Map(row.autoSources.map((g) => [g.key, g]));
      row.modeledMechs = row.modeledMechs.filter((m) => { const g = m.originKey && groups.get(m.originKey); if (!g) return true; g.notes.push(m.detail); return false; });
      if (!row.modeledMechs.length) delete row.modeledMechs;
    }
  }

  const rows = sortUnitCivRankRows(pendingRows, defaultSortCol, RANK_COL_META_BY_KEY[defaultSortCol].bestDir);
  const filterTechs = deriveUnitRankFilterTechs(unionList, rows);
  const { bestValues, champions } = computeUnitCivRankSummary(rows, applicableCols);

  return {
    unitId: u.id, unitZh: u.zh, age, minAge, standardAge, availableAges, totalCivCount: u.civs.length,
    combatKind, canDuel, defaultSortCol, applicableCols, rows, filterTechs, bestValues, champions, commonMechanisms,
    hasEstimatedCost: rows.some((r) => r.estimatedCost), hasRelicBonus: rows.some((r) => Boolean(r.relicBonus)),
    hasBonusDamageReduction: rows.some((r) => (r.bonusDamageReduction ?? 0) > 0), hasModeledMech, hasMountedReduction,
  };
}

export const computeUnitCivRankSummary = (rows: readonly UnitCivRankRow[], applicableCols: readonly RankMetricCol[]) =>
  computeCivRankSummary(rows, RANK_METRIC_COLS.map((m) => m.col).filter((c) => applicableCols.includes(c)), RANK_COL_META_BY_KEY, quantizeRankMetric, formatRankMetric);

export const isRankBestCell = (result: Pick<UnitCivRankResult, 'bestValues'>, col: RankMetricCol, value: number | null): boolean =>
  isCivRankBestCell(result.bestValues, col, value, quantizeRankMetric);

export const filterUnitCivRankRows = (rows: readonly UnitCivRankRow[], rawQuery: string, unit: Pick<Unit, 'zh' | 'civs'>, age: number): UnitCivRankFilterResult =>
  filterCivRankRows(rows, rawQuery, unit, age, '训练');

export const buildCivRankSimHref = (unitId: number, row: Pick<UnitCivRankRow, 'civ' | 'simTechIds'>, age: number): string =>
  `/simulator${encodeSimWorkbenchQuery({ unitId, civ: row.civ, age, techIds: row.simTechIds })}`;

function buildDuelSideSpec(unitId: number, row: Pick<UnitCivRankRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>, age: number): SideSpec {
  const selSet = new Set(row.selTechIds);
  const techs = row.activeUnmodeledTechIds.some((id) => !selSet.has(id))
    ? [...new Set([...row.selTechIds, ...row.activeUnmodeledTechIds])].sort((a, b) => a - b)
    : age < 4 ? 'c' : 'f';
  return { uid: unitId, civ: row.civ, age, ageSet: true, techs };
}

export const buildCivRankDuelHref = (
  unitId: number, rowA: Pick<UnitCivRankRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>,
  rowB: Pick<UnitCivRankRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>, age: number, combatKind: RankCombatKind,
): string => `/duel?${new URLSearchParams({
  a: fmtSide(buildDuelSideSpec(unitId, rowA, age)), b: fmtSide(buildDuelSideSpec(unitId, rowB, age)),
  ...(combatKind === 'suicide' ? { m: '1' } : { m: 'r', bud: String(DUEL_BUDGET_DEFAULT) }),
}).toString()}`;
