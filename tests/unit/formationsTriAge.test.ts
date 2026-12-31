import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT, sourceFiles } from '../../scripts/check-layers.mjs';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { civFormationContent, civFormationPlaybooks } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { evaluateArmyCost, researchKey, type ArmyCostResult } from '../../src/domain/armyCost';
import { allocateFormationPop } from '../../src/domain/formationBatchAlloc';
import { parseTrialPopParam } from '../../src/domain/formationBatchRoute';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import { availableUnitAge, militaryTechAge, treeNodeEarliestAge } from '../../src/domain/availabilityAge';
import {
  findFormationRoute,
  formationRoutesForAge,
  resolveFormationPick,
  type CivFormationRoute,
  type FormationBatchProjection,
  type FormationRouteView,
} from '../../src/domain/civFormations';
import { evaluateFormationReadiness, inferFormationPriorTechIds } from '../../src/domain/formationEconomics';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { calculateProduction, decodeProduction, productionBuildings } from '../../src/domain/production';
import { techAvailable, unitAvailable } from '../../src/domain/unitAvailability';
import { isPresetSelectableMixedTech, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { LEGACY_FORMATION_ROUTE_IDS } from './legacyFormations';
import { buildStaticImportGraph, reachableFrom, SIM_CTX, uniqueIds } from './helpers/coreContext';
import {
  civEntryOrThrow,
  directLedgerDependencies,
  effectiveGuidance,
  expectExactCost,
  expectSameCost,
  findRouteOrThrow,
  FORMATION_CATALOG,
  playbookFor,
  projectRoute,
  routeAllUnits,
  routeGroupPicks,
  routeGroupUnits,
} from './helpers/formations';

const AGES = [2, 3, 4] as const;
const TREBUCHET = 331;
type Ledger = readonly ArmyCostResult['ledger'][number][];

const combatUnits = (units: readonly number[]) => {
  const filtered = units.filter((id) => id !== TREBUCHET);
  return filtered.length ? filtered : [...units];
};

const zeroConfig = (civ: string, age: number, units: readonly number[]) => ({
  civ,
  age: String(age),
  rows: units.map((unit) => ({ unit, qty: '1' })),
  targets: [],
  done: [] as string[],
});

const EXPLICIT_PRIOR_TECHS: Record<string, readonly number[]> = {
  'Chinese/china-arbalest-zero-castle': [100],
  'Byzantines/byzantines-cataphract': [197, 98],
  'Malians/malians-castle-long-swordsmen': [222],
  'Goths/goths-castle-long-swordsmen': [222],
  'Mayans/mayans-arbalester-eagle-field': [100],
  'Japanese/japanese-castle-long-swordsmen': [222],
  'Shu/shu-crossbow-arbalester': [100],
  'Britons/britons-imperial-arbalester-halberdier': [100, 197],
  'Saracens/saracens-hussar-arbalester-zero-castle': [100],
  'Burmese/burmese-champion-skirmisher': [222, 207],
  'Burmese/burmese-castle-long-swordsmen': [222],
  'Armenians/armenians-castle-long-swordsmen': [222],
  'Celts/celts-halberdier-siege-deathball': [197],
  'Ethiopians/ethiopians-arbalester-halberdier-bbc': [100],
  'Romans/romans-castle-swordsman-scorpions': [222],
  'Portuguese/portuguese-arbalest-halberdier-bbc': [100],
  'Danes/danes-castle-long-swordsmen': [222],
};

function researchAge(civ: string, techId: number, activeUnits: readonly number[]): number {
  const tech = CORE.techById[techId];
  if (tech?.civs.includes(civ)) return militaryTechAge(civ, techId, tech.age);
  const node = ARMY_RESEARCH.nodes[techId];
  const candidates = uniqueIds([
    ...(node?.upgrades.map(([, target]) => target).filter((id): id is number => id !== undefined) ?? []),
    ...(node?.enables ?? []),
  ]).filter((uid) => CORE.unitById[uid]?.civs.includes(civ));
  const unitId = activeUnits.find((uid) => candidates.includes(uid)) ?? candidates[0];
  const unit = unitId === undefined ? undefined : CORE.unitById[unitId];
  return unitId === undefined || !unit ? 1 : availableUnitAge(civ, unitId, unit.age, treeNodeEarliestAge(FORMATION_CATALOG.trees, civ, 'u', unitId));
}

function referencePriorIds(civ: string, age: number, activeUnits: readonly number[], ledger: Ledger) {
  const ledgerIds = new Set(ledger.map((e) => e.id).filter((id): id is number => id !== null));
  const graph = new Map([...ledgerIds].map((id) => [id, directLedgerDependencies(id, ledgerIds)] as const));
  const payable = new Set(
    ledger
      .filter((e) => e.id !== null && e.status === 'planned' && e.cost && Object.values(e.cost).some((v) => (v ?? 0) > 0))
      .map((e) => e.id!),
  );
  const dependedOn = new Set<number>();
  for (const id of payable) for (const dep of graph.get(id) ?? []) if (payable.has(dep)) dependedOn.add(dep);
  const terminals = new Set([...payable].filter((id) => !dependedOn.has(id)));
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
      } else if (collectEarlier(dep, new Set(seen))) found = true;
    }
    return found;
  };
  for (const terminal of terminals) {
    for (const direct of graph.get(terminal) ?? []) {
      const foundEarlier = earlierPayable(direct) ? (prior.add(direct), true) : collectEarlier(direct, new Set());
      if (!foundEarlier && payable.has(direct)) prior.add(direct);
    }
  }
  return { expected: [...prior].sort((a, b) => a - b), terminals, payable };
}

function expectLinksAndTopology(civ: string, route: CivFormationRoute, units: readonly number[], view: FormationRouteView, batch: FormationBatchProjection) {
  const ids = new Set(view.readiness.prerequisites.map((p) => p.id));
  const pos = new Map(view.readiness.prerequisites.map((p, i) => [p.id, i] as const));
  for (const prereq of view.readiness.prerequisites) {
    const label = `${route.id} 前置 ${prereq.id}`;
    expect([prereq.key, prereq.techId], label).toEqual([`t:${prereq.id}`, prereq.id]);
    expect(prereq.label, label).not.toMatch(/^(?:升级|启用)：/);
    const match = prereq.href.match(/^\/(tech|unit)\/(\d+)\?civ=([^&]+)$/);
    expect(match, label).toBeTruthy();
    const [, kind, rawId, rawCiv] = match!;
    expect(decodeURIComponent(rawCiv!)).toBe(civ);
    expect((kind === 'tech' ? CORE.techById[Number(rawId)] : CORE.unitById[Number(rawId)])?.civs.includes(civ), label).toBe(true);
    for (const dep of directLedgerDependencies(prereq.id, ids)) expect(pos.get(dep), label).toBeLessThan(pos.get(prereq.id)!);
  }
  expect(batch.duel.href, route.id).toBeTruthy();
  const params = new URL(`https://test.local${batch.duel.href}`).searchParams;
  const combat = combatUnits(units);
  expect(params.get('m'), route.id).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.bPending, decoded.input.a.civ, decoded.input.a.age, decoded.input.a.rows.map((r) => Number(r.uid))], route.id).toEqual([
    [],
    true,
    civ,
    String(route.age),
    combat,
  ]);
  expect(decoded.input.a.rows.every((r) => Number(r.qty) >= 1), route.id).toBe(true);
  expect(resolveMixedSide(SIM_CTX, CORE, decoded.input.a, 'a').errors, route.id).toEqual([]);
  expect(view.readiness.productionHref, route.id).toBeTruthy();
  const prod = decodeProduction(new URL(`https://test.local${view.readiness.productionHref}`).search);
  expect([prod.errors, prod.config.civ, prod.config.age, prod.config.rows], route.id).toEqual([
    [],
    civ,
    route.age,
    units.map((unit) => ({ unit, building: view.readiness.queues.find((q) => q.unitId === unit)?.buildingId, count: '1' })),
  ]);
  for (const row of prod.config.rows) expect(productionBuildings(FORMATION_CATALOG, prod.config, CORE.unitById[row.unit]!), route.id).toContain(row.building);
  expect(calculateProduction(FORMATION_CATALOG, prod.config).errors, route.id).toEqual([]);
  expect(batch.production.href, route.id).toBeTruthy();
  const batchProd = decodeProduction(new URL(`https://test.local${batch.production.href}`).search);
  expect([batchProd.errors, batchProd.config.civ, batchProd.config.age, batchProd.config.rows.map(({ unit, building }) => ({ unit, building }))], route.id).toEqual([
    [],
    civ,
    route.age,
    units.map((unit) => ({ unit, building: view.readiness.queues.find((q) => q.unitId === unit)?.buildingId })),
  ]);
  expect(batchProd.config.rows.every((r) => Number(r.count) >= 1), route.id).toBe(true);
  expect(calculateProduction(FORMATION_CATALOG, batchProd.config).errors, route.id).toEqual([]);
}

describe('三时代阵容全量合法性、续升账本与转兵文案', () => {
  it('56 文明三时代正式格、候选隔离、内容体积与禁用词守门', () => {
    expect(civFormationContent).toHaveLength(56);
    let formalCells = 0;
    const forbidden = /团战|队友|盟友|排位|天梯|胜率|2v2|3v3|4v4|群局|多人/i;
    for (const entry of civFormationContent) {
      for (const age of AGES) {
        const routes = formationRoutesForAge(entry.civ, age);
        expect(routes.every((r) => r.age === age) && routes.some((r) => r.candidate !== true), `${entry.civ}/${age}`).toBe(true);
        formalCells += 1;
      }
      const seen = new Set<string>();
      for (const route of entry.routes) {
        const key = [route.when, route.keepOrStop, route.next].join('\u0000');
        if (route.when || route.keepOrStop || route.next) {
          expect(seen.has(key), `${entry.civ}/${route.id}`).toBe(false);
          seen.add(key);
        }
        expect(JSON.stringify(route), route.id).not.toMatch(forbidden);
      }
    }
    expect(formalCells).toBe(168);
    expect(civFormationContent.flatMap((e) => e.routes).filter((r) => r.candidate === true).map((r) => r.id)).toEqual([
      'aztecs-eagle-skirmisher',
      'incas-champi-candidate',
    ]);
    const size = readFileSync('data/content/civ-formations.json').byteLength + readFileSync('data/content/civ-formation-playbooks.json').byteLength;
    expect(size).toBeLessThanOrEqual(451924);
    expect(
      Object.fromEntries(
        civFormationContent.flatMap((e) => e.routes.filter((r) => r.priorTechs !== undefined).map((r) => [`${e.civ}/${r.id}`, r.priorTechs!] as const)),
      ),
    ).toEqual(EXPLICIT_PRIOR_TECHS);
    expect(civFormationPlaybooks.filter((p) => p.priorTechs !== undefined)).toEqual([]);
  });

  it('全部 403 组合合法性、双工具解码与续升付费账本单次全扫零缺项', async () => {
    let groupCount = 0;
    const trebuchetRoutes: string[] = [];
    for (const entry of civFormationContent) {
      for (const route of entry.routes.filter((r) => r.style !== 'fun')) {
        const allUnits = routeAllUnits(route);
        expect(allUnits, route.id).not.toContain(1260);
        if (entry.civ === 'Turks') for (const banned of [358, 359, 6]) expect(allUnits, route.id).not.toContain(banned);
        for (const uid of allUnits) expect(unitAvailable(FORMATION_CATALOG, entry.civ, uid, route.age), `${route.id}/${uid}`).toBe(true);
        const explicit = route.priorTechs ?? playbookFor(route)?.priorTechs;
        for (const [groupIndex, pick] of routeGroupPicks(route).entries()) {
          groupCount += 1;
          const units = routeGroupUnits(route, groupIndex);
          if (route.units.choices?.length) {
            expect(resolveFormationPick(route, units.filter((id) => !route.units.core.includes(id))).ok, route.id).toBe(true);
          }
          const { view, batch } = await projectRoute(entry.civ, route, pick);
          expect([view.unavailable, view.readiness.status, view.readiness.queues.map((q) => q.unitId)], route.id).toEqual([false, 'ready', units]);
          expect(view.readiness.trainBatchCost && view.readiness.upgradeFromZeroCost && view.readiness.queues.every((q) => q.trainCount >= 1)).toBeTruthy();
          for (const q of view.readiness.queues) {
            expect([q.unit.href, q.building.href]).toEqual([`/unit/${q.unitId}?civ=${entry.civ}`, `/building/${q.buildingId}?civ=${entry.civ}`]);
          }
          if (route.priorTechs?.length) {
            const closure = new Set(view.readiness.prerequisites.filter((p) => !p.free).map((p) => p.id));
            expect(route.priorTechs.every((id) => closure.has(id)), route.id).toBe(true);
          }
          expectLinksAndTopology(entry.civ, route, units, view, batch);
          expect(view.guidance.when.length > 0 && view.guidance.keepOrStop.length > 0 && view.guidance.next.length > 0 && view.guidance.reviewIssue > 0).toBe(true);
          expect(view.guidance.nextLabel, route.id).toBe(route.age === 2 ? '到城堡时代后' : route.age === 3 ? '到帝王时代后' : '换兵前再看');
          if (units.includes(TREBUCHET)) {
            trebuchetRoutes.push(`${route.id}/${pick ?? '默认'}`);
            expect(batch.duel.href, route.id).not.toMatch(/333|%22331%22/);
          }
          const config = zeroConfig(entry.civ, route.age, units);
          const zero = evaluateArmyCost(FORMATION_CATALOG, config);
          const ref = referencePriorIds(entry.civ, route.age, units, zero.ledger);
          const inferred = inferFormationPriorTechIds(entry.civ, route.age, units, zero.ledger, FORMATION_CATALOG);
          expect(inferred, route.id).toEqual(ref.expected);
          expect(inferred.filter((id) => ref.terminals.has(id) || !ref.payable.has(id)), route.id).toEqual([]);
          if (explicit) {
            expect(explicit.length > 0 && new Set(explicit).size === explicit.length, route.id).toBe(true);
            expect(explicit.filter((id) => !ref.payable.has(id)), route.id).toEqual([]);
            for (const id of explicit) if (ref.terminals.has(id)) expect(researchAge(entry.civ, id, units), route.id).toBeLessThan(route.age);
          }
          const effectivePriorIds = explicit ?? ref.expected;
          const readiness = evaluateFormationReadiness({ civ: entry.civ, age: route.age, unitIds: units, ctx: FORMATION_CATALOG, priorTechIds: explicit });
          expectSameCost(readiness.upgradeFromZeroCost, zero.researchTotal);
          if (!effectivePriorIds.length) expect(readiness.continuation, route.id).toBeNull();
          else {
            const continued = evaluateArmyCost(FORMATION_CATALOG, { ...config, done: effectivePriorIds.map((id) => researchKey(id)) });
            expectSameCost(readiness.continuation?.remainingCost, continued.researchTotal, route.id);
          }
        }
      }
    }
    expect(groupCount).toBe(403);
    expect(trebuchetRoutes).toHaveLength(12);
  }, 90000);

  it('非帝王卡转兵文案合法性、反例与 101 个新增格评审归因锁定', () => {
    const unitMap = new Map<string, number>([
      ['重装骑射手', 474], ['重装骑士', 283], ['重装骆驼', 330], ['轻型骑兵', 546], ['劲弩手', 492], ['精锐掷矛手', 6],
      ['长枪', 358], ['游侠', 569], ['双手剑士', 473], ['冠军剑士', 567], ['长剑士', 77], ['长戟兵', 359],
      ['弩手', 24], ['骑士', 38], ['骆驼', 329], ['步弓', 4],
    ]);
    const pattern = new RegExp([...unitMap.keys()].join('|'), 'g');
    let checkedCards = 0;
    let checkedRefs = 0;
    const addedCells: string[] = [];
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age === 4) continue;
        checkedCards += 1;
        const next = effectiveGuidance(route, 'next');
        expect(next.length, route.id).toBeGreaterThan(0);
        for (const match of next.matchAll(pattern)) {
          checkedRefs += 1;
          expect(unitAvailable(FORMATION_CATALOG, entry.civ, unitMap.get(match[0])!, route.age + 1), `${entry.civ}/${route.id}/${match[0]}`).toBe(true);
        }
        if (route.candidate !== true && !LEGACY_FORMATION_ROUTE_IDS.has(route.id)) {
          addedCells.push(`${entry.civ}/${route.id}`);
          expect(route.reviewIssue ?? playbookFor(route)?.reviewIssue ?? 2176, route.id).toBe(2176);
        }
      }
    }
    expect(checkedCards).toBe(114);
    expect(checkedRefs).toBeGreaterThan(0);
    expect(addedCells).toHaveLength(101);
    expect(effectiveGuidance(findRouteOrThrow('Wei', 'wei-hussar-xianbei'), 'next')).not.toContain('重装骑射手');
    expect(effectiveGuidance(findRouteOrThrow('Wei', 'wei-hussar-xianbei'), 'next')).toContain('翼骑兵');
    expect(effectiveGuidance(findRouteOrThrow('Franks', 'franks-feudal-scouts'), 'next')).not.toContain('骆驼');
    expect(effectiveGuidance(findRouteOrThrow('Vikings', 'vikings-castle-crossbow-pikemen'), 'next')).not.toContain('长戟兵');
  });
});

describe('三时代代表路径、续升明示与分包查询契约', () => {
  it('不列颠、亚美尼亚、土耳其、阿兹特克与马普切代表路线精确锁定', async () => {
    const britImp = (await projectRoute('Britons', findRouteOrThrow('Britons', 'britons-imperial-arbalester-halberdier'))).view;
    expectExactCost((await projectRoute('Britons', findRouteOrThrow('Britons', 'britons-archer-progression'))).view.readiness.trainBatchCost, { Wood: 25, Gold: 45 });
    expectExactCost((await projectRoute('Britons', findRouteOrThrow('Britons', 'britons-castle-crossbow-pikeman'))).view.readiness.upgradeFromZeroCost, { Food: 335, Gold: 190 });
    expectExactCost(britImp.readiness.upgradeFromZeroCost, { Food: 1085, Gold: 1140 });
    expect(britImp.readiness.continuation).toEqual({ priorLabels: ['弩手', '长枪兵'], remainingCost: { Food: 750, Gold: 950 } });
    expect(britImp.readiness.upgradeContinuationNote).toBe('若已完成弩手、长枪兵升级，还需 750 食物 950 黄金。');
    expect(britImp.readiness.prerequisites.map((p) => p.id)).toEqual([100, 237, 197, 429]);
    expect(evaluateFormationReadiness({ civ: 'Britons', age: 4, unitIds: [492, 359], ctx: FORMATION_CATALOG, priorTechIds: [100, 197] }).continuation?.remainingCost).toEqual({ Food: 750, Gold: 950 });

    expect([unitAvailable(FORMATION_CATALOG, 'Armenians', 359, 3), unitAvailable(FORMATION_CATALOG, 'Armenians', 1802, 3), techAvailable(FORMATION_CATALOG, 'Armenians', 921, 3)]).toEqual([true, false, false]);
    const armImp = findRouteOrThrow('Armenians', 'armenians-composite-bowman-infantry');
    const armFirst = await projectRoute('Armenians', armImp, null);
    const armSecond = await projectRoute('Armenians', armImp, '567');
    expect([armFirst.view.presetUniqueTechs, armSecond.view.presetUniqueTechs]).toEqual([[], [{ techId: 921, label: '费雷特斯', href: '/tech/921?civ=Armenians' }]]);
    expect(decodeMixedDuel(new URL(`https://test.local${armFirst.batch.duel.href}`).searchParams).input.a.techs).not.toContain('921');
    expect(decodeMixedDuel(new URL(`https://test.local${armSecond.batch.duel.href}`).searchParams).input.a.techs).toContain('921');

    const turks = await projectRoute('Turks', findRouteOrThrow('Turks', 'turks-hussar-handcannon'));
    expect(turks.view.readiness.prerequisites.map((p) => [p.id, p.free])).toEqual([[254, true], [428, true], [47, true]]);
    expectExactCost(turks.view.readiness.upgradeFromZeroCost, {});
    expect(turks.view.readiness.productionHref).toContain('techs=47');
    expect(decodeProduction(new URL(`https://test.local${turks.batch.production.href}`).search).config.techs).toContain(47);

    const aztecCastle = formationRoutesForAge('Aztecs', 3);
    expect(aztecCastle.find((r) => r.id === 'aztecs-eagle-skirmisher')?.candidate).toBe(true);
    expect(aztecCastle.filter((r) => r.candidate !== true).map((r) => r.id)).toContain('aztecs-castle-crossbowmen');

    const mapImp = findRouteOrThrow('Mapuche', 'mapuche-imperial-bolas-hold');
    expect((await projectRoute('Mapuche', mapImp, '2568')).view.readiness.queues.map((q) => [q.unitId, q.buildingId])).toEqual([[2571, 87], [2568, 82]]);
    const mapSide = resolveMixedSide(SIM_CTX, CORE, { civ: 'Mapuche', age: '4', techs: [], rows: [{ uid: '2571', qty: '10' }, { uid: '359', qty: '10' }] }, 'a');
    for (const id of [1379, 1380]) expect(isPresetSelectableMixedTech(mapSide.techs.find((t) => t.t.id === id)!)).toBe(true);
  });

  it('勃艮第、鞑靼、波希米亚、翼骑兵、图皮与四条非目录前置链接锁定', async () => {
    expect(unitAvailable(FORMATION_CATALOG, 'Burgundians', 1699, 2)).toBe(true);
    expectExactCost(evaluateFormationReadiness({ civ: 'Burgundians', age: 2, unitIds: [1699], ctx: FORMATION_CATALOG }).trainBatchCost, { Food: 35, Gold: 25 });
    expect((await projectRoute('Tatars', findRouteOrThrow('Tatars', 'tatars-steppe-hca-zero-castle'))).view.presetUniqueTechs).toEqual([
      { techId: 687, label: '丝护甲', href: '/tech/687?civ=Tatars' },
    ]);
    const boh = (await projectRoute('Bohemians', findRouteOrThrow('Bohemians', 'bohemians-halberdier-arbalester-artillery'), '1709')).view;
    expectExactCost(boh.readiness.upgradeFromZeroCost, { Food: 2485, Gold: 2140 });
    expect(boh.readiness.prerequisites.map((p) => p.id).indexOf(47)).toBeLessThan(boh.readiness.prerequisites.map((p) => p.id).indexOf(787));
    for (const [civ, routeId] of [['Poles', 'poles-obuch-winged-hussar'], ['Lithuanians', 'lithuanians-winged-hussar-handcannon']] as const) {
      const winged = (await projectRoute(civ, findRouteOrThrow(civ, routeId))).view.readiness.prerequisites.find((p) => p.id === 786);
      expect([winged?.age, winged?.href]).toEqual([4, `/unit/1707?civ=${civ}`]);
    }
    const tupi = (await projectRoute('Tupi', findRouteOrThrow('Tupi', 'tupi-blackwood-halberdier'))).view;
    expect(tupi.readiness.queues.find((q) => q.unitId === 2581)?.trainCount).toBe(2);
    expectExactCost(tupi.readiness.trainBatchCost, { Food: 35, Wood: 65, Gold: 45 });
    for (const [civ, routeId, pick, techId, href, label, free] of [
      ['Incas', 'incas-champi-candidate', null, 1350, '/unit/2550?civ=Incas', '蔷琵斥候', true],
      ['Bengalis', 'bengalis-light-cav-ratha', null, 828, '/unit/1761?civ=Bengalis', '精锐战车', false],
      ['Goths', 'goths-huskarl-halberdier', '359', 365, '/unit/761?civ=Goths', '精锐近卫军', false],
      ['Sicilians', 'sicilians-serjeant-light-cavalry', null, 753, '/unit/1661?civ=Sicilians', '精锐萨金特卫兵', false],
    ] as const) {
      expect((await projectRoute(civ, findRouteOrThrow(civ, routeId), pick)).view.readiness.prerequisites.find((i) => i.id === techId)).toMatchObject({ href, label, free });
    }
  });

  it('续升明示条件差异口径、代表账本与跨组账外防回归', () => {
    for (const [civ, id] of [['Vikings', 'vikings-bogsveigar-arbalest-pikeman'], ['Saxons', 'saxons-mounted-crossbow-field'], ['Wu', 'wu-ranged-by-opponent']] as const) {
      expect(findRouteOrThrow(civ, id).priorTechs).toBeUndefined();
    }
    for (const [civ, id, units, labels, cost] of [
      ['Byzantines', 'byzantines-cataphract', [553, 359, 6], ['长枪兵', '精锐掷矛手'], { Food: 1500, Gold: 1400 }],
      ['Chinese', 'china-arbalest-zero-castle', [492, 359], ['弩手'], { Food: 773.5, Gold: 884 }],
      ['Mayans', 'mayans-arbalester-eagle-field', [492, 752], ['弩手'], { Food: 1450, Gold: 1050 }],
      ['Saracens', 'saracens-hussar-arbalester-zero-castle', [441, 492], ['弩手'], { Food: 1100, Gold: 1000 }],
      ['Burmese', 'burmese-champion-skirmisher', [567, 6], ['武士', '长剑士'], { Food: 850, Wood: 230, Gold: 580 }],
      ['Celts', 'celts-halberdier-siege-deathball', [359, 588], ['长枪兵'], { Food: 2550, Gold: 2100 }],
      ['Portuguese', 'portuguese-arbalest-halberdier-bbc', [492, 359, 36], ['弩手'], { Food: 1210, Gold: 1240 }],
    ] as const) {
      const r = findRouteOrThrow(civ, id);
      const res = evaluateFormationReadiness({ civ, age: r.age, unitIds: units, ctx: FORMATION_CATALOG, priorTechIds: r.priorTechs });
      expect(res.continuation?.priorLabels, id).toEqual([...labels]);
      expectSameCost(res.continuation?.remainingCost, cost, id);
    }
    for (const [civ, age, units, expected, cost] of [
      ['Armenians', 3, [77], [222], { Food: 150, Gold: 65 }],
      ['Bulgarians', 4, [473, 588], [257], { Food: 725, Gold: 1000 }],
      ['Bulgarians', 4, [473, 548], [96], { Food: 500 }],
      ['Celts', 4, [359, 588], [197, 257], { Food: 1750, Gold: 1600 }],
      ['Franks', 4, [569, 6], [209], { Food: 1300, Wood: 230, Gold: 880 }],
      ['Bohemians', 4, [359, 492, 1709], [47, 100, 197], { Food: 1850, Gold: 1750 }],
      ['Vikings', 4, [492, 358], [100], { Food: 610, Gold: 440 }],
      ['Vikings', 4, [492, 567], [100, 207], { Food: 1300, Gold: 800 }],
      ['Saxons', 4, [2701], [], null],
      ['Wu', 4, [6], [], null],
      ['Turks', 4, [441, 5, 36], [], null],
    ] as const) {
      const zero = evaluateArmyCost(FORMATION_CATALOG, zeroConfig(civ, age, units));
      expect(inferFormationPriorTechIds(civ, age, units, zero.ledger, FORMATION_CATALOG)).toEqual([...expected]);
      const res = evaluateFormationReadiness({ civ, age, unitIds: units, ctx: FORMATION_CATALOG });
      if (cost) expectSameCost(res.continuation?.remainingCost, cost);
      else expect(res.continuation).toBeNull();
    }
    const emptyOverride = evaluateFormationReadiness({ civ: 'Vikings', age: 4, unitIds: [492, 358], ctx: FORMATION_CATALOG, priorTechIds: [] });
    expectSameCost(emptyOverride.continuation?.remainingCost, { Food: 610, Gold: 440 });
  });

  it('分包静态图隔离与冻结只读查询契约', () => {
    const reachable = reachableFrom('src/features/formations/FormationsPage.tsx', buildStaticImportGraph());
    for (const f of ['src/domain/civFormations.ts', 'src/data/civFormations.ts', 'data/content/civ-formations.json', 'src/domain/armyCost.ts', 'src/domain/production.ts', 'src/domain/mixedFight.ts', 'src/domain/simulator.ts']) {
      expect(reachable.has(f), f).toBe(false);
    }
    const consumers = sourceFiles().flatMap((file: string) =>
      parseImports(file).filter((e: { typeOnly?: boolean; to?: string }) => !e.typeOnly && e.to === 'src/domain/civFormations.ts').map((e: { from: string }) => e.from),
    );
    expect(consumers).toEqual([
      'src/features/duel/logic/mixedSteadyLoad.ts',
      'src/features/formations/logic/formationsLoader.ts',
      'src/features/production/useProductionFormationOrigin.ts',
      'src/features/strategy/useLazyCivFormations.ts',
    ]);
    expect((parseImports(join(ROOT, 'src/features/duel/logic/mixedSteadyLoad.ts')) as { typeOnly?: boolean; to?: string; dynamic?: boolean }[]).every((e) => e.typeOnly || e.to !== 'src/domain/civFormations.ts' || e.dynamic)).toBe(true);
    expect((parseImports(join(ROOT, 'src/features/formations/logic/formationsLoader.ts')) as { to?: string; dynamic?: boolean }[]).some((e) => e.to === 'src/domain/civFormations.ts' && e.dynamic)).toBe(true);
    expect((parseImports(join(ROOT, 'src/features/production/useProductionFormationOrigin.ts')) as { to?: string; dynamic?: boolean }[]).every((e) => e.to !== 'src/domain/civFormations.ts' || e.dynamic)).toBe(true);
    expect((parseImports(join(ROOT, 'src/features/strategy/useLazyCivFormations.ts')) as { typeOnly?: boolean; to?: string; dynamic?: boolean }[]).every((e) => e.typeOnly || e.to !== 'src/domain/civFormations.ts' || e.dynamic)).toBe(true);

    const arm = findFormationRoute('Armenians', 'armenians-composite-bowman-infantry')!;
    expect(findFormationRoute('Armenians', 'britons-feudal-archer')).toBeUndefined();
    expect(resolveFormationPick(arm, [567])).toEqual({ ok: true, groupIndex: 1, units: [1802, 567] });
    expect(resolveFormationPick(arm, [1802, 567])).toEqual({ ok: false, reason: 'not-found' });
    expect(resolveFormationPick(arm, '')).toMatchObject({ ok: false, reason: 'blank' });
    expect(resolveFormationPick(findRouteOrThrow('Britons', 'britons-archer-progression'), [4])).toEqual({ ok: false, reason: 'no-choices' });
    expect(civEntryOrThrow('Turks').routes.every((r) => !routeAllUnits(r).includes(358))).toBe(true);
  });

  it('issue 2621: trialPopQuery 边界、主/整队时间分离阻断泄漏与 allocateFormationPop maxPop=210', () => {
    expect(parseTrialPopParam(new URLSearchParams(''))).toEqual({ kind: 'absent' });
    expect(parseTrialPopParam(new URLSearchParams('n=30'))).toEqual({ kind: 'valid', total: 30 });
    expect(parseTrialPopParam(new URLSearchParams('n='))).toMatchObject({ kind: 'invalid', reason: 'blank' });
    expect(parseTrialPopParam(new URLSearchParams('n=30&n=40'))).toMatchObject({ kind: 'invalid', reason: 'duplicate' });
    expect(parseTrialPopParam(new URLSearchParams('n=abc'))).toMatchObject({ kind: 'invalid', reason: 'invalid-format' });
    expect(parseTrialPopParam(new URLSearchParams('n=201'))).toMatchObject({ kind: 'invalid', reason: 'out-of-range' });

    const frRoute = findRouteOrThrow('Franks', 'franks-paladin-skirmisher');
    const frRelicBlocked = projectFormationBatch({
      civ: 'Franks', route: frRoute, effectiveUnitIds: [569, 6], activePick: '', catalog: FORMATION_CATALOG,
      steadyQuery: { kind: 'valid', values: { ...defaultFormationSteadyValues(false), relics: 2 } },
      trialPopQuery: { kind: 'valid', total: 30 },
      relicBlocked: true,
    });
    expect([frRelicBlocked.mainResultUsable, frRelicBlocked.wholeArmyRebuildTimeUsable, frRelicBlocked.evaluation.total, frRelicBlocked.evaluation.rows, frRelicBlocked.evaluation.totals]).toEqual([false, false, 0, null, null]);
    expect(frRelicBlocked.manualTrial?.status).toBe('ready');
    expect(frRelicBlocked.manualTrial?.duel?.aTechIds.length).toBe(13);

    const gRoute = findRouteOrThrow('Goths', 'goths-huskarl-halberdier');
    const gLocked = projectFormationBatch({
      civ: 'Goths', route: gRoute, effectiveUnitIds: [761, 359], activePick: '', catalog: FORMATION_CATALOG,
      steadyQuery: { kind: 'valid', values: defaultFormationSteadyValues(false) },
      trialPopQuery: { kind: 'valid', total: 30 },
    });
    expect([gLocked.mainResultUsable, gLocked.evaluation.rows, gLocked.manualTrial?.status]).toEqual([false, null, 'unlock-required']);

    const gZeroGold = findRouteOrThrow('Goths', 'goths-halberdier-skirmisher-zero-gold');
    const gPaused = projectFormationBatch({
      civ: 'Goths', route: gZeroGold, effectiveUnitIds: [359, 6], activePick: '', catalog: FORMATION_CATALOG,
      queueQuery: { kind: 'explicit', rows: [{ unit: 359, building: 12, count: 0 }, { unit: 6, building: 87, count: 1 }] },
      steadyQuery: { kind: 'valid', values: { ...defaultFormationSteadyValues(true), mode: 'bldg' } },
      trialPopQuery: { kind: 'valid', total: 30 },
    });
    expect([gPaused.mainResultUsable, gPaused.wholeArmyRebuildTimeUsable, gPaused.evaluation.total]).toEqual([true, false, 201]);

    const tupiRoute = findRouteOrThrow('Tupi', 'tupi-blackwood-halberdier');
    const tupiProj = projectFormationBatch({
      civ: 'Tupi', route: tupiRoute, effectiveUnitIds: [2581, 359], activePick: '', catalog: FORMATION_CATALOG,
      steadyQuery: { kind: 'valid', values: defaultFormationSteadyValues(false) },
      trialPopQuery: { kind: 'valid', total: 150 },
    });
    expect([tupiProj.duel.aFieldTotal, tupiProj.manualTrial?.duel?.aFieldTotal]).toEqual([156, 225]);

    const rows = [{ unitId: 359, unitZh: '长戟兵' }, { unitId: 6, unitZh: '精锐掷矛手' }];
    expect(allocateFormationPop(4, 201, rows).ok).toBe(false);
    expect(allocateFormationPop(4, 201, rows, { maxPop: 210 }).ok).toBe(true);
    expect(allocateFormationPop(4, 210, rows, { maxPop: 210 }).ok).toBe(true);
    expect(allocateFormationPop(4, 211, rows, { maxPop: 210 }).ok).toBe(false);
  });
});
