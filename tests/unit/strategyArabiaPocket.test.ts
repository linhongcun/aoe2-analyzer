/**
 * 阿拉伯第 4 专题「中路斥候与骑兵支援」全量领域、路由、深链、P1–P5 真实 2D 引擎与坏参保留单测（issue 2674）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction, calculateProduction } from '../../src/domain/production';
import { gatherModel } from '../../src/domain/realCost';
import { runSim2d, runSim2dBatch } from '../../src/domain/sim2d';
import { makeSimContext } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { analyzeMixedTechIssues } from '../../src/features/duel/logic/mixedInvalidTechs';
import { buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import {
  autoFreePocketMilitaryTechs,
  computeArabiaPocket,
  createDefaultArabiaPocketState,
  encodeArabiaPocketQuery,
  getPocketBuildingId,
  getPocketUnitOptions,
  parseArabiaPocketQuery,
  patchArabiaPocketShared,
  patchArabiaPocketSize,
  POCKET_BAD_PARAM_MSG,
  quoteUnitUpgradeCost,
  sanitizePocketInvalidFields,
} from '../../src/domain/strategyArabiaPocket';
import {
  ARABIA_POCKET_DUEL_CASES,
  buildArabiaPocketMatrix56,
  buildArabiaPocketRowEvidence,
  classifyPocketTier,
} from '../../src/domain/strategyArabiaPocketMatrix';
import { buildStrategyMapsLink, buildStrategyProductionMultiLink } from '../../src/domain/strategyDeepLinks';
import { buildStrategyHref, parseStrategyBaseParams, resolveStrategyDefaultSize, STRATEGY_COMMON_QUERY_KEYS, STRATEGY_MAP_REGISTRY } from '../../src/domain/strategyRoute';
import { getTopicContent } from '../../src/data/mapStrategies';
import { resolveHighlightEvidence } from '../../src/domain/strategyEvidence';
import { SANDBOX_CUSTOM_TARGET_KEYS } from '../../src/features/builds/sandboxLegacyKeys';
import { techUsableInAge } from '../../src/domain/strategyMatrixHelpers';
import { trees } from './helpers';

const mapModelList = (JSON.parse(readFileSync('data/game/mapModels.json', 'utf8')) as { maps: readonly MapPhysicalModel[] }).maps;
const getModel = (mapId: string, size: MapMatchSize) => mapModelList.find((m) => m.mapId === mapId && m.matchSize === size) ?? null;

describe('strategyArabiaPocket routing, defaultSize=4v4 & free tech union (issue 2674)', () => {
  it('keeps STRATEGY_COMMON_QUERY_KEYS at 6 and resolves topic-level defaultSize=4v4 only for pocket-cavalry', () => {
    expect(STRATEGY_COMMON_QUERY_KEYS).toEqual(['map', 'topic', 'size', 'civ', 'opp', 'age']);
    expect(STRATEGY_MAP_REGISTRY.find((r) => r.mapId === 'arabia')!.defaultSize).toBe('1v1');
    expect(resolveStrategyDefaultSize('arabia', 'pocket-cavalry')).toBe('4v4');
    expect(resolveStrategyDefaultSize('arabia', 'flank-archer')).toBe('1v1');
    expect(resolveStrategyDefaultSize('arabia', 'hill-control')).toBe('1v1');
    expect(resolveStrategyDefaultSize('black-forest', 'chokepoint')).toBe('4v4');

    expect(parseStrategyBaseParams(new URLSearchParams('map=arabia&topic=pocket-cavalry')).state.size).toBe('4v4');
    expect(buildStrategyHref({ map: 'arabia', topic: 'pocket-cavalry', size: '4v4' })).toBe('/strategy?map=arabia&topic=pocket-cavalry');
    for (const sz of ['1v1', '2v2', '3v3'] as const) {
      expect(buildStrategyHref({ map: 'arabia', topic: 'pocket-cavalry', size: sz })).toBe(`/strategy?map=arabia&topic=pocket-cavalry&size=${sz}`);
    }
    expect(buildStrategyHref({ map: 'arabia', topic: 'flank-archer', size: '4v4', civ: 'Magyars', age: 2 }))
      .toBe('/strategy?map=arabia&topic=flank-archer&size=4v4&civ=Magyars&age=2');
  });

  it('merges auto-free military techs (Magyars 67/68), handles mt=none & idempotent mt=67, and preserves bad params', () => {
    const m4 = getModel('arabia', '4v4');
    const magDef = createDefaultArabiaPocketState(CORE, trees, 'Magyars', 2);
    expect(magDef.paidTechs).toEqual([]);
    expect(autoFreePocketMilitaryTechs(CORE, trees, 'Magyars', 2)).toEqual([67]);

    const magCalc = computeArabiaPocket(magDef, 'Magyars', 2, '4v4', m4, CORE, trees);
    expect([magCalc.panel.hp, magCalc.panel.atk, magCalc.panel.ma, magCalc.panel.pa, magCalc.panel.cost.Food]).toEqual([45, 6, 0, 2, 68]);
    expect(magCalc.ledger.oneTimeItems).toEqual([]);

    const explicitFree = parseArabiaPocketQuery(new URLSearchParams('mt=67'), CORE, trees, 'Magyars', 2);
    expect(explicitFree.invalidFields).toEqual([]);
    expect(explicitFree.state.paidTechs).toEqual([]);
    expect(encodeArabiaPocketQuery(explicitFree.state, CORE, trees, 'Magyars', 2).mt).toBeUndefined();

    const castleNone = parseArabiaPocketQuery(new URLSearchParams('mt=none'), CORE, trees, 'Magyars', 3);
    expect(castleNone.invalidFields).toEqual([]);
    expect(encodeArabiaPocketQuery(castleNone.state, CORE, trees, 'Magyars', 3).mt).toBe('none');
    const magCastle = computeArabiaPocket(castleNone.state, 'Magyars', 3, '4v4', m4, CORE, trees);
    expect([magCastle.panel.atk, magCastle.autoFreeTechs]).toEqual([12, [67, 68]]);
    expect(magCastle.ledger.oneTimeItems).toEqual([]);

    // Switching civ away from Magyars clears free 67 cleanly (Franks & Dravidians attack=5)
    const franks = computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Franks', 2), 'Franks', 2, '4v4', m4, CORE, trees);
    const drav = computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Dravidians', 2), 'Dravidians', 2, '4v4', m4, CORE, trees);
    expect([franks.panel.atk, drav.panel.atk]).toEqual([5, 5]);

    // patchSharedUrl & patchSizeUrl preserve invalid/unknown/opp params and redact internal names
    const badSp = new URLSearchParams('map=arabia&topic=pocket-cavalry&size=bad&raider=999&opp=Britons');
    const patchedCiv = patchArabiaPocketShared(badSp, { civ: 'Franks' }, 'Magyars', 2, CORE, trees);
    expect(patchedCiv.nextSp.get('size')).toBe('bad');
    expect(patchedCiv.nextSp.get('raider')).toBe('999');
    expect(patchedCiv.nextSp.get('opp')).toBe('Britons');
    expect(patchedCiv.nextSp.get('civ')).toBe('Franks');
    const patchedSize = patchArabiaPocketSize(badSp, '3v3');
    expect(patchedSize.nextSp.get('size')).toBe('3v3');
    expect(patchedSize.nextSp.get('raider')).toBe('999');
    const parsedBad = parseArabiaPocketQuery(badSp, CORE, trees, 'Magyars', 2);
    expect(parsedBad.invalidFields.every((f) => f.reason === POCKET_BAD_PARAM_MSG)).toBe(true);
    const sanitized = sanitizePocketInvalidFields([
      { param: 'size', label: '对局规模', reason: '规模「bad」无效。' },
      { param: 'opp', label: '对手文明', reason: '中路斥候与骑兵支援为单方战略，不支持对手文明参数。' },
    ]);
    expect(sanitized[0]!.reason).toBe(POCKET_BAD_PARAM_MSG);
    expect(sanitized[1]!.reason).toContain('不支持对手文明参数');
  });

  it('parses omitted private params cleanly across all 448 civ×age×size combos', () => {
    const sizes: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
    let count = 0;
    for (const c of civs) {
      for (const age of [2, 3] as const) {
        for (const sz of sizes) {
          const parsed = parseArabiaPocketQuery(new URLSearchParams(`map=arabia&topic=pocket-cavalry&size=${sz}&civ=${c.en}&age=${age}`), CORE, trees, c.en, age);
          expect(parsed.invalidFields, `${c.en}@${age}:${sz}`).toEqual([]);
          count += 1;
        }
      }
    }
    expect(count).toBe(448);
  });
});

describe('strategyArabiaPocket DE 188329 calibrations, 4-size routes & 56-civ partition', () => {
  it('classifies all 56 civs into mutually exclusive B1-B5 and exact missing tech sets', () => {
    const counts = { B1: 0, B2: 0, B3: 0, B4: 0, B5: 0 };
    const missBl: string[] = [];
    const missHusb: string[] = [];
    const missIron: string[] = [];
    const missChain: string[] = [];
    const missSquires: string[] = [];
    for (const c of civs) {
      const t = classifyPocketTier(CORE, trees, c.en);
      counts[t] += 1;
      if (t !== 'B5') {
        if (!techUsableInAge(CORE, trees, c.en, 435, 3)) missBl.push(c.en);
        if (!techUsableInAge(CORE, trees, c.en, 39, 3)) missHusb.push(c.en);
        if (!techUsableInAge(CORE, trees, c.en, 68, 3)) missIron.push(c.en);
        if (!techUsableInAge(CORE, trees, c.en, 82, 3)) missChain.push(c.en);
      } else {
        if (!techUsableInAge(CORE, trees, c.en, 215, 3)) missSquires.push(c.en);
      }
    }
    expect(counts).toEqual({ B1: 29, B2: 2, B3: 10, B4: 9, B5: 6 });
    expect(missBl).toHaveLength(13);
    expect(missHusb.sort()).toEqual(['Cumans', 'Teutons', 'Vikings']);
    expect(missIron).toEqual(['Shu']);
    expect(missChain).toEqual(['Malay']);
    expect(missSquires).toEqual(['Mapuche']);
  });

  it('locks exact 4-tier Arabia spatialRoutes and handles missing routes without pooled fallback', () => {
    const mag = createDefaultArabiaPocketState(CORE, trees, 'Chinese', 2);
    const r4 = computeArabiaPocket(mag, 'Chinese', 2, '4v4', getModel('arabia', '4v4'), CORE, trees).mapMetrics;
    expect([r4.primaryRoute.tiles, r4.secondaryRoute?.tiles, r4.enemyPocketTiles]).toEqual([59.51, 117.49, 153.66]);
    expect(r4.primaryRoute.travelSec).toBeCloseTo(38.39, 2);
    expect(r4.secondaryRoute?.travelSec).toBeCloseTo(75.80, 2);

    const r3 = computeArabiaPocket(mag, 'Chinese', 2, '3v3', getModel('arabia', '3v3'), CORE, trees).mapMetrics;
    expect([r3.primaryRoute.tiles, r3.secondaryRoute?.tiles, r3.enemyPocketTiles]).toEqual([70.80, 126.34, 147.87]);
    expect(r3.primaryRoute.travelSec).toBeCloseTo(45.68, 2);
    expect(r3.secondaryRoute?.travelSec).toBeCloseTo(81.51, 2);

    const r2 = computeArabiaPocket(mag, 'Chinese', 2, '2v2', getModel('arabia', '2v2'), CORE, trees).mapMetrics;
    expect([r2.primaryRoute.tiles, r2.secondaryRoute?.tiles, r2.enemyPocketTiles]).toEqual([82.62, 82.38, null]);

    const r1 = computeArabiaPocket(mag, 'Chinese', 2, '1v1', getModel('arabia', '1v1'), CORE, trees).mapMetrics;
    expect([r1.primaryRoute.tiles, r1.secondaryRoute, r1.enemyPocketTiles]).toEqual([73.66, null, null]);
    expect(r1.primaryRoute.travelSec).toBeCloseTo(47.52, 2);

    const missing = computeArabiaPocket(mag, 'Chinese', 2, '4v4', null, CORE, trees).mapMetrics;
    expect([missing.primaryRoute.tiles, missing.primaryRoute.travelSec, missing.secondaryRoute?.travelSec]).toEqual([null, null, null]);
  });

  it('locks all 6 DE 188329 domain calibrations and key civ anchors', () => {
    const m4 = getModel('arabia', '4v4');
    const calcOf = (civ: string, age: 2 | 3, unitOverride?: number) => {
      const def = createDefaultArabiaPocketState(CORE, trees, civ, age);
      return computeArabiaPocket(unitOverride ? { ...def, unitId: unitOverride } : def, civ, age, '4v4', m4, CORE, trees);
    };

    // 1. South American 4 civs (2588/1402/2552, Tupi 45F 60G & 75F 175G, Mapuche 65 HP / 1.10)
    for (const civ of ['Incas', 'Mapuche', 'Muisca', 'Tupi']) {
      const f = calcOf(civ, 2);
      expect(f.panel.unitId).toBe(2588);
      expect(f.panel.alerts.some((a) => a.tone === 'danger' && a.text.includes(civ === 'Tupi' ? '45 食、60 金' : '90 食、60 金'))).toBe(true);
    }
    expect(quoteUnitUpgradeCost(CORE, 'Tupi', 2588)?.cost).toEqual({ Food: 45, Gold: 60 });
    expect(quoteUnitUpgradeCost(CORE, 'Tupi', 2552)?.cost).toEqual({ Food: 75, Gold: 175 });
    expect(quoteUnitUpgradeCost(CORE, 'Incas', 2588)?.cost).toEqual({ Food: 90, Gold: 60 });
    const mapucheC = calcOf('Mapuche', 3);
    expect([mapucheC.panel.unitId, mapucheC.panel.hp, mapucheC.panel.spd]).toEqual([2552, 65, 1.1]);
    expect(quoteUnitUpgradeCost(CORE, 'Aztecs', 753)).toMatchObject({ techId: 384, cost: { Food: 200, Gold: 200 }, timeSec: 50 });

    // 2. Dravidians has Husbandry 39 -> 0.99 speed, 250 HP
    const drav = calcOf('Dravidians', 3);
    expect(drav.effectiveTechs).toContain(39);
    expect(drav.panel.hp).toBe(250);
    expect(drav.panel.spd).toBeCloseTo(0.99, 6);
    expect(drav.mapMetrics.primaryRoute.travelSec).toBeCloseTo(60.11, 2);

    // 3. Wei 1944 exact 92 HP
    const wei = calcOf('Wei', 3);
    expect([wei.panel.unitId, wei.panel.hp, wei.panel.atk]).toEqual([1944, 92, 13]);
    expect([calcOf('Wu', 3).panel.hp, calcOf('Shu', 3).panel.hp, calcOf('Shu', 3).panel.atk]).toEqual([80, 60, 12]);

    // 4. Khitans +15% scout only (26.09s, 2.0 ROF), steppe lancer 24s/13 atk/60 HP, pasture 110W 460/690F
    const khFDef = createDefaultArabiaPocketState(CORE, trees, 'Khitans', 2);
    const khF = computeArabiaPocket({ ...khFDef, paidTechs: [67] }, 'Khitans', 2, '4v4', m4, CORE, trees);
    expect(khF.panel.trainTimeSec).toBeCloseTo(26.09, 2);
    expect([khF.panel.atk, khF.panel.rof]).toEqual([7, 2.0]);
    expect([khF.ledger.reseed.status, khF.ledger.reseed.woodCost, khF.ledger.reseed.foodPerPatch]).toEqual(['khitan', 110, 460]);
    const khC = calcOf('Khitans', 3);
    expect([khC.panel.unitId, khC.panel.hp, khC.panel.atk, khC.panel.trainTimeSec, khC.panel.rof]).toEqual([1370, 60, 13, 24, 2]);
    expect([khC.ledger.reseed.foodPerPatch, khC.ledger.ecoTechs.includes(14), khC.ledger.ecoTechs.includes(13)]).toEqual([690, false, false]);

    // 5. Hindustanis 329 ROF 1.6667s
    expect(calcOf('Hindustanis', 3).panel.rof).toBeCloseTo(1.6667, 4);

    // 6. Cumans 1.6275 / 1.488375
    expect(calcOf('Cumans', 2).panel.spd).toBeCloseTo(1.6275, 6);
    const cumC = calcOf('Cumans', 3);
    expect(cumC.panel.spd).toBeCloseTo(1.488375, 6);
    expect(cumC.mapMetrics.primaryRoute.travelSec).toBeCloseTo(39.98, 2);

    // Other locked anchors: Huns production line seconds=25 (not bt=30), Jurchens ROF 1.6, Teutons 5 ma / 44.08s, Gurjaras 33.81s, Varangians 75/130 HP, Burgundians 283
    expect(calcOf('Huns', 3).panel.trainTimeSec).toBeCloseTo(25, 2);
    expect(calcOf('Jurchens', 3).panel.rof).toBeCloseTo(1.6, 4);
    const teu = calcOf('Teutons', 3);
    expect([teu.panel.ma, teu.panel.spd]).toEqual([5, 1.35]);
    expect(teu.mapMetrics.primaryRoute.travelSec).toBeCloseTo(44.08, 2);
    expect(calcOf('Gurjaras', 3).mapMetrics.primaryRoute.travelSec).toBeCloseTo(33.81, 2);
    const gurCamel = calcOf('Gurjaras', 3, 329);
    expect(gurCamel.panel.unitId).toBe(329);
    expect(gurCamel.panel.alerts.some((a) => a.text.includes('护盾可挡'))).toBe(false);
    expect(calcOf('Gurjaras', 3, 1751).panel.alerts.some((a) => a.text.includes('护盾可挡 5 枚投射物'))).toBe(true);
    for (const civ of ['Bengalis', 'Dravidians'] as const) {
      expect(calcOf(civ, 3, 1132).panel.alerts.some((a) => a.text.includes('可切换轻型骑兵'))).toBe(true);
      expect(calcOf(civ, 3, 546).panel.alerts.some((a) => a.text.includes('可切换轻型骑兵'))).toBe(false);
    }

    // P1-1: cross-age evidence uses each object effective age consistently
    const pocketHl = getTopicContent('arabia', 'pocket-cavalry')!.highlights;
    const berbersEv = resolveHighlightEvidence(pocketHl.find((h) => h.civ === 'Berbers' && h.column === 'B')!, CORE, trees, 2, null);
    expect(berbersEv.dataBasis).toContain('51 食 / 64 金');
    expect(berbersEv.dataBasis).not.toContain('60 食 / 75 金');
    const incasEv = resolveHighlightEvidence(pocketHl.find((h) => h.civ === 'Incas' && h.column === 'C')!, CORE, trees, 2, null);
    expect(incasEv.dataBasis).toContain('蔷琵步兵（封建时代）');
    expect(incasEv.dataBasis).toContain('40 食 / 25 金');
    expect(incasEv.dataBasis).toContain('蔷琵战士（城堡时代）');
    expect(incasEv.dataBasis).toContain('37.5 食 / 25 金');
    const varF = computeArabiaPocket({ ...createDefaultArabiaPocketState(CORE, trees, 'Varangians', 2), paidTechs: [435] }, 'Varangians', 2, '4v4', m4, CORE, trees);
    expect([varF.panel.hp, calcOf('Varangians', 3).panel.hp]).toEqual([75, 130]);
    expect(quoteUnitUpgradeCost(CORE, 'Burgundians', 283)).toMatchObject({ cost: { Food: 150, Gold: 150 }, timeSec: 80 });
  });
});

describe('strategyArabiaPocket 4-layer supply, deep-links, matrix56 & P1-P5 real sim2d', () => {
  it('locks 4-layer supply anchors, 1-decimal lumberjack equiv, Teutons 36W, Sicilians +125% and Mayans pending', () => {
    const m4 = getModel('arabia', '4v4');
    const woodRate = gatherModel(2, 'Magyars', { techIds: new Set([202]) }).rate.wood * 60;
    expect(woodRate).toBeCloseTo(20.784604, 5);

    const mag = computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Magyars', 2), 'Magyars', 2, '4v4', m4, CORE, trees);
    expect([mag.ledger.prodMilitaryOnly.total, mag.ledger.prodWithTc.total]).toEqual([5, 10]);
    expect(mag.ledger.reseed.lumberjacks).toBeCloseTo(4.2229, 3);
    expect(Number(mag.ledger.reseed.lumberjacks!.toFixed(1))).toBe(4.2);

    const frk = computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Franks', 2), 'Franks', 2, '4v4', m4, CORE, trees);
    expect([frk.ledger.prodWithTc.total, frk.ledger.reseed.foodPerPatch]).toEqual([10, 250]);
    expect(Number(frk.ledger.reseed.lumberjacks!.toFixed(1))).toBe(3.2);

    expect(computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Huns', 2), 'Huns', 2, '4v4', m4, CORE, trees).ledger.prodWithTc.total).toBe(12);
    expect(computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Khitans', 2), 'Khitans', 2, '4v4', m4, CORE, trees).ledger.prodWithTc.total).toBe(11);
    expect(computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Slavs', 2), 'Slavs', 2, '4v4', m4, CORE, trees).ledger.prodWithTc.total).toBe(9);

    for (const [civ, expTotal] of [['Chinese', 29], ['Franks', 29], ['Berbers', 25], ['Portuguese', 26], ['Huns', 34], ['Wei', 30]] as const) {
      expect(computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, civ, 3), civ, 3, '4v4', m4, CORE, trees).ledger.prodWithTc.total, civ).toBe(expTotal);
    }

    expect(computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Teutons', 3), 'Teutons', 3, '4v4', m4, CORE, trees).ledger.reseed.woodCost).toBe(36);
    expect(computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Sicilians', 3), 'Sicilians', 3, '4v4', m4, CORE, trees).ledger.reseed.foodPerPatch).toBe(625);
    expect(computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, 'Mayans', 2), 'Mayans', 2, '4v4', m4, CORE, trees).ledger.reseed.status).toBe('pending');
    expect(mag.ledger.fixedDivisionRows.map((r) => r.totalVillagers)).toEqual([10, 19, 20, 18]);
  });

  it('verifies 3-arg maps link, all 242 production round-trips (incl. Mayan negative guard) & 224 sandbox links', () => {
    expect(buildStrategyMapsLink('arabia', '1v1', 'pocket-cavalry').href).toBe('/maps?map=arabia');
    expect(buildStrategyMapsLink('arabia', '2v2', 'pocket-cavalry').href).toBe('/maps?map=arabia&size=2v2');
    expect(buildStrategyMapsLink('arabia', '3v3', 'pocket-cavalry').href).toBe('/maps?map=arabia&size=3v3');
    expect(buildStrategyMapsLink('arabia', '4v4', 'pocket-cavalry').href).toBe('/maps?map=arabia&size=4v4');

    const m4 = getModel('arabia', '4v4');
    let prodChecks = 0;
    for (const c of civs) {
      for (const age of [2, 3] as const) {
        for (const uid of getPocketUnitOptions(CORE, trees, c.en, age)) {
          for (const bldg of [1, 2] as const) {
            const calc = computeArabiaPocket({ buildings: bldg, unitId: uid, paidTechs: [], pt: 'p50' }, c.en, age, '4v4', m4, CORE, trees);
            const href = calc.links.production.href;
            expect(href, `${c.en}@${age}:u${uid}:b${bldg}`).toBeTruthy();
            const sp = new URLSearchParams(href!.split('?')[1]);
            const dec = decodeProduction(sp.toString());
            expect(dec.errors, `${c.en}@${age}:u${uid}:b${bldg}`).toEqual([]);
            expect(dec.config.rows).toHaveLength(2);
            expect(calculateProduction({ core: CORE, trees }, dec.config).lines).toHaveLength(2);
            prodChecks += 1;
          }
        }
      }
      // 4 South American un-upgraded 2550 contrast
      if (['Incas', 'Mapuche', 'Muisca', 'Tupi'].includes(c.en)) {
        for (const bldg of [1, 2] as const) {
          const r = buildStrategyProductionMultiLink(CORE, trees, c.en, 2, [{ unit: 2550, building: 12, count: bldg }, { unit: 83, building: 109, count: 1 }], [202]);
          expect(r.href).toBeTruthy();
          const dec = decodeProduction(r.href!.split('?')[1]!);
          expect(dec.errors).toEqual([]);
          expect(dec.config.rows).toHaveLength(2);
          prodChecks += 1;
        }
      }
    }
    expect(prodChecks).toBe(242);

    // Negative guard: Mayans requesting knight 38 must NOT emit a villager-only production link
    const negCalc = computeArabiaPocket({ buildings: 1, unitId: 38, paidTechs: [], pt: 'p50' }, 'Mayans', 3, '4v4', m4, CORE, trees);
    expect(negCalc.panel.unitId).toBe(753); // coerced safely inside computeArabiaPocket
    expect(getPocketBuildingId('Mayans')).toBe(12);

    // Sandbox: 56 x 4 = 224 links with zero v or any of the real 12 SANDBOX_CUSTOM_TARGET_KEYS
    expect(SANDBOX_CUSTOM_TARGET_KEYS).toHaveLength(12);
    let sbCount = 0;
    for (const c of civs) {
      for (const sz of ['1v1', '2v2', '3v3', '4v4'] as const) {
        const calc = computeArabiaPocket(createDefaultArabiaPocketState(CORE, trees, c.en, 2), c.en, 2, sz, getModel('arabia', sz), CORE, trees);
        const sp = new URLSearchParams(calc.links.sandbox.href!.split('?')[1]);
        expect(sp.has('v'), `${c.en}:${sz}:v`).toBe(false);
        for (const key of SANDBOX_CUSTOM_TARGET_KEYS) expect(sp.has(key), `${c.en}:${sz}:${key}`).toBe(false);
        sbCount += 1;
      }
    }
    expect(sbCount).toBe(224);
  });

  it('builds 56-civ pure-self matrix with pending degradation when baseline4v4Model=null & runs real P1-P5 sim2d', () => {
    const rowsNull = buildArabiaPocketMatrix56(CORE, trees, null);
    expect(rowsNull).toHaveLength(56);
    expect(rowsNull.every((r) => r.feudalAid4v4Sec === null && r.cols[0].includes('4v4 驰援用时待定'))).toBe(true);

    const rowsReady = buildArabiaPocketMatrix56(CORE, trees, getModel('arabia', '4v4'));
    expect(rowsReady).toHaveLength(56);
    for (const r of rowsReady) {
      const ev = buildArabiaPocketRowEvidence(r);
      expect(ev.dataBasis).not.toMatch(/(?:^|[^\d.])(?:1944|2588|2552|2550|1370|1751|1132|448|751|753)(?:[^\d.]|$)/u);
      expect(ev.dataBasis).toContain('4v4 驰援');
    }

    expect(ARABIA_POCKET_DUEL_CASES).toHaveLength(5);
    const simCtx = makeSimContext(CORE.techs, trees);
    const results = ARABIA_POCKET_DUEL_CASES.map((c) => {
      const href = c.href();
      expect(href, c.key).toBeTruthy();
      const sp = new URLSearchParams(href!.split('?')[1]);
      const dec = decodeMixedDuel(sp);
      expect(dec.errors, c.key).toEqual([]);
      const sideA = resolveMixedSide(simCtx, CORE, dec.input.a, 'a');
      const sideB = resolveMixedSide(simCtx, CORE, dec.input.b, 'b');
      expect(analyzeMixedTechIssues(CORE, dec.input.a, sideA).inapplicable, c.key).toEqual([]);
      expect(analyzeMixedTechIssues(CORE, dec.input.a, sideA).conditional, c.key).toEqual([]);
      expect(analyzeMixedTechIssues(CORE, dec.input.b, sideB).inapplicable, c.key).toEqual([]);
      expect(analyzeMixedTechIssues(CORE, dec.input.b, sideB).conditional, c.key).toEqual([]);
      const aRows = sideA.rows.map((r, i) => buildSim2dRowInput(r.resolved!, Number(dec.input.a.rows[i]!.qty)));
      const bRows = sideB.rows.map((r, i) => buildSim2dRowInput(r.resolved!, Number(dec.input.b.rows[i]!.qty)));
      const kite = { a: Boolean(dec.input.a.kite), b: Boolean(dec.input.b.kite) };
      const single = runSim2d({ a: aRows, b: bRows, options: { seed: 188329, kite } });
      const batch = c.deterministic ? null : runSim2dBatch({ a: aRows, b: bRows, baseSeed: 188329, runs: 10, options: { kite } });
      if (single.status !== 'ok' || (batch && batch.status !== 'ok')) throw new Error(`sim2d failed: ${c.key}`);
      return { key: c.key, single: single.summary, batch: batch ? batch.batch : null };
    });

    expect(results[0]!.single.winner).toBe('a');
    expect(results[0]!.single.duration).toBeCloseTo(28.60, 2);
    expect(results[0]!.batch!.aWins).toBe(10);

    expect(results[1]!.single.winner).toBe('a');
    expect(results[1]!.single.duration).toBeCloseTo(55.05, 2);
    expect(results[1]!.batch!.duration.mean).toBeCloseTo(58.055, 2);

    expect(results[2]!.single.winner).toBe('a');
    expect(results[2]!.single.duration).toBeCloseTo(124.65, 2);
    expect(results[2]!.batch!.aWins).toBe(8);
    expect(results[2]!.batch!.duration.mean).toBeCloseTo(114.77, 2);

    expect(results[3]!.single.duration).toBeCloseTo(21.90, 2);
    expect(results[4]!.single.duration).toBeCloseTo(17.00, 2);
  });

  it('exposes extended unitId & upgrade quote fields on ArabiaPocketMatrixRow (issue 2682)', () => {
    const rows = buildArabiaPocketMatrix56(CORE, trees, getModel('arabia', '4v4'));
    const incas = rows.find((r) => r.civEn === 'Incas')!;
    expect(incas.feudalUnitId).toBe(2588);
    expect(incas.castleUnitId).toBe(2552);
    expect(incas.feudalUpgradeCost).toEqual({ Food: 90, Gold: 60 });
    expect(incas.feudalUpgradeTimeSec).toBe(40);
    const tupi = rows.find((r) => r.civEn === 'Tupi')!;
    expect(tupi.feudalUpgradeCost).toEqual({ Food: 45, Gold: 60 });
    expect(tupi.feudalUpgradeTimeSec).toBe(40);
    const aztecs = rows.find((r) => r.civEn === 'Aztecs')!;
    expect(aztecs.feudalUnitId).toBe(751);
    expect(aztecs.feudalUpgradeCost).toBeNull();
  });
});
