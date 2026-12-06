import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TOOLS = [
  ['开局流程', '#/sandbox?civ=Armenians', 'civ-tool-builds'],
  ['持续生产', '#/production?civ=Armenians', 'civ-tool-production'],
  ['训练总价', '#/production?mode=train-total&civ=Armenians', 'civ-tool-train-total'],
  ['文明对比', '#/compare?a=Armenians', 'civ-tool-compare'],
] as const;
const CHAPTERS = ['身份', '加成', '套件', '科技树', '更新日志', '推荐阵容', '工具'];
const errors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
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

async function ready(page: Page, route = '/civ/Armenians') {
  await page.goto(`./#${route}`);
  await expect(page.locator('header.civ-identity h1')).toContainText('亚美尼亚');
  await expect(page.getByTestId('civ-unique-units').locator('a[href="#/unit/1811?civ=Armenians"]')).toBeVisible();
}

test('#602 章节导航在上，相关工具在底部与档案卡，职业选手视角不进情境条', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ready(page);
  const chapters = page.locator('nav.civ-chapters');
  const tools = page.getByTestId('civ-related-tools');
  const profileCard = page.getByTestId('civ-profile-card');
  await expect(chapters.getByRole('link')).toHaveText(CHAPTERS);
  await expect(page.getByTestId('civ-head-techtree')).toHaveAttribute('href', '#/civ/Armenians#techtree');
  for (const [name, href, id] of TOOLS) {
    const link = tools.getByTestId(id);
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveText(name);
  }
  await expect(tools.getByRole('link', { name: '职业选手视角', exact: true })).toHaveCount(0);
  await expect(profileCard).not.toContainText(/对局助手|职业选手视角/);
  await expect(page.getByTestId('civ-unique-units')).toContainText('复合弓箭手');
  await expect(page.getByTestId('civ-unique-units')).toContainText('牧师战士');
  const order = await page.evaluate(() => {
    const nav = document.querySelector('nav.civ-chapters');
    const bonuses = document.querySelector('#bonuses');
    const bar = document.querySelector('[data-testid="civ-related-tools"]');
    const following = Node.DOCUMENT_POSITION_FOLLOWING;
    return {
      navBeforeBonuses: !!(nav && bonuses && nav.compareDocumentPosition(bonuses) & following),
      bonusesBeforeTools: !!(bonuses && bar && bonuses.compareDocumentPosition(bar) & following),
    };
  });
  expect(order).toEqual({ navBeforeBonuses: true, bonusesBeforeTools: true });
  const boxes = {
    chapters: (await chapters.boundingBox())!,
    bonuses: (await page.locator('#bonuses').boundingBox())!,
    tools: (await tools.boundingBox())!,
  };
  expect(boxes.bonuses.y).toBeGreaterThan(boxes.chapters.y + boxes.chapters.height - 1);
  expect(boxes.tools.y).toBeGreaterThan(boxes.bonuses.y);
  await chapters.getByRole('link', { name: '套件', exact: true }).click();
  await expect(page.getByTestId('civ-unique-techs')).toContainText('奇里乞亚舰队');
  await expect(page.getByTestId('civ-unique-techs')).toContainText('费雷特斯');
  await expect(page.getByRole('heading', { name: '职业选手原始资料', exact: true })).toHaveCount(0);
  await expect(tools.getByRole('link')).toHaveCount(4);
  await expect(tools).not.toContainText('职业选手视角');
  expect((await new AxeBuilder({ page }).include('.civ-read').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
});

for (const width of [360, 375, 390, 1280])
  test(`#602 @${width} 章节导航与相关工具可点且页面不横溢`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await ready(page);
    const tools = page.getByTestId('civ-related-tools');
    for (const link of await tools.getByRole('link').all()) {
      const box = await link.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    for (const link of await page.locator('nav.civ-chapters').getByRole('link').all()) {
      const box = await link.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

test('#602 深色 1280 仍能分出章节导航与相关工具', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), 'dark');
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const chapters = page.locator('nav.civ-chapters');
  const tools = page.getByTestId('civ-related-tools');
  const navBox = (await chapters.boundingBox())!;
  const toolBox = (await tools.boundingBox())!;
  expect(toolBox.y).toBeGreaterThan(navBox.y + navBox.height - 1);
  await expect(tools.getByRole('link')).toHaveCount(4);
  await expect(tools).not.toContainText('职业选手视角');
});
