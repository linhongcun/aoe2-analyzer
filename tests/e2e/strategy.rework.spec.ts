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

test('R2 P1-1..3 & P2-1..3: cross-topic sanitize, unified Grand Trunk Road, Hand Cart prereq, adapter retry, empty draft, manual copy sync', async ({ page }) => {
  // R2 P1-1: Spanish missionary armor -> castle-drop -> Franks -> back to relics drops ta=81,82
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '路程、科技与护送' }).click();
  await page.getByRole('button', { name: '骑兵锁甲' }).click();
  await expect(page).toHaveURL(/ta=81%2C82/);
  await page.getByRole('button', { name: '隔墙拍堡破墙' }).click();
  await pickCiv(page, 'strategy-civ-self', '法兰克');
  await expect(page).toHaveURL(/civ=Franks/);
  await page.getByRole('button', { name: '墙外圣物争夺' }).click();
  await expect(page).not.toHaveURL(/ta=/);
  await expect(page.locator('#strategy-results')).toContainText('175 木 / 100 金');
  await expect(page.locator('#strategy-results')).toContainText('1.11 分');

  // R2 P1-1: Direct URL monk with missionary armor fails closed
  await openRoute(page, '/strategy?civ=Franks&ta=81,82', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('当前载体不适用');
  await expect(page.locator('#strategy-results')).toContainText('已暂停');

  // R2 P1-2: Hindustanis single unified Grand Trunk Road toggle (single cost + +10% gold)
  await openRoute(page, '/strategy?civ=Hindustanis', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '路程、科技与护送' }).click();
  const gtrButtons = page.getByRole('button', { name: /大干道/ });
  await expect(gtrButtons).toHaveCount(1);
  await gtrButtons.click();
  await expect(page).toHaveURL(/gtra=1/);
  await expect(page).not.toHaveURL(/ta=506/);
  await expect(page.locator('#strategy-results')).toContainText('1,170 金');
  await expect(page.locator('#strategy-results')).toContainText('1.01 分');
  await expect(page.locator('#strategy-results')).toContainText('250 食');
  await expect(page.locator('#strategy-results')).toContainText('200 木');

  // R2 P1-3: Castle-drop Hand Cart auto-selects Wheelbarrow & syncs URL/travel/total/forgone
  await openRoute(page, '/strategy?topic=castle-drop', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '墙外退距、步距与采集科技' }).click();
  await page.getByRole('button', { name: '手推车' }).click();
  await expect(page).toHaveURL(/ct=213%2C249/);
  await expect(page.getByRole('button', { name: '独轮推车' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#strategy-results')).toContainText('67.79 秒');
  await expect(page.locator('#strategy-results')).toContainText('113.94 秒');
  await expect(page.locator('#strategy-results')).toContainText('315.46 木');
  await page.getByRole('button', { name: '独轮推车' }).click();
  await expect(page.getByRole('button', { name: '手推车' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page).not.toHaveURL(/ct=/);

  // R2 P2-2: Clearing minutes retains blank draft without submitting min=0
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const minInput = page.locator('#relic-minutes');
  await minInput.fill('');
  await minInput.blur();
  await expect(minInput).toHaveValue('');
  await expect(page).not.toHaveURL(/min=0/);
  await expect(page.locator('#strategy-results')).not.toContainText('双方产金相同');
});

test('R2 P2-3: manual copy box closes immediately when scheme changes from 3:2 to 4:1', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    });
  });
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '复制方案' }).click();
  await expect(page.getByLabel('方案链接')).toBeVisible();
  await page.getByRole('button', { name: '4:1' }).click();
  await expect(page).toHaveURL(/own=4/);
  await expect(page.getByLabel('方案链接')).toHaveCount(0);
});

test.describe('R2 P2-1 adapter retry', () => {
  test.use({ allowConsoleErrors: true });
  test('R2 P2-1: adapter load failure shows error banner with working retry button', async ({ page }) => {
    let block = true;
    await page.route(/arenaCastleDropAdapter-.*\.js(\?|$)/, async (route) => {
      if (block) {
        await route.abort('failed');
        return;
      }
      await route.continue();
    });
    await openRoute(page, '/strategy?map=arena&topic=castle-drop', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('加载失败');
    block = false;
    await page.getByRole('button', { name: '重试' }).click();
    await expect(page.locator('#strategy-results')).toContainText('拍堡时间账');
  });
});

test('R3 P1-1..3 & P2: Saxons 1491, task=none speed, Burgundians 221, blank draft pauses results & reset clears draft', async ({ page }) => {
  // R3 P1-1: Saxons clerical recruitment (1491) works cleanly
  await openRoute(page, '/strategy?civ=Saxons', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '路程、科技与护送' }).click();
  await page.getByRole('button', { name: '神职人员招募' }).click();
  await expect(page).toHaveURL(/ta=1491/);
  await expect(page.locator('.st-banner-bad')).toHaveCount(0);
  await expect(page.locator('#strategy-results')).not.toContainText('已暂停');

  // R3 P1-1: Armenians warrior priest infantry mail armor (74,76) works cleanly
  await openRoute(page, '/strategy?civ=Armenians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const armToggle = page.getByRole('button', { name: '路程、科技与护送' });
  if ((await armToggle.getAttribute('aria-expanded')) !== 'true') await armToggle.click();
  await page.getByRole('button', { name: '步兵锁甲' }).click();
  await expect(page).toHaveURL(/ta=74%2C76/);
  await expect(page.locator('.st-banner-bad')).toHaveCount(0);

  // R3 P1-2: Castle-drop task=none retains Wheelbarrow + Hand Cart speed & construction link
  await openRoute(page, '/strategy?topic=castle-drop&ct=213,249', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '不采集' }).click();
  await expect(page).toHaveURL(/task=none/);
  await expect(page.locator('#strategy-results')).toContainText('67.79 秒');
  await expect(page.locator('#strategy-results')).toContainText('113.94 秒');
  const consHref = await page.locator('.st-tool-link', { hasText: '多人施工' }).getAttribute('href');
  expect(consHref).toContain('techs=213%2C249');

  // R3 P1-3: Burgundians Castle Age Two-Man Saw (221) stays selected with 479.66 wood forgone
  await openRoute(page, '/strategy?topic=castle-drop&civ=Burgundians&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '墙外退距、步距与采集科技' }).click();
  await page.getByRole('button', { name: '双人锯' }).click();
  await expect(page).toHaveURL(/ct=202%2C203%2C221/);
  await expect(page.getByRole('button', { name: '双人锯' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#strategy-results')).toContainText('479.66 木');

  // R3 P2: Blank draft pauses results, disables copy & links, and reset clears blank draft
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const minInput = page.locator('#relic-minutes');
  await minInput.fill('');
  await minInput.blur();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('部分条件无效');
  await expect(page.locator('#strategy-results')).toContainText('已暂停');
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
  await expect(page.locator('a.st-tool-link')).toHaveCount(0);
  await page.getByRole('button', { name: '重置' }).click();
  await expect(minInput).toHaveValue('30');
  await expect(page.locator('.st-banner-bad')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案' })).toBeEnabled();
});
