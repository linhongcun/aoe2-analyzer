import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

const ROUTE_ID = 'ethiopians-arbalester-halberdier-bbc';
const SECOND_ROUTE_ID = 'ethiopians-siege-onager-skirmisher';
const HIGH_ROUTE_ID = 'ethiopians-heavy-camel-siege-onager-skirmisher';
const LOW_ROUTE_ID = 'ethiopians-halberdier-skirmisher-zero-gold';
const DIRECT_ROUTE = `/formations?civ=Ethiopians&route=${ROUTE_ID}`;
const ENEMY_ROUTE = `${DIRECT_ROUTE}&kind=rush&eg=1`;
const WEAKNESS = '仅长枪升级免费，长戟须付费升级，正面护弓炮。重骑常绕侧可从马厩补重装骆驼追防，城堡研究龙脉后才少受骑乘单位3点伤害';
const SECOND_WEAKNESS = '扭绞机重投链成本高且未成型怕骑兵拉扯；大半径溅射同步放大友伤，严禁混战贴脸盲砸';
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const THEMES = ['light', 'dark'] as const;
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
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '492', qty: '14' },
    { uid: '359', qty: '14' },
    { uid: '36', qty: '2' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('330');
  expect(decoded.input.a.techs).not.toContain('574');
  expect(decoded.input.a.techs).not.toContain('575');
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

test('埃塞俄比亚劲弩长戟手推炮新旧入口单向落地、四路线切换与三档排版', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      const label = `${viewport.width}px ${theme}`;
      await openHash('/civs', { ready: '#grid .card', viewport, theme });
      await openHash(`/civ/Ethiopians#formation-${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused();

      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });

      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
      const result = page.getByTestId('formations-result');
      const tabs = result.getByRole('tab');
      await expect(tabs).toHaveCount(4);
      await expect(tabs.nth(0)).toContainText('高射速劲弩手＋长戟兵＋扭绞机手推炮');
      await expect(tabs.nth(1)).toContainText('窄口与反高远甲切大溅射重投');
      await expect(tabs.nth(2)).toContainText('龙脉重装骆驼＋扭绞机重投＋精锐掷矛手');
      await expect(tabs.nth(3)).toContainText('长戟兵＋精锐掷矛手');
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(result.locator('[data-testid="formation-route-panel"] [aria-current="step"]')).toContainText('帝王时代');
      await expect(result.locator('[data-testid="formation-route-panel"] .fm-pill-candidate')).toHaveCount(0);

      await tabs.nth(1).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&age=4&route=${SECOND_ROUTE_ID}(?:&unlock=\\d+)?$`));
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${SECOND_ROUTE_ID}`)).toHaveText('窄口与反高远甲切大溅射重投，按需极速弯刀反制敌炮');
      await expect(page.locator('.fm-weakness-text')).toHaveText(SECOND_WEAKNESS);

      if (viewport.width === 1280 && theme === 'light') {
        await page.getByTestId('fm-tier-card-high').click();
        await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&age=4&route=${HIGH_ROUTE_ID}$`));
        await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('fm-roster-qty-330')).toContainText('12 名');
        await expect(page.getByTestId('fm-roster-qty-588')).toContainText('6 名');
        await expect(page.getByTestId('fm-roster-qty-6')).toContainText('12 名');

        await page.getByTestId('fm-tier-card-low').click();
        await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&age=4&route=${LOW_ROUTE_ID}$`));
        await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
        await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
        await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
      }

      await tabs.nth(0).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&age=4&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toHaveText('高射速劲弩手＋长戟兵＋扭绞机手推炮');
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

test('埃塞俄比亚劲弩长戟手推炮单位资料回焦与双工具等价带入（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      for (const uid of [492, 359, 36] as const) {
        const entity = page.locator(`#formation-${ROUTE_ID}-roster-unit-${uid}`);
        await expect(entity).toHaveAttribute('href', `#/unit/${uid}?civ=Ethiopians`);
        await entity.click();
        await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
        expect(new URL(page.url()).hash).toBe(`#/unit/${uid}?civ=Ethiopians`);
        await page.goBack();
        await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Ethiopians&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
        await expect(entity).toBeFocused({ timeout: 10_000 });
      }

      await expect(page.locator('#fm-duel')).toBeDisabled();
      expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
      const productionHref = await readConfirmedProductionHref(page);
      expect(productionHref).toBeTruthy();
      expectEthiopiansProductionQuery(queryFromHref(productionHref!));
      await openProductionViaConfirm(page);
      await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
      expectEthiopiansProductionQuery(hashParams(page));

      await openHash(ENEMY_ROUTE, { ready: '[data-testid="fm-unlock-gate-card"]', viewport, theme });
      await ensureBatchUnlocked(page);
      await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
      const duelHref = await page.locator('#fm-duel').getAttribute('href');
      expect(duelHref).toBeTruthy();
      expectEthiopiansDuelQuery(queryFromHref(duelHref!));
      await page.locator('#fm-duel').click();
      await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
      expectEthiopiansDuelQuery(hashParams(page));
    }
  }
});
