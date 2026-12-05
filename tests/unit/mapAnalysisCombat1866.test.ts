import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import {
  ARENA_BREACH_CANDIDATE_UNIT_IDS,
  calculateBreachLedger,
  calculateScoutWallReachTime,
  calculateTravelTime,
  createMapAnalysisContext,
  detectDefenderWallCaveats,
  evaluateBreachOptions,
  evaluateRangeCoverage,
  MAP_GAME_SPEED_STANDARD,
} from '../../src/domain/mapAnalysis';
import { knownDistanceFromTiles, type UnknownDistanceMetric } from '../../src/domain/mapModel';
import { SIEGE_MANGONEL_REASON } from '../../src/domain/siege';

const arena = getMapPhysicalModel('arena')!;
const unknownDist: UnknownDistanceMetric = {
  status: 'unknown',
  range: null,
  unit: 'tiles',
  reason: '尚未进行客户端种子实测。',
  provenance: {
    kind: 'unknown',
    version: 'DE Update 188329',
    sourceRef: 'unmeasured',
    unit: 'tiles',
    conditions: '测试用未知距离',
    summary: '未知距离测试占位。',
  },
};

describe('Issue 1866 行军时间账与开局侦察摸墙', () => {
  it('支持单程、往返、1.7x 现实秒换算、斥候时代提速与未知距离 fail-closed', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);

    // 侦察骑兵 448 黑暗 1.2 到封建 1.55
    const darkScout = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: 448, civ: 'Franks', age: 1, distance: knownDistanceFromTiles(24) },
    });
    expect(darkScout.status).toBe('known');
    expect(darkScout.outbound.effectiveSpeed).toBeCloseTo(1.2, 4);
    expect(darkScout.gameSeconds!.typical).toBeCloseTo(20, 4);
    expect(darkScout.realSeconds!.typical).toBeCloseTo(20 / MAP_GAME_SPEED_STANDARD, 4);

    const feudalScout = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: 448, civ: 'Franks', age: 2, distance: knownDistanceFromTiles(31) },
    });
    expect(feudalScout.outbound.effectiveSpeed).toBeCloseTo(1.55, 4);
    expect(feudalScout.gameSeconds!.typical).toBeCloseTo(20, 4);

    // 骆驼斥候 1755 黑暗 1.2 到封建 1.45
    const gurjDark = calculateScoutWallReachTime(ctx, arena, { civ: 'Gurjaras', age: 1 });
    const gurjFeudal = calculateScoutWallReachTime(ctx, arena, { civ: 'Gurjaras', age: 2 });
    expect(gurjDark.scoutUnitId).toBe(1755);
    expect(gurjDark.travel.outbound.effectiveSpeed).toBeCloseTo(1.2, 4);
    expect(gurjFeudal.travel.outbound.effectiveSpeed).toBeCloseTo(1.45, 4);

    // 往返去回异距与 286 自定义移速覆盖
    const roundTrip = calculateTravelTime(ctx, {
      mode: 'round_trip',
      outbound: { unitId: 125, civ: 'Franks', age: 3, distance: knownDistanceFromTiles(14) },
      returnLeg: { unitId: 286, civ: 'Franks', age: 3, distance: knownDistanceFromTiles(21), effectiveSpeedOverride: 0.7 },
    });
    expect(roundTrip.status).toBe('known');
    expect(roundTrip.returnLeg?.unitId).toBe(286);
    expect(roundTrip.gameSeconds!.typical).toBeCloseTo(50, 4);

    // 未知距离保留移速、时间返回 null
    const unk = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: 83, civ: 'Berbers', age: 3, distance: unknownDist },
    });
    expect(unk.status).toBe('unknown');
    expect(unk.outbound.effectiveSpeed).toBeCloseTo(0.88, 4);
    expect(unk.gameSeconds).toBeNull();
  });
});

describe('Issue 1866 算例 B：破石墙与拆城门端到端时间账', () => {
  it('验证 24 格 1258/1744 破 117/487 时代跳变与库曼封建冲车', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);
    const dist24 = knownDistanceFromTiles(24);

    const ramWallA2 = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 2,
      targetBuildingId: 117,
      unitId: 1258,
      travelDistance: dist24,
    });
    const ramWallA3 = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 1258,
      travelDistance: dist24,
    });
    expect(ramWallA2.breachStatus).toBe('supported');
    expect(ramWallA2.siegeToolSupported).toBe(true);
    expect(ramWallA2.effectiveSpeed).toBeCloseTo(0.6, 4);
    expect(ramWallA2.travel?.gameSeconds?.typical).toBeCloseTo(40, 4);
    expect(ramWallA2.totalTrainingCost).toEqual({ Wood: 160, Gold: 75 });
    expect(ramWallA2.targetHp).toBe(1080);
    expect(ramWallA2.breachSeconds).toBeCloseTo(40, 4);
    expect(ramWallA2.totalSeconds!.typical).toBeCloseTo(80, 4);
    expect(ramWallA2.siegeConfig).toMatchObject({ unit: 1258, n: 1, bldg: 117, civ: 'Franks', bage: 2 });

    expect(ramWallA3.targetHp).toBe(1800);
    expect(ramWallA3.breachSeconds).toBeCloseTo(65, 4);
    expect(ramWallA3.totalSeconds!.typical).toBeCloseTo(105, 4);
    expect(ramWallA3.breachSeconds! - ramWallA2.breachSeconds!).toBeCloseTo(25, 4);

    const ramGateA2 = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 2,
      targetBuildingId: 487,
      unitId: 1258,
      travelDistance: dist24,
    });
    const ramGateA3 = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 487,
      unitId: 1258,
      travelDistance: dist24,
    });
    expect(ramGateA2.targetHp).toBe(1650);
    expect(ramGateA2.breachSeconds).toBeCloseTo(60, 4);
    expect(ramGateA3.targetHp).toBe(2750);
    expect(ramGateA3.breachSeconds).toBeCloseTo(100, 4);
    expect(ramGateA3.breachSeconds! - ramGateA2.breachSeconds!).toBeCloseTo(40, 4);

    // 库曼封建可用 1258，法兰克封建不可用
    const cumanFeudalRam = calculateBreachLedger(ctx, {
      attackerCiv: 'Cumans',
      attackerAge: 2,
      defenderAge: 2,
      targetBuildingId: 117,
      unitId: 1258,
      travelDistance: dist24,
    });
    expect(cumanFeudalRam.breachStatus).toBe('supported');
    const frankFeudalRam = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 2,
      defenderAge: 2,
      targetBuildingId: 117,
      unitId: 1258,
      travelDistance: dist24,
    });
    expect(frankFeudalRam.breachStatus).toBe('unavailable');

    // 孟加拉装甲战象 1744 破 117
    const eleA2 = calculateBreachLedger(ctx, {
      attackerCiv: 'Bengalis',
      attackerAge: 3,
      defenderAge: 2,
      targetBuildingId: 117,
      unitId: 1744,
      travelDistance: dist24,
    });
    const eleA3 = calculateBreachLedger(ctx, {
      attackerCiv: 'Bengalis',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 1744,
      travelDistance: dist24,
    });
    expect(eleA2.breachStatus).toBe('supported');
    expect(eleA2.totalTrainingCost).toEqual({ Food: 120, Gold: 95 });
    expect(eleA2.breachSeconds).toBeCloseTo(42, 4);
    expect(eleA3.breachSeconds).toBeCloseTo(72, 4);
  });

  it('unavailable 严格先于 unsupported；unsupported 保留行军与训练造价并禁用 siegeConfig', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);
    const dist24 = knownDistanceFromTiles(24);

    // 中国/女真/契丹/高丽无轻型投石车 280，必须返 unavailable 而非 unsupported
    for (const rocketCiv of ['Chinese', 'Jurchens', 'Khitans', 'Koreans']) {
      const res = calculateBreachLedger(ctx, {
        attackerCiv: rocketCiv,
        attackerAge: 3,
        defenderAge: 3,
        targetBuildingId: 117,
        unitId: 280,
        travelDistance: dist24,
      });
      expect(res.breachStatus).toBe('unavailable');
      expect(res.siegeToolSupported).toBe(false);
    }

    // 封建时代 440 与 280 尚未解锁 -> unavailable
    expect(
      calculateBreachLedger(ctx, {
        attackerCiv: 'Franks',
        attackerAge: 2,
        defenderAge: 2,
        targetBuildingId: 117,
        unitId: 440,
        travelDistance: dist24,
      }).breachStatus,
    ).toBe('unavailable');
    expect(
      calculateBreachLedger(ctx, {
        attackerCiv: 'Franks',
        attackerAge: 2,
        defenderAge: 2,
        targetBuildingId: 117,
        unitId: 280,
        travelDistance: dist24,
      }).breachStatus,
    ).toBe('unavailable');

    // 城堡时代 440 爆破兵与 280 轻型投石车 -> unsupported，保留移速/行军/训练价
    const petard = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 440,
      travelDistance: dist24,
    });
    expect(petard.breachStatus).toBe('unsupported');
    expect(petard.siegeToolSupported).toBe(false);
    expect(petard.siegeConfig).toBeNull();
    expect(petard.breachSeconds).toBeNull();
    expect(petard.totalSeconds).toBeNull();
    expect(petard.effectiveSpeed).toBeCloseTo(0.8, 4);
    expect(petard.travel?.gameSeconds?.typical).toBeCloseTo(30, 4);
    expect(petard.totalTrainingCost).toEqual({ Food: 65, Gold: 20 });

    const mangonel = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 280,
      travelDistance: dist24,
    });
    expect(mangonel.breachStatus).toBe('unsupported');
    expect(mangonel.siegeToolSupported).toBe(false);
    expect(mangonel.siegeConfig).toBeNull();
    expect(mangonel.reason).toBe(SIEGE_MANGONEL_REASON);
    expect(mangonel.effectiveSpeed).toBeCloseTo(0.6, 4);
    expect(mangonel.travel?.gameSeconds?.typical).toBeCloseTo(40, 4);
    expect(mangonel.totalTrainingCost).toEqual({ Wood: 160, Gold: 135 });

    const rocketCart = calculateBreachLedger(ctx, {
      attackerCiv: 'Chinese',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 1904,
      travelDistance: dist24,
    });
    expect(rocketCart.breachStatus).toBe('unsupported');
    expect(rocketCart.siegeConfig).toBeNull();
  });

  it('攻方移速/伤害科技分流、女真城堡 377、战象 67->68 前置补齐、守方护甲过滤与拜占庭/中国警示', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);
    const dist24 = knownDistanceFromTiles(24);

    // 蒙古帝王重冲 548：6 操练走移速，377 攻城技师走伤害
    const mongolBase = calculateBreachLedger(ctx, {
      attackerCiv: 'Mongols',
      attackerAge: 4,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 548,
      travelDistance: dist24,
    });
    const mongolTech = calculateBreachLedger(ctx, {
      attackerCiv: 'Mongols',
      attackerAge: 4,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 548,
      travelDistance: dist24,
      attackerTechIds: [6, 377],
    });
    expect(mongolTech.appliedSpeedTechIds).toContain(6);
    expect(mongolTech.appliedSiegeTechIds).toContain(377);
    expect(mongolTech.effectiveSpeed!).toBeGreaterThan(mongolBase.effectiveSpeed!);
    expect(mongolTech.breachSeconds!).toBeLessThan(mongolBase.breachSeconds!);

    // 女真城堡时代提前解锁 377 攻城技师
    const jurchenCastle = calculateBreachLedger(ctx, {
      attackerCiv: 'Jurchens',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 1258,
      travelDistance: dist24,
      attackerTechIds: [377],
    });
    expect(jurchenCastle.breachStatus).toBe('supported');
    expect(jurchenCastle.appliedSiegeTechIds).toEqual([377]);

    // 孟加拉 1744 仅传 [68] 自动补齐前置 [67, 68]；对 117 误传守方护甲 [50] 自动过滤
    const eleCastIron = calculateBreachLedger(ctx, {
      attackerCiv: 'Bengalis',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 1744,
      travelDistance: dist24,
      attackerTechIds: [68],
      defenderArmorTechIds: [50],
    });
    expect(eleCastIron.breachStatus).toBe('supported');
    expect(eleCastIron.appliedSiegeTechIds).toEqual([67, 68]);
    expect(eleCastIron.siegeConfig?.armor).toEqual([]);

    // 守方墙血警示：拜占庭固有加成 + 中国城堡独科 462 长城
    const byzA2 = detectDefenderWallCaveats(ctx, 117, 'Byzantines', 2);
    const byzA3 = detectDefenderWallCaveats(ctx, 117, 'Byzantines', 3);
    const byzA4 = detectDefenderWallCaveats(ctx, 117, 'Byzantines', 4);
    expect(byzA2[0]).toMatchObject({ kind: 'defender_civ_hp_bonus', defenderHp: 1296 });
    expect(byzA3[0]).toMatchObject({ kind: 'defender_civ_hp_bonus', defenderHp: 2340 });
    expect(byzA4[0]).toMatchObject({ kind: 'defender_civ_hp_bonus', defenderHp: 2520 });

    const chineseA3 = detectDefenderWallCaveats(ctx, 117, 'Chinese', 3);
    expect(chineseA3).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'defender_unique_tech_bonus', techId: 462, defenderHp: 2340 })]));
    expect(detectDefenderWallCaveats(ctx, 117, 'Franks', 3)).toEqual([]);

    // 未知距离仍保留 breachSeconds，且 totalSeconds 为 null
    const unkTravel = calculateBreachLedger(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      unitId: 1258,
      travelDistance: unknownDist,
    });
    expect(unkTravel.breachStatus).toBe('supported');
    expect(unkTravel.breachSeconds).toBeCloseTo(65, 4);
    expect(unkTravel.totalSeconds).toBeNull();

    // 批量评估覆盖全部 14 个候选单位
    const all = evaluateBreachOptions(ctx, {
      attackerCiv: 'Franks',
      attackerAge: 3,
      defenderAge: 3,
      targetBuildingId: 117,
      travelDistance: dist24,
    });
    expect(all.map((row) => row.unitId)).toEqual([...ARENA_BREACH_CANDIDATE_UNIT_IDS]);
  });
});

describe('Issue 1866 算例 C：隔墙射程覆盖判定', () => {
  it('精确验证贴墙城堡 8/10/11 射程三态、marginByDistanceTier 防反演、西西里城楼与未知距离', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);
    const goldDist = arena.distances.mainGoldToWallTiles;

    const naked = evaluateRangeCoverage(ctx, {
      buildingId: 82,
      civ: 'Franks',
      age: 3,
      targetDistanceInsideWall: goldDist,
    });
    expect(naked.status).toBe('outOfRange');
    expect(naked.effectiveRange).toBe(8);
    expect(naked.effectiveShotDistance).toEqual({ min: 9, typical: 10, max: 11 });
    expect(naked.marginTiles).toEqual({ min: -3, typical: -2, max: -1 });
    expect(naked.marginByDistanceTier).toEqual({ min: -1, typical: -2, max: -3 });
    expect(naked.coveredByDistanceTier).toEqual({ min: false, typical: false, max: false });

    const franksBodkin = evaluateRangeCoverage(ctx, {
      buildingId: 82,
      civ: 'Franks',
      age: 3,
      techIds: [199, 200],
      targetDistanceInsideWall: goldDist,
    });
    expect(franksBodkin.status).toBe('seedDependent');
    expect(franksBodkin.effectiveRange).toBe(10);
    expect(franksBodkin.marginTiles).toEqual({ min: -1, typical: 0, max: 1 });
    expect(franksBodkin.marginByDistanceTier).toEqual({ min: 1, typical: 0, max: -1 });
    expect(franksBodkin.coveredByDistanceTier).toEqual({ min: true, typical: true, max: false });

    const britonsBracer = evaluateRangeCoverage(ctx, {
      buildingId: 82,
      civ: 'Britons',
      age: 4,
      techIds: [199, 200, 201],
      targetDistanceInsideWall: goldDist,
    });
    expect(britonsBracer.status).toBe('covered');
    expect(britonsBracer.effectiveRange).toBe(11);
    expect(britonsBracer.marginTiles).toEqual({ min: 0, typical: 1, max: 2 });
    expect(britonsBracer.marginByDistanceTier).toEqual({ min: 2, typical: 1, max: 0 });
    expect(britonsBracer.coveredByDistanceTier).toEqual({ min: true, typical: true, max: true });

    // 非零 setback 生效 & 超龄科技丢弃
    const setback = evaluateRangeCoverage(ctx, {
      buildingId: 82,
      civ: 'Britons',
      age: 3,
      techIds: [199, 200, 201],
      wallExternalSetbackTiles: 1,
      targetDistanceInsideWall: goldDist,
    });
    expect(setback.appliedTechIds).toEqual([199, 200]);
    expect(setback.droppedTechIds).toEqual([201]);
    expect(setback.effectiveShotDistance).toEqual({ min: 10, typical: 11, max: 12 });

    // 西西里城楼 1665：黑暗不可用、封建 8 格正常计算
    const donjonDark = evaluateRangeCoverage(ctx, {
      buildingId: 1665,
      civ: 'Sicilians',
      age: 1,
      targetDistanceInsideWall: goldDist,
    });
    expect(donjonDark.status).toBe('unavailable');
    const donjonFeudal = evaluateRangeCoverage(ctx, {
      buildingId: 1665,
      civ: 'Sicilians',
      age: 2,
      targetDistanceInsideWall: goldDist,
    });
    expect(donjonFeudal.status).toBe('outOfRange');
    expect(donjonFeudal.effectiveRange).toBe(8);

    // 未知距离保留 effectiveRange、margin 为 null
    const unkCov = evaluateRangeCoverage(ctx, {
      buildingId: 82,
      civ: 'Franks',
      age: 3,
      techIds: [199, 200],
      targetDistanceInsideWall: unknownDist,
    });
    expect(unkCov.status).toBe('unknown');
    expect(unkCov.effectiveRange).toBe(10);
    expect(unkCov.marginTiles).toBeNull();
    expect(unkCov.marginByDistanceTier).toBeNull();
  });
});
