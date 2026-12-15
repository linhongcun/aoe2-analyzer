import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildValidationReport,
  diffBaselineReports,
  executeAllScenarios,
  formatCheckReport,
  formatCompareReport,
  formatProblems,
  validateBaselineSchema,
  validateBaselineSemantics,
  validateScenarioSchemas,
  validateScenarioSemantics,
} from './sim2d_validation_lib';
import { loadValidationContext } from './sim2d_validation_runner';
import {
  SIM2D_BASELINE_PATH,
  SIM2D_SCENARIOS_PATH,
  type BaselineDrift,
  type Sim2dValidationBaselineFile,
  type Sim2dValidationScenariosFile,
  type ValidationProblem,
} from './sim2d_validation_types';

export interface Sim2dValidationCliResult {
  code: 0 | 1 | 2;
  stdout: string;
  stderr: string;
  report?: Sim2dValidationBaselineFile;
  drifts?: BaselineDrift[];
  problems?: ValidationProblem[];
}

type Mode = 'compare' | 'check' | 'update-baseline';

interface ParsedArgs {
  mode: Mode;
  root: string;
  json: boolean;
}

const USAGE = 'usage: vite-node scripts/sim2d_validation.ts [--compare|--check|--update-baseline] [--root <dir>] [--json]';

function parseArgs(argv: readonly string[]): ParsedArgs | null {
  let mode: Mode | null = null;
  let root = process.cwd();
  let json = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--compare' || arg === '--check' || arg === '--update-baseline') {
      const nextMode: Mode = arg === '--compare' ? 'compare' : arg === '--check' ? 'check' : 'update-baseline';
      if (mode) return null;
      mode = nextMode;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--root') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) return null;
      root = resolve(value);
      index += 1;
    } else {
      return null;
    }
  }
  return { mode: mode ?? 'compare', root, json };
}

function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function currentGitSha(root: string): string {
  for (const cwd of [root, process.cwd()]) {
    try {
      return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      // 下一个候选 cwd 继续；测试用的临时 root 通常不是 git 仓库。
    }
  }
  throw new Error('无法读取当前 git HEAD');
}

function failure(problems: readonly ValidationProblem[], stderrPrefix = ''): Sim2dValidationCliResult {
  const text = [...formatProblems(problems), '[FAIL] sim2d validation failed'].join('\n');
  return { code: 1, stdout: '', stderr: `${stderrPrefix}${text}\n`, problems: [...problems] };
}

function badArgs(): Sim2dValidationCliResult {
  return { code: 2, stdout: '', stderr: `${USAGE}\n` };
}

function jsonOutput(report: Sim2dValidationBaselineFile, drifts: readonly BaselineDrift[], mode: Mode): string {
  return `${JSON.stringify({ mode, report, drifts }, null, 2)}\n`;
}

function writeAtomic(path: string, value: string): void {
  const temporary = join(dirname(path), `.sim2d-validation-baseline.tmp.${process.pid}.${Date.now()}`);
  try {
    writeFileSync(temporary, value, 'utf8');
    renameSync(temporary, path);
  } catch (error) {
    if (existsSync(temporary)) rmSync(temporary);
    throw error;
  }
}

const executionCache = new Map<string, ReturnType<typeof executeAllScenarios>>();

function executeAllCached(scenarios: Sim2dValidationScenariosFile, ctx: Awaited<ReturnType<typeof loadValidationContext>>, cacheKey: string) {
  const cached = executionCache.get(cacheKey);
  if (cached) return cached;
  const fresh = executeAllScenarios(scenarios, ctx);
  executionCache.set(cacheKey, fresh);
  return fresh;
}

async function execute(argv: readonly string[]): Promise<Sim2dValidationCliResult> {
  const parsed = parseArgs(argv);
  if (!parsed) return badArgs();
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
  const needsBaseline = parsed.mode !== 'update-baseline';
  const baselinePresent = needsBaseline && existsSync(baselinePath);
  let baselineValid = false;
  const baselineProblems: ValidationProblem[] = [];
  if (baselinePresent) {
    try {
      baselineData = readJsonFile(baselinePath);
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
    const dataSourceText = readFileSync(join(parsed.root, 'data/sources/data_sources.json'), 'utf8');
    const cacheKey = createHash('sha256').update(scenarioText).update('\0').update(dataSourceText).digest('hex');
    ({ executions, problems: executionProblems } = executeAllCached(scenarios, ctx, cacheKey));
  } catch (error) {
    return failure([{ path: '/scenarios', message: error instanceof Error ? error.message : String(error) }]);
  }
  if (executionProblems.length) return failure(executionProblems);
  const report = buildValidationReport(scenarios, executions, currentGitSha(parsed.root));
  const reportSchemaProblems = validateBaselineSchema(report);
  if (reportSchemaProblems.length) return failure(reportSchemaProblems.map((problem) => ({ ...problem, message: `生成的基线不符合 Schema：${problem.message}` })));
  const reportSemanticsProblems = validateBaselineSemantics(report, ctx.dataSources);
  if (reportSemanticsProblems.length) return failure(reportSemanticsProblems.map((problem) => ({ ...problem, message: `生成的基线语义无效：${problem.message}` })));

  const baseline = baselineValid ? (baselineData as Sim2dValidationBaselineFile) : null;
  const drifts = baseline ? diffBaselineReports(baseline, report) : [];

  if (parsed.mode === 'update-baseline') {
    writeAtomic(baselinePath, `${JSON.stringify(report, null, 2)}\n`);
    const stdout = parsed.json
      ? jsonOutput(report, [], parsed.mode)
      : `[OK] baseline written: ${SIM2D_BASELINE_PATH} (${report.meta.scenarioCount} scenarios, engine=${report.meta.sim2dEngineVersion})\n`;
    return { code: 0, stdout, stderr: '', report, drifts: [] };
  }

  if (parsed.mode === 'check') {
    if (drifts.length) {
      return {
        code: 1,
        stdout: parsed.json ? jsonOutput(report, drifts, parsed.mode) : formatCheckReport(report, drifts),
        stderr: '',
        report,
        drifts,
      };
    }
    return { code: 0, stdout: parsed.json ? jsonOutput(report, drifts, parsed.mode) : formatCheckReport(report, drifts), stderr: '', report, drifts };
  }

  return {
    code: 0,
    stdout: parsed.json ? jsonOutput(report, drifts, parsed.mode) : formatCompareReport(report, drifts, baselinePresent),
    stderr: '',
    report,
    drifts,
  };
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
    if (entry && realpathSync(entry) === fileURLToPath(import.meta.url)) return true;
    return /(?:^|[\\/])vite-node(?:\.cmd)?$/.test(entry);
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
