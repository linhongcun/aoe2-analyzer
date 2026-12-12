import type { Browser, Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { serveStaticSite } from './sandboxD22169Artifacts';
import { collectPlatformFonts, measureSteps, waitForStableSteps, type FontGroupUsage, type StepsMeasure } from './sandboxD22169Measure';

export const FIXED_SAMPLE = 'v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2';
export const WIDTHS = [360, 375, 379, 380, 381, 389, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
export const EXACT_TEXT_WIDTHS = new Set<number>([360, 375, 390, 720, 721, 1280]);
export const EXPECTED_TOTALS = new Map<number, number>([
  [360, 3264.39],
  [375, 2956.89],
  [379, 2956.89],
  [380, 2956.89],
  [381, 2956.89],
  [389, 2956.89],
  [390, 2956.89],
  [720, 2467.64],
  [721, 2508.09],
  [900, 2508.09],
  [901, 2508.09],
  [1100, 2508.09],
  [1101, 2508.09],
  [1280, 2508.09],
  [1440, 2508.09],
]);
export const FIRST_REASON_LINE_STEPS = [20, 23, 24, 25, 27, 28, 51] as const;
export const MULTIPLE_REASON_LINE_STEPS = [25] as const;
export const BASELINE_STEP_ICON_WIDTH = 20;
export const BASELINE_STEP_TIME_WIDTH = 56;
export const CANDIDATE_COMMIT = '4e74ab41f84766923c401ada3ac8bfc6f37ed225';
export const CANDIDATE_D2_SPEC_SHA256 = 'a90458042a241b6f01aefbf4546540fba861f5b64147c6ca040542e55e6f47b3';
export const COUNTEREXAMPLE_COMMIT = '2980bbe987549e40fdb28f946bd4a29d866e84c3';
export const CANDIDATE_TREE = 'f9be32cc914e7b4bbaba38c9d017c1a7226488af';
export const COUNTEREXAMPLE_TREE = '145d300dc6dae12cddaa7f3e3b841c44ab347b10';
export const SHARED_TSCONFIG_SHA256 = '9a4c1ef08fd3c22b2557c740d823f5126b9d9c631e486ad47d19f1053288e7ea';
export const TYPECHECK_EVIDENCE = {
  candidate: {
    tree: CANDIDATE_TREE,
    runId: '48987342378',
    jobId: '150673762310',
    checkout: CANDIDATE_COMMIT,
    command: 'npm run build (node scripts/page_metadata.mjs && tsc -p . && vite build && node scripts/static_pages.mjs)',
    result: 'exact frozen candidate checkout reached vite build and completed successfully on Linux Node v20.19.5/npm 10.8.2',
  },
  counterexample: {
    tree: COUNTEREXAMPLE_TREE,
    runId: '48934828765',
    jobId: '150505506178',
    checkout: '7f19491ccd55211d49c70e0dc957580747a3b00b',
    command: 'npm run build (node scripts/page_metadata.mjs && tsc -p . && vite build && node scripts/static_pages.mjs)',
    result: 'merge checkout has the same git tree as the exact counterexample and completed successfully on Linux Node v20.19.5/npm 10.8.2',
  },
} as const;

export interface CommitSpec {
  key: string;
  commit: string;
  shortCommit: string;
  expectedVersion: string;
  expectedTree: string;
}

export interface PreparedCommit extends CommitSpec {
  directory: string;
  head: string;
  packageSha256: string;
  packageLockSha256: string;
  tree: string;
  tsconfigSha256: string;
  tsconfigNoEmit: boolean;
  dependencyReuse: 'shared-node-modules-version-only-lock-diff';
}

export interface BuiltCommit extends PreparedCommit {
  distDirectory: string;
  indexSha256: string;
  buildLogSha256: string;
  buildLogTail: string;
  shortCommitFiles: string[];
  versionFiles: string[];
  fileCount: number;
}

export interface ReasonLineReference {
  plainLineHeight: number;
  iconLineHeight: number;
  firstLineEnvironmentDelta: number;
}

interface RowSummary {
  step: number;
  width: number;
  height: number;
  timeContentLeft: number | null;
  noteLeft: number | null;
  noteHeight: number | null;
  noteLineCount: number | null;
  reasonHeight: number | null;
  reasonLineCount: number | null;
  noteLines: string[] | null;
  reasonLines: string[] | null;
}

export interface WidthEvaluation {
  width: number;
  expectedTotal: number;
  contributingFirstReasonLines: number;
  environmentAdjustedTotal: number;
  totalHeight: number;
  totalDeltaFromEnvironmentAdjusted: number;
  failures: string[];
  stability: { stable: boolean; frames: number; signatures: string[] };
  rowSummaries: RowSummary[];
  measure: StepsMeasure;
}

export interface SubjectResult {
  key: string;
  expectation: 'positive' | 'negative';
  directory: string;
  url: string;
  browserVersion: string;
  environment: Record<string, unknown>;
  reference: ReasonLineReference;
  fonts: Record<string, FontGroupUsage>;
  widths: WidthEvaluation[];
  failures: string[];
  consoleErrors: string[];
  pageErrors: string[];
  harnessError?: string;
}

export interface NegativeEvidenceSummary {
  failureCount: number;
  rowWidthFailureCount: number;
  wrappingFailureCount: number;
  totalHeightFailureCount: number;
  rowSpecificFailures: string[];
  firstFailures: string[];
  loadHarnessClean: boolean;
  stableAllWidths: boolean;
  validGeometryNegative: boolean;
}

function run(command: string, args: string[], cwd: string, timeoutMs = 28_000): string {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  }).trim();
}

export function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function filesUnder(directory: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(directory, prefix)).sort()) {
    const relative = prefix ? `${prefix}/${name}` : name;
    const info = statSync(join(directory, relative));
    if (info.isDirectory()) out.push(...filesUnder(directory, relative));
    else if (info.isFile()) out.push(relative);
  }
  return out;
}

function normalizedLock(input: unknown): string {
  const lock = JSON.parse(JSON.stringify(input)) as { version?: unknown; packages?: Record<string, unknown> };
  delete lock.version;
  const rootPackage = lock.packages?.[''];
  if (rootPackage && typeof rootPackage === 'object' && !Array.isArray(rootPackage)) delete (rootPackage as Record<string, unknown>).version;
  return JSON.stringify(lock);
}

function scanBuildEvidence(directory: string, shortCommit: string, plainVersion: string): { shortCommitFiles: string[]; versionFiles: string[] } {
  const shortCommitFiles: string[] = [];
  const versionFiles: string[] = [];
  for (const file of filesUnder(directory).filter((name) => name.startsWith('assets/') && name.endsWith('.js'))) {
    const text = readFileSync(join(directory, file), 'utf8');
    if (text.includes(shortCommit)) shortCommitFiles.push(file);
    if (text.includes(plainVersion)) versionFiles.push(file);
  }
  return { shortCommitFiles: shortCommitFiles.slice(0, 8), versionFiles: versionFiles.slice(0, 8) };
}

interface ObjectReference {
  objectsDirectory: string;
  shallowFile: string | null;
}

function gitPath(name: string): string | null {
  const result = spawnSync('git', ['rev-parse', '--git-path', name], {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 2_000,
  });
  if (result.status !== 0) return null;
  const reported = result.stdout.trim();
  return reported ? resolve(process.cwd(), reported) : null;
}

function objectReferences(): ObjectReference[] {
  const references: ObjectReference[] = [];
  const parentObjects = gitPath('objects');
  if (parentObjects) references.push({ objectsDirectory: parentObjects, shallowFile: gitPath('shallow') });
  for (const item of (process.env.D22169_REFERENCE_OBJECTS ?? '').split(delimiter).filter(Boolean)) {
    const siblingShallow = join(dirname(item), 'shallow');
    references.push({ objectsDirectory: item, shallowFile: existsSync(siblingShallow) ? siblingShallow : null });
  }
  const unique = new Map<string, ObjectReference>();
  for (const reference of references) {
    if (existsSync(reference.objectsDirectory) && !unique.has(reference.objectsDirectory)) unique.set(reference.objectsDirectory, reference);
  }
  return [...unique.values()];
}

export function prepareCommitSource(spec: CommitSpec, directory: string, sharedNodeModules: string): PreparedCommit {
  mkdirSync(directory, { recursive: true });
  const references = objectReferences();
  if (!existsSync(join(directory, '.git'))) {
    run('git', ['init', '-q'], directory);
    run('git', ['remote', 'add', 'origin', 'https://github.com/linhongcun/aoe2-analyzer.git'], directory);
    if (references.length) {
      const infoDirectory = join(directory, '.git', 'objects', 'info');
      mkdirSync(infoDirectory, { recursive: true });
      writeFileSync(join(infoDirectory, 'alternates'), `${references.map((reference) => reference.objectsDirectory).join('\n')}\n`);
      const shallowLines = [
        ...new Set(
          references.flatMap((reference) => {
            if (!reference.shallowFile || !existsSync(reference.shallowFile)) return [];
            return readFileSync(reference.shallowFile, 'utf8')
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter((line) => /^[0-9a-f]{40}$/.test(line));
          }),
        ),
      ];
      if (shallowLines.length) writeFileSync(join(directory, '.git', 'shallow'), `${shallowLines.join('\n')}\n`);
    }
    run('git', ['fetch', '--depth=1', 'origin', spec.commit], directory);
    run('git', ['checkout', '-q', '--detach', 'FETCH_HEAD'], directory);
  }
  const head = run('git', ['rev-parse', 'HEAD'], directory);
  if (head !== spec.commit) throw new Error(`${spec.key} source HEAD ${head} != ${spec.commit}`);
  const tree = run('git', ['rev-parse', 'HEAD^{tree}'], directory);
  if (tree !== spec.expectedTree) throw new Error(`${spec.key} source tree ${tree} != ${spec.expectedTree}`);
  const tsconfigPath = join(directory, 'tsconfig.json');
  const tsconfigSha256 = sha256File(tsconfigPath);
  const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf8')) as { compilerOptions?: { noEmit?: unknown } };
  const tsconfigNoEmit = tsconfig.compilerOptions?.noEmit === true;
  if (tsconfigSha256 !== SHARED_TSCONFIG_SHA256 || !tsconfigNoEmit) {
    throw new Error(`${spec.key} tsconfig noEmit evidence boundary mismatch: sha256=${tsconfigSha256}, noEmit=${tsconfigNoEmit}`);
  }
  const packagePath = join(directory, 'package.json');
  const lockPath = join(directory, 'package-lock.json');
  const packageSha256 = sha256File(packagePath);
  const packageLockSha256 = sha256File(lockPath);
  const subjectLock = JSON.parse(readFileSync(lockPath, 'utf8')) as unknown;
  const sharedLock = JSON.parse(readFileSync(join(process.cwd(), 'package-lock.json'), 'utf8')) as unknown;
  if (normalizedLock(subjectLock) !== normalizedLock(sharedLock)) {
    throw new Error(`${spec.key} package-lock dependencies differ beyond the root version; refusing to reuse node_modules`);
  }
  const modulesLink = join(directory, 'node_modules');
  if (!existsSync(modulesLink)) symlinkSync(sharedNodeModules, modulesLink, 'dir');
  return { ...spec, directory, head, tree, tsconfigSha256, tsconfigNoEmit, packageSha256, packageLockSha256, dependencyReuse: 'shared-node-modules-version-only-lock-diff', objectReferenceCount: references.length };
}

export const PRODUCTION_OUTPUT_STEPS = [
  { key: 'page-metadata', command: 'node', args: ['scripts/page_metadata.mjs'] },
  { key: 'vite-build', command: 'npx', args: ['vite', 'build'] },
  { key: 'static-pages', command: 'node', args: ['scripts/static_pages.mjs'] },
] as const;

export type ProductionOutputStep = (typeof PRODUCTION_OUTPUT_STEPS)[number]['key'];

export function runPreparedBuildStep(prepared: PreparedCommit, step: ProductionOutputStep): void {
  const definition = PRODUCTION_OUTPUT_STEPS.find((item) => item.key === step);
  if (!definition) throw new Error(`unknown production build step ${step}`);
  const logPath = join(prepared.directory, 'production-build.log');
  const started = new Date().toISOString();
  const output = run(definition.command, [...definition.args], prepared.directory, 28_000);
  const text = `$ ${definition.command} ${definition.args.join(' ')}\nstartedAt=${started}\n${output}\n\n`;
  if (step === 'page-metadata') writeFileSync(logPath, text);
  else appendFileSync(logPath, text);
}

export function verifyPreparedCommitBuild(prepared: PreparedCommit): BuiltCommit {
  const distDirectory = join(prepared.directory, 'dist');
  const indexPath = join(distDirectory, 'index.html');
  if (!existsSync(indexPath)) throw new Error(`${prepared.key} production build did not create dist/index.html`);
  const evidence = scanBuildEvidence(distDirectory, prepared.shortCommit, prepared.expectedVersion);
  if (!evidence.shortCommitFiles.length) throw new Error(`${prepared.key} dist assets do not contain commit ${prepared.shortCommit}`);
  if (!evidence.versionFiles.length) throw new Error(`${prepared.key} dist assets do not contain version ${prepared.expectedVersion}`);
  const logPath = join(prepared.directory, 'production-build.log');
  const buildLog = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
  return {
    ...prepared,
    distDirectory,
    indexSha256: sha256File(indexPath),
    buildLogSha256: sha256File(logPath),
    buildLogTail: buildLog.slice(-2000),
    shortCommitFiles: evidence.shortCommitFiles,
    versionFiles: evidence.versionFiles,
    fileCount: filesUnder(distDirectory).length,
  };
}

async function measureReasonLineReference(page: Page): Promise<ReasonLineReference> {
  return page.evaluate(() => {
    const makeLine = (withIcon: boolean) => {
      const line = document.createElement('div');
      line.style.display = 'flex';
      line.style.alignItems = 'baseline';
      line.style.gap = '2px';
      line.style.fontSize = '12px';
      line.style.lineHeight = 'inherit';
      if (withIcon) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '14');
        svg.setAttribute('height', '14');
        svg.setAttribute('aria-hidden', 'true');
        line.appendChild(svg);
      }
      const text = document.createElement('span');
      text.textContent = '独立参照 abc 123';
      line.appendChild(text);
      return line;
    };
    const host = document.createElement('div');
    host.setAttribute('data-t', 'd2-reason-line-reference');
    host.style.cssText = 'position:absolute;left:-10000px;top:0;width:800px;visibility:hidden;';
    const plain = makeLine(false);
    const icon = makeLine(true);
    host.append(plain, icon);
    document.body.appendChild(host);
    const plainLineHeight = plain.getBoundingClientRect().height;
    const iconLineHeight = icon.getBoundingClientRect().height;
    host.remove();
    return { plainLineHeight, iconLineHeight, firstLineEnvironmentDelta: iconLineHeight - plainLineHeight };
  });
}

function nearFailure(failures: string[], actual: number, expected: number, tolerance: number, message: string): void {
  if (Math.abs(actual - expected) > tolerance) failures.push(`${message}：期望 ${expected}px，实测 ${actual}px，差 ${actual - expected}px`);
}

function rowSummaries(measure: StepsMeasure): RowSummary[] {
  return measure.rows.map((row) => ({
    step: row.step,
    width: row.width,
    height: row.height,
    timeContentLeft: row.time?.contentLeft ?? null,
    noteLeft: row.note?.left ?? null,
    noteHeight: row.note?.height ?? null,
    noteLineCount: row.note?.lineCount ?? null,
    reasonHeight: row.reason?.height ?? null,
    reasonLineCount: row.reason?.lineCount ?? null,
    noteLines: row.note?.lines?.map((line) => line.text) ?? null,
    reasonLines: row.reason?.lines?.map((line) => line.text) ?? null,
  }));
}

export function evaluateWidth(width: number, measure: StepsMeasure, reference: ReasonLineReference): WidthEvaluation {
  const failures: string[] = [];
  if (measure.rowCount !== 51) failures.push(`固定样本步骤数：期望 51，实测 ${measure.rowCount}`);
  const spaces = measure.tokens;
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const uniqueRounded = (values: number[]) => [...new Set(values.map(round2))];
  const scrollX = measure.viewport.scrollX;
  const rowWidths = uniqueRounded(measure.rows.map((row) => row.width));
  const noteLefts = uniqueRounded(measure.rows.map((row) => (row.note?.left ?? Number.NaN) - scrollX));
  const timeContentLefts = uniqueRounded(measure.rows.map((row) => (row.time?.contentLeft ?? Number.NaN) - scrollX));
  if (rowWidths.length !== 1) failures.push(`51 个步骤行宽必须一致：${rowWidths.join(',')}`);
  if (noteLefts.length !== 1) failures.push(`51 个说明文字起点必须一致：${noteLefts.join(',')}`);
  if (timeContentLefts.length !== 1) failures.push(`51 个时间文字起点必须一致：${timeContentLefts.join(',')}`);
  const firstRow = measure.rows[0];
  if (measure.result.present && firstRow) {
    const baselineResultPad = width <= 380 ? spaces.space2 : width <= 720 ? spaces.space3 : spaces.space4;
    const baselineStepPad = width <= 720 ? spaces.space3 : spaces.space4;
    const baselineGap = spaces.space3;
    const expectedRowWidth = measure.result.width - measure.result.borderLeft - measure.result.borderRight - baselineResultPad * 2 - firstRow.liBorderLeft;
    const expectedTimeTextLeft =
      measure.result.x - scrollX + measure.result.borderLeft + baselineResultPad + firstRow.liBorderLeft + baselineStepPad + BASELINE_STEP_ICON_WIDTH + baselineGap;
    const expectedNoteLeft = expectedTimeTextLeft + BASELINE_STEP_TIME_WIDTH + baselineGap;
    nearFailure(failures, rowWidths[0] ?? 0, expectedRowWidth, 0.8, '步骤行可用宽度必须恢复主干预算');
    nearFailure(failures, timeContentLefts[0] ?? 0, expectedTimeTextLeft, 0.8, '时间文字起点必须保持主干位置');
    nearFailure(failures, noteLefts[0] ?? 0, expectedNoteLeft, 0.8, '说明文字起点必须保持主干位置');
  } else {
    failures.push('结果步骤区必须存在');
  }

  const narrowWidths = [375, 379, 380, 381, 389, 390];
  const sensitive = width === 360 ? [3, 50] : narrowWidths.includes(width) ? [26, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39] : [];
  for (const index of sensitive) {
    const row = measure.rows[index - 1];
    nearFailure(failures, row?.height ?? 0, 44, 0.35, `第 ${index} 步不得因宽度缩减额外换行`);
    nearFailure(failures, row?.note?.height ?? 0, 24.75, 0.35, `第 ${index} 步说明必须保持一行`);
  }
  if (narrowWidths.includes(width)) {
    for (const index of [27, 28]) {
      const row = measure.rows[index - 1];
      nearFailure(failures, row?.height ?? 0, 72.55 + reference.firstLineEnvironmentDelta, 0.35, `第 ${index} 步卡点行不得额外换行`);
      nearFailure(failures, row?.note?.height ?? 0, 24.75, 0.35, `第 ${index} 步说明必须保持一行`);
    }
  }
  const contributingFirstReasonLines = width <= 720 ? FIRST_REASON_LINE_STEPS.length : MULTIPLE_REASON_LINE_STEPS.length;
  const expectedTotal = EXPECTED_TOTALS.get(width) ?? 0;
  const environmentAdjustedTotal = expectedTotal + contributingFirstReasonLines * reference.firstLineEnvironmentDelta;
  nearFailure(failures, measure.totalHeight, environmentAdjustedTotal, 1, '51 行累计高度必须保持主干结构');
  return {
    width,
    expectedTotal,
    contributingFirstReasonLines,
    environmentAdjustedTotal,
    totalHeight: measure.totalHeight,
    totalDeltaFromEnvironmentAdjusted: measure.totalHeight - environmentAdjustedTotal,
    failures,
    stability: { stable: false, frames: 0, signatures: [] },
    rowSummaries: rowSummaries(measure),
    measure,
  };
}

async function collectBrowserEnvironment(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => ({
    language: navigator.language,
    languages: [...navigator.languages],
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    theme: document.documentElement.dataset.theme ?? '',
    themePreference: document.documentElement.dataset.themePreference ?? '',
    viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
    fontsStatus: document.fonts.status,
    fontsSize: document.fonts.size,
  }));
}

export async function measureSubject(
  browser: Browser,
  subject: { key: string; expectation: 'positive' | 'negative'; directory: string },
): Promise<SubjectResult> {
  const site = await serveStaticSite(subject.directory);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light', locale: 'en-US' });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  try {
    await page.goto(`${site.url}#/sandbox?${FIXED_SAMPLE}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('.cbo-result .tl-step').length === 51, undefined, { timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    const initialStability = await waitForStableSteps(page);
    const reference = await measureReasonLineReference(page);
    const fonts = await collectPlatformFonts(page);
    const environment = await collectBrowserEnvironment(page);
    const widths: WidthEvaluation[] = [];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width <= 720 ? 844 : 900 });
      const stability = await waitForStableSteps(page);
      const measure = await measureSteps(page, EXACT_TEXT_WIDTHS.has(width));
      const evaluated = evaluateWidth(width, measure, reference);
      evaluated.stability = stability;
      if (!initialStability.stable) evaluated.failures.push(`初始布局在 16 帧内未稳定：frames=${initialStability.frames}`);
      if (!stability.stable) evaluated.failures.push(`布局在 16 帧内未稳定：frames=${stability.frames}`);
      widths.push(evaluated);
    }
    return {
      ...subject,
      url: site.url,
      browserVersion: browser.version(),
      environment,
      reference,
      fonts,
      widths,
      failures: widths.flatMap((item) => item.failures.map((failure) => `${item.width}px ${failure}`)),
      consoleErrors,
      pageErrors,
    };
  } catch (error) {
    return {
      ...subject,
      url: site.url,
      browserVersion: browser.version(),
      environment: {},
      reference: { plainLineHeight: 0, iconLineHeight: 0, firstLineEnvironmentDelta: 0 },
      fonts: {},
      widths: [],
      failures: [],
      consoleErrors,
      pageErrors,
      harnessError: error instanceof Error ? error.stack ?? error.message : String(error),
    };
  } finally {
    await context.close().catch(() => undefined);
    await site.close();
  }
}

function lineTexts(lines: { text: string }[] | undefined): string[] {
  return lines?.map((line) => line.text) ?? [];
}

export function compareReleaseGeometry(before: SubjectResult, after: SubjectResult): { mismatchCount: number; firstMismatches: string[] } {
  const mismatches: string[] = [];
  const same = (a: number, b: number) => Math.abs(a - b) < 0.000001;
  for (const left of before.widths) {
    const right = after.widths.find((item) => item.width === left.width);
    if (!right) {
      mismatches.push(`${left.width}px missing in second subject`);
      continue;
    }
    if (!same(left.totalHeight, right.totalHeight)) mismatches.push(`${left.width}px total ${left.totalHeight} != ${right.totalHeight}`);
    for (const [index, row] of left.measure.rows.entries()) {
      const other = right.measure.rows[index];
      if (!other) {
        mismatches.push(`${left.width}px step ${index + 1} missing in second subject`);
        continue;
      }
      const step = index + 1;
      if (!same(row.height, other.height)) mismatches.push(`${left.width}px step ${step} height ${row.height} != ${other.height}`);
      if (!same(row.width, other.width)) mismatches.push(`${left.width}px step ${step} width ${row.width} != ${other.width}`);
      if (row.note?.lineCount !== other.note?.lineCount) mismatches.push(`${left.width}px step ${step} note lines ${row.note?.lineCount} != ${other.note?.lineCount}`);
      if (row.reason?.lineCount !== other.reason?.lineCount) mismatches.push(`${left.width}px step ${step} reason lines ${row.reason?.lineCount} != ${other.reason?.lineCount}`);
      if (!same(row.time?.contentLeft ?? Number.NaN, other.time?.contentLeft ?? Number.NaN)) mismatches.push(`${left.width}px step ${step} time left differs`);
      if (!same(row.note?.left ?? Number.NaN, other.note?.left ?? Number.NaN)) mismatches.push(`${left.width}px step ${step} note left differs`);
      const leftNoteText = lineTexts(row.note?.lines).join('\n');
      const rightNoteText = lineTexts(other.note?.lines).join('\n');
      if (leftNoteText !== rightNoteText) mismatches.push(`${left.width}px step ${step} note line text differs`);
      const leftReasonText = lineTexts(row.reason?.lines).join('\n');
      const rightReasonText = lineTexts(other.reason?.lines).join('\n');
      if (leftReasonText !== rightReasonText) mismatches.push(`${left.width}px step ${step} reason line text differs`);
      if (mismatches.length >= 200) return { mismatchCount: mismatches.length, firstMismatches: mismatches.slice(0, 40) };
    }
  }
  return { mismatchCount: mismatches.length, firstMismatches: mismatches.slice(0, 40) };
}

export function summarizeNegativeEvidence(result: SubjectResult): NegativeEvidenceSummary {
  const failures = result.failures;
  const rowWidthFailures = failures.filter((failure) => failure.includes('步骤行可用宽度'));
  const wrappingFailures = failures.filter(
    (failure) => failure.includes('说明必须保持一行') || failure.includes('不得因宽度缩减额外换行') || failure.includes('卡点行不得额外换行'),
  );
  const totalHeightFailures = failures.filter((failure) => failure.includes('累计高度'));
  const rowSpecificFailures = failures.filter((failure) => /第 \d+ 步/.test(failure));
  const stableAllWidths = result.widths.length === WIDTHS.length && result.widths.every((item) => item.stability.stable);
  const loadHarnessClean = !result.harnessError && result.consoleErrors.length === 0 && result.pageErrors.length === 0 && result.widths.every((item) => item.measure.rowCount === 51);
  return {
    failureCount: failures.length,
    rowWidthFailureCount: rowWidthFailures.length,
    wrappingFailureCount: wrappingFailures.length,
    totalHeightFailureCount: totalHeightFailures.length,
    rowSpecificFailures: rowSpecificFailures.slice(0, 40),
    firstFailures: failures.slice(0, 40),
    loadHarnessClean,
    stableAllWidths,
    validGeometryNegative: loadHarnessClean && stableAllWidths && (rowWidthFailures.length > 0 || wrappingFailures.length > 0),
  };
}

export function writeJson(file: string, value: unknown): string {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  writeFileSync(file, text);
  return sha256Text(text);
}
