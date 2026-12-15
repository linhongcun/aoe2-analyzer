import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  test,
  type Page,
} from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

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
    const ageEl = document.querySelector<HTMLElement>('[data-testid^="fm-tri-age-"][aria-current="step"]');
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
      civTop: civRect.top,
      civBottom: civRect.bottom,
      ageTop: ageRect.top,
      ageBottom: ageRect.bottom,
      vh: window.innerHeight,
    };
  });
  expect(check.ok, `${label}: ${JSON.stringify(check)}`).toBe(true);
}

test('文明详情首次与返回再新进均可见文明和时代；来源恢复与直开区分准确', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [DESKTOP, MOBILE]) {
    await openHash('/civ/Franks#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
    const entry = page.getByTestId('civ-tool-formations');
    await entry.scrollIntoViewIfNeeded();
    await entry.click();
    await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
    await expect(page.locator('#formation-franks-feudal-scouts')).toBeVisible({ timeout: 15_000 });
    await expectCivAndAgeInViewport(page, `${viewport.width}px 首次进入`);
    await expect(page.getByTestId('fm-origin-source')).toContainText('来自文明详情 · 法兰克');
    await expect(page.getByTestId('fm-origin-back')).toContainText('返回法兰克详情');
    await expect(page.getByTestId('fm-restore-origin')).toHaveCount(0);
    const originHeight = async () => page.getByTestId('fm-origin-bar').evaluate((el) => el.getBoundingClientRect().height);
    const initialOriginHeight = await originHeight();

    // 改时代并选大类敌情，核对「已修改」「恢复带入」与返回按钮仍指向法兰克
    await page.getByTestId('fm-tri-age-4').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=4$/);
    await expect(page.locator('#formation-franks-paladin-skirmisher')).toBeVisible({ timeout: 15_000 });
    expect(await originHeight(), `${viewport.width}px 首次修改来源条不顶推`).toBeCloseTo(initialOriginHeight, 1);
    await page.getByTestId('fm-quick-kind-rush').click();
    await expect(page).toHaveURL(/kind=rush/);
    expect(await originHeight(), `${viewport.width}px 敌情修改来源条不顶推`).toBeCloseTo(initialOriginHeight, 1);
    await expect(page.getByTestId('fm-origin-modified')).toHaveText('已修改');
    await expect(page.getByTestId('fm-origin-changed')).toHaveCount(0);
    await expect(page.getByTestId('fm-origin-back')).toContainText('返回法兰克详情');

    await page.getByTestId('fm-restore-origin').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
    await expect(page.locator('#formation-franks-feudal-scouts')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('fm-origin-modified')).toHaveCount(0);

    // 返回文明详情并再次新进阵容页，验证仍停在页顶且文明/时代清晰可见
    await page.getByTestId('fm-origin-back').click();
    await expect(page).toHaveURL(/#\/civ\/Franks#more$/);
    await expect(page.getByTestId('civ-tool-formations')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('civ-tool-formations').scrollIntoViewIfNeeded();
    await page.getByTestId('civ-tool-formations').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
    await expect(page.locator('#formation-franks-feudal-scouts')).toBeVisible({ timeout: 15_000 });
    await expectCivAndAgeInViewport(page, `${viewport.width}px 返回后再新进`);
  }

  // 直接打开同地址（新标签页）与刷新均绝不冒领「来自文明详情」
  const directPage = await page.context().newPage();
  await directPage.setViewportSize(DESKTOP);
  await directPage.goto(new URL('#/formations?civ=Franks', page.url()).toString());
  await expect(directPage.locator('#formation-franks-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await expect(directPage.getByTestId('fm-origin-source')).toContainText('链接带入 · 法兰克');
  await expect(directPage.getByTestId('fm-origin-back')).toHaveCount(0);
  await expect(directPage.getByTestId('fm-view-civ-detail')).toContainText('查看法兰克详情');
  await directPage.reload();
  await expect(directPage.locator('#formation-franks-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await expect(directPage.getByTestId('fm-origin-source')).toContainText('链接带入 · 法兰克');
  await expect(directPage.getByTestId('fm-origin-back')).toHaveCount(0);
  await directPage.close();

  // 裸入口无来源条、不代选、无测算
  await openHash('/formations', { ready: '[data-testid="formations-empty"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-origin-bar')).toHaveCount(0);
  await expect(page.locator('#fm-duel')).toHaveCount(0);
  await expect(page.locator('#fm-production-confirm')).toHaveCount(0);
});

test('当前格不重置，真正切代显式告知重置且一次后退可回原条件与折叠态', async ({ page, openHash }) => {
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

  const castleUrl = '/formations?civ=Britons&age=3&ec=Franks&ea=4&enemy=569.6&partner=known';
  await openHash(castleUrl, { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
  const initialHash = new URL(page.url()).hash;
  const initialHistoryLen = await page.evaluate(() => window.history.length);
  const initialDuelHref = await page.locator('#fm-duel').getAttribute('href');
  const initialProdHref = await readConfirmedProductionHref(page);

  await expect(page.getByTestId('fm-tri-age-3')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('[aria-current="step"]')).toHaveCount(1);
  await expect(page.getByTestId('fm-tri-preview-badge-2')).toHaveCount(0);
  await expect(page.getByTestId('fm-tri-preview-toggle-2')).toHaveCount(0);

  const batchToggle = page.getByTestId('fm-batch-cost-toggle');
  const researchToggle = page.getByTestId('fm-cost-notes-toggle');
  if ((await batchToggle.getAttribute('aria-expanded')) !== 'true') await batchToggle.click();
  if ((await researchToggle.getAttribute('aria-expanded')) !== 'true') await researchToggle.click();
  await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();
  await expect(page.getByTestId('fm-cost-notes-body')).toBeVisible();

  // 点击当前时代格是无操作：URL / 历史 / 复制链接 / 双测算链接全不变。
  await page.getByTestId('fm-tri-age-3').click();
  expect(new URL(page.url()).hash).toBe(initialHash);
  expect(await page.evaluate(() => window.history.length)).toBe(initialHistoryLen);
  expect(await page.locator('#fm-duel').getAttribute('href')).toBe(initialDuelHref);
  expect(await readConfirmedProductionHref(page)).toBe(initialProdHref);
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
  await expectAxeClean(page, {
    include: '[data-testid="formations-page"]',
    tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    label: '唯一时代步骤条 Axe WCAG 2A/2AA/2.1A/2.1AA',
  });

  await page.getByTestId('formation-copy-link').click();
  const copied = await page.evaluate(() => (window as unknown as { __copied2231: string[] }).__copied2231);
  expect(copied.at(-1)).toContain('civ=Britons&age=3');

  // 点击另一时代真正切代：重置敌情、播报提示、禁用空对手 PK，生产切至帝王首路。
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons&age=4$/);
  await expect(page.getByTestId('fm-switch-notice')).toContainText('已切换到帝王时代。已重置路线、对手、调整、研究、人数和生产建筑。');
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
  const impProd = await readConfirmedProductionHref(page);
  expect(impProd).toContain('age=4');
  expect(impProd).toContain('492%3A87%3A1');

  // 一次后退回到切代前的跨代敌情条件，并恢复两处折叠态。
  await page.goBack();
  expect(new URL(page.url()).hash).toBe(initialHash);
  await expect(page.locator('#fm-duel')).toBeEnabled();
  await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();
  await expect(page.getByTestId('fm-cost-notes-body')).toBeVisible();
});

test('未知对手不暗填日本/满科，限制在按钮之前可读，快捷大类/示例/只测所见均须主动选用', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  // 法兰克旧具体链：无敌情无日本、无 PK，只留生产
  await openHash('/civ/Franks#formation-franks-throwing-axeman-light-cav', {
    ready: '#formation-franks-throwing-axeman-light-cav',
    viewport: MOBILE,
    theme: 'light',
  });
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(page.getByTestId('fm-empty-duel-hint')).toHaveText('尚未确认对手主力，请先填写敌情。');
  expect(await readConfirmedProductionHref(page)).toContain('rows=531%3A82%3A1%2C546%3A101%3A1');

  // 快捷单击大类卡：仍不自动生成 PK，须主动点「选用这个示例」
  await page.getByTestId('fm-quick-kind-rush').click();
  await expect(page).toHaveURL(/kind=rush/);
  await expect(page.locator('#fm-duel')).toBeDisabled();
  await expect(page.getByTestId('fm-empty-duel-hint')).toHaveText('只知道对手类型。选用具名示例后才能试算。');
  await page.getByTestId('fm-use-example').click();
  await expect(page.locator('#fm-duel')).toBeEnabled();
  const duel = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
  expect(duel.input.a.techs).toEqual([]);
  expect(duel.input.b.techs).toEqual([]);
  await page.getByTestId('fm-remove-example').click();
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();

  // 西西里巨投限制在测算按钮之前可读
  await openHash('/formations?civ=Sicilians&age=4&route=sicilians-serjeant-light-cavalry&kind=skirm&eg=1', {
    ready: '#fm-duel',
    viewport: MOBILE,
    theme: 'light',
  });
  const noteBox = await page.getByTestId('fm-trebuchet-note').boundingBox();
  const duelBox = await page.locator('#fm-duel').boundingBox();
  expect(noteBox && duelBox && noteBox.y + noteBox.height <= duelBox.y + 1).toBe(true);
});

test('PK 与生产原位改数后返回，恢复展开态、滚动位置与可见焦点环', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const turksUrl = '/formations?civ=Turks&age=4&route=turks-hussar-handcannon&ec=Franks&ea=4&enemy=569.6&partner=known&act=330.5.36';
  for (const viewport of [DESKTOP, MOBILE]) {
    await openHash(turksUrl, { ready: '#fm-duel', viewport, theme: 'light' });
    const costToggle = page.getByTestId('fm-cost-notes-toggle');
    if ((await costToggle.getAttribute('aria-expanded')) !== 'true') await costToggle.click();
    await expect(costToggle).toHaveAttribute('aria-expanded', 'true');
    const batchToggle = page.getByTestId('fm-batch-cost-toggle');
    if ((await batchToggle.getAttribute('aria-expanded')) !== 'true') await batchToggle.click();
    await expect(batchToggle).toHaveAttribute('aria-expanded', 'true');

    // 点进混编 PK 并原地改首行数量 10 -> 12（触发 MixedDuel replace 改参），然后浏览器后退
    await page.locator('#fm-duel').scrollIntoViewIfNeeded();
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    const qtyInput = page.locator('#mix-a-qty-0');
    await qtyInput.fill('12');
    await qtyInput.press('Enter');
    await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.rows[0]?.qty).toBe('12');

    await page.goBack();
    await expect(page).toHaveURL(/act=330\.5\.36/, { timeout: 10_000 });
    await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });
    await expect(page.locator('#fm-duel')).toHaveAttribute('data-return-focus', '1');
    await expect(costToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(batchToggle).toHaveAttribute('aria-expanded', 'true');
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
    // 原卡仍为 10 名（测算页改数不回写）
    const restoredDuel = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
    expect(restoredDuel.input.a.rows[0]?.qty).toBe('10');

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
    await expect(page).toHaveURL(/act=330\.5\.36/, { timeout: 10_000 });
    await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
    await expect(page.locator('#fm-production-confirm')).toHaveAttribute('data-return-focus', '1');
    await expect(costToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(batchToggle).toHaveAttribute('aria-expanded', 'true');
  }
});

test('360 / 390 / 1280 浅深双主题 Axe WCAG 2A/2AA/2.1A/2.1AA 0 违规、零横溢、数字不折行与 44×44 热区', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const url = '/formations?civ=Turks&age=4&route=turks-hussar-handcannon&ec=Franks&ea=4&enemy=569.6&partner=known&act=330.5.36';
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 800 }]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(url, { ready: '#fm-duel', viewport, theme, waitFonts: true });
      const helpToggle = page.getByTestId('fm-help-toggle');
      if ((await helpToggle.getAttribute('aria-expanded')) !== 'true') await helpToggle.click();
      const researchToggle = page.getByTestId('fm-cost-notes-toggle');
      if ((await researchToggle.getAttribute('aria-expanded')) !== 'true') await researchToggle.click();
      await expect(page.getByTestId('fm-cost-notes-body')).toBeVisible();
      await expect(researchToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(researchToggle).toHaveAttribute('aria-controls', /cost-notes/);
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
      const tooSmall = await page
        .locator('[data-testid="formations-page"] :is(button, a, input)')
        .evaluateAll((els) =>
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
