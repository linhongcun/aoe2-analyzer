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

async function fontSize(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
}

test('名称、版本和骑士一起筛选，速览使用真实加成', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs');
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.locator('#filter-panel')).toBeHidden();
  expect(await fontSize(page, '.civ-uu')).toBe(14);
  expect(await fontSize(page, '.civ-en')).toBeGreaterThanOrEqual(12);

  await page.getByRole('button', { name: '按条件筛选', exact: true }).click();
  expect(await fontSize(page, '.civ-field-label')).toBeGreaterThanOrEqual(12);
  expect(await fontSize(page, '.civ-help')).toBeGreaterThanOrEqual(12);
  await page.locator('#dlc').selectOption({ label: '西方霸主' });
  await page.locator('#option-search').fill('骑士');
  await expect(page.locator('#option-search')).toHaveValue('骑士');
  await expect(page.locator('#option-search')).toBeFocused();
  await page.getByRole('checkbox', { name: '添加单位 骑士', exact: true }).check();
  await expect
    .poll(() => page.locator('#grid .card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-civ')).sort()))
    .toEqual(['Burgundians', 'Sicilians']);
  await page.getByRole('button', { name: '移除 DLC 西方霸主', exact: true }).click();
  await expect(page.locator('#option-search')).toHaveValue('骑士');
  await expect(page.locator('#dlc')).toHaveValue('');

  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#option-search')).toHaveValue('');
  await expect(page.locator('#cnt')).toHaveCount(0);
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.locator('.cat-banner-metric strong')).toHaveText(String(civs.length));
  await expect(page.getByTestId('requirement-chip')).toHaveCount(0);

  const franks = civs.find((civ) => civ.en === 'Franks');
  await page.locator('#grid .card[data-civ="Franks"] .civ-preview-btn').click();
  const preview = page.getByRole('complementary', { name: '文明速览' });
  await expect(preview).toContainText(franks?.bon[0] ?? '');
  await expect(preview).not.toContainText('边位');
  await expect(preview).not.toContainText('口袋');
  await preview.getByRole('link', { name: '打开完整文明资料' }).click();
  await expect(page.locator('#detail h1')).toContainText('法兰克');
});

test('360 宽条件栏盖住结果时仍可收起，文字不低于交接字号', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/civs');
  await expect(page.locator('#grid .card').first()).toBeVisible();
  await expect(page.locator('#grid .civ-type').first()).toBeVisible();
  await expect(page.locator('#grid .civ-unique').first()).toBeVisible();
  expect(await fontSize(page, '.civ-en')).toBeGreaterThanOrEqual(12);
  await page.getByRole('button', { name: '按条件筛选', exact: true }).click();
  await expect(page.locator('#filter-panel')).toBeVisible();
  expect(await fontSize(page, '.civ-help')).toBeGreaterThanOrEqual(12);
  await page.keyboard.press('Escape');
  await expect(page.locator('#filter-panel')).toBeHidden();
  await expect(page.locator('#grid .card').first()).toBeVisible();
});

test('#1118 手机连续身份行满足八行密度，搜索及长名称完整', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/civs');
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  const rows = page.locator('#grid .card');
  await expect(rows).toHaveCount(civs.length);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#civ-preview')).toBeHidden();
  await expect(page.locator('#q')).toHaveValue('');
  const metrics = await rows.evaluateAll((cards) => {
    const boxes = cards.map((card) => card.getBoundingClientRect());
    return {
      names: cards.map((card) => card.getAttribute('data-civ')),
      heights: boxes.map((box) => box.height),
      firstEightHeight: boxes[7]!.bottom - boxes[0]!.top,
      completeIn600: boxes.filter((box) => box.bottom <= boxes[0]!.top + 600).length,
      gap: getComputedStyle(cards[0]!.parentElement!).gap,
    };
  });
  expect(metrics.names).toEqual(civs.map((civ) => civ.en));
  expect(metrics.heights.every((height) => height >= 44 && height <= 72)).toBe(true);
  expect(metrics.firstEightHeight).toBeLessThanOrEqual(600);
  expect(metrics.completeIn600).toBeGreaterThanOrEqual(8);
  expect(metrics.gap).toBe('0px');
  await testInfo.attach('mobile-density', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });

  const search = page.getByRole('searchbox', { name: '搜索文明', exact: true });
  for (const query of ['亚美尼亚', 'Armenians', 'yameiniya', 'ymny']) {
    await search.fill(query);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute('data-civ', 'Armenians');
    await expect(rows.first().locator('.civ-card-link')).toHaveAccessibleName('亚美尼亚 Armenians');
  }
  for (const name of ['Ethiopians', 'Burgundians', 'Hindustanis', 'Lithuanians']) {
    const civ = civs.find((item) => item.en === name)!;
    await search.fill(name);
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator('.civ-card-link')).toHaveAccessibleName(`${civ.zh} ${civ.en}`);
    expect(await rows.first().evaluate((row) => [...row.querySelectorAll('.civ-zh, .civ-en')].every((text) => text.scrollWidth <= text.clientWidth))).toBe(
      true,
    );
  }
  await search.fill('不存在的文明');
  await expect(rows).toHaveCount(0);
  const empty = page.getByTestId('civ-empty');
  await expect(empty.getByText('没有符合当前条件的文明', { exact: true })).toBeVisible();
  await empty.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(empty).toBeHidden();
  await expect(rows).toHaveCount(civs.length);
  await expect(rows.first().locator('.civ-card-link')).toHaveAttribute('href', '#/civ/Armenians');
  await rows.first().locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview .civ-en')).toHaveText('Armenians');
});

test('#1118 键盘速览、关闭与筛选均回焦且不跳动，触发行消失回搜索', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/civs');
  const row = page.locator('#grid .card[data-civ="Hindustanis"]');
  const previewBtn = row.locator('.civ-preview-btn');
  await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await previewBtn.focus();
  const before = await page.evaluate(() => scrollY);
  const close = page.locator('#civ-preview').getByRole('button', { name: '关闭', exact: true });
  for (const key of ['Enter', 'Space']) {
    await previewBtn.press(key);
    await expect(close).toBeFocused();
    const closeBox = await close.boundingBox();
    expect(closeBox?.width).toBeGreaterThanOrEqual(44);
    expect(closeBox?.height).toBeGreaterThanOrEqual(44);
    await expect(previewBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(row).toHaveClass(/\bis-previewing\b/);
    await expect(page.locator('#civ-preview .civ-type')).toBeVisible();
    await expect(page.locator('#civ-preview .civ-uu')).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBeCloseTo(before, 0);
    if (key === 'Enter') await page.keyboard.press('Escape');
    else await close.press('Enter');
    await expect(previewBtn).toBeFocused();
    await expect(previewBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(row).not.toHaveClass(/\bis-previewing\b/);
    expect(await page.evaluate(() => scrollY)).toBeCloseTo(before, 0);
  }

  for (const method of ['Escape', 'close']) {
    await previewBtn.press('Enter');
    await page.evaluate(() => (location.hash = '#/civs?q=Armenians'));
    await expect(page.locator('#grid .card')).toHaveCount(1);
    if (method === 'Escape') await page.keyboard.press('Escape');
    else await close.press('Enter');
    await expect(page.locator('#q')).toBeFocused();
    await page.evaluate(() => (location.hash = '#/civs'));
    await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  }
  const toggle = page.getByRole('button', { name: '按条件筛选', exact: true });
  await toggle.click();
  const collapse = page.locator('#filter-panel').getByRole('button', { name: '收起', exact: true });
  await expect(collapse).toBeFocused();
  for (const control of [toggle, collapse]) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  await collapse.press('Enter');
  await expect(toggle).toBeFocused();
  await toggle.press('Space');
  await expect(collapse).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
});

test('#1118 600px 边界、桌面卡片、速览切换和完整资料返回', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await page.goto('./#/civs?q=Armenians');
  const row = page.locator('#grid .card').first();
  await expect(row.locator('.civ-type')).toBeVisible();
  await expect(row.locator('.civ-unique')).toBeVisible();
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  await expect(row.locator('.civ-type')).toHaveCount(0);
  await expect(row.locator('.civ-unique')).toBeVisible();
  await page.getByRole('button', { name: '网格', exact: true }).click();
  await expect(row.locator('.civ-type')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  expect(await fontSize(page, '#grid .civ-zh')).toBe(20);
  expect(await fontSize(page, '#grid .civ-uu')).toBe(14);
  for (const name of ['Armenians', 'Aztecs']) {
    await page.locator(`#grid .card[data-civ="${name}"] .civ-preview-btn`).click();
    await expect(page.locator('#civ-preview').getByRole('button', { name: '关闭', exact: true })).toBeFocused();
    await expect(page.locator('#civ-preview .civ-en')).toHaveText(name);
  }
  await page.keyboard.press('Escape');
  await page.locator('#q').fill('Armenians');
  await row.locator('.civ-preview-btn').click();
  await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Armenians\?civList=q%3DArmenians$/);
  await page.goBack();
  await expect(page.locator('#q')).toHaveValue('Armenians');
  await expect(page.locator('#grid .card')).toHaveCount(1);
});

test('文明详情返回原筛选结果，刷新、复制到新标签及浏览器后退均保留候选集', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const filterHash = '#/civs?ty=inf&req=u%3A24';
  const detailParams = new URLSearchParams({ civList: 'ty=inf&req=u%3A24' });
  const detailHash = '#/civ/Aztecs?' + detailParams;
  const names = (tab: Page) => tab.locator('#grid .card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-civ')));
  const aztecs = page.locator('#grid .card[data-civ="Aztecs"]');
  await page.goto('./' + filterHash);
  await expect(aztecs).toBeVisible();
  const before = await names(page);
  expect(before.length).toBeLessThan(civs.length);
  const captureFooter = (tab: Page) =>
    tab.locator('footer [data-t="footer-app-version"], footer [data-t="footer-version"], footer [data-t="footer-build"]').allTextContents();
  const footer = await captureFooter(page);
  expect(footer.join(' ')).toMatch(/v\d+\.\d+\.\d+.*DE.*构建 [0-9a-f]{7}/);

  const openDetail = async () => {
    await aztecs.locator('.civ-preview-btn').click();
    await page.getByRole('link', { name: '打开完整文明资料', exact: true }).click();
    expect(new URL(page.url()).hash).toBe(detailHash);
  };
  const checkReturn = async (tab: Page) => {
    const back = tab.getByTestId('civ-identity').getByRole('link', { name: '返回筛选结果' });
    const target = new URL((await back.getAttribute('href'))!, tab.url());
    expect(target.origin).toBe(new URL(tab.url()).origin);
    expect(target.hash).toBe(filterHash);
    await back.click();
    expect(new URL(tab.url()).hash).toBe(filterHash);
    await expect.poll(() => names(tab)).toEqual(before);
    const active = tab.getByLabel('当前生效条件');
    await expect(active).toContainText('类型：步兵');
    await expect(active.getByRole('link', { name: '弩手' })).toBeVisible();
    expect(await captureFooter(tab)).toEqual(footer);
  };

  await openDetail();
  await checkReturn(page);
  await openDetail();
  await page.goBack();
  expect(new URL(page.url()).hash).toBe(filterHash);
  await expect.poll(() => names(page)).toEqual(before);

  await openDetail();
  await page.reload();
  expect(new URL(page.url()).hash).toBe(detailHash);
  const copy = page.getByTestId('civ-identity').getByRole('button', { name: '复制链接' });
  await copy.click();
  await expect(copy.getByRole('status')).toHaveText('链接已复制');
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.pathname).toMatch(/\/civ\/Aztecs\/$/);
  expect(copied.search).toBe('?' + detailParams);

  const fresh = await context.newPage();
  await fresh.goto(copied.href);
  await checkReturn(fresh);
  await checkReturn(page);
  await fresh.goto('./#/civ/Aztecs');
  await expect(fresh.getByTestId('civ-identity').getByRole('link', { name: '文明列表' })).toHaveAttribute('href', '#/civs');
  await expect(fresh.getByText('原筛选条件无法恢复，将打开全部文明。')).toHaveCount(0);
  await fresh.close();
});

test('默认和无效来源可回全部文明，窄屏键盘返回保持可用', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const note = '原筛选条件无法恢复，将打开全部文明。';
  const identity = page.getByTestId('civ-identity');
  const listLink = identity.getByRole('link', { name: '文明列表' });
  await page.goto('./#/civs');
  await page.locator('#grid .card[data-civ="Aztecs"] .civ-preview-btn').click();
  await page.getByRole('link', { name: '打开完整文明资料' }).click();
  expect(new URL(page.url()).hash).toBe('#/civ/Aztecs');
  await expect(identity.getByText(note)).toHaveCount(0);
  await listLink.click();
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);

  for (const civList of ['req=u:999999999', 'https://example.com/#/civs?ty=inf', '/units?q=弩手']) {
    await page.goto('./#/civ/Aztecs?' + new URLSearchParams({ civList }));
    await expect(identity.getByRole('heading', { name: /阿兹特克/ })).toBeVisible();
    await expect(identity.getByText(note)).toBeVisible();
    await expect(listLink).toHaveAttribute('href', '#/civs');
    await expect(listLink).toHaveAccessibleDescription(note);
  }
  await identity.locator('#civ-head-switch').focus();
  await page.keyboard.press('Tab');
  await expect(listLink).toBeFocused();
  expect((await listLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await listLink.evaluate((link) => getComputedStyle(link).outlineStyle)).not.toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Enter');
  expect(new URL(page.url()).hash).toBe('#/civs');
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
});

test('#1118 已滚动速览切换文明后关闭焦点可见，且外层列表不跳动', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  const preview = page.locator('#civ-preview');
  const close = preview.getByRole('button', { name: '关闭', exact: true });
  const row = page.locator('#grid .card[data-civ="Aztecs"]');
  for (const method of ['Escape', 'close']) {
    await page.goto('./#/civs');
    await page.locator('#grid .card[data-civ="Armenians"] .civ-preview-btn').click();
    await expect(close).toBeFocused();
    await preview.evaluate((panel) => (panel.scrollTop = panel.scrollHeight));
    expect(await preview.evaluate((panel) => panel.scrollHeight > panel.clientHeight && panel.scrollTop > 0)).toBe(true);
    expect(await close.evaluate((button) => button.getBoundingClientRect().bottom < button.closest('.civ-panel')!.getBoundingClientRect().top)).toBe(true);
    await row.scrollIntoViewIfNeeded();
    await row.locator('.civ-preview-btn').evaluate((element) => element.focus({ preventScroll: true }));
    const before = await row.evaluate((element) => ({ scroll: scrollY, top: element.getBoundingClientRect().top }));
    await row.press('Enter');
    await expect(preview.locator('.civ-en')).toHaveText('Aztecs');
    await expect(close).toBeFocused();
    const position = await close.evaluate((button) => {
      const panel = button.closest('.civ-panel')!;
      const box = button.getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, panelTop: bounds.top, panelBottom: bounds.bottom, scroll: panel.scrollTop };
    });
    expect(position.scroll).toBe(0);
    expect(position.top).toBeGreaterThanOrEqual(Math.max(position.panelTop, 0));
    expect(position.bottom).toBeLessThanOrEqual(Math.min(position.panelBottom, 420));
    expect(await row.evaluate((element) => ({ scroll: scrollY, top: element.getBoundingClientRect().top }))).toEqual(before);
    if (method === 'Escape') await page.keyboard.press('Escape');
    else await close.press('Enter');
    await expect(row.locator('.civ-preview-btn')).toBeFocused();
    expect(await row.evaluate((element) => ({ scroll: scrollY, top: element.getBoundingClientRect().top }))).toEqual(before);
  }
});

test('#1118 明暗主题均显示当前及键盘焦点，放大名称不裁切', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/civs');
  const row = page.locator('#grid .card').first();
  const previewBtn = row.locator('.civ-preview-btn');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await previewBtn.focus();
    await previewBtn.press('Enter');
    const selected = await row.evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, shadow: getComputedStyle(element).boxShadow }));
    expect(selected.shadow).toContain('inset');
    await page.keyboard.press('Escape');
    await expect(previewBtn).toBeFocused();
    expect(await previewBtn.evaluate((element) => getComputedStyle(element).outlineWidth)).toBe('2px');
    await previewBtn.press('Enter');
    expect(await row.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(selected.background);
    await page.keyboard.press('Escape');
  }
  await page.addStyleTag({ content: '#list #grid .civ-zh { font-size: 36px; } #list #grid .civ-en { font-size: 26px; }' });
  const layout = await page.locator('#grid .card').evaluateAll((cards) =>
    cards.map((card) => ({
      height: card.getBoundingClientRect().height,
      fits: card.scrollHeight <= card.clientHeight && [...card.querySelectorAll('.civ-zh, .civ-en')].every((text) => text.scrollWidth <= text.clientWidth),
    })),
  );
  expect(layout.every((item) => item.height > 72 && item.fits)).toBe(true);
});

test('#1118 条件无效与真实空结果分别反馈，移除名称不清其他条件', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/civs?q=Huns&ty=cav&dlc=1&req=u:569,t:435,u:0');
  await expect(page.locator('#cnt')).toHaveText('条件无效');
  await expect(page.getByTestId('requirements-blocked')).toBeVisible();
  await expect(page.locator('#grid .card')).toHaveCount(0);
  const targets = await page.locator('.civ-chip button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect();
      return { label: button.getAttribute('aria-label'), width: box.width, height: box.height };
    }),
  );
  expect(
    targets.every((target) => target.width >= 44 && target.height >= 44),
    JSON.stringify(targets),
  ).toBe(true);
  await page.getByRole('button', { name: '移除无效条件 u:0', exact: true }).click();
  await expect(page.locator('#cnt')).toHaveText(`1 / ${civs.length}`);
  await expect(page.locator('#grid .card').first()).toHaveAttribute('data-civ', 'Huns');
  await page.getByRole('button', { name: '移除名称 Huns', exact: true }).click();
  await expect(page.locator('#q')).toHaveValue('');
  await expect(page.getByTestId('requirement-chip')).toHaveCount(2);
  const params = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  expect(params.get('ty')).toBe('cav');
  expect(params.get('dlc')).toBe('1');
  expect(params.get('req')?.split(',').sort()).toEqual(['t:435', 'u:569']);
  await expect(page.locator('#grid .card')).not.toHaveCount(civs.length);
  await expect(page.locator('#grid .card').first().locator('.civ-unique')).toBeVisible();
  await page.locator('#q').fill('亚美尼亚');
  await expect(page.locator('#cnt')).toHaveText(`0 / ${civs.length}`);
  await expect(page.getByTestId('requirements-blocked')).toHaveCount(0);
  const empty = page.getByTestId('civ-empty');
  await expect(empty.getByText('没有符合当前条件的文明', { exact: true })).toBeVisible();
  await page.locator('.civ-toolbar-actions').getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#cnt')).toHaveCount(0);
  await expect(page.locator('#q')).toHaveValue('');
  await expect(page.getByTestId('requirement-chip')).toHaveCount(0);
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page).toHaveURL(/#\/civs$/);
});

test('Issue 1750 历史 view 书签 replace 清理，保留筛选且从首页单步后退无死循环', async ({ page }) => {
  await page.goto('./#/');
  await expect(page.locator('#home')).toBeVisible();
  await page.evaluate(() => {
    location.hash = '/civs?view=globe';
  });
  await expect(page).toHaveURL(/#\/civs$/);
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('#home')).toBeVisible();

  await page.evaluate(() => {
    location.hash = '/civs?view=globe&q=Britons&foo=bar';
  });
  await expect(page).toHaveURL(/#\/civs\?foo=bar&q=Britons$|#\/civs\?q=Britons&foo=bar$/);
  expect(new URL(page.url()).hash).not.toContain('view=');
  await expect(page.locator('#q')).toHaveValue('Britons');
  await expect(page.locator('#grid .card')).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('#home')).toBeVisible();
});

test('Issue 1750 非 globe 与重复 view 一样只剥离，不进入恢复分支', async ({ page }) => {
  await page.goto('./#/civs?view=list&ty=inf');
  await expect(page).toHaveURL(/#\/civs\?ty=inf$/);
  await expect(page.locator('#cnt')).not.toHaveText('条件无效');
  await page.evaluate(() => {
    location.hash = '/civs?view=globe&view=list&q=Britons';
  });
  await expect(page).toHaveURL(/#\/civs\?q=Britons$/);
  await expect(page.locator('#q')).toHaveValue('Britons');
});

test('Issue 1750 桌面工具区右对齐 0px，窄屏两行布局且零横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civs?q=Britons');
  await expect(page.locator('#grid .card')).toHaveCount(1);
  const desktop = await page.locator('.civ-toolbar-actions').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const parent = el.parentElement!.getBoundingClientRect();
    return { gap: parent.right - rect.right, width: rect.width, height: rect.height };
  });
  expect(Math.abs(desktop.gap)).toBeLessThanOrEqual(1);
  expect(desktop.height).toBeGreaterThanOrEqual(44);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await page.evaluate(() => {
    const scope = document.querySelector('.civ-scope')!.getBoundingClientRect();
    const actions = document.querySelector('.civ-toolbar-actions')!.getBoundingClientRect();
    return {
      scopeTop: scope.top,
      actionsBottom: actions.bottom,
      hit: [...document.querySelectorAll('.civ-toolbar-actions button, .civ-toolbar-actions a')].map((el) => {
        const rect = el.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
    };
  });
  expect(mobile.scopeTop).toBeGreaterThanOrEqual(mobile.actionsBottom - 1);
  expect(mobile.hit.every((item) => item.width >= 44 && item.height >= 44)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('issue 1791 全部 56 文明独特单位 448 实例零断行零溢出且文本不变', async ({ page }) => {
  const expected = Object.fromEntries(civs.map((civ) => [civ.en, (civ.uu.split('（')[0] ?? civ.uu).trim()]));
  let instances = 0;
  const failures: string[] = [];
  for (const width of [1440, 1280, 390, 360]) {
    for (const theme of ['light', 'dark']) {
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.setViewportSize({ width, height: width > 500 ? 900 : 844 });
      await page.goto('./#/civs', { waitUntil: 'networkidle' });
      await expect(page.locator('#grid .card')).toHaveCount(civs.length);
      await page.evaluate(() => document.fonts.ready);
      const result = await page.locator('#grid .card').evaluateAll((cards, expectedText) => {
        const problems: string[] = [];
        let count = 0;
        for (const card of cards) {
          const en = card.getAttribute('data-civ') ?? '?';
          const uu = card.querySelector<HTMLElement>('[data-testid="civ-unique"]');
          if (!uu) {
            problems.push(`${en}:missing-uu`);
            continue;
          }
          count += 1;
          if ((uu.textContent ?? '') !== expectedText[en]) problems.push(`${en}:text`);
          if (uu.scrollWidth > uu.clientWidth + 1) problems.push(`${en}:uu-overflow:${uu.scrollWidth - uu.clientWidth}`);
          for (const entry of Array.from(uu.querySelectorAll<HTMLElement>('.civ-uu-entry'))) {
            const er = entry.getBoundingClientRect();
            const ur = uu.getBoundingClientRect();
            if (er.width > ur.width + 1 || er.right > ur.right + 1) problems.push(`${en}:entry-overflow`);
            for (const part of Array.from(entry.querySelectorAll<HTMLElement>('.civ-uu-name,.civ-uu-type'))) {
              const rows = new Set(Array.from(part.getClientRects(), (rect) => Math.round(rect.top)));
              if (rows.size !== 1) problems.push(`${en}:part-split:${part.textContent ?? ''}`);
            }
            const type = entry.querySelector<HTMLElement>('.civ-uu-type');
            if (type && /^[、，]/u.test(type.textContent ?? '')) problems.push(`${en}:line-start-punctuation`);
          }
        }
        return { count, problems };
      }, expected);
      instances += result.count;
      failures.push(...result.problems.map((problem) => `${width}/${theme}/${problem}`));
    }
  }
  expect(instances).toBe(448);
  expect(failures).toEqual([]);
});

test('issue 1791 600px 紧凑态多单位文明右对齐无溢出', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await page.goto('./#/civs', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await page.evaluate(() => document.fonts.ready);
  for (const en of ['Wei', 'Wu', 'Shu', 'Bohemians']) {
    const card = page.locator(`#grid .card[data-civ="${en}"]`);
    await expect(card).toBeVisible();
    const uu = card.locator('.civ-uu');
    expect(await uu.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), en).toBe(true);
    expect(await uu.evaluate((el) => getComputedStyle(el).textAlign), en).toBe('right');
  }
});
