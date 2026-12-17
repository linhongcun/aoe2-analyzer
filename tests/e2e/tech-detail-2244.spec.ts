import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, pickCiv, test, watchPageErrors } from './fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function assertTechA11y(page: Parameters<typeof expectNoHorizontalOverflow>[0], label: string) {
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('#tech').withTags(WCAG_TAGS).analyze();
  expect(
    axe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
    })),
    label,
  ).toEqual([]);
}

test('血统主路径：目录往返、三档报价、行内试算直达模拟器并回程、筛选空态与清除恢复', async ({ page, openHash }) => {
  await openHash('/techs?building=101&sort=time', { ready: '#tgrid .tech-row', viewport: { width: 1280, height: 900 } });
  const ids = await page.locator('#tgrid .tech-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-tech-id')));
  expect(ids.indexOf('39')).toBeGreaterThanOrEqual(0);
  expect(ids.indexOf('435')).toBeGreaterThan(ids.indexOf('39'));

  await page.locator('#tgrid .tech-row[data-tech-id="435"] .tech-name-link').click();
  await expect(page).toHaveURL(/#\/tech\/435$/);
  await expect(page.locator('#tech h1')).toContainText('血统');
  await page.locator('nav.crumbs a', { hasText: '科技' }).click();
  await expect(page).toHaveURL(/building=101/);
  await expect(page).toHaveURL(/sort=time/);

  // 深链直达蒙古城堡骑士试算 -> 进入模拟器 -> 后退恢复
  await openHash('/tech/435?tab=affects&civ=Mongols&age=3&target=u38', { ready: '[data-t="inline-sim-panel"]', viewport: { width: 1280, height: 900 } });
  const simPanel = page.locator('[data-t="inline-sim-panel"]');
  await expect(simPanel).toContainText('100');
  await expect(simPanel).toContainText('120');
  await expect(simPanel).toContainText('+20');
  await expect(simPanel).toContainText('+20%');
  await expect(simPanel.locator('[data-t="inline-sim-cost"]')).toContainText('150');
  await expect(simPanel.locator('[data-t="inline-sim-cost"]')).toContainText('100');
  await expect(simPanel.locator('[data-t="inline-sim-cost"]')).toContainText('50 秒');

  const toolLink = simPanel.locator('[data-t="inline-sim-tool-link"]');
  await expect(toolLink).toHaveAttribute('href', '#/simulator?u=38&civ=Mongols&age=3&techs=435');
  await toolLink.click();
  await expect(page).toHaveURL(/#\/simulator\?u=38&civ=Mongols&age=3&techs=435/);
  await expect(page.locator('#simwork .simtab')).toContainText('120');

  await page.goBack();
  await expect(page).toHaveURL(/#\/tech\/435\?.*civ=Mongols.*target=u38/);
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('120');

  // 切中国保留骑士 38 与城堡报价 135 食 90 金；再清除时代看三档报价
  await pickCiv(page, '#affciv', 'Chinese');
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('135');
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('90');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('120');

  // 切换时代至不指定看中国三档报价
  await page.locator('#tech-age-picker').click();
  await page.locator('.agep-panel [role="option"][data-option-value=""]').click();
  await expect(page.locator('[data-t="cond-price-bands"] .td-price-band')).toHaveCount(3);
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('142.5');
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('127.5');

  // 切封建：骑士过早提示改为城堡时代，不静默升级
  await page.locator('#tech-age-picker').click();
  await page.locator('.agep-panel [role="option"][data-option-value="2"]').click();
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveAttribute('data-state', 'age-too-early');
  await expect(page.locator('[data-t="sim-switch-age"]')).toHaveText('改为城堡时代');

  // 蒙古血统选弓兵搜「蒙古突骑」-> 切中国筛空 -> 清空对象筛选不复选旧目标
  await openHash('/tech/435?tab=affects&civ=Mongols&group=archer&q=%E8%92%99%E5%8F%A4%E7%AA%81%E9%AA%91', {
    ready: '#affects',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="affects-count"]')).toContainText('1 / 6 组');
  await pickCiv(page, '#affciv', 'Chinese');
  await expect(page.locator('[data-t="affects-filter-empty"]')).toBeVisible();
  await page.getByRole('button', { name: '清空对象筛选', exact: true }).click();
  await expect(page.locator('[data-t="affects-count"]')).toContainText('3 / 3 组');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveCount(0);

  // 法兰克不可研究提示文明本身加成
  await pickCiv(page, '#affciv', 'Franks');
  await expect(page.locator('[data-t="cond-unavailable"]')).toContainText('骑兵生命值加成来自文明本身');
  await expect(page.locator('[data-t="affects-unavailable"]')).toBeVisible();
});

test('独轮推车骡车边界、救赎纯说明态、铸铁前置、瞭望箭塔建筑模拟、7 对冲突与研究关系', async ({ page, openHash }) => {
  // 独轮推车 213：亚美尼亚骡车边界 + 双源运载说明
  await openHash('/tech/213?civ=Armenians&age=2&target=b1808', { ready: '[data-t="inline-sim-panel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="carry-capacity-note"]')).toContainText('1.2695');
  await expect(page.locator('[data-t="carry-capacity-note"]')).toContainText('均不用于骡车');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveAttribute('data-state', 'unsimulatable');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('建筑模拟器不显示骡车移速');

  // 救赎 316：纯说明态、无作用对象表与试算按钮、31/56、475 金 50 秒
  await openHash('/tech/316', { ready: '#tech h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="effect-mode-badge"]')).toHaveText('文字说明');
  await expect(page.locator('#affects')).toHaveCount(0);
  await expect(page.locator('[data-t="catalog-cost"]')).toContainText('475');
  await expect(page.locator('[data-t="catalog-time"]')).toHaveText(/50\s*秒/);
  await expect(page.locator('#tech-civs')).toContainText('31/56');

  // 铸铁 68：马扎尔城堡骑士保留锻造 67、11 -> 12、两项免费共 125 秒；西班牙 220 食 0 金
  await openHash('/tech/68?civ=Magyars&age=3&target=u38', { ready: '[data-t="inline-sim-panel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('11');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('12');
  await expect(page.locator('[data-t="inline-sim-cost"]')).toContainText('125 秒');
  await expect(page.locator('[data-t="inline-sim-tool-link"]')).toHaveAttribute('href', '#/simulator?u=38&civ=Magyars&age=3&techs=67,68');

  await openHash('/tech/68?civ=Spanish&age=3', { ready: '[data-t="cond-price-bands"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('220');
  await expect(page.locator('[data-t="cond-price-bands"]')).toContainText('0');

  // 箭羽 199：蒙古封建瞭望箭塔 79 -> 直达建筑模拟器
  await openHash('/tech/199?civ=Mongols&age=2&target=b79', { ready: '[data-t="inline-sim-panel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('5');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('6');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('8 格');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('9 格');
  const bSimLink = page.locator('[data-t="inline-sim-tool-link"]');
  await expect(bSimLink).toHaveAttribute('href', '#/building/79?tab=sim&civ=Mongols&age=2&techs=199');
  await bSimLink.click();
  await expect(page).toHaveURL(/#\/building\/79\?tab=sim&civ=Mongols&age=2&techs=199/);
  await expect(page.locator('#building h1')).toContainText('瞭望箭塔');

  // 7 对冲突：工兵 321 法兰克资格待核 + 文明章列 4 个待核文明
  await openHash('/tech/321?civ=Franks', { ready: '[data-t="cond-conflict"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="cond-conflict"]')).toContainText('法兰克的研究资格待核');
  await expect(page.locator('[data-t="affects-conflict"]')).toBeVisible();
  await expect(page.locator('[data-t="civ-conflicts"]')).toContainText('4 个');

  // 钓线 906 与箭羽目录关联非前置说明
  await openHash('/tech/906', { ready: '[data-t="catalog-pre-not-req"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="catalog-pre-not-req"]')).toContainText('箭羽是目录前一项，研究钓线不要求先研究箭羽');

  // 跨规则同目标严格仅展开 1 个行内试算面板：射箭槽 608 / 箭羽 199 组合行 / 海上霸主 624
  await openHash('/tech/608?civ=Britons&age=4&target=b79', { ready: '[data-t="inline-sim-panel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveCount(1);
  await expect(page.locator('#affects .td-aff-row-block.is-selected')).toHaveCount(1);

  await openHash('/tech/199?civ=Malay&age=4', { ready: '#affects [data-row-key="combo-23:b:45"]', viewport: { width: 1280, height: 900 } });
  await page.locator('#affects [data-row-key="combo-23:b:45"] [data-t="row-sim-btn"]').click();
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveCount(1);
  await expect(page.locator('#affects .td-aff-row-block.is-selected')).toHaveCount(1);
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveAttribute('data-state', 'combo-only');
  await expect(page.locator('[data-t="inline-sim-panel"]')).toContainText('海上霸主');

  await openHash('/tech/624?civ=Malay&age=4&target=b45', { ready: '[data-t="inline-sim-panel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveCount(1);
  await expect(page.locator('#affects .td-aff-row-block.is-selected')).toHaveCount(1);
  await expect(page.locator('[data-t="inline-sim-panel"]')).toHaveAttribute('data-state', 'combo-only');

  // 酋长 463 多加成行：data-stat 键全部唯一
  await openHash('/tech/463?civ=Vikings&age=3&target=u692', { ready: '[data-t="inline-sim-panel"]', viewport: { width: 1280, height: 900 } });
  const statKeys = await page.locator('[data-t="inline-sim-row"]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-stat')));
  expect(statKeys.length).toBeGreaterThanOrEqual(2);
  expect(new Set(statKeys).size).toBe(statKeys.length);
});

test('URL 错误恢复、ShareImage 切对象清空（22 -> 435）与科技树来源 390 返回保真', async ({ page, openHash }) => {
  await openHash('/tech/435?age=3&age=4&target=u99999&tab=missing&foo=1&civ=Mongols', {
    ready: '[data-t="tech-query-errors"]',
    viewport: { width: 1280, height: 900 },
  });
  // 非法参数态下页头 CopyPageLink 与页尾 ShareImage 均复制相同洁净静态链接
  await page.evaluate(() => {
    const copied: string[] = [];
    (window as unknown as { __copiedLinks: string[] }).__copiedLinks = copied;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied.push(text);
        },
      },
    });
  });
  await page.locator('.dh-actions .detail-copy-button').click();
  await page.locator('.page-share').getByRole('button', { name: '复制页面链接', exact: true }).click();
  const copiedLinks = await page.evaluate(() => (window as unknown as { __copiedLinks: string[] }).__copiedLinks);
  expect(copiedLinks).toHaveLength(2);
  expect(copiedLinks[0]).toBe(copiedLinks[1]);
  expect(copiedLinks[0]).toMatch(/\/tech\/435\/\?civ=Mongols$/);

  const errBox = page.locator('[data-t="tech-query-errors"]');
  await expect(errBox).toContainText('时代重复 · 3、4');
  await expect(errBox).toContainText('对象无效 · u99999');
  await expect(errBox).toContainText('章节不存在 · missing');
  await expect(errBox).toContainText('未知参数 · foo=1');
  await errBox.getByRole('button', { name: '移除时代', exact: true }).click();
  await expect(errBox).not.toContainText('时代重复');
  await expect(page).toHaveURL(/civ=Mongols/);

  // ShareImage 切科技（织布机 22 -> 血统 435）立即清空旧预览，不串旧图
  await openHash('/tech/22', { ready: '.page-share', viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  await expect(page.locator('.share-preview img')).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = '#/tech/435';
  });
  await expect(page.locator('#tech h1')).toContainText('血统');
  await expect(page.locator('.share-preview img')).toHaveCount(0);

  // 390 手机从法兰克科技树不可用项汇总进入血统并切中国：返回法兰克科技树仍保真
  await openHash('/civ/Franks#techtree', { ready: '.tree .tcell', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '不可用项汇总', exact: true }).click();
  const bloodlinesLink = page.locator('.tsum-item[href*="/tech/435"]').first();
  await expect(bloodlinesLink).toBeVisible();
  await bloodlinesLink.click();
  await expect(page.locator('#tech h1')).toContainText('血统');
  await pickCiv(page, '#affciv', 'Chinese');
  await expect(page.locator('.tree-summary-return')).toContainText('返回法兰克科技树');
  await page.locator('.tree-summary-return').click();
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree/);
});

test('双宽双主题无障碍门禁：Axe WCAG 2A/2AA/2.1A/2.1AA 0 违规、ul/ol[role="status"]=0 与 390 零溢出零拆行', async ({ page, openHash }) => {
  const routes = ['/tech/435?tab=affects&civ=Mongols&age=3&target=u38', '/tech/316', '/tech/321?civ=Franks', '/tech/213?civ=Armenians&age=2&target=b1808'];
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ] as const) {
      for (const route of routes) {
        await openHash(route, { ready: '#tech h1', viewport });
        await page.evaluate((t) => {
          localStorage.setItem('aoe2-theme', t);
          document.documentElement.dataset.theme = t;
          document.documentElement.dataset.themePreference = t;
        }, theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await assertTechA11y(page, `${theme} @${viewport.width} ${route}`);
        await expectNoHorizontalOverflow(page);
        await expectNoWrappedNums(page, '#tech');
      }
    }
  }
});

test('研究条件卡单清除文明：全状态按钮计数、不可研究纯事实与纠偏按钮保留', async ({ page, openHash }) => {
  const viewports = [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ] as const;

  const singleClearRoutes = [
    { route: '/tech/435?civ=Franks', ready: '[data-t="cond-unavailable"]' },
    { route: '/tech/435?civ=Franks&age=3', ready: '[data-t="cond-unavailable"]' },
    { route: '/tech/435?civ=Britons', ready: '[data-t="cond-unavailable"]' },
    { route: '/tech/493?civ=Britons', ready: '[data-t="cond-unavailable"]' },
    { route: '/tech/435?civ=Huns', ready: '[data-t="cond-available"]' },
    { route: '/tech/435?civ=Chinese&age=3', ready: '[data-t="cond-available"]' },
    { route: '/tech/47?civ=Turks', ready: '[data-t="cond-available"]' },
    { route: '/tech/435?civ=Huns&age=1', ready: '[data-t="cond-too-early"]' },
    { route: '/tech/321?civ=Franks', ready: '[data-t="cond-conflict"]' },
  ] as const;

  for (const viewport of viewports) {
    for (const item of singleClearRoutes) {
      await openHash(item.route, { ready: item.ready, viewport });
      const clearBtns = page.locator('#tech-conditions').getByRole('button', { name: '清除文明', exact: true });
      await expect(clearBtns, `${viewport.width} ${item.route}`).toHaveCount(1);
      await expect(page.locator('#tech-conditions .td-card-head .td-clear-mini')).toHaveCount(1);
    }

    for (const route of ['/tech/435', '/tech/435?age=3'] as const) {
      await openHash(route, { ready: '[data-t="cond-unselected"]', viewport });
      await expect(page.locator('#tech-conditions').getByRole('button', { name: '清除文明', exact: true }), `${viewport.width} ${route}`).toHaveCount(0);
      await expect(page.locator('#affciv')).not.toBeFocused();
    }
  }

  // 不可研究态纯事实结构与专属说明核验
  await openHash('/tech/435?civ=Franks', { ready: '[data-t="cond-unavailable"]', viewport: { width: 1280, height: 900 } });
  const franksBox = page.locator('[data-t="cond-unavailable"]');
  await expect(franksBox.locator('button')).toHaveCount(0);
  await expect(franksBox.locator('.td-cond-actions')).toHaveCount(0);
  await expect(franksBox).toContainText('不可研究');
  await expect(franksBox).toContainText('法兰克无法研究血统。');
  await expect(franksBox).toContainText('保留目录资料，可改选其他文明。');
  await expect(franksBox).toContainText('骑兵生命值加成来自文明本身。');

  for (const sample of [
    { route: '/tech/435?civ=Britons', text: '不列颠无法研究血统。' },
    { route: '/tech/493?civ=Britons', text: '不列颠无法研究骑士精神。' },
  ] as const) {
    await openHash(sample.route, { ready: '[data-t="cond-unavailable"]', viewport: { width: 1280, height: 900 } });
    const box = page.locator('[data-t="cond-unavailable"]');
    await expect(box.locator('button')).toHaveCount(0);
    await expect(box.locator('.td-cond-actions')).toHaveCount(0);
    await expect(box).toContainText(sample.text);
    await expect(box).toContainText('保留目录资料，可改选其他文明。');
    await expect(box).not.toContainText('骑兵生命值加成来自文明本身。');
  }

  // 时代过早与资格待核的操作按钮保留可用
  await openHash('/tech/435?civ=Huns&age=1', { ready: '[data-t="cond-too-early"]', viewport: { width: 1280, height: 900 } });
  const switchAgeBtn = page.locator('[data-t="cond-switch-age"]');
  await expect(switchAgeBtn).toHaveText('改为封建时代');
  await switchAgeBtn.click();
  await expect(page).toHaveURL(/#\/tech\/435\?civ=Huns&age=2$/);

  await openHash('/tech/321?civ=Franks', { ready: '[data-t="cond-conflict"]', viewport: { width: 1280, height: 900 } });
  const conflictChangeBtn = page.locator('[data-t="cond-conflict"] .td-cond-actions').getByRole('button', { name: '改选文明', exact: true });
  await expect(conflictChangeBtn).toBeVisible();
  await conflictChangeBtn.click();
  await expect(page.locator('#tech-conditions .cp-panel')).toBeVisible();
});

test('研究条件卡清除文明交互：鼠标/触摸/键盘回焦、保留时代、重开弹层零溢出与来源返回', async ({ browser, page, openHash }) => {
  const triggerModes = [
    { viewport: { width: 1280, height: 900 }, route: '/tech/435?civ=Franks&age=3', expectedUrl: /#\/tech\/435\?age=3$/, mode: 'click' as const },
    { viewport: { width: 1280, height: 900 }, route: '/tech/435?civ=Franks', expectedUrl: /#\/tech\/435$/, mode: 'enter' as const },
    { viewport: { width: 1280, height: 900 }, route: '/tech/435?civ=Chinese&age=3', expectedUrl: /#\/tech\/435\?age=3$/, mode: 'space' as const },
    { viewport: { width: 390, height: 844 }, route: '/tech/435?civ=Franks&age=3', expectedUrl: /#\/tech\/435\?age=3$/, mode: 'click' as const },
    { viewport: { width: 390, height: 844 }, route: '/tech/435?civ=Huns', expectedUrl: /#\/tech\/435$/, mode: 'enter' as const },
    { viewport: { width: 390, height: 844 }, route: '/tech/435?civ=Chinese&age=3', expectedUrl: /#\/tech\/435\?age=3$/, mode: 'space' as const },
  ] as const;

  for (const item of triggerModes) {
    await openHash(item.route, { ready: '[data-t="cond-unavailable"], [data-t="cond-available"]', viewport: item.viewport });
    const clearBtn = page.locator('#tech-conditions .td-clear-mini');
    const affciv = page.locator('#affciv');
    await clearBtn.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    if (item.mode !== 'click') await clearBtn.focus();
    const before = await page.evaluate(() => ({
      scrollY: window.scrollY,
      affcivTop: document.getElementById('affciv')!.getBoundingClientRect().top,
    }));

    if (item.mode === 'click') {
      await clearBtn.click();
    } else if (item.mode === 'enter') {
      await clearBtn.press('Enter');
    } else {
      await clearBtn.press('Space');
    }

    await expect(page).toHaveURL(item.expectedUrl);
    await expect(page.locator('#tech-conditions').getByRole('button', { name: '清除文明', exact: true })).toHaveCount(0);
    await expect(affciv).toBeFocused();
    await expect(affciv).toHaveAttribute('aria-label', '研究文明：不指定');
    await expect(page.locator('#tech-conditions .cp-panel')).toHaveCount(0);

    const after = await page.evaluate(() => ({
      scrollY: window.scrollY,
      affcivTop: document.getElementById('affciv')!.getBoundingClientRect().top,
    }));
    expect(Math.abs(after.scrollY - before.scrollY), `${item.viewport.width} ${item.mode} scrollY`).toBeLessThanOrEqual(2);
    expect(Math.abs(after.affcivTop - before.affcivTop), `${item.viewport.width} ${item.mode} affcivTop`).toBeLessThanOrEqual(2);

    // 紧接按 Enter 展开选择器、聚焦搜索框、弹层零横向溢出且可改选文明
    await page.keyboard.press('Enter');
    const panel = page.locator('#tech-conditions .cp-panel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.cp-q')).toBeFocused();
    await expectNoHorizontalOverflow(page, `${item.viewport.width} ${item.mode} 重开弹层`);
    const panelBounds = await panel.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, right: rect.right, vw: window.innerWidth };
    });
    expect(panelBounds.left, `${item.viewport.width} ${item.mode} left`).toBeGreaterThanOrEqual(0);
    expect(panelBounds.right, `${item.viewport.width} ${item.mode} right`).toBeLessThanOrEqual(panelBounds.vw + 1);

    await panel.locator('.cp-opt[data-civ="Huns"]').click();
    await expect(page).toHaveURL(/civ=Huns/);
  }

  // 触摸轻触清除文明验证（独立 hasTouch 上下文）
  const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const touchPage = await touchContext.newPage();
    const assertNoErrors = watchPageErrors(touchPage);
    await touchPage.goto(new URL('#/tech/435?civ=Franks&age=3', page.url()).href);
    await expect(touchPage.locator('[data-t="cond-unavailable"]')).toBeVisible();
    const touchClear = touchPage.locator('#tech-conditions .td-clear-mini');
    await touchClear.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await touchClear.tap();
    await expect(touchPage).toHaveURL(/#\/tech\/435\?age=3$/);
    await expect(touchPage.locator('#affciv')).toBeFocused();
    await expect(touchPage.locator('#affciv')).toHaveAttribute('aria-label', '研究文明：不指定');
    await expect(touchPage.locator('#tech-conditions .cp-panel')).toHaveCount(0);
    assertNoErrors();
  } finally {
    await touchContext.close();
  }

  // 从法兰克科技树不可用项汇总进入 -> 清除文明 -> 刷新与历史前进/后退不抢焦 -> 返回法兰克科技树
  await openHash('/civ/Franks#techtree', { ready: '.tree .tcell', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '不可用项汇总', exact: true }).click();
  await page.locator('.tsum-item[href*="/tech/435"]').first().click();
  await expect(page.locator('[data-t="cond-unavailable"]')).toBeVisible();
  await page.locator('#tech-conditions .td-clear-mini').click();
  await expect(page).toHaveURL(/#\/tech\/435$/);
  await expect(page.locator('#affciv')).toBeFocused();
  await page.reload();
  await expect(page.locator('[data-t="cond-unselected"]')).toBeVisible();
  await expect(page.locator('#affciv')).not.toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree/);
  await page.goForward();
  await expect(page).toHaveURL(/#\/tech\/435$/);
  await expect(page.locator('[data-t="cond-unselected"]')).toBeVisible();
  await expect(page.locator('#affciv')).not.toBeFocused();
  await expect(page.locator('.tree-summary-return')).toContainText('返回法兰克科技树');
  await page.locator('.tree-summary-return').click();
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree/);

  // 930 宽单列区间保持左缘定位且无横向溢出
  await openHash('/tech/435?age=3', { ready: '#affciv', viewport: { width: 930, height: 844 } });
  await page.locator('#affciv').click();
  const singleColPanel = page.locator('#tech-conditions .cp-panel');
  await expect(singleColPanel).toBeVisible();
  await expectNoHorizontalOverflow(page, '930 宽单列文明弹层');
  const singleColPos = await singleColPanel.evaluate((el) => ({
    left: getComputedStyle(el).left,
    rectRight: el.getBoundingClientRect().right,
    vw: window.innerWidth,
  }));
  expect(singleColPos.left).toBe('0px');
  expect(singleColPos.rectRight).toBeLessThanOrEqual(singleColPos.vw + 1);
});

test('研究条件卡双宽双主题热区、防溢出与不可研究态 Axe 零违规', async ({ page, openHash }) => {
  const routes = [
    { route: '/tech/435?civ=Franks&age=3', ready: '[data-t="cond-unavailable"]' },
    { route: '/tech/493?civ=Britons', ready: '[data-t="cond-unavailable"]' },
    { route: '/tech/435?age=3', ready: '[data-t="cond-unselected"]' },
  ] as const;
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ] as const) {
      for (const item of routes) {
        await openHash(item.route, { ready: item.ready, viewport, theme });
        await expectUnobscured44Targets(page.locator('#affciv'), `${theme} @${viewport.width} ${item.route} #affciv`);
        const clearBtn = page.locator('#tech-conditions .td-clear-mini');
        if ((await clearBtn.count()) > 0) {
          await expectUnobscured44Targets(clearBtn, `${theme} @${viewport.width} ${item.route} .td-clear-mini`);
        }
        await expectNoHorizontalOverflow(page, `${theme} @${viewport.width} ${item.route}`);
        await expectNoWrappedNums(page, '#tech', `${theme} @${viewport.width} ${item.route}`);
        await assertTechA11y(page, `${theme} @${viewport.width} ${item.route}`);
      }
    }
  }
});
