import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PIN = '67dc06c088e5b541a0b8e01732e16bfd6c59ba118c28420595b68d048e627fcb';
const TEAM = 'mode=4v4&map=arabia&elo=1200-1400&period=90d';
const SOLO = 'mode=1v1&map=arabia&elo=all&period=90d';
const TEAM_SOURCE = 'https://www.aoe2scout.com/d/current/civs/rm_4v4__e1200_1400__d90d__mrm_arabia.json';
const SOLO_SOURCE = 'https://www.aoe2scout.com/d/current/civs/rm_1v1__e0_3000__d90d__mrm_arabia.json';
const ASSET = /\/ladder-4v4-rm-e1200-1400-90d-[\w-]+\.json$/;
const file = readFileSync('data/game/ladder-4v4-rm-e1200-1400-90d.json');
const panel = (page: Page) => page.getByTestId('stats-feedback');
const source = (page: Page) => page.getByRole('link', { name: '在 AoE2Scout 查看此条件（新标签页）' });
const toLadder = (page: Page) => page.getByTestId('map-stats-ladder-link');
const mode = (page: Page) => page.getByRole('combobox', { name: '模式', exact: true });
const map = (page: Page) => page.getByRole('combobox', { name: '地图', exact: true });
const query = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
const entry = (page: Page) => page.evaluate(() => ({ key: history.state?.key ?? 'default', idx: history.state?.idx ?? null, usr: history.state?.usr }));
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const ready = (page: Page) => expect(panel(page)).toHaveAttribute('data-status', 'ready');
const absence = (page: Page) => expect(panel(page)).toHaveAttribute('data-status', 'never-published');

for (const [suffix, keyboard] of [
  ['', false],
  ['?view=table', true],
] as const) {
  test(`#1709 R1 默认全图 ${suffix || '裸地址'} 404 可同版重试`, async ({ page }) => {
    const reads: string[] = [];
    await page.route(ASSET, (route) => {
      reads.push(route.request().url());
      return route.fulfill(reads.length === 1 ? { status: 404 } : { contentType: 'application/json', body: file });
    });
    await page.goto(`./#/ladder${suffix}`);
    await expect(panel(page)).toHaveAttribute('data-status', 'static-read-error');
    await expect(page).toHaveURL(/#\/ladder$/);
    const retry = panel(page).getByRole('button', { name: '重试' });
    if (keyboard) await retry.press('Enter');
    else await retry.click();
    await ready(page);
    await expect(panel(page).getByRole('heading')).toBeFocused();
    expect(reads).toHaveLength(2);
    expect(reads[1]).toBe(reads[0]);
  });
}

for (const edit of ['condition', 'directory'] as const) {
  test(`#1709 R1 Forward 不信已替换的地图前驱：${edit}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/maps?map=arabia');
    await toLadder(page).click();
    await absence(page);
    const returnLink = page.getByRole('link', { name: '返回阿拉伯地图' });
    const originHref = await returnLink.getAttribute('href');
    const destination = await entry(page);
    await page.goBack();
    await expect(toLadder(page)).toBeFocused();
    const original = await entry(page);
    if (edit === 'condition') await mode(page).selectOption('1v1');
    else await page.getByRole('button', { name: '返回目录', exact: true }).click();
    await expect.poll(async () => (await entry(page)).key).not.toBe(original.key);
    const edited = await entry(page);
    expect(edited.idx).toBe(original.idx);
    await page.goForward();
    // Native Back must still land on the edited entry; only the explicit link falls back.
    await expect(returnLink).toBeVisible();
    await page.goBack();
    expect(await entry(page)).toEqual(edited);
    await page.goForward();
    await expect(returnLink).toHaveAttribute('href', originHref!);
    await returnLink.click();
    await expect(toLadder(page)).toBeVisible();
    expect(new URL(page.url()).hash).toBe(originHref);
    expect((await entry(page)).idx).toBe(destination.idx + 1);
    await expect(toLadder(page)).not.toBeFocused();
  });
}

for (const operated of [false, true]) {
  test(`#1709 R1 延迟战术规范化后${operated ? '保留玩家已选焦点' : '第一次显式返回仍回焦'}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/assets\/MapTacticsSection-[\w-]+\.js$/, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto('./#/maps?map=arabia&civ=franks&tier=trick', { waitUntil: 'domcontentloaded' });
    await toLadder(page).press('Enter');
    const returnLink = page.getByRole('link', { name: '返回阿拉伯地图' });
    await expect(returnLink).toHaveAttribute('href', /civ=franks/);
    const ladder = await entry(page);
    // Make REPLACE win the race against the focus frame scheduled on POP.
    await page.evaluate(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (callback) =>
        raf((time) => {
          if (new URLSearchParams(location.hash.split('?')[1]).get('civ') === 'franks') return;
          callback(time);
        });
    });
    await returnLink.press('Enter');
    await expect(toLadder(page)).toBeVisible();
    if (operated) await mode(page).press('Shift');
    release();
    await expect(page).toHaveURL(/civ=Franks/);
    await expect(operated ? mode(page) : toLadder(page)).toBeFocused();
    expect((await entry(page)).idx).toBe(ladder.idx - 1);
    await page.goForward();
    await expect(returnLink).toBeVisible();
    await returnLink.press('Enter');
    await expect(page).toHaveURL(/civ=Franks/);
    await expect(toLadder(page)).not.toBeFocused();
    expect((await entry(page)).idx).toBe(ladder.idx - 1);
  });
}

test('#1709 R1 归档解除 pin 后焦点移到历史标题', async ({ page }) => {
  await page.goto(`./#/ladder?mode=arabia1v1&archive=185872&v=${PIN}`);
  await page.getByRole('button', { name: '不指定版本查看' }).press('Enter');
  await expect(page.getByRole('heading', { name: '历史资料 · Age of Notes' })).toBeFocused();
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  for (const theme of ['light', 'dark']) {
    test(`#1709 ${viewport.width} ${theme} B1–B6 同条件、回程、满载/缺档/失败/历史与可访问性`, async ({ page }, testInfo) => {
      const errors: string[] = [];
      const upstream: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        if (request.url().includes('aoe2scout.com')) upstream.push(request.url());
      });
      await page.setViewportSize(viewport);
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/maps?map=arabia');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await absence(page);
      await expect(page.getByRole('heading', { name: '本图文明推荐' })).toBeInViewport();
      await expect(toLadder(page)).toBeInViewport();
      await expect(source(page)).toHaveAttribute('href', TEAM_SOURCE);
      await expect(source(page)).toHaveAttribute('target', '_blank');
      await expect(toLadder(page)).toHaveAttribute('href', new RegExp(`#\\/ladder\\?${TEAM}$`));
      expect(await noOverflow(page)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('B1-map-empty.png') });
      await toLadder(page).scrollIntoViewIfNeeded();
      await toLadder(page).focus();
      const mapScroll = await page.evaluate(() => scrollY);
      const original = await entry(page);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`#\\/ladder\\?${TEAM}$`));
      await absence(page);
      await expect(source(page)).toHaveAttribute('href', TEAM_SOURCE);
      await expect(page.getByTestId('ladder-view')).toHaveCount(0);
      await expect(page.getByTestId('ladder-hide-low')).toHaveCount(0);
      await expect(page.getByTestId('ladder-sample')).toHaveCount(0);
      expect(await noOverflow(page)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('B2-ladder-empty.png') });
      await mode(page).focus();
      const size = await mode(page).boundingBox();
      expect(size?.height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Tab');
      await expect(map(page)).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(mode(page)).toBeFocused();
      await mode(page).selectOption('1v1');
      await expect(mode(page)).toHaveValue('1v1');
      await expect(mode(page)).toBeFocused();
      await expect(source(page)).toHaveAttribute('href', SOLO_SOURCE);
      await expect(page.getByTestId('ladder-table')).toHaveCount(0);
      await page.getByRole('link', { name: '返回阿拉伯地图' }).click();
      await expect(toLadder(page)).toBeFocused();
      await expect(mode(page)).toHaveValue('4v4');
      expect(await page.evaluate(() => scrollY)).toBeCloseTo(mapScroll, 0);
      const restored = await entry(page);
      expect(restored.idx).toBe(original.idx);
      expect(restored.key).not.toBe(original.key);
      expect(query(page).get('statsMode')).toBe('4v4');
      await page.screenshot({ path: testInfo.outputPath('B3-map-return.png') });

      await page.goto(`./#/ladder?${TEAM}&view=meta&v=${PIN}`);
      await expect(panel(page)).toHaveAttribute('data-status', 'version-unavailable');
      await panel(page).locator('summary').click();
      await expect(panel(page).locator('code')).toHaveText(PIN);
      expect(await noOverflow(page)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('B6-pinned-empty.png') });
      await page.getByRole('button', { name: '不指定版本查看' }).click();
      await absence(page);
      await expect(panel(page).getByRole('heading', { name: '此条件暂无统计' })).toBeFocused();
      expect(query(page).get('v')).toBeNull();
      expect(query(page).get('view')).toBe('meta');
      expect(query(page).get('map')).toBe('arabia');
      const violations = await new AxeBuilder({ page }).include('.stats-panel').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(violations.violations).toEqual([]);

      await page.route(ASSET, (route) => route.fulfill({ status: 404 }));
      await page.goto(`./#/ladder?v=${PIN}`);
      await expect(panel(page)).toHaveAttribute('data-status', 'static-read-error');
      await expect(page.getByTestId('ladder-table')).toHaveCount(0);
      expect(await noOverflow(page)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('B4-static-read-error.png') });
      await panel(page).getByRole('button', { name: '重试' }).click();
      await expect(panel(page).getByRole('button', { name: '重试' })).toBeFocused();
      await page.unroute(ASSET);
      await panel(page).getByRole('button', { name: '重试' }).click();
      await ready(page);
      await expect(panel(page).getByRole('heading')).toBeFocused();
      await expect(page.getByTestId('ladder-sample')).toContainText('867,358 玩家出场人次');
      expect(await noOverflow(page)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('B5-old-team.png') });
      await page.getByRole('link', { name: '阿拉伯 1v1 历史资料' }).click();
      await expect(page.getByRole('heading', { name: '历史资料 · Age of Notes' })).toBeVisible();
      await expect(page.getByTestId('ladder-cutoff')).toContainText('窗口止日 2026-11-01（推定）');
      await expect(page.getByTestId('ladder-sample')).toContainText('114,500 玩家出场人次');
      expect(await noOverflow(page)).toBe(true);
      expect(upstream).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

test('#1709 错档 pin 分享/刷新保留，三档及非法组合不借读快照', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (ASSET.test(request.url()) || request.url().includes('aoe2scout.com')) requests.push(request.url());
  });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
  await page.goto(`./#/ladder?${SOLO}&view=meta&v=${PIN}`);
  await expect(panel(page)).toHaveAttribute('data-status', 'version-unavailable');
  await expect(source(page)).toHaveAttribute('href', SOLO_SOURCE);
  await page.getByRole('button', { name: '复制分享链接' }).click();
  const href = await page.getByRole('textbox', { name: '分享链接' }).inputValue();
  expect(new URL(href).hash).toBe(`#/ladder?${SOLO}&view=meta&v=${PIN}`);
  await page.goto(href);
  await page.reload();
  await expect(panel(page)).toHaveAttribute('data-status', 'version-unavailable');
  await page.goto('./#/ladder?mode=4v4&map=all&elo=all&period=90d');
  await expect(panel(page)).toHaveAttribute('data-status', 'unsupported');
  await expect(source(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制分享链接' })).toHaveCount(0);
  await page.goto('./#/ladder?elo=');
  await expect(page.getByRole('heading', { name: '历史资料 · Age of Notes' })).toBeVisible();
  expect(requests).toEqual([]);
});

for (const back of ['explicit', 'back'] as const) {
  test(`#1709 原生 null hash 条目，${back} 返回只恢复一次`, async ({ page }) => {
    await page.goto('./#/about');
    await page.evaluate(() => {
      location.hash = '/maps';
    });
    await expect(toLadder(page)).toBeVisible();
    expect(await page.evaluate(() => history.state)).toBeNull();
    const start = await page.evaluate(() => history.length);
    await toLadder(page).evaluate((anchor) => {
      anchor.click();
      anchor.click();
    });
    await expect(page).toHaveURL(/#\/ladder\?/);
    const onLadder = await entry(page);
    expect(onLadder.idx).toBe(1);
    expect(onLadder.usr.mapStatsFrom.originIdx).toBeNull();
    expect(await page.evaluate(() => history.length)).toBe(start + 1);
    await map(page).selectOption('all');
    await ready(page);
    await page.getByTestId('ladder-view-meta').click();
    await expect(page.getByTestId('ladder-meta-map')).toBeVisible();
    if (back === 'explicit') await page.getByRole('link', { name: '返回阿拉伯地图' }).click();
    else await page.goBack();
    await expect(toLadder(page)).toBeFocused();
    const origin = await entry(page);
    expect(origin.key).not.toBe('default');
    expect(origin.idx).toBeNull();
    await page.goForward();
    await expect(page.getByTestId('ladder-meta-map')).toBeVisible();
    await page.goBack();
    await expect(toLadder(page)).toBeVisible();
    await expect(toLadder(page)).not.toBeFocused();
  });
}

test('#1709 原查询、战术、缺版 pin、独立 state 与回程锁定出发条件', async ({ page }) => {
  await page.addInitScript(() => {
    history.replaceState({ ...history.state, usr: { unrelated: 'keep' } }, '');
  });
  await page.goto(`./#/maps?map=arabia&civ=Franks&role=use&tier=trick&age=castle&note=keep&statsMode=1v1&statsElo=all&statsPeriod=90d&statsV=${PIN}`);
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  await expect(toLadder(page)).toHaveAttribute('href', new RegExp(`${SOLO}&v=${PIN}$`));
  const before = query(page);
  const original = await entry(page);
  await toLadder(page).click();
  await expect(panel(page)).toHaveAttribute('data-status', 'version-unavailable');
  expect((await entry(page)).idx).toBe(original.idx + 1);
  await map(page).selectOption('all');
  await ready(page);
  await page.getByTestId('ladder-view-tiers').click();
  await expect(page.getByTestId('ladder-tiers')).toBeVisible();
  await page.goBack();
  await expect(toLadder(page)).toBeFocused();
  expect((await entry(page)).usr.unrelated).toBe('keep');
  expect((await entry(page)).idx).toBe(original.idx);
  for (const [key, value] of before) expect(query(page).get(key)).toBe(value);
});

test('#1709 非普通 CTA 不写原条目，真实换图清理上一图查询但保留独立 state', async ({ page }) => {
  await page.addInitScript(() => history.replaceState({ ...history.state, usr: { extra: 'keep' } }, ''));
  await page.goto('./#/maps?map=arabia&statsMode=1v1&statsElo=all&statsPeriod=90d&tier=trick');
  const start = await entry(page);
  const url = page.url();
  await toLadder(page).evaluate((link) => {
    // Cancel only browser default after React has had a chance to handle each event.
    const cancel = (event: Event) => event.preventDefault();
    document.addEventListener('click', cancel);
    try {
      for (const options of [{ ctrlKey: true }, { metaKey: true }, { button: 1 }]) {
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...options }));
      }
      link.setAttribute('target', '_blank');
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    } finally {
      link.removeAttribute('target');
      document.removeEventListener('click', cancel);
    }
  });
  expect(await entry(page)).toEqual(start);
  expect(page.url()).toBe(url);
  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  expect((await entry(page)).usr.extra).toBe('keep');
  expect((await entry(page)).idx).toBe(start.idx);
  await expect(toLadder(page)).toHaveCount(0);
});

test('#1709 工具离场按已确认的统计写捕获回程，不另补写地图', async ({ page }) => {
  await page.goto('./#/maps');
  const card = page
    .locator('.mt-card')
    .filter({ has: page.locator('.mt-tool-link[href="#/duel"]') })
    .first();
  // Collapsed cards only mount their tool links after expansion.
  const firstCard = page.locator('.mt-card').first();
  await firstCard.getByRole('button', { name: /^展开详情/ }).click();
  const tool = card.locator('.mt-tool-link[href="#/duel"]').first();
  await expect(tool).toBeVisible();
  const origin = await entry(page);
  await tool.evaluate((link: HTMLAnchorElement) => {
    const select = document.querySelector<HTMLSelectElement>('.stats-conditions select')!;
    select.value = '1v1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    link.click();
  });
  await expect(page).toHaveURL(/#\/duel\?/);
  expect((await entry(page)).idx).toBe(origin.idx + 1);
  const back = page.getByTestId('map-tactic-return-bar').getByRole('link');
  const params = new URLSearchParams({ statsMode: '1v1', statsElo: 'all', statsPeriod: '90d', map: 'arabia' });
  await expect(back).toHaveAttribute('href', `#/maps?${params}`);
  await page.goBack();
  await expect(card.locator('.mt-toggle-btn')).toBeFocused();
  await expect(mode(page)).toHaveValue('1v1');
  expect(query(page).get('statsMode')).toBe('1v1');
  expect((await entry(page)).idx).toBe(origin.idx);
  expect((await entry(page)).usr?.mapStatsOrigin).toBeUndefined();
});

test('#1709 回程令牌过期使用本站地图链接，不猜历史或回焦', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-30T00:00:00Z'));
  await page.goto('./#/maps?map=arabia&statsMode=1v1&statsElo=all&statsPeriod=90d');
  await toLadder(page).click();
  await absence(page);
  const { idx } = await entry(page);
  await page.clock.setFixedTime(new Date('2026-11-30T00:11:00Z'));
  await page.getByRole('link', { name: '返回阿拉伯地图' }).click();
  await expect(mode(page)).toHaveValue('1v1');
  expect((await entry(page)).idx).toBe(idx + 1);
  await expect(toLadder(page)).not.toBeFocused();
});

for (const first of ['stats', 'directory', 'tactics', 'stats-tactics'] as const) {
  test(`#1709 同帧 ${first} 先提交：隐式 Arabia 合并查询/目录 hold`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => history.replaceState({ ...history.state, usr: { extra: true } }, ''));
    await page.goto('./#/maps?unknown=keep');
    await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
    expect(query(page).has('map')).toBe(false);
    const index = (await entry(page)).idx;
    await page.evaluate((first) => {
      const setCondition = () => {
        const select = document.querySelector<HTMLSelectElement>('.stats-conditions select')!;
        select.value = '1v1';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const list = () => document.querySelector<HTMLButtonElement>('.map-back')!.click();
      const tactics = () =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('#map-tactics button'))
          .find((button) => button.textContent?.trim() === '奇招技巧')!
          .click();
      if (first === 'stats') {
        setCondition();
        list();
      } else if (first === 'directory') {
        list();
        setCondition();
      } else if (first === 'tactics') {
        tactics();
        setCondition();
      } else {
        setCondition();
        tactics();
      }
    }, first);
    if (first === 'stats' || first === 'directory') {
      await expect(page.getByRole('searchbox', { name: '搜索地图' })).toBeVisible();
      expect((await entry(page)).usr.mapsListHold).toBe(first === 'stats' ? 'map:arabia' : 'bare');
      expect((await entry(page)).idx).toBe(index);
      await expect(page.locator('.map-list-pane [aria-pressed="true"]')).toBeFocused();
      await page.locator('.map-list-pane [aria-pressed="true"]').click();
    } else {
      await expect(page).toHaveURL(/tier=trick/);
      expect((await entry(page)).idx).toBe(index);
    }
    await expect(mode(page)).toHaveValue(first === 'directory' ? '4v4' : '1v1');
    expect(query(page).get('unknown')).toBe('keep');
    expect((await entry(page)).usr.extra).toBe(true);
    await page.reload();
    await expect(mode(page)).toHaveValue(first === 'directory' ? '4v4' : '1v1');
  });
}

for (const success of [false, true]) {
  test(`#1709 迟到${success ? '成功' : '失败'}不越过 A→B→A 代次`, async ({ page }) => {
    const release: (() => Promise<void>)[] = [];
    await page.route(
      ASSET,
      (route) =>
        new Promise<void>((resolve) => {
          const ordinal = release.length;
          release.push(async () => {
            const ok = ordinal === 1 || success;
            try {
              await route.fulfill(ok ? { contentType: 'application/json', body: file } : { status: 404 });
            } finally {
              resolve();
            }
          });
        }),
    );
    await page.goto('./#/ladder');
    await expect.poll(() => release.length).toBe(1);
    await map(page).selectOption('arabia');
    await absence(page);
    await map(page).selectOption('all');
    await expect.poll(() => release.length).toBe(2);
    await release[0]!();
    await expect(panel(page)).toHaveAttribute('data-status', 'loading');
    await expect(page.getByTestId('ladder-table')).toHaveCount(0);
    await release[1]!();
    await ready(page);
  });
}

test('#1709 Pages 子路径：冷页不读旧档，坏 HTTP 200 已缓存，显式重试同一资产重新到站', async ({ page }) => {
  const asset = readdirSync('dist/assets').find((name) => ASSET.test(`/${name}`));
  expect(asset).toBeTruthy();
  const bytes = readFileSync(`dist/assets/${asset}`);
  expect(bytes.length).toBe(15_725);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(PIN);
  const mount = '/aoe2-analyzer/';
  const assetPath = `${mount}assets/${asset}`;
  const root = resolve('dist');
  let reads = 0;
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.json': 'application/json',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.woff2': 'font/woff2',
    '.webp': 'image/webp',
  };
  const server = createServer((request, response) => {
    const path = request.url ?? '/';
    if (path === assetPath) {
      response.writeHead(200, { 'content-type': types['.json']!, 'cache-control': 'public, max-age=3600' });
      response.end(++reads === 1 ? '{"bad":true}' : bytes);
      return;
    }
    const local = resolve(root, path === mount ? 'index.html' : path.slice(mount.length));
    if (!path.startsWith(mount) || !local.startsWith(`${root}/`)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const body = readFileSync(local);
      response.writeHead(200, { 'content-type': types[extname(local)] ?? 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected local TCP server');
  try {
    const base = `http://127.0.0.1:${address.port}${mount}`;
    await page.goto(`${base}#/maps?map=arabia`);
    await absence(page);
    await page.goto(`${base}#/ladder?${TEAM}`);
    await absence(page);
    expect(reads).toBe(0);
    await page.goto(`${base}#/ladder?view=meta&v=${PIN}`);
    await expect(panel(page)).toHaveAttribute('data-status', 'static-read-error');
    expect(reads).toBe(1);
    expect(await page.evaluate((url) => fetch(url).then((response) => response.text()), assetPath)).toBe('{"bad":true}');
    expect(reads).toBe(1);
    const before = page.url();
    await panel(page).getByRole('button', { name: '重试' }).click();
    await ready(page);
    expect(reads).toBe(2);
    expect(page.url()).toBe(before);
    await expect(page.getByTestId('ladder-meta-map')).toBeVisible();
    await expect(page.getByTestId('ladder-sample')).toContainText('867,358 玩家出场人次');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});
