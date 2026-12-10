import { civByEn } from '../data';
import { CORE } from '../data/core';
import { emptyArmyCost, type ArmyCostConfig } from './armyCostConfig';
import { freeProductionTechs, productionBuildings, productionTechs, type ProductionConfig, type ProductionContext } from './production';
import { normalizeProductionSupplyForContext } from './productionSupplyCodec';
import { SUPPLY_FEITORIA_MAX, SUPPLY_LIVESTOCK_MAX, SUPPLY_TUNTIAN_MAX, type ProductionCivSupplyConfig } from './productionSupplyTypes';
import { emptyTrainTotal, evaluateTrainTotal, type TrainTotalConfig } from './trainTotal';

export type ProductionContextKey = `${string}:${number}`;

export interface TrainTotalRestoreLine {
  unitId: number;
  name: string;
  restoredQty?: string;
  pending: boolean;
}
export interface TrainTotalRestoreFacts {
  lines: TrainTotalRestoreLine[];
  restoredCount: number;
  pendingCount: number;
}
export interface ProductionRestoreLine {
  unitId: number;
  name: string;
  restoredCount?: string;
  buildingId?: number;
  buildingName?: string;
  count?: string;
  paused?: boolean;
  pending: boolean;
  originalBuildingUnavailable?: boolean;
}
export interface ProductionRestoreFacts {
  lines: ProductionRestoreLine[];
  restoredCount: number;
  pendingCount: number;
  walk?: number;
  farm?: number;
}

const integerText = (raw: string, min: number, max: number): string => {
  if (!/^\d+$/.test(raw)) return '';
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= min && value <= max ? raw : '';
};

export function draftKeyFor(civ: string, age: number | null): ProductionContextKey | null {
  return civByEn(civ) !== undefined && age !== null && Number.isInteger(age) && age >= 1 && age <= 4 ? `${civ}:${age}` : null;
}

export function sanitizeProductionForDraft(config: ProductionConfig): ProductionConfig {
  const next: ProductionConfig = {
    ...config,
    techs: [...config.techs],
    rows: config.rows.map((row) => ({ ...row, count: integerText(row.count, 0, 100) })),
  };
  if (config.supply) {
    const cs = config.supply.civSpecific;
    let nextCs: ProductionCivSupplyConfig | undefined;
    if (cs) {
      nextCs = { ...cs };
      if (cs.feitoria !== undefined) nextCs.feitoria = integerText(cs.feitoria, 0, SUPPLY_FEITORIA_MAX) || '0';
      if (cs.millSheep !== undefined) nextCs.millSheep = integerText(cs.millSheep, 0, SUPPLY_LIVESTOCK_MAX) || '0';
      if (cs.millCows !== undefined) nextCs.millCows = integerText(cs.millCows, 0, SUPPLY_LIVESTOCK_MAX) || '0';
      if (cs.tuntianSoldiers !== undefined) nextCs.tuntianSoldiers = integerText(cs.tuntianSoldiers, 0, SUPPLY_TUNTIAN_MAX) || '0';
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

export function sanitizeTrainTotalForDraft(config: TrainTotalConfig): TrainTotalConfig {
  return {
    ...config,
    techs: [...config.techs],
    rows: config.rows.map((row) => ({ ...row, qty: integerText(row.qty, 1, 1000) })),
  };
}

export function sanitizeArmyCostForDraft(config: ArmyCostConfig): ArmyCostConfig {
  return {
    ...config,
    rows: config.rows.map((row) => ({ ...row, qty: integerText(row.qty, 1, 1000) })),
    done: [...new Set(config.done)],
    targets: [...new Set(config.targets)],
  };
}

function validResearchKey(key: string): boolean {
  const match = /^t:([1-9]\d*)$/.exec(key);
  return !!match && CORE.techById[Number(match[1])] !== undefined;
}

/** Draft-layer semantic validity only; it deliberately does not change URL codec acceptance. */
export function isValidArmyCostForDraft(config: ArmyCostConfig): boolean {
  return (
    civByEn(config.civ) !== undefined &&
    /^[1-4]$/.test(config.age) &&
    config.rows.every((row) => Number.isSafeInteger(row.unit) && CORE.unitById[row.unit] !== undefined) &&
    [...config.done, ...config.targets].every(validResearchKey)
  );
}

export function isEmptyArmyCost(config: ArmyCostConfig): boolean {
  return config.rows.length === 0 && config.done.length === 0 && config.targets.length === 0;
}

export function isDefaultTrainTotal(config: TrainTotalConfig): boolean {
  const defaults = emptyTrainTotal();
  return (
    config.civ === defaults.civ &&
    config.age === defaults.age &&
    config.ageRaw === null &&
    config.techs.length === 0 &&
    config.rows.length === 0
  );
}

export function isDefaultArmyCost(config: ArmyCostConfig): boolean {
  const defaults = emptyArmyCost();
  return isEmptyArmyCost(config) && config.civ === defaults.civ && config.age === defaults.age;
}

export function applyTrainTotalDraft(base: TrainTotalConfig, draft: TrainTotalConfig): { config: TrainTotalConfig; facts: TrainTotalRestoreFacts } {
  const rows = base.rows.map((row) => {
    const hit = draft.rows.find((candidate) => candidate.unit === row.unit && integerText(candidate.qty, 1, 1000) !== '');
    return { ...row, qty: hit?.qty ?? '' };
  });
  const lines = rows.map((row) => ({
    unitId: row.unit,
    name: CORE.unitById[row.unit]?.zh ?? `单位 ${row.unit}`,
    restoredQty: row.qty || undefined,
    pending: row.qty === '',
  }));
  return {
    config: { ...base, rows },
    facts: {
      lines,
      restoredCount: lines.filter((line) => line.restoredQty).length,
      pendingCount: lines.filter((line) => line.pending).length,
    },
  };
}

export function applyProductionDraft(
  ctx: ProductionContext,
  base: ProductionConfig,
  draft: ProductionConfig,
): { config: ProductionConfig; facts: ProductionRestoreFacts } {
  const rows = base.rows.map((row) => {
    const hit = draft.rows.find((candidate) => candidate.unit === row.unit && integerText(candidate.count, 0, 100) !== '');
    const unit = CORE.unitById[row.unit];
    if (!hit) {
      return {
        row: { ...row },
        fact: {
          unitId: row.unit,
          name: unit?.zh ?? `单位 ${row.unit}`,
          pending: true,
          buildingId: row.building,
          buildingName: CORE.buildingById[row.building]?.zh,
          count: row.count,
          paused: row.count === '0',
        } satisfies ProductionRestoreLine,
      };
    }
    const legal = unit ? productionBuildings(ctx, base, unit) : [];
    const building = legal.includes(hit.building) ? hit.building : (legal[0] ?? row.building);
    return {
      row: { ...row, building, count: hit.count },
      fact: {
        unitId: row.unit,
        name: unit?.zh ?? `单位 ${row.unit}`,
        restoredCount: hit.count,
        buildingId: building,
        buildingName: CORE.buildingById[building]?.zh,
        count: hit.count,
        paused: hit.count === '0',
        pending: false,
        originalBuildingUnavailable: hit.building !== building,
      } satisfies ProductionRestoreLine,
    };
  });
  const facts: ProductionRestoreFacts = {
    lines: rows.map((item) => item.fact),
    restoredCount: rows.filter((item) => item.fact.restoredCount !== undefined).length,
    pendingCount: rows.filter((item) => item.fact.pending).length,
    walk: draft.walk,
    farm: draft.farm,
  };
  const available = new Set(productionTechs(ctx, base).map((tech) => tech.id));
  const free = freeProductionTechs(ctx, base);
  const trainTotalPanelTechIds = new Set(evaluateTrainTotal(ctx, emptyTrainTotal(base.civ, base.age)).techs.map((choice) => choice.id));
  // Preserve legal non-free production-only techs (eco gather, train speed, civ supply) outside TrainTotal panels (Issue 2051).
  const preservedDraftTechs = draft.techs.filter((id) => available.has(id) && !free.has(id) && !trainTotalPanelTechIds.has(id));
  const mergedTechs = [...new Set([...base.techs, ...preservedDraftTechs])].sort((a, b) => a - b);
  const merged: ProductionConfig = { ...base, techs: mergedTechs, rows: rows.map((item) => item.row), walk: draft.walk, farm: draft.farm };
  if (draft.supply) merged.supply = normalizeProductionSupplyForContext(ctx, { ...merged, supply: draft.supply }).config.supply;
  return { config: merged, facts };
}
