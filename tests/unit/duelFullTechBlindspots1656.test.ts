import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
import { DuelUnmodeledNotes } from '../../src/features/duel/components/DuelUnmodeledNotes';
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
  return {
    avail,
    costs,
    ids: selectTrainingIds(spec, avail, age, costs, civ, unit.id, unit.chargeType ?? 0, unit.combatAbility ?? 0, unit.cls),
  };
}

const UNMODELED_20: readonly { id: number; civ: string; unitId: number; age: 3 | 4; expectedKind: string }[] = [
  { id: 513, civ: 'Slavs', unitId: 567, age: 4, expectedKind: 'splash' },
  { id: 783, civ: 'Poles', unitId: 1707, age: 4, expectedKind: 'splash' },
  { id: 61, civ: 'Byzantines', unitId: 553, age: 4, expectedKind: 'splash' },
  { id: 1393, civ: 'Tupi', unitId: 2581, age: 4, expectedKind: 'on-hit' },
  { id: 1006, civ: 'Khitans', unitId: 358, age: 3, expectedKind: 'damage-reflection' },
  { id: 1379, civ: 'Mapuche', unitId: 7, age: 3, expectedKind: 'pass-through' },
  { id: 1069, civ: 'Shu', unitId: 492, age: 4, expectedKind: 'multi-projectile' },
  { id: 623, civ: 'Khmer', unitId: 542, age: 4, expectedKind: 'multi-projectile' },
  { id: 485, civ: 'Mayans', unitId: 7, age: 3, expectedKind: 'multi-projectile' },
  { id: 909, civ: 'Italians', unitId: 529, age: 3, expectedKind: 'charge' },
  { id: 579, civ: 'Berbers', unitId: 330, age: 4, expectedKind: 'regen' },
  { id: 831, civ: 'Dravidians', unitId: 1132, age: 3, expectedKind: 'regen' },
  { id: 575, civ: 'Ethiopians', unitId: 550, age: 4, expectedKind: 'splash' },
  { id: 997, civ: 'Jurchens', unitId: 1948, age: 4, expectedKind: 'multi-projectile' },
  { id: 1081, civ: 'Wu', unitId: 1948, age: 4, expectedKind: 'multi-projectile' },
  { id: 573, civ: 'Portuguese', unitId: 5, age: 4, expectedKind: 'projectile-guidance' },
  { id: 1473, civ: 'Varangians', unitId: 38, age: 3, expectedKind: 'armor-strip' },
  { id: 1474, civ: 'Varangians', unitId: 2704, age: 4, expectedKind: 'on-hit' },
  { id: 922, civ: 'Armenians', unitId: 527, age: 3, expectedKind: 'splash' },
  { id: 464, civ: 'Byzantines', unitId: 1795, age: 3, expectedKind: 'splash' },
];

describe('issue 1656: PK full-tech unmodeled preset & simulator purity', () => {
  it('auto-includes all 20 existing unmodeled combat techs at full tech, enforces age cutoff, and leaves simulator presetUpTo pure-numeric', () => {
    for (const item of UNMODELED_20) {
      const unit = CORE.unitById[item.unitId]!;
      const tech = CORE.techById[item.id]!;
      const label = `${item.civ} u=${item.unitId} t=${item.id}(${tech.en})`;

      const { avail, ids: imperialIds } = pickIds('f', unit, item.civ, 4);
      const entry = avail.find((a) => a.t.id === item.id);
      expect(entry, `${label} in simTechs`).toBeDefined();
      // simulator.presetUpTo stays 100% pure-numeric (ef !== null only)
      const pureImperial = presetUpTo(avail, 4, item.civ);
      if (entry!.ef === null) expect(pureImperial.has(item.id), `${label} pure presetUpTo`).toBe(false);

      // PK full tech ('f') includes the tech and triggers unmodeled detection
      expect(imperialIds.has(item.id), `${label} in PK f`).toBe(true);
      const selectedTechs = [...imperialIds].map((id) => CORE.techById[id]!).filter(Boolean);
      const mechs = detectUnitUnmodeled({ unit, civ: item.civ, age: 4, selectedTechs });
      const hit = mechs.find(
        (m) =>
          m.techId === item.id || (item.expectedKind === 'armor-strip' && m.kind === 'armor-strip') || (item.expectedKind === 'on-hit' && m.kind === 'on-hit'),
      );
      expect(hit, `${label} detected in f`).toBeDefined();

      // Castle preset ('c') strictly respects age <= 3
      const { ids: castleIds } = pickIds('c', unit, item.civ, 3);
      if (item.age === 3) expect(castleIds.has(item.id), `${label} in PK c`).toBe(true);
      else expect(castleIds.has(item.id), `${label} excluded from PK c`).toBe(false);

      // Explicit empty ('n') strictly excludes tech and emits zero tech-triggered pills
      const { ids: noneIds } = pickIds([], unit, item.civ, 4);
      expect(noneIds.size).toBe(0);
      const noneMechs = detectUnitUnmodeled({ unit, civ: item.civ, age: 4, selectedTechs: [] });
      expect(
        noneMechs.some((m) => m.techId === item.id),
        `${label} silent in n`,
      ).toBe(false);
    }
  });

  it('toggling Druzhina (513) off removes its unmodeled pill while keeping combat simulation numbers 100% identical', () => {
    const uA = CORE.unitById[567]!;
    const uB = CORE.unitById[567]!;
    const { ids: fullA } = pickIds('f', uA, 'Slavs', 4);
    const { ids: fullB } = pickIds('f', uB, 'Japanese', 4);
    expect(fullA.has(513)).toBe(true);
    const without513 = new Set([...fullA].filter((id) => id !== 513));

    const statsWith = simulate(simCtx, uA, 'Slavs', 4, fullA, new Set());
    const statsWithout = simulate(simCtx, uA, 'Slavs', 4, without513, new Set());
    const statsB = simulate(simCtx, uB, 'Japanese', 4, fullB, new Set());
    expect(statsWith).toEqual(statsWithout);

    const fWith = fighterFrom(uA, statsWith);
    const fWithout = fighterFrom(uA, statsWithout);
    const fB = fighterFrom(uB, statsB);
    expect(oneVOneFight(fWith, fB)).toEqual(oneVOneFight(fWithout, fB));
    expect(groupFight(fWith, 30, fB, 30)).toEqual(groupFight(fWithout, 30, fB, 30));

    const mechsWith = detectUnitUnmodeled({ unit: uA, civ: 'Slavs', age: 4, selectedTechs: [...fullA].map((id) => CORE.techById[id]!) });
    const mechsWithout = detectUnitUnmodeled({ unit: uA, civ: 'Slavs', age: 4, selectedTechs: [...without513].map((id) => CORE.techById[id]!) });
    expect(mechsWith.some((m) => m.pill === '践踏 / 溅射伤害 · 皇家卫队')).toBe(true);
    expect(mechsWithout.some((m) => m.techId === 513)).toBe(false);
  });

  it('aligns mixedDuel full-tech option flags (numeric || unmodeled || cost || partial) with single duel', () => {
    const view = resolveMixedSide(simCtx, CORE, { civ: 'Slavs', age: '4', techs: [], team: [], rows: [{ uid: '567', qty: '10' }] }, 'a');
    const opt513 = view.techs.find((o) => o.t.id === 513);
    expect(opt513?.unmodeled).toBe(true);
    const mixedFull = view.techs
      .filter((o) => (o.numeric || o.unmodeled || o.cost || o.partial) && militaryTechAge('Slavs', o.t.id, o.t.age) <= 4)
      .map((o) => o.t.id);
    expect(mixedFull).toContain(513);
  });
});

describe('issue 1656: Mapuche Butalmapu (1380) default inclusion, verbatim copy & transfer', () => {
  it('auto-selects 1380 at Imperial full tech for 2566/2568/2569/2571, computes -15% cost & equal-resource counts, and excludes age 3 / unit 93', () => {
    const targets: readonly { uid: number; cost: Record<string, number>; count3000: number; spent3000: number }[] = [
      { uid: 2566, cost: { Food: 55, Gold: 34 }, count3000: 33, spent3000: 2937 },
      { uid: 2568, cost: { Food: 55, Gold: 34 }, count3000: 33, spent3000: 2937 },
      { uid: 2569, cost: { Wood: 42.5, Gold: 47 }, count3000: 33, spent3000: 2953.5 },
      { uid: 2571, cost: { Wood: 42.5, Gold: 47 }, count3000: 33, spent3000: 2953.5 },
    ];
    for (const { uid, cost, count3000, spent3000 } of targets) {
      const unit = CORE.unitById[uid]!;
      const { costs: fCosts, ids: fIds } = pickIds('f', unit, 'Mapuche', 4);
      const { ids: cIds } = pickIds('c', unit, 'Mapuche', 3);
      const { ids: nIds } = pickIds([], unit, 'Mapuche', 4);
      expect(fIds.has(1380), `u=${uid} f`).toBe(true);
      expect(cIds.has(1380), `u=${uid} c`).toBe(false);
      expect(nIds.has(1380), `u=${uid} n`).toBe(false);

      const qFull = quoteTraining(unit, 'Mapuche', 4, fIds, fCosts);
      expect(qFull.price.cost).toEqual(cost);
      const count = countForBudget(qFull.price.cost, 3000)!;
      expect(count).toBe(count3000);
      expect(count * costSum(qFull.price.cost)).toBe(spent3000);

      // Verbatim checked & unchecked UX copy (no obsolete "满科技不自动勾选")
      const checkedView = trainingLines(qFull, fIds);
      expect(checkedView.lines.some((l) => l.kind === 'applied' && l.partial && l.text.includes('另含未解码效果，当前价格非完整最终价'))).toBe(true);
      const without1380 = new Set([...fIds].filter((id) => id !== 1380));
      const qOff = quoteTraining(unit, 'Mapuche', 4, without1380, fCosts);
      const offView = trainingLines(qOff, without1380);
      const offLine = offView.lines.find((l) => l.kind === 'available' && l.partial);
      expect(offLine?.text).toBe('可计入未勾选：布图马普（另含未解码效果，勾选后计入已解码折扣）');
      expect(offView.notes.join('\n')).toContain('同代满科技默认勾选');
      expect(offView.notes.join('\n')).not.toContain('满科技不自动勾选');

      // Simulator presetCostTechIds matches
      const simCost = applicableSimCostTechs(simCtx, unit, 'Mapuche');
      expect(presetCostTechIds(simCost, 'all').has(1380)).toBe(true);
      expect(presetCostTechIds(simCost, 4).has(1380)).toBe(true);
      expect(presetCostTechIds(simCost, 3).has(1380)).toBe(false);
    }

    // Negative: Spearman (93) is unaffected by 1380
    expect(pickIds('f', CORE.unitById[93]!, 'Mapuche', 4).ids.has(1380)).toBe(false);
    // Negative: synthetic unsupported cost tech (supported=false) is never auto-selected
    const unsupportedIds = selectTrainingIds('f', [], 4, [{ tech: CORE.techById[1380]!, supported: false }], 'Mapuche', 93);
    expect(unsupportedIds.size).toBe(0);
  });

  it('allows duelToTrainTotal & mixedTrainingTransfer for Mapuche 1380 while preserving trainTotal incomplete=true estimation flag', () => {
    const u = CORE.unitById[2568]!;
    const single = duelToTrainTotal(prodCtx, { side: 'a', unit: u, civ: 'Mapuche', age: 4, count: 33, techs: 'f' });
    expect(single.config.techs).toContain(1380);
    const singleEval = evaluateTrainTotal(prodCtx, single.config);
    expect(singleEval.incomplete).toBe(true);
    expect(singleEval.lines[0]?.cost).toEqual({ Food: 55, Gold: 34 });

    const mixIn = { civ: 'Mapuche', age: '4', techs: ['1380'], team: [], rows: [{ uid: '2568', qty: '10' }] };
    const mixView = resolveMixedSide(simCtx, CORE, mixIn, 'a');
    const mixPlan = mixedTrainingTransfer(prodCtx, mixIn, 'a', mixView);
    expect(mixPlan).toHaveProperty('to');
    if ('to' in mixPlan) {
      expect(mixPlan.notice.pricing).toEqual(['布图马普']);
      const evalRes = evaluateTrainTotal(prodCtx, decodeTrainTotal(new URL(mixPlan.to, 'https://example.test').search).config);
      expect(evalRes.incomplete).toBe(true);
      expect(evalRes.lines[0]?.cost).toEqual({ Food: 55, Gold: 34 });
    }
  });
});

describe('issue 1656: 9 scripted blindspots, zero false positives & data hygiene', () => {
  it('validates scripted_unmodeled_mechanisms.json against CORE and enforces zero hardcoded IDs in domain source files', () => {
    const t910 = CORE.techById[910]!;
    expect(t910.en).toBe('Incendiaries');
    expect(t910.civs).toHaveLength(12);
    expect(t910.civs).not.toContain('Spanish');

    expect(CORE.units.filter((u) => u.civs.includes('Danes') && u.cls.includes(1))).toHaveLength(12);
    expect(CORE.units.filter((u) => u.civs.includes('Saxons') && u.cls.includes(1))).toHaveLength(12);

    for (const entry of SCRIPTED_UNMODELED_DATA.techs) {
      const t = CORE.techById[entry.techId]!;
      expect(t.en).toBe(entry.techEn);
      const cls = classifyTechDataConsumption(t, false, { unitById: CORE.unitById });
      expect(cls.kind, `${t.id} ${t.en}`).toBe('consumed');
      expect(cls.domains).toEqual(expect.arrayContaining(['duel-unmodeled', 'unit-civ-rank-notice']));
    }

    const files = [
      'src/domain/duelUnmodeled.ts',
      'src/domain/duelUnmodeledEco.ts',
      'src/domain/duelTrainingCost.ts',
      'src/domain/techDataConsumption.ts',
      'src/domain/scriptedUnmodeled.ts',
    ];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const forbiddenId of ['1949', '1951', '1704', '1706', '1070', '1007', '1484', '1464', '1080', '1380']) {
        expect(src, `${file} must not hardcode ${forbiddenId}`).not.toMatch(new RegExp(`\\b${forbiddenId}\\b`));
      }
    }
  });

  it('triggers all 9 blindspots with exact UX verbatim pills/details and zero false positives', () => {
    // 1. Wei Tiger Cavalry (1949/1951) even with no techs
    for (const uid of [1949, 1951]) {
      const m = detectUnitUnmodeled({ unit: CORE.unitById[uid]!, civ: 'Wei', age: 4, selectedTechs: [] });
      expect(m.map((x) => x.pill)).toEqual(['击杀属性成长']);
      expect(m[0]?.kind).toBe('kill-scaling');
    }
    // 2. Aztecs Jaguar Warrior (725/726) even with no techs
    for (const uid of [725, 726]) {
      const m = detectUnitUnmodeled({ unit: CORE.unitById[uid]!, civ: 'Aztecs', age: 4, selectedTechs: [] });
      expect(m.map((x) => x.pill)).toEqual(['击杀攻击成长']);
      expect(m[0]?.detail).toContain('每击杀 +1，上限 +4');
    }
    // 3. Bohemians Hussite Wagon (1704/1706) rear ranged mitigation ONLY when mixed with allies AND ranged opponent
    const wagon = CORE.unitById[1706]!;
    const hc = CORE.unitById[5]!;
    const arb = CORE.unitById[492]!;
    const champ = CORE.unitById[567]!;
    const mixVsRanged = collectDuelUnmodeled([
      { side: 'a', badge: 'A1', unit: wagon, civ: 'Bohemians', age: 4, selectedTechs: [] },
      { side: 'a', badge: 'A2', unit: hc, civ: 'Bohemians', age: 4, selectedTechs: [] },
      { side: 'b', badge: 'B1', unit: arb, civ: 'Britons', age: 4, selectedTechs: [] },
    ]);
    expect(mixVsRanged.find((e) => e.unit.id === 1706)?.mechanisms.map((x) => x.pill)).toEqual(['多弹丸 / 副弹丸', '后排远程减伤']);
    const soloVsRanged = collectDuelUnmodeled([
      { side: 'a', badge: 'A', unit: wagon, civ: 'Bohemians', age: 4, selectedTechs: [] },
      { side: 'b', badge: 'B', unit: arb, civ: 'Britons', age: 4, selectedTechs: [] },
    ]);
    expect(soloVsRanged.find((e) => e.unit.id === 1706)?.mechanisms.map((x) => x.pill)).toEqual(['多弹丸 / 副弹丸']);
    const mixVsMelee = collectDuelUnmodeled([
      { side: 'a', badge: 'A1', unit: wagon, civ: 'Bohemians', age: 4, selectedTechs: [] },
      { side: 'a', badge: 'A2', unit: hc, civ: 'Bohemians', age: 4, selectedTechs: [] },
      { side: 'b', badge: 'B1', unit: champ, civ: 'Japanese', age: 4, selectedTechs: [] },
    ]);
    expect(mixVsMelee.find((e) => e.unit.id === 1706)?.mechanisms.map((x) => x.pill)).toEqual(['多弹丸 / 副弹丸']);

    // 4. Incendiaries (910): 12 civs at f, Spanish silent, Castle age silent
    const ffs = CORE.unitById[532]!;
    const { ids: itF } = pickIds('f', ffs, 'Italians', 4);
    expect(itF.has(910)).toBe(true);
    expect(detectUnitUnmodeled({ unit: ffs, civ: 'Italians', age: 4, selectedTechs: [...itF].map((id) => CORE.techById[id]!) }).map((m) => m.pill)).toEqual([
      '充能远程攻击 · 虹吸管',
      '沉没爆炸 · 燃烧弹',
    ]);
    const { ids: esF } = pickIds('f', ffs, 'Spanish', 4);
    expect(esF.has(910)).toBe(false);
    expect(detectUnitUnmodeled({ unit: ffs, civ: 'Spanish', age: 4, selectedTechs: [...esF].map((id) => CORE.techById[id]!) }).map((m) => m.pill)).toEqual([
      '充能远程攻击 · 虹吸管',
    ]);
    expect(pickIds('c', ffs, 'Italians', 3).ids.has(910)).toBe(false);

    // 5. Shu Coiled Serpent Array (1070): 93/358/359/1959/1961 at c/f; Skirmisher (7) silent
    for (const uid of [93, 358, 359, 1959, 1961]) {
      const u = CORE.unitById[uid]!;
      const { ids: cIds } = pickIds('c', u, 'Shu', 3);
      expect(cIds.has(1070), `Shu u=${uid} c`).toBe(true);
      expect(
        detectUnitUnmodeled({ unit: u, civ: 'Shu', age: 3, selectedTechs: [...cIds].map((id) => CORE.techById[id]!) }).some(
          (m) => m.pill === '相邻额外生命 · 盘蛇阵',
        ),
      ).toBe(true);
    }
    expect(pickIds('f', CORE.unitById[7]!, 'Shu', 4).ids.has(1070)).toBe(false);

    // 6. Khitans Ordo Cavalry (1007): 7 stable cavalry/camels only; 39/474/1923 silent
    for (const uid of [448, 546, 441, 1370, 1372, 329, 330]) {
      const u = CORE.unitById[uid]!;
      const { ids: fIds } = pickIds('f', u, 'Khitans', 4);
      expect(fIds.has(1007), `Khitans u=${uid} f`).toBe(true);
      expect(pickIds('c', u, 'Khitans', 3).ids.has(1007)).toBe(false);
      const hit = detectUnitUnmodeled({ unit: u, civ: 'Khitans', age: 4, selectedTechs: [...fIds].map((id) => CORE.techById[id]!) }).find(
        (m) => m.techId === 1007,
      );
      expect(hit?.kind).toBe('regen');
      expect(hit?.pill).toBe('生命回复 · 斡鲁朵骑兵');
    }
    for (const uid of [39, 474, 1923]) {
      expect(pickIds('f', CORE.unitById[uid]!, 'Khitans', 4).ids.has(1007)).toBe(false);
    }

    // 7 & 8. Danes Hamask (1484, age 3) & Saxons Shield Wall (1464, age 4): cls.includes(1) infantry only; 546 silent
    for (const u of CORE.units.filter((x) => x.civs.includes('Danes') && x.cls.includes(1))) {
      const { ids } = pickIds('c', u, 'Danes', 3);
      expect(ids.has(1484)).toBe(true);
      expect(
        detectUnitUnmodeled({ unit: u, civ: 'Danes', age: 3, selectedTechs: [...ids].map((id) => CORE.techById[id]!) }).some(
          (m) => m.pill === '失血提高攻击 · 哈马思克',
        ),
      ).toBe(true);
    }
    const lc = CORE.unitById[546]!;
    expect(pickIds('f', lc, 'Danes', 4).ids.has(1484)).toBe(false);

    for (const u of CORE.units.filter((x) => x.civs.includes('Saxons') && x.cls.includes(1))) {
      const { ids: fIds } = pickIds('f', u, 'Saxons', 4);
      expect(fIds.has(1464)).toBe(true);
      expect(pickIds('c', u, 'Saxons', 3).ids.has(1464)).toBe(false);
      expect(
        detectUnitUnmodeled({ unit: u, civ: 'Saxons', age: 4, selectedTechs: [...fIds].map((id) => CORE.techById[id]!) }).some(
          (m) => m.pill === '成群额外护甲 · 盾墙',
        ),
      ).toBe(true);
    }
    expect(pickIds('f', lc, 'Saxons', 4).ids.has(1464)).toBe(false);

    // 9. Wu Red Cliff Tactics (1080): fires vs ship (cls 16), silent vs land unit
    const fireArcher = CORE.unitById[1970]!;
    const galleon = CORE.unitById[442]!;
    const { ids: wuF } = pickIds('f', fireArcher, 'Wu', 4);
    expect(wuF.has(1080)).toBe(true);
    const wuTechs = [...wuF].map((id) => CORE.techById[id]!);
    expect(
      detectUnitUnmodeled({ unit: fireArcher, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [galleon] }).some(
        (m) => m.pill === '对船火焰伤害 · 赤壁战术',
      ),
    ).toBe(true);
    expect(detectUnitUnmodeled({ unit: fireArcher, civ: 'Wu', age: 4, selectedTechs: wuTechs, opponents: [champ] }).some((m) => m.techId === 1080)).toBe(false);
  });

  it('surfaces the 6 multi-civ unmodeled tags in UnitCivRankTable, wraps numeric spans in DuelUnmodeledNotes, and keeps 56 civs in sync', () => {
    expect(civs).toHaveLength(56);
    const halbRank = buildUnitCivRank(simCtx, CORE.unitById[359]!, 4);
    expect(halbRank.rows.find((r) => r.civ === 'Shu')?.unmodeledPills).toContain('相邻额外生命 · 盘蛇阵');
    expect(halbRank.rows.find((r) => r.civ === 'Danes')?.unmodeledPills).toContain('失血提高攻击 · 哈马思克');
    expect(halbRank.rows.find((r) => r.civ === 'Saxons')?.unmodeledPills).toContain('成群额外护甲 · 盾墙');

    const fireRank = buildUnitCivRank(simCtx, CORE.unitById[532]!, 4);
    expect(fireRank.rows.find((r) => r.civ === 'Italians')?.unmodeledPills).toContain('沉没爆炸 · 燃烧弹');
    expect(fireRank.rows.find((r) => r.civ === 'Spanish')?.unmodeledPills).not.toContain('沉没爆炸 · 燃烧弹');

    const hussarRank = buildUnitCivRank(simCtx, CORE.unitById[441]!, 4);
    expect(hussarRank.rows.find((r) => r.civ === 'Khitans')?.unmodeledPills).toContain('生命回复 · 斡鲁朵骑兵');

    const demoRank = buildUnitCivRank(simCtx, CORE.unitById[528]!, 4);
    expect(demoRank.rows.find((r) => r.civ === 'Wu')?.unmodeledPills).toContain('对船火焰伤害 · 赤壁战术');

    // Negative: Hussite Wagon rear-mitigation does not falsely fire in UnitCivRank (no allies)
    const wagonRank = buildUnitCivRank(simCtx, CORE.unitById[1706]!, 4);
    expect(wagonRank.rows.find((r) => r.civ === 'Bohemians')?.unmodeledPills).not.toContain('后排远程减伤');

    // splitMechTagSegments cleanly segments all new multi-civ tags
    for (const pill of [
      '沉没爆炸 · 燃烧弹',
      '相邻额外生命 · 盘蛇阵',
      '生命回复 · 斡鲁朵骑兵',
      '失血提高攻击 · 哈马思克',
      '成群额外护甲 · 盾墙',
      '对船火焰伤害 · 赤壁战术',
    ]) {
      const segs = splitMechTagSegments(`未计入：${pill}`);
      expect(segs.map((s) => s.text + (s.spaceAfter ? ' ' : '')).join('')).toBe(`未计入：${pill}`);
    }

    // DuelUnmodeledNotes SSR wraps +1, +4, 50% with .num.nw and leaks no internal identifiers
    const html = renderToStaticMarkup(
      createElement(DuelUnmodeledNotes, {
        entries: [
          { side: 'a', badge: 'A1', unit: CORE.unitById[1706]!, civ: 'Bohemians', age: 4, selectedTechs: [] },
          { side: 'a', badge: 'A2', unit: CORE.unitById[726]!, civ: 'Aztecs', age: 4, selectedTechs: [] },
          { side: 'b', badge: 'B1', unit: CORE.unitById[492]!, civ: 'Britons', age: 4, selectedTechs: [] },
        ],
        vgSides: [],
        mixed: true,
      }),
    );
    expect(html).toContain('<span class="num nw">+1</span>');
    expect(html).toContain('<span class="num nw">+4</span>');
    expect(html).toContain('<span class="num nw">50%</span>');
    expect(html).not.toMatch(/combatAbility|chargeType|requiresAllies|shipTargetOnly|res:\s*33/i);

    expect(allNumeric(simTechs(simCtx, CORE.unitById[567]!, 'Slavs')).has(513)).toBe(false);
    expect(applicableUnmodeledTechIds(simTechs(simCtx, CORE.unitById[567]!, 'Slavs'), 567, 0, 0, CORE.unitById[567]!.cls).has(513)).toBe(true);
  });
});
