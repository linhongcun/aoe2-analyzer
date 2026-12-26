/**
 * Continuous production journey: row CRUD, step diff & undo, age unlock & free techs,
 * Flemish Militia, multi-supply (relics/atheism/fishing ships), civ-specific supply,
 * bad-link reset & responsive WCAG AA hygiene.
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  pickAge,
  test,
  withIsolatedPage,
} from './helpers/journey';
import { pickEntityOption } from './helpers/entityPicker';
import { armyCostHash, pickProdCiv, pickProdUnit, PROD_AXE_TAGS, RELIC_CHUNK_RE } from './helpers/production';

test('core production CRUD, share roundtrip, validation, empty state & bad-link reset', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/production', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: '村民配置摘要' })).toBeVisible();

  await page.getByRole('button', { name: '添加需求' }).click();
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await pickProdUnit(page, 1, '骑士', '38');
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('2');
  await page.getByRole('checkbox', { name: '双刃斧', exact: true }).check();
  await expect(page.getByTestId('production-resource-Gold')).not.toContainText('开销 0 / 分钟');
  const before = await page.getByTestId('production-total').textContent();

  await page.getByRole('button', { name: '复制方案链接' }).click();
  await expect(page.getByRole('status')).toContainText('链接已复制');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/production?');
  await page.goto(link);
  await expect(page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true })).toHaveValue('2');
  await expect(page.getByTestId('production-total')).toHaveText(before!);

  // Negative error, 0 paused, delete all to empty state & bad-link reset
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('建筑数量须为');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('0');
  await expect(page.getByTestId('production-row').nth(1)).toContainText('已暂停');
  await page.getByRole('button', { name: '删除需求 2', exact: true }).click();
  await page.getByRole('button', { name: '删除需求 1', exact: true }).click();
  await expect(page.getByTestId('production-empty')).toBeVisible();

  await openRoute(page, '/production?civ=not-real&age=NaN&rows=83:109:1', '[role="alert"]');
  await expect(page.getByRole('button', { name: '复制方案链接' })).toBeDisabled();
  await page.getByRole('button', { name: '重置方案' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('step diff, one-step undo, zero pause & multi-supply diff reconciliation', async ({ page }) => {
  await openRoute(page, '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1', '[data-testid="production-total"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('production-step-diff')).toHaveCount(0);

  const inc1 = page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true });
  await inc1.click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 44 人');
  await expect(page.getByTestId('production-step-diff')).toContainText('（+14）');

  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.locator('#production-count-0')).toHaveValue('2');
  await expect(page.getByTestId('production-step-diff')).toHaveCount(0);

  // Direct fill 0 pauses row and can undo back to 30
  const count0 = page.locator('#production-count-0');
  await count0.fill('0');
  await count0.press('Enter');
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');
  await expect(page.getByTestId('production-row').first()).toContainText('已暂停');
  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');

  // With 4 relics active: 21 -> 34 (+13) including net food/gold gap diff
  await openRoute(
    page,
    '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1&sup=1&relics=4',
    '[data-testid="production-total"]',
  );
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 34 人');
  await expect(page.getByTestId('production-diff-net-Gold')).toContainText('330');
});

test('age unlocks, free eco techs, Flemish Militia & multi-supply lazy relic loading', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/production', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });

  // Bohemians Castle Hand Cannoneer needs Chemistry; Vikings auto-locks free Wheelbarrow
  await pickProdCiv(page, 'Bohemians');
  await page.getByRole('checkbox', { name: '化学', exact: true }).check();
  await pickProdUnit(page, 0, '火枪手', '5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await pickAge(page, '#production-age', '2');
  await expect(page.getByRole('alert')).toContainText('不可用');
  await page.getByRole('button', { name: '重置方案' }).click();
  await pickProdCiv(page, 'Vikings');
  await expect(page.getByRole('checkbox', { name: '独轮推车', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '独轮推车', exact: true })).toBeDisabled();

  // Flemish Militia Feudal 16s / Castle 14s
  await openRoute(page, '/production?civ=Burgundians&age=2&walk=3&farm=1&rows=1699%3A12%3A2', '[data-testid="production-row"]');
  await expect(page.getByTestId('production-row').first()).toContainText('16 秒 / 个');
  await openRoute(page, '/production?civ=Burgundians&age=3&walk=3&farm=1&rows=1699%3A12%3A2', '[data-testid="production-row"]');
  await expect(page.getByTestId('production-row').first()).toContainText('14 秒 / 个');

  // Multi-supply: lazy loads relicIncome only on toggle, atheism & fishing ships + gillnets
  const relicChunks: string[] = [];
  page.on('request', (req) => {
    if (RELIC_CHUNK_RE.test(req.url())) relicChunks.push(req.url());
  });
  await openRoute(page, '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1', '[data-testid="production-total"]');
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  expect(relicChunks).toEqual([]);

  await page.locator('#production-supply-toggle').click();
  await expect.poll(() => relicChunks.length).toBe(1);
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 9 人口');

  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('one');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('none');

  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('8');
  await page.getByRole('checkbox', { name: /刺网/ }).check();
  await expect(page.getByRole('checkbox', { name: /钓线/ })).toBeChecked();
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');

  await page.getByRole('button', { name: '恢复基础基线', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');

  // Responsive & WCAG AA check
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'production' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: PROD_AXE_TAGS, label: 'production axe' });
  await expectNoHorizontalOverflow(page);
});

test('G9 native checkbox sizes and disabled cursor feedback in production modes', async ({ page }) => {
  await openRoute(page, '/production?civ=Franks&age=3', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  const freeLabel = page.locator('.production-checkbox', { hasText: '马轭' }).first();
  await expect(freeLabel.locator('input')).toBeDisabled();
  await expect(freeLabel.locator('input')).toBeChecked();
  expect(await freeLabel.evaluate((el) => getComputedStyle(el).cursor)).toBe('not-allowed');

  await openRoute(page, '/production?mode=train-total&civ=Franks&age=3', '.train-total-tech', { viewport: { width: 1280, height: 900 } });
  const chemLabel = page.locator('label.train-total-tech', { hasText: '化学' });
  await expect(chemLabel.locator('input')).toBeDisabled();
  const chemInfo = await chemLabel.evaluate((el) => {
    const inp = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const lr = el.getBoundingClientRect(), ir = inp.getBoundingClientRect();
    return { lh: lr.height, iw: ir.width, ih: ir.height, cursor: getComputedStyle(el).cursor };
  });
  expect(chemInfo.lh).toBeGreaterThanOrEqual(44);
  expect(chemInfo.iw).toBeCloseTo(20, 0);
  expect(chemInfo.ih).toBeCloseTo(20, 0);
  expect(chemInfo.cursor).toBe('not-allowed');
  await pickAge(page, '#train-total-age', '4');
  await expect(chemLabel.locator('input')).toBeEnabled();
  await chemLabel.locator('input').check();
  await expect(chemLabel.locator('input')).toBeChecked();
});

async function resolveThemeColors(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const pick = (token: string, prop: 'color' | 'backgroundColor') => {
      const el = document.createElement('span');
      el.style[prop] = `var(${token})`;
      el.style.position = 'fixed';
      el.style.visibility = 'hidden';
      document.body.appendChild(el);
      const val = getComputedStyle(el)[prop];
      el.remove();
      return val;
    };
    return {
      bad: pick('--color-bad', 'color'),
      badSoft: pick('--color-bad-soft', 'backgroundColor'),
      good: pick('--color-good', 'color'),
      warn: pick('--color-warn', 'color'),
      warnSoft: pick('--color-warn-soft', 'backgroundColor'),
      text: pick('--color-text', 'color'),
    };
  });
}

test('semantic colors: neutral spend & step diff, pause/error recovery, atheism warn vs errors, relic retry', async ({ page, browser }) => {
  await openRoute(page, '/production', '[data-testid="production-total"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 9 人');
  await expect(page.getByTestId('production-step-diff')).toContainText('(+120)');
  await expect(page.getByTestId('production-step-diff')).toContainText('(+4)');

  // 正常态除删除按钮外，不出现 bad 红字或 bad-soft 红底；对照上一步差额为中性色
  for (const theme of ['light', 'dark'] as const) {
    for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
      await page.setViewportSize(vp);
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      const colors = await resolveThemeColors(page);
      const scan = await page.evaluate((c) => {
        const badHits: string[] = [];
        const root = document.querySelector('[data-testid="production-page"]')!;
        for (const el of root.querySelectorAll<HTMLElement>('*')) {
          if (el.closest('.production-delete')) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const cs = getComputedStyle(el);
          if (cs.color === c.bad) badHits.push(`color:${el.className}:${el.textContent?.slice(0, 20)}`);
          if (cs.backgroundColor === c.badSoft) badHits.push(`bg:${el.className}:${el.textContent?.slice(0, 20)}`);
        }
        const diffDeltas = [...root.querySelectorAll<HTMLElement>('.production-step-delta')].map((el) => ({
          text: el.textContent?.trim(),
          color: getComputedStyle(el).color,
          weight: getComputedStyle(el).fontWeight,
        }));
        const diffTitleColor = getComputedStyle(root.querySelector('.production-step-diff-head h3')!).color;
        const spendCell = root.querySelectorAll<HTMLElement>('.production-metric-cell')[3]!;
        const singleCell = root.querySelectorAll<HTMLElement>('.production-metric-cell')[0]!;
        const row = root.querySelector('.production-step-diff-row:not(.is-head)');
        let overlap = false;
        if (row) {
          const cells = [...row.children].map((el) => el.getBoundingClientRect());
          for (let i = 0; i < cells.length - 1; i++) {
            if (cells[i]!.right > cells[i + 1]!.left + 0.5) overlap = true;
          }
        }
        return {
          badHits,
          diffDeltas,
          diffTitleColor,
          spendBg: getComputedStyle(spendCell).backgroundColor,
          singleBg: getComputedStyle(singleCell).backgroundColor,
          overlap,
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      }, colors);
      expect(scan.badHits, `${theme}@${vp.width} no bad outside delete`).toEqual([]);
      expect(scan.spendBg, `${theme}@${vp.width} spend matches single bg`).toBe(scan.singleBg);
      expect(scan.diffTitleColor, `${theme}@${vp.width} diff title neutral`).toBe(colors.text);
      for (const d of scan.diffDeltas) {
        expect([d.color === colors.bad, d.color === colors.good], `${theme}@${vp.width} ${d.text} neutral`).toEqual([false, false]);
      }
      expect(scan.overlap, `${theme}@${vp.width} diff columns disjoint`).toBe(false);
      expect(scan.overflow, `${theme}@${vp.width} no overflow`).toBe(false);
    }
  }

  // 100 -> 99 长数字（12,000 -> 11,880）在 360 宽不溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator('#production-count-0').fill('100');
  await page.locator('#production-count-0').press('Enter');
  await page.getByRole('button', { name: '需求 1 建筑数减 1', exact: true }).click();
  await expect(page.getByTestId('production-step-diff')).toContainText('12,000');
  await expect(page.getByTestId('production-step-diff')).toContainText('11,880');
  const longCheck = await page.evaluate(() => {
    const tbl = document.querySelector<HTMLElement>('.production-step-diff-table')!;
    return { tblOverflow: tbl.scrollWidth > tbl.clientWidth + 1, pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  expect(longCheck).toEqual({ tblOverflow: false, pageOverflow: false });

  // 0 虚线暂停、101 单一 alert + aria-describedby、恢复 1 清除关联
  await page.locator('#production-count-0').fill('0');
  await page.locator('#production-count-0').press('Enter');
  expect(await page.getByTestId('production-row').first().evaluate((el) => getComputedStyle(el).borderStyle)).toBe('dashed');
  await page.locator('#production-count-0').fill('101');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.locator('#production-count-0')).toHaveAttribute('aria-describedby', 'production-count-error-0');
  await page.locator('#production-count-0').fill('1');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.locator('#production-count-0').getAttribute('aria-describedby')).toBeNull();

  // 零变化样本：30 艘捕鱼船覆盖 1->2 座食物需求，差额 (0) 为 400 字重
  await openRoute(page, '/production?civ=Franks&age=3&rows=83:109:1&sup=1&ships=30', '[data-testid="production-total"]', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true }).click();
  const zeroDeltas = await page.locator('.production-step-delta.is-zero').evaluateAll((els) => els.map((e) => getComputedStyle(e).fontWeight));
  expect(zeroDeltas.length).toBeGreaterThan(0);
  expect(zeroDeltas.every((w) => w === '400')).toBe(true);

  // 多元供给：无神论切换（中性 -> 黄底黄字）、21 件错误红、1 件恢复黄、捕鱼船 101 错误红、文明专属非法数错误红
  await openRoute(page, '/production?civ=Franks&age=3&rows=83:109:1&sup=1&relics=1', '[data-testid="supply-head-badge"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const relicBadge = page.locator('section[aria-labelledby="supply-relic-title"] .supply-badge');
  await expect(relicBadge).toContainText('每件 +30 金/分');
  const cLight = await resolveThemeColors(page);
  expect(await relicBadge.evaluate((el) => getComputedStyle(el).color)).not.toBe(cLight.bad);
  expect(await relicBadge.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(cLight.warnSoft);

  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('one');
  await expect(relicBadge).toContainText('每件 +15 金/分');
  expect(await relicBadge.evaluate((el) => getComputedStyle(el).color)).toBe(cLight.warn);
  expect(await relicBadge.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(cLight.warnSoft);

  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('21');
  await expect(page.getByTestId('supply-head-badge')).toContainText('存在 1 项输入错误');
  expect(await page.getByTestId('supply-head-badge').evaluate((el) => getComputedStyle(el).color)).toBe(cLight.bad);
  expect(await relicBadge.evaluate((el) => getComputedStyle(el).color)).toBe(cLight.bad);
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('1');
  expect(await relicBadge.evaluate((el) => getComputedStyle(el).color)).toBe(cLight.warn);

  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('101');
  expect(await page.getByTestId('supply-fish-badge').evaluate((el) => getComputedStyle(el).color)).toBe(cLight.bad);

  // 文明专属非法数（葡萄牙大商站 11）
  await openRoute(page, '/production?civ=Portuguese&age=4&rows=83:109:1&sup=1&feit=11', '[data-testid="supply-civ-badge"]');
  expect(await page.getByTestId('supply-civ-badge').evaluate((el) => getComputedStyle(el).color)).toBe(cLight.bad);

  // 圣物模块首载失败 -> 状态条与待计算卡保留、桌面窄摘要按钮下置且 >=44x44、重试恢复并回焦；0 件不阻断
  await withIsolatedPage(browser, async (errPage) => {
    let relicAttempts = 0;
    await errPage.route(RELIC_CHUNK_RE, async (route) => {
      relicAttempts += 1;
      if (relicAttempts === 1) await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated relic load fail")' });
      else await route.continue();
    });
    await openRoute(errPage, '/production?civ=Franks&age=3&rows=83:109:1&sup=1&relics=1', '[data-testid="supply-relic-pending"]', { viewport: { width: 1280, height: 900 } });
    const pendingCard = errPage.getByTestId('supply-relic-pending');
    const summaryRetry = pendingCard.getByRole('button', { name: '重新加载圣物数据' });
    const cardLayout = await pendingCard.evaluate((el) => {
      const btn = el.querySelector<HTMLElement>('.supply-relic-retry')!;
      const br = btn.getBoundingClientRect();
      return { flexDir: getComputedStyle(el).flexDirection, w: br.width, h: br.height, overflow: btn.scrollWidth > btn.clientWidth + 1 };
    });
    expect(cardLayout.flexDir).toBe('column');
    expect(cardLayout.h).toBeGreaterThanOrEqual(44);
    expect(cardLayout.w).toBeGreaterThanOrEqual(44);
    expect(cardLayout.overflow).toBe(false);
    await summaryRetry.click();
    await expect(errPage.getByTestId('production-total')).toBeVisible({ timeout: 15_000 });
    expect(relicAttempts).toBeGreaterThanOrEqual(2);
  }, { width: 1280, height: 900 });

  // 0 件失败不阻断计算（独立上下文避免已加载模块缓存）
  await withIsolatedPage(browser, async (zeroPage) => {
    await zeroPage.route(RELIC_CHUNK_RE, async (route) => {
      await route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated relic zero fail")' });
    });
    await openRoute(zeroPage, '/production?civ=Franks&age=3&rows=83:109:1&sup=1&relics=0', '[data-testid="production-total"]', { viewport: { width: 1280, height: 900 } });
    await expect(zeroPage.getByTestId('supply-relic-zero-error')).toContainText('当前方案不使用圣物，计算不受影响。');
    await expect(zeroPage.getByTestId('production-total')).toHaveText('合计 5 人');
  }, { width: 1280, height: 900 });
});

test('semantic colors: army-supply neutral spend/diff and train-total estimate warn badge', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/production?mode=train-total&civ=Mapuche&age=4&units=2568:10&techs=1380', '.train-total-mark.is-estimate', {
      viewport: { width: 1280, height: 900 },
      theme,
    });
    const colors = await resolveThemeColors(page);
    const estStyle = await page.locator('.train-total-mark.is-estimate').first().evaluate((el) => {
      const cs = getComputedStyle(el);
      return { color: cs.color, bg: cs.backgroundColor };
    });
    expect(estStyle.color, `${theme} estimate text warn`).toBe(colors.warn);
    expect(estStyle.bg, `${theme} estimate bg warn-soft`).toBe(colors.warnSoft);
  }

  const franksPaladin = armyCostHash({ civ: 'Franks', rows: [{ unit: 569, qty: '10' }] });
  await openRoute(page, franksPaladin, '[data-testid="army-cost-page"]', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  await page.getByRole('checkbox', { name: '第 1 行 确认形态' }).check();
  await pickEntityOption(page, '#army-supply-building-0', { label: '马厩' });
  await page.getByRole('radio', { name: '仅按当前已完成研究' }).check();
  const countInput = page.locator('#army-supply-count-0');
  await countInput.fill('1');
  await countInput.press('Enter');
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await countInput.fill('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await countInput.press('Enter');
  await expect(page.getByTestId('production-step-diff')).toContainText('(+120)');
  await expect(page.getByTestId('production-step-diff')).toContainText('(+150)');
  const colors = await resolveThemeColors(page);
  const checkNeutral = async (label: string) => {
    const hits = await page.evaluate((c) => {
      const root = document.querySelector('[data-testid="army-supply-page"]')!;
      const issues: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>('.production-metric-cell, .production-metric-cell *, .production-step-delta')) {
        const cs = getComputedStyle(el);
        if (cs.color === c.bad || cs.backgroundColor === c.badSoft) issues.push(`bad:${el.className}:${el.textContent?.slice(0, 16)}`);
        if (el.classList.contains('production-step-delta') && cs.color === c.good) issues.push(`good:${el.textContent?.slice(0, 16)}`);
      }
      return issues;
    }, colors);
    expect(hits, label).toEqual([]);
  };
  await checkNeutral('dark@1280 army-supply +1');
  await countInput.fill('1');
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await countInput.press('Enter');
  await expect(page.getByTestId('production-step-diff')).toContainText('(−120)');
  await expect(page.getByTestId('production-step-diff')).toContainText('(−150)');
  await checkNeutral('dark@1280 army-supply -1');
});

test('issue 2584: 勃艮第稳态与供给双向无损往返、恢复默认清科技防复活与回执关闭焦点', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, '/formations?civ=Burgundians&age=4&route=burgundians-halberdier-handcannon-bbc&unlock=47&pace=2&reseed=1', '[data-testid="fm-action-production"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  await expect(page.getByTestId('production-origin-banner')).toBeVisible();

  // 展开供给并设置 5 件圣物（含前导零 05）与葡萄园
  await page.locator('#production-supply-toggle').click();
  await page.getByLabel('启用多元供给与文明采集修正').check();
  const relicInput = page.locator('#production-supply-relics');
  await relicInput.fill('05');
  await relicInput.press('Enter');
  await expect(page.getByTestId('production-origin-diff')).toContainText('圣物从 0 件调到 5 件');

  // 不改队列应用带回 -> 保留 pace=2、reseed=1、relics=5，不写 queue
  await page.getByTestId('production-apply-backfill').click();
  await expect(page).toHaveURL(/#\/formations\?.*pace=2/);
  await expect(page).toHaveURL(/reseed=1/);
  await expect(page).toHaveURL(/relics=5/);
  await expect(page).not.toHaveURL(/queue=/);
  await expect(page.getByTestId('fm-steady-relics-extra')).toContainText('5 件（来自持续生产）');
  await expectNoHorizontalOverflow(page, 'roundtrip 1280');

  // 关闭回执 -> 焦点回到 #fm-steady-heading；面板保持展开且移除来源后缀，手动收起后芯片显示 圣物 5 件
  await page.getByTestId('fm-dismiss-backfill-summary').click();
  await expect(page.locator('#fm-steady-heading')).toBeFocused();
  await expect(page.getByTestId('fm-steady-relics-extra')).toHaveText('5 件');
  await page.getByTestId('fm-steady-supply-toggle').click();
  await expect(page.getByTestId('fm-steady-supply-toggle')).toContainText('圣物 5 件');
});

test('issue 2584: 恢复供给默认值清除勃艮第葡萄园/越南纸币/魏屯田科技且回程不复活', async ({ page }) => {
  test.setTimeout(120_000);
  const cases = [
    {
      label: 'Burgundians vineyards 754',
      from: '/formations?civ=Burgundians&age=4&route=burgundians-halberdier-handcannon-bbc&unlock=47&vin=1',
      techId: '754',
      forbiddenParams: [/[?&]vin=1(?:&|$)/],
    },
    {
      label: 'Vietnamese paperMoney 629',
      from: '/formations?civ=Vietnamese&age=4&route=vietnamese-halberdier-rattan&pm=1',
      techId: '629',
      forbiddenParams: [/[?&]pm=1(?:&|$)/],
    },
    {
      label: 'Wei tuntian 1061',
      from: '/formations?civ=Wei&age=4&route=wei-heavy-cavalry-elite-skirmisher&tuntian=1&tunt=40',
      techId: '1061',
      forbiddenParams: [/[?&]tuntian=1(?:&|$)/, /[?&]tunt=/],
    },
  ] as const;

  for (const c of cases) {
    await openRoute(page, c.from, '[data-testid="fm-action-production"]', { viewport: { width: 1280, height: 900 } });
    await page.getByTestId('fm-action-production').click();
    await expect(page, c.label).toHaveURL(/#\/production\?.*fm=/);
    await expect(page.getByTestId('production-origin-banner'), c.label).toBeVisible();

    const supplyToggle = page.locator('#production-supply-toggle');
    if ((await supplyToggle.getAttribute('aria-expanded')) !== 'true') await supplyToggle.click();
    const relicInput = page.locator('#production-supply-relics');
    await relicInput.fill('21');
    await relicInput.press('Enter');
    const resetBtn = page.locator('.production-errors').getByRole('button', { name: '恢复供给默认值' });
    await expect(resetBtn, c.label).toBeVisible();
    await resetBtn.click();

    const prodHash = await page.evaluate(() => window.location.hash);
    const prodParams = new URLSearchParams(prodHash.split('?')[1] ?? '');
    const techs = (prodParams.get('techs') ?? '').split(',').filter(Boolean);
    expect(techs, `${c.label} techs`).not.toContain(c.techId);
    for (const re of c.forbiddenParams) expect(prodHash, `${c.label} prod hash`).not.toMatch(re);

    await page.getByTestId('production-apply-backfill').click();
    await expect(page, c.label).toHaveURL(/#\/formations\?/);
    const backHash = await page.evaluate(() => window.location.hash);
    for (const re of c.forbiddenParams) expect(backHash, `${c.label} back hash`).not.toMatch(re);
  }
});

test('eco-payoff and production handoff preserves non-preset walk/farm decimals and fallback suffix (issue 2614)', async ({ page }) => {
  await openRoute(page, '/eco-payoff?civ=Britons&age=3&target=202&known=&distance=1.5&farm=1.5&minutes=10&food=10&wood=10&gold=0&stone=0', '[data-testid="eco-balance"]', {
    viewport: { width: 1280, height: 900 },
  });
  const toProd = page.locator('.tool-foot a', { hasText: '持续生产工具' });
  await expect(toProd).toHaveAttribute('href', /walk=1\.5.*farm=1\.5|farm=1\.5.*walk=1\.5/);
  await toProd.click();
  await expect(page.getByRole('combobox', { name: '木金石单程距离', exact: true })).toHaveValue('1.5');
  await expect(page.getByRole('combobox', { name: '农田单程距离', exact: true })).toHaveValue('1.5');
  const toEco = page.locator('.tool-foot a', { hasText: '经济科技收益' });
  await expect(toEco).toHaveAttribute('href', /distance=1\.5.*farm=1\.5|farm=1\.5.*distance=1\.5/);
});

test('issue 2621: 冷开零 relicIncome 请求、fm= 来源仅标捕鱼船与非农田食物及往返保活 n=30', async ({ page }) => {
  test.setTimeout(90_000);
  const relicHits: string[] = [];
  page.on('request', (req) => { if (req.url().includes('/assets/relicIncome-')) relicHits.push(req.url()); });

  // 1. 冷开 #/production：0 次 relicIncome 请求，无来源不显示徽标
  await openRoute(page, '/production', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  expect(relicHits).toHaveLength(0);
  await page.locator('#production-supply-toggle').click();
  await expect(page.getByTestId('supply-origin-only-fish')).toHaveCount(0);
  await expect(page.getByTestId('supply-origin-only-food')).toHaveCount(0);

  // 2. 由带 n=30 的帝王阵容进入 #/production：捕鱼船与非农田食物显式标注不带回
  await openRoute(page, '/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=30', '[data-testid="fm-action-production"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  const toggle = page.locator('#production-supply-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.getByTestId('supply-origin-only-fish')).toContainText('仅持续生产生效（不带回阵容推荐）');
  await expect(page.getByTestId('supply-origin-only-food')).toContainText('仅持续生产生效（不带回阵容推荐）');

  // 3. 设 1 圣物 + 1 捕鱼船 -> 应用带回保留 n=30、带回 relics=1 且回执提示捕鱼船未计入
  await page.getByLabel('启用多元供给与文明采集修正').check();
  const relicInput = page.locator('#production-supply-relics');
  await relicInput.fill('1');
  await relicInput.press('Enter');
  const shipInput = page.locator('#production-supply-ships');
  await shipInput.fill('1');
  await shipInput.press('Enter');
  await page.getByTestId('production-apply-backfill').click();
  await expect(page).toHaveURL(/#\/formations\?.*n=30/);
  await expect(page).toHaveURL(/[?&]relics=1(?:&|$)/);
  await expect(page.getByTestId('fm-backfill-summary')).toContainText('捕鱼船（1 艘）');
  await expect(page.getByTestId('fm-dismiss-backfill-summary')).toHaveAccessibleName('收起提示');
  await page.getByTestId('fm-dismiss-backfill-summary').click();
  await expect(page.locator('#fm-steady-heading')).toBeFocused();

  // P1-2 同源越界对照：由葡萄牙帝王带 fm= 进入生产页，大商站整串输入 100 不截断、报错并禁用带回
  await openRoute(page, '/formations?civ=Portuguese&age=4&route=portuguese-arbalest-halberdier-bbc&unlock=47', '[data-testid="fm-action-production"]', { viewport: { width: 1280, height: 900 } });
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  if ((await page.locator('#production-supply-toggle').getAttribute('aria-expanded')) !== 'true') await page.locator('#production-supply-toggle').click();
  const prodFeit = page.locator('#production-supply-feitoria');
  await prodFeit.click();
  await prodFeit.selectText();
  await page.keyboard.insertText('100');
  await expect(prodFeit).toHaveValue('100');
  await expect(prodFeit).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('production-apply-backfill')).toBeDisabled();
});

test('production train-total and army-cost handoff to mixed duel bPending while excluded modes omit bar (issue 2619)', async ({ page }) => {
  // train-total 10 Paladin + 6 Halberdier -> mixed duel bPending=true
  await openRoute(page, '/production?mode=train-total&civ=Franks&age=4&units=569%3A10%2C359%3A6', '[data-testid="train-total-duel-handoff"]', { viewport: { width: 1280, height: 900 } });
  const ttBar = page.locator('[data-testid="train-total-duel-handoff"]');
  await expect(ttBar).toContainText('游侠 × 10');
  await expect(ttBar).toContainText('长戟兵 × 6');
  const ttCta = page.locator('[data-t="train-total-duel-handoff-cta"]');
  await expect(ttCta).toHaveAttribute('href', /#\/duel\?m=mix/);
  await ttCta.click();
  await expect(page).toHaveURL(/#\/duel\?m=mix/);
  await expect(page).not.toHaveURL(/[?&]mb=/);

  // army-cost 1800 + 47 planned -> retains chemistry (47) and explains research fee boundary
  await openRoute(
    page,
    '/production?mode=army-cost&acv=1&acdata=188329&civ=Armenians&age=4&acunits=%5B%7B%22unit%22%3A1800%2C%22qty%22%3A%2210%22%7D%5D&acdone=%5B%5D&actargets=%5B%22t%3A47%22%5D',
    '[data-testid="army-cost-duel-handoff"]',
    { viewport: { width: 1280, height: 900 } },
  );
  const acBar = page.locator('[data-testid="army-cost-duel-handoff"]');
  await expect(acBar).toContainText('化学');
  await expect(acBar).toContainText('一次性研究与升级费不折算为兵力');
  await expect(page.locator('[data-t="army-cost-duel-handoff-cta"]')).toHaveAttribute('href', /%2247%22/);

  // Excluded modes: sustained default & train-compare omit handoff bar
  await openRoute(page, '/production', '[data-testid="production-page"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-testid="train-total-duel-handoff"], [data-testid="army-cost-duel-handoff"]')).toHaveCount(0);
  await openRoute(page, '/production?mode=train-compare&v=1&unit=38&age=3&n=10', '[data-testid="train-compare-page"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-testid="train-total-duel-handoff"], [data-testid="army-cost-duel-handoff"]')).toHaveCount(0);
});
