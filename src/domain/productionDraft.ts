import { civByEn } from '../data';
import { CORE } from '../data/core';
import { emptyArmyCost, type ArmyCostConfig } from './armyCostConfig';
import { freeProductionTechs, productionBuildings, productionTechs, type ProductionConfig, type ProductionContext } from './productionCatalog';
import { availableFrontlineBuildings } from './frontlineBuildings';
import { clampSaxonControlled, FRONTLINE_MAX_ROWS, hasDetinetsEligibleRow, isValidFrontlinePeriod } from './frontlineRoute';
import { formatSaxonsDropOffRate, parseSaxonsDropOffRate } from './productionCivSupply';
import { normalizeProductionSupplyForContext } from './productionSupplyCodec';
import { SUPPLY_FEITORIA_MAX, SUPPLY_LIVESTOCK_MAX, SUPPLY_TUNTIAN_MAX, type ProductionCivSupplyConfig } from './productionSupplyTypes';
import { emptyTrainTotal, evaluateTrainTotal, type TrainTotalConfig } from './trainTotal';

export type ProductionContextKey = `${string}:${number}`;

export interface TrainTotalRestoreLine { unitId: number; name: string; restoredQty?: string; pending: boolean; }
export interface TrainTotalRestoreFacts { lines: TrainTotalRestoreLine[]; restoredCount: number; pendingCount: number; }
export interface ProductionRestoreLine {
  unitId: number; name: string; restoredCount?: string; buildingId?: number; buildingName?: string;
  count?: string; paused?: boolean; pending: boolean; originalBuildingUnavailable?: boolean;
}
export interface ProductionRestoreFacts {
  lines: ProductionRestoreLine[]; restoredCount: number; pendingCount: number; walk?: number; farm?: number;
}

const integerText = (raw: string, min: number, max: number): string => {
  if (!/^\d+$/.test(raw)) return '';
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= min && value <= max ? raw : '';
};

export const draftKeyFor = (civ: string, age: number | null): ProductionContextKey | null =>
  civByEn(civ) !== undefined && age !== null && Number.isInteger(age) && age >= 1 && age <= 4 ? `${civ}:${age}` : null;

export function sanitizeProductionForDraft(config: ProductionConfig): ProductionConfig {
  const next: ProductionConfig = { ...config, techs: [...config.techs], rows: config.rows.map((r) => ({ ...r, count: integerText(r.count, 0, 100) })) };
  const stc = clampSaxonControlled(config.saxonTcCastles);
  if (config.civ === 'Saxons' && stc > 0) next.saxonTcCastles = stc;
  else delete next.saxonTcCastles;
  if (config.frontline?.length) {
    const validRows = config.frontline
      .filter((r) => Number.isSafeInteger(r.buildingId) && r.buildingId > 0 && isValidFrontlinePeriod(r.periodMin))
      .slice(0, FRONTLINE_MAX_ROWS)
      .map((r) => ({ buildingId: r.buildingId, periodMin: r.periodMin }));
    if (validRows.length) {
      next.frontline = validRows;
      if (config.frontlineDetinets && config.civ === 'Slavs' && config.age >= 3 && hasDetinetsEligibleRow(validRows)) {
        next.frontlineDetinets = true;
      } else delete next.frontlineDetinets;
    } else {
      delete next.frontline;
      delete next.frontlineDetinets;
    }
  } else {
    delete next.frontline;
    delete next.frontlineDetinets;
  }
  if (config.supply) {
    const cs = config.supply.civSpecific;
    let nextCs: ProductionCivSupplyConfig | undefined;
    if (cs) {
      nextCs = { ...cs };
      const limits = [
        ['feitoria', SUPPLY_FEITORIA_MAX], ['millSheep', SUPPLY_LIVESTOCK_MAX],
        ['millCows', SUPPLY_LIVESTOCK_MAX], ['tuntianSoldiers', SUPPLY_TUNTIAN_MAX],
      ] as const;
      for (const [field, max] of limits) if (cs[field] !== undefined) nextCs[field] = integerText(cs[field]!, 0, max) || '0';
      if (cs.saxonsDropOffRate !== undefined) {
        const parsed = parseSaxonsDropOffRate(cs.saxonsDropOffRate);
        if (parsed !== null && parsed > 0 && config.civ === 'Saxons') nextCs.saxonsDropOffRate = formatSaxonsDropOffRate(parsed);
        else delete nextCs.saxonsDropOffRate;
      }
      if (cs.churchAura) nextCs.churchAura = [...cs.churchAura];
    }
    next.supply = {
      ...config.supply,
      relics: integerText(config.supply.relics, 0, 20) || '0',
      ships: integerText(config.supply.ships, 0, 100) || '0',
      fishTechs: [...config.supply.fishTechs],
      ...(nextCs ? { civSpecific: nextCs } : {}),
    };
  }
  return next;
}

export const sanitizeTrainTotalForDraft = (config: TrainTotalConfig): TrainTotalConfig => ({
  ...config, techs: [...config.techs], rows: config.rows.map((r) => ({ ...r, qty: integerText(r.qty, 1, 1000) })),
});

export const sanitizeArmyCostForDraft = (config: ArmyCostConfig): ArmyCostConfig => ({
  ...config, rows: config.rows.map((r) => ({ ...r, qty: integerText(r.qty, 1, 1000) })),
  done: [...new Set(config.done)], targets: [...new Set(config.targets)],
});

const validResearchKey = (key: string): boolean => {
  const m = /^t:([1-9]\d*)$/.exec(key);
  return !!m && CORE.techById[Number(m[1])] !== undefined;
};

/** Draft-layer semantic validity only; it deliberately does not change URL codec acceptance. */
export const isValidArmyCostForDraft = (config: ArmyCostConfig): boolean =>
  civByEn(config.civ) !== undefined && /^[1-4]$/.test(config.age) &&
  config.rows.every((r) => Number.isSafeInteger(r.unit) && CORE.unitById[r.unit] !== undefined) &&
  [...config.done, ...config.targets].every(validResearchKey);

export const isEmptyArmyCost = (c: ArmyCostConfig): boolean => c.rows.length === 0 && c.done.length === 0 && c.targets.length === 0;

export function isDefaultTrainTotal(config: TrainTotalConfig): boolean {
  const d = emptyTrainTotal();
  return config.civ === d.civ && config.age === d.age && config.ageRaw === null && config.techs.length === 0 && config.rows.length === 0;
}

export function isDefaultArmyCost(config: ArmyCostConfig): boolean {
  const d = emptyArmyCost();
  return isEmptyArmyCost(config) && config.civ === d.civ && config.age === d.age;
}

export function applyTrainTotalDraft(base: TrainTotalConfig, draft: TrainTotalConfig): { config: TrainTotalConfig; facts: TrainTotalRestoreFacts } {
  const rows = base.rows.map((row) => ({ ...row, qty: draft.rows.find((c) => c.unit === row.unit && integerText(c.qty, 1, 1000) !== '')?.qty ?? '' }));
  const lines = rows.map((r) => ({ unitId: r.unit, name: CORE.unitById[r.unit]?.zh ?? `单位 ${r.unit}`, restoredQty: r.qty || undefined, pending: r.qty === '' }));
  return { config: { ...base, rows }, facts: { lines, restoredCount: lines.filter((l) => l.restoredQty).length, pendingCount: lines.filter((l) => l.pending).length } };
}

export function applyProductionDraft(
  ctx: ProductionContext, base: ProductionConfig, draft: ProductionConfig,
): { config: ProductionConfig; facts: ProductionRestoreFacts } {
  const rows = base.rows.map((row) => {
    const hit = draft.rows.find((c) => c.unit === row.unit && integerText(c.count, 0, 100) !== '');
    const unit = CORE.unitById[row.unit], name = unit?.zh ?? `单位 ${row.unit}`;
    if (!hit) {
      return {
        row: { ...row },
        fact: { unitId: row.unit, name, pending: true, buildingId: row.building, buildingName: CORE.buildingById[row.building]?.zh, count: row.count, paused: row.count === '0' } satisfies ProductionRestoreLine,
      };
    }
    const legal = unit ? productionBuildings(ctx, base, unit) : [];
    const building = legal.includes(hit.building) ? hit.building : (legal[0] ?? row.building);
    return {
      row: { ...row, building, count: hit.count },
      fact: { unitId: row.unit, name, restoredCount: hit.count, buildingId: building, buildingName: CORE.buildingById[building]?.zh, count: hit.count, paused: hit.count === '0', pending: false, originalBuildingUnavailable: hit.building !== building } satisfies ProductionRestoreLine,
    };
  });
  const facts: ProductionRestoreFacts = {
    lines: rows.map((i) => i.fact), restoredCount: rows.filter((i) => i.fact.restoredCount !== undefined).length,
    pendingCount: rows.filter((i) => i.fact.pending).length, walk: draft.walk, farm: draft.farm,
  };
  const available = new Set(productionTechs(ctx, base).map((t) => t.id));
  const free = freeProductionTechs(ctx, base);
  const trainTotalPanelTechIds = new Set(evaluateTrainTotal(ctx, emptyTrainTotal(base.civ, base.age)).techs.map((c) => c.id));
  const preservedDraftTechs = draft.techs.filter((id) => available.has(id) && !free.has(id) && !trainTotalPanelTechIds.has(id));
  const mergedTechs = [...new Set([...base.techs, ...preservedDraftTechs])].sort((a, b) => a - b);
  const merged: ProductionConfig = { ...base, techs: mergedTechs, rows: rows.map((i) => i.row), walk: draft.walk, farm: draft.farm };
  // 撒克逊 stc 严格以切换来源 base 为准，显式 0 绝不被旧生产草稿覆盖（issue 2636）
  const baseStc = clampSaxonControlled(base.saxonTcCastles);
  if (base.civ === 'Saxons' && baseStc > 0) merged.saxonTcCastles = baseStc;
  else delete merged.saxonTcCastles;
  // 同文明同年代恢复有序前线建筑与适用罗斯堡垒开关（issue 2636）
  if (base.civ === draft.civ && base.age === draft.age && draft.frontline?.length) {
    const legalIds = new Set(availableFrontlineBuildings(ctx, base.civ, base.age).map((b) => b.id));
    const restored = draft.frontline
      .filter((r) => legalIds.has(r.buildingId) && isValidFrontlinePeriod(r.periodMin))
      .slice(0, FRONTLINE_MAX_ROWS)
      .map((r) => ({ buildingId: r.buildingId, periodMin: r.periodMin }));
    if (restored.length) {
      merged.frontline = restored;
      if (draft.frontlineDetinets && base.civ === 'Slavs' && base.age >= 3 && hasDetinetsEligibleRow(restored)) {
        merged.frontlineDetinets = true;
      } else delete merged.frontlineDetinets;
    } else {
      delete merged.frontline;
      delete merged.frontlineDetinets;
    }
  } else {
    delete merged.frontline;
    delete merged.frontlineDetinets;
  }
  if (draft.supply) merged.supply = normalizeProductionSupplyForContext(ctx, { ...merged, supply: draft.supply }).config.supply;
  return { config: merged, facts };
}
