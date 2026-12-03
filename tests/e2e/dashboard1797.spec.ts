import AxeBuilder from '@axe-core/playwright';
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

async function openThemed(page: Page, route: string, viewport: { width: number; height: number }, theme: 'light' | 'dark') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test('issue 1797 combat dashboard lazy chunk gate: default windows keeps combat and heavy core data cold', async ({ page }) => {
  const jsRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/assets/') && request.url().endsWith('.js')) jsRequests.push(request.url());
  });
  await openThemed(page, '/dashboard', { width: 1280, height: 800 }, 'light');
  await expect(page.locator('#dash-scissors')).toContainText('孟加拉');
  expect(jsRequests.some((url) => url.includes('CombatView'))).toBe(false);
  expect(jsRequests.some((url) => url.includes('EconomyView'))).toBe(false);
  expect(jsRequests.some((url) => url.includes('core-'))).toBe(false);
  expect(jsRequests.some((url) => url.includes('trees-'))).toBe(false);
  expect(jsRequests.some((url) => url.includes('bonusUsage'))).toBe(false);

  await page.getByRole('tab', { name: '战斗断点与团队红利', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=combat$/);
  await expect(page.locator('[data-testid="combat-breakpoints"]')).toBeVisible();
  await expect.poll(() => jsRequests.some((url) => url.includes('CombatView'))).toBe(true);
  await expect.poll(() => jsRequests.some((url) => url.includes('core-'))).toBe(true);
  await expect.poll(() => jsRequests.some((url) => url.includes('trees-'))).toBe(true);
  await expect.poll(() => jsRequests.some((url) => url.includes('bonusUsage'))).toBe(true);
});

test('issue 1797 combat dashboard renders all three boards with locked counts, links and interactive filters', async ({ page }) => {
  await openThemed(page, '/dashboard?tab=combat', { width: 1280, height: 800 }, 'light');
  await expect(page.getByRole('tab', { name: '战斗断点与团队红利', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.dash-head-desc')).toContainText('关键击杀阈值断点');
  await expect(page.locator('.dash-scope-banner')).toContainText('零手写结果表与主观胜率评分');
  await expect(page.locator('nav.mainnav [aria-current="page"]')).toHaveCount(1);

  const breakpoints = page.locator('[data-testid="combat-breakpoints"]');
  await expect(breakpoints.locator('.combat-breakpoint-card')).toHaveCount(8);
  await expect(breakpoints).toContainText('单挑击杀次数只是单体/单轮命中阈值');
  await expect(breakpoints).toContainText('近战必中，两口径一致。');
  await expect(breakpoints).toContainText('23.2 点');
  await expect(breakpoints.locator('[data-breakpoint-id="knight-crossbow-no-cross"]')).toContainText('未跨档');
  await expect(breakpoints.locator('[data-breakpoint-id="sicilians-bdr-cavalier"]')).toContainText('减伤抬档');
  await expect(breakpoints.locator('[data-breakpoint-id="knight-forge"] a').first()).toHaveAttribute('href', '#/duel?a=38.Huns.3.67&b=38.Persians.3.&m=1');
  await expect(breakpoints.locator('[data-breakpoint-id="lithuanians-relic-knight"] a').first()).toHaveAttribute('href', '#/duel?a=38.Lithuanians.3.&b=38.Persians.3.&m=1&ra=2');
  await expect(breakpoints.locator('[data-breakpoint-id="sicilians-bdr-cavalier"]').getByRole('link', { name: '属性模拟器', exact: true })).toHaveAttribute('href', /#\/unit\/283\/Sicilians\/4\/[\d,]+\?tab=sim$/);

  await breakpoints.getByRole('button', { name: '封建', exact: true }).click();
  await expect(breakpoints.locator('.combat-breakpoint-card')).toHaveCount(2);
  await expect(breakpoints.locator('[data-breakpoint-id="loom-villager-defense"]')).toBeVisible();
  await breakpoints.getByRole('button', { name: '全部', exact: true }).first().click();
  await expect(breakpoints.locator('.combat-breakpoint-card')).toHaveCount(8);

  const counters = page.locator('#dash-combat-counters');
  await expect(counters.locator('.combat-table tbody tr')).toHaveCount(14);
  await counters.getByRole('button', { name: /展开全部 25 条/ }).click();
  await expect(counters.locator('.combat-table tbody tr')).toHaveCount(25);
  await expect(counters).toContainText('20.0×');
  await expect(counters).toContainText('胡斯派战车');

  const negative = page.locator('#dash-combat-negative-armor');
  await expect(negative.locator('.combat-unit-chip')).toHaveCount(6);
  await negative.getByRole('button', { name: /任意类别负甲/ }).click();
  await expect(negative).toContainText('骑乘减伤 (12)');
  await expect(negative).toContainText('骑射手 (4)');
  await expect(negative.locator('.combat-unit-chip')).toHaveCount(22);

  const special = page.locator('#dash-combat-special');
  await expect(special).toContainText('西西里额外伤害减免');
  await expect(special).toContainText('孟加拉额外伤害减免');
  await expect(special).toContainText('53 个单位');
  await expect(special).toContainText('主箭 1 伤');
  await expect(special).toContainText('7 个锚点组');
  await expect(special).toContainText('10 条去重短句');

  const team = page.locator('[data-testid="combat-team-bonuses"]');
  await expect(team).toContainText('54/56');
  await expect(team).toContainText('已排除纯贸易团队加成：孟加拉、西班牙');
  await expect(team).toContainText('已计入 27');
  await expect(team.locator('[data-team-civ]')).toHaveCount(12);
  await team.getByRole('button', { name: /展开全部 54 条/ }).click();
  await expect(team.locator('[data-team-civ]')).toHaveCount(54);
  await expect(team.locator('[data-team-civ="Persians"]').getByRole('link', { name: '团队加成证据', exact: true })).toHaveAttribute('href', '#/civ/Persians/bonus/team');
  await team.getByPlaceholder('例如：视野、波斯、水图').fill('水图');
  await expect(team.locator('[data-team-civ]')).toHaveCount(5);
  await expect(team.locator('[data-team-civ="Sicilians"]')).toContainText('兼含视野');
});


test('issue 1797 combat dashboard URL isolation and browser history stay canonical', async ({ page }) => {
  await openThemed(page, '/dashboard?theater=naval', { width: 1280, height: 800 }, 'light');
  await expect(page.locator('#dash-naval')).toBeVisible();
  await page.getByRole('tab', { name: '战斗断点与团队红利', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=combat$/);
  await expect(page.locator('[data-testid="combat-breakpoints"]')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/#\/dashboard\?theater=naval$/);
  await expect(page.locator('#dash-naval')).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/#\/dashboard\?tab=combat$/);
  await expect(page.locator('[data-testid="combat-breakpoints"]')).toBeVisible();

  await page.goto('./#/dashboard?tab=combat&theater=naval');
  await expect(page).toHaveURL(/#\/dashboard\?tab=combat$/);
  await expect(page.locator('nav.mainnav [aria-current="page"]')).toHaveCount(1);
});

test('issue 1797 combat dashboard real click-through validation closes the loop to duel simulator and bonus evidence', async ({ page }) => {
  await openThemed(page, '/dashboard?tab=combat', { width: 1280, height: 800 }, 'light');
  const relicCard = page.locator('[data-breakpoint-id="lithuanians-relic-knight"]');
  await relicCard.getByRole('link', { name: 'PK 1v1', exact: true }).click();
  await expect(page).toHaveURL(/#\/duel\?a=38\.Lithuanians\.3\.&b=38\.Persians\.3\.&m=1&ra=2$/);
  await expect(page.locator('body')).toContainText('圣物');
  await expect(page.locator('body')).toContainText('10');

  await page.goto('./#/dashboard?tab=combat');
  const chemistryCard = page.locator('[data-breakpoint-id="bohemians-chemistry-crossbow"]');
  await chemistryCard.getByRole('link', { name: '属性模拟器', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/24\/Bohemians\/3\/199,200,47\?tab=sim$/);
  await expect(page.locator('body')).toContainText('化学');
  expect(await page.locator('a[href*="simulator?"]').count()).toBe(0);
  expect(await page.locator('a[href*="team-bonuses"]').count()).toBe(0);

  await page.goto('./#/dashboard?tab=combat');
  const persianCard = page.locator('[data-breakpoint-id="persian-team-knight-crossbow"]');
  await persianCard.getByRole('link', { name: '加成证据', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Persians\/bonus\/team$/);
  await expect(page.locator('body')).toContainText('团队加成');
  await expect(page.locator('body')).toContainText('弓兵');
});

test('issue 1797 combat dashboard core chunk failure renders isolated error and retry restores the complete view', async ({ page }) => {
  const abortCore = (route: import('@playwright/test').Route) => route.abort();
  await page.route(/\/assets\/core-[^/]+\.js$/, abortCore);
  await openThemed(page, '/dashboard?tab=combat', { width: 1280, height: 800 }, 'light');
  const errorCard = page.locator('.combat-load-error');
  await expect(errorCard).toContainText('战斗目录数据加载失败', { timeout: 12000 });
  await expect(page.locator('[data-testid="combat-breakpoints"]')).toHaveCount(0);

  await page.unroute(/\/assets\/core-[^/]+\.js$/, abortCore);
  await errorCard.getByRole('button', { name: '重新加载当前视图', exact: true }).click();
  await expect(page.locator('[data-testid="combat-breakpoints"]')).toBeVisible({ timeout: 12000 });
  await expect(page.locator('.combat-breakpoint-card')).toHaveCount(8);
  errors.get(page)?.splice(0);
});

test('issue 1797 combat dashboard mobile cards, anchor jump and theme toggle remain usable', async ({ page }) => {
  await openThemed(page, '/dashboard?tab=combat', { width: 390, height: 844 }, 'dark');
  await expect(page.locator('[data-testid="combat-breakpoints"]')).toBeVisible();
  await expect(page.locator('.combat-table-wrap')).toBeHidden();
  await expect(page.locator('#dash-combat-counters .combat-mobile-list .combat-mini-card')).toHaveCount(8);
  await page.getByRole('button', { name: /展开全部 25 条/ }).click();
  await expect(page.locator('#dash-combat-counters .combat-mobile-list .combat-mini-card')).toHaveCount(25);
  await page.getByRole('button', { name: /收起至默认视图/ }).click();
  await expect(page.locator('#dash-combat-counters .combat-mobile-list .combat-mini-card')).toHaveCount(8);
  await page.getByRole('button', { name: '03 团队红利', exact: true }).click();
  await expect(page.locator('[data-testid="combat-team-bonuses"]')).toBeInViewport();
  await expect(page.locator('[data-testid="combat-team-bonuses"] [data-team-civ]')).toHaveCount(12);
  await expect(page.locator('.combat-breakpoint-card').first().getByRole('link', { name: 'PK 1v1', exact: true })).toBeVisible();
  const combatActions = page.locator('[data-testid="dashboard-combat-view"] .combat-action');
  const actionCount = await combatActions.count();
  expect(actionCount).toBeGreaterThan(0);
  let visibleActionCount = 0;
  for (let index = 0; index < actionCount; index += 1) {
    const box = await combatActions.nth(index).boundingBox();
    if (!box) continue;
    visibleActionCount += 1;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(visibleActionCount).toBeGreaterThan(0);
});

test('issue 1797 combat dashboard four widths, both themes, contrast and numeric nowrap audit', async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 960, height: 800 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openThemed(page, '/dashboard?tab=combat', viewport, theme);
      await expect(page.locator('[data-testid="combat-team-bonuses"]')).toBeVisible();
      const audit = await page.evaluate(() => {
        const visible = [...document.querySelectorAll('body *')].filter((el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
        });
        const fontSizes = visible.flatMap((el) => ((el.textContent ?? '').trim() ? [Number.parseFloat(getComputedStyle(el).fontSize)] : []));
        const nowrapBad = [...document.querySelectorAll('.nw')].filter((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1;
        }).length;
        return {
          overflow: document.documentElement.scrollWidth > innerWidth,
          minFont: Math.min(...fontSizes),
          nowrapBad,
          brokenImages: [...document.images].filter((img) => img.complete && img.naturalWidth === 0).length,
          currentNav: document.querySelectorAll('nav.mainnav [aria-current="page"]').length,
        };
      });
      expect(audit, `${viewport.width} ${theme}`).toMatchObject({ overflow: false, nowrapBad: 0, brokenImages: 0, currentNav: 1 });
      expect(audit.minFont).toBeGreaterThanOrEqual(12);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.filter((violation) => violation.id === 'color-contrast'), `${viewport.width} ${theme}`).toEqual([]);
    }
  }
});
