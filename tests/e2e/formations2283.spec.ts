import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectTouchTargets, test } from './fixtures';
import { expectGoldSliderState, expectSingleSideMixDuelHref, selectGoldTier } from './helpers/formationUi';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

test('唯一单选时代组：三格热区 >= 44×44，切代与一次后退稳定且无违规 role=status', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=36', {
    ready: '#formation-franks-paladin-skirmisher',
    viewport: DESKTOP,
    theme: 'light',
  });

  await expect(page.getByTestId('fm-age-radiogroup')).toHaveCount(1);
  await expect(page.locator('[data-testid="fm-age-radiogroup"] [role="radio"][aria-checked="true"]')).toHaveCount(1);
  await expect(page.getByTestId('fm-tri-age-4')).toHaveAttribute('aria-checked', 'true');
  for (const age of [2, 3, 4] as const) {
    const box = await page.getByTestId(`fm-tri-age-${age}`).boundingBox();
    expect(box?.width ?? 0, `时代 ${age} 宽`).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0, `时代 ${age} 高`).toBeGreaterThanOrEqual(44);
  }

  const before = new URL(page.url()).hash;
  await page.getByTestId('fm-tri-age-3').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3&n=36$/);
  await expect(page.getByTestId('fm-tri-age-3')).toHaveAttribute('aria-checked', 'true');
  await expectSingleSideMixDuelHref(page);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(page.getByTestId('fm-tri-age-4')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
});

test('帝王黄金滑杆：缺档诚实仅排 2 档并关联原因，单标题不重复', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced', 'high'] });
  await expect(page.getByTestId('fm-lineup-title')).toHaveCount(1);
  await selectGoldTier(page, 'low');
  await expect(page).toHaveURL(/route=franks-halberdier-light-cavalry-zero-gold/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');

  await openHash('/formations?civ=Byzantines&age=4&route=byzantines-cataphract', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectGoldSliderState(page, { activeTier: 'balanced', availableTiers: ['low', 'balanced'] });
  await expect(page.getByTestId('fm-gold-tick-high')).toHaveCount(0);
  await expect(page.getByTestId('fm-gold-gap-note')).toContainText('充裕档暂未收录');

  await openHash('/formations?civ=Gurjaras&age=4&route=gurjaras-camel-elephant-archer', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectGoldSliderState(page, { activeTier: 'high', availableTiers: ['balanced', 'high'] });
  await expect(page.getByTestId('fm-gold-tick-low')).toHaveCount(0);
  await expect(page.getByTestId('fm-gold-gap-note')).toContainText('缺金档不可用');
});

test('唯一折叠明细关闭严格 0px，单侧 PK 与巨投排除只写一次', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
    ready: '[data-testid="fm-cost-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });

  await expect(page.locator('#fm-train-total')).toHaveAttribute('href', /mode=train-total/);
  await expect(page.locator('#fm-production-confirm')).toBeVisible();
  expect(await page.locator('#fm-production-confirm').getAttribute('data-production-href')).toContain('rows=');

  await page.getByTestId('fm-total-input').fill('1');
  const copyButton = page.getByTestId('formation-copy-link');
  await expect(copyButton).toBeDisabled();
  const copyHintId = await copyButton.getAttribute('aria-describedby');
  expect(copyHintId).toBeTruthy();
  await expect(page.locator(`[id="${copyHintId}"]`)).toHaveText('当前存在冲突或越界参数，请先更正后再复制链接');
  await page.getByTestId('fm-fix-total').click();
  await expect(copyButton).toBeEnabled();

  const details = page.getByTestId('fm-details-body');
  const toggle = page.getByTestId('fm-details-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(details).toBeHidden();
  const closed = await details.evaluate((el) => ({ height: el.getBoundingClientRect().height, display: getComputedStyle(el).display }));
  expect(closed).toEqual({ height: 0, display: 'none' });

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(details).toBeVisible();
  expect((await details.boundingBox())?.height ?? 0).toBeGreaterThan(44);
  await expect(details).not.toContainText('各训一批');
  await expect(details).not.toContainText('克制关系与实算按当前内置战斗模型估算');
  await toggle.click();
  await expect(details).toBeHidden();
  expect(await details.evaluate((el) => el.getBoundingClientRect().height)).toBe(0);

  // 撒克逊巨投排除只写一次且不带 331
  await openHash('/formations?civ=Saxons&route=saxons-retainer-tower', {
    ready: '#fm-duel',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-trebuchet-note')).toHaveCount(1);
  await expect(page.getByText(/巨型投石机 2 名不支持 PK/)).toHaveCount(1);
  const { href } = await expectSingleSideMixDuelHref(page);
  expect(decodeURIComponent(href)).not.toContain('"uid":"331"');
});

test('三宽双主题零横向溢出、数字不折行、44×44 热区与 Axe 合规', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 800 }]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Franks&age=4', {
        ready: '[data-testid="fm-gold-panel"]',
        viewport,
        theme,
        waitFonts: true,
      });
      await applyTheme(page, theme);
      const label = `${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} .num.nw 零折行`);
      await expectTouchTargets(page, '[data-testid="formations-result"]', `${label} 44px 热区`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      await expectAxeClean(page, {
        include: '[data-testid="formations-page"]',
        tags: [...AXE_TAGS],
        label: `${label} Axe`,
      });
    }
  }
});
