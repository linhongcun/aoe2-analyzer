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
  if ((await gate.count()) === 0) return false;
  await expect(gate).toBeVisible();
  await expect(page.locator('#fm-production-confirm')).toHaveCount(0);
  await expect(page.locator('#fm-duel')).toHaveCount(0);
  const buttons = gate.locator('[data-testid^="fm-assume-unlock-"]');
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    await gate.locator('[data-testid^="fm-assume-unlock-"]').first().click();
  }
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 15_000 });
  return true;
}

/** 读取当前阵容已校验的持续生产目标路径（含 #/production?...）。 */
export async function readConfirmedProductionHref(page: Page): Promise<string> {
  await ensureBatchUnlocked(page);
  const btn = page.locator('#fm-production-confirm');
  await expect(btn).toBeVisible({ timeout: 15_000 });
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
