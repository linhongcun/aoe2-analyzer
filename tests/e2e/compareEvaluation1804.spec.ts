import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openCompare(page: Page, hash: string, width = 1280, height = 800, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height });
  await page.goto('./#/compare');
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await page.goto(`./#/compare?${hash}`);
  await expect(page.locator('#crd')).toBeVisible();
}

async function canvasStats(page: Page) {
  return page.locator('#crd').evaluate((el) => {
    const cv = el as HTMLCanvasElement;
    const x = cv.getContext('2d')!;
    const data = x.getImageData(0, 0, cv.width, cv.height).data;
    let painted = 0;
    let edgePainted = 0;
    for (let y = 0; y < cv.height; y++) {
      for (let px = 0; px < cv.width; px++) {
        const alpha = data[(y * cv.width + px) * 4 + 3]!;
        if (alpha > 0) {
          painted++;
          if (px < 10 || px >= cv.width - 10 || y < 10 || y >= cv.height - 10) edgePainted++;
        }
      }
    }
    return { painted, edgePainted };
  });
}

test.describe('Issue 1804 dynamic no-gold radar', () => {
  test('Bohemians vs Spanish Imperial uses six axes with exact single-empty copy', async ({ page }) => {
    await openCompare(page, 'a=Bohemians&b=Spanish&gold=none');
    await expect(page.locator('.compare-radar-title')).toHaveText('陆战 6 轴有效雷达');
    await expect(page.locator('#ctab tr[data-axis]')).toHaveCount(7);
    await expect(page.locator('#ctab tr[data-axis="siege"] .compare-empty-state')).toHaveCount(2);
    await expect(page.locator('#ctab tr[data-axis="monk"] .compare-score').first()).toHaveText('8.8');
    await expect(page.locator('#ctab tr[data-axis="monk"] .compare-empty-state')).toHaveCount(1);
    await expect(page.locator('#crd')).toHaveAttribute(
      'aria-label',
      '帝王时代 · 后期缺金（无贸易线） 陆战 6 轴有效客观能力模型指数雷达（绘制：骑兵、远程、步兵、僧侣、防御、经济；暂隐双方同空：攻城）；单边无免金单位（非 0.0 分）：西班牙僧侣，不是胜率或精确战力',
    );
    await expect(page.locator('[data-testid="compare-legend"]')).toContainText('空心环 / 跨轴虚线 = 无免金单位（非 0.0 分）');
    await expect(page.locator('[data-testid="compare-radar-note"]')).toContainText('仅绘双方任一有效的 6 轴');
    const note = page.locator('[data-testid="compare-radar-hidden-note"]');
    await expect(note).toContainText('已暂隐双方均无免金单位的 1 轴：攻城；完整 7 维空态与原因请展开左侧对照表');
    await expect(note).toContainText('单边空态：西班牙「僧侣」无免金单位（跨轴虚线跳过，非 0.0 分）。');
    const stats = await canvasStats(page);
    expect(stats.painted).toBeGreaterThan(2000);
    expect(stats.edgePainted).toBe(0);
  });

  test('A/B swap mirrors the six-axis single-empty state', async ({ page }) => {
    await openCompare(page, 'a=Spanish&b=Bohemians&gold=none');
    await expect(page.locator('.compare-radar-title')).toHaveText('陆战 6 轴有效雷达');
    await expect(page.locator('#crd')).toHaveAttribute('aria-label', /单边无免金单位（非 0\.0 分）：西班牙僧侣/);
    await expect(page.locator('[data-testid="compare-radar-hidden-note"]')).toContainText('单边空态：西班牙「僧侣」无免金单位');
    await expect(page.locator('#ctab tr[data-axis="monk"] td').nth(1).locator('.compare-empty-state')).toHaveCount(1);
  });

  test('Bengalis vs Armenians and Spanish vs Byzantines use five axes without single-empty legend', async ({ page }) => {
    for (const hash of ['a=Bengalis&b=Armenians&gold=none', 'a=Spanish&b=Byzantines&gold=none']) {
      await openCompare(page, hash);
      await expect(page.locator('.compare-radar-title')).toHaveText('陆战 5 轴有效雷达');
      await expect(page.locator('#crd')).toHaveAttribute('aria-label', /绘制：骑兵、远程、步兵、防御、经济；暂隐双方同空：攻城、僧侣/);
      await expect(page.locator('[data-testid="compare-legend-empty"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="compare-radar-hidden-note"]')).toContainText('已暂隐双方均无免金单位的 2 轴：攻城、僧侣');
      await expect(page.locator('[data-testid="compare-radar-hidden-note"]')).not.toContainText('单边空态：');
    }
  });

  test('Aztecs vs Mayans uses four axes and table remains fixed seven rows', async ({ page }) => {
    await openCompare(page, 'a=Aztecs&b=Mayans&gold=none');
    await expect(page.locator('.compare-radar-title')).toHaveText('陆战 4 轴有效雷达');
    await expect(page.locator('#ctab tr[data-axis]')).toHaveCount(7);
    await expect(page.locator('#ctab tr[data-axis="cavalry"] .compare-empty-state')).toHaveCount(2);
    await expect(page.locator('[data-testid="compare-radar-hidden-note"]')).toContainText('已暂隐双方均无免金单位的 3 轴：骑兵、攻城、僧侣');
  });

  test('full-gold mode is fixed seven-axis legacy passthrough', async ({ page }) => {
    await openCompare(page, 'a=Bohemians&b=Spanish');
    await expect(page.locator('.compare-radar-title')).toHaveText('陆战 7 轴雷达');
    await expect(page.locator('#crd')).toHaveAttribute('aria-label', '帝王时代 · 黄金充足 陆战 7 轴客观能力模型指数雷达，不是胜率或精确战力');
    await expect(page.locator('[data-testid="compare-radar-note"]')).toContainText('帝王时代 · 黄金充足 · 陆战 7 维（模型指数 0–10）');
    await expect(page.locator('[data-testid="compare-radar-hidden-note"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="compare-legend-empty"]')).toHaveCount(0);
  });

  test('rubric card four documents dynamic axes and preserves locked gold-cost caveat', async ({ page }) => {
    await openCompare(page, 'a=Spanish&b=Byzantines&gold=none');
    await page.getByRole('button', { name: /查看完整计算口径/ }).click();
    const rubric = page.locator('[data-testid="compare-rating-full"]');
    await expect(rubric).toContainText('陆战能力对照表固定保留全部 7 维');
    await expect(rubric).toContainText('常规 5 轴、含波希米亚僧侣 6 轴、双美洲 4 轴');
    await expect(rubric).toContainText('与实测 0.0 分明确区分');
    await expect(rubric).toContainText('西班牙研究科技产金为一次性上限，不按无限持续金流加分');
  });

  test('four widths and both themes have zero overflow, readable text, 44px controls, and no contrast violations', async ({ page }) => {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 960, height: 800 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ]) {
      for (const theme of ['light', 'dark'] as const) {
        await openCompare(page, 'a=Bohemians&b=Spanish&gold=none', viewport.width, viewport.height, theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${theme}@${viewport.width} overflow`).toBe(true);
        const metrics = await page.locator('.compare-board').evaluate((root) => {
          const fonts: number[] = [];
          const badNowrap: string[] = [];
          for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
            const st = getComputedStyle(el);
            if (el.children.length === 0 && el.textContent?.trim()) fonts.push(parseFloat(st.fontSize));
            if (el.classList.contains('nw') && st.whiteSpace !== 'nowrap') badNowrap.push(el.textContent ?? '');
          }
          return { minFont: Math.min(...fonts), badNowrap };
        });
        expect(metrics.minFont, `${theme}@${viewport.width} min font`).toBeGreaterThanOrEqual(12);
        expect(metrics.badNowrap, `${theme}@${viewport.width} nowrap`).toEqual([]);
        if (viewport.width < 500) {
          const buttons = await page.locator('.compare-axis-btn').all();
          for (const button of buttons) {
            const box = await button.boundingBox();
            expect(box!.width).toBeGreaterThanOrEqual(44);
            expect(box!.height).toBeGreaterThanOrEqual(44);
          }
        }
        const canvasBox = await page.locator('#crd').boundingBox();
        expect(canvasBox!.width).toBeLessThanOrEqual(viewport.width);
        const axe = await new AxeBuilder({ page }).include('.compare-board').withRules(['color-contrast']).analyze();
        expect(axe.violations, `${theme}@${viewport.width} contrast`).toEqual([]);
      }
    }
  });
});
