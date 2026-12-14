import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { civFormationContent, civFormationPlaybooks } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { evaluateArmyCost, researchKey, type ArmyCostResult } from '../../src/domain/armyCost';
import { availableUnitAge, militaryTechAge, treeNodeEarliestAge } from '../../src/domain/availabilityAge';
import type { CivFormationRoute } from '../../src/domain/civFormations';
import { evaluateFormationReadiness, inferFormationPriorTechIds } from '../../src/domain/formationEconomics';
import type { Cost, Trees } from '../../src/domain/types';
import { unitAvailable } from '../../src/domain/unitAvailability';
import { LEGACY_FORMATION_ROUTE_IDS } from './legacyFormations';

type Ledger = readonly ArmyCostResult['ledger'][number][];

const catalog = { core: CORE, trees: treesJson as unknown as Trees };
const unique = (ids: readonly number[]) => [...new Set(ids)];
const nonZeroCost = (cost: Cost | null | undefined): Cost => Object.fromEntries(Object.entries(cost ?? {}).filter(([, value]) => (value ?? 0) > 0)) as Cost;
const sameCost = (actual: Cost | null | undefined, expected: Cost | null | undefined) => expect(nonZeroCost(actual)).toEqual(nonZeroCost(expected));

function hiddenNode(id: number): boolean {
  const node = ARMY_RESEARCH.nodes[id];
  return Boolean(node && (node.name === null || (node.location <= 0 && node.time === 0 && node.cost.length === 0)));
}

function directLedgerDependencies(id: number, ledgerIds: ReadonlySet<number>): Set<number> {
  const result = new Set<number>();
  const visit = (current: number, seen: Set<number>) => {
    if (seen.has(current)) return;
    seen.add(current);
    for (const pre of ARMY_RESEARCH.nodes[current]?.requires ?? []) {
      if (ledgerIds.has(pre)) result.add(pre);
      else if (hiddenNode(pre)) visit(pre, seen);
    }
  };
  visit(id, new Set());
  return result;
}

function ledgerGraph(ledger: Ledger) {
  const ledgerIds = new Set(ledger.map((entry) => entry.id).filter((id): id is number => id !== null));
  return new Map([...ledgerIds].map((id) => [id, directLedgerDependencies(id, ledgerIds)] as const));
}

function payableLedgerIds(ledger: Ledger): Set<number> {
  return new Set(
    ledger
      .filter((entry) => entry.id !== null && entry.status === 'planned' && entry.cost && Object.values(entry.cost).some((value) => (value ?? 0) > 0))
      .map((entry) => entry.id!),
  );
}

function terminalPayableIds(payable: ReadonlySet<number>, graph: ReadonlyMap<number, ReadonlySet<number>>): Set<number> {
  const dependedOn = new Set<number>();
  for (const id of payable) for (const dep of graph.get(id) ?? []) if (payable.has(dep)) dependedOn.add(dep);
  return new Set([...payable].filter((id) => !dependedOn.has(id)));
}

function researchAge(civ: string, techId: number, activeUnits: readonly number[]): number {
  const tech = CORE.techById[techId];
  if (tech?.civs.includes(civ)) return militaryTechAge(civ, techId, tech.age);
  const node = ARMY_RESEARCH.nodes[techId];
  const candidates = unique([
    ...(node?.upgrades.map(([, target]) => target).filter((id): id is number => id !== undefined) ?? []),
    ...(node?.enables ?? []),
  ]).filter((uid) => CORE.unitById[uid]?.civs.includes(civ));
  const unitId = activeUnits.find((uid) => candidates.includes(uid)) ?? candidates[0];
  const unit = unitId === undefined ? undefined : CORE.unitById[unitId];
  if (unitId === undefined || !unit) return 1;
  return availableUnitAge(civ, unitId, unit.age, treeNodeEarliestAge(catalog.trees, civ, 'u', unitId));
}

function referencePriorIds(
  civ: string,
  age: number,
  activeUnits: readonly number[],
  ledger: Ledger,
): { expected: number[]; terminals: Set<number>; payable: Set<number> } {
  const graph = ledgerGraph(ledger);
  const payable = payableLedgerIds(ledger);
  const terminals = terminalPayableIds(payable, graph);
  const prior = new Set<number>();
  const earlierPayable = (id: number) => payable.has(id) && researchAge(civ, id, activeUnits) < age;
  const collectEarlier = (id: number, seen: Set<number>): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    let found = false;
    for (const dep of graph.get(id) ?? []) {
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
    for (const direct of graph.get(terminal) ?? []) {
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
  return { expected: [...prior].sort((a, b) => a - b), terminals, payable };
}

function zeroConfig(civ: string, age: number, units: readonly number[]) {
  return { civ, age: String(age), rows: units.map((unit) => ({ unit, qty: '1' })), targets: [], done: [] as string[] };
}

describe('续升付费账本全量守门', () => {
  it('全部 286 组只从终端链前置推导，免费项与终端自身零抵扣，从零总账不缩水', () => {
    let groupCount = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        expect(route.priorTechs, `${route.id} 不得携带路线级抵扣覆盖`).toBeUndefined();
        const groups = route.units.choices ?? [[]];
        for (const group of groups) {
          groupCount += 1;
          const units = unique([...route.units.core, ...group]);
          const label = `${entry.civ}/${route.id}/${units.join('+')}`;
          const config = zeroConfig(entry.civ, route.age, units);
          const zero = evaluateArmyCost(catalog, config);
          const reference = referencePriorIds(entry.civ, route.age, units, zero.ledger);
          const inferred = inferFormationPriorTechIds(entry.civ, route.age, units, zero.ledger, catalog);
          expect(inferred, `${label} 续升前置集合`).toEqual(reference.expected);
          expect(
            inferred.filter((id) => reference.terminals.has(id)),
            `${label} 终端自身不得抵扣`,
          ).toEqual([]);
          expect(
            inferred.filter((id) => !reference.payable.has(id)),
            `${label} 免费或账外项不得抵扣`,
          ).toEqual([]);

          const readiness = evaluateFormationReadiness({ civ: entry.civ, age: route.age, unitIds: units, ctx: catalog });
          sameCost(readiness.upgradeFromZeroCost, zero.researchTotal);
          if (!reference.expected.length) {
            expect(readiness.continuation, `${label} 无前置时不得出现续升行`).toBeNull();
            continue;
          }
          const continued = evaluateArmyCost(catalog, { ...config, done: reference.expected.map((id) => researchKey(id)) });
          expect(readiness.continuation, `${label} 有条件续升行`).toBeTruthy();
          sameCost(readiness.continuation?.remainingCost, continued.researchTotal);
        }
      }
    }
    expect(groupCount).toBe(286);
  }, 90000);

  it('代表账本精确锁定同代直达、隐藏前置、免费排除与终端自抵反例', () => {
    const cases = [
      { civ: 'Armenians', age: 3, units: [77], expected: [222], cost: { Food: 150, Gold: 65 } },
      { civ: 'Bulgarians', age: 4, units: [473, 588], expected: [257], cost: { Food: 725, Gold: 1000 } },
      { civ: 'Bulgarians', age: 4, units: [473, 548], expected: [96], cost: { Food: 500 } },
      { civ: 'Celts', age: 4, units: [359, 588], expected: [197, 257], cost: { Food: 1750, Gold: 1600 } },
      { civ: 'Franks', age: 4, units: [569, 6], expected: [209], cost: { Food: 1300, Wood: 230, Gold: 880 } },
      { civ: 'Bohemians', age: 4, units: [359, 492, 1709], expected: [47, 100, 197], cost: { Food: 1850, Gold: 1750 } },
      { civ: 'Britons', age: 4, units: [492, 359], expected: [100, 197], cost: { Food: 750, Gold: 950 } },
      { civ: 'Ethiopians', age: 4, units: [492, 359, 36], expected: [100], cost: { Food: 1050, Gold: 1150 } },
      { civ: 'Vikings', age: 4, units: [492, 358], expected: [100], cost: { Food: 610, Gold: 440 } },
      { civ: 'Vikings', age: 4, units: [492, 567], expected: [100, 207], cost: { Food: 1300, Gold: 800 } },
      { civ: 'Saxons', age: 4, units: [2701], expected: [], cost: null },
      { civ: 'Saxons', age: 4, units: [2704], expected: [], cost: null },
      { civ: 'Wu', age: 4, units: [6], expected: [], cost: null },
      { civ: 'Turks', age: 4, units: [441, 5, 36], expected: [], cost: null },
    ] as const;
    for (const item of cases) {
      const label = `${item.civ}/${item.units.join('+')}`;
      const config = zeroConfig(item.civ, item.age, item.units);
      const zero = evaluateArmyCost(catalog, config);
      expect(inferFormationPriorTechIds(item.civ, item.age, item.units, zero.ledger, catalog), label).toEqual([...item.expected]);
      const readiness = evaluateFormationReadiness({ civ: item.civ, age: item.age, unitIds: item.units, ctx: catalog });
      if (item.cost) sameCost(readiness.continuation?.remainingCost, item.cost);
      else expect(readiness.continuation, label).toBeNull();
      sameCost(readiness.upgradeFromZeroCost, zero.researchTotal);
    }

    const emptyOverride = evaluateFormationReadiness({ civ: 'Vikings', age: 4, unitIds: [492, 358], ctx: catalog, priorTechIds: [] });
    expect(emptyOverride.continuation?.priorLabels).toEqual(['弩手']);
    sameCost(emptyOverride.continuation?.remainingCost, { Food: 610, Gold: 440 });
  });
});

const NEXT_UNIT_IDS: readonly (readonly [string, number])[] = [
  ['重装骑射手', 474],
  ['重装骑士', 283],
  ['重装骆驼', 330],
  ['轻型骑兵', 546],
  ['劲弩手', 492],
  ['精锐掷矛手', 6],
  ['长枪', 358],
  ['游侠', 569],
  ['双手剑士', 473],
  ['冠军剑士', 567],
  ['长剑士', 77],
  ['长戟兵', 359],
  ['弩手', 24],
  ['骑士', 38],
  ['骆驼', 329],
  ['步弓', 4],
];
const NEXT_UNIT_PATTERN = new RegExp(NEXT_UNIT_IDS.map(([name]) => name).join('|'), 'g');
const NEXT_UNIT_ID = new Map(NEXT_UNIT_IDS);

function playbookFor(route: CivFormationRoute) {
  return route.playbook ? civFormationPlaybooks.find((playbook) => playbook.id === route.playbook && playbook.age === route.age) : undefined;
}

function effectiveGuidance(route: CivFormationRoute, field: 'when' | 'keepOrStop' | 'next'): string {
  return route[field] ?? playbookFor(route)?.[field] ?? '';
}

describe('非帝王转兵文案与新增格评审归因', () => {
  it('全部非帝王卡 next 只点名下一时代本文明可合法使用的兵种', () => {
    let checkedCards = 0;
    let checkedReferences = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age === 4) continue;
        checkedCards += 1;
        const next = effectiveGuidance(route, 'next');
        expect(next.length, `${entry.civ}/${route.id} next`).toBeGreaterThan(0);
        for (const match of next.matchAll(NEXT_UNIT_PATTERN)) {
          checkedReferences += 1;
          const unitId = NEXT_UNIT_ID.get(match[0])!;
          expect(
            unitAvailable(catalog, entry.civ, unitId, route.age + 1),
            `${entry.civ}/${route.id} next 不得在时代 ${route.age + 1} 点名不可用兵种 ${match[0]}：${next}`,
          ).toBe(true);
        }
      }
    }
    expect(checkedCards).toBe(114);
    expect(checkedReferences).toBeGreaterThan(0);
  });

  it('魏、法兰克、维京反例精确锁定且 101 个新增封建/城堡格评审归因本单', () => {
    const route = (civ: string, id: string) => {
      const found = civFormationContent.find((entry) => entry.civ === civ)?.routes.find((item) => item.id === id);
      expect(found, `${civ}/${id}`).toBeTruthy();
      return found!;
    };
    expect(effectiveGuidance(route('Wei', 'wei-hussar-xianbei'), 'next')).not.toContain('重装骑射手');
    expect(effectiveGuidance(route('Wei', 'wei-hussar-xianbei'), 'next')).toContain('翼骑兵');
    expect(effectiveGuidance(route('Franks', 'franks-feudal-scouts'), 'next')).not.toContain('骆驼');
    expect(effectiveGuidance(route('Vikings', 'vikings-castle-crossbow-pikemen'), 'next')).not.toContain('长戟兵');

    const addedCells = [];
    for (const entry of civFormationContent) {
      for (const item of entry.routes) {
        if (item.age === 4 || item.candidate === true || LEGACY_FORMATION_ROUTE_IDS.has(item.id)) continue;
        const reviewIssue = item.reviewIssue ?? playbookFor(item)?.reviewIssue ?? 2176;
        addedCells.push(`${entry.civ}/${item.id}`);
        expect(reviewIssue, `${entry.civ}/${item.id} 新增格评审链接`).toBe(2176);
      }
    }
    expect(addedCells).toHaveLength(101);
  });
});
