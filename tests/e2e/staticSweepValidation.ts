import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { validateMapsTables, type MapsTableDetail } from './mapsTableValidation';

export type TableStyle = { cls: string; display: string; overflowX: string; tr: string | null; td: string | null };
export type FixtureGroup = { file: string; keys: string[]; golden: Record<string, TableStyle[]> };

/**
 * 静态页精确总数（排除另测的 /about-data 后）与必含核心静态路由。
 * 后续增删或改名静态入口时，变更作者须在同一 PR 对账路由差异、精确总数、双宽实测与主基准登记，并由复核者核对（issue 2194）。
 */
export const EXPECTED_STATIC_PAGE_COUNT = 853;
export const REQUIRED_STATIC_ROUTES = ['/formations', '/market', '/dashboards/gold-and-cost'] as const;
export const STATIC_TABLE_WIDTHS = [360, 1280] as const;

export interface TableGoldenCoverageReport {
  readonly expectedKeyCount: number;
  readonly actualKeyCount: number;
  readonly duplicateRoutes: string[];
  readonly missingKeys: string[];
  readonly invalidValueKeys: string[];
  readonly extraKeys: string[];
  readonly withTablesCount: number;
}

export function loadKnownSha256Set(): Set<string> {
  const pins = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as {
    sources: Record<string, { sha256?: string }>;
  };
  const known = new Set<string>(
    Object.values(pins.sources)
      .map((s) => s.sha256)
      .filter((sha): sha is string => Boolean(sha))
      .map((sha) => sha.toLowerCase()),
  );
  for (const dir of ['data/game', 'data/content']) {
    for (const file of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      for (const m of readFileSync(`${dir}/${file}`, 'utf8').matchAll(/"\w*sha256\w*"\s*:\s*"([0-9a-fA-F]{64})"/gi)) {
        known.add(m[1]!.toLowerCase());
      }
    }
  }
  return known;
}

export function hashesInText(text: string, known: ReadonlySet<string>): string[] {
  return [...text.matchAll(/[0-9a-f]{16,}/gi)]
    .map((m) => m[0])
    .filter((run) => run.length >= 64 || [...known].some((h) => h.startsWith(run.toLowerCase().slice(0, 16))));
}

function findDuplicateStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const item of items) {
    if (seen.has(item)) duplicates.add(item);
    else seen.add(item);
  }
  return [...duplicates];
}

export function assertStaticPageInventory(
  routes: readonly string[],
  opts: { readonly expectedCount: number; readonly requiredRoutes?: readonly string[] },
): void {
  const problems: string[] = [];
  const duplicates = findDuplicateStrings(routes);
  if (duplicates.length > 0) {
    problems.push(`静态页清单存在重复路由：${duplicates.join('、')}`);
  }
  for (const required of opts.requiredRoutes ?? REQUIRED_STATIC_ROUTES) {
    const count = routes.filter((r) => r === required).length;
    if (count !== 1) {
      problems.push(`核心静态路由 ${required} 应恰好出现 1 次，实为 ${count} 次`);
    }
  }
  if (routes.length !== opts.expectedCount) {
    problems.push(`静态页精确数量不符：期望 ${opts.expectedCount} 页，实际 ${routes.length} 页`);
  }
  if (problems.length > 0) {
    throw new Error(problems.join('；'));
  }
}

export function inspectTableGoldenCoverage(routes: readonly string[], widths: readonly number[], golden: Record<string, unknown>): TableGoldenCoverageReport {
  const duplicateRoutes = findDuplicateStrings(routes);
  const expectedKeys: string[] = [];
  for (const width of widths) {
    for (const route of routes) {
      expectedKeys.push(`${width} ${route}`);
    }
  }
  const expectedSet = new Set(expectedKeys);
  const actualKeys = Object.keys(golden);
  const missingKeys: string[] = [];
  const invalidValueKeys: string[] = [];
  let withTablesCount = 0;

  for (const key of expectedSet) {
    if (!Object.prototype.hasOwnProperty.call(golden, key)) {
      missingKeys.push(key);
      continue;
    }
    const value = golden[key];
    if (!Array.isArray(value)) {
      invalidValueKeys.push(key);
      continue;
    }
    if (value.length > 0) {
      withTablesCount++;
    }
  }
  const extraKeys = actualKeys.filter((key) => !expectedSet.has(key));

  return {
    expectedKeyCount: expectedSet.size,
    actualKeyCount: actualKeys.length,
    duplicateRoutes,
    missingKeys,
    invalidValueKeys,
    extraKeys,
    withTablesCount,
  };
}

export function assertTableGoldenCoverage(
  routes: readonly string[],
  widths: readonly number[],
  golden: Record<string, unknown>,
  opts: { readonly minWithTables?: number } = {},
): TableGoldenCoverageReport {
  const minWithTables = opts.minWithTables ?? 20;
  const report = inspectTableGoldenCoverage(routes, widths, golden);
  const problems: string[] = [];

  if (report.duplicateRoutes.length > 0) {
    problems.push(`静态路由存在重复：${report.duplicateRoutes.join('、')}`);
  }
  if (report.missingKeys.length > 0) {
    problems.push(`缺少双宽表格基准登记（${report.missingKeys.length} 项）：${report.missingKeys.join('、')}`);
  }
  if (report.invalidValueKeys.length > 0) {
    problems.push(`表格基准值必须为显式数组（${report.invalidValueKeys.length} 项）：${report.invalidValueKeys.join('、')}`);
  }
  if (report.extraKeys.length > 0) {
    problems.push(`存在未对应静态页的多余表格基准键（${report.extraKeys.length} 项）：${report.extraKeys.join('、')}`);
  }
  if (report.withTablesCount <= minWithTables) {
    problems.push(`防空转失败：含表基准项实为 ${report.withTablesCount}，必须大于 ${minWithTables}`);
  }
  if (problems.length > 0) {
    throw new Error(problems.join('；'));
  }
  return report;
}

export function explicitTableKeyOwners(groups: FixtureGroup[]) {
  const owners = new Map<string, string>();
  for (const group of groups) {
    assert.deepEqual(Object.keys(group.golden).sort(), [...group.keys].sort(), `Table fixture keys must match explicit owners: ${group.file}`);
    for (const key of group.keys) {
      assert.ok(!owners.has(key), `Table fixture ownership overlaps: ${key}`);
      assert.ok(Array.isArray(group.golden[key]), `Missing explicit table expectation: ${key}`);
      owners.set(key, group.file);
    }
  }
  return owners;
}

export function createTableFixtureWriter(groups: FixtureGroup[]) {
  const owners = explicitTableKeyOwners(groups);
  return (tables: Record<string, TableStyle[]>, write: (file: string, text: string) => void = writeFileSync) => {
    assert.deepEqual(
      Object.keys(tables).sort(),
      [...owners.keys()].sort(),
      'Recorded table keys must match explicit owners; missing or unassigned records are rejected',
    );
    for (const key of owners.keys()) assert.ok(Array.isArray(tables[key]), `Missing explicit recorded table value: ${key}`);
    for (const group of groups) write(group.file, JSON.stringify(Object.fromEntries(group.keys.map((key) => [key, tables[key]])), null, 1) + '\n');
  };
}

/** Both widths retain their own cold visits; only the 1280 hash read shares a visit. */
export function staticSweepPlan(routes: string[], groups = 8, record = false) {
  assert.ok(routes.length && new Set(routes).size === routes.length, 'Static route list must be nonempty and unique');
  assert.ok(Number.isSafeInteger(groups) && groups > 0, 'Invalid static sweep grouping');
  return [360, 1280].flatMap((width) =>
    Array.from({ length: groups }, (_, group) => ({
      width,
      group,
      routes: routes.filter((_, index) => index % groups === group),
      families: width === 1280 && !record ? ['table', 'hash'] : ['table'],
    })),
  );
}

export const staticSweepMode = (record: boolean) => (record ? ('default' as const) : ('parallel' as const));

/** Collect both independent assertion families before either is reported. */
export function staticPageFailures(
  observation: {
    route: string;
    width: number;
    text: string;
    tables: TableStyle[];
    expected: TableStyle[] | undefined;
    tableDetails?: readonly MapsTableDetail[];
    mapId?: string | null;
    matchSize?: string | null;
  },
  findHashes: (text: string) => string[],
) {
  const { route, width, text, tables, expected, tableDetails, mapId = null, matchSize = null } = observation;
  const hashes = width === 1280 ? findHashes(text) : [];
  const badHashes = hashes.length ? [`#${route}：${hashes.map((h) => h.slice(0, 16) + '…').join('、')}`] : [];
  if (!Array.isArray(expected)) {
    return {
      badHashes,
      tableDiffs: [`@${width} #${route}：缺少显式表格基准登记（expected=${String(expected)}，实测 ${JSON.stringify(tables)}）`],
    };
  }
  if (route === '/maps' && tableDetails) {
    return {
      badHashes,
      tableDiffs: validateMapsTables({ width, route, mapId, matchSize, expected, details: tableDetails }),
    };
  }
  return {
    badHashes,
    tableDiffs:
      JSON.stringify(tables) === JSON.stringify(expected) ? [] : [`@${width} #${route}：main ${JSON.stringify(expected)} -> 现在 ${JSON.stringify(tables)}`],
  };
}

export function assertCompleteRecord(tables: Record<string, TableStyle[]>, seen: Set<string>, expected: string[]) {
  assert.deepEqual([...seen].sort(), [...expected].sort(), 'Recorded visits must cover every explicit table owner');
  assert.deepEqual(Object.keys(tables).sort(), [...expected].sort(), 'Recorded table keys must match explicit owners');
  for (const key of expected) assert.ok(Array.isArray(tables[key]), `Missing explicit recorded table value: ${key}`);
}
