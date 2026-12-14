import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT, sourceFiles } from '../../scripts/check-layers.mjs';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { civFormationContent } from '../../src/data/civFormations';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import {
  findFormationRoute,
  formationRoutesForAge,
  projectFormationReadiness,
  projectFormationRoute,
  resolveFormationPick,
  type CivFormationRoute,
  type FormationCatalog,
  type FormationRouteView,
} from '../../src/domain/civFormations';
import { parseUpgradeSide } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { mixedFighterError } from '../../src/domain/mixedFight';
import { calculateProduction, decodeProduction, productionBuildings } from '../../src/domain/production';
import { makeSimContext } from '../../src/domain/simulator';
import { techAvailable, unitAvailable } from '../../src/domain/unitAvailability';
import type { Cost, Trees } from '../../src/domain/types';
import { resolve } from '../../src/features/duel/logic/duelSide';
import { isPresetSelectableMixedTech, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const AGES = [2, 3, 4] as const;
const TREBUCHET = 331;
let trees: Trees;
let catalog: FormationCatalog;
let simCtx: ReturnType<typeof makeSimContext>;

beforeAll(async () => {
  trees = await loadTrees();
  catalog = { core: CORE, trees };
  simCtx = makeSimContext(CORE.techs, trees);
});

const unique = (ids: readonly number[]) => [...new Set(ids)];
const routeGroupPicks = (route: CivFormationRoute): (string | null)[] => route.units.choices?.map((group) => group.join('.')) ?? [null];
const routeGroupUnits = (route: CivFormationRoute, groupIndex: number) => unique([...route.units.core, ...(route.units.choices?.[groupIndex] ?? [])]);
const routeAllUnits = (route: CivFormationRoute) => unique([...route.units.core, ...(route.units.choices ?? []).flat()]);
const combatUnits = (units: readonly number[]) => {
  const withoutTrebuchet = units.filter((id) => id !== TREBUCHET);
  return withoutTrebuchet.length ? withoutTrebuchet : [...units];
};
const costText = (cost: Cost | null) => Object.entries(cost ?? {}).filter(([, value]) => (value ?? 0) > 0);

function expectCost(actual: Cost | null, expected: Cost, label: string) {
  expect(actual, label).toEqual(expected);
  expect(
    costText(actual).every(([, value]) => (value ?? 0) > 0),
    `${label} 不写入零值资源`,
  ).toBe(true);
}

function expectPrerequisiteLinks(civ: string, view: FormationRouteView) {
  for (const prereq of view.readiness.prerequisites) {
    const label = `${view.route.id} 前置 ${prereq.id}`;
    expect(prereq.key, label).toBe(`t:${prereq.id}`);
    expect(prereq.techId, label).toBe(prereq.id);
    expect(prereq.label, label).not.toMatch(/^(?:升级|启用)：/);
    const match = prereq.href.match(/^\/(tech|unit)\/(\d+)\?civ=([^&]+)$/);
    expect(match, `${label} 链接必须落在单位或科技资料页`).toBeTruthy();
    const [, kind, rawId, rawCiv] = match!;
    expect(decodeURIComponent(rawCiv!)).toBe(civ);
    const id = Number(rawId);
    if (kind === 'tech') {
      expect(CORE.techById[id]?.civs.includes(civ), `${label} 科技目标存在且属于 ${civ}`).toBe(true);
    } else {
      expect(CORE.unitById[id]?.civs.includes(civ), `${label} 单位目标存在且属于 ${civ}`).toBe(true);
    }
  }
}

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

function expectTopologicalPrerequisites(view: FormationRouteView) {
  const ids = new Set(view.readiness.prerequisites.map((prereq) => prereq.id));
  const positions = new Map(view.readiness.prerequisites.map((prereq, index) => [prereq.id, index] as const));
  for (const prereq of view.readiness.prerequisites) {
    for (const dep of directLedgerDependencies(prereq.id, ids)) {
      expect(positions.get(dep), `${view.route.id} 前置 ${dep} 必须排在 ${prereq.id} 前`).toBeLessThan(positions.get(prereq.id)!);
    }
  }
}

function expectDuelLink(civ: string, route: CivFormationRoute, units: readonly number[], view: FormationRouteView) {
  expect(view.duelHref, `${route.id} 必须有有效 PK 链接`).toBeTruthy();
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  const combat = combatUnits(units);
  if (combat.length === 1) {
    expect(params.get('m'), route.id).toBe('r');
    for (const key of ['a', 'b'] as const) {
      const side = parseUpgradeSide(params.get(key));
      expect(side, `${route.id} ${key} 侧严格解码`).toBeTruthy();
      expect(side!.age, `${route.id} ${key} 侧时代`).toBe(route.age);
      const state = resolve(simCtx, CORE.unitById, side!, side!.uid);
      expect('unavail' in state, `${route.id} ${key} 侧可解析`).toBe(false);
      if (!('unavail' in state)) expect(mixedFighterError(state.F), `${route.id} ${key} 侧战斗模型`).toBeNull();
    }
    expect(params.get('a')!.split('.')[0], route.id).toBe(String(combat[0]));
    expect(params.get('a')!.split('.')[1], route.id).toBe(civ);
    return;
  }
  expect(params.get('m'), route.id).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors, `${route.id} 混编链接解码`).toEqual([]);
  expect(decoded.input.a.civ, route.id).toBe(civ);
  expect(decoded.input.a.age, route.id).toBe(String(route.age));
  expect(decoded.input.a.rows, `${route.id} 混编行序与数量`).toEqual(combat.map((uid) => ({ uid: String(uid), qty: '10' })));
  expect(resolveMixedSide(simCtx, CORE, decoded.input.a, 'a').errors, `${route.id} 我方混编解析`).toEqual([]);
  expect(resolveMixedSide(simCtx, CORE, decoded.input.b, 'b').errors, `${route.id} 示例对手混编解析`).toEqual([]);
}

function expectProductionLink(civ: string, route: CivFormationRoute, units: readonly number[], view: FormationRouteView) {
  expect(view.productionHref, `${route.id} 必须有生产链接`).toBeTruthy();
  const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
  expect(decoded.errors, `${route.id} 生产链接解码`).toEqual([]);
  expect(decoded.config.civ, route.id).toBe(civ);
  expect(decoded.config.age, route.id).toBe(route.age);
  expect(decoded.config.rows, `${route.id} 生产行序与批量`).toEqual(
    units.map((unit) => ({ unit, building: view.readiness.queues.find((queue) => queue.unitId === unit)?.buildingId, count: '1' })),
  );
  for (const row of decoded.config.rows) {
    const unit = CORE.unitById[row.unit];
    expect(unit, `${route.id} 生产单位 ${row.unit}`).toBeTruthy();
    expect(productionBuildings(catalog, decoded.config, unit!), `${route.id} 生产建筑 ${row.building}`).toContain(row.building);
  }
  expect(calculateProduction(catalog, decoded.config).errors, `${route.id} 生产实算`).toEqual([]);
}

async function projection(civ: string, route: CivFormationRoute, pick: string | null) {
  const view = await projectFormationRoute(civ, route, catalog, { pick });
  expect(view, `${civ}/${route.id}/${pick ?? '默认'} 投影`).toBeTruthy();
  return view!;
}

function buildImportGraph(): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const file of sourceFiles()) {
    for (const edge of parseImports(file)) {
      if (!edge.to || edge.typeOnly || edge.dynamic) continue;
      let list = adj.get(edge.from);
      if (!list) {
        list = [];
        adj.set(edge.from, list);
      }
      list.push(edge.to);
    }
  }
  return adj;
}

function reachableFrom(entry: string, adj: Map<string, string[]>): Set<string> {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head]!;
    for (const next of adj.get(current) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

describe('三时代阵容全量合法性与双向链接', () => {
  it('每个文明三个时代都有至少一条正式主路线，候选不占正式格', () => {
    expect(civFormationContent).toHaveLength(56);
    let formalCells = 0;
    for (const entry of civFormationContent) {
      for (const age of AGES) {
        const routes = formationRoutesForAge(entry.civ, age);
        expect(
          routes.every((route) => route.age === age),
          `${entry.civ} 时代 ${age} 查询过滤`,
        ).toBe(true);
        expect(
          routes.some((route) => route.candidate !== true),
          `${entry.civ} 时代 ${age} 正式格`,
        ).toBe(true);
        formalCells += routes.some((route) => route.candidate !== true) ? 1 : 0;
      }
    }
    expect(formalCells).toBe(168);
    expect(
      civFormationContent
        .flatMap((entry) => entry.routes)
        .filter((route) => route.candidate === true)
        .map((route) => route.id),
    ).toEqual([
      'saxons-arbalester-guard',
      'vietnamese-halberdier-rattan',
      'poles-obuch-arbalest',
      'aztecs-eagle-skirmisher',
      'incas-champi-candidate',
      'japanese-champion-arbalester',
      'shu-arbalester-anti-cavalry',
      'persians-halberdier-crossbow-savar-hand-cannon',
      'gurjaras-camel-elephant-archer',
    ]);
  });

  it('全部 286 个组合单位时代合法、投影就绪、前置链接与双工具解码零缺项', async () => {
    let groupCount = 0;
    const trebuchetRoutes: string[] = [];
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        const allUnits = routeAllUnits(route);
        expect(allUnits, route.id).not.toContain(1260);
        if (entry.civ === 'Turks') for (const banned of [358, 359, 6]) expect(allUnits, route.id).not.toContain(banned);
        for (const uid of allUnits) {
          expect(unitAvailable(catalog, entry.civ, uid, route.age), `${route.id} 单位 ${uid} 在时代 ${route.age} 可用`).toBe(true);
        }
        const picks = routeGroupPicks(route);
        for (const [groupIndex, pick] of picks.entries()) {
          groupCount += 1;
          const units = routeGroupUnits(route, groupIndex);
          if (route.units.choices?.length) {
            const resolved = resolveFormationPick(
              route,
              units.filter((id) => !route.units.core.includes(id)),
            );
            expect(resolved.ok, `${route.id} 数值 pick 契约`).toBe(true);
          }
          const view = await projection(entry.civ, route, pick);
          expect(view.unavailable, route.id).toBe(false);
          expect(view.readiness.status, route.id).toBe('ready');
          if (route.priorTechs?.length) {
            const closure = new Set(view.readiness.prerequisites.filter((prereq) => !prereq.free).map((prereq) => prereq.id));
            expect(
              route.priorTechs.every((id) => closure.has(id)),
              `${route.id} priorTechs 位于当前合法组的付费闭包`,
            ).toBe(true);
          }
          expect(view.readiness.trainBatchCost, route.id).not.toBeNull();
          expect(view.readiness.upgradeFromZeroCost, route.id).not.toBeNull();
          expect(
            view.readiness.queues.map((queue) => queue.unitId),
            route.id,
          ).toEqual(units);
          expect(
            view.readiness.queues.every((queue) => queue.trainCount >= 1),
            route.id,
          ).toBe(true);
          for (const queue of view.readiness.queues) {
            expect(queue.unit.href).toBe(`/unit/${queue.unitId}?civ=${entry.civ}`);
            expect(queue.building.href).toBe(`/building/${queue.buildingId}?civ=${entry.civ}`);
          }
          expectPrerequisiteLinks(entry.civ, view);
          expectTopologicalPrerequisites(view);
          expectDuelLink(entry.civ, route, units, view);
          expectProductionLink(entry.civ, route, units, view);
          expect(view.guidance.when.length, route.id).toBeGreaterThan(0);
          expect(view.guidance.keepOrStop.length, route.id).toBeGreaterThan(0);
          expect(view.guidance.next.length, route.id).toBeGreaterThan(0);
          expect(view.guidance.nextLabel, route.id).toBe(route.age === 2 ? '到城堡时代后' : route.age === 3 ? '到帝王时代后' : '换兵前再看');
          expect(view.guidance.reviewIssue, route.id).toBeGreaterThan(0);
          if (units.includes(TREBUCHET)) {
            trebuchetRoutes.push(`${route.id}/${pick ?? '默认'}`);
            expect(view.duelHref, route.id).not.toContain('333');
            expect(view.duelHref, route.id).not.toContain('%22331%22');
            expect(
              view.readiness.queues.some((queue) => queue.unitId === TREBUCHET),
              route.id,
            ).toBe(true);
          }
        }
      }
    }
    expect(groupCount).toBe(286);
    expect(trebuchetRoutes).toHaveLength(7);
  }, 90000);

  it('内容体积、跨代文案去重与禁用词守门', () => {
    const size = readFileSync('data/content/civ-formations.json').byteLength + readFileSync('data/content/civ-formation-playbooks.json').byteLength;
    expect(size).toBeLessThanOrEqual(451924);
    const forbidden = /团战|队友|盟友|排位|天梯|胜率|胜率|2v2|3v3|4v4|群局|多人/i;
    for (const entry of civFormationContent) {
      const seen = new Set<string>();
      for (const route of entry.routes) {
        const viewGuidanceKey = [route.when, route.keepOrStop, route.next].join('\u0000');
        if (route.when || route.keepOrStop || route.next) {
          expect(seen.has(viewGuidanceKey), `${entry.civ} ${route.id} 跨代文案不得复制`).toBe(false);
          seen.add(viewGuidanceKey);
        }
        expect(JSON.stringify(route), route.id).not.toMatch(forbidden);
      }
    }
  });
});

describe('三时代代表路径精确锁定', () => {
  it('不列颠三代推进的费用、队列、前置拓扑与条件续升精确一致', async () => {
    const feudal = findFormationRoute('Britons', 'britons-archer-progression')!;
    const castle = findFormationRoute('Britons', 'britons-castle-crossbow-pikeman')!;
    const imperial = findFormationRoute('Britons', 'britons-imperial-arbalester-halberdier')!;
    expect(routeAllUnits(feudal)).toEqual([4]);
    expect(routeAllUnits(castle)).toEqual([24, 358]);
    expect(routeAllUnits(imperial)).toEqual([492, 359]);
    for (const route of [feudal, castle, imperial]) expect(routeAllUnits(route)).not.toEqual(expect.arrayContaining([8, 530, TREBUCHET]));

    const feudalView = await projection('Britons', feudal, null);
    expect(feudalView.readiness.queues.map((queue) => [queue.unitId, queue.buildingId])).toEqual([[4, 87]]);
    expectCost(feudalView.readiness.trainBatchCost, { Wood: 25, Gold: 45 }, '不列颠封建训练费');
    expectCost(feudalView.readiness.upgradeFromZeroCost, {}, '不列颠封建升级费');
    expect(feudalView.readiness.prerequisites).toEqual([]);

    const castleView = await projection('Britons', castle, null);
    expect(castleView.readiness.queues.map((queue) => [queue.unitId, queue.buildingId])).toEqual([
      [24, 87],
      [358, 12],
    ]);
    expectCost(castleView.readiness.upgradeFromZeroCost, { Food: 335, Gold: 190 }, '不列颠城堡从零升级');
    expect(castleView.readiness.continuation).toBeNull();

    const imperialView = await projection('Britons', imperial, null);
    expect(imperialView.readiness.queues.map((queue) => [queue.unitId, queue.buildingId])).toEqual([
      [492, 87],
      [359, 12],
    ]);
    expectCost(imperialView.readiness.upgradeFromZeroCost, { Food: 1085, Gold: 1140 }, '不列颠帝王从零升级');
    expect(imperialView.readiness.continuation).toEqual({ priorLabels: ['弩手', '长枪兵'], remainingCost: { Food: 750, Gold: 950 } });
    expect(imperialView.readiness.upgradeContinuationNote).toBe('若已完成弩手、长枪兵升级，还需 750 食物 950 黄金。');
    expect(imperialView.readiness.prerequisites.map((prereq) => prereq.id)).toEqual([100, 237, 197, 429]);

    const independent = await projectFormationReadiness('Britons', 4, [492, 359], catalog, { priorTechs: [100, 197] });
    expect(independent.continuation?.remainingCost).toEqual({ Food: 750, Gold: 950 });
  });

  it('亚美尼亚提前解锁边界、帝王切组独立重算与费雷特斯明示精确一致', async () => {
    expect(unitAvailable(catalog, 'Armenians', 359, 3)).toBe(true);
    expect(unitAvailable(catalog, 'Armenians', 567, 3)).toBe(true);
    expect(unitAvailable(catalog, 'Armenians', 1800, 3)).toBe(true);
    expect(unitAvailable(catalog, 'Armenians', 1802, 3)).toBe(false);
    expect(techAvailable(catalog, 'Armenians', 921, 3)).toBe(false);

    const feudal = findFormationRoute('Armenians', 'armenians-feudal-men-at-arms')!;
    const feudalView = await projection('Armenians', feudal, null);
    expect(feudalView.activeUnits.map((unit) => unit.id)).toEqual([75]);
    expectCost(feudalView.readiness.upgradeFromZeroCost, { Food: 100, Gold: 40 }, '亚美尼亚封建武士升级');
    const castle = findFormationRoute('Armenians', 'armenians-castle-long-swordsmen')!;
    const castleView = await projection('Armenians', castle, null);
    expect(castleView.activeUnits.map((unit) => unit.id)).toEqual([77]);
    expectCost(castleView.readiness.upgradeFromZeroCost, { Food: 250, Gold: 105 }, '亚美尼亚城堡从零升级');
    expect(castleView.readiness.continuation).toEqual({ priorLabels: ['武士'], remainingCost: { Food: 150, Gold: 65 } });
    expect(castleView.readiness.upgradeContinuationNote).toBe('若已完成武士升级，还需 150 食物 65 黄金。');

    const imperial = findFormationRoute('Armenians', 'armenians-composite-bowman-infantry')!;
    const first = await projection('Armenians', imperial, null);
    expect(first.activeUnits.map((unit) => unit.id)).toEqual([1802, 359]);
    expect(first.presetUniqueTechs).toEqual([]);
    expect(first.readiness.presetUniqueTechs).toEqual([]);
    const firstDuel = decodeMixedDuel(new URL(`https://test.local${first.duelHref}`).searchParams);
    expect(firstDuel.input.a.techs).not.toContain('921');

    const second = await projection('Armenians', imperial, '567');
    expect(second.activeUnits.map((unit) => unit.id)).toEqual([1802, 567]);
    expect(second.presetUniqueTechs).toEqual([{ techId: 921, label: '费雷特斯', href: '/tech/921?civ=Armenians' }]);
    expect(second.readiness.presetUniqueTechs).toEqual(second.presetUniqueTechs);
    const secondDuel = decodeMixedDuel(new URL(`https://test.local${second.duelHref}`).searchParams);
    expect(secondDuel.input.a.rows).toEqual([
      { uid: '1802', qty: '10' },
      { uid: '567', qty: '10' },
    ]);
    expect(secondDuel.input.a.techs).toContain('921');

    const backToFirst = await projection('Armenians', imperial, null);
    expect(backToFirst.presetUniqueTechs).toEqual([]);
    expect(decodeMixedDuel(new URL(`https://test.local${backToFirst.duelHref}`).searchParams).input.a.techs).not.toContain('921');
  });

  it('土耳其禁用单位、免费前置与零升级费精确一致', async () => {
    const entry = civFormationContent.find((item) => item.civ === 'Turks')!;
    for (const route of entry.routes) for (const banned of [358, 359, 6]) expect(routeAllUnits(route), route.id).not.toContain(banned);
    const route = findFormationRoute('Turks', 'turks-hussar-handcannon')!;
    const view = await projection('Turks', route, null);
    expect(view.activeUnits.map((unit) => unit.id)).toEqual([441, 5, 36]);
    expect(view.readiness.queues.map((queue) => [queue.unitId, queue.buildingId])).toEqual([
      [441, 101],
      [5, 87],
      [36, 49],
    ]);
    expect(view.readiness.prerequisites.map((prereq) => [prereq.id, prereq.free])).toEqual([
      [254, true],
      [428, true],
      [47, true],
    ]);
    expectCost(view.readiness.upgradeFromZeroCost, {}, '土耳其帝王升级费');
    expect(view.readiness.continuation).toBeNull();
    expect(view.productionHref).toContain('techs=47');
  });

  it('阿兹特克城堡正式主路与候选共存，候选在内存缺档夹具中不占主位', () => {
    const castleRoutes = formationRoutesForAge('Aztecs', 3);
    expect(castleRoutes.find((route) => route.id === 'aztecs-castle-crossbowmen')?.candidate).not.toBe(true);
    expect(castleRoutes.find((route) => route.id === 'aztecs-eagle-skirmisher')?.candidate).toBe(true);
    const formal = castleRoutes.filter((route) => route.candidate !== true);
    expect(formal.map((route) => route.id)).toContain('aztecs-castle-crossbowmen');
    const withoutProposal = castleRoutes.filter((route) => route.id !== 'aztecs-castle-crossbowmen');
    expect(withoutProposal.some((route) => route.candidate !== true)).toBe(false);
    expect(withoutProposal.some((route) => route.candidate === true)).toBe(true);
  });

  it('马普切保序、帝王双组训练地点与 1379/1380 独立边界精确一致', async () => {
    expect(
      formationRoutesForAge('Mapuche', 3)
        .filter((route) => route.candidate !== true)
        .map((route) => [route.id, route.units.core]),
    ).toEqual([
      ['mapuche-kona-bolas', [2566, 2569]],
      ['mapuche-kona-slinger', [2566, 185]],
    ]);
    const imperialFormal = formationRoutesForAge('Mapuche', 4).filter((route) => route.candidate !== true);
    expect(imperialFormal.map((route) => route.id)).toEqual(['mapuche-imperial-bolas-hold']);
    const route = imperialFormal[0]!;
    const first = await projection('Mapuche', route, null);
    expect(first.activeUnits.map((unit) => unit.id)).toEqual([2571, 359]);
    expect(first.readiness.queues.map((queue) => [queue.unitId, queue.buildingId])).toEqual([
      [2571, 87],
      [359, 12],
    ]);
    const firstDuel = decodeMixedDuel(new URL(`https://test.local${first.duelHref}`).searchParams);
    expect(firstDuel.input.a.techs).not.toContain('1379');
    expect(firstDuel.input.a.techs).not.toContain('1380');

    const second = await projection('Mapuche', route, '2568');
    expect(second.activeUnits.map((unit) => unit.id)).toEqual([2571, 2568]);
    expect(second.readiness.queues.map((queue) => [queue.unitId, queue.buildingId])).toEqual([
      [2571, 87],
      [2568, 82],
    ]);
    const side = resolveMixedSide(
      simCtx,
      CORE,
      {
        civ: 'Mapuche',
        age: '4',
        techs: [],
        rows: [
          { uid: '2571', qty: '10' },
          { uid: '359', qty: '10' },
        ],
      },
      'a',
    );
    expect(side.errors).toEqual([]);
    for (const id of [1379, 1380]) {
      const option = side.techs.find((item) => item.t.id === id);
      expect(option, `马普切科技 ${id} 可选项`).toBeTruthy();
      expect(isPresetSelectableMixedTech(option!), `马普切科技 ${id} 预设可选`).toBe(true);
    }
    const single1380 = resolveMixedSide(
      simCtx,
      CORE,
      {
        civ: 'Mapuche',
        age: '4',
        techs: ['1380'],
        rows: [
          { uid: '2571', qty: '10' },
          { uid: '359', qty: '10' },
        ],
      },
      'a',
    );
    expect(single1380.errors).toEqual([]);
    expect(single1380.techs.find((item) => item.t.id === 1379)).toBeTruthy();
  });

  it('勃艮第弗拉芒民兵封建可训且仅作有金防守补充', async () => {
    expect(unitAvailable(catalog, 'Burgundians', 1699, 2)).toBe(true);
    const readiness = await projectFormationReadiness('Burgundians', 2, [1699], catalog);
    expect(readiness.status).toBe('ready');
    expect(readiness.queues.map((queue) => [queue.unitId, queue.buildingId])).toEqual([[1699, 12]]);
    expectCost(readiness.trainBatchCost, { Food: 35, Gold: 25 }, '弗拉芒民兵单批');
    const route = findFormationRoute('Burgundians', 'burgundians-feudal-scouts')!;
    expect(route.civNote).toContain('35 食 25 金');
    expect(route.civNote).toContain('不替代零金长矛兵');
    expect(route.weakness).toContain('不能当作零金反骑替代');
  });

  it('鞑靼无城堡线明示丝护甲且波希米亚隐藏前置拓扑与翼骑兵时代精确一致', async () => {
    const tatars = findFormationRoute('Tatars', 'tatars-steppe-hca-zero-castle')!;
    const tatarsView = await projection('Tatars', tatars, null);
    expect(tatarsView.presetUniqueTechs).toEqual([{ techId: 687, label: '丝护甲', href: '/tech/687?civ=Tatars' }]);

    const bohemians = findFormationRoute('Bohemians', 'bohemians-halberdier-arbalester-artillery')!;
    const bohemiansView = await projection('Bohemians', bohemians, '1709');
    expect(bohemiansView.activeUnits.map((unit) => unit.id)).toEqual([359, 492, 1709]);
    expectCost(bohemiansView.readiness.upgradeFromZeroCost, { Food: 2485, Gold: 2140 }, '波希米亚帝王从零升级');
    const bohemiansIds = bohemiansView.readiness.prerequisites.map((prereq) => prereq.id);
    expect(bohemiansIds.indexOf(47)).toBeGreaterThanOrEqual(0);
    expect(bohemiansIds.indexOf(47)).toBeLessThan(bohemiansIds.indexOf(787));
    expect(bohemiansView.readiness.prerequisites.find((prereq) => prereq.id === 47)?.age).toBe(3);
    expect(bohemiansView.readiness.prerequisites.find((prereq) => prereq.id === 787)?.age).toBe(4);
    expect(bohemiansView.readiness.continuation?.priorLabels).toContain('化学');

    for (const [civ, routeId] of [
      ['Poles', 'poles-obuch-winged-hussar'],
      ['Lithuanians', 'lithuanians-winged-hussar-handcannon'],
    ] as const) {
      const route = findFormationRoute(civ, routeId)!;
      const view = await projection(civ, route, null);
      const winged = view.readiness.prerequisites.find((prereq) => prereq.id === 786);
      expect(winged?.age, `${civ} 翼骑兵研究时代`).toBe(4);
      expect(winged?.href).toBe(`/unit/1707?civ=${civ}`);
    }
  });

  it('图皮整批计费与四条非目录前置安全链接精确一致', async () => {
    const tupi = findFormationRoute('Tupi', 'tupi-blackwood-halberdier')!;
    const tupiView = await projection('Tupi', tupi, null);
    expect(tupiView.readiness.status).toBe('ready');
    expect(tupiView.readiness.queues.find((queue) => queue.unitId === 2581)?.trainCount).toBe(2);
    expectCost(tupiView.readiness.trainBatchCost, { Food: 35, Wood: 65, Gold: 45 }, '图皮各训一批');

    const cases = [
      ['Incas', 'incas-champi-candidate', null, 1350, '/unit/2550?civ=Incas', '蔷琵斥候', true],
      ['Bengalis', 'bengalis-light-cav-ratha', null, 828, '/unit/1761?civ=Bengalis', '精锐战车', false],
      ['Goths', 'goths-huskarl-halberdier', '359', 365, '/unit/761?civ=Goths', '精锐近卫军', false],
      ['Sicilians', 'sicilians-serjeant-light-cavalry', null, 753, '/unit/1661?civ=Sicilians', '精锐萨金特卫兵', false],
    ] as const;
    for (const [civ, routeId, pick, techId, href, label, free] of cases) {
      const route = findFormationRoute(civ, routeId)!;
      const view = await projection(civ, route, pick);
      const prereq = view.readiness.prerequisites.find((item) => item.id === techId);
      expect(prereq, `${routeId} 前置 ${techId}`).toMatchObject({ href, label, free });
    }
  });
});

describe('三时代分包隔离与只读查询契约', () => {
  it('FormationsPage 静态运行图零直达内容与重计算器，唯一动态入口保持单一', () => {
    const adj = buildImportGraph();
    const reachable = reachableFrom('src/features/formations/FormationsPage.tsx', adj);
    for (const forbidden of [
      'src/domain/civFormations.ts',
      'src/data/civFormations.ts',
      'data/content/civ-formations.json',
      'data/content/civ-formation-playbooks.json',
      'src/domain/armyCost.ts',
      'src/data/armyResearch.ts',
      'data/game/army_research.json',
      'src/domain/production.ts',
      'src/domain/mixedFight.ts',
      'src/domain/duelFighter.ts',
      'src/domain/simulator.ts',
    ]) {
      expect(reachable.has(forbidden), `FormationsPage 静态图不得直达 ${forbidden}`).toBe(false);
    }
    const runtimeConsumers: string[] = [];
    for (const file of sourceFiles()) {
      for (const edge of parseImports(file)) {
        if (!edge.typeOnly && edge.to === 'src/domain/civFormations.ts') runtimeConsumers.push(edge.from);
      }
    }
    expect(runtimeConsumers).toEqual(['src/features/formations/logic/formationsLoader.ts']);
    const loaderEdges = parseImports(join(ROOT, 'src/features/formations/logic/formationsLoader.ts')) as { to?: string; dynamic?: boolean }[];
    expect(loaderEdges.some((edge) => edge.to === 'src/domain/civFormations.ts' && edge.dynamic)).toBe(true);
  });

  it('冻结查询入口按真实路由、时代与完整数值组解析且绝不静默纠错', () => {
    const route = findFormationRoute('Armenians', 'armenians-composite-bowman-infantry');
    expect(route?.id).toBe('armenians-composite-bowman-infantry');
    expect(findFormationRoute('Armenians', 'britons-feudal-archer')).toBeUndefined();
    expect(formationRoutesForAge('Armenians', 4).map((item) => item.id)).toContain('armenians-composite-bowman-infantry');
    expect(resolveFormationPick(route!, [567])).toEqual({ ok: true, groupIndex: 1, units: [1802, 567] });
    expect(resolveFormationPick(route!, [359])).toEqual({ ok: true, groupIndex: 0, units: [1802, 359] });
    expect(resolveFormationPick(route!, [1802, 567])).toEqual({ ok: false, reason: 'not-found' });
    expect(resolveFormationPick(route!, [567, 567])).toEqual({ ok: false, reason: 'not-found' });
    expect(resolveFormationPick(route!, '1709.36')).toMatchObject({ ok: false, reason: 'not-found' });
    expect(resolveFormationPick(route!, '')).toMatchObject({ ok: false, reason: 'blank' });
    const noChoices = findFormationRoute('Britons', 'britons-archer-progression')!;
    expect(resolveFormationPick(noChoices, [4])).toEqual({ ok: false, reason: 'no-choices' });
  });
});
