/**
 * 来源完整 SHA256 校验与全站静态页表格/正文巡检（原 v0300-338 有效回归迁移，Issue 2391）。
 * - 验证「关于数据」页逐来源展示完整 64 位 SHA256（等宽 <code>、break-all、无溢出）、市场与文物收入页来源跳转及无哈希泄漏；
 * - 保留全站 846 静态页双宽（360 / 1280）冷启动表格样式与正文零长哈希巡检（按需 / CI full 执行，不拖慢 PR 默认窄冒烟）。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { guardPage, wrappedNums } from './fixtures';
import { prepareMapsStaticPage } from './mapsStaticSweep';
import { openAllDetails } from './relicDetails412';
import {
  EXPECTED_STATIC_PAGE_COUNT,
  REQUIRED_STATIC_ROUTES,
  STATIC_TABLE_WIDTHS,
  assertCompleteRecord,
  assertStaticPageInventory,
  assertTableGoldenCoverage,
  coldStaticPage,
  createTableFixtureWriter,
  explicitTableKeyOwners,
  hashesInText,
  loadKnownSha256Set,
  prepareFormationsStaticPage,
  sampleStaticPage,
  staticPageFailures,
  staticSweepMode,
  staticSweepPlan,
  type TableStyle,
} from './staticSweep338';

guardPage();

type Pins = { sources: Record<string, { sha256?: string }> };
const PINS = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as Pins;
const DAT_SOURCES = Object.entries(PINS.sources).filter(([, s]) => s.sha256) as [string, { sha256: string }][];
const KNOWN = loadKnownSha256Set();
const MARKET = (JSON.parse(readFileSync('data/game/market.json', 'utf8')) as { meta: { datSha256: string } }).meta.datSha256;
const RELIC = (JSON.parse(readFileSync('data/game/relic_income.json', 'utf8')) as { meta: { datSha256: string } }).meta.datSha256;
const hashesIn = (text: string) => hashesInText(text, KNOWN);

test.describe('数据来源完整 SHA256 与防泄漏校验', () => {
  test('市场与文物收入数据记录的 sha256 均来自固定版本文件', () => {
    expect(DAT_SOURCES.length, '至少一个带 sha256 的 .dat 来源').toBeGreaterThan(0);
    const dat = DAT_SOURCES.map(([, s]) => s.sha256.toLowerCase());
    expect(dat).toContain(MARKET.toLowerCase());
    expect(dat).toContain(RELIC.toLowerCase());
  });

  for (const width of STATIC_TABLE_WIDTHS) {
    test(`#/about-data @${width}：逐来源展示完整 64 位 sha256（等宽 break-all、无溢出、数字不断行）`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/about-data');
      await expect(page.locator('main table.stat tbody tr').first()).toBeVisible();
      await openAllDetails(page);
      for (const [key, s] of DAT_SOURCES) {
        const row = page.locator(`main [data-t="src-${key}"]`);
        await expect(row, `来源 ${key} 的行`).toHaveCount(1);
        const codes = await row.locator('code').evaluateAll((els) =>
          els.map((el) => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            const cell = el.closest('td,th,div,p,li')!.getBoundingClientRect();
            return {
              text: (el.textContent ?? '').replace(/\s/g, ''),
              font: cs.fontFamily,
              wordBreak: cs.wordBreak,
              right: r.right,
              cellRight: cell.right,
              visible: r.width > 0 && r.height > 0,
            };
          }),
        );
        const full = codes.find((c) => c.text.toLowerCase() === s.sha256.toLowerCase());
        expect(full, `来源 ${key}：<code> 须包含完整 64 位 ${s.sha256}`).toBeTruthy();
        expect(full!.visible).toBe(true);
        expect(full!.font, '等宽字体').toMatch(/mono|menlo|consolas|courier/i);
        expect(full!.wordBreak, 'word-break: break-all').toBe('break-all');
        expect(full!.right, '<code> 不超出视口').toBeLessThanOrEqual(width + 0.5);
        expect(full!.right, '<code> 不超出所在单元格').toBeLessThanOrEqual(full!.cellRight + 0.5);
      }
      expect(await wrappedNums(page, 'main'), '.num 不折行').toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), '无横向滚动').toBe(0);
      const inner = await page.locator('main table.stat').evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth));
      expect(inner, '来源表内无横向滚动').toEqual(inner.map(() => 0));
    });
  }

  test('#/market 展开来源后跳「关于数据」可见完整哈希；#/relic-income 正文零哈希泄漏且跳转正常', async ({ page }) => {
    await page.goto('./#/market');
    await page.locator('main summary', { hasText: '计算规则与数据来源' }).click();
    await page.locator('main a', { hasText: '关于数据' }).first().click();
    await expect(page).toHaveURL(/#\/about-data$/);
    await expect(page.locator('main table.stat')).toBeVisible();
    expect(await page.locator('main').innerText()).toContain(MARKET);

    await page.goto('./#/relic-income');
    await expect(page.locator('main h1').first()).toBeVisible();
    await openAllDetails(page);
    const text = (await page.locator('main').textContent()) ?? '';
    expect(text).not.toContain(RELIC);
    expect(text).not.toMatch(/SHA-?256/i);
    expect(hashesIn(text)).toEqual([]);
    const sentence = page.locator('main p', { hasText: '数据所用游戏 .dat 的固定版本与校验信息见' });
    await expect(sentence).toHaveCount(1);
    await sentence.locator('a', { hasText: '关于数据' }).click();
    await expect(page).toHaveURL(/#\/about-data$/);
    await expect(page.locator('main table.stat')).toBeVisible();
  });
});

const PAGES = Object.entries(JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8')) as Record<string, { route?: string }>)
  .map(([key, meta]) => meta.route ?? key)
  .filter((r) => r !== '/about-data');
const RECORD_TABLES = !!process.env.STATIC_SWEEP_RECORD;
if (RECORD_TABLES) assert.ok(!process.env.CI && !process.env.CI_BROWSER_MODE, 'Golden recording is forbidden in CI');

async function openDetailsWithPlayerReadiness(page: Page, route: string) {
  if (route === '/maps') {
    await prepareMapsStaticPage(page);
    return;
  }
  if (route === '/formations') {
    await prepareFormationsStaticPage(page);
    return;
  }
  await openAllDetails(page);
}

const SHARDS = 8;
const TABLES_FIXTURE = 'data/fixtures/e2e/fixtures/v0300-338-tables.json';
const recordedTables: Record<string, TableStyle[]> = {};
const recordedVisits = new Set<string>();
const historicalTableGolden: Record<string, TableStyle[]> = existsSync(TABLES_FIXTURE)
  ? (JSON.parse(readFileSync(TABLES_FIXTURE, 'utf8')) as Record<string, TableStyle[]>)
  : {};
const tableFixtureGroups = [{ file: TABLES_FIXTURE, keys: Object.keys(historicalTableGolden), golden: historicalTableGolden }];
const tableKeyOwners = explicitTableKeyOwners(tableFixtureGroups);
const tableGolden = { ...historicalTableGolden };
const recordTableFixtures = createTableFixtureWriter(tableFixtureGroups);

test.describe('全站静态页表格样式基准与正文零哈希泄漏巡检', () => {
  test.describe.configure({ mode: staticSweepMode(RECORD_TABLES) });
  if (RECORD_TABLES) {
    // eslint-disable-next-line no-empty-pattern -- Playwright requires destructured fixtures.
    test.beforeAll(({}, info) => {
      assert.equal(info.config.workers, 1, 'Golden recording requires one worker');
      assert.equal(info.config.shard, null, 'Golden recording cannot use Playwright shards');
      assert.ok(!process.env.CI_BROWSER_SHARD && !process.argv.some((arg) => /^--test-list(?:=|$)/.test(arg)), 'Golden recording cannot use case partitions');
      assert.equal(info.project.repeatEach, 1, 'Golden recording cannot repeat cases');
    });
    test.afterAll(() => {
      assertCompleteRecord(recordedTables, recordedVisits, [...tableKeyOwners.keys()]);
      recordTableFixtures(recordedTables);
    });
  }

  test('守卫：静态页清单精确 846 页且双宽表格基准覆盖完整', () => {
    assertStaticPageInventory(PAGES, {
      expectedCount: EXPECTED_STATIC_PAGE_COUNT,
      requiredRoutes: REQUIRED_STATIC_ROUTES,
    });
    test.skip(RECORD_TABLES);
    const report = assertTableGoldenCoverage(PAGES, STATIC_TABLE_WIDTHS, tableGolden, { minWithTables: 20 });
    expect(report.actualKeyCount).toBe(report.expectedKeyCount);
  });

  for (const { width, group: shard, routes: mine, families } of staticSweepPlan(PAGES, SHARDS, RECORD_TABLES)) {
    test(`@${width} 全部静态页（第 ${shard + 1}/${SHARDS} 组）：真实冷启动表格样式不变且正文无长哈希泄漏`, async ({ page }) => {
      test.setTimeout(600_000);
      await page.setViewportSize({ width, height: 900 });
      const diffs: string[] = [];
      const badHashes: string[] = [];
      const visited: string[] = [];
      const seen: string[] = [];
      for (const route of mine) {
        await coldStaticPage(page, route, openDetailsWithPlayerReadiness);
        const sampled = await sampleStaticPage(page, { includeText: !RECORD_TABLES && families.includes('hash') });
        const got = sampled.tables;
        const key = `${width} ${route}`;
        visited.push(route);
        if (RECORD_TABLES) {
          assert.ok(!recordedVisits.has(key), `Repeated recorded visit: ${key}`);
          recordedTables[key] = got;
          recordedVisits.add(key);
        } else {
          const expected = Object.prototype.hasOwnProperty.call(tableGolden, key) ? tableGolden[key] : undefined;
          const failures = staticPageFailures(
            {
              route,
              width,
              tables: got,
              tableDetails: sampled.tableDetails,
              mapId: sampled.mapId,
              matchSize: sampled.matchSize,
              expected,
              text: sampled.text,
            },
            hashesIn,
          );
          diffs.push(...failures.tableDiffs);
          badHashes.push(...failures.badHashes);
          if (families.includes('hash') && (route === '/relic-income' || route === '/market')) seen.push(route);
        }
      }
      expect.soft(visited, '防空转：本组每条静态路由都实际冷启动读取').toEqual(mine);
      if (families.includes('hash')) {
        expect.soft(seen.sort(), '防空转：本组应读到的市场 / 文物收入页都读到了').toEqual(mine.filter((r) => r === '/relic-income' || r === '/market').sort());
        expect.soft(badHashes, '正文（含折叠内容）没有 64 位十六进制或已知 sha256 片段').toEqual([]);
      }
      expect.soft(diffs, '其他页面表格的计算样式与基准一致').toEqual([]);
    });
  }
});
