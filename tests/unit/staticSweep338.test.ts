import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED_STATIC_PAGE_COUNT,
  REQUIRED_STATIC_ROUTES,
  STATIC_TABLE_WIDTHS,
  assertCompleteRecord,
  assertStaticPageInventory,
  assertTableGoldenCoverage,
  createTableFixtureWriter,
  explicitTableKeyOwners,
  hashesInText,
  inspectTableGoldenCoverage,
  loadKnownSha256Set,
  staticPageFailures,
  staticSweepPlan,
  type TableStyle,
} from '../e2e/staticSweepValidation';

const META = JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8')) as Record<string, { route?: string }>;
const PAGES = Object.entries(META)
  .map(([key, meta]) => meta.route ?? key)
  .filter((r) => r !== '/about-data');
const GOLDEN = JSON.parse(readFileSync('data/fixtures/e2e/fixtures/v0300-338-tables.json', 'utf8')) as Record<string, TableStyle[]>;
const KNOWN_HASHES = loadKnownSha256Set();
const MARKET_SHA256 = (JSON.parse(readFileSync('data/game/market.json', 'utf8')) as { meta: { datSha256: string } }).meta.datSha256;

describe('静态页数量与双宽表格基准守卫（issue 2194）', () => {
  it('当前主干清单精确 846 页、双宽 1,692 键双向一致，且阵容页显式登记为空表', () => {
    expect(() =>
      assertStaticPageInventory(PAGES, {
        expectedCount: EXPECTED_STATIC_PAGE_COUNT,
        requiredRoutes: REQUIRED_STATIC_ROUTES,
      }),
    ).not.toThrow();

    const report = assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, GOLDEN, { minWithTables: 20 });
    expect(report.expectedKeyCount).toBe(1692);
    expect(report.actualKeyCount).toBe(1692);
    expect(report.missingKeys).toEqual([]);
    expect(report.invalidValueKeys).toEqual([]);
    expect(report.extraKeys).toEqual([]);
    expect(report.duplicateRoutes).toEqual([]);
    expect(report.withTablesCount).toBeGreaterThan(20);
    expect(GOLDEN['360 /formations']).toEqual([]);
    expect(GOLDEN['1280 /formations']).toEqual([]);

    const plan = staticSweepPlan(PAGES, 8, false);
    const formationsPlans = plan.filter((p) => p.routes.includes('/formations'));
    expect(formationsPlans.map((p) => [p.width, p.group + 1])).toEqual([
      [360, 6],
      [1280, 6],
    ]);
    const marketPlans = plan.filter((p) => p.routes.includes('/market'));
    expect(marketPlans.map((p) => [p.width, p.group + 1, p.families])).toEqual([
      [360, 1, ['table']],
      [1280, 1, ['table', 'hash']],
    ]);
    const relicPlans = plan.filter((p) => p.routes.includes('/relic-income'));
    expect(relicPlans.map((p) => [p.width, p.group + 1, p.families])).toEqual([
      [360, 4, ['table']],
      [1280, 4, ['table', 'hash']],
    ]);
  });

  it('反例：删掉任一宽度的阵容登记，均失败并定位宽度与路由', () => {
    for (const removedKey of ['360 /formations', '1280 /formations'] as const) {
      const copy = { ...GOLDEN };
      delete copy[removedKey];
      expect(() => assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, copy)).toThrow(new RegExp(`缺少双宽表格基准登记.*${removedKey}`));
    }
  });

  it('反例：新增未登记页，双向覆盖与精确页数检查均失败', () => {
    const withExtraPage = [...PAGES, '/unregistered-page'];
    expect(() => assertTableGoldenCoverage(withExtraPage, STATIC_TABLE_WIDTHS, GOLDEN)).toThrow(/360 \/unregistered-page.*1280 \/unregistered-page/);
    expect(() =>
      assertStaticPageInventory(withExtraPage, {
        expectedCount: EXPECTED_STATIC_PAGE_COUNT,
        requiredRoutes: REQUIRED_STATIC_ROUTES,
      }),
    ).toThrow(/期望 846 页，实际 847 页/);
  });

  it('反例：仅新增无关的键，双向覆盖检查失败并定位多余键', () => {
    const withUnusedKey = { ...GOLDEN, '360 /unused': [] };
    expect(() => assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, withUnusedKey)).toThrow(/多余表格基准键.*360 \/unused/);
  });

  it('反例：用错键顶替正确键使总键数维持 1,692，仍失败并同时定位缺失键与多余键', () => {
    for (const [removed, wrong] of [
      ['360 /formations', '360 /formations-typo'],
      ['1280 /formations', '1280 /formations-typo'],
    ] as const) {
      const swapped = { ...GOLDEN };
      delete swapped[removed];
      swapped[wrong] = [];
      expect(Object.keys(swapped)).toHaveLength(1692);
      const report = inspectTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, swapped);
      expect(report.missingKeys).toEqual([removed]);
      expect(report.extraKeys).toEqual([wrong]);
      expect(() => assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, swapped)).toThrow(
        new RegExp(`缺少双宽表格基准登记.*${removed}.*多余表格基准键.*${wrong}`),
      );
    }
  });

  it('反例：增减页面即使同步增减双宽登记，精确数量检查仍须失败', () => {
    const addedPages = [...PAGES, '/sync-added'];
    const addedGolden = { ...GOLDEN, '360 /sync-added': [], '1280 /sync-added': [] };
    expect(() => assertTableGoldenCoverage(addedPages, STATIC_TABLE_WIDTHS, addedGolden)).not.toThrow();
    expect(() =>
      assertStaticPageInventory(addedPages, {
        expectedCount: EXPECTED_STATIC_PAGE_COUNT,
        requiredRoutes: REQUIRED_STATIC_ROUTES,
      }),
    ).toThrow(/期望 846 页，实际 847 页/);

    const removedRoute = PAGES.find((r) => !REQUIRED_STATIC_ROUTES.includes(r as (typeof REQUIRED_STATIC_ROUTES)[number]))!;
    const trimmedPages = PAGES.filter((r) => r !== removedRoute);
    const trimmedGolden = { ...GOLDEN };
    delete trimmedGolden[`360 ${removedRoute}`];
    delete trimmedGolden[`1280 ${removedRoute}`];
    expect(() => assertTableGoldenCoverage(trimmedPages, STATIC_TABLE_WIDTHS, trimmedGolden)).not.toThrow();
    expect(() =>
      assertStaticPageInventory(trimmedPages, {
        expectedCount: EXPECTED_STATIC_PAGE_COUNT,
        requiredRoutes: REQUIRED_STATIC_ROUTES,
      }),
    ).toThrow(/期望 846 页，实际 845 页/);
  });

  it('反例：重复路由与同键重复归属仍须失败', () => {
    const dupPages = ['/', '/formations', ...PAGES.slice(2)];
    expect(dupPages).toHaveLength(EXPECTED_STATIC_PAGE_COUNT);
    expect(() =>
      assertStaticPageInventory(dupPages, {
        expectedCount: EXPECTED_STATIC_PAGE_COUNT,
        requiredRoutes: REQUIRED_STATIC_ROUTES,
      }),
    ).toThrow(/重复路由.*\/formations/);
    expect(() => assertTableGoldenCoverage(dupPages, STATIC_TABLE_WIDTHS, GOLDEN)).toThrow(/静态路由存在重复.*\/formations/);
    expect(() => staticSweepPlan(dupPages, 8, false)).toThrow(/unique/);

    const groupA = { file: 'a.json', keys: ['360 /formations'], golden: { '360 /formations': [] } };
    const groupB = { file: 'b.json', keys: ['360 /formations'], golden: { '360 /formations': [] } };
    expect(() => explicitTableKeyOwners([groupA, groupB])).toThrow(/ownership overlaps: 360 \/formations/);

    const writer = createTableFixtureWriter([groupA]);
    expect(() => writer({ '360 /formations': [], '1280 /formations': [] }, () => undefined)).toThrow(/explicit owners/);
    expect(() => assertCompleteRecord({ '360 /formations': [] }, new Set(['360 /formations']), ['360 /formations', '1280 /formations'])).toThrow(
      /Recorded visits/,
    );
  });

  it('反例：缺键或非数组值不得当成空表；1280 新增表格与长哈希泄露同时出现时两类问题都报出', () => {
    const nonArrayGolden: Record<string, unknown> = { ...GOLDEN, '360 /formations': undefined };
    expect(() => assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, nonArrayGolden)).toThrow(/必须为显式数组.*360 \/formations/);

    const missingFailure = staticPageFailures({ route: '/formations', width: 360, tables: [], expected: undefined, text: '' }, (text) =>
      hashesInText(text, KNOWN_HASHES),
    );
    expect(missingFailure.badHashes).toEqual([]);
    expect(missingFailure.tableDiffs).toHaveLength(1);
    expect(missingFailure.tableDiffs[0]).toMatch(/@360 #\/formations.*缺少显式表格基准登记/);

    const leakedPrefix = MARKET_SHA256.slice(0, 16);
    const leakedFull = '0123456789abcdef'.repeat(4);
    const unexpectedTable: TableStyle = { cls: '', display: 'table', overflowX: 'visible', tr: 'table-row', td: 'table-cell' };
    const dualFailure = staticPageFailures(
      {
        route: '/formations',
        width: 1280,
        tables: [unexpectedTable],
        expected: [],
        text: `正文含前缀 ${leakedPrefix} 与 64 位串 ${leakedFull}`,
      },
      (text) => hashesInText(text, KNOWN_HASHES),
    );
    expect(dualFailure.tableDiffs).toHaveLength(1);
    expect(dualFailure.tableDiffs[0]).toMatch(/@1280 #\/formations/);
    expect(dualFailure.badHashes).toHaveLength(1);
    expect(dualFailure.badHashes[0]).toContain(leakedPrefix);
    expect(dualFailure.badHashes[0]).toContain(leakedFull.slice(0, 16));
  });
});
