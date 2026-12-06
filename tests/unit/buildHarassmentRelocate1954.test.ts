import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import {
  describeCivMiningCamp,
  extractMapGoldRelocateDefaults,
  normalizeMiningDropOffBuilding,
  resolveGoldRelocateDistances,
} from '../../src/domain/buildHarassment';
import type { HarassmentEvent } from '../../src/domain/buildHarassmentTypes';
import { extractMapGoldRelocateDistances, extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import { resolveCivBuildingQuote, simulateBuild, type Stock, type UpgradeData } from '../../src/domain/buildSim';
import { resolveSiteDistances } from '../../src/domain/buildSimPhysics';
import { runIsolatedPoolScenario } from './harassmentTestHarness';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const FC_BOOM = buildOrders.find((b) => b.id === 'fast-castle-boom')!;

describe('buildHarassmentRelocate1954: Group 6–7 运营算例 ③、石农隔离、7 态营地与竞技场墙外三金', () => {
  it('算例 ③：2 金农 12:00 转次金精准复现 +65.0s/+46.3s、+77.7s/+114.1s 与 180g 临界反转 (+11.3s)', () => {
    const sd = resolveSiteDistances(4);
    const baseWorkers = [{ task: 'gold' as const }, { task: 'gold' as const }];
    const start160: Stock = { food: 800, wood: 100, gold: 160, stone: 0 };

    const stay = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start160,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [],
      endSec: 180,
      castleGoalGold: 200,
    });
    const walkTc = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start160,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 180,
      castleGoalGold: 200,
    });
    const buildCamp = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start160,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 180,
      castleGoalGold: 200,
    });

    expect(stay.castleClickAt).toBeCloseTo(67.8, 1);
    expect(walkTc.castleClickAt).toBeCloseTo(132.8, 1);
    expect(buildCamp.castleClickAt).toBeCloseTo(114.1, 1);
    expect(walkTc.castleReachAt! - stay.castleReachAt!).toBeCloseTo(65.0, 1);
    expect(buildCamp.castleReachAt! - stay.castleReachAt!).toBeCloseTo(46.3, 1);

    const at120Stay = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start160,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [],
      endSec: 120,
    });
    const at120Tc = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start160,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 120,
    });
    const at120Camp = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start160,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 120,
    });
    expect(at120Stay.goldDepositsSinceStart).toBeCloseTo(60, 1);
    expect(at120Tc.goldDepositsSinceStart).toBeCloseTo(20, 1);
    expect(at120Camp.goldDepositsSinceStart).toBeCloseTo(40, 1);
    expect(at120Camp.endSnap.spentSecondaryCamp.wood).toBe(100);

    const start180: Stock = { food: 800, wood: 100, gold: 180, stone: 0 };
    const tc180 = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start180,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 120,
      castleGoalGold: 200,
    });
    const camp180 = runIsolatedPoolScenario({
      workers: baseWorkers,
      startStock: start180,
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 120,
      castleGoalGold: 200,
    });
    expect(tc180.castleClickAt).toBeCloseTo(66.4, 1);
    expect(camp180.castleClickAt).toBeCloseTo(77.7, 1);
    expect(camp180.castleClickAt! - tc180.castleClickAt!).toBeCloseTo(11.3, 1);
    expect(camp180.endSnap.spentSecondaryCamp.wood).toBe(100);
  });

  it('石农完全隔离 + 等木补营 + P1-2(a) 0 金农延迟建营与 7 态穷尽终态', () => {
    const sd = resolveSiteDistances(4);
    const stoneBase = runIsolatedPoolScenario({
      workers: [{ task: 'gold' }, { task: 'stone' }, { task: 'stone' }],
      startStock: { food: 0, wood: 100, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      hasStoneCamp: true,
      events: [],
      endSec: 120,
    });
    const stoneWithReloc = runIsolatedPoolScenario({
      workers: [{ task: 'gold' }, { task: 'stone' }, { task: 'stone' }],
      startStock: { food: 0, wood: 100, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      hasStoneCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', secondaryGoldToTcTiles: 20, relocateWalkTiles: 16 }],
      endSec: 120,
    });
    expect(stoneWithReloc.stoneMined).toBeCloseTo(stoneBase.stoneMined, 6);

    const waitWood = runIsolatedPoolScenario({
      workers: [{ task: 'gold' }, { task: 'gold' }, { task: 'wood' }, { task: 'wood' }],
      startStock: { food: 0, wood: 60, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasWoodCamp: true,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 180,
    });
    const waitRec = waitWood.report!.receipts[0]!;
    expect(waitRec.type === 'gold_relocate' && waitRec.campStatus).toBe('completed_after_wait');
    expect(waitWood.report!.minStockObserved.wood).toBeGreaterThanOrEqual(0);

    const noWood = runIsolatedPoolScenario({
      workers: [{ task: 'gold' }],
      startStock: { food: 0, wood: 0, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 100,
    });
    expect(noWood.report!.receipts[0]!.type === 'gold_relocate' && noWood.report!.receipts[0]!.campStatus).toBe('unbuilt_insufficient_resources');

    const delayedSpawn = runIsolatedPoolScenario({
      workers: [{ task: 'wood' }],
      startStock: { food: 0, wood: 100, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasWoodCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      spawnEvents: [{ atSec: 10, task: 'gold' }],
      endSec: 120,
    });
    const dRec = delayedSpawn.report!.receipts[0]!;
    expect(dRec.type === 'gold_relocate' && dRec.delayedToFirstArrival).toBe(true);
    expect(dRec.type === 'gold_relocate' && dRec.campStatus).toBe('completed');

    const incomplete = runIsolatedPoolScenario({
      workers: [{ task: 'gold' }],
      startStock: { food: 0, wood: 100, gold: 0, stone: 0 },
      sd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'build_camp', secondaryGoldToTcTiles: 16, relocateWalkTiles: 16 }],
      endSec: 30,
    });
    expect(incomplete.report!.receipts[0]!.type === 'gold_relocate' && incomplete.report!.receipts[0]!.campStatus).toBe('building_incomplete');
  });

  it('P1-2(b) & P1-3：竞技场三金站距、新派金农按 26.5 格走距与混合背包精准拆墙内外矿耗 + 多文明营地报价', () => {
    const arena = getMapPhysicalModel('arena')!;
    const minDef = extractMapGoldRelocateDefaults(arena, 'min')!;
    const typDef = extractMapGoldRelocateDefaults(arena, 'typical')!;
    const maxDef = extractMapGoldRelocateDefaults(arena, 'max')!;
    expect([minDef.secondaryGoldToTcTiles, typDef.secondaryGoldToTcTiles, maxDef.secondaryGoldToTcTiles]).toEqual([12, 12.5, 13]);
    expect([minDef.thirdGoldToTcTiles, typDef.thirdGoldToTcTiles, maxDef.thirdGoldToTcTiles]).toEqual([26, 26.5, 27]);

    const arenaSd = resolveSiteDistances(4, extractMapSiteDistances(arena, 'typical'));
    const secDist = resolveGoldRelocateDistances({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' }, arenaSd, typDef);
    const thirdDist = resolveGoldRelocateDistances({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'third' }, arenaSd, typDef);
    expect(secDist.relocateWalkTiles).toBeCloseTo(16.3, 1);
    expect(thirdDist.relocateWalkTiles).toBeCloseTo(28.5, 1);

    const thirdMixed = runIsolatedPoolScenario({
      workers: [
        { task: 'gold', carried: 5.852, insideGold: 5.852 },
        { task: 'gold', carried: 6.004, insideGold: 6.004 },
      ],
      startStock: { food: 0, wood: 0, gold: 0, stone: 0 },
      sd: arenaSd,
      walkTiles: 4,
      hasMainGoldCamp: true,
      mapGoldDefaults: typDef,
      events: [{ type: 'gold_relocate', atSec: 0, campStrategy: 'walk_tc', targetSite: 'third' }],
      spawnEvents: [{ atSec: 10, task: 'gold' }],
      endSec: 260,
    });
    expect(thirdMixed.insideGoldMined).toBeCloseTo(11.856, 3);
    expect(thirdMixed.report!.outsideThirdGoldMinedGross).toBeGreaterThan(20);
    expect(thirdMixed.pool.workers[2]!.taskIdx).toBe(8);

    const arenaMineCaps = mapNominalMineCaps(arena)!;
    const arenaTl = simulateBuild(
      FC_BOOM,
      'Generic',
      ECO,
      UPS,
      {
        walkTiles: 4,
        autoHouses: true,
        siteDistances: extractMapSiteDistances(arena, 'typical'),
        harassmentMapGoldDefaults: typDef,
        harassmentEvents: [{ type: 'gold_relocate', atSec: 720, campStrategy: 'walk_tc', targetSite: 'third' }],
      },
      { mineCaps: arenaMineCaps },
    );
    expect(arenaTl.harassmentReport!.outsideThirdGoldMinedGross).toBeGreaterThan(0);

    const quoteOf = (c: string) => {
      const n = normalizeMiningDropOffBuilding(c);
      const q = resolveCivBuildingQuote(c, ECO, n.buildingId, 1);
      return { n, q, d: describeCivMiningCamp(c, q) };
    };
    expect(quoteOf('Japanese').q.cost.wood).toBe(50);
    expect(quoteOf('Malians').q.cost.wood).toBe(85);
    expect(quoteOf('Armenians').n.buildingId).toBe(1808);
    expect(quoteOf('Armenians').q.cost).toEqual({ food: 15, wood: 60, gold: 0, stone: 0 });
    expect(quoteOf('Armenians').q.buildTime).toBe(25);
    expect(quoteOf('Georgians').n.buildingId).toBe(1808);
    expect(quoteOf('Georgians').q.cost).toEqual({ food: 20, wood: 80, gold: 0, stone: 0 });
    expect(quoteOf('Mapuche').n.buildingId).toBe(2556);
    expect(quoteOf('Mapuche').q.cost.wood).toBe(125);
    expect(quoteOf('Mapuche').q.buildTime).toBe(40);
    expect(quoteOf('Mapuche').q.popBonus).toBe(5);
    expect(quoteOf('Muisca').n.buildingId).toBe(2556);
    expect(quoteOf('Muisca').q.cost.wood).toBeLessThan(125);
    expect(quoteOf('Muisca').q.popBonus).toBe(5);
  });

  it('通用陆图默认次金 sd.gold + 5 且用户显式覆写跨误差带锁定', () => {
    const sd = resolveSiteDistances(4);
    const genericDist = resolveGoldRelocateDistances({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp' }, sd, undefined);
    expect(genericDist.secondaryGoldToTcTiles).toBe(Math.min(60, sd.gold + 5));

    const explicit: HarassmentEvent[] = [{ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', secondaryGoldToTcTiles: 22, relocateWalkTiles: 18 }];
    const tl = simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: explicit });
    const rec = tl.harassmentReport!.receipts[0]!;
    expect(rec.type === 'gold_relocate' && rec.distances.secondaryGoldToTcTiles).toBe(22);
    expect(rec.type === 'gold_relocate' && rec.distances.relocateWalkTiles).toBe(18);
  });

  it('#1958 阿拉伯半岛 1v1 开放图无缝衔接：三档实测副金/转场距与 extractMapGoldRelocateDistances 完全一致且不误扣主金 5600 上限', () => {
    const arabia = getMapPhysicalModel('arabia')!;
    const arena = getMapPhysicalModel('arena')!;

    for (const tier of ['min', 'typical', 'max'] as const) {
      const a1958 = extractMapGoldRelocateDistances(arabia, tier)!;
      const a1954 = extractMapGoldRelocateDefaults(arabia, tier)!;
      expect(a1954.secondaryGoldToTcTiles).toBe(a1958.secondaryGoldFromTcTiles);
      expect(a1954.relocateWalkTiles).toBe(a1958.mainGoldToSecondaryGoldTiles);
      expect(a1954.thirdGoldToTcTiles).toBe(a1958.thirdGoldFromTcTiles);
      expect(a1954.thirdGoldIsOutsideWall).toBe(false);
      expect(a1954.secondaryGoldOutsideInsideCap).toBe(true);

      const r1958 = extractMapGoldRelocateDistances(arena, tier)!;
      const r1954 = extractMapGoldRelocateDefaults(arena, tier)!;
      expect(r1954.secondaryGoldToTcTiles).toBe(r1958.secondaryGoldFromTcTiles);
      expect(r1954.relocateWalkTiles).toBeNull();
      expect(r1954.thirdGoldToTcTiles).toBe(r1958.thirdGoldFromTcTiles);
      expect(r1954.thirdGoldIsOutsideWall).toBe(true);
      expect(r1954.secondaryGoldOutsideInsideCap).toBe(false);
    }

    const arabiaSd = resolveSiteDistances(4, extractMapSiteDistances(arabia, 'typical'));
    const arabiaTyp = extractMapGoldRelocateDefaults(arabia, 'typical')!;
    const secDist = resolveGoldRelocateDistances(
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
      arabiaSd,
      arabiaTyp,
    );
    expect(secDist.secondaryGoldToTcTiles).toBe(18.99);
    expect(secDist.relocateWalkTiles).toBe(29.37);
    expect(secDist.isOutsideWallThirdGold).toBe(false);
    expect(secDist.excludesInsideGoldCap).toBe(true);

    const thirdDist = resolveGoldRelocateDistances({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'third' }, arabiaSd, arabiaTyp);
    expect(thirdDist.secondaryGoldToTcTiles).toBe(28);
    expect(thirdDist.relocateSourceTier).toBe('orthogonal_formula');
    expect(thirdDist.isOutsideWallThirdGold).toBe(false);
    expect(thirdDist.excludesInsideGoldCap).toBe(true);

    const arabiaCaps = mapNominalMineCaps(arabia)!;
    const baseTl = simulateBuild(
      FC_BOOM,
      'Generic',
      ECO,
      UPS,
      { walkTiles: 4, autoHouses: true, siteDistances: extractMapSiteDistances(arabia, 'typical') },
      { mineCaps: arabiaCaps },
    );
    const relocTl = simulateBuild(
      FC_BOOM,
      'Generic',
      ECO,
      UPS,
      {
        walkTiles: 4,
        autoHouses: true,
        siteDistances: extractMapSiteDistances(arabia, 'typical'),
        harassmentMapGoldDefaults: arabiaTyp,
        harassmentEvents: [{ type: 'gold_relocate', atSec: 720, campStrategy: 'walk_tc', targetSite: 'secondary' }],
      },
      { mineCaps: arabiaCaps },
    );
    expect(relocTl.harassmentReport!.outsideThirdGoldMinedGross).toBe(0);
    expect(relocTl.mineralExtraction!.gold.minedGross).toBeLessThan(baseTl.mineralExtraction!.gold.minedGross);
  });
});
