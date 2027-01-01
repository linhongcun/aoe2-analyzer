import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ageComparison, unitAtAge } from '../../src/domain/ageComparison';
import { militaryTechAge } from '../../src/domain/availabilityAge';
import { splitMechTagSegments } from '../../src/domain/civRankShared';
import { damageBreakdown, damageSources } from '../../src/domain/damageBreakdown';
import { costSum, countForBudget, damagePerHit, duel, fighterFrom, groupFight, oneVOneFight } from '../../src/domain/duel';
import { fmtSide, parseSide, parseUpgradeSide } from '../../src/domain/duelState';
import { applicableTrainingTechs, quoteTraining, selectTrainingIds } from '../../src/domain/duelTrainingCost';
import { applicableUnmodeledTechIds, collectDuelUnmodeled, detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { varangianGold } from '../../src/domain/generateResource';
import { duelToTrainTotal } from '../../src/domain/productionTransfer';
import { detectScriptedUnmodeled, SCRIPTED_UNMODELED_DATA } from '../../src/domain/scriptedUnmodeled';
import { applicableSimCostTechs, presetCostTechIds } from '../../src/domain/simEffectiveCost';
import { resolveAuditOpponent, runSimTechAudit } from '../../src/domain/simTechAudit';
import { resolveSimWorkbenchState } from '../../src/domain/simWorkbench';
import { allNumeric, makeSimContext, presetUpTo, simTechs, simulate, type SimContext } from '../../src/domain/simulator';
import { classifyTechDataConsumption } from '../../src/domain/techDataConsumption';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import type { Tech, Unit } from '../../src/domain/types';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { upgradeCombatAvailable, upgradeComparison, upgradePlan, type UpgradeSide } from '../../src/domain/upgradeComparison';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { mixedTrainingTransfer } from '../../src/features/duel/logic/mixedTrainingTransfer';
import { trainingLines } from '../../src/features/duel/logic/trainingCostView';
import { varangianPkNotes } from '../../src/features/duel/logic/varangianNotes';
import { decodeTrainTotal } from '../../src/features/production/trainTotalCodec';
import { CORE_CATALOG, SIM_CTX as ctx, TREES as trees } from './helpers/coreContext';

const techByEn = (en: string) => CORE.techs.find((t) => t.en === en)!;
const simSide = (id: number, civ: string, age = 4) => {
  const u = CORE.unitById[id]!;
  const S = simulate(ctx, u, civ, age, presetUpTo(simTechs(ctx, u, civ), age, civ), new Set());
  return { u, S, F: fighterFrom(u, S) };
};
const upgSide = (techs: UpgradeSide['techs'] = [], rest: Partial<UpgradeSide> = {}): UpgradeSide => ({ uid: 38, civ: 'Byzantines', age: 3, techs, ...rest });
const upgComp = (before: UpgradeSide, current: UpgradeSide, b = upgSide([], { uid: 358 })) => upgradeComparison(ctx, CORE.unitById, before, current, b, b);
const upgPlan = (spec: UpgradeSide, c = ctx) => {
  const r = upgradePlan(c, CORE.unitById, spec);
  if (!r.ok) throw new Error(r.reason);
  return r;
};
const changedTech = (id: number, changes: Partial<Tech>): SimContext => makeSimContext(CORE.techs.map((t) => (t.id === id ? { ...t, ...changes } : t)), trees);

function pickIds(spec: 'f' | 'c' | number[], unit: Unit, civ: string, age: number) {
  const avail = simTechs(ctx, unit, civ);
  const costs = applicableTrainingTechs(ctx, unit, civ, age);
  return { avail, costs, ids: selectTrainingIds(spec, avail, age, costs, civ, unit.id, unit.chargeType ?? 0, unit.combatAbility ?? 0, unit.cls) };
}

const UNMODELED_20: readonly [number, string, number, 3 | 4, string][] = [
  [513, 'Slavs', 567, 4, 'splash'], [783, 'Poles', 1707, 4, 'splash'], [61, 'Byzantines', 553, 4, 'splash'],
  [1393, 'Tupi', 2581, 4, 'on-hit'], [1006, 'Khitans', 358, 3, 'damage-reflection'], [1379, 'Mapuche', 7, 3, 'pass-through'],
  [1069, 'Shu', 492, 4, 'multi-projectile'], [623, 'Khmer', 542, 4, 'multi-projectile'], [485, 'Mayans', 7, 3, 'multi-projectile'],
  [909, 'Italians', 529, 3, 'charge'], [579, 'Berbers', 330, 4, 'regen'], [831, 'Dravidians', 1132, 3, 'regen'],
  [575, 'Ethiopians', 550, 4, 'splash'], [997, 'Jurchens', 1948, 4, 'multi-projectile'], [1081, 'Wu', 1948, 4, 'multi-projectile'],
  [573, 'Portuguese', 5, 4, 'projectile-guidance'], [1473, 'Varangians', 38, 3, 'armor-strip'], [1474, 'Varangians', 2704, 4, 'on-hit'],
  [922, 'Armenians', 527, 3, 'splash'], [464, 'Byzantines', 1795, 3, 'splash'],
];

describe('升级前后对比、科技闭包与严格链接编解码', () => {
  it('锻造/铸铁/畜牧/零变更对比、风琴炮/炸药桶/僧侣语义与前置闭包', () => {
    const forge = upgComp(upgSide(), upgSide([67]), upgSide());
    if (!forge.ok) throw new Error(forge.reason);
    const ind = (ids: number[]) => fighterFrom(CORE.unitById[38]!, simulate(ctx, CORE.unitById[38]!, 'Byzantines', 3, new Set(ids), new Set()));
    expect([forge.beforeResult, forge.currentResult]).toEqual([duel(ind([]), ind([])), duel(ind([67]), ind([]))]);
    expect([forge.beforeResult.ab.dmg, forge.currentResult.ab.dmg, forge.beforeResult.ab.hits, forge.currentResult.ab.hits, forge.beforeResult.winner, forge.currentResult.winner, forge.cost, forge.time]).toEqual([
      8, 9, 13, 12, 'draw', 'a', { Food: 150 }, 50,
    ]);
    expect([forge.beforeResult.ab.time, forge.currentResult.ab.time]).toEqual([expect.closeTo(21.6), expect.closeTo(19.8)]);

    const ic = upgComp(upgSide([67]), upgSide([68]));
    expect(ic.ok && [ic.beforeResult.ab.dmg, ic.currentResult.ab.dmg, ic.beforeResult.ab.hits, ic.currentResult.ab.hits, ic.added.map((t) => t.id), ic.cost, ic.time]).toEqual([
      11, 12, 5, 5, [68], { Food: 220, Gold: 120 }, 75,
    ]);
    const husb = upgComp(upgSide([67]), upgSide([67, 39]));
    expect(husb.ok && [husb.before.S.spd, husb.current.S.spd, husb.currentResult, husb.cost, husb.time]).toEqual([
      expect.closeTo(1.35), expect.closeTo(1.485), husb.ok ? husb.beforeResult : null, { Food: 150 }, 40,
    ]);
    const noop = upgComp(upgSide([68]), upgSide([67, 68]));
    expect(noop.ok && [noop.added, noop.removed, noop.cost, noop.time]).toEqual([[], [], {}, 0]);

    const organ = upgComp(upgSide([], { uid: 1001, civ: 'Portuguese' }), upgSide([], { uid: 1001, civ: 'Portuguese' }), upgSide());
    expect(organ.ok && [organ.beforeResult.ab.dmg, organ.beforeResult.ab.expDmg, organ.beforeResult.ab.hits, upgradeCombatAvailable(organ)]).toEqual([4, 4, 25, true]);
    const petard = upgComp(upgSide([], { uid: 440 }), upgSide([], { uid: 440 }), upgSide());
    expect(petard.ok && [petard.currentResult.ab.time, petard.currentResult.ab.dps, upgradeCombatAvailable(petard)]).toEqual([null, null, false]);
    const monk = upgComp(upgSide([], { uid: 125 }), upgSide([], { uid: 125 }), upgSide());
    expect(monk.ok && [monk.currentResult.ab.canAttack, monk.currentResult.winner, monk.currentResult.remaining, upgradeCombatAvailable(monk)]).toEqual([false, 'b', 100, true]);

    const vil = upgSide([], { uid: 83, civ: 'Incas', age: 2 });
    expect(upgPlan({ ...vil, techs: [67] }).S).toEqual(upgPlan(vil).S);

    // 闭包、去重、不退款与预设展开
    const closure = upgComp(upgSide(), upgSide([68, 68]));
    expect(closure.ok && [closure.current.spec.techs, closure.addedPrerequisites.map((t) => t.id), closure.cost, closure.time]).toEqual([[67, 68], [67], { Food: 370, Gold: 120 }, 125]);
    const swapDiff = upgComp(upgSide([67, 39]), upgSide([68]));
    expect(swapDiff.ok && [swapDiff.added.map((t) => t.id), swapDiff.removed.map((t) => t.id), swapDiff.cost]).toEqual([[68], [39], { Food: 220, Gold: 120 }]);
    const clearAll = upgComp(upgSide([68]), upgSide());
    expect(clearAll.ok && [clearAll.removed.map((t) => t.id), clearAll.cost, clearAll.time]).toEqual([[67, 68], {}, 0]);

    for (const preset of ['f', 'c'] as const) {
      const r = upgPlan(upgSide(preset));
      expect(r.spec.techs).toEqual([...presetUpTo(simTechs(ctx, CORE.unitById[38]!, 'Byzantines'), 3, 'Byzantines')].sort((a, b) => a - b));
    }
    const bal = techByEn('Ballistics');
    const cPre = changedTech(68, { pre: bal.id });
    expect(upgPlan(upgSide([68]), cPre).prerequisites.map((t) => t.id)).toEqual([bal.id]);
    expect(upgradePlan(cPre, CORE.unitById, upgSide([bal.id])).ok).toBe(false);
    for (const badCtx of [changedTech(67, { pre: 68 }), changedTech(68, { pre: 999999 }), changedTech(67, { age: 4 }), changedTech(68, { pre: techByEn('Blast Furnace').id })]) {
      expect(upgradePlan(badCtx, CORE.unitById, upgSide([68])).ok).toBe(false);
    }
  });

  it('非法计划、上下文失效与 parseUpgradeSide 严格链接编解码', () => {
    const badPlans: Partial<UpgradeSide>[] = [
      { uid: 999999 }, { civ: 'MissingCiv' }, { civ: 'Aztecs' }, { age: 2 }, { age: 5 }, { age: 3.5 },
      { techs: [999999] }, { techs: [67.5] }, { techs: [techByEn('Plate Barding Armor').id] },
      { techs: [techByEn('Blast Furnace').id] }, { techs: [techByEn('Fletching').id] }, { techs: [techByEn('Conscription').id], age: 4 },
    ];
    for (const ch of badPlans) expect(upgradePlan(ctx, CORE.unitById, upgSide([], ch)).ok).toBe(false);
    for (const ch of [{ uid: 358 }, { civ: 'Franks' }, { age: 4 }] satisfies Partial<UpgradeSide>[]) expect(upgComp(upgSide(), upgSide([], ch)).ok).toBe(false);
    const fixedB = upgSide([], { uid: 358 });
    for (const ch of [{ uid: 38 }, { civ: 'Franks' }, { age: 4 }, { techs: [67] }] satisfies Partial<UpgradeSide>[]) {
      expect(upgradeComparison(ctx, CORE.unitById, upgSide(), upgSide([67]), fixedB, { ...fixedB, ...ch }).ok).toBe(false);
    }
    const full = upgPlan(upgSide('c'));
    expect(upgradeComparison(ctx, CORE.unitById, upgSide(), upgSide([67]), upgSide('f'), { ...full.spec, techs: [...full.spec.techs].reverse().concat(full.spec.techs) }).ok).toBe(true);

    const raw4 = '38.Byzantines.3.39-67-68';
    expect([
      fmtSide(parseUpgradeSide(raw4)!), fmtSide(parseUpgradeSide('38.Byzantines.3.')!),
      fmtSide(parseUpgradeSide('38.Byzantines.3.39-67-68.0-1')!), fmtSide(parseUpgradeSide('38.Byzantines.3..')!),
      parseUpgradeSide('38.Byzantines.3.f')?.techs, parseUpgradeSide('38.Byzantines.3.f', false),
    ]).toEqual([raw4, '38.Byzantines.3.', raw4, '38.Byzantines.3.', 'f', null]);
    const overflow = '9'.repeat(400);
    for (const bad of [null, '', '38.Byzantines.3', '38.Byzantines.5.', '38.Byzantines.3.67-bad', '38.Byzantines.3.67.abc', '38.Byzantines.3.67..extra', '38.Byzantines.3.67.0.1', '38.Byzantines.3..-1', '9007199254740992.Byzantines.3.', `38.Byzantines.3.${overflow}`, `38.Byzantines.3..${overflow}`]) {
      expect(parseUpgradeSide(bad), String(bad)).toBeNull();
    }
    const fb = { uid: 569, civ: 'Franks', age: 4, techs: 'f' as const };
    expect(parseSide('38.Byzantines..f', fb)).toMatchObject({ uid: 38, age: 4, ageSet: false, techs: 'f' });
  });
});

describe('满科技未建模盲区、马普切 1380、瓦兰吉产金/标注、逐击来源与跨时代对比', () => {
  it('20 项未建模科技满科技勾选、马普切 1380 折扣与 9 项脚本盲区', () => {
    for (const [id, civ, unitId, age, kind] of UNMODELED_20) {
      const u = CORE.unitById[unitId]!;
      const { avail, ids: impIds } = pickIds('f', u, civ, 4);
      const entry = avail.find((a) => a.t.id === id)!;
      if (entry.ef === null) expect(presetUpTo(avail, 4, civ).has(id)).toBe(false);
      expect([impIds.has(id), pickIds('c', u, civ, 3).ids.has(id), pickIds([], u, civ, 4).ids.size]).toEqual([true, age === 3, 0]);
      const mechs = detectUnitUnmodeled({ unit: u, civ, age: 4, selectedTechs: [...impIds].map((x) => CORE.techById[x]!).filter(Boolean) });
      expect(mechs.some((m) => m.techId === id || m.kind === kind), `${civ}:${unitId}:${id}`).toBe(true);
    }

    const u567 = CORE.unitById[567]!;
    const fullA = pickIds('f', u567, 'Slavs', 4).ids;
    const fullB = pickIds('f', u567, 'Japanese', 4).ids;
    const [sOn, sOff, sB] = [simulate(ctx, u567, 'Slavs', 4, fullA, new Set()), simulate(ctx, u567, 'Slavs', 4, new Set([...fullA].filter((x) => x !== 513)), new Set()), simulate(ctx, u567, 'Japanese', 4, fullB, new Set())];
    expect(sOn).toEqual(sOff);
    expect(oneVOneFight(fighterFrom(u567, sOn), fighterFrom(u567, sB))).toEqual(oneVOneFight(fighterFrom(u567, sOff), fighterFrom(u567, sB)));
    expect(groupFight(fighterFrom(u567, sOn), 30, fighterFrom(u567, sB), 30)).toEqual(groupFight(fighterFrom(u567, sOff), 30, fighterFrom(u567, sB), 30));
    const mixView = resolveMixedSide(ctx, CORE, { civ: 'Slavs', age: '4', techs: [], rows: [{ uid: '567', qty: '10' }] }, 'a');
    expect(mixView.techs.find((o) => o.t.id === 513)?.unmodeled).toBe(true);
    expect(mixView.techs.filter((o) => (o.numeric || o.unmodeled || o.cost || o.partial) && militaryTechAge('Slavs', o.t.id, o.t.age) <= 4).map((o) => o.t.id)).toContain(513);

    for (const [uid, cost, cnt, spent] of [[2566, { Food: 55, Gold: 34 }, 33, 2937], [2568, { Food: 55, Gold: 34 }, 33, 2937], [2569, { Wood: 42.5, Gold: 47 }, 33, 2953.5], [2571, { Wood: 42.5, Gold: 47 }, 33, 2953.5]] as const) {
      const u = CORE.unitById[uid]!;
      const { costs, ids } = pickIds('f', u, 'Mapuche', 4);
      const q = quoteTraining(u, 'Mapuche', 4, ids, costs);
      expect([ids.has(1380), pickIds('c', u, 'Mapuche', 3).ids.has(1380), countForBudget(q.price.cost, 3000), cnt * costSum(q.price.cost), trainingLines(q, ids).lines.some((l) => l.kind === 'applied' && l.partial), presetCostTechIds(applicableSimCostTechs(ctx, u, 'Mapuche'), 4).has(1380)]).toEqual([
        true, false, cnt, spent, true, true,
      ]);
      expect(q.price.cost).toEqual(cost);
    }
    expect(pickIds('f', CORE.unitById[93]!, 'Mapuche', 4).ids.has(1380)).toBe(false);
    expect(evaluateTrainTotal(CORE_CATALOG, duelToTrainTotal(CORE_CATALOG, { side: 'a', unit: CORE.unitById[2568]!, civ: 'Mapuche', age: 4, count: 33, techs: 'f' }).config)).toMatchObject({
      incomplete: true, lines: [expect.objectContaining({ cost: { Food: 55, Gold: 34 } })],
    });
    const mixPlan = mixedTrainingTransfer(CORE_CATALOG, { civ: 'Mapuche', age: '4', techs: ['1380'], rows: [{ uid: '2568', qty: '10' }] }, 'a', resolveMixedSide(ctx, CORE, { civ: 'Mapuche', age: '4', techs: ['1380'], rows: [{ uid: '2568', qty: '10' }] }, 'a'));
    expect('to' in mixPlan && evaluateTrainTotal(CORE_CATALOG, decodeTrainTotal(new URL(mixPlan.to, 'https://example.test').search).config).incomplete).toBe(true);

    // 9 项脚本盲区 + UnitCivRank 同步
    expect([civs.length, CORE.techById[910]!.civs.length, CORE.techById[910]!.civs.includes('Spanish')]).toEqual([56, 12, false]);
    for (const e of SCRIPTED_UNMODELED_DATA.techs) {
      const t = CORE.techById[e.techId]!;
      expect([t.en, classifyTechDataConsumption(t, false, { unitById: CORE.unitById }).kind]).toEqual([e.techEn, 'consumed']);
    }
    expect(detectUnitUnmodeled({ unit: CORE.unitById[1951]!, civ: 'Wei', age: 4, selectedTechs: [] }).map((x) => x.pill)).toEqual(['击杀属性成长']);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[726]!, civ: 'Aztecs', age: 4, selectedTechs: [] }).map((x) => x.pill)).toEqual(['击杀攻击成长']);
    const [wagon, hc, arb, champ] = [CORE.unitById[1706]!, CORE.unitById[5]!, CORE.unitById[492]!, CORE.unitById[567]!];
    expect(collectDuelUnmodeled([{ side: 'a', badge: 'A1', unit: wagon, civ: 'Bohemians', age: 4, selectedTechs: [] }, { side: 'a', badge: 'A2', unit: hc, civ: 'Bohemians', age: 4, selectedTechs: [] }, { side: 'b', badge: 'B1', unit: arb, civ: 'Britons', age: 4, selectedTechs: [] }]).find((e) => e.unit.id === 1706)?.mechanisms.map((x) => x.pill)).toEqual(['多弹丸 / 副弹丸', '后排远程减伤']);
    expect(collectDuelUnmodeled([{ side: 'a', badge: 'A', unit: wagon, civ: 'Bohemians', age: 4, selectedTechs: [] }, { side: 'b', badge: 'B', unit: arb, civ: 'Britons', age: 4, selectedTechs: [] }]).find((e) => e.unit.id === 1706)?.mechanisms.map((x) => x.pill)).toEqual(['多弹丸 / 副弹丸']);
    expect([
      pickIds('f', CORE.unitById[532]!, 'Italians', 4).ids.has(910), pickIds('f', CORE.unitById[532]!, 'Spanish', 4).ids.has(910),
      pickIds('c', CORE.unitById[359]!, 'Shu', 3).ids.has(1070), pickIds('f', CORE.unitById[7]!, 'Shu', 4).ids.has(1070),
      pickIds('f', CORE.unitById[441]!, 'Khitans', 4).ids.has(1007), pickIds('f', CORE.unitById[474]!, 'Khitans', 4).ids.has(1007),
      pickIds('c', CORE.unitById[359]!, 'Danes', 3).ids.has(1484), pickIds('f', CORE.unitById[546]!, 'Danes', 4).ids.has(1484),
      pickIds('f', CORE.unitById[359]!, 'Saxons', 4).ids.has(1464), pickIds('c', CORE.unitById[359]!, 'Saxons', 3).ids.has(1464),
    ]).toEqual([true, false, true, false, true, false, true, false, true, false]);
    const wuTechs = [...pickIds('f', CORE.unitById[1970]!, 'Wu', 4).ids].map((id) => CORE.techById[id]!);
    const galley = CORE.unitById[442]!;
    const demoShip = CORE.unitById[528]!;
    const newPill = '对船与建筑火伤 · 赤壁战术';
    expect([
      detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [galley] }).some((m) => m.pill === newPill),
      detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [champ] }).some((m) => m.techId === 1080),
      detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [], opponentHasBuildings: true }).some((m) => m.pill === newPill),
      detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [champ], opponentHasBuildings: true }).some((m) => m.pill === newPill),
      detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [], opponentHasBuildings: false }).some((m) => m.techId === 1080),
      detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs }).some((m) => m.techId === 1080),
      detectUnitUnmodeled({ unit: demoShip, civ: 'Wu', age: 4, selectedTechs: [CORE.techById[1080]!] }).some((m) => m.pill === newPill),
      detectScriptedUnmodeled({ unit: CORE.unitById[1968]!, civ: 'Wu', selectedTechs: [CORE.techById[1080]!], opponents: [], opponentHasBuildings: true }).map((m) => m.pill),
      detectScriptedUnmodeled({ unit: CORE.unitById[1968]!, civ: 'Wu', selectedTechs: [CORE.techById[1080]!], opponents: [champ], opponentHasBuildings: false }),
      collectDuelUnmodeled([{ side: 'a', badge: 'A1', unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponentHasBuildings: true }])[0]?.mechanisms.some((m) => m.pill === newPill),
      collectDuelUnmodeled([{ side: 'a', badge: 'A1', unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponentHasBuildings: false }]).some((e) => e.mechanisms.some((m) => m.techId === 1080)),
    ]).toEqual([true, false, true, true, false, false, true, [newPill], [], true, false]);

    const halbRank = buildUnitCivRank(ctx, CORE.unitById[359]!, 4);
    expect([
      halbRank.rows.find((r) => r.civ === 'Shu')?.unmodeledPills.includes('相邻额外生命 · 盘蛇阵'),
      halbRank.rows.find((r) => r.civ === 'Danes')?.unmodeledPills.includes('失血提高攻击 · 哈马思克'),
      halbRank.rows.find((r) => r.civ === 'Saxons')?.unmodeledPills.includes('成群额外护甲 · 盾墙'),
      buildUnitCivRank(ctx, CORE.unitById[1706]!, 4).rows.find((r) => r.civ === 'Bohemians')?.unmodeledPills.includes('后排远程减伤'),
      splitMechTagSegments('未计入：沉没爆炸 · 燃烧弹').map((s) => s.text + (s.spaceAfter ? ' ' : '')).join(''),
      allNumeric(simTechs(ctx, u567, 'Slavs')).has(513),
      applicableUnmodeledTechIds(simTechs(ctx, u567, 'Slavs'), 567, 0, 0, u567.cls).has(513),
    ]).toEqual([true, true, true, false, '未计入：沉没爆炸 · 燃烧弹', false, true]);
  });

  it('瓦兰吉产金/PK 标注、逐击来源与多弹丸、跨时代对比', () => {
    const vg = simSide(2704, 'Varangians');
    const teut = simSide(567, 'Teutons');
    const r = duel(vg.F, teut.F);
    expect([vg.S.rof, teut.F.hp, r.winner, r.duration, r.remaining]).toEqual([expect.closeTo(1.6), 70, 'b', 6, 10]);
    const g = varangianGold(2704, 'Varangians', r.duration)!;
    expect(g).toMatchObject({ resOut: 3, resMul: 297, value: 0.015909, base: 50, autoMul: 1.3333 });
    expect([Math.round(g.gold * 10) / 10, Math.round(varangianGold(2704, 'Byzantines', 6)!.gold * 10) / 10]).toEqual([6.4, 4.8]);
    expect(varangianGold(2703, 'Varangians', 10)!.value).toBe(0.013637);
    expect([varangianGold(1228, 'Tatars', 10), varangianGold(567, 'Varangians', 10), varangianGold(2704, 'Varangians', Number.NaN)]).toEqual([null, null, null]);
    const g25 = groupFight(fighterFrom(CORE.unitById[2704]!, simulate(ctx, CORE.unitById[2704]!, 'Varangians', 4, new Set(), new Set())), 25, fighterFrom(CORE.unitById[2704]!, simulate(ctx, CORE.unitById[2704]!, 'Varangians', 4, new Set(), new Set())), 25, 1);
    if (g25.status === 'error') throw new Error(g25.reason);
    expect(g25).toMatchObject({ status: 'timeout', aAlive: 24, bAlive: 24 });
    expect(g25.contact.a[0]!.meleeUnitSeconds).toBeCloseTo(g25.contact.b[0]!.meleeUnitSeconds, 9);

    expect(varangianPkNotes(2704, 'Varangians', 4, vg.S.rof).map((n) => [n.id, n.status])).toEqual([['vg-rof', 'counted'], ['vg-gold', 'counted']]);
    expect([varangianPkNotes(2704, 'Byzantines', 4), varangianPkNotes(2704, 'Saxons', 4), varangianPkNotes(567, 'Varangians', 4)]).toEqual([[], [], []]);
    expect([varangianPkNotes(2704, 'Danes', 4)[0]?.status, varangianPkNotes(2704, 'Danes', 4, undefined, true)[0]?.status, varangianPkNotes(2704, 'Vikings', 4)[0]?.id]).toEqual(['uncounted', 'counted', 'vik-hp']);

    // 逐击来源与多弹丸
    for (const [id, civ] of [[567, 'Japanese'], [569, 'Franks'], [4, 'Britons'], [93, 'Byzantines'], [83, 'Incas']] as const) {
      const u = CORE.unitById[id]!;
      const sel = presetUpTo(simTechs(ctx, u, civ), 4, civ);
      const tr = damageSources(ctx, u, civ, 4, sel, new Set());
      expect(tr.fighter).toEqual(fighterFrom(u, simulate(ctx, u, civ, 4, sel, new Set())));
      const d = damageBreakdown(tr.fighter, tr.fighter);
      expect(d.rows.reduce((s, row) => s + row.damage, 0) + d.minimum).toBeCloseTo(damagePerHit(tr.fighter, tr.fighter));
    }
    const forge = techByEn('Forging');
    expect(damageSources(ctx, CORE.unitById[74]!, 'Japanese', 2, new Set([forge.id]), new Set()).sources.find((s) => s.techId === forge.id)?.source).toBe(`科技：${forge.zh}`);
    const f74 = damageSources(ctx, CORE.unitById[74]!, 'Japanese', 1, new Set(), new Set()).fighter;
    expect(damageBreakdown({ ...f74, attack: { 近战: 2, 村民: -3 } }, { ...f74, armor: { 近战: 0, 村民: 0 } })).toMatchObject({ subtotal: -1, minimum: 2, perProjectile: 1, projectiles: 1, total: 1 });
    const full = (id: number, civ: string) => damageSources(ctx, CORE.unitById[id]!, civ, 4, presetUpTo(simTechs(ctx, CORE.unitById[id]!, civ), 4, civ), new Set()).fighter;
    expect(damageBreakdown(full(2628, 'Spanish'), full(532, 'Spanish'))).toMatchObject({ perProjectile: 6, projectiles: 3, total: 18 });
    expect(damageBreakdown(full(2628, 'Spanish'), full(554, 'Teutons'))).toMatchObject({ minimum: 1, perProjectile: 1, projectiles: 3, total: 3 });
    expect(damageBreakdown(full(533, 'Vikings'), full(442, 'Spanish'))).toMatchObject({ perProjectile: 5, projectiles: 4, total: 20 });
    expect(damageBreakdown(full(533, 'Vikings'), { ...full(442, 'Spanish'), armor: { 近战: 99, 穿刺: 99 } })).toMatchObject({ minimum: 1, projectiles: 4, total: 4 });

    // 跨时代对比
    expect([1, 2, 3, 4].map((a) => unitAtAge(CORE.unitById, 567, 'Japanese', a)?.en)).toEqual(['Militia', 'Man-at-Arms', 'Long Swordsman', 'Champion']);
    expect([unitAtAge(CORE.unitById, 569, 'Franks', 2), unitAtAge(CORE.unitById, -1, 'Franks', 4), unitAtAge(CORE.unitById, 569, 'Unknown', 4)]).toEqual([null, null, null]);
    for (const row of ageComparison(ctx, CORE.unitById, { uid: 567, civ: 'Japanese' }, { uid: 569, civ: 'Franks' })) {
      if (!row.a || !row.b) expect(row.result).toBeNull();
      else expect(row.result).toEqual(duel(simSide(row.a.u.id, 'Japanese', row.age).F, simSide(row.b.u.id, 'Franks', row.age).F));
    }
  });

  it('全链路放行 18 组副弹丸对手预设弹道学 93 规范化与 17 项反例拦截（issue 2770）', () => {
    const simCat = { units: CORE.units, unitById: CORE.unitById, techById: CORE.techById, fam: CORE.fam };
    const targets: readonly (readonly [number, string, number, number])[] = [
      [4, 'Shu', 1069, 2], [24, 'Shu', 1069, 2], [492, 'Shu', 1069, 2],
      [6, 'Mayans', 485, 1], [7, 'Mayans', 485, 1],
      [279, 'Khmer', 623, 1], [542, 'Khmer', 623, 1], [1120, 'Khmer', 623, 1], [1122, 'Khmer', 623, 1],
    ];
    const cases: { oppRaw: string; myUid: number; myCiv: string; myTech: number; oppTech: number; extraCount: number; age: number; preset: 'f' | 'c' }[] = [];
    for (const [uid, civ, techId, extraCount] of targets) {
      for (const preset of ['f', 'c'] as const) {
        const isKhmer = civ === 'Khmer';
        cases.push({ oppRaw: `${uid}.${civ}.4.${preset}`, myUid: isKhmer ? 492 : 542, myCiv: isKhmer ? 'Shu' : 'Khmer', myTech: isKhmer ? 1069 : 623, oppTech: techId, extraCount, age: 4, preset });
      }
    }
    cases.push({ oppRaw: '7.Mayans.3.c', myUid: 542, myCiv: 'Khmer', myTech: 623, oppTech: 485, extraCount: 1, age: 3, preset: 'c' });

    for (const c of cases) {
      const oppRes = resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, c.oppRaw);
      expect(oppRes.status, c.oppRaw).toBe('ready');
      if (oppRes.status !== 'ready') throw new Error(c.oppRaw);
      expect(oppRes.selectedTechIds, `${c.oppRaw} raw opp has 93`).toContain(93);
      const state = resolveSimWorkbenchState(`?u=${c.myUid}&civ=${c.myCiv}&age=4&techs=`, null, simCat, ctx);
      expect(state.mode).toBe('ready');
      if (state.mode !== 'ready') throw new Error('not ready');
      const auditRes = runSimTechAudit({ ctx, unitById: CORE.unitById, techById: CORE.techById, buildingById: CORE.buildingById, state, opponent: oppRes });
      const row = auditRes.directRows.find((r) => r.tech.id === c.myTech)!;
      expect(row.links.oneVOneHref, c.oppRaw).toBeTruthy();
      const params = new URLSearchParams(row.links.oneVOneHref!.split('?')[1]!);
      const a0 = parseUpgradeSide(params.get('base'))!;
      const a1 = parseUpgradeSide(params.get('a'))!;
      const b0 = parseUpgradeSide(params.get('fixed'))!;
      const b1 = parseUpgradeSide(params.get('b'))!;
      expect(b0.techs, `${c.oppRaw} fixed raw has 93`).toContain(93);
      expect(b1.techs, `${c.oppRaw} b raw has 93`).toContain(93);
      const cmp = upgradeComparison(ctx, CORE.unitById, a0, a1, b0, b1);
      expect(cmp.ok, `${c.oppRaw} ${!cmp.ok ? cmp.reason : ''}`).toBe(true);
      if (!cmp.ok) throw new Error(cmp.reason);
      const directOpp = upgPlan({ uid: b1.uid, civ: b1.civ, age: c.age, techs: c.preset });
      expect(cmp.opponent.spec.techs, c.oppRaw).toEqual(directOpp.spec.techs);
      expect(cmp.opponent.spec.techs, c.oppRaw).not.toContain(93);
      expect(cmp.opponent.spec.techs, c.oppRaw).toContain(c.oppTech);
      expect(cmp.opponent.F.secondaryVolley?.count, c.oppRaw).toBe(c.extraCount);
      expect(cmp.added.map((t) => t.id), c.oppRaw).toEqual([c.myTech]);
      const selfCmp = upgradeComparison(ctx, CORE.unitById, directOpp.spec, b1, directOpp.spec, directOpp.spec);
      expect(selfCmp.ok && [selfCmp.added, selfCmp.cost, selfCmp.time], `${c.oppRaw} self diff`).toEqual([[], {}, 0]);
    }

    // 17 negative counterexamples + incomplete audit opponent + Shu 24 castle preset
    const shuFull = upgPlan({ uid: 492, civ: 'Shu', age: 4, techs: 'f' }).spec.techs;
    const shu24Castle = upgPlan({ uid: 24, civ: 'Shu', age: 3, techs: 'c' }).spec.techs;
    expect(shu24Castle).not.toContain(1069);
    const britFull = upgPlan({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }).spec.techs;
    const negatives: UpgradeSide[] = [
      { uid: 492, civ: 'Shu', age: 4, techs: [999999] },
      { uid: 492, civ: 'Shu', age: 4, techs: [67.5] },
      { uid: 492, civ: 'Shu', age: 4, techs: [0] },
      { uid: 492, civ: 'Shu', age: 4, techs: [9007199254740992] },
      { uid: 492, civ: 'Shu', age: 4, techs: [...shuFull.filter((id) => id !== 199), 93] },
      { uid: 492, civ: 'Shu', age: 4, techs: [93, 1069] },
      { uid: 492, civ: 'Shu', age: 4, techs: [...shuFull, 93, 315] },
      { uid: 492, civ: 'Shu', age: 4, techs: [93] },
      { uid: 24, civ: 'Shu', age: 3, techs: shuFull },
      { uid: 24, civ: 'Shu', age: 3, techs: [1069] },
      { uid: 24, civ: 'Shu', age: 3, techs: [...shu24Castle, 93] },
      { uid: 492, civ: 'Britons', age: 4, techs: [...britFull, 93] },
      { uid: 1962, civ: 'Shu', age: 4, techs: [1069] },
      { uid: 1980, civ: 'Shu', age: 4, techs: [1069] },
      { uid: 1948, civ: 'Shu', age: 4, techs: [1069] },
      { uid: 1942, civ: 'Wu', age: 4, techs: [1081] },
      { uid: 1948, civ: 'Jurchens', age: 4, techs: [997] },
    ];
    expect(negatives).toHaveLength(17);
    for (const neg of negatives) expect(upgradePlan(ctx, CORE.unitById, neg).ok, JSON.stringify(neg)).toBe(false);
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '492.Shu.4.93-1069-200')).toMatchObject({ status: 'error', code: 'invalid-techs' });
  });
});
