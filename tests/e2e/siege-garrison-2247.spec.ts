import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, test } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

const healHash = (patch: Record<string, string> = {}) =>
  '/garrison-healing?' +
  new URLSearchParams({
    hv: '1',
    b: '109',
    civ: 'Britons',
    age: '3',
    u: '83',
    entry: 'enter',
    techs: '',
    current: '10',
    target: '25',
    ...patch,
  }).toString();

test.describe('攻城与驻军回血改版验收（#2247）', () => {
  test('攻城：目标差值、计算明细、首轮击毁、分开暂停、复制分治与旧链接提示', async ({ page, openHash }) => {
    test.setTimeout(120_000);

    // 1. 6 台攻城锤对城堡 -> 换城镇中心快 15 秒 -> 切回恢复；展开计算方式核对原精度与 1.7 倍速
    await openHash('/siege?unit=1258&n=6&bldg=82', { ready: '[data-testid="siege-result"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('siege-game-seconds')).toHaveText('25');
    await expect(page.getByTestId('siege-compare-delta-109')).toHaveText('快 15 秒');
    await page.getByTestId('siege-compare-row-109').click();
    await expect(page.getByTestId('siege-game-seconds')).toHaveText('10');
    await expect(page.getByTestId('siege-compare-delta-82')).toHaveText('慢 15 秒');
    await page.getByTestId('siege-compare-row-82').click();
    await expect(page.getByTestId('siege-game-seconds')).toHaveText('25');

    // 2. 围墙 379 移除预告 + 40 台首轮击毁 0 秒 + 瞿折罗战象原精度复算
    await page.getByTestId('siege-defender-techs').getByRole('checkbox', { name: /围墙/ }).check();
    await expect(page.getByTestId('siege-compare-remove-117')).toContainText('切换会移除围墙');
    await page.getByTestId('siege-compare-row-117').click();
    await page.getByTestId('siege-compare-row-82').click();
    await expect(page.getByTestId('siege-target-hp')).toHaveText('4800 HP');

    await openHash('/siege?unit=1258&n=40&bldg=82', { ready: '[data-testid="siege-first-kill"]' });
    await expect(page.getByTestId('siege-game-seconds')).toHaveText('0');
    await expect(page.getByTestId('siege-first-kill')).toContainText('首轮击毁');
    await expect(page.getByTestId('siege-interval')).toHaveText('5 秒');

    await openHash('/siege?unit=1746&n=8&bldg=82&civ=Gurjaras&armor=50%2C51&techs=67%2C68%2C835', { ready: '[data-testid="siege-calc-details"]' });
    await page.locator('[data-testid="siege-calc-details"] > summary').click();
    await expect(page.getByTestId('siege-calc-details')).toContainText('132.853 × 8 = 1062.824');

    // 3. 分开暂停：数量填 0 暂停主算并清旧 #6 附显，预算独立可浏览且载入即恢复；预算改 199 禁用整份复制
    await openHash('/siege?unit=1746&n=7&bldg=82&civ=Bengalis&techs=67%2C68%2C75%2C377%2C833&bage=3', {
      ready: '[data-testid="sbg-pinned"]',
      viewport: { width: 390, height: 844 },
    });
    await expect(page.getByTestId('sbg-pinned')).toBeVisible();
    await page.getByTestId('siege-conditions-toggle').click();
    await page.locator('#siege-count').fill('0');
    await expect(page.getByTestId('siege-invalid')).toBeVisible();
    await expect(page.getByTestId('sbg-pinned')).toHaveCount(0);
    await expect(page.getByTestId('sbg-count-independent')).toBeVisible();
    await expect(page.getByTestId('siege-share-btn')).toBeDisabled();
    // 从预算载入合法方案直接恢复
    await page.locator('[data-testid="sbg-card"] .sbg-card-apply').first().click();
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expect(page.getByTestId('siege-share-btn')).toBeEnabled();

    // 预算 800 -> 199 仅暂停预算并禁用整份分享，点快捷档恢复
    await openHash('/siege?unit=1258&n=4&bldg=82&budget=800', { ready: '[data-testid="sbg-table"]', viewport: { width: 1280, height: 900 } });
    await page.locator('#sbg-budget').fill('199');
    await expect(page.getByTestId('sbg-paused')).toBeVisible();
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await expect(page.getByTestId('siege-share-btn')).toBeDisabled();
    await page.getByRole('group', { name: '常用预算' }).getByRole('button', { name: '800', exact: true }).click();
    await expect(page.getByTestId('sbg-table')).toBeVisible();
    await expect(page.getByTestId('siege-share-btn')).toBeEnabled();

    // 4. 复制条件分治：投石车 280 仅可「复制条件」；瞿折罗 1258 不可训练禁用复制；旧链 n=0 提示调整
    await openHash('/siege?unit=280&n=4&bldg=70', { ready: '[data-testid="siege-unverified"]' });
    await expect(page.getByTestId('siege-share-btn')).toBeEnabled();
    await expect(page.getByTestId('siege-share-btn')).toContainText('复制条件');

    await openHash('/siege?unit=1258&n=4&bldg=82&civ=Gurjaras', { ready: '[data-testid="siege-unverified"]' });
    await expect(page.getByTestId('siege-share-btn')).toBeDisabled();

    await openHash('/siege?n=0&budget=199', { ready: '[data-testid="siege-source-note"]' });
    await expect(page.getByTestId('siege-source-note')).toContainText('旧链接已调整');
  });

  test('攻城：360/390 数量三格独立热区 48/>=58/46 间距 4 与手机首屏结论', async ({ page, openHash }) => {
    for (const width of [360, 390] as const) {
      await openHash('/siege', { ready: '[data-testid="siege-result"]', viewport: { width, height: 844 } });
      await expectNoHorizontalOverflow(page, `siege-first-screen-${width}`);
      // 360/390 首屏结论与操作完全在视口内或核心结论不超出首屏
      const heroBox = await page.getByTestId('siege-result').boundingBox();
      expect(heroBox?.y ?? 999).toBeLessThan(320);
      expect((heroBox?.y ?? 0) + (heroBox?.height ?? 0)).toBeLessThan(844);

      await page.getByTestId('siege-conditions-toggle').click();
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const stepper = page.getByTestId('siege-stepper');
      const minusBox = await stepper.locator('button').first().boundingBox();
      const inputBox = await stepper.locator('input').boundingBox();
      const plusBox = await stepper.locator('button').last().boundingBox();
      expect(minusBox && inputBox && plusBox).toBeTruthy();
      expect(minusBox!.width).toBeGreaterThanOrEqual(48);
      expect(minusBox!.height).toBeGreaterThanOrEqual(46);
      expect(inputBox!.width).toBeGreaterThanOrEqual(58);
      expect(inputBox!.height).toBeGreaterThanOrEqual(46);
      expect(plusBox!.width).toBeGreaterThanOrEqual(48);
      expect(plusBox!.height).toBeGreaterThanOrEqual(46);
      expect(Math.round(inputBox!.x - (minusBox!.x + minusBox!.width))).toBeGreaterThanOrEqual(4);
      expect(Math.round(plusBox!.x - (inputBox!.x + inputBox!.width))).toBeGreaterThanOrEqual(4);

      // 点击 + 按钮右缘内侧不会串位
      await page.mouse.click(plusBox!.x + plusBox!.width - 4, plusBox!.y + plusBox!.height / 2);
      await expect(page.locator('#siege-count')).toHaveValue('5');
      await page.getByTestId('siege-conditions-collapse').click();
      await expect(page.getByTestId('siege-conditions-toggle')).toBeFocused();
    }
  });

  test('驻军回血：极小正时长不归零、织布机 22 上限、单侧草药、驻留与治疗分离及坏链重置', async ({ page, openHash }) => {
    test.setTimeout(120_000);

    // 1. 极小正时长 10 -> 10.001 开草药：不得显示 0 秒
    await openHash(healHash({ techs: '441', current: '10', target: '10.001' }), {
      ready: '[data-testid="healing-seconds"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('healing-seconds')).toHaveText('不足 0.01 游戏秒');
    await page.locator('[data-testid="healing-calc-details"] > summary').click();
    await expect(page.getByTestId('healing-calc-details')).toContainText('0.001667');

    // 2. 织布机 22 上限：10 -> 26 整体无效并暂停主卡和对照，勾 22 恢复至 40 上限，取消 22 即使留 441 仍整体无效
    await openHash(healHash(), { ready: '[data-testid="healing-result"]' });
    await page.getByRole('textbox', { name: '目标 HP', exact: true }).fill('26');
    await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'invalid');
    await expect(page.getByTestId('healing-compare-paused')).toBeVisible();
    await expect(page.getByTestId('healing-share-btn')).toBeDisabled();
    await page.getByRole('checkbox', { name: /^织布机/ }).check();
    await expect(page.getByTestId('healing-max-hp')).toContainText('40 HP');
    await expect(page.getByTestId('healing-seconds')).toHaveText('160 游戏秒');
    await expect(page.getByTestId('healing-after')).toContainText('26.67 游戏秒');
    await page.getByRole('checkbox', { name: /^草药/ }).check();
    await page.getByRole('checkbox', { name: /^织布机/ }).uncheck();
    await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'invalid');
    await expect(page.getByTestId('healing-compare-paused')).toBeVisible();

    // 3. 单侧草药（条顿免费 / 土耳其无草药）均不显示倍率，保留可算侧
    await openHash(healHash({ civ: 'Teutons', b: '82' }), { ready: '[data-testid="healing-seconds"]' });
    await expect(page.getByTestId('healing-seconds')).toHaveText('12.5 游戏秒');
    await expect(page.getByTestId('healing-multiplier')).toHaveCount(0);

    await openHash(healHash({ civ: 'Turks' }), { ready: '[data-testid="healing-seconds"]' });
    await expect(page.getByTestId('healing-seconds')).toHaveText('150 游戏秒');
    await expect(page.getByTestId('healing-multiplier')).toHaveCount(0);

    // 4. 驻留与治疗分离：弩炮零速率（复制条件）、圣物存放（复制条件）、亚美尼亚强化教堂骡车待核实（复制条件）、房屋无候选（禁复制）
    await openHash(healHash({ b: '49', u: '279', entry: 'created' }), { ready: '[data-testid="healing-paused"]' });
    await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'zero-rate');
    await expect(page.getByTestId('healing-share-btn')).toBeEnabled();
    await expect(page.getByTestId('healing-share-btn')).toContainText('复制条件');

    await openHash(healHash({ b: '104', u: '285', entry: 'deposit' }), { ready: '[data-testid="healing-paused"]' });
    await expect(page.getByTestId('healing-result')).toContainText('圣物可存放，但没有治疗资格');
    await expect(page.getByTestId('healing-share-btn')).toContainText('复制条件');

    await openHash(healHash({ b: '1806', civ: 'Armenians', u: '1808', entry: 'enter' }), { ready: '[data-testid="healing-paused"]' });
    await expect(page.getByTestId('healing-result')).toHaveAttribute('data-status', 'unverified');
    await expect(page.getByTestId('healing-share-btn')).toContainText('复制条件');

    await openHash(healHash(), { ready: '[data-testid="healing-result"]' });
    await page.getByLabel('回血建筑').selectOption('70');
    await expect(page.getByTestId('healing-result')).toContainText('当前建筑没有可用驻留单位');
    await expect(page.locator('#healing-result-title')).toHaveText('房屋 · 无可用驻留单位');
    await expect(page.locator('#healing-result-title')).not.toContainText('村民');
    await expect(page.getByTestId('healing-result').locator('.healing-identity img')).toHaveCount(0);
    await expect(page.getByTestId('healing-share-btn')).toBeDisabled();

    // 5. 坏链锁定必须显式重置
    await openHash('/garrison-healing?hv=1&b=109&civ=Britons', { ready: '[data-testid="healing-link-error"]' });
    await expect(page.getByTestId('healing-share-btn')).toHaveCount(0);
    await page.getByRole('button', { name: '重置回血方案' }).click();
    await expect(page.getByTestId('healing-seconds')).toHaveText('150 游戏秒');
  });

  test('资料页入口联调与浏览器后退回焦（#2242 / #2243 / #2227）', async ({ page, openHash }) => {
    test.setTimeout(120_000);

    // 1. 建筑详情城堡 82 -> 算攻城拆这座 -> 后退回焦 building-siege-entry
    await openHash('/building/82', { ready: '[data-testid="building-siege-entry"]', viewport: { width: 1280, height: 900 } });
    await page.getByTestId('building-siege-entry').click();
    await expect(page.getByTestId('siege-source-note')).toContainText('只带入目标建筑');
    await page.goBack();
    await expect(page).toHaveURL(/#\/building\/82$/);
    await expect(page.getByTestId('building-siege-entry')).toBeFocused();

    // 2. 拜占庭帝王城堡 -> 算驻军回血（hv=1）-> 后退回焦 building-healing-entry
    await openHash('/building/82?civ=Byzantines&age=4&profile=full', { ready: '[data-testid="building-healing-entry"]' });
    await page.getByTestId('building-healing-entry').click();
    await expect(page.getByTestId('healing-result')).toContainText('帝王时代');
    await page.goBack();
    await expect(page).toHaveURL(/#\/building\/82\?civ=Byzantines/);
    await expect(page.getByTestId('building-healing-entry')).toBeFocused();

    // 3. 单位详情不列颠攻城锤 1258 -> 算拆建筑 -> 后退回焦 unit-siege-entry
    await openHash('/unit/1258?civ=Britons', { ready: '[data-testid="unit-siege-entry"]' });
    await page.getByTestId('unit-siege-entry').click();
    await expect(page.getByTestId('siege-source-note')).toContainText('只带入攻城单位');
    await page.goBack();
    await expect(page).toHaveURL(/#\/unit\/1258\?civ=Britons$/);
    await expect(page.getByTestId('unit-siege-entry')).toBeFocused();

    // 4. 村民 -> 城堡驻军预览（20 名）-> 按此单位查看驻军回血 -> 后退还原 gv=2 & 20/20 并回焦 -> 再后退回村民详情
    await openHash('/unit/83?civ=Britons', { ready: '[data-host="82"] a' });
    await page.locator('[data-host="82"] a').click();
    await expect(page.getByTestId('garrison-preview')).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: '驻军人数' })).toHaveValue('20');
    const previewLink = page.getByRole('link', { name: '按此单位查看驻军回血' });
    await expect(previewLink).toBeVisible();
    await previewLink.click();
    await expect(page.getByTestId('healing-seconds')).toHaveText('120 游戏秒');
    await page.goBack();
    await expect(page.getByTestId('garrison-preview')).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: '驻军人数' })).toHaveValue('20');
    await expect(page.getByRole('link', { name: '按此单位查看驻军回血' })).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/unit\/83\?civ=Britons$/);
    await expect(page.locator('[data-host="82"] a')).toBeFocused();
  });

  test('双工具 1280/390 × 浅深双主题 Axe WCAG 2A/2AA/2.1A/2.1AA 零违规与结构红线', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    const matrix: readonly [string, string, number, number, 'light' | 'dark'][] = [
      ['/siege', '[data-testid="siege-result"]', 1280, 900, 'light'],
      ['/siege', '[data-testid="siege-result"]', 1280, 900, 'dark'],
      ['/siege', '[data-testid="siege-result"]', 390, 844, 'light'],
      ['/siege', '[data-testid="siege-result"]', 390, 844, 'dark'],
      ['/garrison-healing', '[data-testid="healing-result"]', 1280, 900, 'light'],
      ['/garrison-healing', '[data-testid="healing-result"]', 1280, 900, 'dark'],
      ['/garrison-healing', '[data-testid="healing-result"]', 390, 844, 'light'],
      ['/garrison-healing', '[data-testid="healing-result"]', 390, 844, 'dark'],
    ];

    for (const [route, ready, width, height, theme] of matrix) {
      await openHash(route, { ready, viewport: { width, height }, theme });
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page, `${route}-${width}-${theme}`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      await expectAxeClean(page, {
        include: 'main',
        tags: [...AXE_TAGS],
        label: `${route}-${width}-${theme}`,
      });
    }
  });
});
