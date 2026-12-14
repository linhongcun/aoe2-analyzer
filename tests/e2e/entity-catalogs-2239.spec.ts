import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  pickCiv,
  test,
} from './fixtures';

test.describe('Issue #2239 单位、建筑、科技目录统一筛选、排序、速览与带参操作', () => {
  test('单位目录：163 系列、骑士排序、帝王 25->554 切档、工具直达、空集撤旧入口与双种回程', async ({ page, openHash }) => {
    await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#ucnt')).toHaveText('163 / 163');
    await expect(page.locator('#unit-preview')).toBeVisible();

    // 搜骑士 -> 默认 38,283,569,25 -> 按生命 569,283,38,25 -> 按总价 25,38,283,569
    await page.locator('#uq').fill('骑士');
    await expect(page.locator('#ugrid [data-unit-id]')).toHaveCount(4);
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual([
      '38',
      '283',
      '569',
      '25',
    ]);

    await page.getByRole('button', { name: '按生命：基础生命从高到低' }).click();
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual([
      '569',
      '283',
      '38',
      '25',
    ]);

    await page.getByRole('button', { name: '按总价：每批基础总价从低到高' }).click();
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual([
      '25',
      '38',
      '283',
      '569',
    ]);

    // 选中骑士 38，核对法兰克试算持续生产/训练总价链接
    await page.locator('#ugrid [data-unit-id="38"] .unit-preview-btn').click();
    const preview = page.locator('#unit-preview');
    await expect(preview.locator('#unit-preview-title')).toHaveText('骑士');
    await expect(preview.getByTestId('unit-tool-production')).toContainText('以法兰克试算');
    await expect(preview.getByRole('link', { name: '持续生产', exact: true })).toHaveAttribute(
      'href',
      '#/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A1',
    );
    await expect(preview.getByRole('link', { name: '训练总价', exact: true })).toHaveAttribute(
      'href',
      '#/production?mode=train-total&civ=Franks&age=3&units=38%3A1',
    );

    // 选中条顿骑士 25，筛帝王 -> 系列不变，代表/速览/详情/生产切至 554
    await page.locator('#ugrid [data-family-id="25"] .unit-preview-btn').click();
    await expect(preview.locator('#unit-preview-title')).toHaveText('条顿骑士');
    await page.locator('#units .unit-filters-secondary [role="radio"]', { hasText: '帝王' }).click();
    await expect(page.locator('#ugrid [data-family-id="25"]')).toHaveAttribute('data-unit-id', '554');
    await expect(preview.locator('#unit-preview-title')).toHaveText('精锐条顿骑士');
    await expect(preview.getByRole('link', { name: '持续生产', exact: true })).toHaveAttribute('href', /rows=554%3A82%3A1/);

    // 切黑暗时代归零 -> 立即卸载旧速览和旧链接 -> 清空恢复 163
    await page.locator('#units .unit-filters-secondary [role="radio"]', { hasText: '黑暗' }).click();
    await expect(page.locator('#ucnt')).toHaveText('0 / 163');
    await expect(page.locator('#unit-preview')).toHaveCount(0);
    await page.getByTestId('units-empty').getByRole('button', { name: '清空筛选' }).click();
    await expect(page.locator('#ucnt')).toHaveText('163 / 163');

    // 深链重开 + 站内返回与浏览器后退（含短页触底完整露出与焦点恢复）
    await openHash('/units?q=%E9%AA%91%E5%A3%AB&age=3&sort=cost', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual(['25', '38']);
    const knightLink = page.locator('#ugrid [data-unit-id="38"] .unit-name-link');
    await knightLink.click();
    await expect(page).toHaveURL(/#\/unit\/38$/);
    await page.locator('nav.crumbs a', { hasText: '单位' }).click();
    await expect(page).toHaveURL(/sort=cost/);
    await expect(knightLink).toBeFocused();
    const boxAfterCrumb = await knightLink.boundingBox();
    expect(boxAfterCrumb && boxAfterCrumb.y >= 0 && boxAfterCrumb.y + boxAfterCrumb.height <= 900).toBe(true);

    // 从速览直达持续生产后浏览器后退恢复
    await page.locator('#ugrid [data-unit-id="38"] .unit-preview-btn').click();
    await page.locator('#unit-preview').getByRole('link', { name: '持续生产', exact: true }).click();
    await expect(page).toHaveURL(/#\/production\?civ=Franks&age=3/);
    await page.goBack();
    await expect(page.locator('#ugrid [data-unit-id="38"]')).toBeVisible();
    await expect(page.locator('#ugrid [data-unit-id="38"] .unit-name-link')).toBeFocused();
  });

  test('建筑目录：马厩 18/2 与法兰克 5/1、养鱼场限制、produces=1 排序与世界奇观三资源', async ({ page, openHash }) => {
    await openHash('/buildings?produces=1&sort=hp', { ready: '#bgrid .b-card', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#bcnt')).toHaveText('13 / 38 座建筑');
    await expect(page.locator('#bgrid [data-building-id]').first()).toHaveAttribute('data-building-id', '82');

    // 马厩 101：全文明 18/2 -> 补选法兰克 -> 5/1 + 施工 + 驻军回血（城堡时代）
    await page.locator('#bgrid [data-building-id="101"] .b-preview-btn').click();
    const preview = page.locator('#building-preview');
    await expect(preview.locator('#building-preview-title')).toHaveText('马厩');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('生产 · 全文明 18');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('研究 · 全文明 2');
    await pickCiv(page, '#building-preview-civ', 'Franks');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('生产 · 法兰克 5 / 全文明 18');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('研究 · 法兰克 1 / 全文明 2');
    await expect(preview.getByRole('link', { name: '比较多人施工', exact: true })).toHaveAttribute(
      'href',
      /#\/construction\?.*building=101.*civ=Franks.*age=2/,
    );
    await expect(preview.getByRole('link', { name: '计算驻军回血', exact: true })).toHaveAttribute(
      'href',
      '#/garrison-healing?from=building&b=101&civ=Franks',
    );
    await expect(preview.getByTestId('building-tool-healing')).toContainText('城堡时代');

    // 养鱼场 199 不支持村民施工
    await openHash('/buildings?q=%E5%85%BB%E9%B1%BC%E5%9C%BA', { ready: '#bgrid .b-card', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#building-preview').getByTestId('building-tool-construction')).toContainText('养鱼场由渔船建造，不支持村民施工。');
    await expect(page.locator('#building-preview').getByRole('link', { name: '比较多人施工' })).toHaveCount(0);

    // 世界奇观 276 三资源在两视图均不截断
    await openHash('/buildings?q=%E4%B8%96%E7%95%8C%E5%A5%87%E8%A7%82', { ready: '#bgrid .b-card', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#bgrid [data-building-id="276"]')).toContainText('1000');
    await expectNoHorizontalOverflow(page, '建筑 390 网格世界奇观');
    await expectNoWrappedNums(page, '#bgrid [data-building-id="276"]', '世界奇观数字不折行');
  });

  test('科技目录：主研究建筑磨坊 68 / 伐木场 562 时长序、无效 building=50、弓锯前置勾选与长名 756', async ({ page, openHash }) => {
    // 非法主研究建筑 building=50（农田）拦截并可单删
    await openHash('/techs?building=50', { ready: '[data-testid="techs-invalid"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('ec-invalid-chip')).toContainText('主研究建筑无效 · 50');
    await expect(page.locator('#tech-preview')).toHaveCount(0);
    await page.getByRole('button', { name: '移除主研究建筑', exact: true }).click();
    await expect(page.locator('#tcnt')).toHaveText('199 / 199 项科技');

    // 伐木场 562 按时长排序：202(25s), 203(50s), 221(100s)
    await openHash('/techs?building=562&sort=time', { ready: '#tgrid .tech-row', viewport: { width: 1280, height: 900 } });
    expect(await page.locator('#tgrid [data-tech-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tech-id')))).toEqual([
      '202',
      '203',
      '221',
    ]);
    const preview = page.locator('#tech-preview');
    await expect(preview.locator('#tech-preview-title')).toHaveText('双刃斧');
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveAttribute(
      'href',
      '#/eco-payoff?civ=Byzantines&target=202&age=2',
    );

    // 切弓锯 203：未勾选前置时不给链接 -> 勾选已研究双刃斧后生成 known=202
    await page.locator('#tgrid [data-tech-id="203"] .tech-preview-btn').click();
    await expect(preview.locator('#tech-preview-title')).toHaveText('弓锯');
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveCount(0);
    await preview.getByRole('checkbox', { name: '已研究双刃斧' }).check();
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveAttribute(
      'href',
      '#/eco-payoff?civ=Byzantines&target=203&age=3&known=202',
    );

    // 切 756 第一次十字军东征：长中文名可读且旧收益链接消失
    await page.getByRole('button', { name: '清空筛选', exact: true }).click();
    await page.locator('#tq').fill('第一次十字军东征');
    await expect(page.locator('#tgrid [data-tech-id="756"]')).toHaveCount(1);
    await expect(preview.locator('#tech-preview-title')).toHaveText('第一次十字军东征');
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveCount(0);
  });

  test('390 手机抽屉聚焦、Esc 回焦与 Axe AA 零违规', async ({ page, openHash }) => {
    await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#unit-preview')).toHaveCount(0);
    const firstBtn = page.locator('#ugrid .unit-row .unit-preview-btn').first();
    await firstBtn.click();
    const drawer = page.locator('#unit-preview[role="dialog"]');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.ec-preview-close')).toBeFocused();
    await expectAxeClean(page, { include: '#unit-preview', tags: ['wcag2a', 'wcag2aa', 'wcag21aa'], label: '390 单位抽屉浅色' });
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(firstBtn).toBeFocused();
  });

  for (const item of [
    { name: '单位', route: '/units', root: '#units', ready: '#ugrid .unit-row' },
    { name: '建筑', route: '/buildings', root: '#buildings', ready: '#bgrid .b-card' },
    { name: '科技', route: '/techs', root: '#techs', ready: '#tgrid .tech-row' },
  ] as const) {
    test(`${item.name}目录 360/390/1280 × 浅深双主题零溢出、数字不折行与 Axe AA 零违规`, async ({ page, openHash }) => {
      for (const width of [360, 390, 1280] as const) {
        for (const theme of ['light', 'dark'] as const) {
          await openHash(item.route, { ready: item.ready, viewport: { width, height: 900 }, theme });
          await applyTheme(page, theme);
          await page.waitForTimeout(180);
          await expectNoHorizontalOverflow(page, `${item.route}-${width}-${theme}`);
          await expectNoWrappedNums(page, `${item.root} [data-cat-toolbar="result-bar"]`, `${item.route}-resultbar-${width}-${theme}`);
          if (width !== 360) {
            await expectAxeClean(page, {
              include: item.root,
              tags: ['wcag2a', 'wcag2aa', 'wcag21aa'],
              label: `${item.route}-${width}-${theme}`,
            });
          }
        }
      }
    });
  }
});
