import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test, type Page } from './fixtures';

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

async function actionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing formation action href');
  return { duel, production };
}

function expectMixedAction(href: string, civ: string, age: number, units: readonly number[], requiredTechs: readonly number[] = []) {
  const decoded = decodeMixedDuel(queryFromHref(href));
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(civ);
  expect(decoded.input.a.age).toBe(String(age));
  expect(decoded.input.a.rows).toEqual(units.map((uid) => ({ uid: String(uid), qty: '10' })));
  for (const id of requiredTechs) expect(decoded.input.a.techs).toContain(String(id));
  return decoded;
}

function expectProductionAction(href: string, civ: string, age: number, rows: readonly (readonly [number, number])[]) {
  const params = queryFromHref(href);
  expect(params.get('civ')).toBe(civ);
  expect(params.get('age')).toBe(String(age));
  expect(params.get('rows')).toBe(rows.map(([unit, building]) => `${unit}:${building}:1`).join(','));
}

const ageRadio = (page: Page, name: '封建' | '城堡' | '帝王') => page.getByTestId('formations-age-picker').getByRole('radio', { name, exact: true });

async function expectAgeChecked(page: Page, name: '封建' | '城堡' | '帝王') {
  await expect(ageRadio(page, name)).toHaveAttribute('aria-checked', 'true');
  for (const other of ['封建', '城堡', '帝王'] as const) if (other !== name) await expect(ageRadio(page, other)).toHaveAttribute('aria-checked', 'false');
}

async function expectContinuationCostItems(page: Page, expectedItems: readonly string[], label: string) {
  const items = await page.locator('.formation-continuation-note').evaluate((note) =>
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

test('封建默认、时代历史、具体路线时代恢复、复制规范与非法参数恢复', async ({ page, openHash }) => {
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
  await expect(page.getByTestId('formations-empty')).toContainText('当前是封建时代。可以直接切换时代，再选文明查看配兵建议。');
  await expect(ageRadio(page, '封建')).toHaveCount(1);
  await expectAgeChecked(page, '封建');
  await ageRadio(page, '城堡').click();
  await expect(page).toHaveURL(/#\/formations\?age=3$/);
  await expect(page.getByTestId('formations-empty')).toContainText('当前是城堡时代。');
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations$/);
  await expectAgeChecked(page, '封建');

  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=2$/);
  await expect(page.locator(`#formation-${BRITONS_FEUDAL}`)).toBeVisible();
  await expect(page.locator('[role="tab"]')).toHaveCount(0);
  await expect(page.locator('.formations-route-count')).toHaveText('1 条路线');
  await expect(page.locator(`#formation-${BRITONS_FEUDAL}-unit-4`)).toHaveAttribute('href', '#/unit/4?civ=Britons');
  await expect(page.getByTestId('formation-upgrade-cost')).toContainText('无需另付');
  await expect(page.getByTestId('formation-prerequisites')).toContainText('无需额外升级前置。');

  await ageRadio(page, '城堡').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=3$/);
  await expect(page.locator(`#formation-${BRITONS_CASTLE}`)).toBeVisible();
  await expectAgeChecked(page, '城堡');
  await ageRadio(page, '城堡').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4$/);
  await expect(page.locator(`#formation-${BRITONS_IMPERIAL}`)).toBeVisible();
  await expectAgeChecked(page, '帝王');
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=2$/);
  await expectAgeChecked(page, '封建');
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=3$/);

  await openHash(`/formations?civ=Britons&age=2&route=${BRITONS_IMPERIAL}`, { ready: `#formation-${BRITONS_IMPERIAL}` });
  await expectAgeChecked(page, '帝王');
  await expect(page.getByTestId('formation-age-restore-note')).toHaveText('已按这条路线恢复到帝王时代。复制链接会保留这个时代。');
  await page.getByTestId('formation-copy-link').click();
  const copied = await page.evaluate(() => (window as unknown as { __copiedFormation2176: string[] }).__copiedFormation2176);
  expect(copied.at(-1)).toContain(`#/formations?civ=Britons&age=4&route=${BRITONS_IMPERIAL}`);

  await openHash('/formations?civ=Britons&age=1', { ready: '[data-testid="formations-invalid-age"]' });
  await expect(page.getByTestId('formations-invalid-age')).toContainText('请选择封建、城堡或帝王时代');
  await expect(page.locator('.formation-action')).toHaveCount(0);
  await page.getByRole('button', { name: '从封建时代看起', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=2$/);
  await expect(page.locator(`#formation-${BRITONS_FEUDAL}`)).toBeVisible();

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
  await expect(page.locator('.formation-action')).toHaveCount(0);
  await page.getByRole('button', { name: '查看当前路线默认组合', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}$`));
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}`)).toBeVisible();
});

test('同代标签键盘循环、切组独立重算、分享刷新与双工具实点带入', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/about-data', { ready: 'main', viewport: DESKTOP, theme: 'light' });
  await openHash('/formations?civ=Armenians&age=4', { ready: `#formation-${ARMENIAN_ROUTE}` });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(page.locator(`#formation-tab-${ARMENIAN_ROUTE}`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-tab-${ARMENIAN_ROUTE}`)).toHaveAttribute('aria-controls', `formation-panel-${ARMENIAN_ROUTE}`);

  let actions = await actionHrefs(page);
  const defaultDuel = expectMixedAction(actions.duel, 'Armenians', 4, [1802, 359]);
  expect(defaultDuel.input.a.techs).not.toContain('921');
  expectProductionAction(actions.production, 'Armenians', 4, [
    [1802, 82],
    [359, 12],
  ]);

  const secondChoice = page.getByRole('button', { name: /选用搭档方案 2：冠军剑士/ });
  await secondChoice.click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567$`));
  await expect(page.getByRole('button', { name: /已选搭档方案 2：冠军剑士/ })).toBeFocused();
  await expect(page.getByTestId('formation-pick-live')).toContainText('已切换为方案 2：冠军剑士');
  actions = await actionHrefs(page);
  const championDuel = expectMixedAction(actions.duel, 'Armenians', 4, [1802, 567], [921]);
  expect(championDuel.input.a.techs).toContain('921');
  expectProductionAction(actions.production, 'Armenians', 4, [
    [1802, 82],
    [567, 12],
  ]);
  await expect(page.getByTestId('formation-action-hint')).toContainText('示例预设可能含未研究独科');

  const notesToggle = page.locator(`#formation-${ARMENIAN_ROUTE}-cost-notes-button`);
  await notesToggle.click();
  await expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}-cost-notes`)).toContainText('费雷特斯');
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}-cost-notes`)).toContainText('可选城堡独科，非训练必需。');
  await page.reload();
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /已选搭档方案 2：冠军剑士/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}-cost-notes-button`)).toHaveAttribute('aria-expanded', 'false');

  const entity = page.locator(`#formation-${ARMENIAN_ROUTE}-unit-1802`);
  await notesToggle.click();
  await expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
  await entity.click();
  await expect(page).toHaveURL(/#\/unit\/1802\?civ=Armenians$/);
  await expect(page.locator('#unit h1')).toContainText('复合弓箭手');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567$`));
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}-cost-notes-button`)).toHaveAttribute('aria-expanded', 'true');

  await page.locator('.formation-action-primary').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectMixedAction(`#/duel?${hashParams(page).toString()}`, 'Armenians', 4, [1802, 567], [921]);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1802');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await page.goBack();
  await expect(page.locator('.formation-action-secondary')).toBeVisible({ timeout: 10_000 });

  await page.locator('.formation-action-secondary').click();
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectProductionAction(`#/production?${hashParams(page).toString()}`, 'Armenians', 4, [
    [1802, 82],
    [567, 12],
  ]);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1802');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect(page.getByTestId('production-total')).toBeVisible({ timeout: 15_000 });

  await openHash('/about-data', { ready: 'main' });
  await openHash('/formations?civ=Armenians&age=4', { ready: `#formation-${ARMENIAN_ROUTE}` });
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  const secondTab = page.locator('#formation-tab-armenians-fereters-champion-skirmisher');
  await expect(secondTab).toBeFocused();
  await expect(secondTab).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians&age=4&route=armenians-fereters-champion-skirmisher$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/);
});

test('续升费用数字+单位在 360 与 390 窄屏成组单行', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const scenarios = [
    ['亚美尼亚城堡', '/formations?civ=Armenians&age=3', '#formation-armenians-castle-long-swordsmen', ['150 食物', '65 黄金']],
    ['不列颠帝王', `/formations?civ=Britons&route=${BRITONS_IMPERIAL}`, `#formation-${BRITONS_IMPERIAL}`, ['750 食物', '950 黄金']],
    [
      '亚美尼亚帝王 pick=567',
      `/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567`,
      `#formation-${ARMENIAN_ROUTE}`,
      ['650 食物', '600 木材', '850 黄金'],
    ],
  ] as const;
  for (const width of [360, 390] as const) {
    for (const [name, path, ready, expected] of scenarios) {
      await openHash(path, { ready, viewport: { width, height: 844 }, theme: 'light', waitFonts: true });
      await expectContinuationCostItems(page, expected, `${width}px ${name}`);
    }
  }
});

test('资料返回在双宽下恢复费用展开态并精确回焦科技树、独科、队列建筑与前置链接', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const viewport of [DESKTOP, MOBILE] as const) {
    await openHash(`/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}&pick=567`, { ready: `#formation-${ARMENIAN_ROUTE}`, viewport, theme: 'light' });
    const notesToggle = page.locator(`#formation-${ARMENIAN_ROUTE}-cost-notes-button`);
    const notes = page.locator(`#formation-${ARMENIAN_ROUTE}-cost-notes`);
    await notesToggle.click();
    await expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(notes).toContainText(
      '同一座建筑不能同时训练两行。升级费只计当前组合的必要前置，不含升时代、建造、可选科技和战斗强化。每分钟按所列建筑持续训练估算。',
    );
    await expect(notes).not.toContainText('混编按每种十名试算，数量可调整。');
    await expect(notes).not.toContainText('对手仅作示例。进入工具后，请核对研究条件。');
    await expect(notes).not.toContainText('示例预设可能含未研究独科，未研究或无城堡时请在目标页取消勾选。');

    const techtree = page.locator(`#formation-${ARMENIAN_ROUTE}-techtree`);
    await techtree.click();
    await expect(page).toHaveURL(/#\/civ\/Armenians#techtree$/);
    await expect(page.locator('[data-testid="civ-techtree"]')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(techtree).toBeFocused({ timeout: 10_000 });

    const uniqueTech = page.locator(`#formation-${ARMENIAN_ROUTE}-unique-tech-921`);
    await expect(uniqueTech).toBeVisible();
    await uniqueTech.click();
    await expect(page).toHaveURL(/#\/tech\/921\?civ=Armenians$/);
    await expect(page.locator('#tech h1')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(uniqueTech).toBeFocused({ timeout: 10_000 });

    await openHash(`/formations?civ=Britons&route=${BRITONS_IMPERIAL}`, { ready: `#formation-${BRITONS_IMPERIAL}`, viewport, theme: 'light' });
    const queueBuilding = page.locator(`#formation-${BRITONS_IMPERIAL}-queue-492-building-87`);
    await expect(queueBuilding).toBeVisible();
    await queueBuilding.click();
    await expect(page).toHaveURL(/#\/building\/87\?civ=Britons$/);
    await expect(page.locator('#building h1')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(queueBuilding).toBeFocused({ timeout: 10_000 });

    const prereq = page.locator(`#formation-${BRITONS_IMPERIAL}-prereq-100`);
    await expect(prereq).toBeVisible();
    await prereq.click();
    await expect(page).toHaveURL(/#\/unit\/24\?civ=Britons$/);
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(prereq).toBeFocused({ timeout: 10_000 });
  }
});

test('阿兹特克正式与候选并存、土耳其禁用排除、马普切训练地点与勃艮第文明注记', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Aztecs&age=3', { ready: '#formation-aztecs-castle-crossbowmen', viewport: DESKTOP, theme: 'light' });
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(page.locator('#formation-tab-aztecs-castle-crossbowmen')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#formation-tab-aztecs-castle-crossbowmen .formation-candidate-badge')).toHaveCount(0);
  await expect(page.locator('#formation-tab-aztecs-eagle-skirmisher .formation-candidate-badge')).toHaveText('候选路线');
  await page.locator('#formation-tab-aztecs-eagle-skirmisher').click();
  await expect(page.locator('#formation-aztecs-eagle-skirmisher')).toBeVisible();
  await expect(page.getByTestId('formation-route-panel').locator('.formation-candidate-badge')).toHaveText('候选路线');
  await expect(page.locator('.formation-action')).toHaveCount(2);

  await openHash('/formations?civ=Turks&route=turks-hussar-handcannon', { ready: '#formation-turks-hussar-handcannon' });
  const entityIds = await page
    .getByTestId('formation-route-panel')
    .locator('.formation-entity')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds.join('\n')).not.toMatch(/unit-(358|359|6)$/);
  await expect(page.getByTestId('formation-prerequisites')).toContainText('翼骑兵（免费）');
  await expect(page.getByTestId('formation-prerequisites')).toContainText('化学（免费）');
  await expect(page.getByTestId('formation-upgrade-cost')).toContainText('无需另付');
  const turksActions = await actionHrefs(page);
  expectProductionAction(turksActions.production, 'Turks', 4, [
    [441, 101],
    [5, 87],
    [36, 49],
  ]);
  expect(queryFromHref(turksActions.production).get('techs')).toBe('47');

  await openHash('/formations?civ=Mapuche&route=mapuche-imperial-bolas-hold', { ready: '#formation-mapuche-imperial-bolas-hold' });
  let mapucheDuel = expectMixedAction((await actionHrefs(page)).duel, 'Mapuche', 4, [2571, 359]);
  expect(mapucheDuel.input.a.techs).not.toContain('1379');
  expect(mapucheDuel.input.a.techs).not.toContain('1380');
  await page.getByRole('button', { name: /选用搭档方案 2：精锐科那/ }).click();
  await expect(page).toHaveURL(/pick=2568/);
  await expect
    .poll(async () => decodeMixedDuel(queryFromHref((await actionHrefs(page)).duel)).input.a.rows.map((row) => row.uid), { timeout: 10_000 })
    .toEqual(['2571', '2568']);
  mapucheDuel = expectMixedAction((await actionHrefs(page)).duel, 'Mapuche', 4, [2571, 2568]);
  expect(mapucheDuel.input.a.techs).not.toContain('1379');
  expect(mapucheDuel.input.a.techs).not.toContain('1380');
  expectProductionAction((await actionHrefs(page)).production, 'Mapuche', 4, [
    [2571, 87],
    [2568, 82],
  ]);

  await openHash('/formations?civ=Burgundians&age=2', { ready: '#formation-burgundians-feudal-scouts' });
  await expect(page.locator('.formation-civ-note')).toContainText('弗拉芒民兵每件 35 食 25 金');
  await expect(page.locator('.formation-civ-note')).toContainText('不替代零金长矛兵');
  await expect(page.locator('.formation-weakness')).toContainText('不能当作零金反骑替代');
  await expect(page.locator('.formation-entity[id$="-unit-1699"]')).toHaveCount(0);
});

test('复制反馈绑定最新请求，切组清空失败框且乱序回执不覆盖成功', async ({ page, openHash }) => {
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

  await openHash(`/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}`, { ready: `#formation-${ARMENIAN_ROUTE}`, viewport: DESKTOP, theme: 'light' });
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
  const manualSelection = await manualInput.evaluate((input) => {
    const field = input as HTMLInputElement;
    return { start: field.selectionStart, end: field.selectionEnd, length: field.value.length };
  });
  expect(manualSelection.start).toBe(0);
  expect(manualSelection.length).toBeGreaterThan(0);
  expect(manualSelection.end).toBe(manualSelection.length);
  await page.getByRole('button', { name: /选用搭档方案 2：冠军剑士/ }).click();
  await expect(fallback).toHaveCount(0);
  await expect(page.getByRole('button', { name: /已选搭档方案 2：冠军剑士/ })).toBeFocused();
  await page.getByRole('button', { name: /选用搭档方案 1：长戟兵/ }).click();
  await expect(page.getByRole('button', { name: /已选搭档方案 1：长戟兵/ })).toBeFocused();
  await expect(fallback).toHaveCount(0);
  await expect(manualInput).toHaveCount(0);

  await page.evaluate(() => {
    (window as unknown as { __formationCopyControl2176: { mode: string } }).__formationCopyControl2176.mode = 'defer';
  });
  await copyButton.click();
  await expect.poll(deferredCount).toBe(1);
  await page.getByRole('button', { name: /选用搭档方案 2：冠军剑士/ }).click();
  await expect(page).toHaveURL(/pick=567$/);
  await expect(fallback).toHaveCount(0);
  await expect(copyButton).toContainText('复制路线链接');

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

  await page.getByRole('button', { name: /选用搭档方案 1：长戟兵/ }).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}$`));
  await expect(page.getByRole('button', { name: /已选搭档方案 1：长戟兵/ })).toBeFocused();
  await expect(fallback).toHaveCount(0);
  await expect(copyButton).toContainText('复制路线链接');
  await expect(copyButton).not.toContainText('已复制');

  await copyButton.click();
  await expect.poll(deferredCount).toBe(3);
  await copyButton.click();
  await expect.poll(deferredCount).toBe(4);
  await page.evaluate(() =>
    (window as unknown as { __formationCopyControl2176: { deferred: { resolve: () => void }[] } }).__formationCopyControl2176.deferred[3]?.resolve(),
  );
  await expect(copyButton).toContainText('已复制');
  await page.evaluate(() =>
    (window as unknown as { __formationCopyControl2176: { deferred: { reject: (error: Error) => void }[] } }).__formationCopyControl2176.deferred[2]?.reject(
      new Error('denied'),
    ),
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
  await expect(copyButton).toContainText('已复制');
  await expect(fallback).toHaveCount(0);
  await expect(page.locator('.formation-copy-input')).toHaveCount(0);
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
