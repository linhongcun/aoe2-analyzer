/**
 * Issue 1563 / Issue 1564: CLI entrypoint for generating and checking all 6 land evaluation slices
 * (data/game/civ_evaluation.json + 5 lazy-loaded age x goldState JSON snapshots).
 * Pure library logic lives in scripts/civ_evaluation_lib.ts (zero import side effects).
 *
 * Usage:
 *   npx vite-node scripts/civ_evaluation_build.ts [--check]
 *   npx vite-node scripts/civ_evaluation_build.ts [--check] [--age 2|3|4] [--gold full|none] [--out <path>] [--civ <CivEn>]
 */
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  ALL_LAND_SLICES,
  DEFAULT_LAND_SLICE,
  landSliceFilename,
  landSliceKey,
  type CivEvalSlice,
  type EvalAge,
  type GoldState,
} from '../src/domain/civEvaluationTypes';
import {
  buildAllLandEvaluations,
  buildCivEvaluation,
  civEvaluationDestForSlice,
  DEFAULT_CIV_EVALUATION_DEST,
  formatCivEvaluationJson,
  loadCivEvalContext,
} from './civ_evaluation_lib';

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

interface ParsedArgs {
  check: boolean;
  singleSlice: boolean;
  slice: CivEvalSlice;
  out?: string;
  civList?: string[];
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  let check = false;
  let out: string | undefined;
  let age: EvalAge | undefined;
  let gold: GoldState | undefined;
  const civs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--check') check = true;
    else if (arg === '--out') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('--out requires a file path');
      out = next;
    } else if (arg === '--age') {
      const next = argv[++i];
      if (next !== '2' && next !== '3' && next !== '4') throw new Error('--age requires 2, 3, or 4');
      age = Number(next) as EvalAge;
    } else if (arg === '--gold') {
      const next = argv[++i];
      if (next !== 'full' && next !== 'none') throw new Error('--gold requires full or none');
      gold = next;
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
  const slice: CivEvalSlice = {
    age: age ?? DEFAULT_LAND_SLICE.age,
    goldState: gold ?? DEFAULT_LAND_SLICE.goldState,
    theater: 'land',
  };
  const singleSlice = age !== undefined || gold !== undefined || out !== undefined || civs.length > 0;
  const effectiveOut = resolve(out ?? civEvaluationDestForSlice(slice));
  if (civs.length && targetsProtectedOutput(effectiveOut)) {
    throw new Error('--civ requires an explicit --out path outside data/game and distinct from the default snapshot');
  }
  return {
    check,
    singleSlice,
    slice,
    ...(singleSlice ? { out: effectiveOut } : {}),
    ...(civs.length ? { civList: civs } : {}),
  };
}

const args = parseArgs(process.argv.slice(2));
const ctx = loadCivEvalContext();

if (args.singleSlice) {
  const out = args.out!;
  if (args.check && !existsSync(out)) {
    throw new Error(`${basename(out)} missing; run npx vite-node scripts/civ_evaluation_build.ts`);
  }
  const payload = buildCivEvaluation(ctx, { slice: args.slice, ...(args.civList ? { civList: args.civList } : {}) });
  const text = formatCivEvaluationJson(payload);
  if (args.check) {
    if (readFileSync(out, 'utf8') !== text) {
      throw new Error(`${basename(out)} drift; run npx vite-node scripts/civ_evaluation_build.ts`);
    }
    console.log(
      `civ evaluation slice ${landSliceKey(args.slice.age, args.slice.goldState)} pinned reproduction OK (${payload.meta.civCount} civs, DE ${payload.meta.patch})`,
    );
  } else {
    writeFileSync(out, text, 'utf8');
    console.log(`wrote ${out} (${landSliceKey(args.slice.age, args.slice.goldState)}, ${payload.meta.civCount} civs, DE ${payload.meta.patch})`);
  }
} else {
  const all = buildAllLandEvaluations(ctx);
  for (const slice of ALL_LAND_SLICES) {
    const key = landSliceKey(slice.age, slice.goldState);
    const filename = landSliceFilename(slice.age, slice.goldState);
    const dest = civEvaluationDestForSlice(slice);
    const payload = all[key];
    const text = formatCivEvaluationJson(payload);
    if (args.check) {
      if (!existsSync(dest)) {
        throw new Error(`${filename} missing; run npx vite-node scripts/civ_evaluation_build.ts`);
      }
      if (readFileSync(dest, 'utf8') !== text) {
        throw new Error(`${filename} drift; run npx vite-node scripts/civ_evaluation_build.ts`);
      }
    } else {
      writeFileSync(dest, text, 'utf8');
      console.log(`wrote ${filename} (${text.length} B, ${payload.meta.civCount} civs)`);
    }
  }
  if (args.check) {
    console.log(`civ evaluation all 6 slices pinned reproduction OK (${all.a4_full.meta.civCount} civs, DE ${all.a4_full.meta.patch})`);
  }
}
