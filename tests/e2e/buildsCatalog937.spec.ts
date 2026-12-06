import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import type { BuildOrder } from '../../src/domain/buildOrder';

const orders = readdirSync(new URL('../../data/game/build-orders/', import.meta.url))
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(new URL(`../../data/game/build-orders/${file}`, import.meta.url), 'utf8')) as BuildOrder)
  .sort((a, b) => a.target.age - b.target.age || a.target.vils - b.target.vils || a.id.localeCompare(b.id));

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

test('#937 目录比较开局，时间动态，不展开步骤', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox');
  await expect(page.locator('header.topbar')).toBeVisible();
  await expect(page.getByRole('heading', { name: '沙盘', exact: true })).toBeVisible();
  await expect(page.getByText('先选文明与地图环境，再浏览预置经典场景、自由推演开局，或一键固定基线做单变量 A/B 对照。')).toBeVisible();
  await expect(page.getByText(`通用预览 · ${orders.length} 套`)).toBeVisible();
  await expect(page.getByText('选一个开局，看看你会卡在哪')).toHaveCount(0);
  await expect(page.locator('[data-t="bo-civ"]')).toHaveCount(0);
  await expect(page.locator('.tl-empty, .bo-steps')).toHaveCount(0);
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(orders.length);
  const firstCard = await page.locator('[data-t="build-order"]').nth(0).boundingBox();
  const secondCard = await page.locator('[data-t="build-order"]').nth(1).boundingBox();
  expect(secondCard!.x).toBeGreaterThanOrEqual(firstCard!.x + firstCard!.width);
  expect(secondCard!.y).toBe(firstCard!.y);
  await expect(page.getByRole('link', { name: '查看时间线', exact: true })).toHaveCount(orders.length);
  await expect(page.getByRole('link', { name: '专注跟练', exact: true })).toHaveCount(0);
  await expect(page.locator('.bo-catalog-practice')).toHaveCount(0);
  await expect(page.locator('.bo-related')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '查看本体包含和可选内容', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '赛后整理事实与下局目标', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '先看懂一局的目标与角色', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '先从教程与战役认识游戏', exact: true })).toHaveCount(0);
  await expect(page.locator('#builds a.fblink[data-t="feedback"]')).toBeVisible();
  await expect(page.locator('[data-t="bo-time"]')).toHaveCount(orders.length);
  const catalog = await page.locator('#builds').innerText();
  expect(catalog).not.toMatch(/推荐文明|难度|风格|beginner|intermediate|advanced/);
  expect(catalog).toContain('阿拉伯半岛');
  expect(catalog).toContain('混合图 / 近岸安全渔场');
  expect(catalog).toContain('18 村民封建');
  for (const order of orders) {
    const item = page.locator(`#bo-${order.id}`);
    await expect(item).toContainText(order.name.zh);
    await expect(item).toContainText(order.name.en);
    await expect(item).toContainText(order.summary);
    await expect(item.locator('[data-t="bo-time"]')).toHaveText(/^约 \d+:\d\d/);
    await expect(item.locator('[data-t="bo-basis"]')).toHaveText('按通用计');
    await expect(item).toContainText('按通用计');
  }
  expect(page.url()).not.toContain('bo=');
});

test('#937 时间线旧 view=practice/print 清理保留模拟参数，返回保留 civ 并带回视野', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const view of ['practice', 'print'] as const) {
    await page.goto(`./#/builds?bo=drush-fc&view=${view}&civ=Franks&dist=4&step=1`);
    await expect(page.locator('[data-t="timeline"]')).toBeVisible();
    await expect
      .poll(() => [
        hashQuery(page).get('bo'),
        hashQuery(page).get('civ'),
        hashQuery(page).get('dist'),
        hashQuery(page).get('step'),
        hashQuery(page).get('view'),
      ])
      .toEqual(['drush-fc', 'Franks', '4', '1', null]);
  }
  await expect(page.getByRole('navigation', { name: '面包屑' })).toContainText('民兵骚扰转速升城堡');
  await expect(page.getByRole('list', { name: '时间线', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: '步骤' })).toBeVisible();
  await expect(page.getByRole('button', { name: '分享', exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: '返回沙盘列表', exact: true }).first().click();
  await expect.poll(() => [hashQuery(page).get('civ'), hashQuery(page).get('bo'), hashQuery(page).get('view')]).toEqual(['Franks', null, null]);
  const item = page.locator('#bo-drush-fc');
  await expect(item).toBeInViewport();
});

test('#937 非法 bo 只清自身；未知 view 留在时间线', async ({ page }) => {
  await page.goto('./#/sandbox?bo=not-a-build&civ=Franks&dist=7&house=0&step=3&var=aggr&ref=catalog');
  await expect(page.getByText('链接中的预置场景无效，已显示全部预置经典场景。', { exact: true })).toBeVisible();
  await expect
    .poll(() => {
      const query = hashQuery(page);
      return [query.get('bo'), query.get('civ'), query.get('dist'), query.get('house'), query.get('step'), query.get('var'), query.get('ref')];
    })
    .toEqual([null, 'Franks', '7', '0', '3', 'aggr', 'catalog']);
  await page.goto('./#/sandbox?civ=Franks');
  await expect(page.getByText('链接中的预置场景无效，已显示全部预置经典场景。', { exact: true })).toHaveCount(0);

  await page.goto('./#/sandbox?bo=scouts-18&view=nope&civ=Britons');
  await expect(page.locator('[data-t="timeline"]')).toBeVisible();
  await expect(page.getByText('链接中的预置场景无效，已显示全部预置经典场景。')).toHaveCount(0);
  await expect.poll(() => [hashQuery(page).get('bo'), hashQuery(page).get('view'), hashQuery(page).get('civ')]).toEqual(['scouts-18', 'nope', 'Britons']);
});

test('#937 390 深色下目录可点并可返回', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/sandbox');
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await page.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: '关闭菜单', exact: true }).click();
  await expect(page.locator('nav.mainnav')).toBeHidden();
  const button = page.locator('.bo-catalog-go').first();
  const box = await button.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await button.click();
  await expect(page.locator('[data-t="timeline"]')).toBeVisible();
  await page.getByRole('link', { name: '返回沙盘列表', exact: true }).first().click();
  await expect(page.locator('[data-t="build-order"]').first()).toBeVisible();
  await expect.poll(() => hashQuery(page).has('bo')).toBe(false);
});
