/**
 * Issue 1563: Pure build-time library for generating data/game/civ_evaluation.json.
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
  DEFAULT_LAND_SLICE,
  type CivEvalContext,
  type CivEvalSlice,
  type CivEvaluationData,
  type GenerateResourceLite,
  type RelicIncomeLite,
  type TradeIncomeLite,
} from '../src/domain/civEvaluationTypes';
import type { Trees } from '../src/domain/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_CIV_EVALUATION_DEST = resolve(ROOT, 'data/game/civ_evaluation.json');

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
  opts: { slice?: CivEvalSlice; civList?: readonly string[] } = {},
): CivEvaluationData {
  if (opts.civList) {
    const known = new Set(ctx.civs.map((c) => c.en));
    for (const civEn of opts.civList) {
      if (!known.has(civEn)) throw new Error(`未知文明：${civEn}`);
    }
  }
  return evaluateCivs(ctx, opts.slice ?? DEFAULT_LAND_SLICE, opts.civList ? { civList: opts.civList } : undefined);
}

/** Formats evaluation payload as deterministic compact JSON with trailing newline. */
export function formatCivEvaluationJson(payload: CivEvaluationData): string {
  return JSON.stringify(payload) + '\n';
}
