/**
 * 黑森林 2 专题 + 游牧 2 专题结论先行、纯 SVG 渔船回本曲线、56 国比较表与四宽双主题 Axe E2E（issue 2683）。
 * 独立于 strategy.phase2.spec.ts 存放，避免与阿拉伯专题改版产生争写。
 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const VIEWPORTS = [
  { width: 1440, height: 1024 },
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

const BF_NOMAD_ROUTES = [
  '/strategy?map=black-forest&topic=chokepoint',
  '/strategy?map=black-forest&topic=tree-cut',
  '/strategy?map=nomad&topic=dock-boom',
  '/strategy?map=nomad&topic=close-neighbor',
] as const;

test('chokepoint & tree-cut hero, na/category states, dual baselines, and castle empty actions work', async ({ page }) => {
  // 1) Black Forest chokepoint: Celts hero + Cumans/Goths na + no stone fallback
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('封住 8 格林道要 48.00 秒');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(7);
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '无石墙' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(2);
  await expect(page.locator('#strategy-civ-matrix')).toContainText('不适用（无石墙，改木栅栏）');
  await page.locator('#strategy-civ-matrix tr[data-civ-en="Cumans"] button[data-civ-assign="Cumans"]').click();
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('没有石墙，已改用木栅栏。');
  await expect(page).toHaveURL(/civ=Cumans/);
  await expect(page).toHaveURL(/wall=palisade/);

  // 2) Black Forest tree-cut: castle empty state two actions + fixed Age 4 dual baselines & Huns/Turks na
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Jurchens&age=3', '#strategy-results', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('当前时代没有可用路线。');
  await page.getByRole('button', { name: '切到帝王时代' }).click();
  await expect(page).toHaveURL(/age=4/);
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('重型火箭推车');
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('37.5 秒');

  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Franks&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '改用高棉' }).click();
  await expect(page).toHaveURL(/civ=Khmer/);
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('重弩战象');
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '仅巨投单点' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(2);
  await expect(page.locator('#strategy-civ-matrix')).toContainText('不适用（无面切）');
});

test('dock-boom SVG timeline, Mayans precision, Varangians side-yield, bad min masking & missing-sample focus work', async ({ page }) => {
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Varangians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('附产 +2.17 金/分/船，不抵木耗');
  const slider = page.locator('#dock-timeline-chart [role="slider"]');
  await expect(slider).toHaveCount(1);
  await slider.focus();
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', /经过 20 分/);
  await slider.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', /回本 16\.83 分/);

  // Toggle point-by-point reading table
  await page.locator('#dock-timeline-chart').getByRole('button', { name: '查看逐点读数' }).click();
  await expect(page.locator('#dock-timeline-chart table')).toContainText('第 4 艘下水');

  // Featured 10 civs (incl. Vikings team dock -15%) + Mayans subNote + 4-decimal evidence
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '有渔业/经济加成' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(10);
  const mayanRow = page.locator('#strategy-civ-matrix tr[data-civ-en="Mayans"]');
  await expect(mayanRow).toContainText('快不到 0.01 分');
  await mayanRow.locator('button[data-civ-ev="Mayans"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('16.8280 对 16.8345 分');

  // Invalid min=61 pauses results and blocks copy
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&min=61', '#strategy-page', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('观察时长超出范围');
  await expect(page.locator('#dock-timeline-chart')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /复制/ })).toBeDisabled();

  // Bad fish distance masks comparison payback cells with a single top-level role="alert"
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&fdist=999&fsrc=custom', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-page [role="alert"]')).toHaveCount(1);
  await expect(page.locator('#strategy-civ-matrix .st-cmp-scope-banner')).toContainText('鱼距参数无效');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('不适用（鱼距参数待修正）');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-meta-strip')).not.toContainText('16.83');
});

test('R1 regressions: invalid size masks dock-boom sample table, invalid age masks close-neighbor siege, and cold bad URL preserves raw inputs', async ({ page }) => {
  // P1-1: size=9v9 and duplicate size=2v2&size=3v3 pause sample-dependent dock-boom comparison while keeping 450 wood & 40.00s
  for (const qs of ['size=9v9', 'size=2v2&size=3v3']) {
    await openRoute(page, `/strategy?map=nomad&topic=dock-boom&${qs}`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('#strategy-page [role="alert"]')).toHaveCount(1);
    await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('存在无效条件');
    const cmp = page.locator('#strategy-civ-matrix');
    await expect(cmp).toContainText('规模参数无效');
    await expect(cmp).toContainText('不适用（规模参数待修正）');
    await expect(cmp).toContainText('450');
    await expect(cmp).toContainText('40.00');
    await expect(cmp).not.toContainText('21.63');
    await expect(cmp).not.toContainText('16.83');
    await expect(cmp.getByRole('button', { name: '有渔业/经济加成' })).toHaveCount(0);
    await cmp.locator('input[type="search"]').fill('西班牙');
    const spaEvBtn = cmp.locator('button[data-civ-ev="Spanish"]');
    if ((await spaEvBtn.getAttribute('aria-expanded')) !== 'true') await spaEvBtn.click();
    await expect(cmp.locator('.st-cmp-ev-row')).toBeVisible();
    await expect(cmp.locator('.st-cmp-ev-row')).not.toContainText('16.83');
    await expect(cmp.locator('.st-cmp-ev-row')).not.toContainText('21.63');
  }

  // Valid custom 0-tile distance computes comparison even with invalid size, and clearing size restores full page
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&size=9v9&fdist=0&fsrc=custom', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-civ-matrix')).toContainText('0.00');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-scope-banner')).toHaveCount(0);
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('省回木耗');
  await expect(page.locator('#strategy-civ-matrix')).toContainText('16.83');

  // P1-2: invalid/duplicate age masks close-neighbor siege baselines, condition line & Gurjaras evidence with 1 alert
  for (const qs of ['age=4&civ=Gurjaras', 'age=2&age=3&civ=Gurjaras']) {
    await openRoute(page, `/strategy?map=nomad&topic=close-neighbor&${qs}`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('#strategy-page [role="alert"]')).toHaveCount(1);
    const cmp = page.locator('#strategy-civ-matrix');
    await expect(cmp).toContainText('时代参数无效');
    await expect(cmp.locator('.st-cmp-meta-strip')).toContainText('60.00');
    await expect(cmp.locator('.st-cmp-meta-strip')).toContainText('90.00');
    await expect(cmp.locator('.st-cmp-meta-strip')).not.toContainText('75.0');
    await expect(cmp.locator('.st-cmp-meta-strip')).not.toContainText('78.0');
    await expect(cmp.locator('.st-cmp-meta-strip')).not.toContainText('（城堡）');
    await expect(cmp.locator('tr[data-civ-en="Gurjaras"]')).toContainText('不适用（时代参数待修正）');
    const gurEvBtn = cmp.locator('button[data-civ-ev="Gurjaras"]');
    if ((await gurEvBtn.getAttribute('aria-expanded')) !== 'true') await gurEvBtn.click();
    await expect(cmp.locator('.st-cmp-ev-row')).toBeVisible();
    await expect(cmp.locator('.st-cmp-ev-row')).not.toContainText('57.0');
    await expect(cmp.locator('.st-cmp-ev-row')).toContainText('时代参数待修正，未计入');
  }

  // P2-2: cold-open bad URLs preserve raw invalid input strings instead of fallback defaults
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&w=13&wsrc=custom', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#st-choke-w')).toHaveValue('13');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&boats=13&min=61', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#st-dock-boats')).toHaveValue('13');
  await expect(page.locator('#st-dock-min')).toHaveValue('61');
});

test('dock-boom missing-sample state keeps wood cost, hides slider, and focuses #st-dock-fdist on mobile', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  await page.route(/mapModel-nomad-1v1-.*\.js$/, (route) => route.fulfill({ status: 500, body: 'boom' }));
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('暂时无法计算回本');
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('450 木');
  await expect(page.locator('#dock-timeline-chart [role="slider"]')).toHaveCount(0);
  await page.locator('#strategy-results .st-answer-hero').getByRole('button', { name: '填写水路距离' }).click();
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('st-dock-fdist');
  await ctx.close();
});

test('close-neighbor gap alerts, discrete milestones, Sicilians donjon, and feudal 1/55 siege isolation work', async ({ page }) => {
  // Extreme <18 vs near 18-<25 vs >=25 hidden
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&gap=15&civ=Sicilians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-nm-gap-alert.is-extreme')).toContainText('极近贴脸，间距小于 18 格。');
  await expect(page.locator('#strategy-results')).toContainText('无箭塔，城楼单列。');
  await expect(page.locator('#strategy-civ-matrix tr[data-civ-en="Sicilians"]')).toContainText('城楼 · 单列');

  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&gap=18', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-nm-gap-alert')).toContainText('近邻贴脸，间距小于 25 格。');

  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&gap=25', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-nm-gap-alert')).toHaveCount(0);

  // Feudal age isolates Cumans 75.0s vs 55 na and never leaks castle siege seconds
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&age=2&civ=Spanish', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('封建不可建');
  await expect(page.locator('#strategy-results')).toContainText('封建无攻城器，也不能建城堡。');
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '封建可拆' }).click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-row')).toHaveCount(1);
  await expect(page.locator('#strategy-civ-matrix tr[data-civ-en="Cumans"]')).toContainText('75.0 秒');
  await page.locator('#strategy-civ-matrix input[type="search"]').fill('瞿折罗');
  await page.locator('#strategy-civ-matrix').getByRole('button', { name: '全部' }).click();
  const gurRow = page.locator('#strategy-civ-matrix tr[data-civ-en="Gurjaras"]');
  await expect(gurRow).toContainText('不适用（封建无攻城器）');
  await gurRow.locator('button[data-civ-ev="Gurjaras"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).not.toContainText('57.0 秒');
});

test('issue 2752 facts: Vikings tie-3rd toggle, Byzantines dark HP evidence, Sicilians donjon note, Ethiopians Torsion Engines blast boost', async ({ page }) => {
  // Vikings 1v1 default shows tie-3rd; switching to 2v2 removes tie-3rd while keeping team discount
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&size=1v1&civ=Vikings', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const hero = page.locator('#strategy-results .st-answer-hero');
  await expect(hero).toContainText('黑暗时代起，团队加成让船坞省木 15%，实付 127.5 木。渔船仍为 75 木。4 船回本与马里并列第 3 快。');
  const vikRow = page.locator('#strategy-civ-matrix tr[data-civ-en="Vikings"]');
  await vikRow.locator('button[data-civ-ev="Vikings"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('船坞：维京实付 127.5 木（原价 150 木）');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&size=2v2&civ=Vikings', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(hero).toContainText('黑暗时代起，团队加成让船坞省木 15%，实付 127.5 木。渔船仍为 75 木。');
  await expect(hero).not.toContainText('并列第 3 快');
  await expect(hero).toContainText('15.69 分钟');

  // Sicilians close-neighbor evidence matches 25.00s vs 24.00s
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&size=1v1&civ=Sicilians&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.locator('#strategy-civ-matrix tr[data-civ-en="Sicilians"] button[data-civ-ev="Sicilians"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('8 民建城楼需 25.00 秒，慢于普通箭塔的 24.00 秒');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).not.toContainText('拍城楼与首堡全场最快');

  // Byzantines chokepoint evidence starts from Dark Age without duplicate prefix
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&size=4v4&civ=Byzantines&age=4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.locator('#strategy-civ-matrix tr[data-civ-en="Byzantines"] button[data-civ-ev="Byzantines"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('适用时代：黑暗时代起 · 所有建筑的生命值随时代提高');
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).not.toContainText('黑暗时代起 · 黑暗时代起');

  // Celts Imperial Age has no blastTechBoost tag or 550 duplicate (u.from_ dedup keeps 588)
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&size=4v4&civ=Celts&age=4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const celtBlastCard = page.locator('#strategy-results section[aria-label="帝王推进与远射"]');
  await expect(celtBlastCard).not.toContainText('扭绞机');
  await expect(celtBlastCard).not.toContainText('中型投石车');
  await expect(celtBlastCard).toContainText('重型投石车');
  await expect(celtBlastCard).toContainText('1.50 格');

  // Ethiopians Imperial Age shows Torsion Engines (扭绞机) boosted radii and prereq without 550 duplicate
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&size=4v4&civ=Ethiopians&age=4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const blastCard = page.locator('#strategy-results section[aria-label="帝王推进与远射"]');
  await expect(blastCard).toContainText('重型投石车');
  await expect(blastCard).toContainText('1.95 格');
  await expect(blastCard).toContainText('+0.45 格');
  await expect(blastCard).toContainText('手推炮');
  await expect(blastCard).toContainText('0.95 格');
  await expect(blastCard).toContainText('需扭绞机');
  await expect(blastCard).not.toContainText('中型投石车');
  await expect(blastCard).not.toContainText('扭力机');
  await page.locator('#strategy-civ-matrix tr[data-civ-en="Ethiopians"] button[data-civ-ev="Ethiopians"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('扭绞机（帝王时代）');

  // Castle Age hides boost tag & shows castle splash card
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&size=4v4&civ=Ethiopians&age=3', '#strategy-results', { viewport: { width: 390, height: 844 }, waitFonts: true });
  const castleBlastCard = page.locator('#strategy-results section[aria-label="城堡推进与远射"]');
  await expect(castleBlastCard).toContainText('轻型投石车');
  await expect(castleBlastCard).toContainText('1.00 格');
  await expect(castleBlastCard).not.toContainText('扭绞机');
});

test('issue 2781: BF choke firepower card placement, Tier A highlights, Shu mix round-trip Esc focus, bad param opacity & Gurjaras 360px dark Axe', async ({ page }) => {
  // 1) Koreans Imperial: card directly under hero, 10 tiles / 16 volley / 5.00s
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Koreans&age=4', '#strategy-results', { viewport: { width: 1440, height: 900 }, waitFonts: true });
  const order = await page.locator('#strategy-results > section').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  expect(order.slice(0, 2)).toEqual(['封墙工期与展开面', '帝王推进与远射']);
  const korCard = page.locator('#strategy-results section[aria-label="帝王推进与远射"]');
  await expect(korCard).toContainText('重型火箭推车');
  await expect(korCard).toContainText('10 格');
  await expect(korCard).toContainText('16 发');
  await expect(korCard).toContainText('5.00 秒');
  await expect(korCard).toContainText('需攻城技师、神机箭');

  // 2) Bohemians Imperial: Houfnice replaces BBC (36 deduped)
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Bohemians&age=4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const bohCard = page.locator('#strategy-results section[aria-label="帝王推进与远射"]');
  await expect(bohCard).toContainText('精锐胡斯派战车');
  await expect(bohCard).toContainText('榴弹炮');
  await expect(bohCard).not.toContainText('手推炮');

  // 3) Jurchens Castle: Grenadier 7 tiles / 25% friendly fire / early Siege Engineers
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Jurchens&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const jurCard = page.locator('#strategy-results section[aria-label="城堡推进与远射"]');
  await expect(jurCard).toContainText('掷弹兵');
  await expect(jurCard).toContainText('7 格');
  await expect(jurCard).toContainText('25%');
  await expect(jurCard).toContainText('需攻城技师（城堡起）');

  // 4) Armenians Feudal: no siege firepower message + spearman/pikeman preview
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Armenians&age=2', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const armCard = page.locator('#strategy-results section[aria-label="封建推进与远射"]');
  await expect(armCard).toContainText('封建时代暂无窄口炮火，城堡时代起可用轻型投石车。');
  await expect(armCard).toContainText('长枪兵 ×10');

  // 5) Shu Imperial: identical preview text -> click duel-mix -> pick-B dialog -> Esc restores focus
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Shu&age=4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const shuExpected = '己方 长戟兵 ×16 战车 ×6 中型投石车 ×4 含帝王战斗科技 15 项 固定 4 格窄口，另选 B 方';
  const norm = (s: string) => s.replace(/\s+/gu, ' ').trim();
  const cardFootText = norm((await page.locator('.st-bf-fp-foot .st-bf-mix-preview').textContent()) ?? '');
  const linkLocator = page.locator('#strategy-page a[data-tool-key="duel-mix"]');
  const linkNoteText = norm((await linkLocator.locator('.st-bf-mix-preview').textContent()) ?? '');
  expect(cardFootText).toBe(shuExpected);
  expect(linkNoteText).toBe(shuExpected);
  await linkLocator.click();
  await expect(page.locator('[data-testid="mix-b-pending-banner"]')).toBeVisible();
  expect(page.url()).toContain('tf=c');
  expect(page.url()).not.toContain('mb=');
  const pickBtn = page.locator('[data-testid="mix-b-pending-banner"] button').first();
  await pickBtn.click();
  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(120);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await nextFrames(page, 3);
  expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="mix-b-pending-banner"]') !== null)).toBe(true);

  // 6) Invalid width param at 360px: disabled tool links stay solid opacity:1 with no old preview
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&w=13&wsrc=custom', '#strategy-page', { viewport: { width: 360, height: 800 }, waitFonts: true });
  const disabledMix = page.locator('#strategy-page [data-tool-key="duel-mix"]');
  await expect(disabledMix).toHaveCSS('opacity', '1');
  await expect(page.locator('.st-bf-fp-card')).toHaveCount(0);

  // 7) Gurjaras Imperial 360px dark theme: zero overflow, .num.nw zero wrap, Axe zero violations
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Gurjaras&age=4', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await applyTheme(page, 'dark');
  await nextFrames(page, 2);
  await expectNoHorizontalOverflow(page, 'Gurjaras dark@360');
  const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
  expect(axe.violations, 'Gurjaras dark@360 axe').toEqual([]);

  // 8) R2 regressions: Tatars 16/17/18/19 range evidence, NBSP 发 single-line binding at 360px/390px, and clean unmodeled note split
  const checkExpanded = async (civEn: string, vp: { width: number; height: number }, token: string, mustMatch: RegExp, forbid?: RegExp) => {
    await openRoute(page, `/strategy?map=black-forest&topic=chokepoint&civ=${civEn}&age=4`, '#strategy-civ-matrix', { viewport: vp, waitFonts: true });
    const row = page.locator(`#strategy-civ-matrix tr[data-civ-en="${civEn}"]`);
    const btn = row.locator(`button[data-civ-ev="${civEn}"]`);
    if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
    const evRow = page.locator('#strategy-civ-matrix .st-cmp-ev-row');
    await expect(evRow).toBeVisible();
    await expect(evRow).toContainText(mustMatch);
    if (forbid) await expect(evRow).not.toContainText(forbid);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await nextFrames(page, 2);
      const splitLines = await evRow.evaluate((root, target) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          const text = node.textContent ?? '';
          const idx = text.indexOf(target);
          if (idx < 0) continue;
          const rg = document.createRange();
          rg.setStart(node, idx);
          rg.setEnd(node, idx + target.length);
          const tops = new Set(Array.from(rg.getClientRects()).filter((r) => r.width > 1 && r.height > 1).map((r) => Math.round(r.top / 4)));
          if (tops.size > 1) return tops.size;
        }
        return 1;
      }, token);
      expect(splitLines, `${civEn} ${theme}@${vp.width} "${token}" line count`).toBe(1);
    }
  };
  await checkExpanded('Tatars', { width: 360, height: 800 }, '18\u00A0格', /仅研攻城技师为 17\u00A0格.*仅研帖木儿攻城术为 18\u00A0格.*两项均研究后为 19\u00A0格/, /单研任一项为 17/);
  await checkExpanded('Koreans', { width: 360, height: 800 }, '16\u00A0发', /16\u00A0发/);
  await checkExpanded('Khitans', { width: 360, height: 800 }, '10\u00A0发', /上述炮火指标已计入（不影响封墙工期和花费）。另注：灼烧持续伤害未计入。/, /未计入。已计入/);
  await checkExpanded('Jurchens', { width: 360, height: 800 }, '25%', /上述炮火指标已计入（不影响封墙工期和花费）。另注：霹雳炸弹的陆军爆炸效果未计入。/, /未计入。已计入/);
  await checkExpanded('Shu', { width: 390, height: 844 }, '3\u00A0发', /3\u00A0发/);
});

test('all 4 BF/Nomad topics pass 4 widths x light/dark zero overflow, .num.nw, 44px targets, and Axe', async ({ page }) => {
  for (const r of BF_NOMAD_ROUTES) {
    await openRoute(page, r, '#strategy-results', { viewport: VIEWPORTS[1], waitFonts: true });
    await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
    await expect(page.locator('#strategy-civ-matrix')).toBeVisible();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      for (const theme of ['light', 'dark'] as const) {
        await applyTheme(page, theme);
        await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
        await nextFrames(page, 2);
        await expectNoHorizontalOverflow(page, `${r} ${theme}@${vp.width}`);

        const checks = await page.evaluate(() => {
          const wrapped: string[] = [];
          for (const el of Array.from(document.querySelectorAll('#strategy-page .num.nw'))) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            const range = document.createRange();
            range.selectNodeContents(el);
            const rects = Array.from(range.getClientRects()).filter((cr) => cr.width > 1 && cr.height > 1);
            if (rects.length > 1) {
              const tops = new Set(rects.map((cr) => Math.round(cr.top / 4)));
              if (tops.size > 1) wrapped.push((el.textContent ?? '').trim().slice(0, 24));
            }
          }
          const smallTargets: string[] = [];
          for (const el of Array.from(document.querySelectorAll('#strategy-page button, #strategy-page a[href], #strategy-page input'))) {
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.width < 43.5 || rect.height < 43.5) {
              smallTargets.push(`${el.tagName}:${(el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 16)}(${Math.round(rect.width)}x${Math.round(rect.height)})`);
            }
          }
          return { wrapped, smallTargets };
        });
        expect(checks.wrapped, `${r} ${theme}@${vp.width} wrapped .num.nw`).toEqual([]);
        expect(checks.smallTargets, `${r} ${theme}@${vp.width} <44px targets`).toEqual([]);

        // Run Axe across ALL 4 widths (including 1440px) x light/dark
        const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
        expect(axe.violations, `${r} ${theme}@${vp.width} axe`).toEqual([]);
      }
    }
  }
});
