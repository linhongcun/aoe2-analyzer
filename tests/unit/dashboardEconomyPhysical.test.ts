/**
 * 经济看板第 07 节纯域瞬算单测（issue 2587）。
 * 覆盖 8 档农田基线、高棉 +0.0%、凯尔特~波希米亚近似、缺 249 回退、56 国林线榜与 168 组沙盘深链往返。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import type { EcoData } from '../../src/domain/buildSim';
import { buildCivCampPhysicsSnapshot, evalFarmTaskSteady } from '../../src/domain/customBuildPlanner/planCampExpansion';
import { freeEcoTechIds } from '../../src/domain/customBuildPlanner/steadyState';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner/validateGoal';
import {
  FARM_SCALE_OPTIONS,
  computeFarmRingsLeaderboard,
  computeWoodlineRetreatLeaderboard,
  type FarmScale,
} from '../../src/domain/dashboardEconomyPhysical';
import type { EconomyContext } from '../../src/domain/dashboardEconomyTypes';
import { litTreeIds } from '../../src/domain/availabilityAge';
import { decodeCustomBuildQuery, encodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { reconcileDraftForCivAge, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { goalFromDraft } from '../../src/features/builds/custom/plannerAdapter';

let ctx: EconomyContext;
const eco = ECO as EcoData;

beforeAll(async () => {
  ctx = { core: CORE, trees: await loadTrees() };
});

describe('dashboardEconomyPhysical', () => {
  it('matches all 8 farm scale x handcart baselines and cross-checks evalFarmTaskSteady', () => {
    const expected: readonly [FarmScale, boolean, string, number, number, number, number, number, number, number][] = [
      [12, false, 'Slavs', 22.7494, 4, 21.2653, 20.9670, 20.0653, 19.4368, 23.609],
      [12, true, 'Slavs', 24.1825, 11, 21.3734, 22.3519, 21.3734, 20.9783, 25.202],
      [24, false, 'Slavs', 21.5627, 2, 21.2653, 19.9386, 19.1214, 18.5452, 22.372],
      [24, true, 'Slavs', 23.4858, 6, 21.3734, 21.6887, 20.7662, 20.3005, 24.401],
      [36, false, 'Khmer', 21.2653, 1, 21.2653, 19.2489, 18.4863, 17.9463, 21.547],
      [36, true, 'Slavs', 23.0181, 3, 21.3734, 21.2449, 20.3590, 19.8462, 23.867],
      [48, false, 'Khmer', 21.2653, 1, 21.2653, 18.5239, 17.8165, 17.3112, 20.684],
      [48, true, 'Slavs', 22.4146, 2, 21.3734, 20.7035, 19.8613, 19.3415, 23.218],
    ];
    for (const [scale, hc, topCiv, topNet, khmerRank, khmerNet, teutSicNet, burgNet, mayaNet, danesAvg] of expected) {
      const board = computeFarmRingsLeaderboard(ctx, scale, hc);
      expect(board.ranked).toHaveLength(55);
      expect(board.khitansExcluded.civ).toBe('Khitans');
      expect(board.khitansExcluded.pastureRef).toMatchObject({ woodCost: 110, castleFood: 690, footprintTiles: 4, maxWorkers: 2, tilesPerWorker: 8, annexBuilding: 1890 });
      expect(board.ranked.find((r) => r.civ === 'Poles')!.noteZh).toContain('10%');
      expect(board.ranked[0]!.civ, `${scale}-${hc}`).toBe(topCiv);
      expect(board.ranked[0]!.netFoodPerEcoVil, `${scale}-${hc}`).toBeCloseTo(topNet, 3);
      const khmer = board.ranked.find((r) => r.civ === 'Khmer')!;
      expect(khmer.rank, `${scale}-${hc}`).toBe(khmerRank);
      expect(khmer.netFoodPerEcoVil, `${scale}-${hc}`).toBeCloseTo(khmerNet, 3);
      if (hc) expect(khmer.grossDeltaVsNoHcPct).toBeCloseTo(0, 6);
      const teut = board.ranked.find((r) => r.civ === 'Teutons')!;
      const sic = board.ranked.find((r) => r.civ === 'Sicilians')!;
      expect(teut.tied).toBe(true);
      expect(sic.tied).toBe(true);
      expect(teut.rank).toBe(sic.rank);
      expect(teut.netFoodPerEcoVil).toBeCloseTo(teutSicNet, 3);
      expect(board.ranked.find((r) => r.civ === 'Burgundians')!.netFoodPerEcoVil).toBeCloseTo(burgNet, 3);
      expect(board.ranked.find((r) => r.civ === 'Mayans')!.netFoodPerEcoVil).toBeCloseTo(mayaNet, 3);
      expect(board.ranked.find((r) => r.civ === 'Danes')!.grossAvgPerVilPerMin).toBeCloseTo(danesAvg, 2);
      // 交叉验证至少抽样斯拉夫/高棉与 evalFarmTaskSteady 逐位等价
      for (const sampleCiv of ['Slavs', 'Khmer']) {
        const row = board.ranked.find((r) => r.civ === sampleCiv)!;
        const techs = hc ? [202, 203, 14, 13, 213, 249] : [202, 203, 14, 13, 213];
        const lit = litTreeIds(ctx.trees, sampleCiv, 't');
        const legal = techs.filter((id) => ctx.core.techById[id]?.civs.includes(sampleCiv) && lit.has(id));
        const free = freeEcoTechIds(eco, sampleCiv, 3, false);
        const goal = validateCustomBuildGoal({ core: ctx.core, trees: ctx.trees, eco }, {
          civ: sampleCiv, targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 2 }],
          steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
          techs: { ecoTechs: legal, loom: 'none' }, simParams: { walkTiles: 4, nearTiles: 2, team: false }, horizonSec: 1500,
        });
        expect(goal.ok).toBe(true);
        if (goal.ok) {
          const phys = buildCivCampPhysicsSnapshot(eco, goal.normalized, [...new Set([...legal, ...free])], 3);
          const check = evalFarmTaskSteady(phys, scale, 2);
          expect(Math.abs(check.totalPerMin - row.grossTotalPerMin)).toBeLessThanOrEqual(1e-9);
        }
      }
    }
    // 24 田已升凯尔特与波希米亚近似（不伪并列）
    const b24 = computeFarmRingsLeaderboard(ctx, 24, true);
    const celts = b24.ranked.find((r) => r.civ === 'Celts')!;
    const boh = b24.ranked.find((r) => r.civ === 'Bohemians')!;
    expect([celts.tied, boh.tied, celts.approxCollision, boh.approxCollision, celts.displayDecimals, boh.displayDecimals]).toEqual([false, false, true, true, 3, 3]);
    expect(b24.ranked.find((r) => r.civ === 'Vikings')!.noteZh).toContain('免费自带手推车');
    expect(b24.ranked.find((r) => r.civ === 'Chinese')!.farmCapacity).toBeCloseTo(412.5, 4);
  });

  it('falls back honestly when a synthetic context omits handcart (249)', () => {
    const fakeTechById = { ...ctx.core.techById };
    delete fakeTechById[249];
    const synthCtx: EconomyContext = {
      core: { ...ctx.core, techById: fakeTechById },
      trees: ctx.trees,
    };
    const board = computeFarmRingsLeaderboard(synthCtx, 36, true);
    const genericLike = board.ranked.find((r) => r.civ === 'Spanish')!;
    expect(genericLike.missingHandcart).toBe(true);
    expect(genericLike.noteZh).toContain('无手推车');
  });

  it('computes 56-civ woodline retreat leaderboard accurately', () => {
    const wood = computeWoodlineRetreatLeaderboard(ctx);
    expect(wood.ranked).toHaveLength(56);
    const arm = wood.ranked.find((r) => r.civ === 'Armenians')!;
    const geo = wood.ranked.find((r) => r.civ === 'Georgians')!;
    expect([arm.rank, geo.rank, arm.tied, geo.tied]).toEqual([1, 1, true, true]);
    expect(arm.expectedNetGainWood).toBeCloseTo(153.98, 1);
    expect(arm.downtimeSec).toBeCloseTo(4.5, 1);
    expect(arm.verdictLabelZh).toBe('可前移');

    const jpn = wood.ranked.find((r) => r.civ === 'Japanese')!;
    expect([jpn.rank, jpn.campCostWood]).toEqual([3, 50]);
    expect(jpn.expectedNetGainWood).toBeCloseTo(106.34, 1);

    const muisca = wood.ranked.find((r) => r.civ === 'Muisca')!;
    expect([muisca.campCostWood, muisca.settlementPopBonus]).toEqual([84, 5]);
    const incas = wood.ranked.find((r) => r.civ === 'Incas')!;
    expect([incas.campCostWood, incas.settlementPopBonus]).toEqual([125, 10]);

    const vik = wood.ranked.find((r) => r.civ === 'Vikings')!;
    expect([vik.shouldAct, vik.verdictLabelZh, vik.verdictSubZh]).toEqual([false, '收益微弱', '不建议刷新']);
  });

  it('validates all 168 sandbox deep links roundtrip cleanly without warnings or dropped keys', () => {
    const links = [
      ...computeFarmRingsLeaderboard(ctx, 36, false).ranked.map((r) => r.sandboxHref),
      computeFarmRingsLeaderboard(ctx, 36, false).khitansExcluded.sandboxHref,
      ...computeFarmRingsLeaderboard(ctx, 36, true).ranked.map((r) => r.sandboxHref),
      computeFarmRingsLeaderboard(ctx, 36, true).khitansExcluded.sandboxHref,
      ...computeWoodlineRetreatLeaderboard(ctx).ranked.map((r) => r.sandboxHref),
    ];
    expect(links).toHaveLength(168);
    expect(FARM_SCALE_OPTIONS).toEqual([12, 24, 36, 48]);
    const rulesFor = rulesForCustomBuild(ctx);
    for (const href of links) {
      expect(href).not.toMatch(/mode=ab|b_|farms=|hc=/);
      const q = href.slice(href.indexOf('?') + 1);
      const d1 = decodeCustomBuildQuery(new URLSearchParams(q), rulesFor);
      expect(d1.notices, href).toEqual([]);
      const r1 = reconcileDraftForCivAge(ctx, d1.draft);
      expect(r1.notices, href).toEqual([]);
      const v1 = validateCustomBuildGoal({ core: ctx.core, trees: ctx.trees, eco }, goalFromDraft(r1.draft));
      expect(v1.ok, href).toBe(true);
      const reencoded = encodeCustomBuildQuery(r1.draft);
      const d2 = decodeCustomBuildQuery(new URLSearchParams(reencoded), rulesFor);
      expect(d2.notices, href).toEqual([]);
      expect(d2.draft.civ).toBe(r1.draft.civ);
      expect(d2.draft.ecoTechs).toEqual(r1.draft.ecoTechs);
    }
  });

  it('strips free eco techs from all 168 deep links while keeping paid techs', () => {
    const farmNoHc = computeFarmRingsLeaderboard(ctx, 36, false);
    const farmHc = computeFarmRingsLeaderboard(ctx, 36, true);
    const wood = computeWoodlineRetreatLeaderboard(ctx);
    const links = [
      ...farmNoHc.ranked.map((r) => r.sandboxHref),
      farmNoHc.khitansExcluded.sandboxHref,
      ...farmHc.ranked.map((r) => r.sandboxHref),
      farmHc.khitansExcluded.sandboxHref,
      ...wood.ranked.map((r) => r.sandboxHref),
    ];
    expect(links).toHaveLength(168);
    const techsOf = (href: string) => {
      const p = new URLSearchParams(href.slice(href.indexOf('?') + 1));
      const raw = p.get('tech');
      return { civ: p.get('civ')!, techs: raw ? raw.split(',').map(Number) : [] };
    };
    for (const href of links) {
      const { civ, techs } = techsOf(href);
      const free = new Set(freeEcoTechIds(eco, civ, 3, false));
      expect(techs.filter((id) => free.has(id)), href).toEqual([]);
    }
    expect(techsOf(farmHc.ranked.find((r) => r.civ === 'Vikings')!.sandboxHref).techs).toEqual([202, 203, 14, 13]);
    expect(techsOf(farmHc.ranked.find((r) => r.civ === 'Franks')!.sandboxHref).techs).toEqual([202, 203, 213, 249]);
    expect(techsOf(farmHc.ranked.find((r) => r.civ === 'Burmese')!.sandboxHref).techs).toEqual([14, 13, 213, 249]);
    expect(techsOf(wood.ranked.find((r) => r.civ === 'Vikings')!.sandboxHref).techs).toEqual([202, 203]);
    expect(techsOf(wood.ranked.find((r) => r.civ === 'Burmese')!.sandboxHref).techs).toEqual([213]);
  });
});
