import { ARMY_RESEARCH, type ArmyResearchData } from '../data/armyResearch';
import { availableUnitAge, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { evaluateArmyCost, researchKey, type ArmyCostResult } from './armyCost';
import { entityCivLink } from './civRoute';
import { calculateProduction, encodeProduction, productionBuildings, productionTechs, type ProductionConfig, type ProductionContext } from './production';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import type { Cost } from './types';

export interface FormationEntityRef {
  id: number;
  kind: 'unit' | 'building' | 'tech';
  zh: string;
  href: string;
}
export interface FormationReadinessQueue {
  unit: FormationEntityRef;
  building: FormationEntityRef;
  trainCount: number;
  unitId: number;
  unitZh: string;
  buildingId: number;
  buildingZh: string;
  href: string;
}
export interface FormationReadinessPrereq {
  id: number;
  key: string;
  label: string;
  free: boolean;
  href: string;
  techId: number;
  age: number;
  cost: Cost | null;
}
export interface FormationReadinessContinuation {
  priorLabels: readonly string[];
  remainingCost: Cost;
}
export interface FormationReadinessView {
  status: 'ready' | 'unavailable';
  unavailableReason?: string;
  queues: FormationReadinessQueue[];
  repeatedBuildingIds: number[];
  prerequisites: FormationReadinessPrereq[];
  trainBatchCost: Cost | null;
  upgradeFromZeroCost: Cost | null;
  continuation: FormationReadinessContinuation | null;
  sustainPerMinute: Cost;
  presetUniqueTechs: { techId: number; label: string; href: string }[];
  upgradeContinuationCost?: Cost | null;
  upgradeContinuationNote?: string;
  productionHref?: string;
}
export type FormationReadiness = FormationReadinessView;
export interface FormationGuidanceView {
  when: string;
  keepOrStop: string;
  nextLabel: '到城堡时代后' | '到帝王时代后' | '换兵前再看';
  next: string;
  civNote?: string;
  playbookLabel?: string;
  strategyHref: string;
  reviewHref: string;
  reviewIssue: number;
}
export type FormationGuidance = FormationGuidanceView;

const unique = (ids: readonly number[]) => [...new Set(ids)];
const stripResearchPrefix = (name: string) => name.replace(/^(?:升级|启用)：/, '');
const nonZeroCost = (cost: Cost): Cost => Object.fromEntries(Object.entries(cost).filter(([, value]) => (value ?? 0) > 0)) as Cost;
const COST_ZH: Record<string, string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
const COST_SHORT_ZH: Record<string, string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const fmt = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

export function formationCostText(cost: Cost, style: 'full' | 'short' = 'full'): string {
  const entries = Object.entries(cost).filter(([, value]) => (value ?? 0) > 0);
  if (!entries.length) return '无需另付';
  const names = style === 'full' ? COST_ZH : COST_SHORT_ZH;
  return entries.map(([key, value]) => `${fmt(value ?? 0)} ${names[key] ?? key}`).join(' ');
}

function prerequisiteTarget(civ: string, techId: number, activeUnitIds: readonly number[], ctx: ProductionContext) {
  const tech = ctx.core.techById[techId];
  if (tech?.civs.includes(civ)) {
    return { kind: 'tech' as const, id: techId, zh: tech.zh, href: entityCivLink('tech', techId, civ), age: militaryTechAge(civ, techId, tech.age) };
  }
  const node = ARMY_RESEARCH.nodes[techId];
  const candidates = unique([
    ...(node?.upgrades.map(([, target]) => target).filter((id): id is number => id !== undefined) ?? []),
    ...(node?.enables ?? []),
  ]).filter((uid) => ctx.core.unitById[uid]?.civs.includes(civ));
  const unitId = activeUnitIds.find((uid) => candidates.includes(uid)) ?? candidates[0];
  const unit = unitId !== undefined ? ctx.core.unitById[unitId] : undefined;
  if (unitId !== undefined && unit) {
    const age = availableUnitAge(civ, unitId, unit.age, treeNodeEarliestAge(ctx.trees, civ, 'u', unitId));
    return { kind: 'unit' as const, id: unitId, zh: unit.zh, href: entityCivLink('unit', unitId, civ), age };
  }
  return {
    kind: 'tech' as const,
    id: techId,
    zh: stripResearchPrefix(ARMY_RESEARCH.nodes[techId]?.name ?? `研究 ${techId}`),
    href: `/civ/${encodeURIComponent(civ)}#techtree`,
    age: 1,
  };
}

/** Infer conditional continuation steps from terminal-chain prerequisites, never crediting a terminal against itself. */
export function inferFormationPriorTechIds(
  civ: string,
  age: number,
  activeUnitIds: readonly number[],
  ledger: readonly ArmyCostResult['ledger'][number][],
  ctx: ProductionContext,
  data: ArmyResearchData = ARMY_RESEARCH,
): number[] {
  const payable = new Set(
    ledger
      .filter((entry) => entry.id !== null && entry.status === 'planned' && entry.cost && Object.values(entry.cost).some((value) => (value ?? 0) > 0))
      .map((entry) => entry.id!),
  );
  if (!payable.size) return [];
  const ledgerIds = new Set(ledger.map((entry) => entry.id).filter((id): id is number => id !== null));
  const depsCache = new Map<number, Set<number>>();
  const depsOf = (id: number) => {
    let deps = depsCache.get(id);
    if (!deps) {
      deps = ledgerDependencies(id, ledgerIds, data);
      depsCache.set(id, deps);
    }
    return deps;
  };
  const dependedOn = new Set<number>();
  for (const id of payable) for (const dep of depsOf(id)) if (payable.has(dep)) dependedOn.add(dep);
  const terminals = [...payable].filter((id) => !dependedOn.has(id));
  const nodeAge = (id: number) => prerequisiteTarget(civ, id, activeUnitIds, ctx).age;
  const earlierPayable = (id: number) => payable.has(id) && nodeAge(id) < age;
  const prior = new Set<number>();
  const collectEarlier = (id: number, seen: Set<number>): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    let found = false;
    for (const dep of depsOf(id)) {
      if (earlierPayable(dep)) {
        prior.add(dep);
        found = true;
      } else if (collectEarlier(dep, new Set(seen))) {
        found = true;
      }
    }
    return found;
  };
  for (const terminal of terminals) {
    for (const direct of depsOf(terminal)) {
      let foundEarlier: boolean;
      if (earlierPayable(direct)) {
        prior.add(direct);
        foundEarlier = true;
      } else {
        foundEarlier = collectEarlier(direct, new Set());
      }
      if (!foundEarlier && payable.has(direct)) prior.add(direct);
    }
  }
  return [...prior].sort((a, b) => a - b);
}

function hiddenNode(node: { cost: unknown[]; location: number; name: string | null; time: number }): boolean {
  return node.name === null || (node.location <= 0 && node.time === 0 && node.cost.length === 0);
}

function ledgerDependencies(id: number, ledgerIds: ReadonlySet<number>, data: ArmyResearchData): Set<number> {
  const result = new Set<number>();
  const visit = (current: number, seen: Set<number>) => {
    if (seen.has(current)) return;
    seen.add(current);
    const node = data.nodes[current];
    if (!node) return;
    for (const pre of node.requires) {
      if (ledgerIds.has(pre)) result.add(pre);
      else if (data.nodes[pre] && hiddenNode(data.nodes[pre]!)) visit(pre, seen);
    }
  };
  visit(id, new Set());
  return result;
}

/** Stable topological ordering for the already fail-closed army-cost ledger. */
export function sortFormationResearchLedger(entries: readonly ArmyCostResult['ledger'][number][], data: ArmyResearchData = ARMY_RESEARCH) {
  const ids = new Set(entries.map((entry) => entry.id).filter((id): id is number => id !== null));
  const deps = new Map(entries.map((entry) => [entry.id, entry.id === null ? new Set<number>() : ledgerDependencies(entry.id, ids, data)]));
  const done = new Set<number | null>();
  const ordered: ArmyCostResult['ledger'] = [];
  const remaining = [...entries];
  while (remaining.length) {
    const index = remaining.findIndex((entry) => [...(deps.get(entry.id) ?? [])].every((dep) => done.has(dep)));
    if (index < 0) return [...entries];
    const [entry] = remaining.splice(index, 1);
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
    for (const tech of [requiredTrainingUnlockTech(uid), requiredTrainingUnlockTech(uid, unit.b)]) {
      if (tech !== undefined) candidates.add(tech);
    }
  }
  for (const tech of candidates) {
    const probe = { ...config, techs: [tech] };
    if (productionTechs(ctx, probe).some((item) => item.id === tech)) config.techs.push(tech);
  }
  for (const uid of ids) {
    const unit = ctx.core.unitById[uid];
    if (!unit) continue;
    const sites = productionBuildings(ctx, config, unit);
    if (sites.length) config.rows.push({ unit: uid, building: sites[0]!, count: '1' });
  }
  return config;
}

export function encodeFormationProduction(config: ProductionConfig): string {
  return `/production?${encodeProduction(config)}`;
}

function continuationNote(labels: readonly string[], cost: Cost | null | undefined): string | undefined {
  if (!labels.length || cost === undefined || cost === null) return undefined;
  const done = labels.map((label) => stripResearchPrefix(label)).join('、');
  const text = formationCostText(cost, 'full');
  return text === '无需另付' ? `若已完成${done}升级，无需另付升级费用。` : `若已完成${done}升级，还需 ${text}。`;
}

/** Evaluate one ready formation lineup through the existing fail-closed army-cost and production models. */
export function evaluateFormationReadiness({
  civ,
  age,
  unitIds,
  ctx,
  priorTechIds,
  completedTechIds,
  presetUniqueTechIds = [],
}: {
  civ: string;
  age: number;
  unitIds: readonly number[];
  ctx: ProductionContext;
  priorTechIds?: readonly number[];
  completedTechIds?: readonly number[];
  presetUniqueTechIds?: readonly number[];
}): FormationReadiness {
  const rows = unique(unitIds).map((unit) => ({ unit, qty: '1' }));
  const baseConfig = { civ, age: String(age), rows, targets: [], done: [] as string[] };
  const zero = evaluateArmyCost(ctx, baseConfig);
  const payablePlanned = new Set(
    zero.ledger
      .filter((entry) => entry.id !== null && entry.status === 'planned' && entry.cost && Object.values(entry.cost).some((value) => (value ?? 0) > 0))
      .map((entry) => entry.id!),
  );
  const explicitCompleted = completedTechIds?.filter((id) => payablePlanned.has(id));
  const explicitPriorTechIds = priorTechIds?.filter((id) => payablePlanned.has(id));
  const effectivePriorTechIds = explicitCompleted?.length
    ? explicitCompleted
    : explicitPriorTechIds?.length
      ? explicitPriorTechIds
      : inferFormationPriorTechIds(
          civ,
          age,
          rows.map((row) => row.unit),
          zero.ledger,
          ctx,
        );
  const continued = effectivePriorTechIds.length ? evaluateArmyCost(ctx, { ...baseConfig, done: effectivePriorTechIds.map((id) => researchKey(id)) }) : zero;
  const fromZero = zero;
  const productionConfig = buildFormationProductionConfig(
    civ,
    age,
    rows.map((row) => row.unit),
    ctx,
  );
  const production = calculateProduction(ctx, productionConfig);
  const activeLedger = sortFormationResearchLedger(fromZero.ledger).filter((entry) => entry.id !== null);
  const partialReason = continued.partial ? '必要训练、升级或前置尚未完整核实' : undefined;
  const invalid =
    continued.blocked[0] ??
    continued.training.lines.find((line) => line.status !== 'ok')?.reason ??
    activeLedger.find((entry) => entry.status === 'invalid')?.reason ??
    partialReason;
  const prerequisites = activeLedger.map((entry) => {
    const target = prerequisiteTarget(
      civ,
      entry.id!,
      rows.map((row) => row.unit),
      ctx,
    );
    return {
      id: entry.id!,
      key: `t:${entry.id!}`,
      label: stripResearchPrefix(entry.name),
      free: entry.status === 'free',
      href: target.href,
      techId: entry.id!,
      age: target.age,
      cost: entry.cost,
    };
  });
  const queues = productionConfig.rows.flatMap((row) => {
    const unit = ctx.core.unitById[row.unit];
    const building = ctx.core.buildingById[row.building];
    const line = production.lines.find((item) => item.unit.id === row.unit && item.building === row.building);
    return unit && building
      ? [
          {
            unit: { id: row.unit, kind: 'unit' as const, zh: unit.zh, href: entityCivLink('unit', row.unit, civ) },
            building: { id: row.building, kind: 'building' as const, zh: building.zh, href: entityCivLink('building', row.building, civ) },
            trainCount: line?.trainCount ?? 1,
            unitId: row.unit,
            unitZh: unit.zh,
            buildingId: row.building,
            buildingZh: building.zh,
            href: entityCivLink('building', row.building, civ),
          },
        ]
      : [];
  });
  const buildingCounts = new Map<number, number>();
  for (const row of productionConfig.rows) buildingCounts.set(row.building, (buildingCounts.get(row.building) ?? 0) + 1);
  const sustainPerMinute: Cost = {};
  for (const resource of production.resources) if (resource.spend > 0) sustainPerMinute[resource.key] = resource.spend;
  const uniqueTechs = unique(presetUniqueTechIds).flatMap((techId) => {
    const tech = ctx.core.techById[techId];
    return tech?.type === 'UniqueTech' && tech.civs.includes(civ) ? [{ techId, label: tech.zh, href: entityCivLink('tech', techId, civ) }] : [];
  });
  const priorLabels = effectivePriorTechIds.map((id) =>
    stripResearchPrefix(continued.ledger.find((entry) => entry.id === id)?.name ?? ARMY_RESEARCH.nodes[id]?.name ?? `研究 ${id}`),
  );
  const continuationCost = effectivePriorTechIds.length ? nonZeroCost(continued.researchTotal) : undefined;
  const continuation = effectivePriorTechIds.length ? { priorLabels, remainingCost: continuationCost ?? {} } : null;
  const productionHref = productionConfig.rows.length ? encodeFormationProduction(productionConfig) : undefined;
  return {
    status: invalid || production.errors.length ? 'unavailable' : 'ready',
    ...(invalid || production.errors.length ? { unavailableReason: invalid ?? production.errors[0] ?? '当前阵容无法完整测算' } : {}),
    trainBatchCost: continued.training.lines.every((line) => line.status === 'ok' && line.subtotal) ? nonZeroCost(continued.trainingTotal) : null,
    upgradeFromZeroCost: [...fromZero.ledger.values()].some((entry) => entry.status === 'invalid') ? null : nonZeroCost(fromZero.researchTotal),
    continuation,
    ...(effectivePriorTechIds.length
      ? { upgradeContinuationCost: continuationCost, upgradeContinuationNote: continuationNote(priorLabels, continuationCost) }
      : {}),
    prerequisites,
    queues,
    repeatedBuildingIds: [...buildingCounts.entries()].filter(([, count]) => count > 1).map(([id]) => id),
    sustainPerMinute,
    ...(productionHref ? { productionHref } : {}),
    presetUniqueTechs: uniqueTechs,
  };
}
