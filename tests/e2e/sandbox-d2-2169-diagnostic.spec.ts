import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  compactComparisonSummary,
  compactMismatchSummary,
  compareMeasures,
  comparePlainDifferences,
  compareReadingWidthSets,
  compareWidthSets,
  detailedWidths,
  type WidthMeasure,
} from './sandboxD22169Analysis';
import { D2_RELEASES, collectHostEnvironment, prepareRelease, serveStaticSite, type PreparedRelease, type StaticSite } from './sandboxD22169Artifacts';
import { collectPlatformFonts, measureSteps, waitForStableSteps, type FontGroupUsage, type StepsMeasure } from './sandboxD22169Measure';

const FIXED_SAMPLE = 'v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2';
const EXPECTED_TOTALS: Record<number, number> = {
  360: 3264.39,
  375: 2956.89,
  379: 2956.89,
  380: 2956.89,
  381: 2956.89,
  389: 2956.89,
  390: 2956.89,
};
const SCAN_WIDTHS = Array.from({ length: 31 }, (_, index) => 360 + index);
const STALE_WIDTHS = [1280, 360, 390];

interface BrowserEnvironment {
  language: string;
  languages: string[];
  userAgent: string;
  platform: string;
  timezone: string;
  theme: string;
  themePreference: string;
  viewport: { width: number; height: number };
}

interface FontReadyInfo {
  status: string;
  size: number;
  faces: { family: string; status: string; weight: string }[];
}

interface ReleaseObservation {
  release: PreparedRelease;
  browserVersion: string;
  environment: BrowserEnvironment;
  consoleErrors: string[];
  pageErrors: string[];
  fontReady: FontReadyInfo;
  initial1280BeforeFontReady: StepsMeasure;
  initial1280AfterFontReady: StepsMeasure;
  initialStability: { stable: boolean; frames: number; signatures: string[] };
  fontsBeforeReady: Record<string, FontGroupUsage>;
  fontsAfterReady: Record<string, FontGroupUsage>;
  fonts360AfterStable: Record<string, FontGroupUsage>;
  freshScan: Record<number, WidthMeasure>;
  freshDetailed: Record<number, WidthMeasure>;
  freshRepeat360: WidthMeasure;
  staleDetailed: Record<number, WidthMeasure>;
  screenshotNames: string[];
}

interface ReleaseSession {
  page: Page;
  close: () => Promise<void>;
  environment: BrowserEnvironment;
  consoleErrors: string[];
  pageErrors: string[];
  fontReady: FontReadyInfo;
  initial1280BeforeFontReady: StepsMeasure;
  initial1280AfterFontReady: StepsMeasure;
  initialStability: { stable: boolean; frames: number; signatures: string[] };
  fontsBeforeReady: Record<string, FontGroupUsage>;
  fontsAfterReady: Record<string, FontGroupUsage>;
}

async function openSession(browser: Browser, url: string): Promise<ReleaseSession> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`${url}#/sandbox?${FIXED_SAMPLE}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cbo-result .tl-step')).toHaveCount(51);
  const initial1280BeforeFontReady = await measureSteps(page, false);
  const fontsBeforeReady = await collectPlatformFonts(page);
  const fontReady = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      status: document.fonts.status,
      size: document.fonts.size,
      faces: [...document.fonts].map((face) => ({ family: face.family, status: face.status, weight: face.weight })),
    };
  });
  const initialStability = await waitForStableSteps(page);
  const initial1280AfterFontReady = await measureSteps(page, false);
  const fontsAfterReady = await collectPlatformFonts(page);
  const environment = await page.evaluate(() => ({
    language: navigator.language,
    languages: [...navigator.languages],
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    theme: document.documentElement.dataset.theme ?? '',
    themePreference: document.documentElement.dataset.themePreference ?? '',
    viewport: { width: window.innerWidth, height: window.innerHeight },
  }));
  return {
    page,
    close: () => context.close(),
    environment,
    consoleErrors,
    pageErrors,
    fontReady,
    initial1280BeforeFontReady,
    initial1280AfterFontReady,
    initialStability,
    fontsBeforeReady,
    fontsAfterReady,
  };
}

function widthMeasure(width: number, measure: StepsMeasure, stability: WidthMeasure['stability']): WidthMeasure {
  const expected = EXPECTED_TOTALS[width] ?? null;
  return { width, expectedTotalHeight: expected, baselineDelta: expected === null ? null : measure.totalHeight - expected, measure, stability };
}

async function measureAtWidth(session: ReleaseSession, width: number, exactText: boolean): Promise<WidthMeasure> {
  await session.page.setViewportSize({ width, height: width >= 1000 ? 900 : 844 });
  const stability = await waitForStableSteps(session.page);
  return widthMeasure(width, await measureSteps(session.page, exactText), stability);
}

async function scanFresh(session: ReleaseSession): Promise<Record<number, WidthMeasure>> {
  const output: Record<number, WidthMeasure> = {};
  for (const width of SCAN_WIDTHS) output[width] = await measureAtWidth(session, width, false);
  return output;
}

async function measureFreshDetailed(session: ReleaseSession, widths: number[]): Promise<Record<number, WidthMeasure>> {
  const output: Record<number, WidthMeasure> = {};
  for (const width of widths) output[width] = await measureAtWidth(session, width, true);
  return output;
}

async function measureStale(session: ReleaseSession): Promise<Record<number, WidthMeasure>> {
  await session.page.locator('.cbo-age-seg .agep-radio').nth(2).click();
  await expect(session.page.locator('.cbo-result.is-stale')).toBeVisible();
  const output: Record<number, WidthMeasure> = {};
  for (const width of STALE_WIDTHS) output[width] = await measureAtWidth(session, width, true);
  return output;
}

async function repeatFresh360(browser: Browser, url: string): Promise<WidthMeasure> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
  try {
    const page = await context.newPage();
    await page.goto(`${url}#/sandbox?${FIXED_SAMPLE}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cbo-result .tl-step')).toHaveCount(51);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.setViewportSize({ width: 360, height: 844 });
    const stability = await waitForStableSteps(page);
    return widthMeasure(360, await measureSteps(page, true), stability);
  } finally {
    await context.close();
  }
}

async function attachStepsScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<string> {
  const body = await page.locator('.cbo-result .tl-steps').screenshot();
  const path = testInfo.outputPath(name);
  writeFileSync(path, body);
  await testInfo.attach(name, { path, contentType: 'image/png' });
  return name;
}

function emitJsonChunks(raw: string, summary: unknown): void {
  const source = Buffer.from(raw, 'utf8');
  const sha256 = createHash('sha256').update(source).digest('hex');
  const compressed = gzipSync(source).toString('base64');
  const chunkSize = 10_000;
  const total = Math.max(1, Math.ceil(compressed.length / chunkSize));
  console.log(
    `D2169JSON_META ${JSON.stringify({ schema: 'sandbox-d2-2169-v2', encoding: 'gzip+base64', sha256, bytes: source.length, compressedBase64Bytes: compressed.length, chunks: total, summary })}`,
  );
  for (let index = 0; index < total; index++)
    console.log(`D2169JSON_CHUNK ${index + 1}/${total} ${sha256} ${compressed.slice(index * chunkSize, (index + 1) * chunkSize)}`);
  console.log(`D2169JSON_END ${sha256}`);
}

function px(value: number | null | undefined): string {
  return value === null || value === undefined ? 'missing' : String(Math.round(value * 1000000) / 1000000);
}

function collectOriginalContractFailures(observations: ReleaseObservation[]): string[] {
  const failures: string[] = [];
  for (const observation of observations) {
    const version = observation.release.version;
    for (const [widthText, expected] of Object.entries(EXPECTED_TOTALS)) {
      const width = Number(widthText);
      const item = observation.freshScan[width];
      if (!item) {
        failures.push(`${version} ${width}px missing scan measurement`);
        continue;
      }
      const total = item.measure.totalHeight;
      if (Math.abs(total - expected) > 1)
        failures.push(`${version} fresh ${width}px total ${px(total)} vs baseline ${expected}, delta ${px(total - expected)}`);
      const rows = item.measure.rows;
      const narrowWidths = [375, 379, 380, 381, 389, 390];
      const sensitive = width === 360 ? [3, 50] : narrowWidths.includes(width) ? [26, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39] : [];
      for (const index of sensitive) {
        const row = rows[index - 1];
        if (!row) {
          failures.push(`${version} fresh ${width}px step ${index} missing`);
          continue;
        }
        if (Math.abs(row.height - 44) > 0.35) failures.push(`${version} fresh ${width}px step ${index} height ${px(row.height)} != 44±0.35`);
        if (Math.abs((row.note?.height ?? 0) - 24.75) > 0.35)
          failures.push(`${version} fresh ${width}px step ${index} note height ${px(row.note?.height)} != 24.75±0.35`);
      }
      if (narrowWidths.includes(width)) {
        for (const index of [27, 28]) {
          const row = rows[index - 1];
          if (!row) {
            failures.push(`${version} fresh ${width}px bottleneck step ${index} missing`);
            continue;
          }
          if (Math.abs(row.height - 72.55) > 0.35) failures.push(`${version} fresh ${width}px step ${index} height ${px(row.height)} != 72.55±0.35`);
          if (Math.abs((row.note?.height ?? 0) - 24.75) > 0.35)
            failures.push(`${version} fresh ${width}px step ${index} note height ${px(row.note?.height)} != 24.75±0.35`);
        }
      }
    }
  }
  return failures;
}

function collectStructuralFailures(observations: ReleaseObservation[]): string[] {
  const failures: string[] = [];
  for (const observation of observations) {
    const version = observation.release.version;
    if (observation.freshScan[360]?.measure.rowCount !== 51) failures.push(`${version} fresh 360 rowCount ${observation.freshScan[360]?.measure.rowCount}`);
    if (observation.freshScan[360]?.measure.allCollapsed !== true) failures.push(`${version} fresh 360 rows are not all collapsed`);
    if (!observation.freshDetailed[360]?.measure.rows.every((row) => (row.note?.lines.length ?? 0) > 0))
      failures.push(`${version} fresh 360 exact note lines missing`);
    if (!Object.values(observation.freshScan).every((item) => item.stability.stable)) failures.push(`${version} fresh scan had unstable layout`);
    if (!Object.values(observation.freshDetailed).every((item) => item.stability.stable))
      failures.push(`${version} fresh detailed measurement had unstable layout`);
    if (!Object.values(observation.staleDetailed).every((item) => item.measure.state === 'stale' && item.stability.stable))
      failures.push(`${version} stale measurement missing stale state or stable layout`);
    if (!observation.fonts360AfterStable.stepTimes.aggregate.length) failures.push(`${version} no CDP platform font evidence for step times at 360`);
    if (!observation.fonts360AfterStable.stepNotes.aggregate.length) failures.push(`${version} no CDP platform font evidence for step notes at 360`);
    if (observation.pageErrors.length) failures.push(`${version} page errors: ${observation.pageErrors.join(' | ')}`);
    if (observation.consoleErrors.length) failures.push(`${version} console errors: ${observation.consoleErrors.join(' | ')}`);
  }
  return failures;
}

function mismatchText(mismatch: { label: string; step: number | null; path: string; before: unknown; after: unknown }): string {
  const step = mismatch.step === null ? '' : ` step ${mismatch.step}`;
  return `${mismatch.label}${step} ${mismatch.path} ${JSON.stringify(mismatch.before)} -> ${JSON.stringify(mismatch.after)}`;
}

function exactScanSummary(comparisons: ReturnType<typeof compareWidthSets>) {
  const focusWidths = new Set(Object.keys(EXPECTED_TOTALS).map(Number));
  const focus = comparisons.filter((comparison) => focusWidths.has(Number(comparison.label.split('@').at(-1))));
  return {
    widthCount: comparisons.length,
    differenceCountTotal: comparisons.reduce((sum, comparison) => sum + comparison.differences.length, 0),
    differencesTruncated: comparisons.some((comparison) => comparison.differencesTruncated),
    differentSteps: [...new Set(comparisons.flatMap((comparison) => comparison.differentSteps))].sort((a, b) => a - b),
    focus: compactComparisonSummary(focus),
  };
}

test('temporary diagnostic: compare v0.208.1/v0.208.2 sandbox D2 geometry on one Linux browser', async ({ browser }, testInfo) => {
  test.setTimeout(900_000);
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'sandbox-d2-2169-'));
  const sites: StaticSite[] = [];
  const sessions: ReleaseSession[] = [];
  try {
    const prepared = D2_RELEASES.map((release) => prepareRelease(release, temporaryRoot));
    for (const release of prepared) sites.push(await serveStaticSite(release.directory));
    for (const index of prepared.keys()) sessions.push(await openSession(browser, `${sites[index]!.url}`));

    const scans: Record<number, WidthMeasure>[] = [];
    for (const session of sessions) scans.push(await scanFresh(session));
    const detailWidthList = detailedWidths(scans[0]!, scans[1]!);
    const details: Record<number, WidthMeasure>[] = [];
    const screenshotNames: string[][] = prepared.map(() => []);
    const fonts360: Record<string, FontGroupUsage>[] = [];
    for (const [index, session] of sessions.entries()) {
      details.push(await measureFreshDetailed(session, detailWidthList));
      await session.page.setViewportSize({ width: 360, height: 844 });
      await waitForStableSteps(session.page);
      fonts360[index] = await collectPlatformFonts(session.page);
      screenshotNames[index]!.push(await attachStepsScreenshot(session.page, testInfo, `${prepared[index]!.version}-fresh-360-steps.png`));
    }

    const stales: Record<number, WidthMeasure>[] = [];
    for (const [index, session] of sessions.entries()) {
      stales.push(await measureStale(session));
      await session.page.setViewportSize({ width: 360, height: 844 });
      await waitForStableSteps(session.page);
      screenshotNames[index]!.push(await attachStepsScreenshot(session.page, testInfo, `${prepared[index]!.version}-stale-360-steps.png`));
    }

    const repeats: WidthMeasure[] = [];
    for (const index of prepared.keys()) repeats.push(await repeatFresh360(browser, sites[index]!.url));

    const observations: ReleaseObservation[] = prepared.map((release, index) => {
      const session = sessions[index]!;
      return {
        release,
        browserVersion: browser.version(),
        environment: session.environment,
        consoleErrors: session.consoleErrors,
        pageErrors: session.pageErrors,
        fontReady: session.fontReady,
        initial1280BeforeFontReady: session.initial1280BeforeFontReady,
        initial1280AfterFontReady: session.initial1280AfterFontReady,
        initialStability: session.initialStability,
        fontsBeforeReady: session.fontsBeforeReady,
        fontsAfterReady: session.fontsAfterReady,
        fonts360AfterStable: fonts360[index]!,
        freshScan: scans[index]!,
        freshDetailed: details[index]!,
        freshRepeat360: repeats[index]!,
        staleDetailed: stales[index]!,
        screenshotNames: screenshotNames[index]!,
      };
    });

    const comparisons = {
      freshScan: compareWidthSets('fresh-scan', scans[0]!, scans[1]!),
      freshDetailed: compareWidthSets('fresh-detailed', details[0]!, details[1]!),
      staleDetailed: compareWidthSets('stale-detailed', stales[0]!, stales[1]!),
      repeatWithinV02081: compareMeasures('repeat-within-v0.208.1@360', details[0]![360]!.measure, repeats[0]!.measure),
      repeatWithinV02082: compareMeasures('repeat-within-v0.208.2@360', details[1]![360]!.measure, repeats[1]!.measure),
      readingFreshScan: compareReadingWidthSets('reading-fresh-scan', scans[0]!, scans[1]!),
      readingFreshDetailed: compareReadingWidthSets('reading-fresh-detailed', details[0]!, details[1]!),
      readingStaleDetailed: compareReadingWidthSets('reading-stale-detailed', stales[0]!, stales[1]!),
      fontsAfterReady: comparePlainDifferences(sessions[0]!.fontsAfterReady, sessions[1]!.fontsAfterReady),
      fontsBeforeReady: comparePlainDifferences(sessions[0]!.fontsBeforeReady, sessions[1]!.fontsBeforeReady),
      fonts360AfterStable: comparePlainDifferences(fonts360[0]!, fonts360[1]!),
    };
    const exactDifferenceSummary = {
      freshScan: exactScanSummary(comparisons.freshScan),
      freshDetailed: compactComparisonSummary(comparisons.freshDetailed),
      staleDetailed: compactComparisonSummary(comparisons.staleDetailed),
      repeatWithinV02081: compactComparisonSummary([comparisons.repeatWithinV02081]),
      repeatWithinV02082: compactComparisonSummary([comparisons.repeatWithinV02082]),
    };
    const publicSummary = {
      fixedSample: FIXED_SAMPLE,
      detailWidthList,
      releases: observations.map((observation) => ({
        version: observation.release.version,
        commit: observation.release.commit,
        zipSha256: observation.release.sha256,
        zipBytes: observation.release.zipBytes,
        fileCount: observation.release.fileCount,
        fresh360ScanTotal: observation.freshScan[360]?.measure.totalHeight ?? null,
        fresh360DetailedTotal: observation.freshDetailed[360]?.measure.totalHeight ?? null,
        fresh360RepeatTotal: observation.freshRepeat360.measure.totalHeight,
        stale360Total: observation.staleDetailed[360]?.measure.totalHeight ?? null,
        freshFocusTotals: Object.fromEntries(
          Object.keys(EXPECTED_TOTALS).map((width) => [width, observation.freshScan[Number(width)]?.measure.totalHeight ?? null]),
        ),
      })),
      exactDifferenceSummary,
      readingMismatchCounts: {
        freshScan: comparisons.readingFreshScan.length,
        freshDetailed: comparisons.readingFreshDetailed.length,
        staleDetailed: comparisons.readingStaleDetailed.length,
      },
    };
    const payload = {
      schema: 'sandbox-d2-2169-v2',
      purpose: 'temporary public geometry evidence for issue #2169; no credentials or environment dump',
      generatedAt: new Date().toISOString(),
      fixedSample: FIXED_SAMPLE,
      host: collectHostEnvironment(),
      browserVersion: browser.version(),
      browserExecutablePath: browser.browserType().executablePath(),
      detailWidthList,
      publicSummary,
      observations,
      comparisons,
    };
    const raw = JSON.stringify(payload, null, 2);
    emitJsonChunks(raw, publicSummary);
    const jsonPath = testInfo.outputPath('sandbox-d2-2169-measurements.json');
    const shaPath = testInfo.outputPath('sandbox-d2-2169-measurements.sha256.txt');
    writeFileSync(jsonPath, raw);
    writeFileSync(shaPath, `${createHash('sha256').update(raw).digest('hex')}\n`);
    await testInfo.attach('sandbox-d2-2169-measurements.json', { path: jsonPath, contentType: 'application/json' });
    await testInfo.attach('sandbox-d2-2169-measurements.sha256.txt', { path: shaPath, contentType: 'text/plain' });

    const readingFailures = [...comparisons.readingFreshScan, ...comparisons.readingFreshDetailed, ...comparisons.readingStaleDetailed].map(mismatchText);
    const repeatMismatches = [...compactMismatchSummary([comparisons.repeatWithinV02081]), ...compactMismatchSummary([comparisons.repeatWithinV02082])];
    const readingFontGroups = /^(stepTimes|stepNotes|stepNoteNumericUnits|stepReasonTexts|stepReasonTails)\./;
    const fontMismatches = [...comparisons.fontsAfterReady, ...comparisons.fontsBeforeReady, ...comparisons.fonts360AfterStable]
      .filter((difference) => readingFontGroups.test(difference.path))
      .map((difference) => `fonts:${difference.path} ${JSON.stringify(difference.before)} -> ${JSON.stringify(difference.after)}`);
    const failures = [
      ...collectOriginalContractFailures(observations),
      ...readingFailures,
      ...repeatMismatches,
      ...fontMismatches,
      ...collectStructuralFailures(observations),
    ];
    const failureReport = failures.slice(0, 120);
    if (failures.length > failureReport.length)
      failureReport.push(`... ${failures.length - failureReport.length} additional failures retained in measurements JSON`);
    expect(failureReport).toEqual([]);
  } finally {
    await Promise.all(sessions.map(async (session) => session.close().catch(() => undefined)));
    await Promise.all(sites.map(async (site) => site.close().catch(() => undefined)));
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
