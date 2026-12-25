import { describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import pins from '../../data/sources/data_sources.json';
import { civs } from '../../src/data';
import { ECO, ECO_PATCH_BUILD } from '../../src/data/eco';
import { civAgeRelatedItems } from '../../src/domain/civAgeHandoff';
import {
  calculateEcoPayoff,
  decodeEcoPayoff,
  DEFAULT_PAYOFF,
  encodeEcoPayoff,
  isEcoPayoffGatherWarningRelevant,
  PAYOFF_TARGETS,
  payoffAvailable,
  payoffResearch,
  type EcoPayoffConfig,
  type PayoffResource,
} from '../../src/domain/ecoPayoff';
import { calculateProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { fmtClock, gatherModel } from '../../src/domain/realCost';
import {
  analyzePayoffWindow,
  findMissingPrereqTechs,
  fmtFixed2,
  formatEcoParseError,
  hasPositiveResourceGain,
  hasSingleRateChange,
  parseWorkerCount,
  partitionPayoffResources,
} from '../../src/features/ecoPayoff/ecoPayoffFormat';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const eco = ecoRaw as unknown as {
  techs: Record<string, { cost: Record<string, number>; researchTime: number }>;
  civEco: Record<string, { age: number; effects: { kind: string; tech?: number; op?: string; res?: number | string; v?: number }[] }[]>;
};
const plan = (values: Partial<EcoPayoffConfig> = {}): EcoPayoffConfig => ({ ...DEFAULT_PAYOFF, known: [], workers: { ...DEFAULT_PAYOFF.workers }, ...values });
const run = (values: Partial<EcoPayoffConfig> = {}) => calculateEcoPayoff(ctx, plan(values));
const workersOf = (key: 'Food' | 'Wood' | 'Gold' | 'Stone', n: string) => ({ Food: '0', Wood: '0', Gold: '0', Stone: '0', [key]: n });

describe('经济科技收益引擎、亚美尼亚骡车加成与 eco 类型化入口', () => {
  it('eco 类型入口、7 目标前后速率、平衡公式、文明修正、未完整机制与 URL 编解码', () => {
    expect([ECO_PATCH_BUILD, Object.keys(ECO.villager.tasks).length > 0]).toEqual([pins.patch.build, true]);
    const oldGather = gatherModel(3);
    for (const id of PAYOFF_TARGETS) {
      const t = ctx.core.techById[id]!;
      const known: number[] = [];
      for (let pre = t.pre; pre; pre = ctx.core.techById[pre]!.pre) known.unshift(pre);
      const r = run({ civ: 'Byzantines', target: id, age: t.age, known });
      const [before, after] = [gatherModel(t.age, 'Byzantines', { techIds: new Set(known), walkTiles: 3 }), gatherModel(t.age, 'Byzantines', { techIds: new Set([...known, id]), walkTiles: 3 })];
      const task = { Food: 'farm', Wood: 'wood', Gold: 'gold', Stone: 'stone' } as const;
      expect([r.errors, r.time, r.cost], t.en).toEqual([[], eco.techs[id]!.researchTime, eco.techs[id]!.cost]);
      for (const row of r.resources) expect([row.beforeRate, row.afterRate]).toEqual([before.rate[task[row.key]], after.rate[task[row.key]]]);
    }
    expect(gatherModel(3)).toEqual(oldGather);

    const t202 = eco.techs['202']!.researchTime;
    expect([run({ minutes: String((t202 - 1) / 60) }).resources[1]!.gain, run({ minutes: String(t202 / 60) }).resources[1]!.gain]).toEqual([0, 0]);
    const r60 = run({ minutes: String((t202 + 60) / 60) });
    expect(r60.resources[1]!.gain).toBeCloseTo(r60.resources[1]!.gainPerMinute, 10);

    const a = run();
    const b = run({ workers: workersOf('Wood', '20') });
    const zero = run({ workers: workersOf('Wood', '0') });
    expect([b.resources[1]!.gain, b.investment, b.balance! - b.time, zero.balance, zero.windowLabourGain]).toEqual([
      expect.closeTo(a.resources[1]!.gain * 2, 10), a.investment, expect.closeTo((a.balance! - a.time) / 2, 10), null, 0,
    ]);
    const expInv = eco.techs['202']!.cost.Food! / a.resources[0]!.beforeRate + eco.techs['202']!.cost.Wood! / a.resources[1]!.beforeRate;
    expect(a.investment).toBeCloseTo(expInv, 10);
    expect(a.balance).toBeCloseTo(t202 + expInv / ((10 * (a.resources[1]!.afterRate - a.resources[1]!.beforeRate)) / a.resources[1]!.beforeRate), 8);

    expect(run({ known: [202] })).toMatchObject({ state: 'already', cost: {}, time: 0, balance: null });
    expect([run({ age: 3, target: 203 }).state, run({ age: 4, target: 221, known: [203] }).errors.join().includes('已有弓锯缺少前置'), run({ age: 3, target: 203, known: [202] }).errors]).toEqual([
      'invalid', true, [],
    ]);
    expect([run({ civ: 'Burgundians', age: 1 }).errors, run({ civ: 'Franks', age: 1 }).state, run({ civ: 'Burmese' }).state, run({ civ: 'Bohemians', target: 55 }).state, run({ civ: 'Burmese', age: 1 }).state]).toEqual([
      [], 'invalid', 'free', 'free', 'invalid',
    ]);
    for (const age of [2, 3, 4]) {
      const rate = eco.civEco.Chinese!.filter((r) => r.age <= age).sort((x, y) => x.age - y.age).flatMap((r) => r.effects).filter((e) => e.kind === 'res' && e.res === 85).at(-1)!.v!;
      const r = run({ civ: 'Chinese', age });
      expect([r.cost.Food, r.cost.Wood]).toEqual([Math.round(eco.techs['202']!.cost.Food! * rate), Math.round(eco.techs['202']!.cost.Wood! * rate)]);
    }
    const vn = run({ civ: 'Vietnamese' });
    const vnRatio = eco.civEco.Vietnamese!.flatMap((r) => r.effects).find((e) => e.kind === 'techTime' && e.tech === 202)!.v!;
    expect([vn.state, vn.cost.Food, vn.cost.Wood, vn.time, run({ civ: 'Vietnamese', age: 3, target: 182, known: [55] }).state]).toEqual(['ready', eco.techs['202']!.cost.Food, 0, t202 * vnRatio, 'invalid']);
    const ptFactor = eco.civEco.Portuguese!.flatMap((r) => r.effects).find((e) => e.kind === 'res' && e.res === 86)!.v!;
    expect(run({ civ: 'Portuguese' }).time).toBeCloseTo(t202 * ptFactor, 10);

    for (const civ of ['Aztecs', 'Danes', 'Wei', 'Spanish', 'Khitans']) {
      expect(run({ civ })).toMatchObject({ errors: [], complete: false, balance: null });
    }
    expect(run({ civ: 'Danes', age: 4, workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' } }).warnings).toEqual(['食物采集加成：采集机制未完整计入。']);
    expect(run({ civ: 'Khitans', age: 4, target: 221, known: [202, 203], workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' } }).warnings).toEqual(['牧场取代农田：采集机制未完整计入。']);
    for (const civ of ['Mapuche', 'Varangians'] as const) {
      const r = run({ civ, age: 4, workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' } });
      expect([r.errors, r.warnings, r.complete, Number.isFinite(r.balance)]).toEqual([[], [], true, true]);
    }

    expect([payoffAvailable(ctx, plan({ age: 3 })).some((t) => t.id === 213), run({ target: 213 }).state, run({ age: 3, known: [249] }).state]).toEqual([true, 'invalid', 'invalid']);
    for (const bad of [{ minutes: '0' }, { minutes: '121' }, { distance: '-1' }, { age: 5 }, { civ: 'missing' }, { target: 999999 }, { workers: workersOf('Wood', '-1') }]) {
      expect(run(bad).state).toBe('invalid');
    }
    const cfg = plan({ civ: 'Burgundians', age: 3, target: 203, known: [202, 213], workers: { Food: '3', Wood: '17', Gold: '2', Stone: '0' }, distance: '1.5', minutes: '8.5' });
    expect(decodeEcoPayoff('?' + encodeEcoPayoff(cfg))).toEqual({ config: cfg, errors: [] });
    expect(decodeEcoPayoff('?target=NaN&known=bad&age=2&age=3').errors).toHaveLength(3);
    expect(payoffResearch({ civ: 'Franks', age: 2 }, ctx.core.techById[202]!).cost).toEqual(eco.techs['202']!.cost);
  });

  it('亚美尼亚 7 项骡车 +40% 标杆、波希米亚前置过滤、目标科技未建模去重与 civAgeRelatedItems', () => {
    const armenianCases: readonly [number, number, number[], 'Wood' | 'Gold' | 'Stone', string, number, number, number, number, number, string][] = [
      [2, 202, [], 'Wood', '10', 18.1, 21.79, 36.88, 353.47, 198.95, '3:18'],
      [3, 203, [202], 'Wood', '12', 21.79, 25.92, 49.5, 453.77, 295.8, '4:55'],
      [3, 203, [202, 213], 'Wood', '12', 23.62, 28.54, 59.09, 541.62, 264.68, '4:24'],
      [2, 55, [], 'Gold', '10', 17.74, 20.51, 27.71, 263.2, 310.01, '5:10'],
      [4, 182, [55], 'Gold', '12', 20.51, 23.55, 36.47, 319.15, 400.5, '6:40'],
      [4, 182, [55, 213, 249], 'Gold', '12', 24, 28.26, 51.2, 447.98, 331.34, '5:31'],
      [2, 278, [], 'Stone', '10', 17.01, 19.7, 26.92, 255.75, 306.24, '5:06'],
    ];
    for (const [age, target, known, res, n, bMin, aMin, gpm, gain, bal, clock] of armenianCases) {
      const r = run({ civ: 'Armenians', age, target, known, workers: workersOf(res, n), distance: '3', minutes: '10' });
      const row = r.resources.find((x) => x.key === res)!;
      expect([r.errors, r.warnings, r.complete, r.state, fmtClock(r.balance!)], `Armenians t${target}`).toEqual([[], [], true, 'ready', clock]);
      expect([row.beforeRate * 60, row.afterRate * 60, row.gainPerMinute, row.gain, r.balance]).toEqual([
        expect.closeTo(bMin, 2), expect.closeTo(aMin, 2), expect.closeTo(gpm, 2), expect.closeTo(gain, 2), expect.closeTo(bal, 2),
      ]);
    }
    expect([run({ civ: 'Armenians', age: 4, target: 221, known: [202, 203] }).state, run({ civ: 'Armenians', age: 3, target: 279, known: [278] }).state]).toEqual(['invalid', 'invalid']);
    const boh = run({ civ: 'Bohemians', age: 3, target: 203, known: [202], workers: workersOf('Wood', '12'), distance: '3', minutes: '10' });
    expect([boh.errors, boh.warnings, boh.complete, fmtClock(boh.balance!)]).toEqual([[], [], true, '6:28']);
    expect(boh.balance).toBeCloseTo(388.54, 2);

    const frRows = eco.civEco.Franks ?? (eco.civEco.Franks = []);
    frRows.push({ age: 2, source: 'bonus', tech: 999999, name: 'probe', requires: [202], effects: [{ kind: 'attr', target: 'task:wood', attr: 'workRate', op: 'mul', v: 1.05 }] } as unknown as (typeof frRows)[number]);
    try {
      const probed = run({ civ: 'Franks', age: 2, target: 202 });
      expect([probed.complete, probed.balance, probed.warnings.includes('伐木 +5%：采集机制未完整计入。')]).toEqual([false, null, true]);
    } finally {
      frRows.pop();
    }

    expect(civAgeRelatedItems('/eco-payoff', '经济科技收益', 'Franks', 3, true)[0]).toEqual({ to: '/eco-payoff?civ=Franks&age=3', label: '经济科技收益' });
    expect(civAgeRelatedItems('/eco-payoff', '经济科技收益', 'Franks', 3, false)).toEqual([{ to: '/eco-payoff', label: '经济科技收益' }]);
    expect(civAgeRelatedItems('/production', '持续生产工具', 'NoSuchCiv', 3, true)).toEqual([{ to: '/production', label: '持续生产工具' }]);
  });

  it('ecoPayoffFormat 窗口状态判定、极小差额、错误映射与资源分区排序', () => {
    const checkWin = (minutes: string, label: string, netText: string, patch?: Partial<EcoPayoffConfig>) => {
      const a = analyzePayoffWindow(run({ minutes, ...patch }), minutes);
      expect([a.statusLabel, a.netText], minutes).toEqual([label, netText]);
      return a;
    };
    expect(checkWin('10', '已超过投入', '+496.84 村民秒').exactBalanceNote).toContain('264.386644');
    checkWin('10', '已超过投入', '+667.08 村民秒', { workers: workersOf('Wood', '12') });
    checkWin('4', '尚未抵平', '\u221236.10 村民秒');
    expect(checkWin('4.4', '尚未抵平', '\u22120.57 村民秒').sameClockNote).toContain('本次观察 264 秒');
    checkWin('5', '已超过投入', '+52.72 村民秒');
    expect(checkWin('0.25', '研究尚未完成', '\u2212354.38 村民秒').researchIncomplete).toBe(true);
    checkWin('4.40644', '尚未抵平', '还差不足 0.01 村民秒');
    checkWin('4.40645', '已超过投入', '多出不足 0.01 村民秒');

    expect([
      analyzePayoffWindow(run({ workers: workersOf('Wood', '0') }), '10').statusLabel,
      analyzePayoffWindow(run({ workers: workersOf('Food', '5') }), '10').statusLabel,
      analyzePayoffWindow(run({ known: [202] }), '10').statusLabel,
      analyzePayoffWindow(run({ civ: 'Burmese' }), '10').statusLabel,
      analyzePayoffWindow(run({ civ: 'Spanish' }), '10').statusLabel,
      formatEcoParseError('链接参数 age 重复，请重置后重新配置。'),
      parseWorkerCount('0'), parseWorkerCount('200'), parseWorkerCount('201'), parseWorkerCount('-1'), fmtFixed2(-0),
    ]).toEqual(['无人采集', '无额外增益', '已研究', '自动免费', '仅部分计入', '链接参数「时代」重复。', 0, 200, null, null, '0.00']);

    const cfgPre = plan({ age: 3, target: 203, known: [] });
    expect(findMissingPrereqTechs(ctx, cfgPre, payoffAvailable(ctx, cfgPre), calculateEcoPayoff(ctx, cfgPre).known).map((t) => t.id)).toEqual([202]);

    const pDef = partitionPayoffResources(run().resources);
    expect([pDef.visible.map((r) => r.key), pDef.idle.map((r) => r.key), hasPositiveResourceGain(pDef.visible[0]!), hasSingleRateChange(pDef.idle[0]!)]).toEqual([
      ['Wood'], ['Food', 'Gold', 'Stone'], true, false,
    ]);
    const pMix = partitionPayoffResources(run({ target: 55, workers: { Food: '12', Wood: '10', Gold: '6', Stone: '0' } }).resources);
    expect([pMix.visible.map((r) => r.key), pMix.idle.map((r) => r.key)]).toEqual([['Gold', 'Food', 'Wood'], ['Stone']]);
    const pShort = partitionPayoffResources(run({ minutes: '0.3', workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' } }).resources);
    expect([pShort.visible.map((r) => r.key), hasPositiveResourceGain(pShort.visible[0]!)]).toEqual([['Wood', 'Food'], false]);

    const mkRes = (key: PayoffResource['key'], patch: Partial<PayoffResource> = {}): PayoffResource => ({
      key, workers: 0, beforeRate: 0.3, afterRate: 0.3, beforeIncome: 0, afterIncome: 0, gainPerMinute: 0, gain: 0, cost: 0, ...patch,
    });
    const syn = Object.freeze([
      mkRes('Food', { beforeIncome: 12, afterIncome: 12 }), mkRes('Wood', { afterRate: 0.3 + 1e-12 }),
      mkRes('Gold', { workers: 1, gain: 1e-12, afterRate: 0.3 + 1e-8 }), mkRes('Stone', { workers: 2, gain: 1e-8, gainPerMinute: 0.5 }),
    ]);
    const pSyn = partitionPayoffResources(syn);
    expect([pSyn.visible.map((r) => r.key), pSyn.idle.map((r) => r.key), hasPositiveResourceGain(syn[2]!), hasPositiveResourceGain(syn[3]!), hasSingleRateChange(syn[1]!), hasSingleRateChange(syn[2]!)]).toEqual([
      ['Gold', 'Stone', 'Food'], ['Wood'], false, true, false, true,
    ]);
  });

  it('规则 A 按活跃资源过滤告警、未知键 fail-closed 与可选 farmTiles 透传 (issue 2583)', () => {
    const allCivs = ctx.trees ? Object.keys(eco.civEco).length : 0;
    expect(allCivs).toBeGreaterThan(0);

    // 1) 56 文明封建 10 伐木农双刃斧精确分桶：1 免费 + 46 可算 + 9 部分计入 + 0 不可研究
    const freeCivs: string[] = [];
    const finiteCivs: string[] = [];
    const incompleteCivs: string[] = [];
    const unavailableCivs: string[] = [];
    const allCivEn = civs.map((c) => c.en);
    expect(allCivEn).toHaveLength(56);
    for (const civ of allCivEn) {
      const r = run({ civ, age: 2, target: 202, workers: workersOf('Wood', '10') });
      if (r.state === 'free') freeCivs.push(civ);
      else if (r.state === 'invalid') unavailableCivs.push(civ);
      else if (r.complete && r.balance !== null && Number.isFinite(r.balance)) finiteCivs.push(civ);
      else incompleteCivs.push(civ);
    }
    expect(freeCivs.sort()).toEqual(['Burmese']);
    expect(finiteCivs).toHaveLength(46);
    expect(finiteCivs).toEqual(expect.arrayContaining(['Malians', 'Muisca', 'Portuguese', 'Sicilians']));
    expect(incompleteCivs.sort()).toEqual(['Aztecs', 'Danes', 'Khitans', 'Khmer', 'Mayans', 'Poles', 'Shu', 'Spanish', 'Wei']);
    expect(unavailableCivs).toEqual([]);

    // 2) Malians / Muisca 黄金相关性、Poles / Mayans 无关告警剥离、Spanish / Wei 已研究零告警、Portuguese / Sicilians 放行、Varangians / Jurchens / Saxons 零告警
    for (const civ of ['Malians', 'Muisca'] as const) {
      expect(run({ civ, age: 2, target: 202, workers: workersOf('Wood', '10') })).toMatchObject({ complete: true, balance: expect.closeTo(264.39, 2) });
      expect(run({ civ, age: 2, target: 278, workers: workersOf('Stone', '10') })).toMatchObject({ complete: true, balance: expect.closeTo(412.0, 2) });
      const rGoldTarget = run({ civ, age: 2, target: 55, workers: workersOf('Gold', '10') });
      expect([rGoldTarget.complete, rGoldTarget.balance, rGoldTarget.warnings.length > 0]).toEqual([false, null, true]);
      const rGoldWorker = run({ civ, age: 2, target: 202, workers: { Food: '0', Wood: '10', Gold: '1', Stone: '0' } });
      expect([rGoldWorker.complete, rGoldWorker.balance, rGoldWorker.warnings.length > 0]).toEqual([false, null, true]);
    }
    expect(run({ civ: 'Poles', age: 2, target: 202, workers: workersOf('Wood', '10') }).warnings).toEqual(['波兰庄园农田加成：采集机制未完整计入。']);
    expect(run({ civ: 'Poles', age: 2, target: 278, workers: workersOf('Stone', '10') }).warnings).toEqual([
      '波兰庄园农田加成：采集机制未完整计入。',
      '波兰采石换金：采集机制未完整计入。',
    ]);
    expect(run({ civ: 'Mayans', age: 2, target: 202, workers: workersOf('Wood', '10') }).warnings).toEqual([
      '农田采集 −19%：采集机制未完整计入。',
      '伐木 −13%：采集机制未完整计入。',
    ]);
    for (const civ of ['Spanish', 'Wei'] as const) {
      expect(run({ civ, age: 2, target: 202, known: [202] })).toMatchObject({ state: 'already', complete: true, warnings: [] });
    }
    for (const civ of ['Portuguese', 'Sicilians'] as const) {
      for (const target of PAYOFF_TARGETS) {
        const t = ctx.core.techById[target]!;
        const known: number[] = [];
        for (let pre = t.pre; pre; pre = ctx.core.techById[pre]!.pre) known.unshift(pre);
        const r = run({ civ, age: t.age, target, known, workers: workersOf(target === 55 || target === 182 ? 'Gold' : target === 278 || target === 279 ? 'Stone' : 'Wood', '10') });
        if (r.state === 'ready') expect(r.complete, `${civ}:${target}`).toBe(true);
      }
    }
    for (const civ of ['Varangians', 'Jurchens', 'Saxons'] as const) {
      const r = run({ civ, age: 2, target: 202, workers: workersOf('Wood', '10') });
      expect([r.errors, r.warnings, r.complete, Number.isFinite(r.balance)]).toEqual([[], [], true, true]);
    }

    // 3) 越南帝王零木农非伐木科技放行；按 DE 188329 科技树 182 如实返回 invalid；纸币联动保留
    for (const [target, known, res, expectedBal] of [
      [55, [], 'Gold', 182.01],
      [278, [], 'Stone', 179.84],
      [279, [278], 'Stone', 336.23],
    ] as const) {
      const r = run({ civ: 'Vietnamese', age: 4, target, known: [...known], workers: workersOf(res, '10') });
      expect([r.complete, r.warnings], `vn:${target}`).toEqual([true, []]);
      expect(r.balance).toBeCloseTo(expectedBal, 2);
    }
    expect(run({ civ: 'Vietnamese', age: 4, target: 182, known: [55], workers: workersOf('Gold', '10') }).state).toBe('invalid');
    expect(run({ civ: 'Vietnamese', age: 4, target: 221, known: [202, 203], workers: workersOf('Wood', '0') }).warnings).toContain(
      '越南纸币及其与伐木科技的额外产金联动未计入。',
    );
    expect(run({ civ: 'Vietnamese', age: 4, target: 55, workers: { Food: '0', Wood: '1', Gold: '10', Stone: '0' } }).warnings).toContain(
      '越南纸币及其与伐木科技的额外产金联动未计入。',
    );

    // 4) 未知采集键 fail-closed 与 class:4:speed 农田步距联动
    for (const unknownKey of ['res:999', 'civ:future', 'task:stone:carry', 'class:4:workRate', 'toString', '__proto__']) {
      expect(isEcoPayoffGatherWarningRelevant(unknownKey, new Set(['Wood']), 0), unknownKey).toBe(true);
    }
    expect(isEcoPayoffGatherWarningRelevant('class:4:speed', new Set(['Food']), 0)).toBe(false);
    expect(isEcoPayoffGatherWarningRelevant('class:4:speed', new Set(['Food']), 1)).toBe(true);
    const frRows = eco.civEco.Franks ?? (eco.civEco.Franks = []);
    frRows.push({ age: 2, source: 'bonus', tech: 999998, name: 'probe-carry', requires: [], effects: [{ kind: 'attr', target: 'task:stone', attr: 'carry', op: 'mul', v: 1.1 }] } as unknown as (typeof frRows)[number]);
    try {
      const probed = run({ civ: 'Franks', age: 2, target: 202, workers: workersOf('Wood', '10') });
      expect([probed.complete, probed.balance]).toEqual([false, null]);
    } finally {
      frRows.pop();
    }

    // 5) 可选 farmTiles 透传：默认/非法归一化为 0；farmTiles: 1 与 calculateProduction 逐项一致；Aztecs class:4:carry 联动
    for (const ft of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = run({ civ: 'Britons', age: 2, target: 202, workers: workersOf('Wood', '10'), farmTiles: ft });
      expect(r.resources[0]!.beforeRate * 60).toBeCloseTo(31.8, 2);
      expect(r.balance).toBeCloseTo(264.39, 2);
    }
    const rFt1 = run({ civ: 'Britons', age: 2, target: 202, workers: workersOf('Wood', '10'), farmTiles: 1 });
    expect(rFt1.resources[0]!.beforeRate * 60).toBeCloseTo(28.08, 2);
    expect(rFt1.balance).toBeCloseTo(281.27, 2);
    expect(fmtClock(rFt1.balance!)).toBe('4:41');
    for (const [known, expRate, expBal, expClock] of [
      [[], 28.08, 281.27, '4:41'],
      [[213], 29.04, 251.27, '4:11'],
      [[213, 249], 30.07, 223.21, '3:43'],
    ] as const) {
      const r = run({ civ: 'Britons', age: 3, target: 202, known: [...known], workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' }, farmTiles: 1 });
      const prod = calculateProduction(ctx, { ...DEFAULT_PRODUCTION, civ: 'Britons', age: 3, techs: [...known], farm: 1, rows: [] });
      const prodFood = prod.resources.find((x) => x.key === 'Food')!.income;
      expect(r.resources[0]!.beforeRate * 60).toBeCloseTo(prodFood, 8);
      expect(r.resources[0]!.beforeRate * 60).toBeCloseTo(expRate, 2);
      expect(r.balance).toBeCloseTo(expBal, 2);
      expect(fmtClock(r.balance!)).toBe(expClock);
    }
    const az0 = run({ civ: 'Aztecs', age: 2, target: 202, known: [202], workers: workersOf('Food', '10'), farmTiles: 0 });
    const az1 = run({ civ: 'Aztecs', age: 2, target: 202, known: [202], workers: workersOf('Food', '10'), farmTiles: 1 });
    expect([az0.warnings, az0.complete]).toEqual([[], true]);
    expect([az1.warnings, az1.complete]).toEqual([['村民携带量：采集机制未完整计入。'], false]);
  });
});
