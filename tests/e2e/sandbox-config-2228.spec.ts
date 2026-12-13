import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

const ARROW = String.fromCharCode(0x2192);
const DOUBLE_STABLE_HASH = '/sandbox?v=1&civ=Franks&bld=101:2,103:1&prod=83:109:1,38:101:2';

test.describe('Issue 2228 · 沙盘两段配置、起点到目标摘要与失效恢复', () => {
  test('冷开双端首屏、摘要抽屉焦点往返与未生成零时间', async ({ page, openHash }) => {
    await openHash('/sandbox', { ready: '[data-testid="cbo-goal-summary"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#cbo-initial-title')).toHaveText('初始情况');
    await expect(page.locator('#cbo-goal-title')).toHaveText('目标情况');
    await expect(page.getByTestId('cbo-time-card')).toContainText('生成后查看');
    await expect(page.getByTestId('cbo-time-card')).not.toContainText('18:30');
    await expect(page.getByTestId('cbo-start-target')).toContainText(`3 人 ${ARROW} 9 人`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`食 200 ${ARROW} 120`);
    await expect(page.getByTestId('cbo-start-overview')).toContainText('地图食源：8 羊 · 2 野猪 · 6 浆果丛');
    await expect(page.locator('.cbo-manual-cost')).toContainText('未手选');
    await expect(page.locator('.cbo-result')).toHaveCount(0);

    await page.setViewportSize({ width: 768, height: 844 });
    await expect(page.locator('.cbo-age-suffix').first()).toBeVisible();
    await expect(page.getByTestId('cbo-mobile-generate')).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('cbo-mobile-generate')).toBeVisible();
    const generateBox = await page.getByTestId('cbo-mobile-generate').boundingBox();
    expect(generateBox!.height).toBe(50);
    expect(generateBox!.y).toBeLessThanOrEqual(790);
    await expectNoHorizontalOverflow(page, '390 冷开零横溢');

    const feudal = page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '封建时代' });
    await feudal.click();
    await expect(feudal).toHaveAttribute('aria-checked', 'true');
    const scrollBeforeSheet = await page.evaluate(() => window.scrollY);

    const openButton = page.getByTestId('cbo-mobile-summary-open');
    await openButton.click();
    await expect(page.getByTestId('cbo-summary-sheet')).toBeVisible();
    await expect(page.locator('.cbo-mobile-actions')).toBeHidden();
    await expect(page.locator('.cbo-sheet-close')).toBeFocused();
    await expect(page.getByTestId('cbo-summary-sheet')).toContainText(`起点 ${ARROW} 目标`);
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('.cbo-summary-sheet .cbo-generate')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.cbo-sheet-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('cbo-summary-sheet')).toHaveCount(0);
    await expect(openButton).toBeFocused();
    await expect(page.locator('.cbo-mobile-actions')).toBeVisible();
    await expect(feudal).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(scrollBeforeSheet, 0);

    await page.getByTestId('cbo-inline-summary-open').click();
    await expect(page.getByTestId('cbo-summary-sheet')).toBeVisible();
    await page.locator('.cbo-summary-sheet-mask').click({ position: { x: 20, y: 20 } });
    await expect(page.getByTestId('cbo-summary-sheet')).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId('cbo-mobile-generate')).toBeVisible();
    await expect(page.getByTestId('cbo-time-card').first()).toContainText('生成后查看');
    await expect(page.locator('.cbo-result')).toHaveCount(0);
    await expect(page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' })).toHaveAttribute('aria-checked', 'true');
  });

  test('删除生产行焦点落到同位下一行，末行删除回到添加钮', async ({ page, openHash }) => {
    await openHash('/sandbox', { ready: '[data-testid="cbo-goal-summary"]', viewport: { width: 1280, height: 900 } });
    const add = page.getByRole('button', { name: /添加产兵目标/ });
    await add.click();
    await add.click();
    await add.click();
    const rows = page.locator('.cbo-prod-row.is-military');
    await expect(rows).toHaveCount(3);
    await expect(page.locator('.cbo-quick-add-btn small')).toHaveCount(0);
    await expect(page.locator('.cbo-quick-reason')).toHaveText('已达 3 条，移除一条后可再添加。停产村民不增加名额。');

    await page.locator('.cbo-prod-row.is-military .cbo-icon-btn').nth(1).click();
    await expect(rows).toHaveCount(2);
    await expect(page.locator('#cbo-prod-unit-1')).toBeFocused();

    await page.locator('.cbo-prod-row.is-military .cbo-icon-btn').nth(1).click();
    await expect(rows).toHaveCount(1);
    await expect(add).toBeFocused();
  });

  test('法兰克双厩摘要 41/42 分列、建筑目录价与结果三时点同源核对', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(DOUBLE_STABLE_HASH, { ready: '.cbo-result', viewport: { width: 1280, height: 900 } });

    await expect(page.getByTestId('cbo-time-card')).toContainText('约 21:06');
    await expect(page.getByTestId('cbo-time-card')).toContainText('误差带 21:05–21:46');
    await expect(page.getByTestId('cbo-time-card')).toContainText('马厩 × 2 骑士');
    await expect(page.getByTestId('cbo-start-target')).toContainText(`3 人 ${ARROW} 41 人`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`1 座 ${ARROW} 4 座`);
    await expect(page.getByTestId('cbo-start-target')).toContainText('城镇中心 ×1、马厩 ×2、铁匠铺 ×1');
    await expect(page.getByTestId('cbo-start-target')).toContainText('骑士 4 个/分');
    await expect(page.getByTestId('cbo-start-target')).toContainText(`食 200 ${ARROW} 360`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`木 200 ${ARROW} 89.6`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`金 100 ${ARROW} 300`);
    await expect(page.locator('.cbo-manual-cost')).toContainText('500 木');

    await expect(page.getByTestId('cbo-allocation-food').locator('> strong')).toHaveText('18 人');
    await expect(page.getByTestId('cbo-allocation-wood').locator('> strong')).toHaveText('5 人');
    await expect(page.getByTestId('cbo-allocation-gold').locator('> strong')).toHaveText('18 人');
    await expect(page.getByTestId('cbo-allocation-stone').locator('> strong')).toHaveText('0 人');
    await expect(page.getByTestId('cbo-allocation-gold')).toContainText('缺 2.61/分 · 覆盖 99.13%');
    await expect(page.locator('.cbo-wood-split')).toHaveText('木材每分钟 · 训练 0、住房 32、续田 57.6');
    await page.locator('.cbo-full-cover summary').click();
    await expect(page.getByTestId('cbo-full-cover')).toContainText('42 人');
    await expect(page.getByTestId('cbo-full-cover')).toContainText('需 18 / 5 / 19 / 0 人');

    const resultGrid = page.locator('.cbo-summary-grid');
    await expect(resultGrid).toContainText('目标稳态 18/5/18/0 · 共 41 人');
    await expect(resultGrid).toContainText('点击升级 约 18:26 · 41 村民');
    await expect(resultGrid).toContainText('到达时 12/11/18/0 · 共 41 人');
    await expect(resultGrid).toContainText('建造 0 · 受扰 0 · 闲置 0');
    await expect(resultGrid).toContainText('末步采集 17/5/18/0');
    await expect(resultGrid).toContainText('首批骑士 约 21:36');
    await expect(resultGrid).toContainText('连续 3 批验证 通过');
  });

  test('减一座生产立即阻断复制与 PK，重新生成恢复，原旧链仍可独立重放', async ({ page, openHash, browser }) => {
    test.setTimeout(90_000);
    await openHash(DOUBLE_STABLE_HASH, { ready: '.cbo-result', viewport: { width: 390, height: 844 } });
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeEnabled();
    const militaryBox = await page.locator('.cbo-prod-row.is-military').first().boundingBox();
    const tcBox = await page.locator('.cbo-prod-row.is-tc').boundingBox();
    expect(militaryBox && tcBox && militaryBox.y < tcBox.y).toBe(true);
    const mobileRowTracks = await page.locator('.cbo-prod-row.is-military').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(mobileRowTracks).toBe(3);

    await page.getByRole('button', { name: /第 1 行马厩骑士生产数量减少/ }).click();
    await expect(page.getByTestId('cbo-stale-badge')).toContainText('方案已过期');
    await expect(page.getByTestId('cbo-time-card')).toContainText('等待重算');
    await expect(page.locator('.cbo-actions .cbo-copy')).toBeDisabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();
    await expect(page.getByTestId('cbo-mobile-stale-bar')).toContainText('旧结果已过期');
    expect(hashParams(page.url()).get('prod')).toBe('83:109:1,38:101:2');

    await page.getByTestId('cbo-mobile-regenerate').click();
    await expect(page.getByRole('heading', { name: /法兰克 · 城堡自定义开局/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('cbo-stale-badge')).toHaveCount(0);
    await expect(page.getByTestId('cbo-time-card')).toContainText('约 18:22');
    await expect(page.locator('.cbo-actions .cbo-copy')).toBeEnabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeEnabled();
    expect(hashParams(page.url()).get('prod')).toBe('83:109:1,38:101:1');
    expect(hashParams(page.url()).get('bld')).toBe('101:2,103:1');

    await page.getByTestId('cbo-steady-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await modal.locator('#sde-time-input').fill('19:52.5');
    await expect(modal.getByTestId('sde-row-a-38')).toContainText('骑士');
    await expect(modal.getByTestId('sde-row-a-38')).toContainText('4 人');
    await modal.getByTestId('sde-go-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.locator('#duel-res, [data-testid="mixed-result"]').first()).toBeVisible({ timeout: 20_000 });

    await page.goBack();
    await expect(page.locator('.cbo')).toHaveAttribute('data-sandbox-replay-state', 'ready', { timeout: 20_000 });
    await expect(page.locator('.cbo-result')).toBeVisible();
    await expect(page.getByTestId('cbo-time-card')).toContainText('约 18:22');

    const replayContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const replay = await replayContext.newPage();
    await replay.goto(`./#${DOUBLE_STABLE_HASH}`);
    await expect(replay.getByTestId('cbo-time-card')).toContainText('约 21:06', { timeout: 20_000 });
    await expect(replay.locator('.cbo-result')).toBeVisible();
    await expect(replay.getByTestId('cbo-start-target')).toContainText(`3 人 ${ARROW} 41 人`);
    await replayContext.close();
  });

  test('骑士在前民兵在后时首批按实际单位标名，20:13 送入 PK 仅 1 民兵', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&civ=Franks&bld=12:1,101:1&prod=83:109:1,38:101:1,74:12:1', {
      ready: '[data-testid="cbo-steady-duel-btn"]',
      viewport: { width: 1280, height: 900 },
    });

    await expect(page.locator('.cbo-summary-grid')).toContainText('首批民兵 约 20:12');
    await page.getByTestId('cbo-steady-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await modal.locator('#sde-time-input').fill('20:13');
    await expect(modal.getByTestId('sde-row-a-74')).toContainText('民兵');
    await expect(modal.getByTestId('sde-row-a-74')).toContainText('1 人');
    await expect(modal.getByTestId('sde-rows-a')).not.toContainText('骑士');
    await expect(modal.getByTestId('sde-go-duel')).toBeEnabled();
  });

  test('经济渔船按首批渔船标名，不称首兵或军事产出', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=45:1&prod=83:109:1,13:45:1', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });

    await expect(page.locator('.cbo-summary-grid')).toContainText('首批渔船 约');
    await expect(page.locator('.cbo-summary-grid')).not.toContainText('首渔船');
    await expect(page.getByTestId('cbo-start-target')).toContainText('经济产出 · 村民 2.4 人/分、渔船 1.5 个/分');
    await expect(page.getByTestId('cbo-start-target')).toContainText('无军队生产');
  });

  test('唯一骑士目标降封建后移除并恢复产民，手选马厩保留且自动校正不抢焦点', async ({ page, openHash }) => {
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=101:2&prod=83:109:0,38:101:2', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });

    await expect(page.locator('.cbo-prod-row.is-tc [role="switch"]')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('.cbo-prod-row.is-tc')).toContainText('达标后停产');

    const feudalRadio = page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: /封建时代/ });
    await feudalRadio.click();
    await expect(page.locator('.cbo-status-line')).toContainText('骑士不可由当前文明或目标时代在马厩训练，已从持续产兵中移除。');
    await expect(page.locator('.cbo-status-line')).toContainText('已恢复 1 座城镇中心产民，至少保留一条生产线。');
    await expect(page.locator('.cbo-prod-row.is-military')).toHaveCount(0);
    await expect(page.locator('.cbo-prod-row.is-tc')).toContainText('城镇中心 · 村民');
    await expect(page.locator('.cbo-prod-row.is-tc')).toContainText('1');
    await expect(page.locator('.cbo-building-row', { hasText: '马厩' })).toContainText('2');
    await expect(page.locator('.cbo-goal-section')).toContainText('其他目标 0/3 · 产民另计');
    await expect(feudalRadio).toBeFocused();
    await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();
  });
});
