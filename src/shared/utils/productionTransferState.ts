import type { ProductionContextChange, ProductionPendingLine, ProductionRestoredLine, ProductionTransferNotice } from '../../domain/productionTransfer';

const record = (value: unknown): value is Record<string, unknown> => value != null && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const contextChange = (c: unknown): c is ProductionContextChange =>
  record(c) &&
  ['civ', 'age', 'both'].includes(String(c.kind)) &&
  typeof c.fromCiv === 'string' &&
  typeof c.toCiv === 'string' &&
  finite(c.fromAge) &&
  finite(c.toAge);
const line = (v: unknown) => record(v) && finite(v.unitId) && typeof v.name === 'string';
const restoredLine = (v: unknown): v is ProductionRestoredLine =>
  record(v) &&
  line(v) &&
  (v.qty === undefined || typeof v.qty === 'string') &&
  (v.buildingId === undefined || finite(v.buildingId)) &&
  (v.buildingName === undefined || typeof v.buildingName === 'string') &&
  (v.count === undefined || typeof v.count === 'string') &&
  (v.paused === undefined || typeof v.paused === 'boolean') &&
  (v.originalBuildingUnavailable === undefined || typeof v.originalBuildingUnavailable === 'boolean');
const pendingLine = (v: unknown): v is ProductionPendingLine =>
  record(v) && line(v) && (v.kind === 'qty' || v.kind === 'default-building') && (v.buildingName === undefined || typeof v.buildingName === 'string');

export function productionTransferState(notice: ProductionTransferNotice | null) {
  return notice ? { productionTransfer: notice } : null;
}

export function readProductionTransfer(state: unknown): ProductionTransferNotice | null {
  if (!record(state) || !record(state.productionTransfer)) return null;
  const value = state.productionTransfer;
  if (
    value.source === 'duel' &&
    (value.side === 'a' || value.side === 'b') &&
    typeof value.civ === 'string' &&
    typeof value.age === 'number' &&
    typeof value.unit === 'string' &&
    typeof value.qty === 'string'
  ) {
    return { source: value.source, side: value.side, civ: value.civ, age: value.age, unit: value.unit, qty: value.qty };
  }
  if (
    value.source === 'mixed-duel' &&
    (value.side === 'a' || value.side === 'b') &&
    typeof value.civ === 'string' &&
    typeof value.age === 'number' &&
    typeof value.count === 'number' &&
    typeof value.search === 'string' &&
    strings(value.pricing) &&
    strings(value.unlocks) &&
    strings(value.omitted)
  ) {
    const { source, side, civ, age, count, search, pricing, unlocks, omitted } = value;
    return { source, side, civ, age, count, search, pricing, unlocks, omitted };
  }
  if ((value.source === 'total' || value.source === 'production') && typeof value.count === 'number' && Array.isArray(value.skipped)) {
    const skipped: Extract<ProductionTransferNotice, { source: 'total' | 'production' }>['skipped'] = [];
    for (const row of value.skipped) {
      if (!record(row) || typeof row.name !== 'string' || (row.reason !== 'current' && row.reason !== 'pending' && row.reason !== 'target')) return null;
      skipped.push({ name: row.name, reason: row.reason });
    }
    if (Object.keys(value).every((key) => key === 'source' || key === 'count' || key === 'skipped'))
      return { source: value.source, count: value.count, skipped };
    if (value.transferKind !== 'initial' && value.transferKind !== 'restored' && value.transferKind !== 'mixed') return null;
    if (
      typeof value.civ !== 'string' ||
      typeof value.age !== 'number' ||
      !strings(value.techNames) ||
      !Array.isArray(value.restoredLines) ||
      !Array.isArray(value.pendingLines)
    )
      return null;
    if (
      (value.walk !== undefined && !finite(value.walk)) ||
      (value.farm !== undefined && !finite(value.farm)) ||
      (value.contextChange !== undefined && !contextChange(value.contextChange)) ||
      !value.restoredLines.every(restoredLine) ||
      !value.pendingLines.every(pendingLine)
    )
      return null;
    return {
      source: value.source,
      count: value.count,
      skipped,
      transferKind: value.transferKind,
      civ: value.civ,
      age: value.age,
      techNames: value.techNames,
      ...(value.contextChange ? { contextChange: value.contextChange } : {}),
      restoredLines: value.restoredLines,
      pendingLines: value.pendingLines,
      ...(typeof value.walk === 'number' ? { walk: value.walk } : {}),
      ...(typeof value.farm === 'number' ? { farm: value.farm } : {}),
    };
  }
  if (value.source === 'train-compare' && typeof value.unitName === 'string' && typeof value.n === 'number' && strings(value.civNames))
    return { source: 'train-compare', unitName: value.unitName, n: value.n, civNames: value.civNames };
  if (
    value.source === 'army-cost' &&
    typeof value.civ === 'string' &&
    typeof value.age === 'number' &&
    typeof value.rowCount === 'number' &&
    typeof value.doneCount === 'number' &&
    typeof value.targetCount === 'number'
  )
    return { source: 'army-cost', civ: value.civ, age: value.age, rowCount: value.rowCount, doneCount: value.doneCount, targetCount: value.targetCount };
  if (value.source === 'relic-redirect' && typeof value.message === 'string') {
    return { source: 'relic-redirect', message: value.message };
  }
  return null;
}

export function withoutProductionTransfer(state: unknown) {
  if (!record(state)) return state;
  const next = { ...state };
  delete next.productionTransfer;
  return next;
}
