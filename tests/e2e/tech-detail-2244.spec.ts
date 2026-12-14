import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, pickCiv, test } from './fixtures';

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
