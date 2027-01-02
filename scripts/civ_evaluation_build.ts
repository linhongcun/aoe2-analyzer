/**
 * CLI entrypoint for generating and checking all 9 civ evaluation slices (6 land + 3 naval).
 * Usage: npx vite-node scripts/civ_evaluation_build.ts [--check] [--theater land|naval] [--age 2|3|4] [--gold full|none] [--out <path>] [--civ <CivEn>]
 */
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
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
  slimCivEvaluation,
  slimNavalEvaluation,
} from './civ_evaluation_lib';
import { parseCivListArg, targetsProtectedOutput, writeOrCheckText } from './lib/cli-build';

const REPRO = 'npx vite-node scripts/civ_evaluation_build.ts';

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
      civs.push(...parseCivListArg(argv[++i]));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (theater === 'naval' && gold === 'none') throw new Error('Naval theater does not support --gold none (all 25 combat warships cost gold)');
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
  if (civs.length && targetsProtectedOutput(effectiveOut, DEFAULT_CIV_EVALUATION_DEST)) {
    throw new Error('--civ requires an explicit --out path outside data/game and distinct from the default snapshot');
  }
  return { check, mode, ...(theater ? { theater } : {}), slice, ...(isSingle ? { out: effectiveOut } : {}), ...(civs.length ? { civList: civs } : {}) };
}

const args = parseArgs(process.argv.slice(2));
const ctx = loadCivEvalContext();

if (args.mode === 'single') {
  const out = args.out!;
  if (args.check && !existsSync(out)) throw new Error(`${basename(out)} missing; run ${REPRO}`);
  const payload =
    args.slice.theater === 'naval'
      ? slimNavalEvaluation(buildNavalEvaluation(ctx, { age: args.slice.age, ...(args.civList ? { civList: args.civList } : {}) }))
      : slimCivEvaluation(buildCivEvaluation(ctx, { slice: args.slice, ...(args.civList ? { civList: args.civList } : {}) }));
  const label = args.slice.theater === 'naval' ? navalSliceKey(args.slice.age) : landSliceKey(args.slice.age, args.slice.goldState);
  writeOrCheckText(out, formatCivEvaluationJson(payload), {
    check: args.check,
    label: basename(out),
    reproduceCmd: REPRO,
    okMessage: `civ evaluation slice ${label} pinned reproduction OK (${payload.meta.civCount} civs, DE ${payload.meta.patch})`,
    wroteMessage: `wrote ${out} (${label}, ${payload.meta.civCount} civs, DE ${payload.meta.patch})`,
  });
} else {
  const unitRankCache: UnitRankCache = new Map();
  let sliceCount = 0;
  const emitSlice = (dest: string, filename: string, payload: Parameters<typeof formatCivEvaluationJson>[0]) => {
    const text = formatCivEvaluationJson(payload);
    writeOrCheckText(dest, text, {
      check: args.check,
      label: filename,
      reproduceCmd: REPRO,
      wroteMessage: `wrote ${filename} (${text.length} B, ${payload.meta.civCount} civs)`,
    });
    sliceCount++;
  };
  if (args.mode === 'all' || args.theater === 'land') {
    const allLand = buildAllLandEvaluations(ctx, unitRankCache);
    for (const slice of ALL_LAND_SLICES)
      emitSlice(
        civEvaluationDestForSlice(slice),
        landSliceFilename(slice.age, slice.goldState),
        slimCivEvaluation(allLand[landSliceKey(slice.age, slice.goldState)]),
      );
  }
  if (args.mode === 'all' || args.theater === 'naval') {
    const allNaval = buildAllNavalEvaluations(ctx, unitRankCache);
    for (const slice of ALL_NAVAL_SLICES)
      emitSlice(civEvaluationNavalDestForAge(slice.age), navalSliceFilename(slice.age), slimNavalEvaluation(allNaval[navalSliceKey(slice.age)]));
  }
  if (args.check) console.log(`civ evaluation all ${sliceCount} slices pinned reproduction OK (${ctx.civs.length} civs, DE ${ctx.metaSource.patch})`);
}
