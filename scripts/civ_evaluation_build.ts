/**
 * Issue 1563: CLI entrypoint for generating and checking data/game/civ_evaluation.json.
 * Pure library logic lives in scripts/civ_evaluation_lib.ts (zero import side effects).
 *
 * Usage:
 *   npx vite-node scripts/civ_evaluation_build.ts [--check] [--out <path>] [--civ <CivEn>]
 */
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { buildCivEvaluation, DEFAULT_CIV_EVALUATION_DEST, formatCivEvaluationJson } from './civ_evaluation_lib';

function resolvePathBestEffort(p: string): string {
  let cur = resolve(p);
  const tail: string[] = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) return resolve(p);
    tail.unshift(basename(cur));
    cur = parent;
  }
  return join(realpathSync(cur), ...tail);
}

function isInsideDir(filePath: string, dirPath: string): boolean {
  const rel = relative(dirPath, filePath);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function targetsProtectedOutput(candidate: string, defaultDest = DEFAULT_CIV_EVALUATION_DEST): boolean {
  const outPath = resolvePathBestEffort(candidate);
  const defaultPath = resolvePathBestEffort(defaultDest);
  const gameDir = resolvePathBestEffort(dirname(defaultDest));
  if (outPath === defaultPath || isInsideDir(outPath, gameDir)) return true;
  if (existsSync(outPath) && existsSync(defaultPath)) {
    const sa = statSync(outPath);
    const sb = statSync(defaultPath);
    if (sa.dev === sb.dev && sa.ino === sb.ino) return true;
  }
  return false;
}

function parseArgs(argv: readonly string[]): { check: boolean; out: string; civList?: string[] } {
  let check = false;
  let out = DEFAULT_CIV_EVALUATION_DEST;
  const civs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--check') check = true;
    else if (arg === '--out') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('--out requires a file path');
      out = next;
    } else if (arg === '--civ') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('--civ requires a civilization name');
      const names = next
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!names.length) throw new Error('--civ requires a civilization name');
      civs.push(...names);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (civs.length && targetsProtectedOutput(out)) {
    throw new Error('--civ requires an explicit --out path outside data/game and distinct from the default snapshot');
  }
  return { check, out: resolve(out), ...(civs.length ? { civList: civs } : {}) };
}

const { check, out, civList } = parseArgs(process.argv.slice(2));
if (check && !existsSync(out)) {
  throw new Error('civ_evaluation.json missing; run npx vite-node scripts/civ_evaluation_build.ts');
}
const payload = buildCivEvaluation(undefined, civList ? { civList } : {});
const text = formatCivEvaluationJson(payload);
if (check) {
  if (readFileSync(out, 'utf8') !== text) {
    throw new Error('civ_evaluation.json drift; run npx vite-node scripts/civ_evaluation_build.ts');
  }
  console.log(`civ evaluation pinned reproduction OK (${payload.meta.civCount} civs, DE ${payload.meta.patch})`);
} else {
  writeFileSync(out, text, 'utf8');
  console.log(`wrote ${out} (${payload.meta.civCount} civs, DE ${payload.meta.patch})`);
}
