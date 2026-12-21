import { expect, type Locator, type Page } from '@playwright/test';

export type ImperialGoldTierId = 'low' | 'balanced' | 'high';

export function queryFromHref(href: string): URLSearchParams {
  const hashIdx = href.indexOf('#/');
  const route = hashIdx >= 0 ? href.slice(hashIdx + 1) : href;
  const qIdx = route.indexOf('?');
  return new URLSearchParams(qIdx >= 0 ? route.slice(qIdx + 1) : '');
}

/** 断言帝王黄金滑杆的状态、可用刻度与候选态（候选态绝不伪造 role="slider"）。 */
export async function expectGoldSliderState(
  page: Page,
  options: {
    readonly activeTier?: ImperialGoldTierId | null;
    readonly availableTiers?: readonly ImperialGoldTierId[];
    readonly candidate?: boolean;
  } = {},
) {
  await expect(page.getByTestId('fm-gold-panel')).toBeVisible();
  const available = options.availableTiers ?? ['low', 'balanced', 'high'];

  if (options.candidate) {
    await expect(page.getByTestId('fm-gold-slider')).toHaveCount(0);
    await expect(page.getByTestId('fm-gold-track-hit')).toBeVisible();
    await expect(page.getByTestId('fm-gold-candidate-note')).toBeVisible();
    for (const tier of available) {
      await expect(page.getByTestId(`fm-gold-tick-${tier}`)).toHaveAttribute('aria-pressed', 'false');
    }
    return;
  }

  const slider = page.getByTestId('fm-gold-slider');
  await expect(slider).toBeVisible();
  await expect(slider).toHaveAttribute('role', 'slider');
  await expect(slider).toHaveAttribute('aria-valuemin', '1');
  await expect(slider).toHaveAttribute('aria-valuemax', String(available.length));

  if (options.activeTier) {
    const idx = available.indexOf(options.activeTier);
    expect(idx).toBeGreaterThanOrEqual(0);
    await expect(slider).toHaveAttribute('aria-valuenow', String(idx + 1));
    await expect(slider).toHaveAttribute('data-tier', options.activeTier);
    for (const tier of available) {
      await expect(page.getByTestId(`fm-gold-tick-${tier}`)).toHaveAttribute(
        'aria-pressed',
        tier === options.activeTier ? 'true' : 'false',
      );
    }
  }
}

/** 通过点击黄金滑杆刻度切到指定档位。 */
export async function selectGoldTier(page: Page, tierId: ImperialGoldTierId) {
  const tick = page.getByTestId(`fm-gold-tick-${tierId}`);
  await expect(tick).toBeVisible();
  await expect(tick).toBeEnabled();
  await tick.click();
  await expect(page.getByTestId('fm-gold-slider')).toHaveAttribute('data-tier', tierId, { timeout: 10_000 });
}

/** 打开「换搭配」模态框并选择指定路线/pick 组合。 */
export async function openLineupModalAndSelect(page: Page, options: { readonly routeId: string; readonly pick?: string }) {
  const trigger = page.getByTestId('fm-alt-trigger');
  await expect(trigger).toBeVisible();
  await expect(trigger).toBeEnabled();
  await trigger.click();
  const modal = page.getByTestId('fm-alt-modal');
  await expect(modal).toBeVisible();
  const testId = options.pick ? `fm-alt-option-${options.routeId}-${options.pick}` : `fm-alt-option-${options.routeId}`;
  await modal.getByTestId(testId).click();
  await expect(modal).toHaveCount(0);
}

/** 断言 `#fm-duel` 已产出合法单侧混编 PK 链接（带 m=mix 与 ma，且省略 mb）。 */
export async function expectSingleSideMixDuelHref(
  page: Page,
  scope: Locator | Page = page,
): Promise<{ readonly href: string; readonly params: URLSearchParams }> {
  const duel = scope.locator('#fm-duel');
  await expect(duel).toBeVisible({ timeout: 15_000 });
  const href = await duel.getAttribute('href');
  expect(href, '#fm-duel 应为单侧混编链接').toMatch(/^#\/duel\?/);
  const params = new URLSearchParams(href!.slice('#/duel?'.length));
  expect(params.get('m')).toBe('mix');
  expect(params.has('ma')).toBe(true);
  expect(params.has('mb')).toBe(false);
  return { href: href!, params };
}

/** 若当前路线处于付费解锁门控态，先断言阻断，再点选「假设已研究{科技名}」开关解锁。 */
export async function ensureBatchUnlocked(page: Page): Promise<boolean> {
  await page
    .waitForFunction(
      () => {
        const pendingSwitch = document.querySelector('[data-testid^="fm-assume-unlock-"][aria-checked="false"]');
        const production = document.querySelector('#fm-production-confirm');
        return (
          Boolean(pendingSwitch) ||
          (production instanceof HTMLAnchorElement && Boolean(production.getAttribute('href'))) ||
          (production instanceof HTMLButtonElement && !production.disabled)
        );
      },
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => undefined);
  const pending = page.locator('[data-testid^="fm-assume-unlock-"][aria-checked="false"]');
  const count = await pending.count();
  if (count === 0) return false;
  await expect(page.getByTestId('fm-unlock-required-note')).toBeVisible();
  await expect(page.locator('#fm-production-confirm')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toBeDisabled();
  for (let i = 0; i < count; i += 1) {
    await page.locator('[data-testid^="fm-assume-unlock-"][aria-checked="false"]').first().click();
  }
  await expect(page.locator('#fm-production-confirm')).toBeEnabled({ timeout: 15_000 });
  return true;
}

/** 读取已就绪的持续生产链接，或经「确认生产建筑」弹层确认并跳转到持续生产页。 */
export async function readConfirmedProductionHref(page: Page): Promise<string> {
  await ensureBatchUnlocked(page);
  const btn = page.locator('#fm-production-confirm');
  await expect(btn).toBeVisible({ timeout: 15_000 });
  await expect(btn).toBeEnabled();
  const href = (await btn.getAttribute('data-production-href')) ?? (await btn.getAttribute('href'));
  if (!href) throw new Error('missing href on #fm-production-confirm');
  return href.replace(/^#/, '');
}

export async function openProductionViaConfirm(page: Page): Promise<void> {
  const trigger = page.locator('#fm-production-confirm');
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const modal = page.getByTestId('fm-production-modal');
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await modal.getByTestId('fm-prod-modal-submit').click();
  await expect(page).toHaveURL(/#\/production\?/, { timeout: 15_000 });
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
}
