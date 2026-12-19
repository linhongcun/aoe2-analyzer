/**
 * 零功能损失瘦身防反弹门禁自测（Issue 2391）。
 * 使用临时目录验证 CSS 覆写拦截、CSS 行数棘轮、测试碎片化/单文明平铺拦截、
 * 基线删除静默放行及 --prune-baseline 棘轮收紧逻辑。
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkSlimGuardrails,
  classifyTestViolation,
  countPhysicalLines,
  DEFAULT_BASELINE_REL,
  hasIssueNumber,
  isFlatCivFormationTest,
  isOverrideCss,
  loadBaseline,
  pruneSlimGuardrailsBaseline,
  // @ts-expect-error 纯 JS 门禁脚本
} from '../../scripts/check-slim-guardrails.mjs';

const SCRIPT_PATH = resolve('scripts/check-slim-guardrails.mjs');
const tmpDirs: string[] = [];

function createFixtureWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'aoe2-slim-guardrails-'));
  tmpDirs.push(root);
  return root;
}

function writeRel(root: string, rel: string, content: string) {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
}

function cssLines(count: number) {
  return Array.from({ length: count }, (_, i) => `.c-${i} { color: inherit; }`).join('\n') + '\n';
}

function writeBaseline(
  root: string,
  baseline: {
    cssMaxLinesLimit?: number;
    overrideCssFiles: string[];
    cssMaxLines: Record<string, number>;
    legacyTestFiles: string[];
  },
) {
  writeRel(
    root,
    DEFAULT_BASELINE_REL,
    JSON.stringify(
      {
        cssMaxLinesLimit: baseline.cssMaxLinesLimit ?? 600,
        overrideCssFiles: baseline.overrideCssFiles,
        cssMaxLines: baseline.cssMaxLines,
        legacyTestFiles: baseline.legacyTestFiles,
      },
      null,
      2,
    ) + '\n',
  );
}

afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('slim guardrails classifiers', () => {
  it('distinguishes 3-4 digit issue numbers from valid domain numbers', () => {
    expect(hasIssueNumber('duel2230Result')).toBe(true);
    expect(hasIssueNumber('sandbox-clarity-growth-2341')).toBe(true);
    expect(hasIssueNumber('duelPreset372')).toBe(true);
    expect(hasIssueNumber('v0280-281')).toBe(true);

    expect(hasIssueNumber('sim2dEngine')).toBe(false);
    expect(hasIssueNumber('sim2dScale120')).toBe(false);
    expect(hasIssueNumber('duel-1v1')).toBe(false);
    expect(hasIssueNumber('mobile-360')).toBe(false);
    expect(hasIssueNumber('viewport-1280')).toBe(false);
    expect(hasIssueNumber('battle-120v120')).toBe(false);
    expect(hasIssueNumber('budget-200pop')).toBe(false);
    expect(hasIssueNumber('breakEven2dView')).toBe(false);
  });

  it('detects override CSS and single-civ flat formation tests without false positives', () => {
    expect(isOverrideCss('src/features/duel/duel-d2.css')).toBe(true);
    expect(isOverrideCss('src/features/duel/duel-d2-mobile.css')).toBe(true);
    expect(isOverrideCss('src/features/builds/custom/sandboxPlanView2341.css')).toBe(true);
    expect(isOverrideCss('src/features/duel/battle-replay.css')).toBe(false);
    expect(isOverrideCss('src/shared/styles/layout-360.css')).toBe(false);

    expect(isFlatCivFormationTest('tests/unit/civFormations2096Franks.test.ts')).toBe(true);
    expect(isFlatCivFormationTest('tests/unit/civFormationsFranks.test.ts')).toBe(true);
    expect(isFlatCivFormationTest('tests/e2e/formations-2096-franks.spec.ts')).toBe(true);
    expect(isFlatCivFormationTest('tests/e2e/formations-franks.spec.ts')).toBe(true);

    expect(isFlatCivFormationTest('tests/unit/civFormationsAndRankSources.test.ts')).toBe(false);
    expect(isFlatCivFormationTest('tests/unit/civFormationsDomain.test.ts')).toBe(false);
    expect(isFlatCivFormationTest('tests/e2e/formations.spec.ts')).toBe(false);
    expect(isFlatCivFormationTest('tests/e2e/formations-core.spec.ts')).toBe(false);

    expect(classifyTestViolation('tests/unit/duel2401.test.ts')).toBe('issue-numbered');
    expect(classifyTestViolation('tests/e2e/formations-celts.spec.ts')).toBe('flat-civ-formation');
    expect(classifyTestViolation('tests/unit/sim2dScale120.test.ts')).toBeNull();
    expect(classifyTestViolation('tests/e2e/duel-core.spec.ts')).toBeNull();
    expect(countPhysicalLines('a\nb\n')).toBe(2);
    expect(countPhysicalLines('a\nb')).toBe(2);
    expect(countPhysicalLines('')).toBe(0);
  });
});

describe('slim guardrails workspace enforcement & ratchet', () => {
  it('passes valid files and silently allows deleting baselined files', () => {
    const root = createFixtureWorkspace();
    writeBaseline(root, {
      overrideCssFiles: ['src/features/duel/legacy-d2.css'],
      cssMaxLines: { 'src/features/duel/deleted-big.css': 720 },
      legacyTestFiles: ['tests/unit/legacy2100.test.ts', 'tests/e2e/formations-2096-franks.spec.ts'],
    });
    writeRel(root, 'src/features/duel/clean.css', cssLines(600));
    writeRel(root, 'tests/unit/duelCore.test.ts', '// valid\n');
    writeRel(root, 'tests/unit/sim2dScale120.test.ts', '// valid\n');
    writeRel(root, 'tests/unit/civFormationsAndRankSources.test.ts', '// valid\n');
    writeRel(root, 'tests/e2e/formations-core.spec.ts', '// valid\n');

    const res = checkSlimGuardrails({ root });
    expect(res.ok).toBe(true);
    expect(res.violations).toEqual([]);
    expect(res.stats.overrideCssDeleted).toBe(1);
    expect(res.stats.cssMaxLinesDeleted).toBe(1);
    expect(res.stats.legacyTestDeleted).toBe(2);
  });

  it('blocks new override CSS, >600-line new CSS, and oversized baselined CSS growth', () => {
    const root = createFixtureWorkspace();
    writeBaseline(root, {
      overrideCssFiles: [],
      cssMaxLines: { 'src/features/maps/maps.css': 700 },
      legacyTestFiles: [],
    });
    writeRel(root, 'src/features/duel/new-d2.css', cssLines(10));
    writeRel(root, 'src/features/builds/panel-2401.css', cssLines(10));
    writeRel(root, 'src/features/techs/too-big.css', cssLines(601));
    writeRel(root, 'src/features/maps/maps.css', cssLines(701));

    const res = checkSlimGuardrails({ root });
    expect(res.ok).toBe(false);
    expect(res.violations.map((v: { kind: string; file: string }) => `${v.kind}:${v.file}`).sort()).toEqual([
      'css-max-lines:src/features/maps/maps.css',
      'css-max-lines:src/features/techs/too-big.css',
      'override-css:src/features/builds/panel-2401.css',
      'override-css:src/features/duel/new-d2.css',
    ]);

    // Shrinking the baselined CSS passes the cssMaxLines check
    writeRel(root, 'src/features/maps/maps.css', cssLines(650));
    const afterShrink = checkSlimGuardrails({ root });
    expect(afterShrink.violations.some((v: { file: string }) => v.file === 'src/features/maps/maps.css')).toBe(false);
    expect(afterShrink.stats.cssMaxLinesTightenable).toBe(1);
  });

  it('blocks new issue-numbered tests and single-civ flat formation tests', () => {
    const root = createFixtureWorkspace();
    writeBaseline(root, { overrideCssFiles: [], cssMaxLines: {}, legacyTestFiles: [] });
    writeRel(root, 'tests/unit/duel2401.test.ts', '// bad\n');
    writeRel(root, 'tests/e2e/maps-2402.spec.ts', '// bad\n');
    writeRel(root, 'tests/unit/civFormationsFranks.test.ts', '// bad\n');
    writeRel(root, 'tests/e2e/formations-franks.spec.ts', '// bad\n');

    const res = checkSlimGuardrails({ root });
    expect(res.ok).toBe(false);
    expect(res.violations).toHaveLength(4);
    expect(res.violations.map((v: { file: string }) => v.file).sort()).toEqual([
      'tests/e2e/formations-franks.spec.ts',
      'tests/e2e/maps-2402.spec.ts',
      'tests/unit/civFormationsFranks.test.ts',
      'tests/unit/duel2401.test.ts',
    ]);
  });

  it('tightens baseline with --prune-baseline without absorbing new violations', () => {
    const root = createFixtureWorkspace();
    writeBaseline(root, {
      overrideCssFiles: ['src/features/duel/keep-d2.css', 'src/features/duel/gone-d2.css'],
      cssMaxLines: {
        'src/features/maps/shrunk-still-big.css': 800,
        'src/features/maps/shrunk-under-limit.css': 700,
        'src/features/maps/deleted.css': 650,
      },
      legacyTestFiles: ['tests/unit/keep2100.test.ts', 'tests/unit/deleted2101.test.ts'],
    });
    writeRel(root, 'src/features/duel/keep-d2.css', cssLines(50));
    writeRel(root, 'src/features/maps/shrunk-still-big.css', cssLines(640));
    writeRel(root, 'src/features/maps/shrunk-under-limit.css', cssLines(580));
    writeRel(root, 'tests/unit/keep2100.test.ts', '// keep\n');

    const run = spawnSync(process.execPath, [SCRIPT_PATH, '--root', root, '--prune-baseline'], { encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    const updated = JSON.parse(readFileSync(join(root, DEFAULT_BASELINE_REL), 'utf8'));
    expect(updated).toEqual({
      cssMaxLinesLimit: 600,
      overrideCssFiles: ['src/features/duel/keep-d2.css'],
      cssMaxLines: {
        'src/features/maps/shrunk-still-big.css': 640,
      },
      legacyTestFiles: ['tests/unit/keep2100.test.ts'],
    });

    // Adding a new violation must still fail even with --prune-baseline and must not be absorbed
    writeRel(root, 'tests/unit/newBad2499.test.ts', '// bad\n');
    const prunedWithViolation = pruneSlimGuardrailsBaseline({ root, write: true });
    expect(prunedWithViolation.after.legacyTestFiles).not.toContain('tests/unit/newBad2499.test.ts');
    const runFail = spawnSync(process.execPath, [SCRIPT_PATH, '--root', root, '--prune-baseline'], { encoding: 'utf8' });
    expect(runFail.status).toBe(1);
    expect(runFail.stderr).toContain('tests/unit/newBad2499.test.ts');

    // Removing all remaining baselined files and pruning down to zero works cleanly and still rejects re-introduction
    rmSync(join(root, 'tests/unit/newBad2499.test.ts'));
    rmSync(join(root, 'src/features/duel/keep-d2.css'));
    rmSync(join(root, 'src/features/maps/shrunk-still-big.css'));
    rmSync(join(root, 'tests/unit/keep2100.test.ts'));
    const prunedZero = pruneSlimGuardrailsBaseline({ root, write: true });
    expect(prunedZero.after).toEqual({
      cssMaxLinesLimit: 600,
      overrideCssFiles: [],
      cssMaxLines: {},
      legacyTestFiles: [],
    });
    expect(checkSlimGuardrails({ root }).ok).toBe(true);
    expect(pruneSlimGuardrailsBaseline({ root, write: true }).changed).toBe(false);
    writeRel(root, 'tests/unit/keep2100.test.ts', '// re-introduced\n');
    expect(checkSlimGuardrails({ root }).ok).toBe(false);
  });

  it('passes against the real repository and excludes retired v0 / duelPreset372 files from baseline', () => {
    const res = checkSlimGuardrails();
    expect(res.ok, res.violations.map((v: { message: string }) => v.message).join('\n')).toBe(true);
    const baseline = loadBaseline(resolve(DEFAULT_BASELINE_REL));
    expect(baseline.cssMaxLinesLimit).toBe(600);
    expect(Array.isArray(baseline.overrideCssFiles)).toBe(true);
    expect(typeof baseline.cssMaxLines).toBe('object');
    expect(Array.isArray(baseline.legacyTestFiles)).toBe(true);
    expect(baseline.legacyTestFiles.some((f: string) => /\/v0\d+|duelPreset372/.test(f))).toBe(false);
  });
});
