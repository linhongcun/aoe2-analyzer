import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const ROUTE_ID = 'celts-halberdier-siege-deathball';
const SECOND_ROUTE_ID = 'celts-woad-raider-skirmisher';
const WEAKNESS = '无手推炮且缺护腕、扳指，阵地怕敌炮点名；重投混近战极易误伤清光己方长戟前排，须手动控火';
const EXPLICIT_FORMATIONS_RE = new RegExp(`#\\/formations\\?civ=Celts&route=${ROUTE_ID}$`);
const TAB_FORMATIONS_RE = new RegExp(`#\\/formations\\?civ=Celts&age=4&route=${ROUTE_ID}$`);
const UNIT_ROWS = [
  [359, '长戟兵'],
  [588, '重型投石车'],
  [542, '重型弩炮'],
] as const;

const entityDomId = (unitId: number) => `formation-${ROUTE_ID}-unit-${unitId}`;

async function readActionHrefs(page: Page) {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Celt formation production href');
  return { duel, production };
}

function actionUrl(href: string): URL {
  const hashAt = href.indexOf('#');
  const path = hashAt >= 0 ? href.slice(hashAt + 1) : href;
  return new URL(`https://test.local${path}`);
}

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

function decodeProductionWithDomain(search: string): DecodedProduction {
  const output = execFileSync(
    process.execPath,
    [join(REPO_ROOT, 'node_modules/vite-node/vite-node.mjs'), join(REPO_ROOT, 'tests/e2e/helpers/decodeProductionCli.ts'), search],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return JSON.parse(output) as DecodedProduction;
}

async function expectCeltsFirstCard(page: Page) {
  const result = page.getByTestId('formations-result');
  await expect(result).toBeVisible();
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(page.locator(`#formation-tab-${ROUTE_ID}`)).toContainText('长戟兵＋重型投石车／重型弩炮');
  await expect(page.locator(`#formation-tab-${SECOND_ROUTE_ID}`)).toContainText('精锐靛蓝突袭者＋精锐掷矛手');
  await expect(result.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${ROUTE_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-tab-${SECOND_ROUTE_ID}`)).toHaveAttribute('aria-selected', 'false');
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);

  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${ROUTE_ID}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${ROUTE_ID}`);
  const firstBlock = panel.locator('.formation-block').first();
  await expect(firstBlock.locator('> h4')).toHaveText('现在出什么 · 必配主力');
  const coreEntities = firstBlock.locator('> .formation-entity-grid .formation-entity');
  await expect(coreEntities).toHaveCount(1);
  await expect(page.locator(`#${entityDomId(359)}`)).toHaveAttribute('href', '#/unit/359?civ=Celts');
  await expect(page.locator(`#${entityDomId(359)}`)).toContainText('长戟兵');

  await expect(firstBlock.locator('.formation-choice-title')).toHaveText('择一搭档（按局势选一组，不同时必出）');
  const choices = firstBlock.locator('.formation-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0).locator('.formation-choice-head b')).toContainText('方案 1');
  await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveCount(1);
  await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveText('默认');
  await expect(choices.nth(1).locator('.formation-choice-head b')).toContainText('方案 2');
  await expect(choices.nth(1).locator('.formation-choice-head small')).toHaveCount(0);
  for (const [index, unitId, zh] of [
    [0, 588, '重型投石车'],
    [1, 542, '重型弩炮'],
  ] as const) {
    await expect(choices.nth(index).locator('.formation-entity')).toHaveCount(1);
    await expect(page.locator(`#${entityDomId(unitId)}`)).toHaveAttribute('href', `#/unit/${unitId}?civ=Celts`);
    await expect(page.locator(`#${entityDomId(unitId)}`)).toContainText(zh);
  }
  await expect(panel.locator('.formation-choice-head small')).toHaveCount(1);
  await expect(panel.locator('.formation-entity')).toHaveCount(3);
  await expect(panel.locator('.formation-weakness p')).toHaveText(WEAKNESS);
  await expect(panel.locator('#fm-duel')).toHaveCount(0);
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

async function expectTabRoundTrip(page: Page) {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await page.locator(`#formation-tab-${SECOND_ROUTE_ID}`).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Celts&age=4&route=${SECOND_ROUTE_ID}$`));
  await expect(page.locator(`#formation-tab-${SECOND_ROUTE_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
  await expect(panel).toHaveAttribute('id', `formation-panel-${SECOND_ROUTE_ID}`);
  await expect(panel.locator('.formation-block').first().locator('> h4')).toHaveText('现在出什么 · 主力兵种');
  await expect(panel.locator('.formation-choice')).toHaveCount(0);
  await expect(panel.locator('.formation-entity')).toHaveCount(2);
  await expect(panel.locator('#fm-duel')).toHaveCount(0);
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);

  await page.locator(`#formation-tab-${ROUTE_ID}`).click();
  await expect(page).toHaveURL(TAB_FORMATIONS_RE);
  await expect(page.locator(`#formation-tab-${ROUTE_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${ROUTE_ID}`);
  await expect(panel.locator('.formation-choice')).toHaveCount(2);
  await expect(panel.locator('.formation-entity')).toHaveCount(3);
  await expect(panel.locator('.formation-choice-head small')).toHaveCount(1);
}

async function expectDecodedActions(page: Page, expectDuel = false) {
  const { duel, production } = await readActionHrefs(page);
  if (expectDuel) {
    expect(duel).toBeTruthy();
    const duelUrl = actionUrl(duel!);
    expect(duelUrl.pathname).toBe('/duel');
    expect(duelUrl.searchParams.get('m')).toBe('mix');
    const decodedDuel = decodeMixedDuel(duelUrl.searchParams);
    expect(decodedDuel.errors).toEqual([]);
    expect(decodedDuel.input.a).toMatchObject({ civ: 'Celts', age: '4', techs: [] });
    expect(decodedDuel.input.a.rows).toEqual([
      { uid: '359', qty: '15' },
      { uid: '588', qty: '15' },
    ]);
    expect(decodedDuel.input.a.rows.map((row) => row.uid)).not.toContain('542');
    expect(decodedDuel.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] });
  } else {
    expect(duel).toBeNull();
  }

  const productionUrl = actionUrl(production);
  expect(productionUrl.pathname).toBe('/production');
  expect(decodeURIComponent(productionUrl.search)).toBe('?civ=Celts&age=4&walk=3&farm=1&techs=&rows=359:12:1,588:49:1');
  const decodedProduction = decodeProductionWithDomain(productionUrl.search);
  expect(decodedProduction.errors).toEqual([]);
  expect(decodedProduction.config).toMatchObject({ civ: 'Celts', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decodedProduction.config.rows).toEqual([
    { unit: 359, building: 12, count: '1' },
    { unit: 588, building: 49, count: '1' },
  ]);
  expect(decodedProduction.config.rows.map((row) => row.unit)).not.toContain(542);
}

async function expectUnitRoundTrips(page: Page) {
  const initialActions = await readActionHrefs(page);
  for (const [unitId, zh] of UNIT_ROWS) {
    const link = page.locator(`#${entityDomId(unitId)}`);
    await expect(link).toHaveAttribute('href', `#/unit/${unitId}?civ=Celts`);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`#\\/unit\\/${unitId}\\?civ=Celts$`));
    await expect(page.locator('h1').first()).toContainText(zh);
    await page.goBack();
    await expect(page).toHaveURL(EXPLICIT_FORMATIONS_RE);
    await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? '')).toBe(entityDomId(unitId));
    const centerHit = await link.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
      const hit = document.elementFromPoint(x, y);
      return hit === el || el.contains(hit);
    });
    expect(centerHit, `${zh} 回焦后中心可命中`).toBe(true);
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
}

async function exerciseMixedDuelTool(
  page: Page,
  openHash: (hash: string, opts?: { ready?: string; viewport?: { width: number; height: number } }) => Promise<void>,
  viewport: { width: number; height: number },
) {
  await openHash(`/formations?civ=Celts&route=${ROUTE_ID}&kind=rush&eg=1`, { ready: '#fm-duel', viewport });
  await expectDecodedActions(page, true);
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '588');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');

  await page.locator('#mix-a-unit-1').click();
  const picker = page.getByRole('dialog', { name: 'A 方第 2 行单位', exact: true });
  await picker.locator('.cp-q').fill('重型弩炮');
  await picker.locator('[role="option"][data-unit="542"]').click();
  await expect(picker).toHaveCount(0);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '542');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect
    .poll(() => {
      const raw = hashParams(page).get('ma');
      return raw ? (JSON.parse(raw) as { rows?: unknown }).rows : null;
    })
    .toEqual([
      { uid: '359', qty: '15' },
      { uid: '542', qty: '15' },
    ]);
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.getByRole('button', { name: viewport.width >= 721 ? '计算混编结果' : '计算', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
}

async function exerciseProductionTool(
  page: Page,
  openHash: (hash: string, opts?: { ready?: string; viewport?: { width: number; height: number } }) => Promise<void>,
  viewport: { width: number; height: number },
) {
  await openHash(`/formations?civ=Celts&route=${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}`, viewport });
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible();
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '588');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-building-1')).toHaveValue('49');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  const total = page.getByTestId('production-total');
  await expect(total).toBeVisible();
  const beforeTotal = await total.textContent();

  await page.locator('#production-unit-1').click();
  const picker = page.getByRole('dialog', { name: '需求 2 单位', exact: true });
  await picker.locator('.cp-q').fill('重型弩炮');
  await picker.locator('[role="option"][data-unit="542"]').click();
  await expect(picker).toHaveCount(0);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '542');
  await expect(page.locator('#production-building-1')).toHaveValue('49');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('359:12:1,542:49:1');
  await expect(total).toBeVisible();
  await expect.poll(async () => total.textContent(), '换成重型弩炮后持续生产应即时重算').not.toBe(beforeTotal);
}

async function expectUnclippedFormationText(page: Page, label: string) {
  const clipped = await page.getByTestId('formation-route-panel').evaluate((root) => {
    const out: { text: string; overflowX: string; overflowY: string; scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number }[] =
      [];
    for (const el of root.querySelectorAll<HTMLElement>('h3, h4, p, a, b, small, span, button')) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const clippedX = (style.overflowX === 'hidden' || style.overflowX === 'clip' || style.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1;
      const clippedY = (style.overflowY === 'hidden' || style.overflowY === 'clip') && el.scrollHeight > el.clientHeight + 1;
      if (clippedX || clippedY) {
        out.push({
          text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
          overflowX: style.overflowX,
          overflowY: style.overflowY,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
        });
      }
    }
    return out;
  });
  expect(clipped, label).toEqual([]);
}

async function expectResponsiveFormation(page: Page, label: string) {
  await expectNoHorizontalOverflow(page, `${label} 无页面横滚`);
  await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
  await expectUnclippedFormationText(page, `${label} 无裁字`);
  await expectAxeClean(page, { include: '[data-testid="formations-page"]', label: `${label} Axe 无新增违规` });
}

test('凯尔特首条阵容双宽双主题入口、结构、资料回焦与默认测算', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash('/formations?civ=Celts&age=4', { ready: `#formation-${ROUTE_ID}`, viewport, theme, waitFonts: true });
      await expect(page).toHaveURL(/#\/formations\?civ=Celts&age=4$/);
      await expectCeltsFirstCard(page);
      await expectTabRoundTrip(page);
      await expectDecodedActions(page);
      await expectResponsiveFormation(page, label);

      await openHash(`/formations?civ=Celts&route=${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}` });
      await expect(page).toHaveURL(EXPLICIT_FORMATIONS_RE);
      await expectCeltsFirstCard(page);

      await openHash('/civs', { ready: '#grid .card' });
      await page.goto(`./#/civ/Celts#formation-${ROUTE_ID}`);
      await expect(page).toHaveURL(EXPLICIT_FORMATIONS_RE);
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible();
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused();
      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/);
      await expect(page.locator('#grid .card').first()).toBeVisible();

      await page.goto('./#/civ/Celts#formations');
      await expect(page).toHaveURL(/#\/formations\?civ=Celts$/);
      await expect(page.locator('#formation-celts-feudal-men-at-arms')).toBeVisible();
      await expect(page.locator('[role="tab"]')).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/);
      await expect(page.locator('#grid .card').first()).toBeVisible();

      await openHash(`/formations?civ=Celts&route=${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}` });
      await expectCeltsFirstCard(page);
      await expectUnitRoundTrips(page);
      await exerciseMixedDuelTool(page, openHash, viewport);
      await exerciseProductionTool(page, openHash, viewport);
    }
  }
});

test('凯尔特首条阵容补充断点双主题零横溢、零裁字、数字不折行与 Axe', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [360, 720, 721, 900, 901] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(`/formations?civ=Celts&route=${ROUTE_ID}`, {
        ready: `#formation-${ROUTE_ID}`,
        viewport: { width, height: width < 721 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      await expectCeltsFirstCard(page);
      await expectResponsiveFormation(page, `${width}px ${theme}`);
    }
  }
});
