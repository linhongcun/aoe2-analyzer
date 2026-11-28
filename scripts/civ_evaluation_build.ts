/**
 * Issue 1563 / Issue 1564 / Issue 1565: CLI entrypoint for generating and checking all 9 evaluation slices
 * (6 land slices + 3 independent naval slices).
 * Pure library logic lives in scripts/civ_evaluation_lib.ts (zero import side effects).
 *
 * Usage:
 *   npx vite-node scripts/civ_evaluation_build.ts [--check]
 *   npx vite-node scripts/civ_evaluation_build.ts [--check] [--theater land|naval] [--age 2|3|4] [--gold full|none] [--out <path>] [--civ <CivEn>]
 */
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  ALL_LAND_SLICES,
  ALL_NAVAL_SLICES,
  DEFAULT_LAND_SLICE,
  landSliceFilename,
  landSliceKey,
  navalSliceFilename,
  navalSliceKey,
  type CivEvalSlice,
  type EvalAge,
  type EvalTheater,
  type GoldState,
  type UnitRankCache,
} from '../src/domain/civEvaluationTypes';
import {
  buildAllLandEvaluations,
  buildAllNavalEvaluations,
  buildCivEvaluation,
  buildNavalEvaluation,
  civEvaluationDestForSlice,
  civEvaluationNavalDestForAge,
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
  mode: 'all' | 'theater-all' | 'single';
  theater?: EvalTheater;
  slice: CivEvalSlice;
  out?: string;
  civList?: string[];
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  let check = false;
  let out: string | undefined;
  let theater: EvalTheater | undefined;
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
    } else if (arg === '--theater') {
      const next = argv[++i];
      if (next !== 'land' && next !== 'naval') throw new Error('--theater requires land or naval');
      theater = next;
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
  if (theater === 'naval' && gold === 'none') {
    throw new Error('Naval theater does not support --gold none (all 25 combat warships cost gold)');
  }
  const effectiveTheater: EvalTheater = theater ?? 'land';
  const slice: CivEvalSlice = {
    age: age ?? DEFAULT_LAND_SLICE.age,
    goldState: effectiveTheater === 'naval' ? 'full' : (gold ?? DEFAULT_LAND_SLICE.goldState),
    theater: effectiveTheater,
  };
  const isSingle = age !== undefined || gold !== undefined || out !== undefined || civs.length > 0;
  const mode: ParsedArgs['mode'] = isSingle ? 'single' : theater ? 'theater-all' : 'all';
  const defaultDest = effectiveTheater === 'naval' ? civEvaluationNavalDestForAge(slice.age) : civEvaluationDestForSlice(slice);
  const effectiveOut = resolve(out ?? defaultDest);
  if (civs.length && targetsProtectedOutput(effectiveOut)) {
    throw new Error('--civ requires an explicit --out path outside data/game and distinct from the default snapshot');
  }
  return {
    check,
    mode,
    ...(theater ? { theater } : {}),
    slice,
    ...(isSingle ? { out: effectiveOut } : {}),
    ...(civs.length ? { civList: civs } : {}),
  };
}

function writeOrCheckFile(dest: string, filename: string, text: string, check: boolean, civCount: number): void {
  if (check) {
    if (!existsSync(dest)) {
      throw new Error(`${filename} missing; run npx vite-node scripts/civ_evaluation_build.ts`);
    }
    if (readFileSync(dest, 'utf8') !== text) {
      throw new Error(`${filename} drift; run npx vite-node scripts/civ_evaluation_build.ts`);
    }
  } else {
    writeFileSync(dest, text, 'utf8');
    console.log(`wrote ${filename} (${text.length} B, ${civCount} civs)`);
  }
}

const args = parseArgs(process.argv.slice(2));
const ctx = loadCivEvalContext();

if (args.mode === 'single') {
  const out = args.out!;
  if (args.check && !existsSync(out)) {
    throw new Error(`${basename(out)} missing; run npx vite-node scripts/civ_evaluation_build.ts`);
  }
  const payload =
    args.slice.theater === 'naval'
      ? buildNavalEvaluation(ctx, { age: args.slice.age, ...(args.civList ? { civList: args.civList } : {}) })
      : buildCivEvaluation(ctx, { slice: args.slice, ...(args.civList ? { civList: args.civList } : {}) });
  const text = formatCivEvaluationJson(payload);
  const label = args.slice.theater === 'naval' ? navalSliceKey(args.slice.age) : landSliceKey(args.slice.age, args.slice.goldState);
  if (args.check) {
    if (readFileSync(out, 'utf8') !== text) {
      throw new Error(`${basename(out)} drift; run npx vite-node scripts/civ_evaluation_build.ts`);
    }
    console.log(`civ evaluation slice ${label} pinned reproduction OK (${payload.meta.civCount} civs, DE ${payload.meta.patch})`);
  } else {
    writeFileSync(out, text, 'utf8');
    console.log(`wrote ${out} (${label}, ${payload.meta.civCount} civs, DE ${payload.meta.patch})`);
  }
} else {
  const unitRankCache: UnitRankCache = new Map();
  const runLand = args.mode === 'all' || args.theater === 'land';
  const runNaval = args.mode === 'all' || args.theater === 'naval';
  let sliceCount = 0;

  if (runLand) {
    const allLand = buildAllLandEvaluations(ctx, unitRankCache);
    for (const slice of ALL_LAND_SLICES) {
      const key = landSliceKey(slice.age, slice.goldState);
      const payload = allLand[key];
      writeOrCheckFile(
        civEvaluationDestForSlice(slice),
        landSliceFilename(slice.age, slice.goldState),
        formatCivEvaluationJson(payload),
        args.check,
        payload.meta.civCount,
      );
      sliceCount++;
    }
  }
  if (runNaval) {
    const allNaval = buildAllNavalEvaluations(ctx, unitRankCache);
    for (const slice of ALL_NAVAL_SLICES) {
      const key = navalSliceKey(slice.age);
      const payload = allNaval[key];
      writeOrCheckFile(
        civEvaluationNavalDestForAge(slice.age),
        navalSliceFilename(slice.age),
        formatCivEvaluationJson(payload),
        args.check,
        payload.meta.civCount,
      );
      sliceCount++;
    }
  }
  if (args.check) {
    console.log(`civ evaluation all ${sliceCount} slices pinned reproduction OK (${ctx.civs.length} civs, DE ${ctx.metaSource.patch})`);
  }
}
