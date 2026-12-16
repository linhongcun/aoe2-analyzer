import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectTouchTargets,
  openHash as openHashOnPage,
  test,
  type Page,
} from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);
const CASTLE_TECHS = ['602', '215', '67', '74', '68', '76', '75', '77'];
const FULL_WIDTHS = [360, 390, 430, 448, 460, 480, 540, 720, 721, 768, 960, 961, 1280];
const MIXED_WIDTHS = [360, 390, 430, 480, 540, 720, 721, 768, 960, 961, 1280];
const EQUAL_WIDTHS = [390, 448, 720, 768, 960, 1280];
const DEFAULT_1V1 = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';
const REMOTE_RANDOM = '/duel?a=5.Turks.4.c&b=569.Franks.4.c&m=n&na=20&nb=10';
const DISMOUNT_1V1 = '/duel?a=1227.Bulgarians.4.f&b=330.Byzantines.4.f&m=1';
const ELEPHANT_120 = '/duel?a=558.Persians.4.f&b=359.Japanese.4.f&m=n&na=120&nb=120';
const EQUAL_LINKS = [
  ['等资源', '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=r&bud=1400'],
  ['加权预算', '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=w&bud=1400'],
  ['等采集时间', '/duel?a=492.Britons.4.f.&b=492.Italians.4.f.&m=t&vil=10&min=10'],
] as const;

function mixedCastleLink(qty: string): string {
  const q = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({ civ: 'Japanese', age: '4', techs: CASTLE_TECHS, rows: [{ uid: '359', qty }] }),
    mb: JSON.stringify({
      civ: 'Aztecs',
      age: '4',
      techs: [],
      rows: [],
      buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }],
    }),
  });
  return `/duel?${q}`;
}

function mixedClearLink(): string {
  const q = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({
      civ: 'Magyars',
      age: '4',
      techs: [],
      rows: [
        { uid: '871', qty: '6' },
        { uid: '474', qty: '15' },
      ],
    }),
    mb: JSON.stringify({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '359', qty: '50' }] }),
  });
  return `/duel?${q}`;
}

async function openFreshHash(
  page: Page,
  hash: string,
  opts: { ready: string; viewport: { width: number; height: number }; theme: 'light' | 'dark'; waitFonts: true },
): Promise<void> {
  const reuse = page.url().startsWith('http');
  await openHashOnPage(page, hash, opts);
  if (!reuse) return;
  await page.reload();
  await expect(page.locator(opts.ready).first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

async function prepareReplay(page: Page, hash: string, width: number, theme: 'light' | 'dark' = 'light'): Promise<void> {
  await openFreshHash(page, hash, {
    ready: '[data-t="replay-stage-canvas"]',
    viewport: { width, height: width === 390 ? 844 : 900 },
    theme,
    waitFonts: true,
  });
  await page.addStyleTag({ content: 'body, body * { overflow-anchor: none !important; }' });
  await page.locator('[data-t="battle-replay"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(60);
}

async function seekReplay(page: Page, value: number): Promise<void> {
  await page.locator('.br-range').evaluate((el, next) => {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, String(next));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.waitForTimeout(30);
}

async function replaySnapshot(page: Page) {
  return page.evaluate(() => {
    const topOf = (selector: string) => {
      const el = document.querySelector(selector);
      return el ? el.getBoundingClientRect().top + window.scrollY : Number.NaN;
    };
    const timeRect = document.querySelector('[data-t="replay-time"]')?.getBoundingClientRect();
    const durationRect = document.querySelector('[data-t="replay-duration"]')?.getBoundingClientRect();
    const leftRect = document.querySelector('.br-head-left')?.getBoundingClientRect();
    const metaRect = document.querySelector('.br-meta')?.getBoundingClientRect();
    return {
      canvas: topOf('[data-t="replay-stage-canvas"]'),
      range: topOf('.br-range'),
      play: topOf('.br-btn-pri'),
      scrollY: window.scrollY,
      timeText: document.querySelector('[data-t="replay-time"]')?.textContent?.trim() ?? '',
      phase: document.querySelector('[data-t="replay-phase"]')?.textContent?.trim() ?? '',
      timeWidth: timeRect?.width ?? 0,
      durationX: durationRect?.left ?? 0,
      headRows: leftRect && metaRect && leftRect.top < metaRect.bottom - 2 && metaRect.top < leftRect.bottom - 2 ? 1 : 2,
    };
  });
}

type Snapshot = Awaited<ReturnType<typeof replaySnapshot>>;

function spread(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

async function expectMarkerSeparation(page: Page, label: string): Promise<void> {
  const overlaps = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>('.br-markers button'));
    const rects = buttons.map((button) => ({ text: button.textContent?.trim() ?? '', rect: button.getBoundingClientRect() }));
    const pairs: string[] = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!.rect;
        const b = rects[j]!.rect;
        const separated = a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
        if (!separated) pairs.push(`${rects[i]!.text} / ${rects[j]!.text}`);
      }
    }
    return pairs;
  });
  expect(overlaps, `${label} 节点按钮零重叠`).toEqual([]);
}

async function expectReplayFontFloor(page: Page, label: string): Promise<void> {
  const small = await page.locator('[data-t="battle-replay"]').evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>('*'))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && parseFloat(getComputedStyle(el).fontSize) < 12;
      })
      .map((el) => `${el.tagName}.${el.className}:${getComputedStyle(el).fontSize}`),
  );
  expect(small, `${label} 回放区零小字号`).toEqual([]);
}

function expectStableSnaps(snaps: Snapshot[], label: string): void {
  for (const key of ['canvas', 'range', 'play'] as const) {
    expect(spread(snaps.map((s) => s[key])), `${label} ${key} 纵向极差`).toBeLessThanOrEqual(1);
  }
  expect(spread(snaps.map((s) => s.scrollY)), `${label} 滚动位置`).toBeLessThanOrEqual(0.5);
  expect(spread(snaps.map((s) => s.timeWidth)), `${label} 时间胶囊宽`).toBeLessThanOrEqual(0.01);
  expect(spread(snaps.map((s) => s.durationX)), `${label} 终局横坐标`).toBeLessThanOrEqual(0.01);
  expect(new Set(snaps.map((s) => s.timeText)).size, `${label} 时间确实变化`).toBeGreaterThan(1);
  expect(new Set(snaps.map((s) => s.phase)).size, `${label} 阶段确实变化`).toBeGreaterThan(1);
}

async function measureSeekStability(page: Page, hash: string, width: number, times: readonly number[], label: string): Promise<void> {
  await prepareReplay(page, hash, width);
  const snaps: Snapshot[] = [];
  for (const t of times) {
    await seekReplay(page, t);
    snaps.push(await replaySnapshot(page));
  }
  expectStableSnaps(snaps, label);
  expect(snaps[0]!.headRows, `${label} 头部行数`).toBe(width <= 960 ? 2 : 1);
  await expectMarkerSeparation(page, label);
  await expectReplayFontFloor(page, label);
  await expectNoHorizontalOverflow(page, `${label} 横向溢出`);
}

async function collectJumpGeometry(page: Page) {
  return page.evaluate(() => {
    const pick = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    return {
      head: pick('[data-t="duel-outcome-head"]'),
      canvas: pick('[data-t="replay-stage-canvas"]'),
      a: pick('[data-t="replay-live-hp-a"], [data-t="replay-live-alive-a"]'),
      b: pick('[data-t="replay-live-hp-b"], [data-t="replay-live-alive-b"]'),
      lostA: pick('[data-t="replay-live-lost-a"]'),
      lostB: pick('[data-t="replay-live-lost-b"]'),
      range: pick('.br-range'),
      play: pick('.br-btn-pri'),
      speed: pick('.br-speed'),
      viewport: innerHeight,
    };
  });
}

async function readCompactLossGeometry(page: Page) {
  return page.evaluate(() => {
    const dtHeights = Array.from(document.querySelectorAll('.br-live-cell dt')).map((el) => el.getBoundingClientRect().height);
    const texts = Array.from(document.querySelectorAll('.br-live-cell dd'))
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => el.textContent?.trim() ?? '');
    const collisions: string[] = [];
    document.querySelectorAll('.br-live-cell').forEach((cell, cellIndex) => {
      const visible = Array.from(cell.querySelectorAll<HTMLElement>('dd')).filter((el) => el.getBoundingClientRect().width > 0);
      if (visible.length < 2) return;
      const ink = visible.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect();
      });
      if (ink[0]!.right > ink[1]!.left + 0.5) collisions.push(`cell${cellIndex}`);
    });
    return { dtMax: Math.max(...dtHeights), collisions, texts };
  });
}

async function expectCompactLossReadable(page: Page, label: string): Promise<void> {
  const compact = await readCompactLossGeometry(page);
  expect(compact.dtMax, `${label} dt 单行高`).toBeLessThanOrEqual(20);
  expect(compact.collisions, `${label} 大数与小数零相撞`).toEqual([]);
  await expectNoWrappedNums(page, '[data-t="battle-replay"]', `${label} 回放数字零折行`);
  await expectNoHorizontalOverflow(page, `${label} 横向溢出`);
}

async function expectOneScreenReplay(page: Page, hash: string, theme: 'light' | 'dark', label: string): Promise<void> {
  await openFreshHash(page, hash, {
    ready: '[data-t="battle-replay"]',
    viewport: { width: 390, height: 844 },
    theme,
    waitFonts: true,
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  const jump = page.locator('[data-testid="duel-sticky-result"] .duel-sticky-jump');
  await expect(jump).toBeVisible();
  await jump.click();
  const boxes = await collectJumpGeometry(page);
  for (const key of ['head', 'canvas', 'a', 'b', 'lostA', 'lostB', 'range', 'play', 'speed'] as const) {
    expect(boxes[key], `${label} ${theme} ${key} 存在`).not.toBeNull();
    expect(boxes[key]!.top, `${label} ${theme} ${key} 上沿`).toBeGreaterThanOrEqual(-0.5);
    expect(boxes[key]!.bottom, `${label} ${theme} ${key} 下沿`).toBeLessThanOrEqual(boxes.viewport + 0.5);
  }
}

test.describe('单位 PK 回放防位移', () => {
  test.setTimeout(120_000);

  test('1v1 与远程弹道随机全宽跳帧定位稳定', async ({ page }) => {
    for (const width of FULL_WIDTHS) {
      await measureSeekStability(page, DEFAULT_1V1, width, [0, 0.2, 0.5, 1, 2.5, 6.2, 999], `1v1 ${width}px`);
    }
    for (const width of FULL_WIDTHS) {
      await measureSeekStability(page, REMOTE_RANDOM, width, [0, 0.5, 1, 9.7, 13, 20.8, 27.7, 999], `远程随机 ${width}px`);
    }
  });

  test('等资源三口径与首次下马定位稳定', async ({ page }) => {
    for (const [name, hash] of EQUAL_LINKS) {
      for (const width of EQUAL_WIDTHS) {
        await measureSeekStability(page, hash, width, [0, 0.2, 0.5, 1, 5, 999], `${name} ${width}px`);
      }
    }
    for (const width of [360, 390, 430, 480, 720, 768, 1280]) {
      await measureSeekStability(page, DISMOUNT_1V1, width, [0, 2, 5, 10, 20, 999], `首次下马 ${width}px`);
    }
  });

  test('混编前排清空与攻城双时间定位稳定', async ({ page }) => {
    for (const width of MIXED_WIDTHS) {
      await measureSeekStability(page, mixedClearLink(), width, [0, 8.2, 8.3, 12, 17.55, 999], `前排清空 ${width}px`);
      expect(await page.locator('[data-t="replay-row-cleared"]').count(), `前排清空 ${width}px 提示保留`).toBeGreaterThan(0);
    }
    for (const width of MIXED_WIDTHS) {
      await measureSeekStability(page, mixedCastleLink('25'), width, [0, 2.45, 2.5, 100.8, 100.85, 105.4, 107.65], `攻城双时间 ${width}px`);
    }
  });

  test('连播暂停重播节点跳转拖动与键盘定位稳定', async ({ page }) => {
    for (const width of [430, 768, 1280]) {
      await prepareReplay(page, REMOTE_RANDOM, width);
      const snaps: Snapshot[] = [await replaySnapshot(page)];
      await page.locator('[data-speed="5"]').click();
      snaps.push(await replaySnapshot(page));
      await page.locator('.br-btn-pri').click();
      await expect(page.locator('.br-btn-pri')).toContainText('暂停');
      for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(160);
        snaps.push(await replaySnapshot(page));
      }
      await page.locator('.br-btn-pri').click();
      await expect(page.locator('.br-btn-pri')).toContainText('播放');
      snaps.push(await replaySnapshot(page));
      await page.locator('[data-t="replay-marker-end"]').click();
      snaps.push(await replaySnapshot(page));
      await seekReplay(page, 0.5);
      snaps.push(await replaySnapshot(page));
      await seekReplay(page, 20.8);
      snaps.push(await replaySnapshot(page));
      await seekReplay(page, 0.5);
      snaps.push(await replaySnapshot(page));
      const range = page.getByRole('slider', { name: '回放时间进度' });
      await range.focus();
      await range.press('End');
      snaps.push(await replaySnapshot(page));
      await range.press('Home');
      snaps.push(await replaySnapshot(page));
      await range.press('ArrowRight');
      snaps.push(await replaySnapshot(page));
      await range.press('ArrowLeft');
      snaps.push(await replaySnapshot(page));
      await page.getByRole('button', { name: '重播' }).click();
      await expect(page.locator('.br-btn-pri')).toContainText('暂停');
      snaps.push(await replaySnapshot(page));
      expectStableSnaps(snaps, `连播交互 ${width}px`);
    }
  });

  test('390 一屏预算双主题与紧凑战损可读', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const theme of ['light', 'dark'] as const) {
      await expectOneScreenReplay(page, DEFAULT_1V1, theme, '默认局');
      await expectOneScreenReplay(page, mixedCastleLink('25'), theme, '攻城局');
    }

    await prepareReplay(page, mixedClearLink(), 360);
    await seekReplay(page, 8.3);
    await expectCompactLossReadable(page, '360px 混编前排清空');
    await expectTouchTargets(page, '[data-t="battle-replay"]', '360px 回放触控热区');
    await expectAxeClean(page, { include: '[data-t="battle-replay"]', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '360px 混编回放 Axe' });

    await prepareReplay(page, mixedCastleLink('25'), 360);
    await seekReplay(page, 100.85);
    await expectCompactLossReadable(page, '360px 攻城小数血量');
    const decimalCompact = await readCompactLossGeometry(page);
    expect(decimalCompact.texts.some((text) => /\.\d/.test(text)), '360px 小数血量样例确实存在').toBe(true);

    await prepareReplay(page, ELEPHANT_120, 360);
    await seekReplay(page, 10);
    await expectCompactLossReadable(page, '360px 满编五位数血量');
    const bigCompact = await readCompactLossGeometry(page);
    expect(bigCompact.texts.some((text) => /\d{5}/.test(text)), '360px 五位数血量样例确实存在').toBe(true);
  });

  test('手机明细与射程开关展开后播放区稳定', async ({ page }) => {
    await prepareReplay(page, mixedCastleLink('25'), 390);
    const toggle = page.locator('[data-t="replay-range-toggle"]');
    await expect(toggle).toBeHidden();
    const details = page.locator('[data-t="replay-details-toggle"]');
    await details.click();
    await expect(details).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeVisible();
    const opened = await replaySnapshot(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    const rangesOff = await replaySnapshot(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const rangesOn = await replaySnapshot(page);
    for (const [name, snap] of [
      ['隐藏射程圈', rangesOff],
      ['恢复射程圈', rangesOn],
    ] as const) {
      expect(Math.abs(snap.canvas - opened.canvas), `${name}画布`).toBeLessThanOrEqual(1);
      expect(Math.abs(snap.range - opened.range), `${name}进度条`).toBeLessThanOrEqual(1);
      expect(Math.abs(snap.play - opened.play), `${name}播放键`).toBeLessThanOrEqual(1);
      expect(Math.abs(snap.scrollY - opened.scrollY), `${name}滚动`).toBeLessThanOrEqual(0.5);
    }
    const expandedSnaps: Snapshot[] = [];
    for (const t of [0, 2.5, 100.85, 107.65]) {
      await seekReplay(page, t);
      expandedSnaps.push(await replaySnapshot(page));
    }
    expect(spread(expandedSnaps.map((s) => s.canvas)), '展开明细态继续跳帧画布').toBeLessThanOrEqual(1);
    expect(spread(expandedSnaps.map((s) => s.scrollY)), '展开明细态继续跳帧滚动').toBeLessThanOrEqual(0.5);
    expect(spread(expandedSnaps.map((s) => s.timeWidth)), '展开明细态继续跳帧时间胶囊宽').toBeLessThanOrEqual(0.01);
    expect(spread(expandedSnaps.map((s) => s.durationX)), '展开明细态继续跳帧终局时间横位').toBeLessThanOrEqual(1);
    await details.click();
    await expect(details).toHaveAttribute('aria-expanded', 'false');
  });
});
