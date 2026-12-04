import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', (error) => messages.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') messages.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function latestSnapshot(page: Page) {
  return page.evaluate(() => {
    const snapshots = JSON.parse(sessionStorage.getItem('aoe2.civBrowseReturn.v1') ?? '[]');
    return snapshots[0] as { id: string; civ: string; view?: string; consumed?: boolean } | undefined;
  });
}

async function openFranksDetailFromList(page: Page) {
  await page.goto('./#/civs?q=%E5%85%B0');
  const card = page.locator('#grid .card[data-civ="Franks"]');
  await expect(card).toBeVisible();
  await card.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Franks\?civList=/);
  return card;
}

async function switchDetailCiv(page: Page, query: string, targetEn: string) {
  await page.locator('#civ-head-switch').click();
  await expect(page.locator('.cp-q')).toBeFocused();
  await page.locator('.cp-q').fill(query);
  await page.locator(`.cp-opt[data-civ="${targetEn}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${targetEn}\\?civList=`));
}

test('Issue 1685 列表详情返回链复选目标卡、不打开速览且持久边线', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?q=%E4%B8%8D%E5%88%97%E9%A2%A0');
  const card = page.locator('#grid .card[data-civ="Britons"]');
  await expect(card).toBeVisible();
  await card.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Britons\?civList=/);
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(card.locator('.civ-card-link')).toBeFocused();
  await expect(card).toHaveClass(/\bis-return-target\b/);
  await expect(page.locator('#civ-preview')).toBeHidden();
  expect((await latestSnapshot(page))?.consumed).toBe(true);
  await page.keyboard.press('Tab');
  await expect(card.locator('.civ-preview-btn')).toBeFocused();
  await expect(card).toHaveClass(/\bis-return-target\b/);
});

test('R3 列表经阵容章节返回仍回焦；重复访问已消费来源不重放', async ({ page }) => {
  const card = await openFranksDetailFromList(page);
  await page.locator('.civ-chapters a[href$="#formations"]').click();
  await expect(page.locator('#formations-title')).toBeFocused();
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(card.locator('.civ-card-link')).toBeFocused();
  await expect(card).toBeInViewport();
  await expect(page.locator('#civ-preview')).toBeHidden();
  expect((await latestSnapshot(page))?.consumed).toBe(true);
  await page.goBack();
  await expect(page).toHaveURL(/#formations$/);
  await page.goForward();
  await expect(card).toBeVisible();
  await expect(card).not.toHaveClass(/\bis-return-target\b/);
  await expect(card.locator('.civ-card-link')).not.toBeFocused();
});

test('Issue 1685 CivPicker 切到仍在集合内文明后返回列表：复选新文明', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openFranksDetailFromList(page);
  await switchDetailCiv(page, '波兰', 'Poles');
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?q=/);
  await expect(page.locator('#grid .card[data-civ="Franks"]')).not.toHaveClass(/\bis-return-target\b/);
  const poles = page.locator('#grid .card[data-civ="Poles"]');
  await expect(poles.locator('.civ-card-link')).toBeFocused();
  await expect(poles).toHaveClass(/\bis-return-target\b/);
  await expect(page.locator('#civ-preview')).toBeHidden();
});

test('Issue 1685 CivPicker 切到集合外文明后返回列表：静默放弃失配复选', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?q=%E4%B8%8D%E5%88%97%E9%A2%A0');
  await page.locator('#grid .card[data-civ="Britons"] .civ-preview-btn').click();
  await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
  await switchDetailCiv(page, '法兰克', 'Franks');
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?q=/);
  await expect(page.locator('#q')).toHaveValue('不列颠');
  await expect(page.locator('#grid .card.is-return-target')).toHaveCount(0);
  await expect(page.locator('#civ-preview')).toBeHidden();
  await expect(page.getByText('原筛选条件无法恢复，将打开全部文明。', { exact: true })).toHaveCount(0);
});

test('旧 sessionStorage 地球快照静默丢弃，不破坏同 key 正常 list 快照', async ({ page }) => {
  await openFranksDetailFromList(page);
  const live = await latestSnapshot(page);
  expect(live).toMatchObject({ civ: 'Franks', view: 'list' });
  await page.evaluate((valid) => {
    sessionStorage.setItem(
      'aoe2.civBrowseReturn.v1',
      JSON.stringify([{ ...valid, id: 'legacy-globe', view: 'globe', pose: { lat: 1, lng: 2, altitude: 1 }, poseCiv: 'Franks' }, valid]),
    );
  }, live);
  await page.goBack();
  const franks = page.locator('#grid .card[data-civ="Franks"]');
  await expect(franks.locator('.civ-card-link')).toBeFocused();
  await expect(franks).toHaveClass(/\bis-return-target\b/);
  const stored = await page.evaluate(
    () => JSON.parse(sessionStorage.getItem('aoe2.civBrowseReturn.v1') ?? '[]') as { id?: string; view?: string; consumed?: boolean }[],
  );
  expect(stored.map((item) => [item.id, item.view, item.consumed])).toEqual([[live!.id, 'list', true]]);
});

test('旧详情 civList 四态平滑降级且文案正确', async ({ page }) => {
  const identity = page.getByTestId('civ-identity');
  await page.goto('./#/civ/Chinese?civList=view%3Dglobe');
  await expect(identity.getByRole('link', { name: '文明列表', exact: true })).toHaveAttribute('href', '#/civs');
  await expect(page.getByText('原筛选条件无法恢复，将打开全部文明。', { exact: true })).toHaveCount(0);

  await page.goto('./#/civ/Britons?civList=view%3Dglobe%26q%3DBritons');
  const filtered = identity.getByRole('link', { name: '返回筛选结果', exact: true });
  await expect(filtered).toHaveAttribute('href', '#/civs?q=Britons');
  await expect(page.getByText('原筛选条件无法恢复，将打开全部文明。', { exact: true })).toHaveCount(0);
  await filtered.click();
  await expect(page).toHaveURL(/#\/civs\?q=Britons$/);
  await expect(page.locator('#q')).toHaveValue('Britons');

  await page.goto('./#/civ/Chinese?civList=view%3Dlist');
  await expect(identity.getByRole('link', { name: '文明列表', exact: true })).toHaveAttribute('href', '#/civs');
  await expect(page.getByText('原筛选条件无法恢复，将打开全部文明。', { exact: true })).toBeVisible();

  await page.goto('./#/civ/Chinese?civList=view%3Dglobe%26ty%3Dconstructor');
  await expect(identity.getByRole('link', { name: '文明列表', exact: true })).toHaveAttribute('href', '#/civs');
  await expect(page.getByText('原筛选条件无法恢复，将打开全部文明。', { exact: true })).toBeVisible();
});

test('旧 civList=view%3Dglobe 进入后 CivPicker 换文明仅透传规范化纯列表来源', async ({ page }) => {
  await page.goto('./#/civ/Franks?civList=view%3Dglobe%26q%3D%25E5%2585%25B0');
  await expect(page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true })).toBeVisible();
  await switchDetailCiv(page, '波兰', 'Poles');
  const civList = await page.evaluate(() => new URLSearchParams(new URL(location.href).hash.slice(new URL(location.href).hash.indexOf('?'))).get('civList'));
  expect(civList).toBe('q=%E5%85%B0');
  expect(civList).not.toContain('view');
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?q=/);
  const poles = page.locator('#grid .card[data-civ="Poles"]');
  await expect(poles).toBeVisible();
});
