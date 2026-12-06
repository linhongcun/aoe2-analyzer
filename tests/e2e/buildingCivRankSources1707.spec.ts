import { expect, test, type Locator, type Page } from '@playwright/test';
import { errorsFrom, metric, panel, row, source, target, theme, visualChecks } from './rankSources1707Helpers';

const section = (page: Page) => page.locator('#building-civ-rank');
const search = (rank: Locator, name: string) => rank.locator('#bcr-search').fill(name);

async function linkedWorkspaces(page: Page, touch: boolean) {
  const rank = section(page);
  const activate = async (slot: string) => {
    await page.goto('./#/building/79');
    await search(rank, '拜占庭');
    await rank.scrollIntoViewIfNeeded();
    await expect(rank.locator('.ucr-champs')).toContainText('空驻箭最多');
    const imperial = rank.getByRole('radio', { name: '帝王时代' });
    if ((await imperial.getAttribute('aria-checked')) === 'false') {
      if (touch) await imperial.tap();
      else await imperial.click();
    }
    if (touch) await row(rank, 'Byzantines').getByRole('button', { name: '展开拜占庭明细' }).tap();
    const link = (touch ? panel(rank, 'Byzantines') : row(rank, 'Byzantines')).locator(`[data-bcr-open="${slot}"]`);
    if (touch) await link.tap();
    else await link.click();
  };
  await activate('sim');
  await expect(page).toHaveURL(/building\/79\?tab=sim&civ=Byzantines&age=4&techs=8%2C47%2C54%2C199%2C200%2C201%2C280%2C322%2C608/);
  const sim = page.locator('#building-sim');
  await expect(
    sim
      .locator('.simtab tr')
      .filter({ has: page.getByText('生命值', { exact: true }) })
      .locator('td')
      .last(),
  ).toHaveText('1427.91');
  await activate('garrison');
  await expect(page).toHaveURL(/building\/79\?tab=garrison.*civ=Byzantines.*gtechs=47%2C199%2C200%2C201%2C437%2C608/);
  await expect(page.getByTestId('garrison-base')).toHaveText('1');
  await expect(page.locator('.garrison-error')).toHaveCount(0);
  await activate('construction');
  await expect(page).toHaveURL(/construction\?.*building=79.*civ=Byzantines.*age=4.*techs=54/);
  await expect(page.locator('#construction-civ')).toHaveAttribute('data-value', 'Byzantines');
  await expect(page.locator('#construction-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByLabel('施工建筑')).toHaveValue('79');
  await expect(page.getByRole('checkbox', { name: '脚踏起重机' })).toBeChecked();
}

for (const mode of ['light', 'dark'] as const) {
  test(`desktop ${mode}: exact HP only, Georgian negative, keyboard and breakpoint focus`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await theme(page, mode);
    const errors = errorsFrom(page);
    await page.goto('./#/building/79');
    const rank = section(page);
    await search(rank, '拜占庭');
    const life = row(rank, 'Byzantines').getByRole('button', { name: /拜占庭生命来源/ });
    const shell = panel(rank, 'Byzantines');
    const id = await target(life, shell);
    await expect(shell).toBeHidden();
    await expect(shell.locator('td')).toBeEmpty();
    await life.focus();
    await page.keyboard.press('Enter');
    await expect(life).toBeFocused();
    await expect(source(rank)).toContainText('建筑生命 +40%');
    await expect(metric(source(rank), 'hp')).toHaveText(['1020', '1427.91']);
    await visualChecks(page, rank);
    await rank.locator('.ucr-table > thead').getByRole('button', { name: '文明' }).click();
    await expect(life).toHaveAttribute('aria-controls', id);
    await expect(source(rank)).toBeVisible();
    await life.focus();
    await page.setViewportSize({ width: 721, height: 800 });
    await page.setViewportSize({ width: 720, height: 800 });
    const end = row(rank, 'Byzantines').getByRole('button', { name: /拜占庭明细/ });
    await expect(end).toBeFocused();
    await expect(end).toHaveAttribute('aria-controls', id);
    await expect(end).toHaveAttribute('aria-expanded', 'true');
    await page.setViewportSize({ width: 721, height: 800 });
    await expect(life).toBeFocused();
    await expect(shell).toBeHidden();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(life).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(row(rank, 'Byzantines').locator('[data-bcr-open="sim"]')).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 800 });
    await search(rank, '格鲁吉亚');
    const geo = row(rank, 'Georgians');
    await expect(geo.getByText('斯万箭塔（已计入）', { exact: true })).toHaveCount(1);
    await expect(geo.getByText('12', { exact: true })).toBeVisible();
    await expect(geo.locator('[data-rank-trigger]')).toHaveCount(0);
    await expect(panel(rank, 'Georgians')).toHaveCount(0);
    if (mode === 'light') await linkedWorkspaces(page, false);
    expect(errors).toEqual([]);
  });

  test(`touch ${mode}: same row control, castle/imperial split, and real destinations`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      await theme(page, mode);
      const errors = errorsFrom(page);
      await page.goto('./#/building/79');
      const rank = section(page);
      await search(rank, '拜占庭');
      const byz = row(rank, 'Byzantines');
      const end = byz.getByRole('button', { name: /拜占庭明细/ });
      const shell = panel(rank, 'Byzantines');
      const id = await target(end, shell);
      await expect(byz.locator('.ucr-civ-tags button')).toHaveCount(0);
      await end.tap();
      await expect(metric(source(rank), 'hp')).toHaveText(['1020', '1427.91']);
      await expect(shell.locator('.ucr-dl')).toBeVisible();
      await visualChecks(page, rank);
      await rank.getByRole('radio', { name: '城堡时代' }).tap();
      await expect(shell).toBeHidden();
      await expect(end).toHaveAttribute('aria-controls', id);
      await end.tap();
      await expect(source(rank)).toContainText('建筑生命 +30%');
      await expect(metric(source(rank), 'hp')).toHaveText(['1020', '1325.95']);
      await page.setViewportSize({ width: 360, height: 800 });
      await visualChecks(page, rank, false);
      await search(rank, '格鲁吉亚');
      await search(rank, '拜占庭');
      await expect(shell).toBeHidden();
      if (mode === 'dark') await linkedWorkspaces(page, true);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
