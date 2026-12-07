import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { militaryTechAge } from '../../src/domain/availabilityAge';
import { splitMechTagSegments } from '../../src/domain/civRankShared';
import { costSum, countForBudget, fighterFrom, groupFight, oneVOneFight } from '../../src/domain/duel';
import { applicableTrainingTechs, quoteTraining, selectTrainingIds } from '../../src/domain/duelTrainingCost';
import { applicableUnmodeledTechIds, collectDuelUnmodeled, detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { duelToTrainTotal } from '../../src/domain/productionTransfer';
import { SCRIPTED_UNMODELED_DATA } from '../../src/domain/scriptedUnmodeled';
import { applicableSimCostTechs, presetCostTechIds } from '../../src/domain/simEffectiveCost';
import { allNumeric, makeSimContext, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { classifyTechDataConsumption } from '../../src/domain/techDataConsumption';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import type { Unit } from '../../src/domain/types';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { mixedTrainingTransfer } from '../../src/features/duel/logic/mixedTrainingTransfer';
import { trainingLines } from '../../src/features/duel/logic/trainingCostView';
import { decodeTrainTotal } from '../../src/features/production/trainTotalCodec';
import { trees } from './helpers';

const simCtx = makeSimContext(CORE.techs, trees);
const prodCtx = { core: CORE, trees };

function pickIds(spec: 'f' | 'c' | number[], unit: Unit, civ: string, age: number) {
  const avail = simTechs(simCtx, unit, civ);
  const costs = applicableTrainingTechs(simCtx, unit, civ, age);
  return { avail, costs, ids: selectTrainingIds(spec, avail, age, costs, civ, unit.id, unit.chargeType ?? 0, unit.combatAbility ?? 0, unit.cls) };
}

const UNMODELED_20: readonly [number, string, number, 3 | 4, string][] = [
  [513, 'Slavs', 567, 4, 'splash'],
  [783, 'Poles', 1707, 4, 'splash'],
  [61, 'Byzantines', 553, 4, 'splash'],
  [1393, 'Tupi', 2581, 4, 'on-hit'],
  [1006, 'Khitans', 358, 3, 'damage-reflection'],
  [1379, 'Mapuche', 7, 3, 'pass-through'],
  [1069, 'Shu', 492, 4, 'multi-projectile'],
  [623, 'Khmer', 542, 4, 'multi-projectile'],
  [485, 'Mayans', 7, 3, 'multi-projectile'],
  [909, 'Italians', 529, 3, 'charge'],
  [579, 'Berbers', 330, 4, 'regen'],
  [831, 'Dravidians', 1132, 3, 'regen'],
  [575, 'Ethiopians', 550, 4, 'splash'],
  [997, 'Jurchens', 1948, 4, 'multi-projectile'],
  [1081, 'Wu', 1948, 4, 'multi-projectile'],
  [573, 'Portuguese', 5, 4, 'projectile-guidance'],
  [1473, 'Varangians', 38, 3, 'armor-strip'],
  [1474, 'Varangians', 2704, 4, 'on-hit'],
  [922, 'Armenians', 527, 3, 'splash'],
  [464, 'Byzantines', 1795, 3, 'splash'],
];

describe('issue 1656: PK full-tech unmodeled presets, Butalmapu 1380 & 9 scripted blindspots', () => {
  it('auto-includes all 20 unmodeled techs at full tech, enforces age cutoff, keeps simulator pure & aligns mixedDuel', () => {
    for (const [id, civ, unitId, age, expectedKind] of UNMODELED_20) {
      const u = CORE.unitById[unitId]!;
      const { avail, ids: impIds } = pickIds('f', u, civ, 4);
      const entry = avail.find((a) => a.t.id === id);
      expect(entry, `${civ}:${unitId}:${id}`).toBeDefined();
      if (entry!.ef === null) expect(presetUpTo(avail, 4, civ).has(id)).toBe(false);
      expect(impIds.has(id)).toBe(true);
      const mechs = detectUnitUnmodeled({ unit: u, civ, age: 4, selectedTechs: [...impIds].map((x) => CORE.techById[x]!).filter(Boolean) });
      expect(mechs.some((m) => m.techId === id || m.kind === expectedKind)).toBe(true);
      expect(pickIds('c', u, civ, 3).ids.has(id)).toBe(age === 3);
      expect(pickIds([], u, civ, 4).ids.size).toBe(0);
    }

    // Toggling Druzhina (513) leaves simulator stats untouched & aligns mixedDuel flags
    const u567 = CORE.unitById[567]!;
    const { ids: fullA } = pickIds('f', u567, 'Slavs', 4);
    const { ids: fullB } = pickIds('f', u567, 'Japanese', 4);
    const no513 = new Set([...fullA].filter((x) => x !== 513));
    const [sOn, sOff, sB] = [simulate(simCtx, u567, 'Slavs', 4, fullA, new Set()), simulate(simCtx, u567, 'Slavs', 4, no513, new Set()), simulate(simCtx, u567, 'Japanese', 4, fullB, new Set())];
    expect(sOn).toEqual(sOff);
    expect(oneVOneFight(fighterFrom(u567, sOn), fighterFrom(u567, sB))).toEqual(oneVOneFight(fighterFrom(u567, sOff), fighterFrom(u567, sB)));
    expect(groupFight(fighterFrom(u567, sOn), 30, fighterFrom(u567, sB), 30)).toEqual(groupFight(fighterFrom(u567, sOff), 30, fighterFrom(u567, sB), 30));

    const view = resolveMixedSide(simCtx, CORE, { civ: 'Slavs', age: '4', techs: [], rows: [{ uid: '567', qty: '10' }] }, 'a');
    expect(view.techs.find((o) => o.t.id === 513)?.unmodeled).toBe(true);
    expect(view.techs.filter((o) => (o.numeric || o.unmodeled || o.cost || o.partial) && militaryTechAge('Slavs', o.t.id, o.t.age) <= 4).map((o) => o.t.id)).toContain(513);
  });

  it('auto-selects Mapuche Butalmapu (1380) at Imperial full tech, quotes -15% cost & transfers cleanly', () => {
    for (const [uid, cost, cnt, spent] of [
      [2566, { Food: 55, Gold: 34 }, 33, 2937],
      [2568, { Food: 55, Gold: 34 }, 33, 2937],
      [2569, { Wood: 42.5, Gold: 47 }, 33, 2953.5],
      [2571, { Wood: 42.5, Gold: 47 }, 33, 2953.5],
    ] as const) {
      const u = CORE.unitById[uid]!;
      const { costs, ids: fIds } = pickIds('f', u, 'Mapuche', 4);
      expect([fIds.has(1380), pickIds('c', u, 'Mapuche', 3).ids.has(1380), pickIds([], u, 'Mapuche', 4).ids.has(1380)]).toEqual([true, false, false]);
      const q = quoteTraining(u, 'Mapuche', 4, fIds, costs);
      expect(q.price.cost).toEqual(cost);
      expect(countForBudget(q.price.cost, 3000)).toBe(cnt);
      expect(cnt * costSum(q.price.cost)).toBe(spent);
      expect(trainingLines(q, fIds).lines.some((l) => l.kind === 'applied' && l.partial)).toBe(true);
      expect(presetCostTechIds(applicableSimCostTechs(simCtx, u, 'Mapuche'), 4).has(1380)).toBe(true);
    }
    expect(pickIds('f', CORE.unitById[93]!, 'Mapuche', 4).ids.has(1380)).toBe(false);
    expect(selectTrainingIds('f', [], 4, [{ tech: CORE.techById[1380]!, supported: false }], 'Mapuche', 93).size).toBe(0);

    const single = duelToTrainTotal(prodCtx, { side: 'a', unit: CORE.unitById[2568]!, civ: 'Mapuche', age: 4, count: 33, techs: 'f' });
    expect(evaluateTrainTotal(prodCtx, single.config)).toMatchObject({ incomplete: true, lines: [expect.objectContaining({ cost: { Food: 55, Gold: 34 } })] });
    const mixIn = { civ: 'Mapuche', age: '4', techs: ['1380'], rows: [{ uid: '2568', qty: '10' }] };
    const mixPlan = mixedTrainingTransfer(prodCtx, mixIn, 'a', resolveMixedSide(simCtx, CORE, mixIn, 'a'));
    expect('to' in mixPlan && evaluateTrainTotal(prodCtx, decodeTrainTotal(new URL(mixPlan.to, 'https://example.test').search).config).incomplete).toBe(true);
  });

  it('triggers all 9 scripted blindspots with zero false positives, UnitCivRank sync & consumption coverage', () => {
    expect(civs).toHaveLength(56);
    expect(CORE.techById[910]!.civs).toHaveLength(12);
    expect(CORE.techById[910]!.civs).not.toContain('Spanish');
    for (const entry of SCRIPTED_UNMODELED_DATA.techs) {
      const t = CORE.techById[entry.techId]!;
      expect(t.en).toBe(entry.techEn);
      expect(classifyTechDataConsumption(t, false, { unitById: CORE.unitById }).kind).toBe('consumed');
    }

    // 1-2: Wei Tiger Cavalry & Aztecs Jaguar Warrior
    expect(detectUnitUnmodeled({ unit: CORE.unitById[1951]!, civ: 'Wei', age: 4, selectedTechs: [] }).map((x) => x.pill)).toEqual(['击杀属性成长']);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[726]!, civ: 'Aztecs', age: 4, selectedTechs: [] }).map((x) => x.pill)).toEqual(['击杀攻击成长']);

    // 3: Hussite Wagon rear mitigation only with allies + ranged opponent
    const [wagon, hc, arb, champ] = [CORE.unitById[1706]!, CORE.unitById[5]!, CORE.unitById[492]!, CORE.unitById[567]!];
    expect(collectDuelUnmodeled([{ side: 'a', badge: 'A1', unit: wagon, civ: 'Bohemians', age: 4, selectedTechs: [] }, { side: 'a', badge: 'A2', unit: hc, civ: 'Bohemians', age: 4, selectedTechs: [] }, { side: 'b', badge: 'B1', unit: arb, civ: 'Britons', age: 4, selectedTechs: [] }]).find((e) => e.unit.id === 1706)?.mechanisms.map((x) => x.pill)).toEqual(['多弹丸 / 副弹丸', '后排远程减伤']);
    expect(collectDuelUnmodeled([{ side: 'a', badge: 'A', unit: wagon, civ: 'Bohemians', age: 4, selectedTechs: [] }, { side: 'b', badge: 'B', unit: arb, civ: 'Britons', age: 4, selectedTechs: [] }]).find((e) => e.unit.id === 1706)?.mechanisms.map((x) => x.pill)).toEqual(['多弹丸 / 副弹丸']);

    // 4-9: Incendiaries (910), Coiled Serpent (1070), Ordo (1007), Hamask (1484), Shield Wall (1464), Red Cliff (1080)
    expect([pickIds('f', CORE.unitById[532]!, 'Italians', 4).ids.has(910), pickIds('f', CORE.unitById[532]!, 'Spanish', 4).ids.has(910)]).toEqual([true, false]);
    expect([pickIds('c', CORE.unitById[359]!, 'Shu', 3).ids.has(1070), pickIds('f', CORE.unitById[7]!, 'Shu', 4).ids.has(1070)]).toEqual([true, false]);
    expect([pickIds('f', CORE.unitById[441]!, 'Khitans', 4).ids.has(1007), pickIds('f', CORE.unitById[474]!, 'Khitans', 4).ids.has(1007)]).toEqual([true, false]);
    expect([pickIds('c', CORE.unitById[359]!, 'Danes', 3).ids.has(1484), pickIds('f', CORE.unitById[546]!, 'Danes', 4).ids.has(1484)]).toEqual([true, false]);
    expect([pickIds('f', CORE.unitById[359]!, 'Saxons', 4).ids.has(1464), pickIds('c', CORE.unitById[359]!, 'Saxons', 3).ids.has(1464)]).toEqual([true, false]);
    const wuTechs = [...pickIds('f', CORE.unitById[1970]!, 'Wu', 4).ids].map((id) => CORE.techById[id]!);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [CORE.unitById[442]!] }).some((m) => m.pill === '对船火焰伤害 · 赤壁战术')).toBe(true);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[1970]!, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [champ] }).some((m) => m.techId === 1080)).toBe(false);

    // UnitCivRank sync + mech tag segmentation
    const halbRank = buildUnitCivRank(simCtx, CORE.unitById[359]!, 4);
    expect(halbRank.rows.find((r) => r.civ === 'Shu')?.unmodeledPills).toContain('相邻额外生命 · 盘蛇阵');
    expect(halbRank.rows.find((r) => r.civ === 'Danes')?.unmodeledPills).toContain('失血提高攻击 · 哈马思克');
    expect(halbRank.rows.find((r) => r.civ === 'Saxons')?.unmodeledPills).toContain('成群额外护甲 · 盾墙');
    expect(buildUnitCivRank(simCtx, CORE.unitById[1706]!, 4).rows.find((r) => r.civ === 'Bohemians')?.unmodeledPills).not.toContain('后排远程减伤');
    expect(splitMechTagSegments('未计入：沉没爆炸 · 燃烧弹').map((s) => s.text + (s.spaceAfter ? ' ' : '')).join('')).toBe('未计入：沉没爆炸 · 燃烧弹');
    expect([allNumeric(simTechs(simCtx, CORE.unitById[567]!, 'Slavs')).has(513), applicableUnmodeledTechIds(simTechs(simCtx, CORE.unitById[567]!, 'Slavs'), 567, 0, 0, CORE.unitById[567]!.cls).has(513)]).toEqual([false, true]);
  });
});
