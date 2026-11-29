import { expect, test, type Page, type Route } from '@playwright/test';
import civs from '../../data/game/civs.json' with { type: 'json' };
import { BASE_TEXTURES, expectNoHorizontalOverflow, watchErrors } from './helpers/civMenuGlobe1704';

const errors = new WeakMap<Page, string[]>();
const CIVS_MENU_HASH = '#/civs?view=globe';
const REQUIRED_HASH = '#/civs?req=u:2700,t:437,t:435,t:201';
const REQUIRED_CIVS = ['Danes', 'Italians', 'Poles', 'Portuguese', 'Saxons', 'Spanish'];

test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  await expectNoHorizontalOverflow(page);
});

function hashOf(page: Page) {
  return new URL(page.url()).hash;
}

function civMenuLink(page: Page) {
  return page.locator('nav.mainnav .ngroup > a[data-t="civs"]');
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
}

async function expectGlobeReady(page: Page) {
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
  await expect(page.locator('.civ-globe-canvas')).toBeVisible();
  await expect(page.getByTestId('globe-loading-card')).toHaveCount(0);
}

async function focusByKeyboard(page: Page, pageLink: ReturnType<typeof civMenuLink>) {
  for (let i = 0; i < 18; i++) {
    if (await pageLink.evaluate((el) => document.activeElement === el)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('未能用 Tab 到达文明菜单');
}

test('桌面文明菜单真实 href、鼠标/Enter  Activation、aria-current 与双主题零溢出', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/');
  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    const link = civMenuLink(page);
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', CIVS_MENU_HASH);
    if (theme === 'light') {
      await link.click();
      expect(hashOf(page)).toBe(CIVS_MENU_HASH);
      await expectGlobeReady(page);
      await expect(page.getByRole('button', { name: '地球', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expectNoHorizontalOverflow(page);
      await page.goto('./#/');
    }
  }

  await page.goto('./#/');
  await page.reload();
  const link = civMenuLink(page);
  await focusByKeyboard(page, link);
  await expect(link).toBeFocused();
  const outline = await link.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Enter');
  expect(hashOf(page)).toBe(CIVS_MENU_HASH);
  await expectGlobeReady(page);
});

test('移动抽屉文明菜单真实 href、点击后关闭并释放滚动与焦点', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('./#/');
    await setTheme(page, theme);
    await page.getByRole('button', { name: '菜单', exact: true }).click();
    const nav = page.locator('nav.mainnav');
    await expect(nav).toBeVisible();
    const link = civMenuLink(page);
    await expect(link).toHaveAttribute('href', CIVS_MENU_HASH);
    await link.click();
    expect(hashOf(page)).toBe(CIVS_MENU_HASH);
    await expect(nav).toBeHidden();
    await expect(page.locator('.nav-backdrop')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement instanceof HTMLElement && document.activeElement.closest('nav.mainnav'))))
      .toBe(false);
    await expectGlobeReady(page);
    await expectNoHorizontalOverflow(page);
  }
});

test('首页、命令面板、裸路由、旧入口、非法 view 与具体文明搜索的入口矩阵', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/');
  await page.locator('.home-ref-card[data-k="civs"]').click();
  expect(hashOf(page)).toBe('#/civs');
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.getByRole('button', { name: '列表', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.goto('./#/');
  await page.getByTestId('home-search').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  await expect(dialog.getByRole('option')).toHaveCount(6);
  await dialog.getByRole('option').last().click();
  expect(hashOf(page)).toBe('#/civs');
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);

  await page.getByRole('button', { name: '全局搜索', exact: true }).click();
  const input = page.getByRole('combobox', { name: '全局搜索', exact: true });
  await input.fill('Chinese');
  await expect(dialog.getByRole('option').first()).toContainText('中国');
  await page.keyboard.press('Enter');
  expect(hashOf(page)).toMatch(/^#\/civ\/Chinese/);

  for (const [from, listHash] of [
    ['#/civs', '#/civs'],
    ['#/list', '#/civs'],
    ['#/tree', '#/civs'],
    ['#/civs?view=list', '#/civs?view=list'],
    ['#/civs?view=foo', '#/civs?view=foo'],
    ['#/civs?view=', '#/civs?view='],
    ['#/civs?view=Globe', '#/civs?view=Globe'],
    ['#/civs?view=globe&view=globe', '#/civs?view=globe&view=globe'],
    ['#/civs?view=globe&view=list', '#/civs?view=globe&view=list'],
    ['#/civs?q=Huns&ty=cav&dlc=1&req=u%3A38', '#/civs?q=Huns&ty=cav&dlc=1&req=u%3A38'],
  ] as const) {
    await page.goto(`./${from}`);
    if (from === '#/list' || from === '#/tree') await expect.poll(() => hashOf(page)).toBe(listHash);
    else expect(hashOf(page)).toBe(listHash);
    await expect(page.getByRole('button', { name: '列表', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('civ-globe-stage')).toHaveCount(0);
  }

  await page.goto('./#/tree/Franks');
  await expect.poll(() => hashOf(page)).toMatch(/^#\/civ\/Franks#techtree/);
  await expect(page.locator('#detail')).toBeVisible();
});

test('骑马弩兵组合在列表/地球/刷新/复制新标签中稳定为同六文明', async ({ page, context }) => {
  const cardNames = () => page.locator('#grid .card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-civ')).sort());
  await page.goto('./#/');
  await page.goto(`./${REQUIRED_HASH}`);
  await expect(page.locator('#cnt')).toHaveText('6 / 56');
  expect(await cardNames()).toEqual(REQUIRED_CIVS);

  await page.getByRole('button', { name: '地球', exact: true }).click();
  expect(new URLSearchParams(hashOf(page).split('?')[1]).get('view')).toBe('globe');
  expect(new URLSearchParams(hashOf(page).split('?')[1]).get('req')).toBe('u:2700,t:437,t:435,t:201');
  await expectGlobeReady(page);
  await expect(page.locator('#cnt')).toHaveText('6 / 56');
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();
  const globeMatchedCount = () =>
    page.locator('[data-globe-marker="true"]').evaluateAll((markers) =>
      markers.reduce((sum, marker) => {
        if (marker instanceof HTMLButtonElement && marker.dataset.globePin) return sum + (marker.dataset.matched === 'true' ? 1 : 0);
        const badge = marker.querySelector('.civ-globe-cluster-count')?.textContent ?? '0/0';
        return sum + Number(badge.split('/')[0] || 0);
      }, 0),
    );
  await expect.poll(globeMatchedCount).toBe(6);

  await page.getByRole('button', { name: '列表', exact: true }).click();
  await expect(page.locator('#cnt')).toHaveText('6 / 56');
  expect(await cardNames()).toEqual(REQUIRED_CIVS);
  await page.reload();
  await expect(page.locator('#cnt')).toHaveText('6 / 56');
  expect(await cardNames()).toEqual(REQUIRED_CIVS);

  const shareUrl = page.url();
  const shareHash = new URL(shareUrl).hash;
  const copied = await context.newPage();
  const copiedErrors = watchErrors(copied);
  try {
    await copied.goto(shareUrl);
    await expect(copied.locator('#cnt')).toHaveText('6 / 56');
    await expect(copied.locator('#grid .card')).toHaveCount(6);
    expect(copiedErrors).toEqual([]);
  } finally {
    await copied.close();
  }

  // 视图切换全部用 replace：从首页进入 fixture 后往返切换，不应把地球/列表中间态塞进历史栈。
  await page.goBack();
  await expect.poll(() => hashOf(page)).toBe('#/');
  await page.goForward();
  await expect.poll(() => hashOf(page)).toBe(shareHash);
  await expect(page.locator('#cnt')).toHaveText('6 / 56');
});

test('菜单重入清筛选并一次性复位浮卡、大区与镜头；同 URL REPLACE 也生效', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/civs?view=globe&q=%E9%A9%AC%E6%99%AE%E5%88%87');
  await expectGlobeReady(page);
  await expect(page.locator('#cnt')).toHaveText('1 / 56');
  await civMenuLink(page).click();
  expect(hashOf(page)).toBe(CIVS_MENU_HASH);
  await expect(page.locator('#cnt')).toHaveText('56 / 56');
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
  await expect(page.getByTestId('globe-region-bar').locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'false');

  const eastAsia = page.getByTestId('globe-region-bar').getByRole('button', { name: '东亚', exact: true });
  await eastAsia.click();
  await expect(eastAsia).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'true');
  const chinesePin = page.locator('[data-globe-pin="Chinese"]');
  await expect(chinesePin).toBeVisible();
  await chinesePin.click();
  await expect(page.getByTestId('globe-explore-card')).toBeVisible();

  await civMenuLink(page).click();
  expect(hashOf(page)).toBe(CIVS_MENU_HASH);
  await expect(page.getByTestId('globe-explore-card')).toHaveCount(0);
  await expect(page.getByTestId('globe-region-bar').locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'false');

  await eastAsia.click();
  await expect(eastAsia).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#q').fill('马普切');
  await expect(page.locator('#cnt')).toHaveText('1 / 56');
  await expect(page).toHaveURL(/#\/civs\?view=globe&q=/);
  // 页内筛选 replace 不带菜单 state：不应再次清空刚选的大区/镜头状态。
  await expect(eastAsia).toHaveAttribute('aria-pressed', 'true');
});

test('东亚到中国详情与两类回程、非法 civList 兜底保持既有语义', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`./${CIVS_MENU_HASH}`);
  await expectGlobeReady(page);
  await page.getByTestId('globe-region-bar').getByRole('button', { name: '东亚', exact: true }).click();
  const chinesePin = page.locator('[data-globe-pin="Chinese"]');
  await expect(chinesePin).toBeVisible();
  await chinesePin.click();
  await page.getByTestId('globe-explore-card').getByRole('link', { name: '查看文明详情' }).click();
  expect(hashOf(page)).toBe('#/civ/Chinese?civList=view%3Dglobe');
  await page.getByTestId('civ-identity').getByRole('link', { name: '返回地球视图', exact: true }).click();
  expect(hashOf(page)).toBe(CIVS_MENU_HASH);
  await expect(page.getByTestId('civ-globe-stage')).toBeVisible();

  await page.goto('./#/civ/Chinese?civList=view%253Dglobe%2526q%253D%2520');
  await expect(page.getByText('原筛选条件无法恢复，将打开全部文明。')).toBeVisible();
  const fallback = page.getByTestId('civ-identity').getByRole('link', { name: '文明列表', exact: true });
  await expect(fallback).toHaveAttribute('href', '#/civs');
});

test('延迟地球分包与 three 分包时可切列表、焦点落列表且迟到分包不夺回界面', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const pattern of ['**/assets/CivGlobeView-*.js', '**/assets/three*.js'] as const) {
    let release: (() => void) | null = null;
    let held = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const delay = async (route: Route) => {
      held++;
      await gate;
      try {
        await route.continue();
      } catch (error) {
        // 切到列表后浏览器可以取消尚未完成的懒加载请求；取消本身也是本场景允许的结果。
        if (!String(error).includes('already handled')) throw error;
      }
    };
    await page.route(pattern, delay);
    await page.goto(`./${CIVS_MENU_HASH}`);
    const card = page.getByTestId('globe-loading-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('正在加载 3D 历史地球…');
    await expect(card).toContainText('加载期间可以搜索、调整筛选，或切回列表。');
    expect(held).toBeGreaterThan(0);
    await expect(page.locator('#q')).toBeVisible();
    await page.locator('#q').fill('马普切');
    await card.getByRole('button', { name: '切回列表视图', exact: true }).click();
    await expect.poll(() => hashOf(page)).toBe('#/civs?q=%E9%A9%AC%E6%99%AE%E5%88%87');
    await expect(page.getByRole('button', { name: '列表', exact: true })).toBeFocused();
    await expect(page.locator('#grid .card')).toHaveCount(1);
    release?.();
    await page.unroute(pattern, delay);
    await expect.poll(() => held).toBeGreaterThan(0);
    await expect(page.getByTestId('civ-globe-stage')).toHaveCount(0);
    await expect(page.locator('.civ-globe-canvas')).toHaveCount(0);
    await page.goto('./#/');
  }
});

test('无 WebGL 与真实 contextlost 降级：0 three/纹理、精确文案、44px 键盘可达', async ({ browser, baseURL }) => {
  const noGl = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
  await noGl.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
      return original.call(this, type as '2d', ...(args as []));
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const noGlPage = await noGl.newPage();
  const noGlErrors = watchErrors(noGlPage);
  const requests: string[] = [];
  noGlPage.on('request', (request) => requests.push(request.url()));
  try {
    await noGlPage.goto(new URL(`./${CIVS_MENU_HASH}`, baseURL).href);
    const fallback = noGlPage.getByTestId('globe-webgl-fallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText('暂时无法显示地球');
    await expect(fallback).toContainText('可以切回列表继续浏览，已选条件会保留。');
    expect(requests.filter((url) => /\/assets\/three[^/]*\.js|\/img\/globe\//.test(url))).toEqual([]);
    for (const name of ['切回列表视图', '重试加载']) {
      const button = fallback.getByRole('button', { name, exact: true });
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await button.focus();
      await expect(button).toBeFocused();
    }
    expect(noGlErrors).toEqual([]);
  } finally {
    await noGl.close();
  }

  const lost = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
  const lostPage = await lost.newPage();
  const lostErrors = watchErrors(lostPage);
  try {
    await lostPage.goto(new URL(`./${CIVS_MENU_HASH}`, baseURL).href);
    const canvas = lostPage.locator('.civ-globe-canvas');
    await expect(canvas).toBeVisible();
    const realLoss = await canvas.evaluate((el) => {
      const gl = el.getContext('webgl2') ?? el.getContext('webgl');
      const ext = gl?.getExtension('WEBGL_lose_context');
      ext?.loseContext();
      return Boolean(ext);
    });
    if (!realLoss) await canvas.dispatchEvent('webglcontextlost');
    await expect(lostPage.getByTestId('globe-webgl-fallback')).toBeVisible();
    await expect(canvas).toHaveCount(0);
    expect(lostErrors).toEqual([]);
  } finally {
    await lost.close();
  }
});

test('基础纹理失败、重试成功与切列表后迟到纹理不夺回界面', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const failedTextureUrl = new URL('./img/globe/earth-day.webp', baseURL).href;
  const errorsList = watchErrors(page, (_text, url) => url === failedTextureUrl);
  const successfulTextures: string[] = [];
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (response.status() === 200 && BASE_TEXTURES.some((file) => path.endsWith(`/img/globe/${file}`))) successfulTextures.push(response.url());
  });

  let releaseBump: (() => void) | null = null;
  const bumpGate = new Promise<void>((resolve) => {
    releaseBump = resolve;
  });
  await page.route('**/img/globe/earth-day.webp', (route) => route.fulfill({ status: 404, body: 'injected missing texture' }));
  await page.route('**/img/globe/earth-bump.webp', async (route) => {
    await bumpGate;
    await route.continue();
  });
  try {
    await page.goto(new URL('./#/civs?view=globe&q=%E6%84%8F%E5%A4%A7%E5%88%A9&req=u%3A2700', baseURL).href);
    const fallback = page.getByTestId('globe-webgl-fallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText('暂时无法显示地球');
    await fallback.getByRole('button', { name: '切回列表视图', exact: true }).click();
    expect(new URLSearchParams(hashOf(page).split('?')[1]).get('q')).toBe('意大利');
    expect(new URLSearchParams(hashOf(page).split('?')[1]).get('req')).toBe('u:2700');
    await expect(page.getByRole('button', { name: '列表', exact: true })).toBeFocused();
    await page.reload();
    await expect(page.getByRole('button', { name: '列表', exact: true })).toHaveAttribute('aria-pressed', 'true');
    releaseBump?.();
    await expect(page.getByTestId('civ-globe-stage')).toHaveCount(0);

    successfulTextures.length = 0;
    await page.goto(new URL('./#/civs?view=globe&q=%E6%84%8F%E5%A4%A7%E5%88%A9&req=u%3A2700', baseURL).href);
    await expect(page.getByTestId('globe-webgl-fallback')).toBeVisible();
    await page.unroute('**/img/globe/earth-day.webp');
    releaseBump?.();
    await page.unroute('**/img/globe/earth-bump.webp');
    await fallback.getByRole('button', { name: '重试加载', exact: true }).click();
    await expectGlobeReady(page);
    await expect.poll(() => new Set(successfulTextures.map((url) => url.split('/').pop())).size).toBe(4);
    expect(successfulTextures).toHaveLength(4);
    expect(new URLSearchParams(hashOf(page).split('?')[1]).get('q')).toBe('意大利');
    expect(new URLSearchParams(hashOf(page).split('?')[1]).get('req')).toBe('u:2700');
    expect(errorsList).toEqual([]);
  } finally {
    await context.close();
  }
});
