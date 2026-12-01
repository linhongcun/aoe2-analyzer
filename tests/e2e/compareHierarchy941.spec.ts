import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const evalData = JSON.parse(readFileSync(new URL('../../data/game/civ_evaluation.json', import.meta.url), 'utf8')) as {
  civs: Record<string, { scores: number[] }>;
};

const SUMMARY =
  '当前切片：帝王时代 · 黄金充足。基于 DE 188329 游戏数据自动派生，0–10 模型指数不是胜率或精确战力；可随时切换封建/城堡/帝王时代与后期缺金（无贸易线）对照。';
const PAGE_LEDE = '选定两个文明，对照资料与开局，查看陆战 7 维与海战 6 维客观评估。';
const FACT_NOTE = '以下四项是文明机制资料，不由能力指数推导。';
const OPENINGS_TITLE = '参考开局（打法示例）';
const OPENINGS_NOTE = '以下开局由维护者整理，仅作可选打法示例，不是官方推荐，也不由能力指数推导。请按地图、对手和当前局势调整。';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

async function choose(page: Page, side: 'a' | 'b', en: string) {
  await page.locator(side === 'a' ? '#ca' : '#cb').click();
  await page.locator(`.cp-panel [role="option"][data-civ="${en}"]`).click();
  await expect(page.locator(side === 'a' ? '#ca' : '#cb')).toHaveAttribute('data-value', en);
}

test('#941 / Issue 1563 资料与参考开局先于客观评估，短摘要、7 维表和雷达完整保留', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/compare?a=Franks&b=Britons');
  await expect(page.getByTestId('compare-rating-summary')).toHaveText(SUMMARY);
  await expect(page.locator('#compare .lhead')).toContainText(PAGE_LEDE);
  await expect(page.getByTestId('compare-rating-full')).toHaveCount(0);
  const facts = page.locator('#compare-facts');
  await expect(facts).toContainText(FACT_NOTE);
  await expect(facts.locator('tbody tr')).toHaveCount(5);
  await expect(facts).not.toContainText('参考开局');
  for (const label of ['特色兵种', '城堡科技', '帝王科技', '团队加成']) await expect(facts).toContainText(label);
  const openings = page.getByTestId('compare-openings');
  await expect(openings).toBeVisible();
  await expect(openings.getByRole('heading', { name: OPENINGS_TITLE, exact: true })).toBeVisible();
  await expect(openings).toContainText(OPENINGS_NOTE);
  const openingA = page.getByTestId('compare-opening-a');
  const openingB = page.getByTestId('compare-opening-b');
  await expect(openingA).toContainText('文明 A · 法兰克');
  await expect(openingB).toContainText('文明 B · 不列颠');
  const franksText = await openingA.innerText();
  expect(franksText.indexOf('侦察骑兵')).toBeLessThan(franksText.indexOf('速城堡骑士'));
  expect(franksText.indexOf('速城堡骑士')).toBeLessThan(franksText.indexOf('侠客/圣骑士'));
  const britonsText = await openingB.innerText();
  expect(britonsText.indexOf('速封建弓箭手')).toBeLessThan(britonsText.indexOf('城堡弩兵'));
  expect(britonsText.indexOf('城堡弩兵')).toBeLessThan(britonsText.indexOf('帝王长弓手'));
  const factBox = await facts.boundingBox();
  const openingBox = await openings.boundingBox();
  const evalHeading = await page.locator('#compare-eval-title').boundingBox();
  expect(factBox!.y + factBox!.height).toBeLessThanOrEqual(openingBox!.y);
  expect(openingBox!.y + openingBox!.height).toBeLessThanOrEqual(evalHeading!.y);
  const boxA = await openingA.boundingBox();
  const boxB = await openingB.boundingBox();
  expect(boxB!.x).toBeGreaterThanOrEqual(boxA!.x + boxA!.width);
  await expect(page.locator('#ctab tr[data-axis="economy"]')).toBeVisible();
  await expect(page.locator('#ctab')).not.toContainText('海军');
  await expect(page.locator('#crd')).toBeVisible();
  await expect(page.getByTestId('compare-legend')).toBeVisible();
  await expect(page.locator('#cpos')).toHaveCount(0);
  await expect(page.locator('#compare')).not.toContainText(/团战位置适配|主观团战参考|维护者主观参考|边位 Flank|口袋 Pocket/);
  await page.getByRole('button', { name: '评估口径说明', exact: true }).click();
  const help = page.getByRole('dialog', { name: '客观评估口径说明', exact: true });
  await expect(help).toContainText('陆战 7 维与海战 6 维');
  await expect(help).toContainText('不是胜率或精确战力');
  await expect(help).not.toContainText(/团战位置|主观参考|Flank|Pocket/);
  const sticky = await page.getByTestId('compare-rating-basis').evaluate((el) => getComputedStyle(el).position);
  expect(sticky).not.toBe('sticky');
});

test('#1141 360 窄屏纵向展示两个有文字归属的开局卡片', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/compare?a=Franks&b=Britons');
  const openings = page.getByTestId('compare-openings');
  const openingA = page.getByTestId('compare-opening-a');
  const openingB = page.getByTestId('compare-opening-b');
  await expect(openings).toContainText(OPENINGS_NOTE);
  await expect(openingA).toContainText('文明 A · 法兰克');
  await expect(openingB).toContainText('文明 B · 不列颠');
  const boxA = await openingA.boundingBox();
  const boxB = await openingB.boundingBox();
  expect(boxB!.y).toBeGreaterThanOrEqual(boxA!.y + boxA!.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('#1141 更换文明及刷新后开局归属与路线对应', async ({ page }) => {
  await page.goto('./#/compare?a=Franks&b=Britons');
  const openingA = page.getByTestId('compare-opening-a');
  const openingB = page.getByTestId('compare-opening-b');
  const originalA = await openingA.innerText();
  await choose(page, 'b', 'Mongols');
  await expect.poll(() => hashQuery(page).get('b')).toBe('Mongols');
  await expect(openingA).toContainText('文明 A · 法兰克');
  expect(await openingA.innerText()).toBe(originalA);
  await expect(openingB).toContainText('文明 B · 蒙古');
  await expect(openingB).toContainText('骑射/芒古代');
  await expect(openingB).not.toContainText('速封建弓箭手');
  await page.reload();
  await expect(page.locator('#cb')).toHaveAttribute('data-value', 'Mongols');
  await expect(openingA).toContainText('文明 A · 法兰克');
  expect(await openingA.innerText()).toBe(originalA);
  await expect(openingB).toContainText('文明 B · 蒙古');
  await expect(openingB).toContainText('骑射/芒古代');
});

test('#941 / Issue 1563 展开完整计算口径后可收起，shot 与 basis 不改变默认收起', async ({ page }) => {
  await page.goto('./#/compare?a=Franks&b=Britons&shot=1&basis=open');
  await expect(page.getByTestId('compare-rating-full')).toHaveCount(0);
  await expect(page.locator('#compare')).not.toContainText('审阅');
  const toggle = page.getByRole('button', { name: /查看完整计算口径/ });
  const openings = page.getByTestId('compare-openings');
  await expect(openings).toBeVisible();
  await toggle.click();
  const full = page.getByTestId('compare-rating-full');
  await expect(full).toBeVisible();
  await expect(full).toContainText('完整计算口径');
  await expect(full).toContainText('数据基线：DE 188329（2026-10-28）· 全站 56 国同源标定');
  await expect(full).toContainText('1. 数据来源与非胜率声明');
  await expect(full).toContainText('4. 空轴标注与非贸易金流边界');
  await expect(openings).toBeVisible();
  await page.getByRole('button', { name: /收起完整计算口径/ }).click();
  await expect(full).toHaveCount(0);
  await expect(page.getByTestId('compare-rating-summary')).toBeVisible();
  await expect(openings).toBeVisible();
});

test('#941 390 不隐藏摘要，深色下领先方仍用阵营语义色', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/compare?a=Franks&b=Britons');
  await expect(page.locator('#ctab')).toBeVisible();
  const summary = page.getByTestId('compare-rating-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('不是胜率或精确战力');
  const box = await summary.boundingBox();
  const facts = await page.locator('#compare-facts').boundingBox();
  const openings = page.getByTestId('compare-openings');
  const openingBox = await openings.boundingBox();
  expect(openingBox!.y).toBeGreaterThanOrEqual(facts!.y + facts!.height);
  expect(box!.y).toBeGreaterThanOrEqual(openingBox!.y + openingBox!.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '菜单' }).click();
  await page.getByRole('radio', { name: '深色' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(summary).toBeVisible();
  const colors = await page
    .locator('.compare-higher-a')
    .first()
    .evaluate((el) => {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      const read = (token: string) => {
        probe.style.color = `var(${token})`;
        return getComputedStyle(probe).color;
      };
      const got = getComputedStyle(el).color;
      const accent = read('--color-accent');
      const good = read('--color-good');
      const bad = read('--color-bad');
      probe.remove();
      return { got, accent, good, bad, weight: getComputedStyle(el).fontWeight };
    });
  expect(colors.got).toBe(colors.accent);
  expect(colors.got).not.toBe(colors.good);
  expect(colors.got).not.toBe(colors.bad);
  expect(Number(colors.weight)).toBeGreaterThanOrEqual(700);
  await expect(page.locator('#compare')).not.toContainText('赢家');
  await expect(page.locator('#compare')).not.toContainText('总分');
});

test('#941 改选 push 可返回，非法 replace，团队加成带上当前名册', async ({ page }) => {
  await page.goto('./#/civs');
  await page.goto('./#/compare?a=Franks&b=Britons');
  await choose(page, 'b', 'Japanese');
  await expect.poll(() => hashQuery(page).get('b')).toBe('Japanese');
  const team = page.getByRole('link', { name: '查看这两个文明的团队加成来源', exact: true });
  const teamQuery = new URLSearchParams(new URL((await team.getAttribute('href'))!, page.url()).hash.split('?')[1]);
  expect(teamQuery.get('players')).toBe('Franks,Japanese');
  await page.goBack();
  await expect(page.locator('#cb')).toHaveAttribute('data-value', 'Britons');
  await expect.poll(() => hashQuery(page).get('b')).toBe('Britons');

  await page.goto('./#/compare?a=Nope&b=Britons');
  await expect(page.locator('#compare .note[role="status"]')).toHaveText('链接中的文明无效，已整组回退为默认对比。');
  await expect.poll(() => [hashQuery(page).get('a'), hashQuery(page).get('b')]).toEqual(['Franks', 'Britons']);
  await page.goBack();
  await expect(page).toHaveURL(/#\/compare\?a=Franks&b=Britons$/);

  await page.goto('./#/compare?a=Britons');
  await expect(page.locator('#cb')).toHaveAttribute('data-value', 'Armenians');
  await expect(page.locator('#compare .note[role="status"]')).toContainText('链接缺少对手文明，已自动选择「亚美尼亚」');

  await page.goto('./#/compare?a=Franks&b=Franks');
  await expect(page.locator('#ctab')).toBeVisible();
  await expect(page.locator('.compare-higher')).toHaveCount(0);
  await expect(page.locator('#compare .note[role="status"]')).toHaveCount(0);

  await page.goto('./#/compare?a=Japanese&b=Mongols');
  const cavRow = page.locator('#ctab tr[data-axis="cavalry"]');
  await expect(cavRow.locator('.compare-score').nth(0)).toHaveText(evalData.civs.Japanese!.scores[0]!.toFixed(1));
  await expect(cavRow.locator('.compare-score').nth(1)).toHaveText(evalData.civs.Mongols!.scores[0]!.toFixed(1));
  const other = page.getByRole('link', { name: '查看这两个文明的团队加成来源', exact: true });
  const otherQuery = new URLSearchParams(new URL((await other.getAttribute('href'))!, page.url()).hash.split('?')[1]);
  expect(otherQuery.get('players')).toBe('Japanese,Mongols');
  await expect(page.locator('#cpos')).toHaveCount(0);
});

test('#941 复制当前对比链接', async ({ page }) => {
  await page.goto('./#/compare?a=Japanese&b=Mongols');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (url: string) => {
          (window as Window & { copied941?: string }).copied941 = url;
        },
      },
    });
  });
  await page.getByRole('button', { name: '复制链接', exact: true }).click();
  await expect(page.locator('#compare .detail-copy [role="status"]')).toHaveText('链接已复制');
  const copied = await page.evaluate(() => (window as Window & { copied941?: string }).copied941);
  const url = new URL(copied ?? '');
  expect(url.pathname.endsWith('/compare/')).toBe(true);
  expect(url.hash).toBe('');
  expect(url.searchParams.get('a')).toBe('Japanese');
  expect(url.searchParams.get('b')).toBe('Mongols');
});

test('Issue 1471 1280 与 390 下默认与传参对比页均有唯一 h1「文明对比」且视觉基线与运行健康不变', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    errors.push(`requestfailed: ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && new URL(response.url()).origin === new URL(page.url()).origin) {
      errors.push(`http ${response.status()}: ${response.url()}`);
    }
  });

  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of [
      [1280, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const route of ['./#/compare', './#/compare?a=Franks&b=Britons'] as const) {
        await page.goto(route);
        await expect(page.locator('#ctab')).toBeVisible();
        await page.evaluate((nextTheme) => {
          localStorage.setItem('aoe2-theme', nextTheme);
          document.documentElement.dataset.theme = nextTheme;
        }, theme);
        const h1 = page.getByRole('heading', { level: 1, name: '文明对比', exact: true });
        await expect(h1, `${theme} @${width} ${route}`).toBeVisible();
        await expect(page.locator('#compare .lhead h2'), `${theme} @${width} ${route}`).toHaveCount(0);
        const metrics = await page.locator('#compare .lhead h1').evaluate((el) => {
          const s = getComputedStyle(el);
          const probe = document.createElement('span');
          probe.style.color = 'var(--c-gold-hi)';
          probe.style.fontSize = '28px';
          probe.style.letterSpacing = '-0.02em';
          document.body.appendChild(probe);
          const probeStyle = getComputedStyle(probe);
          const expectedColor = probeStyle.color;
          const expectedLetterSpacing = probeStyle.letterSpacing;
          probe.remove();
          return {
            mainH1Count: document.querySelectorAll('main h1').length,
            docH1Count: document.querySelectorAll('h1').length,
            fontSize: s.fontSize,
            lineHeight: s.lineHeight,
            fontWeight: s.fontWeight,
            letterSpacing: s.letterSpacing,
            expectedLetterSpacing,
            marginTop: s.marginTop,
            marginBottom: s.marginBottom,
            color: s.color,
            expectedColor,
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        expect(metrics, `${theme} @${width} ${route}`).toEqual({
          mainH1Count: 1,
          docH1Count: 1,
          fontSize: '28px',
          lineHeight: '37.8px',
          fontWeight: '700',
          letterSpacing: metrics.expectedLetterSpacing,
          expectedLetterSpacing: metrics.expectedLetterSpacing,
          marginTop: '0px',
          marginBottom: '0px',
          color: metrics.expectedColor,
          expectedColor: metrics.expectedColor,
          overflow: false,
        });
      }
    }
  }
  expect(errors).toEqual([]);
});

test('Issue 1471 / Issue 1563 多状态、展开口径与展开证据行均保持唯一 h1 并通过 axe 大纲检查', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const route of ['./#/compare?a=Nope&b=Britons', './#/compare?a=Britons', './#/compare?a=Franks&b=Franks', './#/compare?a=Franks&b=Britons'] as const) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1, name: '文明对比', exact: true }), route).toBeVisible();
    await expect(page.locator('#compare .lhead h2'), route).toHaveCount(0);
    await expect(page.locator('#ctab')).toBeVisible();
  }

  const collapsedAxe = await new AxeBuilder({ page }).withRules(['page-has-heading-one', 'heading-order']).analyze();
  expect(
    collapsedAxe.violations.map((v) => v.id),
    '收起态 axe 大纲检查',
  ).toEqual([]);

  await page.getByRole('button', { name: /查看完整计算口径/ }).click();
  await expect(page.getByTestId('compare-rating-full')).toBeVisible();
  await page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-ranged')).toBeVisible();

  const expandedAxe = await new AxeBuilder({ page }).withRules(['page-has-heading-one', 'heading-order']).analyze();
  expect(
    expandedAxe.violations.map((v) => v.id),
    '展开态 axe 大纲检查',
  ).toEqual([]);
});
