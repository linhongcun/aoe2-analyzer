/**
 * Duel 1v1 key clash copy journey: same-source verification, swap, non-counterintuitive positive cases,
 * same-name/long-name/true-zero, non-qualifying modes/fallbacks, and 3-width dual-theme same-screen layout.
 */
import { buildMixedDuelHash } from './helpers/duel';
import { expect, expectNoHorizontalOverflow, openRoute, test } from './helpers/journey';

test('1v1 关键交手短句：主例核对、互换、反问非必要、同名/长名/真零及全部无句边界', async ({ page }) => {
  const head = page.locator('[data-t="duel-outcome-head"]');
  const clash = page.locator('[data-t="duel-key-clash"]');
  const damage = page.locator('[data-t="duel-damage-analysis"]');
  const main = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';

  await openRoute(page, main, '.br-range', { viewport: { width: 1280, height: 900 } });
  await expect(clash).toHaveCount(1);
  await expect(head).toHaveClass(/has-key-clash/);
  await expect(clash).toHaveText('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
  await expect(clash.locator('.is-a')).toHaveText('第 4 击');
  await expect(clash.locator('.is-b')).toHaveText('3 次');
  await expect(head).toContainText('含接近 6.2 游戏秒');
  await expect(head).toContainText('近战接敌 0.45 秒');
  await expect(head).toContainText('终局剩余生命 81 / 192');
  await expect(head).toContainText('约 42%');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('192');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('60');
  await expect(page.locator('[data-t="duel-hit-point-ab-a-0"]')).toContainText('0.5');
  await expect(page.locator('[data-t="duel-hit-point-ab-a-1"]')).toContainText('2.4');
  await expect(page.locator('[data-t="duel-hit-point-ab-a-2"]')).toContainText('4.3');
  await expect(page.locator('[data-t="duel-hit-point-ab-a-3"]')).toContainText('6.2');
  await expect(page.locator('[data-t="duel-hit-point-ba-b-0"]')).toContainText('0.5');
  await expect(page.locator('[data-t="duel-hit-point-ba-b-1"]')).toContainText('2.8');
  await expect(page.locator('[data-t="duel-hit-point-ba-b-2"]')).toContainText('5');
  await expect(damage).toContainText('+32');
  await damage.getByText('查看逐击伤害与加成来源', { exact: true }).click();
  await expect(damage).toContainText('37');
  await expect(damage).toContainText('15');
  await expect(damage).toContainText('5.7');
  await expect(damage).toContainText('6');
  await expect(head).not.toContainText('5.7');
  await expect(head).not.toContainText('+32');
  await expect(head).not.toContainText('37');

  // 悬浮条不含短句
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const sticky = page.getByTestId('duel-sticky-result');
  await expect(sticky).toBeVisible();
  await expect(sticky.locator('[data-t="duel-key-clash"]')).toHaveCount(0);
  await expect(sticky).not.toContainText('终局 ·');
  await page.setViewportSize({ width: 1280, height: 900 });

  // 互换双方与还原
  const swap = page.getByRole('button', { name: '互换 A、B 双方', exact: true });
  await swap.click();
  await expect(head).toContainText('B · 游侠 获胜');
  await expect(clash).toHaveText('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
  await expect(clash.locator('.is-b')).toHaveText('第 4 击');
  await expect(clash.locator('.is-a')).toHaveText('3 次');
  await swap.click();
  await expect(head).toContainText('A · 游侠 获胜');
  await expect(clash.locator('.is-a')).toHaveText('第 4 击');

  // 反问非必要条件：el=b 与 A 无科技
  for (const [url, remain] of [
    [`${main}&el=b`, '3.75 / 60'],
    ['/duel?a=569.Franks.4.&b=359.Japanese.4.f&m=1', '5 / 60'],
  ] as const) {
    await openRoute(page, url, '.br-range', { viewport: { width: 1280, height: 900 } });
    await expect(head).toContainText('9.5 游戏秒');
    await expect(head).toContainText(remain);
    await expect(clash).toHaveText('终局 · 长戟兵第 5 击取胜，游侠命中 5 次。');
    await expect(page.locator('[data-t="duel-damage-answer"]')).not.toContainText('为什么还是输了');
  }

  // 同名与真零命中
  await openRoute(page, '/duel?a=569.Franks.4.f&b=569.Franks.4.&m=1', '.br-range');
  await expect(clash).toHaveText('终局 · A 方第 12 击取胜，B 方命中 12 次。');
  await openRoute(page, '/duel?a=531.Franks.4.f&b=83.Franks.1..&m=1', '.br-range');
  await expect(clash).toHaveText('终局 · 精锐掷斧兵第 3 击取胜，村民命中 0 次。');

  // 长名：桌面全名、窄屏阵营代称且仅一条
  await openRoute(page, '/duel?a=871.Magyars.4.f&b=534.Celts.4.f&m=1', '.br-range', { viewport: { width: 1280, height: 900 } });
  await expect(clash).toHaveText('终局 · 精锐靛蓝突袭者第 7 击取胜，精锐马扎尔骠骑命中 7 次。');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(clash).toHaveCount(1);
  await expect(clash).toHaveText('终局 · B 方第 7 击取胜，A 方命中 7 次。');

  // 全部无句模式与降级边界
  const fort = { civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front' as const, garrison: [] }] };
  const noCopyRoutes: readonly [string, string][] = [
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=3000', '.br-range'],
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10', '.br-range'],
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=1&nb=1', '.br-range'],
    ['/duel?a=569.Franks.4.f&b=569.Franks.4.f&m=1', '.br-range'],
    [buildMixedDuelHash(fort, fort), '.br-range'],
    [buildMixedDuelHash({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }), '.br-range'],
    [buildMixedDuelHash({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }, { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] }), '.br-range'],
    ['/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=121&nb=121', '[data-t="replay-fallback"]'],
    ['/duel?a=440.Franks.4.f&b=359.Japanese.4.f&m=1', '#duel-res'],
    ['/duel?a=1227.Bulgarians.4.f&b=330.Byzantines.4.f&m=1', '.br-range'],
    ['/duel?a=125.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="pk-no-attack"]'],
  ];
  for (const [url, ready] of noCopyRoutes) {
    await openRoute(page, url, ready, { viewport: { width: 1280, height: 900 } });
    await expect(clash, url).toHaveCount(0);
    await expect(head, url).not.toHaveClass(/has-key-clash/);
  }

  // 预算 100 无句，回到主例只出现一条
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=r&bud=100', '#duel-res[role="alert"]');
  await expect(clash).toHaveCount(0);
  await openRoute(page, main, '.br-range');
  await expect(clash).toHaveCount(1);
  await expect(clash).toHaveText('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
});

test('1v1 关键交手短句三宽双主题同屏、看结果零补滚与数字单行', async ({ browser }) => {
  const main = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';
  const viewports = [
    { width: 1280, height: 900, mobile: false },
    { width: 390, height: 844, mobile: true },
    { width: 360, height: 800, mobile: true },
  ] as const;

  for (const vp of viewports) {
    for (const theme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.mobile, isMobile: vp.mobile });
      const page = await ctx.newPage();
      try {
        await openRoute(page, main, '.br-range', { viewport: { width: vp.width, height: vp.height }, theme, waitFonts: true });
        await expectNoHorizontalOverflow(page);
        if (vp.mobile) {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
          const sticky = page.getByTestId('duel-sticky-result');
          await expect(sticky).toBeVisible();
          await expect(sticky.locator('[data-t="duel-key-clash"]')).toHaveCount(0);
          await sticky.getByRole('button', { name: '看结果' }).tap();
          await expect(sticky).toHaveCount(0);
          await expect(page.locator('.duel-outcome-head h2.duel-win')).toBeFocused();
          await page.waitForFunction(() => {
            const top = document.querySelector('.duel-outcome-head')?.getBoundingClientRect().top ?? 999;
            return top >= 58 && top <= 80;
          }, undefined, { timeout: 3000 });
        } else {
          await page.evaluate(() => {
            document.querySelector('.duel-outcome-head')?.scrollIntoView({ block: 'start', behavior: 'instant' });
          });
        }

        const metrics = await page.evaluate((isMobile) => {
          const header = document.querySelector('header.topbar, .topbar') as HTMLElement | null;
          const safeTop = header ? header.getBoundingClientRect().bottom : 0;
          const safeBottom = window.innerHeight;
          const checkBox = (sel: string) => {
            const el = document.querySelector(sel) as HTMLElement | null;
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { sel, top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height, inside: r.top >= safeTop - 1 && r.bottom <= safeBottom + 1 && r.left >= -1 && r.right <= window.innerWidth + 1 };
          };
          const sels = [
            '.duel-outcome-head',
            '[data-t="duel-key-clash"]',
            '[data-t="replay-stage-canvas"]',
            '.br-time-pill',
            '.br-sides',
            '.br-markers',
            '.br-range',
            '.br-btn-pri',
            '.br-speed',
          ];
          if (isMobile && window.innerWidth >= 390) sels.push('[data-t="replay-details-toggle"]');
          const statTops = Array.from(document.querySelectorAll('.duel-key-clash .num.nw, .duel-outcome-head .num.nw'))
            .filter((el) => (el as HTMLElement).offsetParent !== null)
            .map((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const rects = Array.from(range.getClientRects()).filter((x) => x.width > 0.5 && x.height > 0.5);
            const tops = new Set(rects.map((x) => Math.round(x.top)));
            return { text: el.textContent?.trim() ?? '', rectTopCount: tops.size };
          });
          const targets = Array.from(document.querySelectorAll('.duel-back-config, .br-markers button, .br-actions button, .br-speed button'))
            .filter((el) => (el as HTMLElement).offsetParent !== null)
            .map((el) => {
              const r = el.getBoundingClientRect();
              return { text: el.textContent?.trim() || el.getAttribute('aria-label') || '', w: r.width, h: r.height };
            });
          const keyClashEl = document.querySelector('[data-t="duel-key-clash"]');
          return {
            safeTop, safeBottom, scrollY: window.scrollY,
            boxes: sels.map(checkBox),
            statTops,
            targets,
            keyClashTabIndex: keyClashEl?.getAttribute('tabindex'),
            keyClashRole: keyClashEl?.getAttribute('role'),
            keyClashLive: keyClashEl?.getAttribute('aria-live'),
          };
        }, vp.mobile);

        for (const box of metrics.boxes) {
          expect(box, `${vp.width} ${theme} ${box?.sel}`).not.toBeNull();
          expect(box!.inside, `${vp.width} ${theme} ${JSON.stringify(box)}`).toBe(true);
        }
        for (const s of metrics.statTops) {
          expect(s.rectTopCount, `${vp.width} ${theme} wrapped num: ${s.text}`).toBe(1);
        }
        for (const t of metrics.targets) {
          expect(t.w, `${vp.width} ${theme} target w: ${t.text}`).toBeGreaterThanOrEqual(43.5);
          expect(t.h, `${vp.width} ${theme} target h: ${t.text}`).toBeGreaterThanOrEqual(43.5);
        }
        expect(metrics.keyClashTabIndex).toBeNull();
        expect(metrics.keyClashRole).toBeNull();
        expect(metrics.keyClashLive).toBeNull();

        await page.locator('.duel-outcome-head h2.duel-win').focus();
        await page.keyboard.press('Tab');
        await expect(page.locator('.duel-back-config')).toBeFocused();
      } finally {
        await ctx.close();
      }
    }
  }
});
