/**
 * 全局搜索 22 条直达索引、排序消歧、黑森林 1v1 沙盘落点与双宽键盘交互（issue 2622）。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, nextFrames, openRoute, test, type Page } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function settleTransitions(page: Page): Promise<void> {
  await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
  await nextFrames(page, 2);
}

test('global search direct entries: nogold, farm/woodline, about-data, army-supply, black-forest 1v1 & nomad', async ({ page }) => {
  await openRoute(page, '/dashboard?tab=economy&sub=physical', '#dash-econ-physical', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });

  // 1. 后期缺金 -> only nogold topic, no default windows duplicate
  await box.fill('后期缺金');
  const noGoldOpts = dialog.getByRole('option');
  await expect(noGoldOpts).toHaveCount(1);
  await expect(noGoldOpts.first()).toContainText('后期缺金榜');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/dashboard\?tab=nogold$/);

  // 2. 农田 -> building encyclopedia first, farm leaderboard right in pages group
  await page.keyboard.press('Control+k');
  await box.fill('农田');
  await expect(dialog.getByRole('option').first()).toContainText('农田');
  await expect(dialog.getByRole('option').first().locator('.tag')).toHaveText('建筑');
  await expect(dialog.getByRole('option').filter({ hasText: '多圈农田实效榜' })).toBeVisible();

  // 3. 林线 -> direct woodline board + focus heading
  await box.fill('林线');
  await expect(dialog.getByRole('option').first()).toContainText('林线退 2 格实效榜');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/dashboard\?tab=economy&sub=physical$/);
  await expect(page.locator('#dash-econ-woodline-title')).toBeFocused();

  // 4. 关于数据 -> /about-data
  await page.keyboard.press('Control+k');
  await box.fill('关于数据');
  await expect(dialog.getByRole('option').first()).toContainText('关于数据');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/about-data$/);

  // 5. 黑森林 -> map encyclopedia first, sandbox 1v1 right in pages group (no 4v4 reference-only block)
  await page.keyboard.press('Control+k');
  await box.fill('黑森林');
  await expect(dialog.getByRole('option').first().locator('.tag')).toHaveText('地图');
  const bfSandbox = dialog.getByRole('option').filter({ hasText: '沙盘 · 黑森林' });
  await expect(bfSandbox).toBeVisible();
  await bfSandbox.click();
  await expect(page).toHaveURL(/#\/sandbox\?map=black-forest&size=1v1/);
  await expect(page.locator('#builds')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('仅查资料');

  // 6. 游牧 -> tech & map first, sandbox nomad in pages group; Esc returns focus on 390px
  await page.setViewportSize({ width: 390, height: 844 });
  const trigger = page.getByRole('button', { name: '全局搜索', exact: true });
  await trigger.click();
  await box.fill('游牧');
  const opts = dialog.getByRole('option');
  await expect(opts.nth(0).locator('.tag')).toHaveText('科技');
  await expect(opts.nth(1).locator('.tag')).toHaveText('地图');
  await expect(opts.filter({ hasText: '沙盘 · 标准游牧' })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'search-nomad@390');
  await expectAxeClean(page, { include: '[role="dialog"]', tags: AXE_TAGS, label: 'search subtasks axe@390' });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('dashboard copy link & reopen share URL, dual-group mobile overflow & Axe at 360/390/1280', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/dashboard?tab=economy&sub=physical&farms=24&hc=1', '#dash-econ-physical', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.getByRole('button', { name: '复制当前链接' }).click();
  await expect(page.getByRole('button', { name: '已复制链接' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('tab=economy&sub=physical&farms=24&hc=1');

  // Reopen canonical copied link & legacy no-sub link in fresh pages at 390x844 and 360x800; selected conditions must be in viewport (issue 2622)
  const parsedCopied = new URL(copied);
  const sharePath = parsedCopied.hash.startsWith('#/')
    ? parsedCopied.hash.slice(1)
    : `/dashboard${parsedCopied.search}`;
  for (const route of [sharePath, '/dashboard?tab=economy&farms=24&hc=1'] as const) {
    for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
      const freshCtx = await page.context().browser()!.newContext({ viewport: vp });
      const fresh = await freshCtx.newPage();
      try {
        await openRoute(fresh, route, '#dash-econ-physical', { viewport: vp, theme: 'light' });
        await expect(fresh).toHaveURL(/tab=economy&sub=physical&farms=24&hc=1$/);
        const btn24 = fresh.getByRole('radio', { name: '24 块' });
        const btnHc = fresh.getByRole('radio', { name: '已升' });
        await expect(btn24).toHaveAttribute('aria-checked', 'true');
        await expect(btnHc).toHaveAttribute('aria-checked', 'true');
        await expect.poll(async () => {
          const [b24, bhc] = await Promise.all([btn24.boundingBox(), btnHc.boundingBox()]);
          return Boolean(b24 && bhc && b24.y >= 0 && b24.y + b24.height <= vp.height && bhc.y >= 0 && bhc.y + bhc.height <= vp.height);
        }, `${route}@${vp.width}x${vp.height} conditions visible above fold`).toBe(true);
      } finally {
        await freshCtx.close();
      }
    }
  }

  await openRoute(page, '/dashboard?view=combat', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/#\/dashboard\?tab=combat$/);
  await expect(page.locator('.dash-fallback-banner')).toHaveCount(0);

  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openRoute(page, '/dashboard', '#dash-age-windows', { viewport: vp, theme });
      await expectNoHorizontalOverflow(page, `dash-grouped ${theme}@${vp.width}`);
      if ((vp.width === 1280 && theme === 'light') || (vp.width === 390 && theme === 'dark') || (vp.width === 360 && theme === 'light')) {
        await settleTransitions(page);
        await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS, label: `dash-grouped axe ${theme}@${vp.width}` });
      }
    }
  }
});
