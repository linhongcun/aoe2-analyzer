import { activateSandboxAnimation, activateSandboxSteps, expect, expectAxeClean, expectNoHorizontalOverflow, test, type Page } from './fixtures';

const STANDARD = '/sandbox?v=1&civ=Franks';
const MILITARY_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const TRAINED_SCOUT = '/sandbox?v=1&civ=Franks&age=3&bld=101:1&prod=83:109:1,448:101:5';
const MINE_35 = '/sandbox?v=1&civ=Franks&map=arabia&age=4&bld=101:3&prod=83:109:1,38:101:3&hz=35';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function seekClock(page: Page, clock: string) {
  const input = page.getByTestId('sbx-clock-input');
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
}

async function documentHeight(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollHeight);
}

test.describe('Issue #2341 · 等权读法、基地生长与开局清单', () => {
  test('页头纵深、纯经济第三 KPI、三页签键盘循环与同刻锁定', async ({ page, openHash }) => {
    test.setTimeout(60_000);
    await openHash(STANDARD, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, waitFonts: true });
    expect(await documentHeight(page), '1280×900 法兰克标准城堡动画页纵深').toBeLessThanOrEqual(1900);
    await expect(page.getByTestId('sbx-ms-click_age')).toContainText('点击城堡');
    await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('到达城堡');
    await expect(page.getByTestId('sbx-ms-end_vils'), '纯经济第三格必须是方案末村民').toBeVisible();
    await expect(page.getByTestId('sbx-ms-first_unit')).toHaveCount(0);
    await expect(page.getByTestId('sbx-ms-end')).toContainText('末期分配');
    await expect(page.getByTestId('sbx-top-bottleneck-btn')).toHaveCount(1);
    await expect(page.locator('.sbx-res-card .sbx-card-sub')).toHaveText('近 1 分钟 · 点资源核账');

    const tabBox = await page.getByTestId('sbx-reading-tabs').boundingBox();
    expect(tabBox!.width, '桌面三页签总宽').toBeLessThanOrEqual(436);
    expect(tabBox!.height, '三页签单行高度').toBeLessThanOrEqual(44.5);
    await seekClock(page, '12:34.5');
    await page.getByTestId('sbx-tab-animation').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-tab-steps')).toBeFocused();
    await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', '12:34.5');
    await expect(page.getByTestId('timeline-chart'), '步骤页不挂载曲线').toHaveCount(0);

    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('sbx-tab-chart')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-tab-chart')).toBeFocused();
    await expect(page.getByTestId('timeline-chart')).toBeVisible();
    await expect(page.locator('#sbx-panel-chart')).toHaveAttribute('data-current-clock', '12:34.5');
    await expect(page.locator('#sbx-panel-animation .sbx-animation-card'), '未选动画页不保留活动内容').toHaveCount(0);

    await page.keyboard.press('End');
    await expect(page.getByTestId('sbx-tab-chart')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-time-player')).toBeVisible();
    await expect(page.getByTestId('timeline-chart'), '动画页不常驻曲线').toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('sbx-tab-chart'), '左方向键从首尾循环').toHaveAttribute('aria-selected', 'true');

    await activateSandboxAnimation(page);
    await page.getByTestId('sbx-btn-play').click();
    await expect(page.getByTestId('sbx-play-status')).toContainText('播放中');
    await activateSandboxSteps(page);
    await activateSandboxAnimation(page);
    await expect(page.getByTestId('sbx-play-status'), '切出动画自动暂停').toContainText('已暂停');

    await openHash(STANDARD, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 }, waitFonts: true });
    expect(await documentHeight(page), '390×844 法兰克标准城堡动画页纵深').toBeLessThanOrEqual(2600);
    const mobileTabs = await page.getByTestId('sbx-reading-tabs').boundingBox();
    expect(mobileTabs!.height, '手机三页签仍单行').toBeLessThanOrEqual(44.5);
    const allocIcon = await page.locator('.sbx-kpi-res-item .si').first().boundingBox();
    expect(allocIcon?.width, '≤420px 末期分配资源图标').toBe(14);
    await expectNoHorizontalOverflow(page, '390 三页签页无横向溢出');
  });

  test('军事方案图标卡、三态建筑、初始侦察与同兵种后训分列', async ({ page, openHash }) => {
    test.setTimeout(60_000);
    await openHash(MILITARY_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('sbx-ms-first_unit'), '有军事产线第三格必须是首批出兵').toBeVisible();
    await expect(page.getByTestId('sbx-ms-end_vils')).toHaveCount(0);
    await seekClock(page, '10:21');
    const farmCard = page.locator('[data-building-id="50"]');
    await expect(farmCard).toContainText('已建成');
    await expect(farmCard).toContainText('施工 1');
    await expect(farmCard).toContainText('待建 1');
    await seekClock(page, '25:00');

    await expect(page.getByTestId('sbx-building-icon-grid')).toBeVisible();
    await expect(page.locator('[data-testid="sbx-base-buildings"] .sbx-entity-summary')).toHaveText('施工 1 · 已建成 39');
    await expect(page.locator('[data-testid="sbx-base-buildings"] .sbx-entity-summary'), '建筑汇总省略零值状态').not.toContainText('待建 0');
    expect(await page.locator('[data-testid="sbx-building-icon-grid"] img').count(), '建筑使用游戏图标').toBeGreaterThan(0);
    await expect(page.locator('[data-building-id="70"]')).toContainText('已建成');
    await expect(page.locator('[data-testid="sbx-base-army"] .sbx-entity-summary')).toContainText('已成军 17');
    await expect(page.locator('[data-testid="sbx-base-army"] .sbx-entity-summary')).toContainText('可战 11');
    await expect(page.locator('[data-unit-id="38"]')).toContainText('成军 11');
    await expect(page.locator('[data-unit-id="125"]')).toContainText('成军 6');
    await expect(page.getByTestId('sbx-initial-scout-448')).toHaveText(/初始 1/);
    await expect(page.locator('[data-testid="sbx-base-army"]')).toContainText('初始不计成军');

    await openHash(TRAINED_SCOUT, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await seekClock(page, '25:00');
    const scoutCard = page.locator('[data-unit-id="448"]');
    await expect(scoutCard).toContainText('初始 1');
    await expect(scoutCard).toContainText(/成军 [1-9]/);
    await expect(page.locator('[data-testid="sbx-base-army"] .sbx-scout-note').first()).toHaveText('初始不计成军，PK 导出可选');

    await openHash(MILITARY_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 360, height: 844 }, waitFonts: true });
    const armyMetrics = await page.getByTestId('sbx-unit-icon-grid').evaluate((grid) => {
      const visibleCard = grid.querySelector('.sbx-entity-card:not(.is-ghost)');
      if (!(visibleCard instanceof HTMLElement)) throw new Error('missing visible unit card');
      return { gridWidth: grid.clientWidth, gridHeight: grid.clientHeight, cardWidth: visibleCard.getBoundingClientRect().width };
    });
    expect(Math.abs(armyMetrics.cardWidth - armyMetrics.gridWidth), '360px 单一可见兵种铺满军队网格整行').toBeLessThanOrEqual(1);
    expect(armyMetrics.gridHeight, '铺满整行仍保留整方案单位占位行高').toBe(118);

    const endMetrics = await page.getByTestId('sbx-ms-end').evaluate((cell) => {
      const sub = cell.querySelector('.sbx-kpi-end-sub');
      const endPart = [...cell.querySelectorAll('.sbx-kpi-end-part')].at(-1);
      if (!(sub instanceof HTMLElement) || !(endPart instanceof HTMLElement)) throw new Error('missing end allocation subline');
      return {
        horizontalOverflow: sub.scrollWidth - sub.clientWidth,
        verticalOverflow: sub.scrollHeight - sub.clientHeight,
        endPartBottom: endPart.getBoundingClientRect().bottom,
        cellBottom: cell.getBoundingClientRect().bottom,
      };
    });
    expect(endMetrics.horizontalOverflow, '360px 末兵与终点副注不横向裁切').toBeLessThanOrEqual(1);
    expect(endMetrics.verticalOverflow, '360px 末兵与终点副注不竖向裁切').toBeLessThanOrEqual(1);
    expect(endMetrics.endPartBottom, '360px 终点时刻完整落在末期分配格内').toBeLessThanOrEqual(endMetrics.cellBottom + 1);
  });

  test('生长反馈只在严格向前出现，倒退静默且减动态保留静态徽标', async ({ page, openHash }) => {
    test.setTimeout(45_000);
    await openHash(STANDARD, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-testid^="sbx-growth-"]'), '初载不弹出生成反馈').toHaveCount(0);
    await seekClock(page, '0:00');
    await seekClock(page, '1:15.1');

    const foodBadge = page.getByTestId('sbx-growth-villager-food');
    await expect(foodBadge).toHaveText('+4');
    await expect(foodBadge).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByTestId('sbx-growth-building-70')).toHaveText('建成 +2');
    expect(await foodBadge.evaluate((el) => getComputedStyle(el).animationName), '正常动效启用位移动画').not.toBe('none');
    expect(await page.locator('.is-grow-hit').count(), '增量边框高亮同时出现').toBeGreaterThan(0);
    const topPill = page.locator('.sbx-step-delta-item.is-growth-pill, .sbx-event-chip.is-growth-pill').first();
    await expect(topPill, '顶部增量胶囊参与轻柔上浮反馈').toBeVisible();
    expect(await topPill.evaluate((el) => getComputedStyle(el).animationName), '顶部胶囊同用 520ms 位移动画').not.toBe('none');
    await page.waitForTimeout(1250);
    await expect(page.locator('[data-testid^="sbx-growth-"]'), '静态反馈到点清理').toHaveCount(0);

    await seekClock(page, '0:00');
    await expect(page.locator('[data-testid^="sbx-growth-"]'), '倒退不重播反馈').toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seekClock(page, '1:15.1');
    await expect(foodBadge).toHaveText('+4');
    expect(await foodBadge.evaluate((el) => getComputedStyle(el).animationName), '减动态无位移动画').toBe('none');
    expect(await page.locator('.is-grow-hit').count(), '减动态保留静态边框高亮').toBeGreaterThan(0);
  });

  test('资源支出、真实缺口跳步与核账切换后的键盘停靠/Esc 回焦', async ({ page, openHash }) => {
    test.setTimeout(60_000);
    await openHash(STANDARD, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await seekClock(page, '0:30');
    await expect(page.getByTestId('sbx-spend-summary')).toContainText('开局至今花在：');
    await expect(page.getByTestId('sbx-spend-summary')).toContainText('村民 食 100');
    await expect(page.getByTestId('sbx-spend-summary'), '支出用途不额外暴露支付事件次数').not.toContainText('村民 ×2');
    await expect(page.getByTestId('sbx-wait-hint')).toHaveCount(0);

    await seekClock(page, '12:36.2');
    await expect(page.getByTestId('sbx-spend-summary')).toContainText('近 1 分钟花在：');
    await expect(page.getByTestId('sbx-wait-hint')).toContainText('此刻等待：木材差 35 · 约再等 13 秒（第 24 步）');
    await expect(page.getByTestId('sbx-wait-hint')).toContainText('第 24 步');
    await page.getByTestId('sbx-wait-hint').click();
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-step="23"] .tl-step')).toBeFocused();

    await activateSandboxAnimation(page);
    await seekClock(page, '12:49.5');
    await expect(page.getByTestId('sbx-wait-hint'), '实付后不再把累计延迟当当前等待').toHaveCount(0);

    await seekClock(page, '16:00');
    await expect(page.getByTestId('sbx-spend-summary')).toContainText('城堡时代 食 800 · 金 200');
    await expect(page.getByTestId('sbx-spend-summary'), '同一笔多资源支出不得跨资源重复计数').not.toContainText('城堡时代 ×2');

    await seekClock(page, '12:36.2');
    await page.getByTestId('sbx-res-tile-stone').click();
    await expect(page.locator('.sbx-res-detail')).toBeVisible();
    await page.getByTestId('sbx-res-tile-food').click();
    await expect(page.locator('.sbx-res-detail')).toBeVisible();
    await expect.poll(() => page.locator('.sbx-res-detail').evaluate((el) => el.tabIndex), '食物明细切换后重测为可滚键盘停靠').toBe(0);
    await page.locator('.sbx-res-detail').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sbx-res-detail')).toHaveCount(0);
    await expect(page.getByTestId('sbx-res-tile-food'), 'Esc 回焦对应资源卡').toBeFocused();
  });

  test('复制为文字成功、两秒回执、手动降级互斥与过期禁用', async ({ page, openHash }) => {
    test.setTimeout(60_000);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await openHash(STANDARD, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await page.getByTestId('sbx-copy-text').click();
    await expect(page.getByTestId('sbx-copy-text')).toContainText('已复制文字');
    await expect(page.locator('.cbo-head-share-feedback')).toContainText('已复制开局清单。');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).not.toContain('\r');
    expect(copied).toContain('法兰克 · 城堡 · 标准开局');
    expect(copied).toContain('点击城堡 15:31.5');
    expect(copied).toContain('分民顺序为食物 / 木材 / 黄金 / 石料。');
    expect(copied).toContain('黑暗时代\n1. [0:00]');
    expect(copied.trimEnd()).toMatch(/AoE2 DE \d+ · 确定性经济模拟，仅供方案分析与比较。$/);
    await page.waitForTimeout(2150);
    await expect(page.getByTestId('sbx-copy-text')).toContainText('复制为文字');
    await expect(page.locator('.cbo-head-share-feedback')).toHaveCount(0);

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      });
    });
    await page.getByTestId('sbx-copy-text').click();
    const manual = page.locator('textarea[aria-label="手动复制开局清单"]');
    await expect(manual).toBeVisible();
    await expect(manual).toBeFocused();
    const selection = await manual.evaluate((el) => {
      const area = el as HTMLTextAreaElement;
      return { start: area.selectionStart, end: area.selectionEnd, length: area.value.length };
    });
    expect(selection.start, '手动清单自动从开头全选').toBe(0);
    expect(selection.end, '手动清单自动全选到末尾').toBe(selection.length);
    expect(selection.length, '手动清单确有完整内容').toBeGreaterThan(100);
    await page.keyboard.press('Escape');
    await expect(manual).toHaveCount(0);
    await expect(page.getByTestId('sbx-copy-text'), 'Esc 关闭后焦点还给复制为文字').toBeFocused();

    await page.getByTestId('sbx-copy-text').click();
    await expect(manual).toBeVisible();
    await page.locator('.cbo-result-head .cbo-copy').click();
    await expect(manual, '复制链接回退与文字手动框互斥').toHaveCount(0);
    await expect(page.locator('textarea[aria-label="手动复制开局链接"]')).toBeVisible();

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();
    await expect(page.getByTestId('sbx-copy-text'), '过期态禁止复制文字').toBeDisabled();
    await expect(page.locator('textarea[aria-label="手动复制开局清单"]')).toHaveCount(0);
  });

  test('矿量核对默认折叠但摘要保留金/石预警并可一键展开', async ({ page, openHash }) => {
    await openHash(MINE_35, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    const card = page.getByTestId('build-mine-depletion-card');
    await expect(card).toBeVisible();
    await expect(card).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('bo-mine-summary-gold')).toHaveText('金 · 已触顶');
    await expect(page.getByTestId('bo-mine-summary-stone')).toHaveText('石 · 未触顶');
    await page.getByTestId('bo-mine-summary').click();
    await expect(card).toHaveAttribute('open', '');
    await expect(card).toContainText('首次触顶');
    await expect(card).toContainText('主矿名义容量参照（开放图无围墙）');
  });

  test('浅色桌面与深色手机结果区 Axe 零违规', async ({ page, openHash }) => {
    test.setTimeout(45_000);
    await openHash(STANDARD, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
    await expectAxeClean(page, { include: '.cbo-result', tags: AXE_TAGS, label: '1280 浅色结果区 Axe' });
    await openHash(MILITARY_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 }, theme: 'dark', waitFonts: true });
    await expect(page.getByTestId('sbx-ms-first_unit'), '等待军事方案新一代结果挂载后再扫描').toBeVisible();
    await page.waitForTimeout(350);
    await expectAxeClean(page, { include: '.cbo-result', tags: AXE_TAGS, label: '390 深色军事结果区 Axe' });
  });
});
