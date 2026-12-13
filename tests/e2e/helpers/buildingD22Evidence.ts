import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { gzipSync } from 'node:zlib';
import type { Browser, Page } from '@playwright/test';
import type { OpenHashOptions, Theme } from '../fixtures';

const CHUNK_SIZE = 3600;
const EXTRA_WIDE_IDS = [1251, 12] as const;
const WIDE_WIDTHS = [720, 1280] as const;

export interface RawRect {
  x: number;
  y: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PillItemMetrics extends RawRect {
  text: string;
  scrollWidth: number;
  clientWidth: number;
}

export interface PillGroupMetrics extends RawRect {
  text: string;
  paddingLeft: number;
  paddingRight: number;
  scrollWidth: number;
  clientWidth: number;
  label: RawRect;
  items: PillItemMetrics[];
}

export interface BuildingD22GeometryEntry {
  id: number;
  route: string;
  viewport: { width: number; height: number };
  requestedTheme: Theme | null;
  theme: string | null;
  availableWidth: number;
  bar: RawRect & { scrollWidth: number; clientWidth: number };
  cost: PillGroupMetrics;
  time: PillGroupMetrics;
  gap: { horizontal: number; vertical: number };
  sameRow: boolean;
  topDiff: number;
  absTopDiff: number;
  scrollWidth: number;
  clientWidth: number;
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number;
  fontsReady: boolean;
  fontsStatus: string;
  computedFontFamily: string;
}

export interface ScreenshotEntry {
  filename: string;
  id: number;
  route: string;
  viewport: { width: number; height: number };
  theme: Theme;
  bytes: number;
  sha256: string;
  base64: string;
}

interface OsReleaseInfo {
  prettyName: string | null;
  name: string | null;
  versionId: string | null;
  version: string | null;
  raw: string;
}

interface EnvironmentMetadata {
  platform: NodeJS.Platform;
  arch: string;
  osRelease: string;
  osVersion: string;
  distro: OsReleaseInfo | null;
  linuxFontPackages: Record<string, { version: string; status: string }> | null;
  browserName: string;
  browserVersion: string;
  nodeVersion: string;
  githubSha: string | null;
  gitHead: string | null;
  githubRef: string | null;
  githubEventName: string | null;
  githubRunId: string | null;
  githubRunAttempt: string | null;
  timestampUtc: string;
  timestampBeijing: string;
}

export interface BuildingD22EvidenceCollector {
  readonly enabled: boolean;
  record(page: Page, meta: { id: number; width: number; height: number; requestedTheme: Theme | null }): Promise<void>;
  recordExtraWide(page: Page, openHash: (hash: string, opts?: OpenHashOptions) => Promise<void>): Promise<void>;
  markCompleted(): void;
  flush(): void;
}

export function isBuildingD22EvidenceEnabled(): boolean {
  return process.env.CI_FULL_EVIDENCE_2183 === '1' || (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch');
}

function readOsRelease(): OsReleaseInfo | null {
  try {
    const raw = readFileSync('/etc/os-release', 'utf8');
    const values: Record<string, string> = {};
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      values[trimmed.slice(0, eq)] = trimmed.slice(eq + 1).replace(/^"|"$/g, '');
    }
    return {
      prettyName: values.PRETTY_NAME ?? null,
      name: values.NAME ?? null,
      versionId: values.VERSION_ID ?? null,
      version: values.VERSION ?? null,
      raw: raw.trim(),
    };
  } catch {
    return null;
  }
}

function readLinuxFontPackages(): Record<string, { version: string; status: string }> | null {
  if (process.platform !== 'linux') return null;
  try {
    const out = execFileSync('dpkg-query', ['-W', '-f=${Package}\t${Version}\t${Status}\n'], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    const entries: [string, { version: string; status: string }][] = [];
    for (const line of out.split('\n')) {
      if (!line) continue;
      const [pkg, version = '', status = ''] = line.split('\t');
      if (pkg && /^(?:fonts-wqy|fonts-dejavu)/.test(pkg)) {
        entries.push([pkg, { version, status }]);
      }
    }
    entries.sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries);
  } catch {
    return null;
  }
}

function readGitHead(): string | null {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    return head || null;
  } catch {
    return null;
  }
}

function collectEnvironment(browser: Browser): EnvironmentMetadata {
  const now = new Date();
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().replace('Z', '+08:00');
  return {
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    osVersion: os.version(),
    distro: readOsRelease(),
    linuxFontPackages: readLinuxFontPackages(),
    browserName: browser.browserType().name(),
    browserVersion: browser.version(),
    nodeVersion: process.version,
    githubSha: process.env.GITHUB_SHA ?? null,
    gitHead: readGitHead(),
    githubRef: process.env.GITHUB_REF ?? null,
    githubEventName: process.env.GITHUB_EVENT_NAME ?? null,
    githubRunId: process.env.GITHUB_RUN_ID ?? null,
    githubRunAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    timestampUtc: now.toISOString(),
    timestampBeijing: beijing,
  };
}

async function captureGeometry(
  page: Page,
  meta: { id: number; width: number; height: number; requestedTheme: Theme | null },
): Promise<BuildingD22GeometryEntry> {
  return page.evaluate(async (input) => {
    await document.fonts.ready;
    await Promise.all(
      [...document.querySelectorAll('#building .dh-hero img')].map((img) =>
        (img as HTMLImageElement).complete ? Promise.resolve() : (img as HTMLImageElement).decode().catch(() => undefined),
      ),
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    const toRect = (el: Element): RawRect => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const barEl = document.querySelector('[data-t="hero-cost-pills"]');
    if (!barEl) throw new Error('hero-cost-pills missing during evidence capture');
    const groupEls = [...barEl.querySelectorAll('.dh-pill-group')];
    if (groupEls.length < 2) throw new Error(`expected 2 pill groups, got ${groupEls.length}`);

    const readGroup = (el: Element): PillGroupMetrics => {
      const style = getComputedStyle(el);
      const labelEl = el.querySelector('.dh-pill-label') ?? el;
      return {
        ...toRect(el),
        text: (el.textContent ?? '').replace(/\s+/g, ''),
        paddingLeft: Number.parseFloat(style.paddingLeft),
        paddingRight: Number.parseFloat(style.paddingRight),
        scrollWidth: (el as HTMLElement).scrollWidth,
        clientWidth: (el as HTMLElement).clientWidth,
        label: toRect(labelEl),
        items: [...el.querySelectorAll('.dh-pill-item')].map((item) => ({
          ...toRect(item),
          text: (item.textContent ?? '').replace(/\s+/g, ''),
          scrollWidth: (item as HTMLElement).scrollWidth,
          clientWidth: (item as HTMLElement).clientWidth,
        })),
      };
    };

    const barRect = toRect(barEl);
    const cost = readGroup(groupEls[0]!);
    const time = readGroup(groupEls[1]!);
    const topDiff = time.y - cost.y;

    return {
      id: input.id,
      route: `/building/${input.id}`,
      viewport: { width: input.width, height: input.height },
      requestedTheme: input.requestedTheme,
      theme: document.documentElement.dataset.theme ?? null,
      availableWidth: barRect.width,
      bar: {
        ...barRect,
        scrollWidth: (barEl as HTMLElement).scrollWidth,
        clientWidth: (barEl as HTMLElement).clientWidth,
      },
      cost,
      time,
      gap: {
        horizontal: time.x - cost.right,
        vertical: time.y - cost.bottom,
      },
      sameRow: Math.abs(topDiff) <= 1,
      topDiff,
      absTopDiff: Math.abs(topDiff),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      fontsReady: document.fonts.status === 'loaded',
      fontsStatus: document.fonts.status,
      computedFontFamily: getComputedStyle(groupEls[0]!).fontFamily,
    };
  }, meta);
}

export function createBuildingD22EvidenceCollector(browser: Browser): BuildingD22EvidenceCollector {
  if (!isBuildingD22EvidenceEnabled()) {
    return {
      enabled: false,
      record: async () => {},
      recordExtraWide: async () => {},
      markCompleted: () => {},
      flush: () => {},
    };
  }

  const geometry: BuildingD22GeometryEntry[] = [];
  const screenshots: Record<string, ScreenshotEntry> = {};
  let completed = false;
  let flushed = false;

  const record = async (page: Page, meta: { id: number; width: number; height: number; requestedTheme: Theme | null }) => {
    geometry.push(await captureGeometry(page, meta));
    if (meta.id === 82 && meta.requestedTheme === 'light' && (meta.width === 360 || meta.width === 390)) {
      const png = await page.screenshot({ type: 'png', fullPage: false });
      const key = meta.width === 360 ? 'castle360Light' : 'castle390Light';
      screenshots[key] = {
        filename: meta.width === 360 ? 'castle-360-light.png' : 'castle-390-light.png',
        id: 82,
        route: '/building/82',
        viewport: { width: meta.width, height: meta.height },
        theme: 'light',
        bytes: png.length,
        sha256: createHash('sha256').update(png).digest('hex'),
        base64: png.toString('base64'),
      };
    }
  };

  return {
    enabled: true,
    record,
    async recordExtraWide(page, openHash) {
      for (const width of WIDE_WIDTHS) {
        for (const id of EXTRA_WIDE_IDS) {
          await openHash(`/building/${id}`, { ready: '#building h1', viewport: { width, height: 900 }, waitFonts: true });
          await record(page, { id, width, height: 900, requestedTheme: null });
        }
      }
    },
    markCompleted() {
      completed = true;
    },
    flush() {
      if (flushed) return;
      flushed = true;
      const payload = {
        schemaVersion: 1,
        completed,
        env: collectEnvironment(browser),
        screenshots,
        geometry,
      };
      const rawBuf = Buffer.from(JSON.stringify(payload), 'utf8');
      const gzBuf = gzipSync(rawBuf, { level: 9 });
      const rawSha256 = createHash('sha256').update(rawBuf).digest('hex');
      const gzSha256 = createHash('sha256').update(gzBuf).digest('hex');
      const b64 = gzBuf.toString('base64');
      const chunks = Math.ceil(b64.length / CHUNK_SIZE);

      console.log(
        `[EVIDENCE_2183_BEGIN] ${JSON.stringify({
          rawBytes: rawBuf.length,
          gzBytes: gzBuf.length,
          rawSha256,
          gzSha256,
          chunks,
        })}`,
      );
      for (let i = 0; i < chunks; i += 1) {
        const slice = b64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        console.log(`[EVIDENCE_2183_CHUNK ${i + 1}/${chunks}] ${slice}`);
      }
      console.log(`[EVIDENCE_2183_END] ${gzSha256}`);
    },
  };
}
