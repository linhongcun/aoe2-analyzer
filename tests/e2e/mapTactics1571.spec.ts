// Issue 1571：竞技场双层战术库 E2E 验收（冷加载零污染、隐式切图不回顶、13 态、Portal 越界关闭、三宽双主题、Axe 与 .num.nw）
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function assertLayoutHealth(page: Page, selector: string, checkAxe = false) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const metrics = await page.locator(selector).evaluate((root) => {
    const wrappedNums: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.num.nw')) {
      const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length > 1) {
        const tops = rects.map((r) => r.top);
        if (Math.max(...tops) - Math.min(...tops) > 6) wrappedNums.push(el.textContent?.trim() ?? '');
      }
    }
    const undersized: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('button, a')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height < 43.5) undersized.push(`${el.tagName}:${el.textContent?.trim().slice(0, 20)}=${rect.height.toFixed(1)}`);
    }
    let minFont = 999;
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el.getClientRects().length === 0) continue;
      const fs = Number.parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(fs) && fs > 0 && fs < minFont) minFont = fs;
    }
    return { wrappedNums, undersized, minFont };
  });

  expect(metrics.wrappedNums, 'num.nw wrapped').toEqual([]);
  expect(metrics.undersized, 'undersized controls').toEqual([]);
  expect(metrics.minFont).toBeGreaterThanOrEqual(11.9);

  if (checkAxe) {
    const violations = (await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
    expect(violations).toEqual([]);
  }
}

test('Issue 1571 非竞技场地图冷加载零战术库请求且保持原样', async ({ page }) => {
  const errors = watchErrors(page);
  const tacticsRequests: string[] = [];
  page.on('request', (req) => {
    if (/map-tactics|MapTactics/i.test(req.url())) tacticsRequests.push(req.url());
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.locator('#map-details').getByRole('heading', { level: 4, name: '推荐文明', exact: true })).toBeVisible();
  await expect(page.getByTestId('map-tactics')).toHaveCount(0);

  await page.getByRole('button', { name: '黑森林 Black Forest', exact: true }).click();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'black-forest');
  await expect(page.getByTestId('map-tactics')).toHaveCount(0);

  await page.goto('./#/maps?map=islands');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'islands');
  await expect(page.getByTestId('map-tactics')).toHaveCount(0);

  expect(tacticsRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('Issue 1571 隐式 arena 挂载零写参且首次筛选不弹回顶部', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps');
  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  expect(page.url()).not.toMatch(/[?&]map=/);

  const pane = page.locator('.map-detail-pane');
  await pane.evaluate((el) => {
    el.scrollTop = 460;
  });
  const beforeScroll = await pane.evaluate((el) => el.scrollTop);
  expect(beforeScroll).toBeGreaterThan(200);

  await page.getByRole('group', { name: '战术层级' }).getByRole('button', { name: '奇招技巧', exact: true }).click();
  await expect(page).toHaveURL(/map=arena/);
  await expect(page).toHaveURL(/tier=trick/);
  const afterScroll = await pane.evaluate((el) => el.scrollTop);
  expect(afterScroll).toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

test('Issue 1571 竞技场完整核心交互：展开、双层跳链、文明反查、Portal 越界关闭、勘误、空态与非法参数', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps?map=arena');

  const tactics = page.getByTestId('map-tactics');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  await expect(page.locator('#map-details').getByRole('heading', { level: 4, name: '入门示例文明', exact: true })).toBeVisible();
  await expect(page.locator('.map-tactics-intro-guide')).toContainText('竞技场战术库');
  await expect(page.locator('.map-guide article')).toHaveCount(1);
  await expect(page.locator('#map-details summary')).toHaveCount(1);

  const orderOk = await page.locator('#map-details').evaluate((root) => {
    const t = root.querySelector('[data-testid="map-tactics"]');
    const p = root.querySelector('[data-testid="map-positions"]');
    return Boolean(t && p && (t.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  });
  expect(orderOk).toBe(true);

  await expect(page.getByTestId('map-tactics-count')).toContainText('共 7 条：6 条主流框架 · 1 条奇招技巧');
  await expect(page.getByTestId('map-tactics-role-hint')).toBeVisible();
  await expect(page.getByRole('group', { name: '攻防视角' }).getByRole('button', { name: '我方可用' })).toBeDisabled();

  // 展开石墙围圣物并核对口径
  const trickCard = tactics.locator('[data-tactic-id="arena-relic-wall"]');
  await trickCard.getByRole('button', { name: /展开详情/ }).click();
  await expect(trickCard.getByTestId('map-tactic-callout')).toHaveClass(/\bis-info\b/);
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('石墙时代血量与站内攻城工具口径');
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('1080 HP');
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('1800 HP');
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('攻城拆建筑');
  await expect(trickCard.getByRole('link', { name: '前往攻城拆建筑（1 台攻城锤拆城堡石墙）' })).toHaveAttribute('href', '#/siege?unit=1258&n=1&bldg=117');
  await expect(trickCard.getByTestId('map-tactic-unavail')).toContainText('哥特、库曼');
  await expect(trickCard).toContainText('24.1–34.5 木');
  await expect(trickCard).toContainText('4.25 石/格');
  await expect(trickCard).toContainText('85 石');
  await expect(trickCard).toContainText('16s');
  await expect(trickCard.locator('a[href="https://www.youtube.com/watch?v=unHGD4FAXjU"]')).toContainText('2026-11-15');

  // 双向跳链（含冲突筛选自动放宽）
  await page.getByRole('group', { name: '战术层级' }).getByRole('button', { name: '奇招技巧', exact: true }).click();
  await expect(page.getByTestId('map-tactics-group-framework')).toHaveCount(0);
  await trickCard.getByRole('button', { name: /直城轻骑\/鹰勇 \+ 僧侣控圣物/ }).click();
  await expect(page.getByTestId('map-tactics-jump-notice')).toContainText('战术层级');
  const fwRelic = tactics.locator('[data-tactic-id="arena-fc-relic-control"]');
  await expect(fwRelic.getByRole('button', { name: /收起/ })).toBeFocused();
  await expect(fwRelic).toContainText('无马厩与轻型骑兵');

  // 反向从框架跳回奇招
  await fwRelic.getByRole('button', { name: /被此奇招针对/ }).click();
  await expect(trickCard.getByRole('button', { name: /收起/ })).toBeFocused();

  // 展开速帝王框架核对马来勘误
  const fwImp = tactics.locator('[data-tactic-id="arena-fast-imperial"]');
  await fwImp.getByRole('button', { name: /展开详情/ }).click();
  await expect(fwImp).toContainText('无火枪手');

  // 文明弹层在桌面局滚触发器滚出可视区时自动关闭
  await page.getByTestId('map-tactics-civ-trigger').click();
  const civDialog = page.getByRole('dialog', { name: '按文明反查' });
  await expect(civDialog).toBeVisible();
  await page.locator('.map-detail-pane').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(civDialog).toBeHidden();

  // 选立陶宛 + 针对或提防，刷新保留，切图清参
  await page.locator('.map-detail-pane').evaluate((el) => {
    el.scrollTop = 420;
  });
  await page.getByTestId('map-tactics-civ-trigger').click();
  const civDialog2 = page.getByRole('dialog', { name: '按文明反查' });
  await civDialog2.getByRole('combobox').fill('Lithuanians');
  await civDialog2.locator('[data-civ="Lithuanians"]').click();
  await page.getByRole('group', { name: '攻防视角' }).getByRole('button', { name: '针对或提防', exact: true }).click();
  await expect(page).toHaveURL(/map=arena&civ=Lithuanians&role=counter/);
  await expect(tactics.getByTestId('map-tactic-civ-hit')).toContainText('针对或提防 · 立陶宛');

  await page.reload();
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('立陶宛 · 针对或提防 · 命中 1 条');

  // 哥特不可用空态 + 双恢复按钮
  await page.goto('./#/maps?map=arena&civ=Goths&role=self&tier=trick');
  await expect(page.getByTestId('map-tactics-empty')).toContainText('不可用文明');
  await page
    .getByTestId('map-tactics-empty')
    .getByRole('button', { name: /重置筛选查看全部/ })
    .click();
  await expect(page.getByTestId('map-tactics-count')).toContainText('共 7 条');

  // 非法参数回退横幅并保留 map=arena
  await page.goto('./#/maps?map=arena&civ=NoSuchCiv&role=bad');
  await expect(page.getByTestId('map-tactics-invalid-banner')).toContainText('链接中的部分战术筛选参数无效');
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);

  // 切换地图至 arabia 清空筛选参数
  await page.goto('./#/maps?map=arena&civ=Lithuanians&role=counter');
  await expect(page.getByTestId('map-tactics-active-bar')).toBeVisible();
  await page.getByRole('button', { name: '阿拉伯半岛 Arabia', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=arabia$/);
  expect(errors).toEqual([]);
});

test('Issue 1571 受控请求闸门：骨架态与 HTTP 500 失败降级重试恢复', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  let mode: 'hold' | 'fail' | 'pass' = 'hold';
  let releaseHeld: (() => void) | null = null;
  const heldReady = new Promise<void>((resolve) => {
    releaseHeld = resolve;
  });

  await page.route('**/assets/map-tactics-*.json', async (route) => {
    if (mode === 'hold') {
      await heldReady;
      await route.continue();
      return;
    }
    if (mode === 'fail') {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'error' });
      return;
    }
    await route.continue();
  });

  await page.goto('./#/maps?map=arena');
  await expect(page.getByTestId('map-tactics-loading')).toBeVisible();
  await expect(page.locator('#map-details').getByRole('heading', { level: 4, name: '入门示例文明' })).toBeVisible();
  await expect(page.getByTestId('map-positions')).toContainText('路位推荐暂缺');

  mode = 'pass';
  releaseHeld!();
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();

  // 重新打开并模拟失败 -> 重试恢复
  mode = 'fail';
  await page.reload();
  await expect(page.getByTestId('map-tactics-error')).toBeVisible();
  await expect(page.getByTestId('map-tactics-error')).toContainText('竞技场战术库加载失败');
  mode = 'pass';
  await page.getByRole('button', { name: '重新加载战术库', exact: true }).click();
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  expect(errors.filter((e) => !/500|Failed to load resource/i.test(e))).toEqual([]);
});

test('Issue 1571 三宽双主题（1280 / 768 / 390 / 360）、移动底部抽屉、零溢出与 Axe 0 违规', async ({ page }) => {
  const errors = watchErrors(page);
  const cases = [
    { width: 1280, height: 800, theme: 'light', url: './#/maps?map=arena', axe: true },
    { width: 1280, height: 800, theme: 'dark', url: './#/maps?map=arena&age=feudal', axe: true },
    { width: 768, height: 1024, theme: 'light', url: './#/maps?map=arena', axe: false },
    { width: 768, height: 1024, theme: 'dark', url: './#/maps?map=arena&civ=Lithuanians&role=counter', axe: false },
    { width: 390, height: 844, theme: 'light', url: './#/maps?map=arena', axe: true },
    { width: 360, height: 800, theme: 'light', url: './#/maps?map=arena&tier=trick', axe: true },
    { width: 360, height: 800, theme: 'dark', url: './#/maps?map=arena&civ=Lithuanians&role=counter', axe: true },
  ] as const;

  for (const item of cases) {
    await page.setViewportSize({ width: item.width, height: item.height });
    await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), item.theme);
    await page.goto(item.url);
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, item.theme);
    await expect(page.getByTestId('map-tactics-filters')).toBeVisible();

    // 展开石墙围圣物以压测全部 6 块内容、.num.nw 与对比度
    const trick = page.locator('[data-tactic-id="arena-relic-wall"]');
    if ((await trick.count()) > 0) {
      const btn = trick.getByRole('button', { name: /展开详情|收起/ });
      if ((await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
    }

    await assertLayoutHealth(page, '[data-testid="map-tactics"]', item.axe);

    if (item.width === 390 && item.theme === 'light') {
      await page.getByTestId('map-tactics-civ-trigger').click();
      const dialog = page.getByRole('dialog', { name: '按文明反查' });
      await expect(dialog).toHaveAttribute('data-placement', 'sheet');
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    }
  }
  expect(errors).toEqual([]);
});
