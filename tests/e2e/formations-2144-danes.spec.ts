import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';
import { expectedBaselineQtys, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const THEMES = ['light', 'dark'] as const;
const ROUTES = [
  {
    id: 'danes-jomsviking-so-skirmisher',
    title: '精锐约姆斯维京＋北方人之怒重型投石车＋精锐掷矛手',
    weakness: '无劲弩、火枪、手推炮、重骑与游侠。重型投石车自动交战极易误伤前排约姆斯，须控火或拉距。重骑压线且城堡忙时兵营可暂补长戟',
    units: [
      { id: 2712, zh: '精锐约姆斯维京' },
      { id: 588, zh: '重型投石车' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    productionRows: [
      { unit: 2712, building: 82, count: '1' },
      { unit: 588, building: 49, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
  },
  {
    id: 'danes-hmc-jomsviking-ram',
    title: '全科满配重装骑马弩兵＋精锐约姆斯维京',
    weakness: '重装骑马弩怕重骑、强弓和精锐掷矛，靠约姆斯护住前排。重骑压线且城堡忙时，可从兵营临时补长戟拦骑',
    units: [
      { id: 2701, zh: '重装骑马弩兵' },
      { id: 2712, zh: '精锐约姆斯维京' },
    ],
    productionRows: [
      { unit: 2701, building: 87, count: '1' },
      { unit: 2712, building: 82, count: '1' },
    ],
  },
] as const;
const [FIRST_ROUTE, SECOND_ROUTE] = ROUTES;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

type DanesRoute = (typeof ROUTES)[number];

function directRoute(route: DanesRoute): string {
  return `/formations?civ=Danes&route=${route.id}`;
}

function enemyRoute(route: DanesRoute): string {
  return `/formations?civ=Danes&route=${route.id}&kind=rush&eg=1`;
}

function enemyUrlPattern(route: DanesRoute): RegExp {
  return new RegExp(`#\\/formations\\?civ=Danes&route=${route.id}&kind=rush&eg=1$`);
}

function directUrlPattern(route: DanesRoute): RegExp {
  return new RegExp(`#\\/formations\\?civ=Danes&route=${route.id}$`);
}

function tabUrlPattern(route: DanesRoute): RegExp {
  return new RegExp(`#\\/formations\\?civ=Danes&age=4&route=${route.id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectDanesDuelQuery(params: URLSearchParams, route: DanesRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Danes');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(
    route.units.map(({ id }, idx) => ({ uid: String(id), qty: expectedBaselineQtys(route.units.map(({ id }) => id))[idx]! })),
  );
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('359');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual([]);
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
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

function expectDanesProductionQuery(params: URLSearchParams, route: DanesRoute): void {
  expect(params.get('civ')).toBe('Danes');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Danes');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(359);
  expect(decoded.config.rows.map((row) => row.building)).not.toContain(12);
}

async function expectWeaknessComplete(page: Page, text: string, label: string): Promise<void> {
  const weakness = page.locator('.fm-weakness-text');
  await expect(weakness).toHaveText(text);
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
}

test('丹麦双路线新旧入口单向落地、切换与 59/47 字短板双宽双主题排版', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      const label = `${viewport.width}px ${theme}`;
      await openHash('/civs', { ready: '#grid .card', viewport, theme });
      for (const route of ROUTES) {
        await openHash(`/civ/Danes#formation-${route.id}`, { ready: `#formation-${route.id}`, viewport, theme });
        await expect(page).toHaveURL(directUrlPattern(route));
        await expect(page.locator(`#formation-${route.id}`)).toBeFocused();
        await page.goBack();
        await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });
      }

      await openHash(directRoute(FIRST_ROUTE), { ready: `#formation-${FIRST_ROUTE.id}`, viewport, theme });
      await expect(page).toHaveURL(directUrlPattern(FIRST_ROUTE));
      const result = page.getByTestId('formations-result');
      const tabs = result.getByRole('tab');
      await expect(tabs).toHaveCount(5);
      await expect(tabs.nth(0)).toContainText(FIRST_ROUTE.title);
      await expect(tabs.nth(1)).toContainText(SECOND_ROUTE.title);
      await expect(tabs.nth(2)).toContainText('哈马思克长戟＋北方人之怒重投＋精锐掷矛手');
      await expect(tabs.nth(3)).toContainText('精锐约姆斯维京＋精锐掷矛手');
      await expect(tabs.nth(4)).toContainText('哈马思克长戟兵＋精锐掷矛手');
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'false');
      await expect(result.locator('[data-testid="formation-route-panel"] [aria-current="step"]')).toContainText('帝王时代');
      await expect(result.locator('[data-testid="formation-route-panel"] .fm-pill-candidate')).toHaveCount(0);
      await expect(page.locator(`#formation-${FIRST_ROUTE.id}-support-tech-1484`)).toHaveAttribute('href', '#/tech/1484?civ=Danes');
      await expect(page.locator(`#formation-${FIRST_ROUTE.id}-support-tech-1484`)).toContainText('哈马思克');
      await expect(page.locator(`#formation-${FIRST_ROUTE.id}-support-tech-1483`)).toHaveAttribute('href', '#/tech/1483?civ=Danes');
      await expect(page.locator(`#formation-${FIRST_ROUTE.id}-support-unit-588`)).toHaveAttribute('href', '#/unit/588?civ=Danes');
      await expect(page.locator(`#formation-${FIRST_ROUTE.id}`)).toHaveText(FIRST_ROUTE.title);
      await expectWeaknessComplete(page, FIRST_ROUTE.weakness, `${label} 守点卡`);

      await tabs.nth(1).click();
      await expect(page).toHaveURL(tabUrlPattern(SECOND_ROUTE));
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${SECOND_ROUTE.id}`)).toHaveText(SECOND_ROUTE.title);
      await expect(page.locator('.fm-weakness-text')).toHaveText(SECOND_ROUTE.weakness);

      await tabs.nth(0).click();
      await expect(page).toHaveURL(tabUrlPattern(FIRST_ROUTE));
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${FIRST_ROUTE.id}`)).toHaveText(FIRST_ROUTE.title);
      await expect(page.locator('.fm-weakness-text')).toHaveText(FIRST_ROUTE.weakness);

      await openHash(directRoute(SECOND_ROUTE), { ready: `#formation-${SECOND_ROUTE.id}`, viewport, theme });
      await expect(page).toHaveURL(directUrlPattern(SECOND_ROUTE));
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(result.locator('[data-testid="formation-route-panel"] [aria-current="step"]')).toContainText('帝王时代');
      await expect(result.locator('[data-testid="formation-route-panel"] .fm-pill-candidate')).toHaveCount(0);
      await expect(page.locator(`[id^="formation-${SECOND_ROUTE.id}-support-tech-"]`)).toHaveCount(1);
      await expect(page.locator(`#formation-${SECOND_ROUTE.id}-support-tech-1484`)).toHaveAttribute('href', '#/tech/1484?civ=Danes');
      await expect(page.locator(`[id^="formation-${SECOND_ROUTE.id}-support-building-"]`)).toHaveCount(0);
      await expect(page.locator(`#formation-${SECOND_ROUTE.id}`)).toHaveText(SECOND_ROUTE.title);
      await expectWeaknessComplete(page, SECOND_ROUTE.weakness, `${label} 机动卡`);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
    }
  }
});

test('丹麦双路线单位资料回焦与混编 PK / 持续生产实点解码等价（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(420_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      for (const route of ROUTES) {
        await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport, theme });
        for (const unit of route.units) {
          const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
          await expect(entity).toContainText(unit.zh);
          await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Danes`);
          await entity.click();
          await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
          expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Danes`);
          await page.goBack();
          await expect(page).toHaveURL(directUrlPattern(route));
          await expect(entity).toBeFocused({ timeout: 10_000 });
        }

        await expect(page.locator('#fm-duel')).toBeDisabled();
        expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
        const productionHref = await readConfirmedProductionHref(page);
        expect(productionHref).toBeTruthy();
        expectDanesProductionQuery(queryFromHref(productionHref!), route);
        await openProductionViaConfirm(page);
        await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
        expectDanesProductionQuery(hashParams(page), route);

        await openHash(enemyRoute(route), { ready: '#fm-duel', viewport, theme });
        const primary = page.locator('#fm-duel');
        const duelHref = await primary.getAttribute('href');
        expect(duelHref).toBeTruthy();
        expectDanesDuelQuery(queryFromHref(duelHref!), route);
        await primary.click();
        await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
        expectDanesDuelQuery(hashParams(page), route);
        await page.goBack();
        await expect(page).toHaveURL(enemyUrlPattern(route));
      }
    }
  }
});
