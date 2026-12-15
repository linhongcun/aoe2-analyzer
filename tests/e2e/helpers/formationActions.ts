import { expect, type Page } from '@playwright/test';

/** 计算给定总兵量下各行的基准整数配比字符串（原行序均分，余数顺次补 1）。 */
export function expectedBaselineQtys(rowCount: number, total = 30): string[] {
  if (rowCount <= 0) return [];
  const base = Math.floor(total / rowCount);
  const extra = total % rowCount;
  return Array.from({ length: rowCount }, (_, idx) => String(base + (idx < extra ? 1 : 0)));
}

/** 若当前路线处于付费解锁门控态，先断言阻断，再点选「假设已研究{科技名}」解锁。 */
export async function ensureBatchUnlocked(page: Page): Promise<boolean> {
  const gate = page.getByTestId('fm-unlock-gate-card');
  await page
    .waitForFunction(
      () => {
        const gateEl = document.querySelector('[data-testid="fm-unlock-gate-card"]');
        const production = document.querySelector('#fm-production-confirm');
        return Boolean(gateEl) || (production instanceof HTMLButtonElement && !production.disabled);
      },
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => undefined);
  if ((await gate.count()) === 0) return false;
  await expect(gate).toBeVisible();
  await expect(page.locator('#fm-production-confirm')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toBeDisabled();
  const buttons = gate.locator('[data-testid^="fm-assume-unlock-"]');
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    await gate.locator('[data-testid^="fm-assume-unlock-"]').first().click();
  }
  await expect(page.locator('#fm-production-confirm')).toBeEnabled({ timeout: 15_000 });
  return true;
}

/** 读取当前阵容已校验的持续生产目标路径（含 #/production?...）。 */
export async function readConfirmedProductionHref(page: Page): Promise<string> {
  await ensureBatchUnlocked(page);
  const btn = page.locator('#fm-production-confirm');
  await expect(btn).toBeVisible({ timeout: 15_000 });
  await expect(btn).toBeEnabled();
  const href = await btn.getAttribute('data-production-href');
  if (!href) throw new Error('missing data-production-href on #fm-production-confirm');
  return href;
}

/** 经「确认生产建筑」弹层确认并跳转到持续生产页，返回落点 URL 对象。 */
export async function openProductionViaConfirm(page: Page): Promise<URL> {
  await ensureBatchUnlocked(page);
  const trigger = page.locator('#fm-production-confirm');
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const modal = page.getByTestId('fm-production-modal');
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await modal.getByTestId('fm-prod-modal-submit').click();
  await expect(page).toHaveURL(/#\/production\?/, { timeout: 15_000 });
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  const hash = new URL(page.url()).hash;
  const path = hash.startsWith('#') ? hash.slice(1) : hash;
  return new URL(`https://test.local${path}`);
}

/** 核验候选路线唯一分流控件与主卡候选徽标状态。 */
export async function expectCandidateSwitchState(page: Page, candidateRouteId: string, active: boolean): Promise<void> {
  const open = page.getByTestId(`fm-open-candidate-${candidateRouteId}`);
  const back = page.getByTestId('fm-back-to-formal-route');
  const panel = page.getByTestId('formation-route-panel');
  if (active) {
    const singleFormal = (await page.getByTestId('formations-result').getByRole('tab').count()) === 0;
    await expect(open).toHaveCount(0);
    if (singleFormal) {
      await expect(back).toBeVisible();
      await expect(back).toContainText('返回正式路线');
    } else {
      await expect(back).toHaveCount(0);
    }
    await expect(panel.locator('.fm-pill-candidate')).toHaveCount(1);
    await expect(panel.locator('.fm-pill-candidate')).toHaveText('候选路线');
  } else {
    await expect(open).toBeVisible();
    await expect(open).toContainText('候选路线');
    await expect(back).toHaveCount(0);
    await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  }
}

/** 用键盘完成一次候选路线往返，并核验焦点落在等价分流控件上。 */
export async function expectCandidateKeyboardRoundTrip(page: Page, candidateRouteId: string, activePattern: RegExp, formalPattern: RegExp): Promise<void> {
  const open = page.getByTestId(`fm-open-candidate-${candidateRouteId}`);
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(activePattern);
  await expectCandidateSwitchState(page, candidateRouteId, true);
  await expect(page.getByTestId('fm-back-to-formal-route')).toBeFocused({ timeout: 10_000 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(formalPattern);
  await expectCandidateSwitchState(page, candidateRouteId, false);
  await expect(open).toBeFocused({ timeout: 10_000 });
}
