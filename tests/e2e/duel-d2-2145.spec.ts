import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const WIDTHS = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function computedBentoDark(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--color-bento-dark)';
    probe.style.display = 'none';
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  });
}

async function expectD2TargetSizes(page: Page, label: string): Promise<void> {
  const small = await page.evaluate(() => {
    const selector = [
      '.duel-hero-modes [role="radio"]',
      '[data-t="duel-config"] button',
      '[data-t="duel-config"] input',
      '.duel-pickers .cp-trigger',
      '.duel-age-presets .agep-trigger',
      '.duel-presets button',
      '.duel-card-foot .duel-tech > summary',
      '.duel-transfer-link',
      '.duel-swap',
      '.mix-swap',
      '.mix-calculate > button',
    ].join(',');
    return [...document.querySelectorAll<HTMLElement>(selector)]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          text: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().replace(/\s+/g, ' ').slice(0, 48),
          width: rect.width,
          height: rect.height,
        };
      })
      .filter((row) => row.width < 43.9 || row.height < 43.9);
  });
  expect(small, label).toEqual([]);
}

test('issue 2145 E2E-1：单兵与混编页头逐字文案、无眉题、四项模式组位置与窄屏四等分', async ({ page, openHash }) => {
  for (const item of [
    {
      route: '/duel',
      title: '单位 PK',
      lead: '选择双方单位、文明与科技，比较投入与战果。',
    },
    {
      route: '/duel?m=mix',
      title: '混编对战',
      lead: '每方最多 3 行野战兵、3 座建筑。编辑后请重新计算。',
    },
  ]) {
    await openHash(item.route, { ready: '#duel .lhead h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#duel .lhead h1')).toHaveText(item.title);
    await expect(page.locator('#duel .duel-hero-lead')).toHaveText(item.lead);
    await expect(page.locator('#duel .ds-kicker')).toHaveCount(0);
    await expect(page.locator('#duel .duel-hero-modes [role="radio"]')).toHaveCount(4);
    if (item.route.includes('m=mix')) {
      await expect(page.locator('#duel .mix-side.side-a')).toBeVisible();
      const mixBorders = await page.evaluate(() =>
        [...document.querySelectorAll('#duel .mix-side.side-a, #duel .mix-side.side-b')].map((el) => {
          const cs = getComputedStyle(el);
          return { topWidth: cs.borderTopWidth, topColor: cs.borderTopColor, rightColor: cs.borderRightColor };
        }),
      );
      expect(mixBorders.map((row) => row.topWidth)).toEqual(['1px', '1px']);
      expect(mixBorders.map((row) => row.topColor)).toEqual(mixBorders.map((row) => row.rightColor));
    }

    const desktop = await page.evaluate(() => {
      const h1 = document.querySelector('#duel .lhead h1')!.getBoundingClientRect();
      const modes = document.querySelector('#duel .duel-hero-modes')!.getBoundingClientRect();
      return { h1Bottom: h1.bottom, modeTop: modes.top };
    });
    expect(desktop.modeTop, `${item.route} 1280 模式组顶边应小于 H1 底边`).toBeLessThan(desktop.h1Bottom);

    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await page.evaluate(() => {
      const lead = document.querySelector('#duel .duel-hero-lead')!.getBoundingClientRect();
      const modes = document.querySelector('#duel .duel-hero-modes')!.getBoundingClientRect();
      const widths = [...document.querySelectorAll('#duel .duel-hero-modes [role="radio"]')].map((el) => el.getBoundingClientRect().width);
      return { leadBottom: lead.bottom, modeTop: modes.top, widths };
    });
    expect(mobile.modeTop, `${item.route} 390 模式组应在导语下方`).toBeGreaterThanOrEqual(mobile.leadBottom);
    expect(Math.max(...mobile.widths) - Math.min(...mobile.widths), `${item.route} 390 四个模式按钮应等宽`).toBeLessThanOrEqual(1);
  }
});

test('issue 2145 E2E-2：对战设置条按模式出现、字段标签与 Tab / 方向键顺序', async ({ page, openHash }) => {
  await openHash('/duel', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-config"]')).toHaveCount(0);
  await page.locator('.duel-hero-modes [data-mode="1"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#duel-a-unit')).toBeFocused();

  await openHash('/duel?m=n', { ready: '[data-t="duel-config"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-config-label')).toHaveText('群战数量');
  await expect(page.locator('[data-t="duel-config"] #duel-na')).toBeVisible();
  await expect(page.locator('[data-t="duel-config"] #duel-nb')).toBeVisible();
  await page.locator('.duel-hero-modes [data-mode="n"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#duel-na')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#duel-nb')).toBeFocused();

  await openHash('/duel?m=r&bud=3000', { ready: '[data-t="duel-config"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-config-label')).toHaveText('等资源口径');
  await expect(page.locator('[data-t="duel-config"] [data-t="rc-toggle"]')).toBeVisible();
  await page.locator('.duel-hero-modes [data-mode="r"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-t="rc-toggle"]').getByRole('radio', { name: '纯总资源', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#duel-bud')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#duel-compare-edit-a')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.duel-swap')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#duel-compare-edit-b')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#duel-a-unit')).toBeFocused();

  await openHash('/duel', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await page.locator('.duel-hero-modes [data-mode="1"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.duel-hero-modes [data-mode="n"]')).toHaveAttribute('aria-checked', 'true');
  await expect
    .poll(() => {
      const q = hashParams(page.url());
      return [q.get('m'), q.get('na'), q.get('nb')].join('|');
    })
    .toBe('n|10|10');
});

test('issue 2145 E2E-3：等资源先选择再派生结果、桌面圆形互换与窄屏胶囊互换', async ({ page, openHash }) => {
  await openHash('/duel?m=r&bud=3000', { ready: '[data-t="pk-cost-a"]', viewport: { width: 1280, height: 900 } });
  const domOrder = await page.evaluate(() => {
    const pickers = document.querySelector('#duel-a .duel-pickers')!;
    const cost = document.querySelector('[data-t="pk-cost-a"]')!;
    const stats = document.querySelector('#duel-a .duel-stats')!;
    return {
      pickersBeforeCost: Boolean(pickers.compareDocumentPosition(cost) & Node.DOCUMENT_POSITION_FOLLOWING),
      costBeforeStats: Boolean(cost.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  expect(domOrder).toEqual({ pickersBeforeCost: true, costBeforeStats: true });

  const swap = page.locator('.duel-swap');
  const desktopBox = await swap.boundingBox();
  expect(desktopBox?.width).toBeGreaterThanOrEqual(63.5);
  expect(desktopBox?.width).toBeLessThanOrEqual(64.5);
  expect(desktopBox?.height).toBeGreaterThanOrEqual(63.5);
  expect(desktopBox?.height).toBeLessThanOrEqual(64.5);
  await expect(swap).toHaveCSS('border-radius', '999px');

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileBox = await swap.boundingBox();
  expect(mobileBox?.height).toBeGreaterThanOrEqual(43.9);
  expect(mobileBox?.height).toBeLessThanOrEqual(44.1);
  await expect(swap).toHaveAttribute('aria-label', '互换 A、B 双方');
  await expect(page.locator('.duel-swap-long')).toBeHidden();
  await expect(page.locator('.duel-swap-short')).toBeHidden();

  const before = hashParams(page.url());
  const beforeA = before.get('a');
  const beforeB = before.get('b');
  await swap.click();
  await expect
    .poll(() => {
      const q = hashParams(page.url());
      return `${q.get('a')}|${q.get('b')}`;
    })
    .toBe(`${beforeB}|${beforeA}`);
});

test('issue 2145 E2E-4：单兵各结果形态与混编结果头主题自适应卡头、说明行首去点、窄屏看结果聚焦', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const cases = [
    { route: '/duel', engine: '2D 逐单位仿真' },
    { route: '/duel?m=n&na=10&nb=12', engine: '2D 逐单位仿真' },
    {
      route: '/duel?a=474.Magyars.4.f.&b=492.Britons.4.f.&m=n&na=30&nb=42&ka=1&kb=1',
      engine: '2D 逐单位仿真',
    },
    {
      route: '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=150&nb=150',
      engine: '快速解析',
    },
  ];
  for (const item of cases) {
    await openHash(item.route, { ready: '[data-t="duel-outcome-head"]', viewport: { width: 1280, height: 900 } });
    const head = page.locator('[data-t="duel-outcome-head"]').first();
    await expect(head.locator('[data-t="duel-engine-pill"]')).toHaveText(item.engine);
    const [actualBg, darkBg, durationText] = await page.evaluate(() => {
      const header = document.querySelector('[data-t="duel-outcome-head"]')!;
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--color-bento-dark)';
      probe.style.display = 'none';
      document.body.append(probe);
      const dark = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return [
        getComputedStyle(header).backgroundColor,
        dark,
        header.querySelector('.duel-outcome-duration')?.textContent?.replace(/\s+/g, '') ?? '',
      ];
    });
    expect(actualBg, `${item.route} 结果卡头不应沿用固定深色总览带`).not.toBe(darkBg);
    expect(durationText.startsWith('·'), `${item.route} 结果说明行首不应为 ·`).toBe(false);
  }

  await openHash('/duel?m=mix', { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  const mixBg = await page.evaluate(() => getComputedStyle(document.querySelector('[data-t="duel-outcome-head"]')!).backgroundColor);
  expect(mixBg).not.toBe(await computedBentoDark(page));

  await openHash('/duel', { ready: '#duel-res', viewport: { width: 390, height: 844 } });
  await page.locator('.duel-sticky-jump').click();
  await page.waitForFunction(
    () => {
      const h2 = document.querySelector('#duel-res h2.duel-win');
      if (!h2) return false;
      const top = h2.getBoundingClientRect().top;
      return document.activeElement === h2 && top >= 60 && top < 140;
    },
    undefined,
    { timeout: 5_000 },
  );
});

test('issue 2145 E2E-5：768 浮底结果条固定，三条样例分享链接逐字保持一致', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/duel', { ready: '#duel-res', viewport: { width: 768, height: 900 } });
  await expect(page.locator('.duel-sticky')).toHaveCSS('position', 'fixed');

  const samples = [
    {
      route: '/duel?a=38.Franks.3&b=329.Berbers.3&m=n&na=20&nb=10',
      query: 'a=38.Franks.3.&b=329.Berbers.3.&m=n&na=20&nb=10',
    },
    { route: '/duel', query: 'a=569.Franks.4.f&b=359.Japanese.4.f&m=1' },
    { route: '/duel?m=w&bud=3000', query: 'm=w&bud=3000&a=569.Franks.4.f&b=359.Japanese.4.f' },
  ];
  for (const item of samples) {
    await openHash(item.route, { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
    await page.getByRole('button', { name: '生成分享图', exact: true }).first().click();
    await expect(page.locator('.share-preview').first()).toBeVisible({ timeout: 15_000 });
    const href = await page.getByRole('link', { name: '打开此分享链接' }).first().getAttribute('href');
    const expected = await page.evaluate((query) => new URL(`./duel/?${query}`, document.baseURI).href, item.query);
    expect(href).toBe(expected);
  }
});

test('issue 2145 E2E-6：十个断点 × 浅深主题零横溢、数字不折行、44×44 目标与 Axe 零违规', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of WIDTHS) {
    await openHash('/duel', { ready: '#duel-res', viewport: { width, height: 900 }, theme: 'light', waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') await applyTheme(page, 'dark');
      const label = `${width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 零横溢`);
      await expectNoWrappedNums(page, '#duel', `${label} 数字不折行`);
      await expectD2TargetSizes(page, `${label} 44×44 目标`);
      await expectAxeClean(page, { include: '#duel', tags: AXE_TAGS, label: `${label} Axe` });
    }
  }
});
