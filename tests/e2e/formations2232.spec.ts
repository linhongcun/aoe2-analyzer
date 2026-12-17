import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';
import { expectGoldSliderState, selectGoldTier } from './helpers/formationUi';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

test('法兰克帝王三档主流程：切高金 569+531、核费与单侧 PK 落点及返回保态', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const url = '/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav';
  await openHash(url, { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'light' });

  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/route=franks-paladin-skirmisher&pick=531/);
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-531')).toContainText('15 名');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,500');

  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  await page.locator('#fm-train-total').click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  expect(hashParams(page).get('units')).toBe('569:15,531:15');
  await page.goBack();
  await expect(page).toHaveURL(/route=franks-paladin-skirmisher&pick=531/);
  await expect(page.locator('#fm-train-total')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
  const landed = decodeMixedDuel(hashParams(page));
  expect(landed.errors).toEqual([]);
  expect(landed.bPending).toBe(true);
  expect(landed.input.a.rows).toEqual([
    { uid: '569', qty: '15' },
    { uid: '531', qty: '15' },
  ]);
  await page.locator('#mix-a-qty-0').fill('18');
  await page.locator('#mix-a-qty-0').press('Enter');
  await page.goBack();
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('15 名');
  await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });
});

test('图皮整批余出流程：默认 15+15 核费留余 1 名且单侧 PK 只派 30', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const url = '/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier';
  await openHash(url, { ready: '[data-testid="fm-gold-panel"]', viewport: DESKTOP, theme: 'light' });

  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.getByTestId('fm-roster-qty-2581')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-total-food')).toHaveText('525');
  await expect(page.getByTestId('fm-total-wood')).toHaveText('695');
  await expect(page.getByTestId('fm-total-gold')).toHaveText('360');
  await expect(page.getByTestId('fm-surplus-note')).toContainText('实际交付 31 名');
  await expect(page.getByTestId('fm-surplus-note')).toContainText('多出的 1 名不进入单位 PK');

  await page.locator('#fm-train-total').click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  expect(hashParams(page).get('units')).toBe('2581:15,359:15');
  await page.goBack();

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  const duel = decodeMixedDuel(hashParams(page));
  expect(duel.bPending).toBe(true);
  expect(duel.input.a.rows).toEqual([
    { uid: '2581', qty: '15' },
    { uid: '359', qty: '15' },
  ]);
});

test('撒克逊人巨投例外与生产弹层 replace+push 返回聚焦闭环、穆伊斯卡切训练点与 121 实体提示', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const saxonUrl = '/formations?civ=Saxons&age=4&route=saxons-retainer-tower';
  await openHash(saxonUrl, { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('#fm-duel')).toContainText('仅测野战单位');
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机 2 名不支持 PK');
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('只送 28 名野战单位');

  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  await page.locator('#fm-production-confirm').click();
  const modal = page.getByTestId('fm-production-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('fm-prod-repeat-warn')).toContainText('同一座建筑不能同时生产两行');

  // 全零与 101 越界校验
  await modal.getByTestId('fm-prod-count-2706').fill('0');
  await modal.getByTestId('fm-prod-count-331').fill('0');
  await expect(modal.getByTestId('fm-prod-global-error')).toContainText('全部暂停');
  await expect(modal.getByTestId('fm-prod-modal-submit')).toBeDisabled();

  await modal.getByTestId('fm-prod-count-2706').fill('101');
  await expect(modal.getByTestId('fm-prod-err-2706')).toContainText('0–100');
  await expect(modal.getByTestId('fm-prod-modal-submit')).toBeDisabled();

  // 改为 1/0 暂停巨投并提交 -> 落地 /production -> goBack() 严格验 queue + 回焦 #fm-production-confirm + detailsOpen
  await modal.getByTestId('fm-prod-count-2706').fill('1');
  await modal.getByTestId('fm-prod-count-331').fill('0');
  await expect(modal.getByTestId('fm-prod-paused-331')).toHaveText('暂停');
  await expect(modal.getByTestId('fm-prod-modal-submit')).toBeEnabled();
  await modal.getByTestId('fm-prod-modal-submit').click();

  await expect(page).toHaveURL(/#\/production\?/, { timeout: 15_000 });
  expect(hashParams(page).get('rows')).toBe('2706:82:1,331:82:0');
  await expect(page.getByTestId('production-page')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/queue=2706(?:%3A|:)82(?:%3A|:)1(?:%2C|,)331(?:%3A|:)82(?:%3A|:)0/, { timeout: 10_000 });
  await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('#fm-production-confirm')).toHaveAttribute('data-return-focus', '1');
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  // 再开弹层仍保留 1/0
  await page.locator('#fm-production-confirm').click();
  await expect(page.getByTestId('fm-prod-count-2706')).toHaveValue('1');
  await expect(page.getByTestId('fm-prod-count-331')).toHaveValue('0');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-production-modal')).toHaveCount(0);
  await expect(page.locator('#fm-production-confirm')).toBeFocused();

  // 穆伊斯卡切训练点 12 -> 104
  await openHash('/formations?civ=Muisca&age=4&route=muisca-arbalester-temple-champi', { ready: '#fm-production-confirm' });
  await page.locator('#fm-production-confirm').click();
  const siteSelect = page.getByTestId('fm-prod-site-2587');
  await expect(siteSelect).toBeVisible();
  await siteSelect.selectOption('104');
  await page.getByTestId('fm-prod-modal-submit').click();
  await expect(page).toHaveURL(/#\/production\?/);
  expect(hashParams(page).get('rows')).toContain('2587:104:1');

  // 121 名实体快速解析提示（不改人数）
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=121', {
    ready: '#fm-duel',
  });
  await expect(page.getByTestId('fm-fast-fallback-note')).toHaveText('野战单位超过 120 名，单位 PK 将使用快速解析。');
});

test('付费解锁门控、马普切 1380 估算降级、二类越界与三类坏链恢复、队列错误隔离', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 西班牙火枪手需化学 47：未确认时阻断三去向；点「假设已研究化学」解锁，且 PK ma.techs 不含 47
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier', {
    ready: '[data-testid="fm-unlock-required-note"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.locator('#fm-train-total')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toBeDisabled();
  await expect(page.locator('#fm-production-confirm')).toBeDisabled();
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-queue-unlock-5')).toContainText('需先研究化学');

  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /mode=train-total/);
  await expect(page.locator('#fm-duel')).toHaveAttribute('href', /^#\/duel\?m=mix&/);
  await expect(page.locator('#fm-production-confirm')).toBeEnabled();
  const duelHref = (await page.locator('#fm-duel').getAttribute('href'))!;
  const decoded = decodeMixedDuel(new URLSearchParams(duelHref.split('?')[1]!));
  expect(decoded.bPending).toBe(true);
  expect(decoded.input.a.techs).not.toContain('47');

  // 马普切勾选 1380 布图马普触发估算态
  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold', {
    ready: '[data-testid="fm-cost-tech-1380"]',
  });
  await page.getByTestId('fm-cost-tech-1380').click();
  await expect(page.getByTestId('fm-estimate-note')).toBeVisible();
  await expect(page.locator('#fm-train-total')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toHaveAttribute('href', /^#\/duel\?m=mix&/);
  await expect(page.locator('#fm-production-confirm')).toBeEnabled();

  // 二类原位越界：n=1 触发原位报错（不弹坏链横幅）
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=1', {
    ready: '[data-testid="fm-total-error"]',
  });
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-error')).toContainText('总兵量须为 2–200 的整数');
  await page.getByTestId('fm-fix-total').click();
  await expect(page.getByTestId('fm-total-error')).toHaveCount(0);

  // 三类坏链恢复（非法 n=0）与损坏 queue 独立隔离
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=0', {
    ready: '[data-testid="fm-invalid-batch-banner"]',
  });
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await page.getByTestId('fm-reset-batch-link').click();
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('formation-copy-link')).toBeEnabled();

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&queue=531:82:0,546:101:0', {
    ready: '[data-testid="fm-queue-error"]',
  });
  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /mode=train-total/);
  await expect(page.locator('#fm-production-confirm')).toContainText('重新确认生产建筑');
});

test('1280/390/360 浅深双主题核心态、展开明细与弹层态 Axe WCAG 2A/2AA/2.1A/2.1AA 0 违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const url = '/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=32';
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 844 }]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(url, { ready: '[data-testid="fm-gold-panel"]', viewport, theme, waitFonts: true });
      const detailsToggle = page.getByTestId('fm-details-toggle');
      if ((await detailsToggle.getAttribute('aria-expanded')) !== 'true') await detailsToggle.click();
      await expect(page.getByTestId('fm-details-body')).toBeVisible();
      await applyTheme(page, theme);
      const label = `${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} .num.nw 零折行`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      await expectAxeClean(page, {
        include: '[data-testid="formations-page"]',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `${label} 主态+明细展开 Axe`,
      });

      await detailsToggle.click();
      await expect(page.getByTestId('fm-details-body')).toBeHidden();
      await expect(page.getByTestId('fm-details-body')).toHaveJSProperty('offsetHeight', 0);
      await detailsToggle.click();
      await expect(page.getByTestId('fm-details-body')).toBeVisible();
    }
  }
});
