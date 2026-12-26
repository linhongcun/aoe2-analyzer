/** PR 2652 R1 复核返修全量 E2E 回归（issue 2644：7 P1 + 1 P2 + 默认圣物手机浅深 Axe）。 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function pickCiv(page: import('@playwright/test').Page, pickerId: string, name: string) {
  await page.locator(`#${pickerId}`).click();
  const input = page.getByPlaceholder('搜索文明（中/英）');
  await input.fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
}

test('P1-1: atomic civ switching updates URL and results on first click for both sides and matrix', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });

  await pickCiv(page, 'strategy-civ-self', '亚美尼亚');
  await expect(page).toHaveURL(/civ=Armenians/);
  await expect(page.locator('#strategy-civ-self')).toContainText('亚美尼亚');
  await expect(page.locator('.st-banner-bad')).toHaveCount(0);
  await expect(page.locator('#strategy-results')).toContainText('牧师战士');

  await pickCiv(page, 'strategy-civ-self', '法兰克');
  await expect(page).toHaveURL(/civ=Franks/);
  await expect(page.locator('#strategy-civ-self')).toContainText('法兰克');

  await pickCiv(page, 'strategy-civ-opp', '匈奴');
  await expect(page).toHaveURL(/opp=Huns/);
  await expect(page.locator('#strategy-civ-opp')).toContainText('匈奴');

  await page.getByRole('button', { name: '将西班牙设为己方' }).click();
  await expect(page).toHaveURL(/civ=Spanish/);
  await expect(page.locator('#strategy-civ-self')).toContainText('西班牙');
});

test('P1-2: invalid params and unselected Armenian mirror fail closed without misleading numbers', async ({ page }) => {
  for (const url of [
    '/strategy?atha=one',
    '/strategy?opp=Huns&age=3&ath=one',
    '/strategy?age=1&ta=99999&ea=99999:20',
    '/strategy?own=6',
    '/strategy?topic=castle-drop&task=food&wk=11',
  ]) {
    await openRoute(page, url, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]'), url).toContainText('部分条件无效');
    await expect(page.locator('#strategy-results'), url).toContainText('已暂停');
    await expect(page.locator('#strategy-results'), url).not.toContainText('309.41');
    await expect(page.locator('#strategy-results'), url).not.toContainText('多 900 金');
    await expect(page.getByRole('button', { name: '复制方案' }), url).toBeDisabled();
  }

  // Armenian mirror unselected pauses KPI AND investment/payback
  await openRoute(page, '/strategy?civ=Armenians&opp=Armenians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('请选择赠送圣物归属后再计算');
  await expect(page.locator('#strategy-results')).not.toContainText('2.14 分');
});

test('P1-3, P1-4, P1-5, P1-6 & P2: discounts, mirror PK/food, controls, su=280, topic state memory, evidence values', async ({ page }) => {
  // P1-3 Burmese Fervor 170G / 1.89m
  await openRoute(page, '/strategy?civ=Burmese&ta=252', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('170 金');
  await expect(page.locator('#strategy-results')).toContainText('1.89 分');

  // P2 concrete evidence disclosure (Burmese discount)
  await page.getByRole('button', { name: 'A 抢点与生存' }).click();
  await page.getByRole('button', { name: '查看缅甸依据' }).click();
  await expect(page.locator('.st-evidence-dl')).toContainText('70 金');
  await expect(page.locator('.st-evidence-dl')).toContainText('237.5 金');

  // P1-4 Lithuanians mirror PK passes BOTH ra=3 & rb=2
  await openRoute(page, '/strategy?civ=Lithuanians&opp=Lithuanians&age=4&own=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('己方（立陶宛）');
  await expect(page.locator('#strategy-results')).toContainText('对手（立陶宛）');
  const pkHref = await page.locator('.st-tool-link', { hasText: '单位 PK' }).getAttribute('href');
  expect(pkHref).toContain('ra=3');
  expect(pkHref).toContain('rb=2');

  // P1-4 Burgundians mirror shows both sides food
  await openRoute(page, '/strategy?civ=Burgundians&opp=Burgundians&own=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('1,800 食');
  await expect(page.locator('#strategy-results')).toContainText('1,200 食');

  // P1-5 relics escort controls & 1/2 payback table
  await page.getByRole('button', { name: '路程、科技与护送' }).click();
  await expect(page.getByRole('group', { name: '己方护送' })).toBeVisible();
  await expect(page.locator('#strategy-results')).toContainText('己方 1 人');
  await expect(page.locator('#strategy-results')).toContainText('己方 2 人');

  // P1-6 topic switch preserves 4:1
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '4:1' }).click();
  await expect(page).toHaveURL(/own=4/);
  await page.getByRole('button', { name: '隔墙拍堡破墙' }).click();
  await expect(page).toHaveURL(/topic=castle-drop/);
  await page.getByRole('button', { name: '墙外圣物争夺' }).click();
  await expect(page).toHaveURL(/own=4/);
  await expect(page.locator('#strategy-results')).toContainText('2,700 金');

  // P1-5 castle-drop ct controls & su=280 cost/travel retained
  await openRoute(page, '/strategy?topic=castle-drop&su=280', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '墙外退距、步距与采集科技' }).click();
  await expect(page.getByRole('group', { name: '采集、施工与移速科技' })).toBeVisible();
  await expect(page.locator('#strategy-results')).toContainText('160 木');
  await expect(page.locator('#strategy-results')).toContainText('135 金');
  await expect(page.locator('#strategy-results')).toContainText('未核实');
});

test('P1-7: default relics mobile 360x800 and 390x844 pass full Axe WCAG 2.1 AA with zero card overflow', async ({ page }) => {
  for (const vp of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: vp, waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `relics-${theme}@${vp.width}`);

      const cellOverflows = await page.locator('.st-phys-cell').evaluateAll((els) =>
        els.map((el) => Math.max(0, el.scrollWidth - el.clientWidth)),
      );
      expect(cellOverflows, `phys-cell overflow ${theme}@${vp.width}`).toEqual([0, 0, 0, 0]);

      const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
      expect(axe.violations, `default relics axe ${theme}@${vp.width}`).toEqual([]);
    }
  }
});
