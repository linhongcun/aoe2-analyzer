import { ARMY_RESEARCH, type ArmyResearchData } from '../data/armyResearch';
import { evaluateArmyCost, researchKey, type ArmyCostResult } from './armyCost';
import { availableUnitAge, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { entityCivLink } from './civRoute';
import { calculateProduction, encodeProduction, productionBuildings, productionTechs, type ProductionConfig, type ProductionContext } from './production';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import type { Cost } from './types';

export interface FormationEntityRef { id: number; kind: 'unit' | 'building' | 'tech'; zh: string; href: string; }
export interface FormationReadinessQueue {
  unit: FormationEntityRef; building: FormationEntityRef; trainCount: number;
  unitId: number; unitZh: string; buildingId: number; buildingZh: string; href: string;
}
export interface FormationReadinessPrereq { id: number; key: string; label: string; free: boolean; href: string; techId: number; age: number; cost: Cost | null; }
export interface FormationReadinessContinuation { priorLabels: readonly string[]; remainingCost: Cost; }
export interface FormationReadinessView {
  status: 'ready' | 'unavailable'; unavailableReason?: string; queues: FormationReadinessQueue[];
  repeatedBuildingIds: number[]; prerequisites: FormationReadinessPrereq[]; trainBatchCost: Cost | null;
  upgradeFromZeroCost: Cost | null; continuation: FormationReadinessContinuation | null; sustainPerMinute: Cost;
  presetUniqueTechs: { techId: number; label: string; href: string }[];
  upgradeContinuationCost?: Cost | null; upgradeContinuationNote?: string; productionHref?: string;
}
export type FormationReadiness = FormationReadinessView;
export interface FormationGuidanceView {
  weakness: string; when: string; keepOrStop: string; nextLabel: '到城堡时代后' | '到帝王时代后' | '换兵前再看'; next: string;
  civNote?: string; playbookLabel?: string; strategyHref: string; reviewHref: string; reviewIssue: number;
}
export type FormationGuidance = FormationGuidanceView;

const unique = (ids: readonly number[]) => [...new Set(ids)];
const stripResearchPrefix = (name: string) => name.replace(/^(?:升级|启用)：/, '');
const nonZeroCost = (cost: Cost): Cost => Object.fromEntries(Object.entries(cost).filter(([, v]) => (v ?? 0) > 0)) as Cost;
const COST_ZH: Record<string, string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
const COST_SHORT_ZH: Record<string, string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const fmt = (v: number) => v.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const payablePlannedIds = (ledger: readonly ArmyCostResult['ledger'][number][]) =>
  new Set(ledger.filter((e) => e.id !== null && e.status === 'planned' && e.cost && Object.values(e.cost).some((v) => (v ?? 0) > 0)).map((e) => e.id!));

export function formationCostText(cost: Cost, style: 'full' | 'short' = 'full'): string {
  const entries = Object.entries(cost).filter(([, v]) => (v ?? 0) > 0);
  if (!entries.length) return '无需另付';
  const names = style === 'full' ? COST_ZH : COST_SHORT_ZH;
  return entries.map(([k, v]) => `${fmt(v ?? 0)} ${names[k] ?? k}`).join(' ');
}

function prerequisiteTarget(civ: string, techId: number, activeUnitIds: readonly number[], ctx: ProductionContext) {
  const tech = ctx.core.techById[techId];
  if (tech?.civs.includes(civ)) return { kind: 'tech' as const, id: techId, zh: tech.zh, href: entityCivLink('tech', techId, civ), age: militaryTechAge(civ, techId, tech.age) };
  const node = ARMY_RESEARCH.nodes[techId];
  const candidates = unique([...(node?.upgrades.map(([, t]) => t).filter((id): id is number => id !== undefined) ?? []), ...(node?.enables ?? [])])
    .filter((uid) => ctx.core.unitById[uid]?.civs.includes(civ));
  const unitId = activeUnitIds.find((uid) => candidates.includes(uid)) ?? candidates[0];
  const unit = unitId !== undefined ? ctx.core.unitById[unitId] : undefined;
  if (unitId !== undefined && unit) {
    return { kind: 'unit' as const, id: unitId, zh: unit.zh, href: entityCivLink('unit', unitId, civ), age: availableUnitAge(civ, unitId, unit.age, treeNodeEarliestAge(ctx.trees, civ, 'u', unitId)) };
  }
  return { kind: 'tech' as const, id: techId, zh: stripResearchPrefix(node?.name ?? `研究 ${techId}`), href: `/civ/${encodeURIComponent(civ)}#techtree`, age: 1 };
}

const hiddenNode = (n: { cost: unknown[]; location: number; name: string | null; time: number }) =>
  n.name === null || (n.location <= 0 && n.time === 0 && n.cost.length === 0);

function ledgerDependencies(id: number, ledgerIds: ReadonlySet<number>, data: ArmyResearchData): Set<number> {
  const result = new Set<number>();
  const visit = (cur: number, seen: Set<number>) => {
    if (seen.has(cur)) return;
    seen.add(cur);
    for (const pre of data.nodes[cur]?.requires ?? []) {
      if (ledgerIds.has(pre)) result.add(pre);
      else if (data.nodes[pre] && hiddenNode(data.nodes[pre]!)) visit(pre, seen);
    }
  };
  visit(id, new Set());
  return result;
}

/** Infer conditional continuation steps from terminal-chain prerequisites, never crediting a terminal against itself. */
export function inferFormationPriorTechIds(
  civ: string, age: number, activeUnitIds: readonly number[],
  ledger: readonly ArmyCostResult['ledger'][number][], ctx: ProductionContext, data: ArmyResearchData = ARMY_RESEARCH,
): number[] {
  const payable = payablePlannedIds(ledger);
  if (!payable.size) return [];
  const ledgerIds = new Set(ledger.map((e) => e.id).filter((id): id is number => id !== null));
  const depsCache = new Map<number, Set<number>>();
  const depsOf = (id: number) => depsCache.get(id) ?? (depsCache.set(id, ledgerDependencies(id, ledgerIds, data)), depsCache.get(id)!);
  const dependedOn = new Set<number>();
  for (const id of payable) for (const dep of depsOf(id)) if (payable.has(dep)) dependedOn.add(dep);
  const earlierPayable = (id: number) => payable.has(id) && prerequisiteTarget(civ, id, activeUnitIds, ctx).age < age;
  const prior = new Set<number>();
  const collectEarlier = (id: number, seen: Set<number>): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    let found = false;
    for (const dep of depsOf(id)) {
      if (earlierPayable(dep)) { prior.add(dep); found = true; }
      else if (collectEarlier(dep, new Set(seen))) found = true;
    }
    return found;
  };
  for (const terminal of [...payable].filter((id) => !dependedOn.has(id))) {
    for (const direct of depsOf(terminal)) {
      const foundEarlier = earlierPayable(direct) ? (prior.add(direct), true) : collectEarlier(direct, new Set());
      if (!foundEarlier && payable.has(direct)) prior.add(direct);
    }
  }
  return [...prior].sort((a, b) => a - b);
}

/** Stable topological ordering for the already fail-closed army-cost ledger. */
export function sortFormationResearchLedger(entries: readonly ArmyCostResult['ledger'][number][], data: ArmyResearchData = ARMY_RESEARCH) {
  const ids = new Set(entries.map((e) => e.id).filter((id): id is number => id !== null));
  const deps = new Map(entries.map((e) => [e.id, e.id === null ? new Set<number>() : ledgerDependencies(e.id, ids, data)]));
  const done = new Set<number | null>(), ordered: ArmyCostResult['ledger'] = [], remaining = [...entries];
  while (remaining.length) {
    const idx = remaining.findIndex((e) => [...(deps.get(e.id) ?? [])].every((dep) => done.has(dep)));
    if (idx < 0) return [...entries];
    const [entry] = remaining.splice(idx, 1);
    ordered.push(entry!);
    done.add(entry!.id);
  }
  return ordered;
}

/** Build the exact production configuration used by formation projections: one batch per unit at its first legal site. */
export function buildFormationProductionConfig(civ: string, age: number, ids: readonly number[], ctx: ProductionContext): ProductionConfig {
  const config: ProductionConfig = { civ, age, walk: 3, farm: 1, techs: [], rows: [] };
  const candidates = new Set<number>();
  for (const uid of ids) {
    const unit = ctx.core.unitById[uid];
    if (!unit) continue;
    for (const t of [requiredTrainingUnlockTech(uid), requiredTrainingUnlockTech(uid, unit.b)]) if (t !== undefined) candidates.add(t);
  }
  for (const tech of candidates) {
    const probe = { ...config, techs: [tech] };
    if (productionTechs(ctx, probe).some((i) => i.id === tech)) config.techs.push(tech);
  }
  for (const uid of ids) {
    const unit = ctx.core.unitById[uid];
    const site = unit ? productionBuildings(ctx, config, unit)[0] : undefined;
    if (site !== undefined) config.rows.push({ unit: uid, building: site, count: '1' });
  }
  return config;
}

export const encodeFormationProduction = (config: ProductionConfig): string => `/production?${encodeProduction(config)}`;

function continuationNote(labels: readonly string[], cost: Cost | null | undefined): string | undefined {
  if (!labels.length || cost == null) return undefined;
  const done = labels.map(stripResearchPrefix).join('、'), text = formationCostText(cost, 'full');
  return text === '无需另付' ? `若已完成${done}升级，无需另付升级费用。` : `若已完成${done}升级，还需 ${text}。`;
}

/** Evaluate one ready formation lineup through the existing fail-closed army-cost and production models. */
export function evaluateFormationReadiness({
  civ, age, unitIds, ctx, priorTechIds, completedTechIds, presetUniqueTechIds = [],
}: {
  civ: string; age: number; unitIds: readonly number[]; ctx: ProductionContext;
  priorTechIds?: readonly number[]; completedTechIds?: readonly number[]; presetUniqueTechIds?: readonly number[];
}): FormationReadiness {
  const uniqueIds = unique(unitIds);
  const baseConfig = { civ, age: String(age), rows: uniqueIds.map((unit) => ({ unit, qty: '1' })), targets: [], done: [] as string[] };
  const zero = evaluateArmyCost(ctx, baseConfig);
  const payablePlanned = payablePlannedIds(zero.ledger);
  const explicitCompleted = completedTechIds?.filter((id) => payablePlanned.has(id));
  const explicitPrior = priorTechIds?.filter((id) => payablePlanned.has(id));
  const effectivePrior = explicitCompleted?.length ? explicitCompleted : explicitPrior?.length ? explicitPrior : inferFormationPriorTechIds(civ, age, uniqueIds, zero.ledger, ctx);
  const continued = effectivePrior.length ? evaluateArmyCost(ctx, { ...baseConfig, done: effectivePrior.map(researchKey) }) : zero;
  const productionConfig = buildFormationProductionConfig(civ, age, uniqueIds, ctx);
  const production = calculateProduction(ctx, productionConfig);
  const activeLedger = sortFormationResearchLedger(zero.ledger).filter((e) => e.id !== null);
  const invalid =
    continued.blocked[0] ?? continued.training.lines.find((l) => l.status !== 'ok')?.reason ??
    activeLedger.find((e) => e.status === 'invalid')?.reason ?? (continued.partial ? '必要训练、升级或前置尚未完整核实' : undefined);

  const prerequisites = activeLedger.map((entry) => {
    const target = prerequisiteTarget(civ, entry.id!, uniqueIds, ctx);
    return { id: entry.id!, key: `t:${entry.id!}`, label: stripResearchPrefix(entry.name), free: entry.status === 'free', href: target.href, techId: entry.id!, age: target.age, cost: entry.cost };
  });
  const queues = productionConfig.rows.flatMap((row) => {
    const unit = ctx.core.unitById[row.unit], building = ctx.core.buildingById[row.building];
    const line = production.lines.find((i) => i.unit.id === row.unit && i.building === row.building);
    if (!unit || !building) return [];
    const bHref = entityCivLink('building', row.building, civ);
    return [{
      unit: { id: row.unit, kind: 'unit' as const, zh: unit.zh, href: entityCivLink('unit', row.unit, civ) },
      building: { id: row.building, kind: 'building' as const, zh: building.zh, href: bHref },
      trainCount: line?.trainCount ?? 1, unitId: row.unit, unitZh: unit.zh, buildingId: row.building, buildingZh: building.zh, href: bHref,
    }];
  });
  const buildingCounts = new Map<number, number>();
  for (const row of productionConfig.rows) buildingCounts.set(row.building, (buildingCounts.get(row.building) ?? 0) + 1);
  const sustainPerMinute: Cost = {};
  for (const r of production.resources) if (r.spend > 0) sustainPerMinute[r.key] = r.spend;
  const presetUniqueTechs = unique(presetUniqueTechIds).flatMap((techId) => {
    const tech = ctx.core.techById[techId];
    return tech?.type === 'UniqueTech' && tech.civs.includes(civ) ? [{ techId, label: tech.zh, href: entityCivLink('tech', techId, civ) }] : [];
  });
  const priorLabels = effectivePrior.map((id) => stripResearchPrefix(continued.ledger.find((e) => e.id === id)?.name ?? ARMY_RESEARCH.nodes[id]?.name ?? `研究 ${id}`));
  const continuationCost = effectivePrior.length ? nonZeroCost(continued.researchTotal) : undefined;
  const productionHref = productionConfig.rows.length ? encodeFormationProduction(productionConfig) : undefined;
  return {
    status: invalid || production.errors.length ? 'unavailable' : 'ready',
    ...(invalid || production.errors.length ? { unavailableReason: invalid ?? production.errors[0] ?? '当前阵容无法完整测算' } : {}),
    trainBatchCost: continued.training.lines.every((l) => l.status === 'ok' && l.subtotal) ? nonZeroCost(continued.trainingTotal) : null,
    upgradeFromZeroCost: [...zero.ledger.values()].some((e) => e.status === 'invalid') ? null : nonZeroCost(zero.researchTotal),
    continuation: effectivePrior.length ? { priorLabels, remainingCost: continuationCost ?? {} } : null,
    ...(effectivePrior.length ? { upgradeContinuationCost: continuationCost, upgradeContinuationNote: continuationNote(priorLabels, continuationCost) } : {}),
    prerequisites, queues, repeatedBuildingIds: [...buildingCounts.entries()].filter(([, c]) => c > 1).map(([id]) => id),
    sustainPerMinute, ...(productionHref ? { productionHref } : {}), presetUniqueTechs,
  };
}
