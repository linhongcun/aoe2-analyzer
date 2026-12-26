/**
 * issue 2628：混编冲车驻军、统一 L1 机制账本分账、二期常显风险、单兵引导与 Axe 0 违规 E2E。
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const mixHash = (a: object, b: object) =>
  '/duel?' +
  new URLSearchParams({
    m: 'mix',
    rule: 'frontline-v3',
    data: 'DE-188329-33a36f83',
    ma: JSON.stringify(a),
    mb: JSON.stringify(b),
  }).toString();

test.describe('duel ram garrison & land mechanics ledger', () => {
  test('supports building-free ram garrison replay, final losses & L1 ledger breakdown', async ({ page }) => {
    const url = mixHash(
      { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }] },
      { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '15' }] },
    );
    await page.setViewportSize({ width: 1280, height: 960 });
    await openRoute(page, url);
    await applyTheme(page, 'light');

    await expect(page.locator('[data-t="duel-final-losses"]')).toBeVisible();
    await expect(page.locator('[data-t="duel-loss-table"]')).toContainText('冲车驻军 长戟兵');
    await expect(page.locator('[data-t="duel-loss-table"]')).toContainText('车内存活');

    await page.locator('[data-t="duel-ledger-disclosure"] summary').click();
    await expect(page.locator('[data-t="duel-ledger-table"]')).toContainText('近战溅射');
    await expect(page.locator('[data-t="duel-ledger-table"]')).toContainText('冲车驻军');
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page, { tags: AXE_TAGS });

    // 390 / 360 dark & light checks
    for (const [vp, theme] of [
      [{ width: 1280, height: 960 }, 'dark'],
      [{ width: 390, height: 844 }, 'light'],
      [{ width: 390, height: 844 }, 'dark'],
      [{ width: 360, height: 780 }, 'light'],
      [{ width: 360, height: 780 }, 'dark'],
    ] as const) {
      await page.setViewportSize(vp);
      await applyTheme(page, theme);
      await page.evaluate(() => {
        for (const a of document.getAnimations({ subtree: true })) a.finish();
      });
      await expectNoHorizontalOverflow(page);
      await expectAxeClean(page, { tags: AXE_TAGS });
    }
  });

  test('blocks over-120 ram garrison, keeps phase-2 warnings, and guides single-unit rams', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });

    // 20x(1+6) = 140 > 120 blocks submit
    const overUrl = mixHash(
      { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '20', garrison: { uid: '359', qty: '6' } }] },
      { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '4', qty: '1' }] },
    );
    await openRoute(page, overUrl);
    await expect(page.locator('#mix-a-rows-error')).toContainText('超出上限 20 个');
    await expect(page.locator('[data-t="duel-final-losses"]')).toHaveCount(0);

    // Phase-2 war chariot (1962) with T1069 keeps honest unmodeled risk
    await openRoute(page, '/duel?a=1962.Shu.4.1069&b=359.Japanese.4.n&m=n&na=5&nb=10');
    await expect(page.locator('[data-t="duel-mech-risk"]')).toBeVisible();
    await expect(page.locator('[data-t="duel-mech-risk"]')).toContainText('结果可能偏离实战');

    // Single-unit ram shows guidance button that preserves both sides when switching to mixed
    await openRoute(page, '/duel?a=548.Celts.4.n&b=359.Japanese.4.n&m=n&na=5&nb=15');
    await expect(page.locator('[data-t="duel-ram-guide"]')).toContainText('当前按空车计算。要让步兵进车，请切换到混编。');
    await page.locator('[data-t="duel-ram-guide"]').getByRole('button', { name: '切换到混编' }).click();
    await expect(page).toHaveURL(/m=mix/);
    await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('重型冲车');
    await expect(page.locator('[data-t="mix-compare-b"]')).toContainText('长戟兵');
    await expect(page.locator('[data-t="mix-compare-a"]')).not.toContainText('游侠');
  });

  test('R1 P1/P2 regressions: investment 2380, death 23/24, ledger dedup, subform 1252, worker fallback & draft guard', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });

    // P1-1 & P1-3: Celts 4x548 (6x359) vs Franks 50x38
    const ramVsPal = mixHash(
      { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '38', qty: '50' }] },
    );
    await openRoute(page, ramVsPal);
    await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('驻车 24 名');
    await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('2380');
    await expect(page.locator('[data-t="mix-compare-a"]')).not.toContainText('纯野战');
    await expect(page.locator('[data-t="duel-garrison-death-0"]')).toContainText('驻军剩余 23/24（车内 18 · 弹出存活 5）');
    await expect(page.locator('[data-t="replay-live-gar-a"]')).not.toContainText('塔内');

    // P1-2: expanded L1 table deduplication for Ghulam 1749, Urumi 1737, Khmer 542 & Shu 492
    await openRoute(page, '/duel?a=1749.Hindustanis.4.f&b=359.Japanese.4.n&m=n&na=5&nb=15');
    await page.locator('[data-t="duel-ledger-disclosure"] summary').click();
    const ghuTable = page.locator('[data-t="duel-ledger-table"]');
    await expect(ghuTable.getByText(/· 直线穿透/)).toHaveCount(1);

    await openRoute(page, '/duel?a=1737.Dravidians.4.f&b=359.Japanese.4.n&m=n&na=5&nb=15');
    await page.locator('[data-t="duel-ledger-disclosure"] summary').click();
    const uruTable = page.locator('[data-t="duel-ledger-table"]');
    await expect(uruTable.getByText(/· 蓄力主击/)).toHaveCount(1);
    await expect(uruTable.getByText(/· 蓄力溅射/)).toHaveCount(1);
    await expect(uruTable).not.toContainText('蓄力增伤攻击');

    await openRoute(page, '/duel?a=542.Khmer.4.47-93-623&b=359.Japanese.4.n&m=n&na=5&nb=15');
    await page.locator('[data-t="duel-ledger-disclosure"] summary').click();
    const khTable = page.locator('[data-t="duel-ledger-table"]');
    await expect(khTable.getByText(/· 主弹首中/)).toHaveCount(1);
    await expect(khTable.getByText(/· 主弹穿透/)).toHaveCount(1);
    await expect(khTable.getByText(/· 副弹首中/)).toHaveCount(1);
    await expect(khTable.getByText(/· 副弹穿透/)).toHaveCount(1);
    await expect(khTable.locator('tbody tr')).toHaveCount(4);
    await expect(khTable).not.toContainText('· 独立副弹丸');

    await openRoute(page, '/duel?a=492.Shu.4.47-437-1069&b=359.Japanese.4.n&m=n&na=5&nb=15');
    await page.locator('[data-t="duel-ledger-disclosure"] summary').click();
    const shuTable = page.locator('[data-t="duel-ledger-table"]');
    await expect(shuTable).toContainText('每轮额外发射 2 枚独立副弹丸');
    await expect(shuTable).not.toContainText('额外发射 1 枚');
    await expect(shuTable).toContainText('发射 106 枚');

    // P2-2: Bulgarians dismounted Konnik subform 1252 displays cleanly
    const konnikUrl = mixHash(
      { civ: 'Bulgarians', age: '4', techs: [], rows: [{ uid: '548', qty: '2', garrison: { uid: '1252', qty: '3' } }] },
      { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] },
    );
    await openRoute(page, konnikUrl);
    await page.locator('#mix-compare-edit-a').click();
    await expect(page.locator('#mix-a-gar-uid-0')).toContainText('保加利亚骑兵（下马）');
    await expect(page.locator('#mix-a-gar-uid-0')).not.toContainText('请选择单位');

    // P2-4: clearing garrison qty stops definite entity total; empty ram disables stepper
    await page.locator('#mix-a-gar-qty-0').fill('');
    await expect(page.locator('[data-testid="mix-a-gar-entities-0"]')).toContainText('配置待修正');
    await expect(page.locator('[data-t="mix-compare-a"]')).toContainText('暂无法核算');
    await page.locator('[data-testid="mix-a-gar-clear-0"]').click();
    await expect(page.locator('#mix-a-gar-qty-0')).toBeDisabled();
    await expect(page.locator('#mix-a-gar-qty-0')).toHaveAttribute('readonly', '');

    // P2-3: blocked worker script discloses ram garrison omitted on static fallback card
    const workerCtx = await page.context().browser()!.newContext({ viewport: { width: 1280, height: 960 } });
    const wp = await workerCtx.newPage();
    await wp.route(/sim2d.*worker/i, (route) => route.abort());
    await wp.route(/assets\/worker-.*\.js/i, (route) => route.abort());
    const baseOrigin = new URL(page.url()).origin;
    const basePrefix = new URL(page.url()).pathname.replace(/index\.html$/, '');
    await wp.goto(`${baseOrigin}${basePrefix}#${ramVsPal}`);
    await expect(wp.locator('[data-t="mix-fallback-ram-gar-note"]')).toContainText('冲车驻军未纳入计算');
    await expect(wp.locator('[data-t="mix-fallback-ram-gar-note"]')).toContainText('庇护');
    await expect(wp.locator('[data-t="mix-fallback-ram-gar-note"]')).toContainText('弹出');
    await workerCtx.close();
  });

  test('R2 P1/P2: ledger matches 2380/2540/2890 across tower configs and multi-row invalid drafts pause all row totals', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });

    const configs = [
      { label: 'no-tower', a: { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }] }, total: '2380', init: '28', minRows: 2 },
      { label: 'empty-tower', a: { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }], buildings: [{ bid: '79', pos: 'front' }] }, total: '2540', init: '29', minRows: 3 },
      { label: 'tower-5-xbow', a: { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }], buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' }] }] }, total: '2890', init: '34', minRows: 4 },
    ];
    for (const cfg of configs) {
      await openRoute(page, mixHash(cfg.a, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '38', qty: '50' }] }));
      const bar = page.locator('[data-t="mix-ledger-bar-a"]');
      await expect(bar, cfg.label).toContainText(`总投入 ${cfg.total}`);
      await expect(bar, cfg.label).toContainText(`已损资源 ${cfg.total}`);
      const ledger = page.locator('[data-t="mix-ledger-a"]');
      await expect(ledger.locator('tbody tr:not(.mix-group-row)'), cfg.label).toHaveCount(cfg.minRows);
      await expect(ledger.locator('tfoot'), cfg.label).toContainText(cfg.init);
      await expect(ledger.locator('tfoot'), cfg.label).toContainText(cfg.total);
      await expect(ledger, cfg.label).toContainText('1440');
    }

    // R2 P2: double ram rows pause entity totals on ALL rows when either garrison qty or ram qty is cleared
    const doubleRamUrl = mixHash(
      {
        civ: 'Celts',
        age: '4',
        techs: [],
        rows: [
          { uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } },
          { uid: '422', qty: '2', garrison: { uid: '359', qty: '3' } },
        ],
      },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '38', qty: '10' }] },
    );
    await openRoute(page, doubleRamUrl);
    await page.locator('#mix-compare-edit-a').click();

    await page.locator('#mix-a-gar-qty-0').fill('');
    await expect(page.locator('[data-testid="mix-a-gar-entities-0"]')).toContainText('配置待修正');
    await expect(page.locator('[data-testid="mix-a-gar-entities-1"]')).toContainText('配置待修正');
    await expect(page.locator('[data-testid="mix-a-gar-entities-1"]')).not.toContainText('A 方实体');

    await page.locator('#mix-a-gar-qty-0').fill('6');
    await expect(page.locator('[data-testid="mix-a-gar-entities-0"]')).toContainText('A 方实体 36 / 120');

    await page.locator('#mix-a-qty-0').fill('');
    await expect(page.locator('[data-testid="mix-a-gar-entities-0"]')).toContainText('配置待修正');
    await expect(page.locator('[data-testid="mix-a-gar-entities-1"]')).toContainText('配置待修正');
    await expect(page.locator('[data-testid="mix-a-gar-entities-0"]')).not.toContainText('A 方实体');
    await expect(page.locator('[data-testid="mix-a-gar-entities-1"]')).not.toContainText('A 方实体');
  });
});
