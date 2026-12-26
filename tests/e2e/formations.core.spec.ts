import { expect, pickCiv, test, type Page } from './fixtures';
import { expectGoldSliderState, openLineupModalAndSelect, selectGoldTier } from './helpers/formationUi';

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

  // 冷开 #/formations 默认法兰克帝王稳态（44+44）、干净 URL、零 relicIncome 请求
  const relicHits: string[] = [];
  await page.route(/relicIncome-[^/]+\.js/, (route) => { relicHits.push(route.request().url()); return route.continue(); });
  await openHash('/formations', { ready: '[data-testid="fm-default-example-banner"]', viewport: DESKTOP, theme: 'light' });
  expect(relicHits).toEqual([]);
  await page.unrouteAll({ behavior: 'wait' });
  await expect(page).toHaveURL(/#\/formations$/);
  await expect(page.getByTestId('fm-default-example-banner')).toContainText('默认示例');
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('44 只');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('44 只');
  await expect(page.getByTestId('formation-copy-link')).toBeVisible();
  await openHash('/formations?age=2', { ready: '[data-testid="fm-default-example-banner"]', viewport: DESKTOP, theme: 'light' });
  await expect(page).toHaveURL(/#\/formations\?age=2$/);
  await expect(page.getByTestId('fm-default-example-banner')).toContainText('封建时代');
  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=2$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?age=2$/);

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

  // 文明详情准备一局入口 -> POP 后退精准回焦 civ-profile-tool-formations；返回详情按钮回干净路径且换国不可逆
  await openHash('/civ/Franks', { ready: '[data-testid="civ-profile-tool-formations"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('civ-profile-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
  await expect(page.getByTestId('fm-back-civ-detail')).toContainText('返回法兰克详情');
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks$/);
  await expect(page.getByTestId('civ-profile-tool-formations')).toBeFocused({ timeout: 10_000 });

  await page.getByTestId('civ-profile-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
  await page.getByTestId('fm-tri-age-2').click();
  await expect(page.getByTestId('fm-back-civ-detail')).toContainText('返回法兰克详情');
  await page.getByTestId('fm-back-civ-detail').click();
  await expect(page).toHaveURL(/#\/civ\/Franks$/);
  await expect(page.getByTestId('civ-profile-tool-formations')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('civ-profile-tool-formations').click();
  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await expect(page.getByTestId('fm-view-civ-detail')).toContainText('查看不列颠详情');
  await pickCiv(page, '#formations-civ-picker', 'Franks');
  await expect(page.getByTestId('fm-view-civ-detail')).toContainText('查看法兰克详情');
  await expect(page.getByTestId('fm-back-civ-detail')).toHaveCount(0);

  // 旧 #more 直开仍渲染文明详情，且无旧块
  await openHash('/civ/Franks#more', { ready: '[data-testid="civ-profile-tool-formations"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('#more')).toHaveCount(0);
  await page.getByTestId('civ-profile-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
  await page.getByTestId('fm-tri-age-2').click();
  await page.getByTestId('fm-back-civ-detail').click();
  await expect(page).toHaveURL(/#\/civ\/Franks$/);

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
  await openHash('/formations?k=2&tier=high&roster=bad&kind=rush&lock=1:2', { ready: '[data-testid="fm-default-example-banner"]' });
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
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3$/);
  await expect(page.locator('#formation-franks-castle-knights')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('fm-total-input')).toHaveValue('24');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=4(?:&route=[^&]+)?$/);
  await expect(page.locator('#formation-franks-paladin-skirmisher')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('fm-total-input')).toHaveValue('');
  await expect(page.getByTestId('fm-total-input')).toHaveAttribute('placeholder', '自动');
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('112 名');
  await expect(page.getByTestId('fm-steady-remaining')).toContainText('88 人口');
  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /units=569(?:%3A|:)44(?:%2C|,)6(?:%3A|:)44/);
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
  await openHash('/formations?civ=Wei&age=4&n=70', { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'light' });
  await expectGoldSliderState(page, { activeTier: 'high', availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('4,690');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-balanced')).toContainText('少用 2,415 金');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('少用 4,690 金');
  await page.evaluate(() => {
    (window as unknown as { __fmGold?: Element | null }).__fmGold = document.querySelector('[data-testid="fm-gold-panel"]');
  });
  await selectGoldTier(page, 'low');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
  expect(await page.evaluate(() => document.querySelector('[data-testid="fm-gold-panel"]') === (window as unknown as { __fmGold?: Element | null }).__fmGold)).toBe(true);
  await selectGoldTier(page, 'balanced');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,275');
  await openHash('/formations?civ=Wei&age=4&n=200', { ready: '[data-testid="fm-gold-panel"]' });
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('184 只');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('16 只');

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

test('低兵量坏链分流、省略 n、换搭配/切档、全时代无空节与估算守卫', async ({ page, openHash }) => {
  test.setTimeout(240_000);

  // 非法/越界/空/重复 n 均走顶栏冲突并预览帝王默认 70 人口；省略 n 默认 70 无错
  for (const suffix of ['n=0', 'n=-5', 'n=abc', 'n=1.5', 'n=201', 'n=9999', 'n=', 'n=10&n=20']) {
    await openHash(`/formations?civ=Franks&age=4&${suffix}`, { ready: '[data-testid="fm-invalid-batch-banner"]', viewport: DESKTOP, theme: 'light' });
    await expect(page.getByTestId('fm-invalid-batch-banner')).toContainText('链接参数不符');
    await expect(page.getByTestId('fm-total-food')).toHaveText('2,975');
    await expect(page.getByTestId('fm-total-wood')).toHaveText('1,225');
    await expect(page.getByTestId('fm-total-gold')).toHaveText('2,625');
    await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
    await expect(page.locator('#fm-duel')).toBeDisabled();
    await expect(page.locator('#fm-production-confirm')).toBeDisabled();
    await expect(page.locator('#fm-train-total')).toBeDisabled();
    if (suffix === 'n=0') {
      await page.getByTestId('fm-details-toggle').click();
      await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(1);
      await expect(page.getByTestId('fm-gold-delta-low')).toContainText('无法精确比较');
      await page.getByTestId('fm-reset-batch-link').click();
      await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
      await expect(page.getByTestId('fm-total-input')).toHaveValue('70');
    }
  }
  await openHash('/formations?civ=Franks&age=4', { ready: '[data-testid="fm-total-input"]' });
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-input')).toHaveValue('');
  await expect(page.getByTestId('fm-total-input')).toHaveAttribute('placeholder', '自动');

  // 直达 n=1 换搭配回 70 无提示；切缺金回 70 并提示下限 2
  await openHash('/formations?civ=Franks&age=4&n=1', { ready: '[data-testid="fm-alt-trigger"]' });
  await openLineupModalAndSelect(page, { routeId: 'franks-throwing-axeman-light-cav' });
  await expect(page.getByTestId('fm-total-input')).toHaveValue('70');
  await expect(page.getByTestId('fm-lift-notice')).toHaveCount(0);

  await openHash('/formations?civ=Franks&age=4&n=1', { ready: '[data-testid="fm-gold-panel"]' });
  await selectGoldTier(page, 'low');
  await expect(page.getByTestId('fm-total-input')).toHaveValue('70');
  await expect(page.getByTestId('fm-lift-notice')).toHaveText('新搭配至少需要 2 人口，已按 70 人口显示。');

  // 孟加拉帝王三档、拜占庭封建与阿兹特克城堡候选 n=1 无空标题（后两者直承费用口径）
  for (const routeId of ['bengalis-halberdier-trash-zero-gold', 'bengalis-light-cav-ratha', 'bengalis-elephant-elephant-archer']) {
    await openHash(`/formations?civ=Bengalis&age=4&route=${routeId}&n=1`, { ready: '[data-testid="fm-low-count-price-note"]' });
    await page.getByTestId('fm-details-toggle').click();
    await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
    await expect(page.getByTestId('fm-details-body').locator('h3', { hasText: '单价与配比' })).toHaveCount(0);
    await expect(page.getByTestId('formation-upgrade-cost')).toBeVisible();
    await expect(page.getByTestId('formation-sustain-cost')).toBeVisible();
  }
  for (const path of ['/formations?civ=Byzantines&age=2&n=1', '/formations?civ=Aztecs&age=3&route=aztecs-eagle-skirmisher&n=1']) {
    await openHash(path, { ready: '[data-testid="fm-low-count-price-note"]' });
    await page.getByTestId('fm-details-toggle').click();
    await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
    await expect(page.getByTestId('fm-details-body').locator('h3', { hasText: '单价与配比' })).toHaveCount(0);
    await expect(page.getByTestId('fm-gold-delta-list')).toHaveCount(0);
    await expect(page.getByTestId('formation-basis-note')).toBeVisible();
  }

  // 法兰克封建单兵 1 名 100.0%，age=1 拦截无明细；马普切估算保留单价行并放行 PK/生产、禁核对训练总价
  await openHash('/formations?civ=Franks&age=2&n=1', { ready: '[data-testid="fm-total-prices"]' });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText('100.0%');
  await openHash('/formations?civ=Franks&age=1&n=1', { ready: '[data-testid="formations-invalid-age"]' });
  await expect(page.getByTestId('fm-details-toggle')).toHaveCount(0);

  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold&ctech=1380', { ready: '[data-testid="fm-estimate-note"]' });
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
  await expect(page.locator('#fm-train-total')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toHaveAttribute('href', /2571.*35|359.*35/);
  await expect(page.locator('#fm-production-confirm')).toBeVisible();
  await expect(page.locator('#fm-production-confirm')).toHaveAttribute('href', /techs=.*1380/);
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(1);

  // 三兵种 n=2 跨档原因（土耳其/中国/撒克逊/印度斯坦）与撒克逊常规 1 名
  const totalInput = page.getByTestId('fm-total-input');
  await openHash('/formations?civ=Turks&age=4&route=turks-hussar-handcannon&n=2', { ready: '[data-testid="fm-low-count-price-note"]' });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-unit-price-breakdown')).toHaveCount(0);
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('人口不足，暂不比较');
  await page.getByTestId('fm-fix-total').click();
  await expect(totalInput).toHaveValue('3');
  await expect(page.getByTestId('fm-total-food')).toHaveText('125');
  await expect(page.getByTestId('fm-total-wood')).toHaveText('225');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('275');
  await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText('33.4%');
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('多用 60 金');

  await openHash('/formations?civ=Chinese&age=4&route=china-chu-ko-nu&n=2', { ready: '[data-testid="fm-low-count-price-note"]' });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('无法精确比较');
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('人口不足，暂不比较');
  await selectGoldTier(page, 'low');
  await expect(totalInput).toHaveValue('2');
  await expect(page.getByTestId('fm-lift-notice')).toHaveCount(0);

  await openHash('/formations?civ=Saxons&age=4&route=saxons-halberdier-onager-arbalester&n=2', { ready: '[data-testid="fm-low-count-price-note"]' });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('无法精确比较');
  await expect(page.getByTestId('fm-gold-delta-balanced')).toContainText('无法精确比较');
  await selectGoldTier(page, 'balanced');
  await totalInput.fill('1');
  await expect(totalInput).toHaveValue('1');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText('100.0%');

  await openHash('/formations?civ=Hindustanis&age=4&route=hindustani-handcannon-hussar&n=2', { ready: '[data-testid="fm-unlock-required-note"]' });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('无法精确比较');
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('无法精确比较');
});

test('R4 回归：建筑态恢复解锁后不卸载输入框、刷新与生产页后退后首次编辑不抢焦', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // P1-1: 西班牙 7+5 与哥特 2+2 建筑态取消解锁回填后恢复解锁，280ms 逐键输入 1 -> 0 不断开不失焦
  for (const c of [
    { civ: 'Spanish', route: 'handcannon-halberdier', techId: 47, tech: /化学/, unit: 5, q0: '5:87:7,359:12:5', q1: '5:87:10,359:12:5', vils: '124 名', p1: '5' },
    { civ: 'Goths', route: 'goths-huskarl-halberdier', techId: 16, tech: /无政府/, unit: 761, q0: '761:12:2,359:12:2', q1: '761:12:10,359:12:2', vils: '361 名', p1: '2' },
  ]) {
    await openHash(`/formations?civ=${c.civ}&age=4&route=${c.route}&unlock=${c.techId}&sm=bldg&queue=${c.q0}`, {
      ready: '[data-testid="fm-action-production"]', viewport: { width: 390, height: 844 }, theme: 'light',
    });
    await expect(page.getByTestId('fm-action-production')).toHaveCount(1);
    await page.getByTestId('fm-action-production').click();
    await page.getByRole('checkbox', { name: c.tech }).uncheck();
    await page.getByTestId('production-apply-backfill').click();
    await page.getByTestId(`fm-assume-unlock-${c.techId}`).click();
    await expect(page.getByTestId('fm-backfill-summary')).toBeVisible();
    await expect(page.getByTestId('fm-backfill-summary')).toBeFocused();
    const input = page.getByTestId(`fm-steady-count-${c.unit}`);
    const handle = await input.elementHandle();
    await input.click(); await input.selectText();
    await page.keyboard.press('1'); await page.waitForTimeout(280);
    expect(await handle?.evaluate((el) => el.isConnected && document.activeElement === el)).toBe(true);
    await page.keyboard.press('0');
    await expect(input).toHaveValue('10'); await expect(input).toBeFocused();
    await expect.poll(() => new URL(page.url()).hash.split('?')[1] ? new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('queue') : null).toBe(c.q1);
    await expect(page.getByTestId('fm-steady-villagers')).toContainText(c.vils);
    await page.getByTestId('fm-action-production').click();
    await expect(page.locator('#production-count-0')).toHaveValue('10');
    await expect(page.locator('#production-count-1')).toHaveValue(c.p1);
  }

  // P1-2: 法兰克 5+4 回填后刷新或再进生产页后退，保留摘要时首次编辑 1 -> 280ms -> 0 不抢焦
  for (const mode of ['reload', 'back'] as const) {
    await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
      ready: '[data-testid="fm-action-production"]', viewport: { width: 390, height: 844 }, theme: 'light',
    });
    await page.getByTestId('fm-action-production').click();
    await page.locator('#production-count-0').fill('5');
    await page.locator('#production-count-0').press('Enter');
    await page.getByTestId('production-apply-backfill').click();
    await expect(page.getByTestId('fm-backfill-summary')).toBeVisible();
    await expect(page.getByTestId('fm-backfill-summary')).toBeFocused();
    if (mode === 'reload') await page.reload();
    else {
      await page.getByTestId('fm-action-production').click();
      await expect(page).toHaveURL(/#\/production\?/);
      await page.goBack();
    }
    await expect(page.getByTestId('fm-backfill-summary')).toBeVisible({ timeout: 15_000 });
    const input = page.getByTestId('fm-steady-count-569');
    await input.click(); await input.selectText();
    await page.keyboard.press('1'); await page.waitForTimeout(280);
    await expect(input).toBeFocused();
    await page.keyboard.press('0');
    await expect(input).toHaveValue('10'); await expect(input).toBeFocused();
    await expect.poll(() => new URL(page.url()).hash.split('?')[1] ? new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('queue') : null).toBe('569:101:10,6:87:5');
    await expect(page.getByTestId('fm-steady-villagers')).toContainText('221');
    await page.getByTestId('fm-action-production').click();
    await expect(page.locator('#production-count-0')).toHaveValue('10');
    await expect(page.locator('#production-count-1')).toHaveValue('5');
  }
});

test('统一页头：无贴边间距、H2 层级、帮助开合与窄屏非吸底', async ({ page, openHash }) => {
  const readMetrics = (selector: string) =>
    page.evaluate((sel) => {
      const head = document.querySelector<HTMLElement>('.formations-page header.tool-head')!;
      const h1 = head.querySelector('h1')!, actions = head.querySelector<HTMLElement>('.tool-head-actions')!;
      const first = document.querySelector<HTMLElement>(sel)!, h1Cs = getComputedStyle(h1);
      const h2 = document.querySelector<HTMLElement>('.formations-page .formation-state-copy h2, .formations-page .fm-lineup-title');
      const h2Cs = h2 ? getComputedStyle(h2) : null;
      return {
        h1Size: parseFloat(h1Cs.fontSize), h1Weight: h1Cs.fontWeight,
        h2Size: h2Cs ? parseFloat(h2Cs.fontSize) : 0, h2Weight: h2Cs?.fontWeight ?? '',
        gap: first.getBoundingClientRect().top - head.getBoundingClientRect().bottom,
        actionsPos: getComputedStyle(actions).position, bodyPadBottom: parseFloat(getComputedStyle(document.body).paddingBottom),
        kickerCount: head.querySelectorAll('.ds-kicker').length, overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    }, selector);

  await openHash('/formations', { ready: '.formations-page .fm-lineup-title', viewport: DESKTOP, theme: 'light' });
  let m = await readMetrics('[data-testid="fm-top-controls"]');
  expect([m.h1Size, m.h1Weight, m.h2Size, m.h2Weight, m.kickerCount]).toEqual([40, '800', 26, '700', 0]);
  expect(Math.abs(m.gap - 20)).toBeLessThanOrEqual(0.6);

  const helpBtn = page.getByTestId('fm-help-toggle');
  await helpBtn.press('Enter');
  await expect(helpBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(helpBtn).toBeFocused();
  m = await readMetrics('[data-testid="fm-help-panel"]');
  expect(Math.abs(m.gap - 20)).toBeLessThanOrEqual(0.6);
  await helpBtn.press('Space');
  await expect(helpBtn).toHaveAttribute('aria-expanded', 'false');

  for (const width of [390, 360]) {
    await openHash('/formations?civ=Britons&age=4', { ready: '.formations-page .fm-lineup-title', viewport: { width, height: 844 }, theme: width === 360 ? 'dark' : 'light' });
    m = await readMetrics('[data-testid="fm-top-controls"]');
    expect([m.h1Size, m.h2Size, m.overflow, m.kickerCount]).toEqual([30, 20, false, 0]);
    expect(Math.abs(m.gap - 8)).toBeLessThanOrEqual(0.6);
    expect(m.actionsPos).not.toBe('fixed');
    expect(m.bodyPadBottom).toBeLessThan(100);
    await expect(page.getByTestId('formation-copy-link')).toBeVisible();
  }
});
