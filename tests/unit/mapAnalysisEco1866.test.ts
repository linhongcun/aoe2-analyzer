import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { calculateForwardDropLedger, calculateRelicControlLedger, createMapAnalysisContext, MAP_GAME_SPEED_STANDARD } from '../../src/domain/mapAnalysis';
import { knownDistanceFromTiles, type UnknownDistanceMetric } from '../../src/domain/mapModel';
import type { RelicIncomeData } from '../../src/domain/relicIncome';

const relicData = JSON.parse(readFileSync('data/game/relic_income.json', 'utf8')) as RelicIncomeData;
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

describe('Issue 1866 算例 D：前置拍堡与拍塔端到端时间账及文明折后造价', () => {
  it('验证 48 格 8 农拍堡行军+施工零双扣、法兰克/西班牙/西西里/柏柏尔/波希米亚差异与折后造价', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);
    const dist48 = knownDistanceFromTiles(48);

    const franks = calculateForwardDropLedger(ctx, {
      civ: 'Franks',
      age: 3,
      buildingId: 82,
      builders: 8,
      travelDistance: dist48,
      originalTask: 'wood',
      gatherWalkTiles: 3,
    });
    expect(franks.status).toBe('ok');
    expect(franks.villagerSpeed).toBeCloseTo(0.8, 4);
    expect(franks.travelSeconds!.typical).toBeCloseTo(60, 4);
    expect(franks.buildSeconds).toBeCloseTo(60, 4);
    expect(franks.totalSeconds!.typical).toBeCloseTo(120, 4);
    expect(franks.totalRealSeconds!.typical).toBeCloseTo(120 / MAP_GAME_SPEED_STANDARD, 4);
    expect(franks.gatherRatePerSec).toBeCloseTo(0.301741, 4);
    expect(franks.travelForgone!.typical).toBeCloseTo(144.8356, 3);
    expect(franks.buildForgone).toBeCloseTo(144.8356, 3);
    expect(franks.totalForgone!.typical).toBeCloseTo(franks.travelForgone!.typical + franks.buildForgone!, 6);
    expect(franks.constructionConfig?.walk).toBe('3');
    expect(franks.baseBuildingCost).toEqual({ Stone: 650 });
    expect(Object.hasOwn(franks.baseBuildingCost!, 'Wood')).toBe(false);
    expect(franks.effectiveBuildingCost).toEqual({ Stone: 552.5 });

    const franksImp = calculateForwardDropLedger(ctx, {
      civ: 'Franks',
      age: 4,
      buildingId: 82,
      builders: 8,
      travelDistance: dist48,
    });
    expect(franksImp.effectiveBuildingCost).toEqual({ Stone: 487.5 });

    const spanish = calculateForwardDropLedger(ctx, {
      civ: 'Spanish',
      age: 3,
      buildingId: 82,
      builders: 8,
      travelDistance: dist48,
      originalTask: 'wood',
    });
    expect(spanish.buildSeconds).toBeCloseTo(46.1538, 3);
    expect(spanish.totalSeconds!.typical).toBeCloseTo(106.1538, 3);
    expect(spanish.buildForgone).toBeCloseTo(111.412, 2);

    const sicilians = calculateForwardDropLedger(ctx, {
      civ: 'Sicilians',
      age: 3,
      buildingId: 82,
      builders: 8,
      travelDistance: dist48,
      originalTask: 'wood',
    });
    expect(sicilians.buildSeconds).toBeCloseTo(40, 3);
    expect(sicilians.totalSeconds!.typical).toBeCloseTo(100, 3);
    expect(sicilians.buildForgone).toBeCloseTo(96.5571, 2);

    const siciliansNoTc = calculateForwardDropLedger(ctx, {
      civ: 'Sicilians',
      age: 3,
      buildingId: 82,
      builders: 8,
      travelDistance: dist48,
      hasTownCenter: false,
    });
    expect(siciliansNoTc.buildSeconds).toBeCloseTo(60, 4);

    const berbers = calculateForwardDropLedger(ctx, {
      civ: 'Berbers',
      age: 3,
      buildingId: 82,
      builders: 8,
      travelDistance: dist48,
    });
    expect(berbers.villagerSpeed).toBeCloseTo(0.88, 4);
    expect(berbers.travelSeconds!.typical).toBeCloseTo(54.5455, 3);
    expect(berbers.travelSeconds!.typical).toBeLessThan(60);

    // 波希米亚狂热 252 自动作用于村民行军，同时不污染 constructionConfig
    const bohemians = calculateForwardDropLedger(ctx, {
      civ: 'Bohemians',
      age: 3,
      buildingId: 82,
      builders: 8,
      travelDistance: dist48,
      techIds: [252],
    });
    expect(bohemians.status).toBe('ok');
    expect(bohemians.villagerSpeed).toBeCloseTo(0.92, 4);
    expect(bohemians.travelSeconds!.typical).toBeLessThan(60);

    // 印加与马里折后造价
    const incasCastle = calculateForwardDropLedger(ctx, {
      civ: 'Incas',
      age: 3,
      buildingId: 82,
      builders: 4,
      travelDistance: dist48,
    });
    expect(incasCastle.effectiveBuildingCost).toEqual({ Stone: 552.5 });
    const incasTower = calculateForwardDropLedger(ctx, {
      civ: 'Incas',
      age: 2,
      buildingId: 79,
      builders: 4,
      travelDistance: dist48,
    });
    expect(incasTower.effectiveBuildingCost).toEqual({ Stone: 106, Wood: 35 });
    const maliansTower = calculateForwardDropLedger(ctx, {
      civ: 'Malians',
      age: 2,
      buildingId: 79,
      builders: 4,
      travelDistance: dist48,
    });
    expect(maliansTower.effectiveBuildingCost).toEqual({ Stone: 125, Wood: 30 });
  });

  it('验证默认值、未知行军距离、不可建建筑与 Generic/空文明 fail-closed', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);

    const defaults = calculateForwardDropLedger(ctx, {
      civ: 'Franks',
      age: 3,
      buildingId: 82,
      builders: 4,
      travelDistance: knownDistanceFromTiles(48),
    });
    expect(defaults.status).toBe('ok');
    expect(defaults.originalTask).toBe('');
    expect(defaults.gatherWalkTiles).toBe(3);
    expect(defaults.buildForgone).toBeNull();
    expect(defaults.constructionConfig).toMatchObject({ hasTownCenter: true, walk: '3', farm: '0', baseline: '1' });

    const unk = calculateForwardDropLedger(ctx, {
      civ: 'Franks',
      age: 3,
      buildingId: 82,
      builders: 8,
      travelDistance: unknownDist,
    });
    expect(unk.status).toBe('unknown_travel');
    expect(unk.buildSeconds).toBeCloseTo(60, 4);
    expect(unk.effectiveBuildingCost).toEqual({ Stone: 552.5 });
    expect(unk.travelSeconds).toBeNull();
    expect(unk.totalSeconds).toBeNull();

    expect(
      calculateForwardDropLedger(ctx, {
        civ: 'Franks',
        age: 2,
        buildingId: 82,
        builders: 4,
        travelDistance: knownDistanceFromTiles(48),
      }).status,
    ).toBe('unavailable');
    expect(
      calculateForwardDropLedger(ctx, {
        civ: 'Sicilians',
        age: 2,
        buildingId: 79,
        builders: 4,
        travelDistance: knownDistanceFromTiles(48),
      }).status,
    ).toBe('unavailable');
    expect(
      calculateForwardDropLedger(ctx, {
        civ: 'Franks',
        age: 3,
        buildingId: 1665,
        builders: 4,
        travelDistance: knownDistanceFromTiles(48),
      }).status,
    ).toBe('unavailable');
    expect(
      calculateForwardDropLedger(ctx, {
        civ: 'Generic',
        age: 3,
        buildingId: 82,
        builders: 4,
        travelDistance: knownDistanceFromTiles(48),
      }).status,
    ).toBe('invalid');
  });
});

describe('Issue 1866 算例 E（圣物侧）：中场 5 圣物时间账、文明高亮、回本与封建期边界', () => {
  it('验证 3 圣物 10 分钟各文明收益差异、立陶宛封顶、缅甸/亚美尼亚/匈奴高亮与 target 固定为 0', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);
    const d20 = knownDistanceFromTiles(20);

    const franks = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Franks',
      relicCount: 3,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
      investment: { Gold: 100 },
    });
    expect(franks.status).toBe('valid');
    expect(franks.income.resources.Gold.total).toBeCloseTo(900, 4);
    expect(franks.relicIncomeConfig.target).toBe('0');
    expect(franks.collection.monkOutboundUnitId).toBe(125);
    expect(franks.collection.monkReturnUnitId).toBe(286);

    const aztecs = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Aztecs',
      relicCount: 3,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
    });
    expect(aztecs.income.resources.Gold.total).toBeCloseTo(1197, 3);

    const burgundians = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Burgundians',
      relicCount: 3,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
      investment: { Food: 200, Gold: 100 },
    });
    expect(burgundians.income.resources.Gold.total).toBeCloseTo(900, 4);
    expect(burgundians.income.resources.Food.total).toBeCloseTo(600, 4);
    expect(burgundians.payback?.postDepositFoodPaybackMinutes).toBeCloseTo(200 / 60, 4);
    expect(burgundians.payback?.endToEndFoodPaybackMinutes).not.toBeNull();

    const lith3 = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Lithuanians',
      relicCount: 3,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
    });
    expect(lith3.civHighlights.lithuanianAttackBonus).toEqual({
      bonus: 3,
      cap: 4,
      thresholds: [1, 2, 3, 4],
      applicableUnitIds: [38, 283, 569, 1234, 1236],
    });
    const lith5 = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Lithuanians',
      relicCount: 5,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
    });
    expect(lith5.civHighlights.lithuanianAttackBonus?.bonus).toBe(4);

    const hindustanis = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Hindustanis',
      relicCount: 3,
      holdMinutes: 10,
      grandTrunkRoad: true,
      distances: { outboundToRelic: d20 },
    });
    expect(hindustanis.income.resources.Gold.total).toBeCloseTo(990, 3);

    const burmese = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Burmese',
      opponentCiv: 'Huns',
      relicCount: 3,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
    });
    expect(burmese.civHighlights.burmeseRelicsVisibleAtStart).toBe(true);
    expect(burmese.civHighlights.opponentHunsAtheismWarning).toBeTruthy();

    const armenians = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Armenians',
      relicCount: 3,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
    });
    expect(armenians.civHighlights.armenianFreeRelicNote).toBeTruthy();
  });

  it('验证纯金回本、跨资源单列、封建 age=2 行为、无神论暂停与损坏 relicData fail-closed', async () => {
    const trees = await loadTrees();
    const ctx = createMapAnalysisContext(CORE, trees);
    const d20 = knownDistanceFromTiles(20);

    // 1 僧侣 100 金控 1 通用圣物回本 100/30 分，含首件往返采集时间
    const oneMonk = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Franks',
      age: 3,
      relicCount: 1,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
      investment: { Gold: 100 },
    });
    expect(oneMonk.payback?.postDepositGoldPaybackMinutes).toBeCloseTo(100 / 30, 4);
    const roundTripMin = 40 / 0.7 / 60;
    expect(oneMonk.payback?.endToEndGoldPaybackMinutes?.typical).toBeCloseTo(100 / 30 + roundTripMin, 4);

    // 攻城锤 { Wood: 160, Gold: 75 }：金回本 75/30，木投入单列不混算
    const ramInv = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Franks',
      age: 3,
      relicCount: 1,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
      investment: { Wood: 160, Gold: 75 },
    });
    expect(ramInv.payback?.postDepositGoldPaybackMinutes).toBeCloseTo(75 / 30, 4);
    expect(ramInv.payback?.nonGoldInvestment).toEqual({ Wood: 160 });
    expect(ramInv.payback?.postDepositFoodPaybackMinutes).toBeNull();

    // 封建时代 age=2：status 仍 valid、monkAvailableAtAge=false、端到端回本 null、交存后回本正常、瞿折罗护送回退 1755
    const feudalGurjaras = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Gurjaras',
      age: 2,
      relicCount: 1,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
      investment: { Gold: 100 },
    });
    expect(feudalGurjaras.status).toBe('valid');
    expect(feudalGurjaras.collection.monkAvailableAtAge).toBe(false);
    expect(feudalGurjaras.collection.firstRelicCollectionSec).toBeNull();
    expect(feudalGurjaras.collection.escortUnit.unitId).toBe(1755);
    expect(feudalGurjaras.payback?.postDepositGoldPaybackMinutes).toBeCloseTo(100 / 30, 4);
    expect(feudalGurjaras.payback?.endToEndGoldPaybackMinutes).toBeNull();

    // 无神论 unknown 暂停态 & relicCount=0 回本均 null
    const paused = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Franks',
      relicCount: 3,
      holdMinutes: 10,
      atheism: 'unknown',
      distances: { outboundToRelic: d20 },
      investment: { Gold: 100 },
    });
    expect(paused.status).toBe('paused');
    expect(paused.payback?.postDepositGoldPaybackMinutes).toBeNull();
    expect(paused.payback?.endToEndGoldPaybackMinutes).toBeNull();

    const zeroRelic = calculateRelicControlLedger(ctx, {
      relicData,
      civ: 'Franks',
      relicCount: 0,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
      investment: { Gold: 100 },
    });
    expect(zeroRelic.payback?.postDepositGoldPaybackMinutes).toBeNull();

    // 损坏 relicData fail-closed
    const badData = structuredClone(relicData) as unknown as Record<string, unknown>;
    delete badData.baseRates;
    const corrupt = calculateRelicControlLedger(ctx, {
      relicData: badData as unknown as RelicIncomeData,
      civ: 'Franks',
      relicCount: 3,
      holdMinutes: 10,
      distances: { outboundToRelic: d20 },
    });
    expect(corrupt.status).toBe('invalid');
    expect(corrupt.payback).toBeNull();
    expect(corrupt.errors.length).toBeGreaterThan(0);
  });
});
