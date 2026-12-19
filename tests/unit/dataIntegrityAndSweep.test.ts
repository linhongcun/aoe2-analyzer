import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pins from '../../data/sources/data_sources.json';
import { CORE } from '../../src/data/core';
import { ASSET_SOURCE_PINS, DATA_PATCH, DATA_SOURCES, DATA_UPDATED, SOURCE_PINS, sourceCommitUrl, sourcePatchNoteUrl } from '../../src/data/sources';
import { CIV_MECHANISMS } from '../../src/domain/buildSimMechanisms';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import {
  assertCompleteRecord,
  assertStaticPageInventory,
  assertTableGoldenCoverage,
  createTableFixtureWriter,
  EXPECTED_STATIC_PAGE_COUNT,
  explicitTableKeyOwners,
  hashesInText,
  inspectTableGoldenCoverage,
  loadKnownSha256Set,
  REQUIRED_STATIC_ROUTES,
  STATIC_TABLE_WIDTHS,
  staticPageFailures,
  staticSweepPlan,
  type TableStyle,
} from '../e2e/staticSweepValidation';
import { SIM_CTX as ctx } from './helpers/coreContext';

const META = JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8')) as Record<string, { route?: string }>;
const PAGES = Object.entries(META).map(([k, m]) => m.route ?? k).filter((r) => r !== '/about-data');
const GOLDEN = JSON.parse(readFileSync('data/fixtures/e2e/fixtures/v0300-338-tables.json', 'utf8')) as Record<string, TableStyle[]>;
const KNOWN_HASHES = loadKnownSha256Set();
const MARKET_SHA256 = (JSON.parse(readFileSync('data/game/market.json', 'utf8')) as { meta: { datSha256: string } }).meta.datSha256;
const DAT_SHA = 'd0aefd92428e2215d6f4d9b1d544901e6f171e19183f9e0b88218de5153a337f';
const unitByEn = (en: string) => CORE.units.find((u) => u.en === en)!;

describe('静态页双宽表格基准守卫', () => {
  it('846 页与双宽 1,692 键双向一致，且删键/增页/换键/重复/非法值/哈希泄露均报错', () => {
    expect(() => assertStaticPageInventory(PAGES, { expectedCount: EXPECTED_STATIC_PAGE_COUNT, requiredRoutes: REQUIRED_STATIC_ROUTES })).not.toThrow();
    const report = assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, GOLDEN, { minWithTables: 20 });
    expect([report.expectedKeyCount, report.actualKeyCount, report.missingKeys, report.extraKeys, report.invalidValueKeys, report.duplicateRoutes, GOLDEN['360 /formations'], GOLDEN['1280 /formations']]).toEqual([
      1692, 1692, [], [], [], [], [], [],
    ]);
    const plan = staticSweepPlan(PAGES, 8, false);
    expect(plan.filter((p) => p.routes.includes('/formations')).map((p) => [p.width, p.group + 1])).toEqual([[360, 6], [1280, 6]]);
    expect(plan.filter((p) => p.routes.includes('/market')).map((p) => [p.width, p.group + 1, p.families])).toEqual([[360, 1, ['table']], [1280, 1, ['table', 'hash']]]);
    expect(plan.filter((p) => p.routes.includes('/relic-income')).map((p) => [p.width, p.group + 1, p.families])).toEqual([[360, 4, ['table']], [1280, 4, ['table', 'hash']]]);

    for (const removed of ['360 /formations', '1280 /formations'] as const) {
      const copy = { ...GOLDEN };
      delete copy[removed];
      expect(() => assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, copy)).toThrow(new RegExp(`缺少双宽表格基准登记.*${removed}`));
      const swapped = { ...copy, [`${removed}-typo`]: [] };
      expect(inspectTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, swapped)).toMatchObject({ missingKeys: [removed], extraKeys: [`${removed}-typo`] });
    }
    expect(() => assertTableGoldenCoverage([...PAGES, '/unregistered'], STATIC_TABLE_WIDTHS, GOLDEN)).toThrow(/360 \/unregistered/);
    expect(() => assertStaticPageInventory([...PAGES, '/unregistered'], { expectedCount: EXPECTED_STATIC_PAGE_COUNT, requiredRoutes: REQUIRED_STATIC_ROUTES })).toThrow(/期望 846 页，实际 847 页/);
    expect(() => assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, { ...GOLDEN, '360 /unused': [] })).toThrow(/多余表格基准键.*360 \/unused/);
    expect(() => assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, { ...GOLDEN, '360 /formations': undefined })).toThrow(/必须为显式数组/);

    const dupPages = ['/', '/formations', ...PAGES.slice(2)];
    expect(() => assertStaticPageInventory(dupPages, { expectedCount: EXPECTED_STATIC_PAGE_COUNT, requiredRoutes: REQUIRED_STATIC_ROUTES })).toThrow(/重复路由/);
    expect(() => staticSweepPlan(dupPages, 8, false)).toThrow(/unique/);
    const gA = { file: 'a.json', keys: ['360 /formations'], golden: { '360 /formations': [] } };
    expect(() => explicitTableKeyOwners([gA, { ...gA, file: 'b.json' }])).toThrow(/ownership overlaps/);
    expect(() => createTableFixtureWriter([gA])({ '360 /formations': [], '1280 /formations': [] }, () => undefined)).toThrow(/explicit owners/);
    expect(() => assertCompleteRecord({ '360 /formations': [] }, new Set(['360 /formations']), ['360 /formations', '1280 /formations'])).toThrow(/Recorded visits/);

    const leakedPrefix = MARKET_SHA256.slice(0, 16);
    const leakedFull = '0123456789abcdef'.repeat(4);
    const unexpectedTable: TableStyle = { cls: '', display: 'table', overflowX: 'visible', tr: 'table-row', td: 'table-cell' };
    const dual = staticPageFailures(
      { route: '/formations', width: 1280, tables: [unexpectedTable], expected: [], text: `含 ${leakedPrefix} 与 ${leakedFull}` },
      (t) => hashesInText(t, KNOWN_HASHES),
    );
    expect([dual.tableDiffs.length, dual.badHashes.length, dual.badHashes[0]?.includes(leakedPrefix)]).toEqual([1, 1, true]);
  });
});

describe('DE 188329 数据版本 pin、来源访问器与效果审计复现', () => {
  it('data_sources.json、来源访问器、DE 188329 数值与冷缓存 effects_audit --check', () => {
    expect([DATA_SOURCES, DATA_PATCH, SOURCE_PINS, ASSET_SOURCE_PINS, DATA_UPDATED]).toEqual([
      pins, pins.patch, pins.sources, pins.assetSources, pins.updated,
    ]);
    expect([
      pins.patch.build, pins.patch.date, pins.sources.dat.commit, pins.sources.dat.sha256,
      pins.sources.aoe2techtree.commit, pins.sources.halfon.commit, pins.sources.dat.markers,
      sourceCommitUrl(SOURCE_PINS.dat), sourcePatchNoteUrl(DATA_PATCH.build),
    ]).toEqual([
      188329, '2026-10-28', 'e293dc106b0f3b0ceac2db98409fbcc5c921190b', DAT_SHA,
      'e56728e76b7d08301fba7b18d5f16bc8554c109a', '7f96c37fc5f63c7141ec7d88e91c627beb375b28',
      { civs: 63, techs: 1510, effects: 1500, newestCivs: ['Saxons', 'Varangians', 'Danes'] },
      `https://github.com/${SOURCE_PINS.dat.repo}/tree/${SOURCE_PINS.dat.commit}/${SOURCE_PINS.dat.path}`,
      `https://github.com/linhongcun/aoe2-analyzer/blob/main/docs/patch-notes/${DATA_PATCH.build}.md`,
    ]);
    for (const [civ, model] of Object.entries(CIV_MECHANISMS)) {
      expect(typeof model.source.patch, civ).toBe('number');
      if (model.source.status === 'evidence-pinned') expect(model.source.evidence, civ).toBeTruthy();
    }

    expect([unitByEn('Elephant Archer').hp, unitByEn('Elite Elephant Archer').hp, unitByEn('Elephant Archer').cost, unitByEn('Bolas Rider').spd, unitByEn('Elite Bolas Rider').spd]).toEqual([
      220, 270, { Food: 70, Gold: 80 }, 1.45, 1.5,
    ]);
    const scoutAtks = Object.fromEntries(unitByEn('Champi Scout').atks);
    const runnerAtks = Object.fromEntries(unitByEn('Champi Runner').atks);
    expect([scoutAtks['骑兵'], scoutAtks['骆驼'], runnerAtks['骑兵'] ?? 0, runnerAtks['骆驼'] ?? 0]).toEqual([2, 2, 0, 0]);
    const drav = resolve(ctx, CORE.unitById, { uid: 873, civ: 'Dravidians', age: 3, techs: [] }, 569);
    expect(!isUnavail(drav) && [drav.F.hp, drav.F.cost, drav.S.hp]).toEqual([220, { Food: 70, Gold: 80 }, 220]);

    for (const name of ['eco', 'market', 'garrison', 'garrison_general', 'garrison_healing', 'construction', 'relic_income', 'generate_resource']) {
      const data = JSON.parse(readFileSync(`data/game/${name}.json`, 'utf8')) as { meta?: { patch?: string; datSha256?: string; sha256?: string } };
      expect(data.meta?.patch, name).toBe('DE Update 188329 (2026-10-28)');
      if (data.meta?.datSha256 !== undefined) expect(data.meta.datSha256, name).toBe(DAT_SHA);
      if (data.meta?.sha256 !== undefined) expect(data.meta.sha256, name).toBe(DAT_SHA);
    }
    const effects = JSON.parse(readFileSync('data/game/effects.json', 'utf8')) as { meta: { sources: { id: string; commit: string; sha256?: string; patch: string }[] } };
    expect(effects.meta.sources.find((s) => s.id === 'DAT')).toMatchObject({ commit: 'e293dc1', sha256: DAT_SHA, patch: 'DE Update 188329 (2026-10-28)' });
    const audit = JSON.parse(readFileSync('data/reports/effects-audit.json', 'utf8')) as { previousSnapshot: { techsChanged: number; bonusesChanged: number } | null };
    expect(audit.previousSnapshot ?? { techsChanged: 0, bonusesChanged: 0 }).toEqual({ techsChanged: 0, bonusesChanged: 0 });

    const res = spawnSync('npx', ['vite-node', 'scripts/effects_audit.ts', '--check'], { encoding: 'utf8', timeout: 120_000 });
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain('效果审计可复现');
  }, 120_000);
});
