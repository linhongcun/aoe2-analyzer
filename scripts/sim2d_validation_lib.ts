import { createSchemaCompiler } from './content-schema.mjs';
import { SIM2D_ENGINE_VERSION } from '../src/domain/sim2d/index';
import {
  BINARY_EVIDENCE_RE,
  EPS_NUM,
  OBSERVATION_STATUS_LABELS,
  REQUIRED_SCENARIO_IDS,
  SIM2D_BASELINE_SCHEMA_ID,
  SIM2D_SCENARIOS_SCHEMA_ID,
  SIM2D_VALIDATE_COMMAND,
  type BaselineDrift,
  type ClientMetrics,
  type ComparisonDeltas,
  type MetricDelta,
  type ScenarioBaseline,
  type Sim2dValidationBaselineFile,
  type Sim2dValidationScenario,
  type Sim2dValidationScenariosFile,
  type StatRange,
  type ValidationProblem,
} from './sim2d_validation_types';
import {
  executionProblems,
  round6,
  runScenario,
  type DataSourcesPinFile,
  type ScenarioExecution,
  type ValidationContext,
} from './sim2d_validation_runner';

let schemaCompiler: ReturnType<typeof createSchemaCompiler> | undefined;
function compiler() {
  schemaCompiler ??= createSchemaCompiler();
  return schemaCompiler;
}

export function validateJsonSchema(data: unknown, schemaId: string, label: string): ValidationProblem[] {
  const validate = compiler().getSchema(schemaId);
  if (!validate) return [{ path: label, message: `Schema 未登记：${schemaId}` }];
  if (validate(data)) return [];
  return (validate.errors ?? []).map((error) => ({
    path: `${label}${error.instancePath || '/'}`,
    message: `${error.keyword ?? 'schema'}: ${error.message ?? 'JSON 结构无效'}`,
  }));
}

export function validateScenarioSchemas(data: unknown): ValidationProblem[] {
  return validateJsonSchema(data, SIM2D_SCENARIOS_SCHEMA_ID, 'scenarios');
}

export function validateBaselineSchema(data: unknown): ValidationProblem[] {
  return validateJsonSchema(data, SIM2D_BASELINE_SCHEMA_ID, 'baseline');
}

function finiteProblems(value: unknown, path = 'report'): ValidationProblem[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [{ path, message: '数值必须是有限 number，禁止 NaN/Infinity' }];
  if (Array.isArray(value)) return value.flatMap((item, index) => finiteProblems(item, `${path}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => finiteProblems(item, path ? `${path}.${key}` : key));
  }
  return [];
}

function pinsFrom(dataSources: DataSourcesPinFile) {
  return {
    build: dataSources.patch?.build,
    datSha256: dataSources.sources?.dat?.sha256,
    aoe2techtreeCommit: dataSources.sources?.aoe2techtree?.commit,
    halfonCommit: dataSources.sources?.halfon?.commit,
  };
}

function statRangeProblems(value: StatRange | null | undefined, path: string): ValidationProblem[] {
  if (value == null) return [];
  const problems: ValidationProblem[] = [];
  for (const key of ['min', 'median', 'mean', 'max'] as const) {
    if (!Number.isFinite(value[key])) problems.push({ path: `${path}/${key}`, message: 'StatRange 必须是有限 number' });
  }
  if (!(value.min <= value.median && value.median <= value.max)) problems.push({ path, message: 'StatRange 必须满足 min <= median <= max' });
  if (!(value.min <= value.mean && value.mean <= value.max)) problems.push({ path, message: 'StatRange 必须满足 min <= mean <= max' });
  return problems;
}

function metricsProblems(metrics: ClientMetrics | null, path: string): ValidationProblem[] {
  if (!metrics) return [];
  const problems: ValidationProblem[] = [];
  for (const key of ['aWinRate', 'bWinRate', 'drawRate'] as const) {
    const value = metrics[key];
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 1)) problems.push({ path: `${path}/${key}`, message: '胜率必须位于 [0,1]' });
  }
  if (metrics.aWinRate + metrics.bWinRate + (metrics.drawRate ?? 0) > 1 + 1e-6) {
    problems.push({ path, message: 'a/b/平局胜率之和不能超过 1' });
  }
  for (const key of ['durationSec', 'aAlive', 'bAlive', 'aHp', 'bHp'] as const) problems.push(...statRangeProblems(metrics[key], `${path}/${key}`));
  for (const key of [
    'meleeContactSec',
    'firstFireAtASec',
    'firstFireAtBSec',
    'firstRangedHitAtASec',
    'firstRangedHitAtBSec',
    'returnFireAtSec',
    'openingVolleys',
    'enemyEliminatedSec',
  ] as const) {
    problems.push(...statRangeProblems(metrics[key], `${path}/${key}`));
  }
  return problems;
}

function observationProblems(scenario: Sim2dValidationScenario, minReplicates: number): ValidationProblem[] {
  const observation = scenario.clientObservation;
  const path = `/scenarios/${scenario.id}/clientObservation`;
  const problems: ValidationProblem[] = [];
  const evidenceRef = observation.provenance?.evidenceRef;
  if (evidenceRef && BINARY_EVIDENCE_RE.test(evidenceRef)) {
    problems.push({ path: `${path}/provenance/evidenceRef`, message: '禁止把二进制录像、视频或截图路径作为客户端观测证据入库' });
  }
  problems.push(...metricsProblems(observation.metrics, `${path}/metrics`));
  if (observation.status === 'comparable') {
    if (observation.replicates < minReplicates) {
      problems.push({ path: `${path}/replicates`, message: `comparable 至少需要 ${minReplicates} 局，当前 ${observation.replicates} 局` });
    }
    if (!observation.protocolMatch || Object.values(observation.protocolMatch).some((value) => value !== true)) {
      problems.push({ path: `${path}/protocolMatch`, message: 'comparable 要求 7 项协议匹配全部为 true' });
    }
  }
  if (observation.status === 'insufficient-replicates' && observation.replicates >= minReplicates) {
    problems.push({ path: `${path}/replicates`, message: `重复局数已满足 ${minReplicates} 局，状态不得停留在 insufficient-replicates` });
  }
  if (observation.status === 'missing-client-sample') {
    const bad = observation.gameBuild !== null || observation.sourceKind !== null || observation.replicates !== 0 || observation.provenance !== null || observation.protocolMatch !== null || observation.metrics !== null;
    if (bad) problems.push({ path, message: 'missing-client-sample 的全部客户端实测槽必须为空' });
  }
  return problems;
}

export function validateScenarioSemantics(file: Sim2dValidationScenariosFile, dataSources: DataSourcesPinFile): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const pins = pinsFrom(dataSources);
  if (pins.build !== file.patchBuild) problems.push({ path: '/patchBuild', message: `补丁版本 ${file.patchBuild} 与 data_sources ${pins.build} 不一致` });
  if (pins.datSha256 !== file.dataSourcePins.datSha256) problems.push({ path: '/dataSourcePins/datSha256', message: '.dat SHA-256 与 data_sources 不一致' });
  if (pins.aoe2techtreeCommit !== file.dataSourcePins.aoe2techtreeCommit) problems.push({ path: '/dataSourcePins/aoe2techtreeCommit', message: 'aoe2techtree 固定提交与 data_sources 不一致' });
  if (pins.halfonCommit !== file.dataSourcePins.halfonCommit) problems.push({ path: '/dataSourcePins/halfonCommit', message: 'halfon 固定提交与 data_sources 不一致' });
  const ids = file.scenarios.map((scenario) => scenario.id);
  if (new Set(ids).size !== ids.length) problems.push({ path: '/scenarios', message: '场景 id 存在重复' });
  const missing = REQUIRED_SCENARIO_IDS.filter((id) => !ids.includes(id));
  const extra = ids.filter((id) => !(REQUIRED_SCENARIO_IDS as readonly string[]).includes(id));
  if (missing.length || extra.length) problems.push({ path: '/scenarios', message: `场景 id 集合不完整，缺少 ${missing.join(',') || '无'}，额外 ${extra.join(',') || '无'}` });
  for (const scenario of file.scenarios) {
    const base = `/scenarios/${scenario.id}`;
    const minReplicates = scenario.phaseSensitivity === 'high' ? file.minReplicatesPolicy.high : file.minReplicatesPolicy.normal;
    problems.push(...observationProblems(scenario, minReplicates));
    if (scenario.config.mode !== 'mix') {
      if (scenario.config.a.rows.length !== 1 || scenario.config.b.rows.length !== 1) problems.push({ path: `${base}/config`, message: '单兵种场景每方必须恰好一行' });
      if (scenario.config.a.buildings?.length || scenario.config.b.buildings?.length) problems.push({ path: `${base}/config`, message: '单兵种场景不得携带建筑' });
    }
    if (scenario.config.mode === 'mix' && !(scenario.config.a.rows.length + scenario.config.b.rows.length + (scenario.config.a.buildings?.length ?? 0) + (scenario.config.b.buildings?.length ?? 0))) {
      problems.push({ path: `${base}/config`, message: '混编场景不能为空' });
    }
  }
  return problems;
}

function metricDelta(model: number | null, client: StatRange | null | undefined): MetricDelta | null {
  if (model === null || client == null) return null;
  return {
    model: round6(model),
    clientMean: client.mean,
    clientMedian: client.median,
    clientRange: [client.min, client.max],
    deltaFromMean: round6(model - client.mean),
    deltaFromMedian: round6(model - client.median),
    withinClientRange: model + EPS_NUM >= client.min && model - EPS_NUM <= client.max,
  };
}

function requiredMetricDelta(model: number, client: StatRange): MetricDelta {
  const delta = metricDelta(model, client);
  if (!delta) throw new Error('comparable 客户端指标缺少必填 StatRange');
  return delta;
}

export function computeClientDeltas(scenario: Sim2dValidationScenario, model: Omit<ScenarioBaseline, 'comparison'>): ComparisonDeltas | null {
  const observation = scenario.clientObservation;
  if (observation.status !== 'comparable') return null;
  const metrics = observation.metrics;
  const single = model.singleRun;
  const batch = model.batch;
  const deterministic = single.deterministic;
  const pick = (singleValue: number, batchValue: number) => (deterministic ? singleValue : batchValue);
  const openingVolleys = single.opening && typeof single.opening === 'object' && 'volleys' in single.opening ? Number(single.opening.volleys) : null;
  return {
    aWinRateDelta: round6(batch.aWinRate - metrics.aWinRate),
    bWinRateDelta: round6(batch.bWinRate - metrics.bWinRate),
    durationSec: requiredMetricDelta(pick(single.duration, batch.duration.mean), metrics.durationSec),
    aAlive: requiredMetricDelta(pick(single.a.alive, batch.aAlive.mean), metrics.aAlive),
    bAlive: requiredMetricDelta(pick(single.b.alive, batch.bAlive.mean), metrics.bAlive),
    aHp: requiredMetricDelta(pick(single.a.hp, batch.aHpMean), metrics.aHp),
    bHp: requiredMetricDelta(pick(single.b.hp, batch.bHpMean), metrics.bHp),
    meleeContactSec: metricDelta(single.keyTimes.meleeContactAt, metrics.meleeContactSec),
    firstFireAtASec: metricDelta(single.keyTimes.firstFireAtA, metrics.firstFireAtASec),
    firstFireAtBSec: metricDelta(single.keyTimes.firstFireAtB, metrics.firstFireAtBSec),
    firstRangedHitAtASec: metricDelta(single.keyTimes.firstRangedHitAtA, metrics.firstRangedHitAtASec),
    firstRangedHitAtBSec: metricDelta(single.keyTimes.firstRangedHitAtB, metrics.firstRangedHitAtBSec),
    returnFireAtSec: metricDelta(single.keyTimes.returnFireAt, metrics.returnFireAtSec),
    openingVolleys: metricDelta(openingVolleys, metrics.openingVolleys),
    enemyEliminatedSec: metricDelta(single.enemyEliminatedAt, metrics.enemyEliminatedSec),
  };
}

export function comparisonFor(scenario: Sim2dValidationScenario, model: Omit<ScenarioBaseline, 'comparison'>): ScenarioBaseline['comparison'] {
  return {
    observationStatus: scenario.clientObservation.status,
    statusLabelZh: scenario.clientObservation.status === 'comparable' ? OBSERVATION_STATUS_LABELS.comparable : scenario.clientObservation.unverifiedLabelZh,
    reasonZh: scenario.clientObservation.reasonZh,
    deltas: computeClientDeltas(scenario, model),
  };
}

function observationCounts(file: Sim2dValidationScenariosFile): Sim2dValidationBaselineFile['meta']['observationCounts'] {
  const counts = { 'missing-client-sample': 0, 'condition-mismatch': 0, 'insufficient-replicates': 0, comparable: 0 };
  for (const scenario of file.scenarios) counts[scenario.clientObservation.status] += 1;
  return counts;
}

function utcSecondsNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function buildValidationReport(
  file: Sim2dValidationScenariosFile,
  executions: readonly ScenarioExecution[],
  modelCommitSha: string,
): Sim2dValidationBaselineFile {
  const counts = observationCounts(file);
  return {
    meta: {
      schemaVersion: 1,
      patchBuild: file.patchBuild,
      datSha256: file.dataSourcePins.datSha256,
      aoe2techtreeCommit: file.dataSourcePins.aoe2techtreeCommit,
      modelCommitSha,
      sim2dEngineVersion: SIM2D_ENGINE_VERSION,
      defaultSeed: file.defaultSeed,
      batchRuns: file.batchRuns,
      generatedAt: utcSecondsNow(),
      reproduceCommand: SIM2D_VALIDATE_COMMAND,
      scenarioCount: file.scenarios.length,
      observationCounts: counts,
      calibrated: counts.comparable === file.scenarios.length && file.scenarios.length > 0,
    },
    scenarios: executions.map((execution) => ({ ...execution.model, comparison: comparisonFor(execution.compiled.scenario, execution.model) })),
  };
}

export function executeAllScenarios(file: Sim2dValidationScenariosFile, ctx: ValidationContext): { executions: ScenarioExecution[]; problems: ValidationProblem[] } {
  const executions = file.scenarios.map((scenario) => runScenario(ctx, scenario));
  return { executions, problems: executionProblems(executions) };
}

export function validateBaselineSemantics(baseline: Sim2dValidationBaselineFile, dataSources: DataSourcesPinFile): ValidationProblem[] {
  const problems: ValidationProblem[] = finiteProblems(baseline, 'baseline');
  const pins = pinsFrom(dataSources);
  if (baseline.meta.datSha256 !== pins.datSha256) problems.push({ path: 'meta.datSha256', message: '基线 .dat SHA-256 与 data_sources 不一致' });
  if (baseline.meta.aoe2techtreeCommit !== pins.aoe2techtreeCommit) problems.push({ path: 'meta.aoe2techtreeCommit', message: '基线 aoe2techtree 固定提交与 data_sources 不一致' });
  const ids = baseline.scenarios.map((scenario) => scenario.id);
  if (ids.join(',') !== REQUIRED_SCENARIO_IDS.join(',')) problems.push({ path: 'scenarios', message: '基线场景 id 顺序或集合不精确' });
  const counts = { 'missing-client-sample': 0, 'condition-mismatch': 0, 'insufficient-replicates': 0, comparable: 0 };
  for (const scenario of baseline.scenarios) counts[scenario.comparison.observationStatus] += 1;
  for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
    if (baseline.meta.observationCounts[key] !== counts[key]) problems.push({ path: `meta.observationCounts.${key}`, message: '观测计数与逐场景 comparison 不一致' });
  }
  const expectedCalibrated = counts.comparable === baseline.meta.scenarioCount && baseline.meta.scenarioCount > 0;
  if (baseline.meta.calibrated !== expectedCalibrated) problems.push({ path: 'meta.calibrated', message: 'calibrated 不变量不成立' });
  for (const scenario of baseline.scenarios) {
    const base = `scenarios[${ids.indexOf(scenario.id)}]`;
    const single = scenario.singleRun;
    const batch = scenario.batch;
    if (single.status === 'win' && (single.winner !== 'a' && single.winner !== 'b')) problems.push({ path: `${base}.singleRun.winner`, message: 'win 状态必须有 a/b 胜者' });
    if ((single.status === 'timeout' || single.status === 'disengaged') && single.winner !== null) problems.push({ path: `${base}.singleRun.winner`, message: 'timeout/disengaged 状态 winner 必须为 null' });
    if ((single.stochasticRolls === 0) !== single.deterministic) problems.push({ path: `${base}.singleRun.deterministic`, message: 'deterministic 必须等于 stochasticRolls === 0' });
    if (batch.deterministic !== single.deterministic || (batch.deterministic ? batch.runs !== 1 : batch.runs !== batch.requestedRuns)) {
      problems.push({ path: `${base}.batch`, message: '批跑确定性短路契约不成立' });
    }
    const expectedDeltas = scenario.comparison.observationStatus === 'comparable';
    if ((scenario.comparison.deltas !== null) !== expectedDeltas) problems.push({ path: `${base}.comparison.deltas`, message: 'comparison.deltas 与观测状态不一致' });
  }
  return problems;
}

function pathChild(path: string, key: string): string {
  const suffix = /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
  return path ? `${path}${suffix}` : key.replace(/^\./, '');
}

function numericTolerance(path: string): boolean {
  const leaf = path.match(/(?:\.|^)([A-Za-z0-9]+)(?:\[\d+\])?$/)?.[1] ?? '';
  if (path.includes('.comparison.deltas.')) return true;
  if (path.includes('.specialTelemetry.')) return true;
  if (path.includes('.keyTimes.')) return true;
  if (path.includes('.opening.')) return leaf !== 'volleys' && leaf !== 'releaseCount';
  if (path.includes('.batch.')) {
    return !['baseSeed', 'requestedRuns', 'runs', 'aWins', 'bWins', 'draws', 'incomplete'].includes(leaf);
  }
  return ['initialGapTiles', 'duration', 'enemyEliminatedAt', 'destroyedAt', 'hp', 'aHp', 'bHp', 'maxHp', 'maxHpTotal', 'lostCostTotal', 'damageDealt', 'friendlyFireDamage'].includes(leaf);
}

const IGNORED_DIFF_PATHS = new Set(['meta.modelCommitSha', 'meta.generatedAt']);

export function diffBaselineReports(baseline: Sim2dValidationBaselineFile, current: Sim2dValidationBaselineFile): BaselineDrift[] {
  const drifts: BaselineDrift[] = [];
  const add = (path: string, before: unknown, after: unknown) => drifts.push({ path, baseline: before, current: after });
  const visit = (before: unknown, after: unknown, path: string) => {
    if (IGNORED_DIFF_PATHS.has(path)) return;
    if (typeof before === 'number' && typeof after === 'number') {
      if (!Number.isFinite(before) || !Number.isFinite(after)) {
        if (!Object.is(before, after)) add(path, before, after);
        return;
      }
      const equal = numericTolerance(path) ? Math.abs(before - after) <= EPS_NUM : Object.is(before, after);
      if (!equal) add(path, before, after);
      return;
    }
    if (before === null || after === null || typeof before !== 'object' || typeof after !== 'object') {
      if (!Object.is(before, after)) add(path, before, after);
      return;
    }
    if (Array.isArray(before) || Array.isArray(after)) {
      if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) {
        add(path, before, after);
        return;
      }
      for (let index = 0; index < before.length; index += 1) visit(before[index], after[index], `${path}[${index}]`);
      return;
    }
    const a = before as Record<string, unknown>;
    const b = after as Record<string, unknown>;
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const child = pathChild(path, key);
      if (!(key in a) || !(key in b)) add(child, a[key], b[key]);
      else visit(a[key], b[key], child);
    }
  };
  visit(baseline, current, '');
  return drifts;
}

function signed(value: number): string {
  return `${value >= 0 ? '+' : ''}${round6(value)}`;
}

export function formatComparableDeltas(deltas: ComparisonDeltas | null): string | null {
  if (!deltas) return null;
  const parts = [`aWinRateDelta=${signed(deltas.aWinRateDelta)}`, `bWinRateDelta=${signed(deltas.bWinRateDelta)}`];
  const metricKeys: (keyof Omit<ComparisonDeltas, 'aWinRateDelta' | 'bWinRateDelta'>)[] = [
    'durationSec', 'aAlive', 'bAlive', 'aHp', 'bHp', 'meleeContactSec', 'firstFireAtASec', 'firstFireAtBSec',
    'firstRangedHitAtASec', 'firstRangedHitAtBSec', 'returnFireAtSec', 'openingVolleys', 'enemyEliminatedSec',
  ];
  for (const key of metricKeys) {
    const delta = deltas[key];
    if (delta) parts.push(`${key}:model=${round6(delta.model)},deltaMean=${signed(delta.deltaFromMean)},range=[${round6(delta.clientRange[0])}..${round6(delta.clientRange[1])}]`);
  }
  return parts.join(' ');
}

function scalar(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'number') return String(round6(value));
  if (typeof value === 'string' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

export function formatProblems(problems: readonly ValidationProblem[]): string[] {
  return problems.map((problem) => `[FAIL] ${problem.path}: ${problem.message}`);
}

export function formatDrifts(drifts: readonly BaselineDrift[]): string[] {
  return drifts.map((drift) => `[DRIFT] ${drift.path}: ${scalar(drift.baseline)} -> ${scalar(drift.current)}`);
}

function scenarioBatchLine(scenario: ScenarioBaseline): string {
  const batch = scenario.batch;
  return `batch=runs ${batch.runs}/${batch.requestedRuns} A${batch.aWins}-B${batch.bWins}-D${batch.draws}-I${batch.incomplete} dur[${batch.duration.min}..${batch.duration.max}] mean ${batch.duration.mean}`;
}

export function formatCompareReport(report: Sim2dValidationBaselineFile, drifts: readonly BaselineDrift[], baselinePresent: boolean): string {
  const counts = report.meta.observationCounts;
  const lines = [
    `2D validation compare: ${report.meta.scenarioCount} scenarios, engine=${report.meta.sim2dEngineVersion}, patch=${report.meta.patchBuild}, seed=${report.meta.defaultSeed}, batch=${report.meta.batchRuns}`,
    `observations: missing-client-sample ${counts['missing-client-sample']}/${report.meta.scenarioCount} (${OBSERVATION_STATUS_LABELS['missing-client-sample']}), condition-mismatch ${counts['condition-mismatch']}, insufficient-replicates ${counts['insufficient-replicates']}, comparable ${counts.comparable}`,
    'client evidence policy: no measured client values are fabricated; only machine-checkable provenance can make a scenario comparable.',
  ];
  for (const scenario of report.scenarios) {
    const single = scenario.singleRun;
    lines.push(
      `[RUN] ${scenario.id} ${scenario.category}/${scenario.role}/${scenario.phaseSensitivity} obs=${scenario.comparison.observationStatus} (${scenario.comparison.statusLabelZh}) single=${single.status}/${single.winner ?? 'null'} ${single.duration}s`,
      `      ${scenarioBatchLine(scenario)} gap=${scenario.initialGapTiles} mechs=${scenario.activeSpecialMechs.join('+') || 'none'}`,
      `      analytic=${scenario.analyticReference.mode}/${scenario.analyticReference.available ? `${scenario.analyticReference.winner ?? 'null'} ${scenario.analyticReference.duration ?? 'null'}s` : 'unavailable'}; ${scenario.analyticReference.disclaimerZh}`,
    );
    const deltaText = formatComparableDeltas(scenario.comparison.deltas);
    if (deltaText) lines.push(`      client-deltas: ${deltaText}`);
  }
  if (!baselinePresent) lines.push('[INFO] baseline file is absent; compare mode generated the current report without applying the drift gate.');
  lines.push(...formatDrifts(drifts));
  lines.push(drifts.length ? `[DRIFT] total ${drifts.length} field(s)` : '[OK] drift gate: zero drift');
  return `${lines.join('\n')}\n`;
}

export function formatCheckReport(report: Sim2dValidationBaselineFile, drifts: readonly BaselineDrift[]): string {
  const lines = [
    `2D validation check: ${report.meta.scenarioCount} scenarios, engine=${report.meta.sim2dEngineVersion}, patch=${report.meta.patchBuild}`,
    ...formatDrifts(drifts),
    drifts.length ? `[FAIL] baseline comparison detected ${drifts.length} drift field(s)` : `[OK] baseline comparison passed with zero drift; observations remain explicitly separated by status`,
  ];
  return `${lines.join('\n')}\n`;
}

export { SIM2D_SCENARIOS_SCHEMA_ID, SIM2D_BASELINE_SCHEMA_ID };
