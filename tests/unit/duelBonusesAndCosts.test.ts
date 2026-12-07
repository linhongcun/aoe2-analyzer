import { describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import { CORE } from '../../src/data/core';
import { ageComparison } from '../../src/domain/ageComparison';
import { buildBuildingCivRank } from '../../src/domain/buildingCivRank';
import { buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { calculateConstruction, DEFAULT_CONSTRUCTION } from '../../src/domain/construction';
import { damageSources } from '../../src/domain/damageBreakdown';
import { DAT } from '../../src/domain/datEffects';
import { countForBudget, fighterFrom, groupFight } from '../../src/domain/duel';
import {
  buildDuelBudgetErrorParts,
  DUEL_UNIT_REPLACED_NOTE,
  formatDuelBudgetErrorText,
  formatMixedUnitReplacedNote,
  isDuelExcludedUnit,
  replaceDuelUnitId,
  resolveSideBudgetCount,
  sanitizeMixedDuelUnits,
} from '../../src/domain/duelBudget';
import { canonDuelRelics, decodeDuelRelics } from '../../src/domain/duelParams';
import { fmtSide, parseSide } from '../../src/domain/duelState';
import { applicableTrainingTechs, quoteTraining } from '../../src/domain/duelTrainingCost';
import { activeRelicBonus, BONUS_SRC, bonusCoverage, CIV_BONUSES, civRelicBonus, GENERIC_FX, matchingGenericFx, TEAM_BLD, TEAM_BONUSES, TEAM_BUILDING_BONUSES, unitRelicBonus } from '../../src/domain/effects';
import { collapse } from '../../src/domain/family';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG, maxHealingHp } from '../../src/domain/garrisonHealing';
import { formatHp } from '../../src/domain/hpFormat';
import { decodeMixedDuel, emptyMixedDuel, encodeMixedDuel, mixedRawRelicsDirty } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { calculateProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { countForTime, fmtClock, realCostOf } from '../../src/domain/realCost';
import { parseRelicCount, readQueryRelics, sameSearchIgnoringRelics, stripQueryRelics, withQueryRelics } from '../../src/domain/relicParams';
import { allNumeric, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { unitAgeChanges } from '../../src/domain/unitAgeChanges';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { unitCost } from '../../src/domain/unitCost';
import { replaceUnitCiv } from '../../src/domain/unitDetailView';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { upgradeComparison, upgradePlan } from '../../src/domain/upgradeComparison';
import { wallAgeChange } from '../../src/features/buildings/components/WallAgeChanges';
import { buildEnterMixedParams, formatBreakEvenSide } from '../../src/features/duel/logic/duelKiteView';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { swapSingleDuelParams } from '../../src/features/duel/logic/duelSwap';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { DUEL_COST_MODEL, trainingLines } from '../../src/features/duel/logic/trainingCostView';
import { advanceUnitSimReturnState, createUnitSimReturnState, readUnitSimReturnSource } from '../../src/features/units/unitSimReturnProvenance';
import { ctx, techs, unit } from './helpers';

const byId = CORE.unitById;
const prodCtx = { core: CORE, trees: ctx.trees };
const eco = ecoRaw as unknown as {
  units: Record<string, { trainTime: number }>;
  civEco: Record<string, { effects: { attr?: string; target?: string; v?: number }[] }[]>;
};
const sim = (uid: number, civ: string, age: number, sel: number[] = []) => simulate(ctx, byId[uid]!, civ, age, new Set(sel), new Set());
const resolveMust = (uid: number, civ: string, age: number, t: 'f' | 'c' | number[] = 'f', relics = 0): Resolved => {
  const res = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs: t }, uid, relics);
  if (isUnavail(res)) throw new Error(`${civ} ${uid} unavailable`);
  return res;
};

describe('ageAutoEffects (#1324 / #1518)', () => {
  it('applies Scout LOS, Serjeant Castle stats, Eagle Scout 387 (fail-closed) & production/building auto-age scaling', () => {
    expect([1, 2, 3, 4].map((a) => sim(448, 'Armenians', a).los)).toEqual([4, 6, 8, 10]);
    expect([1, 2, 3, 4].map((a) => sim(448, 'Armenians', a).atk)).toEqual([3, 5, 5, 5]);
    for (const [uid, civ] of [[546, 'Armenians'], [441, 'Franks'], [1707, 'Poles']] as const) {
      expect([1, 2, 3, 4].map((a) => sim(uid, civ, a).los)).toEqual([4, 6, 8, 10]);
    }

    const s1660F = sim(1660, 'Sicilians', 2);
    const s1660C = sim(1660, 'Sicilians', 3);
    expect([s1660F.hp, s1660F.atk, s1660F.bt]).toEqual([50, 5, 16]);
    expect([s1660C.hp, s1660C.atk, s1660C.bt]).toEqual([75, 8, 12]);
    expect(fighterFrom(byId[1658]!, sim(1658, 'Sicilians', 3)).hp).toBe(75);
    expect(maxHealingHp(prodCtx, { ...DEFAULT_HEALING_CONFIG, civ: 'Sicilians', age: 3, unitId: 1660, techs: [] })).toBe(75);
    expect(calculateGarrisonHealing(prodCtx, { ...DEFAULT_HEALING_CONFIG, buildingId: 82, civ: 'Sicilians', age: 3, unitId: 1658, entry: 'enter', currentHp: '25', targetHp: '75', techs: [] }).maxHp).toBe(75);

    const azMul = eco.civEco.Aztecs!.flatMap((r) => r.effects).find((e) => e.attr === 'trainTime' && e.target === 'class:6')!.v!;
    expect(sim(751, 'Mayans', 3)).toMatchObject({ atk: 7 });
    expect(sim(751, 'Aztecs', 3).bt).toBeCloseTo(46 * azMul * 0.76, 5);
    expect(sim(751, 'Incas', 3).atk).toBe(4);
    expect(matchingGenericFx(byId[751]!, false, 3, () => false).some((g) => g.tech === 387)).toBe(false);
    expect(sim(753, 'Mayans', 3).bt).toBe(byId[753]!.tt);

    const pMayan = calculateProduction(prodCtx, { ...DEFAULT_PRODUCTION, techs: [], civ: 'Mayans', age: 3, rows: [{ unit: 751, building: 12, count: '1' }] });
    expect(pMayan.lines[0]!.seconds).toBeCloseTo(34.96, 6);
    const pFlem = calculateProduction(prodCtx, { ...DEFAULT_PRODUCTION, techs: [], civ: 'Burgundians', age: 3, rows: [{ unit: 1699, building: 12, count: '1' }] });
    expect(pFlem.lines[0]!.seconds).toBeCloseTo(14, 6);

    // Invalid generic bt rejected with warning
    GENERIC_FX.push({ tech: -1324, name: 'Bad', age: 3, req: [], civs: ['Franks'], pred: (x) => x.id === 83, fx: [{ s: 'bt', op: 'mul', v: 0 }], b: false });
    try {
      const r = calculateProduction(prodCtx, { ...DEFAULT_PRODUCTION, techs: [], civ: 'Franks', age: 3, rows: [{ unit: 83, building: 109, count: '1' }] });
      expect(r.lines[0]!.seconds).toBeCloseTo(eco.units['83']!.trainTime, 6);
      expect(r.warnings.some((w) => w.includes('未计入'))).toBe(true);
    } finally {
      GENERIC_FX.pop();
    }

    // Unit/building auto-age growth (#1518)
    expect(unitAgeChanges(byId[448]!, undefined, { generic: DAT.generic })?.state).toBe('ready');
    const wall72 = wallAgeChange(CORE.buildingById[72]!, DAT.generic);
    expect(wall72?.state === 'ready' && wall72.after).toBeCloseTo(250, 2);
    expect([1, 2, 3, 4].map((a) => simulateBuilding(ctx, CORE.buildingById[1665]!, 'Sicilians', a, new Set()).hp)).toEqual([625, 1250, 1500, 2250]);
    expect([1, 2, 3, 4].map((a) => simulateBuilding(ctx, CORE.buildingById[598]!, 'Franks', a, new Set()).los)).toEqual([6, 8, 10, 12]);
    const fullBld = (bid: number, civ: string) => simulateBuilding(ctx, CORE.buildingById[bid]!, civ, 4, allNumeric(buildingSimTechs(ctx, CORE.buildingById[bid]!, civ)));
    expect(fullBld(72, 'Byzantines').hp).toBeCloseTo(349.9795, 3);
    expect(fullBld(1806, 'Armenians').hp).toBe(2640);
    expect(fullBld(1189, 'Malay').los).toBe(27);
  });
});

describe('ownTeamBonus (#1481) & Lithuanians Relics (#1383)', () => {
  it('applies all 23 unit TEAM_BONUSES & 4 building TEAM_BLD automatically with idempotency and duel/rank sync', () => {
    expect(TEAM_BONUSES).toHaveLength(23);
    for (let i = 0; i < TEAM_BONUSES.length; i++) {
      const [civ, label, pred] = TEAM_BONUSES[i]!;
      const u = CORE.units.find((x) => x.civs.includes(civ) && pred(x))!;
      const steps: string[] = [];
      const auto = simulate(ctx, u, civ, 4, new Set(), new Set(), (s) => steps.push(s.source));
      expect(steps).toContain(`本方常驻团队加成：${label}`);
      expect(simulate(ctx, u, civ, 4, new Set(), new Set([i]))).toEqual(auto);
    }
    for (const [civ, uid, vs, delta] of [['Khitans', 567, '弓手', 2], ['Persians', 283, '弓手', 2], ['Varangians', 38, '步兵', 1], ['Saracens', 4, '标准建筑', 3]] as const) {
      const u = byId[uid]!;
      expect(simulate(ctx, u, civ, 4, new Set(), new Set()).bonus[vs]).toBe((u.atks.find(([n]) => n === vs)?.[1] ?? 0) + delta);
    }
    expect(buildUnitCivRank(ctx, byId[542]!, 4).champions.find((c) => c.col === 'rng')?.civs.map((c) => c.civ)).toEqual(['Khmer']);
    expect(simulate(ctx, byId[542]!, 'Romans', 4, allNumeric(simTechs(ctx, byId[542]!, 'Romans')), new Set()).minr).toBe(1);

    expect(TEAM_BUILDING_BONUSES.map(([c]) => c)).toEqual(['Cumans', 'Ethiopians', 'Malay', 'Wu']);
    for (const [civ] of TEAM_BUILDING_BONUSES) expect((TEAM_BLD[civ] ?? []).length).toBeGreaterThan(0);
    expect(formatHp(buildBuildingCivRank(prodCtx, CORE.buildingById[72]!, 4).rows[1]!.hp)).toBe('333.33');
    expect(simulateBuilding(ctx, CORE.buildingById[598]!, 'Ethiopians', 4, allNumeric(buildingSimTechs(ctx, CORE.buildingById[598]!, 'Ethiopians'))).los).toBe(23);
    expect(calculateConstruction(prodCtx, { ...DEFAULT_CONSTRUCTION, buildingId: 70, civ: 'Wu', age: 1, builders: '1', techs: [] }).single).toBeCloseTo(12.5, 6);

    // Duel own-team & legacy 5-part URL silent ignore
    const defA = { uid: 542, civ: 'Romans', age: 4, ageSet: true, techs: 'f' as const };
    expect(fmtSide(parseSide('542.Romans.4.f.1', defA))).toBe('542.Romans.4.f');
    const aAuto = resolveMust(542, 'Romans', 4);
    const bAuto = resolveMust(542, 'Khmer', 4);
    const nA = resolveSideBudgetCount('r', aAuto.training.price.cost, 0, { bud: 3000, vils: 10, mins: 10 }, unitTrainCount(aAuto.u)).count!;
    const nB = resolveSideBudgetCount('r', bAuto.training.price.cost, 0, { bud: 3000, vils: 10, mins: 10 }, unitTrainCount(bAuto.u)).count!;
    expect([nA, nB]).toEqual([26, 20]);
    expect(groupFight(aAuto.F, nA, bAuto.F, nB)).toMatchObject({ status: 'win', winner: 'a', aAlive: 18 });
  });

  it('isolates Lithuanians relic bonus (0-4), age gating, URL/swap/upgradeComparison & mixed codec', () => {
    expect((CIV_BONUSES['Lithuanians'] ?? []).filter(([pred]) => pred(byId[569]!))).toHaveLength(0);
    expect([BONUS_SRC['Lithuanians']?.['2'], bonusCoverage().manual]).toEqual(['dat', 0]);
    expect(civRelicBonus('Lithuanians')).toMatchObject({ minAge: 3, maxRelics: 4, perRelicAtk: 1 });
    for (const id of [38, 283, 569, 1234, 1236]) expect(unitRelicBonus('Lithuanians', byId[id]!)).not.toBeNull();
    expect([unitRelicBonus('Lithuanians', byId[1813]!), unitRelicBonus('Franks', byId[569]!)]).toEqual([null, null]);

    const fullPal = allNumeric(simTechs(ctx, byId[569]!, 'Lithuanians'));
    expect([0, 1, 2, 3, 4, 99].map((r) => simulate(ctx, byId[569]!, 'Lithuanians', 4, fullPal, new Set(), undefined, r).atk)).toEqual([16, 17, 18, 19, 20, 20]);
    expect(activeRelicBonus('Lithuanians', byId[38]!, 2, 3)).toBeNull();
    expect(damageSources(ctx, byId[569]!, 'Lithuanians', 4, fullPal, new Set(), 2).sources[0]!.source).toContain('驻守圣物 2 件');

    expect([parseRelicCount('0'), parseRelicCount('4'), parseRelicCount('5'), parseRelicCount('02')]).toEqual([0, 4, 0, 0]);
    expect(readQueryRelics('?tab=sim&relics=2')).toEqual({ value: 2, dirty: false });
    expect(withQueryRelics('?foo=a%23b&foo=2&tab=sim', 3)).toBe('?foo=a%23b&foo=2&tab=sim&relics=3');
    expect(sameSearchIgnoringRelics('?a=1', '?a=1&relics=3')).toBe(true);
    expect(stripQueryRelics('?a=1&relics=2')).toBe('?a=1');
    expect(replaceUnitCiv('/unit/569/Lithuanians/4', '?tab=sim&relics=2', 'Franks')).toEqual({ pathname: '/unit/569/Franks/4', search: '?tab=sim' });

    const st0 = createUnitSimReturnState({ pathname: '/unit/1236', search: '', hash: '' }, { pathname: '/unit/1236', search: '?tab=sim', hash: '' }, 1236, byId[1236]!.civs);
    const dstR = { pathname: '/unit/1236', search: '?tab=sim&relics=2', hash: '' };
    expect(advanceUnitSimReturnState(st0, { pathname: '/unit/1236', search: '?tab=sim', hash: '' }, dstR, 1236, byId[1236]!.civs, 'Lithuanians')).toBeUndefined();
    const st1 = advanceUnitSimReturnState(st0, { pathname: '/unit/1236', search: '?tab=sim', hash: '' }, dstR, 1236, byId[1236]!.civs, 'Lithuanians', 4);
    expect(readUnitSimReturnSource(st1, dstR, 1236, byId[1236]!.civs)).toEqual({ pathname: '/unit/1236', search: '', hash: '' });

    const sp = new URLSearchParams('a=569.Lithuanians.4.f.&b=569.Franks.4.f.&m=1&ra=3&rb=2');
    expect(decodeDuelRelics(sp)).toEqual({ a: 3, b: 2 });
    expect(canonDuelRelics(sp, { a: 3, b: 2 }, { a: 4, b: 0 }).get('rb')).toBeNull();
    const swapped = swapSingleDuelParams(new URLSearchParams('a=569.Lithuanians.4.f.&b=569.Franks.4.f.&m=1&ra=3'), resolveMust(569, 'Lithuanians', 4, 'f', 3), resolveMust(569, 'Franks', 4, 'f', 0), { mode: '1', na: 10, nb: 10, bud: 3000, vils: 10, mins: 5 });
    expect([swapped.get('ra'), swapped.get('rb')]).toEqual([null, '3']);
    expect(formatBreakEvenSide(resolveMust(569, 'Lithuanians', 4, 'f', 3))).toContain('驻守 3 件圣物');

    const ages0 = ageComparison(ctx, byId, { uid: 569, civ: 'Lithuanians', relics: 0 }, { uid: 569, civ: 'Franks', relics: 0 });
    const ages2 = ageComparison(ctx, byId, { uid: 569, civ: 'Lithuanians', relics: 2 }, { uid: 569, civ: 'Franks', relics: 0 });
    expect(ages2[3]!.a!.stats.atk - ages0[3]!.a!.stats.atk).toBe(2);
    expect(upgradePlan(ctx, byId, { uid: 569, civ: 'Lithuanians', age: 4, techs: [], relics: 2 })).toMatchObject({ ok: true, S: { atk: 16 } });
    expect(upgradeComparison(ctx, byId, { uid: 569, civ: 'Lithuanians', age: 4, techs: [], relics: 0 }, { uid: 569, civ: 'Lithuanians', age: 4, techs: [67], relics: 2 }, { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, { uid: 569, civ: 'Franks', age: 4, techs: 'f' }).ok).toBe(false);

    const enc = encodeMixedDuel({ rule: MIXED_RULE, data: 'DE-188329', a: { civ: 'Lithuanians', age: '4', techs: [], rows: [{ uid: '1236', qty: '15' }], relics: '2' }, b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '15' }] } });
    expect(decodeMixedDuel(enc).input.a.relics).toBe('2');
    expect(mixedRawRelicsDirty(enc)).toBe(false);
  });
});

describe('duelTrainingCost (#943) & Kipchak 1260 exclusion / budget errors (#1368)', () => {
  it('applies Kamandaran/Butalmapu pricing, early-age markers & fail-closed unsupported cost tech', () => {
    const kamandaran = techs.find((t) => t.en === 'Kamandaran')!;
    const butalmapu = techs.find((t) => t.en === 'Butalmapu')!;
    const crossbow = unit('Crossbowman');
    const bow = resolveMust(crossbow.id, 'Persians', 4, 'f');
    expect(bow.training.price.cost).toMatchObject({ Wood: 50, Gold: 0 });
    expect(countForBudget(bow.training.price.cost, 3000)).toBe(60);
    expect(resolveMust(crossbow.id, 'Persians', 4, [...presetUpTo(bow.avail, 4, 'Persians')]).training.price.cost).toMatchObject({ Wood: 25, Gold: 45 });

    const bolas = resolveMust(unit('Bolas Rider').id, 'Mapuche', 4, 'f');
    expect(bolas.sel.has(butalmapu.id)).toBe(true);
    expect(bolas.training.price.cost).toEqual({ Wood: 42.5, Gold: 47 });
    expect(trainingLines(bolas.training, bolas.sel).lines.find((l) => l.id === butalmapu.id)?.partial).toBe(true);
    expect(DUEL_COST_MODEL).toContain('一次研究费用不摊进每名训练价');

    const found = applicableTrainingTechs(ctx, crossbow, 'Persians', 4).filter((x) => x.supported);
    expect(quoteTraining(crossbow, 'Persians', 4, new Set(found.map((x) => x.tech.id)), found).price.cost).toEqual(unitCost(crossbow, 'Persians', 4, found.map((x) => x.tech)).cost);

    // Explicit early-age Bohemians Hand Cannoneer (age=3) keeps earlyAgeMarker; implicit/invalid age drops it
    const early = resolveMust(5, 'Bohemians', 3, []);
    expect(early.earlyAgeMarker).toEqual({ unitId: 5, civ: 'Bohemians', age: 3 });
    expect(early.training.price.discount.age).toBe(3);
    expect(quoteTraining(byId[5]!, 'Bohemians', 3, new Set(), applicableTrainingTechs(ctx, byId[5]!, 'Bohemians', 3), new Set()).price.discount.age).toBe(4);
    expect(resolve(ctx, byId, { uid: 5, civ: 'Bohemians', age: 3, ageSet: false, techs: [] }, 5)).not.toHaveProperty('earlyAgeMarker');
    expect(kamandaran.id).toBeGreaterThan(0);
  });

  it('excludes free Kipchak 1260 -> 1233, deduplicates unitOptionLabel & enforces zero/insufficient budget errors', () => {
    const singleUnits = collapse(CORE.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id)), CORE.fam).map((e) => e.u);
    const mixedUnits = CORE.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id));
    expect([singleUnits.length, mixedUnits.length]).toEqual([163, 247]);
    for (const list of [singleUnits, mixedUnits]) {
      const labels = list.map((u) => unitOptionLabel({ core: CORE }, u, list));
      expect(new Set(labels).size).toBe(labels.length);
    }
    expect(unitOptionLabel(prodCtx, byId[1260]!, CORE.units)).toBe('精锐钦察（库曼雇佣兵）');
    expect([isDuelExcludedUnit(1260), replaceDuelUnitId(1260)]).toEqual([true, 1233]);
    expect(DUEL_UNIT_REPLACED_NOTE).toContain('精锐钦察（库曼雇佣兵）');

    const base = emptyMixedDuel('DE-188329');
    const san = sanitizeMixedDuelUnits({ ...base, a: { ...base.a, civ: 'Cumans', rows: [{ uid: '1260', qty: '15' }] }, b: { ...base.b, civ: 'Cumans', rows: [{ uid: '1231', qty: '6' }, { uid: '1260', qty: '8' }] } });
    expect(san.positions).toEqual(['A 方第 1 行', 'B 方第 2 行']);
    expect(formatMixedUnitReplacedNote(san.positions)).toContain('A 方第 1 行、B 方第 2 行');

    // Colliding 1260 + 1233 stays blocked instead of creating duplicate 1233
    const col = sanitizeMixedDuelUnits({ ...base, a: { ...base.a, civ: 'Cumans', rows: [{ uid: '1260', qty: '15' }, { uid: '1233', qty: '8' }] }, b: { ...base.b, civ: 'Cumans', rows: [{ uid: '1260', qty: '10' }] } });
    expect(col.positions).toEqual(['B 方第 1 行']);
    expect(resolveMixedSide(ctx, CORE, col.input.a, 'a').army).toBeNull();

    // Budget errors: zero cost, insufficient resource, insufficient gather time & enter-mixed qty preservation
    expect([countForBudget(byId[1260]!.cost, 3000), countForBudget({ Food: 70, Gold: 50 }, 100), countForBudget(byId[1233]!.cost, 3000)]).toEqual([null, 0, 31]);
    const bud = { bud: 100, vils: 10, mins: 10 };
    const errRes = buildDuelBudgetErrorParts({ side: 'A', unitName: byId[1236]!.zh, resolved: resolveSideBudgetCount('r', byId[1236]!.cost, 0, bud) }, { side: 'B', unitName: byId[567]!.zh, resolved: resolveSideBudgetCount('r', byId[567]!.cost, 0, bud) }, bud)!;
    expect(formatDuelBudgetErrorText(errRes)).toContain('A 方预算 100 不够训练 1 个精锐烈堤司');

    const sideKip = resolveMust(1233, 'Cumans', 4);
    const secKip = realCostOf({ ...sideKip.disc, cost: sideKip.training.price.cost, exact: sideKip.training.price.exact }, sideKip.age, sideKip.civ).rc.total;
    expect([countForTime(secKip, 1, 3), fmtClock(secKip)]).toEqual([0, '3:17']);
    const rParams = buildEnterMixedParams(resolveMust(1236, 'Lithuanians', 4), resolveMust(567, 'Japanese', 4), 'r', { na: 10, nb: 10, cntA: 0, cntB: 1 }, { a: false, b: false });
    expect(JSON.parse(rParams.get('ma')!).rows).toEqual([{ uid: '1236', qty: '' }]);
  });
});
