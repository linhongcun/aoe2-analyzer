/** issue 1796 板块 A：无粮兵线、无金转化科技、单位造价折扣的确定性扫描。 */
import { civByEn, civs } from '../data';
import type { Trees, Unit, Tech } from './types';
import type { Core } from '../data/core';
import { DAT } from './datEffects';
import { collapse } from './family';
import { unitCost } from './unitCost';
import { discountedCost } from './costDiscount';
import { calculateProduction, encodeProduction, productionBuildings, type ProductionConfig } from './production';
import { litTreeIds, trainingUnitAge } from './availabilityAge';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import { trainingAtBuilding } from './unitTrainingSites';
import { unitPath } from './simRoute';
import { rankCompetition, type RankedRow } from './dashboardRank';
import { collapseRankingForSummary, type CollapsedRanking } from './dashboardEconomyTypes';

export interface EconomyContext {
  readonly core: Core;
  readonly trees: Trees;
}

const RESOURCE_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;
export type EconomyResourceKey = (typeof RESOURCE_KEYS)[number];

function emptyCost(): Record<EconomyResourceKey, number> {
  return { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
}
function normalizeCost(cost: Partial<Record<string, number>>): Record<EconomyResourceKey, number> {
  const out = emptyCost();
  for (const key of RESOURCE_KEYS) out[key] = Number(cost[key] ?? 0);
  return out;
}
function costTotal(cost: Partial<Record<string, number>>): number {
  return RESOURCE_KEYS.reduce((sum, key) => sum + Number(cost[key] ?? 0), 0);
}

export interface FoodFreeUnitLine {
  readonly unit: Unit;
  readonly elite: Unit | null;
  readonly buildingName: string;
  readonly weaponFormIds: readonly number[];
  readonly civCount: number;
  readonly civEns: readonly string[];
  readonly cost: Record<EconomyResourceKey, number>;
  readonly kind: 'melee' | 'dual';
  readonly representativeCiv: string;
  readonly unitHref: string;
  readonly productionHref: string;
  readonly techTreeHref: string;
}

/** 纯数据扫描：无食物、有木金、非舰船/攻城/贸易/攻城武器护甲的近战或双形态兵。 */
export function computeFoodFreeUnits(ctx: EconomyContext): FoodFreeUnitLine[] {
  const raw = ctx.core.units.filter((unit) => {
    if ((unit.cost.Food ?? 0) !== 0 || (unit.cost.Wood ?? 0) <= 0 || (unit.cost.Gold ?? 0) <= 0) return false;
    if (unit.b === 45 || unit.b === 49 || unit.b === 84) return false;
    if (unit.id === 17 || unit.id === 128) return false;
    if (unit.cls.includes(20)) return false;
    return unit.rng === 0 || (unit.form?.kind === 'weapon' && unit.form.rng === 0);
  });
  return collapse(raw, ctx.core.fam)
    .sort((a, b) => a.u.civs.length - b.u.civs.length || a.u.id - b.u.id)
    .map((entry) => {
      const unit = entry.u;
      const representativeCiv = unit.civs[0]!;
      const age = trainingUnitAge(representativeCiv, unit.id, unit.age);
      const production: ProductionConfig = {
        civ: representativeCiv,
        age,
        walk: 3,
        farm: 1,
        techs: [],
        rows: [{ unit: unit.id, building: unit.b, count: '2' }],
      };
      return {
        unit,
        elite: entry.elite ?? null,
        buildingName: ctx.core.buildingById[unit.b]?.zh ?? unit.bz.replace(/\s+/g, ' '),
        weaponFormIds: [unit.form?.id, entry.elite?.form?.id].filter((id): id is number => typeof id === 'number'),
        civCount: unit.civs.length,
        civEns: unit.civs,
        cost: normalizeCost(unit.cost),
        kind: unit.form?.kind === 'weapon' && unit.form.rng === 0 ? 'dual' : 'melee',
        representativeCiv,
        unitHref: unitPath(unit.id, representativeCiv, age, []),
        productionHref: `/production?${encodeProduction(production)}`,
        techTreeHref: `/tree/${representativeCiv}?focus=unit-${unit.id}`,
      };
    });
}

export interface ConvertedUnitCost {
  readonly unit: Unit;
  readonly building: number;
  readonly age: number;
  readonly beforeCost: Record<EconomyResourceKey, number>;
  readonly afterCost: Record<EconomyResourceKey, number>;
}

export interface GoldFreeConversionEntry {
  readonly tech: Tech;
  readonly civ: string;
  readonly civZh: string;
  readonly researchCost: Record<EconomyResourceKey, number>;
  readonly researchTime: number;
  readonly supportOnly: boolean;
  readonly convertedUnits: readonly ConvertedUnitCost[];
  readonly representative: ConvertedUnitCost;
  readonly representativeBuildingCount: '1' | '2';
  readonly beforeVillagers: number;
  readonly afterVillagers: number;
  readonly beforeCost: Record<EconomyResourceKey, number>;
  readonly afterCost: Record<EconomyResourceKey, number>;
  readonly beforeSeconds: number;
  readonly afterSeconds: number;
  readonly productionHref: string;
  readonly techHref: string;
}

function productionVillagers(result: ReturnType<typeof calculateProduction>): number {
  return result.total;
}

function representativeConverted(units: readonly ConvertedUnitCost[], techAge: number): ConvertedUnitCost {
  const regularCap = Math.min(3, techAge);
  const sorted = [...units].sort((a, b) => {
    const aRegularPeak = a.unit.age <= regularCap ? 1 : 0;
    const bRegularPeak = b.unit.age <= regularCap ? 1 : 0;
    return bRegularPeak - aRegularPeak || b.unit.age - a.unit.age || b.unit.id - a.unit.id;
  });
  return sorted[0]!;
}

/** 扫描 dat 效果中把目标单位黄金置零的科技，并用生产模型复核有效训练价。 */
export function computeGoldFreeConversions(ctx: EconomyContext): GoldFreeConversionEntry[] {
  const entries: GoldFreeConversionEntry[] = [];
  for (const tech of ctx.core.techs) {
    const datTech = DAT.techs[tech.en];
    if (!datTech) continue;
    const effects = datTech.eco.filter((effect) => effect.a === 105 && effect.t && effect.t.length > 0);
    if (!effects.length) continue;
    const targetIds = [...new Set(effects.flatMap((effect) => effect.t ?? []))];
    for (const civ of tech.civs) {
      if (!litTreeIds(ctx.trees, civ, 't').has(tech.id)) continue;
      const converted: ConvertedUnitCost[] = [];
      for (const unitId of targetIds) {
        const unit = ctx.core.unitById[unitId];
        if (!unit || (unit.cost.Gold ?? 0) <= 0) continue;
        const age = Math.max(tech.age, trainingUnitAge(civ, unit.id, unit.age));
        const buildings = productionBuildings(ctx, { civ, age, techs: [tech.id], walk: 3, farm: 1, rows: [] }, unit);
        if (!buildings.length) continue;
        const before = unitCost(unit, civ, age, []);
        const after = unitCost(unit, civ, age, [{ id: tech.id, en: tech.en, zh: tech.zh }]);
        if ((before.cost.Gold ?? 0) > 0 && (after.cost.Gold ?? 0) === 0) {
          converted.push({
            unit,
            building: buildings[0]!,
            age,
            beforeCost: normalizeCost(before.cost),
            afterCost: normalizeCost(after.cost),
          });
        }
      }
      if (!converted.length) continue;
      const representative = representativeConverted(converted, tech.age);
      const count: '1' | '2' = representative.building === 87 ? '2' : '1';
      const beforeCfg: ProductionConfig = {
        civ,
        age: representative.age,
        walk: 3,
        farm: 1,
        techs: [],
        rows: [{ unit: representative.unit.id, building: representative.building, count }],
      };
      const afterCfg: ProductionConfig = { ...beforeCfg, techs: [tech.id] };
      const beforeResult = calculateProduction(ctx, beforeCfg);
      const afterResult = calculateProduction(ctx, afterCfg);
      entries.push({
        tech,
        civ,
        civZh: civByEn(civ)?.zh ?? civ,
        researchCost: normalizeCost(tech.cost),
        researchTime: tech.rt,
        supportOnly: representative.unit.cls.includes(25),
        convertedUnits: converted,
        representative,
        representativeBuildingCount: count,
        beforeVillagers: productionVillagers(beforeResult),
        afterVillagers: productionVillagers(afterResult),
        beforeCost: representative.beforeCost,
        afterCost: representative.afterCost,
        beforeSeconds: beforeResult.lines[0]?.seconds ?? representative.unit.tt,
        afterSeconds: afterResult.lines[0]?.seconds ?? representative.unit.tt,
        productionHref: `/production?${encodeProduction(afterCfg)}`,
        techHref: `/tech/${tech.id}`,
      });
    }
  }
  return entries.sort((a, b) => a.tech.age - b.tech.age || a.tech.id - b.tech.id || a.civ.localeCompare(b.civ));
}

export type DiscountAgeFilter = 2 | 3 | 4 | 'all';
export type DiscountMetric = 'total' | 'single';

export interface UnitDiscountRow {
  readonly civ: string;
  readonly civZh: string;
  readonly age: number;
  readonly bonusKey: string;
  readonly label: string;
  readonly nominalText: string;
  readonly representativeUnit: Unit;
  readonly representativeBuilding: number;
  readonly unitCount: number;
  readonly baseCost: Record<EconomyResourceKey, number>;
  readonly effectiveCost: Record<EconomyResourceKey, number>;
  readonly exactCost: Record<EconomyResourceKey, number>;
  readonly totalPct: number;
  readonly singlePct: number;
  readonly singleResources: readonly EconomyResourceKey[];
  readonly totalPct100: number;
  readonly singlePct100: number;
  readonly appliedPcts: readonly number[];
  readonly techs: readonly number[];
  readonly productionHref: string;
  readonly unitHref: string;
}

export interface UnitDiscountResult {
  readonly rows: readonly UnitDiscountRow[];
  readonly ranked: readonly RankedRow<UnitDiscountRow>[];
  readonly collapsed: CollapsedRanking<UnitDiscountRow>;
  readonly totalGroups: number;
}

function productionTechsForUnit(ctx: EconomyContext, civ: string, age: number, unit: Unit): readonly number[] {
  const direct = productionBuildings(ctx, { civ, age, techs: [], walk: 3, farm: 1, rows: [] }, unit);
  if (direct.length) return [];
  const unlock = trainingAtBuilding(unit, unit.b)?.tech ?? requiredTrainingUnlockTech(unit.id, unit.b) ?? requiredTrainingUnlockTech(unit.id);
  if (unlock === undefined) return [];
  const unlocked = productionBuildings(ctx, { civ, age, techs: [unlock], walk: 3, farm: 1, rows: [] }, unit);
  return unlocked.length ? [unlock] : [];
}

function scanDiscountAge(ctx: EconomyContext, age: 2 | 3 | 4): UnitDiscountRow[] {
  const byGroup = new Map<string, UnitDiscountRow[]>();
  for (const civ of civs) {
    const entries = DAT.costDiscounts?.[civ.en] ?? [];
    if (!entries.length) continue;
    const litUnits = litTreeIds(ctx.trees, civ.en, 'u');
    for (const unit of ctx.core.units) {
      if (!unit.civs.includes(civ.en) || !litUnits.has(unit.id)) continue;
      if (trainingUnitAge(civ.en, unit.id, unit.age) > age) continue;
      const discount = discountedCost(unit, civ.en, age);
      if (!discount.applied.length) continue;
      const techs = productionTechsForUnit(ctx, civ.en, age, unit);
      const buildings = productionBuildings(ctx, { civ: civ.en, age, techs: [...techs], walk: 3, farm: 1, rows: [] }, unit);
      if (!buildings.length) continue;
      const baseTotal = costTotal(discount.base);
      const exactTotal = costTotal(discount.exact);
      if (baseTotal <= 0 || exactTotal >= baseTotal) continue;
      const totalPct = ((baseTotal - exactTotal) / baseTotal) * 100;
      let singlePct = 0;
      let singleResources: EconomyResourceKey[] = [];
      for (const resource of RESOURCE_KEYS) {
        const baseValue = Number(discount.base[resource] ?? 0);
        const exactValue = Number(discount.exact[resource] ?? 0);
        if (baseValue > 0 && exactValue < baseValue) {
          const pct = ((baseValue - exactValue) / baseValue) * 100;
          if (pct > singlePct + 1e-6) {
            singlePct = pct;
            singleResources = [resource];
          } else if (Math.abs(pct - singlePct) <= 1e-6) {
            singleResources.push(resource);
          }
        }
      }
      const key = `${civ.en}|${discount.applied.map((item) => item.idx ?? -1).sort((a, b) => a - b).join('+')}`;
      const row: UnitDiscountRow = {
        civ: civ.en,
        civZh: civ.zh,
        age,
        bonusKey: key,
        label: discount.applied.map((item) => item.label).join(' + '),
        nominalText: discount.applied.map((item) => item.text).join('；'),
        representativeUnit: unit,
        representativeBuilding: buildings[0] ?? unit.b,
        unitCount: 1,
        baseCost: normalizeCost(discount.base),
        effectiveCost: normalizeCost(discount.cost),
        exactCost: normalizeCost(discount.exact),
        totalPct,
        singlePct,
        singleResources,
        totalPct100: Math.round(totalPct * 100),
        singlePct100: Math.round(singlePct * 100),
        appliedPcts: discount.applied.map((item) => item.pct),
        techs,
        productionHref: '',
        unitHref: unitPath(unit.id, civ.en, age, [...techs]),
      };
      const list = byGroup.get(key) ?? [];
      list.push(row);
      byGroup.set(key, list);
    }
  }
  const merged: UnitDiscountRow[] = [];
  for (const rows of byGroup.values()) {
    rows.sort((a, b) => b.totalPct - a.totalPct || b.singlePct - a.singlePct || a.representativeUnit.id - b.representativeUnit.id);
    const best = { ...rows[0]!, unitCount: rows.length };
    const cfg: ProductionConfig = {
      civ: best.civ,
      age,
      walk: 3,
      farm: 1,
      techs: [...best.techs],
      rows: [{ unit: best.representativeUnit.id, building: best.representativeBuilding, count: '1' }],
    };
    best.productionHref = `/production?${encodeProduction(cfg)}`;
    merged.push(best);
  }
  return merged;
}

/** 扫描单位造价折扣；all 口径取各加成本组跨时代峰值（同峰值取最早时代）。 */
export function computeUnitCostDiscounts(
  ctx: EconomyContext,
  ageFilter: DiscountAgeFilter,
  metric: DiscountMetric,
): UnitDiscountResult {
  let rows: UnitDiscountRow[];
  if (ageFilter === 'all') {
    const peak = new Map<string, UnitDiscountRow>();
    for (const age of [2, 3, 4] as const) {
      for (const row of scanDiscountAge(ctx, age)) {
        const previous = peak.get(row.bonusKey);
        if (!previous || row.totalPct > previous.totalPct + 1e-6 || (Math.abs(row.totalPct - previous.totalPct) <= 1e-6 && row.age < previous.age)) {
          peak.set(row.bonusKey, row);
        }
      }
    }
    rows = [...peak.values()];
  } else {
    rows = scanDiscountAge(ctx, ageFilter);
  }
  const valueOf = (row: UnitDiscountRow) => (metric === 'total' ? row.totalPct100 : row.singlePct100);
  const ranked = rankCompetition(rows, valueOf, (a, b) =>
    valueOf(b) - valueOf(a) ||
    (metric === 'total' ? b.singlePct100 - a.singlePct100 : b.totalPct100 - a.totalPct100) ||
    a.civ.localeCompare(b.civ) ||
    a.bonusKey.localeCompare(b.bonusKey),
  );
  return { rows, ranked, collapsed: collapseRankingForSummary(ranked, { limit: 6, maxInlineTie: 6 }), totalGroups: rows.length };
}
