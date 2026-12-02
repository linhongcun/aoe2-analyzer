import { expect, test, type Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function openArenaTactic(page: Page, tacticId: string) {
  await page.goto('./#/maps?map=arena');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  const card = page.locator(`[data-tactic-id="${tacticId}"]`);
  await expect(card).toBeVisible();
  const toggle = card.locator('.mt-toggle-btn');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  return card;
}

async function expectArenaTacticRestored(page: Page, tacticId: string, source: string | RegExp = /#\/maps\?map=arena/) {
  await expect(page).toHaveURL(source);
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  const card = page.locator(`[data-tactic-id="${tacticId}"]`);
  await expect(card).toBeVisible();
  const toggle = card.locator('.mt-toggle-btn');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toBeFocused();
  await expect
    .poll(async () =>
      page.evaluate((id) => {
        const target = document.querySelector(`[data-tactic-id="${id}"]`)?.getBoundingClientRect().top ?? -9999;
        const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
        return target >= topbar - 1 && target < topbar + 180;
      }, tacticId),
    )
    .toBe(true);
}

async function tacticSnapshot(page: Page, tacticId: string) {
  return page.evaluate((id) => {
    const snapshots = JSON.parse(sessionStorage.getItem('aoe2.mapTacticReturn.v1') ?? '[]') as { originTacticId: string; id: string; consumed?: boolean }[];
    return snapshots.find((item) => item.originTacticId === id);
  }, tacticId);
}

const returnTools = [
  { tool: 'duel', name: '单位 PK', english: 'Unit Duel', id: 'arena-fc-relic-control', title: '直城轻骑/鹰勇 + 僧侣控圣物', link: /^打开工具 · 单位 PK$/ },
  { tool: 'siege', name: '攻城拆建筑', english: 'Siege', id: 'arena-feudal-breach', title: '封建破墙与非对称突袭', link: /^用此示例计算 · 1 台攻城锤拆封建石墙$/ },
] as const;

for (const selection of ['search', 'explicit'] as const) {
  for (const action of ['bar', 'POP'] as const) {
    test(`R5 ${selection} 竞技场 → Duel → ${action}：恢复实际地图和原卡且只消费一次`, async ({ page }, info) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const errors = watchErrors(page);
      const { id, link } = returnTools[0];
      const source = selection === 'search' ? '#/maps' : '#/maps?map=arena';
      const details = page.locator('#map-details');
      const directorySearch = page.getByRole('searchbox', { name: '搜索地图' });
      await page.goto(`./${source}`);
      if (selection === 'search') {
        await expect(details).toHaveAttribute('data-map-id', 'arabia');
        await directorySearch.fill('竞技场');
      }
      await expect(details).toHaveAttribute('data-map-id', 'arena');
      const sourceURL = page.url();
      expect(new URL(sourceURL).hash).toBe(source);
      const sourceIdx = await page.evaluate(() => history.state.idx as number);
      const card = page.locator(`[data-tactic-id="${id}"]`);
      const toggle = card.locator('.mt-toggle-btn');
      await toggle.press('Enter');
      const tool = card.getByRole('link', { name: link });
      await expect(tool).toHaveAttribute('href', '#/duel');
      await tool.press('Enter');
      await expect(page).toHaveURL(/#\/duel\?/u);
      expect(await page.evaluate(() => history.state.idx)).toBe(sourceIdx + 1);
      const back = page.getByTestId('map-tactic-return-bar').getByRole('link');
      await expect(back).toHaveAttribute('href', source);
      const before = await tacticSnapshot(page, id);
      expect(before).toMatchObject({ mapId: 'arena', originSearch: new URLSearchParams(source.split('?')[1]).toString() });
      expect(before?.consumed).toBeUndefined();
      if (action === 'bar') await back.press('Enter');
      else await page.goBack();
      await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
      await info.attach('landing', {
        body: JSON.stringify({
          url: page.url(), map: await details.getAttribute('data-map-id'),
          active: await page.evaluate(() => ({ tag: document.activeElement?.tagName, card: document.activeElement?.closest('[data-tactic-id]')?.getAttribute('data-tactic-id') })),
          visit: await tacticSnapshot(page, id),
        }),
        contentType: 'application/json',
      });
      await expectArenaTacticRestored(page, id, sourceURL);
      await expect(toggle).toBeInViewport();
      const state = await page.evaluate(() => history.state);
      expect(state.idx).toBe(action === 'bar' ? sourceIdx + 2 : sourceIdx);
      if (action === 'POP') expect(state.aoe2ReturnEntry).toBe(before?.id);
      expect(await tacticSnapshot(page, id)).toMatchObject({ id: before?.id, consumed: true });
      if (action === 'bar') await page.goBack();
      else await page.goForward();
      await expect(page).toHaveURL(/#\/duel\?/u);
      await expect(back).toHaveCount(0);
      if (action === 'bar') await page.goForward();
      else await page.goBack();
      await expect(details).toHaveAttribute('data-map-id', selection === 'search' ? 'arabia' : 'arena');
      if (selection === 'search') await expect(card).toHaveCount(0);
      else {
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(toggle).not.toBeFocused();
      }
      await directorySearch.fill('黑森林');
      await expect(details).toHaveAttribute('data-map-id', 'black-forest');
      await expect(page).toHaveURL(selection === 'search' ? sourceURL : /#\/maps\?map=black-forest$/u);
      expect(errors).toEqual([]);
    });
  }
}

test('R5 原生 hash 进入目录后按类型隐式选竞技场，圣物收入 POP 不串 opener', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/civ/Chinese#formations');
  await expect(page.locator('#formations-title')).toBeVisible();
  await page.goto('./#/maps?x=1&x=2');
  const source = page.url();
  const details = page.locator('#map-details');
  await expect(details).toHaveAttribute('data-map-id', 'arabia');
  await page.getByLabel('地图类型').selectOption('closed');
  await expect(details).toHaveAttribute('data-map-id', 'arena');
  await expect(page).toHaveURL(source);
  expect(await page.evaluate(() => history.state)).toBeNull();
  const { id } = returnTools[0];
  const card = page.locator(`[data-tactic-id="${id}"]`);
  await card.locator('.mt-toggle-btn').press('Enter');
  await card.locator('a[href="#/relic-income"]').press('Enter');
  await expect(page).toHaveURL(/#\/relic-income/u);
  expect(await page.evaluate(() => history.state.idx)).toBe(1);
  const visit = await tacticSnapshot(page, id);
  expect(visit).toMatchObject({ originIdx: -1, originSearch: 'x=1&x=2' });
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate((url) => { window.open(url, '_blank'); }, source)]);
  try {
    await expect(popup.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
    expect(await tacticSnapshot(popup, id)).toEqual(visit);
    await expect(popup.locator(`[data-tactic-id="${id}"]`)).toHaveCount(0);
  } finally {
    await popup.close();
  }
  await page.goBack();
  await expectArenaTacticRestored(page, id, source);
  expect(await page.evaluate(() => history.state)).toMatchObject({ idx: null, aoe2ReturnEntry: visit?.id });
  expect(await tacticSnapshot(page, id)).toMatchObject({ id: visit?.id, consumed: true });
  await page.getByRole('searchbox', { name: '搜索地图' }).fill('黑森林');
  await expect(details).toHaveAttribute('data-map-id', 'black-forest');
  await expect(page).toHaveURL(source);
});

test('R5 到期的裸地图访次不恢复，也不更改普通地图深链', async ({ page }) => {
  await page.goto('./#/maps');
  const details = page.locator('#map-details');
  await expect(details).toHaveAttribute('data-map-id', 'arabia');
  await page.getByRole('searchbox', { name: '搜索地图' }).fill('竞技场');
  await expect(details).toHaveAttribute('data-map-id', 'arena');
  const { id } = returnTools[0];
  const card = page.locator(`[data-tactic-id="${id}"]`);
  await card.locator('.mt-toggle-btn').press('Enter');
  await card.locator('a[href="#/relic-income"]').press('Enter');
  await expect(page).toHaveURL(/#\/relic-income/u);
  await expect(page.getByTestId('relic-income-page')).toBeVisible();
  const visit = await tacticSnapshot(page, id);
  expect(visit?.id).toBeTruthy();
  await page.clock.setFixedTime(Date.now() + 25 * 60 * 60 * 1000);
  await page.goBack();
  await expect(page).toHaveURL(/#\/maps$/u);
  await expect(details).toHaveAttribute('data-map-id', 'arabia');
  await expect(card).toHaveCount(0);
  expect(await tacticSnapshot(page, id)).toEqual(visit);
  await page.goto('./#/maps?map=missing&x=1');
  await expect(page.getByRole('alert')).toHaveText('链接里的地图不存在');
  await expect(page).toHaveURL(/#\/maps\?map=missing&x=1$/u);
  await page.goto('./#/maps?map=arena&x=1');
  await expect(details).toHaveAttribute('data-map-id', 'arena');
  await expect(card.locator('.mt-toggle-btn')).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL(/#\/maps\?map=arena&x=1$/u);
});

test('R4 同卡第二趟独立：从历史菜单进已消费的旧 Duel 不能冒用新回程', async ({ page }, info) => {
  const errors = watchErrors(page);
  const { id, link } = returnTools[0];
  const search = 'map=arena&civ=Lithuanians';
  await page.goto(`./#/maps?${search}`);
  const card = page.locator(`[data-tactic-id="${id}"]`);
  const toggle = card.locator('.mt-toggle-btn');
  const tool = card.getByRole('link', { name: link });
  const bar = page.getByTestId('map-tactic-return-bar');
  const back = bar.getByRole('link');
  const cdp = await page.context().newCDPSession(page);
  const readEntry = () => page.evaluate(() => ({ key: history.state.key as string, id: history.state.usr.mapTacticReturnId as string }));
  const browserEntryId = async () => {
    const { entries, currentIndex } = await cdp.send('Page.getNavigationHistory');
    return entries[currentIndex]!.id;
  };
  const snapshots = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('aoe2.mapTacticReturn.v1') ?? '[]') as {
    id: string; originSearch: string; consumed?: boolean;
  }[]);
  await toggle.press('Enter');
  await tool.press('Enter');
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(back).toHaveAttribute('href', `#/maps?${search}`);
  const first = await readEntry();
  const firstBrowserId = await browserEntryId();
  await back.press('Enter');
  await expectArenaTacticRestored(page, id);
  expect(await snapshots()).toContainEqual(expect.objectContaining({ id: first.id, originSearch: search, consumed: true }));
  await page.getByRole('button', { name: '清空文明筛选', exact: true }).press('Enter');
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.press('Enter');
  await tool.press('Enter');
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(back).toHaveAttribute('href', '#/maps?map=arena');
  const second = await readEntry();
  const secondBrowserId = await browserEntryId();
  await info.attach('visits', { body: JSON.stringify({ first, second, firstBrowserId, secondBrowserId }), contentType: 'application/json' });

  // Select browser-created entries without rewriting history state or going through maps.
  await cdp.send('Page.navigateToHistoryEntry', { entryId: firstBrowserId });
  await expect.poll(readEntry).toEqual(first);
  await expect(bar).toHaveCount(0);
  expect(second.id).not.toBe(first.id);
  const secondBeforeReturn = (await snapshots()).find((item) => item.id === second.id);
  expect(secondBeforeReturn).toMatchObject({ originSearch: 'map=arena' });
  expect(secondBeforeReturn?.consumed).toBeUndefined();

  await cdp.send('Page.navigateToHistoryEntry', { entryId: secondBrowserId });
  await expect.poll(readEntry).toEqual(second);
  await expect(back).toHaveAttribute('href', '#/maps?map=arena');
  await back.press('Enter');
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  await expectArenaTacticRestored(page, id);
  const completed = await snapshots();
  expect(completed).toHaveLength(2);
  expect(completed).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: first.id, originSearch: search, consumed: true }),
    expect.objectContaining({ id: second.id, originSearch: 'map=arena', consumed: true }),
  ]));
  await page.goBack();
  await expect.poll(readEntry).toEqual(second);
  await expect(bar).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('R4 原生 hash 进入竞技场：工具 PUSH/REPLACE 索引有效，POP 回原卡', async ({ page }) => {
  const errors = watchErrors(page);
  const { id, link } = returnTools[0];
  await page.goto('./#/civ/Chinese#formations');
  await expect(page.locator('#formations-title')).toBeVisible();
  await page.goto('./#/maps?map=arena');
  const card = page.locator(`[data-tactic-id="${id}"]`);
  const toggle = card.locator('.mt-toggle-btn');
  await toggle.press('Enter');
  expect(await page.evaluate(() => history.state)).toBeNull();
  const tool = card.getByRole('link', { name: link });
  await tool.press('Enter');
  await expect(page).toHaveURL(/#\/duel\?/); // Bare tool entry was already canonically replaced.
  await expect(page.getByTestId('map-tactic-return-bar')).toBeVisible();
  expect(await page.evaluate(() => history.state.idx)).toBe(1);
  expect(page.url()).not.toMatch(/fromMap=|returnTo=|mapTacticReturnId=/u);
  await page.goBack();
  await expectArenaTacticRestored(page, id);
  const origin = await page.evaluate(() => history.state);
  expect(origin.idx).toBeNull();
  expect(origin.aoe2ReturnEntry).toBeTruthy();
  expect(await tacticSnapshot(page, id)).toMatchObject({ consumed: true });
  expect(errors).toEqual([]);
});

test('R4 取消和新标签打开工具链接都不创建地图回程访次', async ({ page }) => {
  const { id, link } = returnTools[0];
  const tool = (await openArenaTactic(page, id)).getByRole('link', { name: link });
  await expect(tool).toHaveAttribute('href', '#/duel');
  const original = await page.evaluate(() => history.state);
  await tool.evaluate((element) => element.addEventListener('click', (event) => event.preventDefault(), { once: true }));
  await tool.click();
  await expect(page).toHaveURL(/#\/maps\?map=arena$/u);
  expect(await tacticSnapshot(page, id)).toBeUndefined();
  const popupPromise = page.context().waitForEvent('page', { timeout: 5000 });
  await tool.click({ button: 'middle' });
  const popup = await popupPromise;
  try {
    await expect(popup).toHaveURL(/#\/duel\?/u);
    await expect(popup.getByTestId('map-tactic-return-bar')).toHaveCount(0);
    expect(await page.evaluate(() => history.state)).toEqual(original);
    expect(await tacticSnapshot(page, id)).toBeUndefined();
  } finally {
    await popup.close();
  }
});

for (const { tool, name, english, id, link } of returnTools) {
  test(`R3 ${tool} 全局搜索进入同工具的新条目不继承地图返回条`, async ({ page }) => {
    const errors = watchErrors(page);
    await (await openArenaTactic(page, id)).getByRole('link', { name: link }).click();
    const bar = page.getByTestId('map-tactic-return-bar');
    await expect(bar).toBeVisible();
    if (tool === 'siege') await page.locator('#siege-count').fill('2');
    else await page.getByRole('button', { name: '互换 A、B 双方' }).click();
    await expect(bar).toBeVisible();
    const original = await page.evaluate(() => history.state.idx as number);
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    await dialog.getByRole('combobox').fill(name);
    await dialog.getByRole('option').filter({ hasText: `${name} ${english}` }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => history.state.idx)).toBe(original + 1);
    await expect(bar).toHaveCount(0);
    await page.goBack();
    await expect(bar).toBeVisible();
    await page.goBack();
    await expectArenaTacticRestored(page, id);
    expect(await tacticSnapshot(page, id)).toMatchObject({ consumed: true });
    expect(errors).toEqual([]);
  });
}

for (const width of [360, 390]) {
  for (const theme of ['light', 'dark']) {
    test(`R3 返回条 ${width}px ${theme} 双工具单行且可键盘操作`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: width === 360 ? 760 : 844 });
      await page.addInitScript((theme) => localStorage.setItem('aoe2-theme', theme), theme);
      const errors = watchErrors(page);
      for (const { tool, id, title, link } of returnTools) {
        await (await openArenaTactic(page, id)).getByRole('link', { name: link }).click();
        await expect(page).toHaveURL(new RegExp(`#/${tool}\\?`));
        const back = page.getByTestId('map-tactic-return-bar').getByRole('link', { name: `返回竞技场原战术卡：${title}`, exact: true });
        await expect(back).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.keyboard.press('Tab');
        await back.focus();
        await expect(back).toBeFocused();
        const metrics = await back.evaluate((el) => {
          const [icon, label, source] = Array.from(el.children) as HTMLElement[];
          const [i, l, s] = [icon!, label!, source!].map((child) => child.getBoundingClientRect());
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const sourceStyle = getComputedStyle(source!);
          return {
            height: rect.height,
            overflow: document.documentElement.scrollWidth - innerWidth,
            contained: [i!, l!, s!].every((box) => box.left >= rect.left && box.right <= rect.right && box.top >= rect.top && box.bottom <= rect.bottom),
            singleRow: i!.right <= l!.left && l!.right <= s!.left && Math.abs((l!.top + l!.bottom) - (s!.top + s!.bottom)) < 1,
            labelFits: label!.scrollWidth <= label!.clientWidth,
            sourceEllipsis: source!.clientWidth > 0 && sourceStyle.textOverflow === 'ellipsis' && sourceStyle.overflowX === 'hidden' && sourceStyle.whiteSpace === 'nowrap',
            sourceClips: source!.scrollWidth > source!.clientWidth,
            outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
          };
        });
        await info.attach(`${tool}-return-bar`, { body: JSON.stringify(metrics), contentType: 'application/json' });
        expect(metrics).toMatchObject({ height: 44, overflow: 0, contained: true, singleRow: true, labelFits: true, sourceEllipsis: true, outline: true });
        if (tool === 'duel') expect(metrics.sourceClips).toBe(true);
        const axe = await new AxeBuilder({ page }).include('.map-tactic-return-bar').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations).toEqual([]);
        await page.keyboard.press('Enter');
        await expectArenaTacticRestored(page, id);
      }
      expect(errors).toEqual([]);
    });
  }
}

test('两趟地图工具回程：Duel 返回条留下的 state 不遮蔽第二张卡的 Siege POP', async ({ page }) => {
  const errors = watchErrors(page);
  const secondId = 'arena-feudal-breach';
  const first = await openArenaTactic(page, 'arena-fc-relic-control');
  await first.getByRole('link', { name: '打开工具 · 单位 PK', exact: true }).click();
  await page.getByTestId('map-tactic-return-bar').getByRole('link').click();
  await expectArenaTacticRestored(page, 'arena-fc-relic-control');
  const previousRouteState = await page.evaluate(() => history.state?.usr);
  expect(previousRouteState).toMatchObject({ mapTacticReturnExplicit: true });
  const second = page.locator(`[data-tactic-id="${secondId}"]`);
  const toggle = second.locator('.mt-toggle-btn');
  await toggle.click();
  await second.getByRole('link', { name: '用此示例计算 · 1 台攻城锤拆封建石墙', exact: true }).click();
  await expect(page).toHaveURL(/#\/siege\?unit=1258/);
  const secondSnapshot = await tacticSnapshot(page, secondId);
  expect(secondSnapshot?.id).toBeTruthy();
  expect(secondSnapshot?.consumed).toBeUndefined();
  await page.goBack();
  await expectArenaTacticRestored(page, secondId);
  expect(await page.evaluate(() => history.state?.usr)).toEqual(previousRouteState);
  await expect(toggle).toBeInViewport();
  expect(await tacticSnapshot(page, secondId)).toMatchObject({ consumed: true });
  await page.goForward();
  await expect(page).toHaveURL(/#\/siege\?/);
  await page.goBack();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).not.toBeFocused();
  expect(errors).toEqual([]);
});

test('有 opener 的地图新标签不恢复继承的战术卡，原标签首项只恢复一次', async ({ page }) => {
  const errors = watchErrors(page);
  const id = 'arena-fc-relic-control';
  const card = await openArenaTactic(page, id);
  const shareUrl = page.url();
  expect(await page.evaluate(() => history.state?.idx)).toBe(0);
  await card.locator('a[href="#/relic-income"]').click();
  await expect(page).toHaveURL(/#\/relic-income/);
  const original = await tacticSnapshot(page, id);
  expect(original?.id).toBeTruthy();
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate((url) => { window.open(url, '_blank'); }, shareUrl),
  ]);
  const popupErrors = watchErrors(popup);
  try {
    const toggle = popup.locator(`[data-tactic-id="${id}"] .mt-toggle-btn`);
    await expect(toggle).toBeVisible();
    await popup.waitForLoadState('networkidle');
    expect(await popup.evaluate(() => ({ opener: !!window.opener, routeState: history.state?.usr ?? null }))).toEqual({ opener: true, routeState: null });
    expect(await tacticSnapshot(popup, id)).toEqual(original);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).not.toBeFocused();
    expect(popupErrors).toEqual([]);
  } finally {
    await popup.close();
  }
  await page.goBack();
  await expectArenaTacticRestored(page, id);
  expect(await tacticSnapshot(page, id)).toMatchObject({ consumed: true });
  await page.goForward();
  await expect(page).toHaveURL(/#\/relic-income/);
  await page.goBack();
  await expect(card.locator('.mt-toggle-btn')).toHaveAttribute('aria-expanded', 'false');
  await expect(card.locator('.mt-toggle-btn')).not.toBeFocused();
  expect(errors).toEqual([]);
});

test('Issue 1685 地图目录专题徽标、accessible name 与导语逐字', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps');
  const expectations: Array<[string, string, string]> = [
    ['竞技场 Arena', 'map-topic-arena', '7 战术 · 3 机制'],
    ['阿拉伯半岛 Arabia', 'map-topic-arabia', '6 战术 · 4 机制'],
    ['游牧 Nomad', 'map-topic-nomad', '5 战术 · 6 机制'],
    ['黑森林 Black Forest', 'map-topic-black-forest', '5 战术'],
  ];
  for (const [name, id, text] of expectations) {
    const row = page.getByRole('button', { name, exact: true });
    await expect(row).toHaveAttribute('aria-describedby', id);
    await expect(page.locator(`#${id}`)).toHaveText(text);
    await expect(page.locator(`#${id}`)).not.toBeFocused();
  }
  for (const name of ['狼山 Wolf Hill', '岛屿 Islands']) {
    const row = page.getByRole('button', { name, exact: true });
    await expect(row).not.toHaveAttribute('aria-describedby', /./);
  }

  await page.goto('./#/maps?map=arena');
  await expect(page.locator('.map-tactics-intro-guide')).toHaveText('以上文明适合练习本图开局。');
  await expect(page.locator('.mt-subtitle')).toHaveText('可按层级或时代筛选，选择文明后可切换攻防视角。');
  await expect(page.getByTestId('map-civ-mechanics-overview')).toContainText('比较不挖金直城时，各文明的黄金收入与支出。');
  await page.goto('./#/maps?map=arabia');
  await expect(page.getByTestId('map-civ-mechanics-overview')).toContainText('比较各文明的开局资源、采集与升时代条件。');
  await page.goto('./#/maps?map=nomad');
  await expect(page.getByTestId('map-civ-mechanics-overview')).toContainText('比较各文明的开局定位、资源到账与建造条件。');
  await expect(page.locator('.map-detail-jump')).toContainText('直达战术与机制（5 条 · 6 项）');
  expect(errors).toEqual([]);
});

test('Issue 1685 库曼预填 siege 显式返回条恢复原战术卡', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const card = await openArenaTactic(page, 'arena-feudal-breach');
  await card.getByRole('link', { name: '用此示例计算 · 1 台攻城锤拆封建石墙', exact: true }).click();
  await expect(page).toHaveURL(/#\/siege\?unit=1258&n=1&bldg=117&bage=2/);
  const bar = page.getByTestId('map-tactic-return-bar');
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('link')).toHaveAccessibleName(/返回竞技场原战术卡：封建破墙与非对称突袭/);
  await page.locator('#siege-count').fill('2');
  await expect(page).toHaveURL(/n=2/);
  await expect(bar).toBeVisible();
  await bar.getByRole('link').click();
  await expectArenaTacticRestored(page, 'arena-feudal-breach');
  expect(errors).toEqual([]);
});

test('Issue 1685 siege 浏览器 POP 恢复原战术卡（独立 context）', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = watchErrors(page);
  try {
    const card = await openArenaTactic(page, 'arena-feudal-breach');
    await card.getByRole('link', { name: '用此示例计算 · 1 台攻城锤拆封建石墙', exact: true }).click();
    await expect(page).toHaveURL(/#\/siege\?unit=1258&n=1&bldg=117&bage=2/);
    await expect(page.getByTestId('map-tactic-return-bar')).toBeVisible();
    await page.goBack();
    await expectArenaTacticRestored(page, 'arena-feudal-breach');
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('Issue 1685 duel 泛入口返回条、直开负对照与旧对局参数清洗', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const card = await openArenaTactic(page, 'arena-fc-relic-control');
  await card.getByRole('link', { name: '打开工具 · 单位 PK', exact: true }).click();
  await expect(page).toHaveURL(/#\/duel\?/);
  const bar = page.getByTestId('map-tactic-return-bar');
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('link')).toHaveAccessibleName(/返回竞技场原战术卡：直城轻骑\/鹰勇 \+ 僧侣控圣物/);
  await bar.getByRole('link').click();
  await expectArenaTacticRestored(page, 'arena-fc-relic-control');

  await page.goto('./#/duel');
  await expect(page.getByTestId('map-tactic-return-bar')).toHaveCount(0);
  await page.goto('./#/duel?me=Franks&opp=Japanese');
  await expect(page.getByText('回对局助手')).toHaveCount(0);
  await expect(page.getByTestId('map-tactic-return-bar')).toHaveCount(0);
  await expect.poll(() => {
    const hash = new URL(page.url()).hash;
    const qs = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
    const sp = new URLSearchParams(qs);
    return !sp.has('me') && !sp.has('opp');
  }).toBe(true);
  expect(page.url()).not.toMatch(/fromMap=|returnTo=/);
  expect(errors).toEqual([]);
});

test('Issue 1685 duel 内部切混编后两次浏览器 POP 仍恢复地图原战术卡', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const card = await openArenaTactic(page, 'arena-fc-relic-control');
  await card.getByRole('link', { name: '打开工具 · 单位 PK', exact: true }).click();
  await expect(page).toHaveURL(/#\/duel\?/);
  const mode = page.getByRole('radiogroup', { name: '模式', exact: true });
  await expect(mode).toBeVisible();
  const bar = page.getByTestId('map-tactic-return-bar');
  await expect(bar).toBeVisible();

  await mode.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await expect(bar).toBeVisible();
  expect(await page.evaluate(() => (JSON.parse(window.sessionStorage.getItem('aoe2.mapTacticReturn.v1') ?? '[]') as unknown[]).length)).toBeGreaterThan(0);

  await page.goBack();
  await expect(page.getByRole('heading', { name: '单位 PK', exact: true })).toBeVisible();
  expect(page.url()).not.toContain('m=mix');
  await expect(bar).toBeVisible();
  await page.goBack();
  await expectArenaTacticRestored(page, 'arena-fc-relic-control');
  expect(errors).toEqual([]);
});

test('Issue 1685 直开混编负对照：无返回条且浏览器 POP 不误恢复地图卡', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openArenaTactic(page, 'arena-fc-relic-control');
  await page.goto('./#/duel?m=mix');
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  await expect(page.getByTestId('map-tactic-return-bar')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/#\/maps\?map=arena/);
  const toggle = page.locator('[data-tactic-id="arena-fc-relic-control"] .mt-toggle-btn');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).not.toBeFocused();
  expect(errors).toEqual([]);
});

test('Issue 1685 非 siege/duel POP 代表：builds 预填与 construction 泛入口', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  const boom = await openArenaTactic(page, 'arena-fc-boom');
  await boom.getByRole('link', { name: '用此示例计算 · 速升城堡暴经济', exact: true }).click();
  await expect(page).toHaveURL(/#\/builds\?bo=fast-castle-boom/);
  await expect(page.locator('[data-t="timeline"]')).toBeVisible();
  await page.getByRole('radio', { name: '远', exact: true }).click();
  await expect(page).toHaveURL(/dist=7/);
  await page.goBack();
  await expectArenaTacticRestored(page, 'arena-fc-boom');

  const breach = await openArenaTactic(page, 'arena-feudal-breach');
  await breach.getByRole('link', { name: '打开工具 · 多人施工', exact: true }).click();
  await expect(page).toHaveURL(/#\/construction/);
  const age = page.getByLabel('施工时代');
  await age.selectOption('3');
  await expect(page).toHaveURL(/age=3/);
  await page.goBack();
  await expectArenaTacticRestored(page, 'arena-feudal-breach');
  expect(errors).toEqual([]);
});
