/**
 * CLI entrypoint for generating and checking data/game/sim_research_prices.json.
 * Usage: npx vite-node scripts/sim_research_prices_build.ts [--check] [--out <path>] [--civ <CivEn>]
 */
import { existsSync } from 'node:fs';
import { ARMY_RESEARCH } from '../src/data/armyResearch';
import { CORE } from '../src/data/core';
import { parseStandardBuildArgs, writeOrCheckText } from './lib/cli-build';
import { buildSimResearchPrices, DEFAULT_SIM_RESEARCH_PRICES_DEST, formatSimResearchPricesJson } from './sim_research_prices_lib';

const REPRO = 'npx vite-node scripts/sim_research_prices_build.ts';
const { check, out, civList } = parseStandardBuildArgs(process.argv.slice(2), DEFAULT_SIM_RESEARCH_PRICES_DEST);
if (check && !existsSync(out)) throw new Error(`sim_research_prices.json missing; run ${REPRO}`);
const payload = buildSimResearchPrices(CORE, ARMY_RESEARCH, civList ? { civList } : {});
const summary = `${Object.keys(payload.civs).length} civs, ${Object.keys(payload.orderModifiers).length} order modifiers`;
writeOrCheckText(out, formatSimResearchPricesJson(payload), {
  check,
  label: 'sim_research_prices.json',
  reproduceCmd: REPRO,
  okMessage: `sim research prices pinned reproduction OK (${summary})`,
  wroteMessage: `wrote ${out} (${summary})`,
});
