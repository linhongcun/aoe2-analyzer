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
  PAYOFF_CAMP_TARGETS,
  payoffAvailable,
  payoffResearch,
  type EcoPayoffConfig,
  type PayoffResource,
} from '../../src/domain/ecoPayoff';
import { calculateProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { fmtClock, gatherModel } from '../../src/domain/realCost';
import {
  analyzePayoffWindow,
  buildEcoDockSummary,
  findMissingPrereqTechs,
  fmtFixed2,
  formatEcoParseError,
  hasPositiveResourceGain,
  hasSingleRateChange,
  parseWorkerCount,
  partitionPayoffResources,
  stepDistance,
} from '../../src/features/ecoPayoff/ecoPayoffFormat';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const eco = ecoRaw as unknown as {
  techs: Record<string, { cost: Record<string, number>; researchTime: number }>;
  civEco: Record<string, { age: number; effects: { kind: string; tech?: number; op?: string; res?: number | string; v?: number }[] }[]>;
};
const plan = (values: Partial<EcoPayoffConfig> = {}): EcoPayoffConfig => ({ ...DEFAULT_PAYOFF, known: [], workers: { ...DEFAULT_PAYOFF.workers }, ...values });
const run = (values: Partial<EcoPayoffConfig> = {}) => calculateEcoPayoff(ctx, plan(values));
const workersOf = (key: 'Food' | 'Wood' | 'Gold' | 'Stone', n: string) => ({ Food: '0', Wood: '0', Gold: '0', Stone: '0', [key]: n });

describe('经济科技收益引擎、三态精度模型与农田步距契约 (issue 2614)', () => {
  it('默认 farmTiles=1、7 项营地科技前后速率、平衡公式、文明修正与 11 键编解码', () => {
    expect([ECO_PATCH_BUILD, DEFAULT_PAYOFF.farmTiles, Object.keys(ECO.villager.tasks).length > 0]).toEqual([pins.patch.build, 1, true]);
    const oldGather = gatherModel(3);
    for (const id of PAYOFF_CAMP_TARGETS) {
      const t = ctx.core.techById[id]!;
      const known: number[] = [];
      for (let pre = t.pre; pre; pre = ctx.core.techById[pre]!.pre) known.unshift(pre);
      const r = run({ civ: 'Byzantines', target: id, age: t.age, known });
      const [before, after] = [
        gatherModel(t.age, 'Byzantines', { techIds: new Set(known), walkTiles: 3, farmTiles: 1 }),
        gatherModel(t.age, 'Byzantines', { techIds: new Set([...known, id]), walkTiles: 3, farmTiles: 1 }),
      ];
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
    expect(fmtClock(a.balance!)).toBe('4:41');
    expect(a.balance).toBeCloseTo(281.27, 2);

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

    for (const bad of [{ minutes: '0' }, { minutes: '121' }, { distance: '-1' }, { farmTiles: -1 }, { farmTiles: 11 }, { farmTiles: Number.NaN }, { age: 5 }, { civ: 'missing' }, { target: 999999 }, { workers: workersOf('Wood', '-1') }]) {
      expect(run(bad).state).toBe('invalid');
    }

    const cfg = plan({ civ: 'Burgundians', age: 3, target: 203, known: [202, 213], workers: { Food: '3', Wood: '17', Gold: '2', Stone: '0' }, distance: '1.5', farmTiles: 2.5, minutes: '8.5' });
    const encoded = encodeEcoPayoff(cfg);
    expect(encoded).toContain('farm=2.5');
    expect(decodeEcoPayoff('?' + encoded)).toEqual({ config: cfg, errors: [] });
    // 缺 farm 默认 1 格，known= 合法
    expect(decodeEcoPayoff('?civ=Franks&age=2&target=202&known=').config.farmTiles).toBe(1);
    expect(decodeEcoPayoff('?civ=Franks&age=2&target=202&known=').errors).toEqual([]);
    // 11 键外部坏链校验（含 R2 P2-3 超大 known ID 安全整数校验）
    expect(decodeEcoPayoff('?target=NaN&known=bad&age=2&age=3').errors).toHaveLength(3);
    for (const badSearch of [
      '?farm=-1', '?farm=11', '?farm=abc', '?farm=', '?farm=1&farm=2',
      '?food=201', '?wood=', '?gold=NaN', '?stone=-1', '?age=5', '?age=0', '?civ=NoSuch', '?minutes=0', '?distance=12',
      '?known=9007199254740993', `?known=${'9'.repeat(310)}`,
    ]) {
      expect(decodeEcoPayoff(badSearch).errors.length, badSearch).toBeGreaterThan(0);
    }
    expect(formatEcoParseError('链接参数 farm 重复，请重置后重新配置。')).toBe('链接参数「农田单程距离」重复。');
    expect(payoffResearch({ civ: 'Franks', age: 2 }, ctx.core.techById[202]!).cost).toEqual(eco.techs['202']!.cost);
    // R1-P2-1 / R2 P2-2 / R1 rework P2-1：BigInt 非吸附精确十进制步进（含 -0 与极小科学计数法）
    expect([
      stepDistance('1.25', 0.5),
      stepDistance('1.2345678', 0.5),
      stepDistance('0.1', 0.5),
      stepDistance('1.2345678901234e-1', 0.5),
      stepDistance('-0', 0.5),
      stepDistance('-0.0', 0.5),
      stepDistance('1e-101', 0.5),
      stepDistance('1e-101', -0.5),
      stepDistance('9.75', 0.5),
      stepDistance('0.25', -0.5),
    ]).toEqual([
      '1.75',
      '1.7345678',
      '0.6',
      '0.62345678901234',
      '0.5',
      '0.5',
      `0.5${'0'.repeat(99)}1`,
      '0',
      '10',
      '0',
    ]);
  });

  it('全 56 国 × 7 营地科技（farm=1）五桶锁死、高棉条件方向闭环与 6 类阻断红线', () => {
    const allCivEn = civs.map((c) => c.en);
    expect(allCivEn).toHaveLength(56);
    const expectedBuckets: Record<number, { complete: number; estimated: number; blocked: number; free: number; unavailable: number }> = {
      202: { complete: 50, estimated: 4, blocked: 1, free: 1, unavailable: 0 },
      203: { complete: 50, estimated: 4, blocked: 1, free: 1, unavailable: 0 },
      221: { complete: 31, estimated: 4, blocked: 0, free: 1, unavailable: 20 },
      55: { complete: 49, estimated: 5, blocked: 1, free: 1, unavailable: 0 },
      182: { complete: 39, estimated: 2, blocked: 1, free: 1, unavailable: 13 },
      278: { complete: 50, estimated: 3, blocked: 2, free: 1, unavailable: 0 },
      279: { complete: 32, estimated: 2, blocked: 2, free: 1, unavailable: 19 },
    };
    const resMap: Record<number, 'Wood' | 'Gold' | 'Stone'> = { 202: 'Wood', 203: 'Wood', 221: 'Wood', 55: 'Gold', 182: 'Gold', 278: 'Stone', 279: 'Stone' };
    for (const id of PAYOFF_CAMP_TARGETS) {
      const t = ctx.core.techById[id]!;
      const known: number[] = [];
      for (let pre = t.pre; pre; pre = ctx.core.techById[pre]!.pre) known.unshift(pre);
      const got = { complete: 0, estimated: 0, blocked: 0, free: 0, unavailable: 0 };
      for (const civ of allCivEn) {
        const r = run({ civ, age: t.age, target: id, known, workers: workersOf(resMap[id]!, '10'), farmTiles: 1 });
        if (r.state === 'invalid') got.unavailable++;
        else if (r.state === 'free') got.free++;
        else if (r.precision === 'complete') got.complete++;
        else if (r.precision === 'estimated') got.estimated++;
        else got.blocked++;
      }
      expect(got, `t${id}`).toEqual(expectedBuckets[id]);
    }

    // 精确样例：马里采金已计入 complete（7:19）、高棉 farm=1 已计入 complete（4:31），farm=0 保留方向未定
    const mali55 = run({ civ: 'Malians', age: 2, target: 55, workers: workersOf('Gold', '10') });
    expect([mali55.precision, fmtClock(mali55.balance!), mali55.omissions.length]).toEqual(['complete', '7:19', 0]);
    expect(buildEcoDockSummary(mali55)).toBe('精确 · 约 7:19');

    for (const food of ['0', '15'] as const) {
      for (const [ft, expPrec, expOmit] of [[0, 'estimated', true], [0.25, 'complete', false], [1, 'complete', false], [10, 'complete', false]] as const) {
        const r = run({ civ: 'Khmer', age: 2, target: 202, workers: { Food: food, Wood: '10', Gold: '0', Stone: '0' }, farmTiles: ft });
        expect([r.precision, r.omissions.some((o) => o.key === 'khmer:farm')], `khmer 202 f${food} t${ft}`).toEqual([expPrec, expOmit]);
        if (ft === 0) expect(r.omissions.find((o) => o.key === 'khmer:farm')?.direction).toBe('undetermined');
      }
    }
    // 高棉 14/12 有农夫 farm=1 -> approx:farm-reseed 守 estimated；零农夫 farm=1 -> complete；farm=0 保留双影响文案
    for (const [target, known, age] of [[14, [], 2], [12, [14, 13], 4]] as const) {
      const active = run({ civ: 'Khmer', age, target, known: [...known], workers: workersOf('Food', '15'), farmTiles: 1 });
      const active0 = run({ civ: 'Khmer', age, target, known: [...known], workers: workersOf('Food', '15'), farmTiles: 0 });
      const zeroF = run({ civ: 'Khmer', age, target, known: [...known], workers: workersOf('Food', '0'), farmTiles: 1 });
      expect([active.precision, active.omissions.some((o) => o.key === 'khmer:farm')]).toEqual(['estimated', false]);
      expect([active0.precision, active0.omissions.find((o) => o.key === 'khmer:farm')?.direction]).toEqual(['estimated', 'undetermined']);
      expect(active0.omissions.find((o) => o.key === 'khmer:farm')?.detail).toContain('旧田寿命');
      expect([zeroF.precision, zeroF.balance, zeroF.omissions.some((o) => o.key === 'khmer:farm')]).toEqual(['estimated', null, false]);
    }
    const khmer13Zero = run({ civ: 'Khmer', age: 3, target: 13, known: [14], workers: workersOf('Food', '0'), farmTiles: 1 });
    expect([khmer13Zero.precision, khmer13Zero.balance, khmer13Zero.omissions.some((o) => o.key === 'khmer:farm')]).toEqual(['estimated', null, false]);

    // B4 高棉农夫测 213/249/13 阻断 vs 玛雅推车不误拦
    for (const [target, known, age] of [[213, [], 2], [249, [213], 3], [13, [14], 3]] as const) {
      const r = run({ civ: 'Khmer', age, target, known: [...known], workers: { Food: '15', Wood: '8', Gold: '0', Stone: '0' }, farmTiles: 1 });
      expect([r.precision, r.balance, r.resources[0]!.reliable], `khmer block ${target}`).toEqual(['blocked', null, false]);
      if (target === 13) expect(r.farmReseed).toBeNull();
      else expect(r.tcOccupancy?.netLabourEquivalentVillagers).toBeNull();
    }
    expect(run({ civ: 'Mayans', age: 2, target: 213, workers: { Food: '15', Wood: '8', Gold: '0', Stone: '0' } }).precision).toBe('estimated');
    expect(run({ civ: 'Mayans', age: 2, target: 14, workers: workersOf('Food', '15') })).toMatchObject({ precision: 'blocked', balance: null, farmReseed: null });
    expect(run({ civ: 'Wei', age: 2, target: 14, workers: workersOf('Food', '15') })).toMatchObject({ precision: 'blocked', balance: null, farmReseed: null });
    expect(run({ civ: 'Wei', age: 2, target: 202, workers: workersOf('Wood', '10') })).toMatchObject({ precision: 'blocked', balance: null });
    expect(run({ civ: 'Poles', age: 2, target: 278, workers: workersOf('Stone', '10') })).toMatchObject({ precision: 'blocked', balance: null });
    expect(run({ civ: 'Khitans', age: 2, target: 202, workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' } })).toMatchObject({ precision: 'blocked', balance: null });
    expect(buildEcoDockSummary(run({ civ: 'Wei' }))).toBe('暂不估算 · 仅看分项');

    // 未知键 fail-closed
    for (const unknownKey of ['res:999', 'civ:future', 'task:stone:carry', 'class:4:workRate', 'toString', '__proto__']) {
      expect(isEcoPayoffGatherWarningRelevant(unknownKey, new Set(['Wood']), 0), unknownKey).toBe(true);
    }
    const frRows = eco.civEco.Franks ?? (eco.civEco.Franks = []);
    frRows.push({ age: 2, source: 'bonus', tech: 999998, name: 'probe-carry', requires: [], effects: [{ kind: 'attr', target: 'task:stone', attr: 'carry', op: 'mul', v: 1.1 }] } as unknown as (typeof frRows)[number]);
    try {
      const probed = run({ civ: 'Franks', age: 2, target: 202, workers: workersOf('Wood', '10') });
      expect([probed.precision, probed.complete, probed.balance]).toEqual(['blocked', false, null]);
    } finally {
      frRows.pop();
    }
  });

  it('亚美尼亚标杆、civAgeRelatedItems 双向距离透传与 fallback、窗口状态及资源分区', () => {
    const armenianCases: readonly [number, number, number[], 'Wood' | 'Gold' | 'Stone', string, number, number, number, number, number, string][] = [
      [2, 202, [], 'Wood', '10', 18.1, 21.79, 36.88, 353.47, 211.22, '3:31'],
      [2, 55, [], 'Gold', '10', 17.74, 20.51, 27.71, 263.2, 326.02, '5:26'],
    ];
    for (const [age, target, known, res, n, bMin, aMin, gpm, gain, bal, clock] of armenianCases) {
      const r = run({ civ: 'Armenians', age, target, known, workers: workersOf(res, n), distance: '3', farmTiles: 1, minutes: '10' });
      const row = r.resources.find((x) => x.key === res)!;
      expect([r.precision, r.state, fmtClock(r.balance!)], `Armenians t${target}`).toEqual(['complete', 'ready', clock]);
      expect([row.beforeRate * 60, row.afterRate * 60, row.gainPerMinute, row.gain, r.balance]).toEqual([
        expect.closeTo(bMin, 2), expect.closeTo(aMin, 2), expect.closeTo(gpm, 2), expect.closeTo(gain, 2), expect.closeTo(bal, 2),
      ]);
    }

    // 与 calculateProduction farm=1 精确一致
    for (const [known, expRate, expBal, expClock] of [
      [[], 28.08, 281.27, '4:41'],
      [[213], 29.04, 251.27, '4:11'],
      [[213, 249], 30.07, 223.21, '3:43'],
    ] as const) {
      const r = run({ civ: 'Britons', age: 3, target: 202, known: [...known], workers: { Food: '10', Wood: '10', Gold: '0', Stone: '0' }, farmTiles: 1 });
      const prod = calculateProduction(ctx, { ...DEFAULT_PRODUCTION, civ: 'Britons', age: 3, techs: [...known], farm: 1, rows: [] });
      expect(r.resources[0]!.beforeRate * 60).toBeCloseTo(prod.resources.find((x) => x.key === 'Food')!.income, 8);
      expect([r.resources[0]!.beforeRate * 60, r.balance, fmtClock(r.balance!)]).toEqual([expect.closeTo(expRate, 2), expect.closeTo(expBal, 2), expClock]);
    }

    // civAgeRelatedItems 双向透传 + fallback 标志
    const toProd = civAgeRelatedItems('/production', '持续生产工具', 'Franks', 3, true, { walk: '1.5', farm: 2.5 });
    expect(toProd[0]).toEqual({ to: '/production?civ=Franks&age=3&walk=1.5&farm=2.5', label: '持续生产工具', fallback: false });
    expect(toProd[1]?.label).toContain('木金石 1.5 格，农田 2.5 格');
    const toEco = civAgeRelatedItems('/eco-payoff', '经济科技收益', 'Britons', 2, true, { walk: 3, farm: 1.5 });
    expect(toEco[0]).toEqual({ to: '/eco-payoff?civ=Britons&age=2&distance=3&farm=1.5', label: '经济科技收益', fallback: false });
    const fallbackItems = civAgeRelatedItems('/eco-payoff', '经济科技收益', 'Franks', 3, false, { walk: 3, farm: 1 });
    expect(fallbackItems[0]).toEqual({ to: '/eco-payoff', label: '经济科技收益', fallback: true });
    expect(fallbackItems[1]).toEqual({ label: '当前条件有误，改用默认条件。', fallback: true });

    // 窗口状态 + 递归前置 + 分区过滤不可靠资源
    expect(analyzePayoffWindow(run({ workers: workersOf('Wood', '0') }), '10').statusLabel).toBe('无人采集');
    expect(analyzePayoffWindow(run({ workers: workersOf('Food', '5') }), '10').statusLabel).toBe('无额外增益');
    expect(analyzePayoffWindow(run({ known: [202] }), '10').statusLabel).toBe('已研究');
    expect(analyzePayoffWindow(run({ civ: 'Burmese' }), '10').statusLabel).toBe('自动免费');
    expect(analyzePayoffWindow(run({ civ: 'Wei' }), '10').statusLabel).toBe('暂不估算');
    expect(analyzePayoffWindow(run({ civ: 'Spanish' }), '10').statusLabel).toBe('已超过投入');
    expect([parseWorkerCount('0'), parseWorkerCount('200'), parseWorkerCount('201'), parseWorkerCount('-1'), fmtFixed2(-0)]).toEqual([0, 200, null, null, '0.00']);

    const cfgPre = plan({ civ: 'Byzantines', age: 4, target: 12, known: [] });
    expect(findMissingPrereqTechs(ctx, cfgPre, payoffAvailable(ctx, cfgPre), calculateEcoPayoff(ctx, cfgPre).known).map((t) => t.id)).toEqual([14, 13]);

    const mkRes = (key: PayoffResource['key'], patch: Partial<PayoffResource> = {}): PayoffResource => ({
      key, workers: 0, beforeRate: 0.3, afterRate: 0.3, beforeIncome: 0, afterIncome: 0, gainPerMinute: 0, gain: 0, cost: 0, reliable: true, ...patch,
    });
    const syn = Object.freeze([
      mkRes('Food', { reliable: false, workers: 10, gain: 50 }),
      mkRes('Wood', { afterRate: 0.3 + 1e-12 }),
      mkRes('Gold', { workers: 1, gain: 1e-12, afterRate: 0.3 + 1e-8 }),
      mkRes('Stone', { workers: 2, gain: 1e-8, gainPerMinute: 0.5 }),
    ]);
    const pSyn = partitionPayoffResources(syn);
    expect([pSyn.visible.map((r) => r.key), pSyn.idle.map((r) => r.key), hasPositiveResourceGain(syn[2]!), hasPositiveResourceGain(syn[3]!), hasSingleRateChange(syn[1]!), hasSingleRateChange(syn[2]!)]).toEqual([
      ['Gold', 'Stone'], ['Wood'], false, true, false, true,
    ]);
  });
});
