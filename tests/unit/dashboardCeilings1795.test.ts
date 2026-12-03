import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import {
  computeDominance,
  computeEarlyUnlocks,
  computeRangeBreakers,
  getCachedRangeCount,
  projectDominanceView,
  strictUniqueMode,
  type DominanceDataset,
  type EarlyUnlockItem,
  type RangeBreakersResult,
} from '../../src/domain/dashboardCeilings';
import { buildCeilingsDuelHref, computeModeMinTie, getCeilingsPool, type CeilingsPool } from '../../src/domain/dashboardCeilingsPool';
import type { Core } from '../../src/data';
import type { Trees } from '../../src/domain/types';
// @ts-expect-error 分层脚本为纯 JS 模块。
import { coreStaticViolations, parseImports, ROOT, sourceFiles } from '../../scripts/check-layers.mjs';

let core: Core;
let trees: Trees;
let pool: CeilingsPool;
let range4: RangeBreakersResult;
let range3: RangeBreakersResult;
let range2: RangeBreakersResult;
let dominance4: DominanceDataset;
let early: EarlyUnlockItem[];

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  pool = getCeilingsPool(core, trees);
  range4 = computeRangeBreakers(pool, 4);
  range3 = computeRangeBreakers(pool, 3);
  range2 = computeRangeBreakers(pool, 2);
  dominance4 = computeDominance(pool, 4, true);
  early = computeEarlyUnlocks(pool);
}, 30000);

describe('issue 1795 ceilings domain：DE 固定数据锁定口径', () => {
  it('射程破线榜帝王、城堡、封建计数精确锁定', () => {
    expect(range4.folded).toHaveLength(23);
    expect(range4.unfolded).toHaveLength(38);
    expect(range4.folded.filter((x) => x.entityKind === 'unit')).toHaveLength(19);
    expect(range4.folded.filter((x) => x.entityKind === 'building')).toHaveLength(4);
    expect(range4.unfolded.filter((x) => x.entityKind === 'unit')).toHaveLength(32);
    expect(range4.unfolded.filter((x) => x.entityKind === 'building')).toHaveLength(6);
    expect(range3.folded).toHaveLength(9);
    expect(range3.unfolded).toHaveLength(14);
    expect(range2.folded).toHaveLength(0);
    expect(range2.unfolded).toHaveLength(0);
    expect(getCachedRangeCount(pool, 4)).toBe(23);
    expect(getCachedRangeCount(pool, 3)).toBe(9);
    expect(getCachedRangeCount(pool, 2)).toBe(0);
  });

  it('射程双基准、众数平票下界、贸易与侦察边界精确命中', () => {
    const bbc = range4.unfolded.find((x) => x.id === 36);
    expect(bbc).toMatchObject({ maxRng: 14, modeRng: 13, baseRng: 12, diffMode: 1, diffBase: 2, leaders: ['Turks'], opponentCiv: 'Berbers' });
    expect(bbc?.duelHref).toBe('/duel?a=36.Turks.4.f&b=36.Berbers.4.f&m=1');
    const castle = range4.unfolded.find((x) => x.id === 82);
    expect(castle).toMatchObject({ maxRng: 13, modeRng: 11, baseRng: 8, diffMode: 2, diffBase: 5, leaders: ['Teutons'], duelHref: null });
    const arbalest = range4.unfolded.find((x) => x.id === 492);
    expect(arbalest).toMatchObject({ maxRng: 11, modeRng: 8, baseRng: 5, diffMode: 3, diffBase: 6, leaders: ['Britons'], opponentCiv: 'Armenians' });
    const eliteSkirmisher = range4.unfolded.find((x) => x.id === 2700);
    expect(eliteSkirmisher).toMatchObject({ maxRng: 8, modeRng: 7, leaders: ['Britons', 'Danes', 'Saxons', 'Sicilians', 'Varangians'] });
    expect(range4.unfolded.some((x) => x.id === 2701)).toBe(false);
    const monk = range4.unfolded.find((x) => x.id === 125);
    expect(monk).toMatchObject({ isMonkConversionRange: true, canDuel: false, duelHref: null });
    expect(range4.unfolded.some((x) => x.id === 17 || x.id === 128 || x.id === 1754)).toBe(false);
  });

  it('满科霸主全量、折叠、分类与大并列过滤计数精确锁定', () => {
    expect(dominance4.items).toHaveLength(751);
    expect(dominance4.items.filter((x) => x.entityKind === 'unit')).toHaveLength(625);
    expect(dominance4.items.filter((x) => x.entityKind === 'building')).toHaveLength(126);
    expect(dominance4.filteredLargeTies).toHaveLength(6);
    expect(dominance4.filteredLargeTies.map((x) => [x.zh, x.col, x.leaders, x.totalCivs])).toEqual([
      ['渔船', 'bt', 27, 56],
      ['运输船', 'totalCost', 27, 56],
      ['运输船', 'bt', 27, 56],
      ['爆破筏', 'totalCost', 23, 50],
      ['爆破船', 'totalCost', 23, 50],
      ['大型战舰', 'bt', 26, 53],
    ]);
    const unitDist = new Map<number, number>();
    const buildingDist = new Map<number, number>();
    dominance4.items.forEach((item) => {
      const target = item.entityKind === 'unit' ? unitDist : buildingDist;
      target.set(item.leaders.length, (target.get(item.leaders.length) ?? 0) + 1);
    });
    expect([...unitDist.entries()].sort((a, b) => a[0] - b[0])).toEqual([
      [1, 592],
      [2, 27],
      [4, 3],
      [5, 1],
      [6, 2],
    ]);
    expect([...buildingDist.entries()].sort((a, b) => a[0] - b[0])).toEqual([
      [1, 122],
      [2, 4],
    ]);
    const categories = (['land', 'naval', 'building', 'all'] as const).map((category) =>
      projectDominanceView(dominance4, { category, metricCol: 'all', selectedCiv: null, showLowerForms: false }),
    );
    expect(categories.map((x) => [x.items.length, x.totalCount, x.summaries.length])).toEqual([
      [253, 496, 54],
      [66, 129, 23],
      [110, 126, 25],
      [429, 751, 56],
    ]);
  });

  it('def2a 选中文明先过滤再折叠，分叉线零跨分支泄露', () => {
    const expected: Record<string, [number, number]> = {
      Bulgarians: [14, 5],
      Lithuanians: [9, 5],
      Poles: [10, 6],
      Tatars: [12, 6],
      Turks: [10, 7],
      Wei: [9, 5],
      Celts: [27, 10],
      Aztecs: [44, 20],
    };
    for (const [civ, [matched, folded]] of Object.entries(expected)) {
      const view = projectDominanceView(dominance4, { category: 'land', metricCol: 'all', selectedCiv: civ, showLowerForms: false });
      expect(view.matchedCount, civ).toBe(matched);
      expect(view.items.length, civ).toBe(folded);
      expect(view.items.every((item) => item.leaders.includes(civ))).toBe(true);
      expect(view.items.every((item) => item.primaryCiv === civ)).toBe(true);
    }
    const unfolded = projectDominanceView(dominance4, { category: 'land', metricCol: 'all', selectedCiv: 'Turks', showLowerForms: true });
    expect(unfolded.items.length).toBeGreaterThan(7);
  });

  it('早一时代解锁 31 项精确锁定且链接协议零无效参数', () => {
    expect(early).toHaveLength(31);
    expect(early.filter((x) => x.kind === 'building')).toHaveLength(1);
    expect(early.filter((x) => x.kind === 'unit')).toHaveLength(11);
    expect(early.filter((x) => x.kind === 'tech')).toHaveLength(19);
    expect([1, 2, 3].map((age) => early.filter((x) => x.earlyAge === age).length)).toEqual([7, 11, 13]);
    const workshop = early.find((x) => x.key === 'building:49:Cumans');
    expect(workshop).toMatchObject({ earlyAge: 2, modeAge: 3, simHref: '/building/49?tab=sim&civ=Cumans&age=2&techs=8' });
    const spearman = early.find((x) => x.key === 'unit:93:Armenians');
    expect(spearman).toMatchObject({ earlyAge: 1, modeAge: 2, canDuel: true, opponentCiv: null, duelHref: null });
    const chemistry = early.find((x) => x.key === 'tech:47:Bohemians');
    expect(chemistry).toMatchObject({ earlyAge: 3, modeAge: 4, techTreeHref: '/civ/Bohemians?tab=techtree', techHref: '/tech/47?civ=Bohemians' });
    expect(early.filter((x) => x.kind === 'tech').every((x) => !x.techHref?.includes('age='))).toBe(true);
    expect(early.filter((x) => x.kind === 'unit').every((x) => x.duelHref === null)).toBe(true);
    expect(early.filter((x) => x.kind === 'unit').map((x) => x.key)).toEqual(
      expect.arrayContaining(['unit:93:Armenians', 'unit:5:Bohemians', 'unit:283:Burgundians', 'unit:474:Khitans']),
    );
  });

  it('众数、早解锁严格唯一众数与单挑链接确定性边界', () => {
    expect(computeModeMinTie([8, 8, 9, 9, 7])).toEqual({ mode: 8, count: 2, tiedModes: [8, 9] });
    expect(strictUniqueMode([2, 2, 3])).toEqual({ mode: 2, count: 2, total: 3 });
    expect(strictUniqueMode([2, 3])).toBeNull();
    expect(strictUniqueMode([2, 2, 3, 3])).toBeNull();
    expect(strictUniqueMode([4])).toBeNull();
    const rowA = { civ: 'Turks', selTechIds: [10], activeUnmodeledTechIds: [] };
    const rowB = { civ: 'Berbers', selTechIds: [10], activeUnmodeledTechIds: [] };
    expect(buildCeilingsDuelHref(36, rowA, rowB, 4)).toBe('/duel?a=36.Turks.4.f&b=36.Berbers.4.f&m=1');
  });
});

describe('issue 1795 ceilings 静态分包边界', () => {
  it('视图及静态子组件零静态传递导入核心目录', () => {
    const entries = [
      'src/features/dashboard/views/CeilingsView.tsx',
      'src/features/dashboard/views/EarlyView.tsx',
      'src/features/dashboard/views/CeilingsShared.tsx',
      'src/features/dashboard/views/CeilingsRangeSection.tsx',
      'src/features/dashboard/views/CeilingsDominanceSection.tsx',
      'src/features/dashboard/views/CeilingsEarlySection.tsx',
    ];
    const edges = sourceFiles().flatMap((file: string) => (parseImports as (f: string) => unknown[])(file));
    expect((coreStaticViolations as (edges: unknown[], isolated: readonly string[]) => unknown[])(edges, entries)).toEqual([]);
    for (const file of entries) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      expect(text).not.toMatch(/import\s+(?!type)[^;]*dashboardCeilings/);
    }
  });
});
