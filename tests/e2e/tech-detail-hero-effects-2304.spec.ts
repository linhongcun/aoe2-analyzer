import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, pickCiv, test, type Page } from './fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function docTop(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
}

async function expectCleanAxe(page: Page, label: string, scope?: string) {
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (scope) builder = builder.include(scope);
  const axe = await builder.analyze();
  expect(
    axe.violations.map((violation) => ({
      id: violation.id,
      nodes: violation.nodes.map((node) => ({ target: node.target, summary: node.failureSummary })),
    })),
    label,
  ).toEqual([]);
}

async function expectNoTinyText(page: Page, label: string) {
  const bad = await page.locator('#tech').evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('*')]
      .filter((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== 'hidden' &&
          style.display !== 'none' &&
          (el.textContent ?? '').trim() !== '' &&
          parseFloat(style.fontSize) < 12
        );
      })
      .map((el) => ({ tag: el.tagName, cls: String(el.className), fontSize: getComputedStyle(el).fontSize, text: (el.textContent ?? '').trim().slice(0, 80) })),
  );
  expect(bad, label).toEqual([]);
}

test('页头效果覆盖、移动三段顺序、窄屏指标与桌面布局边界', async ({ page, openHash }) => {
  await openHash('/tech/202', { ready: '#tech h1', viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.locator('.td-hero-lead-text').first()).toHaveCSS('-webkit-line-clamp', '4');
  await expect(page.locator('#tech-research')).toHaveCSS('padding-left', '16px');
  const lead = page.locator('[data-t="hero-effect-lead"]');
  await expect(lead).toHaveAttribute('data-kind', 'description');
  await expect(lead).toContainText('游戏说明');
  await expect(lead).toContainText('村民采集木材的速度 +20%。');
  const leadBox = await lead.boundingBox();
  expect(leadBox!.y).toBeGreaterThan(100);
  expect(leadBox!.y + leadBox!.height).toBeLessThan(844);

  await expect(page.locator('nav.detail-chapters')).not.toContainText('说明');
  await expect(page.locator('[data-t="effect-mode-badge"]')).toHaveText('文字说明');
  await expect(page.locator('[data-t="effect-text-only"]')).toHaveCount(0);
  await expect(page.locator('[data-t="sidebar-tool-cta"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '查看游戏说明', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '查看游戏说明', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-t="effect-coverage-note"]')).toContainText('DE 188329 · 暂无结构化作用名单');
  await expect(page.locator('#tech-notes')).toHaveCount(1);
  expect(await page.locator('#tech-notes').evaluate((el) => Boolean(el.closest('#tech-research')))).toBe(true);

  const mobileOrder = await page.evaluate(() => {
    const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
    return { research: top('#tech-research'), conditions: top('#tech-conditions'), links: top('#tech-links') };
  });
  expect(mobileOrder.research).toBeLessThan(mobileOrder.conditions);
  expect(mobileOrder.conditions).toBeLessThan(mobileOrder.links);

  const stats = await page.locator('.td-hero-stat').evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect();
      return { text: (el.textContent ?? '').trim(), top: rect.top, bottom: rect.bottom, width: rect.width };
    }),
  );
  expect(stats).toHaveLength(3);
  expect(Math.abs(stats[0]!.top - stats[1]!.top)).toBeLessThanOrEqual(1);
  expect(stats[2]!.top).toBeGreaterThanOrEqual(stats[0]!.bottom);
  expect(stats[2]!.width).toBeGreaterThan(stats[0]!.width + 50);

  await page.getByRole('button', { name: '效果', exact: true }).click();
  await expect(page.locator('#tech-research h2')).toBeFocused();
  const payoffLink = page.locator('[data-t="tech-payoff-link"]');
  await expect(payoffLink).toHaveAttribute('href', '#/eco-payoff?civ=Byzantines&target=202&age=2');
  await payoffLink.click();
  await expect(page).toHaveURL(/#\/eco-payoff\?civ=Byzantines&target=202&age=2/);
  await expect(page.locator('#eco-result-title')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#tech h1')).toContainText('双刃斧');

  const readPositions = async () => ({
    lead: await docTop(page, '[data-t="hero-effect-lead"]'),
    research: await docTop(page, '#tech-research'),
  });
  await openHash('/tech/202', { ready: '#tech h1' });
  const defaultPos = await readPositions();
  for (const route of ['/tech/202?civ=Burmese', '/tech/202?civ=Burgundians', '/tech/202']) {
    await openHash(route, { ready: '#tech h1' });
    const nextPos = await readPositions();
    expect(Math.abs(defaultPos.lead - nextPos.lead), route).toBeLessThanOrEqual(1);
    expect(Math.abs(defaultPos.research - nextPos.research), route).toBeLessThanOrEqual(1);
  }
  await expect(page.locator('[data-t="catalog-building"]')).toHaveAttribute('href', '#/building/562');
  await openHash('/tech/202?civ=Burmese', { ready: '#tech h1' });
  const burmeseBuilding = page.locator('[data-t="catalog-building"]');
  await expect(burmeseBuilding).toHaveAttribute('href', '#/building/562?civ=Burmese');
  await burmeseBuilding.click();
  await expect(page).toHaveURL(/#\/building\/562\?civ=Burmese/);
  await expect(page.locator('#building h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#tech h1')).toContainText('双刃斧');

  for (const width of [901, 960]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('#tech h1')).toBeVisible();
    const narrowOrder = await page.evaluate(() => {
      const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
      return {
        research: top('#tech-research'),
        conditions: top('#tech-conditions'),
        areas: getComputedStyle(document.querySelector('.ds-grid')!).gridTemplateAreas,
      };
    });
    expect(narrowOrder.areas).toBe('none');
    expect(narrowOrder.research).toBeLessThan(narrowOrder.conditions);
    await expect(page.locator('.td-hero-lead-text').first()).toHaveCSS('-webkit-line-clamp', '2');
  }

  for (const width of [961, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('#tech h1')).toBeVisible();
    const desktopOrder = await page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const research = rect('#tech-research');
      const conditions = rect('#tech-conditions');
      return { researchTop: research.top, conditionsTop: conditions.top, researchRight: research.right, conditionsLeft: conditions.left };
    });
    expect(Math.abs(desktopOrder.researchTop - desktopOrder.conditionsTop)).toBeLessThanOrEqual(2);
    expect(desktopOrder.conditionsLeft).toBeGreaterThanOrEqual(desktopOrder.researchRight);
    await expect(page.locator('.td-hero-lead-text').first()).toHaveCSS('-webkit-line-clamp', width === 961 ? '4' : '2');
  }
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '#tech');
});

test.describe('页头图标失败回退', () => {
  test.use({ allowConsoleErrors: true });

  test('页头图标加载失败回退无图列且窄屏零溢出', async ({ page }) => {
    await page.route('**/img/techs/**', (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/tech/202', { waitUntil: 'networkidle' });
    await expect(page.locator('#tech h1')).toBeVisible();
    await expect(page.locator('.dh-hero.no-media')).toBeVisible();
    await expect(page.locator('[data-t="hero-effect-lead"]')).toContainText('村民采集木材的速度 +20%。');
    const geometry = await page.evaluate(() => {
      const title = document.querySelector('#tech h1')!.getBoundingClientRect();
      const lead = document.querySelector('[data-t="hero-effect-lead"]')!.getBoundingClientRect();
      const hero = document.querySelector('.dh-hero-content > .dh-hero-body')!.getBoundingClientRect();
      return {
        titleLeft: title.left,
        leadLeft: lead.left,
        heroLeft: hero.left,
        columns: getComputedStyle(document.querySelector('.dh-hero-content > .dh-hero-body')!).gridTemplateColumns,
      };
    });
    expect(geometry.columns).not.toContain('64px');
    expect(geometry.titleLeft).toBeLessThan(geometry.heroLeft + 20);
    expect(Math.abs(geometry.titleLeft - geometry.leadLeft)).toBeLessThanOrEqual(1);
    await expectNoHorizontalOverflow(page, '无图页头回退');
  });
});

test('长说明限高展开收起、键盘焦点与同科技切文明状态保持', async ({ page, openHash }) => {
  await openHash('/tech/101', { ready: '#tech h1', viewport: { width: 390, height: 844 }, theme: 'light' });
  const leadText = page.locator('.td-hero-lead-text').first();
  const toggle = page.locator('[data-t="hero-effect-toggle"]');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expectUnobscured44Targets(toggle, '展开全文命中区');
  const collapsedHeight = (await leadText.boundingBox())!.height;
  expect(collapsedHeight).toBeLessThanOrEqual(105);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toContainText('收起全文');
  const expandedHeight = (await leadText.boundingBox())!.height;
  expect(expandedHeight).toBeGreaterThan(collapsedHeight + 20);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();

  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await pickCiv(page, '#affciv', 'Chinese');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect((await leadText.boundingBox())!.height).toBeGreaterThan(collapsedHeight + 20);

  await openHash('/tech/316', { ready: '#tech h1', viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="hero-effect-lead"]')).toContainText('僧侣可以招降敌人的攻城武器和建筑');
  await expect(page.locator('[data-t="hero-effect-lead"]')).not.toContainText('详见游戏说明');
  await expect(page.locator('#tech-research')).toContainText('僧侣可以招降敌人的攻城武器和建筑');
});

test('扳指近似、间谍资料边界与中型战船空结构化名单保持诚实', async ({ page, openHash }) => {
  await openHash('/tech/437', { ready: '#tech h1', viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.locator('[data-t="hero-effect-lead"]')).toHaveAttribute('data-kind', 'approximate');
  await expect(page.locator('.td-hero-source').first()).toHaveText('游戏内说明（近似）');
  await expect(page.locator('[data-t="hero-effect-lead"]')).toContainText('弓兵单位的攻击速度 +15%。');
  await expect(page.locator('[data-t="hero-effect-lead"]')).toContainText('精确攻击间隔以「效果与依据」中的系数为准。');
  const approximateRegion = page.getByRole('region', { name: '游戏内说明（近似）' });
  await expect(approximateRegion).toHaveCount(1);
  await expect(approximateRegion).toContainText('上方百分比为游戏内近似说明');

  await openHash('/tech/408', { ready: '#tech h1', viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="hero-effect-lead"]')).toHaveAttribute('data-kind', 'boundary');
  await expect(page.locator('.td-hero-source').first()).toHaveText('游戏说明 · 资料边界');
  await expect(page.locator('[data-t="hero-effect-lead"]')).toContainText('间谍按敌方村民人数计费，叛徒按模式单独计费。');
  await expect(page.locator('[data-t="hero-effect-lead"]')).not.toContainText('村民需');
  await expect(page.locator('[data-t="spies-dynamic-note"]')).toBeVisible();
  const truncated = page.locator('[data-t="spies-truncated-source"]');
  await expect(truncated).not.toHaveAttribute('open', '');
  const summary = truncated.locator('summary');
  await expectUnobscured44Targets(summary, '残缺原文命中区');
  await summary.click();
  await expect(truncated).toHaveAttribute('open', '');
  await expect(page.locator('.td-truncated-warning')).toContainText('当前版本的中英文原文均有截断');
  await expect(truncated).toContainText('村民需');

  await openHash('/tech/34', { ready: '#tech h1', viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="hero-effect-lead"]')).toContainText('升级箭船、火攻箭船和巨舰');
  await expect(page.locator('[data-t="effect-summary"]')).toHaveCount(0);
  await expect(page.locator('[data-t="effect-mode-badge"]')).toHaveText('文字说明');
});

test('旧说明深链在合并页指向首个效果卡，在结构化页保持独立说明章节', async ({ page, openHash }) => {
  await openHash('/tech/102?tab=notes', { ready: '#tech h1', viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.locator('[data-t="tech-query-errors"]')).toHaveCount(0);
  await expect(page.locator('#tech-notes')).toHaveCount(1);
  expect(await page.locator('#tech-notes').evaluate((el) => Boolean(el.closest('#tech-research')))).toBe(true);
  await page.waitForFunction(() => window.scrollY > 500);
  await expect(page.locator('nav.detail-chapters [aria-current="location"]')).toHaveText('效果');
  const descLink = page.locator('#tech-notes p.desc a', { hasText: '封建时代' }).first();
  await expect(descLink).toBeVisible();
  const adjacency = await descLink.evaluate((link) => {
    const desc = link.closest('p.desc');
    const next = desc?.nextElementSibling;
    return { nextIsKicker: next?.classList.contains('td-kicker') ?? false, nextLang: next?.getAttribute('lang') ?? '' };
  });
  expect(adjacency).toEqual({ nextIsKicker: true, nextLang: 'en' });

  await openHash('/tech/202?tab=notes', { ready: '#tech h1', viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="tech-query-errors"]')).toHaveCount(0);
  await page.waitForFunction(() => window.scrollY > 300);
  expect(await page.locator('#tech-notes').evaluate((el) => Boolean(el.closest('#tech-research')))).toBe(true);
  await expect(page.locator('nav.detail-chapters [aria-current="location"]')).toHaveText('效果');

  await openHash('/tech/435?tab=notes', { ready: '#tech h1', viewport: { width: 390, height: 844 } });
  await expect(page.locator('nav.detail-chapters')).toContainText('说明');
  expect(await page.locator('#tech-notes').evaluate((el) => Boolean(el.closest('#tech-research')))).toBe(false);
  await page.waitForFunction(() => window.scrollY > 1500);
  await expect(page.locator('nav.detail-chapters [aria-current="location"]')).toHaveText('说明');
});

test('局部预览样本说明先出现且徽标与底注诚实', async ({ page, openHash }) => {
  for (const sample of [
    { id: 625, target: '#tech-cost-changes', text: '生产民兵系消耗额外食物，而不消耗黄金。' },
    { id: 834, target: '#tech-population-changes', text: '村民和僧侣所占人口空间 -10%。' },
  ] as const) {
    await openHash(`/tech/${sample.id}`, { ready: '#tech h1', viewport: { width: 390, height: 844 }, theme: 'light' });
    await expect(page.locator('[data-t="hero-effect-lead"]')).toContainText(sample.text);
    await expect(page.locator('[data-t="effect-mode-badge"]')).toHaveText('局部预览');
    await expect(page.locator('[data-t="effect-coverage-note"]')).toContainText('DE 188329 · 仅展示部分样本');
    await expect(page.locator('nav.detail-chapters')).not.toContainText('说明');
    const order = await page.evaluate(
      ([target]) => {
        const notes = document.querySelector('#tech-notes')!.getBoundingClientRect();
        const next = document.querySelector(target)!.getBoundingClientRect();
        return { notesBottom: notes.bottom, nextTop: next.top, inResearch: Boolean(document.querySelector('#tech-notes')!.closest('#tech-research')) };
      },
      [sample.target] as const,
    );
    expect(order.inResearch).toBe(true);
    expect(order.notesBottom).toBeLessThanOrEqual(order.nextTop);
  }
});

test('代表科技全页无障碍、零溢出、字号与交互热区在宽高主题组合下达标', async ({ page, openHash }) => {
  for (const sample of [
    { route: '/tech/202', width: 360, height: 800, theme: 'light' },
    { route: '/tech/101', width: 390, height: 844, theme: 'dark' },
    { route: '/tech/408', width: 930, height: 844, theme: 'light' },
    { route: '/tech/437', width: 1280, height: 900, theme: 'dark' },
    { route: '/tech/34', width: 1280, height: 900, theme: 'light' },
  ] as const) {
    await openHash(sample.route, { ready: '#tech h1', viewport: { width: sample.width, height: sample.height }, theme: sample.theme });
    const leadBox = await page.locator('[data-t="hero-effect-lead"]').boundingBox();
    expect(leadBox!.y).toBeGreaterThan(80);
    expect(leadBox!.y + leadBox!.height).toBeLessThan(sample.height);
    await expectNoHorizontalOverflow(page, `${sample.route} ${sample.width} ${sample.theme}`);
    await expectNoTinyText(page, `${sample.route} ${sample.width} ${sample.theme}`);
    await expectNoWrappedNums(page, '#tech', `${sample.route} ${sample.width} ${sample.theme}`);
    await expectCleanAxe(page, `${sample.route} ${sample.width} ${sample.theme} detail`, '#tech');
    if (sample.width !== 930) await expectCleanAxe(page, `${sample.route} ${sample.width} ${sample.theme} full page`);
  }
});
