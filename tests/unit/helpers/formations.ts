import { expect } from 'vitest';
import { ARMY_RESEARCH } from '../../../src/data/armyResearch';
import { civFormationContent, civFormationPlaybooks } from '../../../src/data/civFormations';
import {
  findFormationRoute,
  projectFormationBundle,
  type CivFormationRoute,
  type FormationCatalog,
} from '../../../src/domain/civFormations';
import type { FormationBatchQuery, FormationQueueQuery } from '../../../src/domain/formationRoute';
import type { Cost } from '../../../src/domain/types';
import { CORE_CATALOG, nonZeroCost, uniqueIds } from './coreContext';

export const FORMATION_CATALOG: FormationCatalog = CORE_CATALOG;

export const routeGroupPicks = (route: CivFormationRoute): (string | null)[] =>
  route.units.choices?.map((group) => group.join('.')) ?? [null];

export const routeGroupUnits = (route: CivFormationRoute, groupIndex: number) =>
  uniqueIds([...route.units.core, ...(route.units.choices?.[groupIndex] ?? [])]);

export const routeAllUnits = (route: CivFormationRoute) =>
  uniqueIds([...route.units.core, ...(route.units.choices ?? []).flat()]);

export const makeBatchQuery = (
  values: Partial<Extract<FormationBatchQuery, { kind: 'valid' }>['values']> = {},
): FormationBatchQuery => ({
  kind: 'valid',
  values: { hasExplicitTotal: false, ...values },
});

export function expectExactCost(actual: Cost | null | undefined, expected: Cost, label?: string) {
  expect(actual, label).toEqual(expected);
  expect(
    Object.entries(actual ?? {}).every(([, value]) => (value ?? 0) > 0),
    label ? `${label} 不写入零值资源` : undefined,
  ).toBe(true);
}

export function expectSameCost(actual: Cost | null | undefined, expected: Cost | null | undefined, label?: string) {
  expect(nonZeroCost(actual), label).toEqual(nonZeroCost(expected));
}

export function hiddenResearchNode(id: number): boolean {
  const node = ARMY_RESEARCH.nodes[id];
  return Boolean(node && (node.name === null || (node.location <= 0 && node.time === 0 && node.cost.length === 0)));
}

export function directLedgerDependencies(id: number, ledgerIds: ReadonlySet<number>): Set<number> {
  const result = new Set<number>();
  const visit = (current: number, seen: Set<number>) => {
    if (seen.has(current)) return;
    seen.add(current);
    for (const pre of ARMY_RESEARCH.nodes[current]?.requires ?? []) {
      if (ledgerIds.has(pre)) result.add(pre);
      else if (hiddenResearchNode(pre)) visit(pre, seen);
    }
  };
  visit(id, new Set());
  return result;
}

export function playbookFor(route: CivFormationRoute) {
  return route.playbook ? civFormationPlaybooks.find((p) => p.id === route.playbook && p.age === route.age) : undefined;
}

export function effectiveGuidance(route: CivFormationRoute, field: 'when' | 'keepOrStop' | 'next'): string {
  return route[field] ?? playbookFor(route)?.[field] ?? '';
}

export function findRouteOrThrow(civ: string, routeId: string): CivFormationRoute {
  const route = findFormationRoute(civ, routeId);
  expect(route, `${civ}/${routeId}`).toBeTruthy();
  return route!;
}

export function civEntryOrThrow(civ: string) {
  const entry = civFormationContent.find((item) => item.civ === civ);
  expect(entry, civ).toBeTruthy();
  return entry!;
}

export async function projectRoute(civ: string, route: CivFormationRoute, pick: string | null = null) {
  let bundle = await projectFormationBundle(civ, route, FORMATION_CATALOG, { pick });
  const req = bundle?.batch.evaluation.requiredUnlocks.map((u) => u.techId) ?? [];
  if (req.length) {
    bundle = await projectFormationBundle(civ, route, FORMATION_CATALOG, {
      pick,
      batchQuery: { kind: 'valid', values: { total: 30, hasExplicitTotal: false, unlockTechIds: req } },
    });
  }
  expect(bundle, `${civ}/${route.id}/${pick ?? '默认'} 投影`).toBeTruthy();
  return bundle!;
}

export async function projectBundle(
  civ: string,
  routeId: string,
  options: { pick?: string | readonly number[]; batchQuery?: FormationBatchQuery; queueQuery?: FormationQueueQuery } = {},
) {
  const route = findRouteOrThrow(civ, routeId);
  const bundle = await projectFormationBundle(civ, route, FORMATION_CATALOG, {
    pick: options.pick ?? null,
    batchQuery: options.batchQuery,
    queueQuery: options.queueQuery,
  });
  expect(bundle?.batch, `${civ}/${routeId}`).toBeTruthy();
  return bundle!;
}
