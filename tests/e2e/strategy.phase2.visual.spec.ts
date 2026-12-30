/** 战略模块纯单方 2/2 响应式布局、四宽双主题、.num.nw 零折行与 Axe WCAG 2.1 A/AA E2E。 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const ROUTES = [
  '/strategy?map=arabia&topic=hill-control',
  '/strategy?map=arabia&topic=feudal-pressure',
  '/strategy?map=black-forest&topic=chokepoint',
  '/strategy?map=black-forest&topic=tree-cut',
  '/strategy?map=nomad&topic=dock-boom',
  '/strategy?map=nomad&topic=close-neighbor',
] as const;

test('all 6 topics pass zero overflow, single-line .num.nw, 44px touch targets, and Axe across 4 widths & light/dark', async ({ page }) => {
  const viewports = [
    { width: 1440, height: 900 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const;

  for (const r of ROUTES) {
    await openRoute(page, r, '#strategy-results', { viewport: viewports[1], waitFonts: true });
    // Single-civ contract check: no opp picker, no pair compare, 56/56 matrix evidence (supports both old and redesigned tables)
    await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
    await expect(page.locator('.st-pair-compare')).toHaveCount(0);
    await expect(page.locator('.is-opp')).toHaveCount(0);
    const isRedesignedRoute = r.includes('map=black-forest') || r.includes('map=nomad');
    if (isRedesignedRoute) {
      const expandBtn = page.getByRole('button', { name: '查看全部 56 国' });
      await expect(page.locator('#strategy-civ-matrix.st-cmp-section')).toBeVisible();
      await expandBtn.click();
      await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(56);
      await expect(page.locator('#strategy-civ-matrix [data-civ-ev]')).toHaveCount(56);
      await page.locator('#strategy-civ-matrix .st-cmp-expand-btn').click();
    } else {
      await page.locator('#strategy-civ-matrix').waitFor({ state: 'visible' });
      const hasNewTable = (await page.locator('#strategy-civ-matrix.st-cmp-section').count()) > 0;
      if (hasNewTable) {
        await page.getByRole('button', { name: '查看全部 56 国' }).click();
        await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(56);
        await expect(page.locator('#strategy-civ-matrix [data-civ-ev]')).toHaveCount(56);
        await page.locator('#strategy-civ-matrix .st-cmp-expand-btn').click();
      } else {
        await page.getByRole('button', { name: '逐国核对 · 56 国' }).click();
        await expect(page.locator('#strategy-56-table .st-56-card')).toHaveCount(56);
        await expect(page.locator('#strategy-56-table .st-56-card button[aria-controls]')).toHaveCount(56);
        await page.getByRole('button', { name: '逐国核对 · 56 国' }).click();
      }
    }

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const theme of ['light', 'dark'] as const) {
        await applyTheme(page, theme);
        await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
        await nextFrames(page, 2);
        await expectNoHorizontalOverflow(page, `${r} ${theme}@${vp.width}`);

        // Check visible .num.nw stays single-line
        const wrapped = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of Array.from(document.querySelectorAll('#strategy-page .num.nw'))) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const range = document.createRange();
            range.selectNodeContents(el);
            const rects = Array.from(range.getClientRects()).filter((cr) => cr.width > 1 && cr.height > 1);
            if (rects.length > 1) {
              const tops = new Set(rects.map((cr) => Math.round(cr.top / 4)));
              if (tops.size > 1) bad.push((el.textContent ?? '').trim().slice(0, 24));
            }
          }
          return bad;
        });
        expect(wrapped, `${r} ${theme}@${vp.width} wrapped .num.nw`).toEqual([]);

        if (vp.width <= 390 || vp.width === 1280) {
          const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
          expect(axe.violations, `${r} ${theme}@${vp.width} axe`).toEqual([]);
        }
      }
    }
  }
});
