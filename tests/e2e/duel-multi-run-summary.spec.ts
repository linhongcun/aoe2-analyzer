/**
 * issue 2700：单位 PK 十局结果面板合并重复胜负统计专项 E2E。
 * 覆盖：护炮混编（战略页带入）四宽双主题几何/读距/Axe WCAG 2.0–2.2 AA、火枪手群战换种子→恢复→跑 10 局与失效不复活、
 * 保加利亚失马拆解（含 <=720px 收起明细无重叠）、撒克逊双箭塔驻军、非默认高地+窄口+散阵、确定性及受控边界态。
 */
import { AXE_WCAG21 } from './helpers/duel';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, openRoute, test, withWatchedTab, type Page } from './helpers/journey';

const AXE_WCAG22 = [...AXE_WCAG21, 'wcag22aa'];
const VIEWPORTS = [
  { width: 1440, height: 980 },
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

const BASELINE_GEO = {
  1440: { panelH: 330, durTop: 221, introTop: 301 },
  1280: { panelH: 330, durTop: 221, introTop: 301 },
  390: { panelH: 630, durTop: 362, introTop: 585 },
  360: { panelH: 630, durTop: 362, introTop: 585 },
} as const;

async function measurePanel(page: Page) {
  return page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('[data-t="replay-multi-panel"]');
    const wrap = document.querySelector<HTMLElement>('.br-retry-wrap');
    if (!panel || !wrap) throw new Error('missing multi-run panel');
    const pr = panel.getBoundingClientRect();
    const titleEl = panel.querySelector<HTMLElement>('.br-multi-title');
    const durKpi = [...panel.querySelectorAll<HTMLElement>('.br-multi-kpi')].find((el) => el.textContent?.includes('平均对局时长'));
    const collapseBtn = panel.querySelector<HTMLElement>('.br-multi-collapse');
    const head = panel.querySelector<HTMLElement>('.br-multi-head');
    if (!titleEl || !durKpi || !collapseBtn || !head) throw new Error('missing panel sub-elements');
    const sticky = document.querySelector<HTMLElement>('aside.duel-sticky');
    const stickyRect = sticky && sticky.getBoundingClientRect().height > 0 ? sticky.getBoundingClientRect() : null;
    const minFont = Math.min(
      ...[...panel.querySelectorAll<HTMLElement>('strong, span, p, dt, dd, button')]
        .filter((el) => el.getBoundingClientRect().height > 0 && el.textContent?.trim())
        .map((el) => parseFloat(getComputedStyle(el).fontSize)),
    );
    const buttons = [...wrap.querySelectorAll<HTMLButtonElement>('button')].filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const btnStats = buttons.map((b) => {
      const r = b.getBoundingClientRect();
      const pts: [number, number][] = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 4, r.top + 4],
        [r.right - 4, r.top + 4],
        [r.left + 4, r.bottom - 4],
        [r.right - 4, r.bottom - 4],
      ];
      return {
        text: (b.textContent ?? '').trim(),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        hitOk: pts.every(([x, y]) => {
          if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return true;
          const hit = document.elementFromPoint(x, y);
          return Boolean(hit && (hit === b || b.contains(hit)));
        }),
      };
    });
    const subOverlaps = [...panel.querySelectorAll<HTMLElement>('.br-multi-kpi')].flatMap((kpi) => {
      const items = [...kpi.querySelectorAll<HTMLElement>('dt, dd')].map((el) => el.getBoundingClientRect());
      const bad: string[] = [];
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i]!, b = items[j]!;
          if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) bad.push(`${i}:${j}`);
        }
      }
      return bad;
    });
    const kpiLefts = [...panel.querySelectorAll<HTMLElement>('.br-multi-kpi')].map((el) => Math.round(el.getBoundingClientRect().left));
    const hr = head.getBoundingClientRect();
    const cr = collapseBtn.getBoundingClientRect();
    const tr = titleEl.getBoundingClientRect();
    return {
      panelH: Math.round(pr.height),
      durTop: Math.round(durKpi.getBoundingClientRect().top - pr.top),
      introTop: Math.round(tr.top - pr.top),
      collapseInHead: cr.top >= hr.top - 1 && cr.bottom <= hr.bottom + 1,
      collapseW: Math.round(cr.width),
      collapseH: Math.round(cr.height),
      minFont,
      btnStats,
      subOverlaps,
      kpiCols: new Set(kpiLefts).size,
      stickyOccluded: Boolean(stickyRect && pr.bottom > stickyRect.top + 1),
    };
  });
}

async function readBarRatios(page: Page) {
  return page.locator('[data-t="replay-multi-dist"] .br-multi-dist-row').evaluateAll((rows) =>
    rows.map((row) => ({
      label: row.querySelector('.br-multi-dist-label')?.textContent?.trim() ?? '',
      value: row.querySelector('.br-multi-dist-value')?.textContent?.trim() ?? '',
      widthPct: parseFloat((row.querySelector('.br-multi-dist-bar i') as HTMLElement)?.style.width || '0'),
    })),
  );
}

async function installBatchMock(page: Page) {
  await page.addInitScript(() => {
    const win = window as unknown as {
      __batchMockMode?: 'normal' | 'progress' | 'error-zh' | 'empty' | 'partial' | 'det-short';
      __batchMockCalls?: number;
      __batchResolve?: () => void;
    };
    win.__batchMockMode = 'normal';
    win.__batchMockCalls = 0;
    const NativeWorker = window.Worker;
    class MockWorker extends EventTarget {
      private native: Worker;
      constructor(url: string | URL, opts?: WorkerOptions) {
        super();
        this.native = new NativeWorker(url, opts);
        this.native.addEventListener('message', (e) => this.dispatchEvent(new MessageEvent('message', { data: e.data })));
        this.native.addEventListener('error', (e) => this.dispatchEvent(new ErrorEvent('error', { message: e.message })));
      }
      postMessage(msg: unknown, transfer?: Transferable[]) {
        const req = msg as { type?: string; runId?: number; input?: { baseSeed?: number } } | null;
        const mode = win.__batchMockMode ?? 'normal';
        if (req?.type === 'batch' && mode !== 'normal') {
          win.__batchMockCalls = (win.__batchMockCalls ?? 0) + 1;
          const runId = req.runId ?? 0;
          const baseSeed = req.input?.baseSeed ?? 188329;
          const emit = (data: unknown) => this.dispatchEvent(new MessageEvent('message', { data }));
          if (mode === 'progress') {
            window.setTimeout(() => emit({ type: 'progress', runId, completed: 4, total: 10 }), 20);
            return;
          }
          if (mode === 'error-zh') {
            win.__batchMockMode = 'normal';
            window.setTimeout(() => emit({ type: 'error', runId, message: '背景计算超时' }), 20);
            return;
          }
          if (mode === 'empty') {
            window.setTimeout(() => {
              emit({
                type: 'batch-result',
                runId,
                outcome: {
                  status: 'ok',
                  batch: {
                    engine: 'sim2d-v1', baseSeed, runs: 0, requestedRuns: 10, deterministic: false,
                    aWins: 0, bWins: 0, draws: 0, incomplete: 0, aWinRate: 0, bWinRate: 0,
                    duration: { mean: 0, median: 0, min: 0, max: 0 },
                    aAlive: { mean: 0, min: 0, max: 0 }, bAlive: { mean: 0, min: 0, max: 0 },
                    aHpMean: 0, bHpMean: 0, aLostTotalMean: 0, bLostTotalMean: 0,
                    aDismountedAliveMean: 0, bDismountedAliveMean: 0, aMountedLostTotalMean: 0, bMountedLostTotalMean: 0,
                    samples: [], computeMs: 5,
                  },
                },
              });
            }, 20);
            return;
          }
          if (mode === 'partial') {
            const mk = (seed: number, status: string, winner: string | null) => ({
              seed, status, winner, duration: 25, aAlive: 2, bAlive: 3, aHp: 100, bHp: 150,
              aLostTotal: 500, bLostTotal: 400, aDismountedAlive: 0, bDismountedAlive: 0, aMountedLostTotal: 0, bMountedLostTotal: 0,
            });
            window.setTimeout(() => {
              emit({
                type: 'batch-result',
                runId,
                outcome: {
                  status: 'ok',
                  batch: {
                    engine: 'sim2d-v1', baseSeed, runs: 6, requestedRuns: 10, deterministic: false,
                    aWins: 2, bWins: 1, draws: 1, incomplete: 2, aWinRate: 2 / 6, bWinRate: 1 / 6,
                    duration: { mean: 25, median: 25, min: 20, max: 30 },
                    aAlive: { mean: 2, min: 1, max: 3 }, bAlive: { mean: 3, min: 2, max: 4 },
                    aHpMean: 100, bHpMean: 150, aLostTotalMean: 500, bLostTotalMean: 400,
                    aDismountedAliveMean: 0, bDismountedAliveMean: 0, aMountedLostTotalMean: 0, bMountedLostTotalMean: 0,
                    samples: [
                      mk(1, 'win', 'a'), mk(2, 'win', 'a'), mk(3, 'win', 'b'),
                      mk(4, 'draw', 'draw'), mk(5, 'timeout', null), mk(6, 'disengaged', null),
                    ],
                    computeMs: 9,
                  },
                },
              });
            }, 20);
            return;
          }
          if (mode === 'det-short') {
            window.setTimeout(() => {
              emit({
                type: 'batch-result',
                runId,
                outcome: {
                  status: 'ok',
                  batch: {
                    engine: 'sim2d-v1', baseSeed, runs: 1, requestedRuns: 10, deterministic: true,
                    aWins: 0, bWins: 1, draws: 0, incomplete: 0, aWinRate: 0, bWinRate: 1,
                    duration: { mean: 27.7, median: 27.7, min: 27.7, max: 27.7 },
                    aAlive: { mean: 0, min: 0, max: 0 }, bAlive: { mean: 6, min: 6, max: 6 },
                    aHpMean: 0, bHpMean: 600, aLostTotalMean: 1900, bLostTotalMean: 400,
                    aDismountedAliveMean: 0, bDismountedAliveMean: 0, aMountedLostTotalMean: 0, bMountedLostTotalMean: 0,
                    samples: [], computeMs: 2,
                  },
                },
              });
            }, 20);
            return;
          }
        }
        if (req?.type === 'cancel' && mode === 'progress') {
          this.dispatchEvent(new MessageEvent('message', { data: { type: 'cancelled', runId: req.runId ?? 0 } }));
          return;
        }
        if (transfer) this.native.postMessage(msg, transfer);
        else this.native.postMessage(msg);
      }
      terminate() {
        this.native.terminate();
      }
    }
    Object.defineProperty(window, 'Worker', { value: MockWorker, configurable: true, writable: true });
  });
}

test('护炮混编（战略页带入）：合并去重、单局/十局分离、零副作用、四宽双主题几何与 Axe AA', async ({ page }) => {
  test.setTimeout(180_000);
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial', 'a[aria-label="带入单位 PK（护炮）"]', { viewport: { width: 1440, height: 980 }, waitFonts: true });
  await page.getByRole('link', { name: '带入单位 PK（护炮）' }).click();
  await expect(page.locator('[data-t="battle-replay"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-t="replay-multi-run"]')).toBeVisible();

  // 定位至非首帧 0.1 秒，记录批跑前不变量
  const range = page.locator('[data-t="replay-range"]');
  await range.press('ArrowRight');
  const timeBefore = (await page.locator('[data-t="replay-time"]').textContent())?.trim() ?? '';
  expect(timeBefore).not.toBe('0 秒');
  const urlBefore = page.url();
  const seedBefore = (await page.locator('[data-t="replay-seed-pill"]').textContent())?.trim() ?? '';
  const lossBefore = await page.locator('.duel-loss-table tbody').innerText();
  const outABefore = await page.locator('[data-t="duel-loss-side-a"] .duel-loss-detail').textContent();
  const outBBefore = await page.locator('[data-t="duel-loss-side-b"] .duel-loss-detail').textContent();
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  const shareImgBefore = await page.locator('.share-preview img').getAttribute('src');

  // 运行 10 局并断言结构与逐字口径
  await page.locator('[data-t="replay-multi-run"]').click();
  const panel = page.locator('[data-t="replay-multi-panel"]');
  await expect(panel).toContainText('有效返回 10 / 10 局', { timeout: 20_000 });
  await expect(panel).toContainText('另跑样本（不含当前局）');
  await expect(panel.locator('[data-t="replay-multi-current"]')).toHaveText('当前默认单局：A 胜（37.35 秒）');
  await expect(page.locator('[data-testid="mixed-result"]')).toContainText('A 方 · 土耳其 获胜');
  await expect(panel).toContainText('占比与均值按实际返回的 10 局计算（含未分）。初始站位固定，仅对弹道命中与散射抽样。不能推断实战胜率。');
  await expect(panel.locator('[data-t="replay-multi-dist"]')).toHaveCount(1);
  await expect(panel.locator('[data-t="replay-multi-dist"]')).toHaveAttribute('role', 'group');
  await expect(panel.locator('.br-multi-kpi')).toHaveCount(3);
  await expect(panel.locator('[data-t="replay-multi-counts"], .br-count-group, [data-t="replay-multi-incomplete"], [data-t="replay-multi-compute-ms"]')).toHaveCount(0);
  await expect(panel).not.toContainText('模型胜负分布');
  await expect(panel).not.toContainText('本机计算耗时');
  await expect(panel).toContainText('34.17 游戏秒');
  await expect(panel).toContainText('范围 30.65–38.05 游戏秒');
  await expect(panel).toContainText('1.2 个');
  await expect(panel).toContainText('范围 0–2 · 均损 1950');
  await expect(panel).toContainText('0.8 个');
  await expect(panel).toContainText('范围 0–2 · 均损 2224');
  await expect(panel).toContainText('批量运行不改变当前局战果、回放位置、种子与分享链接。');
  const bars = await readBarRatios(page);
  expect(bars.map((b) => [b.label, b.value, b.widthPct])).toEqual([
    ['A 胜', '6 局 · 60%', 60],
    ['B 胜', '4 局 · 40%', 40],
    ['平局', '0 局 · 0%', 0],
    ['未分', '0 局 · 0%', 0],
  ]);

  // 零副作用核对
  expect(page.url()).toBe(urlBefore);
  expect((await page.locator('[data-t="replay-seed-pill"]').textContent())?.trim()).toBe(seedBefore);
  expect((await page.locator('[data-t="replay-time"]').textContent())?.trim()).toBe(timeBefore);
  expect(await page.locator('.duel-loss-table tbody').innerText()).toBe(lossBefore);
  expect(await page.locator('[data-t="duel-loss-side-a"] .duel-loss-detail').textContent()).toBe(outABefore);
  expect(await page.locator('[data-t="duel-loss-side-b"] .duel-loss-detail').textContent()).toBe(outBBefore);
  expect(await page.locator('.share-preview img').getAttribute('src')).toBe(shareImgBefore);

  // 四宽双主题实测与基线对比
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await panel.scrollIntoViewIfNeeded();
      await page.waitForTimeout(80);
      const m = await measurePanel(page);
      const base = BASELINE_GEO[vp.width];
      const tag = `guard-cannon ${vp.width}x${vp.height} ${theme}`;
      console.log('MULTI_GEO', tag, JSON.stringify({ panelH: m.panelH, durTop: m.durTop, introTop: m.introTop, kpiCols: m.kpiCols, minFont: m.minFont, collapse: `${m.collapseW}x${m.collapseH}` }));
      expect(m.panelH, `${tag} panelH`).toBeLessThan(base.panelH);
      expect(m.durTop, `${tag} durTop`).toBeLessThan(base.durTop);
      expect(m.introTop, `${tag} introTop`).toBeLessThan(base.introTop);
      expect(m.collapseInHead, `${tag} collapse in head`).toBe(true);
      expect(m.collapseW, `${tag} collapseW`).toBeGreaterThanOrEqual(60);
      expect(m.collapseH, `${tag} collapseH`).toBeGreaterThanOrEqual(44);
      expect(m.minFont, `${tag} minFont`).toBeGreaterThanOrEqual(12);
      expect(m.kpiCols, `${tag} kpiCols`).toBe(vp.width > 900 ? 3 : 1);
      expect(m.subOverlaps, `${tag} subOverlaps`).toEqual([]);
      for (const b of m.btnStats) {
        expect(b.w, `${tag} btnW ${b.text}`).toBeGreaterThanOrEqual(44);
        expect(b.h, `${tag} btnH ${b.text}`).toBeGreaterThanOrEqual(44);
        expect(b.hitOk, `${tag} btnHit ${b.text}`).toBe(true);
      }
      await expectNoHorizontalOverflow(page, tag);
      await expectNoWrappedNums(page, '[data-t="replay-multi-panel"]', `${tag} num.nw`);
      await expectAxeClean(page, { include: '.br-retry-wrap', tags: AXE_WCAG22, label: `${tag} axe` });
    }
  }

  // 收起并核对焦点返回 replay-multi-run 且 URL 不变
  await page.locator('.br-multi-collapse').click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-run"]')).toBeFocused();
  expect(page.url()).toBe(urlBefore);
});

test('火枪手群战换种子/恢复/跑十局不复活，及失马、双塔驻军与高地窄口散阵', async ({ page }) => {
  test.setTimeout(180_000);
  // 火枪手群战：换种子 -> 跑 10 局分离 -> 恢复默认 -> 跑 10 局 0 vs 10 -> 改人数不复活
  await openRoute(page, '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10', '[data-t="replay-retry-seed"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.locator('[data-t="replay-retry-seed"]').click();
  await expect(page).toHaveURL(/seed=\d+/);
  const customSeed = new URL(page.url()).hash.match(/seed=(\d+)/)?.[1] ?? '';
  await page.locator('[data-t="replay-multi-run"]').click();
  const panel = page.locator('[data-t="replay-multi-panel"]');
  await expect(panel).toContainText(`当前单局 #${customSeed}：`, { timeout: 20_000 });
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(panel).toContainText('有效返回 10 / 10 局', { timeout: 20_000 });
  await expect(panel.locator('[data-t="replay-multi-current"]')).toHaveText('当前默认单局：B 胜（24.70 秒）');
  await expect(panel).toContainText('24.85 游戏秒');
  await expect(panel).toContainText('范围 24.2–25.05 游戏秒');
  await expect(panel).toContainText('8.2 个');
  await expect(panel).toContainText('范围 7–10 · 均损 243');
  expect((await readBarRatios(page)).map((b) => [b.label, b.value])).toEqual([
    ['A 胜', '0 局 · 0%'],
    ['B 胜', '10 局 · 100%'],
    ['平局', '0 局 · 0%'],
    ['未分', '0 局 · 0%'],
  ]);
  await page.setViewportSize({ width: 360, height: 800 });
  await applyTheme(page, 'dark');
  await expectNoHorizontalOverflow(page, 'hand-cannoneer 360 dark');
  await expectNoWrappedNums(page, '[data-t="replay-multi-panel"]', 'hand-cannoneer 360 dark num.nw');
  await expectAxeClean(page, { include: '.br-retry-wrap', tags: AXE_WCAG22, label: 'hand-cannoneer 360 dark axe' });
  await page.locator('#duel-na').fill('15');
  await expect(panel).toHaveCount(0);
  await page.locator('#duel-na').fill('20');
  await expect(panel).toHaveCount(0);

  // 保加利亚失马拆解（360×800 收起当前帧明细下三行不重叠）
  await openRoute(page, '/duel?a=1225.Bulgarians.3.c&b=24.Britons.3.c&m=n&na=17&nb=30', '[data-t="replay-multi-run"]', { viewport: { width: 360, height: 800 }, theme: 'light', waitFonts: true });
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(panel).toContainText('有效返回 10 / 10 局', { timeout: 20_000 });
  await expect(panel.locator('[data-t="replay-multi-dismount-a"]')).toHaveText('均 14.9 骑 + 2.1 下马');
  await expect(panel).toContainText('范围 17–17 · 彻底均损 0');
  await expect(panel.locator('[data-t="replay-multi-mounted-lost-a"]')).toHaveText('失马全损均损 273');
  expect((await measurePanel(page)).subOverlaps).toEqual([]);
  await expectNoHorizontalOverflow(page, 'bulgarians 360 light');
  await expectNoWrappedNums(page, '[data-t="replay-multi-panel"]', 'bulgarians 360 light num.nw');
  await applyTheme(page, 'dark');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '.br-retry-wrap', tags: AXE_WCAG22, label: 'bulgarians 1280 dark axe' });

  // 撒克逊双箭塔驻军（经现行两步混编预设入口载入）
  await openRoute(page, '/duel?m=mix', '[data-t="mix-presets-toggle"]', { viewport: { width: 1440, height: 980 }, theme: 'light', waitFonts: true });
  await page.locator('[data-t="mix-presets-toggle"]').click();
  await page.locator('[data-t="mix-preset-item-saxons-retainer-double-keep"]').click();
  await page.locator('[data-t="mix-preset-load-saxons-retainer-double-keep"]').click();
  await expect(page.locator('[data-t="replay-multi-run"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(panel).toContainText('有效返回 10 / 10 局', { timeout: 20_000 });
  await expect(panel.locator('[data-t="replay-multi-bldg-a"]')).toHaveText('建筑均存 2 / 2 座');
  await expect(panel.locator('[data-t="replay-multi-gar-a"]')).toHaveText('驻军均存 10 / 10 人');
  await expect(panel).toContainText('范围 31–33 · 均损 1173');
  expect((await measurePanel(page)).subOverlaps).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await applyTheme(page, 'dark');
  expect((await measurePanel(page)).subOverlaps).toEqual([]);
  await expectNoHorizontalOverflow(page, 'saxons 390 dark');
  await expectNoWrappedNums(page, '[data-t="replay-multi-panel"]', 'saxons 390 dark num.nw');
  await expectAxeClean(page, { include: '.br-retry-wrap', tags: AXE_WCAG22, label: 'saxons 390 dark axe' });

  // 非默认高地 + 窄口 + 双侧散阵
  await openRoute(page, '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10&el=a&tf=c&sf=ab', '[data-t="replay-multi-run"]', { viewport: { width: 360, height: 800 }, theme: 'dark', waitFonts: true });
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(panel).toContainText('有效返回 10 / 10 局', { timeout: 20_000 });
  await expect(panel.locator('[data-t="replay-multi-env"]')).toContainText('A 占高地');
  await expect(panel.locator('[data-t="replay-multi-env"]')).toContainText('窄口 4.0 格');
  await expect(panel.locator('[data-t="replay-multi-env"]')).toContainText('双方散阵');
  expect(await panel.locator('[data-t="replay-multi-env"]').evaluate((el) => getComputedStyle(el).display)).toBe('block');
  expect(await panel.locator('[data-t="replay-multi-env"]').evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(64);
  await expect(panel).toContainText('已按此环境实算。');
  await expectNoHorizontalOverflow(page, 'combined env 360 dark');
  await expectNoWrappedNums(page, '[data-t="replay-multi-panel"]', 'combined env 360 dark num.nw');
  await expectAxeClean(page, { include: '.br-retry-wrap', tags: AXE_WCAG22, label: 'combined env 360 dark axe' });
});

test('确定性分支及受控进度/取消/失败重试/零有效/部分返回与原比例条长', async ({ page, context }) => {
  // 确定性默认与残留种子清理
  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Japanese.4.c.&m=n&na=10&nb=10', '[data-t="replay-deterministic"]', { viewport: { width: 390, height: 844 }, theme: 'dark' });
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('本局结果完全确定');
  await expect(page.locator('[data-t="replay-multi-run"], [data-t="replay-multi-panel"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Japanese.4.c.&m=n&na=10&nb=10&seed=573671', '[data-t="replay-reset-seed"]', { viewport: { width: 360, height: 800 }, theme: 'light' });
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('种子 #573671 不影响本局结果');
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);

  // 受控批跑全边界态（独立标签页确保 addInitScript 在全新文档中挂载 MockWorker）
  const mockTarget = new URL('#/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10', page.url()).href;
  await withWatchedTab(context, async (tab) => {
    await installBatchMock(tab);
    await tab.setViewportSize({ width: 360, height: 800 });
    await tab.goto(mockTarget);
    await applyTheme(tab, 'light');
    await expect(tab.locator('[data-t="replay-multi-run"]')).toBeVisible({ timeout: 15_000 });
    await tab.evaluate(() => document.fonts.ready);
    const runBtn = tab.locator('[data-t="replay-multi-run"]');

    // 运行中 4/10：360px 进度槽可见 + 防重提 + 取消回焦
    await tab.evaluate(() => { (window as unknown as { __batchMockMode: string }).__batchMockMode = 'progress'; });
    await runBtn.click();
    const running = tab.locator('[data-t="replay-multi-running"]');
    await expect(running).toContainText('已完成 4 / 10 局');
    await expect(runBtn).toBeDisabled();
    expect(await running.locator('.br-bar').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(4);
    await running.locator('[data-t="replay-multi-cancel"]').click();
    await expect(tab.locator('[data-t="replay-multi-cancelled"]')).toContainText('计算已取消。本局与回放位置已保留。');
    await tab.locator('[data-t="replay-multi-cancelled"]').getByRole('button', { name: '关闭提示' }).click();
    await expect(runBtn).toBeFocused();

    // 中文失败 + 重试恢复
    await tab.evaluate(() => { (window as unknown as { __batchMockMode: string }).__batchMockMode = 'error-zh'; });
    await runBtn.click();
    const errBox = tab.locator('[data-t="replay-multi-error"]');
    await expect(errBox).toContainText('多局计算失败。本局与回放位置已保留。（背景计算超时）');
    await errBox.getByRole('button', { name: '重试多局计算' }).click();
    await expect(tab.locator('[data-t="replay-multi-panel"]')).toContainText('有效返回 10 / 10 局', { timeout: 20_000 });
    await tab.locator('.br-multi-collapse').click();
    await expect(runBtn).toBeFocused();

    // 零有效：无分布无均值，关闭回焦
    await tab.evaluate(() => { (window as unknown as { __batchMockMode: string }).__batchMockMode = 'empty'; });
    await runBtn.click();
    const emptyBox = tab.locator('[data-t="replay-multi-empty"]');
    await expect(emptyBox).toContainText('没有有效样本。');
    await expect(emptyBox.locator('[data-t="replay-multi-dist"], .br-multi-kpi')).toHaveCount(0);
    await emptyBox.locator('[data-t="replay-multi-dismiss-empty"]').click();
    await expect(emptyBox).toHaveCount(0);
    await expect(runBtn).toBeFocused();

    // 部分返回 6/10：原比例条长 + 整数文案 + 超时/脱离细分
    await tab.evaluate(() => { (window as unknown as { __batchMockMode: string }).__batchMockMode = 'partial'; });
    await runBtn.click();
    const panel = tab.locator('[data-t="replay-multi-panel"]');
    await expect(panel).toContainText('有效返回 6 / 10 局');
    await expect(panel).toContainText('实际返回的 6 局计算（含未分）');
    await expect(panel.locator('[data-t="replay-multi-incomplete"]')).toHaveText('未分含对局超时 1 局、脱离接战 1 局。');
    const partialBars = await readBarRatios(tab);
    expect(partialBars.map((b) => [b.label, b.value])).toEqual([
      ['A 胜', '2 局 · 33%'],
      ['B 胜', '1 局 · 17%'],
      ['平局', '1 局 · 17%'],
      ['未分', '2 局 · 33%'],
    ]);
    expect(partialBars[0]!.widthPct).toBeCloseTo(100 / 3, 2);
    expect(partialBars[1]!.widthPct).toBeCloseTo(100 / 6, 2);
    await expectAxeClean(tab, { include: '.br-retry-wrap', tags: AXE_WCAG22, label: 'partial 360 light axe' });
    await tab.setViewportSize({ width: 1280, height: 900 });
    expect((await measurePanel(tab)).kpiCols).toBe(3);

    // 确定性短路单样本（无分布无 KPI）
    await tab.evaluate(() => { (window as unknown as { __batchMockMode: string }).__batchMockMode = 'det-short'; });
    await runBtn.click();
    await expect(tab.locator('[data-t="replay-multi-single"]')).toHaveText('只计算了 1 局，已停止重复计算。');
    await expect(tab.locator('[data-t="replay-multi-dist"], [data-t="replay-multi-panel"]')).toHaveCount(0);
  });
});
