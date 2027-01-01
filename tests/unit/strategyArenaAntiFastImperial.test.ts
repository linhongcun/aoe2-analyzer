/**
 * 竞技场第 4 专题「反直帝：塔爆与破墙奇袭」全量 DE 188329 领域单测（issue 2662）。
 * 锁死 19 私键、增量补丁、空间距离、塔爆续航、TC 5/6/7 与满射 10 箭对账、TC 141 5/7 甲、
 * 萨拉森施工 49&age=3、爆破兵瞬爆、6 项 PRD 纠偏、56/56 依据与 5 组 2D PK 0 错复跑。
 */
import { describe, expect, it } from 'vitest';
import rawMapModels from '../../data/game/mapModels.json';
import rawStrategies from '../../data/content/map-strategies.json';
import rawTrees from '../../data/game/trees.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { calculateConstruction, decodeConstruction, encodeConstruction } from '../../src/domain/construction';
import { explainGeneralGarrison } from '../../src/domain/garrison/calculate';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import {
  ANTI_FI_OWN_QUERY_KEYS,
  ANTI_FI_RAID_TIER_ORDER,
  availableBreachToolsForCiv,
  buildAntiFiConstructionConfig,
  buildAntiFiSiegeConfig,
  computeAntiFiDelta,
  computeBreachLedger,
  computePetardDamage,
  computeRaidLedger,
  computeTcRainForUnit,
  computeTrushLedger,
  createDefaultAntiFiState,
  defaultRaidUnitForCiv,
  evaluateAntiFiTowerCoverage,
  GATE_64_ARMS,
  getAntiFiRouteSnapshot,
  getCivStartStone,
  parseAntiFiQuery,
  patchAntiFiCiv,
  patchAntiFiPreset,
  patchAntiFiQuery,
  patchAntiFiSize,
  projectAntiFiBreachTarget,
  resolveAntiFiEffectiveAge,
  SOUTH_ASIAN_ELEPHANT_CIVS,
  type AntiFiState,
} from '../../src/domain/strategyArenaAntiFastImperial';
import {
  ANTI_FI_DUEL_CASES,
  buildAntiFiMatrix56,
  buildAntiFiRowEvidence,
} from '../../src/domain/strategyArenaAntiFastImperialMatrix';
import { unitUsableInAge, techUsableInAge } from '../../src/domain/strategyMatrixHelpers';
import { hasLitTreeNode } from '../../src/domain/availabilityAge';
import rawEffects from '../../data/game/effects.json';
import { STRATEGY_COMMON_QUERY_KEYS } from '../../src/domain/strategyRoute';
import type { Trees } from '../../src/domain/types';

const trees = rawTrees as unknown as Trees;
const simCtx = makeSimContext(CORE.techs, trees);
const arenaModel = (size: MapMatchSize): MapPhysicalModel =>
  (rawMapModels.maps as unknown as MapPhysicalModel[]).find((m) => m.mapId === 'arena' && m.matchSize === size)!;

describe('arena anti-fast-imperial codec, keys & incremental patches (issue 2662)', () => {
  it('defines 19 unique private keys disjoint from common keys and rejects invalid/hidden params', () => {
    expect(ANTI_FI_OWN_QUERY_KEYS).toHaveLength(19);
    expect(new Set(ANTI_FI_OWN_QUERY_KEYS).size).toBe(19);
    for (const k of STRATEGY_COMMON_QUERY_KEYS) {
      expect((ANTI_FI_OWN_QUERY_KEYS as readonly string[]).includes(k)).toBe(false);
    }

    // Hidden conflict checks
    expect(parseAntiFiQuery(new URLSearchParams('plan=raid&drole=pocket'), '1v1', CORE, trees, 'Huns').invalidFields.some((f) => f.param === 'drole')).toBe(true);
    expect(parseAntiFiQuery(new URLSearchParams('plan=raid&ft=9'), '1v1', CORE, trees, 'Huns').invalidFields.some((f) => f.param === 'ft')).toBe(true);
    expect(parseAntiFiQuery(new URLSearchParams('plan=trush&sm=1'), '1v1', CORE, trees, 'Bohemians').invalidFields.some((f) => f.param === 'sm')).toBe(true);
    expect(parseAntiFiQuery(new URLSearchParams('plan=trush&sm=2'), '1v1', CORE, trees, 'Koreans').invalidFields.some((f) => f.param === 'sm')).toBe(true);
    expect(parseAntiFiQuery(new URLSearchParams('plan=breach&btool=petard&bg=2'), '1v1', CORE, trees, 'Spanish').invalidFields.some((f) => f.param === 'bg')).toBe(true);
    expect(parseAntiFiQuery(new URLSearchParams('plan=breach&btool=ram&bage=2'), '1v1', CORE, trees, 'Franks').invalidFields.some((f) => f.param === 'bage')).toBe(true);
    expect(parseAntiFiQuery(new URLSearchParams('plan=raid&unknown=1&rn=99'), '1v1', CORE, trees, 'Huns').invalidFields.length).toBeGreaterThanOrEqual(2);
    // opp is handled by shell mergeStrategyInvalidFields, not reported as unknown here
    expect(parseAntiFiQuery(new URLSearchParams('opp=Italians'), '1v1', CORE, trees, 'Huns').invalidFields).toEqual([]);
  });

  it('patches query, civ, size, and presets incrementally without wiping unrelated invalid params', () => {
    const dirty = new URLSearchParams('map=arena&topic=anti-fast-imperial&civ=Huns&plan=raid&ct=14.5&ru=755&rn=6&bad=1&opp=Turks');
    const next = patchAntiFiQuery(dirty, { ...createDefaultAntiFiState(CORE, trees, 'Huns'), ref: 'std' }, ['ref'], 'Huns', '1v1');
    expect(next.get('ref')).toBe('std');
    expect(next.get('bad')).toBe('1');
    expect(next.get('opp')).toBe('Turks');

    const switchedPlan = patchAntiFiQuery(dirty, { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'trush' }, ['plan'], 'Huns', '1v1');
    expect(switchedPlan.get('plan')).toBe('trush');
    expect(switchedPlan.has('ru')).toBe(false);
    expect(switchedPlan.get('bad')).toBe('1');

    // Preset preserves size, drole, dtier, ref, and invalid params
    const presetBase = new URLSearchParams('map=arena&topic=anti-fast-imperial&size=3v3&drole=pocket&dtier=p90&ref=std&bad=x&plan=raid&rn=99');
    const pSp = patchAntiFiPreset(presetBase, 'cumans-feudal-ram', '3v3');
    expect(pSp.get('civ')).toBe('Cumans');
    expect(pSp.get('plan')).toBe('breach');
    expect(pSp.get('btool')).toBe('ram');
    expect(pSp.get('bage')).toBe('2');
    expect(pSp.get('size')).toBe('3v3');
    expect(pSp.get('drole')).toBe('pocket');
    expect(pSp.get('dtier')).toBe('p90');
    expect(pSp.get('ref')).toBe('std');
    expect(pSp.get('bad')).toBe('x');
    expect(pSp.has('rn')).toBe(false);

    // Effective age derivation
    expect(resolveAntiFiEffectiveAge({ plan: 'trush', btool: 'ram', bage: 3 }, 'Koreans')).toBe(2);
    expect(resolveAntiFiEffectiveAge({ plan: 'breach', btool: 'ram', bage: 2 }, 'Cumans')).toBe(2);
    expect(resolveAntiFiEffectiveAge({ plan: 'breach', btool: 'archer', bage: 3 }, 'Saracens')).toBe(2);
    expect(resolveAntiFiEffectiveAge({ plan: 'breach', btool: 'ram', bage: 2 }, 'Franks')).toBe(3);

    // Civ switch fallbacks (resets bt to default 14.5 by deleting bt key)
    const civOut = patchAntiFiCiv(new URLSearchParams('civ=Cumans&plan=breach&btool=ram&bage=2&bt=9.5'), 'Franks', CORE, trees);
    expect(civOut.nextSp.has('bt')).toBe(false);
    expect(parseAntiFiQuery(civOut.nextSp, '1v1', CORE, trees, 'Franks').state.bt).toBe(14.5);
    expect(civOut.nextSp.has('bage')).toBe(false);
    expect(civOut.removedLabels.join('')).toContain('已切回城堡时代');

    const sizeOut = patchAntiFiSize(new URLSearchParams('size=3v3&drole=pocket&bad=1'), '2v2');
    expect(sizeOut.nextSp.has('drole')).toBe(false);
    expect(sizeOut.nextSp.get('bad')).toBe('1');

    // R1 P1-3: omitted default btool='ram' -> Bengalis clears hidden bg=4; Saracens archer custom bt=10 -> Franks resets bt
    const omittedRamToEle = patchAntiFiCiv(new URLSearchParams('map=arena&topic=anti-fast-imperial&plan=breach&bg=4'), 'Bengalis', CORE, trees);
    expect(omittedRamToEle.nextSp.get('btool')).toBe('elephant');
    expect(omittedRamToEle.nextSp.has('bg')).toBe(false);
    expect(parseAntiFiQuery(omittedRamToEle.nextSp, '1v1', CORE, trees, 'Bengalis').invalidFields).toEqual([]);

    const sarCustomBtToFranks = patchAntiFiCiv(new URLSearchParams('civ=Saracens&plan=breach&btool=archer&bt=10&bn=6'), 'Franks', CORE, trees);
    expect(sarCustomBtToFranks.nextSp.get('btool')).toBe('ram');
    expect(sarCustomBtToFranks.nextSp.has('bt')).toBe(false);
    expect(parseAntiFiQuery(sarCustomBtToFranks.nextSp, '1v1', CORE, trees, 'Franks').state.bt).toBe(14.5);
    expect(sarCustomBtToFranks.removedLabels.join('')).toContain('已切回城堡时代');

    // R1 P2-1: preset quick-switch preserves invalid or duplicate size without overwriting
    const badSizePreset = patchAntiFiPreset(new URLSearchParams('size=bad&drole=pocket&plan=trush'), 'huns-raid', '1v1');
    expect(badSizePreset.get('size')).toBe('bad');
    expect(badSizePreset.get('drole')).toBe('pocket');
    const dupSizePreset = patchAntiFiPreset(new URLSearchParams('size=1v1&size=2v2&plan=trush'), 'huns-raid', '1v1');
    expect(dupSizePreset.getAll('size')).toEqual(['1v1', '2v2']);
  });
});

describe('arena physical distances, tower coverage & trush eco (issue 2662)', () => {
  it('avoids double-adding wall thickness and separates spatialRoutes across all 4 sizes', () => {
    const covNo = evaluateAntiFiTowerCoverage(CORE, trees, arenaModel('1v1'), 'Koreans', false);
    expect(covNo.shotP10).toBeCloseTo(8.0, 2);
    expect(covNo.shotP50).toBeCloseTo(8.5, 2);
    expect(covNo.shotP90).toBeCloseTo(9.03, 2);
    expect(covNo.marginP50).toBeCloseTo(-0.5, 2);
    expect(covNo.within8Count).toBe(8);
    expect(covNo.within8Total).toBe(16);

    const covFl = evaluateAntiFiTowerCoverage(CORE, trees, arenaModel('1v1'), 'Koreans', true);
    expect(covFl.rangeTiles).toBe(9);
    expect(covFl.marginP50).toBeCloseTo(0.5, 2);

    // Exact walkable spatialRoutes (R1 P2-1 calibrated)
    expect(getAntiFiRouteSnapshot(arenaModel('1v1'), '1v1', 'flank', 'p50').selectedTiles).toBeCloseTo(46.39, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('2v2'), '2v2', 'flank', 'p10').selectedTiles).toBeCloseTo(36.46, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('2v2'), '2v2', 'flank', 'p50').selectedTiles).toBeCloseTo(47.86, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('2v2'), '2v2', 'flank', 'p90').selectedTiles).toBeCloseTo(59.07, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('3v3'), '3v3', 'flank', 'p10').selectedTiles).toBeCloseTo(24.56, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('3v3'), '3v3', 'flank', 'p50').selectedTiles).toBeCloseTo(33.08, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('3v3'), '3v3', 'flank', 'p90').selectedTiles).toBeCloseTo(38.84, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('3v3'), '3v3', 'pocket', 'p10').selectedTiles).toBeCloseTo(84.85, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('3v3'), '3v3', 'pocket', 'p50').selectedTiles).toBeCloseTo(90.49, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('3v3'), '3v3', 'pocket', 'p90').selectedTiles).toBeCloseTo(94.98, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('4v4'), '4v4', 'flank', 'p50').selectedTiles).toBeCloseTo(24.35, 2);
    expect(getAntiFiRouteSnapshot(arenaModel('4v4'), '4v4', 'pocket', 'p50').selectedTiles).toBeCloseTo(77.27, 2);
  });

  it('locks DE 188329 trush stone, build time, gather rate, and PRD civ corrections', () => {
    const startMap = civs.map((c) => [c.en, getCivStartStone(c.en)] as const);
    expect(startMap.filter(([, s]) => s === 300).map(([c]) => c)).toEqual(['Sicilians']);
    expect(startMap.filter(([, s]) => s === 225).map(([c]) => c)).toEqual(['Tupi']);
    expect(startMap.filter(([, s]) => s === 200)).toHaveLength(54);

    const route = getAntiFiRouteSnapshot(arenaModel('1v1'), '1v1', 'flank', 'p50');
    const trushOf = (civ: string, sm: 0 | 1 | 2 = 0) =>
      computeTrushLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, civ), plan: 'trush', sm }, civ, route, arenaModel('1v1'));

    const kor0 = trushOf('Koreans', 0);
    const kor1 = trushOf('Koreans', 1);
    expect(kor0.towerId).toBe(79);
    expect(kor0.build4Sec).toBeCloseTo(40, 2);
    expect(kor0.stoneRatePerMinBack).toBeCloseTo(78.31, 1);
    expect(kor1.stoneRatePerMinBack).toBeCloseTo(86.87, 1);
    expect(kor0.sustainRows[0]!.waitSec).toBeCloseTo(38.3, 1);

    expect(trushOf('Spanish').build4Sec).toBeCloseTo(30.77, 2);
    expect(trushOf('Romans').build4Sec).toBeCloseTo(38.1, 2);
    const sic = trushOf('Sicilians');
    expect(sic.towerId).toBe(1665);
    expect(sic.build4Sec).toBeCloseTo(41.67, 2);
    expect(sic.maxTowers).toBe(11);

    expect(trushOf('Burgundians', 2).stoneRatePerMinBack).toBeCloseTo(84.2, 1);
    expect(trushOf('Bohemians', 0).stoneRatePerMinBack).toBeCloseTo(75.82, 1);
    expect(trushOf('Armenians', 1).stoneRatePerMinBack).toBeCloseTo(78.8, 1);
    expect(trushOf('Aztecs', 0).stoneRatePerMinBack).toBeCloseTo(71.54, 1);
    expect(trushOf('Poles', 0).polishGoldPerMinBack).toBeCloseTo(22.68, 1);
    expect(trushOf('Incas').stoneCost).toBe(106);
    expect(trushOf('Incas').maxTowers).toBe(18);
    expect(trushOf('Mayans').maxTowers).toBe(17);
    expect(trushOf('Malians').woodCost).toBe(30);
    expect(trushOf('Byzantines').hp).toBe(1020);
    expect(kor0.feudalBenchmarks.find((b) => b.label.includes('通用步弓'))?.seconds).toBeCloseTo(358, 1);
    expect(kor0.feudalBenchmarks.find((b) => b.label.includes('萨拉森步弓'))?.seconds).toBeCloseTo(118, 1);

    // Incas villager blacksmith starts in castle age, not feudal
    const incaVilFeu = simulate(simCtx, CORE.unitById[83]!, 'Incas', 2, new Set([67, 74]), new Set());
    expect(incaVilFeu.atk).toBe(3);
    expect(incaVilFeu.ma).toBe(0);
    expect(incaVilFeu.pa).toBe(0);

    // Saxons double arrows start in castle age (1/5 in feudal, 2/6 in castle)
    const gCtx = { core: CORE, trees };
    const saxonFeuBase = explainGeneralGarrison(gCtx, CORE.buildingById[79]!, { civ: 'Saxons', age: 2, techs: [], rows: [] });
    const saxonFeuFull = explainGeneralGarrison(gCtx, CORE.buildingById[79]!, { civ: 'Saxons', age: 2, techs: [], rows: [{ unitId: 83, count: '5', entry: 'enter' }] });
    const saxonCasBase = explainGeneralGarrison(gCtx, CORE.buildingById[79]!, { civ: 'Saxons', age: 3, techs: [], rows: [] });
    const saxonCasFull = explainGeneralGarrison(gCtx, CORE.buildingById[79]!, { civ: 'Saxons', age: 3, techs: [], rows: [{ unitId: 83, count: '5', entry: 'enter' }] });
    expect(saxonFeuBase.totalProjectiles).toBe(1);
    expect(saxonFeuFull.totalProjectiles).toBe(5);
    expect(saxonCasBase.totalProjectiles).toBe(2);
    expect(saxonCasFull.totalProjectiles).toBe(6);

    // Micro-positive delta must never round down to 0
    const micro = computeAntiFiDelta('castle', '抵城', 15.73 * 60 + 46.39 / 1.485, 975);
    expect(micro.status).toBe('late');
    expect(micro.deltaSec).toBeCloseTo(0.039, 3);
    expect(micro.text).toContain('+');
  });
});

describe('raid 56-civ coverage, dual-standard siege, TC 5/6/7 rain & breach (issue 2662)', () => {
  it('covers all 56 civs in 10-tier priority order with zero dead ends', () => {
    const counts = new Map<number, number>(ANTI_FI_RAID_TIER_ORDER.map((id) => [id, 0]));
    for (const c of civs) {
      const uid = defaultRaidUnitForCiv(CORE, trees, c.en);
      counts.set(uid, (counts.get(uid) ?? 0) + 1);
    }
    expect(ANTI_FI_RAID_TIER_ORDER.map((id) => counts.get(id))).toEqual([1, 40, 3, 2, 1, 1, 2, 2, 4, 0]);
  });

  it('locks Huns Tarkan vs Knight, Spanish Conquistador vs TC 141 (5/7), and TC 5/6/7 rain with garrison check', () => {
    const hunsState: AntiFiState = { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'raid', ru: 755, rn: 6, bs: 2, tca: 7 };
    const huns = computeRaidLedger(CORE, trees, hunsState, 'Huns', 46.39);
    const hc = huns.hunsCompare!;
    expect(hc.tarkanWallSec).toBeCloseTo(24.7, 1);
    expect(hc.knightWallSec).toBeCloseTo(133.2, 1);
    expect(hc.wallSpeedup).toBeCloseTo(5.39, 2);
    expect(hc.tarkanGate64Sec).toBeCloseTo(36.1, 1);
    expect(hc.knightGate64Sec).toBeCloseTo(136.8, 1);
    expect(hc.gate64Speedup).toBeCloseTo(3.79, 2);
    expect(hc.tarkanWorkshopSec).toBeCloseTo(26.6, 1);
    expect(hc.knightWorkshopSec).toBeCloseTo(39.6, 1);
    expect(hc.tarkanTc141Sec).toBeCloseTo(57.0, 1);
    expect(hc.knightTc141Sec).toBeCloseTo(102.6, 1);
    expect(hc.tc141Speedup).toBeCloseTo(1.8, 2);
    expect(hc.maraudersSec).toBeCloseTo(21.67, 2);
    expect(hc.eliteMaraudersSec).toBeCloseTo(20.0, 2);
    expect(huns.rows.find((r) => r.targetId === 487)?.catalogSec).toBeCloseTo(28.5, 1);
    expect(huns.rows.find((r) => r.targetId === 109)?.catalogSec).toBeCloseTo(49.4, 1);

    // P1-2 Spanish Conquistador 771 vs catalog TC 109 (104.4s) & variant TC 141 5/7 (127.6s, 9 dmg, 45 volleys)
    const spanState: AntiFiState = { ...createDefaultAntiFiState(CORE, trees, 'Spanish'), plan: 'raid', ru: 771, rn: 6, bs: 2, tca: 7 };
    const span = computeRaidLedger(CORE, trees, spanState, 'Spanish', 46.39);
    const tcRow = span.rows.find((r) => r.targetId === 109)!;
    expect(tcRow.catalogSec).toBeCloseTo(104.4, 1);
    expect(tcRow.variant?.damage).toBe(9);
    expect(tcRow.variant?.volleys).toBe(45);
    expect(tcRow.variant?.gameSeconds).toBeCloseTo(127.6, 1);

    // P1-1 TC 109 3-tier arrow rain: atk 5/6/7, rof 2, Tarkan DPS 5/5/10 survive 24/24/12, Knight DPS 5/10/15 survive 24/12/8
    const tRain = computeTcRainForUnit(simCtx, CORE, 120, 5);
    expect(tRain.map((x) => x.tcAtk)).toEqual([5, 6, 7]);
    expect(tRain.map((x) => x.tcRof)).toEqual([2, 2, 2]);
    expect(tRain.map((x) => x.dps)).toEqual([5, 5, 10]);
    expect(tRain.map((x) => x.surviveSec)).toEqual([24, 24, 12]);
    const kRain = computeTcRainForUnit(simCtx, CORE, 120, 4);
    expect(kRain.map((x) => x.dps)).toEqual([5, 10, 15]);
    expect(kRain.map((x) => x.surviveSec)).toEqual([24, 12, 8]);

    // Cross-check 10-villager garrison arrow count via explainGeneralGarrison
    const gCtx = { core: CORE, trees };
    for (const techs of [[], [199], [199, 200]]) {
      const g = explainGeneralGarrison(gCtx, CORE.buildingById[109]!, { civ: 'Turks', age: 3, techs, rows: [{ unitId: 83, count: '10', entry: 'enter' }] });
      expect(g.totalProjectiles).toBe(10);
    }

    // R1 P1-1: tier-2 infantry Chain Mail Armor (76) on Aztecs Eagle Warrior vs tier-1 & civ without 76
    const aztBs1 = computeRaidLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Aztecs'), plan: 'raid', ru: 753, rn: 6, bs: 1 }, 'Aztecs', 46.39);
    const aztBs2 = computeRaidLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Aztecs'), plan: 'raid', ru: 753, rn: 6, bs: 2 }, 'Aztecs', 46.39);
    expect(aztBs1.appliedTechIds).not.toContain(76);
    expect(aztBs2.appliedTechIds).toContain(76);
    expect(aztBs2.unitMa).toBe(2);
    expect(aztBs2.unitPa).toBe(5);
    expect(aztBs2.tcRain.map((x) => x.dps)).toEqual([5, 5, 10]);
    expect(aztBs2.tcRain.find((x) => x.tier === 6)?.surviveSec).toBeCloseTo(11, 2);
    const ethLs2 = computeRaidLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Ethiopians'), plan: 'raid', ru: 77, rn: 6, bs: 2 }, 'Ethiopians', 46.39);
    expect(ethLs2.appliedTechIds).toContain(76);
    const gothsCheck = computeRaidLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'raid', ru: 755, rn: 6, bs: 2 }, 'Huns', 46.39);
    expect(gothsCheck.appliedTechIds).not.toContain(76);
  });

  it('locks breach 52/4 partition, petard instant blast, Jurchens SE, Cumans ram, and Saracens construction (P1-3)', () => {
    const ramCivs = civs.filter((c) => availableBreachToolsForCiv(CORE, trees, c.en).includes('ram'));
    const eleCivs = civs.filter((c) => availableBreachToolsForCiv(CORE, trees, c.en).includes('elephant'));
    const petCivs = civs.filter((c) => availableBreachToolsForCiv(CORE, trees, c.en).includes('petard'));
    expect(ramCivs).toHaveLength(52);
    expect(eleCivs.map((c) => c.en).sort()).toEqual([...SOUTH_ASIAN_ELEPHANT_CIVS].sort());
    expect(petCivs).toHaveLength(56);

    // Petard blast & Jurchen early SE
    expect(computePetardDamage({ 4: 8, 11: 16, 22: 0 }, false)).toBe(1401);
    expect(computePetardDamage({ 4: 8, 11: 16, 22: 0 }, true)).toBe(1961);
    expect(computePetardDamage(GATE_64_ARMS, false)).toBe(1399);
    const jurPet = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Jurchens'), plan: 'breach', btool: 'petard', bn: 1 }, 'Jurchens', 46.39);
    expect(jurPet.petardRows.find((r) => r.key === 'castleWall')?.needed).toBe(1);
    expect(buildAntiFiSiegeConfig({ ...createDefaultAntiFiState(CORE, trees, 'Spanish'), plan: 'breach', btool: 'petard' }, 'Spanish', CORE, trees).config).toBeNull();

    // Cumans feudal ram & Gurjaras elephant
    const cum0 = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Cumans'), plan: 'breach', btool: 'ram', bage: 2, bn: 1, bg: 0 }, 'Cumans', 46.39);
    const cum4 = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Cumans'), plan: 'breach', btool: 'ram', bage: 2, bn: 1, bg: 4 }, 'Cumans', 46.39);
    expect(cum0.rows[0]?.catalogSec).toBeCloseTo(40, 1);
    expect(cum4.rows[0]?.catalogSec).toBeCloseTo(30, 1);
    expect(cum4.unitSpeed).toBeCloseTo(0.8, 2);
    // R1 P1-2: ram garrison attack must NOT be overwritten by stats.bonus (closed gate 64 & castle TC 141)
    expect(cum4.rows.find((r) => r.targetId === 487)?.variant?.gameSeconds).toBeCloseTo(45, 1);
    const hunsRam0 = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'breach', btool: 'ram', bage: 3, bn: 1, bg: 0 }, 'Huns', 46.39);
    const hunsRam4 = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'breach', btool: 'ram', bage: 3, bn: 1, bg: 4 }, 'Huns', 46.39);
    const hunsRam6 = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'breach', btool: 'ram', bage: 3, bn: 1, bg: 6 }, 'Huns', 46.39);
    expect(hunsRam0.rows.find((r) => r.targetId === 487)?.variant?.gameSeconds).toBeCloseTo(105, 1);
    expect(hunsRam0.rows.find((r) => r.targetId === 109)?.variant?.gameSeconds).toBeCloseTo(75, 1);
    expect(hunsRam4.rows.find((r) => r.targetId === 487)?.variant?.damage).toBe(170);
    expect(hunsRam4.rows.find((r) => r.targetId === 487)?.variant?.gameSeconds).toBeCloseTo(80, 1);
    expect(hunsRam4.rows.find((r) => r.targetId === 109)?.variant?.damage).toBe(190);
    expect(hunsRam4.rows.find((r) => r.targetId === 109)?.variant?.gameSeconds).toBeCloseTo(60, 1);
    expect(hunsRam6.rows.find((r) => r.targetId === 487)?.variant?.damage).toBe(190);
    expect(hunsRam6.rows.find((r) => r.targetId === 109)?.variant?.damage).toBe(210);
    const jurRam4 = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Jurchens'), plan: 'breach', btool: 'ram', bage: 3, bn: 1, bg: 4 }, 'Jurchens', 46.39);
    expect(jurRam4.rows.find((r) => r.targetId === 487)?.variant?.damage).toBe(200);
    expect(jurRam4.rows.find((r) => r.targetId === 109)?.variant?.damage).toBe(220);

    const gur = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Gurjaras'), plan: 'breach', btool: 'elephant', bn: 3 }, 'Gurjaras', 46.39);
    expect(gur.rows[0]?.catalogSec).toBeCloseTo(15, 1);

    // P1-3 construction deep links: all 56 civs x 3 plans + Saracens feudal archer + Cumans feudal ram
    for (const c of civs) {
      for (const plan of ['trush', 'raid', 'breach'] as const) {
        const st = { ...createDefaultAntiFiState(CORE, trees, c.en), plan };
        const built = buildAntiFiConstructionConfig(st, c.en);
        const dec = decodeConstruction(encodeConstruction(built.config), { core: CORE, trees });
        expect(dec.errors, `${c.en}/${plan}`).toEqual([]);
        const calc = calculateConstruction({ core: CORE, trees }, dec.config);
        expect(calc.errors, `${c.en}/${plan}`).toEqual([]);
      }
    }
    const sarArch = buildAntiFiConstructionConfig({ ...createDefaultAntiFiState(CORE, trees, 'Saracens'), plan: 'breach', btool: 'archer', bt: 9.5, bn: 6 }, 'Saracens');
    expect(sarArch.config.buildingId).toBe(49);
    expect(sarArch.config.age).toBe(3);
    expect(calculateConstruction({ core: CORE, trees }, sarArch.config).target?.seconds).toBeCloseTo(20, 2);

    const cumFeu = buildAntiFiConstructionConfig({ ...createDefaultAntiFiState(CORE, trees, 'Cumans'), plan: 'breach', btool: 'ram', bage: 2, bt: 9.5, bn: 1 }, 'Cumans');
    expect(cumFeu.config.buildingId).toBe(49);
    expect(cumFeu.config.age).toBe(2);
    expect(calculateConstruction({ core: CORE, trees }, cumFeu.config).target?.seconds).toBeCloseTo(20, 2);
  });

  it('provides 56/56 real-data matrix evidence and verifies 5 valid 2D replay links + rejected tech 47 counterexample', () => {
    const matrix = buildAntiFiMatrix56(CORE, trees);
    expect(matrix).toHaveLength(56);
    const topic = rawStrategies.maps[0]!.topics[3]!;
    const hlCivs = new Set(topic.highlights.map((h) => h.civ));
    for (const row of matrix) {
      if (!hlCivs.has(row.civEn)) {
        const ev = buildAntiFiRowEvidence(row);
        expect(ev.dataBasis.length).toBeGreaterThan(20);
        expect(ev.version).toBe('DE Update 188329');
      }
    }
    // R1 P2-3: lock Danes 25% (res:291=250) original-cost resource bounty (not pure gold) and Khitans missing 75/435/38
    const danesRow = (ECO.civEco.Danes ?? []).find((r) => r.tech === 1485);
    expect(danesRow?.name).toContain('Razing Bounty');
    expect(danesRow?.effects.some((e) => e.kind === 'res' && e.res === 291 && e.v === 250)).toBe(true);
    expect(JSON.stringify(rawEffects)).toContain('Razing Bounty');
    const danesHl = topic.highlights.find((h) => h.civ === 'Danes')!;
    expect(danesHl.summary).toContain('四分之一');
    expect(danesHl.summary).toContain('木石金');
    expect(danesHl.summary).toContain('非纯黄金');
    expect(techUsableInAge(CORE, trees, 'Khitans', 75, 4)).toBe(false);
    expect(techUsableInAge(CORE, trees, 'Khitans', 435, 4)).toBe(false);
    expect(unitUsableInAge(CORE, trees, 'Khitans', 38, 4)).toBe(false);
    expect(hasLitTreeNode(trees, 'Khitans', 't', 75)).toBe(false);
    expect(hasLitTreeNode(trees, 'Khitans', 't', 435)).toBe(false);
    expect(hasLitTreeNode(trees, 'Khitans', 'u', 38)).toBe(false);
    const khiAtk = simulate(simCtx, CORE.unitById[1370]!, 'Khitans', 3, new Set([67, 68]), new Set()).atk;
    expect(khiAtk).toBe(13);

    // 5 valid 2D replay links
    expect(ANTI_FI_DUEL_CASES).toHaveLength(5);
    for (const c of ANTI_FI_DUEL_CASES) {
      const href = c.href();
      expect(href, c.key).not.toBeNull();
      const sp = new URLSearchParams(href!.split('?')[1]);
      const dec = decodeMixedDuel(sp);
      expect(dec.errors, c.key).toEqual([]);
      expect(resolveMixedSide(simCtx, CORE, dec.input!.a, 'a').errors, `${c.key} A`).toEqual([]);
      expect(resolveMixedSide(simCtx, CORE, dec.input!.b, 'b').errors, `${c.key} B`).toEqual([]);
      expect(sp.has('opp')).toBe(false);
    }

    // Legacy case 3 with invalid chemistry tech 47 must be rejected
    const badB = resolveMixedSide(simCtx, CORE, { civ: 'Turks', age: '4', techs: ['47'], rows: [{ uid: '5', qty: '8' }, { uid: '36', qty: '1' }] }, 'b');
    expect(JSON.stringify(badB.errors)).toContain('47');
  });

  it('projects breach targets symmetrically across ram and elephant preserving valid explicit bn 1..20 (issue 2681)', () => {
    // Explicit legal bn=1/10/11/20 Spanish -> Gurjaras preserves bn and clears bg=0
    for (const [bn, expW, expG] of [[1, 51, 81], [10, 3, 6], [11, 3, 6], [20, 0, 3]] as const) {
      const p = projectAntiFiBreachTarget(CORE, trees, 'Spanish', 'Gurjaras', 'ram', bn, 4, 3, true);
      expect(p.btool).toBe('elephant');
      expect(p.bn).toBe(bn);
      expect(p.bg).toBe(0);
      expect(p.switched).toBe(true);
      const led = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Gurjaras'), plan: 'breach', btool: 'elephant', bn: p.bn, bg: 0 }, 'Gurjaras', 46.39);
      expect(led.rows[0]?.catalogSec).toBeCloseTo(expW, 1);
      expect(led.rows.find((r) => r.targetId === 487)?.variant?.gameSeconds).toBeCloseTo(expG, 1);
    }
    // Reverse elephant bn=11 Gurjaras -> Spanish preserves bn=11
    const rev = projectAntiFiBreachTarget(CORE, trees, 'Gurjaras', 'Spanish', 'elephant', 11, 0, 3, true);
    expect(rev.btool).toBe('ram');
    expect(rev.bn).toBe(11);
    expect(rev.bg).toBe(0);
    // Omitted bn defaults to 3 elephants (15s / 27s)
    const omit = projectAntiFiBreachTarget(CORE, trees, 'Spanish', 'Gurjaras', 'ram', 1, 2, 3, false);
    expect(omit.btool).toBe('elephant');
    expect(omit.bn).toBe(3);
    expect(omit.bg).toBe(0);
    const omitLed = computeBreachLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, 'Gurjaras'), plan: 'breach', btool: 'elephant', bn: 3 }, 'Gurjaras', 46.39);
    expect(omitLed.rows[0]?.catalogSec).toBeCloseTo(15, 1);
    expect(omitLed.rows.find((r) => r.targetId === 487)?.variant?.gameSeconds).toBeCloseTo(27, 1);
    // Cross-class switch resets to target default
    const cross = projectAntiFiBreachTarget(CORE, trees, 'Saracens', 'Gurjaras', 'archer', 6, 0, 2, true);
    expect(cross.btool).toBe('elephant');
    expect(cross.bn).toBe(3);
    // patchAntiFiCiv preserves explicit valid bn=11 while clearing bg=0 and keeps invalid bn=99 fail-closed
    const patchOk = patchAntiFiCiv(new URLSearchParams('civ=Spanish&plan=breach&btool=ram&bn=11&bg=4'), 'Gurjaras', CORE, trees);
    expect(patchOk.nextSp.get('btool')).toBe('elephant');
    expect(patchOk.nextSp.get('bn')).toBe('11');
    expect(patchOk.nextSp.has('bg')).toBe(false);
    const patchBad = patchAntiFiCiv(new URLSearchParams('civ=Spanish&plan=breach&btool=ram&bn=99'), 'Gurjaras', CORE, trees);
    expect(patchBad.nextSp.get('bn')).toBe('99');
  });

  it('uses feudal villager speed so only Berbers and Vikings diverge from 57.9875s marchSec across 56 civs (issue 2787)', () => {
    const model = arenaModel('1v1');
    const route = getAntiFiRouteSnapshot(model, '1v1', 'flank', 'p50');
    const run = (civ: string) => computeTrushLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, civ), plan: 'trush' }, civ, route, model);
    const berbers = run('Berbers');
    const britons = run('Britons');
    expect(berbers.marchSec).toBeCloseTo(52.7159, 4);
    expect(britons.marchSec).toBeCloseTo(57.9875, 4);
    expect(britons.marchSec! - berbers.marchSec!).toBeCloseTo(5.2716, 4);
    expect(britons.arrivalSec).toBeCloseTo(637.9875, 4);
    expect(berbers.arrivalSec).toBeCloseTo(632.7159, 4);
    const diverged = civs.map((c) => c.en).filter((civ) => Math.abs(run(civ).marchSec! - 57.9875) > 1e-6);
    expect(diverged).toEqual(['Berbers', 'Vikings']);
  });
});
