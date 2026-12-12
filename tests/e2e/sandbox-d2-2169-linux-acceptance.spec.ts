import { expect, test, type Browser } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { D2_RELEASES, collectHostEnvironment, prepareRelease, type PreparedRelease } from './sandboxD22169Artifacts';
import {
  CANDIDATE_COMMIT,
  CANDIDATE_D2_SPEC_SHA256,
  COUNTEREXAMPLE_COMMIT,
  PRODUCTION_OUTPUT_STEPS,
  TYPECHECK_EVIDENCE,
  runPreparedBuildStep,
  verifyPreparedCommitBuild,
  compareReleaseGeometry,
  measureSubject,
  prepareCommitSource,
  sha256File,
  sha256Text,
  summarizeNegativeEvidence,
  writeJson,
  type BuiltCommit,
  type PreparedCommit,
  type SubjectResult,
} from './sandboxD22169LinuxAcceptance';

const ROOT = process.env.D22169_LINUX_ACCEPTANCE_ROOT ?? join(tmpdir(), 'aoe2-2169-linux-acceptance');
const D2_SPEC = 'tests/e2e/sandbox-d2-2146.spec.ts';
const D2_TITLE = 'D2-2 结果总览带三时代、成功态、键盘步骤与完整复制/PK URL';

interface ProbeState {
  hostEnvironment?: unknown;
  probeFileSha256?: Record<string, string>;
  releases: Partial<Record<'v0.208.1' | 'v0.208.2', PreparedRelease>>;
  candidateSource?: PreparedCommit;
  candidateBuild?: BuiltCommit;
  counterexampleSource?: PreparedCommit;
  counterexampleBuild?: BuiltCommit;
  measurements: Record<string, SubjectResult>;
  measurementSha256: Record<string, string>;
}

const state: ProbeState = { releases: {}, measurements: {}, measurementSha256: {} };

function writeStateJson(name: string, value: unknown): void {
  mkdirSync(ROOT, { recursive: true });
  writeJson(join(ROOT, name), value);
}

async function measureAndStore(browser: Browser, key: string, expectation: 'positive' | 'negative', directory: string): Promise<void> {
  const result = await measureSubject(browser, { key, expectation, directory });
  state.measurements[key] = result;
  state.measurementSha256[key] = writeJson(join(ROOT, `measure-${key}.json`), result);
}

test.describe.serial('D2-2 Linux acceptance evidence probe (#2169 temporary)', () => {
  test('核验冻结输入、脚本哈希与非敏感环境', async () => {
    if (!ROOT.includes('aoe2-2169-linux-acceptance')) throw new Error(`refusing unexpected scratch root: ${ROOT}`);
    rmSync(ROOT, { recursive: true, force: true });
    mkdirSync(ROOT, { recursive: true });
    const specSha256 = sha256File(D2_SPEC);
    const probeFiles = [
      'tests/e2e/sandbox-d2-2169-linux-acceptance.spec.ts',
      'tests/e2e/sandboxD22169LinuxAcceptance.ts',
      'tests/e2e/sandboxD22169Artifacts.ts',
      'tests/e2e/sandboxD22169Measure.ts',
    ];
    const probeFileSha256 = Object.fromEntries(probeFiles.map((file) => [file, sha256File(file)]));
    state.probeFileSha256 = probeFileSha256;
    state.hostEnvironment = collectHostEnvironment();
    writeStateJson('00-input-environment.json', {
      frozenCandidateCommit: CANDIDATE_COMMIT,
      frozenCounterexampleCommit: COUNTEREXAMPLE_COMMIT,
      originalD2Spec: { file: D2_SPEC, title: D2_TITLE, sha256: specSha256, expectedSha256: CANDIDATE_D2_SPEC_SHA256 },
      probeFileSha256,
      hostEnvironment: state.hostEnvironment,
      typecheckEvidence: TYPECHECK_EVIDENCE,
      scratchRoot: ROOT,
    });
    expect(specSha256).toBe(CANDIDATE_D2_SPEC_SHA256);
  });

  test('准备 v0.208.1 正式 ZIP 并核验固定 SHA', async () => {
    const release = D2_RELEASES.find((item) => item.key === 'v0.208.1');
    if (!release) throw new Error('v0.208.1 release spec missing');
    state.releases['v0.208.1'] = prepareRelease(release, join(ROOT, 'releases'));
    writeStateJson('01-release-v0.208.1.json', state.releases['v0.208.1']);
  });

  test('准备 v0.208.2 正式 ZIP 并核验固定 SHA', async () => {
    const release = D2_RELEASES.find((item) => item.key === 'v0.208.2');
    if (!release) throw new Error('v0.208.2 release spec missing');
    state.releases['v0.208.2'] = prepareRelease(release, join(ROOT, 'releases'));
    writeStateJson('02-release-v0.208.2.json', state.releases['v0.208.2']);
  });

  test('取得冻结候选精确提交源码', async () => {
    state.candidateSource = prepareCommitSource(
      { key: 'candidate-4e74ab41', commit: CANDIDATE_COMMIT, shortCommit: '4e74ab4', expectedVersion: '0.210.0', expectedTree: 'f9be32cc914e7b4bbaba38c9d017c1a7226488af' },
      join(ROOT, 'candidate-src'),
      resolve('node_modules'),
    );
    writeStateJson('03-candidate-source.json', state.candidateSource);
  });

  for (const step of PRODUCTION_OUTPUT_STEPS) {
    test(`构建冻结候选生产产物步骤 ${step.key}`, async () => {
      if (!state.candidateSource) throw new Error('candidate source missing');
      runPreparedBuildStep(state.candidateSource, step.key);
    });
  }

  test('核验冻结候选生产产物身份', async () => {
    if (!state.candidateSource) throw new Error('candidate source missing');
    state.candidateBuild = verifyPreparedCommitBuild(state.candidateSource);
    writeStateJson('04-candidate-build.json', state.candidateBuild);
  });

  test('取得旧反例精确提交源码', async () => {
    state.counterexampleSource = prepareCommitSource(
      { key: 'counterexample-2980bbe', commit: COUNTEREXAMPLE_COMMIT, shortCommit: '2980bbe', expectedVersion: '0.207.0', expectedTree: '145d300dc6dae12cddaa7f3e3b841c44ab347b10' },
      join(ROOT, 'counterexample-src'),
      resolve('node_modules'),
    );
    writeStateJson('05-counterexample-source.json', state.counterexampleSource);
  });

  test('核验两提交独立类型检查证据边界', async () => {
    if (!state.candidateSource || !state.counterexampleSource) throw new Error('typecheck evidence sources missing');
    const boundary = {
      typecheckEvidence: TYPECHECK_EVIDENCE,
      candidate: {
        head: state.candidateSource.head,
        tree: state.candidateSource.tree,
        tsconfigSha256: state.candidateSource.tsconfigSha256,
        tsconfigNoEmit: state.candidateSource.tsconfigNoEmit,
      },
      counterexample: {
        head: state.counterexampleSource.head,
        tree: state.counterexampleSource.tree,
        tsconfigSha256: state.counterexampleSource.tsconfigSha256,
        tsconfigNoEmit: state.counterexampleSource.tsconfigNoEmit,
      },
    };
    writeStateJson('05b-typecheck-evidence-boundary.json', boundary);
    expect(boundary.candidate.tree).toBe(TYPECHECK_EVIDENCE.candidate.tree);
    expect(boundary.counterexample.tree).toBe(TYPECHECK_EVIDENCE.counterexample.tree);
    expect(boundary.candidate.tsconfigNoEmit).toBe(true);
    expect(boundary.counterexample.tsconfigNoEmit).toBe(true);
  });

  for (const step of PRODUCTION_OUTPUT_STEPS) {
    test(`构建旧反例生产产物步骤 ${step.key}`, async () => {
      if (!state.counterexampleSource) throw new Error('counterexample source missing');
      runPreparedBuildStep(state.counterexampleSource, step.key);
    });
  }

  test('核验旧反例生产产物身份', async () => {
    if (!state.counterexampleSource) throw new Error('counterexample source missing');
    state.counterexampleBuild = verifyPreparedCommitBuild(state.counterexampleSource);
    writeStateJson('06-counterexample-build.json', state.counterexampleBuild);
  });

  test('干净上下文测量 v0.208.1 几何契约', async ({ browser }) => {
    const release = state.releases['v0.208.1'];
    if (!release) throw new Error('v0.208.1 release missing');
    await measureAndStore(browser, 'v0.208.1', 'positive', release.directory);
  });

  test('干净上下文测量 v0.208.2 几何契约', async ({ browser }) => {
    const release = state.releases['v0.208.2'];
    if (!release) throw new Error('v0.208.2 release missing');
    await measureAndStore(browser, 'v0.208.2', 'positive', release.directory);
  });

  test('干净上下文测量冻结候选生产构建几何契约', async ({ browser }) => {
    if (!state.candidateBuild) throw new Error('candidate build missing');
    await measureAndStore(browser, 'candidate-4e74ab41', 'positive', state.candidateBuild.distDirectory);
  });

  test('干净上下文测量旧反例生产构建负对照', async ({ browser }) => {
    if (!state.counterexampleBuild) throw new Error('counterexample build missing');
    await measureAndStore(browser, 'counterexample-2980bbe', 'negative', state.counterexampleBuild.distDirectory);
  });

  test('汇总逐行证据、正负判定并输出可还原 gzip 日志', async ({ browser }, testInfo) => {
    const v1 = state.measurements['v0.208.1'];
    const v2 = state.measurements['v0.208.2'];
    const candidate = state.measurements['candidate-4e74ab41'];
    const counterexample = state.measurements['counterexample-2980bbe'];
    if (!v1 || !v2 || !candidate || !counterexample) throw new Error('one or more measurements missing');
    const releaseComparison = compareReleaseGeometry(v1, v2);
    const negativeEvidence = summarizeNegativeEvidence(counterexample);
    const positiveKeys = ['v0.208.1', 'v0.208.2', 'candidate-4e74ab41'] as const;
    const positiveSummaries = Object.fromEntries(
      positiveKeys.map((key) => {
        const result = state.measurements[key];
        return [
          key,
          {
            failureCount: result.failures.length,
            firstFailures: result.failures.slice(0, 20),
            harnessError: result.harnessError ?? null,
            consoleErrors: result.consoleErrors,
            pageErrors: result.pageErrors,
            reference: result.reference,
            totals: result.widths.map((width) => ({
              width: width.width,
              totalHeight: width.totalHeight,
              environmentAdjustedTotal: width.environmentAdjustedTotal,
              delta: width.totalDeltaFromEnvironmentAdjusted,
              failureCount: width.failures.length,
            })),
          },
        ];
      }),
    );
    const payload = {
      schema: 'sandbox-d2-2169-linux-acceptance-v1',
      generatedAt: new Date().toISOString(),
      purpose: 'one-off Linux evidence only; not part of the implementation PR or regular regression',
      frozen: {
        implementationPr: 2173,
        candidateCommit: CANDIDATE_COMMIT,
        counterexampleCommit: COUNTEREXAMPLE_COMMIT,
        originalD2Spec: { file: D2_SPEC, title: D2_TITLE, sha256: sha256File(D2_SPEC), expectedSha256: CANDIDATE_D2_SPEC_SHA256 },
        originalD2Command: 'npx playwright test --reporter=line --shard=<actual shard>/6 (ordinary full.yml execution; this probe does not wrap or alter it)',
        coordinatorFrozenFullRun: '48987342378',
        typecheckEvidence: TYPECHECK_EVIDENCE,
      },
      boundaries: {
        v0_208_1ModernUiAssertionsApplicable: false,
        v0_208_1Reason: 'v0.208.1 predates the new D2 result-header UI, so only the shared read-only geometry contract is applied to it',
        noProductWorkflowDependencyOrPrChange: true,
        noSecretEnvironmentDump: true,
        localMacCalibrationIsNotLinuxAcceptance: true,
      },
      hostEnvironment: state.hostEnvironment,
      probeBrowserVersion: browser.version(),
      probeFileSha256: state.probeFileSha256,
      inputs: {
        releases: state.releases,
        candidateSource: state.candidateSource,
        candidateBuild: state.candidateBuild,
        counterexampleSource: state.counterexampleSource,
        counterexampleBuild: state.counterexampleBuild,
      },
      results: state.measurements,
      measurementSha256: state.measurementSha256,
      positiveSummaries,
      releaseComparison,
      negativeEvidence,
      verdicts: {
        positivesPassGeometryContract: positiveKeys.every((key) => state.measurements[key].failures.length === 0),
        positivesCleanLoad: positiveKeys.every((key) => !state.measurements[key].harnessError && state.measurements[key].consoleErrors.length === 0 && state.measurements[key].pageErrors.length === 0),
        releaseVersionsGeometricallyIdentical: releaseComparison.mismatchCount === 0,
        counterexampleValidGeometryNegative: negativeEvidence.validGeometryNegative,
      },
    };
    const payloadText = `${JSON.stringify(payload, null, 2)}\n`;
    const payloadPath = join(ROOT, 'linux-acceptance-payload.json');
    writeFileSync(payloadPath, payloadText);
    const compressed = gzipSync(payloadText, { level: 9 });
    const gzipSha256 = createHash('sha256').update(compressed).digest('hex');
    const rawSha256 = sha256Text(payloadText);
    await testInfo.attach('sandbox-d2-2169-linux-acceptance.json.gz', { body: compressed, contentType: 'application/gzip' });
    const chunkSize = 6000;
    const encoded = compressed.toString('base64');
    const chunks = Math.ceil(encoded.length / chunkSize);
    console.log(`D22169_LINUX_ACCEPTANCE_BEGIN rawSha256=${rawSha256} gzipSha256=${gzipSha256} rawBytes=${Buffer.byteLength(payloadText)} gzipBytes=${compressed.length} chunks=${chunks}`);
    for (let index = 0; index < chunks; index++) {
      console.log(`D22169_LINUX_ACCEPTANCE_CHUNK ${index + 1}/${chunks} ${encoded.slice(index * chunkSize, (index + 1) * chunkSize)}`);
    }
    console.log('D22169_LINUX_ACCEPTANCE_END');
    writeStateJson('99-payload-meta.json', { payloadPath, rawSha256, gzipSha256, rawBytes: Buffer.byteLength(payloadText), gzipBytes: compressed.length, chunks });

    expect(positiveSummaries['v0.208.1'].failureCount, 'v0.208.1 positive geometry failures').toBe(0);
    expect(positiveSummaries['v0.208.2'].failureCount, 'v0.208.2 positive geometry failures').toBe(0);
    expect(positiveSummaries['candidate-4e74ab41'].failureCount, 'candidate positive geometry failures').toBe(0);
    expect(releaseComparison.mismatchCount, `two release versions differ: ${releaseComparison.firstMismatches.join(' | ')}`).toBe(0);
    expect(negativeEvidence.failureCount, 'counterexample must fail').toBeGreaterThan(0);
    expect(negativeEvidence.validGeometryNegative, `counterexample negative evidence invalid: ${negativeEvidence.firstFailures.join(' | ')}`).toBe(true);
    for (const result of [v1, v2, candidate, counterexample]) {
      expect(result.harnessError ?? '', `${result.key} harness/load error`).toBe('');
      expect(result.consoleErrors, `${result.key} console errors`).toEqual([]);
      expect(result.pageErrors, `${result.key} page errors`).toEqual([]);
    }
  });
});
