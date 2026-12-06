import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { calculateSpatialRouteTravelTime, calculateTravelTime, createMapAnalysisContext, type MapAnalysisContext } from '../../src/domain/mapAnalysis';
import type { MapMatchSize, MapPlayerRole, MapSpatialRoute } from '../../src/domain/mapModelTypes';
import {
  defaultRoleForMatchSize,
  generateRingTopologySlots,
  getAvailableRolesForMatchSize,
  getSpatialRoute,
  getSpatialRoutes,
  hasRoleChoiceForMatchSize,
  isMapMatchSize,
  isMapPlayerRole,
  MAP_MATCH_SIZES,
  MAP_RANKED_SIZE_SPECS,
  normalizeRoleForMatchSize,
  resolveSpatialDistance,
} from '../../src/domain/mapSpatial';
import type { Trees } from '../../src/domain/types';

let core: Core;
let trees: Trees;
let ctx: Required<MapAnalysisContext>;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = createMapAnalysisContext(core, trees);
});

function inspectGraph(entryRel: string): { visited: Set<string>; cycles: string[][] } {
  const start = resolve(process.cwd(), entryRel);
  const visited = new Set<string>();
  const stack: string[] = [];
  const inStack = new Set<string>();
  const cycles: string[][] = [];
  const re = /(?:import|export)\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const resolveLocal = (fromFile: string, spec: string): string | null => {
    if (!spec.startsWith('.')) return null;
    const base = resolve(dirname(fromFile), spec);
    const cands = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.json`, resolve(base, 'index.ts')];
    return cands.find((c) => existsSync(c)) ?? null;
  };
  const dfs = (file: string) => {
    visited.add(file);
    if (!/\.(?:ts|tsx|mjs|js)$/.test(file)) return;
    stack.push(file);
    inStack.add(file);
    const src = readFileSync(file, 'utf8');
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const target = resolveLocal(file, m[1]!);
      if (!target) continue;
      if (inStack.has(target)) cycles.push([...stack.slice(stack.indexOf(target)), target]);
      else if (!visited.has(target)) dfs(target);
    }
    stack.pop();
    inStack.delete(file);
  };
  dfs(start);
  return { visited, cycles };
}

describe('Issue 1951 AC4：排位规格、角色规范化矩阵与空间路线过滤', () => {
  it('覆盖四规模全部合法/非法角色、空值、空白与前后空格规范化', () => {
    expect(MAP_MATCH_SIZES).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(Object.keys(MAP_RANKED_SIZE_SPECS)).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(isMapMatchSize('1v1')).toBe(true);
    expect(isMapMatchSize('4v4')).toBe(true);
    expect(isMapMatchSize('5v5')).toBe(false);
    expect(isMapPlayerRole('solo')).toBe(true);
    expect(isMapPlayerRole('pocket')).toBe(true);
    expect(isMapPlayerRole('mid')).toBe(false);

    expect(getAvailableRolesForMatchSize('1v1')).toEqual(['solo']);
    expect(getAvailableRolesForMatchSize('2v2')).toEqual(['flank']);
    expect(getAvailableRolesForMatchSize('3v3')).toEqual(['flank', 'pocket']);
    expect(getAvailableRolesForMatchSize('4v4')).toEqual(['flank', 'pocket']);

    expect(hasRoleChoiceForMatchSize('1v1')).toBe(false);
    expect(hasRoleChoiceForMatchSize('2v2')).toBe(false);
    expect(hasRoleChoiceForMatchSize('3v3')).toBe(true);
    expect(hasRoleChoiceForMatchSize('4v4')).toBe(true);

    expect(defaultRoleForMatchSize('1v1')).toBe('solo');
    expect(defaultRoleForMatchSize('2v2')).toBe('flank');
    expect(defaultRoleForMatchSize('3v3')).toBe('flank');
    expect(defaultRoleForMatchSize('4v4')).toBe('flank');

    // 空/省略不记 changed
    for (const size of MAP_MATCH_SIZES) {
      const def = defaultRoleForMatchSize(size);
      expect(normalizeRoleForMatchSize(size, undefined)).toEqual({ role: def, changed: false });
      expect(normalizeRoleForMatchSize(size, null)).toEqual({ role: def, changed: false });
      expect(normalizeRoleForMatchSize(size, '')).toEqual({ role: def, changed: false });
      expect(normalizeRoleForMatchSize(size, '   ')).toEqual({ role: def, changed: true });
      expect(normalizeRoleForMatchSize(size, 'invalid')).toEqual({ role: def, changed: true });
    }

    // 跨规模降级
    expect(normalizeRoleForMatchSize('1v1', 'solo')).toEqual({ role: 'solo', changed: false });
    expect(normalizeRoleForMatchSize('1v1', 'flank')).toEqual({ role: 'solo', changed: true });
    expect(normalizeRoleForMatchSize('1v1', 'pocket')).toEqual({ role: 'solo', changed: true });
    expect(normalizeRoleForMatchSize('2v2', 'flank')).toEqual({ role: 'flank', changed: false });
    expect(normalizeRoleForMatchSize('2v2', 'pocket')).toEqual({ role: 'flank', changed: true });
    expect(normalizeRoleForMatchSize('2v2', 'solo')).toEqual({ role: 'flank', changed: true });
    expect(normalizeRoleForMatchSize('3v3', 'pocket')).toEqual({ role: 'pocket', changed: false });
    expect(normalizeRoleForMatchSize('4v4', ' pocket ')).toEqual({ role: 'pocket', changed: true });
    expect(normalizeRoleForMatchSize('4v4', 'solo')).toEqual({ role: 'flank', changed: true });
  });

  it('getSpatialRoutes 按角色、关系与终点精确过滤', () => {
    const m4 = getMapPhysicalModel('arena', '4v4')!;
    expect(getSpatialRoutes(m4)).toHaveLength(18);
    expect(getSpatialRoutes(m4, { role: 'flank' })).toHaveLength(6);
    expect(getSpatialRoutes(m4, { role: 'pocket' })).toHaveLength(12);
    expect(getSpatialRoutes(m4, { role: 'pocket', relationKind: 'ally_same_side' })).toHaveLength(2);
    expect(getSpatialRoutes(m4, { role: 'pocket', endpointKind: 'gate_only' })).toHaveLength(5);
    expect(getSpatialRoute(m4, 'pocket_to_ally_same_flank_wall', 'flank')).toBeUndefined();
    expect(getSpatialRoute(m4, 'pocket_to_ally_same_flank_wall', 'pocket')?.labelZh).toBe('内家己门至同侧己边墙或门');
  });
});

describe('Issue 1951 AC4：resolveSpatialDistance 四态诊断（含非法规模透传）', () => {
  it('覆盖 found / missing_model / invalid_role / missing_route 全部四态', () => {
    // 1. found（省略 matchSize/role 默认 1v1 solo）
    const r1 = resolveSpatialDistance({ mapId: 'arena', routeId: 'solo_to_enemy_wall' });
    expect(r1.status).toBe('found');
    if (r1.status === 'found') {
      expect(r1.matchSize).toBe('1v1');
      expect(r1.role).toBe('solo');
      expect(r1.metric.status === 'known' && r1.metric.range).toEqual({ min: 34, typical: 38, max: 42 });
    }

    const r4 = resolveSpatialDistance({ mapId: 'arena', matchSize: '4v4', role: 'pocket', routeId: 'pocket_to_ally_opposite_flank_wall' });
    expect(r4.status).toBe('found');
    if (r4.status === 'found') {
      expect(r4.metric.status === 'known' && r4.metric.range).toEqual({ min: 64.47, typical: 69.87, max: 74 });
    }

    // 2. missing_model（未建模地图 + 非法强转 matchSize 透传不伪造 1v1）
    const missMap = resolveSpatialDistance({ mapId: 'arabia', matchSize: '4v4', role: 'pocket', routeId: 'pocket_to_relic_nearest' });
    expect(missMap.status).toBe('missing_model');
    if (missMap.status === 'missing_model') {
      expect(missMap.matchSize).toBe('4v4');
      expect(missMap.role).toBe('pocket');
    }

    const illegalSize = resolveSpatialDistance({
      mapId: 'arena',
      matchSize: '5v5' as MapMatchSize,
      routeId: 'solo_to_enemy_wall',
    });
    expect(illegalSize.status).toBe('missing_model');
    if (illegalSize.status === 'missing_model') {
      expect(illegalSize.matchSize).toBe('5v5');
      expect(illegalSize.reason).toContain('5v5');
    }

    // 3. invalid_role
    const badRole2v2 = resolveSpatialDistance({
      mapId: 'arena',
      matchSize: '2v2',
      role: 'pocket',
      routeId: 'pocket_to_relic_nearest',
    });
    expect(badRole2v2.status).toBe('invalid_role');
    if (badRole2v2.status === 'invalid_role') {
      expect(badRole2v2.allowedRoles).toEqual(['flank']);
      expect(badRole2v2.role).toBe('pocket');
    }

    const badRole1v1 = resolveSpatialDistance({
      mapId: 'arena',
      matchSize: '1v1',
      role: 'flank',
      routeId: 'solo_to_enemy_wall',
    });
    expect(badRole1v1.status).toBe('invalid_role');

    // 4. missing_route
    const missRoute1 = resolveSpatialDistance({
      mapId: 'arena',
      matchSize: '4v4',
      role: 'flank',
      routeId: 'pocket_to_ally_same_flank_wall',
    });
    expect(missRoute1.status).toBe('missing_route');

    const missRoute2 = resolveSpatialDistance({
      mapId: 'arena',
      matchSize: '4v4',
      role: 'flank',
      routeId: 'flank_to_ally_flank_wall',
    });
    expect(missRoute2.status).toBe('missing_route');
  });
});

describe('Issue 1951 AC4：generateRingTopologySlots 四规模环列几何与语义边切换', () => {
  it('四规模槽位数、队形角色、半径圆环、图幅边界与水平镜像对称全部精确成立', () => {
    const expectations = [
      ['1v1', 2, 0, 0, 45.6],
      ['2v2', 4, 2, 0, 63.84],
      ['3v3', 6, 2, 1, 76],
      ['4v4', 8, 2, 2, 83.6],
    ] as const;

    for (const [size, count, flanksPerTeam, pocketsPerTeam, radius] of expectations) {
      const model = getMapPhysicalModel('arena', size)!;
      const layout = generateRingTopologySlots(model);
      expect(layout.slots).toHaveLength(count);
      expect(layout.ringRadiusTiles).toBe(radius);
      const p = count / 2;

      const selfSlots = layout.slots.filter((s) => s.team === 'self');
      const enemySlots = layout.slots.filter((s) => s.team === 'enemy');
      expect(selfSlots.map((s) => s.slotIndex)).toEqual(Array.from({ length: p }, (_, i) => i));
      expect(enemySlots.map((s) => s.slotIndex)).toEqual(Array.from({ length: p }, (_, i) => p + i));
      expect(selfSlots.filter((s) => s.role === 'flank')).toHaveLength(flanksPerTeam);
      expect(selfSlots.filter((s) => s.role === 'pocket')).toHaveLength(pocketsPerTeam);

      for (const slot of layout.slots) {
        const { x, y } = slot.nominalCenterTiles;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(layout.widthTiles);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(layout.heightTiles);
        const dist = Math.hypot(x - layout.centerTiles.x, y - layout.centerTiles.y);
        expect(Math.abs(dist - layout.ringRadiusTiles)).toBeLessThan(0.02);
      }

      // 水平镜像对称不变量
      for (let k = 0; k < p; k++) {
        const self = layout.slots[k]!;
        const opp = layout.slots[count - 1 - k]!;
        expect(self.nominalCenterTiles.y).toBe(opp.nominalCenterTiles.y);
        expect(Math.round((self.nominalCenterTiles.x + opp.nominalCenterTiles.x) * 100) / 100).toBe(layout.widthTiles);
      }
    }
  });

  it('3v3 与 4v4 切换 selfRole 时 selfSlotIndex、isSelf、side 与全部语义边目标槽位精确切换', () => {
    const m2 = getMapPhysicalModel('arena', '2v2')!;
    const topo2 = generateRingTopologySlots(m2, { selfRole: 'flank' });
    expect(topo2.edges.find((e) => e.routeId === 'flank_to_direct_enemy_wall')?.toSlotIndex).toBe(3);
    expect(topo2.edges.find((e) => e.routeId === 'flank_to_ally_flank_wall')?.toSlotIndex).toBe(1);
    expect(topo2.edges.find((e) => e.routeId === 'flank_to_cross_enemy_wall')?.toSlotIndex).toBe(2);
    expect(topo2.edges.find((e) => e.routeId === 'flank_to_relic_nearest')?.toSlotIndex).toBeNull();

    const m3 = getMapPhysicalModel('arena', '3v3')!;
    const topo3Flank = generateRingTopologySlots(m3, { selfRole: 'flank' });
    expect(topo3Flank.selfSlotIndex).toBe(0);
    expect(topo3Flank.slots[0]!.isSelf).toBe(true);
    expect(topo3Flank.slots[1]!.side).toBe('center');
    expect(topo3Flank.slots[4]!.side).toBe('center');
    expect(topo3Flank.edges.find((e) => e.routeId === 'flank_to_direct_enemy_wall')?.toSlotIndex).toBe(5);
    expect(topo3Flank.edges.find((e) => e.routeId === 'flank_to_ally_pocket_wall')?.toSlotIndex).toBe(1);

    const topo3Pocket = generateRingTopologySlots(m3, { selfRole: 'pocket' });
    expect(topo3Pocket.selfSlotIndex).toBe(1);
    expect(topo3Pocket.slots[1]!.isSelf).toBe(true);
    expect(topo3Pocket.edges.find((e) => e.routeId === 'pocket_to_ally_same_flank_wall')?.toSlotIndex).toBe(0);
    expect(topo3Pocket.edges.find((e) => e.routeId === 'pocket_to_ally_opposite_flank_wall')?.toSlotIndex).toBe(2);
    expect(topo3Pocket.edges.find((e) => e.routeId === 'pocket_to_direct_enemy_pocket_wall')?.toSlotIndex).toBe(4);
    expect(topo3Pocket.edges.find((e) => e.routeId === 'pocket_to_same_enemy_flank_wall')?.toSlotIndex).toBe(5);
    expect(topo3Pocket.edges.find((e) => e.routeId === 'pocket_to_opposite_enemy_flank_wall')?.toSlotIndex).toBe(3);

    const m4 = getMapPhysicalModel('arena', '4v4')!;
    const topo4Pocket = generateRingTopologySlots(m4, { selfRole: 'pocket' });
    expect(topo4Pocket.selfSlotIndex).toBe(1);
    expect(topo4Pocket.slots.filter((s) => s.side === 'same_side').map((s) => s.slotIndex)).toEqual([0, 1, 6, 7]);
    expect(topo4Pocket.slots.filter((s) => s.side === 'opposite_side').map((s) => s.slotIndex)).toEqual([2, 3, 4, 5]);
    expect(topo4Pocket.edges.find((e) => e.routeId === 'pocket_to_ally_same_flank_wall')?.toSlotIndex).toBe(0);
    expect(topo4Pocket.edges.find((e) => e.routeId === 'pocket_to_ally_opposite_flank_wall')?.toSlotIndex).toBe(3);
    expect(topo4Pocket.edges.find((e) => e.routeId === 'pocket_to_direct_enemy_pocket_wall')?.toSlotIndex).toBe(6);
    expect(topo4Pocket.edges.find((e) => e.routeId === 'pocket_to_same_enemy_flank_wall')?.toSlotIndex).toBe(7);
    expect(topo4Pocket.edges.find((e) => e.routeId === 'pocket_to_opposite_enemy_flank_wall')?.toSlotIndex).toBe(4);
    expect(topo4Pocket.edges.find((e) => e.routeId === 'pocket_to_relic_farthest')?.toSlotIndex).toBeNull();
  });
});

describe('Issue 1951 AC4 & AC5：calculateSpatialRouteTravelTime 对账与冷载静态无环守卫', () => {
  it('4v4 内家法兰克骑士驰援同侧 vs 异侧与 calculateTravelTime 逐位全等，并覆盖往返与异常态', () => {
    const m4 = getMapPhysicalModel('arena', '4v4')!;
    const sameRoute = getSpatialRoute(m4, 'pocket_to_ally_same_flank_wall', 'pocket')!;
    const oppRoute = getSpatialRoute(m4, 'pocket_to_ally_opposite_flank_wall', 'pocket')!;

    const sameRes = calculateSpatialRouteTravelTime(ctx, m4, {
      role: 'pocket',
      routeId: 'pocket_to_ally_same_flank_wall',
      unitId: 38,
      civ: 'Franks',
      age: 3,
      techIds: [39],
    });
    const sameDirect = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: 38, civ: 'Franks', age: 3, distance: sameRoute.metric, techIds: [39] },
    });
    expect(sameRes.status).toBe('known');
    expect(sameRes.travel?.gameSeconds).toEqual(sameDirect.gameSeconds);
    expect(sameRes.travel?.realSeconds).toEqual(sameDirect.realSeconds);

    const oppRes = calculateSpatialRouteTravelTime(ctx, m4, {
      role: 'pocket',
      routeId: 'pocket_to_ally_opposite_flank_wall',
      unitId: 38,
      civ: 'Franks',
      age: 3,
      techIds: [39],
    });
    const oppDirect = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: 38, civ: 'Franks', age: 3, distance: oppRoute.metric, techIds: [39] },
    });
    expect(oppRes.status).toBe('known');
    expect(oppRes.travel?.gameSeconds).toEqual(oppDirect.gameSeconds);
    expect(oppRes.travel?.realSeconds).toEqual(oppDirect.realSeconds);
    expect(oppRes.travel!.gameSeconds!.min).toBeGreaterThan(sameRes.travel!.gameSeconds!.max);

    const roundTrip = calculateSpatialRouteTravelTime(ctx, m4, {
      role: 'pocket',
      routeId: 'pocket_to_ally_same_flank_wall',
      unitId: 38,
      civ: 'Franks',
      age: 3,
      techIds: [39],
      mode: 'round_trip',
    });
    expect(roundTrip.status).toBe('known');
    expect(roundTrip.travel!.gameSeconds!.typical).toBeCloseTo(sameRes.travel!.gameSeconds!.typical * 2, 6);

    // 非法角色、无效文明、缺失路线与未知距离路线
    const m2 = getMapPhysicalModel('arena', '2v2')!;
    expect(calculateSpatialRouteTravelTime(ctx, m2, { role: 'pocket', routeId: 'pocket_to_relic_nearest', unitId: 38, civ: 'Franks', age: 3 }).status).toBe(
      'invalid',
    );
    expect(
      calculateSpatialRouteTravelTime(ctx, m2, {
        role: 'bogus' as MapPlayerRole,
        routeId: 'flank_to_direct_enemy_wall',
        unitId: 38,
        civ: 'Franks',
        age: 3,
      }),
    ).toMatchObject({ status: 'invalid', role: null });
    expect(
      calculateSpatialRouteTravelTime(ctx, m4, { role: 'pocket', routeId: 'pocket_to_ally_same_flank_wall', unitId: 38, civ: 'NoSuchCiv', age: 3 }).status,
    ).toBe('invalid');
    expect(calculateSpatialRouteTravelTime(ctx, m4, { role: 'flank', routeId: 'flank_to_ally_flank_wall', unitId: 38, civ: 'Franks', age: 3 }).status).toBe(
      'unknown',
    );

    const unknownRoute: MapSpatialRoute = {
      routeId: 'solo_to_enemy_wall',
      fromRole: 'solo',
      toRole: 'solo',
      relationKind: 'direct_enemy',
      endpointKind: 'wall_or_gate',
      labelZh: '测试未知距离路线',
      metric: {
        status: 'unknown',
        range: null,
        unit: 'tiles',
        reason: '未测量',
        provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'unmeasured', unit: 'tiles', conditions: '未知', summary: '未知' },
      },
    };
    const modelWithUnknownRoute = { ...structuredClone(getMapPhysicalModel('arena', '1v1')!), spatialRoutes: [unknownRoute] };
    expect(
      calculateSpatialRouteTravelTime(ctx, modelWithUnknownRoute, { role: 'solo', routeId: 'solo_to_enemy_wall', unitId: 38, civ: 'Franks', age: 3 }).status,
    ).toBe('unknown');
  });

  it('mapSpatial / mapMatchSizeSpecs / mapModels 静态依赖图零 CORE、零 ECO、零循环依赖', () => {
    const forbidden = [
      resolve(process.cwd(), 'src/data/core.ts'),
      resolve(process.cwd(), 'src/data/eco.ts'),
      resolve(process.cwd(), 'data/game/eco.json'),
      resolve(process.cwd(), 'data/game/units.json'),
      resolve(process.cwd(), 'data/game/techs.json'),
      resolve(process.cwd(), 'data/game/buildings.json'),
    ];
    for (const entry of ['src/domain/mapSpatial.ts', 'src/domain/mapMatchSizeSpecs.ts', 'src/data/mapModels.ts']) {
      const { visited, cycles } = inspectGraph(entry);
      for (const target of forbidden) {
        expect(visited.has(target), `${entry} must not reach ${target}`).toBe(false);
      }
      expect(cycles, `${entry} must not contain static cycles`).toEqual([]);
    }
  });
});
