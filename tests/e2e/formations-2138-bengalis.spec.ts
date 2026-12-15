import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const ROUTE_ID = 'bengalis-elephant-elephant-archer';
const FIRST_ROUTE_ID = 'bengalis-light-cav-ratha';
const DIRECT_ROUTE = `/formations?civ=Bengalis&route=${ROUTE_ID}`;
const WEAKNESS = '大乘仅让村民和僧侣少占10%人口，双象不减费。金紧遇枪兵，留前排象兵，靶场改出精锐掷矛手。补象仍耗食金';
const FIRST_WEAKNESS = '遇常规无折扣精锐掷矛可切近战态反制，遇高折扣或帝王掷矛仍须轻骑清场；无骑士火枪炮冲车，缺扳指帕提亚钢甲';
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const THEMES = ['light', 'dark'] as const;
const FORBIDDEN_DUEL_UNITS = ['6', '7'];
const FORBIDDEN_PRODUCTION_UNITS = [6, 7];
const FORBIDDEN_PRODUCTION_TECHS = [833, 834];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectBengalisDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Bengalis',
    age: '4',
    techs: [],
    rows: [
      { uid: '1134', qty: '15' },
      { uid: '875', qty: '15' },
    ],
  });
  expect(decoded.input.a.rows.map((row) => row.uid).filter((uid) => FORBIDDEN_DUEL_UNITS.includes(uid))).toEqual([]);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({
    civ: 'Franks',
    age: '4',
    techs: [],
    rows: [{ uid: '569', qty: '10' }],
  });
}

type DecodedProduction = {
  config: {
    civ: string;
    age: number;
    walk: number;
    farm: number;
    techs: number[];
    rows: { unit: number; building: number; count: string }[];
  };
  errors: string[];
};

function decodeProductionWithDomain(search: string): DecodedProduction {
  const output = execFileSync(
    process.execPath,
    [join(REPO_ROOT, 'node_modules/vite-node/vite-node.mjs'), join(REPO_ROOT, 'tests/e2e/helpers/decodeProductionCli.ts'), search],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return JSON.parse(output) as DecodedProduction;
}

function expectBengalisProductionQuery(params: URLSearchParams): void {
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Bengalis', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 1134, building: 101, count: '1' },
    { unit: 875, building: 87, count: '1' },
  ]);
  expect(decoded.config.techs.filter((id) => FORBIDDEN_PRODUCTION_TECHS.includes(id))).toEqual([]);
  expect(decoded.config.rows.map((row) => row.unit).filter((uid) => FORBIDDEN_PRODUCTION_UNITS.includes(uid))).toEqual([]);
}

test('孟加拉双象新旧入口单向落地、双路线切换与 51 字短板双宽双主题排版', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      const label = `${viewport.width}px ${theme}`;
      await openHash('/civs', { ready: '#grid .card', viewport, theme });
      await openHash(`/civ/Bengalis#formation-${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Bengalis&route=${ROUTE_ID}$`));
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused();

      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });

      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Bengalis&route=${ROUTE_ID}$`));
      const result = page.getByTestId('formations-result');
      const tabs = result.getByRole('tab');
      await expect(tabs).toHaveCount(2);
      await expect(tabs.nth(0)).toContainText('零粮精锐战车（近远双态）＋轻型骑兵');
      await expect(tabs.nth(1)).toContainText('大乘双象：精锐象兵＋精锐骑象射手');
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(result.locator('[data-testid="formation-route-panel"] [aria-current="step"]')).toContainText('帝王时代');
      await expect(result.locator('[data-testid="formation-route-panel"] .fm-pill-candidate')).toHaveCount(0);
      await expect(page.locator(`#formation-${ROUTE_ID}-support-tech-833`)).toHaveAttribute('href', '#/tech/833?civ=Bengalis');
      await expect(page.locator(`#formation-${ROUTE_ID}-support-tech-834`)).toHaveAttribute('href', '#/tech/834?civ=Bengalis');

      await tabs.nth(0).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Bengalis&age=4&route=${FIRST_ROUTE_ID}$`));
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${FIRST_ROUTE_ID}`)).toHaveText('零粮精锐战车（近远双态）＋轻型骑兵');
      await expect(page.locator('.fm-weakness-text')).toHaveText(FIRST_WEAKNESS);

      await tabs.nth(1).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Bengalis&age=4&route=${ROUTE_ID}$`));
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toHaveText('大乘双象：精锐象兵＋精锐骑象射手');
      const weakness = page.locator('.fm-weakness-text');
      await expect(weakness).toHaveText(WEAKNESS);
      const metrics = await weakness.evaluate((el) => {
        const style = getComputedStyle(el);
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
        const lines: { top: number; bottom: number }[] = [];
        for (const rect of rects) {
          if (!lines.some((line) => rect.top < line.bottom - 2 && rect.bottom > line.top + 2)) lines.push({ top: rect.top, bottom: rect.bottom });
        }
        return {
          lines: lines.length,
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          clientHeight: el.clientHeight,
          scrollHeight: el.scrollHeight,
          textOverflow: style.textOverflow,
          whiteSpace: style.whiteSpace,
        };
      });
      expect(metrics.lines, `${label} 短板完整换行`).toBeGreaterThan(1);
      expect(metrics.scrollWidth, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
      expect(metrics.scrollHeight, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
      expect(metrics.textOverflow, `${label} 短板无省略截断`).not.toBe('ellipsis');
      expect(metrics.whiteSpace, `${label} 短板允许换行`).not.toBe('nowrap');
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
    }
  }
});

test('孟加拉双象单位资料回焦与双工具等价带入（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      for (const uid of [1134, 875] as const) {
        const entity = page.locator(`#formation-${ROUTE_ID}-roster-unit-${uid}`);
        await expect(entity).toHaveAttribute('href', `#/unit/${uid}?civ=Bengalis`);
        await entity.click();
        await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
        expect(new URL(page.url()).hash).toBe(`#/unit/${uid}?civ=Bengalis`);
        await page.goBack();
        await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Bengalis&route=${ROUTE_ID}$`));
        await expect(entity).toBeFocused({ timeout: 10_000 });
      }

      await expect(page.locator('#fm-duel')).toBeDisabled();
      expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
      const productionHref = await readConfirmedProductionHref(page);
      expect(productionHref).toBeTruthy();
      expectBengalisProductionQuery(queryFromHref(productionHref!));

      await openProductionViaConfirm(page);
      await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
      expectBengalisProductionQuery(hashParams(page));

      await openHash(`${DIRECT_ROUTE}&kind=rush&eg=1`, { ready: '#fm-duel', viewport, theme });
      const duelHref = await page.locator('#fm-duel').getAttribute('href');
      expect(duelHref).toBeTruthy();
      expectBengalisDuelQuery(queryFromHref(duelHref!));
      await page.locator('#fm-duel').click();
      await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
      expectBengalisDuelQuery(hashParams(page));
    }
  }
});
