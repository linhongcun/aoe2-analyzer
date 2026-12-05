import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();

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
