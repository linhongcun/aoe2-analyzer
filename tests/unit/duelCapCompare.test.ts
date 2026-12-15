/** issue 2154：超 2D 上限边界档、同模型趋势、停止态与一键降档 URL 纯逻辑回归。 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { groupFight, type GroupOutcome } from '../../src/domain/duel';
import {
  buildDuelCapComparison,
  fit2dGatherTime,
  fit2dRawBudget,
  fitDuelCapGear,
  summarizeDuelCapTrend,
  type DuelCapMode,
  type DuelCapSideInput,
} from '../../src/domain/duelCapCompare';
import { resolveSideBudgetCount } from '../../src/domain/duelBudget';
import { decodeMixedDuel, emptyMixedDuel, encodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { realCostOf } from '../../src/domain/realCost';
import type { Sim2dFallback } from '../../src/domain/sim2d/types';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { buildDuelCapPatchSearch, duelCapActionLabel } from '../../src/features/duel/logic/duelCap';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildMixedFallbackOutcome } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
// @ts-expect-error CI policy is a native Node module without a declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';
import { ctx } from './helpers';

const byId = CORE.unitById;
const resolveMust = (uid: number, civ: string, techs: 'c' | 'f' = 'c'): Resolved => {
  const out = resolve(ctx, byId, { uid, civ, age: 4, ageSet: true, techs }, uid, 0);
  if (isUnavail(out)) throw new Error(`${civ}/${uid} unavailable`);
  return out;
};
const pal = () => resolveMust(569, 'Franks');
const halb = () => resolveMust(359, 'Japanese');
const capSide = (side: Resolved, count: number, mode: DuelCapMode = 'n'): DuelCapSideInput => ({
  fighter: side.F,
  cost: side.training.price.cost,
  unitSec: mode === 't' ? realCostOf({ ...side.disc, cost: side.training.price.cost, exact: side.training.price.exact }, side.age, side.civ).rc.total : 0,
  trainCount: unitTrainCount(side.owner),
  count,
});
const budgetCounts = (mode: 'r' | 'w' | 't', a: DuelCapSideInput, b: DuelCapSideInput, bud: number, vils = 10, mins = 10) => {
  const budget = { bud, vils, mins };
  return [
    resolveSideBudgetCount(mode, a.cost, a.unitSec, budget, a.trainCount).count,
    resolveSideBudgetCount(mode, b.cost, b.unitSec, budget, b.trainCount).count,
  ];
};
const fitInput = (mode: DuelCapMode, a: DuelCapSideInput, b: DuelCapSideInput, bud = 3000, vils = 10, mins = 10) => ({ mode, a, b, bud, vils, mins });
const outcome = (over: Partial<GroupOutcome> & Pick<GroupOutcome, 'status'>): GroupOutcome =>
  ({ winner: null, aAlive: 0, bAlive: 0, hpLeft: 0, duration: 10, timeline: [], contact: {}, ...over }) as GroupOutcome;

describe('duelCapCompare m=n 边界档与同模型趋势 (#2154)', () => {
  it('85 vs 121 锚定 85 vs 120，精确复现 oracle，且只同步补算一次参照并复用拉扯入参', () => {
    const A = pal();
    const B = halb();
    const kite = { a: true, b: true };
    const current = groupFight(A.F, 85, B.F, 121, { recordReplay: false, kite });
    if (current.status === 'error') throw new Error(current.reason);
    expect([current.winner, current.aAlive, Math.round(current.hpLeft), current.duration]).toEqual(['a', 14, 2540, expect.closeTo(59.29, 2)]);

    const calls: unknown[] = [];
    const fight: typeof groupFight = (a, na, b, nb, opts) => {
      calls.push([na, nb, opts]);
      return groupFight(a, na, b, nb, opts);
    };
    const out = buildDuelCapComparison({ ...fitInput('n', capSide(A, 85), capSide(B, 121)), current, kite }, fight);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([85, 120, { recordReplay: false, kite }]);
    expect(out?.status).toBe('ok');
    if (out?.status !== 'ok') throw new Error('expected comparison');
    expect([out.gear.refA, out.gear.refB, out.gear.patch]).toEqual([85, 120, { na: 85, nb: 120 }]);
    expect([out.reference.winner, out.reference.aAlive, Math.round(out.reference.hpLeft), out.reference.duration]).toEqual([
      'a',
      16,
      3035,
      expect.closeTo(57.39, 2),
    ]);
    expect(out.trend).toEqual({ kind: 'same-winner', winner: 'a', refAlive: 16, currentAlive: 14, diff: -2 });
    expect(duelCapActionLabel(out.gear)).toBe('切至 85 vs 120 查看 2D');
  });

  it('85 vs 150 稳定锚定 85 vs 120 并识别胜方反转；130 vs 140 锚定 120 vs 120 并保留双侧增量', () => {
    const A = pal();
    const B = halb();
    const far = groupFight(A.F, 85, B.F, 150);
    const farOut = buildDuelCapComparison({ ...fitInput('n', capSide(A, 85), capSide(B, 150)), current: far });
    expect(farOut?.status).toBe('ok');
    if (farOut?.status === 'ok') {
      expect([farOut.gear.refA, farOut.gear.refB, farOut.gear.currentB - farOut.gear.refB]).toEqual([85, 120, 30]);
      expect(farOut.trend).toMatchObject({ kind: 'winner-flip', from: 'a', to: 'b', refAlive: 16, currentAlive: 61 });
    }

    const both = groupFight(A.F, 130, B.F, 140);
    const bothOut = buildDuelCapComparison({ ...fitInput('n', capSide(A, 130), capSide(B, 140)), current: both });
    expect(bothOut?.status).toBe('ok');
    if (bothOut?.status !== 'ok') throw new Error('expected both-side comparison');
    expect([bothOut.gear.refA, bothOut.gear.refB, bothOut.gear.patch]).toEqual([120, 120, { na: 120, nb: 120 }]);
    expect([bothOut.reference.aAlive, Math.round(bothOut.reference.hpLeft), bothOut.current.aAlive, Math.round(bothOut.current.hpLeft)]).toEqual([
      67, 12864, 65, 12369,
    ]);
    expect(bothOut.trend).toMatchObject({ kind: 'same-winner', winner: 'a', diff: -2 });
  });
});

describe('duelCapCompare m=r/w/t 最高合法边界档 (#2154)', () => {
  it('纯总资源 7300 -> 7200、加权 7000 -> 6900、采集 25×10 -> 23×10，均精确验证实派人数', () => {
    const A = pal();
    const B = halb();
    const cases = [
      { mode: 'r' as const, bud: 7300, vils: 10, mins: 10, current: [54, 121], fitBud: 7200, ref: [53, 120], patch: { bud: 7200 } },
      { mode: 'w' as const, bud: 7000, vils: 10, mins: 10, current: [49, 121], fitBud: 6900, ref: [48, 120], patch: { bud: 6900 } },
      { mode: 't' as const, bud: 3000, vils: 25, mins: 10, current: [52, 130], fitVils: 23, fitMins: 10, ref: [48, 120], patch: { vil: 23 } },
    ];
    for (const c of cases) {
      const a = capSide(A, c.current[0]!, c.mode);
      const b = capSide(B, c.current[1]!, c.mode);
      expect(budgetCounts(c.mode, a, b, c.bud, c.vils, c.mins)).toEqual(c.current);
      const gear = fitDuelCapGear(fitInput(c.mode, a, b, c.bud, c.vils, c.mins));
      expect(gear).toMatchObject({ status: 'valid', refA: c.ref[0], refB: c.ref[1], patch: c.patch });
      if (gear?.status !== 'valid') throw new Error('expected valid gear');
      if (c.mode === 't') expect([gear.fitVils, gear.fitMins]).toEqual([c.fitVils, c.fitMins]);
      else expect(gear.fitBud).toBe(c.fitBud);
      expect(budgetCounts(c.mode, a, b, gear.fitBud ?? c.bud, gear.fitVils ?? c.vils, gear.fitMins ?? c.mins)).toEqual(c.ref);
    }
  });

  it('成对训练图皮黑檀木步弓手按整批产出换算三种边界档', () => {
    const tupi = resolveMust(2581, 'Tupi', 'f');
    const frank = resolveMust(569, 'Franks', 'f');
    expect(unitTrainCount(tupi.owner)).toBe(2);
    const cases = [
      { mode: 'r' as const, bud: 5400, vils: 10, mins: 10, current: [126, 40], fitBud: 5100, ref: [120, 37] },
      { mode: 'w' as const, bud: 5400, vils: 10, mins: 10, current: [126, 37], fitBud: 5130, ref: [120, 36] },
      { mode: 't' as const, bud: 3000, vils: 20, mins: 10, current: [130, 41], fitVils: 18, ref: [118, 37] },
    ];
    for (const c of cases) {
      const a = capSide(tupi, c.current[0]!, c.mode);
      const b = capSide(frank, c.current[1]!, c.mode);
      expect(budgetCounts(c.mode, a, b, c.bud, c.vils, c.mins)).toEqual(c.current);
      const gear = fitDuelCapGear(fitInput(c.mode, a, b, c.bud, c.vils, c.mins));
      expect(gear).toMatchObject({ status: 'valid', refA: c.ref[0], refB: c.ref[1] });
      if (gear?.status !== 'valid') throw new Error('expected valid pair gear');
      expect(budgetCounts(c.mode, a, b, gear.fitBud ?? c.bud, gear.fitVils ?? c.vils, gear.fitMins ?? c.mins)).toEqual(c.ref);
    }
  });

  it('兼容 .5 折后批价；1 村民仍超限时精确下调分钟', () => {
    expect(fit2dRawBudget({ Food: 20, Wood: 12.5 }, 1, { Gold: 50 }, 1)).toBe(3900);
    expect(Math.floor(3900 / 32.5)).toBe(120);
    expect(Math.floor(3901 / 32.5)).toBe(120);
    expect(fit2dRawBudget({ Food: 0.834 }, 1, { Gold: 50 }, 1)).toBe(100);
    expect(Math.floor(100 / 0.834)).toBe(119);
    expect(Math.floor(101 / 0.834)).toBe(121);
    expect(fit2dRawBudget({ Food: 0.47 }, 1, { Gold: 50 }, 1)).toBeNull();
    const synth = (unitSec: number): Pick<DuelCapSideInput, 'cost' | 'unitSec' | 'trainCount'> => ({ cost: { Food: 50 }, unitSec, trainCount: 1 });
    expect(fit2dGatherTime(synth(4), synth(4), 10, 10)).toEqual({ vils: 1, mins: 8 });
    expect(Math.floor((1 * 8 * 60) / 4)).toBe(120);
    expect(fit2dGatherTime(synth(4), synth(4), 10, 7)).toEqual({ vils: 1, mins: 7 });
  });
});

describe('duelCapCompare 错误、停止态与不可对照边界 (#2154)', () => {
  it('临界档任一方 0 人与缩减后仍不适用 2D 时诚实返回不可用，不填造读数', () => {
    const A = pal();
    const B = halb();
    const cheap = { ...capSide(A, 121), cost: { Food: 10 } };
    const costly = { ...capSide(B, 121), cost: { Gold: 1500 } };
    expect(fitDuelCapGear(fitInput('r', cheap, costly, 7300))).toMatchObject({ status: 'unavailable', reason: 'zero-side' });

    const noAttack = { ...capSide(B, 121), fighter: { ...B.F, canAttack: false as const } };
    expect(fitDuelCapGear(fitInput('n', capSide(A, 121), noAttack))).toMatchObject({ status: 'unavailable', reason: 'not-2d-eligible' });
  });

  it('参照报错、主结果 error 与超 200 均隐藏对照；参照 error 不伪装成功', () => {
    const A = pal();
    const B = halb();
    const current = groupFight(A.F, 85, B.F, 121);
    const errorFight: typeof groupFight = () => ({ status: 'error', reason: '参照失败', winner: null });
    expect(buildDuelCapComparison({ ...fitInput('n', capSide(A, 85), capSide(B, 121)), current }, errorFight)).toMatchObject({
      status: 'unavailable',
      reason: 'reference-error',
    });

    let called = 0;
    const counting: typeof groupFight = (...args) => {
      called += 1;
      return groupFight(...args);
    };
    expect(
      buildDuelCapComparison(
        { ...fitInput('n', capSide(A, 85), capSide(B, 121)), current: { status: 'error', reason: 'B 方超过每方 200 个单位的模拟上限。', winner: null } },
        counting,
      ),
    ).toBeNull();
    expect(buildDuelCapComparison({ ...fitInput('n', capSide(A, 85), capSide(B, 201)), current }, counting)).toBeNull();
    expect(called).toBe(0);
  });

  it('胜方存活增加/持平与四种停止态交叉只报告状态，不虚构获益方向', () => {
    const refWin = outcome({ status: 'win', winner: 'a', aAlive: 10, bAlive: 0, hpLeft: 100 });
    expect(summarizeDuelCapTrend(refWin, outcome({ status: 'win', winner: 'a', aAlive: 12, bAlive: 0, hpLeft: 130 }))).toMatchObject({
      kind: 'same-winner',
      diff: 2,
    });
    expect(summarizeDuelCapTrend(refWin, outcome({ status: 'win', winner: 'a', aAlive: 10, bAlive: 0, hpLeft: 80 }))).toMatchObject({
      kind: 'same-winner',
      diff: 0,
    });
    const stopped = ['draw', 'timeout', 'limit', 'disengaged'] as const;
    for (const status of stopped) {
      const ref = outcome({ status, aAlive: 3, bAlive: 4 });
      const cur = outcome({ status, aAlive: 2, bAlive: 5 });
      expect(summarizeDuelCapTrend(ref, cur)).toEqual({ kind: 'stopped', refStatus: status, currentStatus: status, sameStatus: true });
    }
    for (const [aStatus, bStatus] of [
      ['draw', 'timeout'],
      ['timeout', 'limit'],
      ['limit', 'disengaged'],
      ['disengaged', 'draw'],
    ] as const) {
      expect(summarizeDuelCapTrend(outcome({ status: aStatus, aAlive: 1, bAlive: 2 }), outcome({ status: bStatus, aAlive: 3, bAlive: 4 }))).toMatchObject({
        kind: 'stopped',
        sameStatus: false,
      });
    }
  });
});

describe('duelCapCompare URL 写回与混编零伪对照 (#2154)', () => {
  it('一键降档只更新既有数值键，保留环境、拉扯、圣物与种子，并按现有规范省略默认 vil/min', () => {
    const sp = new URLSearchParams('a=569.Franks.4.c&b=359.Japanese.4.c&m=t&el=b&tf=c&ka=1&kb=1&ra=2&seed=42&vil=25&min=10');
    const vilOnly = buildDuelCapPatchSearch(sp, { vil: 23 });
    expect(vilOnly.get('vil')).toBe('23');
    expect(vilOnly.get('min')).toBe('10');
    expect(vilOnly.get('el')).toBe('b');
    expect(vilOnly.get('tf')).toBe('c');
    expect(vilOnly.get('ka')).toBe('1');
    expect(vilOnly.get('seed')).toBe('42');
    const defaults = buildDuelCapPatchSearch(sp, { vil: 10, min: 10 });
    expect(defaults.get('vil')).toBeNull();
    expect(defaults.get('min')).toBeNull();
    const minute = buildDuelCapPatchSearch(sp, { vil: 1, min: 8 });
    expect([minute.get('vil'), minute.get('min')]).toEqual(['1', '8']);
    const counts = buildDuelCapPatchSearch(new URLSearchParams('m=n&na=85&nb=150'), { na: 85, nb: 120 });
    expect([counts.get('na'), counts.get('nb')]).toEqual(['85', '120']);
    expect(buildDuelCapPatchSearch(new URLSearchParams('m=r&bud=7300'), { bud: 7200 }).get('bud')).toBe('7200');
  });

  it('混编 over-cap 回落结果绝不携带同模型参照字段', () => {
    const input = {
      ...emptyMixedDuel('fixed-data'),
      a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '130' }] },
      b: { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '100' }] },
    };
    const encoded = encodeMixedDuel(input);
    const decoded = decodeMixedDuel(encoded).input;
    const aView = resolveMixedSide(ctx, CORE, decoded.a!, 'a');
    const bView = resolveMixedSide(ctx, CORE, decoded.b!, 'b');
    const fallback: Sim2dFallback = { status: 'fallback', reason: 'over-unit-cap', message: '超过上限', side: 'a', limit: 120 };
    const outcomeMixed = buildMixedFallbackOutcome({
      raw: 'test',
      input: decoded,
      aView,
      bView,
      aRows: aView.army ?? [],
      bRows: bView.army ?? [],
      seed: 188329,
      isCustomSeed: false,
      eligibilityFallback: fallback,
      workerError: null,
      workerErrorKind: null,
    });
    expect(outcomeMixed.engineKind).toBe('analytic-fallback');
    expect('capCompare' in outcomeMixed).toBe(false);
  });
});

describe('duelCap 样式作用域锁定 (#2154)', () => {
  it('cap-compare.css 与 duel-sticky.css 均被 duelCssOnly 识别为 #duel 局部样式', () => {
    for (const file of ['src/features/duel/cap-compare.css', 'src/features/duel/duel-sticky.css']) {
      expect(duelCssOnly(null, readFileSync(file, 'utf8')), file).toBe(true);
    }
  });
});
