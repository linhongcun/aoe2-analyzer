/**
 * Issue 1628: Playwright E2E regression suite for #/compare Land 7-axis calibration & tri-state no-gold UI:
 * - Persians vs Malay no-gold: positive delta (+x.x), dual-pill CardScoreBadge (pos / neg / zero),
 *   desktop & mobile header hints, updated Rubric cards 3 & 4 with unchanged 4 card titles.
 * - Portuguese vs Spanish & Aztecs vs Portuguese no-gold: green check .ev-nontrade-pill,
 *   4-item qualitative note, Spanish one-time cap wording, Aztecs 39.9 金/分.
 * - Khitans vs Vikings: Khitans cavalry outscores Vikings and shows Elite Steppe Lancer + Heavy Camel Rider.
 * - 1280x800 / 390x844 / 360x760 x light/dark: zero overflow, zero .num.nw wrap, >=44px targets, Axe contrast 0.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('Issue 1628 波斯 vs 马来缺金三态正变化、独立双胶囊、表头提示与 Rubric 卡 3/4 更新', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/compare?a=Persians&b=Malay&gold=none');
  await expect(page.locator('#ctab')).toBeVisible();

  await expect(page.locator('.compare-scores-hint-desktop')).toContainText('括号内为较同年代黄金充足态变化（+ 抬升 / − 回落 / 0.0 持平）');

  // 表格正变化 .compare-delta.is-pos（波斯远程 +4.5、马来步兵 +5.7）
  const rngPos = page.locator('#ctab tr[data-axis="ranged"] td').nth(1).locator('.compare-delta.is-pos');
  await expect(rngPos).toContainText('+4.5');
  await expect(rngPos).toHaveAttribute('aria-label', '较同年代黄金充足态变化 +4.5');

  const infPos = page.locator('#ctab tr[data-axis="infantry"] td').nth(2).locator('.compare-delta.is-pos');
  await expect(infPos).toContainText('+5.7');
  await expect(infPos).toHaveAttribute('aria-label', '较同年代黄金充足态变化 +5.7');

  // 展开远程、步兵与防御，核对独立双胶囊（pos / neg / zero 三态齐全）
  await page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn').click();
  await page.locator('#ctab tr[data-axis="infantry"] .compare-axis-btn').click();
  await page.locator('#ctab tr[data-axis="defense"] .compare-axis-btn').click();

  const rngCardA = page.getByTestId('compare-ev-card-ranged-a');
  await expect(rngCardA.locator('.ev-card-score-group .ev-card-delta.is-pos')).toHaveText('+4.5');
  const rngCardB = page.getByTestId('compare-ev-card-ranged-b');
  await expect(rngCardB.locator('.ev-card-score-group .ev-card-delta.is-neg')).toBeVisible();

  const infCardB = page.getByTestId('compare-ev-card-infantry-b');
  await expect(infCardB.locator('.ev-card-score-group .ev-card-delta.is-pos')).toHaveText('+5.7');

  const defCardA = page.getByTestId('compare-ev-card-defense-a');
  await expect(defCardA.locator('.ev-card-score-group .ev-card-delta.is-zero')).toHaveText('0.0');
  await expect(defCardA.locator('.ev-card-score-group .ev-card-delta.is-zero')).toHaveAttribute('aria-label', '较同年代黄金充足态持平 0.0');

  // 核对 Rubric 4 卡原题不变及卡 3/4 新正文
  await page.getByRole('button', { name: '查看完整计算口径' }).click();
  const rubric = page.locator('#compare-basis-full');
  await expect(rubric).toBeVisible();
  await expect(rubric).toContainText('1. 数据来源与非胜率声明');
  await expect(rubric).toContainText('2. 陆海解耦与 3 档时代门控');
  await expect(rubric).toContainText('3. 军事聚合与后期缺金口径');
  await expect(rubric).toContainText('4. 空轴标注与非贸易金流边界');
  await expect(rubric).toContainText('表格与证据卡以 + / − / 0.0 标出较同年代黄金充足态的相对变化');
  await expect(rubric).toContainText('西班牙研究科技产金为一次性上限，不按无限持续金流加分');
});

test('Issue 1628 缺金经济绿标胶囊、西班牙一次性上限、阿兹特克 39.9 金/分与契丹骑兵校准', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 葡萄牙 vs 西班牙（缺金经济）
  await page.goto('./#/compare?a=Portuguese&b=Spanish&gold=none');
  await expect(page.locator('#ctab')).toBeVisible();
  await expect(page.locator('#ctab tr[data-axis="economy"] .compare-delta.is-pos').first()).toContainText('+0.7');
  await expect(page.locator('#ctab tr[data-axis="economy"] .compare-delta.is-neg').first()).toContainText('−0.4');
  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();

  const ecoA = page.getByTestId('compare-ev-card-economy-a');
  await expect(ecoA.locator('.ev-nontrade-pill')).toContainText('已按定性档位计入缺金经济分');
  await expect(ecoA.locator('.ev-nontrade-note')).toContainText('以下 4 项已按当前时代可用性折算为缺金经济定性档位，不推算精确每分钟产金量。');

  const ecoB = page.getByTestId('compare-ev-card-economy-b');
  await expect(ecoB.getByTestId('compare-ev-non-trade-gold')).toContainText('一次性上限（受可研科技总数封顶、升时代不计，非无限持续金流）');

  // 阿兹特克 vs 葡萄牙（圣物 39.9 金/分；注意同 SPA 导航保留 lifted 展开态）
  await page.goto('./#/compare?a=Aztecs&b=Portuguese&gold=none');
  await expect(page.locator('#ctab')).toBeVisible();
  const ecoBtn2 = page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn');
  if ((await ecoBtn2.getAttribute('aria-expanded')) !== 'true') await ecoBtn2.click();
  await expect(page.getByTestId('compare-ev-card-economy-a').getByTestId('compare-ev-non-trade-gold')).toContainText('39.9 金/分');

  // 契丹 vs 维京（骑兵分支拆分与排位校准）
  await page.goto('./#/compare?a=Khitans&b=Vikings');
  await expect(page.locator('#ctab')).toBeVisible();
  const cavRow = page.locator('#ctab tr[data-axis="cavalry"]');
  await expect(cavRow.locator('.compare-higher-a')).toBeVisible();
  const cavBtn = page.locator('#ctab tr[data-axis="cavalry"] .compare-axis-btn');
  if ((await cavBtn.getAttribute('aria-expanded')) !== 'true') await cavBtn.click();
  const cavCardA = page.getByTestId('compare-ev-card-cavalry-a');
  await expect(cavCardA).toContainText('精锐草原枪兵');
  await expect(cavCardA).toContainText('重装骆驼兵');
});

test('Issue 1628 三宽（1280/390/360）× 浅暗双主题：双胶囊三态与绿标金流盒零溢出、零数字折行与 Axe 0 违规', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });

  await page.goto('./#/compare?a=Persians&b=Malay&gold=none');
  await expect(page.locator('#ctab')).toBeVisible();
  await page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn').click();
  await page.locator('#ctab tr[data-axis="defense"] .compare-axis-btn').click();
  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-economy')).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((v) => {
      localStorage.setItem('aoe2-theme', v);
      document.documentElement.dataset.theme = v;
    }, theme);

    for (const [width, height] of [
      [1280, 800],
      [390, 844],
      [360, 760],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('compare-ev-economy')).toBeVisible();

      if (width <= 600) {
        await expect(page.locator('.compare-scores-hint-mobile')).toBeVisible();
        await expect(page.locator('.compare-scores-hint-mobile')).toContainText('次行为较同年代黄金充足态变化（+ 抬升 / − 回落）');
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `${theme} @${width} 横向溢出`).toBe(false);

      const wrappedNums = await page.locator('#compare .num.nw').evaluateAll((els) =>
        els
          .filter((el) => {
            const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
            if (rects.length <= 1) return false;
            const tops = rects.map((r) => r.top);
            return Math.max(...tops) - Math.min(...tops) > 6;
          })
          .map((el) => el.textContent),
      );
      expect(wrappedNums, `${theme} @${width} .num.nw 折行`).toEqual([]);

      for (const btn of await page.locator('.eval-seg-btn').all()) {
        const box = await btn.boundingBox();
        expect(box!.height, `${theme} @${width} seg-btn height`).toBeGreaterThanOrEqual(44);
        expect(box!.width, `${theme} @${width} seg-btn width`).toBeGreaterThanOrEqual(44);
      }

      const axe = await new AxeBuilder({ page }).include('#compare').withRules(['color-contrast']).analyze();
      expect(axe.violations, `${theme} @${width} contrast`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});
