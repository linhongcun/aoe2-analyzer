import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

const AB = 'a=359.Byzantines.4.f.&b=569.Franks.4.f.';

test('顶层 4 模式切换、A/B 互换覆全模式、不可用单位与坏深链恢复', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=1', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  const mode = page.getByRole('radiogroup', { name: '模式', exact: true });
  await expect(mode.getByRole('radio')).toHaveCount(4);

  // 1v1 A/B 互换与还原
  const beforeUrl = page.url();
  const swap = page.getByRole('button', { name: '互换 A、B 双方', exact: true });
  await swap.click();
  expect(hashParams(page.url()).get('a')).toBe('359.Japanese.4.f');
  expect(hashParams(page.url()).get('b')).toBe('569.Franks.4.f');
  await swap.click();
  expect(page.url()).toBe(beforeUrl);

  // 等资源互换保留 bud
  await openHash('/duel?a=38.Franks.3.f&b=329.Berbers.3.f&m=r&bud=3000', { ready: '#duel-res' });
  await swap.click();
  expect(hashParams(page.url()).get('bud')).toBe('3000');
  expect(hashParams(page.url()).get('a')).toBe('329.Berbers.3.f');

  // 不可用单位：禁用混编 + 换文明/换单位引导
  await openHash('/duel?a=569.Aztecs.4.f.&b=359.Japanese.4.f.&m=1', { ready: '#duel-a' });
  const mixRadio = page.getByRole('radiogroup', { name: '模式', exact: true }).getByRole('radio', { name: '混编', exact: true });
  await expect(mixRadio).toBeDisabled();
  await expect(page.locator('#duel-mix-unavail-hint')).toHaveText('请先修正不可用单位，再进入混编。');
  await expect(page.locator('#duel-res')).toHaveCount(0);

  // 坏深链给出 role=status 提示并写回可用默认值
  await openHash('/duel?a=999999.NoSuchCiv.9.x.&b=38.Franks.3.f.&m=1', { ready: '#duel-res' });
  await expect(page.locator('[role="status"]').first()).toBeVisible();
});

test('等资源与等采集时间：文明费用折扣、.5 半价、来源浮层、交换比与升级前后对比', async ({ page, openHash }) => {
  // 拜占庭长戟（26/19 得 66）vs 法兰克游侠（60/75 得 22）
  await openHash(`/duel?m=r&bud=3000&${AB}`, { ready: '[data-t="pk-cost-a"]', viewport: { width: 1280, height: 900 } });
  const costA = page.locator('[data-t="pk-cost-a"]');
  const costB = page.locator('[data-t="pk-cost-b"]');
  await expect(costA.locator('[data-t="pk-count"] b')).toHaveText('66');
  await expect(costA.locator('[data-t="pk-applied"]')).toContainText('已计入：拜占庭');
  await expect(costB.locator('[data-t="pk-count"] b')).toHaveText('22');

  // 高丽弩手 .5 折后价（12.5）与马扎尔来源浮层 Esc 关闭
  await openHash('/duel?m=r&bud=3000&a=24.Koreans.3.c.&b=569.Franks.4.f.', { ready: '[data-t="pk-cost-a"]' });
  await expect(page.locator('[data-t="duel-compare-a"] [data-t="pk-price"]')).toContainText('12.5');
  await openHash('/duel?m=r&bud=3000&a=441.Magyars.4.f.&b=359.Japanese.4.f.', { ready: '[data-t="pk-cost-a"]' });
  await costA.locator('[data-t="pk-src-btn"]').click();
  await expect(costA.locator('[data-t="pk-pop"]')).toBeVisible();
  await expect(costA.locator('[data-t="pk-nocost"]')).toContainText('近战攻击升级免费');
  await page.keyboard.press('Escape');
  await expect(costA.locator('[data-t="pk-pop"]')).toHaveCount(0);

  // N vs M 10v10 交换比（2D 终局帧已损资源与 TradeRow 同源）与 17v27 交换比、等采集时间（不含播种说明）
  await openHash('/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=n&na=10&nb=10', { ready: '[data-t="pk-trade"]' });
  await expect(page.locator('[data-t="pk-trade-loss-b"]')).toContainText('B 损失 600');
  await openHash('/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', { ready: '[data-t="pk-trade"]' });
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(/^1 : \d+\.\d{2}$/);
  const replay17 = page.locator('[data-t="battle-replay"]');
  await replay17.locator('[data-t="replay-marker-end"]').click();
  const lostA17 = Number((await replay17.locator('[data-t="replay-live-lost-a"]').textContent())?.trim());
  const lostB17 = Number((await replay17.locator('[data-t="replay-live-lost-b"]').textContent())?.trim());
  expect(lostA17).toBeGreaterThan(0);
  expect(lostB17).toBeGreaterThan(0);
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(`1 : ${(lostB17 / lostA17).toFixed(2)}`);
  await openHash('/duel?a=38.Franks.3.f.&b=329.Berbers.3.f.&m=t&vil=10&min=10', { ready: '#duel-res' });
  await expect(page.locator('#duel')).toContainText('不含播种');

  // 升级前后对比：保存基准、勾选锻造科技并清除
  await openHash('/duel?a=38.Byzantines.3.&b=38.Byzantines.3.&m=1', { ready: '[data-t="upgrade-comparison"]' });
  const comp = page.locator('[data-t="upgrade-comparison"]');
  if (!(await comp.evaluate((el) => (el as HTMLDetailsElement).open))) await comp.locator('summary').click();
  await comp.getByRole('button', { name: '保存为升级前', exact: true }).click();
  const techDetails = page.locator('#duel-a details.duel-tech');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  await techDetails
    .locator('label.simt')
    .filter({ has: page.getByRole('link', { name: '锻造', exact: true }) })
    .locator('input[type="checkbox"]')
    .check();
  await expect(comp.locator('[data-t="upgrade-added"]')).toContainText('锻造');
  await expect(comp.locator('[data-metric="ab-hits"] td').nth(1).locator('[data-t="upgrade-value"]')).toHaveText(/^12($|[^\d.])/);
  await comp.getByRole('button', { name: '清除比较' }).click();
  await expect(comp.locator('[data-metric]')).toHaveCount(0);
});

test('盈亏平衡（#25）：N vs M 18 门槛三档、1v1 2 门槛、改参变灰重算、200 上限与切模式清空', async ({ page, openHash }) => {
  await openHash(`/duel?${AB}&m=n&na=10&nb=10`, { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-n"]')).toHaveText('18 人');
  const rows = page.locator('#duel-be .be-tab > [data-n]');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('.bx-quick')).toContainText('A 负');
  await expect(rows.nth(1).locator('.bx-quick')).toContainText('A 胜');
  await expect(page).toHaveURL(/be=1/);
  const row18 = page.locator('#duel-be .be-tab > [data-n="18"]');
  await expect(row18).toContainText('2D A 胜', { timeout: 15_000 });
  await expect(row18.locator('.bx-row-open')).toHaveCount(0);
  await page.locator('[data-t="be-open-primary"]').click();
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await expect(page.locator('#duel-res [data-t="duel-engine-pill"]')).toHaveText('2D 逐单位仿真');
  await expect(page.locator('#duel-res .duel-win')).toBeVisible();

  // 1v1 入口 + 改参数变灰 + 重算恢复
  await openHash(`/duel?${AB}&m=1`, { ready: '#duel-res' });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-n"]')).toHaveText('2 人');
  await page.getByRole('radio', { name: '无科技' }).first().click();
  await expect(page.locator('[data-t="be-stale"]')).toContainText('参数已变，请重新计算');
  await page.getByRole('button', { name: '重新计算' }).click();
  await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);

  // 快速解析平局独立成词，不再并入「A 负」（整页重开验证 be=1 深链自动展开）
  await page.goto('about:blank');
  await openHash('/duel?a=74.Franks.1.&b=74.Franks.1.&m=n&na=10&nb=10&be=1', { ready: '[data-t="be-n"]' });
  await expect(page.locator('#duel-be .be-tab > [data-n="10"] .bx-quick')).toContainText('平局');
  await expect(page.locator('#duel-be .be-tab > [data-n="10"] .bx-quick')).not.toContainText('A 负（含平局）');

  // 200 上限与切模式清空 be=1
  await page.goto('about:blank');
  await openHash('/duel?a=83.Franks.4..&b=569.Franks.4.f.&m=n&na=10&nb=200&be=1', { ready: '[data-t="be-cap"]' });
  await expect(page.locator('[data-t="be-cap"] b')).toHaveText('200 个以内未找到稳定获胜门槛');
  await page.getByRole('radio', { name: '1v1', exact: true }).click();
  await expect(page).not.toHaveURL(/be=1/);
});

test('战斗回放舞台（#1294）与远程边走边射拉扯模式（#1295）：先手齐射、最小射程盲区、40 格触底与脱离接战', async ({ page, openHash }) => {
  // 群战远程先手齐射 + 倍速键盘切换
  await openHash('/duel?a=546.Chinese.4.f.&b=492.Britons.4.f.&m=r&bud=3000', { ready: '[data-t="battle-replay"]', viewport: { width: 1280, height: 900 } });
  const replay = page.locator('[data-t="battle-replay"]');
  const clickMarker = async (kind: string) => {
    const inline = replay.locator(`[data-t="replay-marker-${kind}"]`);
    if (await inline.count()) {
      await inline.first().click();
      return;
    }
    await replay.locator('[data-t="replay-marker-more"]').click();
    await replay.locator(`[data-t="replay-marker-dialog-${kind}"]`).first().click();
  };
  await clickMarker('opening-start');
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText(/远程先手齐射 · 第 \d+ 轮/);
  const speedGroup = replay.getByRole('radiogroup', { name: '回放倍速' });
  await speedGroup.getByRole('radio', { name: '1×', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(speedGroup.getByRole('radio', { name: '2×', exact: true })).toHaveAttribute('aria-checked', 'true');

  // 1v1 最小射程盲区（中国轻骑 vs 条顿手推炮）：2D Canvas + 盲区停火胶囊 + 舞台语义属性
  await openHash('/duel?a=546.Chinese.4.f.&b=36.Teutons.4.f.&m=1', { ready: '[data-t="battle-replay"]' });
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('B 方先发 1 轮');
  await expect(page.locator('[data-t="duel-return-fire"]')).toHaveCount(0);
  await expect(replay.locator('[data-t="replay-marker-return-fire"]')).toHaveCount(0);
  await clickMarker('min-range-enter');
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('盲区停火');
  await expect(replay.locator('.br-stage-wrap')).toHaveAttribute('data-blind-zone', 'b');
  await expect(replay.locator('[data-t="replay-blind-pill-b"]')).toContainText('盲区停火');
  await expect(replay.locator('[data-t="replay-opening-pill-b"]')).toHaveCount(0);
  const hasPixels = await replay.locator('[data-t="replay-stage-canvas"]').evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx || c.width === 0 || c.height === 0) return false;
    const data = ctx.getImageData(0, 0, Math.min(c.width, 64), Math.min(c.height, 64)).data;
    return data.some((v, i) => i % 4 === 3 && v > 0);
  });
  expect(hasPixels).toBe(true);

  // 边走边射未触底（ka=1）与 40 格触底告警 + 双拉扯脱离接战 + A/B 互换同步 ka/kb
  await openHash('/duel?a=474.Magyars.4.f.&b=359.Franks.4.f.&m=r&bud=1000', { ready: '[data-t="duel-kite-block-a"]' });
  await page.locator('[data-t="duel-kite-toggle-a"] [role="radio"]').nth(1).click();
  await expect(page).toHaveURL(/ka=1/);
  await expect(page.locator('[data-t="duel-kite-card"]')).toContainText('A · 边走边射（未触底）');

  await openHash('/duel?a=474.Magyars.4.f.&b=554.Teutons.4.f.&m=n&na=15&nb=30&ka=1', { ready: '[data-t="kite-status-pill"]' });
  await expect(page.locator('[data-t="kite-status-pill"]')).toContainText('已触及 40 格退距上限');
  await expect(page.locator('.br-stage-wrap[data-retreat-cap-a="true"]')).toHaveCount(1);

  await openHash('/duel?a=474.Magyars.4.f.&b=492.Britons.4.f.&m=n&na=30&nb=42&ka=1&kb=1', { ready: '[data-t="duel-disengaged-notice"]' });
  await expect(page.locator('#duel-res .duel-win')).toContainText('未分 · 脱离接战');
  await page.locator('[data-t="duel-kite-toggle-b"] [role="radio"]').first().click();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await expect(page).toHaveURL(/kb=1/);
  await expect(page).not.toHaveURL(/ka=1/);
});

test('N vs M 手工数值校验（#1483）：非法草稿保留、单 alert、互换对调非法值与恢复计算', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=n&na=10&nb=10', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  const na = page.locator('#duel-na');
  const nb = page.locator('#duel-nb');

  for (const bad of ['0', '-5', '201', '1.5', 'abc']) {
    await na.fill(bad);
    await na.blur();
    await expect(na).toHaveValue(bad);
    await expect(na).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#duel-na-error')).toHaveText('A 数量须为 1–200 的整数。');
    await expect(page.locator('[role="alert"]')).toHaveCount(1);
    await expect(page.locator('#duel-res')).toHaveCount(0);
  }

  // 互换同步对调 na/nb 草稿，填入合法值立即恢复
  await na.fill('0');
  await nb.fill('15');
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await expect(na).toHaveValue('15');
  await expect(nb).toHaveValue('0');
  await nb.fill('10');
  await expect(page.locator('#duel-res')).toBeVisible();
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test('科技详情与升级前后对比展开标识（issue 2056）：无障碍契约、键盘点击旋转、多模式、窄屏防挤压、减动效与混编隔离', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });

  const techA = page.locator('#duel-a .duel-tech');
  const techB = page.locator('#duel-b .duel-tech');
  const comp = page.locator('[data-t="upgrade-comparison"]');
  const sumA = techA.locator('> summary');
  const sumB = techB.locator('> summary');
  const sumU = comp.locator('> .upgrade-summary');
  const chevA = sumA.locator('.duel-tech-chevron');
  const chevB = sumB.locator('.duel-tech-chevron');
  const chevU = sumU.locator('.upgrade-chevron');

  // 1. 三处标识存在与无障碍契约
  for (const chev of [chevA, chevB, chevU]) {
    await expect(chev).toBeVisible();
    await expect(chev).toHaveAttribute('aria-hidden', 'true');
    await expect(chev).toHaveCSS('transform', 'none');
  }
  for (const sum of [sumA, sumB, sumU]) {
    await expect(sum).not.toHaveAttribute('aria-expanded');
    await expect(sum).toHaveCSS('list-style-type', 'none');
    const box = await sum.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await expect(sumA).toHaveText('科技详情（已选 7 项）');
  await expect(sumB).toHaveText('科技详情（已选 8 项）');
  await expect(sumU).toHaveText('升级前后对比');

  // 2. 点击与键盘 Enter/Space 旋转联动 + 保存基准手动收起
  await sumA.focus();
  await page.keyboard.press('Enter');
  expect(await techA.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  await expect(chevA).toHaveCSS('transform', /^matrix\(-1,/);

  await sumB.focus();
  await page.keyboard.press('Space');
  expect(await techB.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  await expect(chevB).toHaveCSS('transform', /^matrix\(-1,/);

  await sumU.click();
  expect(await comp.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  await expect(chevU).toHaveCSS('transform', /^matrix\(-1,/);
  await comp.getByRole('button', { name: '保存为升级前', exact: true }).click();
  expect(await comp.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  await expect(chevU).toHaveCSS('transform', /^matrix\(-1,/);
  await sumU.click();
  expect(await comp.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  await expect(chevU).toHaveCSS('transform', 'none');

  // 3. 多模式均渲染 3 处箭头
  for (const query of [
    'a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10',
    'a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000',
    'a=569.Franks.4.f&b=359.Japanese.4.f&m=w&bud=3000',
    'a=569.Franks.4.f&b=359.Japanese.4.f&m=t&vil=10&min=10',
  ]) {
    await openHash(`/duel?${query}`, { ready: '#duel-res' });
    await expect(page.locator('#duel-a .duel-tech > summary .duel-tech-chevron')).toBeVisible();
    await expect(page.locator('#duel-b .duel-tech > summary .duel-tech-chevron')).toBeVisible();
    await expect(page.locator('[data-t="upgrade-comparison"] > .upgrade-summary .upgrade-chevron')).toBeVisible();
  }

  // 4. 390×844 防挤压、不重叠、高度 >= 44
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', { ready: '#duel-res', viewport: { width: 390, height: 844 } });
  await expectNoHorizontalOverflow(page);
  for (const sideId of ['#duel-a', '#duel-b']) {
    const summaryBox = await page.locator(`${sideId} .duel-tech > summary`).boundingBox();
    const linkBox = await page.locator(`${sideId} .duel-transfer-link`).boundingBox();
    expect(summaryBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    if (summaryBox && linkBox) {
      const separated =
        summaryBox.x + summaryBox.width <= linkBox.x + 1 ||
        linkBox.x + linkBox.width <= summaryBox.x + 1 ||
        summaryBox.y + summaryBox.height <= linkBox.y + 1 ||
        linkBox.y + linkBox.height <= summaryBox.y + 1;
      expect(separated).toBe(true);
    }
  }
  expect((await page.locator('[data-t="upgrade-comparison"] > .upgrade-summary').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  // 5. 减少动效偏好
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const durTech = await page.locator('#duel-a .duel-tech > summary .duel-tech-chevron').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
  const durUpgrade = await page.locator('[data-t="upgrade-comparison"] > .upgrade-summary .upgrade-chevron').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
  expect(durTech).toBeLessThanOrEqual(0.001);
  expect(durUpgrade).toBeLessThanOrEqual(0.001);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // 6. 混编模式隔离
  await openHash('/duel?m=mix', { ready: '#duel', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.mix-techs-chevron')).toHaveCount(2);
  await expect(page.locator('.duel-tech-chevron')).toHaveCount(0);
  await expect(page.locator('.upgrade-chevron')).toHaveCount(0);
});
