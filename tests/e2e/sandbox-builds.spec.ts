import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test } from './fixtures';

test('沙盘目录两步式：通用 8 套、选法兰克置顶重算、阿兹特克/马普切不可用折叠与文明详情直达', async ({ page, openHash }) => {
  await openHash('/sandbox', { ready: '[data-t="build-order"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: '沙盘', exact: true })).toBeVisible();
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(8);
  await expect(page.getByTestId('build-map-env-bar')).toBeVisible();
  await expect(page.locator('[data-t="bo-launch-ab"]')).toHaveCount(0);
  const footer = page.getByTestId('sandbox-science-footer');
  await expect(footer).not.toHaveAttribute('open', '');
  await footer.locator('summary').click();
  await expect(footer).toHaveAttribute('open', '');
  await expect(footer).toContainText('计算依据：');
  await expect(footer).toContainText('未包含内容：');

  await pickCiv(page, '#bociv', 'Franks');
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Franks');
  await expect(page.locator('.bo-overview')).toContainText('8 套可用（2 套资料标注适用已置顶）· 到达时间已按法兰克实算');
  expect(await page.locator('[data-t="build-order"]').evaluateAll((els) => els.slice(0, 2).map((e) => e.id))).toEqual([
    'bo-scouts-18',
    'bo-fast-castle-knights',
  ]);
  await expect(page.getByRole('link', { name: '查看法兰克详情' })).toHaveAttribute('href', '#/civ/Franks');
  await page.getByRole('button', { name: '清除当前文明，恢复通用预览' }).click();
  await expect.poll(() => hashParams(page.url()).get('civ')).toBeNull();

  // 阿兹特克折叠 2 套缺兵种开局，展开后无时间条且带 civ
  await openHash('/sandbox?civ=Aztecs', { ready: '[data-t="build-order"]' });
  await expect(page.locator('[data-t="build-order"][data-feasible="true"]')).toHaveCount(6);
  const toggle = page.getByRole('button', { name: /不适用阿兹特克/ });
  await toggle.click();
  await expect(page.locator('[data-t="build-order"][data-feasible="false"]')).toHaveCount(2);
  await expect(page.locator('#bo-scouts-18 [data-t="bo-missing"]')).toContainText('斥候骑兵');
  await expect(page.locator('#bo-scouts-18 [data-t="bo-time"]')).toHaveCount(0);

  // 马普切 3 套可用；匈奴/波兰/亚美尼亚/格鲁吉亚 8 套均可用
  await openHash('/sandbox?civ=Mapuche', { ready: '[data-t="build-order"]' });
  await expect(page.locator('[data-t="build-order"][data-feasible="true"]')).toHaveCount(3);
  for (const civ of ['Huns', 'Poles', 'Armenians', 'Georgians']) {
    await openHash(`/sandbox?civ=${civ}`, { ready: '[data-t="build-order"]' });
    await expect(page.locator('[data-t="build-order"][data-feasible="true"]')).toHaveCount(8);
  }

  // 文明详情进入沙盘自动携带 civ
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await page.getByTestId('civ-tool-builds').click();
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Franks');
});

test('时间线核心交互：8 套模板可开、估算弹窗、异常态（卡人口/缺资源/TC闲置）、卡点跳转与距离滑块', async ({ page, openHash }) => {
  await openHash('/sandbox', { ready: '[data-t="build-order"]', viewport: { width: 1280, height: 900 } });
  const hrefs = await page.getByRole('link', { name: '查看时间线', exact: true }).evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(hrefs.length).toBeGreaterThanOrEqual(6);
  for (const href of hrefs) {
    await page.goto(href);
    await expect(page.getByRole('region', { name: '时间线', exact: true })).toBeVisible();
  }

  // 估算假设弹窗 + 误差带 + 步骤展开/收起 + 走路距离近/中/远单调性
  await openHash('/sandbox?bo=scouts-18&civ=Franks', { ready: '[data-t="timeline"]' });
  await page.getByRole('button', { name: /估算/ }).click();
  await expect(page.getByRole('dialog').getByRole('listitem').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-errband]').first()).toHaveAttribute('data-early', /\d/);

  const detail = page.getByRole('region', { name: /步骤详情/ });
  const stepRows = page.getByRole('list', { name: '步骤' }).getByRole('listitem');
  await stepRows.nth(2).getByRole('button').click();
  await expect(page).toHaveURL(/[?&]step=3(&|$)/);
  for (const k of ['食物', '木材', '黄金', '石料', '人口']) await expect(detail.getByText(k).first()).toBeVisible();
  await stepRows.nth(2).getByRole('button').click();
  await expect(detail).toHaveCount(0);

  await page.getByTestId('tl-desk-settings-btn').click();
  const summary = page.getByRole('region', { name: /摘要/ });
  const feudalSec: number[] = [];
  for (const [name, d] of [
    ['近', 2],
    ['中', 4],
    ['远', 7],
  ] as const) {
    await page.getByRole('radio', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]dist=${d}`));
    const txt = await summary.getByRole('listitem').filter({ hasText: '到达封建' }).locator('b').innerText();
    const [m, s] = /(\d+):(\d\d)/.exec(txt)!.slice(1).map(Number);
    feudalSec.push(m! * 60 + s!);
  }
  expect(feudalSec[1]!).toBeGreaterThanOrEqual(feudalSec[0]!);
  expect(feudalSec[2]!).toBeGreaterThanOrEqual(feudalSec[1]!);

  // 卡人口（house=0）与摘要卡点点击跳步骤
  await openHash('/sandbox?bo=scouts-18&civ=Britons&house=0', { ready: '[data-t="timeline"]' });
  await expect(page.locator('[data-anomaly~="pop_block"]').first()).toBeAttached();
  const bottleneck = page.locator('[data-t="sum-bottleneck"]');
  await expect(bottleneck).toContainText('第 13 步');
  await bottleneck.getByRole('button').click();
  await expect(page).toHaveURL(/[?&]step=13(&|$)/);
  await expect(page.locator('[data-step="12"]')).toHaveAttribute('data-selected', 'true');

  // TC 闲置与来源公开区 + 清理旧 view=practice
  await openHash('/sandbox?bo=feudal-drush-18&civ=Franks&view=practice', { ready: '[data-t="timeline"]' });
  await expect.poll(() => hashParams(page.url()).has('view')).toBe(false);
  await expect(page.locator('[data-anomaly~="idle_tc"]').first()).toBeAttached();
  const sources = page.getByRole('region', { name: '开局来源与估算限制', exact: true });
  const sourcesFold = page.getByTestId('tl-sources-fold');
  await expect(sourcesFold).not.toHaveAttribute('open', '');
  await sourcesFold.locator('summary').click();
  await expect(sources).toContainText('MIT');
  await expect(sources).toContainText('Microsoft');
});

test('时间线跨文明分支警示、单实例 tlciv、无骑士深链恢复与窄屏不折行', async ({ page, openHash }) => {
  await openHash('/sandbox?bo=fast-castle-boom&civ=Aztecs', { ready: '[data-t="timeline"]', viewport: { width: 390, height: 844 } });
  await expect(page.locator('#tlciv')).toHaveCount(1);
  await expect(page.locator('.tl-branch-warn')).toHaveText('阿兹特克无骑士');
  await page.getByRole('link', { name: '转骑士', exact: true }).click();
  await expect(page.locator('[data-t="infeasible-warn"]')).toContainText('阿兹特克无法执行此开局：缺少核心兵种「骑士」');
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '#builds');

  await page.getByRole('link', { name: '查看阿兹特克可用开局' }).click();
  await expect(page.getByTestId('build-map-env-bar')).toBeVisible();
  await expect.poll(() => [hashParams(page.url()).get('civ'), hashParams(page.url()).get('bo')]).toEqual(['Aztecs', null]);

  // 清除文明恢复通用计算
  await openHash('/sandbox?bo=scouts-18&civ=Franks', { ready: '[data-t="timeline"]' });
  await pickCiv(page, '#tlciv', '');
  await expect.poll(() => hashParams(page.url()).get('civ')).toBeNull();
  await expect(page.locator('[data-t="sum-civ"]')).toHaveText('按通用计');

  // 手机 390px 底抽屉 .tl-sheet-foot 固定贴底不裁切；纯非法 ev= 静默清理后提示条持久可见且两端恢复默认均清锁（P1-1）
  await openHash('/sandbox?bo=scouts-18&ev=rs:600:w:2:30', { ready: '[data-t="timeline"]', viewport: { width: 1280, height: 900 } });
  await expect.poll(() => hashParams(page.url()).get('ev')).toBeNull();
  await expect(page.getByTestId('timeline-harass-notice')).toBeVisible();
  await page.waitForTimeout(150);
  await expect(page.getByTestId('timeline-harass-notice')).toContainText('旧链接中的自定义骚扰参数已下线');
  await page.getByTestId('tl-desk-settings-btn').click();
  await page.locator('#tl-desk-settings-card').getByRole('button', { name: '恢复默认' }).click();
  await expect(page.getByTestId('timeline-harass-notice')).toHaveCount(0);

  await openHash('/sandbox?bo=scouts-18&ev=gr:720:c:3', { ready: '[data-t="timeline"]', viewport: { width: 390, height: 844 } });
  await expect.poll(() => hashParams(page.url()).get('ev')).toBeNull();
  await expect(page.getByTestId('timeline-harass-notice')).toBeVisible();
  await page.locator('.tl-setbtn').click();
  const sheetFoot = page.locator('.tl-sheet-foot');
  await expect(sheetFoot).toBeVisible();
  const footBox = (await sheetFoot.boundingBox())!;
  expect(footBox.y + footBox.height).toBeLessThanOrEqual(844 + 0.5);
  expect(footBox.y).toBeGreaterThanOrEqual(0);
  await sheetFoot.getByRole('button', { name: '恢复默认' }).click();
  await expect(page.getByTestId('timeline-harass-notice')).toHaveCount(0);
});

test('15 文明特殊开局机制回归（#197 归并巡检：精确断言 civ-note 专属机制且零 civ-warn）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const cases: readonly { civ: string; bo: string; basis: string; noteText: string }[] = [
    { civ: 'Armenians', bo: 'scouts-18', basis: '按亚美尼亚计', noteText: '伐木场、采矿场逐次改为付费骡车' },
    { civ: 'Bengalis', bo: 'scouts-18', basis: '按孟加拉计', noteText: '每座已完成城镇中心赠送2个村民' },
    { civ: 'Chinese', bo: 'scouts-18', basis: '按中国计', noteText: '普通开局6村民；城镇中心提供15人口' },
    { civ: 'Georgians', bo: 'scouts-18', basis: '按格鲁吉亚计', noteText: '开局已有1辆免费骡车，不占人口' },
    { civ: 'Gurjaras', bo: 'archers-19', basis: '按瞿折罗计', noteText: '当前模板未驻畜；驻畜收益、额外果丛及耗尽未模拟' },
    { civ: 'Jurchens', bo: 'archers-19', basis: '按女真计', noteText: '尸体腐烂与耗尽未模拟，不腐烂收益未计入' },
    { civ: 'Khmer', bo: 'fast-castle-boom', basis: '按高棉计', noteText: '当前开局免建筑前置已计入' },
    { civ: 'Malians', bo: 'scouts-18', basis: '按马里计', noteText: '采金交仓额外黄金按连续收入估算' },
    { civ: 'Mapuche', bo: 'archers-19', basis: '按马普切计', noteText: '营地逐次改为付费聚落；采果交仓额外食物按连续收入估算' },
    { civ: 'Mayans', bo: 'archers-19', basis: '按玛雅计', noteText: '资源产量与工作率配对估算；储量和耗尽未模拟' },
    { civ: 'Portuguese', bo: 'scouts-18', basis: '按葡萄牙计', noteText: '采果兼产木材按连续收入估算' },
    { civ: 'Sicilians', bo: 'fast-castle-boom', basis: '按西西里计', noteText: '按实际施工形态计入城镇中心、城堡和防御工事加成' },
    { civ: 'Slavs', bo: 'fast-castle-boom', basis: '按斯拉夫计', noteText: '农田按田内走动折损与斯拉夫供给上限校准计入' },
    { civ: 'Tatars', bo: 'scouts-18', basis: '按鞑靼计', noteText: '牧羊按产量与工作率配对估算' },
    { civ: 'Varangians', bo: 'scouts-18', basis: '按瓦兰吉人计', noteText: '牧羊、狩猎和捕鱼兼产黄金按连续收入估算' },
  ];

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const c of cases) {
    await openHash(`/sandbox?bo=${c.bo}&civ=${c.civ}`, { ready: '[data-t="timeline"]' });
    await expect(page.locator('[data-t="sum-civ"]'), c.civ).toHaveText(c.basis);
    await expect(page.locator('[data-t="civ-warn"]'), `${c.civ} 不应出现 civ-warn`).toHaveCount(0);
    await expect(page.locator('[data-t="civ-note"]'), `${c.civ} 应展示专属机制说明`).toContainText(c.noteText);
  }
});
