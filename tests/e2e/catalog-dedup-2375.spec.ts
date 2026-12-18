import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, pickCiv, test } from './fixtures';

test.describe('百科五目录计数去重、命中突出与跨宽防回归', () => {
  const catalogPages = [
    {
      hash: '/civs',
      root: '#list',
      ready: '#grid .card',
      countId: '#cnt',
      unfiltered: '共 56 个文明',
      scope: null,
      contextHref: '#/bonuses',
      contextLabel: '按文明加成反查',
    },
    {
      hash: '/units',
      root: '#units',
      ready: '#ugrid .unit-row',
      countId: '#ucnt',
      unfiltered: '共 163 个系列',
      scope: '按升级系列折叠计数',
      contextHref: null,
      contextLabel: null,
    },
    {
      hash: '/buildings',
      root: '#buildings',
      ready: '#bgrid .b-card',
      countId: '#bcnt',
      unfiltered: '共 38 座建筑',
      scope: null,
      contextHref: null,
      contextLabel: null,
    },
    {
      hash: '/techs',
      root: '#techs',
      ready: '#tgrid .tech-row',
      countId: '#tcnt',
      unfiltered: '共 199 项科技',
      scope: '默认按首发版本排序',
      contextHref: null,
      contextLabel: null,
    },
    {
      hash: '/bonuses',
      root: '#bonuses',
      ready: '#blist li',
      countId: '#bcnt',
      unfiltered: '共 281 条 · 56 个文明',
      scope: '1v1 口径',
      contextHref: '#/civs',
      contextLabel: '浏览全部文明',
    },
  ] as const;

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      test(`五目录去页头总数与互链徽章、双宽口径可见、读屏属性及无障碍清洁（${viewport.width}px / ${theme}）`, async ({ page, openHash }) => {
        for (const item of catalogPages) {
          await openHash(item.hash, { ready: item.ready, viewport, theme });
          await expect(page.locator(`${item.root} .cat-banner-metric`)).toHaveCount(0);
          await expect(page.locator(`${item.root} .cat-context-count`)).toHaveCount(0);

          const countEl = page.locator(`${item.root} ${item.countId}`);
          await expect(countEl).toHaveText(item.unfiltered);
          await expect(countEl).toHaveAttribute('role', 'status');
          await expect(countEl).toHaveAttribute('aria-live', 'polite');
          await expect(countEl).toHaveAttribute('aria-atomic', 'true');
          await expect(countEl.locator('.cat-count-main')).toHaveCount(1);

          if (item.hash === '/bonuses') {
            await expect(countEl).toHaveAttribute('tabindex', '-1');
            await expect(page.locator(`${item.root} .bon-result-scope`)).toHaveText(item.scope!);
          } else if (item.scope) {
            await expect(page.locator(`${item.root} .cat-result-scope`)).toHaveText(item.scope);
            await expect(countEl).not.toContainText(item.scope);
          } else {
            await expect(page.locator(`${item.root} .cat-result-scope`)).toHaveCount(0);
          }

          if (item.contextHref && item.contextLabel) {
            const link = page.locator(`${item.root} .cat-context-link`);
            await expect(link).toBeVisible();
            await expect(link).toHaveAttribute('href', item.contextHref);
            await expect(link).toHaveText(item.contextLabel);
          } else {
            await expect(page.locator(`${item.root} .cat-banner-side`)).toHaveCount(0);
          }

          await expectNoHorizontalOverflow(page, `${item.hash} ${viewport.width} ${theme} overflow`);
          await expectNoWrappedNums(page, item.root, `${item.hash} ${viewport.width} ${theme} wrapped nums`);
          await expectAxeClean(page, { include: item.root, label: `${item.hash} ${viewport.width} ${theme} axe` });
        }
      });
    }
  }

  test('纯空白查询、排序与视图不切筛选态，文明手机抽屉同步且不重复播报区', async ({ page, openHash }) => {
    await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
    await page.locator('#q').fill('   ');
    await expect(page.locator('#cnt')).toHaveText('共 56 个文明');
    await page.getByRole('button', { name: '紧凑', exact: true }).click();
    await expect(page.locator('#cnt')).toHaveText('共 56 个文明');

    await page.locator('#q').fill('法兰克');
    await expect(page.locator('#cnt')).toHaveText('1 / 56 个文明');
    await page.locator('#list .cat-filter-toggle').click();
    const drawer = page.locator('#filter-panel');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.civ-drawer-count')).toHaveText('1 / 56 个文明');
    await expect(drawer.locator('#cnt')).toHaveCount(0);
    await expect(drawer.locator('.civ-drawer-count [role="status"], .civ-drawer-count [aria-live]')).toHaveCount(0);
    await page.getByRole('button', { name: '按定位', exact: true }).click();
    await expect(drawer.locator('.civ-drawer-count')).toHaveText('1 / 56 个文明');
    await page.keyboard.press('Escape');

    await page.locator('#q').fill('火星文明不存在');
    await expect(page.locator('#cnt')).toHaveText('0 / 56 个文明');
    await expect(page.locator('#cnt .cat-count-main')).toHaveClass(/is-zero/);
    await page.locator('.civ-empty-reset').click();
    await expect(page.locator('#cnt')).toHaveText('共 56 个文明');
  });

  test('文明加成四态、团队全中保留分母、法兰克叠加有计入与零结果停用跳转', async ({ page, openHash }) => {
    await openHash('/bonuses', { ready: '#blist li', viewport: { width: 1280, height: 900 } });
    const countEl = page.locator('#bonuses #bcnt');
    await expect(countEl).toHaveText('共 281 条 · 56 个文明');
    await expect(page.locator('#bonuses .bon-line-lv')).toContainText('有计入 198');
    await expect(page.locator('#bonuses .bon-line-lv')).toContainText('仅文本 83');

    await page.locator('#bonuses .bon-line-cat [role="radio"]', { hasText: '团队' }).click();
    await expect(countEl).toHaveText('56 / 281 条 · 56 个文明');
    await expect(page.locator('#bonuses .bon-line-lv')).toContainText('有计入 29');
    await expect(page.locator('#bonuses .bon-line-lv')).toContainText('仅文本 27');
    await page.locator('#bonuses .bon-line-cat [role="radio"]', { hasText: '全部' }).click();
    await expect(countEl).toHaveText('共 281 条 · 56 个文明');

    await page.locator('#bq').fill('   ');
    await expect(countEl).toHaveText('共 281 条 · 56 个文明');

    await page.locator('#bq').fill('法兰克');
    await expect(countEl).toHaveText('5 / 281 条 · 1 个文明');
    await expect(page.locator('#bg-Franks .bg-n')).toHaveText('5 / 5 条');
    await page.locator('#bonuses .bon-line-lv [role="radio"]', { hasText: '有计入' }).click();
    await expect(countEl).toHaveText('3 / 281 条 · 1 个文明');
    await expect(page.locator('#bg-Franks .bg-n')).toHaveText('3 / 5 条');

    await page.locator('#bq').fill('火星文明');
    await expect(countEl).toHaveText('0 / 281 条 · 0 个文明');
    await expect(countEl.locator('.cat-count-main')).toHaveClass(/is-zero/);
    await expect(page.locator('#bon-jump')).toBeDisabled();
    await page.getByRole('button', { name: '清除筛选' }).click();
    await expect(countEl).toHaveText('共 281 条 · 56 个文明');
    await expect(page.locator('#bon-jump')).toBeEnabled();
  });

  test('文明加成 700/701/720/721 跨断点吸顶测高准确且跳转锚点无遮挡', async ({ page, openHash }) => {
    await openHash('/bonuses', { ready: '#blist li', viewport: { width: 700, height: 900 } });
    for (const width of [700, 701, 720, 721, 720] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect
        .poll(async () => {
          return page.evaluate(() => {
            const root = document.getElementById('bonuses')!;
            return parseFloat(getComputedStyle(root).getPropertyValue('--bon-filter-h'));
          });
        })
        .toBeGreaterThan(40);

      await pickCiv(page, '#bon-jump', 'Mongols', { assertValue: false });
      await expect
        .poll(async () => {
          return page.evaluate(() => {
            const narrow = window.matchMedia('(max-width: 720px)').matches;
            const sticky = document.querySelector<HTMLElement>(narrow ? '#bonuses .bon-filter-main' : '#bonuses .bon-filter')!;
            const card = document.getElementById('bg-Mongols')!;
            return card.getBoundingClientRect().top - sticky.getBoundingClientRect().bottom;
          });
        })
        .toBeGreaterThanOrEqual(6);
    }
  });

  test('三实体桌面视图按钮实体 44px 连续命中区', async ({ page, openHash }) => {
    for (const item of [
      { hash: '/units', root: '#units', ready: '#ugrid .unit-row' },
      { hash: '/buildings', root: '#buildings', ready: '#bgrid .b-card' },
      { hash: '/techs', root: '#techs', ready: '#tgrid .tech-row' },
    ] as const) {
      await openHash(item.hash, { ready: item.ready, viewport: { width: 1280, height: 900 } });
      const buttons = page.locator(`${item.root} [data-cat-toolbar="result-bar"] .cat-view-toggle button`);
      await expect(buttons).toHaveCount(2);
      for (let i = 0; i < 2; i += 1) {
        const box = (await buttons.nth(i).boundingBox())!;
        expect(box.height, `${item.hash} button ${i} height >= 44`).toBeGreaterThanOrEqual(44);
        expect(box.width, `${item.hash} button ${i} width >= 44`).toBeGreaterThanOrEqual(44);
      }
    }
  });
});
