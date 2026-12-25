/**
 * issue 2586：地形/建筑摆位敏感度雷达、分侧散阵、二期机制贡献账本、炮塔 4 态增弹提示、
 * 光环置后提醒与混编 7 组高光战术预设端到端回归。
 */
import { AXE_WCAG21, buildMixedDuelHash } from './helpers/duel';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  hashParams,
  openRoute,
  test,
} from './helpers/journey';

test.describe('issue 2586: 三路径首屏零插入与 390x844 同屏', () => {
  const cases = [
    { name: '莫纳斯帕平地群战', url: '/duel?m=w&a=1805.Georgians.4.f&b=207.Hindustanis.4.f&bud=4000' },
    { name: '罗马重型弩炮窄口', url: '/duel?m=n&a=542.Romans.4.f&b=569.Franks.4.f&na=36&nb=28&tf=c' },
    { name: '凯尔特中投友伤关闭', url: '/duel?m=n&a=550.Celts.4.f&b=569.Franks.4.f&na=6&nb=25&ff=0' },
    { name: '格鲁吉亚 1v1', url: '/duel?m=1&a=1805.Georgians.4.f&b=207.Hindustanis.4.f' },
    {
      name: '混编含阵前城堡',
      url: buildMixedDuelHash(
        {
          civ: 'Teutons',
          age: '4',
          techs: ['11'],
          rows: [{ uid: '554', qty: '20' }],
          buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '554', qty: '10', entry: 'enter' }] }],
        },
        { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '40' }] },
      ),
    },
  ];

  for (const c of cases) {
    test(`390x844 胜负头与回放之间零插入且播放控件同屏可见：${c.name}`, async ({ page }) => {
      await openRoute(page, c.url, '[data-t="battle-replay"]', { viewport: { width: 390, height: 844 } });
      // 点「看结果」不补滚
      const stickyJump = page.locator('[data-t="duel-sticky-jump"]');
      if (await stickyJump.isVisible()) {
        await stickyJump.click();
      } else {
        await page.locator('[data-t="battle-replay"]').scrollIntoViewIfNeeded();
      }
      // 校验 DuelOutcomeHeader 的紧邻兄弟元素就是 BattleReplay（零块级插入）
      const nextIsReplay = await page.evaluate(() => {
        const header = document.querySelector('[data-t="duel-outcome-head"]');
        if (!header || !header.nextElementSibling) return false;
        return header.nextElementSibling.matches('[data-t="battle-replay"]');
      });
      expect(nextIsReplay, `${c.name}: header and replay must be adjacent`).toBe(true);

      // 校验账本 [data-t="pk-modeled-card"]（若存在）在 BattleReplay 下方
      const ledgerBelow = await page.evaluate(() => {
        const replay = document.querySelector('[data-t="battle-replay"]');
        const ledger = document.querySelector('[data-t="pk-modeled-card"]');
        if (!replay || !ledger) return true;
        return Boolean(replay.compareDocumentPosition(ledger) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      expect(ledgerBelow).toBe(true);

      // 校验全部播放控件底边 < 844px（视口首屏）
      const controlBottom = await page.evaluate(() => {
        const head = document.querySelector('[data-t="duel-outcome-head"]');
        head?.scrollIntoView({ block: 'start' });
        const btns = Array.from(document.querySelectorAll('[data-t="battle-replay"] .br-controls button'));
        return btns.length ? Math.max(...btns.map((b) => b.getBoundingClientRect().bottom)) : 0;
      });
      expect(controlBottom).toBeGreaterThan(0);
      expect(controlBottom).toBeLessThanOrEqual(844);
      await expect(page.locator('#duel')).not.toContainText('本机计算耗时');
    });
  }
});

test('雷达扫描反转、点播切换、返回基准与主动改参清空（含零 computeMs）', async ({ page }) => {
  await openRoute(page, '/duel?m=w&a=1805.Georgians.4.f&b=207.Hindustanis.4.f&bud=4000', '[data-t="duel-radar-scan"]', {
    viewport: { width: 1280, height: 900 },
  });
  await page.locator('[data-t="duel-radar-scan"]').click();
  await expect(page.locator('[data-t="duel-radar-table"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="duel-radar-row-std-el-a"]')).toContainText('反转', { timeout: 20_000 });

  // 点播 A 高地行 -> 更新 URL 与当前标记
  await page.locator('[data-t="duel-radar-row-std-el-a"] button').click();
  await expect.poll(() => hashParams(page).get('el')).toBe('a');
  await expect(page.locator('[data-t="duel-radar-row-std-el-a"]')).toHaveAttribute('data-current', '1');
  await expect(page.locator('[data-t="duel-radar-restore"]')).toBeVisible();

  // 返回扫描前原配置
  await page.locator('[data-t="duel-radar-restore"]').click();
  await expect.poll(() => hashParams(page).get('el')).toBeNull();
  await expect(page.locator('[data-t="duel-radar-row-std-flat"]')).toHaveAttribute('data-current', '1');

  // 主动改参清表
  await page.locator('[data-t="duel-env-el-b"]').click();
  await expect(page.locator('[data-t="duel-radar-table"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-radar-notice"]')).toContainText('配置已更改');
  await expect(page.locator('#duel')).not.toContainText('computeMs');
  await expectAxeClean(page, AXE_WCAG21);
});

test('分侧散阵 tf=c&sf=a 正交、互换翻转 sf=b 与旧 tf=s 规范化', async ({ page }) => {
  await openRoute(page, '/duel?m=n&a=492.Britons.4.f&b=550.Celts.4.f&na=20&nb=4&tf=s', '[data-t="battle-replay"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect.poll(() => hashParams(page).get('sf')).toBe('ab');
  await expect.poll(() => hashParams(page).get('tf')).toBeNull();
  await expect(page.locator('[data-t="duel-env-sf-a"]')).toBeChecked();
  await expect(page.locator('[data-t="duel-env-sf-b"]')).toBeChecked();

  // 取消 B 散阵并切窄口
  await page.locator('[data-t="duel-env-sf-b"]').uncheck();
  await page.locator('[data-t="duel-env-tf-chokepoint"]').click();
  await expect.poll(() => hashParams(page).get('sf')).toBe('a');
  await expect.poll(() => hashParams(page).get('tf')).toBe('c');

  // 互换双方应翻转 sf=a -> sf=b
  await page.locator('#duel .duel-swap').click();
  await expect.poll(() => hashParams(page).get('sf')).toBe('b');
  await expect.poll(() => hashParams(page).get('tf')).toBe('c');
});

test('混编顶栏 Tab 直达规则、7 组高光预设载入/撤销、光环移位与炮塔 4 态提示', async ({ page }) => {
  const url = buildMixedDuelHash(
    {
      civ: 'Wei',
      age: '4',
      techs: ['1062'],
      rows: [{ uid: '1954', qty: '1' }, { uid: '1951', qty: '20' }],
    },
    {
      civ: 'Byzantines',
      age: '4',
      techs: [],
      rows: [{ uid: '569', qty: '20' }],
      buildings: [{ bid: '236', pos: 'rear', garrison: [{ uid: '5', qty: '5', entry: 'enter' }] }],
    },
    { seed: 7777 },
  );
  await openRoute(page, url, '[data-testid="mixed-duel"]', { viewport: { width: 1280, height: 900 } });

  // Tab 从 #duel-mode-mix 永远直达 .mix-rules > details > summary
  await page.locator('#duel-mode-mix').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.mix-rules > details > summary')).toBeFocused();

  // 拜占庭炮塔驻 5 火枪 -> 上限锁定提示
  await page.locator('[data-t="mix-b-bldg-slot-0"] .mix-bldg-summary-btn').click();
  await expect(page.locator('[data-t="mix-b-bldg-volley-hint-0"]')).toContainText('齐射上限为 1，驻军不增弹');

  // 曹操位于第 1 行 -> 光环置后温和提示与移至近战末行（保留自定义种子 7777）
  await expect(page.locator('[data-t="mix-a-aura-hint-0"]')).toBeVisible();
  await page.locator('[data-t="mix-a-aura-move-0"]').click();
  await expect.poll(() => hashParams(page).get('seed')).toBe('7777');
  await expect(page.locator('[data-t="mix-a-aura-hint-0"]')).toHaveCount(0);

  // 展开高光预设 -> 7 组 -> 载入预设 2（罗马 36 重型弩炮 vs 法兰克 28 游侠）-> 回执与撤销
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await expect(page.locator('[data-t="mix-presets-panel"] [data-t^="mix-preset-item-"]')).toHaveCount(7);
  await page.locator('[data-t="mix-preset-load-choke-scorpion"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toContainText('已载入窄口穿透');
  await expect(page.locator('[data-t="battle-replay"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="mix-preset-undo"]')).toBeVisible();

  // 撤销恢复原配置
  await page.locator('[data-t="mix-preset-undo"]').click();
  await expect(page.locator('[data-t="mix-preset-receipt"]')).toHaveCount(0);
  await expect.poll(() => hashParams(page).get('seed')).toBe('7777');

  // 360 宽浅深双主题零溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoHorizontalOverflow(page, '360 light');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await expectNoHorizontalOverflow(page, '360 dark');
  await expectAxeClean(page, AXE_WCAG21);
});
