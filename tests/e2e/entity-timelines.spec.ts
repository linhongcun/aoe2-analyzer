import { expect, expectNoHorizontalOverflow, test } from './fixtures';

const FORBIDDEN = ['依据与原文', '日期未登记', '版本未登记', '处理完成不代表事实已核实', '社区事实未核实', '查看完整历史', '旧记录：'];

test('按需单分片拉取（文明/单位/建筑互不串包）、键盘展开收起与共享单位切页复位（#1643）', async ({ page, openHash }) => {
  const shardUrls: string[] = [];
  page.on('request', (req) => {
    if (/(?:civs|units|buildings)-[^/]+\.json|civ-updates/i.test(req.url())) shardUrls.push(req.url());
  });

  // 文明分片（中国）
  await openHash('/civ/Chinese', { ready: '[data-testid="civ-patches"]', viewport: { width: 1280, height: 900 } });
  const civSec = page.getByTestId('civ-patches');
  await expect(civSec.locator('.et-group')).toHaveCount(3);
  await expect(civSec.locator('.et-entry')).toHaveCount(7);
  expect(shardUrls.some((u) => /civs-[^/]+\.json/.test(u))).toBe(true);
  expect(shardUrls.some((u) => /(?:units|buildings)-[^/]+\.json|civ-updates/.test(u))).toBe(false);

  const civToggle = civSec.locator('.et-toggle');
  await civToggle.focus();
  await page.keyboard.press('Enter');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(civSec.locator('.et-group')).toHaveCount(11);
  await expect(civSec.locator('.et-entry')).toHaveCount(26);
  await page.keyboard.press('Space');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(civSec.locator('.et-group')).toHaveCount(3);

  const civText = await civSec.innerText();
  for (const bad of FORBIDDEN) expect(civText).not.toContain(bad);

  // 单位分片：共享页（钦察 1231）、同源切换重置（1225 -> 1252）与 1:1（38）无共享提示
  shardUrls.length = 0;
  await openHash('/unit/1231', { ready: '#unit-history' });
  const unitSec = page.locator('#unit-history');
  await expect(unitSec.getByTestId('et-shared-note')).toBeVisible();
  expect(shardUrls.some((u) => /units-[^/]+\.json/.test(u))).toBe(true);
  expect(shardUrls.some((u) => /(?:civs|buildings)-[^/]+\.json/.test(u))).toBe(false);

  await openHash('/unit/1225', { ready: '#unit-history .et-toggle' });
  await unitSec.locator('.et-toggle').click();
  await expect(unitSec.locator('.et-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => {
    window.location.hash = '/unit/1252';
  });
  await expect(unitSec.locator('.et-toggle')).toHaveAttribute('aria-expanded', 'false');

  await openHash('/unit/38', { ready: '#unit-history .et-group' });
  await expect(unitSec.getByTestId('et-shared-note')).toHaveCount(0);

  // 建筑分片（瞭望箭塔 79）
  shardUrls.length = 0;
  await openHash('/building/79', { ready: '#building-history .et-group' });
  const bldSec = page.locator('#building-history');
  await expect(bldSec).toContainText('成王败寇');
  await bldSec.locator('.et-toggle').click();
  await expect(bldSec.locator('.et-group')).toHaveCount(9);
  expect(shardUrls.some((u) => /buildings-[^/]+\.json/.test(u))).toBe(true);
  expect(shardUrls.some((u) => /(?:civs|units)-[^/]+\.json/.test(u))).toBe(false);
});

test('无日志空态、版本标签外链（#1930）、前缀精简（#1806）与单一更新日志标题（#952）', async ({ page, openHash }) => {
  // 空态（丹麦人 + 辽刀共享无日志）
  await openHash('/civ/Danes', { ready: '[data-testid="civ-patches"] [data-testid="et-empty"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('civ-patches').getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await openHash('/unit/1920', { ready: '#unit-history [data-testid="et-empty"]' });
  await expect(page.locator('#unit-history').getByTestId('et-shared-note')).toHaveCount(0);

  // 村民 83 含官方版本外链标签；科技页无更新历史区块
  await openHash('/unit/83', { ready: '#unit-history .et-group' });
  const unitHist = page.locator('#unit-history');
  const toggle = unitHist.locator('.et-toggle');
  if (await toggle.count()) await toggle.click();
  const versionLinks = unitHist.locator('a.et-vtag.is-link');
  expect(await versionLinks.count()).toBeGreaterThanOrEqual(1);
  await expect(versionLinks.first()).toHaveAttribute('href', /^https:\/\/www\.ageofempires\.com\/news\//);
  await expectNoHorizontalOverflow(page);

  await openHash('/tech/22', { ready: '#tech h1' });
  await expect(page.locator('#tech')).not.toContainText('更新日志');
});

test.describe('时间线分片失败重试恢复（允许预期 500 控制台错误）', () => {
  test.use({ allowConsoleErrors: true });

  test('建筑分片首次 500 展示错误重试，点击重试后成功渲染', async ({ page, openHash }) => {
    let attempt = 0;
    await page.route(/\/assets\/buildings-[^/]+\.json/, async (route) => {
      attempt += 1;
      if (attempt === 1) return route.fulfill({ status: 500, body: 'error' });
      return route.continue();
    });
    await openHash('/building/79', { ready: '#building-history' });
    const bldSec = page.locator('#building-history');
    const retry = bldSec.getByRole('button', { name: /重试/ });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(bldSec.locator('.et-group').first()).toBeVisible();
  });
});
