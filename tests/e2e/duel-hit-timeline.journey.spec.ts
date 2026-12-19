import { expectReplayAligned } from './helpers/duel';
import { expect, expectNoHorizontalOverflow, openRoute, test, withIsolatedPage, type Page } from './helpers/journey';

const PAL_HALB_1V1 = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';
const ELEPHANT_MIRROR = '/duel?a=558.Persians.4.f&b=558.Persians.4.f&m=1';

// 每个主题和宽度用同一暂停帧逐像素点参照圈，再测每个实点的中心与四边。
const hitFrames = [
  ['ab-a-0', 0.5, '155', '45'],
  ['ab-a-1', 2.4, '155', '30'],
  ['ab-a-2', 4.3, '118', '15'],
  ['ab-a-3', 6.2, '81', '0'],
  ['ba-b-0', 0.5, '155', '45'],
  ['ba-b-1', 2.8, '118', '30'],
  ['ba-b-2', 5, '81', '15'],
] as const;

async function timelineFrame(page: Page) {
  return page.evaluate(() => {
    const text = (id: string) => document.querySelector(`[data-t="${id}"]`)?.textContent?.trim() ?? '';
    return {
      time: text('replay-time'),
      progress: Number(document.querySelector<HTMLInputElement>('.br-range')!.value),
      hp: [text('replay-live-hp-a'), text('replay-live-hp-b')],
      play: document.querySelector('.br-btn-pri')?.textContent?.trim(),
      selected: text('duel-hit-selected'),
      outcome: text('duel-outcome-head'),
      scroll: scrollY,
      focus: document.activeElement?.getAttribute('data-t'),
    };
  });
}

async function centerTracks(page: Page) {
  return page.locator('.duel-hit-timeline').evaluate((timeline) => {
    timeline.scrollIntoView({ block: 'center', behavior: 'instant' });
    return [...timeline.querySelectorAll<HTMLElement>('.duel-hit-row')].map((row) => {
      const body = row.querySelector('.duel-hit-row-body')!.getBoundingClientRect();
      const centers = (selector: string) =>
        [...row.querySelectorAll(selector)].map((el) => {
          const rect = el.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, width: rect.width, height: rect.height };
        });
      return {
        top: body.top,
        left: body.left,
        width: body.width,
        points: centers('.duel-hit-point'),
        dots: centers('.duel-hit-dot'),
        circles: centers('.duel-hit-hollow'),
      };
    });
  });
}

type HitEvent = { type: string; target: string; x: number; y: number };
type ProbeWindow = Window & { hitEvents: HitEvent[] };

for (const width of [1280, 390, 360]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`dual tracks: mouse and touch targets at ${width} ${theme}`, async ({ browser }, info) => {
      test.setTimeout(90_000);
      await withIsolatedPage(
        browser,
        async (page) => {
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await openRoute(page, PAL_HALB_1V1, '.duel-hit-point', { theme, waitFonts: true });
          await expectNoHorizontalOverflow(page);
          const colors = await page.evaluate(() => {
            const root = document.querySelector<HTMLElement>('.duel-hit-timeline')!;
            return ['a', 'b'].map((side) => {
              const token = getComputedStyle(root)
                .getPropertyValue(side === 'a' ? '--color-accent' : '--color-link')
                .trim();
              const rgb = token
                .slice(1)
                .match(/../g)!
                .map((hex) => parseInt(hex, 16))
                .join(', ');
              const solid = getComputedStyle(root.querySelector(`.duel-hit-point.is-${side} .duel-hit-dot`)!).backgroundColor;
              const hollow = getComputedStyle(root.querySelector(`.duel-hit-hollow.is-${side}`)!).borderTopColor;
              return { solid, hollow, expected: `rgb(${rgb})` };
            });
          });
          for (const { solid, hollow, expected } of colors) expect([solid, hollow]).toEqual([expected, expected]);
          await page.evaluate(() => {
            const events: HitEvent[] = ((window as unknown as ProbeWindow).hitEvents = []);
            for (const type of ['pointerdown', 'click']) {
              document.addEventListener(
                type,
                (event) => {
                  const el = event.target as HTMLElement;
                  const { clientX: x, clientY: y } = event as MouseEvent;
                  events.push({ type, x, y, target: el.closest<HTMLElement>('button')?.dataset.t ?? el.className });
                },
                true,
              );
            }
          });
          await page.locator('.duel-hit-point').first().focus();
          const rows = await centerTracks(page);
          const before = await timelineFrame(page);
          expect(before).toMatchObject({ time: '0 秒', hp: ['192', '60'], play: '播放', selected: '', focus: 'duel-hit-point-ab-a-0' });
          expect(before.outcome).toContain('A · 游侠 获胜');
          expect(before.outcome).toContain('剩余生命 81 / 192');
          expect(rows.map((row) => row.points.length)).toEqual([4, 3]);
          for (const [i, row] of rows.entries()) {
            expect(row.points.map((p) => p.x)).toEqual(rows[1 - i]!.circles.map((p) => p.x));
            for (const [j, p] of row.points.entries()) {
              const t = hitFrames[(i ? 4 : 0) + j]![1];
              expect(p.x - row.left).toBeCloseTo(24 + ((row.width - 48) * t) / 6.2, 1);
              expect([p.width, p.height, p.y - row.top]).toEqual([44, 44, 28]);
              expect(row.dots[j]).toMatchObject({ x: p.x, y: p.y });
            }
            for (const c of row.circles) expect([c.width, c.height, c.y - row.top]).toEqual([12, 12, 72]);
          }
          const circles = rows.flatMap((row) => row.circles);
          const inputs = [page.mouse.click.bind(page.mouse), page.touchscreen.tap.bind(page.touchscreen)];
          const d = 6 / Math.SQRT2;
          const offsets = [...Array.from({ length: 13 }, (_, i) => [i - 6, 0] as const), [0, -6], [0, 6], [-d, -d], [-d, d], [d, -d], [d, d]] as const;
          for (const tap of inputs) {
            for (const c of circles) {
              for (const [dx, dy] of offsets) await tap(c.x + dx, c.y + dy);
              expect(await timelineFrame(page)).toEqual(before);
            }
          }
          for (const tap of inputs) {
            for (const [i, [id, t, a, b]] of hitFrames.entries()) {
              for (const [dx, dy] of [
                [0, 0],
                [-21, 0],
                [21, 0],
                [0, -21],
                [0, 21],
              ] as const) {
                const p = (await centerTracks(page)).flatMap((row) => row.points)[i]!;
                await tap(p.x + dx, p.y + dy);
                await expectReplayAligned(page, width === 1280 ? 72 : 68);
                const frame = await timelineFrame(page);
                expect(frame, id).toMatchObject({ time: `${t} 秒`, hp: [a, b], play: '播放', selected: `已选 ${t} 秒`, outcome: before.outcome });
                expect(frame.progress).toBeCloseTo(t, 5);
              }
            }
          }
          const events = await page.evaluate(() => (window as unknown as ProbeWindow).hitEvents);
          await info.attach('targets', { body: JSON.stringify(events), contentType: 'application/json' });
          const targets = inputs.flatMap(() => circles.flatMap(() => offsets.map(() => 'duel-hit-track')));
          targets.push(...inputs.flatMap(() => hitFrames.flatMap(([id]) => Array<string>(5).fill(`duel-hit-point-${id}`))));
          expect(events.map((e) => [e.type, e.target])).toEqual(
            targets.flatMap((id) => [
              ['pointerdown', id],
              ['click', id],
            ]),
          );

          for (const tap of inputs) {
            await page.getByRole('button', { name: '重播', exact: true }).click();
            const playing = (await centerTracks(page)).flatMap((row) => row.circles);
            for (const { x, y } of playing) {
              const start = await timelineFrame(page);
              await tap(x, y);
              await expect.poll(async () => (await timelineFrame(page)).progress).toBeGreaterThan(start.progress);
              expect(await timelineFrame(page)).toMatchObject({ play: '暂停', selected: start.selected, scroll: start.scroll, focus: start.focus });
            }
          }
        },
        { width, height: 850 },
        { isMobile: width < 600, hasTouch: true },
      );
    });
  }
}

test('seven hits regroup on resize, keep their identity and reset on match change', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openRoute(page, PAL_HALB_1V1, '.duel-hit-point', { viewport: { width: 390, height: 850 } });
  const point = page.locator('[data-t="duel-hit-point-ab-a-1"]');
  const list = page.locator('.duel-hit-list-details');
  await point.click();
  await expectReplayAligned(page, 68);
  await point.focus();
  await page.setViewportSize({ width: 240, height: 850 });
  await expect(page.locator('.duel-hit-range').first()).toBeFocused();
  await expect(list).toHaveJSProperty('open', false);
  await page.setViewportSize({ width: 390, height: 850 });
  await expect(point).toBeFocused();
  await expect(list).toHaveCount(0);

  await page.setViewportSize({ width: 240, height: 850 });
  await page.locator('.duel-hit-range').first().press('Enter');
  await expect(page.locator('[data-t="duel-hit-list-a-0"]')).toBeFocused();
  await expect(page.locator('.duel-hit-list-item')).toHaveCount(7);
  expect(await timelineFrame(page)).toMatchObject({ time: '2.4 秒', selected: '已选 2.4 秒' });
  await page.locator('[data-t="duel-hit-list-b-1"]').focus();
  await page.setViewportSize({ width: 390, height: 850 });
  await expect(page.locator('[data-t="duel-hit-point-ba-b-1"]')).toBeFocused();
  await expect(list).toHaveCount(0);
  await page.setViewportSize({ width: 240, height: 850 });
  await page.locator('.duel-hit-range').last().click();
  await expect(list).toHaveJSProperty('open', true);
  await page.evaluate((route) => {
    location.hash = route;
  }, ELEPHANT_MIRROR);
  await expect(page.locator('.duel-hit-list-item')).toHaveCount(62);
  await expect(list).toHaveJSProperty('open', false);
  expect(await timelineFrame(page)).toMatchObject({ time: '0 秒', selected: '' });
});

const bengali = '875.Bengalis.4.833-435-39-199-211-200-212-201-219-93';
for (const [route, width, count, samples] of [
  [ELEPHANT_MIRROR, 390, 31, [0.8, 30.8, 60.8]],
  [`/duel?a=${bengali}&b=${bengali}&m=1`, 360, 60, [2.1, 73.9, 145.4]],
] as const) {
  test(`dense mirror: ${count} samples per side, range navigation and precise review`, async ({ browser }) => {
    await withIsolatedPage(
      browser,
      async (page) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openRoute(page, route, '.duel-hit-range');
        const groups = page.locator('.duel-hit-range');
        const items = page.locator('.duel-hit-list-item');
        await expect(groups).toHaveCount(2);
        await expect(page.locator('.duel-hit-point')).toHaveCount(0);
        await expect(groups.first()).toContainText(`${samples[0]}–${samples[2]} 秒`);
        await expect(groups.last()).toContainText(`${count} 个采样`);
        if (count === 60)
          await expect(page.locator('[data-t="duel-hit-truncated-note"]')).toHaveText('原始下降画面 146 次，时间轴按时间均匀抽取 120 个采样点。');
        await page.locator('.br-btn-pri').click();
        await groups.last().tap();
        await expect(items.nth(1)).toBeFocused();
        const start = await timelineFrame(page);
        await groups.first().press('Enter');
        await expect(items.first()).toBeFocused();
        await expect.poll(async () => (await timelineFrame(page)).progress).toBeGreaterThan(start.progress);
        expect(await timelineFrame(page)).toMatchObject({ play: '暂停', selected: '' });
        const entries = await items.evaluateAll((els) => els.map((el) => [el.getAttribute('data-t'), parseFloat(el.textContent!)] as const));
        expect(entries).toHaveLength(count * 2);
        for (const [i, [id, t]] of entries.entries()) {
          expect(id).toBe(`duel-hit-list-${i % 2 ? 'b' : 'a'}-${Math.floor(i / 2)}`);
          if (i % 2) expect(t).toBe(entries[i - 1]![1]);
          else if (i) expect(t).toBeGreaterThan(entries[i - 1]![1]);
        }
        for (const t of samples) {
          const idx = entries.findIndex(([, time]) => time === t);
          expect(idx).toBeGreaterThanOrEqual(0);
          for (const keyboard of [false, true]) {
            if (keyboard) await items.nth(idx + 1).press('Space');
            else await items.nth(idx).tap();
            await expectReplayAligned(page, 68);
            expect(await timelineFrame(page)).toMatchObject({
              time: `${t} 秒`,
              play: '播放',
              selected: `已选 ${t} 秒`,
              focus: keyboard ? 'replay-range' : 'battle-replay',
            });
            await expect(page.locator('.duel-hit-list-details')).toHaveJSProperty('open', true);
          }
        }
        await groups.last().tap();
        await expect(items.nth(1)).toBeFocused();
        await page.setViewportSize({ width: 1280, height: 850 });
        await expect(items.nth(1)).toBeFocused();
        expect(await timelineFrame(page)).toMatchObject({ selected: `已选 ${samples[2]} 秒` });
      },
      { width, height: 850 },
      { hasTouch: true, isMobile: true },
    );
  });
}
