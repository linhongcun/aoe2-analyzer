import { applyTheme, expect, expectNoHorizontalOverflow, hashParams, pickCiv, test } from './fixtures';

test.describe('建筑详情七轴文明峰值、联动条件与工具闭环', () => {
  test('城镇中心 109 主路径：七轴峰值、中国 +18、并列名单、对照反查、不列颠施工与驻军红线', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await openHash('/building/109', { ready: '#building-core [data-t="building-peak-radar"]', viewport: { width: 1280, height: 900 } });

    // 无障碍红线：禁止 ul/ol[role="status"]
    await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);

    // 1. 未指定基础值与 56/56 峰值验证
    await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('2400');
    await expect(page.locator('[data-stat="atk"] [data-t="stat-value"]')).toHaveText('5');
    await expect(page.locator('[data-stat="gar"] [data-t="stat-value"]')).toHaveText('15');
    await expect(page.locator('[data-stat="los"] [data-t="stat-value"]')).toHaveText('8');
    await expect(page.locator('[data-peak-axis="hp"]')).toContainText('5808');
    await expect(page.locator('[data-peak-axis="hp"]')).toContainText('波斯');
    await expect(page.locator('[data-peak-axis="ma"]')).toContainText('30 家并列');
    await expect(page.locator('[data-peak-axis="pa"]')).toContainText('30 家并列');
    await expect(page.locator('[data-peak-axis="atk"]')).toContainText('11');
    await expect(page.locator('[data-peak-axis="atk"]')).toContainText('格鲁吉亚');
    await expect(page.locator('[data-peak-axis="rng"]')).toContainText('9');
    await expect(page.locator('[data-peak-axis="gar"]')).toContainText('25');
    await expect(page.locator('[data-peak-axis="los"]')).toContainText('26');
    await expect(page.locator('[data-peak-axis="los"]')).toContainText('中国');

    // 2. 切中国帝王满科技：视野 26 (+18)，打开名单并切文明，核对帝王峰值与返回画像
    await pickCiv(page, '#building-civ', 'Chinese');
    await page.locator('[data-t="profile-full"]').click();
    await expect(page.locator('[data-stat="los"] [data-t="stat-value"]')).toHaveText('26');
    await expect(page.locator('[data-stat="los"] [data-t="stat-delta"]')).toHaveText('+18');

    await page.locator('[data-peak-axis="los"]').click();
    const modal = page.locator('[data-t="building-peak-holders-modal"]');
    await expect(modal).toBeVisible();
    await expect(modal.locator('[data-holder-civ="Chinese"]')).toContainText('当前文明');
    await modal.locator('[data-t="modal-verify-peak"]').click();
    await expect(modal).toHaveCount(0);
    await expect(page.locator('[data-t="rank-verify-banner"]')).toBeVisible();
    await expect(page.locator('[data-t="bcr-los-cost-detail"]').first()).toContainText('26');
    await page.locator('[data-t="rank-verify-return"]').click();
    await expect(page.locator('[data-t="rank-verify-banner"]')).toHaveCount(0);

    // 3. 不列颠补城镇中心：黑暗首座 tc=0、封建受限改选时代、城堡折后 137.5 木 + 100 石、概览与模拟器施工均落 75s
    await openHash('/building/109?civ=Britons&age=1', { ready: '[data-t="construction-metrics"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="building-cost-total"]')).toContainText('375');
    await expect(page.getByTestId('building-construction-entry')).toHaveAttribute('href', /tc=0/);
    await expect(page.locator('[data-t="construction-metrics"]')).toContainText('150 秒');
    await expect(page.locator('[data-t="construction-metrics"]')).toContainText('75 秒');

    await openHash('/building/109?civ=Britons&age=2', { ready: '[data-t="construction-tc-blocked"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="construction-tc-blocked"]')).toContainText('封建时代只有库曼可建额外城镇中心');

    await openHash('/building/109?civ=Cumans&age=2', { ready: '[data-t="construction-metrics"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="construction-metrics"]')).toContainText('270 秒');
    await expect(page.locator('[data-t="construction-metrics"]')).toContainText('135 秒');

    await openHash('/building/109?civ=Britons&age=3', { ready: '[data-t="construction-metrics"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="building-discount-amount"]')).toContainText('137.5');
    await expect(page.locator('[data-t="building-cost-total"]')).toContainText('237.5');
    await expect(page.locator('[data-t="construction-metrics"]')).toContainText('75 秒');
    await expect(page.locator('[data-t="construction-metrics"]')).toContainText('300 村民秒');
    const overviewHref = await page.getByTestId('building-construction-entry').getAttribute('href');
    expect(overviewHref).toContain('building=109&civ=Britons&age=3&techs=&builders=4&baseline=1&tc=1');

    // 打开模拟器核对施工链接完全一致，且侧栏已彻底移除重复模拟入口
    await expect(page.locator('[data-t="sidebar-open-sim"]')).toHaveCount(0);
    await expect(page.getByTestId('building-workspace-sim')).toHaveCount(1);
    await page.getByTestId('building-workspace-sim').click();
    await expect(page.locator('#building-sim')).toBeFocused();
    await expect(page.locator('[data-t="sim-construction-entry"]')).toHaveAttribute('href', overviewHref!);

    // 驻军 0 -> 1 箭数变为 1，基础攻击仍为 5
    await openHash('/building/109?tab=garrison&civ=Britons&age=3', { ready: '[data-testid="garrison-preview"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('garrison-total')).toHaveText('0');
    await page.getByRole('spinbutton', { name: '驻军人数' }).fill('1');
    await expect(page.getByTestId('garrison-total')).toHaveText('1');
    await expect(page.locator('[data-stat="atk"] [data-t="stat-value"]')).toHaveText('5');
  });

  test('城堡 82、房屋 70、城楼 1665、船坞 45、养鱼场 199 与炮塔 236 解锁级联', async ({ page, openHash }) => {
    test.setTimeout(120_000);

    // 1. 城堡 82：法兰克 -> 拜占庭，造价/生产/研究/后勤学/清空搜索/帝王 8130.71/回血 hv=1/56 家全并列/斯拉夫 455
    await openHash('/building/82?civ=Franks&age=3', { ready: '[data-t="building-discount-amount"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="building-discount-amount"]')).toContainText('552.5');
    await expect(page.locator('#building-prod')).toContainText('掷斧兵');
    await expect(page.locator('#building-tech [data-t="catalog-count"]')).toContainText('6 项');
    await page.locator('#building-tech input[type="search"]').fill('后勤学');
    await expect(page.locator('#building-tech [data-t="catalog-empty"]')).toBeVisible();

    await pickCiv(page, '#building-civ', 'Byzantines');
    await expect(page.locator('[data-t="building-discount-amount"]')).toContainText('650');
    await expect(page.locator('#building-prod')).toContainText('甲胄骑兵');
    await expect(page.locator('#building-tech [data-t="catalog-row"]')).toContainText('后勤学');
    await page.locator('#building-tech [data-t="catalog-clear-search"]').click();
    await expect(page.locator('#building-tech input[type="search"]')).toBeFocused();
    await expect(page.locator('#building-tech input[type="search"]')).toHaveValue('');

    await page.locator('[data-t="profile-full"]').click();
    await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('8130.71');
    await expect(page.getByTestId('building-healing-entry')).toHaveAttribute(
      'href',
      '#/garrison-healing?hv=1&b=82&civ=Byzantines&age=4&u=83&entry=enter&techs=&current=1&target=25',
    );
    await expect(page.getByTestId('building-siege-entry')).toHaveAttribute('href', '#/siege?bldg=82');
    await expect(page.locator('[data-peak-axis="gar"]')).toContainText('全部并列');
    await page.locator('[data-peak-axis="gar"]').click();
    await expect(page.locator('[data-t="peak-holders-list"] li')).toHaveCount(56);
    await page.keyboard.press('Escape');

    // 斯拉夫 455 罗斯堡垒
    await openHash('/building/82?civ=Slavs&age=4&profile=custom&techs=455', {
      ready: '[data-t="building-discount-amount"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.locator('[data-t="building-discount-amount"]')).toContainText('260');
    await expect(page.locator('[data-t="building-discount-amount"]')).toContainText('390');
    await expect(page.locator('[data-t="building-research-cost"]')).toContainText('400');
    await expect(page.locator('[data-t="building-research-cost"]')).toContainText('200');

    // 2. 房屋 70：55 家、负近甲无条、孤立 pa 圆点、真零 gar 落圆心 (130, 120)
    await openHash('/building/70', { ready: '[data-t="building-peak-radar"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-stat="ma"] [data-t="stat-value"]')).toHaveText('−2');
    await expect(page.locator('[data-stat="ma"] .bd-peak-bar')).toHaveCount(0);
    await expect(page.locator('[data-t="building-peak-radar"] path.bd-radar-line')).toHaveCount(1);
    await expect(page.locator('[data-t="building-peak-radar"] path.bd-radar-line')).toHaveAttribute('data-axes', '5,6,0');
    await expect(page.locator('[data-t="building-peak-radar"] circle[data-axis="pa"]')).toHaveCount(1);
    const garDot = page.locator('[data-t="building-peak-radar"] circle[data-axis="gar"]');
    await expect(garDot).toHaveAttribute('cx', '130');
    await expect(garDot).toHaveAttribute('cy', '120');

    // 3. 城楼 1665 单文明无排行；普通船坞 45 目录记录；养鱼场 199 不支持村民施工
    await openHash('/building/1665?civ=Franks', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#building-civ-rank')).toHaveCount(0);
    await expect(page.locator('[data-t="single-civ-note"]')).toContainText('仅西西里可建');
    await page.locator('[data-t="invalid-civ-recover"]').click();
    expect(hashParams(page).get('civ')).toBe('Sicilians');
    await expect(page.locator('[data-stat="atk"] [data-t="stat-value"]')).toHaveText('0');
    await page.locator('[data-t="profile-full"]').click();
    await expect(page.locator('[data-stat="atk"] [data-t="stat-value"]')).toHaveText('12');

    await openHash('/building/45', { ready: '[data-t="dock-note"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="dock-note"]')).toContainText('普通船坞的目录记录为攻击 3、射程 6，不代表能够开火');
    await expect(page.locator('[data-stat="atk"] [data-t="stat-value"]')).toHaveText('不适用');

    for (const fishRoute of ['/building/199', '/building/199?civ=Franks', '/building/199?civ=Fake'] as const) {
      await openHash(fishRoute, { ready: '[data-t="construction-unsupported"]', viewport: { width: 1280, height: 900 } });
      await expect(page.locator('[data-t="construction-unsupported"]')).toContainText('养鱼场由渔船建造，不支持村民施工');
      await expect(page.getByTestId('building-construction-guide')).toHaveCount(0);
      await expect(page.locator('.bd-cost-col .bd-tools-wrap')).toHaveCount(0);
      await expect(page.locator('.bd-cost-col .bd-tools-heading')).toHaveCount(0);
      await expect(page.locator('.bd-cost-col .bd-tools-stack')).toHaveCount(0);
      await expect(page.locator('[data-t="sidebar-open-sim"]')).toHaveCount(0);
      await expect(page.getByTestId('building-workspace-sim')).toHaveCount(1);
    }
    await page.getByTestId('building-workspace-sim').click();
    await expect(page.locator('#building-sim')).toBeVisible();

    // 4. 炮塔 236 西班牙解锁确认流 + 模拟器取消 47 化学级联移除 64 炮塔
    await openHash('/building/236?civ=Spanish&age=4', { ready: '[data-t="construction-shape-unlock"]', viewport: { width: 1280, height: 900 } });
    await page.getByTestId('building-construction-entry').click();
    await expect(page.locator('[data-t="sim-shape-unlock-panel"]')).toBeVisible();
    await page.locator('[data-t="confirm-shape-unlock"]').click();
    await expect(page.locator('[data-t="sim-construction-entry"]')).toBeVisible();
    expect(hashParams(page).get('techs')).toBe('47,64');
    await page.getByRole('checkbox', { name: /化学/ }).uncheck();
    await expect(page.locator('[data-t="sim-cascade-notice"]')).toContainText('炮塔');
    expect(hashParams(page).get('techs') ?? '').not.toContain('64');
  });

  test('959/960 断点覆盖、360 奇观回焦、修复本方/条件切换、回血懒加载闸门与 ShareImage 竞态闭环', async ({ page, openHash, browser }) => {
    test.setTimeout(120_000);

    // 1. 959px 单列 + 静态两列侧栏 vs 960px 320px/20px 双栏吸顶
    await openHash('/building/109?civ=Georgians&age=4', { ready: '#building-core', viewport: { width: 959, height: 900 } });
    await expectNoHorizontalOverflow(page, '959px 零横溢');
    const layout959 = await page.evaluate(() => {
      const main = document.querySelector('#building .ds-main')!.getBoundingClientRect();
      const aside = document.querySelector('#building .ds-aside')!.getBoundingClientRect();
      const stickyPos = getComputedStyle(document.querySelector('#building .ds-aside-sticky')!).position;
      return { asideBelowMain: aside.top >= main.bottom - 1, stickyPos };
    });
    expect(layout959.asideBelowMain).toBe(true);
    expect(layout959.stickyPos).toBe('static');
    await expect(page.locator('[data-t="repair-cost-civ-banner"]')).toContainText('本方具备 · 格鲁吉亚团队');

    await page.setViewportSize({ width: 960, height: 900 });
    await expectNoHorizontalOverflow(page, '960px 零横溢');
    const layout960 = await page.evaluate(() => {
      const main = document.querySelector('#building .ds-main')!.getBoundingClientRect();
      const aside = document.querySelector('#building .ds-aside')!.getBoundingClientRect();
      const stickyPos = getComputedStyle(document.querySelector('#building .ds-aside-sticky')!).position;
      return { asideRightOfMain: aside.left >= main.right + 18, asideWidth: Math.round(aside.width), stickyPos };
    });
    expect(layout960.asideRightOfMain).toBe(true);
    expect(layout960.asideWidth).toBe(320);
    expect(layout960.stickyPos).toBe('sticky');

    // 2. 360 宽世界奇观 276 选择器、无结果、清空、Esc 与施工引导选不列颠回焦
    await openHash('/building/276', { ready: '#building h1', viewport: { width: 360, height: 844 } });
    await expectNoHorizontalOverflow(page, '360px 奇观零横溢');
    await page.locator('#building-civ').click();
    await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
    await page.locator('.cp-panel .cp-q').fill('不存在的文明XYZ');
    await expect(page.locator('.cp-panel')).toContainText('没有找到');
    await page.locator('.cp-panel .cp-q').fill('');
    await page.keyboard.press('Escape');
    await expect(page.locator('.cp-panel')).toHaveCount(0);
    await expect(page.locator('#building-civ')).toBeFocused();

    await page.getByTestId('building-construction-guide').scrollIntoViewIfNeeded();
    await page.getByTestId('building-construction-guide').click();
    await page.locator('.cp-panel .cp-q').fill('不列颠');
    await page.locator('.cp-panel [role="option"][data-civ="Britons"]').click();
    await expect(page.getByTestId('building-construction-entry')).toBeFocused();
    await expect(page.locator('[data-t="construction-metrics"]')).toContainText('1750 秒');

    // 3. ShareImage A->B->A 绝不复活旧图 + 切主题自动重绘
    await openHash('/building/109?civ=Britons&age=3', { ready: '#building-share', viewport: { width: 1280, height: 900 } });
    const shareCard = page.locator('#building .bd-share-card section.share-image');
    await shareCard.getByRole('button', { name: '生成分享图' }).click();
    const previewImg = shareCard.locator('.share-preview img');
    await expect(previewImg).toBeVisible();
    const lightSrc = await previewImg.getAttribute('src');
    await applyTheme(page, 'dark');
    await expect.poll(() => previewImg.getAttribute('src')).not.toBe(lightSrc);
    await applyTheme(page, 'light');
    // 切到帝王满科技 (B) 立即清除预览，再切回基础属性 (A) 绝不复活旧图
    await page.locator('[data-t="profile-full"]').click();
    await expect(previewImg).toHaveCount(0);
    await page.locator('[data-t="profile-base"]').click();
    await expect(previewImg).toHaveCount(0);

    // 4. 受控拦截动态 garrisonHealing 分包：未选 0 请求，选文明拦截失败 -> 重试 -> 恢复 hv=1
    const ctx = await browser.newContext({ baseURL: process.env.BASE_URL ?? 'http://localhost:4173/' });
    const gated = await ctx.newPage();
    let failOnce = true;
    const healingUrls: string[] = [];
    await gated.route(/\/garrisonHealing-/i, async (route) => {
      healingUrls.push(route.request().url());
      if (failOnce) {
        failOnce = false;
        await route.abort('failed');
        return;
      }
      await route.continue();
    });
    await gated.goto('./#/building/82', { waitUntil: 'networkidle' });
    await expect(gated.locator('#building h1')).toBeVisible();
    expect(healingUrls).toEqual([]);
    await pickCiv(gated, '#building-civ', 'Byzantines');
    await expect(gated.locator('[data-t="healing-error"]')).toBeVisible();
    await gated.locator('[data-t="healing-retry"]').click();
    await expect(gated.getByTestId('building-healing-entry')).toBeVisible();
    await expect(gated.locator('[data-t="healing-summary"]')).toContainText('HP');
    await ctx.close();
  });
});
