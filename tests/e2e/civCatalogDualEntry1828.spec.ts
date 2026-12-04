import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import civs from '../../data/game/civs.json' with { type: 'json' };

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

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function openList(page: Page, width: number, height = 800, hash = './#/civs', cold = true) {
  await page.setViewportSize({ width, height });
  const targetHash = hash.slice(hash.indexOf('#'));
  const currentHash = await page.evaluate(() => window.location.hash).catch(() => '');
  if (cold && currentHash === targetHash) await page.reload({ waitUntil: 'networkidle' });
  else await page.goto(hash, { waitUntil: 'networkidle' });
  await expect(page.locator('#grid .card').first()).toBeVisible();
  await settle(page);
}

async function expectGeometry(page: Page) {
  const metrics = await page.locator('#grid .card').evaluateAll((cards) =>
    cards.map((card) => {
      const link = card.querySelector('.civ-card-link')!.getBoundingClientRect();
      const button = card.querySelector('.civ-preview-btn')!.getBoundingClientRect();
      return {
        en: card.getAttribute('data-civ'),
        linkW: link.width,
        linkH: link.height,
        btnW: button.width,
        btnH: button.height,
        overlap: link.right > button.left + 0.5 && link.left < button.right - 0.5,
        overflow: card.scrollWidth > card.clientWidth + 1,
      };
    }),
  );
  expect(metrics.every((item) => item.linkW >= 44 && item.linkH >= 44 && item.btnW >= 44 && item.btnH >= 44)).toBe(true);
  expect(metrics.every((item) => !item.overlap && !item.overflow)).toBe(true);
}

test('issue 1828 双视图双入口零嵌套，文明名直达详情且速览不跳转', async ({ page }) => {
  for (const width of [1280, 390]) {
    for (const view of ['grid', 'compact'] as const) {
      await openList(page, width, width === 390 ? 844 : 800);
      await page.getByRole('button', { name: view === 'compact' ? '紧凑' : '网格', exact: true }).click();
      await expect(page.locator('#grid')).toHaveAttribute('data-view', view);
      expect(await page.evaluate(() => document.querySelectorAll('#grid a button, #grid button a, #grid .civ-go').length)).toBe(0);
      expect(
        await page
          .locator('#grid .card')
          .first()
          .evaluate((card) => getComputedStyle(card).cursor),
      ).toBe('default');
      await expectGeometry(page);

      const card = page.locator('#grid .card[data-civ="Aztecs"]');
      const link = card.locator('.civ-card-link');
      const previewButton = card.locator('.civ-preview-btn');
      await expect(link).toHaveAccessibleName('阿兹特克 Aztecs');
      await expect(previewButton).toHaveAccessibleName('速览 阿兹特克 Aztecs');
      await expect(link).toHaveAttribute('href', '#/civ/Aztecs');
      await previewButton.click();
      await expect(page).toHaveURL(/#\/civs/);
      await expect(page.locator('#civ-preview')).toBeVisible();
      await expect(page.locator('#civ-preview .civ-en')).toHaveText('Aztecs');
      await expect(previewButton).toHaveAttribute('aria-pressed', 'true');
      await expect(card).toHaveClass(/\bis-previewing\b/);
      await page.keyboard.press('Escape');
      await expect(page.locator('#civ-preview')).toBeHidden();
      await link.click();
      await expect(page).toHaveURL(/#\/civ\/Aztecs$/);
      await expect(page.locator('#detail h1')).toContainText('阿兹特克');
    }
  }
});

test('issue 1828 键盘顺序、速览回焦、触发展开消失回搜索与提示文案', async ({ page }) => {
  for (const view of ['grid', 'compact'] as const) {
    await openList(page, 390, 844);
    await page.getByRole('button', { name: view === 'compact' ? '紧凑' : '网格', exact: true }).click();
    const first = page.locator('#grid .card').first();
    const second = page.locator('#grid .card').nth(1);
    await first.locator('.civ-card-link').focus();
    await page.keyboard.press('Tab');
    await expect(first.locator('.civ-preview-btn')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(second.locator('.civ-card-link')).toBeFocused();

    const button = first.locator('.civ-preview-btn');
    const close = page.locator('#civ-preview').getByRole('button', { name: '关闭', exact: true });
    for (const key of ['Enter', 'Space']) {
      await button.focus();
      await page.keyboard.press(key);
      await expect(close).toBeFocused();
      if (key === 'Enter') await page.keyboard.press('Escape');
      else await close.press('Enter');
      await expect(button).toBeFocused();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
    }
    await button.press('Enter');
    await page.evaluate(() => (location.hash = '#/civs?q=zzzzzz'));
    await expect(page.getByTestId('civ-empty')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#q')).toBeFocused();
    await expect(page.locator('.civ-hint')).toHaveText('点击文明名称直达完整资料，点击「速览」在当前页查看定位、独特单位与加成。');
  }
});

test('issue 1828 双入口进详情后页内返回与浏览器后退均回焦直达链接且速览关闭', async ({ page }) => {
  test.setTimeout(120_000);
  for (const view of ['grid', 'compact'] as const) {
    for (const entry of ['link', 'preview'] as const) {
      for (const way of ['page', 'browser'] as const) {
        await openList(page, 1280, 800, './#/civs?q=Aztecs&ty=inf', false);
        await page.getByRole('button', { name: view === 'compact' ? '紧凑' : '网格', exact: true }).click();
        await expect(page.locator('#grid .card')).toHaveCount(1);
        const card = page.locator('#grid .card[data-civ="Aztecs"]');
        if (entry === 'link') await card.locator('.civ-card-link').click();
        else {
          await card.locator('.civ-preview-btn').click();
          await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
        }
        await expect(page).toHaveURL(/#\/civ\/Aztecs\?civList=/);
        if (way === 'page') await page.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果', exact: true }).click();
        else await page.goBack();
        await expect(page).toHaveURL(/#\/civs\?/);
        await expect(page.locator('#q')).toHaveValue('Aztecs');
        await expect(page.locator('#grid')).toHaveAttribute('data-view', view);
        await expect(page.locator('#grid .card')).toHaveCount(1);
        await expect(page.locator('#civ-preview')).toBeHidden();
        await expect(card).toHaveClass(/\bis-return-target\b/);
        await expect(card.locator('.civ-card-link')).toBeFocused();
      }
    }
  }
  await openList(page, 1280);
  await page.locator('#grid .card[data-civ="Aztecs"] .civ-card-link').click();
  await expect(page.getByTestId('civ-identity').getByRole('link', { name: '文明列表', exact: true })).toHaveAttribute('href', '#/civs');
});

test('issue 1828 桌面单排工具栏、默认计数去重、侧栏自适应列与五态结果反馈', async ({ page }) => {
  await openList(page, 1280, 900);
  const geometry = await page.evaluate(() => {
    const q = document.querySelector('#q')!.getBoundingClientRect();
    const actions = document.querySelector('.civ-toolbar-actions')!.getBoundingClientRect();
    const toolbar = document.querySelector('.civ-toolbar')!.getBoundingClientRect();
    const primary = document.querySelector('.civ-toolbar-primary')!.getBoundingClientRect();
    return { qY: q.y, qH: q.height, aY: actions.y, aH: actions.height, rightGap: primary.right - actions.right, toolbarH: toolbar.height };
  });
  expect(Math.abs(geometry.qY - geometry.aY)).toBeLessThanOrEqual(2);
  expect(geometry.qH).toBe(44);
  expect(geometry.aH).toBeGreaterThanOrEqual(44);
  expect(Math.abs(geometry.rightGap)).toBeLessThanOrEqual(1);
  expect(geometry.toolbarH).toBeLessThanOrEqual(90);
  await expect(page.locator('#cnt')).toHaveCount(0);
  await expect(page.getByText('全部文明，未设置条件', { exact: true })).toHaveCount(0);
  await expect(page.locator('.cat-banner-metric')).toHaveCount(1);
  await expect(page.locator('.cat-banner-metric strong')).toHaveText(String(civs.length));

  await page.locator('#grid .card[data-civ="Aztecs"] .civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  expect(
    await page
      .locator('#grid .card')
      .first()
      .evaluate((card) => card.getBoundingClientRect().width),
  ).toBeGreaterThan(390);
  await page.setViewportSize({ width: 960, height: 800 });
  await settle(page);
  await expectGeometry(page);
  expect(
    await page
      .locator('#grid .card')
      .first()
      .evaluate((card) => card.getBoundingClientRect().width),
  ).toBeGreaterThan(450);

  await page.goto('./#/civs?req=u:7');
  await expect(page.locator('#cnt')).toHaveText(`${civs.length} / ${civs.length}`);
  await expect(page.locator('.civ-scope')).toHaveText('条件已生效');
  await page.goto('./#/civs?q=zzzzzz&ty=inf');
  await expect(page.locator('#cnt')).toHaveText(`0 / ${civs.length}`);
  await expect(page.getByTestId('civ-empty')).toBeVisible();
  await page.locator('.civ-toolbar-actions').getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#cnt')).toHaveCount(0);
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await page.goto('./#/civs?req=u:0');
  await expect(page.locator('#cnt')).toHaveText('条件无效');
  await expect(page.locator('.civ-scope')).toHaveText('存在无效条件');
  await expect(page.getByTestId('requirements-blocked')).toHaveAttribute('role', 'alert');
});

test('issue 1828 关键宽度零重叠零溢出、紧凑密度、透明热区与双主题冷加载 Axe', async ({ page }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 1024, 960, 820, 768, 701, 700, 601, 600, 390, 360]) {
    await openList(page, width, width < 700 ? 844 : 800);
    await expectGeometry(page);
    await page.locator('#grid .card[data-civ="Aztecs"] .civ-preview-btn').click();
    await expect(page.locator('#civ-preview')).toBeVisible();
    await settle(page);
    await expectGeometry(page);
    await page.keyboard.press('Escape');
  }

  await openList(page, 360, 800);
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  const compact = await page.locator('#grid .card').evaluateAll((cards) => {
    const boxes = cards.map((card) => card.getBoundingClientRect());
    return {
      heights: boxes.map((box) => box.height),
      firstEight: boxes[7]!.bottom - boxes[0]!.top,
      count600: boxes.filter((box) => box.bottom <= boxes[0]!.top + 600).length,
      gap: getComputedStyle(cards[0]!.parentElement!).gap,
    };
  });
  expect(compact.heights.every((height) => height >= 44 && height <= 72)).toBe(true);
  expect(compact.firstEight).toBeLessThanOrEqual(600);
  expect(compact.count600).toBeGreaterThanOrEqual(8);
  expect(compact.gap).toBe('0px');

  await openList(page, 600, 800);
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  for (const en of ['Wei', 'Wu', 'Shu', 'Bohemians', 'Gurjaras']) {
    const uu = page.locator(`#grid .card[data-civ="${en}"] .civ-uu`);
    expect(await uu.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), en).toBe(true);
    expect(await uu.evaluate((el) => getComputedStyle(el).textAlign), en).toBe('right');
  }

  for (const width of [1280, 960, 390, 360]) {
    for (const theme of ['light', 'dark'] as const) {
      for (const expanded of [false, true]) {
        await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
        await openList(page, width, width < 700 ? 844 : 800);
        if (expanded) await page.locator('#grid .card[data-civ="Aztecs"] .civ-preview-btn').click();
        if (expanded) await page.waitForTimeout(180);
        await settle(page);
        const violations = (await new AxeBuilder({ page }).include('#list').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
        expect(violations, `${width}/${theme}/${expanded}`).toEqual([]);
        const controls = await page.evaluate(() => {
          const items = [...document.querySelectorAll<HTMLElement>('#q, .civ-filter-toggle, .civ-card-link, .civ-preview-btn')].slice(0, 8).map((el) => {
            const rect = el.getBoundingClientRect();
            return { width: rect.width, height: rect.height };
          });
          const toggle = document.querySelector<HTMLElement>('.cat-view-toggle button')!;
          const rect = toggle.getBoundingClientRect();
          const hit = (x: number, y: number) => {
            const target = document.elementFromPoint(x, y);
            return target === toggle || toggle.contains(target);
          };
          return { items, toggleHit: hit(rect.left + rect.width / 2, rect.top - 2) || hit(rect.left + rect.width / 2, rect.bottom + 2) };
        });
        expect(controls.items.every((item) => item.width >= 44 && item.height >= 44)).toBe(true);
        if (width > 720) expect(controls.toggleHit).toBe(true);
      }
    }
  }
});
