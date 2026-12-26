/**
 * 前线持续拍防御建筑四资源外算引擎（issue 2636）。
 * 仅由生产页与阵容页业务入口调用；production.ts 严禁静态导入本模块。
 */
import { buildingAge } from './availabilityAge';
import { formatProductionNumber } from './formatTime';
import {
  DETINETS_BUILDING_ID_SET,
  DETINETS_TECH_ID,
  FRONTLINE_DEFENSE_BUILDING_ID_SET,
  FRONTLINE_DEFENSE_BUILDING_IDS,
  FRONTLINE_MAX_ROWS,
  defaultFrontlinePeriod,
  hasDetinetsEligibleRow,
  isValidFrontlinePeriod,
  type FrontlineBuildingRow,
  type FrontlineSpendQuote,
} from './frontlineRoute';
import type { ProductionConfig, ProductionContext } from './productionCatalog';
import { PRODUCTION_RES } from './productionCatalog';
import type { GatherRes } from './realCost';
import type { Building, Cost } from './types';
import { unitCost, type UnitCostTech } from './unitCost';

const TOWER_CHAIN_HIGH_TO_LOW = [235, 234, 79] as const;
const EPS = 1e-9;
const ceilCount = (v: number) => (v > 0 ? Math.max(0, Math.ceil(v - EPS)) : 0);
const zeroRes = (): Record<GatherRes, number> => ({ Food: 0, Wood: 0, Gold: 0, Stone: 0 });

export interface FrontlineBuildingLineResult {
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly periodMin: number;
  readonly valid: boolean;
  readonly error?: string;
  readonly unitCost: Cost;
  readonly spendPerMin: Record<GatherRes, number>;
  readonly exactVillagers: Record<GatherRes, number>;
  readonly roundedVillagers: Record<GatherRes, number>;
  readonly standaloneTotal: number;
}

export interface FrontlineBuildingsEvaluation {
  readonly lines: readonly FrontlineBuildingLineResult[];
  readonly detinetsEligible: boolean;
  readonly detinetsApplied: boolean;
  readonly spendTotals: Record<GatherRes, number>;
  /** 生产页口径：各行独立分资源 ceil 之和。 */
  readonly standaloneRoundedByRes: Record<GatherRes, number>;
  readonly standaloneRoundedTotal: number;
  /** 阵容另计口径：多行材料合计后再按资源 ceil。 */
  readonly combinedRoundedByRes: Record<GatherRes, number>;
  readonly combinedExactByRes: Record<GatherRes, number>;
  readonly combinedRoundedTotal: number;
  readonly errors: readonly string[];
}

export function isFrontlineBuildingAvailableAtAge(
  ctx: ProductionContext,
  civ: string,
  age: number,
  buildingId: number,
): boolean {
  if (!FRONTLINE_DEFENSE_BUILDING_ID_SET.has(buildingId)) return false;
  const b = ctx.core.buildingById[buildingId];
  if (!b || !b.civs.includes(civ)) return false;
  if (buildingId === 109) return age >= 3 || (civ === 'Cumans' && age >= 2);
  if (buildingId === 1665) return age >= 2;
  if (buildingId === 236) return age === 4;
  return buildingAge(b, civ, ctx.trees) <= age;
}

/** 返回当前文明与时代可用的前线防御建筑池（箭塔链折叠至当时代最高阶，至多 5 种，黑暗全空）。 */
export function availableFrontlineBuildings(
  ctx: ProductionContext,
  civ: string,
  age: number,
): Building[] {
  if (age < 2) return [];
  const raw = FRONTLINE_DEFENSE_BUILDING_IDS.filter((bid) => isFrontlineBuildingAvailableAtAge(ctx, civ, age, bid));
  const bestTower = TOWER_CHAIN_HIGH_TO_LOW.find((bid) => raw.includes(bid));
  const folded = raw.filter((bid) => !(TOWER_CHAIN_HIGH_TO_LOW as readonly number[]).includes(bid) || bid === bestTower);
  return folded.map((bid) => ctx.core.buildingById[bid]).filter((b): b is Building => Boolean(b));
}

export function isDetinetsEligible(
  civ: string,
  age: number,
  rows: readonly FrontlineBuildingRow[] | undefined,
): boolean {
  return civ === 'Slavs' && age >= 3 && hasDetinetsEligibleRow(rows);
}

/** 计算单座防御建筑在当前文明/时代（及可选罗斯堡垒 455）下的折后四资源造价（保留精确 .5 小数）。 */
export function frontlineBuildingUnitCost(
  ctx: ProductionContext,
  buildingId: number,
  civ: string,
  age: number,
  detinets: boolean,
): Cost {
  const b = ctx.core.buildingById[buildingId];
  if (!b) return {};
  const techs: UnitCostTech[] = [];
  if (detinets && civ === 'Slavs' && age >= 3 && DETINETS_BUILDING_ID_SET.has(buildingId)) {
    const t455 = ctx.core.techById[DETINETS_TECH_ID];
    if (t455) techs.push({ id: t455.id, en: t455.en, zh: t455.zh });
  }
  return unitCost({ id: b.id, cost: b.cost }, civ, age, techs).cost;
}

export function evaluateFrontlineBuildings(
  ctx: ProductionContext,
  config: Pick<ProductionConfig, 'civ' | 'age' | 'frontline' | 'frontlineDetinets'>,
  gatherRatesPerMin: Readonly<Record<GatherRes, number>>,
): FrontlineBuildingsEvaluation {
  const rows = config.frontline ?? [];
  const detinetsEligible = isDetinetsEligible(config.civ, config.age, rows);
  const detinetsApplied = detinetsEligible && config.frontlineDetinets === true;
  const spendTotals = zeroRes();
  const standaloneRoundedByRes = zeroRes();
  const errors: string[] = [];

  if (rows.length > FRONTLINE_MAX_ROWS) {
    errors.push(`前线拍建筑最多添加 ${FRONTLINE_MAX_ROWS} 行。`);
  }

  const lines: FrontlineBuildingLineResult[] = rows.map((row) => {
    const b = ctx.core.buildingById[row.buildingId];
    const buildingZh = b?.zh ?? `建筑 ${row.buildingId}`;
    const spendPerMin = zeroRes();
    const exactVillagers = zeroRes();
    const roundedVillagers = zeroRes();
    const available = isFrontlineBuildingAvailableAtAge(ctx, config.civ, config.age, row.buildingId);
    if (!available) {
      const error = '该建筑当前不可建造，请改选或删除。';
      errors.push(`${buildingZh}：${error}`);
      return { buildingId: row.buildingId, buildingZh, periodMin: row.periodMin, valid: false, error, unitCost: {}, spendPerMin, exactVillagers, roundedVillagers, standaloneTotal: 0 };
    }
    if (!isValidFrontlinePeriod(row.periodMin)) {
      const error = '每座用时请填 0.25–15 分钟。';
      errors.push(`${buildingZh}：${error}`);
      return { buildingId: row.buildingId, buildingZh, periodMin: row.periodMin, valid: false, error, unitCost: {}, spendPerMin, exactVillagers, roundedVillagers, standaloneTotal: 0 };
    }
    const cost = frontlineBuildingUnitCost(ctx, row.buildingId, config.civ, config.age, detinetsApplied);
    let standaloneTotal = 0;
    for (const r of PRODUCTION_RES) {
      const c = cost[r] ?? 0;
      const sp = c > 0 ? c / row.periodMin : 0;
      spendPerMin[r] = sp;
      spendTotals[r] += sp;
      const inc = gatherRatesPerMin[r] ?? 0;
      const exact = sp > 0 && inc > 0 && Number.isFinite(inc) ? sp / inc : 0;
      const rounded = ceilCount(exact);
      exactVillagers[r] = exact;
      roundedVillagers[r] = rounded;
      standaloneRoundedByRes[r] += rounded;
      standaloneTotal += rounded;
    }
    return { buildingId: row.buildingId, buildingZh, periodMin: row.periodMin, valid: true, unitCost: cost, spendPerMin, exactVillagers, roundedVillagers, standaloneTotal };
  });

  const combinedExactByRes = zeroRes();
  const combinedRoundedByRes = zeroRes();
  let standaloneRoundedTotal = 0;
  let combinedRoundedTotal = 0;
  for (const r of PRODUCTION_RES) {
    standaloneRoundedTotal += standaloneRoundedByRes[r];
    const inc = gatherRatesPerMin[r] ?? 0;
    const exact = spendTotals[r] > 0 && inc > 0 && Number.isFinite(inc) ? spendTotals[r] / inc : 0;
    const rounded = ceilCount(exact);
    combinedExactByRes[r] = exact;
    combinedRoundedByRes[r] = rounded;
    combinedRoundedTotal += rounded;
  }

  return {
    lines,
    detinetsEligible,
    detinetsApplied,
    spendTotals,
    standaloneRoundedByRes,
    standaloneRoundedTotal,
    combinedExactByRes,
    combinedRoundedByRes,
    combinedRoundedTotal,
    errors,
  };
}

/** 供生产业务侧 4 处求值点调用的纯报价函数（不依赖采集速率，仅核算四资源每分钟支出）。 */
export function quoteFrontlineSpend(
  ctx: ProductionContext,
  config: Pick<ProductionConfig, 'civ' | 'age' | 'frontline' | 'frontlineDetinets'>,
): FrontlineSpendQuote | undefined {
  const rows = config.frontline;
  if (!rows || rows.length === 0) return undefined;
  const evalRes = evaluateFrontlineBuildings(ctx, config, zeroRes());
  if (evalRes.errors.length > 0) {
    return { spendTotals: zeroRes(), valid: false, errors: evalRes.errors };
  }
  return { spendTotals: evalRes.spendTotals, valid: true };
}

/** 从阵容路线推导帝王前线防御建筑预设（兼容 route.buildings 与可选 route.duelBuildings[].bid，去重上限 3 行）。 */
export function deriveFormationFrontlinePresets(
  ctx: ProductionContext,
  civ: string,
  age: number,
  route: { readonly buildings?: readonly number[]; readonly duelBuildings?: readonly { readonly bid: number }[] } | null | undefined,
): readonly FrontlineBuildingRow[] {
  if (!route) return [];
  const rawIds: number[] = [
    ...(route.buildings ?? []),
    ...(route.duelBuildings?.map((d) => d.bid) ?? []),
  ];
  const out: FrontlineBuildingRow[] = [];
  const seen = new Set<number>();
  for (const bid of rawIds) {
    if (seen.has(bid)) continue;
    seen.add(bid);
    if (!isFrontlineBuildingAvailableAtAge(ctx, civ, age, bid)) continue;
    out.push({ buildingId: bid, periodMin: defaultFrontlinePeriod(bid) });
    if (out.length >= FRONTLINE_MAX_ROWS) break;
  }
  return out;
}

export function formatFrontlineCostSummary(cost: Cost): string {
  const parts: string[] = [];
  const labels: readonly (readonly [GatherRes, string])[] = [['Food', '食'], ['Wood', '木'], ['Gold', '金'], ['Stone', '石']];
  for (const [k, label] of labels) {
    const v = cost[k] ?? 0;
    if (v > 0) parts.push(`${formatProductionNumber(v)}${label}`);
  }
  return parts.length ? parts.join(' ') : '免费';
}
