import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const CIV = 'Goths';
const ROUTE_ID = 'goths-huskarl-halberdier';
const LOW_ROUTE_ID = 'goths-halberdier-skirmisher-zero-gold';
const TITLE = '精锐近卫军＋长戟兵／冠军剑士';
const LOW_TITLE = '折扣长戟兵＋精锐掷矛手';
const WEAKNESS = '缺步兵钢甲。城堡可出近卫军，改从兵营出须先在城堡研究无政府。重骑多配长戟，遇强步兵护弓可多花金换冠军。拆防另加手推炮';
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIRECT_ROUTE = `/formations?civ=${CIV}&route=${ROUTE_ID}`;
const ENEMY_ROUTE = `${DIRECT_ROUTE}&kind=rush&eg=1`;
const DIRECT_PATTERN = new RegExp(`#\\/formations\\?civ=${CIV}(?:&route=${ROUTE_ID})?(?:&unlock=\\d+)?$`);
const ENEMY_PATTERN = new RegExp(`#\\/formations\\?civ=${CIV}&route=${ROUTE_ID}&kind=rush&eg=1(?:&unlock=\\d+)?$`);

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

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectGothsDuelQuery(
  params: URLSearchParams,
  rows = [
    { uid: '761', qty: '15' },
    { uid: '359', qty: '15' },
  ],
): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.techs).not.toContain('16');
  expect(decoded.input.a.techs).not.toContain('47');
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('36');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual([]);
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
}

function expectGothsProductionQuery(params: URLSearchParams, techs: number[], rows: { unit: number; building: number; count: string }[]): void {
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual(techs);
  expect(decoded.config.techs).not.toContain(47);
  expect(decoded.config.rows).toEqual(rows);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(36);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Goths formation production href');
  return { duel, production };
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectEntityRoundTrip(page: Page, unit: { id: number; zh: string }, returnPattern?: RegExp): Promise<void> {
  const actionsBefore = await readActionHrefs(page);
  const entity = page.locator(`#formation-${ROUTE_ID}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=${CIV}`);
  await expect(entity).toContainText(unit.zh);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=${CIV}`);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern ?? new RegExp(`#\\/formations\\?civ=${CIV}&age=4(?:&route=${ROUTE_ID})?(?:&unlock=\\d+)?$`), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect(entity).toBeInViewport();
  expect(await readActionHrefs(page)).toEqual(actionsBefore);
}

async function expectGothsPanel(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${ROUTE_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(WEAKNESS);
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${ROUTE_ID}-support-tech-16`)).toHaveAttribute('href', '#/tech/16?civ=Goths');
  await expect(panel.locator(`#formation-${ROUTE_ID}-support-tech-16`)).toContainText('无政府');
  await expect(panel.locator(`#formation-${ROUTE_ID}-support-tech-457`)).toHaveAttribute('href', '#/tech/457?civ=Goths');
  await expect(panel.locator(`#formation-${ROUTE_ID}-support-tech-457`)).toContainText('井喷');
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  const unlockGateCount = await panel.locator('[data-testid="fm-unlock-gate-card"]').count();
  expect(unlockGateCount).toBeLessThanOrEqual(1);
  if (unlockGateCount > 0) await expect(panel.locator('#fm-production-confirm')).toBeDisabled();
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('需要先确认训练解锁条件（无政府）后再带入单位 PK。');
}

async function openGothsProduction(
  page: Page,
  openHash: (hash: string, opts?: { ready?: string; viewport?: { width: number; height: number }; theme?: 'light' | 'dark' }) => Promise<void>,
): Promise<void> {
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
}

async function expectAnarchyInvalidFirstRow(page: Page): Promise<void> {
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '761');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-error-0')).toHaveText('单位在当前文明、时代和科技方案下不可用，请重新选择。');
  await expect(page.locator('#production-building-error-0')).toHaveText('生产建筑在当前单位、文明、时代和科技方案下不可用，请重新选择。');
  await expect(page.locator('#production-unit-error-1')).toHaveCount(0);
  await expect(page.locator('#production-building-error-1')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await expect(page.locator('.production-errors')).toContainText('当前方案无法计算');
}

test('哥特原锚点直达首卡、双路线签 tabpanel 与三单位精确回焦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of MATRIX) {
    await openHash('/civs', { ready: '#grid .card', viewport, theme: 'light' });
    await page.goto(`./#/civ/${CIV}#formation-${ROUTE_ID}`);
    await expect(page).toHaveURL(DIRECT_PATTERN);
    await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });

    await openHash(`/civ/${CIV}#more`, { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
    await page.getByTestId('civ-tool-formations').click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}$`));
    await expect(page.locator('#formation-goths-feudal-men-at-arms')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('fm-tri-age-4').click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}&age=4$`));
    await expectGothsPanel(page);
    const tabs = page.getByTestId('formations-result').getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toContainText(TITLE);
    await expect(tabs.nth(1)).toContainText(LOW_TITLE);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('formation-route-panel')).toHaveAttribute('role', 'tabpanel');
    await expect(page.getByTestId('formation-route-panel')).toHaveAttribute('aria-labelledby', `formation-tab-${ROUTE_ID}`);
    await tabs.nth(1).click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${LOW_ROUTE_ID}$`));
    await expect(page.locator(`#formation-${LOW_ROUTE_ID}`)).toHaveText(LOW_TITLE);
    await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
    await tabs.nth(0).click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${ROUTE_ID}(?:&unlock=\\d+)?$`));
    await expectGothsPanel(page);

    if (viewport.width === 1280) {
      for (const unit of [
        { id: 761, zh: '精锐近卫军' },
        { id: 359, zh: '长戟兵' },
      ]) {
        await expectEntityRoundTrip(page, unit);
      }
      await expect(page.locator(`#formation-${ROUTE_ID}-roster-unit-567`)).toHaveCount(0);
      await page.getByTestId('fm-choice-1').click();
      await expect(page).toHaveURL(/pick=567/);
      await ensureBatchUnlocked(page);
      await expectEntityRoundTrip(page, { id: 567, zh: '冠军剑士' }, /pick=567/);
      await page.getByTestId('fm-choice-0').click();
      await expect(page).not.toHaveURL(/pick=/);
    }
  }
});

test('哥特混编默认不带无政府，换冠军保留近卫军并重算，且无炮无化学', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(ENEMY_ROUTE, { ready: '[data-testid="fm-unlock-gate-card"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await ensureBatchUnlocked(page);
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectGothsDuelQuery(queryFromHref(initialActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectGothsDuelQuery(hashParams(page));
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '冠军剑士', '567');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '761');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  const edited = decodeMixedDuel(hashParams(page));
  expect(edited.errors).toEqual([]);
  expect(edited.input.a.techs).toEqual([]);
  expect(edited.input.a.techs).not.toContain('16');
  expect(edited.input.a.rows).toEqual([
    { uid: '761', qty: '15' },
    { uid: '567', qty: '15' },
  ]);
  await expect(page.locator('.mix-field-error')).toHaveCount(0);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  await page.goBack();
  await expect(page).toHaveURL(ENEMY_PATTERN, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  expectGothsDuelQuery(queryFromHref(initialActions.duel!));
});

test('哥特生产默认无政府双兵营、取消重勾与冠军路径城堡 555 恢复', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const defaultRows = [
    { unit: 761, building: 12, count: '1' },
    { unit: 359, building: 12, count: '1' },
  ];
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectGothsProductionQuery(queryFromHref(initialActions.production), [16], defaultRows);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectGothsProductionQuery(hashParams(page), [16], defaultRows);
  await expect(page.getByTestId('production-total')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /化学/ })).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: /化学/ })).not.toBeChecked();

  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '冠军剑士', '567');
  await expect.poll(() => hashParams(page).get('rows')).toBe('761:12:1,567:12:1');
  expect(hashParams(page).get('techs')).toBe('16');
  const anarchy = page.getByRole('checkbox', { name: /无政府/ });
  await expect(anarchy).toBeChecked();
  await anarchy.uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');
  await expectAnarchyInvalidFirstRow(page);
  await anarchy.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('16');
  await expect.poll(() => hashParams(page).get('rows')).toBe('761:12:1,567:12:1');
  await expect(page.locator('#production-unit-error-0')).toHaveCount(0);
  await expect(page.locator('#production-building-error-0')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toBeVisible();

  await anarchy.uncheck();
  await expectAnarchyInvalidFirstRow(page);
  await pickUnitInDialog(page, '#production-unit-0', '需求 1 单位', '精锐近卫军', '555');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '555');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect.poll(() => hashParams(page).get('rows')).toBe('555:82:1,567:12:1');
  expect(hashParams(page).get('techs')).toBe('');
  await expect(page.locator('.production-errors')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toBeVisible();
  expectGothsProductionQuery(
    hashParams(page),
    [],
    [
      { unit: 555, building: 82, count: '1' },
      { unit: 567, building: 12, count: '1' },
    ],
  );

  await page.goBack();
  await expect(page).toHaveURL(DIRECT_PATTERN, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  expectGothsProductionQuery(queryFromHref(initialActions.production), [16], defaultRows);
});

test('哥特默认长戟路径取消无政府后改城堡 555 恢复合计', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openGothsProduction(page, openHash);
  const anarchy = page.getByRole('checkbox', { name: /无政府/ });
  await expect(anarchy).toBeChecked();
  await anarchy.uncheck();
  await expectAnarchyInvalidFirstRow(page);
  await pickUnitInDialog(page, '#production-unit-0', '需求 1 单位', '精锐近卫军', '555');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '555');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect.poll(() => hashParams(page).get('rows')).toBe('555:82:1,359:12:1');
  expect(hashParams(page).get('techs')).toBe('');
  await expect(page.locator('.production-errors')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toBeVisible();
});

test('哥特首卡双宽双主题 58 字短板完整、无横溢且数字不折行', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const viewport of MATRIX) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme, waitFonts: true });
      await expectGothsPanel(page);
      await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 哥特阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${viewport.width}px ${theme} 哥特数字不折行`);
    }
  }
});
