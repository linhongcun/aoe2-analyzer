import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { validateMapsTables, type MapsTableDetail } from './mapsTableValidation';

export type TableStyle = { cls: string; display: string; overflowX: string; tr: string | null; td: string | null };
export interface StaticPageSample {
  readonly tables: TableStyle[];
  readonly tableDetails: MapsTableDetail[];
  readonly text: string;
  readonly mapId: string | null;
  readonly matchSize: string | null;
}
type FixtureGroup = { file: string; keys: string[]; golden: Record<string, TableStyle[]> };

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

export async function coldStaticPage(page: Page, route: string, ready: (page: Page, route: string) => Promise<void>) {
  await page.goto('about:blank');
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await expect(page.locator('main')).not.toBeEmpty();
  // #1914 窄屏裸 /maps 直接呈现目录 h1；带 ?map= 详情态隐藏目录 h1 并呈现 h3.map-detail-title。
  const heading = route === '/maps' ? page.locator('main h1, main h3.map-detail-title') : page.locator('main h1, main h2');
  await expect(heading.locator('visible=true').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await ready(page, route);
}

export async function sampleStaticPage(page: Page, opts: { readonly includeText?: boolean } = {}): Promise<StaticPageSample> {
  const includeText = Boolean(opts.includeText);
  return page.locator('main').evaluate((main, wantText) => {
    const isVis = (el: Element | null): boolean => {
      if (!el) return false;
      for (let cur: Element | null = el; cur; cur = cur.parentElement) {
        if (cur.hasAttribute('hidden')) return false;
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.opacity === '0') return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.getClientRects().length > 0;
    };
    const details = [...main.querySelectorAll('table')].map((t) => {
      const bodyRows = [...t.querySelectorAll('tbody tr')];
      const bodyTr = bodyRows[0] ?? null;
      const bodyTd = bodyTr?.querySelector('td, th') ?? null;
      const tr = bodyTr ?? t.querySelector('tr');
      const td = tr?.querySelector('td, th') ?? null;
      const cs = getComputedStyle(t);
      const style = {
        cls: t.className,
        display: cs.display,
        overflowX: cs.overflowX,
        tr: tr ? getComputedStyle(tr).display : null,
        td: td ? getComputedStyle(td).display : null,
      };
      const visibleTbodyRowCount = bodyRows.filter((row) => isVis(row) && (row.textContent ?? '').trim().length > 0).length;
      const firstHeader = (t.querySelector('thead th, tr th')?.textContent ?? '').replace(/\s+/g, ' ').trim();
      return {
        style,
        testId: t.getAttribute('data-testid'),
        firstHeader,
        tbodyRowCount: bodyRows.length,
        visibleTbodyRowCount,
        bodyTrDisplay: bodyTr ? getComputedStyle(bodyTr).display : null,
        bodyTdDisplay: bodyTd ? getComputedStyle(bodyTd).display : null,
      };
    });
    const mapId = main.querySelector('#map-details')?.getAttribute('data-map-id') ?? null;
    const sizeEl = main.querySelector('[data-testid="map-wb-controls"] [role="group"][aria-label="对局规模"] button[aria-pressed="true"] .map-wb-size-main');
    const matchSize = sizeEl ? (sizeEl.textContent ?? '').trim() : null;
    return {
      tables: details.map((d) => d.style),
      tableDetails: details,
      text: wantText ? (main.textContent ?? '') : '',
      mapId,
      matchSize,
    };
  }, includeText);
}

export async function tableStyles(page: Page): Promise<TableStyle[]> {
  return (await sampleStaticPage(page)).tables;
}

/** Collect both independent assertion families before either is reported. */
export function staticPageFailures(
  observation: {
    route: string;
    width: number;
    text: string;
    tables: TableStyle[];
    expected: TableStyle[];
    tableDetails?: readonly MapsTableDetail[];
    mapId?: string | null;
    matchSize?: string | null;
  },
  findHashes: (text: string) => string[],
) {
  const { route, width, text, tables, expected, tableDetails, mapId = null, matchSize = null } = observation;
  const hashes = width === 1280 ? findHashes(text) : [];
  const badHashes = hashes.length ? [`#${route}：${hashes.map((h) => h.slice(0, 16) + '…').join('、')}`] : [];
  if (route === '/maps' && tableDetails) {
    return {
      badHashes,
      tableDiffs: validateMapsTables({ width, route, mapId, matchSize, expected, details: tableDetails }),
    };
  }
  return {
    badHashes,
    tableDiffs: JSON.stringify(tables) === JSON.stringify(expected) ? [] : [`#${route}：main ${JSON.stringify(expected)} → 现在 ${JSON.stringify(tables)}`],
  };
}

export function assertCompleteRecord(tables: Record<string, TableStyle[]>, seen: Set<string>, expected: string[]) {
  assert.deepEqual([...seen].sort(), [...expected].sort(), 'Recorded visits must cover every explicit table owner');
  assert.deepEqual(Object.keys(tables).sort(), [...expected].sort(), 'Recorded table keys must match explicit owners');
  for (const key of expected) assert.ok(Array.isArray(tables[key]), `Missing explicit recorded table value: ${key}`);
}
