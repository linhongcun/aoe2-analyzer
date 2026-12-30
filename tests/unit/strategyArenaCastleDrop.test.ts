/** 竞技场隔墙拍堡破墙纯单方引擎、P1-2 门 64 门控、P2-1 +377 校验与 56 国矩阵测试（issue 2665）。 */
import { describe, expect, it } from 'vitest';
import rawMapModels from '../../data/game/mapModels.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { calculateTravelTime as travelLegacy, createMapAnalysisContext as ctxLegacy } from '../../src/domain/mapAnalysisTravel';
import { calculateTravelTime as travelCore, createMapAnalysisContext as ctxCore } from '../../src/domain/mapTravelCore';
import {
  availableSiegeUnitsForCiv,
  computeArenaCastleDropLedger,
  computeGate64BreachSeconds,
  createDefaultArenaCastleDropState,
  defaultSiegeUnitForCiv,
  encodeArenaCastleDropQuery,
  fmtPlainDec,
  parseArenaCastleDropQuery,
  patchArenaCastleDropAge,
  patchArenaCastleDropCiv,
  patchArenaCastleDropQuery,
} from '../../src/domain/strategyArenaCastleDrop';
import {
  buildArenaCastleDropMatrix56,
  buildArenaCastleDropRowEvidence,
} from '../../src/domain/strategyArenaMatrix';
import {
  buildCastleDropComparisonModel,
  buildCastleDropStage1,
  readCastleDropTravelDistTiles,
} from '../../src/domain/strategyArenaCastleDropMatrix';
import { buildStrategySiegeLink } from '../../src/domain/strategyDeepLinks';
import { trees } from './helpers';

const mapModelList = (rawMapModels as unknown as { maps: readonly MapPhysicalModel[] }).maps;
const arenaModel = (size: '1v1' | '2v2' | '3v3' | '4v4'): MapPhysicalModel =>
  mapModelList.find((m) => m.mapId === 'arena' && m.matchSize === size)!;

describe('strategyArenaCastleDrop pure single-civ domain & 56-civ matrix (issue 2665)', () => {
  it('computes Spanish/Sicilians/Franks forward castle drop, farm/none tasks, and stone share', () => {
    const m1 = arenaModel('1v1');
    const sp = computeArenaCastleDropLedger(createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), '1v1', 'Spanish', 3, m1, CORE, trees);
    expect(sp.forwardDrop.status).toBe('ok');
    expect(sp.forwardDrop.buildSeconds).toBeCloseTo(46.1538, 2);
    expect(sp.totalTierSeconds).toBeCloseTo(128.18, 1);
    expect(sp.forwardDrop.totalVillagerSeconds?.typical).toBeCloseTo(1025.43, 1);
    expect(sp.forwardDrop.totalForgone?.typical).toBeCloseTo(309.41, 1);
    expect(sp.stoneSharePct).toBeCloseTo(37.14, 1);

    const sic = computeArenaCastleDropLedger(createDefaultArenaCastleDropState(CORE, trees, 'Sicilians', 3), '1v1', 'Sicilians', 3, m1, CORE, trees);
    expect(sic.forwardDrop.buildSeconds).toBeCloseTo(40, 2);

    const fr = computeArenaCastleDropLedger(createDefaultArenaCastleDropState(CORE, trees, 'Franks', 3), '1v1', 'Franks', 3, m1, CORE, trees);
    expect(fr.forwardDrop.buildSeconds).toBeCloseTo(60, 2);
    expect(fr.forwardDrop.effectiveBuildingCost?.Stone).toBeCloseTo(552.5, 1);

    for (const task of ['farm', 'none'] as const) {
      const res = computeArenaCastleDropLedger({ ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), task }, '1v1', 'Spanish', 3, m1, CORE, trees);
      expect(res.forwardDrop.status, task).toBe('ok');
    }
  });

  it('evaluates range coverage with wall thickness counted once (rt=none / [199] / [199,200])', () => {
    const m1 = arenaModel('1v1');
    const base = createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3);
    const none = computeArenaCastleDropLedger({ ...base, rt: [] }, '1v1', 'Spanish', 3, m1, CORE, trees);
    expect(none.rangeCoverage.marginByDistanceTier?.min).toBeCloseTo(0, 2);
    expect(none.rangeCoverage.marginByDistanceTier?.typical).toBeCloseTo(-0.5, 2);
    expect(none.rangeCoverage.marginByDistanceTier?.max).toBeCloseTo(-1.03, 2);

    const fletch = computeArenaCastleDropLedger({ ...base, rt: [199] }, '1v1', 'Spanish', 3, m1, CORE, trees);
    expect(fletch.rangeCoverage.marginByDistanceTier?.min).toBeCloseTo(1, 2);
    expect(fletch.rangeCoverage.marginByDistanceTier?.typical).toBeCloseTo(0.5, 2);
    expect(fletch.rangeCoverage.marginByDistanceTier?.max).toBeCloseTo(-0.03, 2);

    const bodkin = computeArenaCastleDropLedger({ ...base, rt: [199, 200] }, '1v1', 'Spanish', 3, m1, CORE, trees);
    expect(bodkin.rangeCoverage.marginByDistanceTier?.min).toBeCloseTo(2, 2);
    expect(bodkin.rangeCoverage.marginByDistanceTier?.typical).toBeCloseTo(1.5, 2);
    expect(bodkin.rangeCoverage.marginByDistanceTier?.max).toBeCloseTo(0.97, 2);
  });

  it('P1-2: strictly gates gate-64 note, omits dciv, handles true 0.0s, and isolates 224 unsupported combos', () => {
    const m1 = arenaModel('1v1');
    const m4 = arenaModel('4v4');
    const base = createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3);

    const r1 = computeArenaCastleDropLedger(base, '1v1', 'Spanish', 3, m1, CORE, trees);
    expect(r1.breachWall.breachSeconds).toBe(65);
    expect(r1.breachGate.breachSeconds).toBe(100);
    expect(r1.breachGate64Seconds).toBe(105);
    expect(buildStrategySiegeLink(r1.breachWall.siegeConfig, r1.breachWall.siegeToolSupported).href).not.toContain('dciv=');
    expect(buildStrategySiegeLink(r1.breachGate.siegeConfig, r1.breachGate.siegeToolSupported).href).not.toContain('dciv=');

    // 4v4 drops travel total only
    const r4 = computeArenaCastleDropLedger(base, '4v4', 'Spanish', 3, m4, CORE, trees);
    expect(r4.workshopTravelUnknown).toBe(true);
    expect(r4.breachWall.breachSeconds).toBe(65);
    expect(r4.breachWall.totalSeconds).toBeNull();
    expect(r4.breachGate64Seconds).toBe(105);

    // True 0.0s at sn=40
    const r40 = computeArenaCastleDropLedger({ ...base, sn: 40 }, '1v1', 'Spanish', 3, m1, CORE, trees);
    expect(r40.breachWall.breachSeconds).toBe(0);
    expect(r40.breachGate.breachSeconds).toBe(0);
    expect(r40.breachGate64Seconds).toBe(0);

    // Representative DE 188329 anchors
    expect(computeArenaCastleDropLedger({ ...base }, '1v1', 'Celts', 3, m1, CORE, trees).breachGate64Seconds).toBe(84);
    const ben = computeArenaCastleDropLedger(createDefaultArenaCastleDropState(CORE, trees, 'Bengalis', 3), '1v1', 'Bengalis', 3, m1, CORE, trees);
    expect([ben.breachWall.breachSeconds, ben.breachGate.breachSeconds, ben.breachGate64Seconds]).toEqual([72, 111, 117]);
    const gur = computeArenaCastleDropLedger(createDefaultArenaCastleDropState(CORE, trees, 'Gurjaras', 3), '1v1', 'Gurjaras', 3, m1, CORE, trees);
    expect([gur.breachWall.breachSeconds, gur.breachGate.breachSeconds, gur.breachGate64Seconds]).toEqual([51, 78, 81]);
    const gur4 = computeArenaCastleDropLedger({ ...gur.forwardDrop ? createDefaultArenaCastleDropState(CORE, trees, 'Gurjaras', 4) : base, su: 1746 }, '1v1', 'Gurjaras', 4, m1, CORE, trees);
    expect([gur4.breachWall.breachSeconds, gur4.breachGate.breachSeconds, gur4.breachGate64Seconds]).toEqual([39, 63, 63]);

    // Exhaustive 56 civs x 2 ages common siege options: 200 supported, 224 unsupported must have gate64 === null
    let supported = 0;
    let unsupported = 0;
    for (const c of civs) {
      for (const age of [3, 4] as const) {
        for (const u of availableSiegeUnitsForCiv(CORE, trees, c.en, age)) {
          const led = computeArenaCastleDropLedger({ ...createDefaultArenaCastleDropState(CORE, trees, c.en, age), su: u.id }, '1v1', c.en, age, m1, CORE, trees);
          if (led.breachGate.breachStatus === 'supported') {
            supported += 1;
            expect(led.breachGate64Seconds, `${c.en}@${age} su=${u.id}`).not.toBeNull();
          } else {
            unsupported += 1;
            expect(led.breachGate64Seconds, `${c.en}@${age} su=${u.id}`).toBeNull();
            expect(buildStrategySiegeLink(led.breachWall.siegeConfig, led.breachWall.siegeToolSupported).href).toBeNull();
            expect(buildStrategySiegeLink(led.breachGate.siegeConfig, led.breachGate.siegeToolSupported).href).toBeNull();
          }
        }
      }
    }
    expect([supported, unsupported]).toEqual([200, 224]);
  });

  it('P2-1: verifies Siege Engineers (+377) engine math while URL ct=377 stays rejected', () => {
    expect(parseArenaCastleDropQuery(new URLSearchParams('ct=377'), CORE, trees, 'Jurchens', 3).invalidFields.some((f) => f.param === 'ct')).toBe(true);
    expect(computeGate64BreachSeconds(CORE, trees, 422, 'Britons', 4, [], 1, 2750)).toBe(95);
    expect(computeGate64BreachSeconds(CORE, trees, 422, 'Britons', 4, [377], 1, 2750)).toBe(75);
    expect(computeGate64BreachSeconds(CORE, trees, 548, 'Celts', 4, [], 1, 2750)).toBe(60);
    expect(computeGate64BreachSeconds(CORE, trees, 548, 'Celts', 4, [377], 1, 2750)).toBe(48);
    expect(computeGate64BreachSeconds(CORE, trees, 1258, 'Jurchens', 3, [377], 1, 2750)).toBe(85);
  });

  it('P2-3: unifies defaultSiegeUnitForCiv (52 rams / 4 armored elephants), echoes su=38, and preserves bad params on patch', () => {
    const eleCivs = ['Bengalis', 'Dravidians', 'Gurjaras', 'Hindustanis'];
    for (const c of civs) {
      expect(defaultSiegeUnitForCiv(CORE, trees, c.en, 3), c.en).toBe(eleCivs.includes(c.en) ? 1744 : 1258);
    }
    // Explicit untrainable su fails closed
    expect(parseArenaCastleDropQuery(new URLSearchParams('su=1258'), CORE, trees, 'Gurjaras', 3).invalidFields.some((f) => f.param === 'su')).toBe(true);

    // Civ patch resets incompatible su (1258 -> Gurjaras 1744) while keeping compatible su (1746 -> Gurjaras)
    const p1 = patchArenaCastleDropCiv(new URLSearchParams('civ=Spanish&su=1258&badkey=1'), 'Gurjaras', 4, CORE, trees);
    expect(p1.nextSp.get('su')).toBeNull();
    expect(p1.removedLabels).toContain('攻城单位');
    expect(p1.nextSp.get('badkey')).toBe('1');
    const p2 = patchArenaCastleDropCiv(new URLSearchParams('civ=Bengalis&su=1746&badkey=1'), 'Gurjaras', 4, CORE, trees);
    expect(p2.nextSp.get('su')).toBe('1746');
    expect(p2.removedLabels).not.toContain('攻城单位');

    // Incremental gp/age patches keep badkey
    const spGp = patchArenaCastleDropQuery(new URLSearchParams('gp=back&badkey=1'), createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), ['gp'], CORE, trees, 'Spanish', 3);
    expect(spGp.get('gp')).toBeNull();
    expect(spGp.get('badkey')).toBe('1');
    expect(patchArenaCastleDropAge(new URLSearchParams('badkey=1'), 4, 'Spanish', CORE, trees).nextSp.get('badkey')).toBe('1');

    // R1 P1-1: prior invalid su/ct/rt stay untouched across age and civ patches
    expect(patchArenaCastleDropAge(new URLSearchParams('civ=Gurjaras&su=1258'), 4, 'Gurjaras', CORE, trees, 3).nextSp.get('su')).toBe('1258');
    expect(patchArenaCastleDropAge(new URLSearchParams('civ=Spanish&ct=99999'), 4, 'Spanish', CORE, trees, 3).nextSp.get('ct')).toBe('99999');
    expect(patchArenaCastleDropAge(new URLSearchParams('civ=Spanish&rt=99999'), 4, 'Spanish', CORE, trees, 3).nextSp.get('rt')).toBe('99999');
    expect(patchArenaCastleDropCiv(new URLSearchParams('civ=Gurjaras&su=1258'), 'Spanish', 3, CORE, trees, 'Gurjaras').nextSp.get('su')).toBe('1258');

    // R1 P2-3: Celts Imperial su=548 -> Castle cleans & notifies; omitted default Spanish (1258) -> Gurjaras notifies
    const celtDown = patchArenaCastleDropAge(new URLSearchParams('civ=Celts&age=4&su=548'), 3, 'Celts', CORE, trees, 4);
    expect(celtDown.nextSp.get('su')).toBeNull();
    expect(celtDown.removedLabels).toContain('攻城单位');
    const spDefaultToGur = patchArenaCastleDropCiv(new URLSearchParams('civ=Spanish'), 'Gurjaras', 3, CORE, trees, 'Spanish');
    expect(spDefaultToGur.nextSp.get('su')).toBeNull();
    expect(spDefaultToGur.removedLabels).toContain('攻城单位');

    // Custom su=38 echo & plain decimal sb=0.0000001
    expect(availableSiegeUnitsForCiv(CORE, trees, 'Spanish', 3, 38).some((u) => u.id === 38)).toBe(true);
    expect(fmtPlainDec(1e-7)).toBe('0.0000001');
    const sbParsed = parseArenaCastleDropQuery(new URLSearchParams('sb=0.0000001'), CORE, trees, 'Spanish', 3);
    expect(sbParsed.invalidFields).toEqual([]);
    expect(encodeArenaCastleDropQuery(sbParsed.state, CORE, trees, 'Spanish', 3).sb).toBe('0.0000001');
  });

  it('builds 56-civ pure self castle-drop matrix without redemption and with 56/56 evidence', () => {
    const rows = buildArenaCastleDropMatrix56(CORE, trees, 3, 8);
    expect(rows).toHaveLength(civs.length);
    expect(new Set(rows.map((r) => r.civEn)).size).toBe(56);
    expect(rows.filter((r) => r.flags.hasCastle)).toHaveLength(56);
    expect(rows.filter((r) => r.flags.hasBatteringRam)).toHaveLength(52);
    expect(rows.filter((r) => r.flags.hasArmoredElephant)).toHaveLength(4);
    for (const r of rows) {
      expect(r.cols.join(' ')).not.toContain('救赎');
      expect(r.flags).not.toHaveProperty('hasRedemption');
      const ev = buildArenaCastleDropRowEvidence(r, 3);
      expect(ev.dataBasis).not.toMatch(/\b(?:82|117|487|1258|1744|1746|316)\b/);
    }
  });

  it('keeps mapTravelCore and mapAnalysisTravel travel calculation in exact parity', () => {
    const m1 = arenaModel('1v1');
    const dist = m1.distances.ownTcToEnemyWallTiles;
    const r1 = travelLegacy(ctxLegacy(CORE, trees), { mode: 'one_way', outbound: { unitId: 83, civ: 'Spanish', age: 3, distance: dist, techIds: [213, 249] } });
    const r2 = travelCore(ctxCore(CORE, trees), { mode: 'one_way', outbound: { unitId: 83, civ: 'Spanish', age: 3, distance: dist, techIds: [213, 249] } });
    expect(r2).toEqual(r1);
  });

  it('builds two-stage castle-drop 56-civ comparison with Vikings auto techs and Franks stone cost (issue 2681)', () => {
    const m1 = arenaModel('1v1');
    const travelTiles = readCastleDropTravelDistTiles(m1, 'tc', 'typical');
    const st1 = buildCastleDropStage1(CORE, trees, 3);
    expect(st1.entries).toHaveLength(56);

    const cmp = buildCastleDropComparisonModel({
      stage1: st1,
      core: CORE,
      trees,
      size: '1v1',
      age: 3,
      from: 'tc',
      tier: 'typical',
      builders: 8,
      ct: [],
      task: 'wood',
      travelDistTiles: travelTiles,
      evidenceByCiv: new Map(),
    });
    expect(cmp.rows).toHaveLength(56);
    const sp = cmp.rows.find((r) => r.civEn === 'Spanish')!;
    const vik = cmp.rows.find((r) => r.civEn === 'Vikings')!;
    const fr = cmp.rows.find((r) => r.civEn === 'Franks')!;
    const gur = cmp.rows.find((r) => r.civEn === 'Gurjaras')!;
    expect(sp.cells.buildTotal?.kind === 'numeric' ? sp.cells.buildTotal.primary.rawValue : -1).toBeCloseTo(128.17885, 3);
    expect(vik.cells.buildTotal?.kind === 'numeric' ? vik.cells.buildTotal.primary.rawValue : -1).toBeCloseTo(127.78926, 3);
    expect(fr.cells.buildTotal?.kind === 'numeric' ? fr.cells.buildTotal.secondary?.[0]?.formattedValue : '').toContain('552.5 石');
    expect(gur.cells.breach?.kind === 'numeric' ? gur.cells.breach.primary.rawValue : -1).toBeCloseTo(51, 1);
    expect(gur.cells.breach?.kind === 'numeric' ? gur.cells.breach.primary.baselineId : null).toBe('cd-elephant');

    // Franks Imperial stone cost 487.5 and Spanish ct=213 / ct=213,249
    const fr4 = buildCastleDropComparisonModel({
      stage1: buildCastleDropStage1(CORE, trees, 4),
      core: CORE, trees, size: '1v1', age: 4, from: 'tc', tier: 'typical', builders: 8, ct: [], task: 'wood', travelDistTiles: travelTiles, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Franks')!;
    expect(fr4.cells.buildTotal?.kind === 'numeric' ? fr4.cells.buildTotal.secondary?.[0]?.formattedValue : '').toContain('487.5 石');

    const sp1 = buildCastleDropComparisonModel({
      stage1: st1, core: CORE, trees, size: '1v1', age: 3, from: 'tc', tier: 'typical', builders: 8, ct: [213], task: 'wood', travelDistTiles: travelTiles, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Spanish')!;
    const sp2 = buildCastleDropComparisonModel({
      stage1: st1, core: CORE, trees, size: '1v1', age: 3, from: 'tc', tier: 'typical', builders: 8, ct: [213, 249], task: 'wood', travelDistTiles: travelTiles, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Spanish')!;
    expect(sp1.cells.buildTotal?.kind === 'numeric' ? sp1.cells.buildTotal.primary.rawValue : -1).toBeCloseTo(120.72203, 3);
    expect(sp2.cells.buildTotal?.kind === 'numeric' ? sp2.cells.buildTotal.primary.rawValue : -1).toBeCloseTo(113.9431, 3);
  });
});
