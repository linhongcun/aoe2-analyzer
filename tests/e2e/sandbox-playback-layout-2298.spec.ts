import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const LAYOUT_TARGETS = [
  ['base', '[data-testid="sbx-base-stage"]'],
  ['stepBar', '.sbx-base-step-bar'],
  ['villagers', '[data-testid="sbx-base-villagers"]'],
  ['buildings', '[data-testid="sbx-base-buildings"]'],
  ['army', '[data-testid="sbx-base-army"]'],
  ['instant', '[data-testid="sbx-base-instant-events"]'],
  ['resources', '[data-testid="sbx-resource-ledger"]'],
  ['player', '[data-testid="sbx-time-player"]'],
] as const;

interface LayoutGeometry {
  docTop: number;
  viewportTop: number;
  height: number;
}

interface LayoutSample {
  clock: string;
  scrollY: number;
  geom: Record<string, LayoutGeometry>;
  state: Record<string, string>;
}

async function seekClock(page: Page, clock: string) {
  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
}

async function installLayoutSampler(page: Page) {
  await page.evaluate((targets) => {
    const w = window as unknown as {
      __sbx2298Samples?: LayoutSample[];
      __sbx2298Raf?: number;
    };
    const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
    const readState = () => ({
      step: clean(document.querySelector('.sbx-base-step-bar')?.textContent),
      villagers: [...document.querySelectorAll('.sbx-vil-bucket')]
        .map((el) => `${el.getAttribute('data-vil-bucket')}:${clean(el.querySelector('strong')?.textContent)}`)
        .join('|'),
      buildings: clean(document.querySelector('[data-testid="sbx-base-buildings"]')?.textContent),
      army: clean(document.querySelector('[data-testid="sbx-base-army"] .sbx-army-rows')?.textContent),
      instant: [...document.querySelectorAll('[data-testid="sbx-base-instant-events"] li')].map((el) => clean(el.textContent)).join('|'),
      resources: [...document.querySelectorAll('.sbx-res-tile')].map((el) => clean(el.textContent)).join('|'),
      detail: clean(document.querySelector('.sbx-res-detail')?.textContent),
    });
    const sample = () => {
      const geom: Record<string, LayoutGeometry> = {};
      for (const [key, selector] of targets) {
        const el = document.querySelector(selector);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        geom[key] = { docTop: rect.top + window.scrollY, viewportTop: rect.top, height: rect.height };
      }
      w.__sbx2298Samples!.push({
        clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value ?? '',
        scrollY: window.scrollY,
        geom,
        state: readState(),
      });
      w.__sbx2298Raf = requestAnimationFrame(sample);
    };
    w.__sbx2298Samples = [];
    w.__sbx2298Raf = requestAnimationFrame(sample);
  }, LAYOUT_TARGETS);
}

async function stopLayoutSampler(page: Page): Promise<LayoutSample[]> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __sbx2298Samples?: LayoutSample[];
      __sbx2298Raf?: number;
    };
    if (w.__sbx2298Raf) cancelAnimationFrame(w.__sbx2298Raf);
    return w.__sbx2298Samples ?? [];
  });
}

function clockToSec(clock: string): number {
  const [mm = '0', ss = '0'] = clock.split(':');
  return Number(mm) * 60 + Number(ss);
}

function range(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

function expectStablePlaybackLayout(
  samples: LayoutSample[],
  label: string,
  liveStateKeys: readonly string[] = ['step', 'villagers', 'buildings', 'army', 'instant', 'resources'],
) {
  expect(samples.length, `${label} 采样帧数`).toBeGreaterThan(40);
  expect(range(samples.map((s) => s.scrollY)), `${label} 播放不得滚动补偿`).toBeLessThanOrEqual(0.75);
  for (const [key] of LAYOUT_TARGETS) {
    const rows = samples.map((s) => s.geom[key]).filter((g): g is LayoutGeometry => Boolean(g));
    expect(rows.length, `${label} ${key} 采样`).toBe(samples.length);
    expect(range(rows.map((g) => g.docTop)), `${label} ${key} 文档起点`).toBeLessThanOrEqual(0.75);
    expect(range(rows.map((g) => g.viewportTop)), `${label} ${key} 视口起点`).toBeLessThanOrEqual(0.75);
    expect(range(rows.map((g) => g.height)), `${label} ${key} 高度`).toBeLessThanOrEqual(0.75);
  }
  expect(clockToSec(samples.at(-1)!.clock) - clockToSec(samples[0]!.clock), `${label} 播放确实前进`).toBeGreaterThan(10);
  for (const key of liveStateKeys) {
    expect(new Set(samples.map((s) => s.state[key])).size, `${label} ${key} 内容确实更新`).toBeGreaterThan(1);
  }
}

async function pauseIfPlaying(page: Page) {
  if ((await page.getByTestId('sbx-play-status').textContent())?.includes('播放中')) await page.getByTestId('sbx-btn-play').click();
  await expect(page.getByTestId('sbx-play-status')).not.toContainText('播放中');
}

test.describe('Issue 2298 · 沙盘连续播放布局稳定', () => {
  test('桌面 1280 以 4× 连续跨过城堡时代、同刻步骤与首兵节点', async ({ page, openHash }) => {
    test.setTimeout(45_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await seekClock(page, '18:50');
    await page.getByTestId('sbx-rate-4').click();
    await page.getByTestId('sbx-time-player').scrollIntoViewIfNeeded();
    await page.waitForTimeout(120);

    await installLayoutSampler(page);
    await page.getByTestId('sbx-btn-play').click();
    await page.waitForTimeout(14_000);
    await pauseIfPlaying(page);
    const samples = await stopLayoutSampler(page);
    expectStablePlaybackLayout(samples, '1280 4×');

    const playerBox = await page.getByTestId('sbx-time-player').boundingBox();
    const baseBox = await page.getByTestId('sbx-base-stage').boundingBox();
    await page.getByTestId('sbx-btn-prev').click();
    await page.waitForTimeout(120);
    expect(await page.getByTestId('sbx-time-player').boundingBox(), '跳步后播放条位置').toEqual(playerBox);
    expect(await page.getByTestId('sbx-base-stage').boundingBox(), '跳步后基地卡片位置').toEqual(baseBox);
    await page.getByTestId('sbx-btn-play').click();
    await page.waitForTimeout(1200);
    await pauseIfPlaying(page);
    expect(await page.evaluate(() => scrollY), '暂停续播不得拉动页面').toBe(samples.at(-1)!.scrollY);

    await expectAxeClean(page, { include: '[data-testid="sbx-base-stage"]', tags: AXE_TAGS, label: '基地稳定布局 Axe' });
    await expectNoHorizontalOverflow(page, '1280 无横向溢出');
  });

  test('窄屏 390 以 12× 快速跨过同刻步骤、建筑与军队增减', async ({ page, openHash }) => {
    test.setTimeout(35_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 } });
    await seekClock(page, '18:50');
    await page.getByTestId('sbx-rate-12').click();
    await page.getByTestId('sbx-time-player').scrollIntoViewIfNeeded();
    await page.waitForTimeout(120);

    await installLayoutSampler(page);
    await page.getByTestId('sbx-btn-play').click();
    await page.waitForTimeout(8000);
    await pauseIfPlaying(page);
    const samples = await stopLayoutSampler(page);
    expectStablePlaybackLayout(samples, '390 12×');

    await seekClock(page, '0:00');
    await installLayoutSampler(page);
    await page.getByTestId('sbx-btn-play').click();
    await page.waitForTimeout(6_500);
    await pauseIfPlaying(page);
    const earlySamples = await stopLayoutSampler(page);
    expect(clockToSec(earlySamples.at(-1)!.clock), '早期播放跨过 1 分钟账本文案边界').toBeGreaterThan(60);
    expectStablePlaybackLayout(earlySamples, '390 12× 早期账本边界', ['step', 'villagers', 'buildings', 'instant', 'resources']);

    await expectNoHorizontalOverflow(page, '390 无横向溢出');
    await expectNoWrappedNums(page, '[data-testid="sbx-base-stage"]', '390 基地数字不折行');
  });

  test('资源明细与全部流水展开后连续播放仍固定且流水实时更新', async ({ page, openHash }) => {
    test.setTimeout(35_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await seekClock(page, '18:50');
    await page.getByTestId('sbx-res-tile-food').click();
    await expect(page.locator('.sbx-res-detail')).toBeVisible();
    const expand = page.locator('.sbx-expand-evs-btn');
    if (await expand.count()) await expand.click();
    await page.getByTestId('sbx-rate-4').click();
    await page.getByTestId('sbx-time-player').scrollIntoViewIfNeeded();
    await page.waitForTimeout(120);

    await installLayoutSampler(page);
    await page.getByTestId('sbx-btn-play').click();
    await page.waitForTimeout(14_000);
    await pauseIfPlaying(page);
    const samples = await stopLayoutSampler(page);
    expectStablePlaybackLayout(samples, '资源明细 4×');
    expect(new Set(samples.map((s) => s.state.detail)).size, '资源明细内容确实更新').toBeGreaterThan(1);
    await expectAxeClean(page, { include: '[data-testid="sbx-resource-ledger"]', tags: AXE_TAGS, label: '资源账本 Axe' });
  });
});
