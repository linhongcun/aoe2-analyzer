/** 战略模块纯单方 2/2 核心交互、10 专题 ?opp= 拦截、冷切与延迟加载 E2E。 */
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
  await page.getByRole('button', { name: '快攻转金' }).click();
  await expect(page.locator('#strategy-results')).toContainText('损失相同的停采时长');
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Berbers', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('41.42 金');
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure&civ=Bohemians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('19.75 金/分');
  await expect(page.locator('#st-feudal-gm')).toBeDisabled();

  // Black Forest chokepoint (Sicilians 4.00s, Mayans -50%, PendingB link without mb)
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Mayans', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('团队加成也适用于己方，城墙费用 −50%。');
  const mixHref = await page.locator('#strategy-page a', { hasText: '混编对战（窄口）' }).getAttribute('href');
  expect(mixHref).toContain('tf=c');
  expect(mixHref).not.toContain('mb=');
  await openRoute(page, '/strategy?map=black-forest&topic=chokepoint&civ=Sicilians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('4.00 秒');

  // Black Forest 1v1 source disclosure
  await page.getByRole('button', { name: '1v1' }).click();
  await expect(page.locator('.st-meta-text')).toContainText('非排位标准 2 人局');
  await expect(page.locator('#strategy-page a', { hasText: '地图资料（黑森林）' })).toHaveAttribute('href', '#/maps?map=black-forest&size=1v1');

  // Black Forest tree-cut (Khmer castle, Jurchens imp 37.5s, castle empty state)
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('重弩战象');
  await expect(page.locator('#strategy-results')).toContainText('无需升级');
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Jurchens&age=4', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('37.5 秒');
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Franks&age=3', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('当前文明在城堡时代没有切林单位。');

  // Nomad dock-boom (Italians 15.35, Persians 38.10s, Varangians gold separate, Vikings no discount, Malay note)
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Italians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('15.35 分钟回本');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Varangians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('2.17 金/分');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Vikings', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('黑暗时代船坞和渔船均无木材折扣。');
  await openRoute(page, '/strategy?map=nomad&topic=dock-boom&civ=Malay', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('2,130 食');

  // Nomad close-neighbor (Romans 85.71s first TC, Gurjaras 57.0s elephant, no fake duel link)
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&civ=Romans', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('85.71 秒');
  await expect(page.locator('#strategy-page a', { hasText: '单位 PK' })).toHaveCount(0);
  await openRoute(page, '/strategy?map=nomad&topic=close-neighbor&civ=Gurjaras', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('本文明没有攻城锤，已改用装甲战象。');
  await expect(page.locator('#strategy-results')).toContainText('57.0 秒');
});

test('all 10 topics reject ?opp= with 1 alert, retired keys fail-closed, local edits preserve bad params, and reset focuses picker', async ({ page }) => {
  const allTopics = [
    ['arena', 'relics'], ['arena', 'castle-drop'], ['arena', 'fast-imperial'], ['arena', 'anti-fast-imperial'],
    ['arabia', 'hill-control'], ['arabia', 'feudal-pressure'],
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
  await page.goto('/#/strategy?map=arabia&topic=feudal-pressure', { waitUntil: 'domcontentloaded' });
  const hillTab = page.locator('.st-topic-tab', { hasText: '高地控坡' });
  await expect(hillTab).toBeVisible();
  await expect(hillTab).toBeDisabled();
  releaseCore();
  await expect(hillTab).toBeEnabled();
  await hillTab.click();
  await expect(page).toHaveURL(/age=2/);
  await expect(page).toHaveURL(/u=4/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // 2) Switch size 1v1 -> 2v2 -> hill-control (no snapshot for 2v2)
  await openRoute(page, '/strategy?map=arabia&topic=feudal-pressure', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '2v2' }).click();
  await page.locator('.st-topic-tab', { hasText: '高地控坡' }).click();
  await expect(page).toHaveURL(/size=2v2/);
  await expect(page).toHaveURL(/age=2/);
  await expect(page).toHaveURL(/u=4/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // 3) Goths cold switch tree-cut -> chokepoint selects wall=palisade with 0 alert
  await openRoute(page, '/strategy?map=black-forest&topic=tree-cut&civ=Goths', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.locator('.st-topic-tab', { hasText: '窄口封墙' }).click();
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
  await page.getByRole('button', { name: '1v1' }).click();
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
