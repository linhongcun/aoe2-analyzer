/**
 * MapRatioBar semantic color & pattern regression journey:
 * 3-step distribution tokens (solid / 135deg stripe / dots), 2px dividers,
 * 8px short positive segment floor, zero-ratio legend-only preservation,
 * and Black Forest natural connectivity dual legend across 1280/390/360 light & dark.
 */
import { expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

test('MapRatioBar 三阶分布纹样、常驻图例、零值不绘假宽与短段 8px 保底（四图三宽双主题）', async ({ page }) => {
  const probeDistColors = async () =>
    page.evaluate(() => {
      const pick = (tok: string) => {
        const el = document.createElement('span');
        el.style.backgroundColor = `var(${tok})`;
        document.body.appendChild(el);
        const v = getComputedStyle(el).backgroundColor;
        el.remove();
        return v;
      };
      return {
        bad: pick('--color-bad'),
        good: pick('--color-good'),
        d1: pick('--color-distribution-1'),
        d2: pick('--color-distribution-2'),
        d3: pick('--color-distribution-3'),
        surface: pick('--color-surface'),
      };
    });

  const auditRatioBars = async (label: string) => {
    const colors = await probeDistColors();
    const res = await page.evaluate((c) => {
      const issues: string[] = [];
      const wraps = [...document.querySelectorAll<HTMLElement>('.map-ratio-wrap')].filter((w) => w.getBoundingClientRect().width > 0);
      for (const wrap of wraps) {
        const bar = wrap.querySelector<HTMLElement>('.map-ratio-bar');
        const legend = wrap.querySelector<HTMLElement>('.map-ratio-legend');
        const segs = bar ? [...bar.querySelectorAll<HTMLElement>('.map-ratio-seg')] : [];
        const swatches = legend ? [...legend.querySelectorAll<HTMLElement>('.map-ratio-swatch')] : [];
        for (const el of [...segs, ...swatches]) {
          const cs = getComputedStyle(el);
          if (cs.backgroundColor === c.bad || cs.backgroundColor === c.good) {
            issues.push(`forbidden-color:${el.className}:${cs.backgroundColor}`);
          }
          const step = el.getAttribute('data-dist-step');
          if (step === '1' && cs.backgroundColor !== c.d1) issues.push(`step1-color:${cs.backgroundColor}`);
          if (step === '2' && (cs.backgroundColor !== c.d2 || !cs.backgroundImage.includes('repeating-linear-gradient'))) issues.push(`step2-pat:${cs.backgroundImage}`);
          if (step === '3' && (cs.backgroundColor !== c.d3 || !cs.backgroundImage.includes('radial-gradient'))) issues.push(`step3-pat:${cs.backgroundImage}`);
        }
        if (bar && segs.length > 0 && !bar.classList.contains('is-single')) {
          const barW = bar.getBoundingClientRect().width;
          const totalSegW = segs.reduce((acc, s) => acc + s.getBoundingClientRect().width, 0);
          const expected = totalSegW + 2 * (segs.length - 1);
          if (Math.abs(expected - barW) > 1.2) issues.push(`width-sum:${expected.toFixed(2)}!=${barW.toFixed(2)}`);
          for (const s of segs) {
            if (s.getBoundingClientRect().width < 7.9) issues.push(`short-seg:${s.getBoundingClientRect().width.toFixed(2)}`);
          }
        }
        if (legend) {
          for (const item of legend.querySelectorAll<HTMLElement>('.map-ratio-legend-item')) {
            if (item.scrollWidth > item.clientWidth + 1) issues.push(`legend-overflow:${item.textContent?.trim()}`);
            const pct = item.querySelector<HTMLElement>('.map-ratio-pct')?.textContent?.trim();
            const step = item.querySelector<HTMLElement>('.map-ratio-swatch')?.getAttribute('data-dist-step');
            if (pct === '0.0%' && bar?.querySelector(`[data-dist-step="${step}"]`)) {
              issues.push(`zero-rendered-in-bar:step-${step}`);
            }
          }
        }
      }
      return { count: wraps.length, issues };
    }, colors);
    expect(res.count, `${label} has ratio bars`).toBeGreaterThan(0);
    expect(res.issues, `${label} issues`).toEqual([]);
  };

  for (const theme of ['light', 'dark'] as const) {
    for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
      await openRoute(page, '/maps?map=arabia', '[data-testid="map-arabia-kpi-gold"]', { viewport: vp, theme });
      if (vp.width < 900) {
        await page.locator('[data-testid="map-arabia-openness-details"] > summary').click();
      }
      await nextFrames(page, 2);
      await auditRatioBars(`arabia ${theme}@${vp.width}`);
      const arabiaElev = page.getByTestId('map-arabia-kpi-elevation');
      expect(await arabiaElev.locator('.map-ratio-seg[data-dist-step="1"]').evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThanOrEqual(7.9);
      expect(await arabiaElev.locator('.map-ratio-seg[data-dist-step="2"]').count()).toBe(1);
      await expectNoHorizontalOverflow(page);
    }
  }

  await openRoute(page, '/maps?map=arena', '[data-testid="map-arena-relic-split-card"]', { viewport: { width: 390, height: 844 }, theme: 'dark' });
  await auditRatioBars('arena dark@390');
  const relicCard = page.getByTestId('map-arena-relic-split-card');
  expect(await relicCard.locator('.map-ratio-seg[data-dist-step="3"]').count()).toBe(0);
  await expect(relicCard.locator('.map-ratio-legend')).toContainText('5:0 极端');
  await expect(relicCard.locator('.map-ratio-legend')).toContainText('0/32 局');
  const arenaElev = page.getByTestId('map-elevation-contrast-card');
  expect(await arenaElev.locator('.map-ratio-seg[data-dist-step="3"]').evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThanOrEqual(7.9);
  expect(await arenaElev.locator('.map-ratio-seg[data-dist-step="2"]').count()).toBe(1);

  await openRoute(page, '/maps?map=black-forest&size=4v4', '[data-testid="map-bf-connectivity-card"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await auditRatioBars('black-forest light@1280');
  const connCard = page.getByTestId('map-bf-connectivity-card');
  await expect(connCard.locator('.map-ratio-legend')).toContainText('连通');
  await expect(connCard.locator('.map-ratio-legend')).toContainText('隔断');
  await expect(connCard.locator('.map-ratio-legend')).toContainText('0/128');
  expect(await connCard.locator('.map-ratio-seg').count()).toBe(1);
  await expect(page.getByTestId('map-bf-choke-stats-card').locator('.map-wb-pill-warn')).toContainText('额外侧道率');

  await openRoute(page, '/maps?map=nomad&size=1v1', '[data-testid="map-nomad-coast-card"]', { viewport: { width: 360, height: 800 }, theme: 'dark' });
  await auditRatioBars('nomad dark@360');
  await expect(page.locator('.map-nomad-close-card.is-bad')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
