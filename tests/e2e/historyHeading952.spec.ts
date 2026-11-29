import { expect, test, type Page } from '@playwright/test';

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function lightDesktop(page: Page) {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'light'));
}

async function visibleExactTitles(page: Page, selector: string, label: string) {
  return page.locator(selector).evaluate((root, target) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let count = 0;
    let node = walker.nextNode();
    while (node) {
      if (node.textContent?.trim() === target) {
        const range = document.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0)) count += 1;
      }
      node = walker.nextNode();
    }
    return count;
  }, label);
}

test('单位与建筑页极简时间线只有一枚更新日志标题，科技页无更新历史区块', async ({ page }) => {
  const errors = watch(page);
  await lightDesktop(page);

  for (const [route, root] of [
    ['/unit/1699?tab=history', '#unit-history'],
    ['/building/50?tab=history', '#building-history'],
  ] as const) {
    await page.goto(`./#${route}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const block = page.locator(root);
    await expect(block).toBeVisible();
    await expect(block.getByTestId('entity-history')).toBeVisible();
    const heading = block.getByRole('heading', { level: 2, name: '更新日志', exact: true });
    await expect(heading).toHaveCount(1);
    await expect(heading).toBeVisible();
    await expect(block.getByTestId('entity-history').getByRole('heading', { name: /^更新(?:日志|历史)$/ })).toHaveCount(0);
    expect(await visibleExactTitles(page, root, '更新日志')).toBe(1);
    expect(await visibleExactTitles(page, root, '更新历史')).toBe(0);
  }

  await page.goto('./#/tech/463?tab=history');
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#tech-history')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('文明页去壳纯化后仅有一枚 H2 更新日志标题，无历史摘要与混合外壳', async ({ page }) => {
  const errors = watch(page);
  await lightDesktop(page);
  await page.goto('./#/civ/Burgundians?tab=history');
  await expect(page.locator('#history')).toHaveCount(0);
  await expect(page.getByTestId('civ-history')).toHaveCount(0);
  await expect(page.getByTestId('civ-history-summary')).toHaveCount(0);
  for (const retired of ['历史与更新', '历史资料', '文明历史摘要']) {
    await expect(page.locator('#detail')).not.toContainText(retired);
  }
  const patches = page.getByTestId('civ-patches');
  await expect(patches).toBeVisible();
  const heading = patches.getByRole('heading', { level: 2, name: '更新日志', exact: true });
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveAttribute('id', 'patches-title');
  await expect(heading).toHaveAttribute('tabindex', '-1');
  await expect(patches.locator('h3.et-group-title').first()).toBeVisible();
  await expect(patches.locator('h4.et-group-title')).toHaveCount(0);
  await expect(patches.getByTestId('entity-history').getByRole('heading', { name: /^更新(?:日志|历史)$/ })).toHaveCount(0);
  expect(await visibleExactTitles(page, '#patches', '更新日志')).toBe(1);
  expect(errors).toEqual([]);
});

test('目录缺失回退只留一枚更新历史标题', async ({ page }) => {
  const errors = watch(page);
  await lightDesktop(page);
  await page.goto('./#/tech/716?tab=history');
  const pageRoot = page.locator('#historical-entity');
  await expect(pageRoot).toBeVisible();
  await expect(page.getByText('历史档案，当前数据目录未收录', { exact: true })).toBeVisible();
  await expect(page.getByText('此处保留旧内容的历史身份与当时记录。', { exact: true })).toBeVisible();
  await expect(pageRoot.locator('summary').filter({ hasText: '更新历史' })).toHaveCount(0);
  const heading = page.getByRole('heading', { level: 2, name: '更新历史', exact: true });
  await expect(heading).toHaveCount(1);
  await expect(heading).toBeVisible();
  await expect(page.getByRole('tab', { name: '更新历史', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '更新历史', exact: true })).toHaveCount(0);
  expect(await visibleExactTitles(page, '#historical-entity', '更新历史')).toBe(1);
  await expect(page).toHaveURL(/tab=history/);
  expect(errors).toEqual([]);
});
