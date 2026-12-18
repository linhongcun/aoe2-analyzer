import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { expectSingleSideMixDuelHref } from './helpers/formationUi';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

function queryFromHref(href: string): URLSearchParams {
  const hashIdx = href.indexOf('#/');
  const route = hashIdx >= 0 ? href.slice(hashIdx + 1) : href;
  const qIdx = route.indexOf('?');
  return new URLSearchParams(qIdx >= 0 ? route.slice(qIdx + 1) : '');
}

async function expectCivAndAgeInViewport(page: Page, label: string) {
  const check = await page.evaluate(() => {
    const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const civEl = document.getElementById('formations-civ-picker');
    const ageEl = document.querySelector<HTMLElement>('[data-testid^="fm-tri-age-"][aria-checked="true"]');
    if (!civEl || !ageEl) return { ok: false, reason: 'missing controls' };
    const civRect = civEl.getBoundingClientRect();
    const ageRect = ageEl.getBoundingClientRect();
    return {
      ok:
        civRect.top >= topbarBottom - 1 &&
        civRect.bottom <= window.innerHeight + 1 &&
        ageRect.top >= topbarBottom - 1 &&
        ageRect.top < window.innerHeight - 1 &&
        ageRect.bottom > topbarBottom + 1,
      scrollY: window.scrollY,
      topbarBottom,
    };
  });
  expect(check.ok, `${label}: ${JSON.stringify(check)}`).toBe(true);
}

test('文明详情来路显示返回详情、换国再换回永不恢复与直开显示查看详情', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [DESKTOP, MOBILE]) {
    await openHash('/civ/Franks#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
    const entry = page.getByTestId('civ-tool-formations');
    await entry.scrollIntoViewIfNeeded();
    await entry.click();
    await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
    await expect(page.locator('#formation-franks-paladin-skirmisher')).toBeVisible({ timeout: 15_000 });
    await expectCivAndAgeInViewport(page, `${viewport.width}px 首次进入`);
    await expect(page.getByTestId('fm-origin-bar')).toHaveCount(0);
    await expect(page.getByTestId('fm-back-civ-detail')).toContainText('返回法兰克详情');
    await expect(page.getByTestId('fm-view-civ-detail')).toHaveCount(0);

    // 切时代不破坏文明详情来路返回按钮
    await page.getByTestId('fm-tri-age-2').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=2$/);
    await expect(page.getByTestId('fm-back-civ-detail')).toContainText('返回法兰克详情');

    // 返回文明详情并再次新进阵容页
    await page.getByTestId('fm-back-civ-detail').click();
    await expect(page).toHaveURL(/#\/civ\/Franks#more$/);
    await expect(page.getByTestId('civ-tool-formations')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('civ-tool-formations').scrollIntoViewIfNeeded();
    await page.getByTestId('civ-tool-formations').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
    await expect(page.locator('#formation-franks-paladin-skirmisher')).toBeVisible({ timeout: 15_000 });
    await expectCivAndAgeInViewport(page, `${viewport.width}px 返回后再新进`);

    // 换走到不列颠再换回法兰克：hasChangedCiv 不可逆，不再恢复「返回法兰克详情」
    await pickCiv(page, '#formations-civ-picker', 'Britons');
    await expect(page.getByTestId('fm-view-civ-detail')).toContainText('查看不列颠详情');
    await expect(page.getByTestId('fm-back-civ-detail')).toHaveCount(0);
    await pickCiv(page, '#formations-civ-picker', 'Franks');
    await expect(page.getByTestId('fm-view-civ-detail')).toContainText('查看法兰克详情');
    await expect(page.getByTestId('fm-back-civ-detail')).toHaveCount(0);
  }

  // 直接打开同地址（新标签页）与刷新绝不冒领返回按钮
  const directPage = await page.context().newPage();
  await directPage.setViewportSize(DESKTOP);
  await directPage.goto(new URL('#/formations?civ=Franks', page.url()).toString());
  await expect(directPage.locator('#formation-franks-paladin-skirmisher')).toBeVisible({ timeout: 15_000 });
  await expect(directPage.getByTestId('fm-back-civ-detail')).toHaveCount(0);
  await expect(directPage.getByTestId('fm-view-civ-detail')).toContainText('查看法兰克详情');
  await directPage.reload();
  await expect(directPage.locator('#formation-franks-paladin-skirmisher')).toBeVisible({ timeout: 15_000 });
  await expect(directPage.getByTestId('fm-back-civ-detail')).toHaveCount(0);
  await directPage.close();

  // 裸入口无顶控、无测算
  await openHash('/formations', { ready: '[data-testid="formations-empty"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-top-controls')).toHaveCount(0);
  await expect(page.locator('#fm-duel')).toHaveCount(0);
  await expect(page.locator('#fm-production-confirm')).toHaveCount(0);
});

test('当前时代格点击无操作，真正切代与一次后退完整保态', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copied2231', { configurable: true, value: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  });

  const castleUrl = '/formations?civ=Britons&age=3';
  await openHash(castleUrl, { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
  const initialHash = new URL(page.url()).hash;
  const initialHistoryLen = await page.evaluate(() => window.history.length);
  const initialDuelHref = await page.locator('#fm-duel').getAttribute('href');
  const initialProdHref = await readConfirmedProductionHref(page);

  await expect(page.getByTestId('fm-tri-age-3')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid="fm-age-radiogroup"] [role="radio"][aria-checked="true"]')).toHaveCount(1);

  const detailsToggle = page.getByTestId('fm-details-toggle');
  await detailsToggle.click();
  await expect(page.getByTestId('fm-details-body')).toBeVisible();

  // 点击当前时代格是无操作
  await page.getByTestId('fm-tri-age-3').click();
  expect(new URL(page.url()).hash).toBe(initialHash);
  expect(await page.evaluate(() => window.history.length)).toBe(initialHistoryLen);
  expect(await page.locator('#fm-duel').getAttribute('href')).toBe(initialDuelHref);
  expect(await readConfirmedProductionHref(page)).toBe(initialProdHref);
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);

  await page.getByTestId('formation-copy-link').click();
  const copied = await page.evaluate(() => (window as unknown as { __copied2231: string[] }).__copied2231);
  expect(copied.at(-1)).toContain('civ=Britons&age=3');

  // 切到帝王时代，后退恢复城堡
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4$/);
  await expectSingleSideMixDuelHref(page);
  const impProd = await readConfirmedProductionHref(page);
  expect(impProd).toContain('age=4');
  expect(impProd).toContain('492%3A87%3A1');

  await page.goBack();
  expect(new URL(page.url()).hash).toBe(initialHash);
  await expectSingleSideMixDuelHref(page);
});

test('单侧 PK 与生产原位改数后返回，恢复唯一明细展开态与可见焦点环', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const turksUrl = '/formations?civ=Turks&age=4&route=turks-hussar-handcannon';
  for (const viewport of [DESKTOP, MOBILE]) {
    await openHash(turksUrl, { ready: '#fm-duel', viewport, theme: 'light' });
    const detailsToggle = page.getByTestId('fm-details-toggle');
    if ((await detailsToggle.getAttribute('aria-expanded')) !== 'true') await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');

    // 点进单侧混编 PK 并原地改 A 方首行数量 14 -> 12，然后浏览器后退
    await page.locator('#fm-duel').scrollIntoViewIfNeeded();
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
    const qtyInput = page.locator('#mix-a-qty-0');
    await qtyInput.fill('12');
    await qtyInput.press('Enter');
    await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.rows[0]?.qty).toBe('12');
    expect(hashParams(page).has('mb')).toBe(false);

    await page.goBack();
    await expect(page).toHaveURL(/route=turks-hussar-handcannon/, { timeout: 10_000 });
    await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });
    await expect(page.locator('#fm-duel')).toHaveAttribute('data-return-focus', '1');
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    const restoredDuel = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
    expect(restoredDuel.input.a.rows[0]?.qty).toBe('14');
    expect(restoredDuel.bPending).toBe(true);

    // 失焦即移除 data-return-focus
    await page.getByTestId('fm-help-toggle').focus();
    await expect(page.locator('#fm-duel')).not.toHaveAttribute('data-return-focus', '1');

    // 点进持续生产弹层确认并改座数 1 -> 2 后返回，精确回焦 #fm-production-confirm 且保留展开态
    await openProductionViaConfirm(page);
    const prodCount = page.locator('#production-count-0');
    await prodCount.fill('2');
    await prodCount.press('Enter');
    await expect.poll(() => hashParams(page).get('rows') ?? '').toContain(':2');
    await page.goBack();
    await expect(page).toHaveURL(/route=turks-hussar-handcannon/, { timeout: 10_000 });
    await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
    await expect(page.locator('#fm-production-confirm')).toHaveAttribute('data-return-focus', '1');
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
  }
});

test('360 / 390 / 1280 浅深双主题 Axe WCAG 2A/2AA/2.1A/2.1AA 0 违规、零横溢、数字不折行与 44×44 热区', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const url = '/formations?civ=Turks&age=4&route=turks-hussar-handcannon';
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 800 }]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(url, { ready: '#fm-duel', viewport, theme, waitFonts: true });
      const helpToggle = page.getByTestId('fm-help-toggle');
      if ((await helpToggle.getAttribute('aria-expanded')) !== 'true') await helpToggle.click();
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
        label: `${label} Axe`,
      });
      const tooSmall = await page.locator('[data-testid="formations-result"] :is(button, a, input)').evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44);
          })
          .map((el) => (el.textContent ?? '').trim()),
      );
      expect(tooSmall, `${label} 控件热区 >= 44×44`).toEqual([]);
    }
  }
});
