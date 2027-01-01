import { describe, expect, it } from 'vitest';
import { buildingAge, hasLitTreeNode, litTreeIds, treeBlocks, treeNodeEarliestAge } from '../../src/domain/availabilityAge';
import { civStatus } from '../../src/domain/civStatus';
import {
  calculateConstruction, constructionShapeUnlockChain, decodeConstruction,
  DEFAULT_CONSTRUCTION, encodeConstruction, freeConstructionTechs,
  type ConstructionConfig, type ConstructionTask,
} from '../../src/domain/construction';
import { computeEarlyUnlocks } from '../../src/domain/dashboardCeilingsEarly';
import type { CeilingsPool } from '../../src/domain/dashboardCeilingsPool';
import {
  calculateEcoPayoff, decodeEcoPayoff, DEFAULT_PAYOFF, encodeEcoPayoff,
  freePayoffTechs, payoffAvailable, payoffResearch, type EcoPayoffConfig,
} from '../../src/domain/ecoPayoff';
import { payoffTcWorkRate } from '../../src/domain/ecoPayoffSpecial';
import { evaluateFarmFood, evaluateFarmFoodForKnown } from '../../src/domain/foodAmountFacts';
import { DEFAULT_PRODUCTION, productionBuildings } from '../../src/domain/productionCatalog';
import { unavailableSummary } from '../../src/domain/treeUnavailable';
import { extraItems, layoutTree } from '../../src/features/tree/logic/layout';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const PROTO_KEYS = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf'] as const;

function hasNaN(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value === 'number') return Number.isNaN(value);
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  if (value instanceof Set) return [...value].some((v) => hasNaN(v, seen));
  if (value instanceof Map) return [...value].some(([k, v]) => hasNaN(k, seen) || hasNaN(v, seen));
  return (Array.isArray(value) ? value : Object.values(value)).some((v) => hasNaN(v, seen));
}

const conCfg = (o: Partial<ConstructionConfig> = {}): ConstructionConfig => ({ ...DEFAULT_CONSTRUCTION, techs: [], ...o });
const rawCon = (o: Record<string, string>) => {
  const p = new URLSearchParams(encodeConstruction(conCfg()));
  for (const [k, v] of Object.entries(o)) p.set(k, v);
  return '?' + p.toString();
};
const payoffCfg = (o: Partial<EcoPayoffConfig> = {}): EcoPayoffConfig => ({
  ...DEFAULT_PAYOFF, known: [], workers: { ...DEFAULT_PAYOFF.workers }, ...o,
});
const rawPayoff = (o: Record<string, string>) => {
  const p = new URLSearchParams(encodeEcoPayoff(payoffCfg()));
  for (const [k, v] of Object.entries(o)) p.set(k, v);
  return '?' + p.toString();
};

describe('prototype-chain keys and malformed URL parameters safety', () => {
  it('guards tech tree, farm food, production catalog, and early unlocks against prototype keys', () => {
    const house = ctx.core.buildingById[70]!;
    const villager = ctx.core.unitById[83]!;
    const invStatus = civStatus(ctx.trees, 'InvalidCiv');
    const invHouseAge = buildingAge(house, 'InvalidCiv', ctx.trees);
    const { civ: invFarmCiv, ...invFarmRest } = evaluateFarmFood(ctx, 'InvalidCiv', 3);
    const invFarmKnown = evaluateFarmFoodForKnown(ctx, 'InvalidCiv', new Set([14]));
    const invLayout = layoutTree(ctx.trees, 'InvalidCiv', null, () => true);
    const earlyPool = (civ: string, ownEmpty = false) => ({
      core: { ...ctx.core, buildings: [{ ...house, civs: [...house.civs, civ] }], units: [], techs: [] },
      trees: { b: ctx.trees.b, t: ownEmpty ? { ...ctx.trees.t, [civ]: [] } : ctx.trees.t },
    }) as unknown as CeilingsPool;
    const invEarly = computeEarlyUnlocks(earlyPool('InvalidCiv', true));
    expect([invStatus, invFarmCiv, invFarmRest.status, invFarmRest.value, invFarmKnown.value]).toEqual([{}, 'InvalidCiv', 'known', 175, 175]);

    for (const key of PROTO_KEYS) {
      expect(treeBlocks(ctx.trees, key), key).toBeUndefined();
      expect(civStatus(ctx.trees, key), key).toEqual(invStatus);
      expect(unavailableSummary(ctx.trees, ctx.core, key), key).toBeNull();
      expect(buildingAge(house, key, ctx.trees), key).toBe(invHouseAge);
      expect(treeNodeEarliestAge(ctx.trees, key, 't', 202), key).toBe(Infinity);
      expect(hasLitTreeNode(ctx.trees, key, 't', 202), key).toBe(false);
      expect(litTreeIds(ctx.trees, key, 't').size, key).toBe(0);
      // evaluateFarmFood echoes input civ; verify echo explicitly and deep-equal the remaining business fields.
      const { civ: actualCiv, ...actualRest } = evaluateFarmFood(ctx, key, 3);
      expect(actualCiv, key).toBe(key);
      expect(actualRest, key).toEqual(invFarmRest);
      expect(evaluateFarmFoodForKnown(ctx, key, new Set([14])), key).toEqual(invFarmKnown);
      const vilWithKey = { ...villager, civs: [...villager.civs, key] };
      expect(productionBuildings(ctx, { ...DEFAULT_PRODUCTION, civ: key }, vilWithKey), key).toEqual([]);
      expect(layoutTree(ctx.trees, key, null, () => true), key).toEqual(invLayout);
      expect(extraItems(ctx.trees, 'Franks', key), key).toEqual([]);
      expect(computeEarlyUnlocks(earlyPool(key, key === 'constructor')), key).toEqual(invEarly);
    }
  });

  it('guards construction decoding/calculation against prototype keys, invalid techs, and NaN', () => {
    const invCiv = decodeConstruction(encodeConstruction(conCfg({ civ: 'InvalidCiv' })), ctx);
    for (const key of PROTO_KEYS) {
      const decCiv = decodeConstruction(encodeConstruction(conCfg({ civ: key })), ctx);
      expect(decCiv.errors, key).toEqual(invCiv.errors);
      expect(hasNaN(decCiv) || encodeConstruction(decCiv.config).includes('NaN'), key).toBe(false);
      const decTask = decodeConstruction(encodeConstruction(conCfg({ task: key as ConstructionTask })), ctx);
      const calcTask = calculateConstruction(ctx, decTask.config);
      expect([decTask.errors.length > 0, calcTask.errors.length > 0, calcTask.target], key).toEqual([true, true, null]);
      expect(hasNaN(decTask) || hasNaN(calcTask), key).toBe(false);
      const decB = decodeConstruction(rawCon({ building: key }), ctx);
      const decA = decodeConstruction(rawCon({ age: key }), ctx);
      const decT = decodeConstruction(rawCon({ techs: key }), ctx);
      expect([decB.config.buildingId, decA.config.age, decT.config.techs], key).toEqual([DEFAULT_CONSTRUCTION.buildingId, DEFAULT_CONSTRUCTION.age, []]);
      expect(decB.errors.length > 0 && decA.errors.length > 0 && decT.errors.length > 0, key).toBe(true);
      expect(hasNaN([decB, decA, decT]), key).toBe(false);
      const direct = calculateConstruction(ctx, conCfg({ civ: key, task: key as ConstructionTask, buildingId: key as unknown as number }));
      expect([direct.errors.length > 0, hasNaN(direct)], key).toEqual([true, false]);
      expect(freeConstructionTechs(ctx, conCfg({ civ: key, buildingId: key as unknown as number })).size, key).toBe(0);
      expect(constructionShapeUnlockChain(ctx, key as unknown as number), key).toEqual([]);
    }
    const mixed = decodeConstruction(rawCon({ techs: '213,abc' }), ctx);
    expect([mixed.config.techs, mixed.errors.length > 0, hasNaN(mixed)]).toEqual([[213], true, false]);
    for (const bad of ['0', ',,', '9999999999999999999999']) {
      const r = decodeConstruction(rawCon({ techs: bad }), ctx);
      expect([r.config.techs, r.errors.length > 0, hasNaN(r)], bad).toEqual([[], true, false]);
    }
    const dup = decodeConstruction(rawCon({ techs: '213,54,213' }));
    expect([dup.config.techs, dup.errors.length > 0]).toEqual([[213, 54], true]);
    for (const b of ['0', '-1', 'NaN']) expect(decodeConstruction(rawCon({ building: b }), ctx).config.buildingId, b).toBe(DEFAULT_CONSTRUCTION.buildingId);
    for (const a of ['0', '5', 'abc']) expect(decodeConstruction(rawCon({ age: a }), ctx).config.age, a).toBe(DEFAULT_CONSTRUCTION.age);
    // techs=999999 is syntactically valid positive integer: with ctx decode checks catalog; without ctx calculate checks catalog.
    const unkWithCtx = decodeConstruction(rawCon({ techs: '999999' }), ctx);
    const unkNoCtx = decodeConstruction(rawCon({ techs: '999999' }));
    expect([unkWithCtx.errors.length > 0, unkNoCtx.errors, unkNoCtx.config.techs]).toEqual([true, [], [999999]]);
    expect(calculateConstruction(ctx, unkNoCtx.config).errors.length).toBeGreaterThan(0);
    const missB = decodeConstruction(rawCon({ building: '99999' }), ctx);
    expect([missB.config.buildingId, missB.errors.length > 0, hasNaN(missB)]).toEqual([99999, true, false]);
    const valid = decodeConstruction(rawCon({ civ: 'Britons', age: '3', techs: '3,54,213,249' }), ctx);
    expect([valid.errors, valid.config.techs]).toEqual([[], [3, 54, 213, 249]]);
  });

  it('guards eco-payoff calculation, research, and tc work rate against prototype keys and NaN', () => {
    const tech202 = ctx.core.techById[202]!;
    const invRes = calculateEcoPayoff(ctx, payoffCfg({ civ: 'InvalidCiv' }));
    const invResearch = payoffResearch({ civ: 'InvalidCiv', age: 2 }, tech202);
    expect([invRes.state, invResearch.cost, invResearch.time]).toEqual(['invalid', { Food: 100, Wood: 50 }, 25]);
    for (const key of PROTO_KEYS) {
      const res = calculateEcoPayoff(ctx, payoffCfg({ civ: key }));
      expect(res, key).toEqual(invRes);
      expect(hasNaN(res), key).toBe(false);
      expect(payoffAvailable(ctx, { civ: key, age: 2 }), key).toEqual([]);
      expect(freePayoffTechs(ctx, { civ: key, age: 2 }).size, key).toBe(0);
      expect(payoffResearch({ civ: key, age: 2 }, tech202), key).toEqual(invResearch);
      expect(payoffTcWorkRate(key, 4), key).toBe(1);
      const bad = calculateEcoPayoff(ctx, payoffCfg({ target: key as unknown as number, age: key as unknown as number, known: [key as unknown as number] }));
      expect([bad.state, hasNaN(bad)], key).toEqual(['invalid', false]);
      const dec = decodeEcoPayoff(rawPayoff({ civ: key, target: key, age: key, known: key }));
      expect([dec.errors.length > 0, hasNaN(dec)], key).toEqual([true, false]);
    }
  });
});
