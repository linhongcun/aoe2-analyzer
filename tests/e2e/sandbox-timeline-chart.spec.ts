import AxeBuilder from '@axe-core/playwright';
import { activateSandboxChart, expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test, type Page } from './fixtures';

async function assertNoSvgRectOverlap(page: Page, selector: string, label: string) {
  const rects = await page.locator(selector).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { text: el.textContent?.trim() ?? '', l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width };
    }),
  );
  const visible = rects.filter((r) => r.w > 0);
  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const a = visible[i]!;
      const b = visible[j]!;
      const overlap = a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
      expect(overlap, `${label} 碰撞：${a.text} vs ${b.text}`).toBe(false);
    }
  }
}

async function assertAllChartButtonsTouchReady(page: Page) {
  const undersized = await page.locator('.tl-card button:visible').evaluateAll((els) =>
    els.flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return [];
      return r.width >= 44 - 0.5 && r.height >= 44 - 0.5
        ? []
        : [{ text: el.textContent?.trim() || el.getAttribute('aria-label') || '', w: Math.round(r.width), h: Math.round(r.height) }];
    }),
  );
  expect(undersized, '.tl-card 内按钮应均满足 44x44px 触控热区').toEqual([]);
}

test('AC-2 方案 A 四维键盘切换、折线/堆叠闭合、防白板与 P2-3 自动回显后再切换', async ({ page, openHash }) => {
  await openHash('/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&ev=gr:720:c,rs:630:w:4:30', {
    ready: '[data-testid="sbx-time-player"]',
    viewport: { width: 1280, height: 900 },
  });
  await activateSandboxChart(page);

  // 确认已全量替换旧甘特且无双套切换开关
  await expect(page.locator('.tl-row, .tl-bar')).toHaveCount(0);
  await expect(page.locator('[data-series="stone"]')).toHaveCount(0);

  // radioKeyboard 方向键遍历四维 Tab
  const dimGroup = page.getByRole('radiogroup', { name: '时间线曲线维度' });
  await dimGroup.getByRole('radio', { name: '村民分配' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '实时库存' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);

  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '人口与军力' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-series="popCap"]')).toHaveCount(1);
  await expect(page.locator('[data-series="combatArmy"]')).toHaveCount(1);

  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '累计采集' })).toHaveAttribute('aria-checked', 'true');

  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '村民分配' })).toHaveAttribute('aria-checked', 'true');

  // 切换堆叠面积 + 总村民线开关
  await page.locator('[data-shape="area"]').click();
  await expect(page.locator('[data-series="nonGather"]')).toHaveCount(1);
  await expect(page.locator('[data-series-ref="totalVils"]')).toHaveCount(1);
  await page.locator('[data-total-vils-switch]').click();
  await expect(page.locator('[data-series-ref="totalVils"]')).toHaveCount(0);
  await page.locator('[data-total-vils-switch]').click();
  await expect(page.locator('[data-series-ref="totalVils"]')).toHaveCount(1);

  // 防白板保护：逐一隐藏至仅剩 nonGather 后拦截最后 1 条
  for (const id of ['food', 'wood', 'gold']) {
    await page.locator(`[data-legend-series="${id}"]`).click();
    await expect(page.locator(`[data-series="${id}"]`)).toHaveCount(0);
  }
  await page.locator('[data-legend-series="nonGather"]').click();
  await expect(page.getByTestId('tlc-wb-hint')).toBeVisible();
  await expect(page.locator('[data-series="nonGather"]')).toHaveCount(1);

  // P2-3：切回阶梯折线后自动回显三资源并清零提示；再点隐藏食物仅隐藏食物，木/金保留可见
  await page.locator('[data-shape="step"]').click();
  await expect(page.getByTestId('tlc-wb-hint')).toHaveCount(0);
  await expect(page.locator('[data-series="food"]')).toHaveCount(1);
  await expect(page.locator('[data-series="wood"]')).toHaveCount(1);
  await expect(page.locator('[data-series="gold"]')).toHaveCount(1);
  await page.locator('[data-legend-series="food"]').click();
  await expect(page.locator('[data-series="food"]')).toHaveCount(0);
  await expect(page.locator('[data-series="wood"]')).toHaveCount(1);
  await expect(page.locator('[data-series="gold"]')).toHaveCount(1);
});

test('AC-3 & AC-4 跨维读数条、锁定与键盘步进播报、骚扰落点与卡点跳步解耦', async ({ page, openHash }) => {
  await openHash('/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&ev=gr:720:c,rs:630:w:4:30', {
    ready: '[data-testid="sbx-time-player"]',
    viewport: { width: 1280, height: 900 },
  });
  await activateSandboxChart(page);

  const readout = page.getByTestId('tl-readout');
  await expect(readout).toContainText('默认 · 到达城堡');
  await expect(page.locator('[data-errband]').first()).toHaveAttribute('data-early', /\d/);
  await expect(page.locator('[data-anomaly]').first()).toBeAttached();
  await expect(page.locator('[data-harass-win="raid_shelter"]')).toHaveAttribute('data-harass-target', 'wood');
  await expect(page.getByTestId('tl-legend-harass')).toBeVisible();

  // 点击画布本体（含卡点/骚扰区）一律优先锁定读数，不写入 ?step=
  const svg = page.locator('.tlc-svg');
  await svg.scrollIntoViewIfNeeded();
  const svgRect = (await svg.boundingBox())!;
  const sBox = (await page.locator('[data-harass-win="raid_shelter"]').first().boundingBox())!;
  await svg.click({ position: { x: sBox.x - svgRect.x + sBox.width / 2, y: sBox.y - svgRect.y + sBox.height / 2 } });
  await expect(readout).toContainText('已锁定');
  await expect(readout).toContainText('外部骚扰：');
  await expect(readout).toContainText('躲TC·转场');
  await expect(page.getByTestId('tlc-unlock')).toBeVisible();
  expect(hashParams(page.url()).get('step')).toBeNull();

  // 键盘操控画布 + sr-only 实时播报（精确 0.1s 时钟）
  const wrap = page.locator('.tlc-svg-wrap');
  await wrap.focus();
  await page.keyboard.press('Home');
  await expect(readout).toContainText('0:00');
  await expect(page.getByTestId('tlc-sr-live')).toContainText('0:00');
  await page.keyboard.press('ArrowRight');
  await expect(readout).toContainText('0:10');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(readout).toContainText('0:40');
  await page.keyboard.press('Escape');
  await expect(readout).toContainText('默认 · 到达城堡');
  await expect(page.getByTestId('tlc-unlock')).toHaveCount(0);

  // 顶部重复主卡点轨已移除；页头唯一主卡点跳步切到步骤清单并卸载图表
  await expect(page.locator('.tlc-top-rail')).toHaveCount(0);
  await expect(page.getByTestId('sbx-top-bottleneck-btn')).toHaveCount(1);
  await page.getByTestId('sbx-top-bottleneck-btn').click();
  await expect.poll(() => hashParams(page.url()).get('step')).not.toBeNull();
  await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('timeline-chart')).toHaveCount(0);
  await activateSandboxChart(page);
  await expect(page.locator('[data-selected-step-line]'), '回曲线后保留跳步选中竖线').toHaveCount(1);

  // 估算弹窗保留正常
  await page.getByRole('button', { name: '估算', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '估算说明' })).toBeVisible();
});

test('AC-5 自由推演 hz=25 纵深延展分界线与 cbo-horizon-snap 数值口径逐位一致', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/sandbox?mode=custom&v=1&civ=Bengalis&map=arena&bld=82:1&prod=83:109:1,1759:82:1&hz=25', {
    ready: '[data-testid="cbo-horizon-snap"]',
    viewport: { width: 1280, height: 900 },
  });

  await activateSandboxChart(page);
  await expect(page.locator('[data-horizon-divider]')).toHaveCount(1);
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);
  await expect(page.locator('[data-bonus-marker]').first()).toBeAttached();

  await page.getByTestId('sbx-horizon-snap-toggle').click();
  const snapText = await page.getByTestId('cbo-horizon-snap').innerText();
  const vilsMatch = /(\d+)\s*民/.exec(snapText);
  const gatheredMatch = /累计总采集\s*([0-9,]+)/.exec(snapText);
  expect(snapText).not.toContain('第 1 层');
  expect(snapText).not.toContain('第 3 层');
  expect(vilsMatch, 'cbo-horizon-snap 应含活村民数').not.toBeNull();
  expect(gatheredMatch, 'cbo-horizon-snap 应含累计总采集').not.toBeNull();

  await page.locator('.tlc-svg-wrap').focus();
  await page.keyboard.press('End');
  const readout = page.getByTestId('tl-readout');
  await expect(readout).toContainText('25:00');
  await expect(readout).toContainText('纵深延展段（动态配工）');
  await expect(readout).toContainText(`总 ${vilsMatch![1]} 民`);
  await expect(readout).toContainText(gatheredMatch![1]!);

  // 未开 hz 时不误触发 cbo-horizon-snap 与分界线
  await openHash('/sandbox?mode=custom&v=1&civ=Bengalis&map=arena&bld=82:1&prod=83:109:1,1759:82:1', {
    ready: '[data-testid="sbx-time-player"]',
  });
  await activateSandboxChart(page);
  await expect(page.getByTestId('cbo-horizon-snap')).toHaveCount(0);
  await expect(page.locator('[data-horizon-divider]')).toHaveCount(0);
});

test('AC-6 同页调参保留已选维度且 URL 零侵入', async ({ page, openHash }) => {
  await openHash('/sandbox?v=1&civ=Franks&age=2&bld=101:1&prod=83:109:1,448:101:1', {
    ready: '[data-testid="sbx-time-player"]',
    viewport: { width: 1280, height: 900 },
  });
  await activateSandboxChart(page);
  const dimGroup = page.getByRole('radiogroup', { name: '时间线曲线维度' });
  await dimGroup.getByRole('radio', { name: '实时库存' }).click();
  await expect(dimGroup.getByRole('radio', { name: '实时库存' })).toHaveAttribute('aria-checked', 'true');

  // 未改配置的同代编辑返回：恢复经济曲线页签与已选维度。
  await page.getByTestId('sbx-edit-config-btn').click();
  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByTestId('sbx-tab-chart')).toHaveAttribute('aria-selected', 'true');
  await expect(dimGroup.getByRole('radio', { name: '实时库存' })).toHaveAttribute('aria-checked', 'true');

  // 走距会触发新一代实算：按 D1 默认回到动画/12×；chartPrefs 作为阅读偏好仍然保留。
  await page.getByTestId('sbx-edit-config-btn').click();
  await page.getByTestId('cbo-adv-toggle').click();
  await page.getByRole('radio', { name: '远', exact: true }).click();
  await expect.poll(() => hashParams(page.url()).get('dist')).toBe('7');
  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-rate-12')).toHaveAttribute('aria-checked', 'true');
  await activateSandboxChart(page);
  await expect(dimGroup.getByRole('radio', { name: '实时库存' })).toHaveAttribute('aria-checked', 'true');

  // 文明替换会按既有规则即时重算为新一代：回动画/12×；曲线偏好仍不写入 URL 且保留。
  await page.getByTestId('sbx-edit-config-btn').click();
  await pickCiv(page, '#bociv', 'Bengalis');
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Bengalis');
  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-rate-12')).toHaveAttribute('aria-checked', 'true');
  await activateSandboxChart(page);
  await expect(dimGroup.getByRole('radio', { name: '实时库存' })).toHaveAttribute('aria-checked', 'true');

  const params = hashParams(page.url());
  for (const forbidden of ['dim', 'shape', 'view', 'series', 'chart']) {
    expect(params.has(forbidden), `URL 不应写入图表视角键 ${forbidden}`).toBe(false);
  }
});

test('AC-7 四宽双主题（1280/960/390/360 x 浅深）零溢出、零折行、零撞字、触控锁定、纵向留白与 Axe 0 违规', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const routes = [
    '/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&ev=gr:720:c,rs:630:w:4:30',
    '/sandbox?v=1&civ=Britons&age=2&bld=101:1&prod=83:109:1,448:101:1&house=0',
  ] as const;

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 960, 390, 360] as const) {
      await openHash(routes[0], { ready: '[data-testid="sbx-time-player"]', viewport: { width, height: 900 }, theme });
      await activateSandboxChart(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoHorizontalOverflow(page);
      await expectNoWrappedNums(page, '#builds');
      await assertNoSvgRectOverlap(page, '[data-x-tick]', `${theme}@${width} X 轴刻度`);
      await assertNoSvgRectOverlap(page, '[data-age-label]', `${theme}@${width} 时代微轨标签`);
      await assertAllChartButtonsTouchReady(page);

      if (width === 390 || width === 1280) {
        const axe = await new AxeBuilder({ page }).include('[data-testid="timeline-chart"]').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations, `${theme}@${width} Axe 违规`).toEqual([]);
      }
    }

    // 360px 不列颠无自动造房卡人口压测 + 触控锁定/解锁
    await openHash(routes[1], { ready: '[data-testid="sbx-time-player"]', viewport: { width: 360, height: 844 }, theme });
    await activateSandboxChart(page);
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNums(page, '#builds');
    await assertNoSvgRectOverlap(page, '[data-x-tick]', `${theme}@360 卡人口 X 轴刻度`);
    await assertAllChartButtonsTouchReady(page);

    const svg = page.locator('.tlc-svg');
    await svg.scrollIntoViewIfNeeded();
    const svgBox = (await svg.boundingBox())!;
    await svg.click({ position: { x: svgBox.width * 0.55, y: 80 } });
    await expect(page.getByTestId('tlc-unlock')).toBeVisible();
    await assertAllChartButtonsTouchReady(page);
    await page.getByTestId('tlc-unlock').click();
    await expect(page.getByTestId('tlc-unlock')).toHaveCount(0);
  }

  // <=720px 下 .tl-card 纵向 padding > 0
  await openHash('/sandbox?v=1&civ=Bengalis&map=arena&bld=82:1&prod=83:109:1,1759:82:1', {
    ready: '[data-testid="sbx-time-player"]',
    viewport: { width: 390, height: 844 },
  });
  await activateSandboxChart(page);
  const customPad = await page.locator('.tl-card').evaluate((el) => {
    const cs = getComputedStyle(el);
    return [parseFloat(cs.paddingTop), parseFloat(cs.paddingBottom)];
  });
  expect(customPad[0]).toBeGreaterThan(0);
  expect(customPad[1]).toBeGreaterThan(0);
});
