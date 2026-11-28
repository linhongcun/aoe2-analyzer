/**
 * Issue 1563 / Issue 1564: Pure build-time library for generating all 6 land evaluation slices
 * (data/game/civ_evaluation.json + 5 lazy-loaded age x goldState slice files).
 * Side-effect-free module: importing this file never reads CLI args or writes files.
 * CLI entrypoint lives in scripts/civ_evaluation_build.ts.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE } from '../src/data/core';
import { ECO } from '../src/data/eco';
import { civs } from '../src/data/index';
import { RELIC_INCOME_RAW } from '../src/data/relicIncome';
import { evaluateCivs } from '../src/domain/civEvaluation';
import {
  ALL_LAND_SLICES,
  DEFAULT_LAND_SLICE,
  landSliceFilename,
  landSliceKey,
  type CivEvalContext,
  type CivEvalSlice,
  type CivEvaluationData,
  type EvalAge,
  type GenerateResourceLite,
  type GoldState,
  type LandEvalSliceKey,
  type RelicIncomeLite,
  type TradeIncomeLite,
  type UnitRankCache,
} from '../src/domain/civEvaluationTypes';
import type { Trees } from '../src/domain/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_CIV_EVALUATION_DEST = resolve(ROOT, 'data/game/civ_evaluation.json');

export function civEvaluationDestForSlice(slice: { age: EvalAge; goldState: GoldState }): string {
  return resolve(ROOT, 'data/game', landSliceFilename(slice.age, slice.goldState));
}

interface DataSourcesFile {
  patch: { build: number; date: string };
  sources: { dat: { commit: string; sha256: string } };
}

function readJson<T>(relPath: string): T {
  return JSON.parse(readFileSync(resolve(ROOT, relPath), 'utf8')) as T;
}

/** Loads all pinned game data into a pure CivEvalContext without side effects. */
export function loadCivEvalContext(): CivEvalContext {
  const pins = readJson<DataSourcesFile>('data/sources/data_sources.json');
  const trees = readJson<Trees>('data/game/trees.json');
  const generateResource = readJson<GenerateResourceLite>('data/game/generate_resource.json');
  const tradeIncome = readJson<TradeIncomeLite>('data/game/trade_income.json');
  return {
    civs,
    core: CORE,
    trees,
    eco: ECO,
    relicIncome: RELIC_INCOME_RAW as RelicIncomeLite,
    generateResource,
    tradeIncome,
    metaSource: {
      patch: String(pins.patch.build),
      date: pins.patch.date,
      commit: pins.sources.dat.commit,
      sha256: pins.sources.dat.sha256,
    },
  };
}

export function buildCivEvaluation(
  ctx: CivEvalContext = loadCivEvalContext(),
  opts: { slice?: CivEvalSlice; civList?: readonly string[]; fullRef?: CivEvaluationData; unitRankCache?: UnitRankCache } = {},
): CivEvaluationData {
  if (opts.civList) {
    const known = new Set(ctx.civs.map((c) => c.en));
    for (const civEn of opts.civList) {
      if (!known.has(civEn)) throw new Error(`未知文明：${civEn}`);
    }
  }
  return evaluateCivs(ctx, opts.slice ?? DEFAULT_LAND_SLICE, {
    ...(opts.civList ? { civList: opts.civList } : {}),
    ...(opts.fullRef ? { fullRef: opts.fullRef } : {}),
    ...(opts.unitRankCache ? { unitRankCache: opts.unitRankCache } : {}),
  });
}

/**
 * Computes all 6 land slices sequentially sharing one age-isolated UnitRankCache (`${age}:${unitId}`),
 * passing each age's full payload as fullRef to its same-age none slice.
 */
export function buildAllLandEvaluations(ctx: CivEvalContext = loadCivEvalContext()): Record<LandEvalSliceKey, CivEvaluationData> {
  const unitRankCache: UnitRankCache = new Map();
  const out = {} as Record<LandEvalSliceKey, CivEvaluationData>;
  for (const slice of ALL_LAND_SLICES) {
    const key = landSliceKey(slice.age, slice.goldState);
    const fullRef = slice.goldState === 'none' ? out[landSliceKey(slice.age, 'full')] : undefined;
    out[key] = buildCivEvaluation(ctx, { slice, fullRef, unitRankCache });
  }
  return out;
}

/** Formats evaluation payload as deterministic compact JSON with trailing newline. */
export function formatCivEvaluationJson(payload: CivEvaluationData): string {
  return JSON.stringify(payload) + '\n';
}
