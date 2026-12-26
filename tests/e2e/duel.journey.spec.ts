/**
 * Duel core journey: 4-mode switching, A/B swap, cost discounts, upgrade comparison,
 * result breakdown & hit timeline, invalid drafts, stepper geometry, cap compare & mobile layout.
 */
import { AXE_WCAG21, buildMixedDuelHash, clickReplayMarker, ensureDuelSideExpanded, expectReplayAligned, measureStepperTrio, openDetails, replayViewState } from './helpers/duel';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  expectUnobscured44Targets,
  hashParams,
  openRoute,
  test,
  withIsolatedPage,
} from './helpers/journey';

const AB = 'a=359.Byzantines.4.f.&b=569.Franks.4.f.';

test('core modes, A/B swap, unavailable unit & broken deep-link recovery', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=1', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  const mode = page.getByRole('radiogroup', { name: '模式', exact: true });
  await expect(mode.getByRole('radio')).toHaveCount(4);

  const beforeUrl = page.url();
  const swap = page.getByRole('button', { name: '互换 A、B 双方', exact: true });
  await swap.click();
  expect(hashParams(page).get('a')).toBe('359.Japanese.4.f');
  expect(hashParams(page).get('b')).toBe('569.Franks.4.f');
  await swap.click();
  expect(page.url()).toBe(beforeUrl);

  await openRoute(page, '/duel?a=38.Franks.3.f&b=329.Berbers.3.f&m=r&bud=3000', '#duel-res');
  await swap.click();
  expect(hashParams(page).get('bud')).toBe('3000');
  expect(hashParams(page).get('a')).toBe('329.Berbers.3.f');

  await openRoute(page, '/duel?a=569.Aztecs.4.f.&b=359.Japanese.4.f.&m=1', '#duel-a');
  const mixRadio = mode.getByRole('radio', { name: '混编', exact: true });
  await expect(mixRadio).toBeDisabled();
  await expect(page.locator('#duel-mix-unavail-hint')).toHaveText('请先修正不可用单位，再进入混编。');
  await expect(page.locator('#duel-res')).toHaveCount(0);

  await openRoute(page, '/duel?a=999999.NoSuchCiv.9.x.&b=38.Franks.3.f.&m=1', '#duel-res');
  await expect(page.locator('[role="status"]').first()).toBeVisible();
});

test('equal resource & gather time: civ discounts, half-price, popover, trade ratio & upgrade diff', async ({ page }) => {
  await openRoute(page, `/duel?m=r&bud=3000&${AB}`, '[data-t="duel-compare-a"]', { viewport: { width: 1280, height: 900 } });
  await ensureDuelSideExpanded(page, 'a');
  const costA = page.locator('[data-t="pk-cost-a"]');
  const costB = page.locator('[data-t="pk-cost-b"]');
  await expect(costA.locator('[data-t="pk-count"] b')).toHaveText('66');
  await expect(costA.locator('[data-t="pk-applied"]')).toContainText('已计入：拜占庭');
  await expect(costB.locator('[data-t="pk-count"] b')).toHaveText('22');

  await openRoute(page, '/duel?m=r&bud=3000&a=24.Koreans.3.c.&b=569.Franks.4.f.', '[data-t="duel-compare-a"]');
  await expect(page.locator('[data-t="duel-compare-a"] [data-t="pk-price"]')).toContainText('12.5');

  await openRoute(page, '/duel?m=r&bud=3000&a=441.Magyars.4.f.&b=359.Japanese.4.f.', '[data-t="duel-compare-a"]');
  await ensureDuelSideExpanded(page, 'a');
  await costA.locator('[data-t="pk-src-btn"]').click();
  await expect(costA.locator('[data-t="pk-pop"]')).toBeVisible();
  await expect(costA.locator('[data-t="pk-nocost"]')).toContainText('近战攻击升级免费');
  await page.keyboard.press('Escape');
  await expect(costA.locator('[data-t="pk-pop"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', '[data-t="pk-trade"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await replay.locator('[data-t="replay-marker-end"]').click();
  const lostA = Number((await replay.locator('[data-t="replay-live-lost-a"]').textContent())?.trim());
  const lostB = Number((await replay.locator('[data-t="replay-live-lost-b"]').textContent())?.trim());
  expect(lostA).toBeGreaterThan(0);
  expect(lostB).toBeGreaterThan(0);
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(`1 : ${(lostB / lostA).toFixed(2)}`);

  await openRoute(page, '/duel?a=38.Franks.3.f.&b=329.Berbers.3.f.&m=t&vil=10&min=10', '#duel-res');
  await expect(page.locator('#duel')).toContainText('不含播种');

  await openRoute(page, '/duel?a=38.Byzantines.3.&b=38.Byzantines.3.&m=1', '[data-t="upgrade-comparison"]');
  const comp = await openDetails(page, '[data-t="upgrade-comparison"]');
  await comp.getByRole('button', { name: '保存为升级前', exact: true }).click();
  await ensureDuelSideExpanded(page, 'a');
  const techDetails = await openDetails(page, '#duel-a details.duel-tech');
  await techDetails
    .locator('.simt')
    .filter({ has: page.getByRole('link', { name: '锻造', exact: true }) })
    .locator('label input[type="checkbox"]')
    .check();
  await expect(comp.locator('[data-t="upgrade-added"]')).toContainText('锻造');
  await expect(comp.locator('[data-metric="ab-hits"] td').nth(1).locator('[data-t="upgrade-value"]')).toHaveText(/^12($|[^\d.])/);
  await comp.getByRole('button', { name: '清除比较' }).click();
  await expect(comp.locator('[data-metric]')).toHaveCount(0);
});

test('result header, damage analysis, hit timeline keyboard jump & monk static fallback', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="battle-replay"]', {
    viewport: { width: 1280, height: 900 },
  });
  const head = page.locator('[data-t="duel-outcome-head"]');
  await expect(head).toContainText('A · 游侠 获胜');
  await expect(head).toContainText('2D 逐单位仿真');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('192');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('60');

  const slider = page.getByRole('slider', { name: '回放时间进度' });
  await slider.focus();
  await slider.press('End');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('81');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('0');

  const damage = page.locator('[data-t="duel-damage-analysis"]');
  await damage.getByText('查看逐击伤害与加成来源', { exact: true }).click();
  await expect(damage).toContainText('+32');
  await expect(page.locator('[data-t="duel-hit-timeline"] button')).toHaveCount(7);
  await page.locator('[data-t="duel-hit-point-ab-a-0"]').click();
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('155');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('45');

  // Tech details & upgrade chevron keyboard toggle
  await ensureDuelSideExpanded(page, 'a');
  const techA = page.locator('#duel-a .duel-tech');
  await techA.locator('> summary').focus();
  await page.keyboard.press('Enter');
  expect(await techA.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);

  // Monk static fallback (no regular attack)
  await openRoute(page, '/duel?a=125.Franks.4.f&b=359.Japanese.4.f&m=1', '#duel-res');
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toContainText('静态对照');
  await expect(page.locator('[data-t="pk-no-attack"]')).toContainText('A 方僧侣没有普通攻击');
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toHaveCount(0);
});

test('1v1 hit timeline explicit review scroll, keyboard focus, playback cut-in & no-scroll guard', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="battle-replay"]', {
    viewport: { width: 1280, height: 850 },
  });
  const replay = page.locator('[data-t="battle-replay"]');
  const range = replay.locator('[data-t="replay-range"]');
  const playButton = replay.locator('.br-btn-pri');
  const firstHit = page.locator('[data-t="duel-hit-point-ab-a-0"]');
  const midHit = page.locator('[data-t="duel-hit-point-ba-b-2"]');

  await midHit.scrollIntoViewIfNeeded();
  await midHit.click();
  await expectReplayAligned(page, 72);
  let state = await replayViewState(page);
  expect(state.timeText).toBe('5 秒');
  expect(state.playText).toBe('播放');
  expect(state.activeTestId).toBe('battle-replay');
  expect(state.activeOutlineStyle).toBe('none');
  expect(state.headTop).toBeGreaterThanOrEqual(72);
  expect(state.canvasBottom).toBeLessThanOrEqual(state.viewportHeight - 8);
  await page.keyboard.press('Tab');
  await expect(replay.locator('[data-t="replay-marker-start"]')).toBeFocused();

  await midHit.scrollIntoViewIfNeeded();
  await midHit.focus();
  await page.keyboard.press('Space');
  await expectReplayAligned(page, 72);
  state = await replayViewState(page);
  expect(state.activeTestId).toBe('replay-range');
  expect(state.activeOutlineStyle).toBe('solid');
  await expect(range).toHaveAttribute('aria-valuetext', '5 秒，近战接敌 · 换血中');
  await page.keyboard.press('ArrowRight');
  await expect(range).toHaveAttribute('aria-valuetext', '5.1 秒，近战接敌 · 换血中');
  await page.keyboard.press('ArrowLeft');
  await expect(range).toHaveAttribute('aria-valuetext', '5 秒，近战接敌 · 换血中');
  await page.keyboard.press('Tab');
  await expect(playButton).toBeFocused();

  await replay.getByRole('button', { name: '重播', exact: true }).click();
  await expect(playButton).toContainText('暂停');
  await firstHit.scrollIntoViewIfNeeded();
  await firstHit.click();
  await expectReplayAligned(page, 72);
  state = await replayViewState(page);
  expect(state.timeText).toBe('0.5 秒');
  expect(state.playText).toBe('播放');
  await playButton.click();
  await expect(playButton).toContainText('暂停');
  await expect.poll(async () => (await replayViewState(page)).timeText).not.toBe('0.5 秒');
  await playButton.click();
  await expect(playButton).toContainText('播放');

  await page.setViewportSize({ width: 1280, height: 1600 });
  const scrollTargetY = await page.evaluate(() => Math.max(0, Math.round(window.scrollY + (document.querySelector('[data-t="duel-outcome-head"]')?.getBoundingClientRect().top ?? 0) - 120)));
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'auto' }), scrollTargetY);
  await expect.poll(async () => (await replayViewState(page)).scrollY).toBe(scrollTargetY);
  const visibleState = await replayViewState(page);
  expect(visibleState.headTop).toBeGreaterThanOrEqual(72);
  expect(visibleState.canvasBottom).toBeLessThanOrEqual(visibleState.viewportHeight - 8);
  await midHit.click();
  await page.waitForTimeout(350);
  state = await replayViewState(page);
  expect(state.scrollY).toBe(scrollTargetY);
  expect(state.activeTestId).toBe('duel-hit-point-ba-b-2');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  expect((await replayViewState(page)).scrollY).toBe(scrollTargetY);
  await replay.locator('[data-t="replay-marker-end"]').click();
  await page.waitForTimeout(150);
  expect((await replayViewState(page)).scrollY).toBe(scrollTargetY);
  await range.focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  expect((await replayViewState(page)).scrollY).toBe(scrollTargetY);
});

test('dense hit list replay review stays open & short-screen compact layout', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (mobile) => {
      await openRoute(mobile, '/duel?a=558.Persians.4.f&b=558.Persians.4.f&m=1', '[data-t="duel-hit-list-details"]', {
        viewport: { width: 390, height: 850 },
      });
      const details = mobile.locator('[data-t="duel-hit-list-details"]');
      await details.locator('summary').click();
      await expect(details).toHaveJSProperty('open', true);
      const rows = details.locator('ol button');
      await expect(rows).toHaveCount(62);

      await rows.last().scrollIntoViewIfNeeded();
      await rows.last().tap();
      await expectReplayAligned(mobile, 68);
      let state = await replayViewState(mobile);
      expect(state.timeText).toBe('60.8 秒');
      expect(state.detailsOpen).toBe(true);
      expect(state.activeTestId).toBe('battle-replay');
      expect(state.activeOutlineStyle).toBe('none');
      expect(state.stickyCount).toBe(0);
      expect(state.canvasBottom).toBeLessThanOrEqual(state.viewportHeight - 8);
      expect(state.playBottom).toBeLessThanOrEqual(state.viewportHeight - 8);

      await rows.nth(30).scrollIntoViewIfNeeded();
      await rows.nth(30).focus();
      await mobile.keyboard.press('Enter');
      await expectReplayAligned(mobile, 68);
      state = await replayViewState(mobile);
      expect(state.timeText).toBe('30.8 秒');
      expect(state.detailsOpen).toBe(true);
      expect(state.activeTestId).toBe('replay-range');
      expect(state.activeOutlineStyle).toBe('solid');

      await rows.first().scrollIntoViewIfNeeded();
      await rows.first().tap();
      await expectReplayAligned(mobile, 68);
      state = await replayViewState(mobile);
      expect(state.timeText).toBe('0.8 秒');
      expect(state.detailsOpen).toBe(true);
    },
    { width: 390, height: 850 },
    { isMobile: true, hasTouch: true },
  );

  await withIsolatedPage(
    browser,
    async (short) => {
      await short.emulateMedia({ reducedMotion: 'reduce' });
      await openRoute(short, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="battle-replay"]', {
        viewport: { width: 360, height: 640 },
      });
      const hit = short.locator('[data-t="duel-hit-point-ba-b-2"]');
      const recordScrollBehavior = async () => {
        await short.evaluate(() => {
          const win = window as Window & { __reviewScrollBehaviors?: string[] };
          win.__reviewScrollBehaviors = [];
          const original = window.scrollTo.bind(window);
          if (!(window as Window & { __reviewScrollPatched?: boolean }).__reviewScrollPatched) {
            (window as Window & { __reviewScrollPatched?: boolean }).__reviewScrollPatched = true;
            window.scrollTo = ((x?: number | ScrollToOptions, y?: number) => {
              if (typeof x === 'object' && x) win.__reviewScrollBehaviors?.push(String(x.behavior ?? 'auto'));
              return typeof x === 'number' ? original(x, y) : original(x);
            }) as typeof window.scrollTo;
          }
        });
      };

      await hit.scrollIntoViewIfNeeded();
      await recordScrollBehavior();
      await hit.tap();
      await expectReplayAligned(short, 68);
      let state = await replayViewState(short);
      expect(await short.evaluate(() => (window as Window & { __reviewScrollBehaviors?: string[] }).__reviewScrollBehaviors)).toEqual(['auto']);
      expect(state.timeText).toBe('5 秒');
      expect(state.activeTestId).toBe('battle-replay');
      expect(state.playBottom).toBeGreaterThanOrEqual(620);
      expect(state.playBottom).toBeLessThanOrEqual(632);
      expect(state.stickyCount).toBe(0);

      await hit.press('Enter');
      await expectReplayAligned(short, 68);
      await expect(short.locator('input.br-range')).toBeFocused();
      await short.setViewportSize({ width: 390, height: 667 });
      await hit.scrollIntoViewIfNeeded();
      await recordScrollBehavior();
      await hit.tap();
      await expectReplayAligned(short, 68);
      state = await replayViewState(short);
      expect(await short.evaluate(() => (window as Window & { __reviewScrollBehaviors?: string[] }).__reviewScrollBehaviors)).toEqual(['auto']);
      expect(state.playBottom).toBeGreaterThanOrEqual(636);
      expect(state.playBottom).toBeLessThanOrEqual(state.viewportHeight - 8);
    },
    { width: 360, height: 640 },
    { isMobile: true, hasTouch: true },
  );
});

test('N vs M manual validation, kiting retreat cap & min-range blind zone', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.f.&b=359.Japanese.4.f.&m=n&na=10&nb=10', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  const na = page.locator('#duel-na');
  const nb = page.locator('#duel-nb');
  for (const bad of ['0', '201', '1.5', 'abc']) {
    await na.fill(bad);
    await na.blur();
    await expect(na).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#duel-na-error')).toHaveText('A 数量须为 1–200 的整数。');
    await expect(page.locator('#duel-res')).toHaveCount(0);
  }
  await na.fill('0');
  await nb.fill('15');
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await expect(na).toHaveValue('15');
  await expect(nb).toHaveValue('0');
  await nb.fill('10');
  await expect(page.locator('#duel-res')).toBeVisible();

  // Min-range blind zone (Chinese Light Cav vs Teutons Bombard Cannon)
  await openRoute(page, '/duel?a=546.Chinese.4.f.&b=36.Teutons.4.f.&m=1', '[data-t="battle-replay"]');
  const replay = page.locator('[data-t="battle-replay"]');
  await clickReplayMarker(replay, 'min-range-enter');
  await expect(replay.locator('[data-t="replay-phase"]')).toContainText('盲区停火');
  await expect(replay.locator('.br-stage-wrap')).toHaveAttribute('data-blind-zone', 'b');

  // Ranged kiting toggle, 40-tile cap & disengagement
  await openRoute(page, '/duel?a=474.Magyars.4.f.&b=359.Franks.4.f.&m=r&bud=1000', '[data-t="duel-compare-a"]');
  await ensureDuelSideExpanded(page, 'a');
  await page.locator('[data-t="duel-kite-toggle-a"] [role="radio"]').nth(1).click();
  await expect(page).toHaveURL(/ka=1/);
  await expect(page.locator('[data-t="duel-kite-card"]')).toContainText('A · 边走边射（未触底）');

  await openRoute(page, '/duel?a=474.Magyars.4.f.&b=554.Teutons.4.f.&m=n&na=15&nb=30&ka=1', '[data-t="kite-status-pill"]');
  await expect(page.locator('[data-t="kite-status-pill"]')).toContainText('已触及 40 格退距上限');

  await openRoute(page, '/duel?a=474.Magyars.4.f.&b=492.Britons.4.f.&m=n&na=30&nb=42&ka=1&kb=1', '[data-t="duel-disengaged-notice"]');
  await expect(page.locator('#duel-res .duel-win')).toContainText('未分 · 双方脱离');
  await expect(page.locator('.duel-winner, .duel-final-track')).toHaveCount(0);
});

test('over-120 cap compare, step-down into 2D & budget cap boundary', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=n&na=85&nb=121&el=b&tf=c', '[data-t="cap-compare"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('B 方 121 人，超过每侧 120 个实体的上限');
  await expect(page.locator('[data-t="replay-fallback-env"]')).toContainText('B 占高地 · 窄口 4.0 格');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('85 vs 120');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('85 vs 121');
  await expectUnobscured44Targets(page.locator('[data-t="cap-run"],[data-t="replay-fallback-edit"]'), 'cap fallback actions');

  await page.locator('[data-t="cap-run"]').click();
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toBeVisible({ timeout: 20_000 });
  expect(hashParams(page).get('nb')).toBe('120');
  expect(hashParams(page).get('el')).toBe('b');
  await expect(page.locator('[data-t="cap-compare"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=569.Franks.4.c&b=359.Japanese.4.c&m=r&bud=7300', '[data-t="cap-compare"]');
  await expect(page.locator('[data-t="cap-data"]')).toContainText('53 vs 120');
});

test('stepper geometry, mobile layout hygiene & Axe WCAG AA', async ({ page }) => {
  await openRoute(page, '/duel?m=n&na=7&nb=10', '#duel-na', { viewport: { width: 390, height: 844 } });
  for (const id of ['duel-na', 'duel-nb'] as const) {
    const trio = await measureStepperTrio(page, id);
    expect(trio.input.x + trio.input.width).toBeLessThanOrEqual(trio.plus.x + 0.5);
    expect(trio.minus.width).toBeGreaterThanOrEqual(44);
    expect(trio.plus.width).toBeGreaterThanOrEqual(44);
  }
  const before = await page.locator('#duel-na').inputValue();
  const trioNa = await measureStepperTrio(page, 'duel-na');
  await page.mouse.click(trioNa.plus.x + trioNa.plus.width - 4, trioNa.plus.y + trioNa.plus.height / 2);
  expect(await page.locator('#duel-na').inputValue()).toBe(String(Number(before) + 1));

  // Mixed stepper no right clipping at 375px
  const mixUrl = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }] },
    { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, mixUrl, '#mix-compare-edit-a', { viewport: { width: 375, height: 844 } });
  await ensureDuelSideExpanded(page, 'a', 'mix');
  const mixTrio = await measureStepperTrio(page, 'mix-a-qty-0');
  expect(mixTrio.stepper.scrollWidth).toBeLessThanOrEqual(mixTrio.stepper.clientWidth + 0.5);

  // Responsive & Axe across desktop + mobile, light + dark
  await openRoute(page, '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await expectResponsiveClean(page, { scope: '#duel', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'duel-core' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: 'duel-core axe' });
  await expectNoHorizontalOverflow(page);
});

const PAL_HALB_1V1 = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';

test('hit timeline keyboard order, focus visibility & activation sources', async ({ browser }) => {
  test.setTimeout(90_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, PAL_HALB_1V1, '[data-t="duel-hit-timeline"]', { viewport: { width: 1280, height: 850 } });
      const order = ['ab-a-0', 'ab-a-1', 'ab-a-2', 'ab-a-3', 'ba-b-0', 'ba-b-1', 'ba-b-2'].map((id) => `duel-hit-point-${id}`);
      await page.locator(`[data-t="${order[0]}"]`).focus();
      // 纯移动焦点不改变选时。
      for (const t of order) {
        await expect(page.locator(`[data-t="${t}"]`)).toBeFocused();
        const outline = await page.locator(`[data-t="${t}"]`).evaluate((el) => {
          const s = getComputedStyle(el);
          return { style: s.outlineStyle, width: s.outlineWidth, radius: s.borderRadius };
        });
        expect(outline.style).toBe('solid');
        expect(outline.width).toBe('2px');
        expect(outline.radius).toBe('8px');
        expect((await replayViewState(page)).timeText).toBe('0 秒');
        await page.keyboard.press('Tab');
      }
      // Shift+Tab 逆序回到首点。
      for (const t of [...order].reverse()) {
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator(`[data-t="${t}"]`)).toBeFocused();
      }

      // 上排 2.8 秒参照位按下和释放都不改变键盘焦点。
      const ring = await page.locator('.duel-hit-hollow').nth(1).boundingBox();
      await page.mouse.click(ring!.x + ring!.width / 2, ring!.y + ring!.height / 2);
      await expect(page.locator(`[data-t="${order[0]}"]`)).toBeFocused();
      expect((await replayViewState(page)).timeText).toBe('0 秒');

      // Enter 从暂停激活：回看并回焦滑块；重复同秒再次响应。
      for (let round = 0; round < 2; round++) {
        await page.locator(`[data-t="${order[1]}"]`).focus();
        await page.keyboard.press('Enter');
        await expectReplayAligned(page, 72);
        const state = await replayViewState(page);
        expect(state.timeText).toBe('2.4 秒');
        expect(state.activeTestId).toBe('replay-range');
      }

      // 播放中 Space 激活反向实点：停 2.8 秒。
      await page.locator('.br-btn-pri').click();
      await expect(page.locator('.br-btn-pri')).toContainText('暂停');
      await page.locator(`[data-t="${order[5]}"]`).focus();
      await page.keyboard.press('Space');
      await expectReplayAligned(page, 72);
      const played = await replayViewState(page);
      expect(played.timeText).toBe('2.8 秒');
      expect(played.playText).toBe('播放');

      // 两侧 0.5 秒结果相同。
      for (const t of [order[0], order[4]]) {
        await page.locator(`[data-t="${t}"]`).focus();
        await page.keyboard.press('Enter');
        await expectReplayAligned(page, 72);
        const state = await replayViewState(page);
        expect(state.timeText).toBe('0.5 秒');
        await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('155');
        await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('45');
      }
    },
    { width: 1280, height: 850 },
  );
});

test('终局切局、预算不足后恢复、单挑与群战下马口径、无轨迹静态与快速对照', async ({ page }) => {
  const pair = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=';
  const head = page.locator('.duel-outcome-head');
  const replay = page.locator('.br-time-pill, .br-range, .br-btn-pri, .br-stage-wrap');
  await openRoute(page, pair + '1', '.br-range');
  await expect(head).toContainText('终局剩余生命 81 / 192');
  await page.getByRole('radio', { name: '等资源', exact: true }).click();
  const budget = page.locator('#duel-bud');
  await budget.fill('3000');
  await expect(head).toContainText('B · 长戟兵 获胜');
  await expect(head).toContainText('终局存活 38 / 50 名');
  await expect(page.locator('[data-t="pk-count"] b')).toHaveText(['22', '50']);
  await expect(page.locator('[data-t="pk-spent"]')).toHaveText(['2970 / 3000', '3000 / 3000']);
  await budget.fill('100');
  await expect(page.locator('[data-t="pk-count"] b')).toHaveText(['0', '1']);
  await expect(page.locator('#duel-res[role="alert"]')).toContainText('请调高预算');
  await expect(head).toHaveCount(0);
  await expect(replay).toHaveCount(0);
  await budget.fill('3000');
  await expect(head).toContainText('终局生命 1710');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('3000');
  await openRoute(page, pair + 'n&na=1&nb=1', '.br-range');
  await expect(head).toContainText('终局存活 1 / 1 名');
  await expect(head).toContainText('终局生命 81');
  await openRoute(page, pair + 'n&na=10&nb=10', '.br-range');
  await expect(head).toContainText('终局生命 722');
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(head).toContainText('A 方 · 法兰克 获胜');
  await expect(head).toContainText('终局存活 8 / 10 名');
  await ensureDuelSideExpanded(page, 'a', 'mix');
  await page.locator('#mix-a-qty-0').fill('9');
  await expect(head).toHaveCount(0);
  await expect(replay).toHaveCount(0);
  await page.getByRole('button', { name: '重新计算并查看结果', exact: true }).click();
  await expect(head).toContainText('/ 9 名');
  await expect(page.locator('.br-range')).toBeVisible();

  await openRoute(page, '/duel?a=1227.Bulgarians.4.f&b=330.Byzantines.4.f&m=1', '.br-range');
  await expect(head).toContainText('终局剩余生命 46 / 50');
  await expect(head).toContainText('已下马');
  await expect(head).toContainText('92%');
  await openRoute(page, '/duel?a=1227.Bulgarians.4.f&b=359.Franks.4.f&m=r&bud=3000', '.br-range');
  await expect(head).toContainText('终局存活 22 / 23 名');
  await expect(head).toContainText('约 96%');
  await expect(head).toContainText('终局生命 740 · 下马 22');
  await expect(page.locator('[data-t="duel-loss-row-a-row-0"] td').first()).toHaveText('1 / 23');
  await expect(page.locator('[data-t="duel-final-lost-a"]')).toContainText('130');
  await page.locator('.br-range').press('End');
  await expect(page.locator('[data-t="replay-live-dismount-a"]')).toHaveText('0骑+22下马');

  await openRoute(page, pair + 'n&na=121&nb=121', '[data-t="replay-fallback"]');
  for (const text of ['快速解析', '估算 45.99 游戏秒', '终局存活 68 / 121 名', '约 56%', '终局生命 12908']) await expect(head).toContainText(text);
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('不计高地');
  await expect(replay).toHaveCount(0);
  await openRoute(page, '/duel?a=125.Franks.4.f&b=359.Japanese.4.f&m=1', '[data-t="pk-no-attack"]');
  await expect(head).toContainText('理论攻击用时');
  await expect(head.locator('.duel-final-metric')).toHaveCount(0);
  await expect(replay).toHaveCount(0);
});

test('平局、双城堡超时和带驻军混编采用本次双方实体账', async ({ page }) => {
  const head = page.locator('.duel-outcome-head');
  const fort = { civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front' as const, garrison: [] }] };
  for (const [url, reason, time, alive] of [
    ['/duel?a=569.Franks.4.f&b=569.Franks.4.f&m=1', '平局 · 同时全灭', '27.05', '0'],
    [buildMixedDuelHash(fort, fort), '未分 · 超时', '300', '1'],
  ] as const) {
    await openRoute(page, url, '.br-range');
    await expect(head).toContainText(reason);
    await expect(head).toContainText(`含接近 ${time} 游戏秒`);
    await expect(head).toContainText(`A 余 ${alive} · B 余 ${alive}`);
    await expect(head.locator('.duel-winner, .duel-final-metric')).toHaveCount(0);
    await page.locator('.br-range').press('End');
    await expect(page.locator('[data-t^="replay-live-alive-"]')).toHaveText([alive, alive]);
  }
  const withFort = buildMixedDuelHash(
    { civ: 'Franks', age: '4', techs: ['39', '67', '81', '68', '82', '75', '80'], rows: [{ uid: '569', qty: '10' }],
      buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] },
    { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '10' }] },
  );
  await openRoute(page, withFort, '.br-range');
  await expect(head).toContainText('终局存活 15 / 16 个实体');
  await expect(head).toContainText('约 94%');
  await expect(head).toContainText('终局生命 5901');
  await expect(page.locator('[data-t^="duel-loss-row-a-"]')).toHaveCount(3);
  await expect(page.locator('[data-t="replay-live-alive-a"]')).toHaveText('16');
  await page.locator('.br-range').press('End');
  await expect(page.locator('[data-t="replay-live-alive-a"]')).toHaveText('15');
});
