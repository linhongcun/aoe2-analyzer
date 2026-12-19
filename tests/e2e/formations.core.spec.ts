import { readFileSync } from 'node:fs';
import { expect, pickCiv, test, type Page } from './fixtures';
import { expectGoldSliderState, expectSingleSideMixDuelHref, openLineupModalAndSelect, readConfirmedProductionHref, selectGoldTier } from './helpers/formationUi';

const CIVS = JSON.parse(readFileSync(new URL('../../data/game/civs.json', import.meta.url), 'utf8')) as { en: string; zh: string }[];
const FORMATIONS = JSON.parse(readFileSync(new URL('../../data/content/civ-formations.json', import.meta.url), 'utf8')) as {
  civ: string;
  routes: { id: string; age: 2 | 3 | 4; candidate?: true; weakness: string }[];
}[];

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const BRITONS_FEUDAL = 'britons-archer-progression';
const BRITONS_CASTLE = 'britons-castle-crossbow-pikeman';
const BRITONS_IMPERIAL = 'britons-imperial-arbalester-halberdier';
const ARMENIAN_ROUTE = 'armenians-composite-bowman-infantry';

async function sliderCoords(page: Page) {
  const box = await page.getByTestId('fm-gold-slider').boundingBox();
  if (!box) throw new Error('missing fm-gold-slider boundingBox');
  return { left: box.x + 4, mid: box.x + box.width / 2, right: box.x + box.width - 4, y: box.y + box.height / 2 };
}

test('状态机 S0-S8、冷载零分包、文明详情来路回焦、旧链兼容与退役参数静默剥离', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 冷开文明详情零阵容分包请求
  const blockedHits: string[] = [];
  await page.route(/(FormationsPage|civFormations|civ-formation|armyCost|mixedFight|duelFighter|production)[-.]/, (route) => {
    blockedHits.push(route.request().url());
    return route.abort();
  });
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('#formations')).toHaveCount(0);
  expect(blockedHits).toEqual([]);
  await page.unrouteAll({ behavior: 'wait' });

  // 冷开 #/formations 空态零 civFormations 请求、绝不代选 lastCiv
  const coldHits: string[] = [];
  await page.route(/civFormations-[^/]+\.js/, (route) => {
    coldHits.push(route.request().url());
    return route.continue();
  });
  await openHash('/formations', { ready: '[data-testid="formations-empty"]', viewport: DESKTOP, theme: 'light' });
  expect(coldHits).toEqual([]);
  await page.unrouteAll({ behavior: 'wait' });
  await expect(page.getByRole('heading', { level: 1, name: '阵容推荐', exact: true })).toBeVisible();
  await expect(page.getByTestId('formations-empty')).toContainText('先选一个文明');
  await expect(page.getByTestId('fm-top-controls')).toHaveCount(0);
  await expect(page.locator('#fm-duel')).toHaveCount(0);

  // 非法文明、非法时代、非法路线与非法 pick 恢复
  for (const bad of ['/formations?civ=', '/formations?civ=UnknownCiv', '/formations?civ=Franks&civ=Britons', '/formations?route=britons-archer-progression']) {
    await openHash(bad, { ready: '[data-testid="formations-invalid-civ"]' });
    await expect(page.getByTestId('formations-invalid-civ')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#fm-duel')).toHaveCount(0);
  }
  await openHash('/formations?civ=Britons&age=1', { ready: '[data-testid="formations-invalid-age"]' });
  await page.getByRole('button', { name: '从帝王时代看起', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4$/);
  await expect(page.locator(`#formation-${BRITONS_IMPERIAL}`)).toBeVisible();

  await openHash('/formations?civ=armenians&route=missing-route', { ready: '[data-testid="formations-invalid-route"]' });
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians&route=missing-route$/);
  const recovery = page.locator('.formation-recovery-btn').nth(1);
  const chosenId = await recovery.getAttribute('data-route-id');
  await recovery.click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&route=${chosenId}$`));
  await expect(page.locator(`#formation-${chosenId}`)).toBeFocused();

  await openHash(`/formations?civ=Armenians&route=${ARMENIAN_ROUTE}&pick=1802.567`, { ready: '[data-testid="formations-invalid-pick"]' });
  await page.getByRole('button', { name: '查看当前路线默认组合', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}$`));

  // 畸形百分号旧链、?tab=formations 保留具体锚点、未知文明 404
  await openHash('/civ/Britons#formation-%E0%A4%A', { ready: '[data-testid="formations-invalid-route"]' });
  await openHash('/civ/Armenians?tab=formations#techtree', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Armenians#techtree$/);
  await openHash('/civ/Armenians?tab=formations#history', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Armenians#patches$/);
  await openHash('/civ/UnknownCiv#formations', { ready: '.not-found-page' });

  // 文明详情 #more 入口 -> POP 后退精准回焦 civ-tool-formations；返回详情按钮与换国不可逆
  await openHash('/civ/Franks#more', { ready: '[data-testid="civ-tool-formations"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
  await expect(page.getByTestId('fm-back-civ-detail')).toContainText('返回法兰克详情');
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks#more$/);
  await expect(page.getByTestId('civ-tool-formations')).toBeFocused({ timeout: 10_000 });

  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
  await page.getByTestId('fm-tri-age-2').click();
  await expect(page.getByTestId('fm-back-civ-detail')).toContainText('返回法兰克详情');
  await page.getByTestId('fm-back-civ-detail').click();
  await expect(page).toHaveURL(/#\/civ\/Franks#more$/);
  await expect(page.getByTestId('civ-tool-formations')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('civ-tool-formations').click();
  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await expect(page.getByTestId('fm-view-civ-detail')).toContainText('查看不列颠详情');
  await pickCiv(page, '#formations-civ-picker', 'Franks');
  await expect(page.getByTestId('fm-view-civ-detail')).toContainText('查看法兰克详情');
  await expect(page.getByTestId('fm-back-civ-detail')).toHaveCount(0);

  // 旧链直达 replace 无中转历史，实体详情回焦
  await openHash('/civs', { ready: '#grid .card' });
  await page.goto(`./#/civ/Armenians#formation-${ARMENIAN_ROUTE}`);
  await expect(page.locator(`#formation-${ARMENIAN_ROUTE}`)).toBeFocused();
  const firstEntity = page.locator('[data-testid="formation-route-panel"] .fm-roster-unit-link').first();
  const entityId = await firstEntity.getAttribute('id');
  await firstEntity.click();
  await expect(page).toHaveURL(/#\/unit\//);
  await page.goBack();
  await expect(page.locator(`#${entityId}`)).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#\/civs$/);

  // 退役参数静默剥离，真实坏参保留报错
  await openHash('/formations?civ=Wei&age=4&kind=rush&eg=1&ec=Franks&ea=4&enemy=569&partner=none&act=tight&lock=1946:20&n=40', {
    ready: '[data-testid="fm-gold-slider"]',
  });
  await expect(page).toHaveURL(/#\/formations\?civ=Wei&age=4&n=40$/);
  await expect(page.getByTestId('fm-total-input')).toHaveValue('40');
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await openHash('/formations?k=2&tier=high&roster=bad&kind=rush&lock=1:2', { ready: '[data-testid="formations-empty"]' });
  await expect(page).toHaveURL(/#\/formations$/);
});

test.describe('分包加载失败重试与单源失败换国自动恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('civFormations 与 core 分包 404 后重试和换文明均能恢复', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    let failMod = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) =>
      failMod ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }) : route.continue(),
    );
    await openHash(`/formations?civ=Armenians&route=${ARMENIAN_ROUTE}`, { ready: '[data-testid="formations-error"]', viewport: DESKTOP });
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.locator('#fm-duel')).toHaveCount(0);
    failMod = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${ARMENIAN_ROUTE}`)).toBeVisible({ timeout: 15_000 });
    await page.unrouteAll({ behavior: 'wait' });

    let failCore = true;
    await page.route(/\/assets\/core-[^/]+\.js(?:\?.*)?$/, (route) =>
      failCore ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }) : route.continue(),
    );
    await page.goto('about:blank');
    await openHash('/formations?civ=Franks', { ready: '[data-testid="formations-error"]' });
    failCore = false;
    await pickCiv(page, '#formations-civ-picker', 'Britons');
    await expect(page.locator(`#formation-${BRITONS_IMPERIAL}`)).toBeVisible({ timeout: 15_000 });
  });
});

test('复制链接乱序防抖、三时代单选组键盘/几何/历史与错配时代恢复', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const control: { calls: string[]; deferred: { resolve: () => void; reject: (e: Error) => void }[]; mode: 'defer' | 'reject' } = {
      calls: [],
      deferred: [],
      mode: 'reject',
    };
    Object.defineProperty(window, '__fmCopyCtrl', { configurable: true, value: control });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          control.calls.push(text);
          if (control.mode === 'reject') return Promise.reject(new DOMException('denied', 'NotAllowedError'));
          return new Promise<void>((resolve, reject) => control.deferred.push({ resolve, reject }));
        },
      },
    });
  });

  // 复制拒绝回退 + 切档清空 + 乱序拒绝不覆盖更新成功
  await openHash(`/formations?civ=Armenians&age=4&route=${ARMENIAN_ROUTE}`, { ready: `#formation-${ARMENIAN_ROUTE}`, viewport: DESKTOP, theme: 'light' });
  const copyBtn = page.getByTestId('formation-copy-link');
  const fallback = page.getByTestId('formation-copy-fallback');
  await copyBtn.click();
  await expect(fallback).toBeVisible();
  await expect(fallback.locator('input')).toBeFocused();
  await selectGoldTier(page, 'high');
  await expect(fallback).toHaveCount(0);

  await page.evaluate(() => {
    (window as unknown as { __fmCopyCtrl: { mode: string } }).__fmCopyCtrl.mode = 'defer';
  });
  await copyBtn.click();
  await selectGoldTier(page, 'balanced');
  await copyBtn.click();
  await page.evaluate(() => (window as unknown as { __fmCopyCtrl: { deferred: { resolve: () => void }[] } }).__fmCopyCtrl.deferred[1]?.resolve());
  await expect(copyBtn).toContainText('已复制');
  await page.evaluate(() =>
    (window as unknown as { __fmCopyCtrl: { deferred: { reject: (e: Error) => void }[] } }).__fmCopyCtrl.deferred[0]?.reject(new Error('stale')),
  );
  await expect(copyBtn).toContainText('已复制');
  await expect(fallback).toHaveCount(0);

  // 三时代单选组：不重建节点、点击当前时代无操作、键盘导航、PUSH 后退/前进、换文明回顶
  await openHash('/formations?civ=Franks&age=2&n=36', { ready: '.fm-roster-row', viewport: MOBILE, theme: 'light' });
  await page.evaluate(() => {
    Object.defineProperty(window, '__fmAgeGroup', { configurable: true, value: document.querySelector('.fm-age-radiogroup') });
  });
  const initHist = await page.evaluate(() => window.history.length);
  await page.getByTestId('fm-tri-age-2').click();
  expect(await page.evaluate(() => window.history.length)).toBe(initHist);

  await page.getByTestId('fm-tri-age-2').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tri-age-3')).toBeFocused();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3&n=36$/);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=4(?:&route=[^&]+)?&n=36$/);
  expect(
    await page.evaluate(() => document.querySelector('.fm-age-radiogroup') === (window as unknown as { __fmAgeGroup?: Element }).__fmAgeGroup),
  ).toBe(true);

  await page.goBack();
  await expect(page).toHaveURL(/age=3/);
  await page.goForward();
  await expect(page).toHaveURL(/age=4/);
  await page.keyboard.press('Home');
  await expect(page.getByTestId('fm-tri-age-2')).toBeFocused();

  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await expect(page.locator(`#formation-${BRITONS_FEUDAL}`)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // 错配时代恢复提示 + 复制链接保留真实时代 + 减少动态效果按钮几何一致
  await openHash(`/formations?civ=Britons&age=2&route=${BRITONS_IMPERIAL}`, { ready: `#formation-${BRITONS_IMPERIAL}`, viewport: DESKTOP });
  await expect(page.getByTestId('fm-tri-age-4')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('formation-age-restore-note')).toHaveText('已按这条路线恢复到帝王时代。复制链接会保留这个时代。');
  await openHash('/formations?civ=Britons&age=3', { ready: `#formation-${BRITONS_CASTLE}`, viewport: DESKTOP });
  await expect(page.getByTestId('fm-gold-panel')).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHash('/formations?civ=Saxons&age=2', { ready: '.fm-roster-row', viewport: { width: 360, height: 800 } });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page.locator('.fm-roster-row').first()).toBeVisible();
  const delta = await page.evaluate(() => {
    const heights = [...document.querySelectorAll<HTMLElement>('.fm-age-step')].map((el) => el.getBoundingClientRect().height);
    return Math.max(...heights) - Math.min(...heights);
  });
  expect(delta).toBeLessThanOrEqual(0.5);
});

test('黄金滑杆拖动预览/三路径取消、缺档键盘边界、候选切换与换搭配模态框', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 魏三档双向切换、金差、同面板挂载与 n=200
  await openHash('/formations?civ=Wei&age=4', { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'light' });
  await expectGoldSliderState(page, { activeTier: 'high', availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,050');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-balanced')).toContainText('少用 1,075 金');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('少用 2,050 金');
  await page.evaluate(() => {
    (window as unknown as { __fmGold?: Element | null }).__fmGold = document.querySelector('[data-testid="fm-gold-panel"]');
  });
  await selectGoldTier(page, 'low');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
  expect(await page.evaluate(() => document.querySelector('[data-testid="fm-gold-panel"]') === (window as unknown as { __fmGold?: Element | null }).__fmGold)).toBe(true);
  await selectGoldTier(page, 'balanced');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('975');
  await openHash('/formations?civ=Wei&age=4&n=200', { ready: '[data-testid="fm-gold-panel"]' });
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('133 名');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('67 名');

  // 孟加拉拖动预览不改 URL + 松手 replace 不回顶 + Escape/pointercancel/blur 取消还原非首套
  await openHash('/formations?civ=Bengalis', { ready: '[data-testid="fm-gold-slider"]', viewport: { width: 1440, height: 900 } });
  await expect(page.locator('#formation-bengalis-light-cav-ratha')).toBeVisible();
  const histBefore = await page.evaluate(() => window.history.length);
  await page.evaluate(() => window.scrollTo(0, 120));
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const hashBefore = await page.evaluate(() => location.hash);
  const c = await sliderCoords(page);
  await page.mouse.move(c.mid, c.y);
  await page.mouse.down();
  await page.mouse.move(c.right, c.y, { steps: 6 });
  await expect(page.getByTestId('fm-lineup-title')).toContainText('象');
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await page.mouse.up();
  await expect(page).toHaveURL(/route=bengalis-elephant-elephant-archer/);
  expect(await page.evaluate(() => window.history.length)).toBe(histBefore);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(4);

  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-halberdier-trash-zero-gold&pick=546&n=36', { ready: '[data-testid="fm-gold-slider"]' });
  const c2 = await sliderCoords(page);
  for (const cancel of [
    () => page.keyboard.press('Escape'),
    () => page.getByTestId('fm-gold-slider').dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true }),
    () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
  ]) {
    await page.mouse.move(c2.left, c2.y);
    await page.mouse.down();
    await page.mouse.move(c2.right, c2.y, { steps: 5 });
    await expect(page.getByTestId('fm-lineup-title')).toContainText('象');
    await cancel();
    await page.mouse.up();
    await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋轻型骑兵');
    await expect(page).toHaveURL(/pick=546&n=36/);
  }

  // 土耳其/拜占庭缺档键盘边界 + 印加候选无伪 slider 及 n=1 回退 30 + 阿兹特克候选切换
  await openHash('/formations?civ=Turks&age=4', { ready: '[data-testid="fm-gold-slider"]', viewport: DESKTOP });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['balanced', 'high'] });
  await expect(page.getByTestId('fm-gold-gap-note')).toContainText('缺长枪兵、长戟兵和精锐掷矛手');
  const slider = page.getByTestId('fm-gold-slider');
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveAttribute('data-tier', 'balanced');
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('data-tier', 'high');
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('data-tier', 'balanced');

  await openHash('/formations?civ=Byzantines&age=4&route=byzantines-cataphract', { ready: '[data-testid="fm-gold-slider"]' });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced'] });
  await expect(page.getByTestId('fm-gold-gap-note')).toContainText('充裕档暂未收录');

  await openHash('/formations?civ=Incas&age=4&route=incas-champi-candidate&n=1', { ready: '[data-testid="fm-gold-panel"]' });
  await expectGoldSliderState(page, { candidate: true, availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.locator('.fm-gold-fill, .fm-gold-knob')).toHaveCount(0);
  await page.getByTestId('fm-gold-tick-low').click();
  await expect(page).toHaveURL(/route=incas-halberdier-slinger-zero-gold/);
  await expect(page).not.toHaveURL(/n=1/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');

  await openHash('/formations?civ=Aztecs&age=3', { ready: '#formation-aztecs-castle-crossbowmen' });
  await page.getByTestId('fm-open-candidate-aztecs-eagle-skirmisher').click();
  await expect(page.locator('#formation-aztecs-eagle-skirmisher')).toBeVisible();
  await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveText('候选路线');
  await page.getByTestId('fm-back-to-formal-route').click();
  await expect(page.locator('#formation-aztecs-castle-crossbowmen')).toBeVisible();

  // 换搭配模态框焦点回焦与切换（孟加拉 / 中国 / 女真城堡）
  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-halberdier-trash-zero-gold', { ready: '[data-testid="fm-alt-trigger"]' });
  const trigger = page.getByTestId('fm-alt-trigger');
  await trigger.click();
  await expect(page.getByTestId('fm-alt-option-bengalis-halberdier-trash-zero-gold')).toBeFocused({ timeout: 5_000 });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused({ timeout: 5_000 });
  await openLineupModalAndSelect(page, { routeId: 'bengalis-halberdier-trash-zero-gold', pick: '546' });
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('长戟兵＋轻型骑兵');

  await openHash('/formations?civ=Chinese&age=4', { ready: '[data-testid="fm-gold-panel"]' });
  await openLineupModalAndSelect(page, { routeId: 'china-fire-lancer-tower' });
  await expect(page).toHaveURL(/route=china-fire-lancer-tower/);
  await openHash('/formations?civ=Jurchens&age=3', { ready: '[data-testid="fm-alt-trigger"]' });
  await expect(page.getByTestId('fm-gold-panel')).toHaveCount(0);
  await page.getByTestId('fm-alt-trigger').click();
  await expect(page.getByTestId('fm-alt-modal')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('全量 56 文明帝王首路与旧链直达零错渲染对账', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const routeMap = new Map(FORMATIONS.map((entry) => [entry.civ, entry.routes] as const));
  await openHash('/formations', { ready: '[data-testid="formations-page"]', viewport: DESKTOP, theme: 'light' });

  for (const civ of CIVS) {
    const routes = routeMap.get(civ.en) ?? [];
    const firstImp = routes.find((r) => r.age === 4 && r.candidate !== true)!;
    await page.goto(`./#/civ/${civ.en}#formations`);
    await expect.poll(() => new URL(page.url()).hash).toBe(`#/formations?civ=${civ.en}`);
    await expect(page.locator(`#formation-${firstImp.id}`)).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('[role="tab"]')).toHaveCount(0);
    await expect(page.getByTestId('fm-weakness-bar')).toContainText(firstImp.weakness);
    const pendingUnlock = await page.locator('[data-testid^="fm-assume-unlock-"][aria-checked="false"]').count();
    if (pendingUnlock > 0) {
      await expect(page.locator('#fm-duel')).toBeDisabled();
      await expect(page.locator('#fm-production-confirm')).toBeDisabled();
    } else {
      await expectSingleSideMixDuelHref(page);
      await readConfirmedProductionHref(page);
    }
  }
});
