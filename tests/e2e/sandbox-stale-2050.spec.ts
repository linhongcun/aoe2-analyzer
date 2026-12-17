import { ensureSandboxSummaryOpen, expect, expectNoHorizontalOverflow, hashParams, pickCiv, pickUnitOption, test, type Page } from './fixtures';

async function ensureAdvExpanded(page: Page) {
  const toggle = page.getByTestId('cbo-adv-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
}

async function expectStale(page: Page) {
  await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();
  await expect(page.getByTestId('cbo-stale-badge')).toContainText('方案已过期');
  await expect(page.getByTestId('cbo-stale-banner')).toBeVisible();
  await expect(page.getByTestId('cbo-result-body')).toHaveClass(/is-stale/);
}

async function expectFresh(page: Page) {
  await expect(page.getByTestId('cbo-stale-badge')).toHaveCount(0);
  await expect(page.getByTestId('cbo-stale-banner')).toHaveCount(0);
  await expect(page.getByTestId('cbo-result-body')).not.toHaveClass(/is-stale/);
}

async function expectEditStale(page: Page) {
  await expect(page.getByTestId('sbx-edit-return-bar')).toHaveClass(/is-stale/);
  await expect(page.getByTestId('sbx-edit-regenerate-btn')).toBeVisible();
}

async function expectEditFresh(page: Page) {
  await expect(page.getByTestId('sbx-edit-return-bar')).not.toHaveClass(/is-stale/);
  await expect(page.getByTestId('sbx-edit-regenerate-btn')).toHaveCount(0);
}

test.describe('Issue 2050 · 沙盘旧结果过期标识、出口禁用、快照隔离与吸底重算', () => {
  test('AC1：全 9 类手动触发项进入过期态、还原自动消脏', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&civ=Franks&age=3', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });
    await expectFresh(page);
    await page.getByTestId('sbx-edit-config-btn').click();
    await expectEditFresh(page);

    // 1. 目标时代
    const ageGroup = page.getByRole('radiogroup', { name: '目标时代' });
    await ageGroup.getByRole('radio', { name: '帝王时代' }).click();
    await expectEditStale(page);
    await ageGroup.getByRole('radio', { name: '城堡时代' }).click();
    await expectEditFresh(page);

    // 2. 持续产兵
    await page.getByRole('button', { name: /添加产兵目标/ }).click();
    await expectEditStale(page);
    await page.getByRole('button', { name: '移除第 1 行船坞渔船生产目标' }).click();
    await expectEditFresh(page);

    // 3. 关键落地建筑
    await page.getByRole('button', { name: '城堡数量增加' }).click();
    await expectEditStale(page);
    await page.getByRole('button', { name: '城堡数量减少' }).click();
    await expectEditFresh(page);

    await ensureAdvExpanded(page);

    // 4. 织布机
    const loomGroup = page.getByRole('radiogroup', { name: '织布机时机' });
    await loomGroup.getByRole('radio', { name: '不开' }).click();
    await expectEditStale(page);
    await loomGroup.getByRole('radio', { name: '黑暗末期' }).click();
    await expectEditFresh(page);

    // 5. 经济科技
    const goldMining = page.getByRole('button', { name: '金矿开采', exact: true });
    await goldMining.click();
    await expectEditStale(page);
    await goldMining.click();
    await expectEditFresh(page);

    // 6. 推鹿数量
    await page.getByRole('radio', { name: '3 鹿' }).click();
    await expectEditStale(page);
    await page.getByRole('radio', { name: '0 鹿' }).click();
    await expectEditFresh(page);

    // 7. 维护木耗开关
    const maintSwitch = page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ });
    await maintSwitch.click();
    await expectEditStale(page);
    await maintSwitch.click();
    await expectEditFresh(page);

    // 8. 封建军事过渡
    const ftSwitch = page.getByRole('switch', { name: /先出封建兵压制，再转城堡/ });
    await ftSwitch.click();
    await expectEditStale(page);
    await ftSwitch.click();
    await expectEditFresh(page);

    // 9. 市场策略
    const mktGroup = page.getByRole('radiogroup', { name: '市场策略' });
    await mktGroup.getByRole('radio', { name: /卖石抢升城/ }).click();
    await expectEditStale(page);
    await mktGroup.getByRole('radio', { name: /不用市场/ }).click();
    await expectEditFresh(page);
  });

  test('AC2：快照纯净防 5 类卡内自相矛盾与微调区禁用', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&map=arena&civ=Franks&age=3', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.locator('.cbo-result-head')).toContainText('推鹿 0');
    await ensureSandboxSummaryOpen(page);
    await expect(page.locator('.cbo-summary-grid')).toContainText('只产村民，无首兵');
    await expect(page.locator('.cbo-summary-grid')).not.toContainText('只产村民，无首兵 不适用');
    await expect(page.locator('.cbo-summary-grid')).not.toContainText('650石');

    // 不点重算，进入编辑态依次修改 3 鹿、加骑士、加 1 城堡、切帝王时代，再返回查看旧方案
    await page.getByTestId('sbx-edit-config-btn').click();
    await ensureAdvExpanded(page);
    await page.getByRole('radio', { name: '3 鹿' }).click();
    await page.getByRole('button', { name: /添加产兵目标/ }).click();
    await pickUnitOption(page, '#cbo-prod-unit-0', '38:101');
    await page.getByRole('button', { name: '城堡数量增加' }).click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();

    // 全部 5 类旧结果快照保持一致，零卡内自相矛盾
    await expectStale(page);
    await expect(page.locator('.cbo-result-head')).toContainText('推鹿 0');
    await expect(page.locator('.cbo-result-head')).not.toContainText('推鹿 3');
    await ensureSandboxSummaryOpen(page);
    await expect(page.locator('.cbo-summary-grid')).toContainText('只产村民，无首兵');
    await expect(page.locator('.cbo-summary-grid')).not.toContainText('首批骑士');
    await expect(page.locator('.cbo-summary-grid')).not.toContainText('650石');

    // 微调参数不凭空出现帝王「城堡补民」，全部控件禁用并绑定说明
    await page.getByTestId('cbo-overrides-toggle').click();
    await expect(page.getByRole('button', { name: '城堡补民增加' })).toHaveCount(0);
    await expect(page.locator('#cbo-overrides-stale-note')).toContainText('上方条件已变更，请先重新生成方案后再微调参数或恢复推荐值。');
    await expect(page.getByRole('button', { name: '点封建村民增加' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '点封建村民增加' })).toHaveAttribute('aria-describedby', 'cbo-overrides-stale-note');
    await expect(page.locator('#cbo-overrides-body .cbo-reset')).toBeDisabled();
    await expect(page.locator('#cbo-overrides-body .cbo-reset')).toHaveAttribute('aria-describedby', 'cbo-overrides-stale-note');

    // 竞技场策略参照时代仍锁定城堡
    await page.getByTestId('sbx-ms-toggle').click();
    const arenaAgeGroup = page.getByRole('radiogroup', { name: '竞技场策略参照时代' });
    await expect(arenaAgeGroup.getByRole('radio', { name: '城堡' })).toHaveAttribute('aria-checked', 'true');

    // 点击横幅重算后全部同步更新为帝王 + 3 鹿
    await page.getByTestId('cbo-stale-regenerate').click();
    await expectFresh(page);
    await expect(page.getByRole('heading', { name: /法兰克 · 帝王 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.cbo-result-head')).toContainText('推鹿 3');
    await expect(page.getByRole('button', { name: '城堡补民增加' })).toBeVisible();
    await expect(page.getByRole('button', { name: '城堡补民增加' })).toBeEnabled();
    await expect(arenaAgeGroup.getByRole('radio', { name: '帝王' })).toHaveAttribute('aria-checked', 'true');
  });

  test('AC3 + AC5：3 处导出禁用、URL/点步骤/刷新纯净与带兵 PK 重算同步', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=101:1&prod=83:109:1,38:101:1&hz=25', {
      ready: '[data-testid="cbo-horizon-duel-btn"]',
      viewport: { width: 1280, height: 900 },
    });
    const copyBtn = page.locator('.cbo-actions .cbo-copy');
    const steadyDuelBtn = page.getByTestId('cbo-steady-duel-btn');
    const horizonDuelBtn = page.getByTestId('cbo-horizon-duel-btn');
    await expect(copyBtn).toBeEnabled();
    await expect(steadyDuelBtn).toBeEnabled();
    await expect(horizonDuelBtn).toBeEnabled();

    // 改目标时代至帝王不重算，返回查看旧方案
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expectStale(page);
    for (const btn of [copyBtn, steadyDuelBtn, horizonDuelBtn]) {
      await expect(btn).toBeDisabled();
      await expect(btn).toHaveAttribute('aria-describedby', 'cbo-share-disabled-note');
    }
    expect(hashParams(page.url()).get('age')).not.toBe('4');

    // 过期态点击旧结果步骤高亮：仅写 step，绝不把脏草稿 age=4 漏入 URL
    await page.getByTestId('sbx-tab-steps').click();
    await page.locator('[data-step="1"] .tl-step').click();
    await expect.poll(() => hashParams(page.url()).get('step')).toBe('2');
    expect(hashParams(page.url()).get('age')).not.toBe('4');

    // 刷新页面重现旧城堡方案而非帝王
    await page.reload();
    await expect(page.getByRole('heading', { name: /法兰克 · 城堡 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
    await expectFresh(page);

    // 切回常规稳态后改帝王并重算 -> 清 step、写 age=4、PK 抽屉与直链同步帝王方案（含实兵成军）
    await page.getByTestId('sbx-edit-config-btn').click();
    await ensureAdvExpanded(page);
    await page.locator('[data-horizon-opt="steady"]').click();
    await expect.poll(() => hashParams(page.url()).get('hz')).toBeNull();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expectStale(page);
    await page.getByTestId('cbo-stale-regenerate').click();
    await expectFresh(page);
    await expect(page.getByRole('heading', { name: /法兰克 · 帝王 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => hashParams(page.url()).get('age')).toBe('4');
    await expect.poll(() => hashParams(page.url()).get('step')).toBeNull();
    await expect(copyBtn).toBeEnabled();
    await expect(steadyDuelBtn).toBeEnabled();

    await ensureSandboxSummaryOpen(page);
    await page.getByTestId('sbx-ms-last_unit').click();
    await steadyDuelBtn.click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('帝王 · 标准开局');
    await expect(modal.getByTestId('sde-go-duel')).toHaveAttribute('href', /^#\/duel\?.*a=[^&]*\.Franks\.4\./);
  });

  test('AC4：手机 390/360 与平板 768 首屏吸底重算、不挡导航抽屉及竞技场 CivPicker 抽屉不被裁切', async ({ page, openHash }) => {
    test.setTimeout(90_000);

    // 1. 手机 390×844 首屏吸底重算 + 不遮挡主导航抽屉 + 恢复后不再出现旧导出底栏
    await openHash('/sandbox?v=1&civ=Franks&age=3', {
      ready: '.cbo-result',
      viewport: { width: 390, height: 844 },
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.cbo-mobile-actions')).toHaveCount(0);
    await expect(page.getByTestId('sbx-result-actions')).toBeVisible();

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    const staleBar = page.getByTestId('cbo-mobile-stale-bar');
    await expect(staleBar).toBeVisible();
    await expect(staleBar).toContainText('旧结果已过期');
    const mobileRegen = page.getByTestId('cbo-mobile-regenerate');
    await expect(mobileRegen).toBeVisible();
    const box = await mobileRegen.boundingBox();
    expect(box && box.width >= 44 && box.height >= 44).toBe(true);
    await expectNoHorizontalOverflow(page, '390 过期吸底条无横向溢出');

    // 吸底重算条 z-index: 10 不遮挡手机主导航抽屉主题切换
    await page.getByRole('button', { name: '菜单', exact: true }).click();
    const nav = page.getByRole('dialog', { name: '主导航', exact: true });
    await nav.getByRole('radio', { name: '深色', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await nav.getByRole('radio', { name: '浅色', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.locator('.nav-backdrop').click({ position: { x: 10, y: 200 } });
    await expect(nav).toBeHidden();

    // 点击底栏一键重算，恢复新鲜态后仅保留文档流结果尾操作
    await mobileRegen.click();
    await expectFresh(page);
    await expect(page.getByRole('heading', { name: /法兰克 · 帝王 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('cbo-mobile-stale-bar')).toHaveCount(0);
    await expect(page.locator('.cbo-mobile-actions')).toHaveCount(0);
    await expect(page.getByTestId('sbx-result-actions')).toBeVisible();

    // 2. 360×844 极窄屏零溢出
    await page.setViewportSize({ width: 360, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-mobile-stale-bar')).toBeVisible();
    await expectNoHorizontalOverflow(page, '360 过期吸底条无横向溢出');

    // 3. 平板 768×900 单栏断点：新鲜态只留结果尾操作，过期态替换为吸底重算条
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(page.getByTestId('cbo-mobile-stale-bar')).toBeVisible();
    await page.getByTestId('cbo-mobile-regenerate').click();
    await expectFresh(page);
    await expect(page.locator('.cbo-mobile-actions')).toHaveCount(0);
    await expect(page.getByTestId('sbx-result-actions')).toBeVisible();

    // 4. 竞技场移动端过期态打开 CivPicker 抽屉不被 filter 包含块裁切
    await openHash('/sandbox?v=1&map=arena&civ=Spanish&age=3&bld=101:2&prod=83:109:1,38:101:2', {
      ready: '[data-testid="sandbox-map-strategy"]',
      viewport: { width: 390, height: 844 },
    });
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expectStale(page);
    await page.getByTestId('sbx-ms-toggle').click();
    const panel = page.getByTestId('arena-strategy-panel');
    await expect(panel).toBeVisible();
    const oppTrigger = panel.locator('.sbx-ms-opp-field .cp-trigger');
    const oppId = await oppTrigger.getAttribute('id');
    await oppTrigger.click();
    const pickerDialog = page.getByRole('dialog').last();
    await expect(pickerDialog).toBeVisible();
    const dlgBox = await pickerDialog.boundingBox();
    expect(dlgBox && dlgBox.width >= 350 && dlgBox.y >= 0 && dlgBox.y + dlgBox.height <= 850).toBe(true);
    await page.keyboard.press('Escape');
    await pickCiv(page, `#${oppId}`, 'Byzantines');
    await expect(oppTrigger).toContainText('拜占庭');
    await expectNoHorizontalOverflow(page, '390 竞技场过期态 CivPicker 无横向溢出');
  });

  test('AC6：过期态下切换顶部环境或自动重算项即时按完整表单收敛清脏', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&civ=Franks&age=3', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });

    // 过期态切顶部文明：按当前完整表单（帝王 + 不列颠）立刻重算并清脏
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await expectEditStale(page);
    await pickCiv(page, '#bociv', 'Britons');
    await expectEditFresh(page);
    await page.getByTestId('sbx-return-plan-btn').click();
    await expectFresh(page);
    await expect(page.getByRole('heading', { name: /不列颠 · 帝王 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Britons');
    await expect.poll(() => hashParams(page.url()).get('age')).toBe('4');

    // 再次进入过期态，修改自动重算项（走距 近 2）立刻重算并清脏
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' }).click();
    await expectEditStale(page);
    await ensureAdvExpanded(page);
    await page.getByRole('radiogroup', { name: '走路距离预设' }).getByRole('radio', { name: '近' }).click();
    await expectEditFresh(page);
    await page.getByTestId('sbx-return-plan-btn').click();
    await expectFresh(page);
    await expect(page.getByRole('heading', { name: /不列颠 · 城堡 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.cbo-result-head')).toContainText('走距 近 2 格');
    await expect.poll(() => hashParams(page.url()).get('dist')).toBe('2');
    await expect.poll(() => hashParams(page.url()).get('age')).toBeNull();
  });

  test('AC7：不可行旧方案叠加过期态与非法观察终点 99 三态叠加守住唯一 role="alert"', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&age=2&bld=101:2&prod=83:109:1,448:101:2&ov=fv:14', {
      ready: '.cbo-banner.is-alert',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByRole('alert')).toHaveCount(1);

    // 1. 不可行 + 过期两态叠加：顶栏双徽标、红框恢复推荐禁用但「返回修改目标」可用、全页仍唯一 role="alert"
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' }).click();
    await expect(page.locator('.cbo-steady .cbo-generate')).toBeEnabled();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expectStale(page);
    await expect(page.getByTestId('cbo-stale-prev-status')).toHaveText('原未通过门槛');
    await expect(page.getByRole('alert')).toHaveCount(1);
    const alertBox = page.locator('.cbo-result .cbo-banner.is-alert');
    await expect(alertBox.getByRole('button', { name: '恢复引擎推荐值' })).toBeDisabled();
    await expect(alertBox.getByRole('button', { name: '恢复引擎推荐值' })).toHaveAttribute('aria-describedby', 'cbo-share-disabled-note');
    await expect(alertBox.getByRole('button', { name: '返回修改目标' })).toBeEnabled();
    await expect(page.getByTestId('cbo-stale-regenerate')).toBeEnabled();

    // 2. 不可行 + 非法观察终点 99 + 过期三态叠加（避坑：基于 hz=20 夹具先选自定义填 99，再改手动条件）
    await openHash('/sandbox?v=1&age=2&bld=101:2&prod=83:109:1,448:101:2&ov=fv:14&hz=20', {
      ready: '.cbo-banner.is-alert',
      viewport: { width: 390, height: 844 },
    });
    await page.getByTestId('sbx-edit-config-btn').click();
    await ensureAdvExpanded(page);
    await page.locator('[data-horizon-opt="custom"]').click();
    await page.locator('#cbo-horizon-input').fill('99');
    await expect(page.getByTestId('cbo-horizon-alert')).toBeVisible();

    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' }).click();
    await expect(page.locator('.cbo-steady .cbo-generate')).toBeDisabled();
    await expect(page.locator('.cbo-steady .cbo-generate')).toHaveAttribute('aria-describedby', /cbo-steady-horizon-err/);

    await page.getByTestId('sbx-return-plan-btn').click();
    await expectStale(page);
    await expect(page.getByTestId('cbo-stale-prev-status')).toHaveText('原未通过门槛');
    await expect(page.getByTestId('cbo-horizon-alert')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(page.locator('.cbo-result .cbo-banner.is-alert')).toHaveAttribute('role', 'status');
    await expect(page.getByTestId('cbo-stale-banner')).toHaveAttribute('role', 'status');
    await expect(page.getByTestId('cbo-stale-regenerate')).toBeDisabled();
    await expect(page.getByTestId('cbo-stale-regenerate')).toHaveAttribute('aria-describedby', 'cbo-share-disabled-note');
    await expect(page.getByTestId('cbo-mobile-regenerate')).toBeDisabled();
    await expect(page.getByTestId('cbo-mobile-regenerate')).toHaveAttribute('aria-describedby', 'cbo-mobile-stale-msg');
    await expect(page.locator('#cbo-mobile-stale-msg')).toHaveText('观察终点有误，修正后可重算');

    // 回编辑态收起高级设置清零非法终点后，重算按钮全部恢复可用，全页 alert 仍严格为 1
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('cbo-adv-toggle').click();
    await expect(page.getByTestId('cbo-horizon-alert')).toHaveCount(0);
    await expect(page.locator('.cbo-steady .cbo-generate')).toBeEnabled();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(page.getByTestId('cbo-stale-regenerate')).toBeEnabled();
    await expect(page.getByTestId('cbo-mobile-regenerate')).toBeEnabled();
  });
});
