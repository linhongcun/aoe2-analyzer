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

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const sourceFile = () => readJson<Sim2dValidationScenariosFile>(join(ROOT, SIM2D_SCENARIOS_PATH));
const dataSources = () => readJson<DataSourcesPinFile>(join(ROOT, 'data/sources/data_sources.json'));
const sha256File = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const byId = <T extends { id: string }>(items: readonly T[], id: string): T => {
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new Error(`missing fixture scenario ${id}`);
  return item;
};

interface Fixture { file: Sim2dValidationScenariosFile; ctx: ValidationContext; executions: ScenarioExecution[]; report: Sim2dValidationBaselineFile }
let fixturePromise: Promise<Fixture> | undefined;
const fixture = (): Promise<Fixture> =>
  (fixturePromise ??= (async () => {
    const file = sourceFile();
    const ctx = await loadValidationContext(ROOT);
    const staticProblems = [...validateScenarioSchemas(file), ...validateScenarioSemantics(file, ctx.dataSources)];
    if (staticProblems.length) throw new Error(`fixture static validation failed: ${JSON.stringify(staticProblems.slice(0, 3))}`);
    const { executions, problems } = executeAllScenarios(file, ctx);
    if (problems.length) throw new Error(`fixture execution validation failed: ${JSON.stringify(problems.slice(0, 3))}`);
    return { file, ctx, executions, report: buildValidationReport(file, executions, SHA40) };
  })());

const stat = (min: number, median: number, mean: number, max: number): StatRange => ({ min, median, mean, max });
const validStat = stat(1, 2, 2, 3);
const protocolAllTrue = { gameBuild: true, civAgeTechs: true, unitCounts: true, formationAndEnv: true, initialGap: true, commandAndMicro: true, noThirdPartyInterference: true } as const;
const validMetrics = (): ClientMetrics => ({
  aWinRate: 0.6, bWinRate: 0.4, durationSec: validStat, aAlive: validStat, bAlive: validStat, aHp: validStat, bHp: validStat,
  meleeContactSec: validStat, firstFireAtASec: validStat, firstFireAtBSec: validStat, firstRangedHitAtASec: validStat,
  firstRangedHitAtBSec: validStat, returnFireAtSec: validStat, openingVolleys: validStat, enemyEliminatedSec: validStat,
});
const comparableObservation = (replicates: number, evidenceRef = 'observations/client-notes.json'): ClientObservation => ({
  status: 'comparable', reasonZh: '测试用机审溯源样本', gameBuild: 188329, sourceKind: 'scenario-editor-recording', replicates,
  provenance: { observer: 'tester', recordedAt: '2026-12-15', evidenceRef }, protocolMatch: { ...protocolAllTrue }, metrics: validMetrics(),
});
const withObservation = (id: string, observation: ClientObservation): Sim2dValidationScenariosFile => {
  const copy = structuredClone(sourceFile());
  byId(copy.scenarios, id).clientObservation = observation;
  return copy;
};
const semanticProblems = (file: Sim2dValidationScenariosFile) => validateScenarioSemantics(file, dataSources());
const makeTempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sim2d-validation-'));
  mkdirSync(join(root, 'data/sources'), { recursive: true });
  mkdirSync(join(root, 'data/reports'), { recursive: true });
  copyFileSync(join(ROOT, SIM2D_SCENARIOS_PATH), join(root, SIM2D_SCENARIOS_PATH));
  copyFileSync(join(ROOT, 'data/sources/data_sources.json'), join(root, 'data/sources/data_sources.json'));
  return root;
};
const walkFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walkFiles(join(dir, entry.name)) : [join(dir, entry.name)]));

beforeAll(async () => { await fixture(); }, 30000);

describe('sim2d validation scenario source and strict schemas', () => {
  it('contains frozen twelve-id matrix, matching pins, canonical URLs & schema compliance', async () => {
    const file = sourceFile();
    const ds = dataSources();
    const compiler = createSchemaCompiler();
    expect([
      file.scenarios.map((s) => s.id), new Set(file.scenarios.map((s) => s.id)).size,
      [file.patchBuild, file.defaultSeed, file.batchRuns], file.minReplicatesPolicy,
      file.dataSourcePins.datSha256, file.dataSourcePins.aoe2techtreeCommit, file.dataSourcePins.halfonCommit,
      validateScenarioSchemas(file), semanticProblems(file),
      compiler.getSchema(`${SCHEMA_ID_BASE}sim2d-validation-scenarios.json`)?.(file),
      compiler.getSchema(`${SCHEMA_ID_BASE}sim2d-validation-baseline.json`)?.(readJson(join(ROOT, SIM2D_BASELINE_PATH))),
    ]).toEqual([
      REQUIRED_SCENARIO_IDS, 12, [188329, 188329, 10], { normal: 5, high: 10 },
      ds.sources?.dat?.sha256, ds.sources?.aoe2techtree?.commit, ds.sources?.halfon?.commit, [], [], true, true,
    ]);

    const { executions } = await fixture();
    for (const ex of executions) {
      const sc = ex.compiled.scenario;
      expect([sc.referenceUrl, [...sc.config.expectedSpecialMechs].sort()], sc.id).toEqual([ex.compiled.referenceUrl, [...ex.compiled.activeSpecialMechs].sort()]);
      expect(sc.clientProtocol.initialGapTiles, sc.id).toBeCloseTo(ex.compiled.initialGapTiles, 8);
    }
  });

  it('rejects illegal buildings, missing/unknown fields, tampered URLs & aggregate accuracy keys', async () => {
    const { ctx, report } = await fixture();
    const illegal = structuredClone(sourceFile());
    byId(illegal.scenarios, 'D4').config.a.buildings![0]!.bid = 99999 as never;
    const missing = structuredClone(sourceFile()) as unknown as { scenarios: { titleZh?: string }[] };
    delete missing.scenarios[0]!.titleZh;
    const tampered = structuredClone(sourceFile());
    const d1 = byId(tampered.scenarios, 'D1');
    d1.referenceUrl = d1.referenceUrl.replace('el=b', 'el=a');
    const badSource = Object.assign(structuredClone(sourceFile()) as unknown as Record<string, unknown>, { unexpected: true });
    const badReport = Object.assign(structuredClone(report) as unknown as Record<string, unknown>, { overallAccuracy: 99 });
    expect([
      validateScenarioSchemas(illegal).length > 0, validateScenarioSchemas(missing).length > 0,
      executionProblems([runScenario(ctx, d1)]).some((p) => p.path.includes('referenceUrl')),
      validateBaselineSchema(report), validateScenarioSchemas(badSource).length > 0, validateBaselineSchema(badReport).length > 0,
    ]).toEqual([true, true, true, [], true, true]);
  });

  it('keeps the implementation pure repository TypeScript within the frozen line budget', () => {
    for (const file of ['scripts/sim2d_validation_types.ts', 'scripts/sim2d_validation_runner.ts', 'scripts/sim2d_validation_lib.ts', 'scripts/sim2d_validation.ts', 'tests/unit/sim2dValidation.test.ts']) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      expect([text.split('\n').length <= 500, /#[0-9]{3,}/.test(text), /from ['"]react|document\.|window\./.test(text)], file).toEqual([true, false, false]);
    }
    const offenders = walkFiles(join(ROOT, 'src')).filter((f) => /\.tsx?$/.test(f) && (readFileSync(f, 'utf8').includes('sim2d_validation_scenarios') || readFileSync(f, 'utf8').includes('sim2d-validation-baseline')));
    const pkg = readJson<{ scripts: Record<string, string> }>(join(ROOT, 'package.json'));
    expect([
      offenders, existsSync(join(ROOT, 'tests/unit/releaseAndCiPipeline.test.ts')),
      pkg.scripts['sim2d:validate'], pkg.scripts['sim2d:validate:check'], pkg.scripts['sim2d:validate:update'],
    ]).toEqual([
      [], true, 'vite-node scripts/sim2d_validation.ts --compare', 'vite-node scripts/sim2d_validation.ts --check', 'vite-node scripts/sim2d_validation.ts --update-baseline',
    ]);
  });
});

describe('client observation four-state admission gates', () => {
  it('marks initial scenarios missing, accepts well-formed four-state samples & rejects schema/semantic violations', async () => {
    const file = sourceFile();
    expect(file.scenarios.map((s) => s.clientObservation.status)).toEqual(Array(12).fill('missing-client-sample'));
    for (const s of file.scenarios) {
      if (s.clientObservation.status !== 'missing-client-sample') throw new Error('expected missing');
      expect([s.clientObservation.unverifiedLabelZh, s.clientObservation.metrics, s.clientObservation.provenance]).toEqual(['未核实 / 未标定', null, null]);
    }

    const mismatch = Object.assign(structuredClone(comparableObservation(1)), {
      status: 'condition-mismatch', unverifiedLabelZh: '条件不匹配', gameBuild: 185872,
      sourceKind: 'third-party-simulator', mismatchReasons: ['第三方模拟器不是 DE 188329 客户端实测'],
    }) as ClientObservation;
    const insufficient = Object.assign(structuredClone(comparableObservation(4)), { status: 'insufficient-replicates', unverifiedLabelZh: '样本不足，不作标定结论' }) as ClientObservation;
    for (const f of [withObservation('B1', comparableObservation(5)), withObservation('A1', comparableObservation(10)), withObservation('B1', mismatch), withObservation('B1', insufficient)]) {
      expect([validateScenarioSchemas(f), semanticProblems(f)]).toEqual([[], []]);
    }

    const extra = Object.assign(comparableObservation(5), { unverifiedLabelZh: '多余标签', mismatchReasons: ['多余原因'] });
    const badProtocol = comparableObservation(5);
    if (badProtocol.status === 'comparable') badProtocol.protocolMatch.initialGap = false;
    const fabMissing = Object.assign(structuredClone(byId(sourceFile().scenarios, 'B1').clientObservation), { metrics: validMetrics() });
    const premature = withObservation('B1', Object.assign(structuredClone(comparableObservation(5)), { status: 'insufficient-replicates', unverifiedLabelZh: '未核实 / 未标定' }) as ClientObservation);
    const badRange = comparableObservation(5);
    if (badRange.status === 'comparable' && badRange.metrics) badRange.metrics.durationSec = stat(10, 9, 11, 12);
    const badRate = comparableObservation(5);
    if (badRate.status === 'comparable' && badRate.metrics) Object.assign(badRate.metrics, { aWinRate: 0.8, bWinRate: 0.8 });
    expect([
      validateScenarioSchemas(withObservation('B1', extra)).length > 0,
      validateScenarioSchemas(withObservation('B1', comparableObservation(4))).length > 0,
      validateScenarioSchemas(withObservation('A1', comparableObservation(9))).length > 0,
      validateScenarioSchemas(withObservation('B1', badProtocol)).length > 0,
      validateScenarioSchemas(withObservation('B1', fabMissing)).length > 0,
      validateScenarioSchemas(premature), semanticProblems(premature).some((p) => p.path.includes('replicates')),
      semanticProblems(withObservation('B1', badRange)).some((p) => p.path.includes('durationSec')),
      semanticProblems(withObservation('B1', badRate)).some((p) => p.message.includes('胜率')),
    ]).toEqual([true, true, true, true, true, [], true, true, true]);

    const { executions, report } = await fixture();
    const model = byId(executions.map((e) => e.model), 'B1');
    const deltas = computeClientDeltas(byId(withObservation('B1', comparableObservation(5)).scenarios, 'B1'), model);
    const comparableReport = structuredClone(report);
    Object.assign(byId(comparableReport.scenarios, 'B1').comparison, { observationStatus: 'comparable', deltas });
    const text = formatCompareReport(comparableReport, [], true);
    expect([deltas?.durationSec.model, deltas?.durationSec.clientRange, (deltas?.openingVolleys?.model ?? 0) > 0, Object.keys(deltas ?? {}).includes('overallAccuracy'), text.includes('client-deltas'), text.includes('durationSec')]).toEqual([
      model.batch.duration.mean, [1, 3], true, false, true, true,
    ]);
  });

  it.each([
    ['wrong build', (o: ClientObservation) => Object.assign(o, { gameBuild: 185872 })],
    ['third-party-simulator', (o: ClientObservation) => Object.assign(o, { sourceKind: 'third-party-simulator' })],
    ['map-only-replay', (o: ClientObservation) => Object.assign(o, { sourceKind: 'map-only-replay' })],
    ['missing provenance', (o: ClientObservation) => { delete (o as { provenance?: unknown }).provenance; }],
    ['binary .aoe2record', (o: ClientObservation) => o.status === 'comparable' && o.provenance && Object.assign(o.provenance, { evidenceRef: 'foo.aoe2record' })],
    ['binary .mp4', (o: ClientObservation) => o.status === 'comparable' && o.provenance && Object.assign(o.provenance, { evidenceRef: 'bar.mp4' })],
    ['binary .png', (o: ClientObservation) => o.status === 'comparable' && o.provenance && Object.assign(o.provenance, { evidenceRef: 'baz.png' })],
  ] as const)('rejects disallowed observation: %s', (_label, mutate) => {
    const obs = comparableObservation(5);
    mutate(obs);
    const f = withObservation('B1', obs);
    expect(validateScenarioSchemas(f).length > 0 || semanticProblems(f).length > 0).toBe(true);
  });
});

describe('twelve-scenario execution matrix, baseline drift detector & CLI mode contracts', () => {
  it('matches deterministic/stochastic contracts, pinned outcomes, timing evidence, row-order invariance & metadata', async () => {
    const { file, ctx, executions, report } = await fixture();
    for (const ex of executions) {
      const [id, single, batch] = [ex.compiled.scenario.id, ex.model.singleRun, ex.model.batch];
      expect([ex.hookZeroPerturb, single.deterministic, batch.deterministic, batch.requestedRuns], id).toEqual([true, single.stochasticRolls === 0, single.deterministic, 10]);
      if (DETERMINISTIC.includes(id)) expect([single.stochasticRolls, batch.runs], id).toEqual([0, 1]);
      else expect([STOCHASTIC.includes(id), single.stochasticRolls > 0, batch.runs], id).toEqual([true, true, 10]);
    }
    for (const [id, status, winner, duration] of [['A1', 'win', 'a', 19.5], ['A2', 'win', 'b', 23.15], ['B1', 'win', 'b', 16.1], ['C1', 'win', 'a', 8], ['D5', 'win', 'a', 28.5]] as const) {
      const sc = byId(report.scenarios, id);
      expect([sc.singleRun.status, sc.singleRun.winner], id).toEqual([status, winner]);
      expect(sc.singleRun.duration, id).toBeCloseTo(duration, 6);
    }
    const [c1, d4, d5] = ['C1', 'D4', 'D5'].map((id) => byId(report.scenarios, id)) as [ScenarioBaseline, ScenarioBaseline, ScenarioBaseline];
    for (const id of ['B1', 'B2']) {
      const sc = byId(report.scenarios, id);
      const t = sc.singleRun.keyTimes;
      expect([[t.firstFireAtA, t.firstFireAtB, t.firstRangedHitAtA, t.firstRangedHitAtB, t.returnFireAt].every((v) => v !== null), sc.singleRun.opening && typeof sc.singleRun.opening === 'object' ? sc.singleRun.opening.endReason : null], id).toEqual([true, 'return-fire']);
    }
    expect([
      d5.singleRun.enemyEliminatedAt, d5.singleRun.a.alive, d5.singleRun.b.alive, d5.batch.aWins, d5.activeSpecialMechs,
      (d5.singleRun.specialTelemetry?.a.shieldBlocks ?? 0) > 0, (d5.singleRun.specialTelemetry?.a.shieldBlockedDamage ?? 0) > 0,
      c1.singleRun.enemyEliminatedAt, (c1.singleRun.enemyEliminatedAt ?? 99) < c1.singleRun.duration, c1.singleRun.a.friendlyFireDamage > 0, c1.singleRun.a.friendlyFireKills > 0,
      (d4.singleRun.a.buildings?.[0]?.shotsFired ?? 0) > 0, d4.singleRun.a.buildings?.[0]?.garrisonEjected, d4.singleRun.a.buildings?.[0]?.destroyedAt,
      d4.singleRun.enemyEliminatedAt, (d4.singleRun.a.garrison?.[0]?.shotsFired ?? 0) > 0, (d4.singleRun.a.rows[0]?.shotsFired ?? 0) > 0,
      d4.analyticReference.mode, d4.analyticReference.available,
    ]).toEqual([28.5, 12, 0, 10, ['dodge-shield'], true, true, 7.2, true, true, true, true, 10, 55.55, 60.95, true, true, 'unsupported-buildings', false]);

    const original = byId(file.scenarios, 'C2');
    const reordered = structuredClone(original);
    reordered.config.a.rows = [reordered.config.a.rows[1]!, reordered.config.a.rows[2]!, reordered.config.a.rows[0]!];
    reordered.config.b.rows = [reordered.config.b.rows[1]!, reordered.config.b.rows[2]!, reordered.config.b.rows[0]!];
    const canon = (s: ScenarioBaseline['singleRun']) => ({ ...s, a: { ...s.a, rows: [...s.a.rows].sort((x, y) => x.uid - y.uid) }, b: { ...s.b, rows: [...s.b.rows].sort((x, y) => x.uid - y.uid) } });
    const nanReport = structuredClone(report);
    nanReport.scenarios[0]!.singleRun.duration = Number.NaN;
    const committedBaseline = readJson<Sim2dValidationBaselineFile>(join(ROOT, SIM2D_BASELINE_PATH));
    expect([
      isDeepStrictEqual(canon(runScenario(ctx, reordered).model.singleRun), canon(runScenario(ctx, original).model.singleRun)),
      validateBaselineSchema(report), report.meta.scenarioCount, report.meta.observationCounts,
      report.meta.calibrated, report.meta.reproduceCommand, JSON.stringify(report).includes('overallAccuracy'),
      validateBaselineSemantics(nanReport, dataSources()).some((p) => p.message.includes('NaN')),
      validateBaselineSchema(committedBaseline), validateBaselineSemantics(committedBaseline, dataSources()),
      diffBaselineReports(committedBaseline, report),
    ]).toEqual([
      true, [], 12, { 'missing-client-sample': 12, 'condition-mismatch': 0, 'insufficient-replicates': 0, comparable: 0 },
      false, 'npm run sim2d:validate:check', false, true, [], [], [],
    ]);
  });

  it('detects drift strictly on status/winner/counts/tolerance while ignoring commit & timestamp metadata', async () => {
    const { report } = await fixture();
    const metaChanged = structuredClone(report);
    Object.assign(metaChanged.meta, { modelCommitSha: '1'.repeat(40), generatedAt: '2027-01-01T00:00:00Z' });
    const tolerant = structuredClone(report);
    tolerant.scenarios[0]!.singleRun.duration += EPS_NUM / 2;
    const drifting = structuredClone(report);
    drifting.scenarios[0]!.singleRun.duration += EPS_NUM * 2;
    const strictChanged = structuredClone(report);
    strictChanged.scenarios[0]!.singleRun.winner = 'b';
    strictChanged.scenarios[0]!.singleRun.a.rows[0]!.shotsFired += 1;
    expect([
      diffBaselineReports(report, metaChanged), diffBaselineReports(report, tolerant),
      diffBaselineReports(report, drifting).map((d) => d.path).includes('scenarios[0].singleRun.duration'),
    ]).toEqual([[], [], true]);
    expect(diffBaselineReports(report, strictChanged).map((d) => d.path)).toEqual(
      expect.arrayContaining(['scenarios[0].singleRun.winner', 'scenarios[0].singleRun.a.rows[0].shotsFired']),
    );
  });

  it('enforces CLI argument errors, missing baseline failure, atomic update, zero-drift check & honest compare', async () => {
    const root = makeTempRoot();
    const sourcePath = join(root, SIM2D_SCENARIOS_PATH);
    const baselinePath = join(root, SIM2D_BASELINE_PATH);
    const tmpFiles = () => readdirSync(join(root, 'data/reports')).filter((f) => f.includes('.tmp.'));
    const beforeHash = sha256File(sourcePath);
    expect([(await runValidationCli(['--bogus'])).code, (await runValidationCli(['--compare', '--check'])).code]).toEqual([2, 2]);

    const absent = await runValidationCli(['--check', '--root', root]);
    expect([absent.code, absent.stderr.includes('基线文件存在'), existsSync(baselinePath), sha256File(sourcePath), tmpFiles()]).toEqual([1, true, false, beforeHash, []]);

    const update = await runValidationCli(['--update-baseline', '--root', root, '--json']);
    expect([
      update.code, update.stderr, JSON.parse(update.stdout).mode, update.stdout.includes('未核实 / 未标定'), /整体准确率|模型准确率/.test(update.stdout),
      existsSync(baselinePath), sha256File(sourcePath), tmpFiles(),
    ]).toEqual([0, '', 'update-baseline', true, false, true, beforeHash, []]);

    const check = await runValidationCli(['--check', '--root', root]);
    expect([check.code, check.stdout.includes('zero drift'), sha256File(sourcePath)]).toEqual([0, true, beforeHash]);

    const metaOnly = readJson<Sim2dValidationBaselineFile>(baselinePath);
    Object.assign(metaOnly.meta, { modelCommitSha: '1'.repeat(40), generatedAt: '2027-01-01T00:00:00Z' });
    writeFileSync(baselinePath, `${JSON.stringify(metaOnly, null, 2)}\n`, 'utf8');
    const metaOnlyCheck = await runValidationCli(['--check', '--root', root]);
    expect([metaOnlyCheck.code, sha256File(sourcePath), tmpFiles()]).toEqual([0, beforeHash, []]);

    const compare = await runValidationCli(['--compare', '--root', root]);
    const compareJson = await runValidationCli(['--compare', '--root', root, '--json']);
    expect([
      compare.code, /missing-client-sample 12\/12[\s\S]*未核实 \/ 未标定/.test(compare.stdout), /整体准确率|overallAccuracy/.test(compare.stdout),
      JSON.parse(compareJson.stdout).mode, compareJson.stdout.includes('未核实 / 未标定'), /整体准确率|模型准确率|overallAccuracy/.test(compareJson.stdout),
      sha256File(sourcePath),
    ]).toEqual([0, true, false, 'compare', true, false, beforeHash]);

    const tampered = readJson<Sim2dValidationBaselineFile>(baselinePath);
    tampered.scenarios[0]!.singleRun.duration += 0.05;
    writeFileSync(baselinePath, `${JSON.stringify(tampered, null, 2)}\n`, 'utf8');
    const drift = await runValidationCli(['--check', '--root', root]);
    const driftCompare = await runValidationCli(['--compare', '--root', root]);
    expect([
      drift.code, drift.stdout.includes('[DRIFT] scenarios[0].singleRun.duration'),
      driftCompare.code, driftCompare.stdout.includes('[DRIFT] scenarios[0].singleRun.duration'),
      sha256File(sourcePath),
    ]).toEqual([1, true, 0, true, beforeHash]);

    const refresh = await runValidationCli(['--update-baseline', '--root', root]);
    const recheck = await runValidationCli(['--check', '--root', root]);
    expect([refresh.code, recheck.code, sha256File(sourcePath), tmpFiles()]).toEqual([0, 0, beforeHash, []]);
  }, 30000);
});
