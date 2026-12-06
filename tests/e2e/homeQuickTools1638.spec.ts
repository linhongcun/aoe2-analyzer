import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const CORE = [
  {
    key: 'civs',
    label: '文明',
    action: '浏览文明',
    href: '#/civs',
    desc: '查文明加成、特色单位和科技',
  },
  {
    key: 'units',
    label: '单位',
    action: '查阅单位',
    href: '#/units',
    desc: '查属性、克制和升级路线',
  },
  {
    key: 'production',
    label: '生产与费用',
    action: '开始核算',
    href: '#/production',
    desc: '算持续生产开销和训练总价',
  },
  {
    key: 'compare',
    label: '文明对比',
    action: '开始对比',
    href: '#/compare',
    desc: '对照文明差异、开局与陆海能力',
  },
] as const;

const WIDTH_CASES = [
  { width: 1280, height: 800, columns: 4, rows: 1, descLines: 1 },
  { width: 960, height: 900, columns: 2, rows: 2, descLines: 1 },
  { width: 390, height: 844, columns: 2, rows: 2, descLines: 2 },
  { width: 360, height: 844, columns: 1, rows: 4, descLines: 1 },
] as const;

async function openHome(page: Page, width = 1280, theme: 'light' | 'dark' = 'light', height = 800) {
  await page.setViewportSize({ width, height });
  await page.goto('./#/');
  await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.reload();
  await expect(page.locator('#home .home-core-card')).toHaveCount(4);
  await page.evaluate(async () => {
    if ('fonts' in document) await document.fonts.ready;
  });
}

async function readSearchOptions(dialog: Locator) {
  return dialog.locator('[role="option"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      title: node.querySelector('.cmdk-t b')?.textContent?.trim() ?? '',
      note: node.querySelector('.cmdk-t .note')?.textContent?.trim() ?? '',
    })),
  );
}

async function expectLanding(page: Page, key: (typeof CORE)[number]['key']) {
  if (key === 'civs') {
    await expect(page).toHaveURL(/#\/civs$/);
    await expect(page.locator('#list')).toBeVisible();
    await expect(page.locator('#list h1')).toHaveText('文明');
  } else if (key === 'units') {
    await expect(page).toHaveURL(/#\/units$/);
    await expect(page.locator('#units')).toBeVisible();
    await expect(page.locator('#ucnt')).toHaveText(/^\d+ \/ \d+$/);
    await expect(page.locator('#units')).toContainText('个单位系列');
  } else if (key === 'production') {
    await expect(page).toHaveURL(/#\/production$/);
    await expect(page.getByRole('heading', { level: 1, name: '持续生产', exact: true })).toBeVisible();
    await expect(page.locator('#production-summary-title')).toHaveText('村民配置摘要');
  } else {
    await expect(page).toHaveURL(/#\/compare\?a=Franks&b=Britons$/);
    await expect(page.locator('#compare-facts-title')).toHaveText('资料对照');
  }
}

test('issue 1830 标题区、四卡终稿短文案、去重计数与双宽八次落点', async ({ page }) => {
  test.setTimeout(120_000);
  await openHome(page);
  const core = page.locator('.home-core');
  await expect(core.locator('.ds-kicker')).toHaveText('QUICK TOOLS & ENCYCLOPEDIA');
  await expect(core.locator('.ds-kicker .ds-diamond')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#home-core-title')).toHaveText('常用工具与百科');
  await expect(core.locator('.ds-section-head > p:last-child')).toHaveText('1v1 常用入口：查文明与单位、算生产费用或对照文明。');
  for (const oldText of ['核心资料与常用枢纽', 'CORE ESSENTIALS', '组单位']) {
    await expect(page.locator('body')).not.toContainText(oldText);
  }

  await expect(page.locator('.home-core-count')).toHaveText([/^\d+ 个文明$/, /^\d+ 个单位系列$/]);
  for (const [index, item] of CORE.entries()) {
    const card = page.locator(`.home-core-card[data-k="${item.key}"]`);
    await expect(card).toHaveAttribute('href', item.href);
    await expect(card.locator('.home-core-no')).toHaveText(`0${index + 1}`);
    await expect(card.locator('.home-core-title')).toHaveText(item.label);
    await expect(card.locator('.home-core-action')).toContainText(item.action);
    await expect(card.locator('.home-core-desc')).toHaveText(item.desc);
    const descText = await card.locator('.home-core-desc').textContent();
    expect(descText ?? '').not.toMatch(/\d|精锐版并入|战力|胜率/);
    await expect(card.locator('.home-core-count')).toHaveCount(item.key === 'civs' || item.key === 'units' ? 1 : 0);
  }

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await openHome(page, viewport.width, 'light', viewport.height);
    for (const item of CORE) {
      await page.goto('./#/');
      await expect(page.locator('#home .home-core-card')).toHaveCount(4);
      await page.locator(`.home-core-card[data-k="${item.key}"]`).click();
      await expectLanding(page, item.key);
    }
  }

  await page.goto('./#/');
  await page.getByRole('link', { name: /单位 PK 模拟/ }).click();
  await expect(page).toHaveURL(/#\/duel$/);
});

test('issue 1830 四宽双主题几何、换行收敛、字号热区与 WCAG AA', async ({ page }) => {
  test.setTimeout(180_000);
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of WIDTH_CASES) {
      await openHome(page, viewport.width, theme, viewport.height);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const report = await page.locator('.home-core').evaluate((root) => {
        const visualLines = (el: Element): string[] => {
          const textNode = [...el.childNodes].find((node): node is Text => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));
          if (!textNode) return [];
          const value = textNode.data;
          const rows: { top: number; text: string }[] = [];
          const range = document.createRange();
          for (let index = 0; index < value.length; index += 1) {
            range.setStart(textNode, index);
            range.setEnd(textNode, index + 1);
            const rect = range.getClientRects()[0];
            if (!rect) continue;
            const char = value[index] ?? '';
            const row = rows.find((item) => Math.abs(item.top - rect.top) <= 2);
            if (row) row.text += char;
            else rows.push({ top: rect.top, text: char });
          }
          return rows.sort((a, b) => a.top - b.top).map((row) => row.text);
        };
        const cards = [...root.querySelectorAll<HTMLElement>('.home-core-card')].map((card) => {
          const rect = card.getBoundingClientRect();
          const desc = card.querySelector<HTMLElement>('.home-core-desc');
          const action = card.querySelector<HTMLElement>('.home-core-action');
          const count = card.querySelector<HTMLElement>('.home-core-count');
          const descStyle = desc ? getComputedStyle(desc) : null;
          return {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            overflowX: card.scrollWidth > card.clientWidth + 1,
            overflowY: card.scrollHeight > card.clientHeight + 1,
            descLines: desc ? visualLines(desc) : [],
            descTextWrap: descStyle ? (descStyle as CSSStyleDeclaration & { textWrap?: string }).textWrap || descStyle.getPropertyValue('text-wrap') : '',
            actionLines: action ? visualLines(action).length : 0,
            actionOverflow: action ? action.scrollWidth > action.clientWidth + 1 : true,
            countLines: count ? visualLines(count).length : 0,
          };
        });
        const textElements = [...root.querySelectorAll<HTMLElement>('*')].filter((el) =>
          [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())),
        );
        return {
          cards,
          minFontSize: Math.min(...textElements.map((el) => parseFloat(getComputedStyle(el).fontSize))),
          noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });

      const label = `${theme} ${viewport.width}x${viewport.height}`;
      expect(report.noHorizontalOverflow, label).toBe(true);
      expect(report.minFontSize, label).toBeGreaterThanOrEqual(12);
      expect(report.cards, label).toHaveLength(4);
      expect(
        report.cards.every((card) => card.width >= 44 && card.height >= 44 && !card.overflowX && !card.overflowY),
        label,
      ).toBe(true);
      expect(
        report.cards.every((card) => card.countLines <= 1),
        label,
      ).toBe(true);
      expect(
        report.cards.every((card) => card.actionLines === 1 && !card.actionOverflow),
        label,
      ).toBe(true);
      expect(
        report.cards.every((card) => card.descTextWrap === 'pretty'),
        label,
      ).toBe(true);

      const rowTops: number[] = [];
      for (const card of report.cards) {
        if (!rowTops.some((top) => Math.abs(top - card.top) <= 2)) rowTops.push(card.top);
      }
      rowTops.sort((a, b) => a - b);
      expect(rowTops, label).toHaveLength(viewport.rows);
      const rows = rowTops.map((top) => report.cards.filter((card) => Math.abs(card.top - top) <= 2));
      expect(
        rows.map((row) => row.length),
        label,
      ).toEqual(Array.from({ length: viewport.rows }, () => viewport.columns));
      if (viewport.width === 1280) {
        const firstRow = rows[0] ?? [];
        expect(firstRow, label).toHaveLength(4);
        for (const item of firstRow) expect(Math.abs(item.height - firstRow[0]!.height), label).toBeLessThanOrEqual(1);
      }
      for (const card of report.cards) {
        expect(card.descLines.length, label).toBe(viewport.descLines);
        if (viewport.width === 390) expect([...(card.descLines.at(-1)?.trim() ?? '')].length, label).toBeGreaterThanOrEqual(2);
      }

      const axe = await new AxeBuilder({ page }).include('.home-core').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(axe.violations, label).toEqual([]);
    }
  }
});

test('issue 1830 下方目录与全局搜索共享说明零回归', async ({ page }) => {
  await openHome(page);
  const catalog = page.locator('[data-testid="home-catalog"]');
  await expect(catalog).toContainText(/\d+ 个单位（精锐版并入对应单位计）的属性、克制与升级路线/);
  await expect(catalog).toContainText(/\d+ 个文明的定位、加成、特色单位与科技/);
  await expect(catalog).toContainText('计算持续生产、训练总价、跨文明训练对照与阵容新增费用');
  await expect(catalog).toContainText('对照文明差异、参考开局与陆战、海战客观能力');
  for (const item of CORE) await expect(catalog).not.toContainText(item.desc);

  await page.locator('header.topbar .searchbtn').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(input).toBeVisible();
  const quickOptions = await readSearchOptions(dialog);
  expect(quickOptions.map((item) => item.title)).toEqual(['沙盘', '单位 PK', '生产与费用', '科技模拟器', '文明对比', '文明']);
  expect(quickOptions.find((item) => item.title === '生产与费用')?.note).toBe('查看生产供给、训练费用和跨文明训练对照。');
  expect(quickOptions.find((item) => item.title === '文明对比')?.note).toBe('对照文明差异、参考开局与陆战、海战客观能力');
  expect(quickOptions.find((item) => item.title === '文明')?.note).toMatch(/^\d+ 个文明的定位、加成、特色单位与科技$/);

  const expectations = [
    ['单位', /^\d+ 个单位（精锐版并入对应单位计）的属性、克制与升级路线$/],
    ['文明', /^\d+ 个文明的定位、加成、特色单位与科技$/],
    ['生产与费用', /^查看生产供给、训练费用和跨文明训练对照。$/],
    ['文明对比', /^对照文明差异、参考开局与陆战、海战客观能力$/],
  ] as const;
  for (const [query, note] of expectations) {
    await input.fill(query);
    await expect
      .poll(async () => {
        const rows = await readSearchOptions(dialog);
        return rows.find((row) => row.title === query)?.note ?? '';
      })
      .toMatch(note);
  }
});

test('Issue 1638 键盘焦点环、hover 态与 prefers-reduced-motion', async ({ page }) => {
  await openHome(page);
  const first = page.locator('#home .home-core-card').first();
  await first.focus();
  await expect(first).toBeFocused();
  const focused = await first.evaluate((el) => ({ outline: getComputedStyle(el).outlineWidth, shadow: getComputedStyle(el).boxShadow }));
  expect(focused.outline !== '0px' || focused.shadow !== 'none').toBe(true);
  const before = await first.evaluate((el) => getComputedStyle(el).borderColor);
  await first.hover();
  await expect.poll(async () => first.evaluate((el) => getComputedStyle(el).borderColor)).not.toBe(before);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('#home .home-core-card')).toHaveCount(4);
  const duration = await first.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(parseFloat(duration)).toBeLessThanOrEqual(0.01);
});
