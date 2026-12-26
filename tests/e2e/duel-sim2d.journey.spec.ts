/**
 * Duel 2D simulation journey: Canvas playback, speed & markers, deterministic vs stochastic seeds,
 * 10-run multi-sample, over-120 & worker-error retry recovery, and 2D breakeven probe.
 */
import { AXE_WCAG21, buildMixedDuelHash, canvasPixelSignature, installFailFirstWorker } from './helpers/duel';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  openRoute,
  type Page,
  test,
  withWatchedTab,
} from './helpers/journey';

const AB = 'a=359.Byzantines.4.f.&b=569.Franks.4.f.';

test('2D Canvas playback, speed controls, end-frame sync, share image & sticky mobile bar', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', '[data-t="battle-replay"]', {
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  const replay = page.locator('[data-t="battle-replay"]');
  await expect(replay.locator('[data-t="replay-stage-svg"]')).toHaveCount(0);
  const lightSig = await canvasPixelSignature(page);
  expect(lightSig).not.toBe('');

  // Theme switch redraws canvas live
  await applyTheme(page, 'dark');
  await page.waitForTimeout(100);
  expect(await canvasPixelSignature(page)).not.toBe(lightSig);
  await applyTheme(page, 'light');

  // Speed & play/pause/replay
  const speedGroup = replay.getByRole('radiogroup', { name: '回放倍速' });
  await speedGroup.getByRole('radio', { name: '5×', exact: true }).click();
  await replay.getByRole('button', { name: '播放', exact: true }).click();
  await page.waitForTimeout(250);
  await replay.getByRole('button', { name: '暂停', exact: true }).click();
  expect(await replay.locator('[data-t="replay-time"]').textContent()).not.toMatch(/^0 \/ /);

  // End frame matches outcome head & trade row
  await replay.locator('[data-t="replay-marker-end"]').click();
  const aAlive = Number((await replay.locator('[data-t="replay-live-alive-a"]').textContent())?.trim());
  const aLost = Number((await replay.locator('[data-t="replay-live-lost-a"]').textContent())?.trim());
  const bLost = Number((await replay.locator('[data-t="replay-live-lost-b"]').textContent())?.trim());
  expect(aAlive).toBeGreaterThan(0);
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText(`终局存活 ${aAlive} / 17`);
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(`1 : ${(bLost / aLost).toFixed(2)}`);

  // Share card preview
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  await expect(page.locator('.share-preview img')).toBeVisible();

  // Mobile sticky bar stays synchronized
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId('duel-sticky-result')).toContainText(`剩余 ${aAlive} 个单位`);
  await expectNoHorizontalOverflow(page);
});

test('deterministic vs stochastic seed URL roundtrip, swap preservation & 10-run multi-sample', async ({ page, context }) => {
  // Deterministic melee hides retry/multi-run and cleans stale seed
  const meleeUrl = '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27';
  await openRoute(page, `${meleeUrl}&seed=573671`, '[data-t="replay-deterministic"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('不影响本局结果');
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);

  // Stochastic gunpowder writes seed, reproduces in new tab, survives swap & runs 10-sample
  await openRoute(page, '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10', '[data-t="replay-retry-seed"]');
  await page.locator('[data-t="replay-retry-seed"]').click();
  await expect(page).toHaveURL(/seed=\d+/);
  const customSeed = hashParams(page).get('seed');
  const seededHeadline = (await page.locator('#duel-res .duel-win').textContent()) ?? '';

  await withWatchedTab(context, async (tab) => {
    await tab.goto(page.url());
    await expect(tab.locator('#duel-res .duel-win')).toHaveText(seededHeadline);
  });

  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('seed')).toBe(customSeed);
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);

  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toContainText('有效返回 10 / 10 局', { timeout: 15_000 });
  await expect(page.locator('[data-t="duel-compute-ms"], [data-t="replay-multi-compute-ms"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-panel"]')).not.toContainText('本机计算耗时');
  await expect(page.locator('[data-t="replay-multi-panel"]')).not.toContainText('此项只用于诊断');
  await page.locator('#duel-na').fill('15');
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);

  // Mixed stochastic preserves seed on swap
  const qMix = buildMixedDuelHash(
    { civ: 'Turks', age: '4', techs: [], rows: [{ uid: '5', qty: '20' }] },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] },
  );
  await openRoute(page, qMix, '[data-t="replay-retry-seed"]');
  await page.locator('[data-t="replay-retry-seed"]').click();
  await expect(page).toHaveURL(/seed=\d+/);
  const mixSeed = hashParams(page).get('seed');
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('seed')).toBe(mixSeed);
});

test('2D breakeven threshold probe, stale recalculation, 200 cap & mode-switch cleanup', async ({ page }) => {
  await openRoute(page, `/duel?${AB}&m=n&na=10&nb=10`, '#duel-res', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-n"]')).toHaveText('18 人');
  await expect(page.locator('#duel-be .be-tab > [data-n]')).toHaveCount(3);
  await expect(page).toHaveURL(/be=1/);
  await expect(page.locator('#duel-be .be-tab > [data-n="18"]')).toContainText('2D A 胜', { timeout: 15_000 });
  await page.locator('[data-t="be-open-primary"]').click();
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await expect(page.locator('#duel-res [data-t="duel-engine-pill"]')).toHaveText('2D 逐单位仿真');

  // 1v1 stale & recalculate
  await openRoute(page, `/duel?${AB}&m=1`, '#duel-res');
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-n"]')).toHaveText('2 人');
  await page.locator('#duel-compare-edit-a').click();
  await page.getByRole('radio', { name: '无科技' }).first().click();
  await expect(page.locator('[data-t="be-stale"]')).toContainText('参数已变，请重新计算');
  await page.getByRole('button', { name: '重新计算' }).click();
  await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);

  // 200 cap & mode switch clears be=1
  await page.goto('about:blank');
  await openRoute(page, '/duel?a=83.Franks.4..&b=569.Franks.4.f.&m=n&na=10&nb=200&be=1', '[data-t="be-cap"]');
  await expect(page.locator('[data-t="be-cap"] b')).toHaveText('200 个以内未找到稳定获胜门槛');
  await page.getByRole('radio', { name: '1v1', exact: true }).click();
  await expect(page).not.toHaveURL(/be=1/);
});

test('120v120 canvas, over-cap & Petard fallbacks, rapid-edit stability & worker error retry', async ({ page, context }) => {
  // Over-cap fallback & Petard static fallback
  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=150&nb=150', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
  await expect(page.locator('[data-t="replay-fallback"]')).toHaveAttribute('data-fallback-kind', 'over-unit-cap');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=440.Franks.4.f.&b=359.Japanese.4.f.&m=1', '#duel-res');
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('静态对照');

  // 120v120 direct 2D & rapid na edits
  await openRoute(page, '/duel?a=359.Goths.4.f.&b=569.Franks.4.f.&m=n&na=120&nb=120', '[data-t="battle-replay"]');
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  const na = page.locator('#duel-na');
  for (const val of ['10', '20', '30', '17']) await na.fill(val);
  await expect(page.locator('[data-t="replay-A"]')).toContainText('/ 17 个单位');

  // Worker error fallback & in-place retry recovery (single + mixed)
  await withWatchedTab(context, async (errPage) => {
    await installFailFirstWorker(errPage);
    await errPage.setViewportSize({ width: 1280, height: 900 });
    await errPage.goto('./#/duel?a=1227.Bulgarians.4.f.&b=569.Franks.4.f.&m=n&na=120&nb=120');
    await expect(errPage.locator('[data-t="replay-fallback"][data-fallback-kind="worker-error"]')).toBeVisible();
    await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
    const urlBefore = errPage.url();
    await expect(errPage.locator('.duel-outcome-head')).toContainText('快速解析');
    await expect(errPage.locator('.br-time-pill, .br-range, .br-btn-pri')).toHaveCount(0);
    await errPage.locator('[data-t="replay-worker-retry"]').click();
    await expect(errPage.locator('.br-time-pill')).toContainText('当前帧');
    await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真', { timeout: 15_000 });
    expect(errPage.url()).toBe(urlBefore);

    const qMix120 = buildMixedDuelHash(
      { civ: 'Goths', age: '4', techs: [], rows: [{ uid: '359', qty: '120' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '120' }] },
    );
    await errPage.goto(`./#${qMix120}`);
    await expect(errPage.locator('[data-t="replay-fallback"][data-fallback-kind="worker-error"]')).toBeVisible();
    await expect(errPage.locator('.duel-outcome-head')).toContainText('快速解析');
    await expect(errPage.locator('.br-time-pill, .br-range, .br-btn-pri')).toHaveCount(0);
    await errPage.locator('[data-t="replay-worker-retry"]').click();
    await expect(errPage.locator('.br-time-pill')).toContainText('当前帧');
    await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真', { timeout: 15_000 });
  });

  await expectNoWrappedNums(page, '#duel');
  await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: 'duel-sim2d axe' });
});

const paladin = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=';
const japanese = { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'] };
const mixed = buildMixedDuelHash(
  { civ: 'Franks', age: '4', techs: ['39', '67', '81', '68', '82', '75', '80'], rows: [{ uid: '569', qty: '10' }] },
  { ...japanese, rows: [{ uid: '359', qty: '10' }] },
);
const defense = buildMixedDuelHash(
  { ...japanese, rows: [{ uid: '359', qty: '25' }] },
  { civ: 'Aztecs', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] },
);
const ten = {
  title: 'A · 游侠 获胜', time: '10.1', primary: '终局存活 8 / 10 名', percent: '80%', fraction: 0.8, hp: '722',
  start: ['10', '10', '1920', '600'], end: ['8', '0', '722', '0'], output: ['600', '1198'], deaths: ['2 / 10', '10 / 10'], lost: ['270', '600'],
};
const battles = [
  { url: paladin + '1', title: 'A · 游侠 获胜', time: '6.2', primary: '终局剩余生命 81 / 192', percent: '约 42%', fraction: 81 / 192, hp: '',
    start: ['1', '1', '192', '60'], end: ['1', '0', '81', '0'], output: ['60', '111'], deaths: ['0 / 1', '1 / 1'], lost: ['0', '60'], focus: 'duel-a-unit' },
  { ...ten, url: paladin + 'n&na=10&nb=10', focus: 'duel-na' },
  { url: paladin + 'r&bud=3000', title: 'B · 长戟兵 获胜', time: '13.4', primary: '终局存活 38 / 50 名', percent: '76%', fraction: 0.76, hp: '1710',
    start: ['22', '50', '4224', '3000'], end: ['0', '38', '0', '1710'], output: ['1290', '4224'], deaths: ['22 / 22', '12 / 50'], lost: ['2970', '720'], focus: 'duel-bud' },
  { ...ten, url: mixed, title: 'A 方 · 法兰克 获胜', focus: 'mix-a-civ' },
  { url: defense, title: 'A 方 · 日本 获胜', time: '107.65', primary: '终局存活 23 / 25 个实体', percent: '92%', fraction: 0.92, hp: '1314.50',
    start: ['25', '6', '1500', '4950'], end: ['23', '0', '1314.50', '0'], output: ['4950', '185.50'], deaths: ['2 / 25', '1 / 1', '5 / 5'], lost: ['120', '1000'], focus: 'mix-a-civ' },
];

// 只从“看结果”进入。矩形、九点命中和按钮碰撞在同一帧检查，避免逐项滚动。
async function checkViewport(page: Page) {
  const result = await page.evaluate(() => {
    const selectors = ['.duel-outcome-head', '.duel-win', '.duel-back-config', '.duel-final-metric', '.br-time-pill',
      '.br-stage-wrap', '.br-side-card', '.br-live-cell', '.br-markers button', '.br-current-node', '.br-range', '.br-controls button'];
    const issues: string[] = [];
    const rects: Record<string, number[][]> = {};
    const buttons: DOMRect[] = [];
    for (const selector of selectors) {
      const nodes = [...document.querySelectorAll(selector)];
      if (!nodes.length) issues.push('缺少 ' + selector);
      rects[selector] = nodes.map((node) => {
        const r = node.getBoundingClientRect();
        if (r.left < 0 || r.top < 60 || r.right > innerWidth || r.bottom > innerHeight || !r.width || !r.height) issues.push('越界 ' + selector);
        if (node.matches('button,input')) {
          if (r.width < 44 || r.height < 44) issues.push('热区 ' + selector);
          if (buttons.some(b => b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top)) issues.push('重叠 ' + selector);
          buttons.push(r);
        }
        for (const x of [0.2, 0.5, 0.8]) for (const y of [0.2, 0.5, 0.8]) {
          const hit = document.elementFromPoint(r.left + x * r.width, r.top + y * r.height);
          if (!node.contains(hit)) issues.push(`遮挡 ${selector} ${hit?.className}`);
        }
        return [r.x, r.y, r.width, r.height];
      });
    }
    return { issues, rects };
  });
  expect(result.issues).toEqual([]);
  expect(result.rects['.br-live-cell']).toHaveLength(6);
  expect(result.rects['.br-controls button']).toHaveLength(5);
  return result.rects;
}

for (const theme of ['light', 'dark'] as const) {
  for (const b of battles) {
    test(`看结果 390 同屏、首末帧与回焦 ${theme} ${b.focus} ${b.time}`, async ({ page }, info) => {
      await openRoute(page, b.url, '.br-range', { viewport: { width: 390, height: 844 }, theme, waitFonts: true });
      await page.getByRole('button', { name: '看结果', exact: true }).click();
      const head = page.locator('.duel-outcome-head');
      await expect(head.getByRole('heading', { name: b.title + ' 2D 逐单位仿真', exact: true })).toBeFocused();
      await expect.poll(() => head.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(70);
      await page.waitForTimeout(150);
      await expect(head.locator('.duel-winner')).toHaveText(b.title[0]!);
      await expect(head.locator('strong')).toHaveText(b.primary);
      await expect(head.locator('.duel-final-percent')).toHaveText(b.percent);
      await expect(head).toContainText(`含接近 ${b.time} 游戏秒`);
      if (b.hp) await expect(head.locator('small')).toHaveText('终局生命 ' + b.hp);
      const track = head.locator('.duel-final-track');
      await expect(track).toHaveAttribute('aria-hidden', 'true');
      const fraction = await track.evaluate(e => e.firstElementChild!.getBoundingClientRect().width / e.getBoundingClientRect().width);
      expect(fraction).toBeCloseTo(b.fraction, 4);
      await expect(page.locator('.br-time-pill')).toHaveText(`当前帧 0 秒 / 终局 ${b.time} 秒`);
      await expect(page.locator('.br-details-toggle')).toHaveAttribute('aria-expanded', 'false');
      const live = async (values: string[]) => {
        await expect(page.locator('[data-t^="replay-live-alive-"]')).toHaveText(values.slice(0, 2));
        await expect(page.locator('[data-t^="replay-live-hp-"]')).toHaveText(values.slice(2));
      };
      await live(b.start);
      const first = await checkViewport(page);
      const html = await head.innerHTML();
      const slider = page.locator('.br-range');
      if (b.url === defense) {
        await page.locator('[data-t="replay-marker-building-collapsed"]').press('Enter');
        await expect(page.locator('.br-current-node')).toContainText('事件 100.8 秒 · 画面 100.85 秒');
        await live(['24', '5', '1345.50', '150']);
        await expect(page.locator('[data-t="replay-live-lost-b"]')).toHaveText('650');
        await checkViewport(page);
        const deaths = page.locator('[data-t^="duel-garrison-death-"]');
        await expect(deaths).toHaveCount(5);
        for (const [i, total] of [720, 790, 860, 930, 1000].entries()) {
          await expect(deaths.nth(i)).toContainText(`累计损失 ${total}（`);
        }
      }
      await slider.press('End');
      await live(b.end);
      const last = await checkViewport(page);
      await info.attach('viewport', { body: JSON.stringify({ first, last }), contentType: 'application/json' });
      await expect(page.locator('.duel-loss-table tbody td:first-of-type')).toHaveText(b.deaths);
      for (const [i, side] of ['a', 'b'].entries()) {
        await expect(page.locator('.br-side-card.is-' + side)).toHaveAccessibleName(new RegExp('^' + side.toUpperCase()));
        await expect(page.locator(`[data-t="duel-loss-side-${side}"] .duel-loss-detail`)).toHaveText('总输出 ' + b.output[i]);
        await expect(page.locator(`[data-t="replay-live-lost-${side}"]`)).toHaveText(b.lost[i]!);
      }
      await slider.press('Home');
      await live(b.start);
      expect(await head.innerHTML()).toBe(html);
      await head.getByRole('button', { name: '返回配置' }).click();
      await expect(page.locator('#' + b.focus)).toBeFocused();
    });
  }
}

type FrameProbe = Window & { stopProbe: () => {
  spans: number[]; count: number; phases: string[]; times: number; readings: number; changed: boolean; collapsed: boolean;
} };

async function startProbe(page: Page) {
  await page.evaluate(async () => {
    const el = (s: string) => document.querySelector<HTMLElement>(s)!;
    const head = el('.duel-outcome-head');
    const canvas = el('[data-t="replay-stage-canvas"]');
    const progress = el('.br-range');
    const play = el('.br-btn-pri');
    const clock = el('.br-time-pill');
    const duration = el('[data-t="replay-duration"]');
    head.scrollIntoView({ block: 'start', behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const snapshot = head.innerHTML;
    const phases = new Set<string>();
    const readings = new Set<string>();
    const clockValues = new Set<string>();
    const points: number[][] = [];
    let id = 0, changed = false, collapsed = false;
    function sample() {
      points.push([canvas.getBoundingClientRect().top, progress.getBoundingClientRect().top, play.getBoundingClientRect().top,
        scrollY, clock.getBoundingClientRect().width, duration.getBoundingClientRect().x]);
      phases.add(el('.br-phase').innerText);
      readings.add(el('.br-sides').innerText);
      clockValues.add(clock.innerText);
      changed ||= head.innerHTML !== snapshot;
      collapsed ||= el('.br-current-node').innerText.includes('倒塌');
      id = requestAnimationFrame(sample);
    }
    sample();
    (window as unknown as FrameProbe).stopProbe = () => {
      cancelAnimationFrame(id);
      const spans = points[0]!.map((_, i) => {
        const xs = points.map(p => p[i]!);
        return Math.max(...xs) - Math.min(...xs);
      });
      return { spans, count: points.length, phases: [...phases], times: clockValues.size, readings: readings.size, changed, collapsed };
    };
  });
}

const boundaries = [360, 375, 376, 389, 390, 420, 421, 430, 448, 460, 480, 520, 521, 540, 541, 600, 601, 720, 721, 900, 901, 960, 961, 1110, 1111, 1280];
for (const b of battles) {
  const widths = b.focus === 'duel-na' || b.url === defense ? boundaries : [390];
  for (const width of [...widths, 'reduce'] as const) {
    const w = width === 'reduce' ? 390 : width;
    test(`终局固定与实播位移 ${width} ${b.focus} ${b.time}`, async ({ page }, info) => {
      if (width === 'reduce') await page.emulateMedia({ reducedMotion: 'reduce' });
      await openRoute(page, b.url, '.br-range', { viewport: { width: w, height: w === 390 ? 844 : 1300 }, waitFonts: true });
      const range = page.locator('.br-range');
      const time = page.locator('[data-t="replay-time"]');
      const play = page.locator('.br-btn-pri');
      await startProbe(page);
      await page.locator('.br-marker-list button').nth(1).press('Enter');
      await expect(time).not.toHaveText('0 秒');
      await range.press('Home');
      await page.locator('[data-speed="1"]').press('End');
      await expect(page.locator('[data-speed="5"]')).toHaveAttribute('aria-checked', 'true');
      await play.click();
      await expect(play).toHaveText('暂停');
      await page.waitForFunction(t => Number(document.querySelector<HTMLInputElement>('.br-range')!.value) > t, b.url === defense ? 8.5 : 1);
      await play.click();
      await expect(play).toHaveText('播放');
      const box = (await range.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + 10, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 10, y, { steps: 18 });
      await page.mouse.move(box.x + box.width * (b.url === defense ? 0.88 : 0.4), y, { steps: 8 });
      await page.mouse.up();
      const t = Number(await range.inputValue());
      expect(t).toBeGreaterThan(0);
      expect(t).toBeLessThan(Number(b.time));
      if (b.focus === 'duel-a-unit') {
        await range.evaluate(el => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '2.6');
          el.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await expect(time).toHaveText('2.6 秒');
        await expect(page.locator('[data-t^="replay-live-hp-"]')).toHaveText(['155', '30']);
      }
      if (b.url !== defense) await range.press('Home');
      await play.click();
      await expect(time).toHaveText(b.time + ' 秒');
      await expect(play).toHaveText('播放');
      await page.locator('.br-actions button').last().click();
      await expect(play).toHaveText('暂停');
      await expect(time).not.toHaveText(b.time + ' 秒');
      await range.press('End');
      await expect(time).toHaveText(b.time + ' 秒');
      await range.press('Home');
      await expect(time).toHaveText('0 秒');
      const stats = await page.evaluate(() => (window as unknown as FrameProbe).stopProbe());
      await info.attach('geometry', { body: JSON.stringify(stats), contentType: 'application/json' });
      expect(stats.changed).toBe(false);
      expect(stats.phases.length).toBeGreaterThanOrEqual(3);
      expect(stats.times).toBeGreaterThan(10);
      expect(stats.readings).toBeGreaterThanOrEqual(3);
      if (b.url === defense) expect(stats.collapsed).toBe(true);
      for (const [i, limit] of [1, 1, 1, 0.5, 0.01, 0.01].entries()) expect(stats.spans[i], JSON.stringify(stats)).toBeLessThanOrEqual(limit);
    });
  }
}

test('新局计算中没有旧结论，纯建筑侧失败无伪战果并可原位重试', async ({ page, context }) => {
  await openRoute(page, paladin + 'n&na=10&nb=10', '.br-range');
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    const resume = new Promise<void>(resolve => window.addEventListener('resume-run', () => resolve(), { once: true }));
    Worker.prototype.postMessage = function (message, options) {
      if (message.type !== 'run') return send.call(this, message, options);
      void resume.then(() => send.call(this, message, options));
    };
  });
  await page.locator('#duel-na').fill('11');
  await expect(page.locator('[data-t="duel-sim2d-boot"]')).toBeVisible();
  await expect(page.locator('.duel-outcome-head, .br-range, .br-time-pill')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('resume-run')));
  await expect(page.locator('.duel-outcome-head')).toContainText('/ 11 名');
  await expect(page.locator('.br-range')).toHaveValue('0');
  await withWatchedTab(context, async (tab) => {
    await installFailFirstWorker(tab);
    await openRoute(tab, defense, '[data-t="mix-static-building-fallback"]');
    await expect(tab.locator('.mix-result-head')).toContainText('无可用结果');
    await expect(tab.locator('.duel-outcome-head, .br-range, .br-time-pill, .br-btn-pri')).toHaveCount(0);
    await tab.locator('[data-t="replay-worker-retry"]').click();
    await expect(tab.locator('.duel-outcome-head')).toContainText('终局存活 23 / 25 个实体');
    await expect(tab.locator('.br-range')).toHaveValue('0');
  });
});

test('1v1 关键交手短句：回放全态稳定、乱序旧响应屏蔽与报错重试恢复', async ({ page, context }) => {
  const main = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';
  const clash = page.locator('[data-t="duel-key-clash"]');
  await openRoute(page, main, '.br-range', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(clash).toHaveText('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
  const range = page.locator('.br-range');
  const play = page.locator('.br-btn-pri');
  const time = page.locator('[data-t="replay-time"]');

  // 先验时间线点击回看与接敌读数，再定位停稳后跑实播/拖动零抖动探针
  await page.locator('[data-t="duel-hit-point-ab-a-0"]').click();
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('155');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('45');
  await expect(clash).toHaveText('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
  await range.press('Home');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('192');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('60');

  await startProbe(page);
  await range.press('End');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('81');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('0');
  await range.press('Home');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('192');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('60');
  await page.locator('[data-speed="5"]').click();
  await play.click();
  await expect(time).toHaveText('6.2 秒');
  await expect(play).toHaveText('播放');
  await page.locator('.br-actions button').last().click();
  await expect(play).toHaveText('暂停');
  await page.waitForFunction(() => Number(document.querySelector<HTMLInputElement>('.br-range')!.value) > 0.5);
  await play.click();
  const box = (await range.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(clash).toHaveText('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
  const stats = await page.evaluate(() => (window as unknown as FrameProbe).stopProbe());
  expect(stats.changed).toBe(false);
  for (const [i, limit] of [1, 1, 1, 0.5, 0.01, 0.01].entries()) expect(stats.spans[i], JSON.stringify(stats)).toBeLessThanOrEqual(limit);

  // 乱序/迟到响应不覆盖新配置短句
  await page.evaluate(() => {
    const win = window as unknown as { __delayNext?: boolean; __releaseDelayed?: () => void };
    win.__delayNext = false;
    const orig = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, options) {
      if (message?.type === 'run' && win.__delayNext) {
        win.__delayNext = false;
        const send = () => orig.call(this, message, options);
        new Promise<void>((resolve) => {
          win.__releaseDelayed = resolve;
        }).then(send);
        return;
      }
      return orig.call(this, message, options);
    };
  });
  await page.evaluate(() => { (window as unknown as { __delayNext: boolean }).__delayNext = true; });
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  await expect(clash).toHaveCount(0);
  // 立即切换 B 无科技（当前 B 为法兰克游侠），触发新请求 #3（先返回）
  await page.locator('#duel-compare-edit-b').click();
  await page.getByRole('radio', { name: '无科技' }).nth(1).click();
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText('9.5 游戏秒');
  await expect(clash).toHaveText('终局 · 长戟兵第 5 击取胜，游侠命中 5 次。');
  await expect(clash.locator('.is-a')).toHaveText('第 5 击');
  // 释放迟到的请求 #2，当前短句不得被覆盖
  await page.evaluate(() => { (window as unknown as { __releaseDelayed?: () => void }).__releaseDelayed?.(); });
  await page.waitForTimeout(200);
  await expect(clash).toHaveText('终局 · 长戟兵第 5 击取胜，游侠命中 5 次。');
  await expect(clash.locator('.is-a')).toHaveText('第 5 击');

  // Worker 报错降级无句，原位重试恢复唯一一条
  await withWatchedTab(context, async (tab) => {
    await installFailFirstWorker(tab);
    await openRoute(tab, main, '#duel-res', { viewport: { width: 1280, height: 900 } });
    await expect(tab.locator('[data-t="duel-key-clash"]')).toHaveCount(0);
    await expect(tab.locator('.duel-outcome-head')).not.toHaveClass(/has-key-clash/);
    await tab.locator('[data-t="replay-worker-retry"]').click();
    await expect(tab.locator('[data-t="duel-key-clash"]')).toHaveCount(1);
    await expect(tab.locator('[data-t="duel-key-clash"]')).toHaveText('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
  });
});

test('终局战损表：360/390 卡片化无竖排、AX 角色、长名等加权与混编驻军、1280 桌面对照', async ({ page }) => {
  const weighted = '/duel?a=2584.Tupi.4.f&b=1753.Gurjaras.4.f&m=w&bud=6000';
  const cases = [
    { url: paladin + 'r&bud=3000', label: 'equal-3000', hasWeighted: false, minRows: 2 },
    { url: '/duel?a=2701.Franks.4.f&b=359.Japanese.4.f&m=r&bud=7200', label: 'equal-7200', hasWeighted: false, minRows: 2 },
    { url: weighted, label: 'weighted-6000', hasWeighted: true, minRows: 2 },
    { url: defense, label: 'mixed-garrison', hasWeighted: false, minRows: 3 },
  ] as const;
  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const) {
    for (const c of cases) {
      await openRoute(page, c.url, '.duel-loss-table', { viewport: vp, theme: vp.width === 360 ? 'light' : 'dark' });
      const info = await page.evaluate(() => {
        const table = document.querySelector<HTMLTableElement>('.duel-loss-table')!;
        const thead = table.querySelector('thead')!;
        const rows = [...table.querySelectorAll('tbody tr')];
        const tr = table.getBoundingClientRect();
        const th = thead.getBoundingClientRect();
        return {
          role: table.getAttribute('role'), labelledBy: table.getAttribute('aria-labelledby'),
          tableDisp: getComputedStyle(table).display, theadDisp: getComputedStyle(thead).display,
          theadSize: [th.width, th.height], rowDisp: getComputedStyle(rows[0]!).display,
          cellDisp: getComputedStyle(rows[0]!.querySelector('th')!).display,
          rows: rows.map((row) => {
            const src = row.querySelector('th')!;
            const tds = [...row.querySelectorAll('td')];
            const r = document.createRange();
            r.selectNodeContents([...src.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0)!);
            const lines = new Set([...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0).map((x) => Math.round(x.top))).size;
            const sr = src.getBoundingClientRect();
            const dr = tds.map((td) => td.getBoundingClientRect());
            const wEl = row.querySelector('.duel-loss-weighted');
            const mEl = row.querySelector('.duel-loss-cost-main');
            const overlaps = (dr[0]!.right > dr[1]!.left + 1 && dr[0]!.top < dr[1]!.bottom - 1 && dr[1]!.top < dr[0]!.bottom - 1) || dr.some((d) => d.top < sr.bottom - 1);
            const wAligned = wEl && mEl ? Math.abs(wEl.getBoundingClientRect().left - mEl.getBoundingClientRect().left) <= 1 && wEl.getBoundingClientRect().top >= mEl.getBoundingClientRect().bottom - 1 : true;
            return {
              role: row.getAttribute('role'), thRole: src.getAttribute('role'), tdRoles: tds.map((d) => d.getAttribute('role')),
              tdLabels: tds.map((d) => d.getAttribute('data-label')), srcW: sr.width, lines, overlaps, wAligned,
              hasW: Boolean(wEl), inside: dr.every((d) => d.right <= tr.right + 1 && d.left >= tr.left - 1),
            };
          }),
        };
      });
      expect([info.role, info.labelledBy, info.tableDisp, info.rowDisp, info.cellDisp], `${c.label}@${vp.width}`).toEqual(['table', 'duel-final-losses-title', 'block', 'grid', 'block']);
      expect(info.theadDisp).not.toBe('none');
      expect(Math.max(...info.theadSize)).toBeLessThanOrEqual(2);
      expect(info.rows.length).toBeGreaterThanOrEqual(c.minRows);
      if (c.hasWeighted) expect(info.rows.some((r) => r.hasW)).toBe(true);
      for (const r of info.rows) {
        expect([r.role, r.thRole, r.tdRoles, r.tdLabels]).toEqual(['row', 'rowheader', ['cell', 'cell', 'cell'], ['损失数', '输出', '损失资源']]);
        expect(r.srcW).toBeGreaterThan(150);
        expect([r.lines, r.overlaps, r.wAligned, r.inside], `${c.label}@${vp.width}`).toEqual([1, false, true, true]);
      }
      await expectNoHorizontalOverflow(page);
      await expectNoWrappedNums(page, '.duel-loss-table');
    }
  }
  await openRoute(page, weighted, '.duel-loss-table', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const desk = await page.evaluate(() => {
    const t = document.querySelector<HTMLTableElement>('.duel-loss-table')!;
    const parts = [...t.querySelectorAll('.duel-loss-cost-group, .duel-loss-cost-main, .duel-loss-weighted')];
    return [getComputedStyle(t).display, getComputedStyle(t.querySelector('tbody tr')!).display, getComputedStyle(t.querySelector('tbody td')!).display, parts.every((el) => getComputedStyle(el).display === 'inline')];
  });
  expect(desk).toEqual(['table', 'table-row', 'table-cell', true]);
});
