/**
 * issue 1387：单位详情「各文明满科技对照」纯领域计算引擎（无 React / UI / features 依赖）。
 * 100% 复用与单位 PK（duelSide.resolve）同源的底层领域函数，不静态导入 src/data/core.ts。
 */
import { civByEn } from '../data';
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { cmpNum, filterCivRankRows, finiteOr, RANK_EPS, type SortDir } from './civRankShared';
import { civStatus } from './civStatus';
import type { VisibleDiscount } from './costDiscount';
import { clampBonusDamageResistance } from './damageCore';
import { costSum, DPS_UNAVAILABLE_REASON, NO_NORMAL_ATTACK_REASON, unitHasNormalAttack, unitIsNonAttackingCaster } from './duel';
import { fmtSide, type SideSpec } from './duelState';
import { applicableTrainingTechs, quoteTraining, selectTrainingIds, type TrainingAgeMarker } from './duelTrainingCost';
import { applicableUnmodeledTechIds, detectUnitUnmodeled } from './duelUnmodeled';
import { TECH_EFFECTS, unitRelicBonus } from './effects';
import { collectRankSources, type AutoGroup, type RankExplanation } from './rankSource';
import { applicableSimCostTechs } from './simEffectiveCost';
import { simTechs, simulate, unitPath, type SimContext } from './simulator';
import type { Tech, Unit } from './types';
import type { AppliedCostOp } from './unitCost';
import { deriveUnitRankFilterTechs, type UnitCivRankFilterTech } from './unitCivRankFilter';
import { formatRankMetric, quantizeRankMetric, RANK_COL_META_BY_KEY, RANK_METRIC_COLS, type RankMetricCol } from './unitCivRankMeta';
import { deriveRowUniqueTechs, mergeUniqueTechModeledMechs, type UnitCivRankUniqueTech } from './unitCivRankUniqueTech';
import { createUnitRankTraceCollector, hasMountedReductionArmc, suppressCommonModeledMechs, type UnitCivRankModeledMech } from './unitCivRankModeled';
import {
  describeUnitAutoGroup,
  isUnitRankAttribute,
  projectRankTrainingQuote,
  unitAutoDifferences,
  type RankCombatKind,
  type RankTrainingQuote,
} from './unitCivRankSources';

export type { SortDir };
export { formatRankMetric, quantizeRankMetric, RANK_COL_META_BY_KEY, RANK_METRIC_COLS } from './unitCivRankMeta';
export type { RankColMeta, RankMetricCol } from './unitCivRankMeta';
export type { RankCombatKind };
export type RankSortCol = RankMetricCol | 'civ';
export interface UnitCivRankMissingTech {
  id: number;
  zh: string;
  age: number;
}

/** issue 1399：由 effects.unitRelicBonus 数据驱动派生的条件圣物加攻元数据（不进 unmodeledPills） */
export interface UnitCivRankRelicBonus {
  minAge: number;
  perRelicAtk: number;
  maxAtk: number;
  maxRelics: number;
}

export interface UnitCivRankRow {
  civ: string;
  civZh: string;
  earlyUnlock: boolean;
  hp: number;
  atk: number | null;
  rof: number | null;
  dps: number | null;
  ma: number;
  pa: number;
  rng: number | null;
  spd: number;
  totalCost: number;
  gold: number;
  bt: number;
  estimatedCost: boolean;
  missingTechs: UnitCivRankMissingTech[];
  relicBonus?: UnitCivRankRelicBonus;
  ignoreArmorTech?: string;
  /** issue 1500：文明常驻额外伤害减免比例（0..1，已计入模拟器与 PK，绝不进 unmodeledPills） */
  bonusDamageReduction?: number;
  /** Issue 1494：已计入模拟器的文明专属护甲类修正与克制伤害加成（绝不进 unmodeledPills） */
  modeledMechs?: UnitCivRankModeledMech[];
  /** issue 1697：按表格展示精度命中的已计入独特科技披露（无命中时缺省） */
  uniqueTechs?: UnitCivRankUniqueTech[];
  autoSources?: AutoGroup[];
  rankQuote?: RankTrainingQuote;
  unmodeledPills: string[];
  /** 与 duelSide.resolve(..., 'f') 一致的满科技所选 ID（有序） */
  selTechIds: number[];
  /** 与 useSimState 校验集一致的模拟器所选 ID（有序，已过滤零差额费用科技） */
  simTechIds: number[];
  /** 当前时代可用且尚未含于 selTechIds 之外的所有未建模科技 ID（有序） */
  activeUnmodeledTechIds: number[];
}

export interface UnitCivRankChampion {
  col: RankMetricCol;
  label: string;
  bestDir: SortDir;
  value: number;
  formattedValue: string;
  civs: { civ: string; civZh: string }[];
}

export interface UnitCivRankResult {
  unitId: number;
  unitZh: string;
  age: number;
  minAge: number;
  standardAge: number;
  availableAges: number[];
  totalCivCount: number;
  combatKind: RankCombatKind;
  canDuel: boolean;
  defaultSortCol: RankMetricCol;
  applicableCols: readonly RankMetricCol[];
  rows: UnitCivRankRow[];
  /** issue 1567：当前时代存在文明差异的适用通用/区域科技候选池（age ASC, id ASC） */
  filterTechs: UnitCivRankFilterTech[];
  bestValues: Partial<Record<RankMetricCol, number>>;
  champions: UnitCivRankChampion[];
  commonMechanisms: string[];
  hasEstimatedCost: boolean;
  hasRelicBonus: boolean;
  hasBonusDamageReduction: boolean;
  hasModeledMech: boolean;
  hasMountedReduction: boolean;
}

export interface UnitCivRankFilterResult {
  rows: UnitCivRankRow[];
  emptyMessage: string | null;
}

const EPS = RANK_EPS;
export const DUEL_BUDGET_DEFAULT = 3000;
export { DPS_UNAVAILABLE_REASON, NO_NORMAL_ATTACK_REASON };

/** 适用范围判定：非切换副形态、无异常攻防投影且可用文明数 >= 2。 */
export function supportsUnitCivRank(u: Pick<Unit, 'civs'> | null | undefined, alternate: boolean, invalidCombatProjection: boolean): boolean {
  return !!u && !alternate && !invalidCombatProjection && Array.isArray(u.civs) && u.civs.length >= 2;
}

export function unitRankCombatKind(u: Pick<Unit, 'atks' | 'rof'>): RankCombatKind {
  if (!unitHasNormalAttack(u)) return 'non-attacking';
  return Number.isFinite(u.rof) && u.rof > 0 ? 'normal' : 'suicide';
}

/** 纯数据判定单位是否具备可横向排行的有效射程（普通攻击单位或无攻僧侣类施法单位，排除无攻非施法载具）。 */
export function unitHasApplicableRange(u: Pick<Unit, 'atks' | 'armc'>): boolean {
  return unitHasNormalAttack(u) || unitIsNonAttackingCaster(u);
}

export function unitRankAgeBounds(u: Pick<Unit, 'id' | 'age' | 'civs'>): { minAge: number; standardAge: number; availableAges: number[] } {
  const trainAges = u.civs.map((c) => trainingUnitAge(c, u.id, u.age));
  const minAge = trainAges.length ? Math.min(...trainAges) : Math.max(1, Math.min(4, u.age));
  const standardAge = trainAges.length ? Math.max(...trainAges) : Math.max(1, Math.min(4, u.age));
  const clampedMin = Math.max(1, Math.min(4, minAge));
  const availableAges: number[] = [];
  for (let a = clampedMin; a <= 4; a++) availableAges.push(a);
  return { minAge: clampedMin, standardAge: Math.max(clampedMin, Math.min(4, standardAge)), availableAges };
}

/** 稳定排序：不适用（null）沉底；主维度按展示精度比较，同值按 生命降序 -> 总价升序 -> 文明英文名升序。 */
export function sortUnitCivRankRows(rows: readonly UnitCivRankRow[], col: RankSortCol, dir: SortDir): UnitCivRankRow[] {
  return [...rows].sort((a, b) => {
    let primary: number;
    if (col === 'civ') {
      primary = dir === 'asc' ? a.civ.localeCompare(b.civ) : b.civ.localeCompare(a.civ);
    } else {
      const va = a[col];
      const vb = b[col];
      if (va === null && vb === null) primary = 0;
      else if (va === null) return 1;
      else if (vb === null) return -1;
      else primary = cmpNum(quantizeRankMetric(col, va), quantizeRankMetric(col, vb), dir);
    }
    if (primary !== 0) return primary;
    const hpDiff = cmpNum(quantizeRankMetric('hp', a.hp), quantizeRankMetric('hp', b.hp), 'desc');
    if (hpDiff !== 0) return hpDiff;
    const costDiff = cmpNum(quantizeRankMetric('totalCost', a.totalCost), quantizeRankMetric('totalCost', b.totalCost), 'asc');
    return costDiff !== 0 ? costDiff : a.civ.localeCompare(b.civ);
  });
}

const genericBattleTechsCache = new WeakMap<readonly Tech[], WeakMap<Unit, Tech[]>>();

function findGenericBattleTechCandidates(ctx: SimContext, u: Unit, age: number): Tech[] {
  if (!Object.isFrozen(ctx.techs)) {
    const out: Tech[] = [];
    for (const [en, rules] of Object.entries(TECH_EFFECTS)) {
      const t = ctx.techByEn[en];
      if (!t || t.type === 'UniqueTech' || t.age > age) continue;
      if (rules.some(([pred]) => pred(u))) out.push(t);
    }
    return out;
  }
  let byUnit = genericBattleTechsCache.get(ctx.techs);
  if (!byUnit) {
    byUnit = new WeakMap();
    genericBattleTechsCache.set(ctx.techs, byUnit);
  }
  let all = byUnit.get(u);
  if (!all) {
    all = [];
    for (const [en, rules] of Object.entries(TECH_EFFECTS)) {
      const t = ctx.techByEn[en];
      if (!t || t.type === 'UniqueTech') continue;
      if (rules.some(([pred]) => pred(u))) all.push(t);
    }
    byUnit.set(u, all);
  }
  return all.filter((t) => t.age <= age);
}

/** 计算指定单位与时代下的全部可训练文明满科技对照数据。 */
export function buildUnitCivRank(ctx: SimContext, u: Unit, requestedAge = 4, explain?: RankExplanation): UnitCivRankResult {
  explain?.onEvent?.('build');
  const { minAge, standardAge, availableAges } = unitRankAgeBounds(u);
  const age = Math.max(minAge, Math.min(4, Math.floor(Number.isFinite(requestedAge) ? requestedAge : 4)));
  const combatKind = unitRankCombatKind(u);
  const hasRange = unitHasApplicableRange(u);
  const canDuel = combatKind !== 'non-attacking';
  const defaultSortCol: RankMetricCol = combatKind === 'normal' ? 'dps' : combatKind === 'suicide' ? 'atk' : 'hp';
  const applicableCols: RankMetricCol[] = RANK_METRIC_COLS.map((m) => m.col).filter((col) => {
    if (col === 'rng' && !hasRange) return false;
    if (combatKind === 'non-attacking') return col !== 'atk' && col !== 'rof' && col !== 'dps';
    if (combatKind === 'suicide') return col !== 'rof' && col !== 'dps';
    return true;
  });

  const genericBattleCandidates = findGenericBattleTechCandidates(ctx, u, age);
  const unionGenericTechs = new Map<number, Tech>();

  interface PendingRow {
    row: UnitCivRankRow;
    st: Record<string, number>;
    rawPills: string[];
  }

  const pending: PendingRow[] = [];
  const trainableCivs = u.civs.filter((c) => trainingUnitAge(c, u.id, u.age) <= age);

  for (const civ of trainableCivs) {
    const civInfo = civByEn(civ);
    const civZh = civInfo?.zh ?? civ;
    const earlyAgeMarker: TrainingAgeMarker | undefined = age < u.age ? { unitId: u.id, civ, age } : undefined;
    const avail = simTechs(ctx, u, civ);
    const ok = new Set(avail.map((x) => x.t.id));
    const costs = applicableTrainingTechs(ctx, u, civ, age, earlyAgeMarker);
    const sel = selectTrainingIds('f', avail, age, costs, civ, u.id, u.chargeType ?? 0, u.combatAbility ?? 0, u.cls);

    const collector = createUnitRankTraceCollector(u, avail, age);
    const sources = explain && collectRankSources(isUnitRankAttribute);
    const team = new Set<number>();
    explain?.onEvent?.('full', civ);
    const S = simulate(ctx, u, civ, age, sel, team, collector.trace, 0, sources && { onApplied: sources.onApplied, onTraceOrigin: collector.markOrigin });
    const { ignoreArmorTech, modeledMechs } = collector.finish(S);
    const autoSources = sources?.candidates().flatMap(({ origin, fx }) => {
      explain?.onEvent?.('omit', civ, origin.key);
      const before = simulate(ctx, u, civ, age, sel, team, undefined, 0, { omit: origin.key });
      const diffs = unitAutoDifferences(before, S, combatKind, fx, hasRange);
      return diffs.length ? [describeUnitAutoGroup(origin, fx, diffs, age, u.zh, civInfo?.tb)] : [];
    });

    const priceEvidence = explain && { discounts: [] as VisibleDiscount[], operations: new Map<number, AppliedCostOp[]>() };
    const training = quoteTraining(
      u,
      civ,
      age,
      sel,
      costs,
      ok,
      earlyAgeMarker,
      priceEvidence && {
        discountProbe: {
          onVisible: (discount) => priceEvidence.discounts.push(discount),
          onOmit: (key) => explain?.onEvent?.('discount-omit', civ, key),
        },
        onAppliedOps: (id, ops) => priceEvidence.operations.set(id, ops),
      },
    );
    const totalCost = finiteOr(costSum(training.price.cost));
    const gold = finiteOr(training.price.cost.Gold ?? 0);
    const estimatedCost = costs.some((c) => c.partial || !c.supported) || training.price.undecoded.length > 0 || training.price.discount.unsupported.length > 0;
    explain?.onEvent?.('quote', civ);
    const rankQuote = priceEvidence && projectRankTrainingQuote(u.id, civ, training, estimatedCost, priceEvidence.discounts, priceEvidence.operations);

    // 与 useSimState.ts 严格同源：avail 中仅 ef !== null 与 applicableSimCostTechs 合法，排除零差额独特科技（如古吉拉 835）
    const simCostTechs = applicableSimCostTechs(ctx, u, civ);
    const allowedSimIds = new Set<number>([...avail.filter((x) => x.ef !== null).map((x) => x.t.id), ...simCostTechs.map((item) => item.tech.id)]);
    const selTechIds = [...sel].sort((a, b) => a - b);
    const simTechIds = selTechIds.filter((id) => allowedSimIds.has(id));

    // 显式合并当前时代可用未建模特色科技与数据驱动常规未建模科技 ID
    const unmodeledSet = applicableUnmodeledTechIds(avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
    const activeUnmodeledTechIds = avail
      .filter((x) => unmodeledSet.has(x.t.id) && militaryTechAge(civ, x.t.id, x.t.age) <= age)
      .map((x) => x.t.id)
      .sort((a, b) => a - b);

    const techById = new Map<number, Tech>();
    for (const item of avail) techById.set(item.t.id, item.t);
    for (const item of costs) techById.set(item.tech.id, item.tech);

    const detectIds = new Set<number>([...sel, ...activeUnmodeledTechIds]);
    const selectedTechsForDetect: Tech[] = [];
    for (const id of detectIds) {
      const t = techById.get(id);
      if (t) selectedTechsForDetect.push(t);
    }
    const mechanisms = detectUnitUnmodeled({ unit: u, civ, age, selectedTechs: selectedTechsForDetect });
    const rawPills = [...new Set(mechanisms.map((m) => m.pill))];

    // 收集该文明当前时代可用的标准时代通用科技入并集
    const st = civStatus(ctx.trees, civ);
    for (const t of genericBattleCandidates) {
      if (st['t' + t.id] && militaryTechAge(civ, t.id, t.age) <= age) unionGenericTechs.set(t.id, t);
    }
    for (const item of costs) {
      if (item.tech.type !== 'UniqueTech' && item.tech.age <= age && item.supported && !item.partial) {
        if (st['t' + item.tech.id] && militaryTechAge(civ, item.tech.id, item.tech.age) <= age) {
          unionGenericTechs.set(item.tech.id, item.tech);
        }
      }
    }

    const hp = finiteOr(S.hp);
    const atk = combatKind === 'non-attacking' ? null : finiteOr(S.atk);
    const rof = combatKind === 'normal' && Number.isFinite(S.rof) && S.rof > 0 ? S.rof : null;
    const dps = combatKind === 'normal' && atk !== null && rof !== null ? atk / rof : null;
    const rng = hasRange ? finiteOr(S.rng) : null;
    const rawRelicBonus = unitRelicBonus(civ, u);
    const relicBonus: UnitCivRankRelicBonus | undefined =
      rawRelicBonus && age >= rawRelicBonus.minAge
        ? {
            minAge: rawRelicBonus.minAge,
            perRelicAtk: rawRelicBonus.perRelicAtk,
            maxAtk: rawRelicBonus.maxAtk,
            maxRelics: rawRelicBonus.maxRelics,
          }
        : undefined;

    const bonusDamageReduction = clampBonusDamageResistance(S.bdr);
    const uniqueTechs = deriveRowUniqueTechs({
      ctx,
      unit: u,
      civ,
      age,
      combatKind,
      hasRange,
      avail,
      costs,
      sel,
      selTechIds,
      validTechIds: ok,
      earlyAgeMarker,
      automaticArmor: autoSources?.some(({ diffs }) => diffs.some(({ col }) => col === 'ma') && diffs.some(({ col }) => col === 'pa')),
      after: {
        hp,
        atk,
        rof,
        dps,
        ma: finiteOr(S.ma),
        pa: finiteOr(S.pa),
        rng,
        spd: finiteOr(S.spd),
        totalCost,
        gold,
        bt: finiteOr(S.bt),
        estimatedCost,
      },
    });

    pending.push({
      row: {
        civ,
        civZh,
        earlyUnlock: trainingUnitAge(civ, u.id, u.age) < standardAge,
        hp,
        atk,
        rof,
        dps,
        ma: finiteOr(S.ma),
        pa: finiteOr(S.pa),
        rng,
        spd: finiteOr(S.spd),
        totalCost,
        gold,
        bt: finiteOr(S.bt),
        estimatedCost,
        missingTechs: [],
        ...(relicBonus ? { relicBonus } : {}),
        ...(ignoreArmorTech ? { ignoreArmorTech } : {}),
        ...(bonusDamageReduction > 0 ? { bonusDamageReduction } : {}),
        ...(modeledMechs ? { modeledMechs } : {}),
        ...(uniqueTechs.length ? { uniqueTechs } : {}),
        ...(autoSources?.length ? { autoSources } : {}),
        ...(rankQuote ? { rankQuote } : {}),
        unmodeledPills: rawPills,
        selTechIds,
        simTechIds,
        activeUnmodeledTechIds,
      },
      st,
      rawPills,
    });
  }

  // 1. 通用缺科并集差集（按 age 升序、id 升序）
  const unionList = [...unionGenericTechs.values()].sort((a, b) => a.age - b.age || a.id - b.id);
  for (const entry of pending) {
    entry.row.missingTechs = unionList
      .filter((t) => !(entry.st['t' + t.id] && militaryTechAge(entry.row.civ, t.id, t.age) <= age))
      .map((t) => ({ id: t.id, zh: t.zh, age: t.age }));
  }

  // 2. 全部文明共有的未建模机制（>= 2 个文明时提炼至表上方，行内剔除避免重复）
  let commonMechanisms: string[] = [];
  if (pending.length >= 2) {
    const firstPills = pending[0]!.rawPills;
    commonMechanisms = firstPills.filter((pill) => pending.every((p) => p.rawPills.includes(pill)));
    if (commonMechanisms.length > 0) {
      const commonSet = new Set(commonMechanisms);
      for (const entry of pending) {
        entry.row.unmodeledPills = entry.rawPills.filter((pill) => !commonSet.has(pill));
      }
    }
  }

  suppressCommonModeledMechs(pending.map((p) => p.row));
  mergeUniqueTechModeledMechs(pending.map((p) => p.row));
  const hasModeledMech = pending.some(({ row }) => Boolean(row.ignoreArmorTech) || Boolean(row.modeledMechs?.length));
  const hasMountedReduction = pending.some(({ row }) => hasMountedReductionArmc(row.modeledMechs));
  if (explain) {
    for (const { row } of pending) {
      if (!row.autoSources || !row.modeledMechs) continue;
      const groups = new Map(row.autoSources.map((group) => [group.key, group]));
      row.modeledMechs = row.modeledMechs.filter((mech) => {
        const group = mech.originKey && groups.get(mech.originKey);
        if (!group) return true;
        group.notes.push(mech.detail);
        return false;
      });
      if (!row.modeledMechs.length) delete row.modeledMechs;
    }
  }

  const rows = sortUnitCivRankRows(
    pending.map((p) => p.row),
    defaultSortCol,
    RANK_COL_META_BY_KEY[defaultSortCol].bestDir,
  );

  const filterTechs = deriveUnitRankFilterTechs(unionList, rows);

  // 3. 最优值与各项第一：仅当领先者少于半数（且对 n = 2 退化边界放行 1/2 唯一胜出）
  const { bestValues, champions } = computeUnitCivRankSummary(rows, applicableCols);

  return {
    unitId: u.id,
    unitZh: u.zh,
    age,
    minAge,
    standardAge,
    availableAges,
    totalCivCount: u.civs.length,
    combatKind,
    canDuel,
    defaultSortCol,
    applicableCols,
    rows,
    filterTechs,
    bestValues,
    champions,
    commonMechanisms,
    hasEstimatedCost: rows.some((r) => r.estimatedCost),
    hasRelicBonus: rows.some((r) => Boolean(r.relicBonus)),
    hasBonusDamageReduction: rows.some((r) => (r.bonusDamageReduction ?? 0) > 0),
    hasModeledMech,
    hasMountedReduction,
  };
}

/** 按指定文明行子集重算各列最优值与「各项第一」（少于半数领先，n = 2 放行 1/2 唯一胜出；< 2 家返回空）。 */
export function computeUnitCivRankSummary(
  rows: readonly UnitCivRankRow[],
  applicableCols: readonly RankMetricCol[],
): { bestValues: Partial<Record<RankMetricCol, number>>; champions: UnitCivRankChampion[] } {
  const bestValues: Partial<Record<RankMetricCol, number>> = {};
  const champions: UnitCivRankChampion[] = [];
  if (rows.length < 2) return { bestValues, champions };
  for (const meta of RANK_METRIC_COLS) {
    if (!applicableCols.includes(meta.col)) continue;
    const valid = rows.filter((r) => r[meta.col] !== null);
    if (valid.length < 2) continue;
    let best = quantizeRankMetric(meta.col, valid[0]![meta.col]!);
    for (let i = 1; i < valid.length; i++) {
      const v = quantizeRankMetric(meta.col, valid[i]![meta.col]!);
      if (meta.bestDir === 'desc' ? v > best : v < best) best = v;
    }
    const leaders = valid.filter((r) => Math.abs(quantizeRankMetric(meta.col, r[meta.col]!) - best) <= EPS);
    const qualifies = leaders.length < valid.length / 2 || (valid.length === 2 && leaders.length === 1);
    if (!qualifies) continue;
    bestValues[meta.col] = best;
    champions.push({
      col: meta.col,
      label: meta.championLabel,
      bestDir: meta.bestDir,
      value: best,
      formattedValue: formatRankMetric(meta.col, best),
      civs: leaders.map((r) => ({ civ: r.civ, civZh: r.civZh })),
    });
  }
  return { bestValues, champions };
}

export function isRankBestCell(result: Pick<UnitCivRankResult, 'bestValues'>, col: RankMetricCol, value: number | null): boolean {
  if (value === null) return false;
  const best = result.bestValues[col];
  return best !== undefined && Math.abs(quantizeRankMetric(col, value) - best) <= EPS;
}

/** 文明搜索与空结果三态分类：中/英文子串匹配 + 拼音前缀（pyMatch，先经 norm 归一化）。 */
export function filterUnitCivRankRows(
  rows: readonly UnitCivRankRow[],
  rawQuery: string,
  unit: Pick<Unit, 'zh' | 'civs'>,
  age: number,
): UnitCivRankFilterResult {
  return filterCivRankRows(rows, rawQuery, unit, age, '训练');
}

/** 构造单文明模拟器链接：省略冗余 ?civ= 与旧 relics，输出纯净 ?tab=sim。 */
export function buildCivRankSimHref(unitId: number, row: Pick<UnitCivRankRow, 'civ' | 'simTechIds'>, age: number): string {
  return `${unitPath(unitId, row.civ, age, row.simTechIds)}?tab=sim`;
}

function buildDuelSideSpec(unitId: number, row: Pick<UnitCivRankRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>, age: number): SideSpec {
  const selSet = new Set(row.selTechIds);
  const needsExplicit = row.activeUnmodeledTechIds.some((id) => !selSet.has(id));
  const techs = needsExplicit ? [...new Set([...row.selTechIds, ...row.activeUnmodeledTechIds])].sort((a, b) => a - b) : age < 4 ? 'c' : 'f';
  return { uid: unitId, civ: row.civ, age, ageSet: true, techs };
}

/** 构造同兵种跨文明单位 PK 链接：常规战斗用等资源 3000，自爆单位走 1v1（m=1）规避群战红框并保留未建模提示。 */
export function buildCivRankDuelHref(
  unitId: number,
  rowA: Pick<UnitCivRankRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>,
  rowB: Pick<UnitCivRankRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>,
  age: number,
  combatKind: RankCombatKind,
): string {
  const params = new URLSearchParams({
    a: fmtSide(buildDuelSideSpec(unitId, rowA, age)),
    b: fmtSide(buildDuelSideSpec(unitId, rowB, age)),
    ...(combatKind === 'suicide' ? { m: '1' } : { m: 'r', bud: String(DUEL_BUDGET_DEFAULT) }),
  });
  return `/duel?${params.toString()}`;
}
