/**
 * 竞技场专题三「直帝火药推进」纯单方领域引擎全量单测（issue 2661）。
 * 覆盖：56 国纯自身矩阵、12 键与退役键拒绝、三时代/前置木税/化学农分、
 * 墙内 8,800 安全金与 3,200 次金临界、马里 +10% 交存（9,680 金）、
 * 自身 1-TC 农民参考、通用五目标攻城（dciv=''）、火炮术 +2 格（12/13/14 格）、
 * 2 组自身 2D 自检与按键增量 URL 补丁。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StrategyFastImperialResults } from '../../src/features/strategy/components/StrategyFastImperialResults';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { civs } from '../../src/data';
import rawMapModels from '../../data/game/mapModels.json';
import rawStrategies from '../../data/content/map-strategies.json';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import { gatherModel } from '../../src/domain/realCost';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { calculateSiege, encodeSiege } from '../../src/domain/siege';
import { resolveHighlightEvidence } from '../../src/domain/strategyEvidence';
import { STRATEGY_COMMON_QUERY_KEYS } from '../../src/domain/strategyRoute';
import {
  patchFastImperialCiv,
  patchFastImperialQuery,
  patchFastImperialSize,
} from '../../src/domain/strategyArenaFastImperialCodec';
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
  getArenaGoldSources,
  getArenaRouteSnapshot,
  getFastImperialAccess,
  goldDepositBonusPct,
  parseFastImperialQuery,
  sanitizeFastImperialForCiv,
} from '../../src/domain/strategyArenaFastImperial';
import {
  buildFastImperialGoldCurve,
  buildFastImperialMatrix56,
  buildFastImperialRowEvidence,
  computeSelfVillagerRef,
  computeWallGoldLedger,
  FAST_IMPERIAL_SELF_CHECK_SCENARIOS,
} from '../../src/domain/strategyArenaFastImperialEco';
import { buildFastImperialComparisonModel } from '../../src/domain/strategyArenaFastImperialComparison';
import { trees } from './helpers';

const arenaModels = rawMapModels.maps.filter((m) => m.mapId === 'arena') as unknown as MapPhysicalModel[];
const modelOf = (size: '1v1' | '2v2' | '3v3' | '4v4') => arenaModels.find((m) => m.matchSize === size)!;

function runFull(civ: string, overrides: Partial<ReturnType<typeof createDefaultFastImperialState>> = {}, size: '1v1' | '2v2' | '3v3' | '4v4' = '1v1') {
  const st = { ...createDefaultFastImperialState(), ...overrides };
  const access = getFastImperialAccess(CORE, trees, civ);
  const ageUp = computeAgeUpLedger(civ);
  const chem = computeChemAndGoldLedger(civ, CORE, trees, ageUp);
  const route = getArenaRouteSnapshot(modelOf(size), size, st.drole, st.dtier, CORE.unitById[36]?.spd ?? 0.7);
  const timeline = computeTimelineAndProduction(st, civ, CORE, trees, ageUp, chem, route, access, {
    timeValid: true, arValid: true, swValid: true, postValid: true,
  });
  const goldSources = getArenaGoldSources(modelOf(size));
  const wallGold = computeWallGoldLedger(civ, CORE, st, ageUp, chem, timeline, access, goldSources, {
    armyValid: true, arValid: true, swValid: true,
  });
  return { st, access, ageUp, chem, route, timeline, goldSources, wallGold };
}

describe('arena fast-imperial single-civ domain engine (issue 2661)', () => {
  it('verifies 56-civ pure-self enumeration counts and 12 collision-free query keys', () => {
    const matrix = buildFastImperialMatrix56(CORE, trees);
    expect(matrix).toHaveLength(56);
    expect(civs).toHaveLength(56);
    expect(matrix.filter((r) => r.hasHc && r.hasBbc)).toHaveLength(19);
    expect(matrix.filter((r) => r.hasHc && !r.hasBbc)).toHaveLength(4);
    expect(matrix.filter((r) => !r.hasHc && r.hasBbc)).toHaveLength(6);
    expect(matrix.filter((r) => !r.hasHc && !r.hasBbc)).toHaveLength(27);
    expect(matrix.filter((r) => r.hasBbc && r.hasSe)).toHaveLength(14);
    for (const r of matrix) {
      const joined = r.cols.join(' ');
      expect(joined, r.civEn).not.toMatch(/守方|对手|反制|救赎|佣兵/u);
    }

    const commonSet = new Set<string>(STRATEGY_COMMON_QUERY_KEYS);
    expect(FAST_IMPERIAL_OWN_QUERY_KEYS).toEqual([
      'aimp', 'post', 'ar', 'sw', 'pre', 'gtgt', 'gsu', 'gsn', 'se', 'gart', 'dtier', 'drole',
    ]);
    expect(new Set(FAST_IMPERIAL_OWN_QUERY_KEYS).size).toBe(12);
    for (const k of FAST_IMPERIAL_OWN_QUERY_KEYS) expect(commonSet.has(k)).toBe(false);
    for (const retired of ['dimp', 'dtcs', 'ctr']) {
      expect(FAST_IMPERIAL_OWN_QUERY_KEYS).not.toContain(retired);
    }
  });

  it('locks age-up costs/times, prereq wood tax, chemistry wait, and explicit techIds gatherModel', () => {
    expect([computeAgeUpLedger('Franks').totalFood, computeAgeUpLedger('Franks').totalGold, computeAgeUpLedger('Franks').totalResearchSec]).toEqual([2300, 1000, 480]);
    expect([computeAgeUpLedger('Italians').totalFood, computeAgeUpLedger('Italians').totalGold]).toEqual([1955, 850]);
    expect([computeAgeUpLedger('Byzantines').totalFood, computeAgeUpLedger('Byzantines').totalGold]).toEqual([1970, 736]);
    expect([computeAgeUpLedger('Muisca').totalGold, computeAgeUpLedger('Muisca').savedGold]).toEqual([500, 500]);
    expect(computeAgeUpLedger('Malay').totalResearchSec).toBeCloseTo(289.16, 1);
    expect(computeAgeUpLedger('Persians').totalResearchSec).toBeCloseTo(434.48, 1);
    expect([computeAgeUpLedger('Chinese').totalFood, computeAgeUpLedger('Chinese').totalGold, computeAgeUpLedger('Chinese').totalResearchSec]).toEqual([2300, 1000, 480]);
    expect([computeAgeUpLedger('Portuguese').totalFood, computeAgeUpLedger('Portuguese').totalGold, computeAgeUpLedger('Portuguese').totalResearchSec]).toEqual([2300, 1000, 480]);

    const turWood = computePrereqWoodLedger('Turks', CORE, trees);
    expect(turWood.effectiveWood).toBe(1075);
    expect(turWood.altWithMonasteryWood).toBe(1250);
    const khmWood = computePrereqWoodLedger('Khmer', CORE, trees);
    expect(khmWood.effectiveWood).toBe(375);
    expect(khmWood.buildingIds).toEqual([87, 209]);

    const turChem = computeChemAndGoldLedger('Turks', CORE, trees, computeAgeUpLedger('Turks'));
    expect(turChem.waitAfterImpSec).toBe(0);
    expect(turChem.requiredGold).toBe(1025);
    expect(turChem.goldVillagerMinutes!).toBeCloseTo(44.09, 1);

    const bohChem = computeChemAndGoldLedger('Bohemians', CORE, trees, computeAgeUpLedger('Bohemians'));
    expect(bohChem.unlockAge).toBe(3);
    expect(bohChem.waitAfterImpSec).toBe(0);
    expect(bohChem.goldTechIds).toEqual([55, 182]);

    const omitFra = gatherModel(3, 'Franks', { walkTiles: 3, farmTiles: 1 }).rate.gold * 60;
    const omitBoh = gatherModel(3, 'Bohemians', { walkTiles: 3, farmTiles: 1 }).rate.gold * 60;
    expect(omitFra).toBeCloseTo(omitBoh, 2);
  });

  it('locks arrival times, wall-gold 8,800/3,200 thresholds, Malians +10% (9,680), and edge cases', () => {
    const tur = runFull('Turks');
    expect(tur.timeline.arriveWallSec!).toBeCloseTo(1341.07, 1);
    expect(formatMmSs(tur.timeline.arriveWallSec!, 1)).toBe('22:21.1');
    expect(tur.timeline.totalPrepAndMarchSec!).toBeCloseTo(111.07, 1);
    expect(formatMmSs(tur.timeline.secondBbcArriveWallSec!, 1)).toBe('23:05.9');
    expect(tur.timeline.rangeEarlyFireSec).toBeCloseTo(17.14, 1);
    expect([tur.timeline.hcTotalCount, tur.timeline.bbcTotalCount]).toEqual([22, 6]);
    expect(tur.wallGold.totalUsedGold).toBe(3450);
    expect(tur.wallGold.usedPct!).toBeCloseTo(39.20, 1);
    expect(tur.wallGold.remainingGold).toBe(5350);
    expect(tur.wallGold.fullLoadGoldPerMin!).toBeCloseTo(521.93, 1);
    expect(tur.wallGold.sustainMin!).toBeCloseTo(10.25, 1);
    expect(tur.wallGold.thresholdState).toBe('over');

    // Exact 3,200 gold secondary threshold -> neutral 'exact' (NO amber alert)
    const exact3200 = runFull('Turks', { ar: 1, sw: 2, post: 3.7 });
    expect([exact3200.timeline.hcTotalCount, exact3200.timeline.bbcTotalCount]).toEqual([8, 8]);
    expect(exact3200.wallGold.totalUsedGold).toBe(3200);
    expect(exact3200.wallGold.thresholdState).toBe('exact');

    // post=0 -> unlocked 0 units
    const post0 = runFull('Turks', { post: 0 });
    expect([post0.timeline.hcTotalCount, post0.timeline.bbcTotalCount]).toEqual([0, 0]);
    expect(post0.wallGold.totalUsedGold).toBe(1000);
    expect(post0.wallGold.thresholdState).toBe('under');

    // Deficit overflow: ar=4, sw=2, post=10 -> 11,250 gold, 127.8%, bar capped at 100%, deficit 2,450, no negative minutes
    const over = runFull('Turks', { ar: 4, sw: 2, post: 10 });
    expect(over.wallGold.totalUsedGold).toBe(11250);
    expect(over.wallGold.usedPct!).toBeCloseTo(127.84, 1);
    expect(over.wallGold.barPct).toBe(100);
    expect(over.wallGold.deficitGold).toBe(2450);
    expect(over.wallGold.sustainMin).toBeNull();
    expect(over.wallGold.thresholdState).toBe('deficit');

    // Float boundary regression
    expect(runFull('Turks', { post: 6.79 }).timeline.hcTotalCount).toBe(28);
    expect(runFull('Turks', { post: 6.8 }).timeline.hcTotalCount).toBe(30);
    expect(runFull('Turks', { post: 6.71 }).timeline.bbcTotalCount).toBe(8);
    expect(runFull('Turks', { post: 6.72 }).timeline.bbcTotalCount).toBe(9);

    // Bohemians pre-build ON vs OFF
    const bohOn = runFull('Bohemians', { pre: true });
    expect(formatMmSs(bohOn.timeline.arriveWallSec!, 1)).toBe('22:32.3');
    expect([bohOn.timeline.hcPreBuiltCount, bohOn.timeline.hcAfterImpAddedCount, bohOn.timeline.hcTotalCount, bohOn.timeline.bbcTotalCount]).toEqual([10, 18, 28, 5]);
    expect(bohOn.wallGold.totalUsedGold).toBe(3725);
    expect(bohOn.wallGold.usedPct!).toBeCloseTo(42.33, 1);
    expect(bohOn.wallGold.thresholdState).toBe('over');

    const bohOff = runFull('Bohemians', { pre: false });
    expect([bohOff.timeline.hcTotalCount, bohOff.timeline.bbcTotalCount]).toEqual([16, 5]);
    expect(bohOff.wallGold.totalUsedGold).toBe(3125);
    expect(bohOff.wallGold.usedPct!).toBeCloseTo(35.51, 1);
    expect(bohOff.wallGold.thresholdState).toBe('under');

    // Malians: 2,800 gold (31.8%) + DAT tech 594 deposit bonus +10% (9,680 gold)
    expect(goldDepositBonusPct('Malians')).toBe(10);
    const mal = runFull('Malians');
    expect(formatMmSs(mal.timeline.arriveWallSec!, 1)).toBe('23:27.8');
    expect([mal.timeline.hcTotalCount, mal.timeline.bbcTotalCount]).toEqual([14, 4]);
    expect(mal.wallGold.totalUsedGold).toBe(2800);
    expect(mal.wallGold.usedPct!).toBeCloseTo(31.82, 1);
    expect(mal.wallGold.depositBonusPct).toBe(10);
    expect(mal.wallGold.effectiveDepositGold).toBe(9680);

    // Other anchor civs
    const por = runFull('Portuguese');
    expect(formatMmSs(por.timeline.arriveWallSec!, 1)).toBe('23:52.3');
    expect(por.wallGold.totalUsedGold).toBe(2220);
    expect(por.wallGold.usedPct!).toBeCloseTo(25.23, 1);

    const ita = runFull('Italians');
    expect(formatMmSs(ita.timeline.arriveWallSec!, 1)).toBe('24:12.3');
    expect(ita.wallGold.totalUsedGold).toBe(1940);
    expect(ita.wallGold.usedPct!).toBeCloseTo(22.05, 1);

    const teu = runFull('Teutons');
    expect(teu.wallGold.totalUsedGold).toBe(2375);
    expect(teu.wallGold.usedPct!).toBeCloseTo(26.99, 1);

    const khm = runFull('Khmer');
    expect(khm.timeline.arriveWallSec).toBeNull();
    expect(formatMmSs(khm.timeline.firstHcOutSec!, 0)).toBe('22:44');
    expect(khm.wallGold.totalUsedGold).toBe(1700);

    const mly = runFull('Malay');
    expect(formatMmSs(mly.timeline.arriveWallSec!, 1)).toBe('24:12.3');
    expect(mly.wallGold.totalUsedGold).toBe(1875);

    const bri = runFull('Britons');
    expect(bri.timeline.arriveWallSec).toBeNull();
    expect(bri.wallGold.totalUsedGold).toBe(1000);
    expect(bri.wallGold.fullLoadGoldPerMin).toBeNull();
  });

  it('computes self-only 1-TC villager reference including Malay, Persians, Bengalis, and Wei note', () => {
    const tur = computeSelfVillagerRef('Turks', 20.5, 5, CORE);
    expect([tur.atkAtImp, tur.atkAtEval]).toEqual([33, 45]);
    expect(computeSelfVillagerRef('Malay', 20.5, 5, CORE).atkAtImp).toBe(40);
    expect(computeSelfVillagerRef('Persians', 20.5, 5, CORE).atkAtEval).toBe(51);
    expect(computeSelfVillagerRef('Bengalis', 20.5, 5, CORE).bengaliBonusAtImp).toBeGreaterThan(0);
    expect(computeSelfVillagerRef('Wei', 20.5, 5, CORE).hasWeiNote).toBe(true);
  });

  it('verifies universal 5-target siege (dciv omitted, no tech 10) and Artillery +2 range (12/13/14 tiles)', () => {
    const def = createDefaultFastImperialState();
    const turAcc = getFastImperialAccess(CORE, trees, 'Turks');
    const siegeTur = computeFastImperialSiege(def, 'Turks', CORE, trees, turAcc);
    expect(siegeTur.allTargets).toHaveLength(5);
    const byId = new Map(siegeTur.allTargets.map((r) => [r.targetId, r.result]));
    expect(byId.get(117)).toMatchObject({ verified: true, damage: 256, hits: 4, gameSeconds: 19.5 });
    expect(byId.get(155)).toMatchObject({ verified: true, damage: 244, hits: 7, gameSeconds: 39 });
    expect(byId.get(487)).toMatchObject({ verified: true, damage: 260, hits: 6, gameSeconds: 32.5 });
    expect(byId.get(82)).toMatchObject({ verified: true, damage: 224, hits: 11, gameSeconds: 65 });
    expect(byId.get(109)).toMatchObject({ verified: true, damage: 237, hits: 6, gameSeconds: 32.5 });
    expect(siegeTur.siegeConfig?.dciv).toBe('');
    expect(siegeTur.siegeConfig?.techs).not.toContain(10);
    expect(encodeSiege(siegeTur.siegeConfig!)).not.toContain('dciv=');
    expect(calculateSiege(CORE.unitById[36]!, CORE.buildingById[82]!, 2, 'Turks', [], [10], { techs: CORE.techs, trees }, 3, 4, '').verified).toBe(false);

    // DAT tech 10 Artillery gives +2 range (12 -> 14 tiles, uniquely outranging Saxons 13)
    expect(CORE.techById[10]?.desc).toContain('+2');
    const r12 = computeSafeRangeDiff(CORE, false, false, 36, turAcc);
    expect(r12.cannonEffectiveRange).toBe(12);
    expect(r12.threats.map((t) => [t.id, t.diff, t.status])).toEqual([
      ['castle-castle', 2, 'safe'],
      ['castle-imp', 1, 'safe'],
      ['teutons-crenellations', -1, 'danger'],
      ['monk-castle', 3, 'safe'],
      ['saxons-monk-castle', 2, 'safe'],
      ['monk-imp', 0, 'tie'],
      ['saxons-monk-imp', -1, 'danger'],
    ]);

    const malAcc = getFastImperialAccess(CORE, trees, 'Malay');
    const r13 = computeSafeRangeDiff(CORE, true, false, 36, malAcc);
    expect(r13.cannonEffectiveRange).toBe(13);
    expect(r13.threats.find((t) => t.id === 'teutons-crenellations')?.status).toBe('tie');
    expect(r13.threats.find((t) => t.id === 'saxons-monk-imp')?.status).toBe('tie');

    const r14 = computeSafeRangeDiff(CORE, false, true, 36, turAcc);
    expect(r14.cannonEffectiveRange).toBe(14);
    expect(r14.threats.every((t) => t.status === 'safe')).toBe(true);
    expect(r14.threats.find((t) => t.id === 'saxons-monk-imp')?.diff).toBe(1);

    // 3 .dat fact locks
    const simCtx = makeSimContext(CORE.techs, trees);
    expect(simulate(simCtx, CORE.unitById[36]!, 'Spanish', 4, new Set([47]), new Set()).rof).toBeCloseTo(5.525, 3);
    expect(simulate(simCtx, CORE.unitById[5]!, 'Hindustanis', 4, new Set([47, 507]), new Set()).rng).toBe(9);
    expect(ECO.civEco.Turks?.some((r) => r.effects.some((e) => e.kind === 'techCost' && [101, 102, 103].includes(e.tech ?? -1)))).toBe(false);
  });

  it('reads role-specific spatialRoutes, gold exposure, and round-trips 2 purified self-check 2D scenarios', () => {
    const r1 = getArenaRouteSnapshot(modelOf('1v1'), '1v1', 'flank', 'p50', 0.7);
    expect([r1.routeId, r1.selectedTiles]).toEqual(['solo_to_enemy_wall', 46.39]);
    const r3p = getArenaRouteSnapshot(modelOf('3v3'), '3v3', 'pocket', 'p50', 0.7);
    expect([r3p.routeId, r3p.selectedTiles]).toEqual(['pocket_to_same_enemy_flank_wall', 90.49]);
    const ge3f = getArenaGoldExposureSnapshot(modelOf('3v3'), '3v3', 'flank')!;
    expect([ge3f.forwardCount, ge3f.roleForwardCount, ge3f.roleTotalSpawns]).toEqual([66, 40, 128]);

    expect(FAST_IMPERIAL_SELF_CHECK_SCENARIOS).toHaveLength(2);
    const simCtx = makeSimContext(CORE.techs, trees);
    for (const sc of FAST_IMPERIAL_SELF_CHECK_SCENARIOS) {
      for (const href of [sc.primaryHref(), sc.altHref()]) {
        expect(href).toBeTruthy();
        const sp = new URLSearchParams(href!.slice(href!.indexOf('?') + 1));
        const dec = decodeMixedDuel(sp);
        expect(dec.errors, sc.key).toEqual([]);
        expect(resolveMixedSide(simCtx, CORE, dec.input.a, 'a').errors).toEqual([]);
        expect(resolveMixedSide(simCtx, CORE, dec.input.b, 'b').errors).toEqual([]);
        if (sc.key === 'screen' && href!.includes('%2217%22')) {
          expect(dec.input.a.techs).toEqual(['211', '212']);
        }
      }
    }
  });

  it('rejects retired dimp/dtcs/ctr cleanly, preserves valid self inputs, and keeps incremental patches intact', () => {
    const retired = parseFastImperialQuery(
      new URLSearchParams('civ=Malians&post=3&opp=Britons&dimp=29&dtcs=3&ctr=6'),
      '1v1', CORE, trees, 'Malians',
    );
    expect(retired.state.post).toBe(3);
    // opp is handled by StrategyPage before generic dual check (never duplicated as unknown here)
    expect(retired.invalidFields.map((f) => f.param)).toEqual(['dimp', 'dtcs', 'ctr']);
    for (const f of retired.invalidFields) {
      expect(f.reason).toBe(`参数 ${f.param} 不适用于直帝专题。`);
    }

    const enc = encodeFastImperialQuery(createDefaultFastImperialState(), '1v1', 'Turks');
    for (const banned of ['opp', 'dimp', 'dtcs', 'ctr']) expect(banned in enc).toBe(false);

    const sp1 = new URLSearchParams('map=arena&topic=fast-imperial&civ=Italians&aimp=30&dimp=29');
    const afterTier = patchFastImperialQuery(sp1, { ...createDefaultFastImperialState(), dtier: 'p90' }, ['dtier'], '1v1', 'Italians');
    expect([afterTier.get('dtier'), afterTier.get('aimp'), afterTier.get('dimp')]).toEqual(['p90', '30', '29']);

    const afterCiv = patchFastImperialCiv(new URLSearchParams('civ=Bohemians&pre=0&gsu=1709&dimp=29'), 'Turks', CORE, trees);
    expect(afterCiv.nextSp.has('pre')).toBe(false);
    expect(afterCiv.nextSp.has('gsu')).toBe(false);
    expect(afterCiv.nextSp.get('dimp')).toBe('29');
    expect(afterCiv.removedLabels).toEqual(['榴弹炮（切回手推炮）', '升帝途中预攒']);

    const szDrop = patchFastImperialSize(new URLSearchParams('size=4v4&drole=pocket&aimp=30'), '2v2');
    expect(szDrop.nextSp.has('drole')).toBe(false);
    expect(szDrop.removedLabels).toEqual(['团战位置']);

    const san = sanitizeFastImperialForCiv(
      { ...createDefaultFastImperialState(), gsu: 1709, se: true, gart: true, pre: false, preExplicit: true },
      'Italians', CORE, trees,
    );
    expect([san.state.gsu, san.state.se, san.state.gart]).toEqual([36, false, false]);
    const sanDefaultBoh = sanitizeFastImperialForCiv(createDefaultFastImperialState(), 'Italians', CORE, trees);
    expect([sanDefaultBoh.state.pre, sanDefaultBoh.state.preExplicit]).toEqual([false, false]);
    expect(sanDefaultBoh.removedLabels).not.toContain('升帝途中预攒');

    const fiTopic = rawStrategies.maps.find((m) => m.mapId === 'arena')!.topics.find((t) => t.slug === 'fast-imperial')!;
    const malHl = fiTopic.highlights.find((h) => h.civ === 'Malians' && h.column === 'A')!;
    expect(malHl.summary).toContain('10%');
    expect(malHl.summary).toContain('9,680 金');
    expect(malHl.summary).not.toContain('15%');
    expect(malHl.summary).not.toContain('10,120');

    const turHl = fiTopic.highlights.find((h) => h.civ === 'Turks' && h.column === 'A')!;
    const ev = resolveHighlightEvidence(turHl as Parameters<typeof resolveHighlightEvidence>[0], CORE, trees, 4, null);
    expect(ev.dataBasis).toContain('50 HP');
    expect(ev.dataBasis).toContain('100 HP');
  });

  it('closes R1 regressions: dual-none chem gold exclusion, 56-civ fallback evidence, and whole-second formatMmSs', () => {
    // P1-1: all 27 dual-none civs must exclude Chemistry gold from requiredGold
    const matrix = buildFastImperialMatrix56(CORE, trees);
    const dualNone = matrix.filter((r) => !r.hasHc && !r.hasBbc);
    expect(dualNone).toHaveLength(27);
    for (const row of dualNone) {
      const ageUp = computeAgeUpLedger(row.civEn);
      const chem = computeChemAndGoldLedger(row.civEn, CORE, trees, ageUp);
      expect(chem.requiredGold, row.civEn).toBe(ageUp.imperial.gold);
    }
    expect(computeChemAndGoldLedger('Britons', CORE, trees, computeAgeUpLedger('Britons')).requiredGold).toBe(800);
    expect(runFull('Britons').wallGold.totalUsedGold).toBe(1000);
    expect(computeChemAndGoldLedger('Chinese', CORE, trees, computeAgeUpLedger('Chinese')).requiredGold).toBe(800);
    expect(computeChemAndGoldLedger('Muisca', CORE, trees, computeAgeUpLedger('Muisca')).requiredGold).toBe(400);
    expect(computeChemAndGoldLedger('Khmer', CORE, trees, computeAgeUpLedger('Khmer')).requiredGold).toBe(1000);
    expect(computeChemAndGoldLedger('Malay', CORE, trees, computeAgeUpLedger('Malay')).requiredGold).toBe(1225);
    expect(computeChemAndGoldLedger('Turks', CORE, trees, computeAgeUpLedger('Turks')).requiredGold).toBe(1025);
    expect(computeChemAndGoldLedger('Franks', CORE, trees, computeAgeUpLedger('Franks')).requiredGold).toBe(1225);

    // P1-4: all 56 civs produce non-empty evidence without bare numeric IDs
    for (const row of matrix) {
      const fb = buildFastImperialRowEvidence(row, CORE, trees);
      expect(fb.subject.length, row.civEn).toBeGreaterThan(0);
      expect(fb.condition.length, row.civEn).toBeGreaterThan(0);
      expect(fb.dataBasis.length, row.civEn).toBeGreaterThan(0);
      expect(fb.version, row.civEn).toBe('DE Update 188329');
      expect(fb.dataBasis, row.civEn).not.toMatch(/(?:科技|单位|ID)\s*\d+/u);
    }
    expect(buildFastImperialRowEvidence(matrix.find((r) => r.civEn === 'Britons')!, CORE, trees).participates).toBe('reference-only');
    expect(buildFastImperialRowEvidence(matrix.find((r) => r.civEn === 'Teutons')!, CORE, trees).participates).toBe('calculated');

    // P2-2: whole-second formatMmSs drops .0 while keeping non-zero decimals
    expect(formatMmSs(1364, 1)).toBe('22:44');
    expect(formatMmSs(59.96, 1)).toBe('1:00');
    expect(formatMmSs(1341.07, 1)).toBe('22:21.1');
  });

  it('builds step-after wall-gold curve with single chemistry deduction, signed deficit, and Khmer 375W (issue 2681)', () => {
    const tur = runFull('Turks');
    const turCurve = buildFastImperialGoldCurve({ civ: 'Turks', core: CORE, state: tur.st, ageUp: tur.ageUp, chem: tur.chem, timeline: tur.timeline, access: tur.access, wallGold: tur.wallGold });
    expect(turCurve.secondaryRemainThreshold).toBe(5600);
    expect(turCurve.signedFinalBalance).toBe(5350);
    expect(turCurve.crossedSecondaryAtSec).toBeCloseTo(268.8, 1);

    const b00 = runFull('Bohemians', { pre: false, post: 0 });
    expect(buildFastImperialGoldCurve({ civ: 'Bohemians', core: CORE, state: b00.st, ageUp: b00.ageUp, chem: b00.chem, timeline: b00.timeline, access: b00.access, wallGold: b00.wallGold }).signedFinalBalance).toBe(7600);
    const b10 = runFull('Bohemians', { pre: true, post: 0 });
    expect(buildFastImperialGoldCurve({ civ: 'Bohemians', core: CORE, state: b10.st, ageUp: b10.ageUp, chem: b10.chem, timeline: b10.timeline, access: b10.access, wallGold: b10.wallGold }).signedFinalBalance).toBe(7100);
    const b05 = runFull('Bohemians', { pre: false, post: 5 });
    expect(b05.wallGold.totalUsedGold).toBe(3125);
    expect(buildFastImperialGoldCurve({ civ: 'Bohemians', core: CORE, state: b05.st, ageUp: b05.ageUp, chem: b05.chem, timeline: b05.timeline, access: b05.access, wallGold: b05.wallGold }).signedFinalBalance).toBe(5675);
    const b051 = runFull('Bohemians', { pre: false, post: 5.1 });
    expect(buildFastImperialGoldCurve({ civ: 'Bohemians', core: CORE, state: b051.st, ageUp: b051.ageUp, chem: b051.chem, timeline: b051.timeline, access: b051.access, wallGold: b051.wallGold }).signedFinalBalance).toBe(5575);
    const b15 = runFull('Bohemians', { pre: true, post: 5 });
    expect(b15.wallGold.totalUsedGold).toBe(3725);
    expect(buildFastImperialGoldCurve({ civ: 'Bohemians', core: CORE, state: b15.st, ageUp: b15.ageUp, chem: b15.chem, timeline: b15.timeline, access: b15.access, wallGold: b15.wallGold }).signedFinalBalance).toBe(5075);

    const bOver = runFull('Bohemians', { pre: true, post: 10, ar: 4, sw: 2 });
    const bOverCurve = buildFastImperialGoldCurve({ civ: 'Bohemians', core: CORE, state: bOver.st, ageUp: bOver.ageUp, chem: bOver.chem, timeline: bOver.timeline, access: bOver.access, wallGold: bOver.wallGold });
    expect(bOverCurve.signedFinalBalance).toBe(-1500);
    expect(bOverCurve.points[bOverCurve.points.length - 1]!.y).toBe(-1500);

    // Khmer prereq wood stays 375W
    expect(computePrereqWoodLedger('Khmer', CORE, trees).effectiveWood).toBe(375);

    // Turks post=0 returns valid single-point curve without NaN
    const tp0 = runFull('Turks', { post: 0 });
    const tp0Curve = buildFastImperialGoldCurve({ civ: 'Turks', core: CORE, state: tp0.st, ageUp: tp0.ageUp, chem: tp0.chem, timeline: tp0.timeline, access: tp0.access, wallGold: tp0.wallGold });
    expect(tp0Curve.points.length).toBeGreaterThanOrEqual(1);
    expect(tp0Curve.signedFinalBalance).toBe(7800);
  });

  it('prices South American settlement civs with 1 settlement, Muisca Tech 1368 discount, and .num.nw disclosure spans (issue 2762)', () => {
    const baseDisclosure = '按升封建最小硬前置计 1 座聚落（125 木，替代磨坊与伐木场）；若实战另建第 2 座聚落分管林/金区另增 125 木，自带人口未折抵房木。';
    const muiscaDisclosure = '按升封建最小硬前置计 1 座聚落（折后 84 木，替代磨坊与伐木场）；若实战另建第 2 座聚落另增 84 木，自带人口未折抵房木。';
    const settlementHits: string[] = [];
    for (const c of civs) {
      const ledger = computePrereqWoodLedger(c.en, CORE, trees);
      if (ledger.buildingIds.includes(2556)) settlementHits.push(c.en);
    }
    expect(settlementHits.sort()).toEqual(['Incas', 'Mapuche', 'Muisca', 'Tupi']);
    for (const en of ['Incas', 'Mapuche', 'Tupi']) {
      expect(computePrereqWoodLedger(en, CORE, trees)).toMatchObject({
        baseWood: 1275,
        effectiveWood: 1200,
        savedWood: 75,
        buildingIds: [2556, 103, 84, 209, 49, 12, 87],
        disclosure: baseDisclosure,
      });
    }
    expect(computePrereqWoodLedger('Muisca', CORE, trees)).toMatchObject({
      baseWood: 1275,
      effectiveWood: 1159,
      savedWood: 116,
      buildingIds: [2556, 103, 84, 209, 49, 12, 87],
      disclosure: muiscaDisclosure,
    });
    expect(computePrereqWoodLedger('Khmer', CORE, trees)).toMatchObject({ buildingIds: [87, 209], effectiveWood: 375, savedWood: 900 });
    expect(computePrereqWoodLedger('Armenians', CORE, trees)).toMatchObject({ buildingIds: [68, 1808, 103, 84, 209, 49, 12, 87], effectiveWood: 1235, savedWood: 40 });
    expect(computePrereqWoodLedger('Georgians', CORE, trees)).toMatchObject({ buildingIds: [68, 103, 84, 209, 49, 12, 87], effectiveWood: 1175, savedWood: 100 });
    expect(computePrereqWoodLedger('Poles', CORE, trees)).toMatchObject({ buildingIds: [1734, 562, 103, 84, 209, 49, 12, 87], effectiveWood: 1275, savedWood: 0, disclosure: null });
    expect(computePrereqWoodLedger('Malians', CORE, trees)).toMatchObject({ effectiveWood: 1084, savedWood: 191 });

    for (const [en, expectedText, expectedSpans] of [
      ['Muisca', muiscaDisclosure, ['1 座', '84 木', '2 座', '84 木']],
      ['Incas', baseDisclosure, ['1 座', '125 木', '2 座', '125 木']],
    ] as const) {
      const f = runFull(en);
      const html = renderToStaticMarkup(createElement(StrategyFastImperialResults, {
        core: CORE, civ: en, state: f.st, access: f.access, ageUp: f.ageUp,
        prereqWood: computePrereqWoodLedger(en, CORE, trees),
        chem: f.chem, route: f.route,
        goldExp: getArenaGoldExposureSnapshot(modelOf('1v1'), '1v1', f.st.drole),
        timeline: f.timeline, wallGold: f.wallGold,
        selfVil: computeSelfVillagerRef(en, f.st.aimp, f.st.post, CORE),
        rangeDiff: computeSafeRangeDiff(CORE, f.st.se, f.st.gart, f.st.gsu, f.access),
        siege: computeFastImperialSiege(f.st, en, CORE, trees, f.access),
        invalidParams: new Set<string>(),
      }));
      const m = html.match(/<p class="st-note-warn st-fi-mt">([\s\S]*?)<\/p>/);
      expect(m, en).toBeTruthy();
      expect(m![1]!.replace(/<[^>]+>/g, ''), en).toBe(expectedText);
      expect([...m![1]!.matchAll(/<span class="num nw">([^<]+)<\/span>/g)].map((x) => x[1]), en).toEqual(expectedSpans);
    }

    const fiCmp = buildFastImperialComparisonModel({
      state: createDefaultFastImperialState(), core: CORE, trees, model: modelOf('1v1'), size: '1v1', effectiveBohemiansPre: true, evidenceByCiv: new Map(),
    });
    const khmEcon = fiCmp.rows.find((r) => r.civEn === 'Khmer')!.cells.econ;
    expect(khmEcon?.kind === 'numeric' && khmEcon.subNote).toBe('靶场 + 大学（仅火枪最小前置）');
    for (const r of fiCmp.rows) {
      const texts = [r.mechanism, r.conditionNote ?? '', ...(r.sideBadges ?? []).flatMap((b) => [b.label, b.detail ?? '']), ...Object.values(r.cells).flatMap((c) => [c.kind === 'na' ? c.notApplicableReason : '', c.subNote ?? '']), ...r.evidenceItems.flatMap((e) => [e.subject, e.condition, e.dataBasis, e.sourceLabel])];
      for (const s of texts) {
        expect(s, r.civEn).not.toMatch(/(?:靶场|大学|伐木场|磨坊|铁匠铺|修道院|兵营|马厩|攻城厂|聚落|火枪手?|手推炮|榴弹炮|科技|单位|建筑|ID)\s*\d+/u);
      }
      expect([r.mechanism, r.conditionNote ?? '', ...Object.values(r.cells).map((c) => c.subNote ?? '')].join(' '), r.civEn).not.toMatch(/(?:^|[^\d,])(?:87|209)(?:[^\d,]|$)/u);
    }
  });
});
