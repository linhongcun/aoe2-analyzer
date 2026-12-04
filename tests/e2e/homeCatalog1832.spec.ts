import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TOOLS = [
  { group: 'combat', name: '单位 PK', href: '#/duel' },
  { group: 'combat', name: '科技模拟器', href: '#/simulator' },
  { group: 'combat', name: '攻城拆建筑', href: '#/siege' },
  { group: 'combat', name: '驻军回血', href: '#/garrison-healing' },
  { group: 'economy', name: '生产与费用', href: '#/production' },
  { group: 'economy', name: '经济科技收益', href: '#/eco-payoff' },
  { group: 'economy', name: '开局流程', href: '#/builds' },
  { group: 'economy', name: '多人施工', href: '#/construction' },
  { group: 'economy', name: '圣物收益', href: '#/relic-income' },
  { group: 'economy', name: '市场买卖', href: '#/market' },
  { group: 'reference', name: '文明对比', href: '#/compare' },
  { group: 'reference', name: '1v1 数据看板', href: '#/dashboard' },
  { group: 'reference', name: '文明', href: '#/civs' },
  { group: 'reference', name: '单位', href: '#/units' },
  { group: 'reference', name: '建筑', href: '#/buildings' },
  { group: 'reference', name: '科技', href: '#/techs' },
  { group: 'reference', name: '地图', href: '#/maps' },
  { group: 'reference', name: '文明加成', href: '#/bonuses' },
] as const;

const STATES = [
  { key: 'all', group: '', title: '', count: 18, maxDistance: 64 },
  { key: 'combat', group: 'combat', title: '战斗模拟', count: 4, maxDistance: 28 },
  { key: 'economy', group: 'economy', title: '经济与建造', count: 6, maxDistance: 56 },
  { key: 'reference', group: 'reference', title: '资料与对比', count: 8, maxDistance: 28 },
] as const;

type StateKey = (typeof STATES)[number]['key'];

async function openHome(page: Page, viewport: { width: number; height: number }, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize(viewport);
  await page.goto('./#/');
  const storedTheme = await page.evaluate(() => localStorage.getItem('aoe2-theme'));
  if (storedTheme !== theme) {
    await page.evaluate((value) => {
      localStorage.setItem('aoe2-theme', value);
      document.documentElement.dataset.theme = value;
    }, theme);
  }
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('[data-testid="home-catalog"] .home-card')).toHaveCount(18);
  await page.evaluate(async () => {
    if ('fonts' in document) await document.fonts.ready;
  });
}

async function selectTab(page: Page, key: StateKey) {
  await page.locator(`#home-tab-${key}`).click();
  const state = STATES.find((item) => item.key === key)!;
  await expect(page.locator('[data-testid="home-catalog"] .home-card')).toHaveCount(state.count);
}

function expectedNames(key: StateKey): string[] {
  const state = STATES.find((item) => item.key === key)!;
  return TOOLS.filter((tool) => key === 'all' || tool.group === state.group).map((tool) => tool.name);
}

test('issue 1832 四态筛选、条件化组头、无障碍层级与 18 项落点保真', async ({ page }) => {
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await openHome(page, viewport);
    const catalog = page.locator('[data-testid="home-catalog"]');

    for (const state of STATES) {
      await selectTab(page, state.key);
      await expect(catalog.locator('.home-group-desc')).toHaveCount(0);
      await expect(catalog.locator('.home-group-head')).toHaveCount(state.key === 'all' ? 3 : 0);
      await expect(catalog.locator('.home-group-count')).toHaveCount(state.key === 'all' ? 3 : 0);
      await expect(catalog.locator('.home-group .sr-only')).toHaveCount(state.key === 'all' ? 0 : 1);
      await expect(catalog.locator('.home-card .home-tool-name')).toHaveText(expectedNames(state.key));

      if (state.key !== 'all') {
        const region = page.getByRole('region', { name: state.title, exact: true });
        await expect(region).toHaveCount(1);
        await expect(region.locator('h3.sr-only')).toHaveText(state.title);
      }
      if (state.key === 'economy') {
        await expect(catalog.locator('.home-subgroup-title')).toHaveText(['产能与开局 · 3 项', '建造与金流 · 3 项']);
      }

      const headingLevels = await page
        .locator('.home-catalog-wrap')
        .evaluate((root) => [...root.querySelectorAll('h2, h3, h4')].map((heading) => Number(heading.tagName.slice(1))));
      expect(headingLevels[0], `${viewport.width} ${state.key} first heading`).toBe(2);
      expect(headingLevels[1], `${viewport.width} ${state.key} second heading`).toBe(3);
      for (const [index, level] of headingLevels.entries()) {
        if (index > 0) expect(level, `${viewport.width} ${state.key} heading order`).toBeLessThanOrEqual(headingLevels[index - 1]! + 1);
      }
    }

    await selectTab(page, 'all');
    const hrefs = await catalog.locator('.home-card').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')));
    expect(hrefs, `${viewport.width} href order`).toEqual(TOOLS.map((tool) => tool.href));
    for (const retired of ['/matchup', '/team-bonuses', '/trade-income', '/team-fit', '/team-plan', '/ladder', '/match-review', '/campaigns']) {
      await expect(catalog.locator(`a[href="${retired}"]`)).toHaveCount(0);
    }

    await catalog.getByRole('link', { name: /生产与费用/ }).click();
    await expect(page).toHaveURL(/#\/production$/);
    await expect(page.getByRole('heading', { level: 1, name: '持续生产', exact: true })).toBeVisible();
    await expect(page.locator('#production-summary-title')).toHaveText('村民配置摘要');
  }
});

test('issue 1832 四宽双主题四态几何、单层边界、长说明零截断与 WCAG AA', async ({ page }) => {
  test.setTimeout(360_000);
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 960, height: 800 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ]) {
      await openHome(page, viewport, theme);
      for (const state of STATES) {
        await selectTab(page, state.key);
        const label = `${theme} ${viewport.width}x${viewport.height} ${state.key}`;
        const report = await page.locator('.home-catalog-wrap').evaluate((root) => {
          const tabs = root.querySelector<HTMLElement>('.home-tabs');
          const firstCard = root.querySelector<HTMLElement>('.home-card');
          if (!tabs || !firstCard) throw new Error('missing tabs or first card');
          const groups = [...root.querySelectorAll<HTMLElement>('.home-group')].map((group) => {
            const style = getComputedStyle(group);
            return {
              position: style.position,
              paddingTop: parseFloat(style.paddingTop),
              borderTopWidth: style.borderTopWidth,
              borderRightWidth: style.borderRightWidth,
              borderBottomWidth: style.borderBottomWidth,
              borderLeftWidth: style.borderLeftWidth,
              backgroundColor: style.backgroundColor,
              boxShadow: style.boxShadow,
            };
          });
          const cards = [...root.querySelectorAll<HTMLElement>('.home-card')].map((card) => {
            const style = getComputedStyle(card);
            const rect = card.getBoundingClientRect();
            return {
              width: rect.width,
              height: rect.height,
              paddingTop: parseFloat(style.paddingTop),
              paddingBottom: parseFloat(style.paddingBottom),
              paddingLeft: parseFloat(style.paddingLeft),
              paddingRight: parseFloat(style.paddingRight),
              borderWidth: style.borderTopWidth,
              borderRadius: style.borderTopLeftRadius,
              boxShadow: style.boxShadow,
              overflowX: card.scrollWidth > card.clientWidth + 1.5,
              overflowY: card.scrollHeight > card.clientHeight + 1.5,
            };
          });
          const abouts = [...root.querySelectorAll<HTMLElement>('.home-card')].map((card) => {
            const about = card.querySelector<HTMLElement>('.home-tool-about');
            if (!about) throw new Error('missing tool about');
            const style = getComputedStyle(about);
            return {
              name: card.querySelector('.home-tool-name span:last-child')?.textContent?.trim() ?? '',
              text: about.textContent?.trim() ?? '',
              lineClamp: style.getPropertyValue('-webkit-line-clamp') || (style as unknown as { webkitLineClamp?: string }).webkitLineClamp || '',
              overflow: style.overflow,
              textWrap: style.getPropertyValue('text-wrap'),
              scrollHeight: about.scrollHeight,
              clientHeight: about.clientHeight,
              scrollWidth: about.scrollWidth,
              clientWidth: about.clientWidth,
            };
          });
          const textElements = [...root.querySelectorAll<HTMLElement>('*')].filter((element) =>
            [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())),
          );
          const controls = [...root.querySelectorAll<HTMLElement>('[role="tab"], .home-card')].map((element) => {
            const rect = element.getBoundingClientRect();
            return { width: rect.width, height: rect.height };
          });
          const list = root.querySelector<HTMLElement>('.home-tool-list');
          if (!list) throw new Error('missing tool list');
          const listStyle = getComputedStyle(list);
          return {
            distance: firstCard.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom,
            groups,
            cards,
            abouts,
            minFontSize: Math.min(...textElements.map((element) => parseFloat(getComputedStyle(element).fontSize))),
            nowrapBad: [...root.querySelectorAll<HTMLElement>('.nw')].filter((element) => {
              const style = getComputedStyle(element);
              const range = document.createRange();
              range.selectNodeContents(element);
              const lineTops: number[] = [];
              for (const rect of range.getClientRects()) {
                if (!lineTops.some((top) => Math.abs(top - rect.top) <= 2)) lineTops.push(rect.top);
              }
              return style.whiteSpace !== 'nowrap' || lineTops.length > 1;
            }).length,
            controls,
            rowGap: parseFloat(listStyle.rowGap),
            columnGap: parseFloat(listStyle.columnGap),
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });

        expect(report.distance, label).toBeLessThanOrEqual(state.maxDistance);
        expect(report.horizontalOverflow, label).toBe(false);
        expect(report.minFontSize, label).toBeGreaterThanOrEqual(12);
        expect(report.nowrapBad, label).toBe(0);
        expect(report.rowGap, label).toBeGreaterThanOrEqual(12);
        expect(report.columnGap, label).toBeGreaterThanOrEqual(12);
        expect(
          report.controls.every((control) => control.width >= 44 && control.height >= 44),
          label,
        ).toBe(true);

        expect(report.groups, label).toHaveLength(state.key === 'all' ? 3 : 1);
        for (const [index, group] of report.groups.entries()) {
          expect(group.position, label).toBe('relative');
          expect(group.borderRightWidth, label).toBe('0px');
          expect(group.borderBottomWidth, label).toBe('0px');
          expect(group.borderLeftWidth, label).toBe('0px');
          expect(group.backgroundColor, label).toBe('rgba(0, 0, 0, 0)');
          expect(group.boxShadow, label).toBe('none');
          expect(group.borderTopWidth, label).toBe(state.key === 'all' && index > 0 ? '1px' : '0px');
          if (state.key === 'all' && index > 0) expect(group.paddingTop, label).toBeGreaterThanOrEqual(20);
        }

        expect(report.cards, label).toHaveLength(state.count);
        for (const card of report.cards) {
          expect(card.paddingTop, label).toBeGreaterThanOrEqual(14);
          expect(card.paddingBottom, label).toBeGreaterThanOrEqual(14);
          expect(card.paddingLeft, label).toBeGreaterThanOrEqual(14);
          expect(card.paddingRight, label).toBeGreaterThanOrEqual(14);
          expect(card.borderWidth, label).toBe('1px');
          expect(card.borderRadius, label).toBe('6px');
          expect(card.boxShadow, label).toBe('none');
          expect(card.overflowX, label).toBe(false);
          expect(card.overflowY, label).toBe(false);
        }

        expect(report.abouts, label).toHaveLength(state.count);
        for (const about of report.abouts) {
          expect(about.lineClamp, `${label} ${about.name}`).toBe('none');
          expect(about.overflow, `${label} ${about.name}`).toBe('visible');
          expect(about.textWrap, `${label} ${about.name}`).toBe('pretty');
          expect(about.scrollHeight, `${label} ${about.name}`).toBeLessThanOrEqual(about.clientHeight + 1.5);
          expect(about.scrollWidth, `${label} ${about.name}`).toBeLessThanOrEqual(about.clientWidth + 1.5);
        }
        const dashboard = report.abouts.find((about) => about.name === '1v1 数据看板');
        const production = report.abouts.find((about) => about.name === '生产与费用');
        const units = report.abouts.find((about) => about.name === '单位');
        if (state.key === 'all' || state.key === 'reference') {
          expect(dashboard?.text.endsWith('实战冷知识'), label).toBe(true);
          expect(units?.text.endsWith('升级路线'), label).toBe(true);
        }
        if (state.key === 'all' || state.key === 'economy') expect(production?.text.endsWith('阵容新增费用'), label).toBe(true);

        const axe = await new AxeBuilder({ page }).include('.home-catalog-wrap').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(axe.violations, label).toEqual([]);
      }
    }
  }
});

test('issue 1832 真实键盘导航、焦点环零裁切、悬停态与减弱动态', async ({ page }) => {
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await openHome(page, viewport);
    const economyTab = page.locator('#home-tab-economy');
    const productionCard = page.locator('[data-testid="home-catalog"] a[href="#/production"]');

    if (viewport.width === 1280) {
      const before = await productionCard.evaluate((element) => {
        const style = getComputedStyle(element);
        return { borderColor: style.borderColor, backgroundColor: style.backgroundColor };
      });
      await productionCard.hover();
      await expect
        .poll(async () =>
          productionCard.evaluate((element) => {
            const style = getComputedStyle(element);
            return `${style.borderColor}|${style.backgroundColor}`;
          }),
        )
        .not.toBe(`${before.borderColor}|${before.backgroundColor}`);
      await page.mouse.move(0, 0);
    }

    await page.locator('#home-tab-all').focus();
    await page.keyboard.press('End');
    await expect(page.locator('#home-tab-reference')).toBeFocused();
    await expect(page.locator('#home-tab-reference')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(economyTab).toBeFocused();
    await expect(economyTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(page.locator('#home-tab-all')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(economyTab).toBeFocused();
    await expect(economyTab).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('Tab');
    await expect(productionCard).toBeFocused();
    const focusReport = await productionCard.evaluate((element) => {
      const style = getComputedStyle(element);
      const clippedAncestors: string[] = [];
      let current = element.parentElement;
      while (current) {
        const ancestorStyle = getComputedStyle(current);
        if (ancestorStyle.overflow !== 'visible' || ancestorStyle.overflowX !== 'visible' || ancestorStyle.overflowY !== 'visible') {
          clippedAncestors.push(`${current.tagName.toLowerCase()}.${current.className}`);
        }
        current = current.parentElement;
      }
      return {
        outlineWidth: style.outlineWidth,
        outlineStyle: style.outlineStyle,
        outlineOffset: style.outlineOffset,
        clippedAncestors,
      };
    });
    expect(focusReport.outlineWidth).toBe('2px');
    expect(focusReport.outlineStyle).toBe('solid');
    expect(focusReport.outlineOffset).toBe('3px');
    expect(focusReport.clippedAncestors).toEqual([]);

    await page.keyboard.press('Shift+Tab');
    await expect(economyTab).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(productionCard).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/production$/);
    await expect(page.getByRole('heading', { level: 1, name: '持续生产', exact: true })).toBeVisible();
    await expect(page.locator('#production-summary-title')).toHaveText('村民配置摘要');

    await page.goto('./#/');
    await expect(page.locator('[data-testid="home-catalog"] .home-card')).toHaveCount(18);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const duration = await productionCard.evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration));
    expect(duration).toBeLessThanOrEqual(0.01);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
});
