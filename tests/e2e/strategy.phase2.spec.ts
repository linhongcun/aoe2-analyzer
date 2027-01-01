/** 战略模块纯单方 2/2 核心交互、10 专题 ?opp= 拦截、冷切与延迟加载 E2E。 */
import { pickEntityOption } from './helpers/entityPicker';
import { expect, nextFrames, openRoute, test } from './helpers/journey';

test('all 4 maps link bi-directionally with #/maps and restore focus on Back', async ({ page }) => {
  const cases = [
    { mapId: 'arena', expectedHref: '#/strategy?map=arena&topic=relics' },
    { mapId: 'arabia', expectedHref: '#/strategy?map=arabia&topic=hill-control' },
    { mapId: 'black-forest', expectedHref: '#/strategy?map=black-forest&topic=chokepoint' },
    { mapId: 'nomad', expectedHref: '#/strategy?map=nomad&topic=dock-boom' },
  ] as const;

  for (const c of cases) {
    await openRoute(page, `/maps?map=${c.mapId}`, '[data-testid="map-strategy-card"]', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    const link = page.locator('[data-testid="map-strategy-link"]');
    await expect(link).toHaveAttribute('href', c.expectedHref);
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page.locator('#strategy-page')).toBeVisible();
    await expect(page.locator('#strategy-results')).toBeVisible();
    await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('[data-testid="map-strategy-link"]')).toBeVisible();
    await nextFrames(page, 4);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), c.mapId).toBe('map-strategy-link');
  }
});

test('desktop switching verifies pure single-civ numbers across all 6 topics and PendingB chokepoint link', async ({ page }) => {
  await openRoute(page, '/strategy?map=arabia&topic=hill-control', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('16.25 HP');
  await expect(page.locator('#strategy-results')).toContainText('通用标靶');
  await expect(page.locator('#strategy-page a', { hasText: '在单位 PK 复验' }).first()).toHaveAttribute('href', /Chinese/);

  // Georgians high-ground defense notice
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Georgians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('只有居高时承受坡下攻击才减伤');
  await expect(page.locator('#strategy-results')).toContainText('11.00 HP');

  // Arabia feudal-pressure single-civ self ledger
  await pickEntityOption(page, '#st-topic', 'feudal-pressure');
  await expect(page.locator('#strategy-results')).toContainText('损失相同的停采时长');
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Berbers', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('41.42 金');
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Bohemians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('19.75 金/分');
  await expect(page.locator('#st-feudal-gm')).toBeDisabled();

  // Black Forest chokepoint (Sicilians 4.00s, Mayans -50%, PendingB link without mb)
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Mayans', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('团队加成也适用于己方，城墙费用 −50%。');
  const mixLink = page.locator('#strategy-page a[data-tool-key="duel-mix"]');
  const mixHref = await mixLink.getAttribute('href');
  expect(mixHref).toContain('tf=c');
  expect(mixHref).not.toContain('mb=');
  expect(mixHref).not.toContain('opp=');
  expect(mixHref).not.toContain('%22uid%22%3A%2293%22');
  await expect(mixLink).toContainText('长戟兵 ×16');
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Sicilians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('4.00 秒');

  // Black Forest 1v1 source disclosure
  await pickEntityOption(page, '#st-size', '1v1');
  await expect(page.locator('.st-meta-text')).toContainText('非排位标准 2 人局');
  await expect(page.locator('#strategy-page a', { hasText: '地图资料（黑森林）' })).toHaveAttribute('href', '#/maps?map=black-forest&size=1v1');

  // Black Forest tree-cut (Khmer castle, Jurchens imp 37.5s, castle empty state)
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('重弩战象');
  await expect(page.locator('#strategy-results')).toContainText('无需升级');
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Jurchens&age=4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('37.5 秒');
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Franks&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('当前时代没有可用路线。');

  // Nomad dock-boom (Italians 15.35, Persians 38.10s, Varangians gold separate, Vikings team dock -15%, Malay note)
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Italians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('约 15.35 分钟省回木耗');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Varangians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('2.17 金/分');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Vikings', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('黑暗时代起，团队加成让船坞省木 15%，实付 127.5 木。渔船仍为 75 木。4 船回本与马里并列第 3 快。');
  await expect(page.locator('#strategy-results')).toContainText('427.5 木');
  await expect(page.locator('#strategy-results')).toContainText('16.08 分钟');
  await expect(page.locator('#strategy-results')).not.toContainText('没有船坞或渔船木费折扣');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Malay', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('马来养鱼场从封建时代起可用，未计入本题。');

  // Nomad close-neighbor (Romans 85.71s first TC, Gurjaras 57.0s elephant, no fake duel link)
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&civ=Romans', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('85.71 秒');
  await expect(page.locator('#strategy-page a', { hasText: '单位 PK' })).toHaveCount(0);
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&civ=Gurjaras', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('本文明没有攻城锤，已改用装甲战象。');
  await expect(page.locator('#strategy-results')).toContainText('57.0 秒');
});

test('all 13 topics reject ?opp= with 1 alert, retired keys fail-closed, local edits preserve bad params, and reset focuses picker', async ({ page }) => {
  const allTopics = [
    ['arena', 'relics'], ['arena', 'castle-drop'], ['arena', 'fast-imperial'], ['arena', 'anti-fast-imperial'], ['arena', 'flank-anti-ram'],
    ['arabia', 'hill-control'], ['arabia', 'feudal-pressure'], ['arabia', 'flank-archer'], ['arabia', 'pocket-cavalry'],
    ['black-forest', 'chokepoint'], ['black-forest', 'tree-cut'],
    ['nomad', 'dock-boom'], ['nomad', 'close-neighbor'],
  ] as const;
  for (const [m, t] of allTopics) {
    await openRoute(page, `/strategy?map=${m}&topic=${t}&opp=BadCiv`, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]'), `${m}:${t}`).toHaveCount(1);
    await expect(page.locator('.st-banner-bad[role="alert"]'), `${m}:${t}`).toContainText('不支持对手文明参数。');
    await expect(page.getByRole('button', { name: '复制方案' }), `${m}:${t}`).toBeDisabled();
  }

  // Retired ou / hi=self / d2+d2src
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&ou=24', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('高地控坡已停用对手单位参数');
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&hi=self', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('站位已更新');
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&d2=30&d2src=custom', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('已停用第二个落基时刻及其来源');

  // Local edit preserves unfixed bad ?opp=Britons
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&opp=Britons', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '平地基准' }).click();
  expect(page.url()).toContain('opp=Britons');
  expect(page.url()).toContain('hi=flat');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('不支持对手文明参数');

  // Reset removes opp, restores default, and focuses #strategy-civ-self
  await page.locator('#st-banner-reset').click();
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await nextFrames(page, 4);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');
});

test('cold topic switch generates valid defaults, delayed core/trees disables tabs, and direct bad links stay fail-closed', async ({ page }) => {
  // 1) Delayed core/trees loading disables topic tabs until ready (R2 P2-2)
  let releaseCore!: () => void;
  let coreBlocked = true;
  await page.route(/core-.*\.js$/, async (route) => {
    if (coreBlocked) {
      coreBlocked = false;
      await new Promise<void>((resolve) => { releaseCore = resolve; });
    }
    await route.continue();
  });
  await page.goto('./#/strategy?map=arabia&topic=feudal-pressure', { waitUntil: 'domcontentloaded' });
  const topicTrigger = page.locator('#st-topic');
  await expect(topicTrigger).toBeVisible();
  await expect(topicTrigger).toBeDisabled();
  await expect(topicTrigger).toHaveCSS('cursor', 'not-allowed');
  await expect(topicTrigger).toHaveCSS('opacity', '1');
  const disabledColors = await topicTrigger.evaluate((el) => {
    const labelEl = el.querySelector('.eop-trigger-zh');
    return {
      btnColor: getComputedStyle(el).color,
      labelColor: labelEl ? getComputedStyle(labelEl).color : '',
    };
  });
  expect(disabledColors.labelColor).toBe(disabledColors.btnColor);
  await expect(page.locator('.cp-panel.eop-panel')).toHaveCount(0);
  releaseCore();
  await expect(topicTrigger).toBeEnabled();
  await pickEntityOption(page, '#st-topic', 'hill-control');
  await expect(page).toHaveURL(/age=2/);
  await expect(page).toHaveURL(/u=4/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // 2) Switch size 1v1 -> 2v2 -> hill-control (no snapshot for 2v2)
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickEntityOption(page, '#st-size', '2v2');
  await pickEntityOption(page, '#st-topic', 'hill-control');
  await expect(page).toHaveURL(/size=2v2/);
  await expect(page).toHaveURL(/age=2/);
  await expect(page).toHaveURL(/u=4/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // 3) Goths cold switch tree-cut -> chokepoint selects wall=palisade with 0 alert
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Goths', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickEntityOption(page, '#st-topic', 'chokepoint');
  await expect(page).toHaveURL(/wall=palisade/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // 4) Direct external cold open of bad hill-control&age=2 stays fail-closed
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&age=2', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('弩手');
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
});

test('key-by-key numeric drafts, cross-scope clearing, and same-value custom persistence work cleanly', async ({ page }) => {
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const wInput = page.locator('#st-choke-w');
  await wInput.selectText();
  await wInput.pressSequentially('8', { delay: 100 });
  expect(page.url()).toContain('wsrc=custom');
  await pickEntityOption(page, '#st-size', '1v1');
  await expect(wInput).toHaveValue('8');

  // Backspace clear gap -> Ctrl+K switch to hill-control clears draft bucket
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.locator('#st-close-gap').selectText();
  await page.locator('#st-close-gap').press('Backspace');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toBeVisible();
  await page.keyboard.press('Control+k');
  const searchInput = page.locator('[role="dialog"] input[type="search"], [role="dialog"] input').first();
  await expect(searchInput).toBeVisible();
  await searchInput.fill('高地控坡');
  await expect(page.locator('[role="dialog"] .cmdk-list li[role="option"]').first()).toContainText('高地控坡');
  await searchInput.press('Enter');
  await expect(page.locator('#strategy-results')).toContainText('16.25 HP');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // Two-decimal typing on dock-boom fish dist
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const fdist = page.locator('#st-dock-fdist');
  await fdist.selectText();
  await fdist.pressSequentially('3.05', { delay: 120 });
  await expect(fdist).toHaveValue('3.05');
  expect(page.url()).toContain('fdist=3.05');
});

async function openCmpCivRowAndEvidence(page: import('@playwright/test').Page, civZh: string, civEn: string) {
  const matrix = page.locator('#strategy-civ-matrix.st-cmp-section');
  await expect(matrix).toBeVisible();
  const search = matrix.locator('input[type="search"]');
  await search.fill(civZh);
  await expect(search).toHaveValue(civZh);
  const row = matrix.locator(`tr[data-civ-en="${civEn}"]`);
  await expect(row).toBeVisible();
  const evBtn = row.locator(`button[data-civ-ev="${civEn}"]`);
  if ((await evBtn.getAttribute('aria-expanded')) !== 'true') await evBtn.click();
  const panel = matrix.locator(`tr.st-cmp-ev-row`).first();
  await expect(panel).toBeVisible();
  return { row, panel };
}

test('R1 regressions: size switch preserves bad params and unknown keys blocked across all 6 topics', async ({ page }) => {
  // P1-1a: switching size preserves unfixed bad/duplicate/retired params across all 6 topics
  const sizeCases = [
    { url: '/strategy?map=arabia&topic=hill-control&opp=Britons', target: '2v2', keep: /opp=Britons/ },
    { url: '/strategy?map=arabia&topic=hill-control&hi=wrong', target: '2v2', keep: /hi=wrong/ },
    { url: '/strategy?map=arabia&topic=feudal-pressure&miners=999', target: '2v2', keep: /miners=999/ },
    { url: '/strategy?map=black-forest&topic=chokepoint&w=0&wsrc=custom', target: '2v2', keep: /w=0.*wsrc=custom/ },
    { url: '/strategy?map=nomad&topic=dock-boom&boats=2&boats=3', target: '2v2', keep: /boats=2.*boats=3/ },
    { url: '/strategy?map=nomad&topic=close-neighbor&d2=30&d2src=custom', target: '2v2', keep: /d2=30.*d2src=custom/ },
  ] as const;
  for (const c of sizeCases) {
    await openRoute(page, c.url, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await pickEntityOption(page, '#st-size', c.target);
    await expect(page, c.url).toHaveURL(c.keep);
    await expect(page.locator('.st-banner-bad[role="alert"]'), c.url).toBeVisible();
    await expect(page.getByRole('button', { name: '复制方案' }), c.url).toBeDisabled();
    await expect(page.locator('.st-tool-links a[href]'), c.url).toHaveCount(0);
  }

  // P1-1b: unknown / cross-topic keys rejected across all 6 topics
  for (const u of [
    '/strategy?map=arabia&topic=hill-control&age=2&u=4&miners=999',
    '/strategy?map=arabia&topic=feudal-pressure&bogus=1',
    '/strategy?map=black-forest&topic=chokepoint&bogus=1',
    '/strategy?map=black-forest&topic=tree-cut&bogus=1',
    '/strategy?map=nomad&topic=dock-boom&bogus=1',
    '/strategy?map=nomad&topic=close-neighbor&bogus=1',
  ]) {
    await openRoute(page, u, '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
    await expect(page.locator('.st-banner-bad[role="alert"]'), u).toContainText('不适用于本专题');
    await expect(page.getByRole('button', { name: '复制方案' }), u).toBeDisabled();
    await expect(page.locator('.st-tool-links a[href]'), u).toHaveCount(0);
  }
});

test('R1 regressions: hill static KPI, monk no-2D, fixed evidence, dock unique ships, and P2 fixes', async ({ page }) => {
  // P1-2: hill-control unverified static KPI matches selected position & fits 360px
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Georgians&u=74&hi=low', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  const kpiGeo = page.locator('#strategy-results .st-answer-hero');
  await expect(kpiGeo).toContainText('输出 ×0.75');
  await expect(kpiGeo).toContainText('承伤 ×1.25');
  const geoOverflow = await kpiGeo.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(geoOverflow).toBeLessThanOrEqual(1);
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Chinese&u=73&hi=flat', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('输出 ×1.00');
  await expect(page.locator('#strategy-results .st-answer-hero')).toContainText('承伤 ×1.00');

  // P2-2: non-attackable monk hides 2D duel link & Monte Carlo note
  await openRoute(page, '/strategy?map=arabia&topic=hill-control&civ=Chinese&age=3&u=125', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('无法进行 2D 战斗复核');
  await expect(page.locator('#strategy-results')).not.toContainText('蒙特卡洛');
  await expect(page.locator('#strategy-page a', { hasText: '在单位 PK 复验' })).toHaveCount(0);

  // P1-3: fixed-baseline row evidence under non-default inputs
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&b=1', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const armChoke = await openCmpCivRowAndEvidence(page, '亚美尼亚', 'Armenians');
  await expect(armChoke.panel).toContainText('6.00 秒');

  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&b=1', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const armClose = await openCmpCivRowAndEvidence(page, '亚美尼亚', 'Armenians');
  await expect(armClose.panel).toContainText('24.00 秒');
  await expect(armClose.panel).toContainText('60.00 秒');

  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&size=4v4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const feudalSearch = page.locator('#strategy-civ-matrix input[type="search"]').first();
  await feudalSearch.fill('亚美尼亚');
  await page.locator('[data-civ-ev="Armenians"]').click();
  await expect(page.locator('#strategy-civ-matrix .st-cmp-ev-row')).toContainText('单挑中位接敌 47.52 秒');

  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Franks&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('当前时代没有可用路线。');
  const hunsTc = await openCmpCivRowAndEvidence(page, '匈奴', 'Huns');
  await expect(hunsTc.row).toContainText('帝王 · 仅巨投单点');
  await expect(hunsTc.row).toContainText('不适用（无面切）');

  // P1-4: nomad dock-boom Vikings & Saxons show unique ship + imperial navy & merge highlight + row evidence
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  for (const [zh, en] of [['维京', 'Vikings'], ['撒克逊人', 'Saxons']] as const) {
    const cmp = await openCmpCivRowAndEvidence(page, zh, en);
    await expect(cmp.row).toContainText('维京长船（城堡）');
    await expect(cmp.row).toContainText('大型战舰');
    if (en === 'Vikings') {
      await expect(cmp.row).toContainText('团队船坞省木 15%');
      await expect(cmp.row).toContainText('船坞 127.5 木 · 渔船 75 木 · 团队折扣自黑暗时代起生效');
      await expect(cmp.panel).toContainText('船坞：维京实付 127.5 木（原价 150 木）');
    }
    await expect(cmp.panel).toContainText('帝王水军：');
    await expect(cmp.panel).toContainText('战船加成：');
  }

  // P2-1: Goths stone wall disabled; direct wall=stone fails closed & clicking palisade fixes in-place
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Goths&wall=stone', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#st-choke-wall button', { hasText: '石墙' })).toBeDisabled();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('不能修建石墙');
  await page.locator('#st-choke-wall button', { hasText: '木栅栏' }).click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // P2-3: nomad close-neighbor keeps 17.99 / 24.99 precision & formats Gurjaras siege dmg
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&gap=17.99', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('17.99 格');
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&civ=Gurjaras&gap=24.99', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('24.99 格');
  await expect(page.locator('#strategy-results')).toContainText('120.88 × 20');
  await expect(page.locator('#strategy-results')).not.toContainText('120.880000');
});
