import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test, type Page } from './fixtures';
import { expectedBaselineQtys, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { expectSingleSideMixDuelHref, openLineupModalAndSelect, selectGoldTier } from './helpers/formationUi';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const BRITONS_FEUDAL = 'britons-archer-progression';
const BRITONS_CASTLE = 'britons-castle-crossbow-pikeman';
const BRITONS_IMPERIAL = 'britons-imperial-arbalester-halberdier';
const ARMENIAN_ROUTE = 'armenians-composite-bowman-infantry';

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

async function productionHref(page: Page): Promise<string> {
  return readConfirmedProductionHref(page);
}

function expectMixedAction(href: string, civ: string, age: number, units: readonly number[], requiredTechs: readonly number[] = []) {
  const params = queryFromHref(href);
  expect(params.has('mb')).toBe(false);
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.bPending).toBe(true);
  expect(decoded.input.a.civ).toBe(civ);
  expect(decoded.input.a.age).toBe(String(age));
  const expectedQtys = expectedBaselineQtys(units);
  expect(decoded.input.a.rows).toEqual(units.map((uid, idx) => ({ uid: String(uid), qty: expectedQtys[idx]! })));
  for (const id of requiredTechs) expect(decoded.input.a.techs).toContain(String(id));
  return decoded;
}

function expectProductionAction(href: string, civ: string, age: number, rows: readonly (readonly [number, number])[]) {
  const params = queryFromHref(href);
  expect(params.get('civ')).toBe(civ);
  expect(params.get('age')).toBe(String(age));
  expect(params.get('rows')).toBe(rows.map(([unit, building]) => `${unit}:${building}:1`).join(','));
}

const AGE_STEP_ID = { 封建: 'fm-tri-age-2', 城堡: 'fm-tri-age-3', 帝王: 'fm-tri-age-4' } as const;
const ageStep = (page: Page, name: keyof typeof AGE_STEP_ID) => page.getByTestId(AGE_STEP_ID[name]);

async function expectAgeChecked(page: Page, name: keyof typeof AGE_STEP_ID) {
  await expect(ageStep(page, name)).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid="fm-age-radiogroup"] [role="radio"][aria-checked="true"]')).toHaveCount(1);
}

async function expectContinuationCostItems(page: Page, expectedItems: readonly string[], label: string) {
  const items = await page.getByTestId('formation-upgrade-continuation').evaluate((note) =>
    [...note.querySelectorAll<HTMLElement>('.num.nw')].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      const lines: { top: number; bottom: number }[] = [];
      for (const rect of rects) {
        if (!lines.some((line) => rect.top < line.bottom - 2 && rect.bottom > line.top + 2)) lines.push({ top: rect.top, bottom: rect.bottom });
      }
      return { text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), lines: lines.length, rects: rects.length };
    }),
  );
  expect(
    items.map((item) => item.text),
    `${label} 续升费用结构化数字项`,
  ).toEqual(expectedItems);
  expect(
    items.every((item) => item.rects > 0 && item.lines === 1),
    `${label} 续升费用数字+单位 Range.getClientRects() 单行`,
  ).toBe(true);
}

test('帝王默认、时代历史、具体路线时代恢复、复制规范与非法参数恢复', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copiedFormation2176', { configurable: true, value: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  });

  await openHash('/formations', { ready: '[data-testid="formations-empty"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('formations-empty')).toContainText('选择我方文明，查看帝王时代的推荐阵容和训练总费。');
  await expect(page.locator('[data-testid^="fm-tri-age-"]')).toHaveCount(0);
  await expect(page.getByTestId('formation-copy-link')).toHaveCount(0);

  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await expect(page).toHaveURL(/#\/formations\?civ=Britons$/);
  await expect(page.locator(`#formation-${BRITONS_IMPERIAL}`)).toBeVisible();
  await expect(page.locator('[role="tab"]')).toHaveCount(0);
  await expectAgeChecked(page, '帝王');

  await ageStep(page, '封建').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=2$/);
  await expect(page.locator(`#formation-${BRITONS_FEUDAL}`)).toBeVisible();
  await expect(page.locator(`#formation-${BRITONS_FEUDAL}-unit-4`)).toHaveAttribute('href', '#/unit/4?civ=Britons');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('formation-upgrade-cost')).toContainText('无需另付');

  await ageStep(page, '城堡').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=3$/);
  await expect(page.locator(`#formation-${BRITONS_CASTLE}`)).toBeVisible();
  await expectAgeChecked(page, '城堡');
  await ageStep(page, '帝王').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4(?:&route=britons-imperial-arbalester-halberdier)?$/);
  await expect(page.locator(`#formation-${BRITONS_IMPERIAL}`)).toBeVisible();
  await expectAgeChecked(page, '帝王');
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=3$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=2$/);

  await openHash(`/formations?civ=Britons&age=2&route=${BRITONS_IMPERIAL}`, { ready: `#formation-${BRITONS_IMPERIAL}` });
  await expectAgeChecked(page, '帝王');
  await expect(page.getByTestId('formation-age-restore-note')).toHaveText('已按这条路线恢复到帝王时代。复制链接会保留这个时代。');
  await page.getByTestId('formation-copy-link').click();
  const copied = await page.evaluate(() => (window as unknown as { __copiedFormation2176: string[] }).__copiedFormation2176);
  expect(copied.at(-1)).toContain(`#/formations?civ=Britons&age=4&route=${BRITONS_IMPERIAL}`);

  await openHash('/formations?civ=Britons&age=1', { ready: '[data-testid="formations-invalid-age"]' });
  await expect(page.getByTestId('formations-invalid-age')).toContainText('请选择封建、城堡或帝王时代');
  await expect(page.locator('#fm-duel')).toHaveCount(0);
  await page.getByRole('button', { name: '从帝王时代看起', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4$/);
  await expect(page.locator(`#formation-${BRITONS_IMPERIAL}`)).toBeVisible();

  await openHash('/formations?civ=Britons&route=missing-route', { ready: '[data-testid="formations-invalid-route"]' });
  await expect(page.getByTestId('formations-invalid-route')).toContainText('链接中的路线已失效，或不属于不列颠。');
  const recovery = page.locator(`.formation-recovery-btn[data-route-id="${BRITONS_CASTLE}"]`);
  await expect(recovery).toContainText('城堡 · 弩手＋长枪兵');
  await recovery.click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Britons&route=${BRITONS_CASTLE}$`));
  await expect(page.locator(`#formation-${BRITONS_CASTLE}`)).toBeFocused();
  await expectAgeChecked(page, '城堡');

  await openHash(`/formations?civ=Armenians&route=${ARMENIAN_ROUTE}&pick=1802.567`, { ready: '[data-testid="formations-invalid-pick"]' });
  await expect(page.getByTestId('formations-invalid-pick')).toContainText('链接中的兵种组合已失效，或不属于当前路线。');
  await expect(page.locator('#fm-duel')).toHaveCount(0);
  await page.getByRole('button', { name: '查看当前路线默认组合', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}$`));
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}`)).toBeVisible();
});

test('黄金滑杆切档、换搭配重算、分享刷新与单侧 PK 和持续生产实点带入', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/about-data', { ready: 'main', viewport: DESKTOP, theme: 'light' });
  await openHash('/formations?civ=Armenians&age=4', { ready: `#formation-${ARMENIAN_ROUTE}` });
  await expect(page.locator('[role="tab"]')).toHaveCount(0);

  const balancedDuel = await expectSingleSideMixDuelHref(page);
  expectMixedAction(balancedDuel.href, 'Armenians', 4, [1802, 359]);
  expectProductionAction(await productionHref(page), 'Armenians', 4, [
    [1802, 82],
    [359, 12],
  ]);

  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567$`));
  const highDuel = await expectSingleSideMixDuelHref(page);
  expectMixedAction(highDuel.href, 'Armenians', 4, [1802, 567]);
  expectProductionAction(await productionHref(page), 'Armenians', 4, [
    [1802, 82],
    [567, 12],
  ]);

  const detailsToggle = page.getByTestId('fm-details-toggle');
  await detailsToggle.click();
  await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('fm-details-body')).toContainText('满产每分钟消耗');
  await page.reload();
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('fm-gold-slider')).toHaveAttribute('data-tier', 'high');
  await expect(detailsToggle).toHaveAttribute('aria-expanded', 'false');

  const entity = page.locator(`#formation-${ARMENIAN_ROUTE}-unit-1802`);
  await detailsToggle.click();
  await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
  await entity.click();
  await expect(page).toHaveURL(/#\/unit\/1802\?civ=Armenians$/);
  await expect(page.locator('#unit h1')).toContainText('复合弓箭手');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567$`));
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');

  // 无敌情直接点单位 PK -> 单侧 bPending 承接 -> 返回回焦
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
  expectMixedAction(`#/duel?${hashParams(page).toString()}`, 'Armenians', 4, [1802, 567]);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1802');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });

  await openProductionViaConfirm(page);
  expectProductionAction(`#/production?${hashParams(page).toString()}`, 'Armenians', 4, [
    [1802, 82],
    [567, 12],
  ]);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1802');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect(page.getByTestId('production-total')).toBeVisible({ timeout: 15_000 });

  // 滑杆切档使用 replace，后退一次直接回 #/about-data
  await openHash('/about-data', { ready: 'main' });
  await openHash('/formations?civ=Armenians&age=4', { ready: `#formation-${ARMENIAN_ROUTE}` });
  await selectGoldTier(page, 'low');
  await expect(page).toHaveURL(/route=armenians-halberdier-skirmisher-zero-gold$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/);
});

test('续升费用数字+单位在 360 与 390 窄屏成组单行', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const scenarios = [
    ['亚美尼亚城堡', '/formations?civ=Armenians&age=3', '#formation-armenians-castle-long-swordsmen', ['150 食', '65 金']],
    ['不列颠帝王', `/formations?civ=Britons&route=${BRITONS_IMPERIAL}`, `#formation-${BRITONS_IMPERIAL}`, ['750 食', '950 金']],
    [
      '亚美尼亚帝王 pick=567',
      `/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567`,
      `#formation-${ARMENIAN_ROUTE}`,
      ['650 食', '600 木', '850 金'],
    ],
  ] as const;
  for (const width of [360, 390] as const) {
    for (const [name, path, ready, expected] of scenarios) {
      await openHash(path, { ready, viewport: { width, height: 844 }, theme: 'light', waitFonts: true });
      await page.getByTestId('fm-details-toggle').click();
      await expectContinuationCostItems(page, expected, `${width}px ${name}`);
    }
  }
});

test('资料返回在双宽下恢复明细展开态并精确回焦科技树、队列建筑与前置链接', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const viewport of [DESKTOP, MOBILE] as const) {
    await openHash(`/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567`, {
      ready: `#formation-${ARMENIAN_ROUTE}`,
      viewport,
      theme: 'light',
    });
    const detailsToggle = page.getByTestId('fm-details-toggle');
    const detailsBody = page.getByTestId('fm-details-body');
    await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(detailsBody).toContainText('训练点与研究');
    await expect(detailsBody).toContainText('满产每分钟消耗');
    await expect(detailsBody).not.toContainText('克制关系与实算按当前内置战斗模型估算');

    const techtree = page.locator(`#formation-${ARMENIAN_ROUTE}-techtree`);
    await techtree.click();
    await expect(page).toHaveURL(/#\/civ\/Armenians#techtree$/);
    await expect(page.locator('[data-testid="civ-techtree"]')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(techtree).toBeFocused({ timeout: 10_000 });

    await openHash(`/formations?civ=Britons&route=${BRITONS_IMPERIAL}`, { ready: `#formation-${BRITONS_IMPERIAL}`, viewport, theme: 'light' });
    await page.getByTestId('fm-details-toggle').click();
    const queueBuilding = page.locator(`#formation-${BRITONS_IMPERIAL}-queue-building-87`);
    await expect(queueBuilding).toBeVisible();
    await queueBuilding.click();
    await expect(page).toHaveURL(/#\/building\/87\?civ=Britons$/);
    await expect(page.locator('#building h1')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(queueBuilding).toBeFocused({ timeout: 10_000 });

    const britonsToggle = page.getByTestId('fm-details-toggle');
    if ((await britonsToggle.getAttribute('aria-expanded')) !== 'true') await britonsToggle.click();
    const prereq = page.locator(`#formation-${BRITONS_IMPERIAL}-prereq-unit-24`);
    await expect(prereq).toBeVisible();
    await prereq.click();
    await expect(page).toHaveURL(/#\/unit\/24\?civ=Britons$/);
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(britonsToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(prereq).toBeFocused({ timeout: 10_000 });
  }
});

test('阿兹特克正式与候选并存、土耳其禁用排除、马普切训练地点与勃艮第文明注记', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Aztecs&age=3', { ready: '#formation-aztecs-castle-crossbowmen', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('[role="tab"]')).toHaveCount(0);
  const candidateButton = page.getByTestId('fm-open-candidate-aztecs-eagle-skirmisher');
  await expect(candidateButton).toContainText('候选路线');
  await candidateButton.click();
  await expect(page.locator('#formation-aztecs-eagle-skirmisher')).toBeVisible();
  await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveText('候选路线');
  await expect(page.getByTestId('fm-back-to-formal-route')).toContainText('返回正式路线');
  await expectSingleSideMixDuelHref(page);
  await expect(page.locator('#fm-production-confirm')).toBeEnabled();

  await openHash('/formations?civ=Turks&route=turks-hussar-handcannon', { ready: '#formation-turks-hussar-handcannon' });
  const entityIds = await page
    .getByTestId('formation-route-panel')
    .locator('.fm-roster-unit-link')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds.join('\n')).not.toMatch(/unit-(358|359|6)$/);
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('formation-prerequisites')).toContainText('翼骑兵（免费）');
  await expect(page.getByTestId('formation-prerequisites')).toContainText('化学（免费）');
  await expect(page.getByTestId('formation-upgrade-cost')).toContainText('无需另付');
  const turksProd = await productionHref(page);
  expectProductionAction(turksProd, 'Turks', 4, [
    [441, 101],
    [5, 87],
    [36, 49],
  ]);
  expect(queryFromHref(turksProd).get('techs')).toBe('');

  await openHash('/formations?civ=Mapuche&route=mapuche-imperial-bolas-hold', { ready: '#formation-mapuche-imperial-bolas-hold' });
  const mapucheDuel = expectMixedAction((await expectSingleSideMixDuelHref(page)).href, 'Mapuche', 4, [2571, 359]);
  expect(mapucheDuel.input.a.techs).toEqual([]);
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/pick=2568/);
  const mapucheHighDuel = expectMixedAction((await expectSingleSideMixDuelHref(page)).href, 'Mapuche', 4, [2571, 2568]);
  expect(mapucheHighDuel.input.a.techs).toEqual([]);
  expectProductionAction(await productionHref(page), 'Mapuche', 4, [
    [2571, 87],
    [2568, 82],
  ]);

  await openHash('/formations?civ=Burgundians&age=2', { ready: '#formation-burgundians-feudal-scouts' });
  await expect(page.getByTestId('fm-weakness-bar')).toContainText('不能当作零金反骑替代');
  await expect(page.locator('.fm-roster-unit-link[id$="-unit-1699"]')).toHaveCount(0);
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-details-body')).toContainText('弗拉芒民兵每件 35 食 25 金');
  await expect(page.getByTestId('fm-details-body')).toContainText('不替代零金长矛兵');
});

test('复制反馈绑定最新请求，切档清空失败框且乱序回执不覆盖成功', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    interface DeferredCopy {
      text: string;
      resolve: () => void;
      reject: (error: Error) => void;
    }
    const control: { calls: string[]; deferred: DeferredCopy[]; mode: 'defer' | 'reject' } = { calls: [], deferred: [], mode: 'defer' };
    Object.defineProperty(window, '__formationCopyControl2176', { configurable: true, value: control });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          control.calls.push(text);
          if (control.mode === 'reject') return Promise.reject(new Error('denied'));
          return new Promise<void>((resolve, reject) => control.deferred.push({ text, resolve, reject }));
        },
      },
    });
  });

  await openHash(`/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}`, {
    ready: `#formation-${ARMENIAN_ROUTE}`,
    viewport: DESKTOP,
    theme: 'light',
  });
  const copyButton = page.getByTestId('formation-copy-link');
  const fallback = page.getByTestId('formation-copy-fallback');
  const deferredCount = () =>
    page.evaluate(() => (window as unknown as { __formationCopyControl2176: { deferred: unknown[] } }).__formationCopyControl2176.deferred.length);

  await page.evaluate(() => {
    (window as unknown as { __formationCopyControl2176: { mode: string } }).__formationCopyControl2176.mode = 'reject';
  });
  await copyButton.click();
  await expect(fallback).toBeVisible();
  const manualInput = page.locator('.formation-copy-input');
  await expect(manualInput).toBeFocused();
  await selectGoldTier(page, 'high');
  await expect(fallback).toHaveCount(0);
  await selectGoldTier(page, 'balanced');
  await expect(fallback).toHaveCount(0);
  await expect(manualInput).toHaveCount(0);

  await page.evaluate(() => {
    (window as unknown as { __formationCopyControl2176: { mode: string } }).__formationCopyControl2176.mode = 'defer';
  });
  await copyButton.click();
  await expect.poll(deferredCount).toBe(1);
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/pick=567$/);
  await expect(fallback).toHaveCount(0);
  await expect(copyButton).toContainText('复制方案链接');

  await copyButton.click();
  await expect.poll(deferredCount).toBe(2);
  await page.evaluate(() =>
    (window as unknown as { __formationCopyControl2176: { deferred: { resolve: () => void }[] } }).__formationCopyControl2176.deferred[1]?.resolve(),
  );
  await expect(copyButton).toContainText('已复制');
  expect(
    await page.evaluate(() => (window as unknown as { __formationCopyControl2176: { calls: string[] } }).__formationCopyControl2176.calls.at(-1)),
  ).toContain('pick=567');
  await page.evaluate(() =>
    (window as unknown as { __formationCopyControl2176: { deferred: { reject: (error: Error) => void }[] } }).__formationCopyControl2176.deferred[0]?.reject(
      new Error('denied'),
    ),
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
  await expect(copyButton).toContainText('已复制');
  await expect(fallback).toHaveCount(0);

  await openLineupModalAndSelect(page, { routeId: ARMENIAN_ROUTE, pick: '567' }).catch(() => undefined);
  await selectGoldTier(page, 'balanced');
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}$`));
  await expect(fallback).toHaveCount(0);
  await expect(copyButton).toContainText('复制方案链接');
});

test('三时代代表页面双宽双主题响应式、数字不折行与 Axe 零违规', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const pages = [
    `/formations?civ=Britons&age=2`,
    `/formations?civ=Britons&route=${BRITONS_CASTLE}`,
    `/formations?civ=Britons&route=${BRITONS_IMPERIAL}`,
    `/formations?civ=Armenians&route=${ARMENIAN_ROUTE}&pick=567`,
    '/formations?civ=Britons&age=1',
  ];
  for (const viewport of [DESKTOP, MOBILE]) {
    for (const theme of ['light', 'dark'] as const) {
      for (const path of pages) {
        const ready = path.includes('age=1')
          ? '[data-testid="formations-invalid-age"]'
          : '[data-testid="formations-result"], [data-testid="formations-invalid-age"]';
        await openHash(path, { ready, viewport, theme, waitFonts: true });
        const label = `${viewport.width}px ${theme} ${path}`;
        await expectNoHorizontalOverflow(page, `${label} 无横向溢出`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
        await expectAxeClean(page, { include: '[data-testid="formations-page"]', label: `${label} Axe` });
      }
    }
  }
  await openHash(`/formations?civ=Britons&route=${BRITONS_FEUDAL}`, { ready: `#formation-${BRITONS_FEUDAL}`, viewport: DESKTOP, theme: 'light' });
  await applyTheme(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
