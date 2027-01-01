/** 游牧双专题（抢海渔业账 + 近邻前置拍堡）纯单方 DE 188329 实算单测（issue 2666）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import rawMapModels from '../../data/game/mapModels.json';
import { calibratedFarmRate } from '../../src/domain/buildSimPhysics';
import { fishingShipUnitRates } from '../../src/domain/productionSupplyGather';
import { civs } from '../../src/data';
import { unitCost } from '../../src/domain/unitCost';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import {
  buildNomadDockMatrix56,
  buildNomadDockRowEvidence,
  computeDarkAgeDeepFishRates,
  computeFirstRingFarmRatePerMin,
  computeNomadDock,
  createDefaultNomadDockState,
  encodeNomadDockQuery,
  matchesNomadWarshipBonus,
  NOMAD_WARSHIP_BONUS_RULES,
  parseNomadDockQuery,
} from '../../src/domain/strategyNomadDock';
import {
  buildNomadCloseMatrix56,
  buildNomadCloseRowEvidence,
  classifyNomadGap,
  computeNomadClose,
  createDefaultNomadCloseState,
  parseNomadCloseQuery,
} from '../../src/domain/strategyNomadCloseNeighbor';
import { trees } from './helpers';

const nomadModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'nomad' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('Nomad dock-boom & close-neighbor pure single-civ engines (issue 2666)', () => {
  it('matches calibratedFarmRate & fishingShipUnitRates within 1e-12 across 56 civs', () => {
    const farmBase = ECO.villager.tasks.farm!;
    const expected = calibratedFarmRate({ workRate: farmBase.workRate, carry: ECO.villager.carry, speed: ECO.villager.speed, nearTiles: 1 }) * 60;
    expect(Math.abs(computeFirstRingFarmRatePerMin() - expected)).toBeLessThan(1e-12);
    for (const c of civs) {
      const a = computeDarkAgeDeepFishRates(c.en, 3.71);
      const b = fishingShipUnitRates(c.en, 1, { fishSource: 'deep', fishWalk: 3.71, fishTechs: [] });
      expect(Math.abs(a.foodPerShipPerMin - b.foodPerShipPerMin), c.en).toBeLessThan(1e-12);
      expect(Math.abs(a.goldPerShipPerMin - b.goldPerShipPerMin), c.en).toBeLessThan(1e-12);
    }
  });

  it('computes per-civ dock boom KPIs, Persians 38.10s, Varangians gold byproduct, and 504 civ×boat checks', () => {
    const m1 = nomadModel('1v1');
    const anchors: readonly [string, number, number?][] = [
      ['Italians', 15.35],
      ['Dravidians', 15.76],
      ['Vikings', 16.08],
      ['Malians', 16.08],
      ['Danes', 16.11],
      ['Japanese', 16.21],
      ['Berbers', 16.64],
      ['Persians', 16.76, 38.10],
      ['Varangians', 16.83],
    ];
    for (const [civEn, pb, tt] of anchors) {
      const res = computeNomadDock(createDefaultNomadDockState(m1), civEn, m1, CORE, trees);
      expect(res.paybackMinutes, civEn).toBeCloseTo(pb, 2);
      if (tt !== undefined) expect(res.trainTimeSec, `${civEn} tt`).toBeCloseTo(tt, 2);
      if (civEn === 'Varangians') expect(res.selfShipGoldPerMin).toBeCloseTo(2.17, 2);
      else expect(res.selfShipGoldPerMin, `${civEn} no gold`).toBe(0);
      if (civEn === 'Vikings') {
        expect([res.dockWood, res.boatWood, res.totalWoodInvest, res.teamDockDiscountApplied]).toEqual([127.5, 75, 427.5, true]);
        expect(res.totalWoodInvest - res.selectedMinutePoint!.woodSavedEq).toBeCloseTo(180.3, 1);
      } else {
        expect(res.teamDockDiscountApplied, `${civEn} no team dock discount`).toBe(false);
      }
    }
    // issue 2752: Vikings ties Malians exactly in 1v1 (3.71 tiles), and checks 2v2/3v3/4v4/0-tile payback
    const vik1 = computeNomadDock(createDefaultNomadDockState(m1), 'Vikings', m1, CORE, trees);
    const mal1 = computeNomadDock(createDefaultNomadDockState(m1), 'Malians', m1, CORE, trees);
    expect(vik1.paybackMinutes! - mal1.paybackMinutes!).toBe(0);
    expect(computeNomadDock(createDefaultNomadDockState(nomadModel('2v2')), 'Vikings', nomadModel('2v2'), CORE, trees).paybackMinutes).toBeCloseTo(15.69, 2);
    expect(computeNomadDock(createDefaultNomadDockState(nomadModel('3v3')), 'Vikings', nomadModel('3v3'), CORE, trees).paybackMinutes).toBeCloseTo(15.69, 2);
    expect(computeNomadDock(createDefaultNomadDockState(nomadModel('4v4')), 'Vikings', nomadModel('4v4'), CORE, trees).paybackMinutes).toBeCloseTo(15.80, 2);
    expect(computeNomadDock({ ...createDefaultNomadDockState(m1), fishDist: { value: 0, source: 'custom' } }, 'Vikings', m1, CORE, trees).paybackMinutes).toBeCloseTo(14.04, 2);
    expect(computeNomadDock(createDefaultNomadDockState(m1), 'Malay', m1, CORE, trees).isMalayFishTrapNote).toBe(true);

    // 56 civs x 9 boat counts (1..9) = 504 checks
    let checked = 0;
    for (const c of civs) {
      for (let boats = 1; boats <= 9; boats += 1) {
        const res = computeNomadDock({ ...createDefaultNomadDockState(m1), boats }, c.en, m1, CORE, trees);
        expect(res.fishDistReady && res.paybackMinutes !== null && Number.isFinite(res.paybackMinutes), `${c.en}:${boats}`).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBe(504);

    // Custom fdist survives & sample missing pauses fish readings
    expect(encodeNomadDockQuery({ boats: 4, fishTier: 'nearest1', fishDist: { value: 3.21, source: 'custom' }, minutes: 10 })).toMatchObject({ fdist: '3.21', fsrc: 'custom' });
    expect(parseNomadDockQuery(new URLSearchParams('fdist=3.21&fsrc=custom'), m1).state.fishDist).toEqual({ value: 3.21, source: 'custom' });
    expect(computeNomadDock(createDefaultNomadDockState(null), 'Spanish', null, CORE, trees).fishDistReady).toBe(false);

    const matrix = buildNomadDockMatrix56(CORE, trees, 3.71);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => r.teamDockDiscountApplied).map((r) => r.civEn)).toEqual(['Vikings']);
    for (const r of matrix) {
      const noTeamDock = unitCost(CORE.buildingById[45]!, r.civEn, 1, []).cost.Wood ?? 150;
      const noTeamBoat = unitCost(CORE.unitById[13]!, r.civEn, 1, []).cost.Wood ?? 75;
      if (r.civEn === 'Vikings') {
        expect([r.dockWood, r.boatWood, r.totalWood4]).toEqual([127.5, 75, 427.5]);
      } else {
        expect([r.dockWood, r.boatWood, r.totalWood4], r.civEn).toEqual([noTeamDock, noTeamBoat, noTeamDock + 4 * noTeamBoat]);
      }
    }
    const noDemo = matrix.filter((r) => !r.hasDemoRaft);
    expect(noDemo.map((r) => r.civEn)).toEqual(['Danes', 'Koreans', 'Portuguese', 'Saxons', 'Varangians', 'Vikings']);
    expect(matrix.every((r) => buildNomadDockRowEvidence(r).dataBasis.length > 10)).toBe(true);

    // R1 P1-4: all 6 no-demo-raft civs expose exact unique warships, ages, imperial navy & warship bonus
    const expectedUnique: Readonly<Record<string, string>> = {
      Danes: '维京长船（城堡）',
      Saxons: '维京长船（城堡）',
      Varangians: '维京长船（城堡）',
      Vikings: '维京长船（城堡）',
      Koreans: '龟甲船（城堡）',
      Portuguese: '卡拉维尔战舰（城堡）',
    };
    for (const row of noDemo) {
      const ship = expectedUnique[row.civEn]!;
      expect(row.cols[2], row.civEn).toContain(ship);
      expect(row.cols[2], row.civEn).toContain('大型战舰');
      const ev = buildNomadDockRowEvidence(row).dataBasis;
      expect(ev, row.civEn).toContain(ship);
      expect(ev, row.civEn).toContain('帝王水军：');
      expect(ev, row.civEn).toContain('造船匠');
      expect(ev, row.civEn).toContain('战船加成：');
    }

    // R1 P1-1: unknown key rejected on dock-boom
    expect(parseNomadDockQuery(new URLSearchParams('bogus=1'), m1).invalidFields.map((f) => f.param)).toEqual(['bogus']);
  });

  it('covers Dragon Ship, Carrack 48/8 split, regional siege ships, and disambiguated Lou Chuan (issue 2796)', () => {
    const matrix = buildNomadDockMatrix56(CORE, trees, 3.71);
    const byEn = (en: string) => matrix.find((r) => r.civEn === en)!;
    const noCarrack = ['Britons', 'Danes', 'Georgians', 'Huns', 'Lithuanians', 'Mongols', 'Romans', 'Tupi'];
    expect(matrix.filter((r) => r.hasDragonShip).map((r) => r.civEn)).toEqual(['Chinese']);
    expect(matrix.filter((r) => !r.hasCarrack).map((r) => r.civEn)).toEqual(noCarrack);
    expect(matrix.filter((r) => r.hasCarrack)).toHaveLength(48);

    const cn = byEn('Chinese');
    const cnEv = buildNomadDockRowEvidence(cn).dataBasis;
    expect(cn.cols[2]).toContain('龙舟（替代快速喷火船）');
    expect(cn.cols[2]).not.toContain('快速喷火船无');
    expect(cnEv).toContain('龙舟（替代快速喷火船）');
    expect(cnEv).not.toContain('快速喷火船无');
    expect(cn.uniqueWarshipsFull).toEqual(expect.arrayContaining(['龙舟（帝王）', '楼船（东亚攻城舰，帝王）']));

    expect(byEn('Dravidians').uniqueWarships).toContain('楼船（达罗毗荼，帝王）');
    expect(byEn('Dravidians').uniqueWarshipsFull).toContain('楼船（达罗毗荼，帝王）');
    for (const en of ['Chinese', 'Jurchens', 'Shu', 'Wei', 'Wu']) {
      expect(byEn(en).uniqueWarshipsFull, en).toContain('楼船（东亚攻城舰，帝王）');
    }
    expect(matrix.filter((r) => r.uniqueWarshipsFull.includes('德罗蒙战舰（帝王）'))).toHaveLength(5);
    expect(matrix.filter((r) => r.uniqueWarshipsFull.includes('楼船（东亚攻城舰，帝王）'))).toHaveLength(5);
    expect(matrix.filter((r) => r.uniqueWarshipsFull.includes('大型投石战舰（帝王）'))).toHaveLength(11);
    for (const r of matrix) {
      expect(r.uniqueWarshipsFull.join('、'), r.civEn).not.toMatch(/楼船（帝王）|炮舰/u);
      const ev = buildNomadDockRowEvidence(r).dataBasis;
      expect(r.cols[2], r.civEn).toContain(r.hasCarrack ? '大帆船有' : '大帆船无');
      expect(ev, r.civEn).toContain(r.hasCarrack ? '大帆船有' : '大帆船无');
      if (!r.hasDemoRaft) expect(r.uniqueWarships.join('、'), r.civEn).not.toContain('大型投石战舰');
      expect(ev, r.civEn).toContain(`外板平接船体${r.hasCarvelHull ? '有' : '无'}`);
      expect(ev, r.civEn).toContain(`鱼鳞式建造法（城堡）${r.hasClinkerConstruction ? '有' : '无'}`);
      expect(!r.hasCarvelHull || r.hasClinkerConstruction, r.civEn).toBe(true);
    }

    const noCarvelHull = ['Aztecs', 'Bohemians', 'Bulgarians', 'Chinese', 'Cumans', 'Ethiopians', 'Georgians', 'Incas', 'Magyars', 'Mayans', 'Muisca', 'Saxons', 'Tupi'];
    expect(matrix.filter((r) => r.hasCarvelHull)).toHaveLength(43);
    expect(matrix.filter((r) => !r.hasCarvelHull).map((r) => r.civEn).sort()).toEqual(noCarvelHull);
    expect(matrix.filter((r) => r.hasClinkerConstruction)).toHaveLength(55);
    expect(matrix.filter((r) => !r.hasClinkerConstruction).map((r) => r.civEn)).toEqual(['Saxons']);
    expect(buildNomadDockRowEvidence(byEn('Saxons')).dataBasis).toContain('外板平接船体无、鱼鳞式建造法（城堡）无');
    expect(cnEv).toContain('外板平接船体无、鱼鳞式建造法（城堡）有');
  });

  it('matches Nomad warship bonus lines via declarative rules with exact 21-civ / 22-line coverage', () => {
    expect(NOMAD_WARSHIP_BONUS_RULES.includeKeywords).toEqual(
      expect.arrayContaining(['船舰', '喷火船', '德罗蒙战舰', '楼船']),
    );
    expect(NOMAD_WARSHIP_BONUS_RULES.excludeKeywords).toEqual(
      expect.arrayContaining(['捕鱼船', '渔船', '运输船', '贸易船', '养鱼场', '提供的人口空间', '提供的食物']),
    );
    expect(matchesNomadWarshipBonus('船舰移动速度 +10%')).toBe(true);
    expect(matchesNomadWarshipBonus('码头提供的人口空间 +5')).toBe(false);
    expect(matchesNomadWarshipBonus('军事生产建筑和码头建成后，提供的食物 +55')).toBe(false);

    const matrix = buildNomadDockMatrix56(CORE, trees, 3.71);
    const byEn = (en: string) => matrix.find((r) => r.civEn === en)!;
    const added: ReadonlyArray<readonly [string, string]> = [
      ['Berbers', '船舰移动速度 +10%'],
      ['Bengalis', '船舰每分钟恢复 15 生命值'],
      ['Byzantines', '喷火船和德罗蒙战舰的攻击速度 +25%'],
      ['Chinese', '火矛兵和喷火船在城堡/帝王时代移动速度 +5/10%'],
      ['Wei', '牵引抛石机和楼船费用 -25%'],
    ];
    for (const [civEn, text] of added) {
      const row = byEn(civEn);
      expect(row.warshipBonusNote, civEn).toBe(text);
      expect(buildNomadDockRowEvidence(row).dataBasis, civEn).toContain(`；战船加成：${text}`);
    }

    expect(byEn('Dravidians').warshipBonusNote).toBeNull();
    expect(buildNomadDockRowEvidence(byEn('Dravidians')).dataBasis).not.toContain('提供的人口空间');
    expect(byEn('Wu').warshipBonusNote).toBe('修船厂、干船坞免费');
    expect(buildNomadDockRowEvidence(byEn('Wu')).dataBasis).not.toContain('提供的食物');

    const hitRows = matrix.filter((r) => r.warshipBonusNote !== null);
    expect(hitRows.map((r) => r.civEn).sort()).toEqual([
      'Armenians', 'Bengalis', 'Berbers', 'Byzantines', 'Chinese', 'Danes', 'Italians',
      'Japanese', 'Koreans', 'Malay', 'Persians', 'Portuguese', 'Romans', 'Saracens',
      'Saxons', 'Shu', 'Spanish', 'Varangians', 'Vikings', 'Wei', 'Wu',
    ]);
    const totalLines = hitRows.reduce((s, r) => s + r.warshipBonusNote!.split('；').length, 0);
    expect(totalLines).toBe(22);
    expect(matrix.filter((r) => r.warshipBonusNote === null)).toHaveLength(35);
    for (const row of hitRows) {
      expect(row.warshipBonusNote, row.civEn).not.toMatch(/捕鱼船|渔船|运输船|贸易船|养鱼场/u);
    }
  });

  it('retires d2/d2src, compares dropDeltaVsP50, distinguishes first vs next TC, and checks 52+4 siege vs generic TC', () => {
    expect(classifyNomadGap(17.99)).toEqual({ bucket: 'under18', entersUnder18: true, entersUnder25: true });
    expect(classifyNomadGap(18)).toEqual({ bucket: 'under25', entersUnder18: false, entersUnder25: true });
    expect(classifyNomadGap(25)).toEqual({ bucket: 'beyond25', entersUnder18: false, entersUnder25: false });

    const m1 = nomadModel('1v1');
    const retired = parseNomadCloseQuery(new URLSearchParams('d2=30&d2src=custom'), m1, 3);
    expect(retired.invalidFields).toHaveLength(1);
    expect(retired.invalidFields[0]!.reason).toBe('链接（已停用第二个落基时刻及其来源，请恢复默认条件。）');

    // First TC: ONLY Romans 85.71s; Spanish/Sicilians/others 90.00s. Next TC: Sicilians 45s / Spanish 69.23s
    const rom = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Romans', 3, m1, CORE, trees);
    expect(rom.firstTc.seconds).toBeCloseTo(85.71, 2);
    expect(rom.nextTc.seconds).toBeCloseTo(85.71, 2);

    const sp = computeNomadClose({ ...createDefaultNomadCloseState(m1, 3), selfDropSec: { value: 25, source: 'custom' } }, 'Spanish', 3, m1, CORE, trees);
    expect(sp.dropDeltaVsP50).toBeCloseTo(25 - m1.nomadProfile!.tcDropFoundationSec.p50, 2);
    expect(sp.firstTc.seconds).toBeCloseTo(90.0, 2);
    expect(sp.nextTc.seconds).toBeCloseTo(69.23, 2);
    expect(sp.selfTower.seconds).toBeCloseTo(18.46, 2);
    expect(sp.selfCastle?.seconds).toBeCloseTo(46.15, 2);
    expect(sp.siegeExample?.unitId).toBe(1258);
    expect(sp.siegeExample?.seconds).toBeCloseTo(75.0, 1);
    expect(sp.siegeExample?.siegeConfig?.dciv).toBeUndefined();

    const sic = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Sicilians', 3, m1, CORE, trees);
    expect(sic.firstTc.seconds).toBeCloseTo(90.0, 2);
    expect(sic.nextTc.seconds).toBeCloseTo(45.0, 2);
    expect(sic.selfDonjon?.seconds).toBeCloseTo(25.0, 2);
    expect(sic.selfCastle?.seconds).toBeCloseTo(40.0, 2);
    expect(sic.startStone).toBe(300);

    const tupi = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Tupi', 3, m1, CORE, trees);
    expect(tupi.startStone).toBe(225);

    const cel = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Celts', 3, m1, CORE, trees);
    expect(cel.siegeExample?.seconds).toBeCloseTo(60.0, 1);

    const gur = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Gurjaras', 3, m1, CORE, trees);
    expect(gur.siegeExample?.unitId).toBe(1744);
    expect(gur.siegeExample?.usedArmoredElephant).toBe(true);
    expect(gur.siegeExample?.seconds).toBeCloseTo(57.0, 1);

    const cumFeud = computeNomadClose(createDefaultNomadCloseState(m1, 2), 'Cumans', 2, m1, CORE, trees);
    expect(cumFeud.siegeExample).toBeNull();
    expect(cumFeud.cumanFeudalRamSec).toBeCloseTo(75.0, 1);

    const matrix = buildNomadCloseMatrix56(CORE, trees, 3, 8);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => !r.towerUsable).map((r) => r.civEn)).toEqual(['Sicilians']);
    expect(matrix.filter((r) => r.hasBatteringRam)).toHaveLength(52);
    expect(matrix.every((r) => buildNomadCloseRowEvidence(r).dataBasis.length > 10)).toBe(true);

    // R1 P1-3: fixed 8-vil baseline for Armenians & P1-1 unknown keys rejected without duplicating d2/d2src
    const armClose = matrix.find((r) => r.civEn === 'Armenians')!;
    expect(armClose.towerSec).toBeCloseTo(24.0, 2);
    expect(armClose.castleSec).toBeCloseTo(60.0, 2);
    expect(buildNomadCloseRowEvidence(armClose).dataBasis).toContain('24.00 秒');
    expect(buildNomadCloseRowEvidence(armClose).dataBasis).toContain('60.00 秒');
    const badClose = parseNomadCloseQuery(new URLSearchParams('d2=30&d2src=custom&bogus=1&boats=2'), m1, 3);
    expect(badClose.invalidFields.map((f) => f.param)).toEqual(['d2', 'bogus', 'boats']);
  });
});
