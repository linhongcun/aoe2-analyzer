/** 竞技场圣物争夺纯单方引擎、P1-1 原子规范化、5 组真 runSim2d 标靶与 56 国矩阵测试（issue 2665）。 */
import { describe, expect, it } from 'vitest';
import rawStrategies from '../../data/content/map-strategies.json';
import rawMapModels from '../../data/game/mapModels.json';
import rawRelicIncome from '../../data/game/relic_income.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import type { RelicIncomeData } from '../../src/domain/relicIncome';
import { fighterFrom } from '../../src/domain/duel';
import { runSim2d } from '../../src/domain/sim2d';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import {
  availableCarriersForCiv,
  availableEscortUnitsForCiv,
  basePoolForSize,
  canonicalizeArenaRelicsInboundSp,
  computeArenaRelicsLedger,
  computeCarrierSpeeds,
  createDefaultArenaRelicsState,
  encodeArenaRelicsQuery,
  encodeCanonicalRelicsShareQuery,
  formatPlainDecimal,
  getRelicAllowedTechIds,
  parseArenaRelicsQuery,
  parseRelicDurationString,
  patchArenaRelicsAge,
  patchArenaRelicsCarrier,
  patchArenaRelicsCiv,
  patchArenaRelicsDuration,
  patchArenaRelicsQuery,
  patchArenaRelicsSize,
  RELIC_OWN_QUERY_KEYS,
  RELIC_RETIRED_QUERY_KEYS,
  WARRIOR_PRIEST_BENCHMARKS,
} from '../../src/domain/strategyArenaRelics';
import {
  buildArenaRelicsMatrix56,
  buildArenaRelicsRowEvidence,
  readConversionResistance,
  verifyRelicsBColumnExactSet,
} from '../../src/domain/strategyArenaMatrix';
import { trees } from './helpers';

const relicData = rawRelicIncome as unknown as RelicIncomeData;
const mapModelList = (rawMapModels as unknown as { maps: readonly MapPhysicalModel[] }).maps;
const arenaModel = (size: '1v1' | '2v2' | '3v3' | '4v4'): MapPhysicalModel =>
  mapModelList.find((m) => m.mapId === 'arena' && m.matchSize === size)!;
const relicHighlightsRaw = (rawStrategies as unknown as { maps: { topics: { highlights: { column: string; civ: string }[] }[] }[] }).maps[0]!.topics[0]!.highlights;

describe('strategyArenaRelics pure single-civ domain & 56-civ matrix (issue 2665)', () => {
  it('enforces exact 11 own keys and rejects all 14 retired private keys fail-closed', () => {
    expect(RELIC_OWN_QUERY_KEYS).toEqual(['metric', 'dist', 'tier', 'own', 'dur', 'min', 'c', 'cu', 't', 'e', 'gtr']);
    expect(RELIC_RETIRED_QUERY_KEYS).toHaveLength(14);
    const m1 = arenaModel('1v1');
    for (const k of RELIC_RETIRED_QUERY_KEYS) {
      const p = parseArenaRelicsQuery(new URLSearchParams(`${k}=1`), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
      expect(p.invalidFields.some((f) => f.param === k && f.reason === `参数 ${k} 不适用于本专题。`), k).toBe(true);
    }
    const unk = parseArenaRelicsQuery(new URLSearchParams('foo=bar'), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    expect(unk.invalidFields.some((f) => f.param === 'foo' && f.reason === '参数 foo 不适用于本专题。')).toBe(true);
  });

  it('computes pure self-only gold, conversions, fixed 4 milestones, 1v1 light ref, and civ specials', () => {
    expect((['1v1', '2v2', '3v3', '4v4'] as const).map((sz) => basePoolForSize(sz, arenaModel(sz)))).toEqual([5, 7, 8, 9]);
    const m1 = arenaModel('1v1');
    const m4 = arenaModel('4v4');

    const spDef = computeArenaRelicsLedger(createDefaultArenaRelicsState('1v1', m1, 'Spanish'), '1v1', 'Spanish', 3, m1, CORE, trees, relicData);
    expect(spDef.self.goldPerMin).toBeCloseTo(90, 5);
    expect(spDef.totalGoldAtSelected).toBeCloseTo(2605.82, 1);
    expect(spDef.legacySteadyGoldEstimate).toBeCloseTo(2700, 3);
    expect(spDef.insideGoldSharePct).toBeCloseTo(29.61, 1);
    expect(spDef.mineBlocksEq).toBeCloseTo(3.26, 2);
    expect(spDef.goldMinerRatePerMin).toBeCloseTo(22.954819, 3);
    expect(spDef.milestoneRows.map((r) => [r.minutes, Number(r.selfGold!.toFixed(2))])).toEqual([
      [10, 805.82], [20, 1705.82], [30, 2605.82], [40, 3505.82],
    ]);
    expect(spDef.unitCostEqs).toHaveLength(2);
    expect(spDef.soloControlRef?.remainingRelics).toBe(2);
    expect(spDef.soloControlRef?.netGoldDelta).toBeCloseTo(872.42, 1);
    expect(spDef.paybackComparison.map((r) => r.key)).toEqual(['self-1', 'self-2']);
    expect(spDef.self.endToEndAtSelectedGold!.one).toBeCloseTo(2605.82, 1);
    expect(spDef.self.endToEndAtSelectedGold!.two).toBeCloseTo(2637.21, 1);
    expect(spDef.self.payback.paybackSec!).toBeCloseTo(129.45, 1);
    expect(spDef.paybackComparison[1]!.payback.paybackMin!).toBeCloseTo(2.92, 2);

    // 4 relics at 30 min -> 3,443.03 (issue 2681 unified t=0)
    const sp4r = computeArenaRelicsLedger({ ...createDefaultArenaRelicsState('1v1', m1, 'Spanish'), own: 4 }, '1v1', 'Spanish', 3, m1, CORE, trees, relicData);
    expect(sp4r.totalGoldAtSelected).toBeCloseTo(3443.03, 1);

    // Team games hide soloControlRef; 4v4 9-relic pool own=5 c=2 -> 4,327.82 gold
    const sp4 = computeArenaRelicsLedger(createDefaultArenaRelicsState('4v4', m4, 'Spanish'), '4v4', 'Spanish', 3, m4, CORE, trees, relicData);
    expect(sp4.soloControlRef).toBeNull();
    const sp4c2 = computeArenaRelicsLedger({ ...createDefaultArenaRelicsState('4v4', m4, 'Spanish'), c: 2 }, '4v4', 'Spanish', 3, m4, CORE, trees, relicData);
    expect(sp4c2.totalGoldAtSelected).toBeCloseTo(4327.82, 1);

    // Aztecs effect 488: 39.9/min/relic -> 119.7/min steady, unified t=0 cumulative 3,413.84
    const az = computeArenaRelicsLedger(createDefaultArenaRelicsState('1v1', m1, 'Aztecs'), '1v1', 'Aztecs', 3, m1, CORE, trees, relicData);
    expect(az.self.goldPerMin).toBeCloseTo(119.7, 3);
    expect(az.totalGoldAtSelected).toBeCloseTo(2566.8 * 1.33, 1);

    // Hindustanis Grand Trunk Road: 99.0/min steady, unified t=0 cumulative 2,823.48
    const hin = computeArenaRelicsLedger({ ...createDefaultArenaRelicsState('1v1', m1, 'Hindustanis'), gtr: true }, '1v1', 'Hindustanis', 3, m1, CORE, trees, relicData);
    expect(hin.self.goldPerMin).toBeCloseTo(99, 3);
    expect(hin.totalGoldAtSelected).toBeCloseTo(2823.48, 1);
    expect(hin.self.investment.techCost.Food).toBe(250);
    expect(hin.self.investment.techCost.Wood).toBe(200);

    // Burgundians food unified t=0 batch accumulation (1,711.20 food, not 1,800)
    const bg = computeArenaRelicsLedger(createDefaultArenaRelicsState('1v1', m1, 'Burgundians'), '1v1', 'Burgundians', 3, m1, CORE, trees, relicData);
    expect(bg.self.foodPerMin).toBeCloseTo(60, 5);
    expect(bg.self.burgundianBonus!.totalFood).toBeCloseTo(1711.2, 1);
    expect(bg.burgundianFarmersEq).toBeCloseTo(1.89, 2);

    // Armenians gift-only own=0: 900 - 50 = 850 gold, 100s payback (1.67 min)
    const arm0 = computeArenaRelicsLedger({ ...createDefaultArenaRelicsState('1v1', m1, 'Armenians'), own: 0 }, '1v1', 'Armenians', 3, m1, CORE, trees, relicData);
    expect(arm0.self.totalRelics).toBe(1);
    expect(arm0.self.payback.paybackSec!).toBeCloseTo(100, 3);
    expect(arm0.self.payback.netGoldAtObs!).toBeCloseTo(850, 1);
    expect(arm0.paybackComparison[1]!.payback.paybackMin!).toBeCloseTo(3.33, 2);
    const arm2 = computeArenaRelicsLedger({ ...createDefaultArenaRelicsState('1v1', m1, 'Armenians'), own: 2 }, '1v1', 'Armenians', 3, m1, CORE, trees, relicData);
    expect(arm2.soloControlRef?.remainingRelics).toBe(3);
    // Armenians 2 wall (WP 0.85/0.85) + 1 gift at t=0 minus vanilla 3 wall (monk 0.70/0.70)
    expect(arm2.soloControlRef?.netGoldDelta).toBeCloseTo(
      arm2.totalGoldAtSelected! - computeArenaRelicsLedger({ ...createDefaultArenaRelicsState('1v1', m1, 'Chinese'), own: 3 }, '1v1', 'Chinese', 3, m1, CORE, trees, relicData).totalGoldAtSelected!,
      5,
    );
    expect(arm2.soloControlRef?.netGoldDelta).toBeGreaterThan(0);

    // Huns Atheism read-only card only at age 4
    const huns3 = computeArenaRelicsLedger(createDefaultArenaRelicsState('1v1', m1, 'Huns'), '1v1', 'Huns', 3, m1, CORE, trees, relicData);
    expect(huns3.atheismRef).toBeNull();
    const huns4 = computeArenaRelicsLedger(createDefaultArenaRelicsState('1v1', m1, 'Huns'), '1v1', 'Huns', 4, m1, CORE, trees, relicData);
    expect(huns4.atheismRef).toEqual({ foodCost: 500, woodCost: 300, standardBeforePerMin: 30, standardAfterPerMin: 15 });
    expect(huns4.self.goldPerMin).toBeCloseTo(90, 5);

    // Armenian warrior priest speeds with Squires (215) + Fervor (252)
    const wpSpd = computeCarrierSpeeds(relicData, 1811, 'Armenians', 3, [215, 252]);
    expect(wpSpd.buildingId).toBe(1806);
    expect(wpSpd.carryingSpeed).toBeCloseTo(1.07525, 4);
  });

  it('P1-1: atomically links t=506/gtr, canonicalizes valid inbound URLs, and blocks conflicts/bad params', () => {
    const m1 = arenaModel('1v1');
    const m2 = arenaModel('2v2');
    // Valid non-canonical inbound canonicalizes when zero invalid fields
    for (const [qs, expT, expGtr] of [
      ['civ=Hindustanis&t=506', null, '1'],
      ['civ=Hindustanis&t=252,506', '252', '1'],
      ['civ=Hindustanis&t=506&gtr=1', null, '1'],
    ] as const) {
      const sp = new URLSearchParams(qs);
      const p = parseArenaRelicsQuery(sp, '1v1', m1, 'Hindustanis', { core: CORE, trees, age: 3 });
      expect(p.invalidFields, qs).toEqual([]);
      expect(p.state.gtr, qs).toBe(true);
      expect(p.state.t, qs).not.toContain(506);
      const canon = canonicalizeArenaRelicsInboundSp(sp, '1v1', 'Hindustanis', 3, false);
      expect(canon, qs).not.toBeNull();
      expect(canon!.nextSp.get('t'), qs).toBe(expT);
      expect(canon!.nextSp.get('gtr'), qs).toBe(expGtr);
      // Idempotent second pass
      expect(canonicalizeArenaRelicsInboundSp(canon!.nextSp, '1v1', 'Hindustanis', 3, false)).toBeNull();
    }

    // Team metric=straight canonicalizes and preserves downgrade notice
    const spTeam = new URLSearchParams('size=2v2&metric=straight');
    const pt = parseArenaRelicsQuery(spTeam, '2v2', m2, 'Spanish', { core: CORE, trees, age: 3 });
    expect(pt.invalidFields).toEqual([]);
    expect(pt.state.metric).toBe('walk');
    const ct = canonicalizeArenaRelicsInboundSp(spTeam, '2v2', 'Spanish', 3, false);
    expect(ct?.nextSp.get('metric')).toBeNull();
    expect(ct?.droppedMetricNotice).toBe('团战仅提供可通行距离。');

    // Conflict t=506&gtr=0 and duplicate gtr block canonicalization
    for (const badQs of ['civ=Hindustanis&t=506&gtr=0', 'civ=Hindustanis&gtr=1&gtr=1', 'civ=Hindustanis&t=506&badkey=1']) {
      const sp = new URLSearchParams(badQs);
      const p = parseArenaRelicsQuery(sp, '1v1', m1, 'Hindustanis', { core: CORE, trees, age: 3 });
      const hasErr = p.invalidFields.length > 0 || badQs.includes('badkey');
      expect(hasErr, badQs).toBe(true);
      expect(canonicalizeArenaRelicsInboundSp(sp, '1v1', 'Hindustanis', 3, true), badQs).toBeNull();
    }

    // Atomic patch keeps unrelated badkey=1 intact
    const dirty = new URLSearchParams('civ=Hindustanis&t=252&gtr=1&badkey=1');
    const offSp = patchArenaRelicsQuery(dirty, { ...createDefaultArenaRelicsState('1v1', m1, 'Hindustanis'), t: [252], gtr: false }, ['gtr', 't'], '1v1', m1, 'Hindustanis');
    expect(offSp.get('t')).toBe('252');
    expect(offSp.get('gtr')).toBeNull();
    expect(offSp.get('badkey')).toBe('1');
    const ageSp = patchArenaRelicsAge(dirty, 4, 'Hindustanis', CORE, trees);
    expect(ageSp.nextSp.get('age')).toBe('4');
    expect(ageSp.nextSp.get('badkey')).toBe('1');
    const civSp = patchArenaRelicsCiv(dirty, 'Franks', 3, CORE, trees);
    expect(civSp.nextSp.get('gtr')).toBeNull();
    expect(civSp.nextSp.get('badkey')).toBe('1');

    // R1 P1-1: prior invalid/conflict/duplicate gtr & t stay intact across age and civ patches
    for (const badQs of [
      'civ=Hindustanis&t=506&gtr=0',
      'civ=Hindustanis&t=506&gtr=1&gtr=1',
      'civ=Hindustanis&t=506&gtr=7',
    ]) {
      const sp = new URLSearchParams(badQs);
      const afterAge = patchArenaRelicsAge(sp, 4, 'Hindustanis', CORE, trees, 3);
      expect(afterAge.nextSp.get('t'), `${badQs} age t`).toBe('506');
      expect(afterAge.nextSp.getAll('gtr'), `${badQs} age gtr`).toEqual(sp.getAll('gtr'));
      const afterCiv = patchArenaRelicsCiv(sp, 'Franks', 3, CORE, trees, 'Hindustanis');
      expect(afterCiv.nextSp.get('t'), `${badQs} civ t`).toBe('506');
      expect(afterCiv.nextSp.getAll('gtr'), `${badQs} civ gtr`).toEqual(sp.getAll('gtr'));
    }
  });

  it('validates source-pool bounds in patchArenaRelicsSize and P2-3 decimal/custom escort round-trip', () => {
    const m1 = arenaModel('1v1');
    const m2 = arenaModel('2v2');
    expect(patchArenaRelicsSize(new URLSearchParams('size=2v2&own=5'), '1v1', m1, '2v2', m2).nextSp.get('own')).toBe('5');
    const shrunk = patchArenaRelicsSize(new URLSearchParams('size=2v2&own=6'), '1v1', m1, '2v2', m2);
    expect(shrunk.nextSp.get('own')).toBeNull();
    expect(shrunk.removedLabels).toContain('墙外分配');
    // Out-of-bounds source value 12 stays untouched fail-closed
    expect(patchArenaRelicsSize(new URLSearchParams('size=2v2&own=12'), '1v1', m1, '2v2', m2).nextSp.get('own')).toBe('12');

    // P2-3: tiny decimal minutes stays plain decimal without 1e-7 rejection
    expect(formatPlainDecimal(1e-7)).toBe('0.0000001');
    const tiny = parseArenaRelicsQuery(new URLSearchParams('min=0.0000001'), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    expect(tiny.invalidFields).toEqual([]);
    expect(encodeArenaRelicsQuery(tiny.state, '1v1', m1, 'Spanish').min).toBe('0.0000001');
    const tinyLed = computeArenaRelicsLedger(tiny.state, '1v1', 'Spanish', 3, m1, CORE, trees, relicData);
    expect(tinyLed.totalGoldAtSelected).toBe(0);
    expect(tinyLed.legacySteadyGoldEstimate).toBeCloseTo(0.000009, 9);

    // P2-3: custom inbound escort e=83:2 echoes in options
    const esc = parseArenaRelicsQuery(new URLSearchParams('civ=Hindustanis&e=83:2'), '1v1', m1, 'Hindustanis', { core: CORE, trees, age: 3 });
    expect(esc.invalidFields).toEqual([]);
    expect(availableEscortUnitsForCiv(CORE, trees, 'Hindustanis', 3, esc.state.e?.unitId).some((u) => u.id === 83)).toBe(true);
  });

  it('verifies all 5 WARRIOR_PRIEST_BENCHMARKS constants against live runSim2d & decodeMixedDuel', () => {
    expect(WARRIOR_PRIEST_BENCHMARKS).toHaveLength(5);
    const simCtx = makeSimContext(CORE.techs, trees);
    const wp = CORE.unitById[1811]!;
    const wpF = fighterFrom(wp, simulate(simCtx, wp, 'Armenians', 3, new Set(), new Set()));

    const expected: Record<string, { winner: 'a' | 'b'; sec: number; hp: number }> = {
      'wp-vs-scout': { winner: 'a', sec: 8.5, hp: 30 },
      'wp-vs-scout-up': { winner: 'a', sec: 12.5, hp: 3 },
      'wp-vs-lightcav': { winner: 'b', sec: 8.55, hp: 5 },
      'wp-2v1-lightcav-bare': { winner: 'a', sec: 4.8, hp: 112 },
      'wp-2v1-lightcav-full': { winner: 'a', sec: 8.5, hp: 80 },
    };

    for (const row of WARRIOR_PRIEST_BENCHMARKS) {
      expect(row.href, row.id).toBeTruthy();
      const dec = decodeMixedDuel(new URLSearchParams(row.href!.split('?')[1]));
      expect(dec.errors, row.id).toEqual([]);

      const targetU = CORE.unitById[row.targetUid]!;
      const targetF = fighterFrom(targetU, simulate(simCtx, targetU, 'Chinese', 3, new Set(row.targetTechs.map(Number)), new Set()));
      const res = runSim2d({
        a: [{ uid: 1811, count: row.wpQty, fighter: wpF }],
        b: [{ uid: row.targetUid, count: 1, fighter: targetF }],
        options: { recordReplay: false },
      });
      expect(res.status, row.id).toBe('ok');
      if (res.status === 'ok') {
        const exp = expected[row.id]!;
        expect(res.summary.winner, row.id).toBe(exp.winner);
        expect(res.summary.duration, row.id).toBeCloseTo(exp.sec, 1);
        const remHp = exp.winner === 'a' ? res.summary.a.total.hp : res.summary.b.total.hp;
        expect(Math.round(remHp), row.id).toBe(exp.hp);
      }
    }
  });

  it('builds 56-civ pure self matrix (Fervor 48/8, Heresy 32/24, Slavs 0.84 no Fervor, 56/56 evidence)', () => {
    const rows = buildArenaRelicsMatrix56(CORE, trees, 3, relicData);
    expect(rows).toHaveLength(civs.length);
    expect(new Set(rows.map((r) => r.civEn)).size).toBe(56);
    expect(rows.filter((r) => r.flags.hasMonk)).toHaveLength(56);
    expect(rows.filter((r) => r.flags.hasMissionary)).toHaveLength(1);
    expect(rows.filter((r) => r.flags.hasWarriorPriest)).toHaveLength(1);
    expect(rows.filter((r) => r.flags.hasLightCav)).toHaveLength(49);
    expect(rows.filter((r) => r.flags.hasFervor)).toHaveLength(48);
    expect(rows.filter((r) => !r.flags.hasFervor)).toHaveLength(8);
    expect(rows.filter((r) => r.flags.hasHeresy)).toHaveLength(32);
    expect(rows.filter((r) => !r.flags.hasHeresy)).toHaveLength(24);

    const slavs = rows.find((r) => r.civEn === 'Slavs')!;
    expect(slavs.flags.hasFervor).toBe(false);
    expect(slavs.cols[0]).toContain('0.84');
    expect(slavs.cols[0]).toContain('无法研究狂热');

    for (const r of rows) {
      const ev = buildArenaRelicsRowEvidence(r, 3);
      expect(ev.dataBasis).not.toMatch(/\b(?:125|252|439|506|510|566|775|1811)\b/);
    }

    const bHighlights = relicHighlightsRaw.filter((h) => h.column === 'B').map((h) => h.civ);
    expect(verifyRelicsBColumnExactSet(bHighlights).ok).toBe(true);
    expect(verifyRelicsBColumnExactSet(['Aztecs', 'Burgundians', 'Lithuanians', 'Hindustanis', 'Armenians', 'Franks']).ok).toBe(false);

    for (const id of [2550, 2588, 2552, 2554]) {
      expect(readConversionResistance(CORE.unitById[id])).toEqual({ chanceMod: 0, minTimeMod: 0, maxTimeMod: 0 });
    }
    expect(readConversionResistance(CORE.unitById[546])).toEqual({ chanceMod: 2, minTimeMod: 3, maxTimeMod: 1 });
  });

  it('R2 P1-2 & P2-1: patchArenaRelicsCarrier preserves bad/duplicate t/gtr and allows in-place fix of invalid cu', () => {
    const m1 = arenaModel('1v1');
    // P1-2a: duplicate t=252&t=252 stays intact when switching Spanish 775 -> 125
    const dupSp = new URLSearchParams('map=arena&topic=relics&civ=Spanish&cu=775&t=252&t=252');
    const dupRes = patchArenaRelicsCarrier(dupSp, 125, '1v1', m1, 'Spanish', 3, CORE, trees);
    expect(dupRes.changed).toBe(true);
    expect(dupRes.nextSp.get('cu')).toBe('125');
    expect(dupRes.nextSp.getAll('t')).toEqual(['252', '252']);
    expect(parseArenaRelicsQuery(dupRes.nextSp, '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 }).invalidFields.some((f) => f.param === 't')).toBe(true);

    // P1-2b: Hindustanis conflict t=506&gtr=0 carried to Spanish stays intact on carrier switch
    const conflictSp = new URLSearchParams('map=arena&topic=relics&civ=Hindustanis&t=506&gtr=0');
    const switchedCiv = patchArenaRelicsCiv(conflictSp, 'Spanish', 3, CORE, trees, 'Hindustanis');
    expect(switchedCiv.nextSp.get('t')).toBe('506');
    expect(switchedCiv.nextSp.get('gtr')).toBe('0');
    const conflictCarry = patchArenaRelicsCarrier(switchedCiv.nextSp, 125, '1v1', m1, 'Spanish', 3, CORE, trees);
    expect(conflictCarry.nextSp.get('t')).toBe('506');
    expect(conflictCarry.nextSp.get('gtr')).toBe('0');
    expect(parseArenaRelicsQuery(conflictCarry.nextSp, '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 }).invalidFields.length).toBeGreaterThan(0);

    // P1-2c: invalid gtr=7 stays intact when switching carrier
    const badGtrSp = new URLSearchParams('map=arena&topic=relics&civ=Spanish&cu=775&gtr=7');
    const badGtrRes = patchArenaRelicsCarrier(badGtrSp, 125, '1v1', m1, 'Spanish', 3, CORE, trees);
    expect(badGtrRes.nextSp.get('cu')).toBe('125');
    expect(badGtrRes.nextSp.get('gtr')).toBe('7');

    // Valid carrier idempotency & shared tech preservation
    const sameValidSp = new URLSearchParams('map=arena&topic=relics&civ=Spanish&cu=125&t=252');
    expect(patchArenaRelicsCarrier(sameValidSp, 125, '1v1', m1, 'Spanish', 3, CORE, trees).changed).toBe(false);
    const dropIncompat = patchArenaRelicsCarrier(new URLSearchParams('map=arena&topic=relics&civ=Spanish&cu=775&t=81,82,252'), 125, '1v1', m1, 'Spanish', 3, CORE, trees);
    expect(dropIncompat.nextSp.get('t')).toBe('252');
    expect(dropIncompat.removedLabels).toEqual(['己方科技']);

    // P2-1: Britons invalid cu=775 can be fixed in-place by clicking Monk (125) while keeping own=4&min=25
    const badCuSp = new URLSearchParams('map=arena&topic=relics&civ=Britons&cu=775&own=4&min=25');
    const fixedCu = patchArenaRelicsCarrier(badCuSp, 125, '1v1', m1, 'Britons', 3, CORE, trees);
    expect(fixedCu.changed).toBe(true);
    expect(fixedCu.nextSp.has('cu')).toBe(false);
    expect(fixedCu.nextSp.get('own')).toBe('4');
    expect(fixedCu.nextSp.get('min')).toBe('25');
    expect(parseArenaRelicsQuery(fixedCu.nextSp, '1v1', m1, 'Britons', { core: CORE, trees, age: 3 }).invalidFields).toHaveLength(0);
  });

  it('enforces exact decimal string dur/min validation, legacy-min no auto-replace, and canonical share separation (issue 2681)', () => {
    const m1 = arenaModel('1v1');
    // String-level decimal boundaries
    expect(parseRelicDurationString('1000000.000000000001')).toBeNull();
    expect(parseRelicDurationString('1000000.000000000000')?.canonicalText).toBe('1000000');
    expect(parseRelicDurationString('999999.999999999999')?.canonicalText).toBe('999999.999999999999');
    expect(parseRelicDurationString('0.000000000001')?.canonicalText).toBe('0.000000000001');
    expect(parseRelicDurationString('0.0000000000001')).toBeNull();
    expect(parseRelicDurationString('1e2')).toBeNull();
    expect(parseRelicDurationString('30.0')?.isDefault30).toBe(true);
    expect(parseRelicDurationString('030.00')?.isDefault30).toBe(true);

    // legacy-min never auto-canonicalizes the browser URL bar
    const legacySp = new URLSearchParams('civ=Hindustanis&min=25&t=506');
    expect(canonicalizeArenaRelicsInboundSp(legacySp, '1v1', 'Hindustanis', 3, false)).toBeNull();
    const teamLegacySp = new URLSearchParams('size=4v4&min=25&metric=straight');
    expect(canonicalizeArenaRelicsInboundSp(teamLegacySp, '4v4', 'Spanish', 3, false)).toBeNull();

    // encodeArenaRelicsQuery preserves min=, while encodeCanonicalRelicsShareQuery outputs canonical dur= (or omits 30)
    const parsedLeg = parseArenaRelicsQuery(legacySp, '1v1', m1, 'Hindustanis', { core: CORE, trees, age: 3 });
    expect(parsedLeg.state.durationSource).toBe('legacy-min');
    expect(encodeArenaRelicsQuery(parsedLeg.state, '1v1', m1, 'Hindustanis').min).toBe('25');
    const shareEnc = encodeCanonicalRelicsShareQuery(parsedLeg.state, '1v1', m1, 'Hindustanis');
    expect(shareEnc.min).toBeUndefined();
    expect(shareEnc.dur).toBe('25');
    expect(shareEnc.gtr).toBe('1');
    expect(shareEnc.t).toBeUndefined();

    // Default 30 omitted in canonical share & upgrade
    const parsed30 = parseArenaRelicsQuery(new URLSearchParams('min=30'), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    expect(encodeCanonicalRelicsShareQuery(parsed30.state, '1v1', m1, 'Spanish').dur).toBeUndefined();
    expect(encodeCanonicalRelicsShareQuery(parsed30.state, '1v1', m1, 'Spanish').min).toBeUndefined();
    const up = patchArenaRelicsDuration(new URLSearchParams('min=30&t=506&gtr=0'), '30');
    expect(up.has('min')).toBe(false);
    expect(up.has('dur')).toBe(false);
    expect(up.get('t')).toBe('506');
    expect(up.get('gtr')).toBe('0');

    // Dual-key min & dur fails closed even for min=30&dur=30
    const dual = parseArenaRelicsQuery(new URLSearchParams('min=30&dur=30'), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    expect(dual.invalidFields.some((f) => f.param === 'dur' || f.param === 'min')).toBe(true);
    // Team metric=straight stripped in canonical share
    const teamParsed = parseArenaRelicsQuery(teamLegacySp, '4v4', arenaModel('4v4'), 'Spanish', { core: CORE, trees, age: 3 });
    expect(encodeCanonicalRelicsShareQuery(teamParsed.state, '4v4', arenaModel('4v4'), 'Spanish').metric).toBeUndefined();
    expect(encodeCanonicalRelicsShareQuery(teamParsed.state, '4v4', arenaModel('4v4'), 'Spanish').dur).toBe('25');
  });

  it('filters ef=null relic tech pollution across 56 civs/58 carriers and keeps cold-start WP Sanctity valid', () => {
    const m1 = arenaModel('1v1');
    const carriers = civs.flatMap((c) => availableCarriersForCiv(c.en).map((cu) => [c.en, cu] as const));
    expect(carriers).toHaveLength(58);
    const banned = [315, 785, 834, 756, 21, 28, 923, 784, 3, 461, 922] as const;
    for (const includeGtr of [false, true]) {
      for (const [age, expTotal, expDistinct] of [[4, includeGtr ? 164 : 163, includeGtr ? 28 : 27], [3, includeGtr ? 118 : 117, includeGtr ? 20 : 19]] as const) {
        let total = 0;
        const distinct = new Set<number>();
        for (const [civ, cu] of carriers) {
          const ids = getRelicAllowedTechIds(CORE, trees, civ, age, cu, { includeGtr });
          total += ids.size;
          for (const id of ids) distinct.add(id);
          for (const bad of banned) expect(ids.has(bad), `${civ}:${cu}:age${age}:t${bad}`).toBe(false);
        }
        expect(total, `age=${age}:gtr=${includeGtr}:total`).toBe(expTotal);
        expect(distinct.size, `age=${age}:gtr=${includeGtr}:distinct`).toBe(expDistinct);
      }
    }
    expect(getRelicAllowedTechIds(CORE, trees, 'Britons', 4, 125)).toEqual(new Set([231, 252, 230]));
    expect([...getRelicAllowedTechIds(CORE, trees, 'Spanish', 4, 125)]).toContain(492);
    expect([...getRelicAllowedTechIds(CORE, trees, 'Spanish', 4, 775)]).toContain(492);
    expect([...getRelicAllowedTechIds(CORE, trees, 'Saxons', 4, 125)]).toContain(1491);
    const wpIds = getRelicAllowedTechIds(CORE, trees, 'Armenians', 4, 1811);
    expect(wpIds.has(231) && wpIds.has(921)).toBe(true);
    expect([...getRelicAllowedTechIds(CORE, trees, 'Aztecs', 4, 125)]).toEqual(expect.arrayContaining([45, 46, 233, 316, 319, 438, 439, 441]));
    const coldWp = parseArenaRelicsQuery(new URLSearchParams('civ=Armenians&cu=1811&t=231'), '1v1', m1, 'Armenians');
    expect(coldWp.invalidFields).toEqual([]);
    expect(coldWp.state.t).toEqual([231]);
    for (const [civ, qs, expT] of [['Britons', 't=315', []], ['Bohemians', 't=785', []], ['Britons', 't=3,461', []], ['Britons', 't=231,315', [231]], ['Britons', 't=__proto__', []], ['Britons', 't=constructor', []]] as const) {
      const p = parseArenaRelicsQuery(new URLSearchParams(qs), '1v1', m1, civ, { core: CORE, trees, age: 4 });
      expect(p.invalidFields.some((f) => f.param === 't'), `${civ}:${qs}`).toBe(true);
      expect(p.state.t, `${civ}:${qs}`).toEqual(expT);
    }
  });
});
