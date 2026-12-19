/**
 * Duel mechanics journey: armor ignore, bonus damage reduction, melee trample,
 * ranged splash/pass-through, naval multi-proj, weighted budget, friendly fire,
 * dismount summary, aura/shield/reflect, status/charge & battle environment.
 */
import { AXE_WCAG21, buildMixedDuelHash, clickReplayMarker, openDetails } from './helpers/duel';
import {
  expect,
  expectAxeClean,
  expectResponsiveClean,
  hashParams,
  openRoute,
  test,
} from './helpers/journey';

test('armor ignore, target resistance & bonus damage reduction', async ({ page }) => {
  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=1', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="ignore-armor-note-a"]')).toContainText('无视护甲');
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').nth(1)).toHaveText('18');
  const bd = await openDetails(page, '[data-t="damage-breakdown"]');
  await expect(bd.locator('section[aria-label="A 伤害拆解"] [data-t="damage-total-A"]')).toHaveText('18');

  // Lithuanian relic count flips outcome
  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=n&na=18&nb=26', '#duel-res');
  await expect(page.locator('#duel-res h2')).toContainText('B · 精锐条顿骑士 获胜');
  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=n&na=18&nb=26&ra=4', '#duel-res');
  await expect(page.locator('#duel-res h2')).toContainText('A · 精锐烈堤司 获胜');

  // Wootz Steel toggle & Ram resistance
  await openRoute(page, '/duel?a=567.Dravidians.4.f.&b=554.Teutons.4.f.&m=1', '#duel-res');
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').nth(1)).toHaveText('18');
  await openDetails(page, '#duel-a details.duel-tech');
  await page.locator('#duel-a details.duel-tech label', { hasText: '乌兹钢' }).locator('input[type="checkbox"]').uncheck();
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').nth(1)).toHaveText('5');

  await openRoute(page, '/duel?a=1236.Lithuanians.4.f.&b=422.Teutons.4.f.&m=1', '#duel-res');
  await expect(page.locator('[data-t="ignore-armor-note-a"]')).toContainText('中型冲车抵抗无视护甲');

  // Bonus damage reduction (Bengalis -25%, Sicilians -40%) & coexistence
  await openRoute(page, '/duel?a=1134.Bengalis.4.f.&b=207.Hindustanis.4.f.&m=r&bud=3000', '#duel-res');
  await expect(page.locator('[data-t="bdr-note-a"]')).toContainText('-25%');
  await openRoute(page, '/duel?a=359.Dravidians.4.f.&b=283.Sicilians.4.f.&m=1', '#duel-res');
  await expect(page.locator('#duel-res .duel-mech-notes [data-t="ignore-armor-note-a"]')).toBeVisible();
  await expect(page.locator('#duel-res .duel-mech-notes [data-t="bdr-note-b"]')).toBeVisible();
});

test('trample, ranged splash, pass-through, naval multi-proj & 0% accuracy', async ({ page }) => {
  await openRoute(page, '/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=n&na=30&nb=32', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 冠军剑士 获胜');
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('来自皇家卫队');

  await openRoute(page, '/duel?a=36.Ethiopians.4.f&b=492.Britons.4.f&m=n&na=7&nb=30', '#duel-res');
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('半径 0.95 格');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 手推炮 获胜');

  await openRoute(page, '/duel?a=542.Romans.4.f&b=492.Britons.4.f&m=n&na=15&nb=30', '#duel-res');
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('副伤按 50% 结算');

  await openRoute(page, '/duel?a=2628.Spanish.4.f.&b=532.Spanish.4.f.&m=n&na=10&nb=10', '#duel-res');
  await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×3');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 大帆船 获胜');

  await openRoute(page, '/duel?a=1103.Britons.2..&b=539.Britons.2..&m=n&na=5&nb=5', '#duel-res');
  await expect(page.locator('#duel-res [data-t="pk-assume-hit"]')).toContainText('按每击命中估算');

  // Unmodeled yellow card isolation (Rocket Cart vs Grenadier)
  await openRoute(page, '/duel?a=1907.Koreans.4.f&b=1911.Jurchens.4.f&m=n&na=10&nb=20', '#duel-res');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveCount(3);
});

test('weighted budget, friendly fire toggle & Konnik dismount summary', async ({ page }) => {
  // Weighted resource mode & fit-to-2D button
  await openRoute(page, '/duel?a=569.Franks.4.f.&b=359.Byzantines.4.f.&m=w&bud=6000', '[data-t="weighted-budget-bar"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="pk-trade-raw-ratio"]')).toBeVisible();

  // Friendly fire toggle (ff=0) & dirty param cleanup
  await openRoute(page, '/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=16&nb=16', '[data-t="duel-ff-toggle"]');
  await expect(page.locator('[data-t="duel-ff-summary"]')).toBeVisible();
  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page).toHaveURL(/ff=0/);
  await expect(page.locator('[data-t="duel-ff-off-banner"]')).toBeVisible();
  await page.locator('[data-t="duel-ff-restore"]').click();
  await expect(page).not.toHaveURL(/ff=0/);

  await openRoute(page, '/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=16&nb=16&ff=abc', '#duel-res');
  expect(hashParams(page).get('ff')).toBeNull();

  // Konnik dismount summary & 1v1 dismount reversal
  await openRoute(page, '/duel?a=1227.Bulgarians.4.f&b=359.Franks.4.f&m=n&na=23&nb=35', '[data-t="battle-replay"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await replay.locator('[data-t="replay-marker-end"]').click();
  await expect(replay.locator('[data-t="replay-live-dismount-a"]')).toBeVisible();
  await expect(page.locator('[data-t="contact-dismount-a"]')).toBeVisible();
});

test('special mechanics: formation aura, melee shield, reflection, status dot & charge', async ({ page }) => {
  // Monaspa formation aura
  await openRoute(page, '/duel?a=1805.Georgians.4.f.&b=569.Franks.4.f.&m=r&bud=3000', '[data-t="pk-modeled-card"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-legend-formation-aura"]')).toBeVisible();

  // Iron Pagoda melee shield
  await openRoute(page, '/duel?a=1910.Jurchens.4.f.&b=569.Franks.4.f.&m=r&bud=3000', '[data-t="pk-modeled-card"]');
  await expect(page.locator('[data-t="replay-legend-melee-shield"]')).toBeVisible();

  // Khitans melee reflection & bleed dot
  await openRoute(page, '/duel?a=1922.Khitans.4.f.&b=567.Japanese.4.f.&m=r&bud=3000', '[data-t="pk-modeled-card"]');
  await expect(page.locator('[data-t="replay-legend-on-hit-dot"]')).toBeVisible();

  // Mixed aura + shield coexistence
  const mixSpecial = buildMixedDuelHash(
    { civ: 'Georgians', age: '4', techs: [], rows: [{ uid: '1805', qty: '15' }] },
    { civ: 'Jurchens', age: '4', techs: [], rows: [{ uid: '1910', qty: '15' }] },
  );
  await openRoute(page, mixSpecial, '[data-testid="mixed-result"]');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toBeVisible();
});

test('battle environment (elevation/formation), opening volley & responsive Axe check', async ({ page }) => {
  // Elevation & swap flips el=a -> el=b
  await openRoute(page, '/duel?a=474.Tatars.4.f&b=492.Britons.4.f&m=n&na=20&nb=20&el=a', '[data-t="duel-env-result-banner"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-legend-elevation"]')).toBeVisible();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('el')).toBe('b');

  // Dirty env params silently cleaned
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10&el=foo&tf=open', '#duel-res');
  expect(hashParams(page).get('el')).toBeNull();
  expect(hashParams(page).get('tf')).toBeNull();

  // Staggered formation in 2D
  await openRoute(page, '/duel?a=492.Britons.4.f&b=588.Celts.4.f&m=n&na=20&nb=5&tf=s', '[data-t="replay-legend-staggered"]');

  // Opening volley marker & return fire (Britons vs Italians archers)
  await openRoute(page, '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=n&na=20&nb=20', '[data-t="battle-replay"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await clickReplayMarker(replay, 'opening-start');
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText(/远程先手齐射/);

  await expectResponsiveClean(page, { scope: '#duel', widths: [360, 1280], themes: ['light', 'dark'], label: 'duel-mechanics' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: 'duel-mechanics axe' });
});
