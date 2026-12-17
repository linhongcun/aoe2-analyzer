import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const KAMAYUK_ID = 'incas-kamayuk-skirmisher';
const BALANCED_ID = 'incas-kamayuk-ranged-trebuchet';
const HIGH_ID = 'incas-kamayuk-arbalester-trebuchet';
const SLINGER_ID = 'incas-halberdier-slinger-zero-gold';
const CHAMPI_ID = 'incas-champi-candidate';
const KAMAYUK_TITLE = '印加枪兵长＋按弓兵压力加入精锐掷矛手';
const BALANCED_TITLE = '精锐印加枪兵长＋掷矛／投石手＋巨型投石机';
const HIGH_TITLE = '精锐印加枪兵长＋劲弩手＋巨型投石机';
const SLINGER_TITLE = '折价长戟兵＋精锐掷矛／零金投石手';
const CHAMPI_TITLE = '精锐蔷琵战士';
const BALANCED_WEAKNESS = '巨投与枪兵长争城堡队列，远程搭档需按敌情切换';
const HIGH_WEAKNESS = '缺骑兵机动，枪兵长依赖城堡产能，双金续兵压力大';
const SLINGER_WEAKNESS = '无马厩轻骑缺机动切攻城；免金仅指训练 0 金，升级与特科费另计';
const FRANKS_ROWS = [{ uid: '569', qty: '10' }];
const ROUTE_IDS = [KAMAYUK_ID, BALANCED_ID, HIGH_ID, SLINGER_ID, CHAMPI_ID] as const;
const viewport = { width: 1280, height: 900 };
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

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

function decodeProduction(search: string): DecodedProduction {
  const output = execFileSync(
    process.execPath,
    [join(REPO_ROOT, 'node_modules/vite-node/vite-node.mjs'), join(REPO_ROOT, 'tests/e2e/helpers/decodeProductionCli.ts'), search],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return JSON.parse(output) as DecodedProduction;
}

function directRoute(id: string): string {
  return `/formations?civ=Incas&route=${id}`;
}

function enemyRoute(id: string): string {
  return `/formations?civ=Incas&route=${id}&kind=rush&eg=1`;
}

function directUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Incas&route=${id}$`);
}

function tabUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Incas&age=4&route=${id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectSlingerDuelQuery(params: URLSearchParams, partner: 6 | 185 = 6): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Incas',
    age: '4',
    techs: [],
    rows: [
      { uid: '359', qty: '15' },
      { uid: String(partner), qty: '15' },
    ],
  });
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: FRANKS_ROWS });
}

function expectSlingerProductionQuery(params: URLSearchParams, partner: 6 | 185 = 6): void {
  expect(params.get('civ')).toBe('Incas');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe(`359:12:1,${partner}:87:1`);
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Incas', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 359, building: 12, count: '1' },
    { unit: partner, building: 87, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Incas formation production href');
  return { duel, production };
}

async function rowCost(page: Page, index: number): Promise<Record<string, string>> {
  const entries = await page
    .getByTestId('production-row')
    .nth(index)
    .locator('.production-line-result > div')
    .first()
    .locator('.res')
    .evaluateAll((els) => els.map((el) => ({ name: el.querySelector('img')?.getAttribute('title') ?? '', value: (el.textContent ?? '').trim() })));
  return Object.fromEntries(entries.map((entry) => [entry.name, entry.value]));
}

async function expectImperialTabs(page: Page, selectedId: string | null): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, title] of [BALANCED_TITLE, HIGH_TITLE, SLINGER_TITLE].entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
  }
  if (selectedId) await expect(page.locator(`#formation-tab-${selectedId}`)).toHaveAttribute('aria-selected', 'true');
  else await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveCount(0);
}

test('印加五路线锚点、帝王三档正式签、候选键盘往返与新旧路线结构', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Incas#formation-${id}`);
    await expect(page).toHaveURL(directUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Incas#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Incas$/);
  await expect(page.locator('#formation-incas-feudal-archers')).toBeVisible();
  await expect(page.getByTestId('formations-page').locator('.fm-pill-candidate')).toHaveCount(0);

  await openHash('/formations?civ=Incas&age=4', { ready: `[data-testid="fm-open-candidate-${CHAMPI_ID}"]`, viewport });
  await expectImperialTabs(page, BALANCED_ID);
  await expect(page.locator(`#formation-${BALANCED_ID}`)).toHaveText(BALANCED_TITLE);
  await expect(page.locator('.fm-weakness-text')).toHaveText(BALANCED_WEAKNESS);
  await expect(page.getByTestId('formation-route-panel').locator('.fm-choice-inline .ux-choice')).toHaveCount(2);
  await expect(page.locator(`#formation-${BALANCED_ID}-support-tech-516`)).toContainText('安第斯弹弓');
  await expect(page.locator(`#formation-${BALANCED_ID}-support-tech-517`)).toContainText('织物盾');
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabUrl(HIGH_ID));
  await expectImperialTabs(page, HIGH_ID);
  await expect(page.locator(`#formation-${HIGH_ID}`)).toHaveText(HIGH_TITLE);
  await expect(page.locator('.fm-weakness-text')).toHaveText(HIGH_WEAKNESS);
  await expect(page.getByTestId('formation-route-panel').locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  await expect(page.locator(`#formation-${HIGH_ID}-support-tech-517`)).toContainText('织物盾');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabUrl(SLINGER_ID));
  await expectImperialTabs(page, SLINGER_ID);
  await expect(page.locator(`#formation-${SLINGER_ID}`)).toHaveText(SLINGER_TITLE);
  await expect(page.locator('.fm-weakness-text')).toHaveText(SLINGER_WEAKNESS);
  const choices = page.getByTestId('formation-route-panel').locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toContainText('精锐掷矛手');
  await expect(choices.nth(1)).toContainText('投石手');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');

  const openCandidate = page.getByTestId(`fm-open-candidate-${CHAMPI_ID}`);
  await openCandidate.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrl(CHAMPI_ID));
  await expectImperialTabs(page, null);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(1);
  await expect(page.locator(`#formation-${CHAMPI_ID}`)).toHaveText(CHAMPI_TITLE);
  await expect(page.getByTestId('fm-back-to-formal-route')).toHaveCount(0);
  await expect(page.getByTestId(`fm-open-candidate-${CHAMPI_ID}`)).toHaveCount(0);

  await page.getByTestId('fm-tier-card-low').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrl(SLINGER_ID));
  await expectImperialTabs(page, SLINGER_ID);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);

  await openHash(directRoute(KAMAYUK_ID), { ready: `#formation-${KAMAYUK_ID}`, viewport });
  await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
  await expect(page.locator(`#formation-${KAMAYUK_ID}`)).toHaveText(KAMAYUK_TITLE);
  await expect(page.locator('[aria-current="step"]')).toContainText('城堡时代');
});

test('印加零金低档双搭档工具带入、默认精锐掷矛与投石手生产成本', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  await openHash(directRoute(SLINGER_ID), { ready: `#formation-${SLINGER_ID}`, viewport });
  expect((await readActionHrefs(page)).duel).toBeNull();
  await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');

  await openHash(enemyRoute(SLINGER_ID), { ready: '#fm-duel', viewport });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectSlingerDuelQuery(queryFromHref(initialActions.duel!));
  expectSlingerProductionQuery(queryFromHref(initialActions.production));

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectSlingerDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Incas');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible();

  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectSlingerProductionQuery(hashParams(page));
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#production-building-1')).toHaveValue('87');

  await openHash(`${directRoute(SLINGER_ID)}&pick=185`, { ready: `#formation-${SLINGER_ID}`, viewport });
  await expect(page.getByTestId('fm-choice-1')).toHaveAttribute('aria-pressed', 'true');
  const slingerActions = await readActionHrefs(page);
  expectSlingerProductionQuery(queryFromHref(slingerActions.production), 185);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectSlingerProductionQuery(hashParams(page), 185);
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '185');
  expect(await rowCost(page, 1)).toEqual({ 食物: '35', 木材: '25' });
  expect(await rowCost(page, 1)).not.toHaveProperty('黄金');
});

test('印加三档与候选并存时零金路线双宽双主题完整排版', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(SLINGER_ID), { ready: `#formation-${SLINGER_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expectImperialTabs(page, SLINGER_ID);
      await expect(page.locator('.fm-weakness-text')).toHaveText(SLINGER_WEAKNESS);
      await expect(page.locator(`#formation-${SLINGER_ID}-support-tech-516`)).toBeVisible();
      await expect(page.locator(`#formation-${SLINGER_ID}-support-tech-517`)).toBeVisible();
      await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveCount(0);
      await expect(page.getByTestId(`fm-open-candidate-${CHAMPI_ID}`)).toBeVisible();
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 印加阵容页无横向溢出`);
    }
  }
});
