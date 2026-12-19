import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileAtomic } from './lib/cli-build';
import { formatHybridJson } from './lib/json-format.mjs';
import {
  buildValidationReport, diffBaselineReports, executeAllScenarios, formatCheckReport,
  formatCompareReport, formatProblems, validateBaselineSchema, validateBaselineSemantics,
  validateScenarioSchemas, validateScenarioSemantics,
} from './sim2d_validation_lib';
import { loadValidationContext } from './sim2d_validation_runner';
import {
  SIM2D_BASELINE_PATH, SIM2D_SCENARIOS_PATH,
  type BaselineDrift, type Sim2dValidationBaselineFile, type Sim2dValidationScenariosFile, type ValidationProblem,
} from './sim2d_validation_types';

export interface Sim2dValidationCliResult {
  code: 0 | 1 | 2; stdout: string; stderr: string;
  report?: Sim2dValidationBaselineFile; drifts?: BaselineDrift[]; problems?: ValidationProblem[];
}

type Mode = 'compare' | 'check' | 'update-baseline';
const USAGE = 'usage: vite-node scripts/sim2d_validation.ts [--compare|--check|--update-baseline] [--root <dir>] [--json]';
const MODES: Record<string, Mode> = { '--compare': 'compare', '--check': 'check', '--update-baseline': 'update-baseline' };

function parseArgs(argv: readonly string[]): { mode: Mode; root: string; json: boolean } | null {
  let mode: Mode | null = null;
  let root = process.cwd();
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg in MODES) {
      if (mode) return null;
      mode = MODES[arg]!;
    } else if (arg === '--json') json = true;
    else if (arg === '--root') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) return null;
      root = resolve(value);
    } else return null;
  }
  return { mode: mode ?? 'compare', root, json };
}

function currentGitSha(root: string): string {
  for (const cwd of [root, process.cwd()]) {
    try {
      return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      // Fallback to workspace cwd for temporary non-git roots in unit tests.
    }
  }
  throw new Error('无法读取当前 git HEAD');
}

const failure = (problems: readonly ValidationProblem[]): Sim2dValidationCliResult => ({
  code: 1, stdout: '', stderr: `${[...formatProblems(problems), '[FAIL] sim2d validation failed'].join('\n')}\n`, problems: [...problems],
});
const jsonOutput = (report: Sim2dValidationBaselineFile, drifts: readonly BaselineDrift[], mode: Mode): string => `${JSON.stringify({ mode, report, drifts }, null, 2)}\n`;

const executionCache = new Map<string, ReturnType<typeof executeAllScenarios>>();

async function execute(argv: readonly string[]): Promise<Sim2dValidationCliResult> {
  const parsed = parseArgs(argv);
  if (!parsed) return { code: 2, stdout: '', stderr: `${USAGE}\n` };
  const scenariosPath = join(parsed.root, SIM2D_SCENARIOS_PATH);
  const baselinePath = join(parsed.root, SIM2D_BASELINE_PATH);
  if (!existsSync(scenariosPath)) return failure([{ path: SIM2D_SCENARIOS_PATH, message: '场景源文件缺失' }]);
  let scenarioData: unknown;
  let scenarioText = '';
  try {
    scenarioText = readFileSync(scenariosPath, 'utf8');
    scenarioData = JSON.parse(scenarioText);
  } catch (error) {
    return failure([{ path: SIM2D_SCENARIOS_PATH, message: `JSON 解析失败：${error instanceof Error ? error.message : String(error)}` }]);
  }

  const ctx = await loadValidationContext(parsed.root);
  const schemaProblems = validateScenarioSchemas(scenarioData);
  if (schemaProblems.length) return failure(schemaProblems);
  const scenarios = scenarioData as Sim2dValidationScenariosFile;
  const staticProblems = validateScenarioSemantics(scenarios, ctx.dataSources);
  if (staticProblems.length) return failure(staticProblems);

  let baselineData: unknown = null;
  const baselinePresent = parsed.mode !== 'update-baseline' && existsSync(baselinePath);
  let baselineValid = false;
  const baselineProblems: ValidationProblem[] = [];
  if (baselinePresent) {
    try {
      baselineData = JSON.parse(readFileSync(baselinePath, 'utf8'));
    } catch (error) {
      baselineProblems.push({ path: SIM2D_BASELINE_PATH, message: `基线 JSON 解析失败：${error instanceof Error ? error.message : String(error)}` });
    }
    if (!baselineProblems.length) {
      const schema = validateBaselineSchema(baselineData);
      baselineProblems.push(...schema);
      if (!schema.length) {
        baselineValid = true;
        baselineProblems.push(...validateBaselineSemantics(baselineData as Sim2dValidationBaselineFile, ctx.dataSources));
      }
    }
  } else if (parsed.mode === 'check') {
    baselineProblems.push({ path: SIM2D_BASELINE_PATH, message: '--check 要求基线文件存在' });
  }
  if ((parsed.mode === 'check' || baselinePresent) && baselineProblems.length) return failure(baselineProblems);

  let executions;
  let executionProblems;
  try {
    const cacheKey = createHash('sha256').update(scenarioText).update('\0').update(readFileSync(join(parsed.root, 'data/sources/data_sources.json'), 'utf8')).digest('hex');
    const cached = executionCache.get(cacheKey);
    const result = cached ?? executeAllScenarios(scenarios, ctx);
    if (!cached) executionCache.set(cacheKey, result);
    ({ executions, problems: executionProblems } = result);
  } catch (error) {
    return failure([{ path: '/scenarios', message: error instanceof Error ? error.message : String(error) }]);
  }
  if (executionProblems.length) return failure(executionProblems);
  const report = buildValidationReport(scenarios, executions, currentGitSha(parsed.root));
  const reportSchemaProblems = validateBaselineSchema(report);
  if (reportSchemaProblems.length) return failure(reportSchemaProblems.map((p) => ({ ...p, message: `生成的基线不符合 Schema：${p.message}` })));
  const reportSemanticsProblems = validateBaselineSemantics(report, ctx.dataSources);
  if (reportSemanticsProblems.length) return failure(reportSemanticsProblems.map((p) => ({ ...p, message: `生成的基线语义无效：${p.message}` })));

  const drifts = baselineValid ? diffBaselineReports(baselineData as Sim2dValidationBaselineFile, report) : [];
  if (parsed.mode === 'update-baseline') {
    writeFileAtomic(baselinePath, formatHybridJson(report), '.sim2d-validation-baseline.tmp');
    return {
      code: 0,
      stdout: parsed.json ? jsonOutput(report, [], parsed.mode) : `[OK] baseline written: ${SIM2D_BASELINE_PATH} (${report.meta.scenarioCount} scenarios, engine=${report.meta.sim2dEngineVersion})\n`,
      stderr: '', report, drifts: [],
    };
  }
  if (parsed.mode === 'check') {
    return { code: drifts.length ? 1 : 0, stdout: parsed.json ? jsonOutput(report, drifts, parsed.mode) : formatCheckReport(report, drifts), stderr: '', report, drifts };
  }
  return { code: 0, stdout: parsed.json ? jsonOutput(report, drifts, parsed.mode) : formatCompareReport(report, drifts, baselinePresent), stderr: '', report, drifts };
}

export async function runValidationCli(argv: readonly string[]): Promise<Sim2dValidationCliResult> {
  try {
    return await execute(argv);
  } catch (error) {
    return failure([{ path: '/', message: error instanceof Error ? error.message : String(error) }]);
  }
}

function invokedDirectly(): boolean {
  try {
    const entry = process.argv[1] ?? '';
    return (!!entry && realpathSync(entry) === fileURLToPath(import.meta.url)) || /(?:^|[\\/])vite-node(?:\.cmd)?$/.test(entry);
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  const result = await runValidationCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.code;
}
