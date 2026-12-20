import { expect, nextFrames, type Page } from './journey';

export type HitEvent = { type: string; target: string; x: number; y: number; pointerType?: string; detail?: number; trusted: boolean };
type ProbeWindow = Window & { hitEvents: HitEvent[] };
export type HitRect = { left: number; right: number; top: number; bottom: number; width: number; height: number; centerX: number; centerY: number };
export type HitPoint = { x: number; y: number };
export type OutsideHitSpec = { name: string; id: string; point: (rect: HitRect) => HitPoint };

export async function installHitEventProbe(
  page: Page,
  types = ['pointerdown', 'touchstart', 'pointerup', 'touchend', 'pointercancel', 'touchcancel', 'mousedown', 'mouseup', 'click'],
) {
  await page.evaluate((eventTypes) => {
    const events: HitEvent[] = ((window as unknown as ProbeWindow).hitEvents = []);
    for (const type of eventTypes) {
      document.addEventListener(
        type,
        (event) => {
          const el = event.target as HTMLElement;
          const point = event instanceof TouchEvent ? event.changedTouches[0] : (event as MouseEvent);
          events.push({
            type,
            x: point?.clientX ?? 0,
            y: point?.clientY ?? 0,
            target: el.closest<HTMLElement>('button')?.dataset.t ?? el.className,
            pointerType: 'pointerType' in event ? (event as PointerEvent).pointerType : undefined,
            detail: 'detail' in event ? (event as MouseEvent).detail : undefined,
            trusted: event.isTrusted,
          });
        },
        true,
      );
    }
  }, types);
}

export async function readHitEvents(page: Page) {
  return page.evaluate(() => [...(window as unknown as ProbeWindow).hitEvents]);
}

export async function clearHitEvents(page: Page) {
  await page.evaluate(() => {
    (window as unknown as ProbeWindow).hitEvents.length = 0;
  });
}

export async function hitControlRect(page: Page, id: string): Promise<HitRect> {
  return page.locator(`[data-t="${id}"]`).evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
    };
  });
}

export async function centerTimeline(page: Page) {
  await page.locator('.duel-hit-timeline').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await nextFrames(page, 2);
}

export function expectFuzzyTouch(events: readonly HitEvent[], start: HitPoint, rect: HitRect, target: string) {
  const down = events.find((event) => event.type === 'pointerdown');
  const mouse = events.find((event) => event.type === 'mousedown');
  const click = events.find((event) => event.type === 'click');
  if (!down || !mouse || !click) throw new Error(`missing touch compatibility events for ${target}: ${JSON.stringify(events)}`);
  expect(down).toMatchObject({ target, pointerType: 'touch', trusted: true });
  expect(Math.abs(down.x - start.x)).toBeLessThan(0.5);
  expect(Math.abs(down.y - start.y)).toBeLessThan(0.5);
  expect(mouse.target).toBe(target);
  expect(mouse.x).toBeGreaterThanOrEqual(rect.left - 1);
  expect(mouse.x).toBeLessThanOrEqual(rect.right + 1);
  expect(mouse.y).toBeGreaterThanOrEqual(rect.top - 1);
  expect(mouse.y).toBeLessThanOrEqual(rect.bottom + 1);
  expect(click).toMatchObject({ target, pointerType: 'touch', trusted: true });
}

export function expectCrossTargetFuzzyTouch(events: readonly HitEvent[], start: HitPoint, rect: HitRect, target: string) {
  const down = events.find((event) => event.type === 'pointerdown');
  const mouse = events.find((event) => event.type === 'mousedown');
  const click = events.find((event) => event.type === 'click');
  if (!down || !mouse || !click) throw new Error(`missing touch compatibility events for ${target}: ${JSON.stringify(events)}`);
  expect(down.pointerType).toBe('touch');
  expect(down.target).not.toBe(target);
  expect(Math.abs(down.x - start.x)).toBeLessThan(0.5);
  expect(Math.abs(down.y - start.y)).toBeLessThan(0.5);
  expect(mouse.target).toBe(target);
  expect(mouse.x).toBeGreaterThanOrEqual(rect.left - 1);
  expect(mouse.x).toBeLessThanOrEqual(rect.right + 1);
  expect(mouse.y).toBeGreaterThanOrEqual(rect.top - 1);
  expect(mouse.y).toBeLessThanOrEqual(rect.bottom + 1);
  expect(click).toMatchObject({ target, pointerType: 'touch', trusted: true });
}

const GUARDED_TARGET_PREFIXES = ['duel-hit-point-', 'duel-hit-range-', 'duel-hit-list-'] as const;

export function expectOutsideTouchOutcome(events: readonly HitEvent[], start: HitPoint, rect: HitRect, target: string): 'retargeted' | 'background' {
  const down = events.find((event) => event.type === 'pointerdown');
  const mouse = events.find((event) => event.type === 'mousedown');
  const click = events.find((event) => event.type === 'click');
  if (!down || !mouse || !click) throw new Error(`missing touch compatibility events for ${target}: ${JSON.stringify(events)}`);
  expect(down.pointerType).toBe('touch');
  expect(down.target).not.toBe(target);
  expect(Math.abs(down.x - start.x)).toBeLessThan(0.5);
  expect(Math.abs(down.y - start.y)).toBeLessThan(0.5);
  if (mouse.target === target) {
    expectCrossTargetFuzzyTouch(events, start, rect, target);
    return 'retargeted';
  }
  const guarded = (name: string) => GUARDED_TARGET_PREFIXES.some((prefix) => name.startsWith(prefix));
  expect(guarded(mouse.target), `unexpected guarded mousedown target ${mouse.target}`).toBe(false);
  expect(guarded(click.target), `unexpected guarded click target ${click.target}`).toBe(false);
  expect(click).toMatchObject({ target: mouse.target, pointerType: 'touch', trusted: true });
  return 'background';
}

export function expectInertOutsideFocus(
  outcome: 'retargeted' | 'background',
  events: readonly HitEvent[],
  beforeFocus: string | null | undefined,
  afterFocus: string | null | undefined,
  label: string,
) {
  const mouseTarget = events.find((event) => event.type === 'mousedown')?.target;
  if (outcome === 'retargeted' || mouseTarget === 'duel-hit-track') {
    expect(afterFocus, `${label} focus`).toBe(beforeFocus);
  } else {
    expect(afterFocus === beforeFocus || afterFocus === 'BODY' || afterFocus === null, `${label} focus got ${String(afterFocus)}`).toBe(true);
  }
}

export async function touchDragTo(page: Page, start: HitPoint, end: HitPoint) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y, id: 1 }] });
  for (const part of [0.25, 0.5, 0.75, 1]) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: start.x + (end.x - start.x) * part, y: start.y + (end.y - start.y) * part, id: 1 }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

export async function touchDragVertical(page: Page, x: number, y: number, offsetY: number) {
  await touchDragTo(page, { x, y }, { x, y: y + offsetY });
}

export async function touchDragUp(page: Page, x: number, y: number, distance: number) {
  await touchDragVertical(page, x, y, -distance);
}

export async function waitTouchScrollSettled(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = scrollY;
        let stable = 0;
        let frames = 0;
        const step = () => {
          const current = scrollY;
          stable = current === last ? stable + 1 : 0;
          last = current;
          frames += 1;
          if (stable >= 4 || frames > 120) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

export const hitB28 = 'duel-hit-point-ba-b-1';
export const hitA24 = 'duel-hit-point-ab-a-1';
export const hitA05 = 'duel-hit-point-ab-a-0';
export const outsideHitSpecs: OutsideHitSpec[] = [
  ...[1, 4, 7, 9].map((d) => ({ name: `B2.8下${d}`, id: hitB28, point: (rect: HitRect) => ({ x: rect.centerX, y: rect.bottom + d }) })),
  { name: 'B2.8上5', id: hitB28, point: (rect) => ({ x: rect.centerX, y: rect.top - 5 }) },
  { name: 'B2.8左7', id: hitB28, point: (rect) => ({ x: rect.left - 7, y: rect.centerY }) },
  { name: 'B2.8右7', id: hitB28, point: (rect) => ({ x: rect.right + 7, y: rect.centerY }) },
  { name: 'A2.4上7', id: hitA24, point: (rect) => ({ x: rect.centerX, y: rect.top - 7 }) },
  { name: 'A2.4下7', id: hitA24, point: (rect) => ({ x: rect.centerX, y: rect.bottom + 7 }) },
];
