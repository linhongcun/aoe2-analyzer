import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSchemaCompiler, SCHEMA_ID_BASE } from '../../scripts/content-schema.mjs';
import { runValidationCli } from '../../scripts/sim2d_validation';
import {
  buildValidationReport, computeClientDeltas, diffBaselineReports, executeAllScenarios, formatCompareReport,
  validateBaselineSchema, validateBaselineSemantics, validateScenarioSchemas, validateScenarioSemantics,
} from '../../scripts/sim2d_validation_lib';
import {
  executionProblems, loadValidationContext, runScenario,
  type DataSourcesPinFile, type ScenarioExecution, type ValidationContext,
} from '../../scripts/sim2d_validation_runner';
import {
  EPS_NUM, REQUIRED_SCENARIO_IDS, SIM2D_BASELINE_PATH, SIM2D_SCENARIOS_PATH,
  type ClientMetrics, type ClientObservation, type ScenarioBaseline,
  type Sim2dValidationBaselineFile, type Sim2dValidationScenariosFile, type StatRange,
} from '../../scripts/sim2d_validation_types';

const ROOT = process.cwd();
const SHA40 = '0'.repeat(40);
const DETERMINISTIC = ['A1', 'A2', 'C1', 'D1', 'D3'];
const STOCHASTIC = ['B1', 'B2', 'B3', 'C2', 'D2', 'D4', 'D5'];

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function sourceFile(): Sim2dValidationScenariosFile {
  return readJson(join(ROOT, SIM2D_SCENARIOS_PATH));
}

function dataSources(): DataSourcesPinFile {
  return readJson(join(ROOT, 'data/sources/data_sources.json'));
}

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

interface Fixture {
  file: Sim2dValidationScenariosFile;
  ctx: ValidationContext;
  executions: ScenarioExecution[];
  report: Sim2dValidationBaselineFile;
}

let fixturePromise: Promise<Fixture> | undefined;
function fixture(): Promise<Fixture> {
  fixturePromise ??= (async () => {
    const file = sourceFile();
    const ctx = await loadValidationContext(ROOT);
    const staticProblems = [...validateScenarioSchemas(file), ...validateScenarioSemantics(file, ctx.dataSources)];
    if (staticProblems.length) throw new Error(`fixture static validation failed: ${JSON.stringify(staticProblems.slice(0, 3))}`);
    const { executions, problems } = executeAllScenarios(file, ctx);
    if (problems.length) throw new Error(`fixture execution validation failed: ${JSON.stringify(problems.slice(0, 3))}`);
    return { file, ctx, executions, report: buildValidationReport(file, executions, SHA40) };
  })();
  return fixturePromise;
}

function byId<T extends { id: string }>(items: readonly T[], id: string): T {
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new Error(`missing fixture scenario ${id}`);
  return item;
}

const stat = (min: number, median: number, mean: number, max: number): StatRange => ({ min, median, mean, max });
const validStat = stat(1, 2, 2, 3);
const protocolAllTrue = {
  gameBuild: true, civAgeTechs: true, unitCounts: true, formationAndEnv: true, initialGap: true, commandAndMicro: true, noThirdPartyInterference: true,
} as const;

function validMetrics(): ClientMetrics {
  return {
    aWinRate: 0.6, bWinRate: 0.4, durationSec: validStat, aAlive: validStat, bAlive: validStat, aHp: validStat, bHp: validStat,
    meleeContactSec: validStat, firstFireAtASec: validStat, firstFireAtBSec: validStat, firstRangedHitAtASec: validStat,
    firstRangedHitAtBSec: validStat, returnFireAtSec: validStat, openingVolleys: validStat, enemyEliminatedSec: validStat,
  };
}

function comparableObservation(replicates: number, evidenceRef = 'observations/client-notes.json'): ClientObservation {
  return {
    status: 'comparable', reasonZh: '测试用机审溯源样本', gameBuild: 188329,
    sourceKind: 'scenario-editor-recording', replicates,
    provenance: { observer: 'tester', recordedAt: '2026-12-15', evidenceRef },
    protocolMatch: { ...protocolAllTrue }, metrics: validMetrics(),
  };
}

function withObservation(id: string, observation: ClientObservation): Sim2dValidationScenariosFile {
  const copy = structuredClone(sourceFile());
  byId(copy.scenarios, id).clientObservation = observation;
  return copy;
}

function semanticProblems(file: Sim2dValidationScenariosFile) {
  return validateScenarioSemantics(file, dataSources());
}

beforeAll(async () => {
  await fixture();
}, 30000);

function makeTempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sim2d-validation-'));
  mkdirSync(join(root, 'data/sources'), { recursive: true });
  mkdirSync(join(root, 'data/reports'), { recursive: true });
  copyFileSync(join(ROOT, SIM2D_SCENARIOS_PATH), join(root, SIM2D_SCENARIOS_PATH));
  copyFileSync(join(ROOT, 'data/sources/data_sources.json'), join(root, 'data/sources/data_sources.json'));
  return root;
}

function walkFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(path) : [path];
  });
}

describe('sim2d validation scenario source and strict schemas', () => {
  it('contains exactly the frozen twelve-id matrix with matching source pins', () => {
    const file = sourceFile();
    expect(file.scenarios.map((scenario) => scenario.id)).toEqual(REQUIRED_SCENARIO_IDS);
    expect(new Set(file.scenarios.map((scenario) => scenario.id)).size).toBe(12);
    expect([file.patchBuild, file.defaultSeed, file.batchRuns]).toEqual([188329, 188329, 10]);
    expect(file.minReplicatesPolicy).toEqual({ normal: 5, high: 10 });
    expect(file.dataSourcePins.datSha256).toBe(dataSources().sources?.dat?.sha256);
    expect(file.dataSourcePins.aoe2techtreeCommit).toBe(dataSources().sources?.aoe2techtree?.commit);
    expect(file.dataSourcePins.halfonCommit).toBe(dataSources().sources?.halfon?.commit);
    expect(validateScenarioSchemas(file)).toEqual([]);
    expect(semanticProblems(file)).toEqual([]);
    const compiler = createSchemaCompiler();
    expect(compiler.getSchema(`${SCHEMA_ID_BASE}sim2d-validation-scenarios.json`)?.(file)).toBe(true);
    expect(compiler.getSchema(`${SCHEMA_ID_BASE}sim2d-validation-baseline.json`)?.(readJson(join(ROOT, SIM2D_BASELINE_PATH)))).toBe(true);
  });

  it('keeps every reference URL canonical and consistent with the compiled config', async () => {
    const { executions } = await fixture();
    for (const execution of executions) {
      const scenario = execution.compiled.scenario;
      expect(scenario.referenceUrl, scenario.id).toBe(execution.compiled.referenceUrl);
      expect(scenario.clientProtocol.initialGapTiles, scenario.id).toBeCloseTo(execution.compiled.initialGapTiles, 8);
      expect([...scenario.config.expectedSpecialMechs].sort(), scenario.id).toEqual([...execution.compiled.activeSpecialMechs].sort());
    }
  });

  it('rejects illegal buildings, missing required fields and tampered URL parameters', async () => {
    const illegal = structuredClone(sourceFile());
    byId(illegal.scenarios, 'D4').config.a.buildings![0]!.bid = 99999 as never;
    expect(validateScenarioSchemas(illegal).length).toBeGreaterThan(0);
    const missing = structuredClone(sourceFile()) as unknown as { scenarios: { titleZh?: string }[] };
    delete missing.scenarios[0]!.titleZh;
    expect(validateScenarioSchemas(missing).length).toBeGreaterThan(0);

    const tampered = structuredClone(sourceFile());
    const d1 = byId(tampered.scenarios, 'D1');
    d1.referenceUrl = d1.referenceUrl.replace('el=b', 'el=a');
    const { ctx } = await fixture();
    const execution = runScenario(ctx, d1);
    expect(executionProblems([execution]).some((problem) => problem.path.includes('referenceUrl'))).toBe(true);
  });

  it('rejects unknown fields and physically rejects aggregate accuracy-style keys', async () => {
    const { report } = await fixture();
    expect(validateBaselineSchema(report)).toEqual([]);
    const badSource = structuredClone(sourceFile()) as unknown as Record<string, unknown>;
    badSource.unexpected = true;
    expect(validateScenarioSchemas(badSource).length).toBeGreaterThan(0);
    const badReport = structuredClone(report) as unknown as Record<string, unknown>;
    badReport.overallAccuracy = 99;
    expect(validateBaselineSchema(badReport).length).toBeGreaterThan(0);
  });

  it('keeps the implementation pure repository TypeScript within the frozen line budget', () => {
    const files = [
      'scripts/sim2d_validation_types.ts', 'scripts/sim2d_validation_runner.ts', 'scripts/sim2d_validation_lib.ts',
      'scripts/sim2d_validation.ts', 'tests/unit/sim2dValidation.test.ts',
    ];
    for (const file of files) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      expect(text.split('\n').length, file).toBeLessThanOrEqual(500);
      expect(text, file).not.toMatch(/#[0-9]{3,}/);
      expect(text, file).not.toMatch(/from ['"]react|document\.|window\./);
    }
    const offenders = walkFiles(join(ROOT, 'src'))
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => {
        const text = readFileSync(file, 'utf8');
        return text.includes('sim2d_validation_scenarios') || text.includes('sim2d-validation-baseline');
      });
    expect(offenders).toEqual([]);
    expect(existsSync(join(ROOT, 'tests/unit/releaseAndCiPipeline.test.ts'))).toBe(true);
    const pkg = readJson<{ scripts: Record<string, string> }>(join(ROOT, 'package.json'));
    expect(pkg.scripts['sim2d:validate']).toBe('vite-node scripts/sim2d_validation.ts --compare');
    expect(pkg.scripts['sim2d:validate:check']).toBe('vite-node scripts/sim2d_validation.ts --check');
    expect(pkg.scripts['sim2d:validate:update']).toBe('vite-node scripts/sim2d_validation.ts --update-baseline');
  });
});

describe('client observation four-state admission gates', () => {
  it('marks all initial scenarios missing without fabricating client measurements', () => {
    const file = sourceFile();
    expect(file.scenarios.map((scenario) => scenario.clientObservation.status)).toEqual(Array(12).fill('missing-client-sample'));
    for (const scenario of file.scenarios) {
      if (scenario.clientObservation.status !== 'missing-client-sample') throw new Error('initial observation must be missing');
      expect(scenario.clientObservation.unverifiedLabelZh).toBe('未核实 / 未标定');
      expect(scenario.clientObservation.metrics).toBeNull(); expect(scenario.clientObservation.provenance).toBeNull();
    }
  });

  it('accepts well-formed comparable, mismatch, insufficient and date-only control samples', () => {
    const normal = withObservation('B1', comparableObservation(5));
    expect(validateScenarioSchemas(normal)).toEqual([]);
    expect(semanticProblems(normal)).toEqual([]);
    const high = withObservation('A1', comparableObservation(10));
    expect(validateScenarioSchemas(high)).toEqual([]);
    expect(semanticProblems(high)).toEqual([]);

    const mismatch = structuredClone(comparableObservation(1)) as ClientObservation;
    Object.assign(mismatch, {
      status: 'condition-mismatch', unverifiedLabelZh: '条件不匹配', gameBuild: 185872,
      sourceKind: 'third-party-simulator', mismatchReasons: ['第三方模拟器不是 DE 188329 客户端实测'],
    });
    const mismatchFile = withObservation('B1', mismatch);
    expect(validateScenarioSchemas(mismatchFile)).toEqual([]);
    expect(semanticProblems(mismatchFile)).toEqual([]);

    const insufficient = structuredClone(comparableObservation(4)) as ClientObservation;
    Object.assign(insufficient, { status: 'insufficient-replicates', unverifiedLabelZh: '样本不足，不作标定结论' });
    const insufficientFile = withObservation('B1', insufficient);
    expect(validateScenarioSchemas(insufficientFile)).toEqual([]);
    expect(semanticProblems(insufficientFile)).toEqual([]);
    const extra = comparableObservation(5);
    Object.assign(extra, { unverifiedLabelZh: '多余标签', mismatchReasons: ['多余原因'] });
    expect(validateScenarioSchemas(withObservation('B1', extra)).length).toBeGreaterThan(0);
  });

  it('schema rejects low replicate counts for normal and high-sensitivity comparable samples', () => {
    expect(validateScenarioSchemas(withObservation('B1', comparableObservation(4))).length).toBeGreaterThan(0);
    expect(validateScenarioSchemas(withObservation('A1', comparableObservation(9))).length).toBeGreaterThan(0);
  });

  it('schema rejects protocol mismatch and fabricated measurements in missing state', () => {
    const badProtocol = comparableObservation(5);
    if (badProtocol.status === 'comparable') badProtocol.protocolMatch.initialGap = false;
    expect(validateScenarioSchemas(withObservation('B1', badProtocol)).length).toBeGreaterThan(0);
    const missing = structuredClone(byId(sourceFile().scenarios, 'B1').clientObservation);
    (missing as { metrics?: unknown }).metrics = validMetrics();
    const file = structuredClone(sourceFile());
    byId(file.scenarios, 'B1').clientObservation = missing;
    expect(validateScenarioSchemas(file).length).toBeGreaterThan(0);
  });

  it('semantic gates reject binary evidence, premature insufficient state, bad ranges and impossible win rates', () => {
    const insufficient = structuredClone(comparableObservation(5)) as ClientObservation;
    Object.assign(insufficient, { status: 'insufficient-replicates', unverifiedLabelZh: '未核实 / 未标定' });
    const premature = withObservation('B1', insufficient);
    expect(validateScenarioSchemas(premature)).toEqual([]);
    expect(semanticProblems(premature).some((problem) => problem.path.includes('replicates'))).toBe(true);

    const badRangeObs = comparableObservation(5);
    if (badRangeObs.status === 'comparable' && badRangeObs.metrics) badRangeObs.metrics.durationSec = stat(10, 9, 11, 12);
    expect(semanticProblems(withObservation('B1', badRangeObs)).some((problem) => problem.path.includes('durationSec'))).toBe(true);

    const badRateObs = comparableObservation(5);
    if (badRateObs.status === 'comparable' && badRateObs.metrics) Object.assign(badRateObs.metrics, { aWinRate: 0.8, bWinRate: 0.8 });
    expect(semanticProblems(withObservation('B1', badRateObs)).some((problem) => problem.message.includes('胜率'))).toBe(true);
  });

  it('rejects wrong builds, disallowed sources and incomplete or binary provenance', () => {
    const rejected = (mutate: (observation: ClientObservation) => void) => {
      const observation = comparableObservation(5);
      mutate(observation);
      const file = withObservation('B1', observation);
      return validateScenarioSchemas(file).length > 0 || semanticProblems(file).length > 0;
    };
    expect(rejected((observation) => Object.assign(observation, { gameBuild: 185872 }))).toBe(true);
    expect(rejected((observation) => Object.assign(observation, { sourceKind: 'third-party-simulator' }))).toBe(true);
    expect(rejected((observation) => Object.assign(observation, { sourceKind: 'map-only-replay' }))).toBe(true);
    expect(rejected((observation) => delete (observation as { provenance?: unknown }).provenance)).toBe(true);
    for (const evidenceRef of ['foo.aoe2record', 'bar.mp4', 'baz.png']) {
      expect(rejected((observation) => observation.status === 'comparable' && observation.provenance ? Object.assign(observation.provenance, { evidenceRef }) : undefined)).toBe(true);
    }
  });

  it('computes per-metric comparable deltas without any aggregate score', async () => {
    const { executions } = await fixture();
    const model = byId(executions.map((execution) => execution.model), 'B1');
    const scenario = byId(withObservation('B1', comparableObservation(5)).scenarios, 'B1');
    const deltas = computeClientDeltas(scenario, model);
    expect(deltas).not.toBeNull();
    expect(deltas?.durationSec.model).toBe(model.batch.duration.mean);
    expect(deltas?.durationSec.clientRange).toEqual([1, 3]);
    expect(deltas?.openingVolleys?.model).toBeGreaterThan(0);
    expect(Object.keys(deltas ?? {})).not.toContain('overallAccuracy');
    const { report } = await fixture();
    const comparableReport = structuredClone(report);
    const target = byId(comparableReport.scenarios, 'B1');
    target.comparison.observationStatus = 'comparable';
    target.comparison.deltas = deltas;
    const text = formatCompareReport(comparableReport, [], true);
    expect(text).toContain('client-deltas');
    expect(text).toContain('durationSec');
  });
});

describe('twelve-scenario execution matrix and baseline report', () => {
  it('matches deterministic and stochastic batch short-circuit contracts', async () => {
    const { executions } = await fixture();
    for (const execution of executions) {
      const id = execution.compiled.scenario.id;
      const single = execution.model.singleRun;
      const batch = execution.model.batch;
      expect(execution.hookZeroPerturb, id).toBe(true);
      expect(single.deterministic, id).toBe(single.stochasticRolls === 0);
      expect(batch.deterministic, id).toBe(single.deterministic);
      expect(batch.requestedRuns, id).toBe(10);
      if (DETERMINISTIC.includes(id)) {
        expect(single.stochasticRolls, id).toBe(0);
        expect(batch.runs, id).toBe(1);
      } else {
        expect(STOCHASTIC, id).toContain(id);
        expect(single.stochasticRolls, id).toBeGreaterThan(0);
        expect(batch.runs, id).toBe(10);
      }
    }
  });

  it('pins representative final-engine outcomes including nullable timeout state', async () => {
    const { report } = await fixture();
    const expected: Record<string, ['win' | 'timeout', 'a' | 'b' | null, number]> = {
      A1: ['win', 'a', 23.55], A2: ['win', 'b', 28.45], B1: ['win', 'b', 16.1],
      C1: ['win', 'a', 8], D5: ['timeout', null, 69.5],
    };
    for (const [id, [status, winner, duration]] of Object.entries(expected)) {
      const scenario = byId(report.scenarios, id);
      expect(scenario.singleRun.status, id).toBe(status);
      expect(scenario.singleRun.winner, id).toBe(winner);
      expect(scenario.singleRun.duration, id).toBeCloseTo(duration, 6);
    }
    const d5 = byId(report.scenarios, 'D5');
    expect(d5.singleRun.enemyEliminatedAt).toBeNull();
    expect(d5.batch.aWins).toBe(10);
    expect(d5.activeSpecialMechs).toEqual(['dodge-shield']); expect(d5.singleRun.specialTelemetry?.a.shieldBlocks).toBeGreaterThan(0);
  });

  it('preserves opening, friendly-fire, elimination and building timing evidence', async () => {
    const { report } = await fixture();
    const c1 = byId(report.scenarios, 'C1');
    expect(c1.singleRun.enemyEliminatedAt).toBe(7);
    expect(c1.singleRun.enemyEliminatedAt!).toBeLessThan(c1.singleRun.duration);
    expect(c1.singleRun.a.friendlyFireDamage).toBeGreaterThan(0);
    expect(c1.singleRun.a.friendlyFireKills).toBeGreaterThan(0);

    for (const id of ['B1', 'B2']) {
      const scenario = byId(report.scenarios, id);
      const times = scenario.singleRun.keyTimes;
      expect([times.firstFireAtA, times.firstFireAtB, times.firstRangedHitAtA, times.firstRangedHitAtB, times.returnFireAt].every((value) => value !== null), id).toBe(true);
      expect(scenario.singleRun.opening && typeof scenario.singleRun.opening === 'object' ? scenario.singleRun.opening.endReason : null, id).toBe('return-fire');
    }

    const d4 = byId(report.scenarios, 'D4');
    const castle = d4.singleRun.a.buildings?.[0];
    expect(castle?.shotsFired).toBeGreaterThan(0);
    expect(castle?.garrisonEjected).toBe(10);
    expect(castle?.destroyedAt).toBe(57);
    expect(d4.singleRun.enemyEliminatedAt).toBe(61.9);
    expect(d4.singleRun.a.garrison?.[0]?.shotsFired).toBeGreaterThan(0);
    expect(d4.singleRun.a.rows[0]?.shotsFired).toBeGreaterThan(0);
    expect(d4.analyticReference.mode).toBe('unsupported-buildings');
    expect(d4.analyticReference.available).toBe(false);
  });

  it('keeps mixed cross-class row-order physics invariant after canonical row normalization', async () => {
    const { file, ctx } = await fixture();
    const original = byId(file.scenarios, 'C2');
    const reordered = structuredClone(original);
    reordered.config.a.rows = [reordered.config.a.rows[1]!, reordered.config.a.rows[2]!, reordered.config.a.rows[0]!];
    reordered.config.b.rows = [reordered.config.b.rows[1]!, reordered.config.b.rows[2]!, reordered.config.b.rows[0]!];
    const canonical = (single: ScenarioBaseline['singleRun']) => ({
      ...single,
      a: { ...single.a, rows: [...single.a.rows].sort((x, y) => x.uid - y.uid) },
      b: { ...single.b, rows: [...single.b.rows].sort((x, y) => x.uid - y.uid) },
    });
    const before = canonical(runScenario(ctx, original).model.singleRun);
    const after = canonical(runScenario(ctx, reordered).model.singleRun);
    expect(isDeepStrictEqual(after, before)).toBe(true);
  });

  it('builds schema-valid report metadata with honest uncalibrated observation counts', async () => {
    const { report } = await fixture();
    expect(validateBaselineSchema(report)).toEqual([]);
    expect(report.meta.scenarioCount).toBe(12);
    expect(report.meta.observationCounts).toEqual({ 'missing-client-sample': 12, 'condition-mismatch': 0, 'insufficient-replicates': 0, comparable: 0 });
    expect(report.meta.calibrated).toBe(false);
    expect(report.meta.reproduceCommand).toBe('npm run sim2d:validate:check');
    expect(JSON.stringify(report)).not.toContain('overallAccuracy');
    const nanReport = structuredClone(report);
    nanReport.scenarios[0]!.singleRun.duration = Number.NaN;
    expect(validateBaselineSemantics(nanReport, dataSources()).some((problem) => problem.message.includes('NaN'))).toBe(true);
  });
});

describe('baseline drift detector', () => {
  it('ignores only commit and timestamp metadata', async () => {
    const { report } = await fixture();
    const changed = structuredClone(report);
    changed.meta.modelCommitSha = '1'.repeat(40);
    changed.meta.generatedAt = '2027-01-01T00:00:00Z';
    expect(diffBaselineReports(report, changed)).toEqual([]);
  });

  it('applies numeric tolerance only where contract allows it', async () => {
    const { report } = await fixture();
    const tolerant = structuredClone(report);
    tolerant.scenarios[0]!.singleRun.duration += EPS_NUM / 2;
    expect(diffBaselineReports(report, tolerant)).toEqual([]);
    const drifting = structuredClone(report);
    drifting.scenarios[0]!.singleRun.duration += EPS_NUM * 2;
    const paths = diffBaselineReports(report, drifting).map((drift) => drift.path);
    expect(paths).toContain('scenarios[0].singleRun.duration');
  });

  it('keeps status, winner and count fields strict', async () => {
    const { report } = await fixture();
    const changed = structuredClone(report);
    changed.scenarios[0]!.singleRun.winner = 'b';
    changed.scenarios[0]!.singleRun.a.rows[0]!.shotsFired += 1;
    const drifts = diffBaselineReports(report, changed);
    expect(drifts.map((drift) => drift.path)).toEqual(expect.arrayContaining(['scenarios[0].singleRun.winner', 'scenarios[0].singleRun.a.rows[0].shotsFired']));
  });
});

describe('CLI mode contracts', () => {
  it('returns exit code 2 for unknown or mutually exclusive arguments without running simulations', async () => {
    expect((await runValidationCli(['--bogus'])).code).toBe(2);
    expect((await runValidationCli(['--compare', '--check'])).code).toBe(2);
  });

  it('fails check cleanly when the baseline is absent', async () => {
    const root = makeTempRoot();
    const result = await runValidationCli(['--check', '--root', root]);
    expect(result.code).toBe(1); expect(result.stderr).toContain('基线文件存在');
    expect(existsSync(join(root, SIM2D_BASELINE_PATH))).toBe(false);
  });

  it('updates atomically, preserves source bytes, checks with zero drift and compares honestly', async () => {
    const root = makeTempRoot();
    const sourcePath = join(root, SIM2D_SCENARIOS_PATH);
    const beforeHash = sha256File(sourcePath);
    const update = await runValidationCli(['--update-baseline', '--root', root, '--json']);
    expect(update.code).toBe(0); expect(update.stderr).toBe('');
    expect(JSON.parse(update.stdout).mode).toBe('update-baseline');
    expect(update.stdout).toContain('未核实 / 未标定');
    expect(update.stdout).not.toMatch(/整体准确率|模型准确率/);
    expect(existsSync(join(root, SIM2D_BASELINE_PATH))).toBe(true);
    expect(sha256File(sourcePath)).toBe(beforeHash);
    expect(readdirSync(join(root, 'data/reports')).filter((file) => file.includes('.tmp.'))).toEqual([]);

    const check = await runValidationCli(['--check', '--root', root]);
    expect(check.code).toBe(0);
    expect(check.stdout).toContain('zero drift');
    expect(sha256File(sourcePath)).toBe(beforeHash);

    const metaOnly = readJson<Sim2dValidationBaselineFile>(join(root, SIM2D_BASELINE_PATH));
    Object.assign(metaOnly.meta, { modelCommitSha: '1'.repeat(40), generatedAt: '2027-01-01T00:00:00Z' });
    writeFileSync(join(root, SIM2D_BASELINE_PATH), `${JSON.stringify(metaOnly, null, 2)}\n`, 'utf8');
    expect((await runValidationCli(['--check', '--root', root])).code).toBe(0);

    const compare = await runValidationCli(['--compare', '--root', root]);
    expect(compare.code).toBe(0);
    expect(compare.stdout).toMatch(/missing-client-sample 12\/12[\s\S]*未核实 \/ 未标定/);
    expect(compare.stdout).not.toContain('整体准确率');
    expect(compare.stdout).not.toContain('overallAccuracy');
    const compareJson = await runValidationCli(['--compare', '--root', root, '--json']);
    expect(JSON.parse(compareJson.stdout).mode).toBe('compare');
    expect(compareJson.stdout).toContain('未核实 / 未标定');
    expect(compareJson.stdout).not.toMatch(/整体准确率|模型准确率|overallAccuracy/);

    const tampered = readJson<Sim2dValidationBaselineFile>(join(root, SIM2D_BASELINE_PATH));
    tampered.scenarios[0]!.singleRun.duration += 0.05;
    writeFileSync(join(root, SIM2D_BASELINE_PATH), `${JSON.stringify(tampered, null, 2)}\n`, 'utf8');
    const drift = await runValidationCli(['--check', '--root', root]);
    expect(drift.code).toBe(1); expect(drift.stdout).toContain('[DRIFT] scenarios[0].singleRun.duration');
    const driftCompare = await runValidationCli(['--compare', '--root', root]);
    expect(driftCompare.code).toBe(0); expect(driftCompare.stdout).toContain('[DRIFT] scenarios[0].singleRun.duration');
    expect(sha256File(sourcePath)).toBe(beforeHash);

    const refresh = await runValidationCli(['--update-baseline', '--root', root]);
    expect(refresh.code).toBe(0);
    expect((await runValidationCli(['--check', '--root', root])).code).toBe(0);
    expect(sha256File(sourcePath)).toBe(beforeHash);
  }, 30000);
});
