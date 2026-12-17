import { expect, type Locator, type Page } from '@playwright/test';

export type ImperialGoldTierId = 'low' | 'balanced' | 'high';

/** 断言帝王黄金滑杆的状态、可用刻度与候选态（候选态绝不伪造 role="slider"）。 */
export async function expectGoldSliderState(
  page: Page,
  options: {
    readonly activeTier?: ImperialGoldTierId | null;
    readonly availableTiers?: readonly ImperialGoldTierId[];
    readonly candidate?: boolean;
  } = {},
) {
  const panel = page.getByTestId('fm-gold-panel');
  await expect(panel).toBeVisible();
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
export async function openLineupModalAndSelect(
  page: Page,
  options: {
    readonly routeId: string;
    readonly pick?: string;
  },
) {
  const trigger = page.getByTestId('fm-alt-trigger');
  await expect(trigger).toBeVisible();
  await expect(trigger).toBeEnabled();
  await trigger.click();
  const modal = page.getByTestId('fm-alt-modal');
  await expect(modal).toBeVisible();
  const testId = options.pick ? `fm-alt-option-${options.routeId}-${options.pick}` : `fm-alt-option-${options.routeId}`;
  const opt = modal.getByTestId(testId);
  await expect(opt).toBeVisible();
  await opt.click();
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
  const query = href!.slice('#/duel?'.length);
  const params = new URLSearchParams(query);
  expect(params.get('m')).toBe('mix');
  expect(params.has('ma')).toBe(true);
  expect(params.has('mb')).toBe(false);
  return { href: href!, params };
}

/** 断言当前激活阵容行内的单位资料链接、名称与数量行。 */
export async function expectRosterUnitLinks(
  page: Page,
  options: {
    readonly routeId: string;
    readonly civ: string;
    readonly units: readonly (readonly [number, string])[];
  },
) {
  await expect(page.getByTestId('fm-roster-list')).toBeVisible();
  for (const [unitId, zh] of options.units) {
    const link = page.locator(`#formation-${options.routeId}-unit-${unitId}`);
    await expect(link).toHaveAttribute('href', `#/unit/${unitId}?civ=${options.civ}`);
    await expect(link).toContainText(zh);
    await expect(page.getByTestId(`fm-roster-row-${unitId}`)).toBeVisible();
    await expect(page.getByTestId(`fm-roster-qty-${unitId}`)).toContainText('名');
  }
}

/** 断言未选用的方案单位不混入当前阵容行。 */
export async function expectRosterUnitsAbsent(page: Page, unitIds: readonly number[]) {
  for (const unitId of unitIds) await expect(page.getByTestId(`fm-roster-row-${unitId}`)).toHaveCount(0);
}
