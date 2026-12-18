import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test } from './fixtures';
import { expectGoldSliderState, openLineupModalAndSelect, selectGoldTier } from './helpers/formationUi';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

test('魏帝王三档双向切换、金差精确核对与同面板连续挂载', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copiedFormation2340', { configurable: true, value: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (value: string) => {
          copied.push(value);
          return Promise.resolve();
        },
      },
    });
  });

  await openHash('/formations?civ=Wei&age=4', { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'light' });
  await expectGoldSliderState(page, { activeTier: 'high', availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('20 名');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('10 名');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,050');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-balanced')).toContainText('少用 1,075 金');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('少用 2,050 金');

  await page.evaluate(() => {
    (window as unknown as { __fmGoldPanel?: Element | null }).__fmGoldPanel = document.querySelector('[data-testid="fm-gold-panel"]');
  });

  await selectGoldTier(page, 'low');
  await expect(page).toHaveURL(/route=wei-hussar-elite-skirmisher/);
  await expect(page.getByTestId('fm-roster-qty-441')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
  expect(
    await page.evaluate(
      () => document.querySelector('[data-testid="fm-gold-panel"]') === (window as unknown as { __fmGoldPanel?: Element | null }).__fmGoldPanel,
    ),
  ).toBe(true);

  await selectGoldTier(page, 'balanced');
  await expect(page).toHaveURL(/route=wei-heavy-cavalry-elite-skirmisher/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('975');
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');

  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/route=wei-heavy-cavalry-heavy-scorpion/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,050');

  await selectGoldTier(page, 'low');
  await page.getByTestId('formation-copy-link').click();
  const copied = await page.evaluate(() => (window as unknown as { __copiedFormation2340: string[] }).__copiedFormation2340);
  expect(copied.at(-1)).toContain('route=wei-hussar-elite-skirmisher');
  expect(copied.at(-1)).not.toMatch(/[?&](?:k|tier|roster|lock|kind|ec|enemy|act)=/);

  await openHash('/formations?civ=Wei&age=4&n=200', { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-total-input')).toHaveValue('200');
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('133 名');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('67 名');
});

test('法兰克 pick=531 与中国同档多搭配通过「换搭配」切换', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/route=franks-paladin-skirmisher&pick=531/);
  await expect(page).not.toHaveURL(/pick=1(?:&|$)/);
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('游侠＋精锐掷斧兵');
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-531')).toContainText('15 名');
  await selectGoldTier(page, 'balanced');
  await expect(page).toHaveURL(/route=franks-paladin-skirmisher$/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-lineup-title')).toHaveText('游侠＋精锐掷矛手');

  // 中国同档 3 条常规路线通过「换搭配」切换
  await openHash('/formations?civ=Chinese&age=4', { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'light' });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });
  await openLineupModalAndSelect(page, { routeId: 'china-fire-lancer-tower' });
  await expect(page).toHaveURL(/route=china-fire-lancer-tower/);
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });
  await openLineupModalAndSelect(page, { routeId: 'china-arbalest-zero-castle' });
  await expect(page).toHaveURL(/route=china-arbalest-zero-castle/);
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/route=china-cavalier-chu-ko-nu/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,940');
  await selectGoldTier(page, 'low');
  await expect(page).toHaveURL(/route=china-halberdier-skirmisher-zero-gold/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
});

test('土耳其/瞿折罗 natural-gap 与拜占庭未收录两档边界，印加候选零高亮与兵量回退 30', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Turks&age=4', { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'dark' });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['balanced', 'high'] });
  await expect(page.getByTestId('fm-gold-tick-low')).toHaveCount(0);
  await expect(page.getByTestId('fm-gold-gap-note')).toContainText('缺长枪兵、长戟兵和精锐掷矛手');

  await openHash('/formations?civ=Byzantines&age=4&route=byzantines-cataphract', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'dark',
  });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced'] });
  await expect(page.getByTestId('fm-gold-tick-high')).toHaveCount(0);
  await expect(page.getByTestId('fm-gold-gap-note')).toContainText('充裕档暂未收录');
  await selectGoldTier(page, 'low');
  await expect(page).toHaveURL(/route=byzantines-halberdier-skirmisher-zero-gold/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');

  // 印加候选态零高亮、无伪 slider，切回正式档且 n=1 回退 30
  await openHash('/formations?civ=Incas&age=4&route=incas-champi-candidate&n=1', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectGoldSliderState(page, { candidate: true, availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(1);
  await page.getByTestId('fm-gold-tick-low').click();
  await expect(page).toHaveURL(/route=incas-halberdier-slinger-zero-gold/);
  await expect(page).not.toHaveURL(/n=1/);
  await expectGoldSliderState(page, { activeTier: 'low', availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);

  // 马来 n=1 切高金 2 兵种自动抬升回默认 30
  await openHash('/formations?civ=Malay&age=4&route=malay-two-handed-swordsman-sustain&n=1', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/route=malay-elite-elephant-arbalester/);
  await expect(page).not.toHaveURL(/n=1/);
  await expect(page.getByTestId('fm-roster-qty-1134')).toContainText('10 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('20 名');
});

test('17 退役参数静默剥离与真实坏参隔离，非帝王隐藏黄金滑杆且移动端 Axe 零违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/formations?civ=Chinese&age=4&k=2&tier=high&roster=559:10,546:8,331:12&kind=rush&ec=Franks&lock=559:10', {
    ready: '[data-testid="fm-gold-panel"]',
  });
  await expect(page).not.toHaveURL(/[?&](?:k|tier|roster|kind|ec|lock)=/);
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('fm-roster-qty-559')).toContainText('14 名');

  await openHash('/formations?k=2&tier=high&roster=bad&kind=rush&lock=1:2', { ready: '[data-testid="formations-empty"]' });
  await expect(page).toHaveURL(/#\/formations$/);
  await expect(page.getByTestId('formations-invalid-civ')).toHaveCount(0);

  await openHash('/formations?civ=Franks&k=999&tier=bad&n=0', { ready: '[data-testid="fm-invalid-batch-banner"]' });
  await expect(page.getByTestId('fm-invalid-batch-banner')).toBeVisible();
  await expect(page).not.toHaveURL(/[?&](?:k|tier)=/);
  await page.getByTestId('fm-reset-batch-link').click();
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);

  for (const age of [2, 3] as const) {
    await openHash(`/formations?civ=Franks&age=${age}`, {
      ready: '[data-testid="fm-lineup-card"]',
      viewport: MOBILE,
      theme: 'light',
      waitFonts: true,
    });
    await expect(page.getByTestId('fm-gold-panel')).toHaveCount(0);
  }

  await openHash('/formations?civ=Wei&age=4', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: MOBILE,
    theme: 'light',
    waitFonts: true,
  });
  await expect(page.getByTestId('fm-gold-panel')).toBeVisible();
  await applyTheme(page, 'light');
  await expectNoHorizontalOverflow(page, '390px 帝王滑杆无横溢');
  await expectNoWrappedNums(page, '[data-testid="formations-page"]', '390px 帝王滑杆数字不折行');
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
  await expectAxeClean(page, {
    include: '[data-testid="formations-page"]',
    tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    label: '390px 帝王滑杆 Axe',
  });
});
