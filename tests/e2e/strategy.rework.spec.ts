/** 竞技场圣物与拍堡纯单方重构全量 E2E（issue 2665：P1-1 / P1-2 / P2-2 / P2-3 / 幽灵红错 / 四宽双主题 Axe）。 */
import AxeBuilder from '@axe-core/playwright';
import { pickEntityOption } from './helpers/entityPicker';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function pickCiv(page: import('@playwright/test').Page, pickerId: string, name: string) {
  await page.locator(`#${pickerId}`).click();
  const input = page.getByPlaceholder('搜索文明（中/英）');
  await input.fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
}

test('single-civ controls, retired opp/legacy keys fail-closed, reset focus & 56/56 matrix', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
  await expect(page.locator('.st-pair-compare')).toHaveCount(0);
  await expect(page.locator('.st-tool-link')).toHaveCount(4);

  await pickCiv(page, 'strategy-civ-self', '亚美尼亚');
  await expect(page).toHaveURL(/civ=Armenians/);
  await expect(page.locator('#strategy-results')).toContainText('牧师战士 2D 标靶对照');
  await expect(page.locator('#strategy-results')).toContainText('通用标靶（以中国代入');

  await pickCiv(page, 'strategy-civ-self', '西班牙');
  await expect(page).toHaveURL(/civ=Spanish/);

  // 4 opp states + legacy keys fail-closed with single role="alert", copy/tools disabled, reset focuses #strategy-civ-self
  for (const qs of [
    'opp=Britons',
    'opp=',
    'opp=Britons&opp=Teutons',
    'ca=2&gift=self&gtra=1&atha=one',
    'topic=castle-drop&opp=Teutons',
  ]) {
    await openRoute(page, `/strategy?map=arena&topic=relics&${qs}`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]'), qs).toHaveCount(1);
    await expect(page.locator('#strategy-results'), qs).toContainText('已暂停');
    await expect(page.getByRole('button', { name: '复制方案' }), qs).toBeDisabled();
    await expect(page.locator('a.st-tool-link'), qs).toHaveCount(0);
  }
  await page.getByRole('button', { name: '恢复默认条件' }).first().click();
  await nextFrames(page, 4);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');

  // Comparison table 56/56 evidence & zero redemption in castle-drop (initial 7 -> expand all 56)
  await openRoute(page, '/strategy?map=arena&topic=castle-drop', '.st-cmp-section', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-tool-link')).toHaveCount(5);
  await expect(page.locator('.st-cmp-section')).not.toContainText('救赎');
  await expect(page.locator('.st-cmp-table tbody tr.st-cmp-row')).toHaveCount(7);
  await page.getByRole('button', { name: /查看全部 56 国/ }).click();
  await expect(page.locator('.st-cmp-table tbody tr.st-cmp-row')).toHaveCount(56);
  await expect(page.locator('.st-cmp-table tbody button[data-civ-ev]')).toHaveCount(56);
});

test('P1-1: atomic gtr/t=506 canonicalization, clipboard/manual copy, conflicts & team metric downgrade', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const [qs, expected, expGold] of [
    ['civ=Hindustanis&t=506', /gtr=1/, '2,823.48 金'],
    ['civ=Hindustanis&t=252,506', /t=252&gtr=1|gtr=1&t=252/, '2,842.59 金'],
    ['civ=Hindustanis&t=506&gtr=1', /gtr=1/, '2,823.48 金'],
  ] as const) {
    await openRoute(page, `/strategy?map=arena&topic=relics&${qs}`, '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page).toHaveURL(expected);
    await expect(page).not.toHaveURL(/506/);
    await expect(page.locator('#strategy-results')).toContainText(expGold);
    await expect(page.locator('#strategy-results')).toContainText('250 食');
    await expect(page.locator('#strategy-results')).toContainText('200 木');
    await page.getByRole('button', { name: '复制方案' }).click();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toBe(page.url());
  }

  // Team metric=straight canonicalizes and keeps downgrade notice once
  await openRoute(page, '/strategy?map=arena&topic=relics&size=2v2&metric=straight', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page).not.toHaveURL(/metric=straight/);
  await expect(page.locator('#strategy-page')).toContainText('团战仅提供可通行距离。');
  await expect(page.locator('#strategy-results')).not.toContainText('墙外余池');

  // Conflicts & duplicates block canonicalization
  for (const bad of ['civ=Hindustanis&t=506&gtr=0', 'civ=Hindustanis&gtr=1&gtr=1']) {
    await openRoute(page, `/strategy?map=arena&topic=relics&${bad}`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]'), bad).toHaveCount(1);
    await expect(page.getByRole('button', { name: '复制方案' }), bad).toBeDisabled();
  }

  // Badkey preserved across atomic toggle & age patch
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Hindustanis&t=252&gtr=1&badkey=1', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '路程、科技与护送' }).click();
  await page.getByRole('button', { name: /大干道/ }).click();
  await expect(page).not.toHaveURL(/gtr=1/);
  await expect(page).toHaveURL(/t=252/);
  await expect(page).toHaveURL(/badkey=1/);
  await page.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '帝王时代' }).click();
  await expect(page).toHaveURL(/age=4/);
  await expect(page).toHaveURL(/badkey=1/);
});

test('manual copy box closes immediately when scheme changes from 3 件 to 4 件', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    });
  });
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '复制方案' }).click();
  await expect(page.getByLabel('方案链接')).toBeVisible();
  await page.getByRole('radiogroup', { name: '抢几件圣物' }).getByRole('radio', { name: '4' }).click();
  await expect(page).toHaveURL(/own=4/);
  await expect(page.getByLabel('方案链接')).toHaveCount(0);
});

test('P1-2: castle-drop 280/440/1904 unverified gate-64 hidden & sn=40 true 0.0s + dciv omitted', async ({ page }) => {
  for (const [civ, su] of [['Spanish', 280], ['Spanish', 440], ['Chinese', 1904]] as const) {
    await openRoute(page, `/strategy?map=arena&topic=castle-drop&civ=${civ}&su=${su}`, '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('#strategy-results'), `${civ} ${su}`).toContainText('未核实');
    await expect(page.locator('.st-cd-gate64-note'), `${civ} ${su}`).toHaveCount(0);
    await expect(page.locator('.st-tool-link[href*="/siege"]'), `${civ} ${su}`).toHaveCount(0);
  }

  await openRoute(page, '/strategy?map=arena&topic=castle-drop&civ=Spanish&su=1258&sn=40', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-cd-breach-pair')).toContainText('0.0 秒');
  await expect(page.locator('.st-cd-gate64-note')).toContainText('实闭门 · 护甲 6/6 · 0.0 秒');
  const siegeHref = await page.locator('.st-tool-link[href*="/siege"]').first().getAttribute('href');
  expect(siegeHref).not.toContain('dciv=');
});

test('P2-2/P2-3/#2645: 4 widths layout, Axe, decimal round-trip, custom echo, folded focus & zero ghost alert', async ({ page }) => {
  // issue 2645 ghost alert fix at 390px via Ctrl+K switch and top tab return (expand custom duration first)
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await page.locator('#st-cond-toggle').click();
  await page.getByRole('button', { name: '自定义' }).click();
  const minInput = page.locator('#relic-minutes');
  await minInput.fill('');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: '全局搜索', exact: true });
  await search.fill('隔墙拍堡');
  await page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场隔墙拍堡与破墙' }).click();
  await expect(page).toHaveURL(/topic=castle-drop/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await pickEntityOption(page, '#st-topic', 'relics');
  await expect(page).toHaveURL(/topic=relics/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.getByRole('group', { name: '出发后观察时长（分钟）' }).getByRole('button', { name: '30 分' })).toHaveAttribute('aria-pressed', 'true');

  // P2-3 decimals & custom unit echoes (legacy min=0.0000001 auto-expands input & keeps banner)
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Hindustanis&min=0.0000001&e=83:2', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#relic-minutes')).toHaveValue('0.0000001');
  await expect(page.locator('.st-relic-legacy-banner')).toContainText('旧链接的计时起点已改变');
  await expect(page).toHaveURL(/min=0\.0000001/);
  await page.getByRole('button', { name: '路程、科技与护送' }).click();
  await expect(page.getByRole('button', { name: '村民' })).toHaveAttribute('aria-pressed', 'true');
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&civ=Spanish&sb=0.0000001&su=38', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '墙外退距、步距与采集科技' }).click();
  await expect(page.locator('#cd-setback')).toHaveValue('0.0000001');
  await expect(page.getByRole('button', { name: '骑士' })).toHaveAttribute('aria-pressed', 'true');

  // Folded error auto-expand & focus targets
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&sb=999', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#cd-setback')).toBeVisible();
  await page.locator('[data-dock-action="primary-nav"]').click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('cd-setback');

  await openRoute(page, '/strategy?map=arena&topic=relics&e=bad', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#relic-escort-group')).toBeVisible();
  await page.locator('[data-dock-action="primary-nav"]').click();
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#relic-escort-group')))).toBe(true);

  // Castle-drop gp=back incremental patch keeps badkey=1 (controls chip) and valid results button clears gp
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&gp=back&badkey=1', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('group', { name: '目标主金朝向' }).getByRole('button', { name: '朝前' }).click();
  await expect(page).not.toHaveURL(/gp=back/);
  await expect(page).toHaveURL(/badkey=1/);
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&gp=back', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '改看朝前主金' }).click();
  await expect(page).not.toHaveURL(/gp=back/);
  await expect(page.locator('#strategy-results')).toContainText('朝前主金射程覆盖判定');

  // 4 widths x 2 themes responsive layout, SVG timeline chart, equiv table, zero overflow & Axe
  for (const [w, h, expPc, expPt] of [
    [360, 800, 2, 1],
    [390, 844, 2, 1],
    [1280, 900, 4, 2],
    [1440, 900, 4, 2],
  ] as const) {
    await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: w, height: h }, waitFonts: true });
    await expect(page.locator('#relic-timeline-chart [role="slider"]')).toBeVisible();
    const cols = await page.evaluate(() => {
      const countCols = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return 0;
        const v = getComputedStyle(el).gridTemplateColumns.trim();
        return v ? v.split(/\s+/).length : 0;
      };
      return {
        pc: countCols('.st-relic-payback-costs'),
        pt: countCols('.st-relic-payback-times'),
      };
    });
    expect(cols, `relics grid@${w}`).toEqual({ pc: expPc, pt: expPt });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `relics-${theme}@${w}`);
      expect((await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze()).violations, `axe relics ${theme}@${w}`).toEqual([]);
    }
  }
});

test.describe('adapter retry', () => {
  test.use({ allowConsoleErrors: true });
  test('adapter load failure shows error banner with working retry button', async ({ page }) => {
    let block = true;
    await page.route(/arenaCastleDropAdapter-.*\.js(\?|$)/, async (route) => {
      if (block) { await route.abort('failed'); return; }
      await route.continue();
    });
    await openRoute(page, '/strategy?map=arena&topic=castle-drop', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('加载失败');
    block = false;
    await page.getByRole('button', { name: '重试' }).click();
    await expect(page.locator('#strategy-results')).toContainText('128.18 秒完工');
  });
});

test('Armenians mixed duel link & Lithuanians knight link land cleanly', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Lithuanians&age=4&own=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const litHref = await page.getByRole('link', { name: /立陶宛骑士对通用标靶/ }).getAttribute('href');
  expect(litHref).toContain('ra=3');
  expect(litHref).toContain('Chinese');
  expect(litHref).not.toContain('rb=');

  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Armenians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const mixLink = page.getByRole('link', { name: '去 PK 复算' }).first();
  await mixLink.click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
});

test('R1 P1-1: switching age keeps prior invalid/conflict/duplicate params blocked', async ({ page }) => {
  for (const qs of [
    'topic=relics&civ=Hindustanis&t=506&gtr=0',
    'topic=relics&civ=Hindustanis&t=506&gtr=1&gtr=1',
    'topic=relics&civ=Hindustanis&t=506&gtr=7',
    'topic=castle-drop&civ=Gurjaras&su=1258',
    'topic=castle-drop&civ=Spanish&ct=99999',
    'topic=castle-drop&civ=Spanish&rt=99999',
  ]) {
    await openRoute(page, `/strategy?map=arena&${qs}`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]'), `${qs} before`).toHaveCount(1);
    await page.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await expect(page, `${qs} age`).toHaveURL(/age=4/);
    await expect(page.locator('.st-banner-bad[role="alert"]'), `${qs} after`).toHaveCount(1);
    await expect(page.locator('#strategy-results'), `${qs} paused`).toContainText('已暂停');
    await expect(page.getByRole('button', { name: '复制方案' }), `${qs} copy`).toBeDisabled();
    await expect(page.locator('a.st-tool-link'), `${qs} links`).toHaveCount(0);
  }
});

test('R1 P1-2 & P2-1..4: carrier click preserves techs, 360 batch table no scroll, notices, raw error echo & Sicilians stone', async ({ page }) => {
  // P1-2: clicking active Monk keeps t=252; Missionary <-> Monk preserves shared Fervor
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Spanish&cu=125&t=252', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('group', { name: '搬运圣物载体' }).getByRole('button', { name: '僧侣' }).click();
  await expect(page).toHaveURL(/t=252/);
  await page.getByRole('group', { name: '搬运圣物载体' }).getByRole('button', { name: '传教士' }).click();
  await expect(page).toHaveURL(/t=252/);
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Spanish&cu=775&t=81,82,252', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('group', { name: '搬运圣物载体' }).getByRole('button', { name: '僧侣' }).click();
  await expect(page).toHaveURL(/t=252/);
  expect(new URLSearchParams((await page.evaluate(() => location.hash)).split('?')[1] ?? '').get('t')).toBe('252');
  await expect(page.locator('.st-controls')).toContainText('已移除当前条件下不可用的己方科技。');

  // P2-2: 360px batch deposit table fits inside container with zero horizontal scroll
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  const batchFit = await page.locator('.st-relic-batch-table').evaluate((tbl) => {
    const wrap = tbl.closest('.st-table-wrap') as HTMLElement | null;
    return { wrapClient: wrap?.clientWidth ?? 0, wrapScroll: wrap?.scrollWidth ?? 0 };
  });
  expect(batchFit.wrapScroll).toBeLessThanOrEqual(batchFit.wrapClient + 1);

  // P2-3: Celts Imperial su=548 -> Castle emits notice; Spanish default -> Gurjaras emits notice
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&civ=Celts&age=4&su=548', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '城堡时代' }).click();
  await expect(page).not.toHaveURL(/su=548/);
  await expect(page.locator('.st-controls')).toContainText('已同步清理不适用条件：攻城单位。');
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&civ=Spanish', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickCiv(page, 'strategy-civ-self', '瞿折罗');
  await expect(page.locator('#strategy-page')).toContainText('已同步清理不适用条件：攻城单位。');

  // P2-4: sb=999 echoes raw value 999; Sicilians shows starting 300 stone & 1,750 denominator
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&sb=999', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#cd-setback')).toHaveValue('999');
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&civ=Sicilians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('起始 300 石');
  await expect(page.locator('#strategy-results')).toContainText('1,750');
});

test.describe('P2-1 missing map chunk', () => {
  test.use({ allowConsoleErrors: true });
  test('shows 暂无法判断 instead of 未覆盖 when arena 1v1 model fails to load', async ({ page }) => {
    await page.route(/mapModel-arena-1v1-.*\.js(\?|$)/, (route) => route.abort('failed'));
    await openRoute(page, '/strategy?map=arena&topic=castle-drop', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('#strategy-results')).toContainText('暂无法判断');
    await expect(page.locator('#strategy-results')).not.toContainText('未覆盖');
    await expect(page.locator('#strategy-results')).toContainText('65.0 秒');
  });
});

test('R2 P1-1: auto-expanded disclosure stays latched during key-by-key edits and preserves clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // 390px sb=999 -> click 修正条件 -> type 0.9 key by key
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&sb=999', '#strategy-page', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await page.getByRole('button', { name: '修正条件' }).click();
  const sbInput = page.locator('#cd-setback');
  await expect(sbInput).toBeFocused();
  await expect(sbInput).toHaveValue('999');
  await sbInput.press('ControlOrMeta+a');
  await page.keyboard.type('0.9');
  await expect(sbInput).toBeFocused();
  await expect(sbInput).toHaveValue('0.9');
  await expect(page).toHaveURL(/sb=0\.9/);
  await expect(page.locator('#strategy-results')).toContainText('9.40 格');
  await expect(page.locator('#strategy-results')).toContainText('未覆盖');
  await page.getByRole('button', { name: '复制', exact: true }).click();
  const sbClip = await page.evaluate(() => navigator.clipboard.readText());
  expect(sbClip).toContain('sb=0.9');

  // 390px sb=999 -> type 12 key by key
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&sb=999', '#strategy-page', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await page.getByRole('button', { name: '修正条件' }).click();
  await expect(page.locator('#cd-setback')).toBeFocused();
  await page.locator('#cd-setback').press('ControlOrMeta+a');
  await page.keyboard.type('12');
  await expect(page.locator('#cd-setback')).toBeFocused();
  await expect(page.locator('#cd-setback')).toHaveValue('12');
  await expect(page).toHaveURL(/sb=12/);

  // 1280px wk=999 -> click 修正条件 -> type 0.625 key by key
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&wk=999', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '修正条件' }).click();
  const wkInput = page.locator('#cd-walk');
  await expect(wkInput).toBeFocused();
  await wkInput.press('ControlOrMeta+a');
  await page.keyboard.type('0.625');
  await expect(wkInput).toBeFocused();
  await expect(wkInput).toHaveValue('0.625');
  await expect(page).toHaveURL(/wk=0\.625/);
  await page.getByRole('button', { name: '复制方案' }).click();
  const wkClip = await page.evaluate(() => navigator.clipboard.readText());
  expect(wkClip).toContain('wk=0.625');
});

test('R2 P1-2 & P2-1: bad t/gtr survive carrier switches; Britons invalid cu=775 fixes in-place', async ({ page }) => {
  const readHashParams = async () => new URLSearchParams((await page.evaluate(() => location.hash)).split('?')[1] ?? '');

  // P1-2a: duplicate t=252&t=252 survives Spanish 775 -> 125
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Spanish&cu=775&t=252&t=252', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.getByRole('group', { name: '搬运圣物载体' }).getByRole('button', { name: '僧侣' }).click();
  expect((await readHashParams()).getAll('t')).toEqual(['252', '252']);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
  await expect(page.locator('a.st-tool-link')).toHaveCount(0);

  // P1-2b: Hindustanis conflict t=506&gtr=0 -> switch civ Spanish -> click Monk keeps conflict blocked
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Hindustanis&t=506&gtr=0', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickCiv(page, 'strategy-civ-self', '西班牙');
  expect((await readHashParams()).get('t')).toBe('506');
  expect((await readHashParams()).get('gtr')).toBe('0');
  await page.getByRole('group', { name: '搬运圣物载体' }).getByRole('button', { name: '僧侣' }).click();
  expect((await readHashParams()).get('t')).toBe('506');
  expect((await readHashParams()).get('gtr')).toBe('0');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
  await expect(page.locator('a.st-tool-link')).toHaveCount(0);

  // P1-2c: invalid gtr=7 survives Spanish 775 -> 125
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Spanish&cu=775&gtr=7', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('group', { name: '搬运圣物载体' }).getByRole('button', { name: '僧侣' }).click();
  expect((await readHashParams()).get('gtr')).toBe('7');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();

  // P2-1: Britons invalid cu=775 with own=4&min=25 fixes in-place by clicking Monk (keeps legacy min=25 & banner)
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Britons&cu=775&own=4&min=25', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.getByRole('group', { name: '搬运圣物载体' }).getByRole('button', { name: '僧侣' }).click();
  const fixed = await readHashParams();
  expect(fixed.has('cu')).toBe(false);
  expect(fixed.get('own')).toBe('4');
  expect(fixed.get('min')).toBe('25');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('.st-relic-legacy-banner')).toBeVisible();
  await expect(page.getByRole('button', { name: '复制方案' })).toBeEnabled();
});

test('issue 2681 relics legacy-min, canonical share copy, decimal guards, hidden repair buttons & edge states', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Legacy min=25 -> shows banner with 3,000 steady estimate, copy outputs canonical dur=25 WITHOUT changing URL or dismissing banner
  await openRoute(page, '/strategy?map=arena&topic=relics&own=4&min=25', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-relic-legacy-banner')).toContainText('min=25');
  await expect(page.locator('.st-relic-legacy-banner')).toContainText('3,000 金');
  await page.getByRole('button', { name: '复制方案' }).click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain('dur=25');
  expect(clip).not.toContain('min=');
  expect(page.url()).toContain('min=25');
  await expect(page.locator('.st-relic-legacy-banner')).toBeVisible();

  // Upgrade atomically deletes min= and writes dur=25
  await page.getByRole('button', { name: /升级为新版链接/ }).click();
  await expect(page).not.toHaveURL(/min=/);
  await expect(page).toHaveURL(/dur=25/);
  await expect(page.locator('.st-relic-legacy-banner')).toHaveCount(0);

  // Dual-key min=30&dur=30 & >12 decimals & 1000000.000000000001 fail-closed
  for (const qs of ['min=30&dur=30', 'dur=0.0000000000001', 'dur=1000000.000000000001']) {
    await openRoute(page, `/strategy?map=arena&topic=relics&${qs}`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]'), qs).toHaveCount(1);
    await expect(page.getByRole('button', { name: '复制方案' }), qs).toBeDisabled();
  }

  // Hidden-branch repair buttons: 4v4 metric=x and Spanish gtr=1
  await openRoute(page, '/strategy?map=arena&topic=relics&size=4v4&metric=x', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#relic-metric-group')).toBeVisible();
  await page.locator('#relic-metric-group').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Spanish&gtr=1', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#relic-gtr-toggle')).toBeVisible();
  await page.locator('#relic-gtr-toggle').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // Zero relics, 1 min, Burgundians 1,711.20 food
  await openRoute(page, '/strategy?map=arena&topic=relics&own=0', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('无圣物收益，无法回本');
  await openRoute(page, '/strategy?map=arena&topic=relics&dur=1', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('14.30 / 100 金');
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Burgundians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('1,711.20 食');
});

test('issue 2681 R1 regressions: delayed map load ResizeObserver, invalid shielding, draft keep, Gantt, dist chart & P2 focus/filter', async ({ page }) => {
  // P1-5: 390px delayed mapModel-arena-1v1 JS -> loading state (not missing-sample), then viewBox converges to ~282px
  let releaseMap!: () => void;
  const mapGate = new Promise<void>((resolve) => { releaseMap = resolve; });
  await page.route(/mapModel-arena-1v1.*\.js/, async (route) => {
    await mapGate;
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/strategy?map=arena&topic=relics', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#strategy-results')).toContainText('正在读取地图样本');
  await expect(page.locator('#strategy-results')).not.toContainText('缺少路程样本');
  await expect(page.getByRole('button', { name: '更改路程' })).toHaveCount(0);
  releaseMap();
  await expect(page.locator('#relic-timeline-chart svg.st-chart-svg')).toBeVisible();
  await page.waitForFunction(() => {
    const svg = document.querySelector('#relic-timeline-chart svg.st-chart-svg');
    if (!svg) return false;
    const vb = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
    return vb.length === 4 && (vb[2] ?? 999) < 400;
  });
  const vbWidth = await page.evaluate(() => Number((document.querySelector('#relic-timeline-chart svg.st-chart-svg')?.getAttribute('viewBox') ?? '').split(/\s+/)[2]));
  expect(vbWidth).toBeGreaterThan(200);
  expect(vbWidth).toBeLessThan(380);
  await page.unroute(/mapModel-arena-1v1.*\.js/);

  // P2-1: 360px comparison table hidden thead has zero tabbable sort buttons
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.locator('.st-cmp-table thead button')).toHaveCount(0);

  // P1-4: relics custom P10-P90 physical distance chart replaces old 4-card grid
  await expect(page.locator('.st-relic-dist-chart')).toBeVisible();
  await expect(page.locator('.st-relic-dist-band')).toHaveCount(3);
  await expect(page.locator('.st-relic-dist-p50')).toHaveCount(3);
  await expect(page.locator('.st-physical-grid')).toHaveCount(0);

  // P1-3: cold open min=25&dur=25 focuses #st-banner-reset (P2-1), preserves '25' input, and shields goldAtObs in table
  await openRoute(page, '/strategy?map=arena&topic=relics&min=25&dur=25', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#relic-minutes')).toHaveValue('25');
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('st-banner-reset');
  await expect(page.locator('#strategy-civ-matrix')).not.toContainText('2,605.82 金');

  // P1-3: local invalid draft '−2' survives unrelated own=4 change
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '自定义' }).click();
  await page.locator('#relic-minutes').fill('−2');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await page.getByRole('radiogroup', { name: '抢几件圣物' }).getByRole('radio', { name: '4' }).click();
  await expect(page).toHaveURL(/own=4/);
  await expect(page.locator('#relic-minutes')).toHaveValue('−2');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);

  // P2-1: keyboard Enter on legacy-min upgrade moves focus off BODY
  await openRoute(page, '/strategy?map=arena&topic=relics&min=25', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const upgBtn = page.getByRole('button', { name: /升级为新版链接/ });
  await upgBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.st-relic-legacy-banner')).toHaveCount(0);
  await nextFrames(page, 2);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');

  // P1-3: castle-drop b=999, fast-imperial ar=45, anti-fi breach bn=21 shield dependent numbers
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&b=999', '#strategy-civ-matrix', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-civ-matrix')).not.toContainText('128.18 秒');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('施工村民待修正');

  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians&ar=45', '#strategy-civ-matrix', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-fi-gantt')).toBeVisible();
  await expect(page.locator('#strategy-civ-matrix')).toContainText('靶场数待修正');
  await expect(page.locator('#strategy-civ-matrix')).not.toContainText('3,725 金');

  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&plan=breach&bn=21', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-answer-headline')).not.toContainText('16:52.3');
  await expect(page.locator('.st-answer-headline')).toContainText('—');

  // P2-2: raid knight filter -> switch breach resets cleanly to 56/56
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&civ=Huns&plan=raid', '#strategy-civ-matrix', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '骑士系', exact: true }).click();
  await expect(page.locator('.st-matrix-status')).toContainText('40 / 56 国');
  await page.locator('#afi-plan').getByRole('button', { name: '快速破墙' }).click();
  await expect(page.locator('.st-matrix-status')).toContainText('56 / 56 国');

  // P2-4: desktop default relics payback marker label sits strictly above curve segment (zero vertical overlap)
  await openRoute(page, '/strategy?map=arena&topic=relics', '#relic-timeline-chart', { viewport: { width: 1440, height: 1024 }, waitFonts: true });
  const labelClear = await page.evaluate(() => {
    const lbl = document.querySelector('#relic-timeline-chart .st-chart-mk-label');
    const dot = document.querySelector('#relic-timeline-chart .st-chart-marker');
    if (!lbl || !dot) return false;
    const ly = Number(lbl.getAttribute('y') ?? 0);
    const cy = Number(dot.getAttribute('cy') ?? 0);
    return ly < cy - 16;
  });
  expect(labelClear).toBe(true);
});
