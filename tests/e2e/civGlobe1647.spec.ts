import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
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

test('默认列表态 0 B 地球增量、非法 view 静默回退与地球视图同源纹理切换', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  const requestedUrls: string[] = [];
  const origin = new URL(baseURL!).origin;

  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });
  page.on('request', (request) => {
    requestedUrls.push(request.url());
  });

  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('./#/civs');
    await expect(page.locator('#grid .card')).toHaveCount(civs.length);
    await page.waitForLoadState('networkidle');

    const listGlobeHits = requestedUrls.filter((url) => /globe|three|civ-geography|\/img\/globe\//i.test(url));
    expect(listGlobeHits).toEqual([]);

    // 非法 view 静默留列表且不拉取地球资源
    await page.goto('./#/civs?view=invalid');
    await expect(page.locator('#grid .card')).toHaveCount(civs.length);
    await expect(page.getByRole('button', { name: '列表', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const invalidGlobeHits = requestedUrls.filter((url) => /globe|three|civ-geography|\/img\/globe\//i.test(url));
    expect(invalidGlobeHits).toEqual([]);

    // 切换地球视图：写入 ?view=globe，4 张同源纹理 200，零外域请求
    const textureResponses = new Map<string, number>();
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.pathname.includes('/img/globe/')) {
        textureResponses.set(url.pathname.split('/').pop() ?? '', response.status());
      }
    });

    await page.getByRole('button', { name: '地球', exact: true }).click();
    await expect(page).toHaveURL(/#\/civs\?view=globe$/);
    await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
    await expect(page.locator('.civ-globe-canvas')).toBeVisible();
    await expect.poll(() => textureResponses.size, { timeout: 15_000 }).toBe(4);
    for (const file of ['earth-day.webp', 'earth-bump.webp', 'earth-specular.webp', 'earth-clouds.webp']) {
      expect(textureResponses.get(file), file).toBe(200);
    }

    const externalRequests = requestedUrls.filter((raw) => {
      try {
        return new URL(raw).origin !== origin && /^https?:/i.test(raw);
      } catch {
        return false;
      }
    });
    expect(externalRequests).toEqual([]);

    // 切回列表删除 view 参数
    await page.getByRole('button', { name: '列表', exact: true }).click();
    await expect(page).toHaveURL(/#\/civs$/);
    await expect(page.locator('#grid .card')).toHaveCount(civs.length);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('6 大区飞镜、西欧近景不列颠-撒克逊人零重叠、悬停与详情返回保活', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?view=globe');
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
  await expect(page.getByTestId('globe-region-bar').getByRole('button')).toHaveCount(6);
  // 冷开默认全球态不应误高亮任何大区（P2-1）
  await expect(page.getByTestId('globe-region-bar').locator('[aria-pressed="true"]')).toHaveCount(0);

  // 点击西欧与北欧大区飞镜并验证近景展开
  const westBtn = page.getByTestId('globe-region-bar').getByRole('button', { name: '西欧与北欧', exact: true });
  await westBtn.click();
  await expect(westBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'true');
  await expect(page.getByTestId('globe-region-status')).toContainText('西欧与北欧');

  const britons = page.locator('[data-globe-pin="Britons"]');
  const saxons = page.locator('[data-globe-pin="Saxons"]');
  await expect(britons).toBeVisible();
  await expect(saxons).toBeVisible();

  const bBox = (await britons.boundingBox())!;
  const sBox = (await saxons.boundingBox())!;
  expect(bBox.width).toBeGreaterThanOrEqual(44);
  expect(bBox.height).toBeGreaterThanOrEqual(44);
  expect(sBox.width).toBeGreaterThanOrEqual(44);
  expect(sBox.height).toBeGreaterThanOrEqual(44);
  const overlaps = !(
    bBox.x + bBox.width <= sBox.x + 0.5 ||
    sBox.x + sBox.width <= bBox.x + 0.5 ||
    bBox.y + bBox.height <= sBox.y + 0.5 ||
    sBox.y + sBox.height <= bBox.y + 0.5
  );
  expect(overlaps, `Britons=${JSON.stringify(bBox)} Saxons=${JSON.stringify(sBox)}`).toBe(false);

  // 悬停简洁浮签 + 点击探索浮卡 + 桌面控制键零遮挡且全部可点（P1-2）
  await britons.hover();
  await expect(page.getByTestId('globe-hover-tooltip')).toContainText('不列颠');
  await britons.click();
  const card = page.getByTestId('globe-explore-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('不列颠');
  await expect(card).toContainText('伦敦');

  const cardBox = (await card.boundingBox())!;
  const ctrlButtons = page.getByTestId('globe-controls').getByRole('button');
  await expect(ctrlButtons).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    const btn = ctrlButtons.nth(i);
    const ctrlBox = (await btn.boundingBox())!;
    const hitCard = !(
      ctrlBox.x + ctrlBox.width <= cardBox.x + 0.5 ||
      cardBox.x + cardBox.width <= ctrlBox.x + 0.5 ||
      ctrlBox.y + ctrlBox.height <= cardBox.y + 0.5 ||
      cardBox.y + cardBox.height <= ctrlBox.y + 0.5
    );
    expect(hitCard, `ctrl[${i}]=${JSON.stringify(ctrlBox)} card=${JSON.stringify(cardBox)}`).toBe(false);
    const clickable = await btn.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(topEl && (topEl === el || el.contains(topEl)));
    });
    expect(clickable, `ctrl[${i}] 被遮挡`).toBe(true);
  }

  // 详情返回「返回地球视图」
  await card.getByRole('link', { name: '查看文明详情' }).click();
  await expect(page).toHaveURL(/#\/civ\/Britons\?civList=view%3Dglobe$/);
  const backGlobe = page.getByTestId('civ-identity').getByRole('link', { name: '返回地球视图', exact: true });
  await expect(backGlobe).toBeVisible();
  await backGlobe.click();
  await expect(page).toHaveURL(/#\/civs\?view=globe$/);
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();

  // 打开不列颠浮卡后搜「马普切」，旧浮卡应自动隐藏并聚焦唯一命中（P2-4）
  await page.getByTestId('globe-region-bar').getByRole('button', { name: '西欧与北欧', exact: true }).click();
  await expect(britons).toBeVisible();
  await britons.click();
  await expect(card).toBeVisible();
  await page.locator('#q').fill('马普切');
  await expect(card).toHaveCount(0);
  await expect(page.locator('#cnt')).toHaveText(`1 / ${civs.length}`);
  await expect(page.getByTestId('globe-unique-hit-status')).toContainText('已聚焦唯一命中 · 马普切（阿劳卡尼亚）');
  const mapuchePin = page.locator('[data-globe-pin="Mapuche"]');
  await expect(mapuchePin).toBeVisible();
  await mapuchePin.click();
  await page.getByTestId('globe-explore-card').getByRole('link', { name: '查看文明详情' }).click();
  const backFiltered = page.getByTestId('civ-identity').getByRole('link', { name: '返回地球筛选结果', exact: true });
  await expect(backFiltered).toBeVisible();
  await backFiltered.click();
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  await expect(page.locator('#q')).toHaveValue('马普切');
});

test('筛选手推炮 25/56、延迟数据加载不闪 0/56、空态与无效 req 阻塞态重置保活地球', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 受控拦截核心目录/科技树分包，验证 loading 态绝不闪现 0/56 空态
  let holdActive = true;
  let releaseHold: (() => void) | null = null;
  let heldCount = 0;
  const gate = new Promise<void>((resolve) => {
    releaseHold = resolve;
  });
  const delayCoreTrees = async (route: Route) => {
    const url = route.request().url();
    if (holdActive && /trees|core/i.test(url)) {
      heldCount++;
      await gate;
    }
    await route.continue();
  };
  await page.route('**/assets/*.js', delayCoreTrees);

  await page.goto('./#/civs?view=globe&req=u%3A36');
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
  await expect.poll(() => heldCount).toBeGreaterThan(0);
  await expect(page.getByTestId('requirements-loading')).toBeVisible();
  await expect(page.getByTestId('globe-empty-overlay')).toHaveCount(0);

  holdActive = false;
  releaseHold?.();
  await expect(page.locator('#cnt')).toHaveText(`25 / ${civs.length}`);
  await page.unroute('**/assets/*.js', delayCoreTrees);
  await expect(page.getByTestId('globe-empty-overlay')).toHaveCount(0);

  // 0/56 空态与重置保活 ?view=globe
  await page.locator('#q').fill('不存在的文明');
  await expect(page.locator('#cnt')).toHaveText(`0 / ${civs.length}`);
  await expect(page.getByTestId('globe-empty-overlay')).toBeVisible();
  await expect(page.getByTestId('globe-empty-overlay')).toContainText('没有符合当前条件的文明');
  await page.getByTestId('globe-empty-overlay').getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?view=globe$/);
  await expect(page.locator('#cnt')).toHaveText(`${civs.length} / ${civs.length}`);

  // 无效 req 阻塞浮层（唯一 requirements-blocked）及重置保活 ?view=globe
  await page.goto('./#/civs?view=globe&req=broken');
  await expect(page.getByTestId('requirements-blocked')).toHaveCount(1);
  await expect(page.getByTestId('requirements-blocked')).toContainText('链接中的筛选条件无效');
  await page.getByTestId('requirements-blocked').getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?view=globe$/);
  await expect(page.getByTestId('requirements-blocked')).toHaveCount(0);
});

test('窄屏 390/360 x 浅暗双主题激活筛选 0 溢出、次行开关热区与手机底部抽屉', async ({ page }) => {
  for (const width of [390, 360]) {
    const height = width === 390 ? 844 : 760;
    await page.setViewportSize({ width, height });
    await page.goto('./#/civs?view=globe&q=%E6%92%92%E5%85%8B%E9%80%8A');
    await expect(page.getByTestId('civ-globe-stage')).toBeVisible();

    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}-${theme}`).toBe(true);
      for (const label of ['列表', '地球']) {
        const box = (await page.getByTestId('civ-view-switch').getByRole('button', { name: label, exact: true }).boundingBox())!;
        expect(box.width, `${width}-${theme}-${label}`).toBeGreaterThanOrEqual(44);
        expect(box.height, `${width}-${theme}-${label}`).toBeGreaterThanOrEqual(44);
      }
    }
  }

  // 360x760 极限窄屏打开底部探索抽屉，验证主 CTA 完整露出无裁切（P1-2）
  for (const sample of [
    { q: '撒克逊', en: 'Saxons', zh: '撒克逊人', landmark: '温彻斯特' },
    { q: '亚美尼亚', en: 'Armenians', zh: '亚美尼亚', landmark: '阿尼' },
  ]) {
    await page.setViewportSize({ width: 360, height: 760 });
    await page.goto(`./#/civs?view=globe&q=${encodeURIComponent(sample.q)}`);
    const pin = page.locator(`[data-globe-pin="${sample.en}"]`);
    await expect(pin).toBeVisible();
    await pin.click();
    const drawer = page.getByTestId('globe-explore-card');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(sample.zh);
    await expect(drawer).toContainText(sample.landmark);
    const drawerBox = (await drawer.boundingBox())!;
    const ctaLink = drawer.getByRole('link', { name: '查看文明详情' });
    const ctaBox = (await ctaLink.boundingBox())!;
    expect(ctaBox.height, sample.en).toBeGreaterThanOrEqual(44);
    expect(ctaBox.y + ctaBox.height, `${sample.en} CTA 裁出抽屉`).toBeLessThanOrEqual(drawerBox.y + drawerBox.height + 0.5);
  }
});

test('异步加载 three 期间早点大区与暂停键在就绪后准确回放且自转状态同步', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let holdThree = true;
  let heldCount = 0;
  let releaseThree: (() => void) | null = null;
  const gate = new Promise<void>((resolve) => {
    releaseThree = resolve;
  });
  const delayThree = async (route: Route) => {
    if (holdThree) {
      heldCount++;
      await gate;
    }
    await route.continue();
  };
  await page.route('**/assets/three*.js', delayThree);

  await page.goto('./#/civs?view=globe');
  const westBtn = page.getByTestId('globe-region-bar').getByRole('button', { name: '西欧与北欧', exact: true });
  await expect(westBtn).toBeVisible();
  await expect.poll(() => heldCount).toBeGreaterThan(0);

  // 在 three 尚未加载完成前早点「西欧与北欧」
  await westBtn.click();
  await expect(westBtn).toHaveAttribute('aria-pressed', 'true');
  const rotateBtn = page.getByTestId('globe-controls').getByRole('button', { name: '继续自转', exact: true });
  await expect(rotateBtn).toHaveAttribute('aria-pressed', 'true');

  // 放行 three 分包，断言就绪后自动回放飞镜进入西欧近景且不漂移自转
  holdThree = false;
  releaseThree?.();
  await expect(page.locator('.civ-globe-canvas')).toBeVisible();
  await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'true');
  await expect(page.locator('[data-globe-pin="Britons"]')).toBeVisible();
  await expect(page.locator('[data-globe-pin="Saxons"]')).toBeVisible();
  await expect(westBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(rotateBtn).toHaveAttribute('aria-pressed', 'true');
  await page.unroute('**/assets/three*.js', delayThree);
});

test('减动效静止、单源 Escape 分层关闭、焦点归还与 axe 无障碍零违规', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?view=globe');
  await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-reduced-motion', 'true');
  await expect(page.getByTestId('globe-reduced-motion-status')).toContainText('已按系统设置减弱动效 · 已暂停自转');

  // 飞镜至东亚展开并打开中国探索浮卡，同时打开筛选侧栏验证双层 Escape
  await page.getByTestId('globe-region-bar').getByRole('button', { name: '东亚', exact: true }).click();
  const chinesePin = page.locator('[data-globe-pin="Chinese"]');
  await expect(chinesePin).toBeVisible();
  await chinesePin.click();
  await expect(page.getByTestId('globe-explore-card')).toBeVisible();

  await page.getByRole('button', { name: '按条件筛选', exact: true }).click();
  await expect(page.locator('#filter-panel')).toBeVisible();

  // 第 1 次 Escape 仅关筛选面板，探索浮卡仍在
  await page.keyboard.press('Escape');
  await expect(page.locator('#filter-panel')).toBeHidden();
  await expect(page.getByTestId('globe-explore-card')).toBeVisible();

  // 第 2 次 Escape 关探索浮卡并回焦触发盾牌
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
  await expect(chinesePin).toBeFocused();

  const axe = await new AxeBuilder({ page }).include('#list').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations, JSON.stringify(axe.violations)).toEqual([]);
});

test('无 WebGL 确定性降级（0 B three 请求）与 webglcontextlost 降级零报错', async ({ browser, baseURL }) => {
  // 1) 无 WebGL 环境直达 ?view=globe
  const noGlContext = await browser.newContext({ serviceWorkers: 'block' });
  await noGlContext.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
      return original.call(this, type as '2d', ...(args as []));
    } as typeof HTMLCanvasElement.prototype.getContext;
  });

  const noGlPage = await noGlContext.newPage();
  const noGlErrors: string[] = [];
  const noGlRequests: string[] = [];
  noGlPage.on('pageerror', (error) => noGlErrors.push(error.message));
  noGlPage.on('console', (message) => {
    if (message.type() === 'error') noGlErrors.push(message.text());
  });
  noGlPage.on('request', (request) => noGlRequests.push(request.url()));

  try {
    await noGlPage.setViewportSize({ width: 1280, height: 800 });
    await noGlPage.goto(new URL('./#/civs?view=globe', baseURL).href);
    const fallback = noGlPage.getByTestId('globe-webgl-fallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText('暂时无法显示地球');
    await expect(fallback).toContainText('可以切回列表继续浏览，已选条件会保留。');
    await expect(noGlPage).toHaveURL(/#\/civs\?view=globe$/);
    await expect(fallback.getByRole('button', { name: '重试加载' })).toBeVisible();

    expect(noGlRequests.filter((url) => /\/img\/globe\/|\/assets\/three[^/]*\.js/i.test(url))).toEqual([]);
    await fallback.getByRole('button', { name: '切回列表视图', exact: true }).click();
    await expect(noGlPage).toHaveURL(/#\/civs$/);
    await expect(noGlPage.locator('#grid .card')).toHaveCount(civs.length);
    expect(noGlErrors).toEqual([]);
  } finally {
    await noGlContext.close();
  }

  // 2) 正常 WebGL 态触发 webglcontextlost 切换降级卡且 0 异常
  const lostContext = await browser.newContext({ serviceWorkers: 'block' });
  const lostPage = await lostContext.newPage();
  const lostErrors: string[] = [];
  lostPage.on('pageerror', (error) => lostErrors.push(error.message));
  lostPage.on('console', (message) => {
    if (message.type() === 'error') lostErrors.push(message.text());
  });
  try {
    await lostPage.setViewportSize({ width: 1280, height: 800 });
    await lostPage.goto(new URL('./#/civs?view=globe', baseURL).href);
    const canvas = lostPage.locator('.civ-globe-canvas');
    await expect(canvas).toBeVisible();
    await canvas.evaluate((el) => {
      el.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    await expect(lostPage.getByTestId('globe-webgl-fallback')).toBeVisible();
    expect(lostErrors).toEqual([]);
  } finally {
    await lostContext.close();
  }
});
