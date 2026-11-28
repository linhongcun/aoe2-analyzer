/**
 * Issue 1564: Playwright E2E suite mapping all 13 UX design scenes for #/compare
 * 6-slice (Feudal / Castle / Imperial x full / no-gold) objective land evaluation:
 * - Default a4_full cold load fetches zero lazy slices
 * - Scenes 01-06: Turks/Byzantines no-gold + non-trade gold, Persians/Malay + Magyars/Bohemians 4 UTs,
 *   Castle Turks/Vikings, Feudal Turks/Cumans asymmetric highlight & swap URL preservation
 * - Scenes 07-09 & 13: 1280/390/360 x light/dark zero overflow, zero .num.nw wrap, >=44x44 targets, Axe 0
 * - Scenes 10-12: lazy skeleton preserving lifted expanded axis, dual-button error recovery,
 *   invalid ?age=&gold= fallback notice isolated from #compare .note[role="status"]
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

test('Issue 1564 默认冷加载 0 额外切片拉取 + 景 01-02 后期缺金落差、空轴与非贸易金流', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const evalRequests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('civ_evaluation')) evalRequests.push(req.url());
  });

  await page.goto('./#/compare?a=Turks&b=Byzantines');
  await expect(page.locator('#ctab')).toBeVisible();
  expect(evalRequests.some((u) => /civ_evaluation_a[234]_/.test(u))).toBe(false);
  await expect(page.getByTestId('compare-slice-badge')).toHaveCount(0);

  // 切至后期缺金（无贸易线）
  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect.poll(() => hashQuery(page).get('gold')).toBe('none');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('帝王 · 后期缺金');
  await expect(page.getByTestId('compare-rating-summary')).toContainText('帝王时代 · 后期缺金（无贸易线）');

  // 核对土耳其远程/步兵大幅负落差与攻城/僧侣同空不高亮
  const rngRow = page.locator('#ctab tr[data-axis="ranged"]');
  await expect(rngRow.locator('.compare-delta').first()).toContainText('−6.6');
  const infRow = page.locator('#ctab tr[data-axis="infantry"]');
  await expect(infRow.locator('.compare-delta').first()).toContainText('−3.6');
  for (const ax of ['siege', 'monk'] as const) {
    const row = page.locator(`#ctab tr[data-axis="${ax}"]`);
    await expect(row).toContainText('—（无免金单位）');
    await expect(row.locator('.compare-higher')).toHaveCount(0);
  }

  // 展开步兵与经济，核对非贸易持续金流 4 行
  await page.locator('#ctab tr[data-axis="infantry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-infantry-a')).toContainText('当前切片零黄金可用支线与满科技摘要');
  await expect(page.getByTestId('compare-ev-card-infantry-a')).toContainText('长矛兵');
  await expect(page.getByTestId('compare-ev-card-infantry-a')).not.toContainText('缺冠军剑士');

  await page.locator('#ctab tr[data-axis="economy"] .compare-axis-btn').click();
  const ecoB = page.getByTestId('compare-ev-card-economy-b');
  await expect(ecoB.getByTestId('compare-ev-non-trade-gold')).toContainText('非贸易持续金流特性（未折算入指数）');
  await expect(ecoB.getByTestId('compare-ev-non-trade-gold')).toContainText('市场税率：');
  await expect(ecoB.getByTestId('compare-ev-non-trade-gold')).toContainText('圣物产金：');
  await expect(ecoB.getByTestId('compare-ev-non-trade-gold')).toContainText('战斗产金：');
  await expect(ecoB.getByTestId('compare-ev-non-trade-gold')).toContainText('瓦兰吉卫队');
});

test('Issue 1564 景 03-06：4 项免金 UT 前置、波希米亚唯一缺金僧侣高亮、城堡与封建窗口及互换保参', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 景 03：波斯 vs 马来（488 + 625）
  await page.goto('./#/compare?a=Persians&b=Malay&gold=none');
  await expect(page.locator('#ctab')).toBeVisible();
  await page.locator('#ctab tr[data-axis="ranged"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-ranged-a')).toContainText('波斯步弓手');
  await expect(page.getByTestId('compare-ev-card-ranged-a')).toContainText('400 食物 / 300 黄金');
  await page.locator('#ctab tr[data-axis="infantry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-infantry-b')).toContainText('强征兵役');
  await expect(page.getByTestId('compare-ev-card-infantry-b')).toContainText('850 食物 / 500 黄金');

  // 景 04：马扎尔 vs 波希米亚（514 + 785 + 唯一高亮缺金僧侣）
  await page.goto('./#/compare?a=Magyars&b=Bohemians&gold=none');
  await expect(page.locator('#ctab')).toBeVisible();
  const monkRow = page.locator('#ctab tr[data-axis="monk"]');
  await expect(monkRow.locator('.compare-empty-state')).toHaveCount(1);
  await expect(monkRow.locator('.compare-higher-b')).toHaveCount(1);
  await page.locator('#ctab tr[data-axis="cavalry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-cavalry-a')).toContainText('科维尼安军队');
  await page.locator('#ctab tr[data-axis="monk"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-monk-a')).toContainText('僧侣训练仍需 100 金');
  await expect(page.getByTestId('compare-ev-card-monk-b')).toContainText('胡斯革新');
  await expect(page.getByTestId('compare-ev-card-monk-b')).toContainText('11 项科技');

  // 景 05：城堡时代 土耳其 vs 维京（无 377 误报、僧侣 /6；僧侣因展开态提升仍保持展开）
  await page.goto('./#/compare?a=Turks&b=Vikings&age=3');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('城堡 · 黄金充足');
  await page.locator('#ctab tr[data-axis="siege"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-card-siege-a')).not.toContainText('攻城技师');
  const monkBtn = page.locator('#ctab tr[data-axis="monk"] .compare-axis-btn');
  if ((await monkBtn.getAttribute('aria-expanded')) !== 'true') await monkBtn.click();
  await expect(page.getByTestId('compare-ev-card-monk-a')).toContainText('/6');

  // 景 06：封建时代 土耳其 vs 库曼（僧侣同空不高亮，库曼攻城 7.1 非对称高亮，互换保留 age=2）
  await page.goto('./#/compare?a=Turks&b=Cumans&age=2');
  await expect(page.getByTestId('compare-slice-badge')).toHaveText('封建 · 黄金充足');
  await expect(page.locator('#ctab tr[data-axis="monk"] .compare-higher')).toHaveCount(0);
  await expect(page.locator('#ctab tr[data-axis="monk"]')).toContainText('未解锁');
  const feudalSiege = page.locator('#ctab tr[data-axis="siege"]');
  await expect(feudalSiege.locator('.compare-empty-state')).toHaveText('未解锁');
  await expect(feudalSiege.locator('.compare-higher-b')).toHaveText('7.1');
  await page.getByRole('button', { name: '互换 A、B 两个对比文明' }).click();
  await expect.poll(() => [hashQuery(page).get('a'), hashQuery(page).get('b'), hashQuery(page).get('age')]).toEqual(['Cumans', 'Turks', '2']);
});

test('Issue 1564 景 10-12：慢加载保留已展开维度、失败双按钮恢复与非法参数回退隔离 .note', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let hits = 0;
  let releaseSlice!: () => void;
  const holdSlice = new Promise<void>((resolve) => {
    releaseSlice = resolve;
  });

  await page.route('**/civ_evaluation_a4_none*.json', async (route) => {
    hits += 1;
    if (hits === 1) {
      await holdSlice;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      return;
    }
    await route.continue();
  });

  await page.goto('./#/compare?a=Turks&b=Byzantines');
  await expect(page.locator('#ctab')).toBeVisible();
  // 先展开步兵，再切至后期缺金验证骨架态与状态提升
  await page.locator('#ctab tr[data-axis="infantry"] .compare-axis-btn').click();
  await expect(page.getByTestId('compare-ev-infantry')).toBeVisible();

  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect(page.getByTestId('compare-eval-loading')).toContainText('正在加载「帝王时代 · 后期缺金（无贸易线）」切片数据…');
  await expect(page.locator('#compare-facts')).toBeVisible();

  // 放行 500 核对双恢复按钮
  releaseSlice();
  const errBox = page.getByTestId('compare-eval-error');
  await expect(errBox).toBeVisible();
  const retryBtn = errBox.getByRole('button', { name: '重新加载当前切片' });
  const resetBtn = errBox.getByRole('button', { name: '返回默认视图（帝王 · 黄金充足）' });
  expect((await retryBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await resetBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // 重试成功后之前展开的步兵维度仍保持展开！
  await retryBtn.click();
  await expect(page.locator('#ctab')).toBeVisible();
  await expect(page.getByTestId('compare-ev-infantry')).toBeVisible();

  // 景 12：非法评估参数保留有效双文明并独立渲染 .eval-invalid-note；双非法时 #compare .note[role="status"] 仍严格为 1
  await page.goto('./#/compare?a=Turks&b=Byzantines&age=99&gold=abc');
  await expect(page.getByTestId('compare-eval-invalid-note')).toContainText('链接中的评估参数无效，已自动回退为「帝王时代 · 黄金充足」。');
  await expect
    .poll(() => [hashQuery(page).get('a'), hashQuery(page).get('b'), hashQuery(page).get('age'), hashQuery(page).get('gold')])
    .toEqual(['Turks', 'Byzantines', null, null]);
  await page.goto('./#/compare?a=Nope&age=99');
  await expect(page.locator('#compare .note[role="status"]')).toHaveCount(1);
  await expect(page.getByTestId('compare-eval-invalid-note')).toHaveCount(1);
});

test('Issue 1564 景 07-09 & 13：1280/390/360 × 浅暗双主题零溢出、零数字折行、全热区 ≥44×44 与对比度 0 违规', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });

  await page.goto('./#/compare?a=Turks&b=Byzantines&gold=none');
  await expect(page.locator('#ctab')).toBeVisible();
  await page.locator('#ctab tr[data-axis="infantry"] .compare-axis-btn').click();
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

test('Issue 1564 并发状态机回归（场景 A/B）：在途切走后台 200 与失败返回默认再切回均不卡死骨架或旧错', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 场景 A：500 失败 → 点重试 → 在途切去已缓存 a4_full → 第 2 次请求后台 200 resolve → 切回 a4_none 立即渲染 #ctab
  let a4NoneHits = 0;
  let releaseA!: () => void;
  const holdA = new Promise<void>((resolve) => {
    releaseA = resolve;
  });
  await page.route('**/civ_evaluation_a4_none*.json', async (route) => {
    a4NoneHits += 1;
    if (a4NoneHits === 1) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      return;
    }
    if (a4NoneHits === 2) await holdA;
    await route.continue();
  });

  await page.goto('./#/compare?a=Turks&b=Byzantines');
  await expect(page.locator('#ctab')).toBeVisible();
  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect(page.getByTestId('compare-eval-error')).toBeVisible();

  await page.getByRole('button', { name: '重新加载当前切片' }).click();
  await expect(page.getByTestId('compare-eval-loading')).toBeVisible();

  await page.getByRole('button', { name: '黄金充足' }).click();
  await expect(page.locator('#ctab')).toBeVisible();
  const settledA = page.waitForResponse((res) => res.url().includes('civ_evaluation_a4_none') && res.status() === 200);
  releaseA();
  await settledA;

  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect(page.locator('#ctab')).toBeVisible();
  await expect(page.getByTestId('compare-eval-loading')).toHaveCount(0);
  await expect(page.getByTestId('compare-eval-error')).toHaveCount(0);
  expect(a4NoneHits).toBe(2);

  // 场景 B（回到默认链接并重载清空模块缓存）：500 失败 → 返回默认视图 → 再切后期缺金重拉展示骨架而非旧错 → 在途切走待 200 后切回立即展示数据
  await page.unroute('**/civ_evaluation_a4_none*.json');
  let bHits = 0;
  let releaseB!: () => void;
  const holdB = new Promise<void>((resolve) => {
    releaseB = resolve;
  });
  await page.route('**/civ_evaluation_a4_none*.json', async (route) => {
    bHits += 1;
    if (bHits === 1) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      return;
    }
    if (bHits === 2) await holdB;
    await route.continue();
  });

  await page.goto('./#/compare?a=Turks&b=Byzantines');
  await page.reload();
  await expect(page.locator('#ctab')).toBeVisible();
  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect(page.getByTestId('compare-eval-error')).toBeVisible();

  await page.getByRole('button', { name: '返回默认视图（帝王 · 黄金充足）' }).click();
  await expect(page.locator('#ctab')).toBeVisible();

  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect(page.getByTestId('compare-eval-loading')).toBeVisible();
  await expect(page.getByTestId('compare-eval-error')).toHaveCount(0);

  await page.getByRole('button', { name: '黄金充足' }).click();
  await expect(page.locator('#ctab')).toBeVisible();
  const settledB = page.waitForResponse((res) => res.url().includes('civ_evaluation_a4_none') && res.status() === 200);
  releaseB();
  await settledB;

  await page.getByRole('button', { name: '后期缺金（无贸易线）' }).click();
  await expect(page.locator('#ctab')).toBeVisible();
  await expect(page.getByTestId('compare-eval-loading')).toHaveCount(0);
  await expect(page.getByTestId('compare-eval-error')).toHaveCount(0);
  expect(bHits).toBe(2);
});
