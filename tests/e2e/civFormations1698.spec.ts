import { expect, test } from '@playwright/test';

test('魏国移动端两列路线入口、冻结详情与非魏国单列回归', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/civ/Wei#formations');

  const weiTabs = page.locator('.formation-route-tabs [role="tab"]');
  await expect(weiTabs).toHaveCount(4);
  await expect(page.getByText('按成军阶段和手上黄金选路线，再看前置与转轨时机。')).toBeVisible();
  await expect(weiTabs.nth(0)).toContainText('帝王正面输出');
  await expect(weiTabs.nth(1)).toContainText('帝王有限金拉锯');
  await expect(weiTabs.nth(2)).toContainText('帝王断金残局');
  await expect(weiTabs.nth(3)).toContainText('鲜卑过渡');
  await expect(weiTabs.nth(0)).toContainText('待实战验证');

  const weiBoxes = await weiTabs.evaluateAll((items) =>
    items.map((item) => {
      const { left, top } = item.getBoundingClientRect();
      return { left, top };
    }),
  );
  expect(weiBoxes[0]!.left).toBeLessThan(weiBoxes[1]!.left);
  expect(weiBoxes[0]!.top).toBeCloseTo(weiBoxes[1]!.top, 0);
  expect(weiBoxes[2]!.top).toBeGreaterThan(weiBoxes[0]!.top);
  expect(weiBoxes[2]!.left).toBeLessThan(weiBoxes[3]!.left);

  await expect(page.getByRole('heading', { name: '常规主军' })).toBeVisible();
  await expect(page.getByText('当前场景')).toBeVisible();
  await expect(page.getByText('待实战验证').first()).toBeVisible();
  const cavalry = page.locator('.formation-display-sections a.formation-entity[href*="/unit/1946"]').first();
  await expect(cavalry).toBeVisible();
  await expect(cavalry.locator('img, svg')).toHaveCount(1);
  await expect(page.locator('.formation-display-sections a[href*="/duel"]').first()).toBeVisible();
  await expect(page.locator('.formation-display-sections')).toContainText('曹操训练费可在常规补员预算之外单独承担');
  await expect(page.getByRole('link', { name: '混编算例：对法兰克游侠' })).toBeVisible();
  await expect(page.getByRole('link', { name: '研究费明细' })).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 600));
  await cavalry.scrollIntoViewIfNeeded();
  await cavalry.evaluate((element) => (element as HTMLElement).focus({ preventScroll: true }));
  const cavalryPosition = await cavalry.evaluate((element) => ({
    scrollY: window.scrollY,
    top: element.getBoundingClientRect().top,
  }));
  expect(cavalryPosition.scrollY).toBeGreaterThan(0);
  await cavalry.press('Enter');
  await expect(page).toHaveURL(/#\/unit\/1946\?civ=Wei(?:&[^#]*)?$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Wei#formations$/);
  await expect(weiTabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(cavalry).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(cavalryPosition.scrollY);
  await expect
    .poll(async () => Math.abs((await cavalry.boundingBox())!.y - cavalryPosition.top))
    .toBeLessThanOrEqual(1);

  const technology = page.locator('.formation-display-sections a[href*="/tech/"]').first();
  await expect(technology).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 600));
  await technology.scrollIntoViewIfNeeded();
  await technology.evaluate((element) => (element as HTMLElement).focus({ preventScroll: true }));
  const technologyPosition = await technology.evaluate((element) => ({
    scrollY: window.scrollY,
    top: element.getBoundingClientRect().top,
  }));
  expect(technologyPosition.scrollY).toBeGreaterThan(0);
  await technology.press('Enter');
  await expect(page).toHaveURL(/#\/tech\/\d+\?civ=Wei(?:&[^#]*)?$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Wei#formations$/);
  await expect(weiTabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(technology).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(technologyPosition.scrollY);
  await expect
    .poll(async () => Math.abs((await technology.boundingBox())!.y - technologyPosition.top))
    .toBeLessThanOrEqual(1);

  const transitionTab = weiTabs.nth(3)!;
  await expect(transitionTab).toHaveAccessibleName(/过渡窗口未实战验证\s*$/);
  await expect(transitionTab.locator('.formation-tab-badge')).toHaveText('过渡窗口未实战验证');
  await transitionTab.click();
  const transitionPanel = page.locator('.formation-card').filter({ has: page.locator('#formation-wei-hussar-xianbei') });
  await expect(transitionPanel).toBeVisible();
  await expect(page.getByText('过渡窗口未实战验证').first()).toBeVisible();
  const inlineEvidence = transitionPanel.locator('.formation-display-sections .formation-source-links a');
  await expect(inlineEvidence).toHaveCount(1);
  await expect(inlineEvidence).toContainText('对马扎尔');
  const sources = page.locator('#formation-wei-hussar-xianbei-sources');
  await sources.locator('summary').click();
  await expect(sources.getByRole('link', { name: /30 鲜卑拉扯负 22 法兰克游侠/ })).toBeVisible();
  await expect(page.getByText('日本冠军剑士')).toHaveCount(0);
  await page.goto('./#/civ/Wei#formation-wei-hussar-xianbei');
  await expect(page.locator('#formation-wei-hussar-xianbei')).toBeVisible();

  await page.goto('./#/civ/Franks#formations');
  const franksTabs = page.locator('.formation-route-tabs [role="tab"]');
  await expect(franksTabs).toHaveCount(3);
  const frankBoxes = await franksTabs.evaluateAll((items) =>
    items.slice(0, 2).map((item) => {
      const { left, top } = item.getBoundingClientRect();
      return { left, top };
    }),
  );
  expect(frankBoxes[0]!.left).toBeCloseTo(frankBoxes[1]!.left, 0);
  expect(frankBoxes[1]!.top).toBeGreaterThan(frankBoxes[0]!.top);
  await expect(page.getByText('适用条件').first()).toBeVisible();
});
