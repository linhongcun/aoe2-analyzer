/** Issue 2240 地图目录分级浏览、双停靠速览、五图带参复开、同图切档、回程卡位与无障碍验收测试。 */
import type { Locator } from '@playwright/test';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, THEMES } from './fixtures';

const expectNomadProvenanceCopy = async (prov: Locator) => {
  await expect(prov).toContainText('排位自然样本包含各文明初始资源与建造速度差异（如西班牙造速、波斯/马里初始资源等），落城与首训时刻反映真实排位自然分布。');
  await expect(prov).toContainText(
    '本页专注客观空间几何与海陆资源密度，不含抢海攻略、落城选址推荐、水战推演或文明控件。0-TC 游牧不适用标准 TC 完整沙盘经济仿真。可转入沙盘，按标准游牧 1v1 试算至首名新训村民。',
  );
  await expect(prov).not.toContainText('0-TC 游牧不纳入标准 TC 沙盘');
};

test('目录 83 图分级统计（4 建模 / 79 基础 / 30 精选）、筛空零残留、非法条件修正与 forest 到 1v1 复开（#2240）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/maps', { ready: '[data-testid="map-catalog-page"]', viewport: { width: 1280, height: 900 } });

  // 紧凑覆盖统计：全部不重复总数，动态值为 4 / 79 / 30
  await expect(page.locator('[data-coverage-card="all"] .map-coverage-count')).toHaveCount(0);
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
  await expect(page.locator('[data-coverage-card="model"] .map-coverage-count')).toHaveText('4');
  await expect(page.locator('[data-coverage-card="basic"] .map-coverage-count')).toHaveText('79');
  await expect(page.locator('[data-coverage-card="featured"] .map-coverage-count')).toHaveText('30');

  // 精选 + 仅基础资料 = 26（地中海在内，高地不在内）
  await page.locator('[data-coverage-card="featured"]').click();
  await page.locator('[data-coverage-card="basic"]').click();
  await expect(page.locator('.map-result-count')).toContainText('26 / 83');
  await expect(page.locator('[data-map-card="mediterranean"]')).toBeVisible();
  await expect(page.locator('[data-map-card="highland"]')).toHaveCount(0);

  // 基础资料叠加 3v3 筛空：零旧详情、零旧操作、给移除人数与清空筛选
  await page.getByRole('group', { name: '有资料的人数' }).getByRole('button', { name: '3v3' }).click();
  await expect(page.getByTestId('map-empty-state')).toContainText('仅基础资料的地图没有分人数的物理资料。');
  await expect(page.locator('#map-details')).toHaveCount(0);
  await expect(page.getByTestId('map-sandbox-link')).toHaveCount(0);
  await page.getByRole('button', { name: '移除人数', exact: true }).click();
  await expect(page.locator('.map-result-count')).toContainText('26 / 83');

  // 清空筛选保留排序
  await page.getByRole('group', { name: '排序方式' }).getByRole('button', { name: '英文名 A–Z' }).click();
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
  expect(hashParams(page).get('sort')).toBe('name');

  // forest -> 2 项 -> 限 1v1 仅余黑森林 -> 刷新保持黑森林且详情链接直指 size=1v1
  await page.locator('#map-search-input').fill('forest');
  await expect(page.locator('.map-result-count')).toContainText('2 / 83');
  await page.getByRole('group', { name: '有资料的人数' }).getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('.map-result-count')).toContainText('1 / 83');
  await expect(page.locator('[data-map-link="black-forest"]')).toHaveAttribute('href', '#/maps?map=black-forest&size=1v1');
  await page.reload();
  await expect(page.locator('.map-result-count')).toContainText('1 / 83');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'black-forest');

  // 搜 zz2240 筛空：刷新后仍为空、不残留旧图参数与旧链接
  await page.locator('#map-search-input').fill('zz2240');
  await expect(page.getByTestId('map-empty-state')).toBeVisible();
  await expect(page.locator('#map-details')).toHaveCount(0);
  expect(hashParams(page).get('map')).toBeNull();
  await page.reload();
  await expect(page.getByTestId('map-empty-state')).toBeVisible();
  await expect(page.locator('#map-details')).toHaveCount(0);

  // 非法目录参数停在修正态，移除后恢复
  await openHash('/maps?coverage=invalid&group=open&group=closed', { ready: '[data-testid="map-invalid-state"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('map-copy-filter-link').locator('button')).toBeDisabled();
  await page.getByTestId('map-invalid-chip-coverage').getByRole('button').click();
  await page.getByTestId('map-invalid-chip-group').getByRole('button').click();
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
});

test('双停靠卡键盘 Enter 到 Tab 直达查看详情、预览甲点乙名同页精准回程与五图核心带参复开（#2240）', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/maps', { ready: '[data-testid="map-catalog-page"]', viewport: { width: 1280, height: 900 } });

  // 桌面默认速览阿拉伯，键盘 Enter 激活竞技场速览后立刻 Tab 落「查看详情」
  await page.locator('[data-map-preview-btn="arena"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await expect(page.getByRole('button', { name: '关闭地图速览' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('map-preview-detail-link')).toBeFocused();

  // 预览甲（竞技场）时点击乙（黑森林）名称链接进详情，点返回目录标乙「刚查看」并回焦乙名称且速览收起
  await page.locator('[data-map-link="black-forest"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.locator('#map-details h1')).toBeFocused();
  await page.getByRole('button', { name: '返回目录' }).click();
  await expect(page.getByTestId('map-return-pill-black-forest')).toBeVisible();
  await expect(page.locator('[data-map-link="black-forest"]')).toBeFocused();
  await expect(page.getByTestId('map-quick-preview')).toHaveCount(0);

  // 五图核心带参复开与同图换人数
  // 1. 阿拉伯 2v2 偏远 7 牛：93.4 格、5,600 金、12 格脚本最小距离、显式改用 1v1 并保留原资料无损返回参数
  await openHash('/maps?map=arabia&size=2v2&seed=max&herd=cow', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('map-distance-interval-bar')).toContainText('93.4');
  await expect(page.getByTestId('map-resource-core-summary')).toContainText('5,600 金');
  await expect(page.getByTestId('map-resource-core-summary')).toContainText('12 格');
  await expect(page.getByTestId('map-detail-sandbox-card')).toContainText('改用 1v1 生成开局方案');
  await expect(page.getByTestId('map-detail-sandbox-card')).toContainText('保留当前原资料条件便于返回');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute(
    'href',
    '#/sandbox?map=arabia&tier=max&herd=cow&src_map=arabia&src_size=2v2&src_seed=max&src_herd=cow',
  );

  // 2. 竞技场 4v4 内家副路线规范化 -> 切 3v3 保留内家并提示路线变更 -> 切 2v2 改边家
  await openHash('/maps?map=arena&size=4v4&role=pocket&route=pocket_to_ally_pocket_gate', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_ally_pocket_wall');
  await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /3v3/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('3v3');
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await expect(page.getByTestId('map-wb-status-notice')).toContainText('原路线在此人数下不可用，已改看默认路线。');
  await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /2v2/ }).click();
  await expect.poll(() => hashParams(page).get('role')).toBeNull();
  await expect(page.getByTestId('map-wb-status-notice')).toContainText('2v2 每队都是边家，已改看边家路线。');

  // 3. 黑森林默认 4v4 -> 1v1 单局实测，接入 #2234 单局试算入口
  await openHash('/maps?map=black-forest&size=1v1', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('map-distance-interval-bar')).toContainText('单局实测');
  await expect(page.getByTestId('map-interval-choke-width')).toContainText('5.0 格');
  await expect(page.getByTestId('map-detail-sandbox-card')).toContainText('1v1 单局试算');
  await expect(page.getByTestId('map-sandbox-link')).toContainText('带入 1v1 单局试算');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=black-forest&size=1v1');

  // 4. 标准游牧 4v4（显式改用 1v1 算至首民）与 1v1（直入首民试算）
  await openHash('/maps?map=nomad&size=4v4', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('#map-details')).toContainText('名义边长 220 格，录像网格 231 格');
  await expect(page.getByTestId('map-opening-section')).toContainText('0 座');
  await expect(page.getByTestId('map-opening-section')).toContainText('3 名');
  await expect(page.getByTestId('map-detail-sandbox-card')).toContainText('本档仅查资料 · 可改用 1v1');
  await expect(page.getByTestId('map-sandbox-link')).toContainText('改用 1v1 算至首民');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=nomad&size=1v1&src_map=nomad&src_size=4v4');

  await openHash('/maps?map=nomad', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('map-detail-sandbox-card')).toContainText('1v1 首民试算');
  await expect(page.getByTestId('map-sandbox-link')).toContainText('算至首名新训村民');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=nomad&size=1v1');

  await page.locator('#map-wb-provenance-details > summary').click();
  const detailProv = page.locator('#map-wb-provenance-details');
  await expect(detailProv.locator('table').first()).toBeVisible();
  await expectNomadProvenanceCopy(detailProv);

  await openHash('/maps', { ready: '#map-list', viewport: { width: 390, height: 844 } });
  await page.locator('[data-map-preview-btn="nomad"]').click();
  const preview = page.getByTestId('map-quick-preview');
  await expect(preview).toBeVisible();
  await preview.locator('#map-wb-provenance-details > summary').click();
  const previewProv = preview.locator('#map-wb-provenance-details');
  await expect(previewProv.locator('ul.map-prov-stack-list').first()).toBeVisible();
  await expectNomadProvenanceCopy(previewProv);

  // 5. 四片湖泊 4v4 基础资料 + 主动点击跳转同档目录 + 冲突链接拦截
  await openHash('/maps?map=four-lakes&size=4v4', { ready: '[data-testid="map-basic-detail"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('map-unmodeled-size-notice')).toContainText('四片湖泊尚未建立 4v4 物理模型。以下为基础资料。');
  await expect(page.getByTestId('map-physical-workbench')).toHaveCount(0);
  await page.getByRole('link', { name: '查看有 4v4 资料的地图' }).click();
  await expect(page).toHaveURL(/#\/maps\?forSize=4v4$/);
  await expect(page.locator('.map-result-count')).toContainText('4 / 83');

  await openHash('/maps?map=arabia&map=arena', { ready: '[data-testid="map-detail-error"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('map-detail-error')).toContainText('链接指定了多张地图。');
});

test('390 宽移动端沿海中段回程卡位无偏移、抽屉互斥、剪贴板降级、双宽浅深 Axe 0 违规（#2240）', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/maps', { ready: '#map-list', viewport: { width: 390, height: 844 } });
  await expect(page.getByTestId('map-quick-preview')).toHaveCount(0);

  // 滚到中段「沿海」并记录离开前卡顶距，进详情后站内返回与浏览器后退均无漂移且回焦名称
  const coastalCard = page.locator('[data-map-card="coastal"]');
  await coastalCard.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-map-card="coastal"]');
    if (el) window.scrollTo(0, Math.max(0, window.scrollY + el.getBoundingClientRect().top - 320));
  });
  const topBefore = await coastalCard.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await page.locator('[data-map-link="coastal"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=coastal$/);
  await page.getByRole('button', { name: '返回目录' }).click();
  await expect(page.locator('[data-map-link="coastal"]')).toBeFocused();
  await expect(page.getByTestId('map-return-pill-coastal')).toBeVisible();
  await page.waitForTimeout(140);
  const topAfterBackBtn = await coastalCard.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  expect(Math.abs(topAfterBackBtn - topBefore)).toBeLessThanOrEqual(4);

  // 再次进入并通过浏览器后退复核
  await page.locator('[data-map-link="coastal"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=coastal$/);
  await page.goBack();
  await expect(page.locator('[data-map-link="coastal"]')).toBeFocused();
  await page.waitForTimeout(140);
  const topAfterPop = await coastalCard.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  expect(Math.abs(topAfterPop - topBefore)).toBeLessThanOrEqual(4);

  // 手机抽屉开关与剪贴板拒绝降级框
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    });
  });
  await openHash('/maps?map=arabia&size=2v2', { ready: '[data-testid="map-detail-page"]', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '复制地图资料' }).click();
  await expect(page.getByTestId('map-share-fallback')).toBeVisible();
  await expect(page.getByLabel('手动复制完整链接')).toHaveValue(/#\/maps\?map=arabia&size=2v2$/);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shareRow = await page.evaluate(() => {
    const button = document.querySelector('[data-testid="map-copy-detail-link"] .map-share-btn')?.getBoundingClientRect();
    const fallback = document.querySelector('[data-testid="map-share-fallback"]')?.getBoundingClientRect();
    if (!button || !fallback) throw new Error('missing share fallback row');
    return { buttonBottom: button.bottom, fallbackTop: fallback.top, buttonWidth: button.width, fallbackWidth: fallback.width };
  });
  expect(shareRow.fallbackTop).toBeGreaterThanOrEqual(shareRow.buttonBottom);
  expect(shareRow.fallbackWidth).toBeGreaterThan(shareRow.buttonWidth);

  // 双宽 × 双主题 Axe 0 违规、零横向溢出、数字不拆行
  for (const theme of THEMES) {
    for (const vp of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await openHash('/maps', { ready: '#map-list', viewport: vp, theme, waitFonts: true });
      await expectNoHorizontalOverflow(page, `catalog ${theme} ${vp.width}`);
      await expectNoWrappedNums(page, 'main', `catalog nums ${theme} ${vp.width}`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      await expectAxeClean(page, { include: 'main', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `axe catalog ${theme} ${vp.width}` });

      await openHash('/maps?map=arabia&size=2v2', { ready: '[data-testid="map-physical-workbench"]', viewport: vp, theme, waitFonts: true });
      await expectNoHorizontalOverflow(page, `detail ${theme} ${vp.width}`);
      await expectNoWrappedNums(page, 'main', `detail nums ${theme} ${vp.width}`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      await expectAxeClean(page, { include: 'main', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `axe detail ${theme} ${vp.width}` });
    }
  }
});

test('章节吸顶导航四项精准落位并接焦、溯源入口收敛与开放图底部文案同步（Issue 2240）', async ({ page, openHash }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHash('/maps?map=arabia&size=2v2', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });

  const chapterNav = page.getByRole('navigation', { name: '地图详情章节' });
  await expect(chapterNav.getByRole('button')).toHaveCount(4);
  await expect(chapterNav.getByRole('button', { name: '地形与距离' })).toBeVisible();
  await expect(chapterNav.getByRole('button', { name: '资源分布' })).toBeVisible();
  await expect(chapterNav.getByRole('button', { name: '开局条件' })).toBeVisible();
  await expect(chapterNav.getByRole('button', { name: '数据口径' })).toBeVisible();

  // 点击「资源分布」：真实资源账本落入视口顶部附近且焦点移入对应标题
  await chapterNav.getByRole('button', { name: '资源分布' }).click();
  await expect(page.locator('#sec-resources')).toHaveAttribute('data-testid', 'map-zone-ledger');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.getElementById('sec-resources');
        return el ? Math.round(el.getBoundingClientRect().top) : -9999;
      }),
    )
    .toBeGreaterThanOrEqual(80);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.getElementById('sec-resources');
        return el ? Math.round(el.getBoundingClientRect().top) : 9999;
      }),
    )
    .toBeLessThanOrEqual(240);
  await expect(page.locator('#map-wb-zones-head')).toBeFocused();

  // 点击「地形与距离」：控制区和二维地形同一节落位，焦点进入首个 h3
  await chapterNav.getByRole('button', { name: '地形与距离' }).click();
  await expect(page.locator('#sec-topology h3').first()).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.getElementById('sec-topology');
        return el ? Math.round(el.getBoundingClientRect().top) : -9999;
      }),
    )
    .toBeGreaterThanOrEqual(80);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.getElementById('sec-topology');
        return el ? Math.round(el.getBoundingClientRect().top) : 9999;
      }),
    )
    .toBeLessThanOrEqual(240);
  await expect(page.locator('#sec-distance [data-testid="map-distance-interval-bar"]')).toBeVisible();

  // 溯源只保留顶部校准按钮与章节直达，两条路径命中底部同一份第一层摘要
  const provDetails = page.locator('#map-wb-provenance-details');
  await expect(provDetails).toHaveCount(1);
  await page.getByTestId('map-wb-calibration-badge').click();
  await expect(provDetails).toHaveAttribute('open', '');
  await expect(provDetails.locator('> summary')).toBeFocused();
  await provDetails.locator('> summary').click();
  await expect(provDetails).not.toHaveAttribute('open', '');
  await chapterNav.getByRole('button', { name: '数据口径' }).click();
  await expect(provDetails).toHaveAttribute('open', '');
  await expect(provDetails.locator('> summary')).toBeFocused();
  await expect(page.locator('[data-testid="map-rail-view-provenance"], [data-testid="map-spatial-jump-provenance"], [data-testid="map-nomad-topo-provenance-btn"]')).toHaveCount(0);
  await expect(page.locator('.map-detail-kpis, .map-wb-intro, [data-testid="map-wb-provenance-badges"]')).toHaveCount(0);

  // 满校准版本、局数与脚本名在建模详情头到二维图之前的元信息中各出现一次
  const metaText = await page
    .locator('.map-detail-topbar, .map-detail-hero, .map-chapter-nav, [data-testid="map-wb-reading-meta"]')
    .evaluateAll((els) => els.map((el) => el.textContent ?? '').join('\n'));
  const countText = (needle: string) => metaText.split(needle).length - 1;
  expect(countText('DE 188329')).toBe(1);
  expect(countText('65 局')).toBe(1);
  expect(countText('Arabia.rms')).toBe(1);

  // 开放图底部说明已同步指向「用沙盘继续研究」卡片
  await expect(page.getByTestId('map-wb-team-scope-note')).toContainText('用沙盘继续研究');
  await expect(page.getByTestId('map-wb-team-scope-note')).toContainText('改用 1v1 生成开局方案');
  await expect(page.getByTestId('map-wb-team-scope-note')).not.toContainText('进入沙盘推演');

  // 游牧详情的「资源分布」同样直达游牧资源账本并接焦
  await openHash('/maps?map=nomad&size=1v1', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  await chapterNav.getByRole('button', { name: '资源分布' }).click();
  await expect(page.locator('#sec-resources')).toHaveAttribute('data-testid', 'map-nomad-zone-ledger');
  await expect(page.locator('#map-nomad-zone-head')).toBeFocused();
});

test('静态入口 /maps/?q=forest&forSize=1v1&sort=name 首屏即清洗外层查询串，Link href 零残留（#2240）', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./maps/?q=forest&forSize=1v1&sort=name');
  const bfLink = page.locator('[data-map-link="black-forest"]');
  await expect(bfLink).toBeVisible({ timeout: 15_000 });

  expect(await page.evaluate(() => window.location.search)).toBe('');
  const bfHref = await bfLink.getAttribute('href');
  expect(bfHref ?? '').not.toContain('?q=forest');
  expect(bfHref ?? '').toContain('#/maps?map=black-forest&size=1v1');

  const previewHref = await page.getByTestId('map-preview-detail-link').getAttribute('href');
  expect(previewHref ?? '').not.toContain('?q=forest');
  expect(previewHref ?? '').toContain('#/maps?map=black-forest&size=1v1');
});
