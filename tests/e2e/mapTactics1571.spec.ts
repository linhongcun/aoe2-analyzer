// Issue 1571：竞技场双层战术库 E2E 验收（冷加载零污染、隐式切图不回顶、13 态、Portal 越界关闭、三宽双主题、Axe 与 .num.nw）
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function readJumpLanding(page: Page) {
  return page.evaluate(() => {
    const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const target = document.getElementById('map-tactics')?.getBoundingClientRect().top ?? -9999;
    return { scrollY: window.scrollY, topbarBottom: topbar, rectTop: target };
  });
}

async function expectJumpLanded(page: Page, maxTop = 120) {
  await expect
    .poll(async () => {
      const m = await readJumpLanding(page);
      return m.scrollY > 200 && m.rectTop >= m.topbarBottom + 8 && m.rectTop <= maxTop;
    })
    .toBe(true);
}

async function expectDetailAligned(page: Page) {
  const land = await page.evaluate(() => ({
    topbar: document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0,
    detailTop: document.querySelector('.map-detail-pane')!.getBoundingClientRect().top,
  }));
  expect(land.detailTop).toBeGreaterThanOrEqual(land.topbar);
  expect(land.detailTop).toBeLessThanOrEqual(96);
  await expect(page.locator('.map-detail-title')).toBeInViewport();
}

async function assertLayoutHealth(page: Page, selector: string, checkAxe = false) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const metrics = await page.locator(selector).evaluate((root) => {
    const wrappedNums: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.num.nw')) {
      const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length > 1) {
        const tops = rects.map((r) => r.top);
        if (Math.max(...tops) - Math.min(...tops) > 6) wrappedNums.push(el.textContent?.trim() ?? '');
      }
    }
    const undersized: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('button, a')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height < 43.5) undersized.push(`${el.tagName}:${el.textContent?.trim().slice(0, 20)}=${rect.height.toFixed(1)}`);
    }
    let minFont = 999;
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el.getClientRects().length === 0) continue;
      const fs = Number.parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(fs) && fs > 0 && fs < minFont) minFont = fs;
    }
    return { wrappedNums, undersized, minFont };
  });

  expect(metrics.wrappedNums, 'num.nw wrapped').toEqual([]);
  expect(metrics.undersized, 'undersized controls').toEqual([]);
  expect(metrics.minFont).toBeGreaterThanOrEqual(11.9);

  if (checkAxe) {
    const violations = (await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
    expect(violations).toEqual([]);
  }
}

test('Issue 1571/1681 无主题地图冷加载零战术库请求且保持原样', async ({ page }) => {
  const errors = watchErrors(page);
  const tacticsRequests: string[] = [];
  page.on('request', (req) => {
    if (/map-tactics|MapTacticsSection|\/mapTactics-|MechanicsSlot/i.test(req.url())) tacticsRequests.push(req.url());
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  for (const mapId of ['wolf-hill', 'islands', 'hideout']) {
    await page.goto(`./#/maps?map=${mapId}`);
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', mapId);
    await expect(page.getByTestId('map-tactics')).toHaveCount(0);
    await expect(page.locator('.map-detail-jump')).toHaveCount(0);
  }

  expect(tacticsRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('Issue 1571 隐式 arena 挂载零写参且首次筛选不弹回顶部', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps');
  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  expect(page.url()).not.toMatch(/[?&]map=/);

  await page.evaluate(() => window.scrollTo(0, 620));
  const beforeScroll = await page.evaluate(() => window.scrollY);
  expect(beforeScroll).toBeGreaterThanOrEqual(500);

  await page.getByRole('group', { name: '战术层级' }).getByRole('button', { name: '奇招技巧', exact: true }).click();
  await expect(page).toHaveURL(/map=arena/);
  await expect(page).toHaveURL(/tier=trick/);
  const afterScroll = await page.evaluate(() => window.scrollY);
  expect(afterScroll).toBeGreaterThanOrEqual(beforeScroll - 80);
  expect(errors).toEqual([]);
});

test('Issue 1571 竞技场完整核心交互：展开、双层跳链、文明反查、Portal 越界关闭、勘误、空态与非法参数', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps?map=arena');

  const tactics = page.getByTestId('map-tactics');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  await expect(page.locator('#map-details').getByRole('heading', { level: 4, name: '入门示例文明', exact: true })).toBeVisible();
  await expect(page.locator('.map-tactics-intro-guide')).toHaveText('以上文明适合练习本图开局。');
  await expect(page.locator('.map-guide article')).toHaveCount(1);
  await expect(page.locator('#map-details summary')).toHaveCount(1);

  const orderOk = await page.locator('#map-details').evaluate((root) => {
    const t = root.querySelector('[data-testid="map-tactics"]');
    const p = root.querySelector('[data-testid="map-positions"]');
    return Boolean(t && p && (t.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  });
  expect(orderOk).toBe(true);

  await expect(page.getByTestId('map-tactics-count')).toContainText('7 条战术（6 主流 · 1 奇招） · 3 项文明专属机制');
  await expect(page.getByTestId('map-tactics-role-hint')).toBeVisible();
  await expect(page.getByRole('group', { name: '攻防视角' }).getByRole('button', { name: '我方可用' })).toBeDisabled();

  // 展开石墙围圣物并核对口径
  const trickCard = tactics.locator('[data-tactic-id="arena-relic-wall"]');
  await trickCard.getByRole('button', { name: /展开详情/ }).click();
  await expect(trickCard.getByTestId('map-tactic-callout')).toHaveClass(/\bis-info\b/);
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('石墙时代血量与站内攻城工具口径');
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('1080 HP');
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('1800 HP');
  await expect(trickCard.getByTestId('map-tactic-callout')).toContainText('攻城拆建筑');
  await expect(trickCard.getByRole('link', { name: '用此示例计算 · 1 台攻城锤拆城堡石墙' })).toHaveAttribute('href', '#/siege?unit=1258&n=1&bldg=117');
  await expect(trickCard.getByTestId('map-tactic-unavail')).toContainText('哥特、库曼');
  await expect(trickCard).toContainText('24.1–34.5 木');
  await expect(trickCard).toContainText('4.25 石/格');
  await expect(trickCard).toContainText('85 石');
  await expect(trickCard).toContainText('16s');
  await expect(trickCard.locator('a[href="https://www.youtube.com/watch?v=unHGD4FAXjU"]')).toContainText('2026-11-15');

  // 双向跳链（含冲突筛选自动放宽）
  await page.getByRole('group', { name: '战术层级' }).getByRole('button', { name: '奇招技巧', exact: true }).click();
  await expect(page.getByTestId('map-tactics-group-framework')).toHaveCount(0);
  await trickCard.getByRole('button', { name: /直城轻骑\/鹰勇 \+ 僧侣控圣物/ }).click();
  await expect(page.getByTestId('map-tactics-jump-notice')).toContainText('战术层级');
  const fwRelic = tactics.locator('[data-tactic-id="arena-fc-relic-control"]');
  await expect(fwRelic.getByRole('button', { name: /收起/ })).toBeFocused();
  await expect(fwRelic).toContainText('无马厩与轻型骑兵');

  // 反向从框架跳回奇招
  await fwRelic.getByRole('button', { name: /被此奇招针对/ }).click();
  await expect(trickCard.getByRole('button', { name: /收起/ })).toBeFocused();

  // 展开速帝王框架核对马来勘误
  const fwImp = tactics.locator('[data-tactic-id="arena-fast-imperial"]');
  await fwImp.getByRole('button', { name: /展开详情/ }).click();
  await expect(fwImp).toContainText('无火枪手');

  // 文明弹层在桌面整页滚动触发器离屏时自动关闭
  await page.getByTestId('map-tactics-civ-trigger').click();
  const civDialog = page.getByRole('dialog', { name: '按文明反查' });
  await expect(civDialog).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(civDialog).toBeHidden();

  // 选立陶宛 + 针对或提防，刷新保留，切图清参
  await page.getByTestId('map-tactics-civ-trigger').scrollIntoViewIfNeeded();
  await page.getByTestId('map-tactics-civ-trigger').click();
  const civDialog2 = page.getByRole('dialog', { name: '按文明反查' });
  await civDialog2.getByRole('combobox').fill('Lithuanians');
  await civDialog2.locator('[data-civ="Lithuanians"]').click();
  await page.getByRole('group', { name: '攻防视角' }).getByRole('button', { name: '针对或提防', exact: true }).click();
  await expect(page).toHaveURL(/map=arena&civ=Lithuanians&role=counter/);
  await expect(tactics.getByTestId('map-tactic-civ-hit')).toContainText('针对或提防 · 立陶宛');

  await page.reload();
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('立陶宛 · 针对或提防 · 命中 1 条');

  // 哥特不可用空态 + 双恢复按钮
  await page.goto('./#/maps?map=arena&civ=Goths&role=self&tier=trick');
  await expect(page.getByTestId('map-tactics-empty')).toContainText('不可用文明');
  await page
    .getByTestId('map-tactics-empty')
    .getByRole('button', { name: /重置筛选查看全部/ })
    .click();
  await expect(page.getByTestId('map-tactics-count')).toContainText('7 条战术（6 主流 · 1 奇招） · 3 项文明专属机制');

  // 非法参数回退横幅并保留 map=arena
  await page.goto('./#/maps?map=arena&civ=NoSuchCiv&role=bad');
  await expect(page.getByTestId('map-tactics-invalid-banner')).toContainText('链接中的部分战术筛选参数无效');
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);

  // 切换地图至 arabia 清空筛选参数
  await page.goto('./#/maps?map=arena&civ=Lithuanians&role=counter');
  await expect(page.getByTestId('map-tactics-active-bar')).toBeVisible();
  await page.getByRole('button', { name: '阿拉伯半岛 Arabia', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=arabia$/);
  expect(errors).toEqual([]);
});

test('Issue 1571 受控请求闸门：骨架态与 HTTP 500 失败降级重试恢复', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  let mode: 'hold' | 'fail' | 'pass' = 'hold';
  let releaseHeld: (() => void) | null = null;
  const heldReady = new Promise<void>((resolve) => {
    releaseHeld = resolve;
  });

  await page.route('**/assets/map-tactics-*.json', async (route) => {
    if (mode === 'hold') {
      await heldReady;
      await route.continue();
      return;
    }
    if (mode === 'fail') {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'error' });
      return;
    }
    await route.continue();
  });

  await page.goto('./#/maps?map=arena');
  await expect(page.getByTestId('map-tactics-loading')).toBeVisible();
  await expect(page.locator('#map-details').getByRole('heading', { level: 4, name: '入门示例文明' })).toBeVisible();
  await expect(page.getByTestId('map-positions')).toContainText('路位推荐暂缺');

  // Issue 1633：骨架加载态下点击直达按钮，URL 不被篡改、聚焦 #map-tactics 且真实滚至顶栏下方 80px 附近
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const jumpBtn = page.getByRole('button', { name: '直达战术与机制（7 条 · 3 项）', exact: true });
  await jumpBtn.click();
  expect(page.url()).toMatch(/#\/maps\?map=arena$/);
  await expect(page.locator('#map-tactics')).toBeFocused();
  await expectJumpLanded(page, 120);

  mode = 'pass';
  releaseHeld!();
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();

  // 重新打开并模拟失败 -> 失败态直达跳转（兼容页底 clamp）-> 重试恢复
  mode = 'fail';
  await page.reload();
  await expect(page.getByTestId('map-tactics-error')).toBeVisible();
  await expect(page.getByTestId('map-tactics-error')).toContainText('竞技场战术与专属机制加载失败');
  await page.evaluate(() => window.scrollTo(0, 0));
  await jumpBtn.click();
  expect(page.url()).toMatch(/#\/maps\?map=arena$/);
  const retryBtn = page.getByRole('button', { name: '重新加载', exact: true });
  await expect(retryBtn).toBeFocused();
  await expect(page.locator('#map-tactics')).not.toBeFocused();
  await expectJumpLanded(page, 260);
  await expect(retryBtn).toBeInViewport();
  mode = 'pass';
  await retryBtn.click();
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  expect(errors.filter((e) => !/500|Failed to load resource/i.test(e))).toEqual([]);
});

test('Issue 1571 三宽双主题（1280 / 768 / 390 / 360）、移动底部抽屉、零溢出与 Axe 0 违规', async ({ page }) => {
  const errors = watchErrors(page);
  const cases = [
    { width: 1280, height: 800, theme: 'light', url: './#/maps?map=arena', axe: true },
    { width: 1280, height: 800, theme: 'dark', url: './#/maps?map=arena&age=feudal', axe: true },
    { width: 768, height: 1024, theme: 'light', url: './#/maps?map=arena', axe: false },
    { width: 768, height: 1024, theme: 'dark', url: './#/maps?map=arena&civ=Lithuanians&role=counter', axe: false },
    { width: 390, height: 844, theme: 'light', url: './#/maps?map=arena', axe: true },
    { width: 360, height: 800, theme: 'light', url: './#/maps?map=arena&tier=trick', axe: true },
    { width: 360, height: 800, theme: 'dark', url: './#/maps?map=arena&civ=Lithuanians&role=counter', axe: true },
  ] as const;

  for (const item of cases) {
    await page.setViewportSize({ width: item.width, height: item.height });
    await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), item.theme);
    await page.goto(item.url);
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, item.theme);
    await expect(page.getByTestId('map-tactics-filters')).toBeVisible();

    // 展开石墙围圣物以压测全部 6 块内容、.num.nw 与对比度
    const trick = page.locator('[data-tactic-id="arena-relic-wall"]');
    if ((await trick.count()) > 0) {
      const btn = trick.getByRole('button', { name: /展开详情|收起/ });
      if ((await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
    }

    await assertLayoutHealth(page, '[data-testid="map-tactics"]', item.axe);

    if (item.width === 390 && item.theme === 'light') {
      await page.getByTestId('map-tactics-civ-trigger').click();
      const dialog = page.getByRole('dialog', { name: '按文明反查' });
      await expect(dialog).toHaveAttribute('data-placement', 'sheet');
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    }
  }
  expect(errors).toEqual([]);
});

test('Issue 1681 第二批三图战术库：标题/时代分类/奇招关联/callout/纯战术黑森林', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 860 });

  await page.goto('./#/maps?map=arabia');
  await expect(page.getByTestId('map-tactics')).toHaveAttribute('aria-label', '阿拉伯半岛战术与专属机制');
  await expect(page.getByTestId('map-tactics-count')).toContainText('6 条战术（4 主流 · 2 奇招） · 4 项文明专属机制');
  for (const title of ['封建斥候抢攻', '封建双靶步弓压制', '黑暗民兵 / 封建武士转靶场前压', '城堡骑士 / 骑射控图推进', '封建前置箭塔封主金 / 主木', '全围小墙跳城反制']) {
    await expect(page.getByTestId('map-tactics')).toContainText(title);
  }
  await expect(page.getByRole('group', { name: '时代窗口' }).getByRole('button', { name: '黑暗', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: '时代窗口' }).getByRole('button', { name: '帝王', exact: true })).toBeVisible();
  await page.getByRole('group', { name: '时代窗口' }).getByRole('button', { name: '黑暗', exact: true }).click();
  await expect(page).toHaveURL(/age=dark/);
  await expect(page.locator('[data-tactic-id="arabia-maa-archers"]')).toBeVisible();
  await expect(page.locator('[data-tactic-id="arabia-small-wall-fc"]')).toBeVisible();
  await expect(page.locator('[data-tactic-id="arabia-feudal-archers"]')).toHaveCount(0);

  await page.goto('./#/maps?map=nomad');
  await expect(page.getByTestId('map-tactics-count')).toContainText('5 条战术（3 主流 · 2 奇招） · 6 项文明专属机制');
  const water = page.locator('[data-tactic-id="nomad-feudal-water-control"]');
  await expect(water).toContainText('海权控水');
  await water.getByRole('button', { name: /展开详情/ }).click();
  await expect(water).toContainText('单体 PK 只能比较船只交换，不能证明整局海权');
  const contest = page.locator('[data-tactic-id="nomad-tc-contest"]');
  await contest.getByRole('button', { name: /展开详情/ }).click();
  const warn = contest.getByTestId('map-tactic-callout');
  await expect(warn).toHaveClass(/\bis-warn\b/);
  await expect(warn).toContainText('先核对开局停战与赛事规则');
  await expect(warn).toContainText('前 3 分钟（游戏时间）或地图停战期内禁止攻击敌方单位');
  await expect(warn.locator('svg').first()).toBeVisible();
  const dock = page.locator('[data-tactic-id="nomad-dock-fish-boom"]');
  await dock.getByRole('button', { name: /展开详情/ }).click();
  await expect(dock).toContainText('仅作单码头渔船节奏参考');
  await expect(dock.getByRole('link', { name: '用此示例计算 · 单码头渔船节奏参考', exact: true })).toHaveAttribute('href', '#/builds?bo=hybrid-fish-18');
  await expect(dock.getByRole('link', { name: '打开工具 · 生产节奏', exact: true })).toHaveAttribute('href', '#/production');

  await page.goto('./#/maps?map=black-forest');
  await expect(page.getByTestId('map-tactics')).toHaveAttribute('aria-label', '黑森林战术库');
  await expect(page.getByTestId('map-tactics-count')).toContainText('共 5 条：3 条主流框架 · 2 条奇招技巧');
  await expect(page.getByTestId('map-civ-mechanics-zone')).toHaveCount(0);
  await expect(page.locator('.map-detail-jump')).toHaveText('直达战术库（5 条）');
  await expect(page.locator('[data-tactic-id="bf-early-choke-wall"]')).toContainText('隘口控图');
  const cut = page.locator('[data-tactic-id="bf-imp-tree-cut"]');
  await cut.getByRole('button', { name: /展开详情/ }).click();
  const info = cut.getByTestId('map-tactic-callout');
  await expect(info).toHaveClass(/\bis-info\b/);
  await expect(info).toContainText('哪些单位能切树');
  await expect(info).toContainText('攻城战象没有这项任务');
  await expect(info).toContainText('高丽无中型或重型投石车');
  await expect(info).toContainText('本站未实测统一耗时');
  await page.getByRole('group', { name: '时代窗口' }).getByRole('button', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/age=imperial/);
  await expect(page.locator('[data-tactic-id="bf-imp-siege-gunpowder-push"]')).toBeVisible();
  await expect(cut).toBeVisible();
  await expect(page.locator('[data-tactic-id="bf-early-choke-wall"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Issue 1633 桌面自然流、左侧粘性目录、短图收底与条件式切图回顶', async ({ page }) => {
  const errors = watchErrors(page);
  const viewports = [
    { width: 1440, height: 900, checkShortHeight: true },
    { width: 1280, height: 800, checkShortHeight: true },
    { width: 900, height: 720, checkShortHeight: false },
  ] as const;

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('./#/maps?map=arena');
    await expect(page.getByTestId('map-tactics-filters')).toBeVisible();

    const styles = await page.evaluate(() => {
      const listEl = document.querySelector<HTMLElement>('.map-list-pane')!;
      const list = getComputedStyle(listEl);
      return {
        wsAlign: getComputedStyle(document.querySelector('.map-workspace')!).alignItems,
        detailOverflowY: getComputedStyle(document.querySelector('.map-detail-pane')!).overflowY,
        listPos: list.position,
        listTop: list.top,
        listOverscrollY: list.overscrollBehaviorY,
        listScrollable: listEl.scrollHeight > listEl.clientHeight,
      };
    });
    expect(styles).toMatchObject({ wsAlign: 'start', listPos: 'sticky', listTop: '80px', listOverscrollY: 'contain', listScrollable: true });
    expect(['auto', 'scroll']).not.toContain(styles.detailOverflowY);

    await page.evaluate(() => window.scrollTo(0, 600));
    const stickyTop = await page.locator('.map-list-pane').evaluate((el) => el.getBoundingClientRect().top);
    expect(stickyTop).toBeGreaterThanOrEqual(78);
    expect(stickyTop).toBeLessThanOrEqual(82);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bottomGap = await page.evaluate(
      () => document.querySelector('.map-sd3')!.getBoundingClientRect().top - document.querySelector('.map-list-pane')!.getBoundingClientRect().bottom,
    );
    expect(bottomGap).toBeGreaterThanOrEqual(-1);

    // 微滚态切至索引 2 无指南短图「黑森林」不跳顶（按钮已在主视口内，避免触发自动滚窗）
    await page.evaluate(() => window.scrollTo(0, 40));
    expect(await page.locator('.map-detail-pane').evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(80);
    const bfBtn = page.getByRole('button', { name: '黑森林 Black Forest', exact: true });
    const bfBox = (await bfBtn.boundingBox())!;
    expect(bfBox.y).toBeGreaterThanOrEqual(80);
    expect(bfBox.y + bfBox.height).toBeLessThanOrEqual(vp.height);
    await bfBtn.click();
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'black-forest');
    const afterMicro = await page.evaluate(() => window.scrollY);
    expect(afterMicro).toBeGreaterThanOrEqual(35);
    expect(afterMicro).toBeLessThanOrEqual(45);
    await expect(page.locator('.map-detail-jump')).toHaveText('直达战术库（5 条）');

    if (!vp.checkShortHeight) {
      const narrow = await page.evaluate(() => ({
        wsAlign: getComputedStyle(document.querySelector('.map-workspace')!).alignItems,
        detailOverflowY: getComputedStyle(document.querySelector('.map-detail-pane')!).overflowY,
      }));
      expect(narrow).toEqual({ wsAlign: 'start', detailOverflowY: 'visible' });
    }

    // 切回竞技场后深滚切图 -> 详情顶对齐 80px 且标题在视口内
    await page.getByRole('button', { name: '竞技场 Arena', exact: true }).click();
    await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 1000));
    await page.getByRole('button', { name: '阿拉伯半岛 Arabia', exact: true }).click();
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
    await expectDetailAligned(page);
  }

  // 1280 专项补充：wolf-hill 短图自然收底、筛选不改静态总条数 7 条、深滚键盘 Enter 切图回顶
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps?map=wolf-hill');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'wolf-hill');
  await expect(page.locator('.map-detail-jump')).toHaveCount(0);
  const wolfH = await page.evaluate(() => ({
    detail: document.querySelector('.map-detail-pane')!.getBoundingClientRect().height,
    list: document.querySelector('.map-list-pane')!.getBoundingClientRect().height,
  }));
  expect(wolfH.detail).toBeLessThan(wolfH.list);

  await page.goto('./#/maps?map=arena');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  await page.getByRole('group', { name: '战术层级' }).getByRole('button', { name: '奇招技巧', exact: true }).click();
  await expect(page.locator('.map-detail-jump')).toHaveText('直达战术与机制（7 条 · 3 项）');
  await page.goto('./#/maps?map=arena');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1000));
  await page.getByRole('button', { name: '黑森林 Black Forest', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'black-forest');
  await expectDetailAligned(page);
  expect(errors).toEqual([]);
});

test('Issue 1633 双端首屏直达按钮、无障碍落点、reduced-motion、0 溢出与按钮区 Axe 0 违规', async ({ page }) => {
  const errors = watchErrors(page);
  for (const [width, height] of [
    [1280, 800],
    [900, 720],
    [390, 844],
    [360, 760],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('./#/maps?map=arena');
      await page.evaluate((t) => {
        localStorage.setItem('aoe2-theme', t);
        document.documentElement.dataset.theme = t;
        window.scrollTo(0, 0);
      }, theme);
      await expect(page.getByTestId('map-tactics-filters')).toBeVisible();

      const check = await page.evaluate(() => {
        const btn = document.querySelector<HTMLButtonElement>('.map-detail-jump');
        const nums = [...(btn?.querySelectorAll<HTMLElement>('.num.nw') ?? [])];
        const wrapped = nums.some((num) => {
          const tops = [...num.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => r.top);
          return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 6;
        });
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          inHead: Boolean(btn?.closest('.map-detail-head')),
          inH3: Boolean(btn?.closest('h3')),
          height: btn?.getBoundingClientRect().height ?? 0,
          text: btn?.textContent?.trim() ?? '',
          numCount: nums.length,
          wrapped,
        };
      });
      expect(check.overflow).toBeLessThanOrEqual(0);
      expect(check).toMatchObject({ inHead: true, inH3: false, text: '直达战术与机制（7 条 · 3 项）', numCount: 2, wrapped: false });
      expect(check.height).toBeGreaterThanOrEqual(43.5);

      const axe = await new AxeBuilder({ page }).include('.map-detail-jump').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations).toEqual([]);

      await page.locator('.map-detail-jump').click();
      expect(page.url()).toMatch(/#\/maps\?map=arena$/);
      await expect(page.locator('#map-tactics')).toBeFocused();
      await expectJumpLanded(page, 120);
    }
  }

  // 1280 显式验证 prefers-reduced-motion: reduce 键盘 Enter 瞬时到位与 :focus-visible
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.map-detail-jump').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#map-tactics')).toBeFocused();
    const rm = await readJumpLanding(page);
    expect(rm.scrollY).toBeGreaterThan(200);
    expect(rm.rectTop).toBeGreaterThanOrEqual(rm.topbarBottom + 8);
    expect(rm.rectTop).toBeLessThanOrEqual(120);
    expect(await page.locator('#map-tactics').evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  } finally {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
  expect(errors).toEqual([]);
});
