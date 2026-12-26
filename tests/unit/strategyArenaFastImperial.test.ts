/**
 * 竞技场专题三「直帝火药推进与时间窗博弈」纯领域全量单测（issue 2659）。
 * 覆盖：56 国枚举、三时代、前置木税、高棉 375W、日本 1175W、土耳其 1075W/1250W、
 * 化学与显式 techIds 采金农分、5 节点与双窗、连续生产浮点边界、波希米亚预攒、
 * 孟加拉 2/3/4 TC 跨抵帝、攻城/安全射程、3 项 .dat 纠偏、4 档空间路线与 6 组 2D PK 无损校验。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { civs } from '../../src/data';
import rawMapModels from '../../data/game/mapModels.json';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import { gatherModel } from '../../src/domain/realCost';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { fmtSide, parseSide, type SideSpec } from '../../src/domain/duelState';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { calculateSiege } from '../../src/domain/siege';
import { resolveHighlightEvidence } from '../../src/domain/strategyEvidence';
import rawStrategies from '../../data/content/map-strategies.json';
import { STRATEGY_COMMON_QUERY_KEYS } from '../../src/domain/strategyRoute';
import { patchFastImperialCiv, patchFastImperialQuery, patchFastImperialSize } from '../../src/domain/strategyArenaFastImperialCodec';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import {
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computeFastImperialSiege,
  computePrereqWoodLedger,
  computeSafeRangeDiff,
  computeTimelineAndProduction,
  createDefaultFastImperialState,
  encodeFastImperialQuery,
  FAST_IMPERIAL_OWN_QUERY_KEYS,
  formatMmSs,
  getArenaGoldExposureSnapshot,
  getArenaRouteSnapshot,
  getFastImperialAccess,
  parseFastImperialQuery,
  sanitizeFastImperialForCiv,
} from '../../src/domain/strategyArenaFastImperial';
import {
  buildFastImperialMatrix56,
  computeVillagerDeficitLedger,
  FAST_IMPERIAL_DUEL_SCENARIOS,
  resolveDefenderMatchedScenarioIds,
} from '../../src/domain/strategyArenaFastImperialEco';
import { trees } from './helpers';

const arenaModels = rawMapModels.maps.filter((m) => m.mapId === 'arena') as unknown as MapPhysicalModel[];
const modelOf = (size: '1v1' | '2v2' | '3v3' | '4v4') => arenaModels.find((m) => m.matchSize === size)!;

describe('arena fast-imperial domain engine (issue 2659)', () => {
  it('verifies 56-civ enumeration counts and 15 collision-free query keys', () => {
    const matrix = buildFastImperialMatrix56(CORE, trees);
    expect(matrix).toHaveLength(56);
    expect(civs).toHaveLength(56);
    const both = matrix.filter((r) => r.hasHc && r.hasBbc);
    const hcOnly = matrix.filter((r) => r.hasHc && !r.hasBbc);
    const bbcOnly = matrix.filter((r) => !r.hasHc && r.hasBbc);
    const none = matrix.filter((r) => !r.hasHc && !r.hasBbc);
    expect(both).toHaveLength(19);
    expect(hcOnly).toHaveLength(4);
    expect(bbcOnly).toHaveLength(6);
    expect(none).toHaveLength(27);
    expect(matrix.filter((r) => r.hasBbc && r.hasSe)).toHaveLength(14);
    expect(matrix.filter((r) => r.hasRedemption && r.hasBlockPrinting)).toHaveLength(24);
    expect(matrix.filter((r) => r.hasRedemption && !r.hasBlockPrinting)).toHaveLength(7);
    expect(matrix.filter((r) => !r.hasRedemption)).toHaveLength(25);

    const commonSet = new Set<string>(STRATEGY_COMMON_QUERY_KEYS);
    expect(FAST_IMPERIAL_OWN_QUERY_KEYS).toHaveLength(15);
    expect(new Set(FAST_IMPERIAL_OWN_QUERY_KEYS).size).toBe(15);
    for (const k of FAST_IMPERIAL_OWN_QUERY_KEYS) expect(commonSet.has(k)).toBe(false);
  });

  it('calculates age-up costs/times accurately and excludes China res:85 & Portugal res:86', () => {
    const std = computeAgeUpLedger('Franks');
    expect([std.totalFood, std.totalGold, std.totalResearchSec]).toEqual([2300, 1000, 480]);

    const it = computeAgeUpLedger('Italians');
    expect([it.totalFood, it.totalGold, it.savedFood, it.savedGold]).toEqual([1955, 850, 345, 150]);

    const byz = computeAgeUpLedger('Byzantines');
    expect([byz.totalFood, byz.totalGold, byz.savedFood, byz.savedGold]).toEqual([1970, 736, 330, 264]);

    const mui = computeAgeUpLedger('Muisca');
    expect([mui.totalFood, mui.totalGold, mui.savedGold]).toEqual([2300, 500, 500]);

    const mal = computeAgeUpLedger('Malay');
    expect(mal.totalResearchSec).toBeCloseTo(289.16, 1);
    expect(mal.savedResearchSec).toBeCloseTo(190.84, 1);

    const per = computeAgeUpLedger('Persians');
    expect(per.totalResearchSec).toBeCloseTo(434.48, 1);
    expect(per.savedResearchSec).toBeCloseTo(45.52, 1);

    const chi = computeAgeUpLedger('Chinese');
    expect([chi.totalFood, chi.totalGold, chi.totalResearchSec]).toEqual([2300, 1000, 480]);

    const por = computeAgeUpLedger('Portuguese');
    expect([por.totalFood, por.totalGold, por.totalResearchSec]).toEqual([2300, 1000, 480]);

    const tur = computeAgeUpLedger('Turks');
    expect([tur.totalFood, tur.totalGold, tur.totalResearchSec]).toEqual([2300, 1000, 480]);
  });

  it('solves prereq wood tax including Khmer 375W minimal chain, Japanese 1175W, and Turks 1075W/1250W disclosure', () => {
    expect(computePrereqWoodLedger('Franks', CORE, trees).effectiveWood).toBe(1275);

    const tur = computePrereqWoodLedger('Turks', CORE, trees);
    expect(tur.effectiveWood).toBe(1075);
    expect(tur.isTurksNoUniversity).toBe(true);
    expect(tur.altWithMonasteryWood).toBe(1250);
    expect(tur.disclosure).toContain('1250');

    expect(computePrereqWoodLedger('Bohemians', CORE, trees).effectiveWood).toBe(1075);
    expect(computePrereqWoodLedger('Malians', CORE, trees).effectiveWood).toBe(1084);
    expect(computePrereqWoodLedger('Japanese', CORE, trees).effectiveWood).toBe(1175);
    expect(computePrereqWoodLedger('Saracens', CORE, trees).effectiveWood).toBe(1175);
    expect(computePrereqWoodLedger('Cumans', CORE, trees).effectiveWood).toBe(1200);

    // P1-2: Khmer has 0W age-up prereqs AND range 87 skips barracks 12 -> 175 + 200 = 375W
    const khm = computePrereqWoodLedger('Khmer', CORE, trees);
    expect(khm.isKhmerMinimalChain).toBe(true);
    expect(khm.buildingIds).toEqual([87, 209]);
    expect(khm.effectiveWood).toBe(375);
    expect(khm.savedWood).toBe(900);
  });

  it('computes chemistry wait and explicit techIds gatherModel villager-minutes', () => {
    const check = (civ: string) => computeChemAndGoldLedger(civ, CORE, trees, computeAgeUpLedger(civ));
    const fra = check('Franks');
    expect(fra.requiredGold).toBe(1225);
    expect(fra.goldVillagerMinutes!).toBeCloseTo(62.03, 1);
    expect(fra.waitAfterImpSec).toBe(100);

    const tur = check('Turks');
    expect(tur.isFree).toBe(true);
    expect(tur.waitAfterImpSec).toBe(0);
    expect(tur.requiredGold).toBe(1025);
    expect(tur.goldVillagerMinutes!).toBeCloseTo(44.09, 1);

    const it = check('Italians');
    expect(it.cost).toEqual({ Food: 225, Gold: 150 });
    expect(it.waitAfterImpSec).toBe(100);
    expect(it.requiredGold).toBe(1010);
    expect(it.goldVillagerMinutes!).toBeCloseTo(51.15, 1);

    const boh = check('Bohemians');
    expect(boh.unlockAge).toBe(3);
    expect(boh.waitAfterImpSec).toBe(0);
    expect(boh.goldTechIds).toEqual([55, 182]);
    expect(boh.goldVillagerMinutes!).toBeCloseTo(55.94, 1);

    const mal = check('Malians');
    expect(mal.waitAfterImpSec).toBeCloseTo(55.56, 1);
    expect(mal.goldVillagerMinutes!).toBeCloseTo(56.39, 1);

    const por = check('Portuguese');
    expect(por.waitAfterImpSec).toBeCloseTo(80, 1);
    expect(por.goldVillagerMinutes!).toBeCloseTo(59.75, 1);

    const byz = check('Byzantines');
    expect(byz.requiredGold).toBe(961);
    expect(byz.goldVillagerMinutes!).toBeCloseTo(48.66, 1);

    // Britons (no HC/BBC)
    const bri = check('Britons');
    expect(bri.requiredGold).toBe(1000);
    expect(bri.goldVillagerMinutes!).toBeCloseTo(50.64, 1);

    // Sanity check: omitting techIds flattens Bohemians advantage
    const omitFra = gatherModel(3, 'Franks', { walkTiles: 3, farmTiles: 1 }).rate.gold * 60;
    const omitBoh = gatherModel(3, 'Bohemians', { walkTiles: 3, farmTiles: 1 }).rate.gold * 60;
    expect(omitFra).toBeCloseTo(omitBoh, 2);
  });

  it('locks 5-node timeline, dual windows, Bohemians pre-build continuity, and +1e-9 float boundary', () => {
    const def = createDefaultFastImperialState();
    const run = (civ: string, overrides: Partial<typeof def> = {}) => {
      const st = { ...def, ...overrides };
      const access = getFastImperialAccess(CORE, trees, civ);
      const ageUp = computeAgeUpLedger(civ);
      const chem = computeChemAndGoldLedger(civ, CORE, trees, ageUp);
      const route = getArenaRouteSnapshot(modelOf('1v1'), '1v1', st.drole, st.dtier, CORE.unitById[36]?.spd ?? 0.7);
      return computeTimelineAndProduction(st, civ, CORE, trees, ageUp, chem, route, access, {
        timeValid: true, arValid: true, swValid: true, postValid: true,
      });
    };

    const tur = run('Turks');
    expect(tur.ageLeadMin).toBeCloseTo(8.5, 2);
    expect(tur.arriveWallSec!).toBeCloseTo(1341.07, 1);
    expect(tur.effectivePushMin!).toBeCloseTo(6.65, 2);
    expect([tur.hcTotalCount, tur.bbcTotalCount]).toEqual([22, 6]);

    // Float boundary regression: Turks exact integer cycles post=6.8 (hc=30) & post=6.72 (bbc=9)
    expect(run('Turks', { post: 6.79 }).hcTotalCount).toBe(28);
    expect(run('Turks', { post: 6.8 }).hcTotalCount).toBe(30);
    expect(run('Turks', { post: 6.71 }).bbcTotalCount).toBe(8);
    expect(run('Turks', { post: 6.72 }).bbcTotalCount).toBe(9);

    const it = run('Italians');
    expect(it.arriveWallSec!).toBeCloseTo(1452.27, 1);
    expect(it.effectivePushMin!).toBeCloseTo(4.8, 2);
    expect([it.hcTotalCount, it.bbcTotalCount]).toEqual([10, 3]);

    // Bohemians pre-build continuous timeline: 10 + 18 = 28 vs disabled 16
    const bohOn = run('Bohemians', { pre: true });
    expect(bohOn.effectivePushMin!).toBeCloseTo(6.46, 2);
    expect([bohOn.hcPreBuiltCount, bohOn.hcAfterImpAddedCount, bohOn.hcTotalCount, bohOn.hcNoPreCompareCount]).toEqual([10, 18, 28, 16]);
    expect(bohOn.firstHcReadyAtImp).toBe(true);
    expect(bohOn.firstHcPreBuiltSec).toBeCloseTo(1230 - 190 + 34, 1);

    const bohOff = run('Bohemians', { pre: false });
    expect([bohOff.hcPreBuiltCount, bohOff.hcTotalCount]).toEqual([0, 16]);
    expect(run('Bohemians', { pre: true, post: 0 }).hcTotalCount).toBe(10);

    // Expired window
    const late = run('Turks', { dimp: 22 });
    expect(late.windowExpired).toBe(true);
    expect(late.effectivePushMin).toBe(0);
  });

  it('matches P1-1 Bengalis 2/3/4-TC age-up spawn matrix and standard villager deficits', () => {
    const def = computeVillagerDeficitLedger('Turks', 'Italians', 20.5, 29, 3, 5, CORE);
    expect([def.atkAtImp, def.defAtImp, def.diffAtImp]).toEqual([33, 57, -24]);
    expect([def.atkAtEval, def.defAtEval, def.diffAtEval]).toEqual([45, 93, -48]);
    expect(Math.round(def.woodPerMinAtEval)).toBe(-1077);

    // Standard defender dimp=22 (only primary TC deducts research window)
    const std22 = computeVillagerDeficitLedger('Turks', 'Italians', 20.5, 22, 3, 5, CORE);
    expect([std22.defAtImp, std22.defAtEval]).toEqual([53, 86]);

    // Bengalis default dimp=29 (no imp crossing): 61 -> 97
    const ben29 = computeVillagerDeficitLedger('Turks', 'Bengalis', 20.5, 29, 3, 5, CORE);
    expect([ben29.defAtImp, ben29.defAtEval]).toEqual([61, 97]);

    // P1-1: Bengalis crossing dimp=22 with 2 / 3 / 4 TCs
    const ben2 = computeVillagerDeficitLedger('Turks', 'Bengalis', 20.5, 22, 2, 5, CORE);
    expect([ben2.def.bengaliBonusAtEval, ben2.defAtEval, ben2.diffAtEval]).toEqual([8, 74, -29]);
    expect(Math.round(ben2.woodPerMinAtEval)).toBe(-651);

    const ben3 = computeVillagerDeficitLedger('Turks', 'Bengalis', 20.5, 22, 3, 5, CORE);
    expect([ben3.def.bengaliBonusAtEval, ben3.defAtEval, ben3.diffAtEval]).toEqual([10, 96, -51]);
    expect(Math.round(ben3.woodPerMinAtEval)).toBe(-1144);

    const ben4 = computeVillagerDeficitLedger('Turks', 'Bengalis', 20.5, 22, 4, 5, CORE);
    expect([ben4.def.bengaliBonusAtEval, ben4.defAtEval, ben4.diffAtEval]).toEqual([12, 115, -70]);
    expect(Math.round(ben4.woodPerMinAtEval)).toBe(-1571);

    // Other deterministic eco civs
    expect(computeVillagerDeficitLedger('Malay', 'Italians', 20.5, 29, 3, 5, CORE).atkAtImp).toBe(40);
    expect(computeVillagerDeficitLedger('Turks', 'Chinese', 20.5, 29, 3, 5, CORE).defAtEval).toBe(102);
    expect(computeVillagerDeficitLedger('Turks', 'Mayans', 20.5, 29, 3, 5, CORE).defAtEval).toBe(96);
    const per = computeVillagerDeficitLedger('Persians', 'Persians', 20.5, 29, 3, 5, CORE);
    expect([per.atkAtEval, per.defAtEval]).toEqual([51, 111]);
    expect(computeVillagerDeficitLedger('Turks', 'Wei', 20.5, 29, 3, 5, CORE).hasWeiNote).toBe(true);
  });

  it('reads role-specific spatialRoutes (never pooled gate distance) and sectorCounts.forward', () => {
    const r1 = getArenaRouteSnapshot(modelOf('1v1'), '1v1', 'flank', 'p50', 0.7);
    expect([r1.routeId, r1.selectedTiles]).toEqual(['solo_to_enemy_wall', 46.39]);

    const r3f = getArenaRouteSnapshot(modelOf('3v3'), '3v3', 'flank', 'p50', 0.7);
    expect([r3f.routeId, r3f.selectedTiles, r3f.forwardWorkshopStatus]).toEqual(['flank_to_direct_enemy_wall', 33.08, 'unknown']);

    const r3p = getArenaRouteSnapshot(modelOf('3v3'), '3v3', 'pocket', 'p50', 0.7);
    expect([r3p.routeId, r3p.selectedTiles]).toEqual(['pocket_to_same_enemy_flank_wall', 90.49]);

    const r4p10 = getArenaRouteSnapshot(modelOf('4v4'), '4v4', 'pocket', 'p10', 0.7);
    expect([r4p10.routeId, r4p10.selectedTiles]).toEqual(['pocket_to_same_enemy_flank_wall', 70.23]);

    const ge3f = getArenaGoldExposureSnapshot(modelOf('3v3'), '3v3', 'flank')!;
    expect(ge3f.forwardCount).toBe(66);
    expect(ge3f.roleForwardCount).toBe(40);
    expect(ge3f.roleTotalSpawns).toBe(128);
    expect(ge3f.roleForwardPct!).toBeCloseTo(31.25, 2);
  });

  it('verifies siege volleys, safe range diffs, and the 3 .dat fact locks', () => {
    const def = createDefaultFastImperialState();
    const turAcc = getFastImperialAccess(CORE, trees, 'Turks');
    const siegeTur = computeFastImperialSiege(def, 'Turks', 'Italians', CORE, trees, turAcc);
    expect(siegeTur.result.verified).toBe(true);
    if (siegeTur.result.verified) expect([siegeTur.result.hits, siegeTur.result.gameSeconds]).toEqual([11, 65]);
    expect(siegeTur.siegeConfig?.techs).not.toContain(10);

    // Reject tech 10 in calculateSiege directly
    expect(calculateSiege(CORE.unitById[36]!, CORE.buildingById[82]!, 2, 'Turks', [], [10], { techs: CORE.techs, trees }, 3, 4, 'Italians').verified).toBe(false);

    // Safe range vs Saxons (13 tiles)
    const vsSax = computeSafeRangeDiff(CORE, trees, 'Saxons', false, false, 36, turAcc);
    expect([vsSax.monkCastleRange, vsSax.monkImpRange, vsSax.diffVsMonkImp]).toEqual([10, 13, -1]);

    // Safe range vs Britons (no redemption)
    const vsBri = computeSafeRangeDiff(CORE, trees, 'Britons', false, false, 36, turAcc);
    expect(vsBri.oppHasRedemption).toBe(false);
    expect(vsBri.monkImpRange).toBeNull();

    // .dat fact lock 1: Spanish BBC only has +18% fire rate (rof 6.5 -> 5.525), no ballistics
    const simCtx = makeSimContext(CORE.techs, trees);
    const spBbc = simulate(simCtx, CORE.unitById[36]!, 'Spanish', 4, new Set([47]), new Set());
    expect(spBbc.rof).toBeCloseTo(5.525, 3);

    // .dat fact lock 2: Hindustanis Shatagni (507) gives HC +2 range (7 -> 9)
    const hinHc = simulate(simCtx, CORE.unitById[5]!, 'Hindustanis', 4, new Set([47, 507]), new Set());
    expect(hinHc.rng).toBe(9);

    // .dat fact lock 3: Turks has NO age-up discount
    expect(ECO.civEco.Turks?.some((r) => r.effects.some((e) => e.kind === 'techCost' && [101, 102, 103].includes(e.tech ?? -1)))).toBe(false);
  });

  it('round-trips all 6 purified 2D PK scenarios and locks 6a techs=[211,212]', () => {
    expect(FAST_IMPERIAL_DUEL_SCENARIOS).toHaveLength(6);
    const simCtx = makeSimContext(CORE.techs, trees);
    for (const sc of FAST_IMPERIAL_DUEL_SCENARIOS) {
      const hrefs = [sc.buildHrefA(CORE, trees), sc.altBuildHref ? sc.altBuildHref() : null].filter((x): x is string => x !== null);
      expect(hrefs.length, `scenario ${sc.id}`).toBeGreaterThanOrEqual(sc.id === 6 ? 2 : 1);
      for (const href of hrefs) {
        expect(href).toContain('/duel?');
        const sp = new URLSearchParams(href.slice(href.indexOf('?') + 1));
        if (href.includes('m=mix')) {
          const dec = decodeMixedDuel(sp);
          expect(dec.errors, `scenario ${sc.id} decode`).toEqual([]);
          const resA = resolveMixedSide(simCtx, CORE, dec.input.a, 'a');
          const resB = resolveMixedSide(simCtx, CORE, dec.input.b, 'b');
          expect(resA.errors, `scenario ${sc.id} side A`).toEqual([]);
          expect(resB.errors, `scenario ${sc.id} side B`).toEqual([]);
          if (href.includes('%2217%22')) {
            // 6a must ONLY carry [211, 212]
            expect(dec.input.a.techs).toEqual(['211', '212']);
          }
        } else {
          const fallback: SideSpec = { uid: 38, civ: 'Franks', age: 3, techs: [] };
          const rawA = sp.get('a');
          const rawB = sp.get('b');
          expect(rawA, `scenario ${sc.id} a param`).toBeTruthy();
          expect(rawB, `scenario ${sc.id} b param`).toBeTruthy();
          expect(fmtSide(parseSide(rawA, fallback)), `scenario ${sc.id} roundtrip a`).toBe(rawA);
          expect(fmtSide(parseSide(rawB, fallback)), `scenario ${sc.id} roundtrip b`).toBe(rawB);
        }
      }
    }
    expect(resolveDefenderMatchedScenarioIds('Italians', CORE, trees)).toContain(3);
    expect(resolveDefenderMatchedScenarioIds('Byzantines', CORE, trees)).toContain(4);
    expect(resolveDefenderMatchedScenarioIds('Burgundians', CORE, trees)).toContain(5);
  });

  it('closes R1 review regressions: formatMmSs rollover, Turks simulated evidence HP, invalid route/pre fail-closed', () => {
    // P2-1: 20.33 * 60 + 100 = 1319.8s rounded to 0 decimals -> 22:00 (not 21:60)
    expect(formatMmSs(20.33 * 60 + 100, 0)).toBe('22:00');
    expect(formatMmSs(59.96, 1)).toBe('1:00.0');

    // P1-3: Turks fast-imperial evidence reflects simulated 50/100 HP & copy distinguishes 0s wait vs train time
    const fiTopic = rawStrategies.maps.find((m) => m.mapId === 'arena')!.topics.find((t) => t.slug === 'fast-imperial')!;
    const turHl = fiTopic.highlights.find((h) => h.civ === 'Turks' && h.column === 'A')!;
    expect(turHl.summary).not.toContain('抵帝零秒出火枪与手推炮');
    expect(turHl.summary).toContain('0 秒等待');
    expect(turHl.summary).toContain('27.2 秒');
    expect(turHl.summary).toContain('44.8 秒');
    const ev = resolveHighlightEvidence(turHl as Parameters<typeof resolveHighlightEvidence>[0], CORE, trees, 4, null);
    expect(ev.dataBasis).toContain('50 HP');
    expect(ev.dataBasis).toContain('100 HP');
    expect(ev.dataBasis).toContain('基础 40');
    expect(ev.dataBasis).toContain('基础 80');

    // P1-2: invalid route & pre fail-closed
    const badRoute = getArenaRouteSnapshot(modelOf('1v1'), '1v1', 'flank', 'p50', 0.7, true);
    expect(badRoute.status).toBe('unknown');
    expect(badRoute.range).toBeNull();
    expect(badRoute.marchSec).toBeNull();

    const bohAcc = getFastImperialAccess(CORE, trees, 'Bohemians');
    const bohAge = computeAgeUpLedger('Bohemians');
    const bohChem = computeChemAndGoldLedger('Bohemians', CORE, trees, bohAge);
    const bohTl = computeTimelineAndProduction(
      createDefaultFastImperialState(), 'Bohemians', CORE, trees, bohAge, bohChem,
      getArenaRouteSnapshot(modelOf('1v1'), '1v1', 'flank', 'p50', 0.7), bohAcc,
      { timeValid: true, arValid: true, swValid: true, postValid: true, preValid: false },
    );
    expect(bohTl.hcTotalCount).toBe(0);
    expect(bohTl.firstHcOutSec).toBeNull();
  });

  it('handles URL round-trip, conflicts, and civ sanitization cleanly', () => {
    const preOff = encodeFastImperialQuery({ ...createDefaultFastImperialState(), pre: false }, '1v1', 'Bohemians');
    expect(preOff.pre).toBe('0');

    const bad = parseFastImperialQuery(new URLSearchParams('gsu=1709&se=1&gart=1&aimp=19.5'), '1v1', CORE, trees, 'Italians');
    expect(bad.state.aimp).toBe(19.5);
    expect(bad.conflicts.map((c) => c.param)).toEqual(expect.arrayContaining(['gsu', 'se', 'gart']));

    const sanitized = sanitizeFastImperialForCiv(
      { ...createDefaultFastImperialState(), gsu: 1709, se: true, gart: true, pre: false, preExplicit: true },
      'Italians',
      CORE,
      trees,
    );
    expect(sanitized.state.gsu).toBe(36);
    expect(sanitized.state.se).toBe(false);
    expect(sanitized.state.gart).toBe(false);
    expect(sanitized.removedLabels.length).toBeGreaterThanOrEqual(3);
  });

  it('closes R2 P1: incremental URL patches preserve untouched raw invalid params and clear fixed defaults', () => {
    const def = createDefaultFastImperialState();

    // Repro 1: civ=Italians&gart=1&aimp=30 -> remove gart -> edit dtier=p90 preserves aimp=30
    const sp1 = new URLSearchParams('map=arena&topic=fast-imperial&civ=Italians&aimp=30');
    const afterTier = patchFastImperialQuery(sp1, { ...def, dtier: 'p90' }, ['dtier'], '1v1', 'Italians');
    expect(afterTier.get('dtier')).toBe('p90');
    expect(afterTier.get('aimp')).toBe('30');
    const fixedAimp = patchFastImperialQuery(afterTier, { ...def, aimp: 20.5, dtier: 'p90' }, ['aimp'], '1v1', 'Italians');
    expect(fixedAimp.has('aimp')).toBe(false);
    expect(fixedAimp.get('dtier')).toBe('p90');

    // Repro 2: sw=3&aimp=30&dtcs=4 -> edit sw=2 preserves aimp=30 and dtcs=4; sw=1 deletes sw
    const sp2 = new URLSearchParams('map=arena&topic=fast-imperial&sw=3&aimp=30&dtcs=4');
    const afterSw2 = patchFastImperialQuery(sp2, { ...def, sw: 2 }, ['sw'], '1v1', 'Turks');
    expect(afterSw2.get('sw')).toBe('2');
    expect(afterSw2.get('aimp')).toBe('30');
    expect(afterSw2.get('dtcs')).toBe('4');
    const afterSw1 = patchFastImperialQuery(afterSw2, { ...def, sw: 1 }, ['sw'], '1v1', 'Turks');
    expect(afterSw1.has('sw')).toBe(false);
    expect(afterSw1.get('aimp')).toBe('30');

    // Repro 3: Bohemians pre=2&dtier=bad -> edit dtier=p90 preserves pre=2; pre=true deletes pre
    const sp3 = new URLSearchParams('map=arena&topic=fast-imperial&civ=Bohemians&pre=2&dtier=bad');
    const afterBohTier = patchFastImperialQuery(sp3, { ...def, dtier: 'p90' }, ['dtier'], '1v1', 'Bohemians');
    expect(afterBohTier.get('dtier')).toBe('p90');
    expect(afterBohTier.get('pre')).toBe('2');
    const afterBohPre = patchFastImperialQuery(afterBohTier, { ...def, pre: true, dtier: 'p90' }, ['pre'], '1v1', 'Bohemians');
    expect(afterBohPre.has('pre')).toBe(false);
    expect(afterBohPre.get('dtier')).toBe('p90');

    // Civ patch cleans valid inapplicable flags but keeps unrelated invalid params
    const spCiv = new URLSearchParams('civ=Turks&opp=Italians&gart=1&aimp=30&pre=2');
    const afterCiv = patchFastImperialCiv(spCiv, 'civ', 'Italians', CORE, trees);
    expect(afterCiv.nextSp.has('gart')).toBe(false);
    expect(afterCiv.removedLabels).toContain('火炮术');
    expect(afterCiv.nextSp.get('aimp')).toBe('30');
    expect(afterCiv.nextSp.get('pre')).toBe('2');

    // R3 P1: single-side civ isolation & size patch preserving untouched invalid params
    const badOpp = patchFastImperialCiv(new URLSearchParams('civ=Turks&opp=bad'), 'civ', 'Spanish', CORE, trees);
    expect(badOpp.nextSp.get('civ')).toBe('Spanish');
    expect(badOpp.nextSp.get('opp')).toBe('bad');
    const badCiv = patchFastImperialCiv(new URLSearchParams('civ=bad&opp=Italians'), 'opp', 'Byzantines', CORE, trees);
    expect(badCiv.nextSp.get('civ')).toBe('bad');
    expect(badCiv.nextSp.get('opp')).toBe('Byzantines');

    // R3 P2: Bohemians pre=0 & gsu=1709 -> Turks reports merged cleanup labels
    const bohClean = patchFastImperialCiv(new URLSearchParams('civ=Bohemians&pre=0&gsu=1709'), 'civ', 'Turks', CORE, trees);
    expect(bohClean.nextSp.has('pre')).toBe(false);
    expect(bohClean.nextSp.has('gsu')).toBe(false);
    expect(bohClean.removedLabels).toEqual(['榴弹炮（切回手推炮）', '升帝途中预攒']);

    // Size patch preserves aimp=30 & dtcs=4, cleans valid drole on 1v1/2v2, preserves invalid drole=bad
    const sz2 = patchFastImperialSize(new URLSearchParams('aimp=30&dtcs=4'), '2v2');
    expect(sz2.nextSp.get('size')).toBe('2v2');
    expect(sz2.nextSp.get('aimp')).toBe('30');
    expect(sz2.nextSp.get('dtcs')).toBe('4');
    const szDropDrole = patchFastImperialSize(new URLSearchParams('size=4v4&drole=pocket&aimp=30'), '2v2');
    expect(szDropDrole.nextSp.has('drole')).toBe(false);
    expect(szDropDrole.nextSp.get('aimp')).toBe('30');
    expect(szDropDrole.removedLabels).toEqual(['攻方位置']);
    const szKeepBadDrole = patchFastImperialSize(new URLSearchParams('size=4v4&drole=bad'), '1v1');
    expect(szKeepBadDrole.nextSp.has('size')).toBe(false);
    expect(szKeepBadDrole.nextSp.get('drole')).toBe('bad');
  });
});
