#!/usr/bin/env node
/**
 * 零功能损失瘦身防反弹门禁（Issue 2391）。
 *
 * 规则（只降不增、删除基线老文件静默放行且零冲突）：
 * 1. CSS 覆写拦截：严禁在 src/ 新增 *-d2.css（含 -d2-*）或带 3–4 位 Issue 号的覆写 CSS；
 *    存量文件登记于 baseline.overrideCssFiles，允许删除、严禁新增。
 * 2. CSS 单文件行数棘轮：未入 baseline.cssMaxLines 的 src CSS 超过 600 物理行即报错；
 *    已在基线的既有超大 CSS 只允许行数 <= baseline.cssMaxLines[path]，严禁继续变胖。
 * 3. 测试碎片化与单文明平铺拦截：严禁在 tests/unit/ 与 tests/e2e/ 新增按 3–4 位 Issue 号
 *    独立散建的测试文件，或单文明平铺的 civFormations*.test.ts / formations-*.spec.ts；
 *    存量文件登记于 baseline.legacyTestFiles，允许删除、严禁新增。
 *
 * 用法：
 *   node scripts/check-slim-guardrails.mjs
 *   node scripts/check-slim-guardrails.mjs --prune-baseline
 *   node scripts/check-slim-guardrails.mjs --root <dir> [--baseline <rel-or-abs-path>] [--prune-baseline]
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_BASELINE_REL = 'data/reports/slim-guardrails-baseline.json';
export const CSS_MAX_LINES = 600;
/** 非 Issue 编号的常见业务数字（标准视口宽度、HTTP 状态码等），避免误报。 */
export const NON_ISSUE_NUMBERS = Object.freeze(new Set(['360', '375', '390', '404', '1280']));

function loadCivNameTokens() {
  const tokens = new Set(['danish']);
  const civsPath = join(REPO_ROOT, 'data/game/civs.json');
  if (existsSync(civsPath)) {
    const raw = JSON.parse(readFileSync(civsPath, 'utf8'));
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item && typeof item.en === 'string' && item.en.trim()) {
          tokens.add(item.en.trim().toLowerCase());
        }
      }
    }
  }
  return Object.freeze(tokens);
}

export const CIV_NAME_TOKENS = loadCivNameTokens();

const toPosix = (p) => p.split(sep).join('/');

/** 物理行计数，与 scripts/check-css.mjs、eslint.config.js 口径一致。 */
export function countPhysicalLines(text) {
  const sourceLines = text.split(/\r\n|\r|\n/u);
  return sourceLines.length - (sourceLines.at(-1) === '' ? 1 : 0);
}

function splitNameTokens(str) {
  return str
    .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean);
}

/**
 * 检测文件主名是否包含 3–4 位 Issue 编号。
 * 排除 sim2d、1v1、scale120、单位后缀（360px/200pop/500ms 等）及标准视口宽度等非 Issue 业务数字。
 */
export function hasIssueNumber(stem) {
  const cleaned = String(stem)
    .replace(/scale120(?![a-z0-9])/giu, 'scale')
    .replace(/(?<!\d)\d+v\d+(?![a-z0-9])/giu, '')
    .replace(/(?<!\d)\d{3,4}(?:px|ms|kb|mb|pop|hp|fps)(?![a-z0-9])/giu, '');
  const matches = cleaned.match(/(?<!\d)\d{3,4}(?!\d)/gu) ?? [];
  return matches.some((num) => !NON_ISSUE_NUMBERS.has(num));
}

/** 判断 src CSS 文件是否属于覆写型 CSS（*-d2.css 或带 3–4 位 Issue 号）。 */
export function overrideCssReason(relPath) {
  const posixPath = toPosix(relPath);
  if (!posixPath.startsWith('src/') || !posixPath.endsWith('.css')) return null;
  const stem = basename(posixPath).slice(0, -'.css'.length);
  if (/(?:^|[-_])d2(?:$|[-_])/iu.test(stem)) return 'd2-override';
  if (hasIssueNumber(stem)) return 'issue-numbered';
  return null;
}

export function isOverrideCss(relPath) {
  return overrideCssReason(relPath) !== null;
}

/**
 * 判断测试文件是否属于单文明平铺阵容测试：
 * - tests/unit/civFormations*.test.ts（含文明名或 Issue 号；放行 civFormationsAndRankSources.test.ts 等聚合套件）
 * - tests/e2e/formations-*.spec.ts（含文明名或 Issue 号；放行 formations-core.spec.ts 等表驱动聚合套件）
 */
export function isFlatCivFormationTest(relPath) {
  const posixPath = toPosix(relPath);
  const base = basename(posixPath);
  if (posixPath.startsWith('tests/unit/') && /^civFormations.+\.test\.ts$/u.test(base)) {
    const rest = base.slice('civFormations'.length, -'.test.ts'.length);
    if (hasIssueNumber(rest)) return true;
    return splitNameTokens(rest).some((tok) => CIV_NAME_TOKENS.has(tok));
  }
  if (posixPath.startsWith('tests/e2e/') && /^formations-.+\.spec\.ts$/u.test(base)) {
    const rest = base.slice('formations-'.length, -'.spec.ts'.length);
    if (hasIssueNumber(rest)) return true;
    return splitNameTokens(rest).some((tok) => CIV_NAME_TOKENS.has(tok));
  }
  return false;
}

/** 识别 tests/unit/*.test.ts 与 tests/e2e/*.spec.ts 中的碎片/单文明平铺测试。 */
export function classifyTestViolation(relPath) {
  const posixPath = toPosix(relPath);
  const isUnit = posixPath.startsWith('tests/unit/') && posixPath.endsWith('.test.ts');
  const isE2e = posixPath.startsWith('tests/e2e/') && posixPath.endsWith('.spec.ts');
  if (!isUnit && !isE2e) return null;
  if (isFlatCivFormationTest(posixPath)) return 'flat-civ-formation';
  const stem = basename(posixPath).replace(/\.(?:test|spec)\.ts$/u, '');
  if (hasIssueNumber(stem)) return 'issue-numbered';
  return null;
}

function walkFiles(absDir, rootDir, predicate, out = []) {
  if (!existsSync(absDir)) return out;
  const st = statSync(absDir);
  if (!st.isDirectory()) return out;
  for (const name of readdirSync(absDir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const abs = join(absDir, name);
    const childStat = statSync(abs);
    if (childStat.isDirectory()) {
      walkFiles(abs, rootDir, predicate, out);
    } else if (childStat.isFile()) {
      const rel = toPosix(relative(rootDir, abs));
      if (predicate(rel)) out.push(rel);
    }
  }
  return out;
}

function scanWorkspace(rootDir) {
  const cssFiles = walkFiles(join(rootDir, 'src'), rootDir, (rel) => rel.endsWith('.css')).sort();
  const unitTests = walkFiles(join(rootDir, 'tests/unit'), rootDir, (rel) => rel.endsWith('.test.ts')).sort();
  const e2eTests = walkFiles(join(rootDir, 'tests/e2e'), rootDir, (rel) => rel.endsWith('.spec.ts')).sort();
  return { cssFiles, testFiles: [...unitTests, ...e2eTests].sort() };
}

export function loadBaseline(baselineAbs) {
  if (!existsSync(baselineAbs)) {
    throw new Error(`防反弹基线文件不存在：${baselineAbs}`);
  }
  let raw;
  try {
    raw = JSON.parse(readFileSync(baselineAbs, 'utf8'));
  } catch (error) {
    throw new Error(`防反弹基线 JSON 解析失败（${baselineAbs}）：${error.message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`防反弹基线必须是 JSON 对象：${baselineAbs}`);
  }
  const cssMaxLinesLimit = raw.cssMaxLinesLimit ?? CSS_MAX_LINES;
  if (!Number.isInteger(cssMaxLinesLimit) || cssMaxLinesLimit <= 0) {
    throw new Error(`防反弹基线 cssMaxLinesLimit 必须是正整数：${String(cssMaxLinesLimit)}`);
  }
  if (!Array.isArray(raw.overrideCssFiles) || !raw.overrideCssFiles.every((item) => typeof item === 'string')) {
    throw new Error('防反弹基线 overrideCssFiles 必须是字符串数组');
  }
  if (!raw.cssMaxLines || typeof raw.cssMaxLines !== 'object' || Array.isArray(raw.cssMaxLines)) {
    throw new Error('防反弹基线 cssMaxLines 必须是对象');
  }
  for (const [file, limit] of Object.entries(raw.cssMaxLines)) {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new Error(`防反弹基线 cssMaxLines["${file}"] 必须是正整数：${String(limit)}`);
    }
  }
  if (!Array.isArray(raw.legacyTestFiles) || !raw.legacyTestFiles.every((item) => typeof item === 'string')) {
    throw new Error('防反弹基线 legacyTestFiles 必须是字符串数组');
  }
  return {
    cssMaxLinesLimit,
    overrideCssFiles: [...new Set(raw.overrideCssFiles.map(toPosix))].sort(),
    cssMaxLines: Object.fromEntries(
      Object.entries(raw.cssMaxLines)
        .map(([k, v]) => [toPosix(k), v])
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
    legacyTestFiles: [...new Set(raw.legacyTestFiles.map(toPosix))].sort(),
  };
}

/** 按当前磁盘文件生成标准基线结构（仅用于初始化或测试夹具，不用于绕过门禁）。 */
export function collectBaselineFromDisk(root = process.cwd(), cssMaxLinesLimit = CSS_MAX_LINES) {
  const rootDir = resolve(root);
  const { cssFiles, testFiles } = scanWorkspace(rootDir);
  const overrideCssFiles = [];
  const cssMaxLines = {};
  for (const rel of cssFiles) {
    if (isOverrideCss(rel)) overrideCssFiles.push(rel);
    const lines = countPhysicalLines(readFileSync(join(rootDir, rel), 'utf8'));
    if (lines > cssMaxLinesLimit) cssMaxLines[rel] = lines;
  }
  const legacyTestFiles = testFiles.filter((rel) => classifyTestViolation(rel) !== null);
  return {
    cssMaxLinesLimit,
    overrideCssFiles: overrideCssFiles.sort(),
    cssMaxLines: Object.fromEntries(Object.entries(cssMaxLines).sort(([a], [b]) => a.localeCompare(b))),
    legacyTestFiles: legacyTestFiles.sort(),
  };
}

export function checkSlimGuardrails({ root = process.cwd(), baselinePath = DEFAULT_BASELINE_REL } = {}) {
  const rootDir = resolve(root);
  const baselineAbs = resolve(rootDir, baselinePath);
  const baseline = loadBaseline(baselineAbs);
  const limit = baseline.cssMaxLinesLimit;
  const { cssFiles, testFiles } = scanWorkspace(rootDir);

  const overrideBaselineSet = new Set(baseline.overrideCssFiles);
  const legacyTestBaselineSet = new Set(baseline.legacyTestFiles);
  const cssFileSet = new Set(cssFiles);
  const testFileSet = new Set(testFiles);

  const violations = [];
  let cssMaxLinesTightenable = 0;

  for (const rel of cssFiles) {
    const reason = overrideCssReason(rel);
    if (reason && !overrideBaselineSet.has(rel)) {
      const desc = reason === 'd2-override' ? '*-d2.css 覆写样式' : '带 3–4 位 Issue 号的覆写样式';
      violations.push({
        kind: 'override-css',
        file: rel,
        message: `${rel}：禁止新增${desc}；请直接合入对应功能模块的既有样式文件并保持不超过 ${limit} 行。`,
      });
    }
    const lines = countPhysicalLines(readFileSync(join(rootDir, rel), 'utf8'));
    const baselineCap = baseline.cssMaxLines[rel];
    if (baselineCap !== undefined) {
      if (lines > baselineCap) {
        violations.push({
          kind: 'css-max-lines',
          file: rel,
          lines,
          maxLines: baselineCap,
          message: `${rel}：当前 ${lines} 行，超过只降不增基线上限 ${baselineCap} 行；请拆分样式或清理冗余规则，严禁继续膨胀。`,
        });
      } else if (lines < baselineCap) {
        cssMaxLinesTightenable++;
      }
    } else if (lines > limit) {
      violations.push({
        kind: 'css-max-lines',
        file: rel,
        lines,
        maxLines: limit,
        message: `${rel}：当前 ${lines} 行，超过新建/常规 CSS 文件 ${limit} 行上限；请按职责拆分样式文件。`,
      });
    }
  }

  for (const rel of testFiles) {
    const kind = classifyTestViolation(rel);
    if (kind && !legacyTestBaselineSet.has(rel)) {
      const guidance =
        kind === 'flat-civ-formation'
          ? '禁止新增单文明平铺阵容测试；请将断言合并到全文明表驱动或不变量测试套件。'
          : '禁止按 3–4 位 Issue 号独立散建测试文件；请将用例追加到对应业务域既有测试文件。';
      violations.push({
        kind: 'legacy-test',
        subkind: kind,
        file: rel,
        message: `${rel}：${guidance}`,
      });
    }
  }

  const overrideCssDeleted = baseline.overrideCssFiles.filter((rel) => !cssFileSet.has(rel)).length;
  const cssMaxLinesDeleted = Object.keys(baseline.cssMaxLines).filter((rel) => !cssFileSet.has(rel)).length;
  const legacyTestDeleted = baseline.legacyTestFiles.filter((rel) => !testFileSet.has(rel)).length;

  return {
    ok: violations.length === 0,
    violations,
    stats: {
      cssFilesScanned: cssFiles.length,
      testFilesScanned: testFiles.length,
      cssMaxLinesLimit: limit,
      overrideCssBaseline: baseline.overrideCssFiles.length,
      overrideCssPresent: baseline.overrideCssFiles.length - overrideCssDeleted,
      overrideCssDeleted,
      cssMaxLinesBaseline: Object.keys(baseline.cssMaxLines).length,
      cssMaxLinesPresent: Object.keys(baseline.cssMaxLines).length - cssMaxLinesDeleted,
      cssMaxLinesDeleted,
      cssMaxLinesTightenable,
      legacyTestBaseline: baseline.legacyTestFiles.length,
      legacyTestPresent: baseline.legacyTestFiles.length - legacyTestDeleted,
      legacyTestDeleted,
    },
  };
}

/**
 * 棘轮收紧基线：
 * - 移除磁盘已删除（或不再命中规则）的条目；
 * - 将已缩小的 cssMaxLines 下调到当前真实行数（<= 上限则移出基线）；
 * - 绝不自动吸纳新增违规文件，也绝不调高任何已有行数上限。
 */
export function pruneSlimGuardrailsBaseline({ root = process.cwd(), baselinePath = DEFAULT_BASELINE_REL, write = true } = {}) {
  const rootDir = resolve(root);
  const baselineAbs = resolve(rootDir, baselinePath);
  const before = loadBaseline(baselineAbs);
  const limit = before.cssMaxLinesLimit;
  const { cssFiles, testFiles } = scanWorkspace(rootDir);
  const cssFileSet = new Set(cssFiles);
  const testFileSet = new Set(testFiles);

  const nextOverrideCss = before.overrideCssFiles.filter((rel) => cssFileSet.has(rel) && isOverrideCss(rel));
  const removedOverrideCss = before.overrideCssFiles.length - nextOverrideCss.length;

  const nextCssMaxLines = {};
  let removedCssMaxLines = 0;
  let loweredCssMaxLines = 0;
  for (const [rel, oldCap] of Object.entries(before.cssMaxLines)) {
    if (!cssFileSet.has(rel)) {
      removedCssMaxLines++;
      continue;
    }
    const lines = countPhysicalLines(readFileSync(join(rootDir, rel), 'utf8'));
    if (lines <= limit) {
      removedCssMaxLines++;
      continue;
    }
    if (lines < oldCap) {
      nextCssMaxLines[rel] = lines;
      loweredCssMaxLines++;
    } else {
      nextCssMaxLines[rel] = oldCap;
    }
  }

  const nextLegacyTests = before.legacyTestFiles.filter((rel) => testFileSet.has(rel) && classifyTestViolation(rel) !== null);
  const removedLegacyTests = before.legacyTestFiles.length - nextLegacyTests.length;

  const after = {
    cssMaxLinesLimit: limit,
    overrideCssFiles: nextOverrideCss,
    cssMaxLines: nextCssMaxLines,
    legacyTestFiles: nextLegacyTests,
  };

  const beforeText = JSON.stringify(before, null, 2) + '\n';
  const afterText = JSON.stringify(after, null, 2) + '\n';
  const changed = beforeText !== afterText;
  if (write && changed) {
    writeFileSync(baselineAbs, afterText, 'utf8');
  }

  return {
    before,
    after,
    changed,
    removedOverrideCss,
    removedCssMaxLines,
    loweredCssMaxLines,
    removedLegacyTests,
  };
}

function parseArgs(argv) {
  let root = process.cwd();
  let baselinePath = DEFAULT_BASELINE_REL;
  let pruneBaseline = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--prune-baseline') {
      pruneBaseline = true;
    } else if (arg === '--root') {
      const value = argv[++i];
      if (!value) throw new Error('--root 需要目录参数');
      root = resolve(value);
    } else if (arg.startsWith('--root=')) {
      root = resolve(arg.slice('--root='.length));
    } else if (arg === '--baseline') {
      const value = argv[++i];
      if (!value) throw new Error('--baseline 需要文件路径参数');
      baselinePath = value;
    } else if (arg.startsWith('--baseline=')) {
      baselinePath = arg.slice('--baseline='.length);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return { root, baselinePath, pruneBaseline };
}

export function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    console.error(`参数错误：${error.message}`);
    console.error('用法：node scripts/check-slim-guardrails.mjs [--root <dir>] [--baseline <path>] [--prune-baseline]');
    return 2;
  }

  try {
    if (opts.pruneBaseline) {
      const pruned = pruneSlimGuardrailsBaseline({ root: opts.root, baselinePath: opts.baselinePath, write: true });
      if (pruned.changed) {
        console.log(
          `防反弹基线已收紧：移除覆写 CSS ${pruned.removedOverrideCss} 项、移除超大 CSS ${pruned.removedCssMaxLines} 项、下调 CSS 行上限 ${pruned.loweredCssMaxLines} 项、移除老测试 ${pruned.removedLegacyTests} 项。`,
        );
      } else {
        console.log('防反弹基线已是最紧状态，无需更新。');
      }
    }

    const result = checkSlimGuardrails({ root: opts.root, baselinePath: opts.baselinePath });
    const { stats, violations } = result;
    if (violations.length) {
      console.error(`瘦身防反弹门禁失败（${violations.length} 项违规）：`);
      for (const item of violations) console.error(`- ${item.message}`);
      return 1;
    }

    const prunable = stats.overrideCssDeleted + stats.cssMaxLinesDeleted + stats.cssMaxLinesTightenable + stats.legacyTestDeleted;
    const pruneHint = prunable > 0 ? `（含 ${prunable} 项已缩减/已删除条目，可运行 --prune-baseline 收紧基线）` : '';
    console.log(
      `瘦身防反弹门禁通过：扫描 CSS ${stats.cssFilesScanned} 份、测试 ${stats.testFilesScanned} 份；基线存量 覆写 CSS ${stats.overrideCssPresent}/${stats.overrideCssBaseline}、超大 CSS(> ${stats.cssMaxLinesLimit} 行) ${stats.cssMaxLinesPresent}/${stats.cssMaxLinesBaseline}、历史碎片测试 ${stats.legacyTestPresent}/${stats.legacyTestBaseline}${pruneHint}`,
    );
    return 0;
  } catch (error) {
    console.error(`瘦身防反弹门禁执行失败：${error.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = main();
}
