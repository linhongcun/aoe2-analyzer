import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

const ROUTE_ID = 'ethiopians-arbalester-halberdier-bbc';
const SECOND_ROUTE_ID = 'ethiopians-siege-onager-skirmisher';
const DIRECT_ROUTE = `/formations?civ=Ethiopians&route=${ROUTE_ID}`;
const WEAKNESS = '仅长枪升级免费，长戟须付费升级，正面护弓炮。重骑常绕侧可从马厩补重装骆驼追防，城堡研究龙脉后才少受骑乘单位3点伤害';
const SECOND_WEAKNESS = '扭绞机重投链成本高且未成型怕骑兵拉扯；大半径溅射同步放大友伤，严禁混战贴脸盲砸';
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const THEMES = ['light', 'dark'] as const;
const EXPECTED_ETHIOPIANS_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '377', '437', '602'];
const EXPECTED_FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectEthiopiansDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Ethiopians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(EXPECTED_ETHIOPIANS_DUEL_TECHS);
  expect(decoded.input.a.rows).toEqual([
    { uid: '492', qty: '10' },
    { uid: '359', qty: '10' },
    { uid: '36', qty: '10' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('330');
  expect(decoded.input.a.techs).not.toContain('574');
  expect(decoded.input.a.techs).not.toContain('575');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(EXPECTED_FRANKS_DUEL_TECHS);
  expect(decoded.input.b.rows).toEqual([
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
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

function expectEthiopiansProductionQuery(params: URLSearchParams): void {
  expect(params.get('techs')).toBe('47');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Ethiopians');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([47]);
  expect(decoded.config.rows).toEqual([
    { unit: 492, building: 87, count: '1' },
    { unit: 359, building: 12, count: '1' },
    { unit: 36, building: 49, count: '1' },
  ]);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(330);
  expect(decoded.config.techs).not.toContain(574);
  expect(decoded.config.techs).not.toContain(575);
}

test('埃塞俄比亚劲弩长戟手推炮新旧入口单向落地、双路线切换与 57 字短板双宽双主题排版', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      const label = `${viewport.width}px ${theme}`;
      await openHash('/civs', { ready: '#grid .card', viewport, theme });
      await openHash(`/civ/Ethiopians#formation-${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&route=${ROUTE_ID}$`));
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused();

      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });

      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&route=${ROUTE_ID}$`));
      const result = page.getByTestId('formations-result');
      const tabs = result.getByRole('tab');
      await expect(tabs).toHaveCount(2);
      await expect(tabs.nth(0)).toContainText('高射速劲弩手＋长戟兵＋扭绞机手推炮');
      await expect(tabs.nth(1)).toContainText('窄口与反高远甲切大溅射重投');
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(result.locator('[data-testid="formation-route-panel"] .formation-age-badge')).toContainText('帝王时代');
      await expect(result.locator('[data-testid="formation-route-panel"] .formation-candidate-badge')).toHaveCount(0);

      await tabs.nth(1).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&age=4&route=${SECOND_ROUTE_ID}$`));
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${SECOND_ROUTE_ID}`)).toHaveText('窄口与反高远甲切大溅射重投，按需极速弯刀反制敌炮');
      await expect(page.locator('.formation-weakness p')).toHaveText(SECOND_WEAKNESS);

      await tabs.nth(0).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&age=4&route=${ROUTE_ID}$`));
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toHaveText('高射速劲弩手＋长戟兵＋扭绞机手推炮');
      const weakness = page.locator('.formation-weakness p');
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

test('埃塞俄比亚劲弩长戟手推炮单位资料回焦与双工具等价带入（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      for (const uid of [492, 359, 36] as const) {
        const entity = page.locator(`#formation-${ROUTE_ID}-unit-${uid}`);
        await expect(entity).toHaveAttribute('href', `#/unit/${uid}?civ=Ethiopians`);
        await entity.click();
        await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
        expect(new URL(page.url()).hash).toBe(`#/unit/${uid}?civ=Ethiopians`);
        await page.goBack();
        await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&route=${ROUTE_ID}$`));
        await expect(entity).toBeFocused({ timeout: 10_000 });
      }

      const duelHref = await page.locator('.formation-action-primary').getAttribute('href');
      const productionHref = await page.locator('.formation-action-secondary').getAttribute('href');
      expect(duelHref).toBeTruthy();
      expect(productionHref).toBeTruthy();
      expectEthiopiansDuelQuery(queryFromHref(duelHref!));
      expectEthiopiansProductionQuery(queryFromHref(productionHref!));

      await page.locator('.formation-action-primary').click();
      await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
      expectEthiopiansDuelQuery(hashParams(page));

      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&route=${ROUTE_ID}$`));
      await expect(page.locator('.formation-action-secondary')).toBeVisible({ timeout: 10_000 });
      await page.locator('.formation-action-secondary').click();
      await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
      expectEthiopiansProductionQuery(hashParams(page));
    }
  }
});
