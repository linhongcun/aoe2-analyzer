/**
 * 黑森林 2 专题 + 游牧 2 专题结论先行、纯 SVG 渔船回本曲线、56 国比较表与四宽双主题 Axe E2E（issue 2683）。
 * 独立于 strategy.phase2.spec.ts 存放，避免与阿拉伯专题改版产生争写。
 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const VIEWPORTS = [
  { width: 1440, height: 1024 },
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

const BF_NOMAD_ROUTES = [
  '/strategy?map=black-forest&topic=chokepoint',
  '/strategy?map=black-forest&topic=tree-cut',
  '/strategy?map=nomad&topic=dock-boom',
  '/strategy?map=nomad&topic=close-neighbor',
] as const;

test('chokepoint & tree-cut hero, na/category states, dual baselines, and castle empty actions work', async ({ page }) => {
  // 1) Black Forest chokepoint: Celts hero + Cumans/Goths na + no stone fallback
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('封住 8 格林道要 48.00 秒');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(7);
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '无石墙' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(2);
  await expect(page.locator('#strategy-civ-matrix')).toContainText('不适用（无石墙，改木栅栏）');
  await page.locator('#strategy-civ-matrix tr[data-civ-en="Cumans"] button[data-civ-assign="Cumans"]').click();
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('没有石墙，已改用木栅栏。');
  await expect(page).toHaveURL(/civ=Cumans/);
  await expect(page).toHaveURL(/wall=palisade/);

  // 2) Black Forest tree-cut: castle empty state two actions + fixed Age 4 dual baselines & Huns/Turks na
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Jurchens&age=3', '#strategy-results', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('当前时代没有可用路线。');
  await page.getByRole('button', { name: '切到帝王时代' }).click();
  await expect(page).toHaveURL(/age=4/);
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('重型火箭推车');
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('37.5 秒');

  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Franks&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '改用高棉' }).click();
  await expect(page).toHaveURL(/civ=Khmer/);
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('重弩战象');
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '仅巨投单点' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(2);
  await expect(page.locator('#strategy-civ-matrix')).toContainText('不适用（无面切）');
});

test('dock-boom SVG timeline, Mayans precision, Varangians side-yield, bad min masking & missing-sample focus work', async ({ page }) => {
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Varangians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('附产 +2.17 金/分/船，不抵木耗');
  const slider = page.locator('#dock-timeline-chart [role="slider"]');
  await expect(slider).toHaveCount(1);
  await slider.focus();
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', /经过 20 分/);
  await slider.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', /回本 16\.83 分/);

  // Toggle point-by-point reading table
  await page.locator('#dock-timeline-chart').getByRole('button', { name: '查看逐点读数' }).click();
  await expect(page.locator('#dock-timeline-chart table')).toContainText('第 4 艘下水');

  // Featured 9 civs + Mayans subNote + 4-decimal evidence
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '有渔业/经济加成' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(9);
  const mayanRow = page.locator('#strategy-civ-matrix tr[data-civ-en="Mayans"]');
  await expect(mayanRow).toContainText('快不到 0.01 分');
  await mayanRow.locator('button[data-civ-ev="Mayans"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('16.8280 对 16.8345 分');

  // Invalid min=61 pauses results and blocks copy
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&min=61', '#strategy-page', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('观察时长超出范围');
  await expect(page.locator('#dock-timeline-chart')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /复制/ })).toBeDisabled();

  // Bad fish distance masks comparison payback cells
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&fdist=999&fsrc=custom', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-civ-matrix .st-cmp-scope-banner.is-error')).toBeVisible();
  await expect(page.locator('#strategy-civ-matrix')).toContainText('不适用（鱼距参数待修正）');
});

test('dock-boom missing-sample state keeps wood cost, hides slider, and focuses #st-dock-fdist on mobile', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  await page.route(/mapModel-nomad-1v1-.*\.js$/, (route) => route.fulfill({ status: 500, body: 'boom' }));
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('暂时无法计算回本');
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('450 木');
  await expect(page.locator('#dock-timeline-chart [role="slider"]')).toHaveCount(0);
  await page.locator('#strategy-results .st-answer-hero').getByRole('button', { name: '填写水路距离' }).click();
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('st-dock-fdist');
  await ctx.close();
});

test('close-neighbor gap alerts, discrete milestones, Sicilians donjon, and feudal 1/55 siege isolation work', async ({ page }) => {
  // Extreme <18 vs near 18-<25 vs >=25 hidden
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&gap=15&civ=Sicilians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-nm-gap-alert.is-extreme')).toContainText('极近贴脸，间距小于 18 格。');
  await expect(page.locator('#strategy-results')).toContainText('无箭塔，城楼单列。');
  await expect(page.locator('#strategy-civ-matrix tr[data-civ-en="Sicilians"]')).toContainText('城楼 · 单列');

  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&gap=18', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-nm-gap-alert')).toContainText('近邻贴脸，间距小于 25 格。');

  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&gap=25', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-nm-gap-alert')).toHaveCount(0);

  // Feudal age isolates Cumans 75.0s vs 55 na and never leaks castle siege seconds
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&age=2&civ=Spanish', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('封建不可建');
  await expect(page.locator('#strategy-results')).toContainText('封建无攻城器，也不能建城堡。');
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '封建可拆' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(1);
  await expect(page.locator('#strategy-civ-matrix tr[data-civ-en="Cumans"]')).toContainText('75.0 秒');
  await page.locator('#strategy-civ-matrix input[type="search"]').fill('瞿折罗');
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '全部' }).click();
  const gurRow = page.locator('#strategy-civ-matrix tr[data-civ-en="Gurjaras"]');
  await expect(gurRow).toContainText('不适用（封建无攻城器）');
  await gurRow.locator('button[data-civ-ev="Gurjaras"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).not.toContainText('57.0 秒');
});

test('all 4 BF/Nomad topics pass 4 widths x light/dark zero overflow, .num.nw, 44px targets, and Axe', async ({ page }) => {
  for (const r of BF_NOMAD_ROUTES) {
    await openRoute(page, r, '#strategy-results', { viewport: VIEWPORTS[1], waitFonts: true });
    await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
    await expect(page.locator('#strategy-civ-matrix')).toBeVisible();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      for (const theme of ['light', 'dark'] as const) {
        await applyTheme(page, theme);
        await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
        await nextFrames(page, 2);
        await expectNoHorizontalOverflow(page, `${r} ${theme}@${vp.width}`);

        const checks = await page.evaluate(() => {
          const wrapped: string[] = [];
          for (const el of Array.from(document.querySelectorAll('#strategy-page .num.nw'))) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const range = document.createRange();
            range.selectNodeContents(el);
            const rects = Array.from(range.getClientRects()).filter((cr) => cr.width > 1 && cr.height > 1);
            if (rects.length > 1) {
              const tops = new Set(rects.map((cr) => Math.round(cr.top / 4)));
              if (tops.size > 1) wrapped.push((el.textContent ?? '').trim().slice(0, 24));
            }
          }
          const smallTargets: string[] = [];
          for (const el of Array.from(document.querySelectorAll('#strategy-page button, #strategy-page a[href], #strategy-page input'))) {
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.width < 43.5 || rect.height < 43.5) {
              smallTargets.push(`${el.tagName}:${(el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 16)}(${Math.round(rect.width)}x${Math.round(rect.height)})`);
            }
          }
          return { wrapped, smallTargets };
        });
        expect(checks.wrapped, `${r} ${theme}@${vp.width} wrapped .num.nw`).toEqual([]);
        expect(checks.smallTargets, `${r} ${theme}@${vp.width} <44px targets`).toEqual([]);

        if (vp.width <= 390 || vp.width === 1280) {
          const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
          expect(axe.violations, `${r} ${theme}@${vp.width} axe`).toEqual([]);
        }
      }
    }
  }
});
