import AxeBuilder from '@axe-core/playwright';
import { dockButtonMetrics, expectCalcDockMatchesGeometry, settleCalcDock } from './calcDock';
import {
  applyTheme,
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  test,
  type Page,
} from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function expectStrictAxeAndStatus(page: Page, label: string) {
  const ulOlStatus = await page.locator('ul[role="status"], ol[role="status"]').count();
  expect(ulOlStatus, `${label} ul/ol[role=status] 必须为 0`).toBe(0);
  const result = await new AxeBuilder({ page }).include('main .pane').withTags(AXE_TAGS).analyze();
  const violations = result.violations.flatMap((v) => v.nodes.map((n) => ({ id: v.id, target: n.target.join(' ') })));
  expect(violations, `${label} WCAG 2A/2AA/2.1A/2.1AA 零违规`).toEqual([]);
}

test('2245-1：勃艮第三组固定回归差额、一步撤销、手填置零与全停复制重开', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // 第一组：2 座马厩 + 1 座城镇中心产民 -> 加到 3 座（30 到 44，+14）-> 加到 4 座（44 到 56，+12）-> 撤销回 3 座
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('production-step-diff')).toHaveCount(0);

  // 首屏可见检查：1280×900 同时看到首行四格与合计
  const foldBox = await page.evaluate(() => {
    const firstMetrics = document.querySelector('[data-testid="production-line-result"]')?.getBoundingClientRect();
    const total = document.querySelector('[data-testid="production-total"]')?.getBoundingClientRect();
    return { metricsBottom: firstMetrics?.bottom ?? 9999, totalBottom: total?.bottom ?? 9999 };
  });
  expect(foldBox.metricsBottom, '1280×900 首行四格在首屏内').toBeLessThanOrEqual(900);
  expect(foldBox.totalBottom, '1280×900 合计人数在首屏内').toBeLessThanOrEqual(900);

  const inc1 = page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true });
  await inc1.click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 44 人');
  const diff = page.getByTestId('production-step-diff');
  await expect(diff).toBeVisible();
  await expect(diff).toContainText('（+14）');
  await expect(page.getByTestId('production-diff-Food')).toContainText('(+120)');
  await expect(page.getByTestId('production-diff-Food')).toContainText('(+5)');
  await expect(page.getByTestId('production-diff-Gold')).toContainText('(+150)');
  await expect(page.getByTestId('production-diff-Gold')).toContainText('(+9)');

  await inc1.click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 56 人');
  await expect(diff).toContainText('（+12）');

  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 44 人');
  await expect(page.locator('#production-count-0')).toHaveValue('3');
  await expect(page.getByTestId('production-step-diff')).toHaveCount(0);
  await expect(inc1).toBeFocused();

  // 减回 2 座再手填 0 回车提交，失焦不重复记，撤销回 30 人
  await page.getByRole('button', { name: '需求 1 建筑数减 1', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(diff).toContainText('（−14）');

  const count0 = page.locator('#production-count-0');
  await count0.fill('0');
  await expect(page.getByTestId('production-step-diff')).toHaveCount(0);
  await count0.press('Enter');
  await count0.blur();
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');
  await expect(page.getByTestId('production-row').first()).toContainText('已暂停');
  await expect(page.getByTestId('production-step-diff')).toContainText('（−25）');
  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(count0).toHaveValue('2');
  await expect(count0).toBeFocused();

  // 两行全停（合计 0 人）可复制重开
  await count0.fill('0');
  await count0.press('Enter');
  await page.locator('#production-count-1').fill('0');
  await page.locator('#production-count-1').press('Enter');
  await expect(page.getByTestId('production-total')).toHaveText('合计 0 人');
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const pausedUrl = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto(pausedUrl);
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.getByTestId('production-total')).toHaveText('合计 0 人');

  // 第二组：仅骑士 2 到 3 座（26 到 39，+13）
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 39 人');
  await expect(page.getByTestId('production-step-diff')).toContainText('（+13）');

  // 第三组：含产民 + 4 件圣物就绪（21 到 34，+13，含净缺口）
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1&sup=1&relics=4', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await page.getByRole('button', { name: '需求 1 建筑数加 1', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 34 人');
  await expect(page.getByTestId('production-step-diff')).toContainText('（+13）');
  await expect(page.getByTestId('production-diff-net-Food')).toContainText('280');
  await expect(page.getByTestId('production-diff-net-Food')).toContainText('400');
  await expect(page.getByTestId('production-diff-net-Gold')).toContainText('180');
  await expect(page.getByTestId('production-diff-net-Gold')).toContainText('330');
});

test('2245-2：增删空表撤销、12 行上限、坏链不污染草稿、多错顺序定位与手机回焦', async ({ page, openHash }) => {
  // 默认法兰克：新增后撤销、删最后一行进空表后撤销恢复原行与原默认地址
  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '需求 1 建筑数减 1', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 0 人');
  await expect(page.getByTestId('production-paused-note')).toHaveText('全部产线已暂停，当前没有持续资源开销。');
  await expect(page.getByTestId('production-step-diff')).not.toContainText('-0');
  await expect(page.getByTestId('production-step-announcement')).not.toContainText('-0');
  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');

  await page.getByRole('button', { name: '添加需求', exact: true }).click();
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-row')).toHaveCount(1);
  expect(page.url()).not.toContain('rows=');

  await page.getByRole('button', { name: '删除需求 1', exact: true }).click();
  await expect(page.getByTestId('production-empty')).toBeVisible();
  await expect(page.getByTestId('production-undo-btn')).toBeVisible();
  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-row')).toHaveCount(1);
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');

  // 12 行上限（51 -> 47 -> 51）
  const twelveRows = Array.from({ length: 12 }, () => '83:109:1').join(',');
  await openHash(`/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=${twelveRows}`, {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByRole('button', { name: '添加需求', exact: true })).toBeDisabled();
  await expect(page.getByTestId('production-total')).toHaveText('合计 51 人');
  await page.getByRole('button', { name: '删除需求 12', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 47 人');
  await page.getByRole('button', { name: '添加需求', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 51 人');

  // 坏链不污染合法草稿：先保存勃艮第 2 马厩合法方案，再访问坏链 rows=999999:101:2，再经对照页切回仍恢复原合法方案
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1', {
    ready: '[data-testid="production-total"]',
  });
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=999999:101:2', {
    ready: '[role="alert"]',
  });
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  const modeNav = page.getByRole('navigation', { name: '生产模式' });
  await modeNav.getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav.getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  expect(hashParams(page).get('rows')).toBe('38:101:2,83:109:1');

  // 390×844 多错顺序定位与看结果 / 返回编辑回焦
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 390, height: 844 },
  });
  await page.locator('#production-count-0').fill('101');
  await page.locator('#production-count-1').fill('-1');
  await expect(page.locator('.production-error-jump')).toHaveCount(2);
  await page.getByRole('button', { name: '修正需求 1 建筑数量', exact: true }).click();
  await expect(page.locator('#production-count-0')).toBeFocused();
  await page.locator('#production-count-0').fill('2');
  await page.getByRole('button', { name: '修正需求 2 建筑数量', exact: true }).click();
  await expect(page.locator('#production-count-1')).toBeFocused();
  await page.locator('#production-count-1').fill('1');
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await settleCalcDock(page);
  const dockMetrics = await expectCalcDockMatchesGeometry(
    page,
    {
      title: '#production-summary-title',
      critical: '.production-errors ul > li:first-child, .production-empty-box, .supply-pending-main, .production-hero-main',
      scope: '#production-summary',
    },
    'production 390 修正后底栏',
  );
  const leftActions = ['看结果', '返回编辑', '去修正'].filter((label) => dockButtonMetrics(dockMetrics, label));
  expect(leftActions, 'production 390 左侧动作严格互斥').toHaveLength(1);
});

test('2245-3：科技联选与免费项、穆伊斯卡换产地差额与撤销', async ({ page, openHash }) => {
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  await page.getByRole('checkbox', { name: '手推车', exact: true }).check();
  await expect(page.getByRole('checkbox', { name: '独轮推车', exact: true })).toBeChecked();
  await expect(page.getByTestId('production-total')).toHaveText('合计 27 人');
  await expect(page.locator('.production-tech-notice')).toContainText('已联选前置科技');

  // 切法兰克后清空手动选择仍保留免费马轭、重犁
  await page.locator('#production-civ').click();
  await page.getByRole('dialog', { name: '生产文明', exact: true }).locator('[role="option"][data-civ="Franks"]').click();
  await page.getByRole('button', { name: '清空手动选择', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '马轭', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '马轭', exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: '重犁', exact: true })).toBeChecked();

  // 穆伊斯卡 2587 兵营换修道院：14 到 18，撤销回 14
  await openHash('/production?civ=Muisca&age=4&walk=3&farm=1&techs=&rows=2587:12:1', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await page.locator('#production-building-0').selectOption('104');
  await expect(page.getByTestId('production-total')).toHaveText('合计 18 人');
  await expect(page.getByTestId('production-step-diff')).toContainText('（+4）');
  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
});

test('2245-4：阵容新增费用进补给差额撤销与两条回程同回原账（含分享重开与坏链）', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/production?mode=army-cost', { ready: '[data-testid="army-cost-page"]', viewport: { width: 1280, height: 900 } });
  await page.getByTestId('army-cost-example').click();
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  const ledgerQuery = hashParams(page).toString();

  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  const modeNav = page.getByRole('navigation', { name: '生产模式' });
  await expect(modeNav).toContainText('阵容补给');
  await expect(modeNav).toContainText('回原账');

  // 确认当前口径 + 形态 + 2 座马厩得 26 人 -> 改 3 座得 39 人 -> 撤销回 26 人
  await page.getByRole('radio', { name: '仅按当前已完成研究' }).check();
  await page.getByRole('checkbox', { name: '第 1 行 确认形态' }).check();
  await page.getByRole('combobox', { name: '第 1 行 专用生产建筑' }).selectOption('101');
  const countInput = page.getByRole('textbox', { name: '第 1 行 建筑座数' });
  await countInput.fill('2');
  await countInput.press('Enter');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');

  await countInput.fill('3');
  await countInput.press('Enter');
  await expect(page.getByTestId('production-total')).toHaveText('合计 39 人');
  await expect(page.getByTestId('production-step-diff')).toContainText('（+13）');

  await page.getByTestId('production-undo-btn').click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await expect(countInput).toHaveValue('2');

  // 复制补给链接并重开，验证页头「阵容新增费用」也回到同一份 10 游侠原账，不再落 0/12 空账
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const sharedSupply = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto(sharedSupply);
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');

  await page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: '阵容新增费用', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  await expect(page.locator('#army-qty-0')).toHaveValue('10');
  await expect(page.getByText('原兵种、数量和研究状态未更改。')).toBeVisible();
  expect(hashParams(page).toString()).toBe(ledgerQuery);

  // 损坏来源无假回程，页头副行标「新开空账」
  await openHash('/production?mode=army-supply&asv=1&asSource=bad&asPlan=bad', { ready: '[role="alert"]' });
  await expect(page.getByRole('link', { name: '返回原阵容账本' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '生产模式' })).toContainText('新开空账');
});

test('2245-5：#2232 显式参数核价与成对训练 + 1280/390 双主题 Axe 零违规与零 ul/ol[role=status]', async ({ page, openHash }) => {
  // #2232 显式参数：法兰克帝王 531:10 + 546:20 = 2150 食 250 金；生产 531:82:1,546:101:1 = 22 人
  await openHash('/production?mode=train-total&civ=Franks&age=4&units=531:10,546:20', {
    ready: '[data-testid="train-total-result"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('train-total-resource-Food')).toContainText('2,150');
  await expect(page.getByTestId('train-total-resource-Gold')).toContainText('250');

  await openHash('/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=531:82:1,546:101:1', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 22 人');
  await expect(page.getByTestId('production-row').nth(0)).toContainText('4.62 个 / 分钟');
  await expect(page.getByTestId('production-row').nth(1)).toContainText('2 个 / 分钟');

  // 图皮成对训练 2581
  await openHash('/production?mode=train-total&civ=Tupi&age=4&units=2581:11', {
    ready: '[data-testid="train-total-result"]',
  });
  await expect(page.getByTestId('train-total-resource-Wood')).toContainText('240');
  await expect(page.getByTestId('train-total-resource-Gold')).toContainText('270');

  await openHash('/production?civ=Tupi&age=4&walk=3&farm=1&techs=&rows=2581:82:1', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-row').first()).toContainText('8.57 个 / 分钟');
  await expect(page.getByTestId('production-row').first()).toContainText('14 秒 / 对');

  // 1280×900 & 390×844 浅/深双主题严格 Axe 零违规 + ul/ol[role=status] === 0
  const routes = [
    { name: '持续生产双行', hash: '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1', ready: '[data-testid="production-total"]' },
    { name: '训练总价', hash: '/production?mode=train-total&civ=Chinese&age=4&units=83:2', ready: '[data-testid="train-total-result"]' },
  ];
  for (const r of routes) {
    for (const vp of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await openHash(r.hash, { ready: r.ready, viewport: vp, theme: 'light', waitFonts: true });
      await expectNoHorizontalOverflow(page, `${r.name} ${vp.width} light`);
      await expectNoWrappedNums(page, 'main', `${r.name} ${vp.width} light`);
      await expectStrictAxeAndStatus(page, `${r.name} ${vp.width} light`);
      await applyTheme(page, 'dark');
      await expectNoHorizontalOverflow(page, `${r.name} ${vp.width} dark`);
      await expectStrictAxeAndStatus(page, `${r.name} ${vp.width} dark`);
    }
  }
});
