/**
 * Issue 1563: Comprehensive Playwright E2E for #/compare objective 7-axis land evaluation:
 * - Expandable double-civ evidence (Turks vs Franks ranged/infantry/monk, Khmer vs Mayans economy/0.0 cavalry)
 * - Lazy loading skeleton & retryable error fallback via page.route('**\/civ_evaluation*.json')
 * - Compare no longer renders subjective position scores
 * - 1280x800, 390x844, 360x760 x light/dark zero overflow, zero .num.nw wrap, >=44x44 targets, Axe contrast 0
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('Issue 1563 展开双文明证据：土耳其 vs 法兰克远程/步兵/僧侣与高棉 vs 玛雅经济/无骑兵轴', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/compare?a=Turks&b=Franks');
  await expect(page.locator('#ctab')).toBeVisible();

  // 展开远程
  const rangedBtn = page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn');
  await rangedBtn.click();
  await expect(rangedBtn).toHaveAttribute('aria-expanded', 'true');
  const rangedEv = page.getByTestId('compare-ev-ranged');
  await expect(rangedEv).toBeVisible();
  await expect(rangedEv.getByTestId('compare-ev-card-ranged-a')).toContainText('重装骑射手');
  await expect(rangedEv.getByTestId('compare-ev-card-ranged-a')).toContainText('全站 #1/');
  await expect(rangedEv.getByTestId('compare-ev-card-ranged-a')).toContainText('缺劲弩手');
  await expect(rangedEv.getByTestId('compare-ev-card-ranged-a')).toContainText('缺精锐掷矛手');

  // 展开步兵与僧侣（僧侣严守中性边界）
  await page.locator('#ctab tr[data-axis="infantry"] .compare-axis-btn').click();
  const infA = page.getByTestId('compare-ev-card-infantry-a');
  await expect(infA).toContainText('冠军剑士');
  await expect(infA).toContainText('缺软甲');
  await expect(infA).toContainText('缺长枪兵、长戟兵');

  await page.locator('#ctab tr[data-axis="monk"] .compare-axis-btn').click();
  const monkEv = page.getByTestId('compare-ev-monk');
  await expect(monkEv).toContainText('持有修道院科技');
  await expect(monkEv).toContainText('未拥有修道院科技');
  await expect(monkEv).not.toContainText('关键缺口');

  // 切到高棉 vs 玛雅核验经济三段分列与 0.0 骑兵空支线
  await page.goto('./#/compare?a=Khmer&b=Mayans');
  await expect(page.locator('#ctab')).toBeVisible();
  await expect(page.locator('#ctab tr[data-axis="cavalry"] .compare-score').nth(1)).toHaveText('0.0');
  await page.locator('#ctab tr[data-axis="cavalry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-cavalry-b')).toContainText('本文明无可用骑兵支线');

  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();
  const ecoA = page.getByTestId('compare-ev-card-economy-a');
  const ecoB = page.getByTestId('compare-ev-card-economy-b');
  await expect(ecoA).toContainText('已计入客观因子');
  await expect(ecoA).toContainText('免交付农田结构设施');
  await expect(ecoA).toContainText('已生效 · 未折算入分值');
  await expect(ecoA).toContainText('房屋可驻扎 5 名村民');
  await expect(ecoB).toContainText('资源持续时间 +15%');
});

test('Issue 1563 懒加载骨架态与失败可重试降级态不阻塞资料对照和参考开局', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let hits = 0;
  let releaseFirst!: () => void;
  const holdFirst = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  await page.route('**/civ_evaluation*.json', async (route) => {
    hits += 1;
    if (hits === 1) {
      await holdFirst;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      return;
    }
    await route.continue();
  });

  await page.goto('./#/compare?a=Turks&b=Franks');
  // 1. 加载中骨架可见且不阻塞资料对照和参考开局
  await expect(page.getByTestId('compare-eval-loading')).toBeVisible();
  await expect(page.getByTestId('compare-eval-loading')).toContainText('正在加载「帝王时代 · 黄金充足」切片数据…');
  await expect(page.locator('#compare-facts')).toBeVisible();
  await expect(page.getByTestId('compare-openings')).toBeVisible();
  await expect(page.locator('#cpos')).toHaveCount(0);
  await expect(page.locator('#compare')).not.toContainText(/团战位置适配|维护者主观参考|下方团战位置/);

  // 2. 放行 500 后进入失败可重试降级态
  releaseFirst();
  const errBox = page.getByTestId('compare-eval-error');
  await expect(errBox).toBeVisible();
  await expect(errBox).toContainText('「帝王时代 · 黄金充足」切片数据加载失败，请检查网络后重试');
  const retryBtn = errBox.getByRole('button', { name: '重新加载当前切片' });
  const rBox = await retryBtn.boundingBox();
  expect(rBox!.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator('#compare-facts')).toBeVisible();
  await expect(page.locator('#cpos')).toHaveCount(0);

  // 3. 点击重试后恢复正常 7 维对照表与雷达
  await retryBtn.click();
  await expect(page.locator('#ctab')).toBeVisible();
  await expect(page.locator('#crd')).toBeVisible();
  await expect(errBox).toHaveCount(0);
});

test('Issue 1563 Compare 不显示主观位置评分，文明详情页面内容保持可用', async ({ page }) => {
  await page.goto('./#/compare?a=Franks&b=Britons');
  await expect(page.locator('#cpos')).toHaveCount(0);
  await expect(page.locator('#compare')).not.toContainText(/团战位置适配|主观团战参考|维护者主观参考/);

  await page.goto('./#/civ/Franks');
  await expect(page.locator('#detail h1')).toBeVisible();
  await expect(page.locator('.posbox-compare')).toHaveCount(0);
  await expect(page.locator('.civ-reading-note')).toContainText('如需查看陆战 7 维客观能力与证据明细，可前往「文明对比」');
});

test('Issue 1563 1280/390/360 × 浅暗双主题展开证据零溢出、零数字折行、全热区 ≥44×44 与对比度 0 违规', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && new URL(response.url()).origin === new URL(page.url()).origin) {
      errors.push(`http ${response.status()}: ${response.url()}`);
    }
  });

  await page.goto('./#/compare?a=Turks&b=Franks');
  await expect(page.locator('#ctab')).toBeVisible();
  const rangedBtn = page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn');
  await rangedBtn.click();
  await expect(page.getByTestId('compare-ev-ranged')).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((value) => {
      localStorage.setItem('aoe2-theme', value);
      document.documentElement.dataset.theme = value;
    }, theme);
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
      [360, 760],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('compare-ev-ranged')).toBeVisible();

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `${theme} @${width} 横向溢出`).toBe(false);

      // 校验所有 .num.nw 不折行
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
      expect(wrappedNums, `${theme} @${width} 数字折行`).toEqual([]);

      // 校验核心交互热区 >= 44px
      for (const sel of ['.rl-btn', '.compare-basis-toggle', '#ctab tr[data-axis="ranged"] .compare-axis-btn']) {
        const box = await page.locator(sel).first().boundingBox();
        expect(box!.height, `${theme} @${width} ${sel} height`).toBeGreaterThanOrEqual(44);
      }

      const axe = await new AxeBuilder({ page }).include('#compare').withRules(['color-contrast']).analyze();
      expect(axe.violations, `${theme} @${width} contrast`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});
