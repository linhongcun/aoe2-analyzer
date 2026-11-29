import { expect, type Browser, type BrowserContext, type Page, type Response } from '@playwright/test';

export const BASE_TEXTURES = ['earth-day.webp', 'earth-bump.webp', 'earth-specular.webp', 'earth-clouds.webp'] as const;
export const BASE_TEXTURE_BYTES = 633_262;
export const BASE_TEXTURE_BUDGET = 819_200;

export interface MetricBucket {
  count: number;
  bytes: number;
  urls: string[];
}

export interface GlobeNetworkSnapshot {
  globeComponentJs: MetricBucket;
  threeJs: MetricBucket;
  globeCss: MetricBucket;
  baseTextures: MetricBucket;
  hiResTextures: MetricBucket;
  civGeography: MetricBucket;
}

const emptySnapshot = (): GlobeNetworkSnapshot => ({
  globeComponentJs: { count: 0, bytes: 0, urls: [] },
  threeJs: { count: 0, bytes: 0, urls: [] },
  globeCss: { count: 0, bytes: 0, urls: [] },
  baseTextures: { count: 0, bytes: 0, urls: [] },
  hiResTextures: { count: 0, bytes: 0, urls: [] },
  civGeography: { count: 0, bytes: 0, urls: [] },
});

function bucketOf(url: string): keyof GlobeNetworkSnapshot | null {
  const path = new URL(url).pathname;
  if (/\/assets\/CivGlobeView-[^/]+\.js$/.test(path)) return 'globeComponentJs';
  if (/\/assets\/three[^/]*\.js$/.test(path)) return 'threeJs';
  if (/\/assets\/CivGlobeView-[^/]+\.css$/.test(path)) return 'globeCss';
  if (BASE_TEXTURES.some((file) => path.endsWith(`/img/globe/${file}`))) return 'baseTextures';
  if (path.includes('/img/globe/')) return 'hiResTextures';
  if (/civ-geography/i.test(path)) return 'civGeography';
  return null;
}

/** 按 TRD 冻结口径记录 decoded response body bytes；非冻结资源不进入地球增量。 */
export class GlobeNetworkRecorder {
  private readonly pending = new Set<Promise<void>>();
  private readonly entries: { url: string; status: number; bytes: number; bucket: keyof GlobeNetworkSnapshot }[] = [];

  constructor(page: Page) {
    page.on('response', (response) => {
      const bucket = bucketOf(response.url());
      if (!bucket) return;
      const task = this.read(response, bucket).finally(() => this.pending.delete(task));
      this.pending.add(task);
    });
  }

  private async read(response: Response, bucket: keyof GlobeNetworkSnapshot) {
    let bytes: number;
    try {
      bytes = (await response.body()).byteLength;
    } catch {
      bytes = 0;
    }
    this.entries.push({ url: response.url(), status: response.status(), bytes, bucket });
  }

  async snapshot(): Promise<GlobeNetworkSnapshot> {
    await Promise.all([...this.pending]);
    const out = emptySnapshot();
    for (const entry of this.entries) {
      const bucket = out[entry.bucket];
      bucket.count++;
      bucket.bytes += entry.bytes;
      bucket.urls.push(`${entry.status} ${entry.url} ${entry.bytes}`);
    }
    return out;
  }
}

export function expectZeroGlobeNetwork(snapshot: GlobeNetworkSnapshot) {
  for (const key of ['globeComponentJs', 'threeJs', 'globeCss', 'baseTextures', 'hiResTextures', 'civGeography'] as const) {
    expect(snapshot[key].count, `${key}: ${snapshot[key].urls.join('\n')}`).toBe(0);
    expect(snapshot[key].bytes, key).toBe(0);
  }
}

export function watchErrors(page: Page, allowConsole?: (text: string, url: string) => boolean) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location()?.url ?? '';
    if (!allowConsole?.(message.text(), url)) errors.push(`console: ${message.text()} @ ${url}`);
  });
  return errors;
}

export async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

export async function newEvidenceContext(browser: Browser, viewport: { width: number; height: number }, theme: 'light' | 'dark', baseURL: string) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport, bypassCSP: false, baseURL });
  await context.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const recorder = new GlobeNetworkRecorder(page);
  const errors = watchErrors(page);
  return { context, page, recorder, errors };
}

export async function closeEvidenceContext(context: BrowserContext, errors: string[]) {
  try {
    expect(errors).toEqual([]);
    await expectNoHorizontalOverflow(context.pages()[0]!);
  } finally {
    await context.close();
  }
}

export async function firstOperableMarkerState(page: Page): Promise<boolean> {
  return page.locator('[data-globe-marker="true"]').evaluateAll((markers) =>
    markers.some((marker) => {
      const rect = marker.getBoundingClientRect();
      if (rect.width < 44 || rect.height < 44) return false;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(hit && (hit === marker || marker.contains(hit)));
    }),
  );
}

export async function waitForFirstOperableMarker(page: Page, timeout = 20_000) {
  await expect.poll(() => firstOperableMarkerState(page), { timeout }).toBe(true);
}

export async function waitMs() {
  return performance.now();
}
