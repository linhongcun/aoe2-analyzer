import { civByEn } from '../data';
import type { TechSpec } from './duelState';
import { applicableTrainingTechs, selectTrainingIds } from './duelTrainingCost';
import {
  DEFAULT_PRODUCTION, DEFAULT_PRODUCTION_COUNT, effectiveProductionTechs, freeProductionTechs,
  productionBuildings, productionTechs, type ProductionConfig, type ProductionContext,
} from './productionCatalog';
import { clampSaxonControlled } from './frontlineRoute';
import { makeSimContext, simTechs } from './simulator';
import { emptyTrainTotal, evaluateTrainTotal, type TrainTotalConfig } from './trainTotal';
import type { Unit } from './types';

export interface TransferSkippedRow { name: string; reason: 'current' | 'pending' | 'target' | 'hero'; }
export interface ProductionContextChange { kind: 'civ' | 'age' | 'both'; fromCiv: string; toCiv: string; fromAge: number; toAge: number; }
export interface ProductionRestoredLine {
  unitId: number; name: string; qty?: string; buildingId?: number; buildingName?: string;
  count?: string; paused?: boolean; originalBuildingUnavailable?: boolean;
}
export interface ProductionPendingLine { unitId: number; name: string; kind: 'qty' | 'default-building'; buildingName?: string; }
export type ProductionTransferNotice =
  | { source: 'duel'; side: 'a' | 'b'; civ: string; age: number; unit: string; qty: string }
  | { source: 'mixed-duel'; side: 'a' | 'b'; civ: string; age: number; count: number; search: string; pricing: string[]; unlocks: string[]; omitted: string[] }
  | {
      source: 'total' | 'production'; count: number; skipped: TransferSkippedRow[]; transferKind?: 'initial' | 'restored' | 'mixed';
      civ?: string; age?: number; techNames?: string[]; contextChange?: ProductionContextChange;
      restoredLines?: ProductionRestoredLine[]; pendingLines?: ProductionPendingLine[]; walk?: number; farm?: number;
    }
  | { source: 'train-compare'; unitName: string; n: number; civNames: string[] }
  | { source: 'army-cost'; civ: string; age: number; rowCount: number; doneCount: number; targetCount: number }
  | { source: 'relic-redirect'; message: string };
export interface ProductionTransfer<T> { config: T; notice: ProductionTransferNotice | null; }

const shell = (civ: string, age: number, techs: number[] = []): ProductionConfig => ({ ...DEFAULT_PRODUCTION, civ, age, techs, rows: [] });
const totalTechs = (ctx: ProductionContext, config: TrainTotalConfig): number[] =>
  evaluateTrainTotal(ctx, config).techs.filter((c) => c.selected && c.selectable && !c.free && !c.invalidReason).map((c) => c.id);
const notice = (source: 'total' | 'production', count: number, skipped: TransferSkippedRow[]): ProductionTransferNotice | null =>
  count || skipped.length ? { source, count, skipped } : null;

export function duelToTrainTotal(
  ctx: ProductionContext,
  source: { side: 'a' | 'b'; unit: Unit; civ: string; age: number; count: number; techs: TechSpec; selected?: ReadonlySet<number> },
): ProductionTransfer<TrainTotalConfig> {
  const { unit, civ, age } = source;
  const sim = makeSimContext(ctx.core.techs, ctx.trees);
  const selected = source.selected ?? selectTrainingIds(
    source.techs, simTechs(sim, unit, civ), age, applicableTrainingTechs(sim, unit, civ, age),
    civ, unit.id, unit.chargeType ?? 0, unit.combatAbility ?? 0, unit.cls,
  );
  const explicit = Array.isArray(source.techs) ? source.techs : [];
  const config = { ...emptyTrainTotal(civ, age), rows: [{ unit: unit.id, qty: String(source.count) }], techs: [...new Set([...selected, ...explicit])] };
  config.techs = evaluateTrainTotal(ctx, config)
    .techs.filter((c) => c.selectable && !c.free && !c.invalidReason && (selected.has(c.id) || (c.panel === 'unlock' && explicit.includes(c.id))))
    .map((c) => c.id);
  return { config, notice: { source: 'duel', side: source.side, civ, age, unit: unit.zh, qty: String(source.count) } };
}

export function trainTotalToProduction(ctx: ProductionContext, source: TrainTotalConfig): ProductionTransfer<ProductionConfig> {
  const config = shell(civByEn(source.civ) ? source.civ : DEFAULT_PRODUCTION.civ, source.age ?? DEFAULT_PRODUCTION.age);
  const stc = clampSaxonControlled(source.saxonTcCastles);
  if (config.civ === 'Saxons' && stc > 0) config.saxonTcCastles = stc;
  const evaluated = evaluateTrainTotal(ctx, source);
  const available = new Set(productionTechs(ctx, config).map((t) => t.id));
  const free = freeProductionTechs(ctx, config);
  config.techs = evaluated.techs.filter((c) => c.selected && !c.invalidReason && (c.selectable || c.free)).map((c) => c.id).filter((id) => available.has(id) && !free.has(id));
  const skipped: TransferSkippedRow[] = [];
  for (const [index, line] of evaluated.lines.entries()) {
    const heroLim = line.unit && typeof line.unit.trainLimit === 'number' && Number.isFinite(line.unit.trainLimit) && line.unit.trainLimit > 0 ? Math.trunc(line.unit.trainLimit) : null;
    if (line.status === 'pending') skipped.push({ name: '', reason: 'pending' });
    else if (heroLim !== null) skipped.push({ name: line.unit!.zh, reason: 'hero' });
    else if (evaluated.blocked.length || line.status === 'unavail' || !line.unit) skipped.push({ name: line.unit?.zh ?? `单位 ${source.rows[index]!.unit}`, reason: 'current' });
    else {
      const building = productionBuildings(ctx, config, line.unit)[0];
      if (building == null) skipped.push({ name: line.unit.zh, reason: 'target' });
      else if (!config.rows.some((r) => r.unit === line.unit!.id)) config.rows.push({ unit: line.unit.id, building, count: DEFAULT_PRODUCTION_COUNT });
    }
  }
  const carried = config.rows.length;
  const allHeroSkipped = !carried && skipped.length > 0 && skipped.every((s) => s.reason === 'hero');
  if (!carried && !allHeroSkipped) config.rows = DEFAULT_PRODUCTION.rows.map((r) => ({ ...r }));
  return { config, notice: notice('total', carried, skipped) };
}

export function isDefaultProduction(config: ProductionConfig): boolean {
  const d = DEFAULT_PRODUCTION;
  const techs = (ids: number[]) => [...new Set(ids)].sort((a, b) => a - b).join(',');
  return (
    config.civ === d.civ && config.age === d.age && config.walk === d.walk && config.farm === d.farm &&
    techs(config.techs) === techs(d.techs) && !config.supply?.enabled &&
    !(config.frontline?.length) && !config.frontlineDetinets && clampSaxonControlled(config.saxonTcCastles) === 0 &&
    config.rows.length === d.rows.length &&
    config.rows.every((r, i) => r.unit === d.rows[i]!.unit && r.building === d.rows[i]!.building && r.count === d.rows[i]!.count)
  );
}

export function productionToTrainTotal(ctx: ProductionContext, source: ProductionConfig): ProductionTransfer<TrainTotalConfig> {
  const config = emptyTrainTotal(source.civ, source.age);
  if (isDefaultProduction(source)) return { config, notice: null };
  const stc = clampSaxonControlled(source.saxonTcCastles);
  if (source.civ === 'Saxons' && stc > 0) config.saxonTcCastles = stc;
  config.techs = totalTechs(ctx, { ...config, techs: [...effectiveProductionTechs(ctx, source)] });
  const target = shell(config.civ, source.age, config.techs);
  const skipped: TransferSkippedRow[] = [];
  for (const row of source.rows) {
    const unit = ctx.core.unitById[row.unit];
    if (!unit || !productionBuildings(ctx, source, unit).length) skipped.push({ name: unit?.zh ?? `单位 ${row.unit}`, reason: 'current' });
    else if (!productionBuildings(ctx, target, unit).length) skipped.push({ name: unit.zh, reason: 'target' });
    else if (!config.rows.some((item) => item.unit === unit.id)) config.rows.push({ unit: unit.id, qty: '' });
  }
  return { config, notice: notice('production', config.rows.length, skipped) };
}
