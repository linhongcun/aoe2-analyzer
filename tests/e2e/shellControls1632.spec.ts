import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const failures = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(failures.get(page)).toEqual([]);
});

async function openAt(page: Page, route: string, viewport: { width: number; height: number }, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('main')).not.toBeEmpty();
}

test('壳层移除 fbbar、crumbs-row 兄弟结构、9 页隔离、无面包屑页及打印隐藏', async ({ page }) => {
  const desktop = { width: 1280, height: 800 };
  const routesWithCrumbs = [
    '/siege?unit=1258&n=4&bldg=82',
    '/ladder',
    '/production?mode=train-total',
    '/buildings',
    '/campaigns',
    '/hotkeys',
    '/match-review',
    '/trade-income',
    '/team-fit',
    '/team-bonuses',
    '/team-plan',
  ];

  for (const theme of ['light', 'dark'] as const) {
    for (const route of routesWithCrumbs) {
      await openAt(page, route, desktop, theme);
      await expect(page.locator('.fbbar'), `${route} ${theme}`).toHaveCount(0);
      const row = page.locator('main .crumbs-row').first();
      await expect(row, `${route} ${theme}`).toBeVisible();
      const fb = row.locator('> a.fbbtn[data-t="feedback"]');
      await expect(fb, `${route} ${theme}`).toBeVisible();
      const metrics = await row.evaluate((el) => {
        const nav = el.querySelector(':scope > nav.crumbs');
        const link = el.querySelector(':scope > a.fbbtn[href]');
        if (!nav || !link) return null;
        const style = getComputedStyle(link);
        const navRect = nav.getBoundingClientRect();
        const linkRect = link.getBoundingClientRect();
        return {
          insideNav: nav.contains(link),
          height: linkRect.height,
          fontSize: style.fontSize,
          textDecorationLine: style.textDecorationLine,
          sameRow: Math.abs(navRect.top + navRect.height / 2 - (linkRect.top + linkRect.height / 2)) <= 6,
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      });
      expect(metrics, `${route} ${theme}`).not.toBeNull();
      expect(metrics!.insideNav, `${route} ${theme}`).toBe(false);
      expect(metrics!.height, `${route} ${theme}`).toBeLessThan(28);
      expect(metrics!.fontSize, `${route} ${theme}`).toBe('12px');
      expect(metrics!.textDecorationLine, `${route} ${theme}`).toBe('none');
      expect(metrics!.sameRow, `${route} ${theme}`).toBe(true);
      expect(metrics!.overflow, `${route} ${theme}`).toBeLessThanOrEqual(0);
    }
  }

  await openAt(page, '/unit/868', { width: 768, height: 600 }, 'light');
  const narrowDesktop = await page
    .locator('main .crumbs-row')
    .first()
    .evaluate((el) => {
      const nav = el.querySelector(':scope > nav.crumbs')!.getBoundingClientRect();
      const link = el.querySelector(':scope > a.fbbtn[href]')!.getBoundingClientRect();
      return {
        overlap: !(nav.right <= link.left + 1 || link.right <= nav.left + 1 || nav.bottom <= link.top + 1 || link.bottom <= nav.top + 1),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
  expect(narrowDesktop.overlap).toBe(false);
  expect(narrowDesktop.overflow).toBeLessThanOrEqual(0);

  for (const route of ['/start', '/about-data']) {
    await openAt(page, route, desktop, 'light');
    await expect(page.locator('.fbbar'), route).toHaveCount(0);
    await expect(page.locator('main .crumbs-row'), route).toHaveCount(0);
    await expect(page.locator('footer.editorial-footer a[data-t="feedback"]'), route).toBeVisible();
  }

  await openAt(page, '/campaigns', desktop, 'light');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('main .crumbs-row > a.fbbtn[href]')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
});

test('移动端隐藏顶部紧凑反馈并验证文明详情页外露直达链与双主题对比度', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 360, height: 760 },
    ]) {
      await openAt(page, '/civ/Franks', viewport, theme);
      await expect(page.locator('#detail h1')).toBeVisible();
      await expect(page.locator('.fbbar')).toHaveCount(0);
      await expect(page.locator('main .crumbs-row > a.fbbtn[href]')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      const toggle = page.locator('.civ-about-toggle');
      const direct = page.locator('.civ-about-bar > a[data-t="feedback"]');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('.civ-about-content')).toBeHidden();
      await expect(direct).toBeVisible();

      const barMetrics = await page.locator('.civ-about-bar').evaluate((bar) => {
        const toggleRect = bar.querySelector('.civ-about-toggle')!.getBoundingClientRect();
        const directRect = bar.querySelector(':scope > a[data-t="feedback"]')!.getBoundingClientRect();
        return {
          dy: Math.abs(toggleRect.y - directRect.y),
          width: directRect.width,
          height: directRect.height,
        };
      });
      expect(barMetrics.dy).toBeLessThanOrEqual(4);
      expect(barMetrics.width).toBeGreaterThanOrEqual(44);
      expect(barMetrics.height).toBeGreaterThanOrEqual(44);

      await toggle.focus();
      await page.keyboard.press('Tab');
      await expect(direct).toBeFocused();

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('.civ-about-content a[data-t="feedback"]')).toBeVisible();
      await expect(page.locator('.civ-about-content a[data-t="feature"]')).toBeVisible();

      const axe = await new AxeBuilder({ page }).include('.civ-about-feedback').withRules(['color-contrast']).analyze();
      expect(axe.violations, `${viewport.width} ${theme}`).toEqual([]);

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    }
  }
});

test('攻城页清理内部编号展示且全部反馈入口完整保留 URL 预填', async ({ page }) => {
  const desktop = { width: 1280, height: 900 };
  const cases = [
    { route: '/siege?unit=1258&n=4&bldg=82', unitName: '攻城锤', unitId: '1258', hasGap: false },
    { route: '/siege?unit=36&n=4&bldg=12', unitName: '手推炮', unitId: '36', hasGap: true },
  ];

  for (const item of cases) {
    await openAt(page, item.route, desktop, 'light');
    await expect(page.getByTestId('siege-page')).toBeVisible();
    await expect(page.getByTestId('siege-feedback-context')).toHaveCount(0);
    const mainText = await page.locator('main').innerText();
    const footerText = await page.locator('footer').innerText();
    expect(mainText).not.toContain('将附带：');
    expect(footerText).not.toContain('将附带：');

    const footerBuild = (await page.locator('[data-t="footer-build"]').innerText()).replace(/\s+/g, ' ').trim();
    const currentUrl = page.url();
    const links = [
      page.locator('main .crumbs-row a[data-t="feedback"]'),
      page.locator('footer a[data-t="feedback"]'),
      ...(item.hasGap ? [page.getByTestId('siege-unverified').getByRole('link', { name: '反馈数据缺口', exact: true })] : []),
    ];
    for (const link of links) {
      await expect(link).toBeVisible();
      const parsed = new URL((await link.getAttribute('href'))!);
      const title = parsed.searchParams.get('title') ?? '';
      const body = parsed.searchParams.get('body') ?? '';
      expect(title + body).toContain(item.unitName);
      expect(title + body).toContain(item.unitId);
      expect(body).toContain(currentUrl);
      expect(body).toContain('数据版本：');
      expect(body).toContain(footerBuild);
    }
  }
});

test('全站按钮与 4 组非 btn 图标间距统一且特例与打印隐藏无回归', async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await openAt(page, '/siege?unit=1258&n=4&bldg=82', viewport, 'light');
    const siegeCopy = page.locator('header.tool-head .tool-head-actions .btn').first();
    await expect(siegeCopy).toBeVisible();
    expect(await siegeCopy.evaluate((el) => getComputedStyle(el).gap)).toBe('4px');

    await openAt(page, '/production?mode=army-cost&civ=Franks&age=3', viewport, 'light');
    const armyCopy = page.locator('header.tool-head .tool-head-actions .btn').first();
    await expect(armyCopy).toBeVisible();
    const armyStyle = await armyCopy.evaluate((el) => {
      const s = getComputedStyle(el);
      return { display: s.display, gap: s.gap };
    });
    expect(armyStyle.display).toMatch(/^(inline-)?flex$/);
    expect(armyStyle.gap).toBe('4px');
  }

  await openAt(page, '/production?mode=army-cost&civ=Franks&age=3', { width: 1280, height: 900 }, 'light');
  await page.getByRole('button', { name: '添加兵种' }).click();
  await page.locator('.army-picker-options [data-unit-option]').first().click();
  const removeBtn = page.getByRole('button', { name: '删除兵种 1' });
  await expect(removeBtn).toBeVisible();
  const removeMetrics = await removeBtn.evaluate((el) => {
    const btnRect = el.getBoundingClientRect();
    const svgRect = el.querySelector('svg')!.getBoundingClientRect();
    return {
      width: btnRect.width,
      height: btnRect.height,
      dx: Math.abs(btnRect.left + btnRect.width / 2 - (svgRect.left + svgRect.width / 2)),
      dy: Math.abs(btnRect.top + btnRect.height / 2 - (svgRect.top + svgRect.height / 2)),
    };
  });
  expect(removeMetrics.width).toBeGreaterThanOrEqual(44);
  expect(removeMetrics.height).toBeGreaterThanOrEqual(44);
  expect(removeMetrics.dx).toBeLessThanOrEqual(2);
  expect(removeMetrics.dy).toBeLessThanOrEqual(2);

  await openAt(page, '/team-plan', { width: 390, height: 844 }, 'light');
  const moreTrigger = page.locator('header.tool-head .tool-more-trigger');
  await expect(moreTrigger).toBeVisible();
  expect(await moreTrigger.evaluate((el) => getComputedStyle(el).gap)).toBe('4px');

  await openAt(page, '/matchup?me=Franks&opp=Britons', { width: 1280, height: 900 }, 'light');
  const muChip = page.locator('#matchup .mu-chip.community-tool-entry').first();
  await expect(muChip).toBeVisible();
  expect(await muChip.evaluate((el) => getComputedStyle(el).gap)).toBe('4px');
  const practiceLink = page.locator('#matchup .mu-practice-links > a').first();
  if ((await practiceLink.count()) > 0 && (await practiceLink.isVisible())) {
    expect(await practiceLink.evaluate((el) => getComputedStyle(el).gap)).toBe('8px');
  }

  await openAt(page, '/duel?m=mix', { width: 1280, height: 900 }, 'light');
  await expect(page.locator('.mixed-duel .mix-add button').first()).toBeVisible();
  const mixMetrics = await page.evaluate(() => {
    const addBtn = document.querySelector('.mixed-duel .mix-add button');
    const cp = document.querySelector('.mixed-duel .cp-trigger');
    const swap = document.querySelector('.mixed-duel .mix-swap');
    return {
      addGap: addBtn ? getComputedStyle(addBtn).gap : '',
      addDisplay: addBtn ? getComputedStyle(addBtn).display : '',
      cpGap: cp ? getComputedStyle(cp).gap : '',
      cpJustify: cp ? getComputedStyle(cp).justifyContent : '',
      swapGap: swap ? getComputedStyle(swap).gap : '',
    };
  });
  expect(mixMetrics.addDisplay).toMatch(/^(inline-)?flex$/);
  expect(mixMetrics.addGap).toBe('4px');
  expect(mixMetrics.cpGap).toBe('6px');
  expect(mixMetrics.cpJustify).not.toBe('center');
  expect(mixMetrics.swapGap).not.toBe('4px');

  await openAt(page, '/maps', { width: 1280, height: 900 }, 'light');
  await page.locator('[data-testid="map-sd3"] > summary').click();
  const sd3Icon = page.locator('.sd3-body .note a > .ic').first();
  await expect(sd3Icon).toBeVisible();
  expect(await sd3Icon.evaluate((el) => getComputedStyle(el).marginRight)).toBe('4px');

  for (const [route, selector] of [
    ['/matchup/castle-defense', '.castle-defense-reset'],
    ['/matchup/scouting', '.scouting-reset'],
  ] as const) {
    await openAt(page, route, { width: 1280, height: 900 }, 'light');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator(selector)).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
  }
});

test('原生 select 双主题自定义箭头、各状态及窄屏特例不重叠不溢出', async ({ page }) => {
  const desktop = { width: 1280, height: 900 };
  const readSelect = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => {
        const s = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          appearance: s.appearance,
          backgroundImage: s.backgroundImage,
          backgroundColor: s.backgroundColor,
          paddingRight: s.paddingRight,
          opacity: s.opacity,
          cursor: s.cursor,
          width: Math.round(rect.width),
        };
      });

  for (const theme of ['light', 'dark'] as const) {
    const strokeToken = theme === 'light' ? '%23636366' : '%23a1a1a6';
    for (const [route, selector] of [
      ['/siege?unit=1258&n=4&bldg=82', '#siege-unit'],
      ['/matchup/castle-defense', '.castle-defense-settings select'],
    ] as const) {
      await openAt(page, route, desktop, theme);
      const st = await readSelect(selector);
      expect(st.appearance, `${route} ${theme}`).toBe('none');
      expect(st.backgroundImage, `${route} ${theme}`).toContain('data:image/svg+xml');
      expect(st.backgroundImage, `${route} ${theme}`).toContain(strokeToken);
      expect(st.paddingRight, `${route} ${theme}`).toBe('36px');
    }

    await openAt(page, '/units', desktop, theme);
    await page.locator('#urole').selectOption({ index: 1 });
    await expect(page.locator('#urole')).toHaveClass(/is-on/);
    const onSelect = await readSelect('#urole');
    expect(onSelect.backgroundImage, `units is-on ${theme}`).toContain('data:image/svg+xml');
    expect(onSelect.backgroundImage, `units is-on ${theme}`).toContain(strokeToken);
    expect(onSelect.paddingRight, `units is-on ${theme}`).toBe('36px');

    await openAt(page, '/production?civ=Franks&age=3&rows=38:999:1', desktop, theme);
    const invalidSelect = page.locator('#production-building-0');
    await expect(invalidSelect).toHaveAttribute('aria-invalid', 'true');
    const invStyle = await readSelect('#production-building-0');
    expect(invStyle.backgroundImage, `production invalid ${theme}`).toContain('data:image/svg+xml');
    expect(invStyle.backgroundImage, `production invalid ${theme}`).toContain(strokeToken);
    expect(invStyle.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(invStyle.paddingRight).toBe('36px');

    await openAt(page, '/campaigns?v=9', desktop, theme);
    const disabledSel = page.locator('.campaigns-page select:disabled').first();
    await expect(disabledSel).toBeVisible();
    const disStyle = await readSelect('.campaigns-page select:disabled');
    expect(disStyle.opacity, `disabled ${theme}`).toBe('0.55');
    expect(disStyle.cursor, `disabled ${theme}`).toBe('not-allowed');
    expect(disStyle.backgroundImage, `disabled ${theme}`).toContain('data:image/svg+xml');
    expect(disStyle.backgroundImage, `disabled ${theme}`).toContain(strokeToken);
  }

  await openAt(page, '/builds?bo=scouts-18', desktop, 'light');
  const tlSelect = await readSelect('.tl-ctl select');
  expect(tlSelect.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(tlSelect.backgroundImage).toContain('data:image/svg+xml');
  expect(tlSelect.paddingRight).toBe('28px');

  await openAt(page, '/bonuses', { width: 360, height: 800 }, 'light');
  const bonJump = await readSelect('#bonuses .bon-jump');
  expect(bonJump.width).toBe(144);
  expect(bonJump.backgroundImage).toContain('data:image/svg+xml');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await openAt(page, '/units', { width: 360, height: 800 }, 'light');
  const mobileRole = await readSelect('#units #urole');
  expect(mobileRole.paddingRight).toBe('32px');
  expect(mobileRole.backgroundImage).toContain('data:image/svg+xml');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
