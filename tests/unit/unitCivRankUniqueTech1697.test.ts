/** issue 1697：单位各文明满科技对照独特科技披露精确回归。 */
import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { costSum } from '../../src/domain/duel';
import { quoteTraining, type TrainingCostTech } from '../../src/domain/duelTrainingCost';
import { finiteOr } from '../../src/domain/civRankShared';
import { makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank, quantizeRankMetric, type UnitCivRankRow } from '../../src/domain/unitCivRank';
import { deriveRowUniqueTechs, type UnitCivRankUniqueTech } from '../../src/domain/unitCivRankUniqueTech';

const trees = await loadTrees();
const ctx = makeSimContext(CORE.techs, trees);
const uById = (id: number) => CORE.unitById[id]!;
const rowOf = (unitId: number, age: number, civ: string): UnitCivRankRow => {
  const row = buildUnitCivRank(ctx, uById(unitId), age).rows.find((r) => r.civ === civ);
  expect(row, `${unitId}@${age}:${civ}`).toBeDefined();
  return row!;
};
const oneTech = (row: UnitCivRankRow, techId: number): UnitCivRankUniqueTech => {
  const tech = row.uniqueTechs?.find((t) => t.techId === techId);
  expect(tech, `${row.civ} tech ${techId}`).toBeDefined();
  return tech!;
};
const qm = (tech: UnitCivRankUniqueTech) =>
  tech.metrics.map((m) => ({ col: m.col, before: quantizeRankMetric(m.col, m.before), after: quantizeRankMetric(m.col, m.after) }));

describe('#1697 单位对照独特科技披露精确样例', () => {
  it('马里死士与保加利亚马镫：研发条件、时代切换与量化裸 DPS', () => {
    const malians = rowOf(546, 4, 'Malians');
    expect(malians.selTechIds).toEqual([39, 67, 68, 80, 81, 82, 435, 577]);
    expect(malians.missingTechs.map((t) => t.zh)).toContain('鼓风炉');
    const furor = oneTech(malians, 577);
    expect(furor).toMatchObject({ zh: '死士', researchAge: 4, buildingZh: '城堡' });
    expect(qm(furor)).toEqual([
      { col: 'atk', before: 9, after: 14 },
      { col: 'dps', before: 4.5, after: 7 },
    ]);
    expect(rowOf(546, 3, 'Malians').uniqueTechs).toBeUndefined();

    const stirrupsImp = oneTech(rowOf(546, 4, 'Bulgarians'), 685);
    expect(stirrupsImp).toMatchObject({ zh: '马镫', researchAge: 3, buildingZh: '城堡' });
    expect(qm(stirrupsImp)).toEqual([
      { col: 'rof', before: 2, after: 1.5 },
      { col: 'dps', before: 5.5, after: 7.33 },
    ]);
    expect(qm(oneTech(rowOf(546, 3, 'Bulgarians'), 685))).toEqual([
      { col: 'rof', before: 2, after: 1.5 },
      { col: 'dps', before: 4.5, after: 6 },
    ]);
  });

  it('反曲弓多列、丝护甲双甲与博格斯维加尔缺科并列', () => {
    const recurve = oneTech(rowOf(39, 4, 'Magyars'), 515);
    expect(recurve).toMatchObject({ researchAge: 4, buildingZh: '城堡' });
    expect(qm(recurve)).toEqual([
      { col: 'atk', before: 10, after: 11 },
      { col: 'rng', before: 7, after: 8 },
      { col: 'dps', before: 5.56, after: 6.11 },
    ]);
    expect(qm(oneTech(rowOf(39, 4, 'Tatars'), 687))).toEqual([
      { col: 'ma', before: 4, after: 5 },
      { col: 'pa', before: 6, after: 7 },
    ]);
    const vikings = rowOf(492, 4, 'Vikings');
    expect(vikings.missingTechs.map((t) => t.zh)).toContain('扳指');
    expect(qm(oneTech(vikings, 49))).toEqual([
      { col: 'atk', before: 10, after: 11 },
      { col: 'dps', before: 5, after: 5.5 },
    ]);
  });

  it('蒙古/缅甸负例：未选入与纯机制零面板命中均不产生披露', () => {
    const mongols = rowOf(546, 4, 'Mongols');
    expect(mongols.uniqueTechs).toBeUndefined();
    expect(mongols.selTechIds).not.toContain(487);
    expect(mongols.selTechIds).not.toContain(6);
    expect(mongols.missingTechs.map((t) => t.zh)).toContain('骑兵钢甲');
    const burmese = rowOf(546, 4, 'Burmese');
    expect(burmese.selTechIds).toContain(627);
    expect(burmese.uniqueTechs).toBeUndefined();
    expect(burmese.modeledMechs?.filter((m) => m.techId === 627)).toHaveLength(1);
  });

  it('古吉拉费用、罗马训练时间与未建模 pill 语义', () => {
    const kshatriyas = oneTech(rowOf(74, 3, 'Gurjaras'), 835);
    expect(kshatriyas).toMatchObject({ researchAge: 3, buildingZh: '城堡' });
    expect(qm(kshatriyas)).toEqual([{ col: 'totalCost', before: 70, after: 57.5 }]);
    expect(qm(oneTech(rowOf(74, 4, 'Gurjaras'), 835))).toEqual([{ col: 'totalCost', before: 70, after: 57.5 }]);
    const romans = rowOf(74, 4, 'Romans');
    expect(qm(oneTech(romans, 884))).toEqual([{ col: 'bt', before: 21, after: 14 }]);
    expect(romans.unmodeledPills).toContain('蓄力增伤攻击 · 野战军');
  });

  it('兼有机制按 techId 合并，纯机制来源保持原位', () => {
    const saracens = rowOf(280, 4, 'Saracens');
    const counterweight = oneTech(saracens, 454);
    expect(qm(counterweight)).toEqual([
      { col: 'atk', before: 41, after: 47 },
      { col: 'dps', before: 6.83, after: 7.83 },
    ]);
    expect(counterweight.mechDetails).toEqual(['配重块：全部克制伤害 +15%（已计入模拟器与单位 PK）']);
    expect(saracens.modeledMechs?.some((m) => m.techId === 454) ?? false).toBe(false);
    const treb = rowOf(331, 4, 'Saracens');
    expect(oneTech(treb, 454).mechDetails).toEqual(['配重块：对所有建筑克制伤害 +15%（已计入模拟器与单位 PK）']);
    expect(rowOf(567, 4, 'Dravidians').ignoreArmorTech).toBe('乌兹钢');
  });

  it('古吉拉 835/836 真实双命中：逐项独立撤除，不加和也不互相嵌套', () => {
    for (const [unitId, costBefore, costAfter, maBefore, maAfter] of [
      [873, 150, 132.5, 2, 6],
      [875, 150, 132.5, 2, 6],
      [329, 115, 101, 3, 7],
    ] as const) {
      const row = rowOf(unitId, 4, 'Gurjaras');
      expect(row.uniqueTechs?.map((t) => t.techId)).toEqual([835, 836]);
      expect(qm(oneTech(row, 835))).toEqual([{ col: 'totalCost', before: costBefore, after: costAfter }]);
      expect(qm(oneTech(row, 836))).toEqual([{ col: 'ma', before: maBefore, after: maAfter }]);
    }
  });

  it('葡萄牙 573/1404 同选两项：573 零命中不披露，1404 唯一披露训练时间', () => {
    for (const unitId of [420, 691]) {
      const row = rowOf(unitId, 4, 'Portuguese');
      expect(row.selTechIds).toEqual(expect.arrayContaining([573, 1404]));
      expect(row.uniqueTechs?.map((t) => t.techId)).toEqual([1404]);
      expect(qm(oneTech(row, 1404))).toEqual([{ col: 'bt', before: 46, after: 34.5 }]);
    }
  });

  it('印度火铳 507：los+2 不入组，唯一命中为射程 7 到 9', () => {
    const row = rowOf(5, 4, 'Hindustanis');
    expect(row.selTechIds).toEqual([211, 212, 219, 507]);
    expect(row.missingTechs).toEqual([]);
    const tech = oneTech(row, 507);
    expect(tech).toMatchObject({ zh: '印度火铳', researchAge: 4, buildingZh: '城堡' });
    expect(qm(tech)).toEqual([{ col: 'rng', before: 7, after: 9 }]);
    expect(tech.metrics.some((m) => m.col === 'ma' || m.col === 'pa')).toBe(false);
    expect(JSON.stringify(tech)).not.toMatch(/视野|LOS|los/i);
  });

  it('披露组结构与合成估算边界：量化同值不入列、dps 恒末位、撤除前后估算可不同', () => {
    for (const row of buildUnitCivRank(ctx, uById(546), 4).rows.flatMap((r) => [r])) {
      for (const tech of row.uniqueTechs ?? []) {
        expect(tech.metrics.length).toBeGreaterThan(0);
        expect(new Set(tech.metrics.map((m) => m.col)).size).toBe(tech.metrics.length);
        expect(tech.metrics.at(-1)?.col === 'dps' || !tech.metrics.some((m) => m.col === 'dps')).toBe(true);
      }
    }

    const unit = uById(2569);
    const tech = CORE.techById[1380]!;
    const costs: TrainingCostTech[] = [{ tech, supported: true }];
    const sel = new Set([tech.id]);
    const quoteAfter = quoteTraining(unit, 'Mapuche', 4, sel, costs, new Set([tech.id]));
    const afterCost = finiteOr(costSum(quoteAfter.price.cost));
    const derived = deriveRowUniqueTechs({
      ctx,
      unit,
      civ: 'Mapuche',
      age: 4,
      combatKind: 'normal',
      avail: [{ t: tech, ef: null }],
      costs,
      sel,
      selTechIds: [tech.id],
      validTechIds: new Set([tech.id]),
      after: {
        hp: unit.hp,
        atk: unit.atk,
        rof: unit.rof,
        dps: unit.atk / unit.rof,
        ma: unit.ma,
        pa: unit.pa,
        rng: unit.rng,
        spd: unit.spd,
        totalCost: afterCost,
        gold: finiteOr(quoteAfter.price.cost.Gold ?? 0),
        bt: unit.tt,
        estimatedCost: true,
      },
    });
    expect(derived).toHaveLength(1);
    expect(derived[0]!.estimatedBefore).toBe(false);
    expect(derived[0]!.estimatedAfter).toBe(true);
    expect(derived[0]!.metrics.some((m) => m.col === 'totalCost')).toBe(true);
  });
});
