/**
 * CLI entrypoint for generating and checking data/game/army_cost_usage.json.
 * Usage: npx vite-node scripts/army_cost_usage_build.ts [--check] [--out <path>] [--civ <CivEn>]
 */
import { existsSync } from 'node:fs';
import { ARMY_RESEARCH } from '../src/data/armyResearch';
import { CORE } from '../src/data/core';
import { loadTrees } from '../src/data/index';
import { buildArmyCostUsage, DEFAULT_ARMY_COST_USAGE_DEST, formatArmyCostUsageJson } from './army_cost_usage_lib';
import { parseStandardBuildArgs, writeOrCheckText } from './lib/cli-build';

const REPRO = 'npx vite-node scripts/army_cost_usage_build.ts';
const { check, out, civList } = parseStandardBuildArgs(process.argv.slice(2), DEFAULT_ARMY_COST_USAGE_DEST);
if (check && !existsSync(out)) throw new Error(`army_cost_usage.json missing; run ${REPRO}`);
const trees = await loadTrees();
const payload = buildArmyCostUsage({ core: CORE, trees }, ARMY_RESEARCH, civList ? { civList } : {});
const count = Object.keys(payload.bonuses).length;
writeOrCheckText(out, formatArmyCostUsageJson(payload), {
  check,
  label: 'army_cost_usage.json',
  reproduceCmd: REPRO,
  okMessage: `army cost usage pinned reproduction OK (${count} bonuses)`,
  wroteMessage: `wrote ${out} (${count} bonuses)`,
});
