import {
  activateSandboxChart,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  normalizeHashUrl,
  test,
  watchPageErrors,
  type Page,
} from './fixtures';
import { expectStepsOverlapClean, readStepsOverlapGeom } from './sandbox-timeline-jump-2285-r2';

const DEFAULT_ROUTE = '/sandbox?v=1&civ=Franks';
const HARASS_ROUTE = '/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&ev=gr:720:c,rs:630:w:4:30';
const HORIZON_ROUTE = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const FISH_ROUTE = '/sandbox?v=1&civ=Franks&age=3&bld=45:1&prod=83:109:1,13:45:1';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const PLANS = [
  ['默认法兰克', DEFAULT_ROUTE],
  ['骚扰补营', HARASS_ROUTE],
  ['延展观察', HORIZON_ROUTE],
] as const;
const COMBOS = [
  ['村民分配', '阶梯折线'],
  ['村民分配', '堆叠面积'],
  ['实时库存', null],
  ['人口与军力', null],
  ['累计采集', null],
] as const;

type Geom = {
  scrollY: number;
  top: number;
  doc: number;
  readH: number;
  clock: string;
  baseH: number;
  resH: number;
  upperText: string;
  highlight: string[];
};

async function geom(page: Page): Promise<Geom> {
  return page.evaluate(() => {
    const svg = document.querySelector('svg.tlc-svg')!;
    const r = svg.getBoundingClientRect();
    const read = document.querySelector('[data-testid="tl-readout"]')!.getBoundingClientRect();
    const base = document.querySelector('[data-testid="sbx-base-stage"]')?.getBoundingClientRect();
    const res = document.querySelector('[data-testid="sbx-resource-ledger"]')?.getBoundingClientRect();
    const rows = [...document.querySelectorAll('.tl-steps li[data-step]')]
      .filter((el) => el.classList.contains('is-cur') || el.getAttribute('data-selected') === 'true')
      .map((el) => `${el.getAttribute('data-step')}:${el.className}:${el.getAttribute('data-selected')}`);
    return {
      scrollY: window.scrollY,
      top: r.top,
      doc: r.top + window.scrollY,
      readH: read.height,
      clock:
        document.querySelector('[role="tabpanel"]:not([hidden])')?.getAttribute('data-current-clock') ??
        document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value ??
        '',
      baseH: base?.height ?? 0,
      resH: res?.height ?? 0,
      upperText: `${document.querySelector('[data-testid="sbx-base-clock"]')?.textContent ?? ''}|${document.querySelector('[data-testid="sbx-recon-closing"]')?.textContent ?? ''}`,
      highlight: rows,
    };
  });
}

function maxDelta(rows: Geom[], key: 'scrollY' | 'top' | 'doc' | 'readH' | 'baseH' | 'resH'): number {
  const vals = rows.map((x) => x[key]);
  return Math.max(...vals) - Math.min(...vals);
}

function expectGeomZero(rows: Geom[], label: string): void {
  for (const key of ['scrollY', 'top', 'doc', 'readH', 'baseH', 'resH'] as const) {
    expect(maxDelta(rows, key), `${label} ${key}`).toBeLessThanOrEqual(0.011);
  }
  expect(new Set(rows.map((x) => x.clock)).size, `${label} 上方时钟`).toBe(1);
  expect(new Set(rows.map((x) => x.upperText)).size, `${label} 上方基地/账本`).toBe(1);
  expect(new Set(rows.map((x) => x.highlight.join(';'))).size, `${label} 步骤高亮`).toBe(1);
}

async function centerCurve(page: Page): Promise<void> {
  await page.locator('svg.tlc-svg').evaluate((el) => {
    const r = el.getBoundingClientRect();
    window.scrollBy(0, r.top - window.innerHeight * 0.42);
  });
  await page.waitForTimeout(70);
}

async function readoutText(page: Page): Promise<string> {
  return page.locator('[data-testid="tl-readout"]').innerText();
}

async function selectTab(page: Page, name: '沙盘动画' | '步骤清单' | '经济曲线'): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function chooseCombo(page: Page, dim: string, shape: string | null): Promise<void> {
  const chart = page.getByTestId('timeline-chart');
  await chart.getByRole('radio', { name: dim, exact: true }).click();
  if (shape) await chart.getByRole('radio', { name: shape, exact: true }).click();
}

function expectCommit(before: Geom, after: Geom, _tab: 'animation' | 'steps' | 'chart', label: string): void {
  const top = Math.abs(after.top - before.top);
  expect(top, `${label} 曲线 SVG 视口纵坐标`).toBeLessThanOrEqual(0.011);
  expect(Math.abs(after.scrollY - before.scrollY), `${label} scrollY`).toBeLessThanOrEqual(0.011);
  expect(Math.abs(after.doc - before.doc), `${label} 曲线 SVG 文档纵坐标`).toBeLessThanOrEqual(0.011);
}

async function sweepMouse(page: Page, tab: 'animation' | 'steps' | 'chart', label: string): Promise<void> {
  await centerCurve(page);
  const svg = page.locator('svg.tlc-svg');
  const box = await svg.boundingBox();
  expect(box, `${label} SVG 可见`).not.toBeNull();
  const y = box!.y + box!.height * 0.45;
  const x = (f: number) => box!.x + box!.width * f;

  const hoverRows: Geom[] = [];
  const hoverClocks: string[] = [];
  for (let i = 0; i < 21; i += 1) {
    await page.mouse.move(x(0.05 + 0.9 * (i / 20)), y);
    await page.waitForTimeout(4);
    const g = await geom(page);
    hoverRows.push(g);
    if (i % 4 === 0) hoverClocks.push((await readoutText(page)).split('\n')[0]!);
  }
  expectGeomZero(hoverRows, `${label} 悬停`);
  expect(new Set(hoverClocks).size, `${label} 悬停读数确实移动`).toBeGreaterThanOrEqual(4);
  expect(await readoutText(page), `${label} 悬停态文案`).toContain('悬停读数');
  await page.mouse.move(box!.x + box!.width / 2, Math.max(4, box!.y - 28));
  await page.waitForTimeout(60);
  expect(await readoutText(page), `${label} 移出恢复`).not.toContain('悬停读数');

  const beforeDrag = await geom(page);
  await page.mouse.move(x(0.2), y);
  await page.mouse.down();
  const dragRows: Geom[] = [];
  for (let i = 1; i <= 21; i += 1) {
    await page.mouse.move(x(0.2 + 0.62 * (i / 21)), y, { steps: 1 });
    await page.waitForTimeout(3);
    dragRows.push(await geom(page));
  }
  expectGeomZero(dragRows, `${label} 拖扫`);
  expect(await readoutText(page), `${label} 拖扫态文案`).toContain('滑动读数');
  const upperBeforeRelease = dragRows.at(-1)!.clock;
  await page.mouse.up();
  await page.waitForTimeout(70);
  const afterRelease = await geom(page);
  expectCommit(beforeDrag, afterRelease, tab, `${label} 松手落定`);
  expect(afterRelease.clock, `${label} 松手后同步上方时钟`).not.toBe(upperBeforeRelease);
  expect(await readoutText(page), `${label} 松手锁定`).toContain('已锁定');
  const unlock = page.getByTestId('tlc-unlock');
  await expect(unlock).toBeVisible();
  await unlock.click();
  await page.waitForTimeout(50);
}

test.describe('Issue 2285 · 经济曲线读数下置与全轴防跳动', () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
  ]) {
    test(`AC-1/AC-3 桌面 ${viewport.width}：3 方案 × 多维度 21 点悬停与拖扫`, async ({ page, openHash }) => {
      test.setTimeout(300_000);
      for (const [planName, route] of PLANS) {
        await openHash(route, { ready: '[data-testid="sbx-time-player"]', viewport, waitFonts: true });
        await expect(page.getByTestId('timeline-chart'), '动画页不常驻图表').toHaveCount(0);
        await selectTab(page, '步骤清单');
        await expect(page.getByTestId('timeline-chart'), '步骤页不常驻图表').toHaveCount(0);
        await activateSandboxChart(page);
        for (const [dim, shape] of COMBOS) {
          await chooseCombo(page, dim, shape);
          await sweepMouse(page, 'chart', `${viewport.width} ${planName}/经济曲线/${dim}/${shape ?? '-'}`);
        }
      }
    });
  }

  test('AC-2：读数位于 SVG 下、图例上，方案级槽位与模式切换高度稳定', async ({ page, openHash }) => {
    await openHash(HARASS_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 800 }, waitFonts: true });
    await activateSandboxChart(page);
    const order = await page.getByTestId('timeline-chart').evaluate((el) => {
      const nodes = [el.querySelector('.tlc-svg-wrap'), el.querySelector('[data-testid="tl-readout"]'), el.querySelector('.tlc-foot')];
      return nodes.map((n) => (n ? [...el.querySelectorAll('*')].indexOf(n) : -1));
    });
    expect(order[0], 'SVG 存在').toBeGreaterThanOrEqual(0);
    expect(order[0]).toBeLessThan(order[1]!);
    expect(order[1]).toBeLessThan(order[2]!);

    await centerCurve(page);
    const heights: number[] = [(await geom(page)).readH];
    const svgBox = await page.locator('svg.tlc-svg').boundingBox();
    const y = svgBox!.y + svgBox!.height * 0.45;
    await page.mouse.move(svgBox!.x + svgBox!.width * 0.1, y);
    await page.waitForTimeout(40);
    const quiet = await readoutText(page);
    expect(quiet).toContain('村民都在采集');
    expect(quiet).toContain('此刻无卡点，也无外部骚扰');
    heights.push((await geom(page)).readH);

    await page.mouse.move(svgBox!.x + svgBox!.width * 0.935, y);
    await page.mouse.down();
    await page.mouse.move(svgBox!.x + svgBox!.width * 0.5, y);
    heights.push((await geom(page)).readH);
    await page.mouse.up();
    await page.waitForTimeout(50);
    heights.push((await geom(page)).readH);
    const lockedText = await readoutText(page);
    expect(lockedText).toContain('已锁定');
    expect(lockedText).toContain('解除锁定');
    const unlockBox = await page.getByTestId('tlc-unlock').boundingBox();
    expect(unlockBox!.width, '解除锁定宽').toBeGreaterThanOrEqual(44);
    expect(unlockBox!.height, '解除锁定高').toBeGreaterThanOrEqual(44);
    await page.getByTestId('tlc-unlock').click();
    await page.waitForTimeout(50);
    heights.push((await geom(page)).readH);
    expect(Math.max(...heights) - Math.min(...heights), '默认/悬停/拖扫/锁定/解锁高度差').toBeLessThanOrEqual(0.011);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(100);
    const bottom = await geom(page);
    expect(bottom.readH, '页底读数高度').toBeCloseTo(heights[0]!, 1);

    await openHash(FISH_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 800 }, waitFonts: true });
    await activateSandboxChart(page);
    await centerCurve(page);
    const fishBox = await page.locator('svg.tlc-svg').boundingBox();
    const fy = fishBox!.y + fishBox!.height * 0.45;
    const fh: number[] = [];
    await page.mouse.move(fishBox!.x + fishBox!.width * 0.08, fy);
    await page.waitForTimeout(30);
    expect(await readoutText(page)).toContain('渔船 0');
    fh.push((await geom(page)).readH);
    await page.mouse.move(fishBox!.x + fishBox!.width * 0.95, fy);
    await page.waitForTimeout(30);
    expect(await readoutText(page)).toMatch(/渔船 [1-9]/);
    fh.push((await geom(page)).readH);
    expect(Math.max(...fh) - Math.min(...fh), '渔船 0/N 高度差').toBeLessThanOrEqual(0.011);
  });

  test('AC-3：键盘连续落定、用户重滚与解锁在独立曲线页签受控', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await openHash(HARASS_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 800 }, waitFonts: true });
    await activateSandboxChart(page);
    await centerCurve(page);
    const svg = page.locator('svg.tlc-svg');
    const box = await svg.boundingBox();
    const cx = box!.x + box!.width * 0.58;
    const cy = box!.y + box!.height * 0.45;

    let before = await geom(page);
    await page.mouse.click(cx, cy);
    await page.waitForTimeout(50);
    let after = await geom(page);
    expectCommit(before, after, 'chart', '曲线页 点击');
    await page.waitForTimeout(600);
    const late = await geom(page);
    expect(late.scrollY, '曲线页 无延迟滚动').toBe(after.scrollY);
    expect(late.top, '曲线页 无延迟画布位移').toBe(after.top);

    for (const key of ['ArrowRight', 'Shift+ArrowRight', 'End', 'Home']) {
      before = await geom(page);
      await page.keyboard.press(key);
      await page.waitForTimeout(60);
      after = await geom(page);
      expectCommit(before, after, 'chart', `曲线页 键盘 ${key}`);
    }

    await page.evaluate(() => window.scrollBy(0, 220));
    await page.waitForTimeout(80);
    before = await geom(page);
    const reBox = await svg.boundingBox();
    await page.mouse.click(reBox!.x + reBox!.width * 0.62, reBox!.y + reBox!.height * 0.45);
    await page.waitForTimeout(60);
    after = await geom(page);
    expectCommit(before, after, 'chart', '曲线页 用户主动滚动后再落定');

    before = await geom(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
    after = await geom(page);
    expectCommit(before, after, 'chart', '曲线页 Escape 解锁');
    expect(await page.getByTestId('tlc-unlock').count(), '曲线页 Escape 已解除').toBe(0);

    const relockBox = await svg.boundingBox();
    await page.mouse.click(relockBox!.x + relockBox!.width * 0.64, relockBox!.y + relockBox!.height * 0.45);
    await page.waitForTimeout(60);
    before = await geom(page);
    await page.getByTestId('tlc-unlock').click();
    await page.waitForTimeout(60);
    after = await geom(page);
    expectCommit(before, after, 'chart', '曲线页 解除锁定');
    expect(await page.evaluate(() => document.activeElement === document.querySelector('.tlc-svg-wrap')), '曲线页 解锁按钮回焦画布').toBe(true);
    await expect(page.getByTestId('tlc-sr-live')).toHaveText('已解除时刻锁定，恢复默认里程碑读数');
  });

  test('AC-3 手机 390×844：触屏横扫隔离、纵划滚动、取消恢复与点按落定', async ({ browser }) => {
    test.setTimeout(90_000);
    const baseURL = process.env.BASE_URL ?? 'http://localhost:4173/';
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const assertErrors = watchPageErrors(page);
    const openMobile = async () => {
      await page.goto(normalizeHashUrl(HARASS_ROUTE));
      await expect(page.getByTestId('sbx-time-player')).toBeVisible({ timeout: 15_000 });
      await activateSandboxChart(page);
      await centerCurve(page);
    };
    const cdp = await context.newCDPSession(page);
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x = 0, y = 0) => {
      await cdp.send(
        'Input.dispatchTouchEvent',
        type === 'touchEnd' || type === 'touchCancel' ? { type, touchPoints: [] } : { type, touchPoints: [{ x, y, id: 1 }] },
      );
    };

    await openMobile();
    let box = await page.locator('svg.tlc-svg').boundingBox();
    let y = box!.y + box!.height * 0.45;
    const x0 = box!.x + box!.width * 0.22;
    const x1 = box!.x + box!.width * 0.82;
    const before = await geom(page);
    await touch('touchStart', x0, y);
    const rows: Geom[] = [];
    for (let i = 1; i <= 14; i += 1) {
      await touch('touchMove', x0 + ((x1 - x0) * i) / 14, y);
      await page.waitForTimeout(15);
      rows.push(await geom(page));
    }
    expectGeomZero(rows, '390 横扫');
    expect(await readoutText(page)).toContain('滑动读数');
    expect(rows.at(-1)!.clock).toBe(before.clock);
    await touch('touchEnd');
    await page.waitForTimeout(80);
    const after = await geom(page);
    expectCommit(before, after, 'chart', '390 横扫松手');
    expect(after.clock).not.toBe(before.clock);
    expect(await readoutText(page)).toContain('已锁定');

    await openMobile();
    box = await page.locator('svg.tlc-svg').boundingBox();
    const vx = box!.x + box!.width / 2;
    const vy0 = box!.y + box!.height * 0.58;
    const scrollBefore = await page.evaluate(() => scrollY);
    await touch('touchStart', vx, vy0);
    for (let i = 1; i <= 8; i += 1) await touch('touchMove', vx, vy0 - 18 * i);
    await touch('touchEnd');
    await page.waitForTimeout(160);
    expect(Math.abs((await page.evaluate(() => scrollY)) - scrollBefore), '纵划应原生滚动').toBeGreaterThan(80);
    expect(await page.getByTestId('tlc-unlock').count(), '纵划不锁定').toBe(0);

    await openMobile();
    box = await page.locator('svg.tlc-svg').boundingBox();
    y = box!.y + box!.height * 0.45;
    await touch('touchStart', x0, y);
    for (let i = 1; i <= 5; i += 1) await touch('touchMove', x0 + ((x1 - x0) * i) / 5, y);
    await page.waitForTimeout(40);
    expect(await readoutText(page)).toContain('滑动读数');
    await touch('touchCancel');
    await page.waitForTimeout(80);
    expect(await readoutText(page), '取消恢复默认').not.toContain('滑动读数');
    expect(await page.getByTestId('tlc-unlock').count(), '取消不锁定').toBe(0);
    await page.touchscreen.tap(box!.x + box!.width * 0.65, y);
    await page.waitForTimeout(80);
    expect(await readoutText(page), '点按落定').toContain('已锁定');
    assertErrors();
    await context.close();
  });

  test('R1-P1 桌面 1280 只看关键节点：步骤折叠稳定，切曲线同刻且落定零跳动', async ({ page, openHash }) => {
    await openHash(HARASS_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 800 }, waitFonts: true });
    await selectTab(page, '步骤清单');
    await expect(page.getByTestId('timeline-chart'), '步骤页不挂载曲线').toHaveCount(0);
    const allStepIndices = await page.locator('.tl-steps li[data-step]').evaluateAll((rows) => rows.map((row) => Number(row.getAttribute('data-step'))));
    await page.getByTestId('sbx-filter-key').click();
    const keyStepIndices = await page.locator('.tl-steps li[data-step]').evaluateAll((rows) => rows.map((row) => Number(row.getAttribute('data-step'))));
    const hiddenStepIndex = allStepIndices.find((index) => !keyStepIndices.includes(index));
    expect(hiddenStepIndex, '骚扰方案存在会被关键筛选隐藏的普通步骤').not.toBeUndefined();
    await page.getByTestId('sbx-filter-all').click();
    await page.locator(`[data-step="${hiddenStepIndex}"] .tl-step`).click();
    await page.getByTestId('sbx-filter-key').click();
    await expect(page.getByTestId('sbx-hidden-step-bar')).toBeVisible();
    await expect(page.getByTestId('sbx-hidden-step-bar')).toContainText(`第 ${hiddenStepIndex! + 1} 步已隐藏`);

    const firstRow = page.locator('.tl-steps li[data-step]').first();
    await firstRow.locator('.tl-step').click();
    await expect(firstRow.locator('.tl-step')).toHaveAttribute('aria-expanded', 'true');
    await firstRow.locator('.tl-step').click();
    await expect(firstRow.locator('.tl-step')).toHaveAttribute('aria-expanded', 'false');
    expectStepsOverlapClean(await readStepsOverlapGeom(page), '1280 关键筛选折叠');

    const stepClock = await page.locator('#sbx-panel-steps').getAttribute('data-current-clock');
    await activateSandboxChart(page);
    expect((await geom(page)).clock, '步骤切曲线保持同一 0.1 秒时刻').toBe(stepClock);
    await expect(page.locator('#sbx-panel-chart')).toHaveAttribute('data-current-clock', stepClock ?? '');
    await centerCurve(page);
    const before = await geom(page);
    const box = await page.locator('svg.tlc-svg').boundingBox();
    await page.mouse.click(box!.x + box!.width * 0.35, box!.y + box!.height * 0.45);
    await page.waitForTimeout(100);
    const after = await geom(page);
    expect(Math.abs(after.top - before.top), '关键筛选后曲线落定 SVG 视口纵坐标').toBeLessThanOrEqual(0.011);
    expect(Math.abs(after.scrollY - before.scrollY), '关键筛选后曲线落定无自动抢滚').toBeLessThanOrEqual(0.011);
    await page.waitForTimeout(420);
    const late = await geom(page);
    expect(late.scrollY, '曲线无延迟抢滚').toBe(after.scrollY);
    expect(late.top, '曲线无延迟画布位移').toBe(after.top);
  });

  test('R1-P1 手机 390 曲线页签：点按落定与解锁零跳动且回焦画布', async ({ browser }) => {
    const baseURL = process.env.BASE_URL ?? 'http://localhost:4173/';
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const assertErrors = watchPageErrors(page);
    await page.goto(normalizeHashUrl(HARASS_ROUTE));
    await expect(page.getByTestId('sbx-time-player')).toBeVisible({ timeout: 15_000 });
    await activateSandboxChart(page);
    await centerCurve(page);
    const box = await page.locator('svg.tlc-svg').boundingBox();

    const beforeTap = await geom(page);
    await page.touchscreen.tap(box!.x + box!.width * 0.9, box!.y + box!.height * 0.45);
    await page.waitForTimeout(100);
    const afterTap = await geom(page);
    expect(Math.abs(afterTap.top - beforeTap.top), '390 点按落定 SVG 视口纵坐标').toBeLessThanOrEqual(0.011);
    expect(Math.abs(afterTap.scrollY - beforeTap.scrollY), '390 点按落定无自动抢滚').toBeLessThanOrEqual(0.011);

    await page.getByTestId('tlc-unlock').tap();
    await page.waitForTimeout(100);
    const afterUnlock = await geom(page);
    expect(Math.abs(afterUnlock.top - afterTap.top), '390 解锁 SVG 视口纵坐标').toBeLessThanOrEqual(0.011);
    expect(Math.abs(afterUnlock.scrollY - afterTap.scrollY), '390 解锁无自动抢滚').toBeLessThanOrEqual(0.011);
    expect(await page.evaluate(() => document.activeElement === document.querySelector('.tlc-svg-wrap')), '解锁按钮回焦画布').toBe(true);
    await expect(page.getByTestId('tlc-sr-live')).toHaveText('已解除时刻锁定，恢复默认里程碑读数');
    assertErrors();
    await context.close();
  });

  test('R1-P2 手机 390 延展态提示为单行「点按或滑动锁定」', async ({ page, openHash }) => {
    await openHash(HORIZON_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 }, waitFonts: true });
    await activateSandboxChart(page);
    const hint = page.locator('.tlc-hint-mob').first();
    await expect(hint).toHaveText('点按或滑动锁定');
    const metrics = await hint.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return { lines: el.getClientRects().length, width: rect.width, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    expect(metrics.lines, '390 延展提示行数').toBe(1);
    expect(metrics.scrollWidth, '390 延展提示无内溢').toBeLessThanOrEqual(metrics.clientWidth + 1);
    await expectNoHorizontalOverflow(page, '390 延展提示横向溢出');
  });

  test('AC-4：主卡点和当刻卡点双入口均跳至 URL step=24 并选中对应步', async ({ page, openHash }) => {
    await openHash(HARASS_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 800 }, waitFonts: true });
    await activateSandboxChart(page);
    await expect(page.locator('.tlc-top-rail'), '曲线顶部不再渲染重复主卡点轨').toHaveCount(0);
    await expect(page.getByTestId('sbx-top-bottleneck-btn'), '页头主卡点入口唯一').toHaveCount(1);
    await page.getByTestId('sbx-top-bottleneck-btn').click();
    await expect(page.getByRole('tab', { name: '步骤清单', exact: true })).toHaveAttribute('aria-selected', 'true');
    expect(hashParams(page).get('step'), '主卡点 URL step').toBe('24');
    await expect(page.locator('[data-step="23"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.locator('[data-step="23"] .tl-step')).toBeFocused();
    await expect(page.locator('[data-step="23"] .tl-step')).toBeVisible();

    await openHash(HARASS_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 800 }, waitFonts: true });
    await activateSandboxChart(page);
    await centerCurve(page);
    const topBand = await page.locator('svg.tlc-svg rect.tlc-bn-top').boundingBox();
    expect(topBand, '主卡点区间应已渲染').not.toBeNull();
    await page.mouse.click(topBand!.x + topBand!.width / 2, topBand!.y + topBand!.height * 0.45);
    await page.waitForTimeout(80);
    const jump = page.getByTestId('tlc-ctx-bn-jump');
    await expect(jump).toBeVisible();
    await expect(jump).toContainText('跳至第 24 步');
    const jb = await jump.boundingBox();
    expect(jb!.width, '当刻跳步宽').toBeGreaterThanOrEqual(44);
    expect(jb!.height, '当刻跳步高').toBeGreaterThanOrEqual(44);
    await jump.click();
    expect(hashParams(page).get('step'), '当刻卡点 URL step').toBe('24');
    await expect(page.locator('[data-step="23"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.locator('[data-step="23"] .tl-step')).toBeFocused();
    await expect(page.locator('[data-step="23"] .tl-step')).toBeVisible();
  });

  test('AC-5：8 断点 × 浅深主题零横溢、零数字折行、Axe 与 status 结构合规', async ({ page, openHash }) => {
    test.setTimeout(240_000);
    for (const width of [360, 390, 590, 720, 900, 960, 1280, 1440]) {
      for (const theme of ['light', 'dark'] as const) {
        const viewport = { width, height: width < 500 ? 844 : 900 };
        await openHash(HARASS_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport, theme, waitFonts: true });
        await activateSandboxChart(page);
        await centerCurve(page);
        const box = await page.locator('svg.tlc-svg').boundingBox();
        const heights: number[] = [];
        for (const f of [0.08, 0.45, 0.72, 0.93]) {
          await page.mouse.move(box!.x + box!.width * f, box!.y + box!.height * 0.45);
          await page.waitForTimeout(10);
          heights.push((await geom(page)).readH);
        }
        const label = `${width}px ${theme}`;
        expect(Math.max(...heights) - Math.min(...heights), `${label} 读数高度`).toBeLessThanOrEqual(0.011);
        await expectNoHorizontalOverflow(page, `${label} 横向溢出`);
        await expectNoWrappedNums(page, '[data-testid="timeline-chart"]', `${label} 数字折行`);
        expect(await page.locator('ul[role="status"], ol[role="status"]').count(), `${label} ul/ol status`).toBe(0);
        await expectAxeClean(page, { include: '[data-testid="timeline-chart"]', tags: AXE_TAGS, label: `${label} 曲线 Axe` });
      }
    }
  });

  test('AC-6：延展终点退 30 秒扫读不改 URL，读数、上方时钟与同刻 PK 对齐', async ({ page, openHash }) => {
    await openHash(HORIZON_ROUTE, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 800 }, waitFonts: true });
    await activateSandboxChart(page);
    await centerCurve(page);
    const box = await page.locator('svg.tlc-svg').boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height * 0.45);
    await page.waitForTimeout(60);
    await page.keyboard.press('End');
    await page.waitForTimeout(50);
    expect((await geom(page)).clock).toBe('25:00');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.waitForTimeout(60);
    expect((await geom(page)).clock).toBe('24:30');
    const urlBefore = page.url();
    for (const f of [0.82, 0.9, 0.97]) {
      await page.mouse.move(box!.x + box!.width * f, box!.y + box!.height * 0.45);
      await page.waitForTimeout(20);
    }
    expect(page.url(), '延展段扫读 URL').toBe(urlBefore);
    const clock = (await geom(page)).clock;
    expect((await readoutText(page)).split('\n')[0], '读数与上方时钟同刻').toBe(clock);
    await page.getByTestId('cbo-steady-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('sde-source-pill')).toContainText(`当前时刻 · ${clock}`);
    expect(clock).toBe('24:30');
  });
});
