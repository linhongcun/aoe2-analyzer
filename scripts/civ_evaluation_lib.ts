/**
 * Issue 1563 / Issue 1564 / Issue 1565: Pure build-time library for generating all 9 evaluation slices
 * (6 land slices + 3 independent naval slices).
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
import { evaluateNavalCivs } from '../src/domain/civEvaluationNaval';
import {
  ALL_LAND_SLICES,
  ALL_NAVAL_SLICES,
  DEFAULT_LAND_SLICE,
  landSliceFilename,
  landSliceKey,
  navalSliceFilename,
  navalSliceKey,
  type ArmyResearchLite,
  type AxisStatus,
  type CivEvalContext,
  type CivEvalRuntimeEntry,
  type CivEvalSlice,
  type CivEvaluationData,
  type CivEvaluationRuntimeData,
  type EvalAge,
  type GenerateResourceLite,
  type GoldState,
  type LandEvalSliceKey,
  type NavalCivEvalRuntimeEntry,
  type NavalEvalSliceKey,
  type NavalEvaluationData,
  type NavalEvaluationRuntimeData,
  type RelicIncomeLite,
  type UnitRankCache,
} from '../src/domain/civEvaluationTypes';
import type { Trees } from '../src/domain/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_CIV_EVALUATION_DEST = resolve(ROOT, 'data/game/civ_evaluation.json');

export function civEvaluationDestForSlice(slice: { age: EvalAge; goldState: GoldState }): string {
  return resolve(ROOT, 'data/game', landSliceFilename(slice.age, slice.goldState));
}

export function civEvaluationNavalDestForAge(age: EvalAge): string {
  return resolve(ROOT, 'data/game', navalSliceFilename(age));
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
  const armyResearch = readJson<ArmyResearchLite>('data/game/army_research.json');
  return {
    civs,
    core: CORE,
    trees,
    eco: ECO,
    relicIncome: RELIC_INCOME_RAW as RelicIncomeLite,
    generateResource,
    armyResearch,
    metaSource: {
      patch: String(pins.patch.build),
      date: pins.patch.date,
      commit: pins.sources.dat.commit,
      sha256: pins.sources.dat.sha256,
    },
  };
}

function assertKnownCivs(ctx: CivEvalContext, civList?: readonly string[]): void {
  if (!civList) return;
  const known = new Set(ctx.civs.map((c) => c.en));
  for (const civEn of civList) {
    if (!known.has(civEn)) throw new Error(`未知文明：${civEn}`);
  }
}

export function buildCivEvaluation(
  ctx: CivEvalContext = loadCivEvalContext(),
  opts: { slice?: CivEvalSlice; civList?: readonly string[]; fullRef?: CivEvaluationData; unitRankCache?: UnitRankCache } = {},
): CivEvaluationData {
  assertKnownCivs(ctx, opts.civList);
  return evaluateCivs(ctx, opts.slice ?? DEFAULT_LAND_SLICE, {
    ...(opts.civList ? { civList: opts.civList } : {}),
    ...(opts.fullRef ? { fullRef: opts.fullRef } : {}),
    ...(opts.unitRankCache ? { unitRankCache: opts.unitRankCache } : {}),
  });
}

export function buildNavalEvaluation(
  ctx: CivEvalContext = loadCivEvalContext(),
  opts: { age?: EvalAge; civList?: readonly string[]; unitRankCache?: UnitRankCache } = {},
): NavalEvaluationData {
  assertKnownCivs(ctx, opts.civList);
  return evaluateNavalCivs(ctx, opts.age ?? 4, {
    ...(opts.civList ? { civList: opts.civList } : {}),
    ...(opts.unitRankCache ? { unitRankCache: opts.unitRankCache } : {}),
  });
}

/**
 * Computes all 6 land slices sequentially sharing one age-isolated UnitRankCache (`${age}:${unitId}`),
 * passing each age's full payload as fullRef to its same-age none slice.
 */
export function buildAllLandEvaluations(
  ctx: CivEvalContext = loadCivEvalContext(),
  unitRankCache: UnitRankCache = new Map(),
): Record<LandEvalSliceKey, CivEvaluationData> {
  const out = {} as Record<LandEvalSliceKey, CivEvaluationData>;
  for (const slice of ALL_LAND_SLICES) {
    const key = landSliceKey(slice.age, slice.goldState);
    const fullRef = slice.goldState === 'none' ? out[landSliceKey(slice.age, 'full')] : undefined;
    out[key] = buildCivEvaluation(ctx, { slice, fullRef, unitRankCache });
  }
  return out;
}

/** Computes all 3 naval slices (Imperial / Castle / Feudal) sharing an age-isolated UnitRankCache. */
export function buildAllNavalEvaluations(
  ctx: CivEvalContext = loadCivEvalContext(),
  unitRankCache: UnitRankCache = new Map(),
): Record<NavalEvalSliceKey, NavalEvaluationData> {
  const out = {} as Record<NavalEvalSliceKey, NavalEvaluationData>;
  for (const slice of ALL_NAVAL_SLICES) {
    const key = navalSliceKey(slice.age);
    out[key] = buildNavalEvaluation(ctx, { age: slice.age, unitRankCache });
  }
  return out;
}

/** Projects full land evaluation payload down to the minimal Level B runtime JSON contract. */
export function slimCivEvaluation(full: CivEvaluationData): CivEvaluationRuntimeData {
  const civs: Record<string, CivEvalRuntimeEntry> = {};
  for (const [en, entry] of Object.entries(full.civs)) {
    const field = (ax: { score: number; status: AxisStatus; lines: readonly { id: number; zh: string }[] }) =>
      ax.status === 'ok' && ax.lines.length > 0
        ? { score: ax.score, status: ax.status, lines: [{ id: ax.lines[0]!.id, zh: ax.lines[0]!.zh }] }
        : { score: ax.score, status: ax.status };
    const plain = (ax: { score: number; status: AxisStatus }) => ({ score: ax.score, status: ax.status });
    civs[en] = {
      scores: entry.scores,
      axes: {
        cavalry: field(entry.axes.cavalry),
        ranged: field(entry.axes.ranged),
        infantry: field(entry.axes.infantry),
        siege: field(entry.axes.siege),
        monk: field(entry.axes.monk),
        defense: plain(entry.axes.defense),
        economy: plain(entry.axes.economy),
      },
    };
  }
  return { schemaVersion: full.schemaVersion, meta: full.meta, axes: full.axes, civs };
}

/** Projects full naval evaluation payload down to the minimal runtime JSON contract. */
export function slimNavalEvaluation(full: NavalEvaluationData): NavalEvaluationRuntimeData {
  const civs: Record<string, NavalCivEvalRuntimeEntry> = {};
  for (const [en, entry] of Object.entries(full.civs)) {
    const pick = <S extends string>(ax: { score: number; status: S }) => ({ score: ax.score, status: ax.status });
    civs[en] = {
      scores: entry.scores,
      axes: {
        galley: pick(entry.axes.galley),
        fire: pick(entry.axes.fire),
        hulk: pick(entry.axes.hulk),
        demo: pick(entry.axes.demo),
        siege_ship: pick(entry.axes.siege_ship),
        water_eco: pick(entry.axes.water_eco),
      },
    };
  }
  return { schemaVersion: full.schemaVersion, meta: full.meta, axes: full.axes, civs };
}

/** Formats evaluation payload (land or naval, full or runtime) as deterministic compact JSON with trailing newline. */
export function formatCivEvaluationJson(
  payload: CivEvaluationData | NavalEvaluationData | CivEvaluationRuntimeData | NavalEvaluationRuntimeData,
): string {
  return JSON.stringify(payload) + '\n';
}
