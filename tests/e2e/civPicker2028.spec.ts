/**
 * issue 2028：共享文明选择器双模式（模式 1 分组全量可选 + 自动换兵 / 模式 2 固定实体范围说明与真实空态）端到端验收。
 */
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

test.describe('CivPicker 双模式与确定性自动换兵（issue 2028）', () => {
  test('模式 1 · #/duel：默认 56 文明分组、仅看开关与真实空态、点选波兰/波斯/阿兹特克自动换兵与 role=status', async ({ page, openHash }) => {
    await openHash('/duel', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });

    // 1. 默认 A 方（游侠 + 法兰克）展开文明选择器：全 56 文明可见、双分组头、顶部开关与底栏计数
    await page.locator('#duel-a-civ').click();
    const panel = page.locator('.cp-panel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[role="option"]')).toHaveCount(56);
    await expect(panel.locator('[data-civ-group="available"]')).toContainText('可训练「游侠」');
    await expect(panel.locator('[data-civ-group="unavailable"]')).toContainText('不可训练「游侠」（选择后自动换兵）');
    await expect(panel.locator('[data-civ="Danes"]')).toBeVisible();
    await expect(panel.locator('[data-t="cp-foot"]')).toContainText('已显示 56 / 56 个文明（可训练 10）');

    const toggle = panel.locator('.cp-filter-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(toggle).toContainText('仅看可训练「游侠」（10）');
    await expectAxeClean(page, { include: '.cp-panel', tags: ['wcag2a', 'wcag2aa', 'wcag21aa'], label: 'duel-mode1-light' });

    // 2. 开启「仅看可训练」搜波兰：真实原因空态、禁现拼音误导；点击一键查看全部保留搜索词即现波兰
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('[role="option"]')).toHaveCount(10);
    await expect(panel.locator('[data-t="cp-foot"]')).toContainText('已显示 10 / 56 个文明（仅看可训练）');

    const search = panel.locator('.cp-q');
    await search.fill('波兰');
    const empty = panel.locator('[data-t="cp-empty"]');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('当前仅显示可训练「游侠」的 10 个文明，波兰无法训练「游侠」');
    await expect(empty).not.toContainText('拼音');
    await expectAxeClean(page, { include: '.cp-panel', tags: ['wcag2a', 'wcag2aa', 'wcag21aa'], label: 'duel-mode1-empty-light' });

    // 搜 zzzz 保留原拼音提示
    await search.fill('zzzz');
    await expect(empty).toContainText('没有找到“zzzz”');
    await expect(empty).toContainText('可以试试英文名或拼音');

    // 搜波兰 -> 点「查看全部 56 个文明」保留原搜索词并选中波兰 -> 自动换重装骑士（283）
    await search.fill('波兰');
    await panel.getByRole('button', { name: '查看全部 56 个文明' }).click();
    await expect(search).toHaveValue('波兰');
    await expect(panel.locator('[role="option"][data-civ="Poles"]')).toBeVisible();
    await panel.locator('[role="option"][data-civ="Poles"]').click();

    await expect(page.locator('[data-t="duel-compare-a"]')).toContainText('重装骑士');
    await expect(page.locator('#duel-a-civ')).toHaveAttribute('data-value', 'Poles');
    await expect(page.locator('#duel-res')).toContainText('获胜');
    const notice = page.locator('[data-t="duel-autoswitch-a"]');
    await expect(notice).toHaveAttribute('role', 'status');
    await expect(notice).toContainText('波兰无法训练「游侠」，已自动切换为「重装骑士」（可在上方单位选择器改选其他兵种）。');
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    // 刷新页面完整复现 URL
    const afterPolesUrl = page.url();
    expect(hashParams(afterPolesUrl).get('a')).toMatch(/^283\.Poles\./);
    await page.reload();
    await expect(page.locator('[data-t="duel-compare-a"]')).toContainText('重装骑士');
    await expect(page.locator('#duel-a-civ')).toHaveAttribute('data-value', 'Poles');

    // 3. 验证游侠 -> 波斯（萨瓦尔 1813）与 游侠 -> 阿兹特克（精锐豹勇士 726）
    await openHash('/duel', { ready: '#duel-res' });
    await page.locator('#duel-a-civ').click();
    await page.locator('.cp-panel .cp-q').fill('波斯');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-t="duel-compare-a"]')).toContainText('萨瓦尔');
    expect(hashParams(page).get('a')).toMatch(/^1813\.Persians\./);

    await openHash('/duel', { ready: '#duel-res' });
    await page.locator('#duel-a-civ').click();
    await page.locator('.cp-panel .cp-q').fill('阿兹特克');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-t="duel-compare-a"]')).toContainText('精锐豹勇士');
    expect(hashParams(page).get('a')).toMatch(/^726\.Aztecs\./);

    // 4. 切 56 国全可训单位（步弓手 4）：不显示多余筛选开关与不可训练分组
    await page.locator('#duel-a-unit').click();
    await page.locator('.up-panel .cp-q').fill('步弓手');
    await page.locator('.up-panel [role="option"][data-unit="4"]').click();
    await expect(page.locator('[data-t="duel-autoswitch-a"]')).toHaveCount(0);
    await page.locator('#duel-a-civ').click();
    await expect(page.locator('.cp-panel .cp-filter-toggle')).toHaveCount(0);
    await expect(page.locator('.cp-panel [data-civ-group="unavailable"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('模式 1 & 模式 2 · #/simulator：主文明自动换兵合并提示、对照文明范围条与真实空态、桌面右对齐防溢', async ({ page, openHash }) => {
    await openHash('/simulator?u=569&civ=Lithuanians&age=4&techs=67,435&cmp=Franks&relics=3', {
      ready: '#simwork .simtab',
      viewport: { width: 1280, height: 900 },
    });

    // 1. 对照文明模式 2：验证 1280px 右对齐防溢、搜主文明（立陶宛）与不可训文明（波兰）真实空态
    await page.locator('#simcmp').click();
    const cmpPanel = page.locator('.cp-panel');
    await expect(cmpPanel).toBeVisible();
    await expect(cmpPanel.locator('[data-t="cp-scope-bar"]')).toContainText('仅显示可训练「游侠」的其他 9 个对照文明（不含当前文明立陶宛）');
    const cmpBox = await cmpPanel.boundingBox();
    expect(cmpBox!.x + cmpBox!.width).toBeLessThanOrEqual(1280);

    await cmpPanel.locator('.cp-q').fill('立陶宛');
    await expect(cmpPanel.locator('[data-t="cp-empty"]')).toContainText('立陶宛已是当前文明，无法作为对照');
    await expect(cmpPanel.locator('[data-t="cp-empty"]')).not.toContainText('拼音');
    await cmpPanel.locator('.cp-q').fill('波兰');
    await expect(cmpPanel.locator('[data-t="cp-empty"]')).toContainText('波兰无法训练「游侠」');
    await expect(cmpPanel.locator('[data-t="cp-empty"]')).not.toContainText('拼音');
    await cmpPanel.getByRole('button', { name: '清空搜索' }).click();
    await expect(cmpPanel.locator('.cp-q')).toHaveValue('');
    await expectAxeClean(page, { include: '.cp-panel', tags: ['wcag2a', 'wcag2aa', 'wcag21aa'], label: 'sim-cmp-mode2' });
    await page.keyboard.press('Escape');

    // 2. 主文明模式 1：立陶宛游侠（3 圣物 + 对照法兰克 + 锻造/血统）选阿兹特克 -> 精锐豹勇士 + 合并 simw-notice
    await page.locator('#simciv').click();
    await page.locator('.cp-panel .cp-q').fill('阿兹特克');
    await page.locator('.cp-panel [role="option"][data-civ="Aztecs"]').click();
    await expect(page.locator('#simunit')).toContainText('精锐豹勇士');
    await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Aztecs');
    const notice = page.locator('[data-t="simw-notice"]');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('阿兹特克无法训练游侠，已自动切换为精锐豹勇士');
    await expect(notice).toContainText('已取消 1 项不适用的科技：血统');
    await expect(notice).toContainText('对照文明已恢复为“不对比”');
    await expect(notice).toContainText('圣物数已清零');
    await expectNoHorizontalOverflow(page);
  });

  test('模式 2 · 固定实体入口（#/unit/569、#/building/1665 顶部/驻军/tab=sim、#/bonuses 筛选跳转）', async ({ page, openHash }) => {
    // 1. #/unit/569 游侠详情顶部文明
    await openHash('/unit/569', { ready: '#unitciv', viewport: { width: 1280, height: 900 } });
    await page.locator('#unitciv').click();
    await expect(page.locator('.cp-panel [data-t="cp-scope-bar"]')).toContainText('仅显示可训练「游侠」的 10 / 56 个文明');
    await page.locator('.cp-panel .cp-q').fill('波兰');
    await expect(page.locator('.cp-panel [data-t="cp-empty"]')).toContainText('波兰无法训练「游侠」');
    await expect(page.locator('.cp-panel [data-t="cp-empty"]')).not.toContainText('拼音');
    await page.keyboard.press('Escape');

    // 2. #/building/1665 城楼（仅西西里 1/56）
    await openHash('/building/1665', { ready: '#building-civ', viewport: { width: 1280, height: 900 } });
    await page.locator('#building-civ').click();
    await expect(page.locator('.cp-panel [data-t="cp-scope-bar"]')).toContainText('仅显示拥有「城楼」的 1 / 56 个文明');
    await page.locator('.cp-panel .cp-q').fill('波兰');
    await expect(page.locator('.cp-panel [data-t="cp-empty"]')).toContainText('波兰没有「城楼」');
    await expect(page.locator('.cp-panel [data-t="cp-empty"]')).not.toContainText('拼音');
    await page.keyboard.press('Escape');

    // 3. #/building/1665?tab=sim&civ=Sicilians（SimPanel 模式 2 建筑对照 0 可对照）
    await openHash('/building/1665?tab=sim&civ=Sicilians', { ready: '#simcmp', viewport: { width: 1280, height: 900 } });
    await page.locator('#simcmp').click();
    await expect(page.locator('.cp-panel [data-t="cp-scope-bar"]')).toContainText('仅西西里拥有「城楼」，暂无其他可对照文明');
    await page.locator('.cp-panel .cp-q').fill('西西里');
    await expect(page.locator('.cp-panel [data-t="cp-empty"]')).toContainText('西西里已是当前文明，无法作为对照');
    await page.keyboard.press('Escape');

    // 4. #/bonuses 按「海军」筛选收窄后 #bon-jump 进模式 2
    await openHash('/bonuses', { ready: '#bon-jump', viewport: { width: 1280, height: 900 } });
    await page.getByRole('radio', { name: '海军', exact: true }).click();
    await expect(page.locator('#bon-jump')).toBeEnabled();
    await page.locator('#bon-jump').click();
    await expect(page.locator('.cp-panel [data-t="cp-scope-bar"]')).toContainText('仅显示命中当前加成筛选的');
    await page.locator('.cp-panel .cp-q').fill('阿兹特克');
    await expect(page.locator('.cp-panel [data-t="cp-empty"]')).toContainText('阿兹特克未命中当前加成筛选');
    await page.keyboard.press('Escape');
  });

  test('既有不可用深链保留与主动恢复 + 390px/360px 浅/深双主题零溢出与 Axe 0 违规', async ({ page, openHash }) => {
    // 1. #/duel 不可用深链保留 UnavailSide，打开 #duel-a-civ 选波兰走自动换兵恢复可算态
    await openHash('/duel?a=569.Aztecs.4.f.&b=359.Japanese.4.f.&m=1', { ready: '[data-t="pk-unavail-a"]', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#duel-a')).toHaveAttribute('data-unavailable', 'true');
    await page.locator('#duel-a-civ').click();
    const sheet = page.locator('.cp-panel');
    await expect(sheet).toBeVisible();
    // 手机端仅 1 个可见关闭钮，且标题无重复前缀
    await expect(sheet.getByRole('button', { name: '关闭' })).toHaveCount(1);
    await expect(sheet.locator('.cp-sheet-title')).toHaveText('选择 A 方文明');
    const closeBox = await sheet.getByRole('button', { name: '关闭' }).boundingBox();
    expect(closeBox!.width).toBeGreaterThanOrEqual(44);
    expect(closeBox!.height).toBeGreaterThanOrEqual(44);

    // 390px 深色模式下验 Axe 与底栏可见
    await applyTheme(page, 'dark');
    await expect(sheet.locator('[data-t="cp-foot"]')).toBeVisible();
    await expectAxeClean(page, { include: '.cp-panel', tags: ['wcag2a', 'wcag2aa', 'wcag21aa'], label: 'duel-mobile-dark' });

    await sheet.locator('.cp-q').fill('波兰');
    await sheet.locator('[role="option"][data-civ="Poles"]').click();
    await expect(page.locator('#duel-a')).not.toHaveAttribute('data-unavailable', 'true');
    await expect(page.locator('[data-t="duel-compare-a"]')).toContainText('重装骑士');
    await expect(page.locator('#duel-res')).toContainText('获胜');
    await expectNoHorizontalOverflow(page, 'duel-390-dark');

    // 2. #/simulator 不可用深链保留 SimUntrainableCard，在 360px 浅色选蜀恢复可算态
    await openHash('/simulator?u=569&civ=Aztecs', { ready: '[data-t="simw-untrainable"]', theme: 'light', viewport: { width: 360, height: 800 } });
    await page.locator('#simciv').click();
    await expect(page.locator('.cp-panel .cp-sheet-title')).toHaveText('选择文明');
    await expect(page.locator('.cp-panel').getByRole('button', { name: '关闭' })).toHaveCount(1);
    await page.locator('.cp-panel .cp-q').fill('波兰');
    await page.locator('.cp-panel [role="option"][data-civ="Poles"]').click();
    await expect(page.locator('#simwork .simtab')).toBeVisible();
    await expect(page.locator('#simunit')).toContainText('重装骑士');
    await expectNoHorizontalOverflow(page, 'simulator-360-light');
  });
});
