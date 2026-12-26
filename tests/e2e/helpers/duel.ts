import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../../src/domain/mixedFight';
import { expect, type Locator, type Page } from './journey';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../../data/sources/data_sources.json', import.meta.url), 'utf8'));
export const CURRENT_MIXED_DATA = mixedDataVersion(DATA_SOURCES);
export const AXE_WCAG21 = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export function buildMixedDuelHash(
  a: MixedDuelInput['a'],
  b: MixedDuelInput['b'],
  extra?: {
    elevation?: 'a' | 'b';
    terrainFormation?: 'staggered' | 'chokepoint';
    friendlyFire?: false;
    seed?: number;
  },
): string {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_MIXED_DATA, a, b, ...extra }).toString()}`;
}

export async function openDetails(page: Page, selector: string): Promise<Locator> {
  const el = page.locator(selector);
  await expect(el).toBeVisible();
  if (!(await el.evaluate((n) => (n as HTMLDetailsElement).open))) {
    await el.locator('> summary').click();
  }
  return el;
}

/** 仅在目标侧编辑面板处于收起态时展开，不破坏已自动展开/强制展开断言。 */
export async function ensureDuelSideExpanded(page: Page, side: 'a' | 'b', kind: 'duel' | 'mix' = 'duel'): Promise<Locator> {
  const btn = page.locator(`#${kind}-compare-edit-${side}`);
  await expect(btn).toBeVisible();
  if ((await btn.getAttribute('aria-expanded')) === 'false') {
    await btn.click();
  }
  const slot = page.locator(`#${kind}-form-${side}`);
  await expect(slot).toBeVisible();
  return slot;
}

export async function clickReplayMarker(replay: Locator, kind: string): Promise<void> {
  const inline = replay.locator(`[data-t="replay-marker-${kind}"]`);
  if (await inline.count()) {
    await inline.first().click();
    return;
  }
  await replay.locator('[data-t="replay-marker-more"]').click();
  await replay.locator(`[data-t="replay-marker-dialog-${kind}"]`).first().click();
}

export async function canvasPixelSignature(page: Page, selector = '[data-t="replay-stage-canvas"]'): Promise<string> {
  return page.locator(selector).evaluate((el) => {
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
    return nonEmpty > 0 ? `${c.width}x${c.height}:${nonEmpty}:${sum}` : '';
  });
}

export async function installFailFirstWorker(page: Page): Promise<void> {
  await page.addInitScript(() => {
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
}

export async function measureStepperTrio(page: Page, inputId: string) {
  const input = page.locator(`#${inputId}`);
  await expect(input).toBeVisible();
  await input.scrollIntoViewIfNeeded();
  const stepper = input.locator('xpath=..');
  const minus = stepper.getByRole('button', { name: /^减少/ });
  const plus = stepper.getByRole('button', { name: /^增加/ });
  const metrics = await stepper.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  const sb = (await stepper.boundingBox())!;
  return {
    minus: (await minus.boundingBox())!,
    input: (await input.boundingBox())!,
    plus: (await plus.boundingBox())!,
    stepper: { x: sb.x, width: sb.width, ...metrics },
  };
}

export async function replayViewState(page: Page) {
  return page.evaluate(() => {
    const section = document.querySelector<HTMLElement>('[data-t="battle-replay"]');
    if (!section) throw new Error('missing battle replay');
    const head = section.querySelector<HTMLElement>('.br-head');
    const canvas = section.querySelector<HTMLElement>('[data-t="replay-stage-canvas"]');
    const range = section.querySelector<HTMLInputElement>('[data-t="replay-range"]');
    const play = section.querySelector<HTMLButtonElement>('.br-btn-pri');
    const active = document.activeElement as HTMLElement | null;
    const sticky = document.querySelector<HTMLElement>('aside.duel-sticky');
    const rect = (el: Element | null | undefined) => el?.getBoundingClientRect();
    return {
      scrollY: window.scrollY,
      viewportHeight: window.innerHeight,
      sectionTop: rect(section)?.top ?? 0,
      headTop: rect(head)?.top ?? 0,
      canvasBottom: rect(canvas)?.bottom ?? 0,
      playBottom: rect(play)?.bottom ?? 0,
      playText: play?.textContent?.trim() ?? '',
      timeText: section.querySelector('[data-t="replay-time"]')?.textContent?.trim() ?? '',
      rangeAria: range?.getAttribute('aria-valuetext') ?? '',
      activeTestId: active?.getAttribute('data-t') ?? '',
      activeTag: active?.tagName ?? '',
      activeOutlineStyle: active ? getComputedStyle(active).outlineStyle : '',
      detailsOpen: Boolean(document.querySelector<HTMLDetailsElement>('[data-t="duel-hit-list-details"]')?.open),
      stickyCount: document.querySelectorAll('aside.duel-sticky').length,
      stickyTop: rect(sticky)?.top ?? null,
    };
  });
}

export async function expectReplayAligned(page: Page, safeTop: number) {
  await expect.poll(async () => Math.abs((await replayViewState(page)).sectionTop - safeTop), { timeout: 3_000 }).toBeLessThan(1);
}
