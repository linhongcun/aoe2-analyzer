import { expect, type Page } from '@playwright/test';

/** 断言当前无敌情/证据不足时 PK 是带解释的禁用控件，且绝不产出空对手链接。 */
export async function expectNoDirectedDuel(page: Page, scope: ReturnType<Page['getByTestId']> | Page = page) {
  const duel = scope.locator('#fm-duel');
  await expect(duel).toBeDisabled();
  expect(await duel.getAttribute('href')).toBeNull();
}

/** 断言阵容内联搭档/主力方案组：紧凑、无旧方案卡、激活态唯一且使用 aria-pressed。 */
export async function expectInlineChoiceGroup(
  page: Page,
  options: {
    readonly kind: '搭档方案' | '主力方案';
    readonly names: readonly string[];
    readonly selectedIndex?: number;
  },
) {
  const group = page.locator('.fm-choice-inline');
  await expect(group).toBeVisible();
  await expect(group.locator('.fm-choice-inline-label')).toHaveText(options.kind);
  const choices = group.locator('.ux-choice');
  await expect(choices).toHaveCount(options.names.length);
  const selectedIndex = options.selectedIndex ?? 0;
  for (const [index, name] of options.names.entries()) {
    await expect(choices.nth(index)).toContainText(name);
    await expect(choices.nth(index)).toHaveAttribute('aria-pressed', index === selectedIndex ? 'true' : 'false');
  }
  await expect(page.locator('.formation-choice')).toHaveCount(0);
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
    const link = page.locator(`#formation-${options.routeId}-roster-unit-${unitId}`);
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
