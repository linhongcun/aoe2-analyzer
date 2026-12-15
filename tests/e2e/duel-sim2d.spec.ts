import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

async function canvasPixelSignature(page: Page): Promise<string> {
  return page.locator('[data-t="replay-stage-canvas"]').evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx || c.width === 0 || c.height === 0) return '';
    const d = ctx.getImageData(0, 0, Math.min(c.width, 96), Math.min(c.height, 96)).data;
    let sum = 0;
    let nonEmpty = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! > 0) nonEmpty++;
      sum = (sum + d[i]! * 3 + d[i + 1]! * 5 + d[i + 2]! * 7) % 1_000_000_007;
    }
    return `${c.width}x${c.height}:${nonEmpty}:${sum}`;
  });
}

test('AC-1 & AC-2: 17v27 四处同源一致、2D Canvas 播放/倍速/滑块/节点联动与零 SVG 残留', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
  });

  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  const replay = page.locator('[data-t="battle-replay"]');
  await expect(replay.locator('[data-t="replay-stage-svg"]')).toHaveCount(0);
  await expect(replay.locator('[data-t="replay-stage-canvas"]')).toBeVisible();
  const sigStart = await canvasPixelSignature(page);
  expect(sigStart).not.toBe('');

  // 播放 -> 暂停 -> 重播 -> 1×/2×/5× 倍速
  const speedGroup = replay.getByRole('radiogroup', { name: '回放倍速' });
  await expect(speedGroup.getByRole('radio')).toHaveCount(3);
  await speedGroup.getByRole('radio', { name: '5×', exact: true }).click();
  await expect(speedGroup.getByRole('radio', { name: '5×', exact: true })).toHaveAttribute('aria-checked', 'true');
  await replay.getByRole('button', { name: '播放', exact: true }).click();
  await page.waitForTimeout(250);
  await replay.getByRole('button', { name: '暂停', exact: true }).click();
  const tMid = await replay.locator('[data-t="replay-time"]').textContent();
  expect(tMid).not.toMatch(/^0 \/ /);
  await replay.getByRole('button', { name: '重播', exact: true }).click();
  await replay.getByRole('button', { name: '暂停', exact: true }).click();

  // 跳至终局节点，校验与结果卡、TradeRow、ShareImage 与 390px 浮底吸顶条严格同源
  await replay.locator('[data-t="replay-marker-end"]').click();
  const aAliveEnd = Number((await replay.locator('[data-t="replay-live-alive-a"]').textContent())?.trim());
  const bAliveEnd = Number((await replay.locator('[data-t="replay-live-alive-b"]').textContent())?.trim());
  const aLostEnd = Number((await replay.locator('[data-t="replay-live-lost-a"]').textContent())?.trim());
  const bLostEnd = Number((await replay.locator('[data-t="replay-live-lost-b"]').textContent())?.trim());
  expect(aAliveEnd).toBeGreaterThan(0);
  expect(bAliveEnd).toBe(0);

  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText(`终局存活 ${aAliveEnd} / 17`);
  await expect(page.locator('[data-t="pk-trade-loss-a"]')).toContainText(`A 损失 ${aLostEnd}`);
  await expect(page.locator('[data-t="pk-trade-loss-b"]')).toContainText(`B 损失 ${bLostEnd}`);
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(`1 : ${(bLostEnd / aLostEnd).toFixed(2)}`);

  // 生成分享图，验证分享图就绪
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  await expect(page.locator('.share-preview img')).toBeVisible();

  // 390px 吸顶条同源一致
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const sticky = page.getByTestId('duel-sticky-result');
  await expect(sticky).toBeVisible();
  await expect(sticky).toContainText(`剩余 ${aAliveEnd} 个单位`);
  await expectNoHorizontalOverflow(page);
});

test('AC-3 & P1-2: 确定性直显、单兵与混编弹道种子写 seed、互换保 seed 与弹道波动参照（10 局）', async ({ page, context, openHash }) => {
  const meleeUrl = '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27';
  await openHash(meleeUrl, { ready: '[data-t="replay-deterministic"]', viewport: { width: 1280, height: 900 } });
  const firstHeadline = await page.locator('#duel-res .duel-win').textContent();
  expect(hashParams(page).has('seed')).toBe(false);
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('本局结果完全确定');
  await expect(page.locator('[data-t="replay-retry-seed"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-run"]')).toHaveCount(0);

  // 纯近战二次打开严格一致；残留旧 seed 只显示「无影响」并可清理。
  const tab1 = await context.newPage();
  await tab1.goto(page.url());
  await expect(tab1.locator('#duel-res .duel-win')).toHaveText(firstHeadline ?? '');
  await tab1.close();
  await openHash(`${meleeUrl}&seed=573671`, { ready: '[data-t="replay-deterministic"]' });
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('种子 #573671 不影响本局结果');
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);

  // 单兵随机态：20 土耳其火枪手 vs 10 法兰克游侠，重试写 seed、互换保留 seed、新标签严格复现。
  const stochasticUrl = '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10';
  await openHash(stochasticUrl, { ready: '[data-t="replay-retry-seed"]' });
  await expect(page.locator('[data-t="replay-seed-pill"]')).toContainText('默认弹道种子');
  await page.locator('[data-t="replay-retry-seed"]').click();
  await expect(page).toHaveURL(/seed=\d+/);
  const customSeed = hashParams(page).get('seed');
  expect(customSeed).toBeTruthy();
  await expect(page.locator('[data-t="replay-seed-pill"]')).toContainText(`弹道种子 #${customSeed}`);
  const seededHeadline = await page.locator('#duel-res .duel-win').textContent();

  const tab2 = await context.newPage();
  await tab2.goto(page.url());
  await expect(tab2.locator('#duel-res .duel-win')).toHaveText(seededHeadline ?? '');
  await tab2.close();

  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('seed')).toBe(customSeed);
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);

  // 10 局弹道波动参照：完成态不改 URL、改参数自动收起。
  const beforeMultiUrl = page.url();
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-t="replay-multi-panel"]')).toContainText('有效返回 10 / 10 局');
  expect(page.url()).toBe(beforeMultiUrl);
  await page.locator('#duel-na').fill('15');
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);

  // 混编纯近战为确定态；混编火枪随机态写 seed、不进 stale，mix-swap 保留 seed（P1-2）。
  const qMixMelee = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }),
    mb: JSON.stringify({ civ: 'Bulgarians', age: '4', techs: [], rows: [{ uid: '359', qty: '16' }] }),
  });
  await openHash(`/duel?${qMixMelee}`, { ready: '[data-t="replay-deterministic"]' });
  await expect(page.locator('[data-t="replay-retry-seed"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-run"]')).toHaveCount(0);

  const qMix = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({ civ: 'Turks', age: '4', techs: [], rows: [{ uid: '5', qty: '20' }] }),
    mb: JSON.stringify({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }),
  });
  await openHash(`/duel?${qMix}`, { ready: '[data-t="replay-retry-seed"]' });
  await page.locator('[data-t="replay-retry-seed"]').click();
  await expect(page).toHaveURL(/seed=\d+/);
  const mixSeed = hashParams(page).get('seed');
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('seed')).toBe(mixSeed);
});

test('AC-4 & P1-1: 150v150 超限回落、自爆兵静态回落、盈亏平衡口径与快切防竞态', async ({ page, openHash }) => {
  // 150 vs 150 超限自动回落快速解析（动态含 120、零 alert）
  await openHash('/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=150&nb=150', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
  await expect(page.locator('[data-t="replay-fallback"]')).toHaveAttribute('data-fallback-kind', 'over-unit-cap');
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('超过每侧 120 个实体的上限');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);

  // 1v1 爆破兵（440）回落静态对照
  await openHash('/duel?a=440.Franks.4.f.&b=359.Japanese.4.f.&m=1', { ready: '#duel-res' });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('静态对照');
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('暂不适用 2D 逐单位战场仿真');

  // 盈亏平衡标注快速解析引擎并一键切入 2D
  await openHash('/duel?a=359.Byzantines.4.f.&b=569.Franks.4.f.&m=n&na=10&nb=10', { ready: '#duel-res' });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('#duel-be .bx-est .duel-engine-pill')).toHaveText('快速解析');
  await expect(page.locator('[data-t="be-verdict"]')).toContainText('与估算', { timeout: 15_000 });
  await expect(page.locator('#duel-be .be-tab > [data-n="18"] .bx-row-open')).toHaveCount(0);
  await page.locator('[data-t="be-open-primary"]').click();
  await expect(page.locator('#duel-res [data-t="duel-engine-pill"]')).toHaveText('2D 逐单位仿真');

  // 快切 na（10 -> 20 -> 30 -> 17）无竞态覆盖、无越界报错
  const na = page.locator('#duel-na');
  for (const val of ['10', '20', '30', '17']) {
    await na.fill(val);
  }
  await expect(page.locator('[data-t="replay-live-alive-a"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-A"]')).toContainText('/ 17 个单位');
});

test('AC-5: 浅/深双主题 × 360/390/1280px 零溢出零折行、Canvas 实时切主题重绘与 Axe 0 违规', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  const lightSig = await canvasPixelSignature(page);
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '1280 light axe' });

  // 切深色主题即时重绘 Canvas
  await applyTheme(page, 'dark');
  await page.waitForTimeout(100);
  const darkSig = await canvasPixelSignature(page);
  expect(darkSig).not.toBe(lightSig);
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '1280 dark axe' });

  for (const width of [360, 390, 1280] as const) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalOverflow(page, `width ${width} overflow`);
    await expectNoWrappedNums(page, '#duel', `width ${width} wrapped nums`);
  }

  // 验证核心交互控件热区 >= 44x44
  await page.setViewportSize({ width: 390, height: 844 });
  const smallButtons = await page.locator('[data-t="battle-replay"] button').evaluateAll((els) =>
    els
      .map((el) => ({ text: el.textContent?.trim() ?? '', rect: el.getBoundingClientRect() }))
      .filter((x) => x.rect.width > 0 && x.rect.height > 0 && (x.rect.height < 43.5 || x.rect.width < 43.5)),
  );
  expect(smallButtons).toEqual([]);
});

test('issue 2044: 61–120 满编直入 2D、120v120 画布与 10 局进度取消，以及 Worker 异常回落与原地重试恢复', async ({
  page,
  context,
  openHash,
}) => {
  // 1) 71v25 哥特长戟 vs 立陶宛 4 圣物精锐烈堤司（原超 60 回落场景现直入 2D）
  await openHash('/duel?a=359.Goths.4.f.&b=1236.Lithuanians.4.f.&m=r&bud=3000&rb=4', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  expect(await canvasPixelSignature(page)).not.toBe('');

  // 2) 120v120 满编近战 2D Canvas 紧凑自适应渲染（高度 >= 340）与 10 局均值参照交互
  await openHash('/duel?a=359.Goths.4.f.&b=569.Franks.4.f.&m=n&na=120&nb=120', {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  const stageBox = await page.locator('[data-t="replay-stage-canvas"]').boundingBox();
  expect(stageBox?.height ?? 0).toBeGreaterThanOrEqual(340);
  expect(await canvasPixelSignature(page)).not.toBe('');

  // 3) 独立上下文注入一次性首个 Worker 异常，验证单兵 120v120（含保加利亚骑兵）与混编 120v120 的 worker-error 兜底卡、口径自洽与重试恢复
  const errPage = await context.newPage();
  await errPage.addInitScript(() => {
    const NativeWorker = window.Worker;
    class FailFirstWorker extends EventTarget {
      private native: Worker;
      private pendingFailure: { mode: string; runId: number; timer: number } | null = null;
      private static failedModes = new Set<string>();
      constructor(url: string | URL, opts?: WorkerOptions) {
        super();
        this.native = new NativeWorker(url, opts);
        this.native.addEventListener('message', (e) => this.dispatchEvent(new MessageEvent('message', { data: e.data })));
        this.native.addEventListener('error', (e) => this.dispatchEvent(new ErrorEvent('error', { message: e.message })));
      }
      postMessage(msg: unknown, transfer?: Transferable[]) {
        const req = msg as { type?: string; runId?: number } | null;
        if (req?.type === 'cancel' && this.pendingFailure?.runId === req.runId) {
          window.clearTimeout(this.pendingFailure.timer);
          this.pendingFailure = null;
        }
        if ((req?.type === 'run' || req?.type === 'batch') && !this.pendingFailure) {
          const mode = window.location.hash.includes('m=mix') ? 'mix' : 'single';
          if (!FailFirstWorker.failedModes.has(mode)) {
            const runId = req.runId ?? 0;
            const timer = window.setTimeout(() => {
              FailFirstWorker.failedModes.add(mode);
              this.pendingFailure = null;
              this.dispatchEvent(new ErrorEvent('error', { message: '2D 后台推演模拟异常' }));
            }, 30);
            this.pendingFailure = { mode, runId, timer };
            return;
          }
        }
        if (transfer) this.native.postMessage(msg, transfer);
        else this.native.postMessage(msg);
      }
      terminate() {
        if (this.pendingFailure) window.clearTimeout(this.pendingFailure.timer);
        this.pendingFailure = null;
        this.native.terminate();
      }
    }
    Object.defineProperty(window, 'Worker', { value: FailFirstWorker, configurable: true, writable: true });
  });

  // 3a) 单兵 120v120 保加利亚骑兵 vs 游侠：首轮触发 worker-error -> 快速解析徽标、黄卡不误报超限、零 role="alert"、点击重试不改 URL 恢复 2D
  await errPage.setViewportSize({ width: 1280, height: 900 });
  await errPage.goto('./#/duel?a=1227.Bulgarians.4.f.&b=569.Franks.4.f.&m=n&na=120&nb=120');
  await expect(errPage.locator('[data-t="replay-fallback"][data-fallback-kind="worker-error"]')).toBeVisible();
  await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
  await expect(errPage.locator('[data-t="replay-fallback"]')).toContainText('后台异常，已使用开阔平地快速解析');
  await expect(errPage.locator('[data-t="pk-unmodeled"]')).toContainText('本次 2D 后台推演超时或异常');
  await expect(errPage.locator('[data-t="pk-unmodeled"]')).not.toContainText('超过 2D 仿真上限');
  await expect(errPage.locator('[role="alert"]')).toHaveCount(0);
  const retryBtn = errPage.locator('[data-t="replay-worker-retry"]');
  const retryBox = await retryBtn.boundingBox();
  expect(retryBox!.width).toBeGreaterThanOrEqual(44);
  expect(retryBox!.height).toBeGreaterThanOrEqual(44);
  const singleUrlBefore = errPage.url();
  await retryBtn.click();
  await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真', { timeout: 15_000 });
  await expect(errPage.locator('[data-t="replay-stage-canvas"]')).toBeVisible();
  expect(errPage.url()).toBe(singleUrlBefore);

  // 3b) 混编 120v120：首轮触发 worker-error -> 眉标/快照/页底口径自洽 -> 点击重试恢复 2D
  const qMix120 = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({ civ: 'Goths', age: '4', techs: [], rows: [{ uid: '359', qty: '120' }] }),
    mb: JSON.stringify({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '120' }] }),
  });
  await errPage.goto(`./#/duel?${qMix120}`);
  await expect(errPage.locator('[data-t="replay-fallback"][data-fallback-kind="worker-error"]')).toBeVisible();
  await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
  await expect(errPage.locator('[data-t="mix-result-eyebrow"]')).toHaveText('混编结果 · 快速解析');
  await expect(errPage.locator('[data-t="mix-footer"]')).toContainText('快速解析');
  await errPage.locator('details.mix-input-snapshot > summary').click();
  await expect(errPage.locator('[data-t="mix-snapshot-rule"]')).toContainText('2D 后台推演超时/异常回落');
  await expect(errPage.locator('[role="alert"]')).toHaveCount(0);
  const mixUrlBefore = errPage.url();
  await errPage.locator('[data-t="replay-worker-retry"]').click();
  await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真', { timeout: 15_000 });
  await expect(errPage.locator('[data-t="mix-result-eyebrow"]')).toHaveText('混编结果 · 2D 逐单位仿真');
  await expect(errPage.locator('[data-t="replay-stage-canvas"]')).toBeVisible();
  expect(errPage.url()).toBe(mixUrlBefore);
  await errPage.close();
});
