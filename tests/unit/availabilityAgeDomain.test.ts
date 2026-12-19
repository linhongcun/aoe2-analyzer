import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { ECO as eco } from '../../src/data/eco';
import { ageComparison, unitAtAge } from '../../src/domain/ageComparison';
import { armyResearchChoices, evaluateArmyCost } from '../../src/domain/armyCost';
import { emptyArmyCost } from '../../src/domain/armyCostConfig';
import {
  availableUnitAge,
  EARLY_MILITARY_TECH_AGES,
  EARLY_UNIT_AGES,
  militaryTechAge,
  SPEARMAN_UNIT_ID,
  trainingUnitAge,
  treeNodeEarliestAge,
  treeRowAge,
} from '../../src/domain/availabilityAge';
import { duel, fighterFrom } from '../../src/domain/duel';
import { fmtSide, parseSide } from '../../src/domain/duelState';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION, productionBuildings, productionTechAge, type ProductionConfig } from '../../src/domain/production';
import { gatherModel } from '../../src/domain/realCost';
import { presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { evaluateTrainTotal, type TrainTotalConfig } from '../../src/domain/trainTotal';
import { techAvailable, unitAvailable } from '../../src/domain/unitAvailability';
import { upgradePlan } from '../../src/domain/upgradeComparison';
import { isUnavail, resolve, resolveSideAge, switchSideCiv } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { CORE_CATALOG as ctx, SIM_CTX as sim } from './helpers/coreContext';

const prodConfig = (overrides: Partial<ProductionConfig> = {}): ProductionConfig => ({ ...DEFAULT_PRODUCTION, techs: [], rows: [], ...overrides });
const trainConfig = (overrides: Partial<TrainTotalConfig> = {}): TrainTotalConfig => ({ civ: 'Franks', age: 3, ageRaw: null, techs: [], rows: [], ...overrides });

describe('全量 56 文明单位与军事科技提前解锁时代防漂移', () => {
  it('全部 56 文明单位与非经济科技最早时代与 trees.json 逐项对齐，锁定勃艮第 16 项经济排除与原型链安全', () => {
    expect(civs).toHaveLength(56);
    const unitMismatch: string[] = [];
    const expectedEarlyUnits: string[] = [];
    const techMismatch: string[] = [];
    const expectedEarlyTechs: string[] = [];
    const excludedEcoEarly: string[] = [];

    for (const civ of civs) {
      const seenU = new Map<number, number>();
      const seenT = new Map<number, number>();
      for (const block of ctx.trees.t[civ.en] ?? []) {
        for (const cell of block[3]) {
          if (cell[4] !== 1) continue;
          const age = treeRowAge(cell[0]);
          const map = cell[2] === 'u' ? seenU : cell[2] === 't' ? seenT : null;
          if (!map) continue;
          const prev = map.get(cell[3]);
          if (prev === undefined || age < prev) map.set(cell[3], age);
        }
      }
      for (const [uid, rowAge] of seenU) {
        const unit = ctx.core.unitById[uid]!;
        if (uid === SPEARMAN_UNIT_ID) {
          const exp = civ.en === 'Armenians' ? 1 : 2;
          expect([rowAge, trainingUnitAge(civ.en, uid, unit.age), availableUnitAge(civ.en, uid, unit.age, rowAge)]).toEqual([exp, exp, exp]);
          continue;
        }
        if (rowAge !== unit.age) expectedEarlyUnits.push(`${civ.en}:${uid}=${rowAge}`);
        if (availableUnitAge(civ.en, uid, unit.age, rowAge) !== rowAge || trainingUnitAge(civ.en, uid, unit.age) !== rowAge) unitMismatch.push(`${civ.en}:${uid}`);
        for (const age of [1, 2, 3, 4]) expect(unitAvailable(ctx, civ.en, uid, age)).toBe(age >= rowAge);
      }
      for (const [tid, rowAge] of seenT) {
        const tech = ctx.core.techById[tid]!;
        if (eco.ecoTechs[tid]) {
          if (rowAge !== tech.age) excludedEcoEarly.push(`${civ.en}:${tid}=${rowAge}`);
          expect(militaryTechAge(civ.en, tid, tech.age)).toBe(tech.age);
          continue;
        }
        if (rowAge !== tech.age) expectedEarlyTechs.push(`${civ.en}:${tid}=${rowAge}`);
        if (militaryTechAge(civ.en, tid, tech.age) !== rowAge || productionTechAge(tech, civ.en) !== rowAge) techMismatch.push(`${civ.en}:${tid}`);
        for (const age of [1, 2, 3, 4]) expect(techAvailable(ctx, civ.en, tid, age)).toBe(age >= rowAge);
      }
    }

    expect([unitMismatch, techMismatch]).toEqual([[], []]);
    expect(Object.entries(EARLY_UNIT_AGES).flatMap(([c, m]) => Object.entries(m).map(([id, a]) => `${c}:${id}=${a}`)).sort()).toEqual(expectedEarlyUnits.sort());
    expect(expectedEarlyUnits.sort()).toEqual([
      'Armenians:358=2', 'Armenians:359=3', 'Armenians:473=3', 'Armenians:567=3', 'Armenians:77=2',
      'Bohemians:5=3', 'Burgundians:283=3', 'Cumans:1258=2', 'Cumans:422=3', 'Khitans:474=3',
    ]);
    expect(Object.entries(EARLY_MILITARY_TECH_AGES).flatMap(([c, m]) => Object.entries(m).map(([id, a]) => `${c}:${id}=${a}`)).sort()).toEqual(expectedEarlyTechs.sort());
    expect(expectedEarlyTechs.sort()).toEqual(['Bohemians:47=3', 'Jurchens:377=3', 'Persians:436=3']);
    expect(excludedEcoEarly.sort()).toEqual([
      'Burgundians:12=3', 'Burgundians:13=2', 'Burgundians:14=1', 'Burgundians:15=3', 'Burgundians:182=2', 'Burgundians:202=1',
      'Burgundians:203=2', 'Burgundians:213=1', 'Burgundians:221=3', 'Burgundians:249=2', 'Burgundians:278=1', 'Burgundians:279=2',
      'Burgundians:48=2', 'Burgundians:55=1', 'Burgundians:65=2', 'Burgundians:906=1',
    ]);
    for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect([militaryTechAge(key, 47, 4), availableUnitAge(key, 474, 4, 4), trainingUnitAge(key, 474, 4)]).toEqual([4, 4, 4]);
    }
  });
});

describe('提前解锁单位与军事科技在 PK、生产、阵容费用与时代对比中的联动', () => {
  it('契丹 474、亚美尼亚 567/75 与波希米亚 5 的提前解锁与前置约束精确一致', () => {
    expect([treeNodeEarliestAge(ctx.trees, 'Khitans', 'u', 474), treeNodeEarliestAge(ctx.trees, 'Armenians', 'u', 567), treeNodeEarliestAge(ctx.trees, 'Armenians', 'u', 75)]).toEqual([3, 3, 2]);
    const khiC = resolve(sim, ctx.core.unitById, { uid: 474, civ: 'Khitans', age: 3, ageSet: true, techs: [] }, 474);
    expect(!isUnavail(khiC) && khiC.age === 3 && khiC.earlyAgeMarker?.age === 3).toBe(true);
    const khiF = resolve(sim, ctx.core.unitById, { uid: 474, civ: 'Khitans', age: 2, ageSet: true, techs: [] }, 474);
    expect(!isUnavail(khiF) && khiF.age === 4).toBe(true);
    expect(productionBuildings(ctx, prodConfig({ civ: 'Khitans', age: 2 }), ctx.core.unitById[474]!)).toEqual([]);
    expect(calculateProduction(ctx, decodeProduction('?civ=Khitans&age=3&rows=474%3A87%3A1').config).errors).toEqual([]);
    const khiArmy = evaluateArmyCost(ctx, { ...emptyArmyCost('Khitans', '3'), rows: [{ unit: 474, qty: '5' }] });
    expect([khiArmy.blocked, khiArmy.partial, khiArmy.ledger.find((e) => e.id === 218)?.cost]).toEqual([[], false, { Food: 450, Gold: 250 }]);
    expect(resolveMixedSide(sim, ctx.core, { civ: 'Khitans', age: '3', techs: [], rows: [{ uid: '474', qty: '5' }] }, 'a').errors).toEqual([]);
    expect(resolveMixedSide(sim, ctx.core, { civ: 'Khitans', age: '2', techs: [], rows: [{ uid: '474', qty: '5' }] }, 'a').errors.length).toBeGreaterThan(0);

    expect(calculateProduction(ctx, decodeProduction('?civ=Armenians&age=3&rows=567%3A12%3A1').config).errors).toEqual([]);
    expect(productionBuildings(ctx, prodConfig({ civ: 'Armenians', age: 2 }), ctx.core.unitById[567]!)).toEqual([]);
    expect([unitAvailable(ctx, 'Armenians', 75, 1), unitAvailable(ctx, 'Armenians', 75, 2), unitAvailable(ctx, 'Armenians', 93, 1), unitAvailable(ctx, 'Franks', 93, 1)]).toEqual([false, true, true, false]);
    expect([
      evaluateTrainTotal(ctx, trainConfig({ civ: 'Armenians', age: 1, rows: [{ unit: 75, qty: '3' }] })).lines[0]?.status,
      evaluateTrainTotal(ctx, trainConfig({ civ: 'Armenians', age: 2, rows: [{ unit: 75, qty: '3' }] })).lines[0]?.status,
    ]).toEqual(['unavail', 'ok']);
    expect([
      productionBuildings(ctx, prodConfig({ civ: 'Bohemians', age: 3, techs: [] }), ctx.core.unitById[5]!),
      productionBuildings(ctx, prodConfig({ civ: 'Bohemians', age: 3, techs: [47] }), ctx.core.unitById[5]!),
    ]).toEqual([[], [87]]);
    expect(gatherModel(1, 'Burgundians').rate).toEqual(gatherModel(2, '').rate);
  });

  it('女真 377、波斯 436、波希米亚 47 城堡放行、显式科技时代过滤与 trainTotal 提示', () => {
    for (const [civ, unit, techId, cost, otherCiv] of [
      ['Jurchens', 1904, 377, { Food: 500, Wood: 150 }, 'Khitans'],
      ['Persians', 39, 436, { Food: 200, Gold: 250 }, 'Huns'],
      ['Bohemians', 4, 47, { Food: 300, Gold: 200 }, 'Britons'],
    ] as const) {
      const cBase = { ...emptyArmyCost(civ, '3'), rows: [{ unit, qty: '1' }] };
      expect(armyResearchChoices(ctx, cBase)).toContain(techId);
      expect(evaluateArmyCost(ctx, { ...cBase, targets: [`t:${techId}`] }).ledger.find((e) => e.id === techId)).toMatchObject({ status: 'planned', cost });
      expect(evaluateArmyCost(ctx, { ...emptyArmyCost(civ, '2'), rows: [{ unit, qty: '1' }], targets: [`t:${techId}`] }).ledger.find((e) => e.id === techId)?.status).toBe('invalid');
      expect(armyResearchChoices(ctx, { ...emptyArmyCost(otherCiv, '3'), rows: [{ unit, qty: '1' }] })).not.toContain(techId);
      expect(armyResearchChoices(ctx, { ...emptyArmyCost(otherCiv, '4'), rows: [{ unit, qty: '1' }] })).toContain(techId);
      expect(resolveMixedSide(sim, ctx.core, { civ, age: '3', techs: [String(techId)], rows: [{ uid: String(unit), qty: '5' }] }, 'a').errors).toEqual([]);
    }

    const bohA = resolve(sim, ctx.core.unitById, { uid: 4, civ: 'Bohemians', age: 3, ageSet: true, techs: [47] }, 4);
    const bohC = resolve(sim, ctx.core.unitById, { uid: 4, civ: 'Bohemians', age: 3, ageSet: true, techs: 'c' }, 4);
    const britC = resolve(sim, ctx.core.unitById, { uid: 4, civ: 'Britons', age: 3, ageSet: true, techs: 'c' }, 4);
    const britA = resolve(sim, ctx.core.unitById, { uid: 4, civ: 'Britons', age: 3, ageSet: true, techs: [47] }, 4);
    const britBase = resolve(sim, ctx.core.unitById, { uid: 4, civ: 'Britons', age: 3, ageSet: true, techs: [] }, 4);
    if (isUnavail(bohA) || isUnavail(bohC) || isUnavail(britC) || isUnavail(britA) || isUnavail(britBase)) throw new Error('expected archers');
    expect([bohA.sel.has(47), britA.sel.has(47), bohA.S.atk, britA.S.atk, bohC.sel.has(47), britC.sel.has(47), bohC.S.atk]).toEqual([
      true, false, britBase.S.atk + 1, britBase.S.atk, true, false, britC.S.atk + 1,
    ]);
    expect(presetUpTo(simTechs(sim, ctx.core.unitById[5]!, 'Bohemians'), 3, 'Bohemians').has(47)).toBe(false);

    const jurR = resolve(sim, ctx.core.unitById, { uid: 1904, civ: 'Jurchens', age: 3, ageSet: true, techs: [377] }, 1904);
    const khiR = resolve(sim, ctx.core.unitById, { uid: 1904, civ: 'Khitans', age: 3, ageSet: true, techs: [377] }, 1904);
    if (isUnavail(jurR) || isUnavail(khiR)) throw new Error('expected rocket');
    expect([jurR.sel.has(377), khiR.sel.has(377), jurR.S.rng]).toEqual([true, false, khiR.S.rng + 1]);

    const perC = resolve(sim, ctx.core.unitById, { uid: 39, civ: 'Persians', age: 3, ageSet: true, techs: [436] }, 39);
    const hunC = resolve(sim, ctx.core.unitById, { uid: 39, civ: 'Huns', age: 3, ageSet: true, techs: [436] }, 39);
    if (isUnavail(perC) || isUnavail(hunC)) throw new Error('expected CA');
    expect([perC.sel.has(436), hunC.sel.has(436), perC.S.ma, perC.S.pa]).toEqual([true, false, hunC.S.ma + 1, hunC.S.pa + 2]);
    const up = upgradePlan(sim, ctx.core.unitById, { uid: 39, civ: 'Persians', age: 3, techs: 'c' });
    expect(up.ok && up.sel.has(436)).toBe(true);

    expect(evaluateTrainTotal(ctx, trainConfig({ civ: 'Jurchens', age: 2, techs: [377], rows: [{ unit: 4, qty: '1' }] })).techs.find((t) => t.id === 377)?.invalidReason).toContain('城堡时代起可研究');
    expect(evaluateTrainTotal(ctx, trainConfig({ civ: 'Persians', age: 2, techs: [436], rows: [{ unit: 4, qty: '1' }] })).techs.find((t) => t.id === 436)?.invalidReason).toContain('城堡时代起可研究');
  });

  it('模拟链路与 PK 一致、unitAtAge/ageComparison 全量回溯与切文明 resolveSideAge 裁剪', () => {
    const byId = ctx.core.unitById;
    for (const opp of ['Muisca', 'Incas', 'Mapuche', 'Tupi']) {
      const aSel = presetUpTo(simTechs(sim, byId[24]!, 'Bohemians'), 3, 'Bohemians');
      const bSel = presetUpTo(simTechs(sim, byId[2552]!, opp), 3, opp);
      const aStats = simulate(sim, byId[24]!, 'Bohemians', 3, aSel, new Set());
      const bStats = simulate(sim, byId[2552]!, opp, 3, bSel, new Set());
      const aRes = resolve(sim, byId, parseSide(fmtSide({ uid: 24, civ: 'Bohemians', age: 3, techs: 'c' }), { uid: 24, civ: 'Bohemians', age: 3, techs: 'c' }), 24);
      const bRes = resolve(sim, byId, parseSide(fmtSide({ uid: 2552, civ: opp, age: 3, techs: 'c' }), { uid: 2552, civ: opp, age: 3, techs: 'c' }), 2552);
      if (isUnavail(aRes) || isUnavail(bRes)) throw new Error('expected sides');
      expect([aSel.has(47), aStats, bStats, duel(fighterFrom(byId[24]!, aStats), fighterFrom(byId[2552]!, bStats))]).toEqual([true, aRes.S, bRes.S, duel(aRes.F, bRes.F)]);
    }

    for (const [uid, civ, exp] of [
      [474, 'Khitans', [null, null, 474, 474]], [474, 'Huns', [null, null, 39, 474]], [567, 'Armenians', [74, 77, 567, 567]],
      [75, 'Armenians', [74, 75, 75, 75]], [5, 'Bohemians', [null, null, 5, 5]], [283, 'Burgundians', [null, null, 283, 283]],
      [422, 'Cumans', [null, 1258, 422, 422]], [359, 'Armenians', [93, 358, 359, 359]], [359, 'Franks', [null, 93, 358, 359]],
    ] as [number, string, [number | null, number | null, number | null, number | null]][]) {
      for (const age of [1, 2, 3, 4] as const) {
        expect([unitAtAge(byId, uid, civ, age, ctx.trees)?.id ?? null, unitAtAge(byId, uid, civ, age)?.id ?? null]).toEqual([exp[age - 1], exp[age - 1]]);
      }
    }
    const rows = ageComparison(sim, byId, { uid: 474, civ: 'Khitans' }, { uid: 567, civ: 'Armenians' });
    expect(rows.map((r) => [r.age, r.a?.u.id ?? null, r.b?.u.id ?? null])).toEqual([[1, null, 74], [2, null, 77], [3, 474, 567], [4, 474, 567]]);

    const sideData = { byId, techById: ctx.core.techById, trees: ctx.trees };
    const hca = byId[474]!;
    expect(resolveSideAge(sideData, 'Khitans', hca, 3, true)).toEqual({ age: 3, earlyAgeMarker: { unitId: 474, civ: 'Khitans', age: 3 } });
    expect([resolveSideAge(sideData, 'Huns', hca, 3, true).age, resolveSideAge(sideData, 'Khitans', hca, 3, false).age]).toEqual([4, 4]);
    const fromPer = switchSideCiv(sideData, { uid: 474, civ: 'Persians', age: 3, ageSet: true, techs: [199, 436] }, hca, 'Khitans');
    expect(fromPer.techs).toEqual([199]);
    const fromBoh = switchSideCiv(sideData, { uid: 474, civ: 'Bohemians', age: 3, ageSet: true, techs: [47] }, hca, 'Khitans');
    expect(fromBoh.techs).toEqual([]);
  });
});
