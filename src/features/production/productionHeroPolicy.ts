import { civByEn, type Core } from '../../data';
import { trainingUnitAge } from '../../domain/availabilityAge';
import { productionBuildings, type ProductionConfig, type ProductionContext } from '../../domain/productionCatalog';
import { AGE_ZH } from '../../domain/ratings';
import { unitTrainCount } from '../../domain/trainBatch';
import { encodeTrainTotal, type TrainTotalLine } from '../../domain/trainTotal';
import { requiredTrainingUnlockTech } from '../../domain/trainingUnlocks';
import type { Trees, Unit } from '../../domain/types';
import { trainingAtBuilding } from '../../domain/unitTrainingSites';

export function getHeroTrainLimit(unit: Pick<Unit, 'trainLimit'> | null | undefined): number | null {
  const lim = unit?.trainLimit;
  return typeof lim === 'number' && Number.isFinite(lim) && lim > 0 ? Math.trunc(lim) : null;
}

export function isUniqueHeroUnit(unit: Pick<Unit, 'trainLimit'> | null | undefined): boolean {
  return getHeroTrainLimit(unit) !== null;
}

export function filterSustainedProductionUnits<T extends Pick<Unit, 'trainLimit'>>(units: readonly T[]): T[] {
  return units.filter((u) => !isUniqueHeroUnit(u));
}

function resolveHeroTrainTarget(core: Core, trees: Trees, unit: Unit, currentCiv: string, currentAge: number) {
  const limit = getHeroTrainLimit(unit) ?? 1;
  const probe = (civ: string, age: number, techs: number[] = []): ProductionConfig => ({
    civ,
    age,
    techs,
    walk: 0,
    farm: 0,
    rows: [],
  });
  const unlockFor = (civ: string, age: number): number[] => {
    const bid = unit.b;
    const tid = trainingAtBuilding(unit, bid)?.tech ?? requiredTrainingUnlockTech(unit.id, bid);
    if (tid === undefined) return [];
    const tech = core.techById[tid];
    return tech && tech.civs.includes(civ) && tech.age <= age ? [tid] : [];
  };
  if (unit.civs.includes(currentCiv)) {
    const minAge = trainingUnitAge(currentCiv, unit.id, unit.age);
    if (currentAge >= minAge) {
      const techs = unlockFor(currentCiv, currentAge);
      if (productionBuildings({ core, trees }, probe(currentCiv, currentAge, techs), unit).length > 0) {
        const href = `/production?${encodeTrainTotal({
          civ: currentCiv,
          age: currentAge,
          ageRaw: null,
          techs,
          rows: [{ unit: unit.id, qty: String(limit) }],
        })}`;
        return { civ: currentCiv, age: currentAge, techs, label: '查看训练总价', href };
      }
    }
  }
  const fallbackCiv = unit.civs.find((c) => civByEn(c) !== undefined) ?? currentCiv;
  const fallbackAge = Math.max(1, Math.min(4, trainingUnitAge(fallbackCiv, unit.id, unit.age)));
  const techs = unlockFor(fallbackCiv, fallbackAge);
  const civZh = civByEn(fallbackCiv)?.zh ?? fallbackCiv;
  const ageShort = (AGE_ZH[fallbackAge] ?? String(fallbackAge)).replace(/时代$/, '');
  const href = `/production?${encodeTrainTotal({
    civ: fallbackCiv,
    age: fallbackAge,
    ageRaw: null,
    techs,
    rows: [{ unit: unit.id, qty: String(limit) }],
  })}`;
  return { civ: fallbackCiv, age: fallbackAge, techs, label: `按${civZh}·${ageShort}查看训练总价`, href };
}

export interface LegacyHeroRowIssue {
  readonly index: number;
  readonly unit: Unit;
  readonly limit: number;
  readonly rowReason: string;
  readonly linkLabel: string;
  readonly trainTotalHref: string;
  readonly summaryText: string;
}

export function evaluateLegacyHeroRows(ctx: ProductionContext, config: ProductionConfig): Map<number, LegacyHeroRowIssue> {
  const issues = new Map<number, LegacyHeroRowIssue>();
  config.rows.forEach((row, index) => {
    const unit = ctx.core.unitById[row.unit];
    const limit = getHeroTrainLimit(unit);
    if (!unit || limit === null) return;
    const target = resolveHeroTrainTarget(ctx.core, ctx.trees, unit, config.civ, config.age);
    issues.set(index, {
      index,
      unit,
      limit,
      rowReason: `同场限 ${limit} 名，无法持续生产。`,
      linkLabel: target.label,
      trainTotalHref: target.href,
      summaryText: `请更换第 ${index + 1} 行单位或删除该行。`,
    });
  });
  return issues;
}

export function heroQtyOnSwitch(unit: Pick<Unit, 'trainLimit' | 'trainCount'>, currentQty: string): string | undefined {
  const limit = getHeroTrainLimit(unit);
  if (limit !== null) return String(limit);
  const tc = unitTrainCount(unit);
  return tc > 1 && (currentQty === '' || currentQty === '1') ? String(tc) : undefined;
}

export function summarizeTrainTotalHeroState(lines: readonly TrainTotalLine[]): {
  hasHeroError: boolean;
  hasDuplicateHero: boolean;
  alertText: string | null;
  firstErrorIndex: number | null;
} {
  let firstErrorIndex: number | null = null;
  let hasSingleOver = false;
  let hasDuplicateHero = false;
  const counts = new Map<number, number>();
  lines.forEach((line) => {
    const lim = getHeroTrainLimit(line.unit);
    if (line.unit && lim !== null && line.status !== 'unavail') {
      counts.set(line.unit.id, (counts.get(line.unit.id) ?? 0) + 1);
    }
  });
  lines.forEach((line, index) => {
    const lim = getHeroTrainLimit(line.unit);
    if (!line.unit || lim === null || line.status !== 'badqty') return;
    if (firstErrorIndex === null) firstErrorIndex = index;
    if (line.reason.includes('合计')) hasDuplicateHero = true;
    else if (line.reason.includes('同场仅限')) hasSingleOver = true;
  });
  const hasHeroError = firstErrorIndex !== null && (hasSingleOver || hasDuplicateHero);
  const alertText = !hasHeroError
    ? null
    : hasDuplicateHero && !hasSingleOver
      ? '请移除重复的英雄行。'
      : `请修正第 ${firstErrorIndex! + 1} 行数量。`;
  return { hasHeroError, hasDuplicateHero, alertText, firstErrorIndex };
}
