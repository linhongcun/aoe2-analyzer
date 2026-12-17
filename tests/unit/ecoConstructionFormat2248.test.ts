import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { calculateConstruction, DEFAULT_CONSTRUCTION, type ConstructionConfig } from '../../src/domain/construction';
import {
  calculateEcoPayoff,
  DEFAULT_PAYOFF,
  payoffAvailable,
  type EcoPayoffConfig,
  type PayoffResource,
} from '../../src/domain/ecoPayoff';
import type { ProductionContext } from '../../src/domain/production';
import {
  durationBarPercent,
  fmtMax2,
  fmtRate,
  formatForgoneDiff,
  formatMarginalTime,
  formatMarginalWork,
  formatSavedTimeDiff,
  formatWorkDiff,
  normalizeConstructionError,
  parseBuilderCount,
} from '../../src/features/construction/constructionFormat';
import {
  analyzePayoffWindow,
  findMissingPrereqTechs,
  fmtFixed2,
  formatEcoParseError,
  hasPositiveResourceGain,
  hasSingleRateChange,
  partitionPayoffResources,
  parseWorkerCount,
} from '../../src/features/ecoPayoff/ecoPayoffFormat';

let ctx: ProductionContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const ecoPlan = (part: Partial<EcoPayoffConfig> = {}): EcoPayoffConfig => ({
  ...DEFAULT_PAYOFF,
  known: [],
  workers: { ...DEFAULT_PAYOFF.workers },
  ...part,
});

const conPlan = (part: Partial<ConstructionConfig> = {}): ConstructionConfig => ({
  ...DEFAULT_CONSTRUCTION,
  techs: [],
  ...part,
});

describe('经济科技收益界面格式化与窗口判定', () => {
  it('法兰克封建双刃斧 10 人与 12 人、4 / 4.4 / 5 / 0.25 分钟及双向极小差额', () => {
    const r10 = calculateEcoPayoff(ctx, ecoPlan());
    const a10 = analyzePayoffWindow(r10, '10');
    expect(a10.statusLabel).toBe('已超过投入');
    expect(a10.netText).toBe('+496.84 村民秒');
    expect(a10.sameClockNote).toBeNull();
    expect(a10.exactBalanceNote).toContain('264.386644');

    const r12 = calculateEcoPayoff(ctx, ecoPlan({ workers: { Food: '0', Wood: '12', Gold: '0', Stone: '0' } }));
    const a12 = analyzePayoffWindow(r12, '10');
    expect(a12.statusLabel).toBe('已超过投入');
    expect(a12.netText).toBe('+667.08 村民秒');

    const r4 = calculateEcoPayoff(ctx, ecoPlan({ minutes: '4' }));
    const a4 = analyzePayoffWindow(r4, '4');
    expect(a4.statusLabel).toBe('尚未抵平');
    expect(a4.netText).toBe('\u221236.10 村民秒');

    const r44 = calculateEcoPayoff(ctx, ecoPlan({ minutes: '4.4' }));
    const a44 = analyzePayoffWindow(r44, '4.4');
    expect(a44.statusLabel).toBe('尚未抵平');
    expect(a44.netText).toBe('\u22120.57 村民秒');
    expect(a44.sameClockNote).toContain('本次观察 264 秒');
    expect(a44.sameClockNote).toContain('264.386644 秒');

    const r5 = calculateEcoPayoff(ctx, ecoPlan({ minutes: '5' }));
    const a5 = analyzePayoffWindow(r5, '5');
    expect(a5.statusLabel).toBe('已超过投入');
    expect(a5.netText).toBe('+52.72 村民秒');

    const rShort = calculateEcoPayoff(ctx, ecoPlan({ minutes: '0.25' }));
    const aShort = analyzePayoffWindow(rShort, '0.25');
    expect(aShort.statusLabel).toBe('研究尚未完成');
    expect(aShort.researchIncomplete).toBe(true);
    expect(aShort.netText).toBe('\u2212354.38 村民秒');

    const rTinyNeg = calculateEcoPayoff(ctx, ecoPlan({ minutes: '4.40644' }));
    const aTinyNeg = analyzePayoffWindow(rTinyNeg, '4.40644');
    expect(aTinyNeg.statusLabel).toBe('尚未抵平');
    expect(aTinyNeg.netText).toBe('还差不足 0.01 村民秒');

    const rTinyPos = calculateEcoPayoff(ctx, ecoPlan({ minutes: '4.40645' }));
    const aTinyPos = analyzePayoffWindow(rTinyPos, '4.40645');
    expect(aTinyPos.statusLabel).toBe('已超过投入');
    expect(aTinyPos.netText).toBe('多出不足 0.01 村民秒');
  });

  it('零采集、无增益、已有、自动免费、部分计入、缺前置与解析错误映射', () => {
    const rZero = calculateEcoPayoff(ctx, ecoPlan({ workers: { Food: '0', Wood: '0', Gold: '0', Stone: '0' } }));
    expect(analyzePayoffWindow(rZero, '10').statusLabel).toBe('无人采集');

    const rNoGain = calculateEcoPayoff(ctx, ecoPlan({ workers: { Food: '5', Wood: '0', Gold: '0', Stone: '0' } }));
    expect(analyzePayoffWindow(rNoGain, '10').statusLabel).toBe('无额外增益');

    const rAlready = calculateEcoPayoff(ctx, ecoPlan({ known: [202] }));
    expect(analyzePayoffWindow(rAlready, '10').statusLabel).toBe('已研究');

    const rFree = calculateEcoPayoff(ctx, ecoPlan({ civ: 'Burmese', age: 2, target: 202 }));
    expect(analyzePayoffWindow(rFree, '10').statusLabel).toBe('自动免费');

    const rPartial = calculateEcoPayoff(ctx, ecoPlan({ civ: 'Spanish', age: 2, target: 202 }));
    expect(analyzePayoffWindow(rPartial, '10').statusLabel).toBe('仅部分计入');

    const cfgPre = ecoPlan({ age: 3, target: 203, known: [] });
    const avail = payoffAvailable(ctx, cfgPre);
    const rPre = calculateEcoPayoff(ctx, cfgPre);
    const missing = findMissingPrereqTechs(ctx, cfgPre, avail, rPre.known);
    expect(missing.map((t) => t.id)).toEqual([202]);

    expect(formatEcoParseError('链接参数 age 重复，请重置后重新配置。')).toBe('链接参数「时代」重复。');
    expect(parseWorkerCount('0')).toBe(0);
    expect(parseWorkerCount('200')).toBe(200);
    expect(parseWorkerCount('201')).toBeNull();
    expect(parseWorkerCount('-1')).toBeNull();
    expect(fmtFixed2(-0)).toBe('0.00');
  });

  it('资源分组排序、同档稳定、全空全满、仅每分钟为正、零人有收入、极小值与原数组不变', () => {
    const rDefault = calculateEcoPayoff(ctx, ecoPlan());
    const pDefault = partitionPayoffResources(rDefault.resources);
    expect(pDefault.visible.map((r) => r.key)).toEqual(['Wood']);
    expect(pDefault.idle.map((r) => r.key)).toEqual(['Food', 'Gold', 'Stone']);
    expect(rDefault.resources.map((r) => r.key)).toEqual(['Food', 'Wood', 'Gold', 'Stone']);
    expect(hasPositiveResourceGain(pDefault.visible[0]!)).toBe(true);
    expect(hasSingleRateChange(pDefault.visible[0]!)).toBe(true);
    expect(hasSingleRateChange(pDefault.idle[0]!)).toBe(false);

    // 混合有增量 + 零增量，且同档保持食、木、金、石稳定
    const rMix = calculateEcoPayoff(
      ctx,
      ecoPlan({ target: 55, workers: { Food: '12', Wood: '10', Gold: '6', Stone: '0' } }),
    );
    const pMix = partitionPayoffResources(rMix.resources);
    expect(pMix.visible.map((r) => r.key)).toEqual(['Gold', 'Food', 'Wood']);
    expect(pMix.idle.map((r) => r.key)).toEqual(['Stone']);
    expect(hasPositiveResourceGain(pMix.visible[0]!)).toBe(true);
    expect(hasPositiveResourceGain(pMix.visible[1]!)).toBe(false);

    // 全员有人零增量与无人采集但受目标科技影响（双刃斧 0 木 / 大干道 0 金）
    const rNoGain = calculateEcoPayoff(ctx, ecoPlan({ workers: { Food: '10', Wood: '0', Gold: '0', Stone: '0' } }));
    const pNoGain = partitionPayoffResources(rNoGain.resources);
    expect(pNoGain.visible.map((r) => r.key)).toEqual(['Food']);
    expect(pNoGain.idle.map((r) => r.key)).toEqual(['Wood', 'Gold', 'Stone']);
    expect(hasSingleRateChange(pNoGain.idle.find((r) => r.key === 'Wood')!)).toBe(true);

    const rGtr = calculateEcoPayoff(
      ctx,
      ecoPlan({ civ: 'Hindustanis', age: 3, target: 506, workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' } }),
    );
    const pGtr = partitionPayoffResources(rGtr.resources);
    expect(pGtr.visible.map((r) => r.key)).toEqual(['Food', 'Wood']);
    expect(pGtr.idle.map((r) => r.key)).toEqual(['Gold', 'Stone']);
    expect(hasSingleRateChange(pGtr.idle.find((r) => r.key === 'Gold')!)).toBe(true);

    // 研究尚未完成：仅每分钟增量为正仍排首位，期内累计 0.00 不加正收益强调色
    const rShort = calculateEcoPayoff(
      ctx,
      ecoPlan({ minutes: '0.3', workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' } }),
    );
    const pShort = partitionPayoffResources(rShort.resources);
    expect(pShort.visible.map((r) => r.key)).toEqual(['Wood', 'Food']);
    expect(pShort.visible[0]!.gainPerMinute).toBeGreaterThan(0);
    expect(pShort.visible[0]!.gain).toBe(0);
    expect(hasPositiveResourceGain(pShort.visible[0]!)).toBe(false);

    // 全空与全满
    const rZero = calculateEcoPayoff(ctx, ecoPlan({ workers: { Food: '0', Wood: '0', Gold: '0', Stone: '0' } }));
    const pZero = partitionPayoffResources(rZero.resources);
    expect(pZero.visible).toEqual([]);
    expect(pZero.idle.map((r) => r.key)).toEqual(['Food', 'Wood', 'Gold', 'Stone']);

    const rFull = calculateEcoPayoff(ctx, ecoPlan({ workers: { Food: '8', Wood: '10', Gold: '6', Stone: '4' } }));
    const pFull = partitionPayoffResources(rFull.resources);
    expect(pFull.visible.map((r) => r.key)).toEqual(['Wood', 'Food', 'Gold', 'Stone']);
    expect(pFull.idle).toEqual([]);

    // 合成样例：零人但有收入、多项有增量同档保序、极小值判定、输入冻结不被原地改动
    const makeRes = (key: PayoffResource['key'], patch: Partial<PayoffResource> = {}): PayoffResource => ({
      key,
      workers: 0,
      beforeRate: 0.3,
      afterRate: 0.3,
      beforeIncome: 0,
      afterIncome: 0,
      gainPerMinute: 0,
      gain: 0,
      cost: 0,
      ...patch,
    });
    const synthetic = Object.freeze([
      makeRes('Food', { workers: 0, beforeIncome: 12, afterIncome: 12 }),
      makeRes('Wood', { workers: 0, afterRate: 0.3 + 1e-12 }),
      makeRes('Gold', { workers: 1, gain: 1e-12, afterRate: 0.3 + 1e-8 }),
      makeRes('Stone', { workers: 2, gain: 1e-8, gainPerMinute: 0.5 }),
    ]);
    const pSyn = partitionPayoffResources(synthetic);
    expect(pSyn.visible.map((r) => r.key)).toEqual(['Gold', 'Stone', 'Food']);
    expect(pSyn.idle.map((r) => r.key)).toEqual(['Wood']);
    expect(synthetic.map((r) => r.key)).toEqual(['Food', 'Wood', 'Gold', 'Stone']);
    expect(hasPositiveResourceGain(synthetic[2]!)).toBe(false);
    expect(hasPositiveResourceGain(synthetic[3]!)).toBe(true);
    expect(hasSingleRateChange(synthetic[1]!)).toBe(false);
    expect(hasSingleRateChange(synthetic[2]!)).toBe(true);
  });
});

describe('多人施工界面格式化、极小边际差额与文案规范化', () => {
  it('基准差额、199 到 200 极小边际差额、200 上限与单人速率实算', () => {
    const r4 = calculateConstruction(ctx, conPlan({ builders: '4', baseline: '1' }));
    expect(fmtMax2(r4.target!.seconds)).toBe('12.5');
    expect(fmtMax2(r4.target!.villagerSeconds)).toBe('50');
    expect(formatSavedTimeDiff(r4.target!.saved).text).toBe('早 12.5 秒');
    expect(formatWorkDiff(r4.target!.villagerSeconds - r4.baseline!.villagerSeconds).text).toBe('多占 25 村民秒');
    expect(formatMarginalTime(r4.target!.marginalSeconds!)).toBe('省 1.79 秒');
    expect(formatMarginalWork(r4.target!.marginalVillagerSeconds!)).toBe('多占 3.57 村民秒');

    const r45 = calculateConstruction(ctx, conPlan({ builders: '4', baseline: '5' }));
    expect(formatSavedTimeDiff(r45.target!.saved).text).toBe('晚 1.79 秒');
    expect(formatWorkDiff(r45.target!.villagerSeconds - r45.baseline!.villagerSeconds).text).toBe('少占 3.57 村民秒');

    const r44 = calculateConstruction(ctx, conPlan({ builders: '4', baseline: '4' }));
    expect(formatSavedTimeDiff(r44.target!.saved).text).toBe('持平');
    expect(formatWorkDiff(r44.target!.villagerSeconds - r44.baseline!.villagerSeconds).text).toBe('持平');

    const r199 = calculateConstruction(ctx, conPlan({ builders: '199', baseline: '1' }));
    expect(formatMarginalTime(r199.target!.marginalSeconds!)).toBe('省不足 0.01 秒');
    expect(formatMarginalWork(r199.target!.marginalVillagerSeconds!)).toBe('多占不足 0.01 村民秒');

    const r200 = calculateConstruction(ctx, conPlan({ builders: '200', baseline: '1' }));
    expect(r200.target!.marginalSeconds).toBeNull();

    const rCrane = calculateConstruction(ctx, conPlan({ techs: [54], builders: '4', baseline: '1' }));
    expect(fmtMax2(rCrane.baseTime!)).toBe('25');
    expect(fmtRate(rCrane.builderRate!)).toBe('1.2');
    expect(fmtMax2(rCrane.single!)).toBe('20.83');
    expect(fmtMax2(rCrane.target!.seconds)).toBe('10.42');
  });

  it('养鱼场与城镇中心报错规范化、停采差额、人数解析与工期横条比例', () => {
    const rTrap = calculateConstruction(ctx, conPlan({ buildingId: 199 }));
    expect(rTrap.errors.map((e) => normalizeConstructionError(e, conPlan({ buildingId: 199 })))).toContain(
      '养鱼场由渔船建造，无法计算村民工时。',
    );
    expect(
      normalizeConstructionError('首版仅支持黑暗时代的起始城镇中心；其他起始时代条件尚未核实。', conPlan({ buildingId: 109, hasTownCenter: false })),
    ).toBe('起始城镇中心仅支持黑暗时代，请改选时代或确认首座已建成。');
    expect(
      normalizeConstructionError('首版额外城镇中心支持城堡时代起，库曼另支持封建额外城镇中心；重建条件未核实。', conPlan({ buildingId: 109, age: 2 })),
    ).toBe('额外城镇中心从城堡时代起可建，库曼还可在封建时代建造。重建条件尚未核实。');

    expect(formatForgoneDiff(13.93, '木材').text).toBe('多停采 13.93 木材');
    expect(formatForgoneDiff(-0.002, '木材').text).toBe('少停采不足 0.01 木材');
    expect(formatForgoneDiff(0, '木材').text).toBe('持平');

    expect(parseBuilderCount('1')).toBe(1);
    expect(parseBuilderCount('200')).toBe(200);
    expect(parseBuilderCount('0')).toBeNull();
    expect(parseBuilderCount('201')).toBeNull();
    expect(parseBuilderCount('04')).toBeNull();

    expect(durationBarPercent(25, 25)).toBe(100);
    expect(durationBarPercent(12.5, 25)).toBe(50);
  });
});
