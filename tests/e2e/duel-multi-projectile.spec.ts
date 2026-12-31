/**
 * issue 2726：多弹丸精度校准与 2D 连射周期端到端回归测试（AC-1 / AC-3 / AC-4）。
 * 覆盖：精锐诸葛弩打攻城锤双段拆解、蜀劲弩手扳指前后独立副弹精度与 360 双列、
 * 同型多弹维京长船 vs 独立副弹亚美尼亚战船、超 120 高棉双箭弩/葡萄牙风琴炮精准分流、
 * 以及数据看板「精锐诸葛弩 vs 重型冲车」已算入卡片。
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

async function expectNoWrappedNumNw(page: import('@playwright/test').Page, scopeSelector: string) {
  const wrapped = await page.locator(scopeSelector).evaluate((root) => {
    const bad: string[] = [];
    for (const el of root.querySelectorAll('.num.nw, .nw')) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const tops = new Set(
        Array.from(el.getClientRects())
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => Math.round(r.top)),
      );
      if (tops.size > 1) {
        const text = (el.textContent ?? '').trim();
        if (text) bad.push(text);
      }
    }
    return bad.slice(0, 10);
  });
  expect(wrapped, `unexpected line-wrap in .nw/.num.nw within ${scopeSelector}`).toEqual([]);
}

test.describe('multi-projectile calibration & UI alignment', () => {
  test('1. Elite Chu Ko Nu vs Battering Ram: volley stats, two-section breakdown, zero stale warning & light/dark 1280', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });
    await openRoute(page, '/duel?a=559.Chinese.4.f&b=1258.Britons.3.&m=1');
    await applyTheme(page, 'light');

    await page.locator('#duel-compare-edit-a').click();
    await expect(page.locator('[data-t="pk-sec-proj-stat-a"]')).toHaveText('1 + 4 副弹');
    await expect(page.locator('[data-t="pk-burst-rof-sub-a"]')).toContainText('含连射');
    await expect(page.locator('#duel-a')).toContainText('实效周期');
    await expect(page.locator('#duel-a')).toContainText('3.287 秒');

    const tab = page.locator('table.duel-tab');
    await expect(tab).toContainText('每轮对照');
    await expect(tab).toContainText('每轮全中');
    await expect(tab).toContainText('每轮期望');
    await expect(tab).toContainText('实效周期');
    await expect(tab).toContainText('12 轮');
    await expect(tab).toContainText('36.2 秒');
    await expect(tab).toContainText('4.56');

    const breakdown = page.locator('[data-t="damage-breakdown"]');
    await expect(breakdown.locator('summary')).toHaveText('查看每轮伤害与加成来源');
    await breakdown.locator('summary').click();
    await expect(page.locator('[data-t="damage-volley-A"]')).toBeVisible();
    await expect(page.locator('[data-t="damage-main-rows-A"]')).toBeVisible();
    await expect(page.locator('[data-t="damage-secondary-rows-A"]')).toBeVisible();
    await expect(page.locator('[data-t="damage-total-A"]')).toHaveText('15');
    await expect(page.locator('[data-t="damage-expected-A"]')).toHaveText('15');
    await expect(page.locator('[data-t="damage-cycle-note-A"]')).toContainText('3.287');

    // 独立副弹已完整建模：不出现过时未建模黄卡
    await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
    const axeTargets = ['#duel-a', 'table.duel-tab', '[data-t="damage-breakdown"]'];
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNumNw(page, '#duel');
    await expectAxeClean(page, { include: axeTargets, tags: AXE_TAGS });

    await applyTheme(page, 'dark');
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page, { include: axeTargets, tags: AXE_TAGS });
  });

  test('2. Shu Arbalester + Bolt Magazine: independent 33% secondary accuracy, Thumb Ring gain & 360px 2-col layout', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    const withThumb = '/duel?a=492.Shu.4.47-199-200-201-211-212-219-437-1069&b=1258.Britons.3.&m=1';
    await openRoute(page, withThumb);
    await applyTheme(page, 'light');

    await page.locator('#duel-compare-edit-a').click();
    await expect(page.locator('[data-t="pk-sec-proj-stat-a"]')).toHaveText('1 + 2 副弹');
    await expect(page.locator('[data-t="pk-split-acc-stat-a"]')).toContainText('主弹 100%');
    await expect(page.locator('[data-t="pk-split-acc-stat-a"]')).toContainText('副弹 33%');

    const tab = page.locator('table.duel-tab');
    await expect(tab).toContainText('2.98');
    await expect(tab).toContainText('59 轮');
    await expect(tab).toContainText('124.3 秒');
    await expect(tab).toContainText('1.39');

    const breakdown = page.locator('[data-t="damage-breakdown"]');
    await breakdown.locator('summary').click();
    const gain = page.locator('[data-t="damage-acc-boost-sec-A"]');
    await expect(gain).toContainText('研究前');
    await expect(gain).toContainText('2.88');
    await expect(gain).toContainText('研究后');
    await expect(gain).toContainText('2.98');
    await expect(gain).toContainText('副弹命中率保持 33%');
    await expect(gain).toContainText('0.10');

    const editToggleBox = await page.locator('#duel-compare-edit-a').boundingBox();
    expect(editToggleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNumNw(page, '#duel');
    await expectAxeClean(page, { include: ['#duel-a', 'table.duel-tab', '[data-t="damage-breakdown"]'], tags: AXE_TAGS });

    // 未点扳指态：主弹 90%，副弹仍 33%，显示不受扳指影响提示
    await openRoute(page, '/duel?a=492.Shu.4.47-199-200-201-211-212-219-1069&b=1258.Britons.3.&m=1');
    await expect(page.locator('table.duel-tab')).toContainText('2.88');
    await expect(page.locator('table.duel-tab')).toContainText('61 轮');
    await page.locator('[data-t="damage-breakdown"] summary').click();
    await expect(page.locator('[data-t="damage-sec-thumb-note-A"]')).toContainText('弩箭匣的副弹独立判定命中，不受扳指影响。');
  });

  test('3. Viking Elite Longboat (same-type x4) vs Armenian Galleon (1 + 1 secondary): unified volley table on 360px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await openRoute(page, '/duel?a=533.Vikings.4.f&b=442.Armenians.4.f&m=1');
    await applyTheme(page, 'dark');

    await page.locator('#duel-compare-edit-a').click();
    await page.locator('#duel-compare-edit-b').click();
    await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×4');
    await expect(page.locator('[data-t="pk-sec-proj-stat-b"]')).toHaveText('1 + 1 副弹');

    const tab = page.locator('table.duel-tab');
    await expect(tab).toContainText('每轮对照');
    await expect(tab).toContainText('实效周期');
    await expect(tab.locator('tbody tr', { hasText: '实效周期' }).locator('td')).toHaveText(['3 秒', '3 秒']);
    await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNumNw(page, '#duel');
    await expectAxeClean(page, { include: ['#duel-a', '#duel-b', 'table.duel-tab', '[data-t="damage-breakdown"]'], tags: AXE_TAGS });
  });

  test('4. Over-120 analytic fallback: Khmer Double Crossbow pass-through & Organ Gun scatter notices + neutral ledger summary', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });
    await openRoute(page, '/duel?a=542.Khmer.4.47-623&b=1001.Portuguese.4.&m=n&na=121&nb=121');
    await applyTheme(page, 'light');

    const warn = page.locator('[data-t="pk-unmodeled"]');
    await expect(warn).toBeVisible();
    await expect(warn).toContainText('快速解析未计入以下效果');
    await expect(warn).toContainText('A 方有 121 个实体，B 方有 121 个实体。两侧均需减至 120 个以内才可使用 2D 仿真。');
    await expect(warn).toContainText('双箭弩 · 副弹穿透');
    await expect(warn).toContainText('已计入主弹和副弹对单个目标的伤害。副弹对后排的穿透伤害仅在 2D 仿真中计算。');
    await expect(warn).toContainText('风琴炮散射');
    await expect(warn).toContainText('目录准确度 0%。主弹按每击命中主目标估算，散射弹的伤害未计入。');
    await expect(warn.locator('[data-t="pk-unmodeled-recoverable-badge"]').first()).toHaveText('仅 2D 实算');

    const ledgerCard = page.locator('[data-t="pk-modeled-card"]');
    await expect(ledgerCard).toBeVisible();
    await page.locator('[data-t="duel-ledger-disclosure"] summary').click();
    const ledgerTable = page.locator('[data-t="duel-ledger-table"]');
    await expect(ledgerTable).toContainText('已计入');
    await expect(ledgerTable).toContainText('已计入每轮期望 17 点，周期 3.6 秒。快速解析不记录逐发命中和实际贡献。');
    await expect(ledgerTable).not.toContainText('回落无数据');

    await page.locator('[data-t="damage-breakdown"] summary').click();
    await expect(page.locator('[data-t="damage-pass-A"]')).toContainText('5.5 点');
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNumNw(page, '#duel');
    await expectAxeClean(page, { include: ['#duel-a', '#duel-b', 'table.duel-tab', '[data-t="damage-breakdown"]'], tags: AXE_TAGS });
  });

  test('5. Dashboard mechanisms: Elite Chu Ko Nu vs Heavy Ram moved to modeled pane with dynamic 5 dmg & working PK link', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 960 });
    await openRoute(page, '/dashboards/mechanisms');
    await applyTheme(page, 'light');

    const modeledPane = page.locator('section.combat-special-pane').filter({ hasText: '单挑工具已算入' });
    const unmodeledPane = page.locator('section.combat-special-pane').filter({ hasText: '工具尚未完全模拟' });
    const chuCard = modeledPane.locator('[data-mechanism-id="chu-ko-nu-vs-heavy-ram"]');
    await expect(chuCard).toBeVisible();
    await expect(modeledPane.locator('article.combat-mini-card').first()).toHaveAttribute('data-mechanism-id', 'chu-ko-nu-vs-heavy-ram');
    await expect(chuCard).toContainText('全中每轮 5 伤');
    await expect(chuCard).toContainText('1 + 4 × 1 = 5 点。');
    await expect(unmodeledPane.locator('[data-mechanism-id="chu-ko-nu-vs-heavy-ram"]')).toHaveCount(0);
    await expect(unmodeledPane).not.toContainText('诸葛弩');
    await expect(unmodeledPane).not.toContainText('精锐诸葛弩');
    await expect(unmodeledPane).not.toContainText('次级弹含');
    await expect(unmodeledPane).toContainText('统一收录 6 个锚点组、8 条去重短句');
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNumNw(page, '#dash-combat-special');
    await expectAxeClean(page, { tags: AXE_TAGS });

    await chuCard.getByRole('link', { name: 'PK 验证' }).click();
    await expect(page).toHaveURL(/#\/duel\?a=559\.Chinese\.4\.f&b=548\.Celts\.4\.f&m=1/);
    await expect(page.locator('table.duel-tab')).toContainText('76 轮');
  });
});
