/**
 * 阿拉伯第 3 专题「边路步弓体系与封建压制」全面领域与实景复跑单测（issue 2673）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getTopicContent } from '../../src/data/mapStrategies';
import { khitanPastureFoodForTechs, readKhitanPastureSpec } from '../../src/domain/khitanPasture';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { calculateProduction, decodeProduction } from '../../src/domain/production';
import { quoteSimTechPrice } from '../../src/domain/simResearchCost';
import { runSim2d, runSim2dBatch } from '../../src/domain/sim2d';
import { simulate } from '../../src/domain/simulator';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { analyzeMixedTechIssues } from '../../src/features/duel/logic/mixedInvalidTechs';
import { buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import {
  ARABIA_FLANK_OWN_QUERY_KEYS,
  computeArabiaFlank,
  encodeArabiaFlankQuery,
  effectiveFarmWoodCost,
  evaluateFlankFarmReseed,
  parseArabiaFlankQuery,
  patchArabiaFlankShared,
  sanitizeArabiaFlankTransition,
  toggleFlankTech,
  type ArabiaFlankComputation,
} from '../../src/domain/strategyArabiaFlank';
import { ARABIA_FLANK_DUEL_CASES, buildArabiaFlankMatrix56, buildArabiaFlankRowEvidence } from '../../src/domain/strategyArabiaFlankMatrix';
import { computeArabiaPocket } from '../../src/domain/strategyArabiaPocket';
import { buildArabiaFlankComparisonModel } from '../../src/features/strategy/comparison/arabiaFlankComparison';
import { formatFlankMythHeading } from '../../src/features/strategy/components/StrategyArabiaFlankResults';
import { STRATEGY_COMMON_QUERY_KEYS, type StrategyAge } from '../../src/domain/strategyRoute';
import { trees } from './helpers';
import { SIM_CTX } from './helpers/coreContext';

const mapModelsRaw = JSON.parse(readFileSync('data/game/mapModels.json', 'utf8')) as { maps: MapPhysicalModel[] };
const arabiaModels = new Map<MapMatchSize, MapPhysicalModel>(
  mapModelsRaw.maps.filter((m) => m.mapId === 'arabia').map((m) => [m.matchSize, m]),
);
const SANDBOX_RULES_FOR = rulesForCustomBuild({ core: CORE, trees });
const SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
const AGES: readonly StrategyAge[] = [2, 3];
const FULL_C: number[] = [199, 211, 200, 212, 93, 437];
const FEUD_C: number[] = [199, 211];
const runFlank = (civ: string, age: StrategyAge, ctech: number[], stc = 0, tc = true, size: MapMatchSize = '1v1'): ArabiaFlankComputation =>
  computeArabiaFlank({ ranges: 2, tc, dtier: 'p50', ctech, etech: [202], stc }, civ, age, size, arabiaModels.get(size) ?? null, CORE, trees);

describe('arabia flank-archer codec, patching & fail-closed guards (issue 2673)', () => {
  it('keeps 6 own keys disjoint and passes 448 zero-private-param round-trips', () => {
    const common: ReadonlySet<string> = new Set(STRATEGY_COMMON_QUERY_KEYS);
    expect(ARABIA_FLANK_OWN_QUERY_KEYS.length).toBe(6);
    for (const k of ARABIA_FLANK_OWN_QUERY_KEYS) expect(common.has(k), k).toBe(false);
    let count = 0;
    for (const c of civs) {
      for (const age of AGES) {
        for (const sz of SIZES) {
          const parsed = parseArabiaFlankQuery(new URLSearchParams(), CORE, trees, c.en, age);
          expect(parsed.invalidFields.length, `${c.en}@${age}:${sz}`).toBe(0);
          const enc = encodeArabiaFlankQuery(parsed.state, CORE, trees, c.en, age);
          for (const v of Object.values(enc)) expect(v, `${c.en}@${age}`).toBeUndefined();
          count += 1;
        }
      }
    }
    expect(count).toBe(448);
  });

  it('rejects invalid params and patches civ/age incrementally while preserving bad params', () => {
    const badCases: readonly [string, string, StrategyAge, string][] = [
      ['Britons', 'ranges=3', 2, 'ranges'], ['Britons', 'ranges=1&ranges=2', 2, 'ranges'],
      ['Britons', 'tc=2', 2, 'tc'], ['Britons', 'dtier=p99', 2, 'dtier'],
      ['Britons', 'ctech=200', 3, 'ctech'], ['Britons', 'ctech=212', 3, 'ctech'],
      ['Britons', 'ctech=437', 3, 'ctech'], ['Britons', 'ctech=199,199', 2, 'ctech'],
      ['Koreans', 'ctech=none', 2, 'ctech'], ['Tatars', 'ctech=199,211,200,212,93', 3, 'ctech'],
      ['Britons', 'etech=203', 2, 'etech'], ['Britons', 'etech=203', 3, 'etech'],
      ['Khitans', 'etech=202,14', 2, 'etech'], ['Burmese', 'etech=none', 2, 'etech'],
      ['Franks', 'etech=202', 2, 'etech'], ['Bohemians', 'etech=202', 2, 'etech'],
      ['Vikings', 'etech=202', 2, 'etech'], ['Britons', 'stc=0', 2, 'stc'],
      ['Saxons', 'stc=5', 2, 'stc'], ['Saxons', 'stc=1&stc=2', 2, 'stc'],
      ['Britons', 'bogus=1', 2, 'bogus'],
    ];
    for (const [civ, qs, age, param] of badCases) {
      expect(parseArabiaFlankQuery(new URLSearchParams(qs), CORE, trees, civ, age).invalidFields.some((f) => f.param === param), `${civ}:${age}:${qs}`).toBe(true);
    }
    expect(parseArabiaFlankQuery(new URLSearchParams('stc=0'), CORE, trees, 'Britons', 2).invalidFields[0]?.reason).toBe('已控城镇中心与城堡数仅适用于撒克逊人。');

    const leaveSax = patchArabiaFlankShared(new URLSearchParams('map=arabia&topic=flank-archer&civ=Saxons&stc=2&bad=1&opp=Franks'), { civ: 'Britons' }, 'Saxons', 2, CORE, trees);
    expect(leaveSax.nextSp.has('stc')).toBe(false);
    expect(leaveSax.nextSp.get('bad')).toBe('1');
    expect(leaveSax.nextSp.get('opp')).toBe('Franks');
    expect(leaveSax.removedLabels.includes('已控城镇中心与城堡数')).toBe(true);

    expect(patchArabiaFlankShared(new URLSearchParams('civ=Saxons&stc=9'), { civ: 'Britons' }, 'Saxons', 2, CORE, trees).nextSp.get('stc')).toBe('9');

    const dropAge = patchArabiaFlankShared(new URLSearchParams('civ=Chinese&age=3&ctech=199,200&etech=202,203'), { age: 2 }, 'Chinese', 3, CORE, trees);
    expect(dropAge.nextSp.get('ctech')).toBe('199');
    expect(dropAge.nextSp.has('etech')).toBe(false);
    expect(dropAge.removedLabels.includes('锥子箭')).toBe(true);
    expect(dropAge.removedLabels.includes('弓锯')).toBe(true);

    expect(patchArabiaFlankShared(new URLSearchParams('civ=Chinese&age=2&ctech=199'), { age: 3 }, 'Chinese', 2, CORE, trees).nextSp.get('ctech')).toBe('93,199,200,437');

    // P1-4: 经济科技升城不得擅自启用弓锯 203（直切与跨题升城返回一致）；缅甸免费 203 仍自动并入
    const ecoAgeUp = patchArabiaFlankShared(new URLSearchParams('civ=Chinese&age=2'), { age: 3 }, 'Chinese', 2, CORE, trees);
    expect(ecoAgeUp.nextSp.has('etech')).toBe(false);
    const sanEco = sanitizeArabiaFlankTransition(
      { ranges: 2, tc: true, dtier: 'p50', ctech: FEUD_C, etech: [202], stc: 0 },
      new Set(), 'Chinese', 2, 'Chinese', 3, CORE, trees, false,
    );
    expect(sanEco.state.etech.join(',')).toBe('202');
    const burmAgeUp = sanitizeArabiaFlankTransition(
      { ranges: 2, tc: true, dtier: 'p50', ctech: FEUD_C, etech: [202], stc: 0 },
      new Set(), 'Burmese', 2, 'Burmese', 3, CORE, trees, false,
    );
    expect(burmAgeUp.state.etech.join(',')).toBe('202,203');

    const toKhitan = patchArabiaFlankShared(new URLSearchParams('civ=Britons&etech=14,202'), { civ: 'Khitans' }, 'Britons', 2, CORE, trees);
    expect(toKhitan.nextSp.has('etech')).toBe(false);
    expect(toKhitan.removedLabels.includes('马轭')).toBe(true);

    expect(toggleFlankTech([199, 200, 211], 199, 'combat', CORE, trees, 'Chinese', 3).join(',')).toBe('211');
    expect(toggleFlankTech([211], 200, 'combat', CORE, trees, 'Chinese', 3).join(',')).toBe('199,200,211');
    expect(toggleFlankTech([199, 211], 211, 'combat', CORE, trees, 'Koreans', 2).join(',')).toBe('199,211');
    expect(sanitizeArabiaFlankTransition({ ranges: 2, tc: true, dtier: 'p50', ctech: FEUD_C, etech: [14, 202], stc: 0 }, new Set(), 'Britons', 2, 'Khitans', 2, CORE, trees, false).state.etech.join(',')).toBe('202');
  });
});

describe('DE 188329 calibration, UX errata, Teutons reseed & Khitans pasture (issue 2673)', () => {
  it('locks Tech 100 quotes, 4v4/3v3 flank distances, 6 DE corrections, Teutons 36W & Khitans 345F', () => {
    const qCost = (civ: string): string => {
      const c = runFlank(civ, 3, FULL_C, 0, true, '4v4').xbowUpgradeQuote.cost;
      return c ? `${c.Food ?? 0}/${c.Gold ?? 0}` : 'na';
    };
    expect(qCost('Britons')).toBe('175/100');
    expect(qCost('Italians')).toBe('175/100');
    expect(qCost('Chinese')).toBe('157.5/90');
    expect(qCost('Shu')).toBe('131.25/75');
    expect(qCost('Tupi')).toBe('87.5/100');
    expect(qCost('Bulgarians')).toBe('na');
    expect(qCost('Spanish')).toBe('na');

    const m4 = runFlank('Britons', 3, FULL_C, 0, true, '4v4').mapMetrics;
    expect(m4.g2gTiles).toBeCloseTo(29.47, 2);
    expect(m4.g2gAllTiles).toBeCloseTo(29.85, 2);
    expect(m4.goldForwardRatio).toBeCloseTo(0.342, 3);
    expect(m4.goldForwardIsFlank).toBe(true);
    const m3 = runFlank('Britons', 2, FEUD_C, 0, true, '3v3').mapMetrics;
    expect(m3.g2gTiles).toBeCloseTo(29.87, 2);
    expect(m3.goldForwardRatio).toBeCloseTo(0.372, 3);

    const britF = runFlank('Britons', 2, FEUD_C);
    expect(britF.panel.volleyVsLoomVil.map((r) => `${r.count}:${r.volleys}:${r.timeSec.toFixed(2)}`).join(',')).toBe('6:3:4.35,7:2:2.35,14:1:0.35');
    expect(britF.panel.trainTimeSec).toBeCloseTo(31.82, 2);
    expect(britF.ledger.activeProd.total).toBe(20);
    expect(britF.ledger.prodRangesOnly.total).toBe(15);

    const britC = runFlank('Britons', 3, [199, 211, 200, 212, 93]);
    expect(britC.panel.range).toBe(8);
    expect(britC.panel.trainTimeSec).toBeCloseTo(24.55, 2);
    expect(britC.panel.volleyVsLoomVil[0]?.timeSec).toBeCloseTo(2.35, 3);
    expect(runFlank('Ethiopians', 2, FEUD_C).panel.rof).toBeCloseTo(1.7, 3);
    const ethC = runFlank('Ethiopians', 3, FULL_C);
    expect(ethC.panel.rof).toBeCloseTo(1.445, 3);
    expect(ethC.panel.volleyVsLoomVil[0]?.timeSec).toBeCloseTo(1.795, 3);
    expect(runFlank('Chinese', 3, FULL_C).panel.volleyVsLoomVil[0]?.timeSec).toBeCloseTo(2.05, 3);
    expect(`${runFlank('Italians', 2, FEUD_C).panel.ma}/${runFlank('Italians', 2, FEUD_C).panel.pa}`).toBe('2/2');
    expect(`${runFlank('Italians', 3, FULL_C).panel.ma}/${runFlank('Italians', 3, FULL_C).panel.pa}`).toBe('3/3');
    expect(`${runFlank('Muisca', 2, FEUD_C).panel.ma}/${runFlank('Muisca', 2, FEUD_C).panel.pa}`).toBe('2/1');
    expect(`${runFlank('Muisca', 3, FULL_C).panel.ma}/${runFlank('Muisca', 3, FULL_C).panel.pa}`).toBe('4/2');
    const burmC = runFlank('Burmese', 3, [199, 211, 200, 93]);
    expect(`${burmC.panel.ma}/${burmC.panel.pa}`).toBe('1/1');
    expect(burmC.missingPaddedArmor).toBe(true);
    expect(runFlank('Vietnamese', 2, FEUD_C).panel.hp).toBe(36);
    expect(runFlank('Vietnamese', 3, FULL_C).panel.hp).toBe(42);
    expect(runFlank('Aztecs', 2, FEUD_C).panel.trainTimeSec).toBeCloseTo(30.43, 2);
    expect(runFlank('Aztecs', 3, [199, 211, 200, 212, 93]).panel.trainTimeSec).toBeCloseTo(23.48, 2);
    expect(runFlank('Koreans', 2, FEUD_C).panel.costTotal).toBeCloseTo(57.5, 1);
    expect(runFlank('Portuguese', 2, FEUD_C).panel.costTotal).toBeCloseTo(61, 1);
    expect(runFlank('Mayans', 2, FEUD_C).panel.costTotal).toBeCloseTo(63, 1);
    expect(runFlank('Mayans', 3, FULL_C).panel.costTotal).toBeCloseTo(56, 1);
    expect([0, 1, 2, 3, 4].map((s) => runFlank('Saxons', 2, FEUD_C, s, true).ledger.activeProd.total).join(',')).toBe('19,18,17,17,16');
    expect([0, 1, 2, 3, 4].map((s) => runFlank('Saxons', 2, FEUD_C, s, false).ledger.activeProd.total).join(',')).toBe('14,13,12,12,11');
    const shu = runFlank('Shu', 2, FEUD_C);
    expect(shu.ledger.shuWoodFoodRatioPct).toBe(7);
    expect(shu.ledger.shuWoodFoodPerMin).toBeCloseTo(6.0, 2);
    expect(shu.ledger.shuWoodFoodFarmersBase).toBeCloseTo(4.27, 2);
    expect(shu.ledger.shuWoodFoodFarmersWithSup).toBeCloseTo(4.06, 2);
    expect(shu.ledger.activeProd.resources.find((r) => r.key === 'Food')?.villagers).toBeCloseTo(4.06, 2);

    // P1-1: sim.acc 命中率（无扳指、有扳指、免费扳指鞑靼、无弩手回落保/西）
    expect(runFlank('Chinese', 3, [199, 211, 200, 212, 93]).panel.acc).toBe(85);
    expect(runFlank('Chinese', 3, FULL_C).panel.acc).toBe(100);
    expect(runFlank('Tatars', 3, [199, 211, 200, 212, 93, 437]).panel.acc).toBe(100);
    expect(runFlank('Bulgarians', 3, [199, 211, 200, 212, 93]).panel.acc).toBe(80);
    expect(runFlank('Bulgarians', 3, [199, 211, 200, 212, 93, 437]).panel.acc).toBe(100);
    expect(runFlank('Spanish', 3, [199, 211, 200, 212, 93, 437]).panel.acc).toBe(100);

    // P1-2: 第 4 层通用混编补种必须使用通用 175 食农田（109.90 / 93.65），不随玩家文明漂移
    for (const civ of ['Britons', 'Chinese', 'Teutons', 'Khitans']) {
      const myth = runFlank(civ, 2, FEUD_C).mythRows;
      expect(myth[1]?.reseedWoodPerMin, `${civ} maa+skirm`).toBeCloseTo(109.9, 2);
      expect(myth[2]?.reseedWoodPerMin, `${civ} skirm+spear`).toBeCloseTo(93.65, 2);
    }

    // P1-3: 第 1 层逐资源分工 rounded（默认不列颠封建双场 + 单场城堡）
    const britSplit = (prod: ArabiaFlankComputation['ledger']['prodWithTc']) =>
      ['Food', 'Wood', 'Gold'].map((k) => prod.resources.find((r) => r.key === k)?.rounded ?? 0).join('/');
    expect(britSplit(britF.ledger.prodRangesOnly)).toBe('0/5/10');
    expect(britSplit(britF.ledger.prodWithTc)).toBe('5/5/10');
    const britC1 = computeArabiaFlank({ ranges: 1, tc: true, dtier: 'p50', ctech: [199, 211, 200, 212, 93], etech: [202], stc: 0 }, 'Britons', 3, '1v1', arabiaModels.get('1v1') ?? null, CORE, trees);
    expect(britSplit(britC1.ledger.prodRangesOnly)).toBe('0/3/7');
    expect(britSplit(britC1.ledger.prodWithTc)).toBe('5/3/7');

    // P2-1: 撒克逊 stc=1/3 精确价 66.5 / 59.5
    expect(runFlank('Saxons', 2, FEUD_C, 1).panel.exactCostTotal).toBe(66.5);
    expect(runFlank('Saxons', 2, FEUD_C, 3).panel.exactCostTotal).toBe(59.5);
    expect(runFlank('Saxons', 2, FEUD_C, 2).panel.exactCostTotal).toBeUndefined();

    for (const c of civs) {
      for (const age of AGES) expect(effectiveFarmWoodCost(CORE, c.en, age), `${c.en}@${age}`).toBe(c.en === 'Teutons' ? 36 : 60);
    }
    expect(evaluateFlankFarmReseed(CORE, trees, 'Teutons', 2, 120, new Set([202])).woodPerMin).toBeCloseTo(24.69, 2);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Teutons', 3, 120, new Set([202, 14])).woodPerMin).toBeCloseTo(17.28, 2);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Teutons', 2, 0, new Set([202])).woodPerMin).toBe(0);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Franks', 2, 120, new Set([202])).woodPerMin).toBeCloseTo(41.14, 2);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Franks', 2, 120, new Set([202, 14])).woodPerMin).toBeCloseTo(28.8, 2);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Chinese', 2, 120, new Set([202])).foodPerFarm).toBeCloseTo(192.5, 2);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Chinese', 2, 120, new Set([202, 14])).foodPerFarm).toBeCloseTo(275, 2);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Sicilians', 2, 120, new Set([202, 14])).foodPerFarm).toBeCloseTo(343.75, 2);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Mayans', 2, 120, new Set([202])).status).toBe('pending');
    expect(evaluateFlankFarmReseed(CORE, trees, 'Mayans', 2, 120, new Set([202])).woodPerMin).toBeNull();

    const kSpec = readKhitanPastureSpec(ECO)!;
    expect(kSpec.woodCost).toBe(110);
    expect(kSpec.steadyRateClosed).toBe(false);
    expect(kSpec.ageFood.join(',')).toBe('345,460,690,1035');
    expect(khitanPastureFoodForTechs([202], ECO)).toBe(345);
    expect(khitanPastureFoodForTechs([202, 203, 55, 213], ECO)).toBe(345);
    const kReseed = evaluateFlankFarmReseed(CORE, trees, 'Khitans', 3, 120, new Set([202, 203, 55, 213]));
    expect(kReseed.status).toBe('khitan');
    expect(kReseed.foodPerFarm).toBe(690);
    expect(kReseed.woodPerMin).toBeCloseTo((120 * 110) / 690, 6);
    expect(kReseed.pendingReason).toBeNull();
    expect(kReseed.khitan?.currentFood).toBe(690);
    expect(kReseed.khitan?.steadyRateClosed).toBe(true);
    const kReseedFeudal = evaluateFlankFarmReseed(CORE, trees, 'Khitans', 2, 120, new Set([202]));
    expect(kReseedFeudal.foodPerFarm).toBe(460);
    expect(kReseedFeudal.woodPerMin).toBeCloseTo((120 * 110) / 460, 6);
    expect(evaluateFlankFarmReseed(CORE, trees, 'Khitans', 2, 0, new Set([202])).woodPerMin).toBe(0);
    const flankKh = runFlank('Khitans', 3, FEUD_C, 0, true);
    expect(flankKh.mythRows[0]?.extraNote).toBe('步弓本身耗食为 0，余粮可留作升城。');
    expect(flankKh.mythRows[0]?.reseedWoodPerMin).toBeCloseTo((120 * 110) / 460, 6);
    expect(flankKh.ledger.reseedActive.woodPerMin).toBeCloseTo((120 * 110) / 690, 6);
    const pocketKh = computeArabiaPocket({ buildings: 1, unitId: 38, paidTechs: [], pt: 'p50' }, 'Khitans', 3, '1v1', arabiaModels.get('1v1') ?? null, CORE, trees);
    const pocketFoodSpend = pocketKh.ledger.prodWithTc.resources.find((r) => r.key === 'Food')!.spend!;
    const pocketRatio = pocketKh.ledger.reseed.woodPerMin! / pocketFoodSpend;
    expect(flankKh.ledger.reseedActive.woodPerMin! / flankKh.ledger.activeFoodSpend).toBeCloseTo(pocketRatio, 6);
    const khMatrixRow = buildArabiaFlankMatrix56(CORE, trees).find((r) => r.civEn === 'Khitans')!;
    expect(khMatrixRow.cols[2]).toContain('牧场代田');
    expect(khMatrixRow.cols[2]).not.toContain('牧场未闭环');
    const khCmpRow = buildArabiaFlankComparisonModel({ core: CORE, trees, evidenceByCiv: new Map() }).rows.find((r) => r.civEn === 'Khitans')!;
    expect(khCmpRow.groupKeys).not.toContain('reseed-limited');
    expect((khCmpRow.sideBadges ?? []).some((b) => b.label === '牧场代田' && b.detail && !b.detail.includes('未闭环'))).toBe(true);
  });
});

describe('37 highlights, Muisca B/C accuracy, Malians/Khmer scope & 56-civ tiers (issue 2673)', () => {
  it('enforces 37 highlights (11/10/16), 28 civs, Muisca/Malians/Khmer facts & A1-A5 (20/10/12/12/2)', () => {
    const topic = getTopicContent('arabia', 'flank-archer')!;
    const counts: Record<string, number> = { A: 0, B: 0, C: 0 };
    const uniq = new Set<string>();
    for (const h of topic.highlights) {
      counts[h.column] = (counts[h.column] ?? 0) + 1;
      uniq.add(h.civ);
    }
    expect(`${counts.A}/${counts.B}/${counts.C}`).toBe('11/10/16');
    expect(topic.highlights.length).toBe(37);
    expect(uniq.size).toBe(28);

    const bByCiv = new Map(topic.highlights.filter((h) => h.column === 'B').map((h) => [h.civ, h]));
    expect(bByCiv.get('Malians')?.summary).toContain('缺护腕');
    for (const civ of ['Mongols', 'Muisca', 'Poles']) expect(bByCiv.get(civ)?.summary, civ).toContain('缺射手锁甲');
    const muiscaB = bByCiv.get('Muisca')!;
    expect(muiscaB.summary).not.toContain('远甲加成');
    expect(muiscaB.condition).not.toContain('远甲加成');
    expect(muiscaB.summary).toContain('近战护甲');
    expect(muiscaB.summary).toContain('近甲 5 / 远甲 2');

    const cList = topic.highlights.filter((h) => h.column === 'C');
    const muiscaC = cList.find((h) => h.civ === 'Muisca')!;
    expect(muiscaC.summary).toContain('50%');
    expect(muiscaC.summary).toContain('800 食 100 金');
    expect(muiscaC.summary).not.toContain('返还');
    expect(muiscaC.uncalculatedReason).not.toContain('返还');
    expect(muiscaC.participates).toBe('reference-only');

    const armorSeq = (civ: string): string => ([
      [4, 2 as const, [211]], [24, 3 as const, [211, 212]], [492, 4 as const, [211, 212, 219]],
    ] as const).map(([uid, age, tks]) => {
      const avail = tks.filter((t) => CORE.techById[t]?.civs.includes(civ) && (trees.t[civ] ?? []).some((b) => b[3].some((c) => c[2] === 't' && c[3] === t && c[4] === 1)));
      const s = simulate(SIM_CTX, CORE.unitById[uid]!, civ, age, new Set(avail), new Set());
      return `${s.ma}/${s.pa}`;
    }).join(',');
    expect(armorSeq('Muisca')).toBe('2/1,4/2,5/2');
    expect(armorSeq('Mongols')).toBe('1/1,2/2,2/2');
    expect(armorSeq('Poles')).toBe('1/1,2/2,2/2');

    const muiscaQ = quoteSimTechPrice(CORE.techById[102]!, 'Muisca', 2);
    expect(muiscaQ.state).toBe('discounted');
    expect(muiscaQ.cost?.Food).toBe(800);
    expect(muiscaQ.cost?.Gold).toBe(100);
    expect(muiscaQ.baseCost.Gold).toBe(200);

    for (const q of ['中国', '日本', '马里', '高棉', '吴', '魏', '图皮', '穆伊斯卡', '蜀']) {
      const hits = cList.filter((h) => {
        const c = civs.find((x) => x.en === h.civ)!;
        return `${c.zh} ${c.en} ${c.py ?? ''} ${c.pyi ?? ''} ${h.summary} ${h.condition} ${h.evidenceRef.sourceLabel}`.toLowerCase().includes(q.toLowerCase());
      });
      expect(hits.length, q).toBe(1);
    }
    expect(cList.find((h) => h.civ === 'Malians')?.uncalculatedReason).toContain('建筑省木');
    expect(cList.find((h) => h.civ === 'Khmer')?.uncalculatedReason).toContain('免建筑前置');
    const prodF = (civ: string) => calculateProduction({ core: CORE, trees }, {
      civ, age: 2, walk: 3, farm: 1, techs: [202],
      rows: [{ unit: 4, building: 87, count: '2' }, { unit: 83, building: 109, count: '1' }],
    });
    expect(prodF('Chinese').resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(17.7432, 3);
    expect(prodF('Malians').resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(19.5175, 3);
    expect(prodF('Malians').resources.find((r) => r.key === 'Gold')?.rounded).toBe(8);
    expect(prodF('Chinese').resources.find((r) => r.key === 'Food')?.income).toBeCloseTo(28.0795, 3);
    expect(prodF('Khmer').resources.find((r) => r.key === 'Food')?.income).toBeCloseTo(30.21, 3);
    expect(prodF('Khmer').resources.find((r) => r.key === 'Food')?.rounded).toBe(4);

    const rows = buildArabiaFlankMatrix56(CORE, trees);
    expect(rows.length).toBe(56);
    const tc: Record<string, number> = { A1: 0, A2: 0, A3: 0, A4: 0, A5: 0 };
    for (const r of rows) {
      tc[r.tier] = (tc[r.tier] ?? 0) + 1;
      expect(buildArabiaFlankRowEvidence(r).dataBasis.length).toBeGreaterThan(20);
    }
    expect(`${tc.A1}/${tc.A2}/${tc.A3}/${tc.A4}/${tc.A5}`).toBe('20/10/12/12/2');
    expect(rows.filter((r) => r.tier === 'A5').map((r) => r.civEn).join(',')).toBe('Bulgarians,Spanish');
  });
});

describe('cross-tool deep links & F1-F5 live 2D duel verification (issue 2673)', () => {
  it('validates 448 production links, 224 sandbox links & F1-F5 runSim2d/batch metrics', () => {
    let prodChecks = 0;
    for (const c of civs) {
      for (const age of AGES) {
        for (const ranges of [1, 2] as const) {
          for (const tc of [true, false]) {
            const out = computeArabiaFlank({ ranges, tc, dtier: 'p50', ctech: [], etech: [202], stc: c.en === 'Saxons' ? 2 : 0 }, c.en, age, '1v1', arabiaModels.get('1v1') ?? null, CORE, trees);
            const href = out.links.production.href!;
            expect(out.links.production.note).not.toContain('火药队列');
            const dec = decodeProduction(href.slice(href.indexOf('?')));
            expect(dec.errors.length, `${c.en}@${age}:${ranges}:${tc}`).toBe(0);
            expect(calculateProduction({ core: CORE, trees }, dec.config).errors.length, `${c.en}@${age}:${ranges}:${tc}`).toBe(0);
            if (age === 3 && (c.en === 'Bulgarians' || c.en === 'Spanish')) {
              expect(new URLSearchParams(href.slice(href.indexOf('?') + 1)).get('rows') ?? '').toContain(`4:87:${ranges}`);
              expect(out.links.production.note).toContain('无弩手');
            }
            prodChecks += 1;
          }
        }
      }
    }
    expect(prodChecks).toBe(448);

    let sbChecks = 0;
    for (const c of civs) {
      for (const sz of SIZES) {
        const href = runFlank(c.en, 2, [], 0, true, sz).links.sandbox.href!;
        expect(href).not.toContain('v=1');
        const sb = decodeCustomBuildQuery(new URLSearchParams(href.slice(href.indexOf('?') + 1)), SANDBOX_RULES_FOR);
        expect(sb.hasPlanKeys, `${c.en}:${sz}`).toBe(false);
        expect(sb.mapRequestError, `${c.en}:${sz}`).toBeNull();
        sbChecks += 1;
      }
    }
    expect(sbChecks).toBe(224);

    expect(ARABIA_FLANK_DUEL_CASES.length).toBe(5);
    const runCase = (href: string, flipKite = false) => {
      const dec = decodeMixedDuel(new URLSearchParams(href.slice(href.indexOf('?') + 1)));
      expect(dec.errors.length).toBe(0);
      const sideA = resolveMixedSide(SIM_CTX, CORE, dec.input.a, 'a');
      const sideB = resolveMixedSide(SIM_CTX, CORE, dec.input.b, 'b');
      expect(analyzeMixedTechIssues(CORE, dec.input.a, sideA).inapplicable.length).toBe(0);
      expect(analyzeMixedTechIssues(CORE, dec.input.a, sideA).conditional.length).toBe(0);
      expect(analyzeMixedTechIssues(CORE, dec.input.b, sideB).inapplicable.length).toBe(0);
      expect(analyzeMixedTechIssues(CORE, dec.input.b, sideB).conditional.length).toBe(0);
      const aRows = sideA.rows.map((r, i) => buildSim2dRowInput(r.resolved!, Number(dec.input.a.rows[i]!.qty)));
      const bRows = sideB.rows.map((r, i) => buildSim2dRowInput(r.resolved!, Number(dec.input.b.rows[i]!.qty)));
      const kite = { a: flipKite ? false : Boolean(dec.input.a.kite), b: Boolean(dec.input.b.kite) };
      const single = runSim2d({ a: aRows, b: bRows, options: { seed: 188329, kite } });
      const batch = runSim2dBatch({ a: aRows, b: bRows, baseSeed: 188329, runs: 10, options: { kite } });
      if (single.status !== 'ok' || batch.status !== 'ok') throw new Error('sim2d fallback');
      return { s: single.summary, b: batch.batch };
    };
    const f1 = runCase(ARABIA_FLANK_DUEL_CASES[0]!.href()!);
    expect(f1.s.winner).toBe('a');
    expect(Number(f1.s.duration.toFixed(2))).toBe(39.55);
    const f2 = runCase(ARABIA_FLANK_DUEL_CASES[1]!.href()!);
    expect(f2.s.winner).toBe('a');
    expect(Number(f2.s.duration.toFixed(2))).toBe(33.55);
    expect(f2.s.a.rows.reduce((acc, r) => acc + r.alive, 0)).toBe(10);
    expect(Number(f2.b.duration.mean.toFixed(2))).toBe(33.12);
    const f2Off = runCase(ARABIA_FLANK_DUEL_CASES[1]!.href()!, true);
    expect(f2Off.s.winner).toBe('b');
    expect(Number(f2Off.s.duration.toFixed(2))).toBe(21.15);
    const f3 = runCase(ARABIA_FLANK_DUEL_CASES[2]!.href()!);
    expect(f3.s.winner).toBe('a');
    expect(Number(f3.s.duration.toFixed(2))).toBe(19.4);
    const f4 = runCase(ARABIA_FLANK_DUEL_CASES[3]!.href()!);
    expect(f4.s.winner).toBe('a');
    expect(Number(f4.s.duration.toFixed(2))).toBe(33.9);
    const f5 = runCase(ARABIA_FLANK_DUEL_CASES[4]!.href()!);
    expect(f5.s.winner).toBe('a');
    expect(Number(f5.s.duration.toFixed(2))).toBe(25.25);
    expect(Number(f5.b.duration.mean.toFixed(2))).toBe(27.95);
  });

  it('exposes feudalRof (Ethiopians 1.70s) and locks 6/7/14 volley counts with 5-tile flight (issue 2682)', () => {
    const matrix = buildArabiaFlankMatrix56(CORE, trees);
    const eth = matrix.find((r) => r.civEn === 'Ethiopians')!;
    expect(eth.feudalRof).toBeCloseTo(1.7, 2);
    const br = computeArabiaFlank(
      { ranges: 2, tc: true, dtier: 'p50', ctech: [199, 211], etech: [202], stc: 0 },
      'Britons', 2, '1v1', arabiaModels.get('1v1') ?? null, CORE, trees,
    );
    expect(br.panel.volleyVsLoomVil.map((v) => v.count)).toEqual([6, 7, 14]);
    expect(br.panel.volleyVsLoomVil.map((v) => v.volleys)).toEqual([3, 2, 1]);
    expect(br.panel.volleyVsLoomVil[0]!.flightTimeSec).toBeCloseTo(5 / 7, 4);
  });

  it.each([
    ['Britons', 2, [], '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · 无马轭）'],
    ['Burmese', 2, [202], '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · 无马轭）'],
    ['Franks', 2, [14], '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · 含免费马轭）'],
    ['Franks', 3, [14], '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · 含免费马轭）'],
    ['Khitans', 2, [], '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · 契丹牧场）'],
    ['Vikings', 2, [213], '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · 无马轭 · 含免费独轮推车）'],
    ['Bohemians', 2, [55, 278], '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · 无马轭 · 含免费金矿开采）'],
  ] as const)('formats tier-4 myth heading for %s age %d', (civ, age, ids, expected) => {
    const res = runFlank(civ, age, age === 2 ? FEUD_C : FULL_C);
    expect(res.mythFreeEcoTechIds).toEqual(ids);
    const heading = formatFlankMythHeading(res.civ, res.mythFreeEcoTechIds);
    expect(heading).toBe(expected);
    expect(heading).not.toContain('含免费双刃斧');
    expect(heading).not.toContain('独轮手推车');
    expect(heading).not.toContain('石矿开采');
    if (civ === 'Khitans') expect(heading).not.toContain('无马轭');
  });
});
