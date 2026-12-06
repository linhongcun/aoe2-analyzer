import { expect, test, type Locator, type Page } from '@playwright/test';

const SAXONS_STONE_NOTE = '资源点建成得石，利于早塔/防塔爆。石矿挖尽后，每 100 木建点固定换 10 石、35 食，不受市场涨价影响，支撑前线塔堡推进与修防。';
const errors = new WeakMap<Page, string[]>();

async function expectNowrap(region: Locator, pattern: RegExp) {
  const host = region.locator('.nw').filter({ hasText: pattern }).first();
  await expect(host).toBeVisible();
  const metrics = await host.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
    const style = getComputedStyle(el);
    return { lines: lines.size, nowrap: style.whiteSpace === 'nowrap' || style.whiteSpace === 'pre' };
  });
  expect(metrics.lines).toBeLessThanOrEqual(1);
  expect(metrics.nowrap).toBe(true);
}

test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) list.push(`http ${response.status()}: ${response.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openCombat(page: Page, viewport = { width: 1280, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto('./#/dashboard?tab=combat', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('#dash-combat-breakpoints')).toBeVisible();
}

test('issue 1797 combat: three plain-language quick jumps and sections render once', async ({ page }) => {
  await openCombat(page);
  await expect(page.getByRole('tab', { name: '实战冷知识' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.dash-anchor-nav button')).toHaveText(['01 升级少打几下', '02 克制与特殊机制', '03 1v1 团队加成']);
  await expect(page.locator('#dash-combat-breakpoints')).toContainText('关键升级少打几下');
  await expect(page.locator('#dash-combat-mechanisms h2')).toHaveText('高倍克制、负护甲与特殊机制');
  await expect(page.locator('#dash-combat-team-bonuses')).toContainText('1v1 自己也生效的团队加成');
  await expect(page.locator('.combat-view-note')).toHaveCount(0);
});

test('issue 1797 combat: breakpoint filters and four verification links remain available', async ({ page }) => {
  await openCombat(page);
  const breakpoints = page.locator('#dash-combat-breakpoints');
  await expect(breakpoints).toContainText('骑士');
  await expect(breakpoints).toContainText('满命中理论次数（100% 命中）');
  await expect(breakpoints).toContainText('含命中率期望出手（对齐 PK 结果表）');
  await breakpoints.getByRole('button', { name: '帝王', exact: true }).click();
  await breakpoints.getByRole('button', { name: '少打至少 1 下', exact: true }).click();
  await expect(breakpoints).toContainText('契丹队加 +2 对弓 · 精锐火矛打重骑射');
  await breakpoints.getByRole('button', { name: '全部', exact: true }).first().click();
  await expect(breakpoints).toContainText('骑士');
  await expect(breakpoints.getByRole('link', { name: /5v5/ }).first()).toHaveAttribute('href', /duel\?/);
  await expect(breakpoints.getByRole('link', { name: /属性模拟器/ }).first()).toHaveAttribute('href', /tab=sim/);
});

test('issue 1797 combat: mechanisms expose plain categories, civ atoms and comparison links', async ({ page }) => {
  await openCombat(page);
  const mechanisms = page.locator('#dash-combat-mechanisms');
  await expect(mechanisms).toContainText('高倍克制');
  await expect(mechanisms).toContainText('自带穿甲');
  await expect(mechanisms).toContainText('能挡住「无视护甲」的单位');
  await expect(mechanisms).not.toContainText('combatAbility');
  await expect(mechanisms).not.toContainText('bit 1');
  await expect(mechanisms).not.toContainText('属性 24');
  await expect(mechanisms.getByRole('link', { name: /PK/ }).first()).toHaveAttribute('href', /duel\?/);
});

test('issue 1936 combat: Saxons special insight card keeps finalized copy, nowrap groups, footnote counts and civ link across 1280px and 360px', async ({
  page,
}) => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 360, height: 800 },
  ]) {
    await openCombat(page, viewport);
    const special = page.locator('#dash-combat-special');
    const saxonCard = special.locator('.combat-insight-card').filter({ has: page.locator('h4', { hasText: /^撒克逊人$/ }) });
    await expect(saxonCard).toHaveCount(1);
    await expect(saxonCard.locator('li')).toHaveCount(1);
    await expect(saxonCard.locator('li')).toHaveText([SAXONS_STONE_NOTE]);
    await expectNowrap(saxonCard, /100\s*木/);
    await expectNowrap(saxonCard, /10\s*石/);
    await expectNowrap(saxonCard, /35\s*食/);
    await expect(saxonCard.getByRole('link', { name: '撒克逊人' })).toHaveAttribute('href', '#/civ/Saxons');
    const footnote = special.locator('.combat-footnote');
    await expect(footnote).toContainText('7 个锚点组');
    await expect(footnote).toContainText('10 条去重短句');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('issue 1797 combat: team bonus filters, exclusion copy and mobile cards remain readable', async ({ page }) => {
  await openCombat(page, { width: 390, height: 844 });
  const team = page.locator('#dash-combat-team-bonuses');
  await expect(team).toContainText('已排除纯贸易团队加成');
  await expect(team).toContainText('当前显示');
  await team.getByRole('button', { name: /^侦察与视野优势/ }).click();
  await expect(team).toContainText('侦察');
  await team.getByRole('button', { name: /^全部/ }).click();
  await expect(team).toContainText('1v1 没有队友可贸易');
  await expect(team).not.toContainText('。；');
});
