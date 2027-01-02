/**
 * 生产工具（train-total / army-cost）→ 混编单位 PK（bPending=true）纯域映射（issue 2619）。
 * 严禁静态导入 sim2d/*、armyResearch、core.ts 或 React。
 */
import { civByEn } from '../data';
import { militaryTechAge } from './availabilityAge';
import { contactFighterError } from './contactValidate';
import { fighterFrom, unitHasNormalAttack } from './duelFighter';
import { isDuelExcludedUnit, VILLAGER_UNIT_ID } from './gameIds';
import {
  collectFieldMixedTechOptions,
  isPresetSelectableMixedTech,
  selectEraMixedCombatTechIds,
  type MixedFieldUnitEntry,
  type MixedTechOption,
} from './mixedCombatTechs';
import { encodeMixedDuelPendingB, mixedDataVersion } from './mixedDuelParams';
import { MIXED_RULE } from './mixedFight';
import { prereqChain } from './prereq';
import { AGE_ZH } from './ratings';
import { baseStats, simTechs, type SimContext } from './simulator';
import type { Tech, Unit } from './types';
import { resolveUnitOrForm } from './unitForm';

export const PRODUCTION_DUEL_MAX_ROWS = 3;
export const PRODUCTION_DUEL_MAX_UNITS = 200;
export const PRODUCTION_DUEL_SIM2D_CAP = 120;
/** 仅在生产工具带兵入 PK 入口排除经济单位村民（83），不改变全局战斗判定。 */
export const PRODUCTION_DUEL_EXCLUDED_UNIT_IDS: ReadonlySet<number> = new Set([VILLAGER_UNIT_ID]);

export interface ProductionDuelLineInput {
  readonly unit: Unit | null;
  readonly status: 'ok' | 'pending' | 'badqty' | 'unavail';
  readonly qtyValue: number | null;
  readonly deliveredQty: number | null;
  readonly trainCount: number;
  readonly reason?: string;
}

export interface ProductionDuelMergedRow {
  readonly unitId: number;
  readonly unitZh: string;
  readonly qty: number;
  readonly mergedLines: number;
  readonly pairAdjusted: boolean;
}

export interface ProductionDuelSkippedRow {
  readonly unitId: number | null;
  readonly unitZh: string;
  readonly reason: string;
}

export interface ProductionDuelHandoffResult {
  readonly enabled: boolean;
  readonly href: string | null;
  readonly ctaLabel: string;
  readonly rows: readonly ProductionDuelMergedRow[];
  readonly totalQty: number;
  readonly techIds: readonly number[];
  readonly warnings: readonly string[];
  readonly errors: readonly string[];
  readonly notes: readonly string[];
  readonly skipped: readonly ProductionDuelSkippedRow[];
  readonly fastAnalyticHint: boolean;
  readonly emptyTechState: 'none' | 'unselected' | 'filtered-empty';
}

export interface ArmyCostLedgerEntryLike {
  readonly id: number | null;
  readonly status: string;
  readonly origins: readonly { readonly kind: string }[];
}

const ARMY_ACTIVE_STATUSES = new Set(['done', 'inferred-done', 'free', 'planned']);
const ARMY_COST_BOUNDARY_NOTE = '一次性研究与升级费不折算为兵力。';

const heroLimitOf = (unit: Pick<Unit, 'trainLimit'> | null | undefined): number | null =>
  unit && typeof unit.trainLimit === 'number' && Number.isFinite(unit.trainLimit) && unit.trainLimit > 0 ? Math.trunc(unit.trainLimit) : null;
const isHeroLimitReason = (reason?: string): boolean => Boolean(reason && (reason.includes('同场仅限') || reason.includes('合计')));

export function classifyProductionDuelUnitExclusion(unit: Unit): string | null {
  if (isDuelExcludedUnit(unit.id)) return '为免费召唤单位，单位 PK 不支持';
  if (PRODUCTION_DUEL_EXCLUDED_UNIT_IDS.has(unit.id)) return '不在生产带兵范围内';
  if (!unitHasNormalAttack(unit)) return '没有普通攻击';
  const fighterErr = contactFighterError(fighterFrom(unit, baseStats(unit)));
  if (fighterErr) return fighterErr;
  return null;
}

function collectAndMergeRows(lines: readonly ProductionDuelLineInput[]): {
  merged: ProductionDuelMergedRow[];
  skipped: ProductionDuelSkippedRow[];
  warnings: string[];
  heroErrors: string[];
  pendingCount: number;
} {
  const byId = new Map<number, { unitZh: string; qty: number; mergedLines: number; pairAdjusted: boolean }>();
  const order: number[] = [];
  const skipped: ProductionDuelSkippedRow[] = [];
  const warnings: string[] = [];
  const heroErrors: string[] = [];
  const pendingNames: string[] = [];
  let pendingCount = 0;

  for (const line of lines) {
    if (!line.unit) {
      if (line.status === 'pending') pendingCount += 1;
      continue;
    }
    const heroLimit = heroLimitOf(line.unit);
    const rawQty = line.deliveredQty ?? line.qtyValue ?? 0;
    if (heroLimit !== null && rawQty > heroLimit) {
      const msg = `${line.unit.zh}同场限 ${heroLimit} 名（当前 ${rawQty} 名）`;
      if (!heroErrors.includes(msg)) heroErrors.push(msg);
      continue;
    }
    if (line.status === 'pending' || line.status === 'badqty') {
      if (heroLimit !== null && isHeroLimitReason(line.reason)) {
        const msg = `${line.unit.zh}同场限 ${heroLimit} 名，请先修正数量`;
        if (!heroErrors.includes(msg)) heroErrors.push(msg);
        continue;
      }
      pendingCount += 1;
      if (!pendingNames.includes(line.unit.zh)) pendingNames.push(line.unit.zh);
      continue;
    }
    if (line.status === 'unavail') {
      skipped.push({ unitId: line.unit.id, unitZh: line.unit.zh, reason: '当前文明或时代不可训练' });
      continue;
    }
    const exclusion = classifyProductionDuelUnitExclusion(line.unit);
    if (exclusion) {
      skipped.push({ unitId: line.unit.id, unitZh: line.unit.zh, reason: exclusion });
      continue;
    }
    const qty = line.deliveredQty ?? line.qtyValue ?? 0;
    if (!Number.isInteger(qty) || qty <= 0) {
      pendingCount += 1;
      if (!pendingNames.includes(line.unit.zh)) pendingNames.push(line.unit.zh);
      continue;
    }
    const pairAdjusted = line.trainCount > 1 && line.qtyValue !== null && line.deliveredQty !== null && line.deliveredQty !== line.qtyValue;
    const prev = byId.get(line.unit.id);
    if (prev) {
      prev.qty += qty;
      prev.mergedLines += 1;
      prev.pairAdjusted = prev.pairAdjusted || pairAdjusted;
    } else {
      order.push(line.unit.id);
      byId.set(line.unit.id, { unitZh: line.unit.zh, qty, mergedLines: 1, pairAdjusted });
    }
  }

  const merged = order.map((unitId) => {
    const row = byId.get(unitId)!;
    if (row.pairAdjusted) warnings.push(`${row.unitZh}按成对交付，已按实际交付 ${row.qty} 只带入`);
    if (row.mergedLines > 1) warnings.push(`${row.unitZh}已合并 ${row.mergedLines} 行，共 ${row.qty} 名`);
    return { unitId, ...row };
  });
  if (skipped.length > 0) {
    warnings.push(`未带入：${skipped.map((s) => `${s.unitZh}（${s.reason}）`).join('、')}`);
  }
  if (pendingCount > 0) {
    warnings.push(
      pendingNames.length > 0
        ? `有 ${pendingCount} 行待填写或数量无效（${pendingNames.join('、')}），未计入本次阵容`
        : `有 ${pendingCount} 行待填写或数量无效，未计入本次阵容`,
    );
  }
  return { merged, skipped, warnings, heroErrors, pendingCount };
}

function validateLimits(
  merged: readonly ProductionDuelMergedRow[],
  unitById: Record<number, Unit>,
  heroErrors: readonly string[],
): { errors: string[]; totalQty: number; fastAnalyticHint: boolean } {
  const errors: string[] = [...heroErrors];
  const totalQty = merged.reduce((sum, r) => sum + r.qty, 0);
  for (const r of merged) {
    const heroLimit = heroLimitOf(unitById[r.unitId]);
    if (heroLimit !== null && r.qty > heroLimit) {
      errors.push(`${r.unitZh}合计 ${r.qty} 名，同场限 ${heroLimit} 名`);
    }
  }
  if (merged.length > PRODUCTION_DUEL_MAX_ROWS) {
    errors.push(`有效兵种超过 ${PRODUCTION_DUEL_MAX_ROWS} 种（当前 ${merged.length} 种）`);
  }
  const overRows = merged.filter((r) => r.qty > PRODUCTION_DUEL_MAX_UNITS);
  if (overRows.length > 0) {
    errors.push(
      `单行人数超过 ${PRODUCTION_DUEL_MAX_UNITS} 人（${overRows.map((r) => `${r.unitZh} ${r.qty} 人`).join('、')}）`,
    );
  }
  if (totalQty > PRODUCTION_DUEL_MAX_UNITS) {
    errors.push(`合计人数超过 ${PRODUCTION_DUEL_MAX_UNITS} 人（当前 ${totalQty} 人）`);
  }
  return { errors, totalQty, fastAnalyticHint: errors.length === 0 && totalQty > PRODUCTION_DUEL_SIM2D_CAP };
}

function buildPendingBHref(civ: string, age: number, techIds: readonly number[], rows: readonly ProductionDuelMergedRow[], dataVersion: string): string {
  const params = encodeMixedDuelPendingB({
    rule: MIXED_RULE,
    data: dataVersion,
    a: {
      civ,
      age: String(age),
      techs: techIds.map(String),
      rows: rows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
    },
  });
  return `/duel?${params.toString()}`;
}

function hasNonBtNumericCombatEffect(
  ctx: SimContext,
  civ: string,
  resolvedRows: readonly MixedFieldUnitEntry[],
  opt: MixedTechOption,
): boolean {
  if (!opt.numeric) return false;
  for (const rowIdx of opt.rows) {
    const entry = resolvedRows[rowIdx];
    if (!entry?.unit || !entry.owner || isDuelExcludedUnit(entry.unit.id) || !entry.owner.civs.includes(civ)) continue;
    const hit = simTechs(ctx, entry.unit, civ).find((item) => item.t.id === opt.t.id);
    if (hit?.ef?.some((e) => e.s !== 'bt')) return true;
  }
  return false;
}

function shouldExcludeUnselectedCostTech(
  ctx: SimContext,
  civ: string,
  resolvedRows: readonly MixedFieldUnitEntry[],
  opt: MixedTechOption,
): boolean {
  if (!opt.cost && !opt.partial) return false;
  if (opt.ballistics || opt.trample || opt.rangedSplash || opt.passThrough || opt.unmodeled) return false;
  return !hasNonBtNumericCombatEffect(ctx, civ, resolvedRows, opt);
}

/** 从训练总价构建混编 PK 带兵链接（自动预填时代满战斗科技 + 本页有效费用/人口科技）。 */
export function buildTrainTotalDuelHandoff(input: {
  ctx: SimContext;
  units: readonly Unit[];
  unitById: Record<number, Unit>;
  techById: Record<number, Tech>;
  civ: string;
  age: number | null;
  selectedTechIds: readonly number[];
  invalidTechIds?: readonly number[];
  lines: readonly ProductionDuelLineInput[];
  dataVersion: string;
}): ProductionDuelHandoffResult {
  const { ctx, units, unitById, techById, civ, age, selectedTechIds, invalidTechIds = [], lines, dataVersion } = input;
  const { merged, skipped, warnings, heroErrors } = collectAndMergeRows(lines);
  if (!civByEn(civ) || age === null || age < 1 || age > 4) {
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty: 0, techIds: [], warnings, errors: ['请先选择有效文明和时代。'], notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }
  if (heroErrors.length > 0 && merged.length === 0) {
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty: 0, techIds: [], warnings, errors: heroErrors, notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }
  if (merged.length === 0) {
    const reason = skipped.length > 0 ? '没有可参战的兵种，请调整阵容。' : '请先填入至少 1 行有效兵种与数量。';
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty: 0, techIds: [], warnings, errors: [reason], notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }
  const { errors, totalQty, fastAnalyticHint } = validateLimits(merged, unitById, heroErrors);
  if (errors.length > 0) {
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty, techIds: [], warnings, errors, notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }

  const invalidSet = new Set(invalidTechIds);
  const validExtras = [...new Set(selectedTechIds)].filter((id) => !invalidSet.has(id));
  const validExtraSet = new Set(validExtras);
  const resolvedRows: MixedFieldUnitEntry[] = merged.map((r) => {
    const resolved = resolveUnitOrForm(units, unitById, r.unitId);
    return { unit: resolved?.unit, owner: resolved?.owner };
  });
  const candidateMap = collectFieldMixedTechOptions({
    ctx,
    civ,
    age,
    rows: resolvedRows,
  });
  const acceptedExtraIds: number[] = [];
  for (const tid of validExtras) {
    const opt = candidateMap.get(tid);
    if (!opt || militaryTechAge(civ, tid, opt.t.age) > age) {
      warnings.push(`未带入${techById[tid]?.zh ?? tid}，所选兵种在单位 PK 中不可用该科技。`);
      continue;
    }
    acceptedExtraIds.push(tid);
  }
  const filteredOptions = [...candidateMap.values()].filter(
    (opt) => validExtraSet.has(opt.t.id) || !shouldExcludeUnselectedCostTech(ctx, civ, resolvedRows, opt),
  );
  const techIds = selectEraMixedCombatTechIds(filteredOptions, civ, age, validExtras);
  const techIdSet = new Set(techIds);
  let hasSelectedCost = false;
  let hasSelectedPop = false;
  for (const tid of acceptedExtraIds) {
    if (!techIdSet.has(tid)) continue;
    const opt = candidateMap.get(tid);
    if (!opt) continue;
    if (opt.cost || opt.partial) hasSelectedCost = true;
    if (opt.popSpace) hasSelectedPop = true;
  }
  const ageLabel = AGE_ZH[age] ?? `${age} 时代`;
  const selectedSuffix =
    hasSelectedCost && hasSelectedPop
      ? '（含本页已选费用与人口科技）'
      : hasSelectedCost
        ? '（含本页已选费用科技）'
        : hasSelectedPop
          ? '（含本页已选人口科技）'
          : '';
  const notes = [`训练总价不含战斗科技，已按${ageLabel}满战斗科技预填${selectedSuffix}，未带入经济采集条件，进入 PK 后可调整。`];
  if (fastAnalyticHint) notes.push(`共 ${totalQty} 人，进入 PK 将自动使用快速解析计算。`);
  return {
    enabled: true,
    href: buildPendingBHref(civ, age, techIds, merged, dataVersion),
    ctaLabel: '带入单位 PK',
    rows: merged,
    totalQty,
    techIds,
    warnings,
    errors: [],
    notes,
    skipped,
    fastAnalyticHint,
    emptyTechState: 'none',
  };
}

/** 从阵容新增费用构建混编 PK 带兵链接（严格遵循账本达成态 + 候选有效作用谓词，零全局黑名单）。 */
export function buildArmyCostDuelHandoff(input: {
  ctx: SimContext;
  unitById: Record<number, Unit>;
  techById: Record<number, Tech>;
  civ: string;
  age: number | null;
  lines: readonly ProductionDuelLineInput[];
  ledger: readonly ArmyCostLedgerEntryLike[];
  dataVersion: string;
}): ProductionDuelHandoffResult {
  const { ctx, unitById, techById, civ, age, lines, ledger, dataVersion } = input;
  const { merged, skipped, warnings, heroErrors } = collectAndMergeRows(lines);
  if (!civByEn(civ) || age === null || age < 1 || age > 4) {
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty: 0, techIds: [], warnings, errors: ['请先选择有效文明和时代。'], notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }
  if (heroErrors.length > 0 && merged.length === 0) {
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty: 0, techIds: [], warnings, errors: heroErrors, notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }
  if (merged.length === 0) {
    const reason = skipped.length > 0 ? '没有可参战的兵种，请调整阵容。' : '请先填入至少 1 行有效兵种与数量。';
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty: 0, techIds: [], warnings, errors: [reason], notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }
  const { errors, totalQty, fastAnalyticHint } = validateLimits(merged, unitById, heroErrors);
  if (errors.length > 0) {
    return { enabled: false, href: null, ctaLabel: '调整参战阵容', rows: merged, totalQty, techIds: [], warnings, errors, notes: [ARMY_COST_BOUNDARY_NOTE], skipped, fastAnalyticHint: false, emptyTechState: 'none' };
  }

  const candidateMap = collectFieldMixedTechOptions({
    ctx,
    civ,
    age,
    rows: merged.map((r) => {
      const u = unitById[r.unitId];
      return { unit: u, owner: u };
    }),
  });

  const kept = new Set<number>();
  for (const entry of ledger) {
    if (entry.id === null || !ARMY_ACTIVE_STATUSES.has(entry.status)) continue;
    const opt = candidateMap.get(entry.id);
    if (!opt) continue;
    if (!isPresetSelectableMixedTech(opt) && !opt.popSpace) continue;
    if (militaryTechAge(civ, entry.id, opt.t.age) > age) continue;
    kept.add(entry.id);
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...kept]) {
      const opt = candidateMap.get(id);
      if (!opt || prereqChain(opt.t, techById).some((p) => candidateMap.has(p.id) && !kept.has(p.id))) {
        kept.delete(id);
        changed = true;
      }
    }
  }

  const techIds = [...kept].sort((a, b) => a - b);
  const notes: string[] = [];
  let emptyTechState: ProductionDuelHandoffResult['emptyTechState'] = 'none';
  if (techIds.length > 0) {
    notes.push(`按目标达成状态带入${techIds.map((id) => techById[id]?.zh ?? String(id)).join('、')}。`);
  } else {
    const hasManualNonShape = ledger.some(
      (e) =>
        e.id !== null &&
        ARMY_ACTIVE_STATUSES.has(e.status) &&
        !kept.has(e.id) &&
        e.origins.some((o) => o.kind === 'done' || o.kind === 'target') &&
        !e.origins.some((o) => o.kind === 'shape'),
    );
    if (hasManualNonShape) {
      emptyTechState = 'filtered-empty';
      warnings.push('所选战斗科技均不适用于本次参战兵种，将按无战斗科技带入。');
    } else {
      emptyTechState = 'unselected';
      warnings.push('当前未勾选战斗科技，将按无战斗科技带入。可在本页勾选强化或在 PK 中补齐。');
    }
  }
  notes.push(ARMY_COST_BOUNDARY_NOTE);
  if (fastAnalyticHint) notes.push(`共 ${totalQty} 人，进入 PK 将自动使用快速解析计算。`);

  return {
    enabled: true,
    href: buildPendingBHref(civ, age, techIds, merged, dataVersion),
    ctaLabel: '带入单位 PK',
    rows: merged,
    totalQty,
    techIds,
    warnings,
    errors: [],
    notes,
    skipped,
    fastAnalyticHint,
    emptyTechState,
  };
}

export { mixedDataVersion };
