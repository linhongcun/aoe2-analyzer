import { createSchemaCompiler } from './content-schema.mjs';
import { SIM2D_ENGINE_VERSION } from '../src/domain/sim2d/index';
import {
  BINARY_EVIDENCE_RE, EPS_NUM, OBSERVATION_STATUS_LABELS, REQUIRED_SCENARIO_IDS,
  SIM2D_BASELINE_SCHEMA_ID, SIM2D_SCENARIOS_SCHEMA_ID, SIM2D_VALIDATE_COMMAND,
  type BaselineDrift, type ClientMetrics, type ComparisonDeltas, type MetricDelta,
  type ScenarioBaseline, type Sim2dValidationBaselineFile, type Sim2dValidationScenario,
  type Sim2dValidationScenariosFile, type StatRange, type ValidationProblem,
} from './sim2d_validation_types';
import { executionProblems, round6, runScenario, type DataSourcesPinFile, type ScenarioExecution, type ValidationContext } from './sim2d_validation_runner';

let schemaCompiler: ReturnType<typeof createSchemaCompiler> | undefined;
const compiler = () => (schemaCompiler ??= createSchemaCompiler());

const STAT_METRIC_KEYS = [
  'durationSec', 'aAlive', 'bAlive', 'aHp', 'bHp', 'meleeContactSec', 'firstFireAtASec', 'firstFireAtBSec',
  'firstRangedHitAtASec', 'firstRangedHitAtBSec', 'returnFireAtSec', 'openingVolleys', 'enemyEliminatedSec',
] as const;

export function validateJsonSchema(data: unknown, schemaId: string, label: string): ValidationProblem[] {
  const validate = compiler().getSchema(schemaId);
  if (!validate) return [{ path: label, message: `Schema 未登记：${schemaId}` }];
  if (validate(data)) return [];
  return (validate.errors ?? []).map((e) => ({ path: `${label}${e.instancePath || '/'}`, message: `${e.keyword ?? 'schema'}: ${e.message ?? 'JSON 结构无效'}` }));
}

export const validateScenarioSchemas = (data: unknown): ValidationProblem[] => validateJsonSchema(data, SIM2D_SCENARIOS_SCHEMA_ID, 'scenarios');
export const validateBaselineSchema = (data: unknown): ValidationProblem[] => validateJsonSchema(data, SIM2D_BASELINE_SCHEMA_ID, 'baseline');

function finiteProblems(value: unknown, path = 'report'): ValidationProblem[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [{ path, message: '数值必须是有限 number，禁止 NaN/Infinity' }];
  if (Array.isArray(value)) return value.flatMap((item, i) => finiteProblems(item, `${path}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => finiteProblems(v, path ? `${path}.${k}` : k));
  return [];
}

const pinsFrom = (ds: DataSourcesPinFile) => ({
  build: ds.patch?.build,
  datSha256: ds.sources?.dat?.sha256,
  aoe2techtreeCommit: ds.sources?.aoe2techtree?.commit,
  halfonCommit: ds.sources?.halfon?.commit,
});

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
    const v = metrics[key];
    if (v !== undefined && (!Number.isFinite(v) || v < 0 || v > 1)) problems.push({ path: `${path}/${key}`, message: '胜率必须位于 [0,1]' });
  }
  if (metrics.aWinRate + metrics.bWinRate + (metrics.drawRate ?? 0) > 1 + 1e-6) problems.push({ path, message: 'a/b/平局胜率之和不能超过 1' });
  for (const key of STAT_METRIC_KEYS) problems.push(...statRangeProblems(metrics[key], `${path}/${key}`));
  return problems;
}

function observationProblems(scenario: Sim2dValidationScenario, minReplicates: number): ValidationProblem[] {
  const obs = scenario.clientObservation;
  const path = `/scenarios/${scenario.id}/clientObservation`;
  const problems: ValidationProblem[] = [];
  if (obs.provenance?.evidenceRef && BINARY_EVIDENCE_RE.test(obs.provenance.evidenceRef)) {
    problems.push({ path: `${path}/provenance/evidenceRef`, message: '禁止把二进制录像、视频或截图路径作为客户端观测证据入库' });
  }
  problems.push(...metricsProblems(obs.metrics, `${path}/metrics`));
  if (obs.status === 'comparable') {
    if (obs.replicates < minReplicates) problems.push({ path: `${path}/replicates`, message: `comparable 至少需要 ${minReplicates} 局，当前 ${obs.replicates} 局` });
    if (!obs.protocolMatch || Object.values(obs.protocolMatch).some((v) => v !== true)) problems.push({ path: `${path}/protocolMatch`, message: 'comparable 要求 7 项协议匹配全部为 true' });
  }
  if (obs.status === 'insufficient-replicates' && obs.replicates >= minReplicates) {
    problems.push({ path: `${path}/replicates`, message: `重复局数已满足 ${minReplicates} 局，状态不得停留在 insufficient-replicates` });
  }
  if (obs.status === 'missing-client-sample' && (obs.gameBuild !== null || obs.sourceKind !== null || obs.replicates !== 0 || obs.provenance !== null || obs.protocolMatch !== null || obs.metrics !== null)) {
    problems.push({ path, message: 'missing-client-sample 的全部客户端实测槽必须为空' });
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
  const ids = file.scenarios.map((s) => s.id);
  if (new Set(ids).size !== ids.length) problems.push({ path: '/scenarios', message: '场景 id 存在重复' });
  const missing = REQUIRED_SCENARIO_IDS.filter((id) => !ids.includes(id));
  const extra = ids.filter((id) => !(REQUIRED_SCENARIO_IDS as readonly string[]).includes(id));
  if (missing.length || extra.length) problems.push({ path: '/scenarios', message: `场景 id 集合不完整，缺少 ${missing.join(',') || '无'}，额外 ${extra.join(',') || '无'}` });
  for (const s of file.scenarios) {
    const base = `/scenarios/${s.id}`;
    problems.push(...observationProblems(s, s.phaseSensitivity === 'high' ? file.minReplicatesPolicy.high : file.minReplicatesPolicy.normal));
    if (s.config.mode !== 'mix') {
      if (s.config.a.rows.length !== 1 || s.config.b.rows.length !== 1) problems.push({ path: `${base}/config`, message: '单兵种场景每方必须恰好一行' });
      if (s.config.a.buildings?.length || s.config.b.buildings?.length) problems.push({ path: `${base}/config`, message: '单兵种场景不得携带建筑' });
    } else if (!(s.config.a.rows.length + s.config.b.rows.length + (s.config.a.buildings?.length ?? 0) + (s.config.b.buildings?.length ?? 0))) {
      problems.push({ path: `${base}/config`, message: '混编场景不能为空' });
    }
  }
  return problems;
}

function metricDelta(model: number | null, client: StatRange | null | undefined): MetricDelta | null {
  if (model === null || client == null) return null;
  return {
    model: round6(model), clientMean: client.mean, clientMedian: client.median, clientRange: [client.min, client.max],
    deltaFromMean: round6(model - client.mean), deltaFromMedian: round6(model - client.median),
    withinClientRange: model + EPS_NUM >= client.min && model - EPS_NUM <= client.max,
  };
}

function requiredMetricDelta(model: number, client: StatRange): MetricDelta {
  const delta = metricDelta(model, client);
  if (!delta) throw new Error('comparable 客户端指标缺少必填 StatRange');
  return delta;
}

export function computeClientDeltas(scenario: Sim2dValidationScenario, model: Omit<ScenarioBaseline, 'comparison'>): ComparisonDeltas | null {
  const obs = scenario.clientObservation;
  if (obs.status !== 'comparable') return null;
  const { metrics } = obs;
  const { singleRun: s, batch: b } = model;
  const pick = (singleValue: number, batchValue: number) => (s.deterministic ? singleValue : batchValue);
  const openingVolleys = s.opening && typeof s.opening === 'object' && 'volleys' in s.opening ? Number(s.opening.volleys) : null;
  return {
    aWinRateDelta: round6(b.aWinRate - metrics.aWinRate), bWinRateDelta: round6(b.bWinRate - metrics.bWinRate),
    durationSec: requiredMetricDelta(pick(s.duration, b.duration.mean), metrics.durationSec),
    aAlive: requiredMetricDelta(pick(s.a.alive, b.aAlive.mean), metrics.aAlive),
    bAlive: requiredMetricDelta(pick(s.b.alive, b.bAlive.mean), metrics.bAlive),
    aHp: requiredMetricDelta(pick(s.a.hp, b.aHpMean), metrics.aHp),
    bHp: requiredMetricDelta(pick(s.b.hp, b.bHpMean), metrics.bHp),
    meleeContactSec: metricDelta(s.keyTimes.meleeContactAt, metrics.meleeContactSec),
    firstFireAtASec: metricDelta(s.keyTimes.firstFireAtA, metrics.firstFireAtASec),
    firstFireAtBSec: metricDelta(s.keyTimes.firstFireAtB, metrics.firstFireAtBSec),
    firstRangedHitAtASec: metricDelta(s.keyTimes.firstRangedHitAtA, metrics.firstRangedHitAtASec),
    firstRangedHitAtBSec: metricDelta(s.keyTimes.firstRangedHitAtB, metrics.firstRangedHitAtBSec),
    returnFireAtSec: metricDelta(s.keyTimes.returnFireAt, metrics.returnFireAtSec),
    openingVolleys: metricDelta(openingVolleys, metrics.openingVolleys),
    enemyEliminatedSec: metricDelta(s.enemyEliminatedAt, metrics.enemyEliminatedSec),
  };
}

export const comparisonFor = (scenario: Sim2dValidationScenario, model: Omit<ScenarioBaseline, 'comparison'>): ScenarioBaseline['comparison'] => ({
  observationStatus: scenario.clientObservation.status,
  statusLabelZh: scenario.clientObservation.status === 'comparable' ? OBSERVATION_STATUS_LABELS.comparable : scenario.clientObservation.unverifiedLabelZh,
  reasonZh: scenario.clientObservation.reasonZh,
  deltas: computeClientDeltas(scenario, model),
});

function countStatuses(statuses: readonly Sim2dValidationScenario['clientObservation']['status'][]): Sim2dValidationBaselineFile['meta']['observationCounts'] {
  const counts = { 'missing-client-sample': 0, 'condition-mismatch': 0, 'insufficient-replicates': 0, comparable: 0 };
  for (const st of statuses) counts[st] += 1;
  return counts;
}

export function buildValidationReport(file: Sim2dValidationScenariosFile, executions: readonly ScenarioExecution[], modelCommitSha: string): Sim2dValidationBaselineFile {
  const counts = countStatuses(file.scenarios.map((s) => s.clientObservation.status));
  return {
    meta: {
      schemaVersion: 1, patchBuild: file.patchBuild, datSha256: file.dataSourcePins.datSha256,
      aoe2techtreeCommit: file.dataSourcePins.aoe2techtreeCommit, modelCommitSha, sim2dEngineVersion: SIM2D_ENGINE_VERSION,
      defaultSeed: file.defaultSeed, batchRuns: file.batchRuns, generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      reproduceCommand: SIM2D_VALIDATE_COMMAND, scenarioCount: file.scenarios.length, observationCounts: counts,
      calibrated: counts.comparable === file.scenarios.length && file.scenarios.length > 0,
    },
    scenarios: executions.map((e) => ({ ...e.model, comparison: comparisonFor(e.compiled.scenario, e.model) })),
  };
}

export function executeAllScenarios(file: Sim2dValidationScenariosFile, ctx: ValidationContext): { executions: ScenarioExecution[]; problems: ValidationProblem[] } {
  const executions = file.scenarios.map((s) => runScenario(ctx, s));
  return { executions, problems: executionProblems(executions) };
}

export function validateBaselineSemantics(baseline: Sim2dValidationBaselineFile, dataSources: DataSourcesPinFile): ValidationProblem[] {
  const problems: ValidationProblem[] = finiteProblems(baseline, 'baseline');
  const pins = pinsFrom(dataSources);
  if (baseline.meta.datSha256 !== pins.datSha256) problems.push({ path: 'meta.datSha256', message: '基线 .dat SHA-256 与 data_sources 不一致' });
  if (baseline.meta.aoe2techtreeCommit !== pins.aoe2techtreeCommit) problems.push({ path: 'meta.aoe2techtreeCommit', message: '基线 aoe2techtree 固定提交与 data_sources 不一致' });
  const ids = baseline.scenarios.map((s) => s.id);
  if (ids.join(',') !== REQUIRED_SCENARIO_IDS.join(',')) problems.push({ path: 'scenarios', message: '基线场景 id 顺序或集合不精确' });
  const counts = countStatuses(baseline.scenarios.map((s) => s.comparison.observationStatus));
  for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
    if (baseline.meta.observationCounts[key] !== counts[key]) problems.push({ path: `meta.observationCounts.${key}`, message: '观测计数与逐场景 comparison 不一致' });
  }
  if (baseline.meta.calibrated !== (counts.comparable === baseline.meta.scenarioCount && baseline.meta.scenarioCount > 0)) {
    problems.push({ path: 'meta.calibrated', message: 'calibrated 不变量不成立' });
  }
  baseline.scenarios.forEach((s, idx) => {
    const base = `scenarios[${idx}]`;
    const { singleRun: sr, batch } = s;
    if (sr.status === 'win' && sr.winner !== 'a' && sr.winner !== 'b') problems.push({ path: `${base}.singleRun.winner`, message: 'win 状态必须有 a/b 胜者' });
    if ((sr.status === 'timeout' || sr.status === 'disengaged') && sr.winner !== null) problems.push({ path: `${base}.singleRun.winner`, message: 'timeout/disengaged 状态 winner 必须为 null' });
    if ((sr.stochasticRolls === 0) !== sr.deterministic) problems.push({ path: `${base}.singleRun.deterministic`, message: 'deterministic 必须等于 stochasticRolls === 0' });
    if (batch.deterministic !== sr.deterministic || (batch.deterministic ? batch.runs !== 1 : batch.runs !== batch.requestedRuns)) {
      problems.push({ path: `${base}.batch`, message: '批跑确定性短路契约不成立' });
    }
    if ((s.comparison.deltas !== null) !== (s.comparison.observationStatus === 'comparable')) {
      problems.push({ path: `${base}.comparison.deltas`, message: 'comparison.deltas 与观测状态不一致' });
    }
  });
  return problems;
}

const TOLERANCE_LEAVES = new Set(['initialGapTiles', 'duration', 'enemyEliminatedAt', 'destroyedAt', 'hp', 'aHp', 'bHp', 'maxHp', 'maxHpTotal', 'lostCostTotal', 'damageDealt', 'friendlyFireDamage']);
const EXACT_BATCH_LEAVES = new Set(['baseSeed', 'requestedRuns', 'runs', 'aWins', 'bWins', 'draws', 'incomplete']);
const IGNORED_DIFF_PATHS = new Set(['meta.modelCommitSha', 'meta.generatedAt']);

function numericTolerance(path: string): boolean {
  const leaf = path.match(/(?:\.|^)([A-Za-z0-9]+)(?:\[\d+\])?$/)?.[1] ?? '';
  if (path.includes('.comparison.deltas.') || path.includes('.specialTelemetry.') || path.includes('.keyTimes.')) return true;
  if (path.includes('.opening.')) return leaf !== 'volleys' && leaf !== 'releaseCount';
  if (path.includes('.batch.')) return !EXACT_BATCH_LEAVES.has(leaf);
  return TOLERANCE_LEAVES.has(leaf);
}

export function diffBaselineReports(baseline: Sim2dValidationBaselineFile, current: Sim2dValidationBaselineFile): BaselineDrift[] {
  const drifts: BaselineDrift[] = [];
  const add = (path: string, before: unknown, after: unknown) => drifts.push({ path, baseline: before, current: after });
  const visit = (before: unknown, after: unknown, path: string) => {
    if (IGNORED_DIFF_PATHS.has(path)) return;
    if (typeof before === 'number' && typeof after === 'number') {
      const equal = Number.isFinite(before) && Number.isFinite(after) && numericTolerance(path) ? Math.abs(before - after) <= EPS_NUM : Object.is(before, after);
      if (!equal) add(path, before, after);
      return;
    }
    if (before === null || after === null || typeof before !== 'object' || typeof after !== 'object') {
      if (!Object.is(before, after)) add(path, before, after);
      return;
    }
    if (Array.isArray(before) || Array.isArray(after)) {
      if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) return void add(path, before, after);
      for (let i = 0; i < before.length; i += 1) visit(before[i], after[i], `${path}[${i}]`);
      return;
    }
    const [a, b] = [before as Record<string, unknown>, after as Record<string, unknown>];
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const suffix = /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
      const child = path ? `${path}${suffix}` : key.replace(/^\./, '');
      if (!(key in a) || !(key in b)) add(child, a[key], b[key]);
      else visit(a[key], b[key], child);
    }
  };
  visit(baseline, current, '');
  return drifts;
}

const signed = (v: number): string => `${v >= 0 ? '+' : ''}${round6(v)}`;
const scalar = (v: unknown): string => (v == null ? String(v) : typeof v === 'number' ? String(round6(v)) : typeof v === 'string' || typeof v === 'boolean' ? String(v) : JSON.stringify(v));

export function formatComparableDeltas(deltas: ComparisonDeltas | null): string | null {
  if (!deltas) return null;
  const parts = [`aWinRateDelta=${signed(deltas.aWinRateDelta)}`, `bWinRateDelta=${signed(deltas.bWinRateDelta)}`];
  for (const key of STAT_METRIC_KEYS) {
    const d = deltas[key];
    if (d) parts.push(`${key}:model=${round6(d.model)},deltaMean=${signed(d.deltaFromMean)},range=[${round6(d.clientRange[0])}..${round6(d.clientRange[1])}]`);
  }
  return parts.join(' ');
}

export const formatProblems = (problems: readonly ValidationProblem[]): string[] => problems.map((p) => `[FAIL] ${p.path}: ${p.message}`);
export const formatDrifts = (drifts: readonly BaselineDrift[]): string[] => drifts.map((d) => `[DRIFT] ${d.path}: ${scalar(d.baseline)} -> ${scalar(d.current)}`);

export function formatCompareReport(report: Sim2dValidationBaselineFile, drifts: readonly BaselineDrift[], baselinePresent: boolean): string {
  const c = report.meta.observationCounts;
  const lines = [
    `2D validation compare: ${report.meta.scenarioCount} scenarios, engine=${report.meta.sim2dEngineVersion}, patch=${report.meta.patchBuild}, seed=${report.meta.defaultSeed}, batch=${report.meta.batchRuns}`,
    `observations: missing-client-sample ${c['missing-client-sample']}/${report.meta.scenarioCount} (${OBSERVATION_STATUS_LABELS['missing-client-sample']}), condition-mismatch ${c['condition-mismatch']}, insufficient-replicates ${c['insufficient-replicates']}, comparable ${c.comparable}`,
    'client evidence policy: no measured client values are fabricated; only machine-checkable provenance can make a scenario comparable.',
  ];
  for (const s of report.scenarios) {
    const { singleRun: sr, batch: b, analyticReference: ar } = s;
    lines.push(
      `[RUN] ${s.id} ${s.category}/${s.role}/${s.phaseSensitivity} obs=${s.comparison.observationStatus} (${s.comparison.statusLabelZh}) single=${sr.status}/${sr.winner ?? 'null'} ${sr.duration}s`,
      `      batch=runs ${b.runs}/${b.requestedRuns} A${b.aWins}-B${b.bWins}-D${b.draws}-I${b.incomplete} dur[${b.duration.min}..${b.duration.max}] mean ${b.duration.mean} gap=${s.initialGapTiles} mechs=${s.activeSpecialMechs.join('+') || 'none'}`,
      `      analytic=${ar.mode}/${ar.available ? `${ar.winner ?? 'null'} ${ar.duration ?? 'null'}s` : 'unavailable'}; ${ar.disclaimerZh}`,
    );
    const deltaText = formatComparableDeltas(s.comparison.deltas);
    if (deltaText) lines.push(`      client-deltas: ${deltaText}`);
  }
  if (!baselinePresent) lines.push('[INFO] baseline file is absent; compare mode generated the current report without applying the drift gate.');
  lines.push(...formatDrifts(drifts), drifts.length ? `[DRIFT] total ${drifts.length} field(s)` : '[OK] drift gate: zero drift');
  return `${lines.join('\n')}\n`;
}

export function formatCheckReport(report: Sim2dValidationBaselineFile, drifts: readonly BaselineDrift[]): string {
  return `${[
    `2D validation check: ${report.meta.scenarioCount} scenarios, engine=${report.meta.sim2dEngineVersion}, patch=${report.meta.patchBuild}`,
    ...formatDrifts(drifts),
    drifts.length ? `[FAIL] baseline comparison detected ${drifts.length} drift field(s)` : '[OK] baseline comparison passed with zero drift; observations remain explicitly separated by status',
  ].join('\n')}\n`;
}

export { SIM2D_SCENARIOS_SCHEMA_ID, SIM2D_BASELINE_SCHEMA_ID };
