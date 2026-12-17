import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

const ROUTE_ID = 'portuguese-cavalier-gunpowder-bbc';
const FIRST_ROUTE_ID = 'portuguese-arbalest-halberdier-bbc';
const LOW_ROUTE_ID = 'portuguese-halberdier-skirmisher-zero-gold';
const DIRECT_ROUTE = `/formations?civ=Portuguese&route=${ROUTE_ID}`;
const ENEMY_ROUTE = `${DIRECT_ROUTE}&kind=rush&eg=1`;
const WEAKNESS = '耗金高。封闭图窄口步弓密集、城堡有余力且能付升级费，可换精锐风琴炮代火枪，多弹齐射无溅射，留炮拆防。默认PK未选火绳枪';
const FIRST_WEAKNESS = '葡萄牙无翼骑兵、游侠、重装骑马弩、重冲、重投、重弩炮、重骑射与骆驼系';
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

function expectPortugueseDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Portuguese',
    age: '4',
    techs: [],
    rows: [
      { uid: '283', qty: '14' },
      { uid: '5', qty: '14' },
      { uid: '36', qty: '2' },
    ],
  });
  expect(decoded.input.a.techs).not.toContain('573');
  expect(decoded.input.a.techs).not.toContain('1003');
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('1003');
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

function expectPortugueseProductionQuery(params: URLSearchParams): void {
  expect(params.get('techs')).toBe('47');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Portuguese', age: 4, walk: 3, farm: 1, techs: [47] });
  expect(decoded.config.rows).toEqual([
    { unit: 283, building: 101, count: '1' },
    { unit: 5, building: 87, count: '1' },
    { unit: 36, building: 49, count: '1' },
  ]);
  expect(decoded.config.techs).not.toContain(1003);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(1003);
}

test('葡萄牙重骑火枪手推炮新旧入口单向落地、三路线切换与 59 字短板双宽双主题排版', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      const label = `${viewport.width}px ${theme}`;
      await openHash('/civs', { ready: '#grid .card', viewport, theme });
      await openHash(`/civ/Portuguese#formation-${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Portuguese&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused();

      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });

      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Portuguese&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
      const result = page.getByTestId('formations-result');
      const tabs = result.getByRole('tab');
      await expect(tabs).toHaveCount(3);
      await expect(tabs.nth(0)).toContainText('折价劲弩手＋长戟兵＋火绳枪手推炮');
      await expect(tabs.nth(1)).toContainText('折价重装骑士＋火绳枪火枪手＋火绳枪手推炮');
      await expect(tabs.nth(2)).toContainText('长戟兵＋精锐掷矛手');
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(result.locator('[data-testid="formation-route-panel"] [aria-current="step"]')).toContainText('帝王时代');
      await expect(result.locator('[data-testid="formation-route-panel"] .fm-pill-candidate')).toHaveCount(0);
      await expect(page.locator(`#formation-${ROUTE_ID}-support-tech-47`)).toHaveAttribute('href', '#/tech/47?civ=Portuguese');
      await expect(page.locator(`#formation-${ROUTE_ID}-support-tech-573`)).toHaveAttribute('href', '#/tech/573?civ=Portuguese');
      await expect(page.locator(`#formation-${ROUTE_ID}-support-tech-573`)).toContainText('火绳枪');
      await expect(page.locator(`#formation-${ROUTE_ID}-support-unit-283`)).toHaveAttribute('href', '#/unit/283?civ=Portuguese');

      await tabs.nth(0).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Portuguese&age=4&route=${FIRST_ROUTE_ID}(?:&unlock=\\d+)?$`));
      await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${FIRST_ROUTE_ID}`)).toHaveText('折价劲弩手＋长戟兵＋火绳枪手推炮');
      await expect(page.locator('.fm-weakness-text')).toHaveText(FIRST_WEAKNESS);
      await expect(page.locator(`#formation-${FIRST_ROUTE_ID}-support-tech-573`)).toHaveAttribute('href', '#/tech/573?civ=Portuguese');

      await tabs.nth(2).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Portuguese&age=4&route=${LOW_ROUTE_ID}$`));
      await expect(page.locator(`#formation-${LOW_ROUTE_ID}`)).toHaveText('长戟兵＋精锐掷矛手');
      await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

      await tabs.nth(1).click();
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Portuguese&age=4&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toHaveText('折价重装骑士＋火绳枪火枪手＋火绳枪手推炮');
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

test('葡萄牙重骑火枪手推炮单位资料回焦与双工具等价带入（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme });
      for (const uid of [283, 5, 36] as const) {
        const entity = page.locator(`#formation-${ROUTE_ID}-roster-unit-${uid}`);
        await expect(entity).toHaveAttribute('href', `#/unit/${uid}?civ=Portuguese`);
        await entity.click();
        await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
        expect(new URL(page.url()).hash).toBe(`#/unit/${uid}?civ=Portuguese`);
        await page.goBack();
        await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Portuguese&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
        await expect(entity).toBeFocused({ timeout: 10_000 });
      }

      await expect(page.locator('#fm-duel')).toBeDisabled();
      expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
      const productionHref = await readConfirmedProductionHref(page);
      expect(productionHref).toBeTruthy();
      expectPortugueseProductionQuery(queryFromHref(productionHref!));
      await openProductionViaConfirm(page);
      await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
      expectPortugueseProductionQuery(hashParams(page));

      await openHash(ENEMY_ROUTE, { ready: '[data-testid="fm-unlock-gate-card"]', viewport, theme });
      await ensureBatchUnlocked(page);
      await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
      const duelHref = await page.locator('#fm-duel').getAttribute('href');
      expect(duelHref).toBeTruthy();
      expectPortugueseDuelQuery(queryFromHref(duelHref!));
      await page.locator('#fm-duel').click();
      await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
      expectPortugueseDuelQuery(hashParams(page));
      const techDetails = page.locator('.mix-side.side-a .mix-techs');
      await expect(techDetails).toHaveCount(1);
      if ((await techDetails.getAttribute('open')) === null) await techDetails.locator('summary').click();
      const arquebus = page.locator('#mix-a-tech-573');
      await expect(arquebus).toBeVisible();
      await expect(arquebus).toBeEnabled();
      await expect(arquebus).not.toBeChecked();
    }
  }
});
