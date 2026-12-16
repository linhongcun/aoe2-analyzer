import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const LAYOUT_TARGETS = [
  ['base', '[data-testid="sbx-base-stage"]'],
  ['stepBar', '.sbx-base-step-bar'],
  ['villagers', '[data-testid="sbx-base-villagers"]'],
  ['buildings', '[data-testid="sbx-base-buildings"]'],
  ['army', '[data-testid="sbx-base-army"]'],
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
      army: clean(document.querySelector('[data-testid="sbx-base-army"]')?.textContent),
      instant: clean(document.querySelector('[data-testid="sbx-base-instant-events"]')?.textContent),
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

async function readSameTickControlGeometry(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.sbx-base-step-bar');
    const copy = document.querySelector('.sbx-base-step-copy');
    const tag = document.querySelector('.sbx-base-step-tag');
    const br = bar?.getBoundingClientRect();
    const tr = tag?.getBoundingClientRect();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.sbx-base-sametick .sbx-sib-btn')].map((btn) => {
      const r = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        text: (btn.textContent ?? '').trim(),
        width: r.width,
        height: r.height,
        inside: Boolean(br && r.left >= br.left - 0.5 && r.right <= br.right + 0.5 && r.top >= br.top - 0.5 && r.bottom <= br.bottom + 0.5),
        centerHit: hit === btn || hit?.closest('button') === btn,
      };
    });
    return {
      scrollY: window.scrollY,
      copyScrollTop: copy?.scrollTop ?? null,
      tagInside: Boolean(tr && br && tr.top >= br.top - 0.5 && tr.bottom <= br.bottom + 0.5),
      buttons,
    };
  });
}

function expectSameTickGeometryVisible(m: Awaited<ReturnType<typeof readSameTickControlGeometry>>, label: string) {
  expect(m.buttons.length, `${label} 应有同刻按钮`).toBeGreaterThan(0);
  expect(m.tagInside, `${label} 步骤标题完整露出`).toBe(true);
  for (const btn of m.buttons) {
    expect(btn.width, `${label} 按钮 ${btn.text} 宽`).toBeGreaterThanOrEqual(44);
    expect(btn.height, `${label} 按钮 ${btn.text} 高`).toBeGreaterThanOrEqual(44);
    expect(btn.inside, `${label} 按钮 ${btn.text} 不被步骤条裁切`).toBe(true);
    expect(btn.centerHit, `${label} 按钮 ${btn.text} 中心可点`).toBe(true);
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
    // 等待有意对齐播放器触发的平滑滚动完全停下；采样只覆盖播放本身。
    await page.waitForTimeout(600);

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

    await expect(
      page.locator('[data-testid^="sbx-growth-"], .is-growth-pill, [data-testid="sbx-base-stage"] .is-grow-hit'),
      'Axe 前等待 1150ms  transient 生长反馈完全沉降',
    ).toHaveCount(0, { timeout: 3000 });
    await expectAxeClean(page, { include: '[data-testid="sbx-base-stage"]', tags: AXE_TAGS, label: '基地稳定布局 Axe' });
    await expectNoHorizontalOverflow(page, '1280 无横向溢出');
  });

  test('窄屏 390 以 12× 快速跨过同刻步骤、建筑与军队增减', async ({ page, openHash }) => {
    test.setTimeout(35_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 } });
    await seekClock(page, '18:50');
    await page.getByTestId('sbx-rate-12').click();
    await page.getByTestId('sbx-time-player').scrollIntoViewIfNeeded();
    // 等待有意对齐播放器触发的平滑滚动完全停下；采样只覆盖播放本身。
    await page.waitForTimeout(600);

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
    await page.getByTestId('sbx-rate-4').click();
    await page.getByTestId('sbx-time-player').scrollIntoViewIfNeeded();
    // 等待有意对齐播放器触发的平滑滚动完全停下；采样只覆盖播放本身。
    await page.waitForTimeout(600);

    await installLayoutSampler(page);
    await page.getByTestId('sbx-btn-play').click();
    await page.waitForTimeout(7_000);
    await pauseIfPlaying(page);
    const summarySamples = await stopLayoutSampler(page);
    expectStablePlaybackLayout(summarySamples, '资源摘要明细 4×');
    expect(new Set(summarySamples.map((s) => s.state.detail)).size, '资源摘要明细内容确实更新').toBeGreaterThan(1);

    const expand = page.locator('.sbx-expand-evs-btn');
    await expand.scrollIntoViewIfNeeded();
    await expand.click();
    await page.getByTestId('sbx-time-player').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await installLayoutSampler(page);
    await page.getByTestId('sbx-btn-play').click();
    await page.waitForTimeout(7_000);
    await pauseIfPlaying(page);
    const samples = await stopLayoutSampler(page);
    expectStablePlaybackLayout(samples, '资源全部流水 4×');
    expect(new Set(samples.map((s) => s.state.detail)).size, '资源全部流水内容确实更新').toBeGreaterThan(1);
    await expectAxeClean(page, { include: '[data-testid="sbx-resource-ledger"]', tags: AXE_TAGS, label: '资源账本 Axe' });
  });

  test('同刻按钮在 360、390 与 760 宽完整可点且切步不残留滚动位置', async ({ page, openHash }) => {
    test.setTimeout(35_000);
    for (const viewport of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 760, height: 900 },
    ]) {
      await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport });
      await page.locator('.sbx-base-step-bar').scrollIntoViewIfNeeded();
      for (const clock of ['10:01.2', '16:28.4', '19:33.4']) {
        await seekClock(page, clock);
        await page.locator('.sbx-base-step-bar').scrollIntoViewIfNeeded();
        await page.waitForTimeout(100);
        const before = await readSameTickControlGeometry(page);
        expectSameTickGeometryVisible(before, `${viewport.width} ${clock} 初始`);

        await page.locator('.sbx-base-sametick .sbx-sib-btn').first().click();
        await page.waitForTimeout(140);
        const after = await readSameTickControlGeometry(page);
        expectSameTickGeometryVisible(after, `${viewport.width} ${clock} 切步后`);
        expect(after.copyScrollTop, `${viewport.width} ${clock} 切步后步骤说明滚动位置`).toBe(0);
        expect(after.scrollY, `${viewport.width} ${clock} 点击不得补偿滚动页面`).toBe(before.scrollY);
      }
    }
  });

  test('关键结算最新优先、资源摘要紧凑、圆点基线与内部滚动语义稳定', async ({ page, openHash }) => {
    test.setTimeout(40_000);
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport });
      await seekClock(page, '0:10');
      await expect(page.locator('[data-testid="sbx-base-instant-events"] .sbx-event-chip'), `${viewport.width} 无事件时不捏造结算胶囊`).toHaveCount(0);
      await expect(page.getByTestId('sbx-base-instant-events'), `${viewport.width} 无事件静默占位`).toHaveText('近 5 秒');

      await seekClock(page, '19:08.6');
      await page.waitForTimeout(140);
      const instant = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="sbx-base-instant-events"]');
        const bar = document.querySelector('.sbx-base-step-bar');
        const er = el?.getBoundingClientRect();
        const br = bar?.getBoundingClientRect();
        return {
          text: (el?.textContent ?? '').replace(/\s+/g, ' ').trim(),
          chips: [...document.querySelectorAll('[data-testid="sbx-base-instant-events"] .sbx-event-chip')].map((chip) =>
            (chip.textContent ?? '').replace(/\s+/g, ' ').trim(),
          ),
          inside: Boolean(er && br && er.top >= br.top - 0.5 && er.bottom <= br.bottom + 0.5),
          independentScrollBox: Boolean(document.querySelector('.sbx-instant-box, .sbx-instant-scroll')),
        };
      });
      expect(instant.text, `${viewport.width} 近 5 秒结算并入步条`).toContain('近 5 秒');
      expect(instant.inside, `${viewport.width} 结算行不超出定高步条`).toBe(true);
      expect(instant.independentScrollBox, `${viewport.width} 不再有独立结算滚盒`).toBe(false);
      expect(instant.chips[0] ?? '', `${viewport.width} 最新结算聚合在最前`).toContain('农田 ×2');
      if (viewport.width < 720) {
        expect(instant.chips.length, `${viewport.width} 窄屏最多 3 条结算加 1 枚剩余计数`).toBeLessThanOrEqual(4);
        expect(instant.chips.filter((chip) => !chip.startsWith('+')).length, `${viewport.width} 窄屏结算本体限量`).toBeLessThanOrEqual(3);
        expect(instant.chips.join(' '), `${viewport.width} 窄屏保留溢出计数`).toContain('+');
      } else {
        expect(instant.chips, `${viewport.width} 19:08.6 五项关键结算合并`).toHaveLength(5);
        expect(instant.chips.at(-1) ?? '', `${viewport.width} 同窗最早事件排在最后`).toContain('村民');
        expect(instant.chips.join(' '), `${viewport.width} 重复农田合并计数`).toContain('农田 ×2');
        for (const key of ['村民', '修道院', '自动补房', '骑士']) expect(instant.chips.join(' '), `${viewport.width} 当刻关键结算 ${key}`).toContain(key);
      }
      expect(await page.locator('.sbx-instant-box, .sbx-instant-scroll').count(), `${viewport.width} 旧 112px 结算框移除`).toBe(0);

      await page.getByTestId('sbx-res-tile-stone').click();
      await page.waitForTimeout(140);
      const stone = await page.evaluate(() => {
        const el = document.querySelector('.sbx-res-detail');
        const r = el!.getBoundingClientRect();
        let maxB = r.top;
        for (const child of el!.children) maxB = Math.max(maxB, child.getBoundingClientRect().bottom);
        return {
          height: el!.clientHeight,
          scrollHeight: el!.scrollHeight,
          blank: el!.clientHeight - (maxB - r.top + 12),
          tabIndex: el!.getAttribute('tabindex'),
          role: el!.getAttribute('role'),
        };
      });
      expect(stone.role, `${viewport.width} 资源明细语义`).toBe('group');
      expect(stone.scrollHeight, `${viewport.width} 零流水摘要不需要内部滚动`).toBeLessThanOrEqual(stone.height + 1);
      expect(stone.tabIndex, `${viewport.width} 零流水摘要不多余停靠`).toBeNull();
      expect(stone.blank, `${viewport.width} 零流水摘要留白`).toBeLessThanOrEqual(viewport.width < 720 ? 60 : 50);

      await page.getByTestId('sbx-res-tile-food').click();
      await page.waitForTimeout(140);
      const food = await page.evaluate(() => {
        const el = document.querySelector('.sbx-res-detail');
        return { height: el!.clientHeight, scrollHeight: el!.scrollHeight, tabIndex: el!.getAttribute('tabindex') };
      });
      expect(food.scrollHeight, `${viewport.width} 多流水摘要内容完整保留`).toBeGreaterThan(food.height + 1);
      expect(food.tabIndex, `${viewport.width} 多流水摘要溢出可键盘访问`).toBe('0');
      const expand = page.locator('.sbx-expand-evs-btn');
      await expand.scrollIntoViewIfNeeded();
      await expand.click();
      await page.waitForTimeout(140);
      const openedHeight = await page.locator('.sbx-res-detail').evaluate((el) => el.clientHeight);
      expect(openedHeight, `${viewport.width} 用户展开全部流水才切换高槽位`).toBeGreaterThan(food.height + 100);
    }

    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    const dotRows: Record<string, Record<string, number>> = {};
    for (const clock of ['19:08.4', '19:33.4']) {
      await seekClock(page, clock);
      await page.waitForTimeout(100);
      dotRows[clock] = await page.evaluate(() => {
        const rows: Record<string, number> = {};
        for (const bucket of document.querySelectorAll('.sbx-vil-bucket')) {
          const key = bucket.getAttribute('data-vil-bucket');
          const firstDot = bucket.querySelector('.sbx-vil-dot-row:not(.is-layout-measure) .sbx-vil-dot');
          if (key && firstDot) rows[key] = firstDot.getBoundingClientRect().top - bucket.getBoundingClientRect().top;
        }
        return rows;
      });
      const sameMoment = Object.values(dotRows[clock]);
      expect(range(sameMoment), `${clock} 各村民桶首行圆点基线`).toBeLessThanOrEqual(0.75);
    }
    for (const key of Object.keys(dotRows['19:08.4'])) {
      expect(Math.abs((dotRows['19:33.4'][key] ?? 0) - dotRows['19:08.4']![key]!), `${key} 圆点首行在换行变化时不漂移`).toBeLessThanOrEqual(0.75);
    }

    await seekClock(page, '19:33.4');
    await page.waitForTimeout(160);
    const internalScrollers = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="sbx-base-stage"] *')].flatMap((el) => {
        const style = getComputedStyle(el);
        const scrollable =
          (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflowX === 'auto' || style.overflowX === 'scroll') &&
          (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
        return scrollable ? [el.className || el.tagName] : [];
      }),
    );
    expect(internalScrollers, '基地内部可滚盒数必须为 0').toEqual([]);
  });
});
