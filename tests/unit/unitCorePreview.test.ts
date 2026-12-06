import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { militaryTechAge } from '../../src/domain/availabilityAge';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { buildUnitCivRank, supportsUnitCivRank } from '../../src/domain/unitCivRank';
import {
  ageAutoLinesFromSteps,
  buildUnitCorePreview,
  fmtTrim2,
  round2,
  unitCoreAvailableAges,
  unitCoreNaturalAge,
  type UnitCoreDeltaPart,
  type UnitCoreDeltaSource,
  type UnitCorePreviewResult,
} from '../../src/domain/unitCorePreview';
import { DELTA_SOURCE_LABEL } from '../../src/features/units/components/unitCoreDeltaParts';
import { allNumeric, baseStats, makeSimContext, simTechs, simulate, type SimContext, type SimStep } from '../../src/domain/simulator';
import { applicableSimCostTechs, presetCostTechIds } from '../../src/domain/simEffectiveCost';
import type { Trees, Unit } from '../../src/domain/types';

let core: Core;
let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  ctx = makeSimContext(core.techs, trees);
});

const SOURCE_ORDER: readonly UnitCoreDeltaSource[] = ['age-auto', 'civ', 'own-team', 'tech'];
const dp = (source: UnitCoreDeltaSource, delta: number, deltaText: string, tone: 'good' | 'bad' = 'good'): UnitCoreDeltaPart => ({
  source,
  delta,
  deltaText,
  tone,
});
const unit = (id: number): Unit => core.unitById[id]!;
const preview = (id: number, civ: string, mode: 'civ-bonus' | 'full-tech', age?: number, ownerOverride?: Unit): UnitCorePreviewResult => {
  const u = unit(id);
  return buildUnitCorePreview({ ctx, unit: u, owner: ownerOverride ?? u, civ, mode, requestedAge: age });
};
const fullSelection = (u: Unit, civ: string) => {
  const avail = simTechs(ctx, u, civ);
  const costTechs = applicableSimCostTechs(ctx, u, civ);
  return {
    avail,
    costTechs,
    ids: new Set([...allNumeric(avail), ...presetCostTechIds(costTechs, 'all')]),
  };
};

describe('issue 1850 单位核心属性预览领域契约', () => {
  it('round2 与 fmtTrim2 锁定 toFixed(2) 同源舍入并消除 -0', () => {
    expect(round2(1.704999999999)).toBe(1.7);
    expect(round2(1.595)).toBe(1.59);
    expect(round2(1.045)).toBe(1.04);
    expect(round2(1.055 - 0.215)).toBe(0.84);
    expect(round2(5.5249999999999995)).toBe(5.52);
    expect(round2(-0.000001)).toBe(0);
    expect(fmtTrim2(1.2)).toBe('1.2');
    expect(fmtTrim2(Number.NaN)).toBe('—');
    expect(unitCoreAvailableAges(1)).toEqual([1, 2, 3, 4]);
    expect(unitCoreAvailableAges(4)).toEqual([]);
    expect(unitCoreNaturalAge('Britons', unit(8))).toBe(3);
  });

  it('长弓兵文明加成时代切换与帝王满科技 8 项科技精确命中', () => {
    const castle = preview(8, 'Britons', 'civ-bonus', 3);
    expect(castle.activeAge).toBe(3);
    expect(castle.availableAges).toEqual([3, 4]);
    expect(castle.grid.rng.valueText).toBe('6');
    expect(castle.grid.rng.delta).toMatchObject({ delta: 1, deltaText: '+1', tone: 'good', baseText: '5' });
    expect(castle.grid.los.valueText).toBe('8');
    expect(castle.sources.civPassives).toEqual(['步弓手在城堡/帝王时代的射程 +1/+2']);
    expect(castle.sources.appliedTechs).toEqual([]);

    const imperial = preview(8, 'Britons', 'civ-bonus', 4);
    expect(imperial.grid.rng.valueText).toBe('7');
    expect(imperial.grid.los.valueText).toBe('9');
    expect(imperial.grid.rng.delta?.deltaText).toBe('+2');

    const full = preview(8, 'Britons', 'full-tech');
    expect(full.grid.atk.valueText).toBe('10');
    expect(full.grid.atk.delta).toMatchObject({ delta: 4, deltaText: '+4', tone: 'good' });
    expect(full.grid.ma.valueText).toBe('3');
    expect(full.grid.pa.valueText).toBe('4');
    expect(full.grid.rng.valueText).toBe('11');
    expect(full.grid.los.valueText).toBe('13');
    expect(full.sources.appliedTechs.map((x) => x.id)).toEqual([199, 211, 200, 212, 3, 47, 201, 219]);
    expect(full.simTechIds).toEqual([3, 47, 199, 200, 201, 211, 212, 219]);
    expect(full.fullTechSummary).toMatchObject({
      hasTechs: true,
      techCount: 8,
      qualifier: '不含征招与未建模机制',
      text: '帝王时代 · 已计入不列颠全部 8 项生效科技（不含征招与未建模机制）',
    });
  });

  it('法兰克骑士文明加成精确拆分常驻文明被动与本方团队加成', () => {
    const civ = preview(38, 'Franks', 'civ-bonus', 3);
    expect(civ.grid.hp).toMatchObject({ valueText: '120' });
    expect(civ.grid.hp.delta).toMatchObject({ delta: 20, deltaText: '+20', tone: 'good', baseText: '100' });
    expect(civ.grid.los.delta).toMatchObject({ delta: 2, deltaText: '+2', tone: 'good' });
    expect(civ.sources.civPassives).toEqual(['骑乘单位从封建时代开始生命值 +20%']);
    expect(civ.sources.ownTeam).toEqual(['骑士系视野 +2']);
    expect(civ.sources.ageAuto).toEqual([]);

    const full = preview(38, 'Franks', 'full-tech');
    expect(full.simTechIds).toEqual([39, 67, 68, 75, 80, 81, 82]);
    expect(full.grid.spd.valueText).toBe('1.49');
    expect(full.grid.spd.delta).toMatchObject({ delta: 0.14, deltaText: '+0.14', tone: 'good', baseText: '1.35' });
    expect(full.fullTechSummary?.qualifier).toBe('含本方常驻团队加成');
  });

  it('斥候骑兵 round2 视觉自洽：目录 1.2，满科技 1.7 (+0.5)', () => {
    const full = preview(448, 'Britons', 'full-tech');
    expect(full.baseStats.spd).toBe(1.2);
    expect(full.grid.spd.valueText).toBe('1.7');
    expect(full.grid.spd.delta).toMatchObject({ delta: 0.5, deltaText: '+0.5', tone: 'good', baseText: '1.2' });
    expect(full.sources.ageAuto).toEqual(['攻击力 +2', '移动速度 +0.35', '视野 +6']);
  });

  it('运输船萨拉森与不列颠载量按年代序精确，萨拉森黑暗/城堡/帝王为 40/45/55', () => {
    for (const [age, gar, delta] of [
      [1, 40, 20],
      [2, 40, 20],
      [3, 45, 25],
      [4, 55, 35],
    ] as const) {
      const p = preview(545, 'Saracens', 'civ-bonus', age);
      const row = p.extendedChanges.find((x) => x.kind === 'gar');
      expect(p.activeAge).toBe(age);
      expect(row).toMatchObject({ kind: 'gar', base: 20, value: gar, delta, tone: 'good' });
    }
    const britons = preview(545, 'Britons', 'civ-bonus', 4);
    expect(britons.extendedChanges.find((x) => x.kind === 'gar')).toMatchObject({ base: 20, value: 35, delta: 15 });
    expect(britons.sources.ageAuto).toEqual(['运输载量 +15']);
    const full = preview(545, 'Britons', 'full-tech');
    const shipwright = full.sources.appliedTechs.find((x) => x.id === 373);
    expect(shipwright?.kind).toBe('both');
    expect(full.extendedChanges.some((x) => x.kind === 'cost')).toBe(true);
    expect(full.extendedChanges.some((x) => x.kind === 'bt')).toBe(true);
  });

  it('攻城塔丹麦过滤北方人之怒零可见变化，仅计入攻城技师且保留团队视野加成', () => {
    const civ = preview(1105, 'Danes', 'civ-bonus', 3);
    expect(civ.grid.los.delta).toMatchObject({ delta: 2, deltaText: '+2', tone: 'good' });
    expect(civ.sources.ownTeam).toEqual(['攻城武器的视野 +2']);
    expect(civ.isZeroChangeEmpty).toBe(false);

    const full = preview(1105, 'Danes', 'full-tech');
    expect(full.simTechIds).toEqual([377]);
    expect(full.sources.appliedTechs.map((x) => [x.id, x.zh])).toEqual([[377, '攻城技师']]);
    expect(full.grid.rng.delta).toMatchObject({ delta: 1, deltaText: '+1', tone: 'good' });
    expect(full.grid.los.delta).toMatchObject({ delta: 3, deltaText: '+3', tone: 'good' });
    const selection = fullSelection(unit(1105), 'Danes');
    expect([...selection.ids].sort((a, b) => a - b)).toEqual([377, 1483]);
    expect(full.simTechIds).not.toContain(1483);
  });

  it('满科技集合与全部多文明 UnitCivRank 同源，去噪 simTechIds 仅允许 1105/Danes 1483 剔除', () => {
    const filteredDiffs: string[] = [];
    for (const u of core.units) {
      if (!supportsUnitCivRank(u, false, false)) continue;
      const rank = buildUnitCivRank(ctx, u, 4);
      for (const row of rank.rows) {
        const selection = fullSelection(u, row.civ);
        expect(
          [...selection.ids].sort((a, b) => a - b),
          `${u.id}/${row.civ} fullSel`,
        ).toEqual(row.simTechIds);
        const p = preview(u.id, row.civ, 'full-tech');
        for (const tid of p.simTechIds) expect(row.simTechIds, `${u.id}/${row.civ}/${tid}`).toContain(tid);
        const dropped = row.simTechIds.filter((tid) => !p.simTechIds.includes(tid));
        if (dropped.length > 0) {
          filteredDiffs.push(`${u.id}/${row.civ}:${dropped.join(',')}`);
          const ref = simulate(ctx, u, row.civ, 4, new Set(row.simTechIds), new Set());
          expect(p.simStats.hp).toBeCloseTo(ref.hp, 6);
          expect(p.simStats.atk).toBeCloseTo(ref.atk, 6);
          expect(p.simStats.rng).toBeCloseTo(ref.rng, 6);
          expect(p.simStats.los).toBeCloseTo(ref.los, 6);
        }
      }
    }
    expect(filteredDiffs).toEqual(['1105/Danes:1483']);
  }, 15000);

  it('印加掷矛手安第斯弹弓实时最小射程归零，费用折扣进入文明被动', () => {
    const p = preview(7, 'Incas', 'full-tech');
    expect(p.minr).toBe(0);
    expect(p.extendedChanges).toContainEqual({ kind: 'minr', base: 1, value: 0, delta: -1, tone: 'good', parts: [dp('tech', -1, '-1')] });
    expect(p.sources.civPassives).toContain('军事单位在黑暗/封建/城堡/帝王时代的食物费用 −30%（仅食物）');
    expect(p.fullTechSummary?.qualifier).toBe('含单位费用折扣');
    expect(p.extendedChanges.find((x) => x.kind === 'cost')).toBeDefined();
  });

  it('罗马弩炮本方团队加成实时最小射程 1，文明加成态绝不误判为空', () => {
    const p = preview(279, 'Romans', 'civ-bonus', 3);
    expect(p.minr).toBe(1);
    expect(p.extendedChanges).toContainEqual({ kind: 'minr', base: 2, value: 1, delta: -1, tone: 'good', parts: [dp('own-team', -1, '-1')] });
    expect(p.sources.ownTeam).toEqual(['降低蝎式弩的最小射程']);
    expect(p.isZeroChangeEmpty).toBe(false);
    expect(p.isAgeAutoOnlyEmpty).toBe(false);

    const full = preview(279, 'Romans', 'full-tech');
    expect(full.rof.valueText).toBe('2.70');
    expect(full.rof.delta).toMatchObject({ delta: -0.9, deltaText: '-0.90 秒', tone: 'good', baseText: '3.60 秒' });
    expect(full.fullTechSummary?.qualifier).toBe('含本方常驻团队加成');
  });

  it('西西里萨金特 bdr 与 round2 移速、玛雅羽箭手攻速与步弓手折扣精确', () => {
    const serjeant = preview(1658, 'Sicilians', 'full-tech');
    expect(serjeant.grid.spd.valueText).toBe('1.04');
    expect(serjeant.grid.spd.delta).toMatchObject({ delta: 0.09, deltaText: '+0.09', tone: 'good', baseText: '0.95' });
    expect(serjeant.extendedChanges).toContainEqual({ kind: 'bdr', rate: 0.4, labelText: '40%' });

    const plumed = preview(763, 'Mayans', 'full-tech');
    expect(plumed.rof.valueText).toBe('1.61');
    expect(plumed.rof.delta).toMatchObject({ delta: -0.29, deltaText: '-0.29 秒', tone: 'good', baseText: '1.90 秒' });
    expect(plumed.fullTechSummary?.qualifier).toBe('含步弓手费用折扣');
    expect(plumed.extendedChanges.find((x) => x.kind === 'cost')).toMatchObject({ kind: 'cost', trainCount: 1 });
  });

  it('缅甸民兵四时代空态/高时代被动与吴剑士仅升时代自动提示精确', () => {
    const dark = preview(74, 'Burmese', 'civ-bonus', 1);
    expect(dark.isZeroChangeEmpty).toBe(true);
    expect(dark.isAgeAutoOnlyEmpty).toBe(false);
    expect(dark.hasHigherAgeCivPassive).toBe(true);
    const feudal = preview(74, 'Burmese', 'civ-bonus', 2);
    expect(feudal.grid.atk.delta).toMatchObject({ delta: 1, deltaText: '+1', tone: 'good' });
    expect(feudal.sources.civPassives.length).toBeGreaterThan(0);
    expect(feudal.sources.ageAuto).toEqual(['视野 +2']);

    const wu = preview(1974, 'Wu', 'civ-bonus', 3);
    expect(wu.isZeroChangeEmpty).toBe(false);
    expect(wu.isAgeAutoOnlyEmpty).toBe(true);
    expect(wu.hasHigherAgeCivPassive).toBe(true);
    expect(wu.sources.ageAuto).toEqual(['视野 +2']);
    const imperial = preview(1974, 'Wu', 'civ-bonus', 4);
    expect(imperial.grid.atk.delta).toMatchObject({ delta: 2, deltaText: '+2', tone: 'good' });
    expect(imperial.isAgeAutoOnlyEmpty).toBe(false);
  });

  it('无普攻与自爆单位攻速不适用，零科技组合输出无已建模科技摘要', () => {
    for (const id of [13, 17, 125, 128, 545, 775, 1105]) {
      const u = unit(id);
      const p = preview(id, u.civs[0]!, 'full-tech');
      expect(p.grid.atk.delta, `${id} atk`).toBeNull();
      expect(p.rof.applicable, `${id} rof`).toBe(false);
    }
    for (const id of [440, 527, 528, 1104, 1263]) {
      const u = unit(id);
      expect(preview(id, u.civs[0]!, 'full-tech').rof.applicable, `${id}`).toBe(false);
    }
    const monk = preview(36, 'Spanish', 'full-tech');
    expect(monk.sources.appliedTechs).toEqual([]);
    expect(monk.fullTechSummary?.text).toBe('帝王时代 · 本单位在西班牙无已建模数值或造价科技');
  });

  it('round2 代表样本与同页模拟零漂移：僧侣 0.8、骆驼 1.59、手推炮 5.52、巨投 331 无空格秒与 rngB 精确', () => {
    const monkBritons = preview(125, 'Britons', 'full-tech');
    expect(monkBritons.grid.spd.valueText).toBe('0.8');
    expect(monkBritons.grid.spd.delta).toMatchObject({ delta: 0.1, deltaText: '+0.1', baseText: '0.7' });

    const camelRider = preview(329, 'Saracens', 'full-tech');
    expect(camelRider.grid.spd.valueText).toBe('1.59');
    expect(camelRider.grid.spd.delta).toMatchObject({ delta: 0.14, deltaText: '+0.14', baseText: '1.45' });

    const camelScout = preview(1755, 'Saracens', 'full-tech');
    expect(camelScout.grid.spd.valueText).toBe('1.59');
    expect(camelScout.grid.spd.delta).toMatchObject({ delta: 0.39, deltaText: '+0.39', baseText: '1.2' });

    const cannon = preview(36, 'Spanish', 'civ-bonus');
    expect(cannon.rof.valueText).toBe('5.52');
    expect(cannon.rof.delta).toMatchObject({ delta: -0.98, deltaText: '-0.98 秒', tone: 'good', baseText: '6.50 秒' });

    const jpTreb = preview(331, 'Japanese', 'full-tech');
    expect(jpTreb.rof.valueText).toBe('7.50');
    expect(jpTreb.rof.delta).toMatchObject({ delta: -2.5, deltaText: '-2.50秒', tone: 'good', baseText: '10.00秒' });

    const fireArcher = preview(1968, 'Wu', 'full-tech');
    expect(fireArcher.rngB).toBe((fireArcher.grid.rng.value ?? 0) + (unit(1968).rngBd ?? 0));

    const eliteLongbow = preview(530, 'Britons', 'full-tech');
    expect(eliteLongbow.grid.hp.valueText).toBe('40');
    expect(eliteLongbow.grid.atk.delta).toMatchObject({ delta: 4, baseText: '7' });
    expect(eliteLongbow.grid.rng.valueText).toBe('12');
    expect(eliteLongbow.grid.los.valueText).toBe('14');
    expect(eliteLongbow.simTechIds).toEqual([3, 47, 199, 200, 201, 211, 212, 219]);
  });

  it('印加三个最小射程样本全部归零，罗马轻重弩炮团队加成实时降到 1', () => {
    for (const id of [7, 6, 185] as const) {
      const p = preview(id, 'Incas', 'full-tech');
      expect(p.minr, String(id)).toBe(0);
      expect(p.extendedChanges, String(id)).toContainEqual({ kind: 'minr', base: 1, value: 0, delta: -1, tone: 'good', parts: [dp('tech', -1, '-1')] });
      expect(p.simTechIds, String(id)).toContain(516);
    }
    for (const id of [279, 542] as const) {
      const civ = preview(id, 'Romans', 'civ-bonus', 3);
      expect(civ.minr, String(id)).toBe(1);
      expect(civ.extendedChanges, String(id)).toContainEqual({ kind: 'minr', base: 2, value: 1, delta: -1, tone: 'good', parts: [dp('own-team', -1, '-1')] });
      expect(civ.isZeroChangeEmpty, String(id)).toBe(false);
      expect(civ.isAgeAutoOnlyEmpty, String(id)).toBe(false);
      const full = preview(id, 'Romans', 'full-tech');
      expect(full.rof.valueText, String(id)).toBe('2.70');
      expect(full.rof.delta, String(id)).toMatchObject({ delta: -0.9, deltaText: '-0.90 秒', tone: 'good', baseText: '3.60 秒' });
    }
  });

  it('达罗毗荼、埃塞、马普切、烈堤司与巨型投石机延伸/未建模真值精确', () => {
    const urumi = preview(1735, 'Dravidians', 'full-tech');
    expect(urumi.extendedChanges).toContainEqual({ kind: 'ignore-armor' });
    expect(urumi.sources.appliedTechs.map((x) => x.id)).toContain(832);
    expect(urumi.unmodeled.map((x) => x.pill)).toEqual(expect.arrayContaining(['蓄力增伤攻击', '固有溅射伤害']));

    const shotel = preview(1016, 'Ethiopians', 'full-tech');
    expect(shotel.extendedChanges).toContainEqual({ kind: 'armc', cls: '骑乘减伤', base: -3, value: 0, delta: 3, tone: 'good', parts: [dp('tech', 3, '+3')] });
    expect(shotel.sources.appliedTechs.map((x) => x.id)).toContain(574);

    const kona = preview(2566, 'Mapuche', 'full-tech');
    expect(kona.unmodeled.map((x) => x.pill)).toContain('含未解码费用科技：布图马普');
    expect(kona.sources.appliedTechs.find((x) => x.id === 1380)?.kind).toBe('cost');
    expect(kona.extendedChanges.find((x) => x.kind === 'cost')).toBeDefined();

    const leitis = preview(1234, 'Lithuanians', 'full-tech');
    expect(leitis.relicBonus).not.toBeNull();
    expect(leitis.unmodeled).toContainEqual({
      kind: 'relic',
      pill: '立陶宛圣物加攻：当前按 0 件基线计算',
      detail: '每驻守一件圣物，骑士系和烈堤司的攻击力 +1 (最高 +4)；自定义圣物件数请前往下方科技模拟器。',
    });

    const trebuchet = preview(331, 'Britons', 'full-tech');
    expect(trebuchet.rof.applicable).toBe(true);
    expect(trebuchet.rof.valueText).toBe('10.00');
    expect(trebuchet.sources.appliedTechs.map((x) => x.id)).toEqual([47, 377, 461]);
  });

  it('零效果噪声与不混入选中科技的未建模特色科技精确过滤', () => {
    for (const id of [1751, 1753, 873, 875] as const) {
      const p = preview(id, 'Gurjaras', 'full-tech');
      expect(p.sources.civPassives, String(id)).toEqual([]);
    }
    const ebony = preview(2579, 'Tupi', 'full-tech');
    expect(ebony.unmodeled.map((x) => x.pill)).toContain('命中后持续伤害 · 箭毒');
    expect(ebony.simTechIds).not.toContain(1183);
    expect(ebony.sources.appliedTechs.map((x) => x.id)).not.toContain(1183);

    const cata = preview(40, 'Byzantines', 'full-tech');
    expect(cata.unmodeled.map((x) => x.pill)).toContain('践踏 / 溅射伤害 · 后勤学');
    expect(cata.simTechIds).not.toContain(396);
    expect(cata.sources.appliedTechs.map((x) => x.id)).not.toContain(396);
  });

  it('达罗毗荼乌鲁米与埃塞弯刀在城堡文明加成态是仅升时代自动提示且无高时代被动', () => {
    for (const [id, civ] of [
      [1735, 'Dravidians'],
      [1016, 'Ethiopians'],
    ] as const) {
      const p = preview(id, civ, 'civ-bonus', 3);
      expect(p.sources.ageAuto, `${id}`).toEqual(['视野 +2']);
      expect(p.isZeroChangeEmpty, `${id}`).toBe(false);
      expect(p.isAgeAutoOnlyEmpty, `${id}`).toBe(true);
      expect(p.hasHigherAgeCivPassive, `${id}`).toBe(false);
    }
  });

  it('全部 5 个唯一子形态绝不产生造价/训练时间变化，且 simTechIds 保持可用集合', () => {
    const seen = new Set<number>();
    const forms: [Unit, Unit][] = [];
    for (const owner of core.units) {
      if (!owner.form || seen.has(owner.form.id)) continue;
      seen.add(owner.form.id);
      forms.push([owner, projectSubformUnit(owner, owner.form)]);
    }
    expect(forms.map(([, sub]) => sub.id).sort((a, b) => a - b)).toEqual([1252, 1253, 1738, 1740, 1980]);
    for (const [owner, sub] of forms) {
      const p = buildUnitCorePreview({ ctx, unit: sub, owner, civ: owner.civs[0]!, mode: 'full-tech' });
      expect(p.isSubform, String(sub.id)).toBe(true);
      expect(p.effectiveCost, String(sub.id)).toBeNull();
      expect(
        p.extendedChanges.some((x) => x.kind === 'cost' || x.kind === 'bt'),
        String(sub.id),
      ).toBe(false);
      const legal = new Set(simTechs(ctx, sub, owner.civs[0]!).map((x) => x.t.id));
      for (const id of p.simTechIds) expect(legal, `${sub.id}/${id}`).toContain(id);
    }
  });

  it('ageAutoLinesFromSteps 按步累加净差额，不吞并穿插的文明加成且不泄漏内部来源名', () => {
    const s0 = baseStats(unit(448));
    const s1 = { ...s0, los: s0.los + 2 };
    const s2AfterCiv = { ...s1, los: s1.los + 5 };
    const s3 = { ...s2AfterCiv, los: s2AfterCiv.los + 2 };
    const steps: SimStep[] = [
      { source: '时代与单位特殊规则', before: s0, after: s1 },
      { source: '时代与单位特殊规则', before: s2AfterCiv, after: s3 },
    ];
    expect(ageAutoLinesFromSteps(steps)).toEqual(['视野 +4']);

    const p = preview(448, 'Britons', 'civ-bonus', 4);
    expect(p.sources.ageAuto).toEqual(['攻击力 +2', '移动速度 +0.35', '视野 +6']);
    expect(p.sources.ageAuto.join('')).not.toContain('时代与单位特殊规则');
    expect(ageAutoLinesFromSteps([])).toEqual([]);
  });

  it('全目录单位 × 可训练文明双时代零抛错、数值有限且 stale age 正确钳制', () => {
    let checked = 0;
    for (const u of core.units) {
      for (const civ of u.civs) {
        const nat = buildUnitCorePreview({ ctx, unit: u, owner: u, civ, mode: 'civ-bonus' });
        expect(nat.activeAge).toBe(nat.natAge);
        for (const mode of ['civ-bonus', 'full-tech'] as const) {
          const p = buildUnitCorePreview({ ctx, unit: u, owner: u, civ, mode, requestedAge: 99 });
          for (const cell of Object.values(p.grid)) {
            expect(Number.isFinite(cell.value), `${u.id}/${civ}/${mode}/${cell.key}`).toBe(true);
          }
          expect(Number.isFinite(p.rof.value)).toBe(true);
          expect(p.activeAge).toBe(4);
          for (const tech of p.sources.appliedTechs) {
            expect(militaryTechAge(civ, tech.id, tech.age), `${u.id}/${civ}/tech/${tech.id}`).toBeLessThanOrEqual(4);
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
  }, 15000);
});

function assertPartsConservation(parts: readonly UnitCoreDeltaPart[], base: number, value: number, delta: number, label: string) {
  expect(parts.length, `${label} count`).toBeGreaterThanOrEqual(1);
  expect(parts.length, `${label} max2`).toBeLessThanOrEqual(2);
  let lastRank = -1;
  for (const part of parts) {
    const rank = SOURCE_ORDER.indexOf(part.source);
    expect(rank, `${label} order ${part.source}`).toBeGreaterThan(lastRank);
    expect(part.delta, `${label} non-zero`).not.toBe(0);
    lastRank = rank;
  }
  const sum = round2(parts.reduce((acc, part) => acc + part.delta, 0));
  expect(sum, `${label} sum===delta`).toBe(delta);
  expect(round2(round2(base) + sum), `${label} base+sum===value`).toBe(round2(value));
}

describe('issue 1932 核心属性差值按来源拆解与守恒舍入', () => {
  it('AC1–AC4 短标及撒克逊 2705、缅甸 74、蒙古 448/11、不列颠 8、法兰克 38 拆解精确', () => {
    expect(DELTA_SOURCE_LABEL).toEqual({ 'age-auto': '通用升时代', civ: '文明被动', 'own-team': '本方团队', tech: '科技' });
    const saxonCiv = preview(2705, 'Saxons', 'civ-bonus', 3);
    expect(saxonCiv.grid.los.valueText).toBe('9');
    expect(saxonCiv.grid.los.delta).toMatchObject({ delta: 2, deltaText: '+2', baseText: '7', parts: [dp('age-auto', 2, '+2')] });
    for (const k of ['hp', 'atk', 'ma', 'pa', 'spd', 'rng'] as const) expect(saxonCiv.grid[k].delta, k).toBeNull();
    expect(saxonCiv.isAgeAutoOnlyEmpty).toBe(true);
    const saxonFull = preview(2705, 'Saxons', 'full-tech');
    expect(saxonFull.grid.los.delta?.parts).toEqual([dp('age-auto', 2, '+2'), dp('tech', 3, '+3')]);
    for (const k of ['atk', 'ma', 'pa', 'spd'] as const) expect(saxonFull.grid[k].delta?.parts.map((x) => x.source)).toEqual(['tech']);

    const burmeseFeudal = preview(74, 'Burmese', 'civ-bonus', 2);
    expect(burmeseFeudal.grid.atk.delta?.parts).toEqual([dp('civ', 1, '+1')]);
    expect(burmeseFeudal.grid.los.delta?.parts).toEqual([dp('age-auto', 2, '+2')]);
    const burmeseFull = preview(74, 'Burmese', 'full-tech');
    expect(burmeseFull.grid.atk.delta?.parts).toEqual([dp('civ', 3, '+3'), dp('tech', 4, '+4')]);
    expect(burmeseFull.grid.los.delta?.parts).toEqual([dp('age-auto', 2, '+2')]);

    for (const [age, los, autoD] of [
      [2, '8', 2],
      [3, '10', 4],
      [4, '12', 6],
    ] as const) {
      const p = preview(448, 'Mongols', 'civ-bonus', age);
      expect(p.grid.los.valueText).toBe(los);
      expect(p.grid.los.delta?.parts).toEqual([dp('age-auto', autoD, `+${autoD}`), dp('own-team', 2, '+2')]);
    }
    const scoutFeudal = preview(448, 'Mongols', 'civ-bonus', 2);
    expect(scoutFeudal.grid.atk.delta?.parts).toEqual([dp('age-auto', 2, '+2')]);
    expect(scoutFeudal.grid.spd.delta?.parts).toEqual([dp('age-auto', 0.35, '+0.35')]);
    const scoutFull = preview(448, 'Mongols', 'full-tech');
    expect(scoutFull.grid.los.delta?.parts).toEqual([dp('age-auto', 6, '+6'), dp('own-team', 2, '+2')]);
    expect(scoutFull.grid.atk.delta?.parts).toEqual([dp('age-auto', 2, '+2'), dp('tech', 4, '+4')]);
    expect(scoutFull.grid.spd.delta?.parts).toEqual([dp('age-auto', 0.35, '+0.35'), dp('tech', 0.15, '+0.15')]);
    expect(scoutFull.grid.hp.delta?.parts).toEqual([dp('civ', 13.54, '+13.54'), dp('tech', 20, '+20')]);

    const longbowFull = preview(8, 'Britons', 'full-tech');
    expect(longbowFull.grid.rng.delta?.parts).toEqual([dp('civ', 2, '+2'), dp('tech', 4, '+4')]);
    expect(longbowFull.grid.los.delta?.parts).toEqual([dp('civ', 2, '+2'), dp('tech', 4, '+4')]);
    const frankKnight = preview(38, 'Franks', 'civ-bonus', 3);
    expect(frankKnight.grid.hp.delta?.parts).toEqual([dp('civ', 20, '+20')]);
    expect(frankKnight.grid.los.delta?.parts).toEqual([dp('own-team', 2, '+2')]);
    const mangudai = preview(11, 'Mongols', 'full-tech');
    expect(mangudai.rof.valueText).toBe('1.43');
    expect(mangudai.rof.delta?.parts).toEqual([dp('civ', -0.42, '-0.42 秒'), dp('tech', -0.25, '-0.25 秒')]);
  });

  it('AC5 乘加复合、延伸属性、守恒样本、子形态、帝王原生单位与减益样本精确', () => {
    for (const [age, valueText, civD] of [
      [2, '1.63', 0.08],
      [3, '1.71', 0.16],
      [4, '1.79', 0.24],
    ] as const) {
      const p = preview(448, 'Cumans', 'civ-bonus', age);
      expect(p.grid.spd.valueText).toBe(valueText);
      expect(p.grid.spd.delta?.parts).toEqual([dp('age-auto', 0.35, '+0.35'), dp('civ', civD, `+${civD}`)]);
    }
    const sar3 = preview(545, 'Saracens', 'civ-bonus', 3).extendedChanges.find((x) => x.kind === 'gar');
    const sar4 = preview(545, 'Saracens', 'civ-bonus', 4).extendedChanges.find((x) => x.kind === 'gar');
    expect(sar3).toMatchObject({ value: 45, parts: [dp('age-auto', 5, '+5'), dp('civ', 20, '+20')] });
    expect(sar4).toMatchObject({ value: 55, parts: [dp('age-auto', 15, '+15'), dp('civ', 20, '+20')] });
    const aztecBt = preview(751, 'Aztecs', 'civ-bonus', 3).extendedChanges.find((x) => x.kind === 'bt');
    expect(aztecBt).toMatchObject({ base: 46, delta: -15.6, tone: 'good', parts: [dp('age-auto', -9.6, '-9.6 秒'), dp('civ', -6, '-6 秒')] });
    expect(aztecBt && aztecBt.kind === 'bt' ? fmtTrim2(aztecBt.value) : '').toBe('30.4');
    const gurjara = preview(1755, 'Gurjaras', 'civ-bonus', 2).extendedChanges.find((x) => x.kind === 'bonus' && x.vs === '骑兵');
    expect(gurjara).toMatchObject({ value: 4.8, parts: [dp('age-auto', 4, '+4'), dp('civ', 0.8, '+0.8')] });
    expect(preview(545, 'Berbers', 'civ-bonus', 1).grid.spd.delta?.parts).toEqual([dp('civ', 0.14, '+0.14')]);
    expect(preview(448, 'Britons', 'full-tech').grid.spd.delta?.parts).toEqual([dp('age-auto', 0.35, '+0.35'), dp('tech', 0.15, '+0.15')]);
    for (const ownerId of [1225, 1227] as const) {
      const owner = unit(ownerId);
      const sub = projectSubformUnit(owner, owner.form!);
      const p = buildUnitCorePreview({ ctx, unit: sub, owner, civ: owner.civs[0]!, mode: 'civ-bonus', requestedAge: 3 });
      expect(p.grid.los.delta?.parts, String(sub.id)).toEqual([dp('age-auto', 2, '+2')]);
      expect(p.extendedChanges.some((x) => x.kind === 'cost' || x.kind === 'bt')).toBe(false);
    }
    const hussar = preview(441, 'Mongols', 'civ-bonus');
    expect(hussar.availableAges).toEqual([]);
    expect(hussar.grid.los.delta?.parts).toEqual([dp('age-auto', 6, '+6'), dp('own-team', 2, '+2')]);
    const mapucheBt = preview(93, 'Mapuche', 'civ-bonus', 2).extendedChanges.find((x) => x.kind === 'bt');
    expect(mapucheBt).toMatchObject({ tone: 'bad', parts: [dp('civ', 25.3, '+25.3 秒', 'bad')] });
    const jpBonus = preview(39, 'Japanese', 'civ-bonus', 3).extendedChanges.find((x) => x.kind === 'bonus' && x.vs === '掷矛手');
    expect(jpBonus).toMatchObject({ tone: 'bad', parts: [dp('civ', -2, '-2', 'bad')] });
  });

  it('全库 248 目录单位 + 5 唯一子形态 × 全部可训练文明 × 全时代/满科技守恒不变量与零未知来源', () => {
    const entries: { u: Unit; owner: Unit }[] = core.units.map((u) => ({ u, owner: u }));
    const seenSub = new Set<number>();
    for (const owner of core.units) {
      if (!owner.form || seenSub.has(owner.form.id)) continue;
      seenSub.add(owner.form.id);
      entries.push({ u: projectSubformUnit(owner, owner.form), owner });
    }
    expect(entries.length).toBe(core.units.length + 5);
    let checkedDeltas = 0;
    for (const { u, owner } of entries) {
      const isSub = Boolean(u.formOrigin);
      for (const civ of u.civs) {
        const natAge = unitCoreNaturalAge(civ, owner);
        const availAges = unitCoreAvailableAges(natAge);
        const civAges = availAges.length > 0 ? availAges : [natAge];
        const avail = simTechs(ctx, u, civ);
        const costTechs = isSub ? [] : applicableSimCostTechs(ctx, u, civ);
        const fullSel = new Set<number>([...allNumeric(avail), ...(isSub ? [] : presetCostTechIds(costTechs, 'all'))]);
        for (const run of [...civAges.map((age) => ({ mode: 'civ-bonus' as const, age })), { mode: 'full-tech' as const, age: 4 }]) {
          const steps: SimStep[] = [];
          simulate(ctx, u, civ, run.age, run.mode === 'full-tech' ? fullSel : new Set(), new Set(), (s) => steps.push(s), 0);
          for (const step of steps) {
            const known =
              step.source === '时代与单位特殊规则' ||
              step.source.startsWith('文明加成：') ||
              step.source.startsWith('科技触发的文明加成：') ||
              step.source.startsWith('本方常驻团队加成：') ||
              step.techId !== undefined;
            expect(known, `${u.id}/${civ}/${run.mode}@${run.age} unknown: ${step.source}`).toBe(true);
          }
          const p = buildUnitCorePreview({ ctx, unit: u, owner, civ, mode: run.mode, requestedAge: run.age });
          const tag = `${u.id}/${civ}/${run.mode}@${run.age}`;
          for (const cell of Object.values(p.grid)) {
            if (!cell.delta) continue;
            assertPartsConservation(cell.delta.parts, p.baseStats[cell.key], cell.value, cell.delta.delta, `${tag}.${cell.key}`);
            expect(Number(cell.valueText), `${tag}.${cell.key} valueText`).toBe(round2(cell.value));
            checkedDeltas++;
          }
          if (p.rof.delta) {
            assertPartsConservation(p.rof.delta.parts, p.baseStats.rof, p.rof.value, p.rof.delta.delta, `${tag}.rof`);
            checkedDeltas++;
          }
          for (const row of p.extendedChanges) {
            if (row.kind === 'ignore-armor' || row.kind === 'bdr' || row.kind === 'cost') continue;
            assertPartsConservation(row.parts, row.base, row.value, row.delta, `${tag}.ext.${row.kind}`);
            checkedDeltas++;
          }
        }
      }
    }
    expect(checkedDeltas).toBeGreaterThan(10000);
  }, 30000);
});
