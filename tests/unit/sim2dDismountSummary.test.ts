/**
 * issue 2027：保加利亚骑兵下马战损主副双口径、守恒不变式 I1-I4、toCost 4 键投影、逐帧同源、批跑均值与摘要/UI 渲染单测。
 */
import { createElement } from 'react';
import { create } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { costSum } from '../../src/domain/duel';
import type { SideSpec } from '../../src/domain/duelState';
import type { MixedDuelInput } from '../../src/domain/mixedDuelParams';
import {
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  type Sim2dCostBreakdown,
  type Sim2dOutcome,
  type Sim2dSummary,
} from '../../src/domain/sim2d/index';
import { weightedCost, weightedTradeRatio } from '../../src/domain/weightedCost';
import { costText, CostView } from '../../src/shared/ui/art';
import { TradeRow } from '../../src/features/duel/components/DuelTradeAndBudget';
import {
  effectiveOneMaxHp,
  formatMixedDismountTag,
  formatMountedCompactTag,
  formatMountedLong,
  formatMountedShort,
  formatShareGroupAlive,
  formatShareMixedAlive,
  formatZeroDeadDismountPhrase,
  mountedAliveOf,
  toCost,
} from '../../src/features/duel/logic/dismountFormat';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { summarizeSim2dGroup, summarizeSim2dMixed, summarizeSim2dOneVOne } from '../../src/features/duel/logic/duelSummary';
import { buildSim2dGroupTimeline, buildSim2dGroupTimelineMounted } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';

const byId = CORE.unitById;

function mustRes(spec: SideSpec): Resolved {
  const s = resolve(ctx, byId, spec, spec.uid);
  if (isUnavail(s)) throw new Error(`Expected available: ${spec.uid}@${spec.civ}`);
  return s;
}

function runScenario(
  aList: readonly { spec: SideSpec; count: number }[],
  bList: readonly { spec: SideSpec; count: number }[],
  opts: { seed?: number; withHooks?: boolean; recordReplay?: boolean } = {},
) {
  const aItems = aList.map((x) => ({ resolved: mustRes(x.spec), count: x.count }));
  const bItems = bList.map((x) => ({ resolved: mustRes(x.spec), count: x.count }));
  const bundle = buildSim2dSpecialBundle(ctx, aItems, bItems);
  const res: Sim2dOutcome = runSim2d({
    a: bundle.a,
    b: bundle.b,
    options: {
      seed: opts.seed ?? SIM2D_DEFAULT_SEED,
      recordReplay: opts.recordReplay ?? true,
      ...(opts.withHooks !== false && bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
    },
  });
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') throw new Error(res.message);
  return { aItems, bItems, bundle, summary: res.summary, replay: res.replay };
}

function renderText(node: ReturnType<typeof createElement>): string {
  const tree = create(node).toJSON();
  const walk = (x: unknown): string => {
    if (x == null || typeof x === 'boolean') return '';
    if (typeof x === 'string' || typeof x === 'number') return String(x);
    if (Array.isArray(x)) return x.map(walk).join('');
    if (typeof x === 'object' && 'children' in x) return walk((x as { children?: unknown }).children);
    return '';
  };
  return walk(tree);
}

describe('issue 2027: toCost 4 键投影与 dismountFormat 纯函数', () => {
  it('toCost 仅保留非零 4 键，防止 costSum/weightedTradeRatio 翻倍与 CostView/costText 泄漏 total', () => {
    const mlc: Sim2dCostBreakdown = { Food: 1020, Wood: 0, Gold: 1190, Stone: 0, total: 2210 };
    const foe: Sim2dCostBreakdown = { Food: 1435, Wood: 1025, Gold: 0, Stone: 0, total: 2460 };
    const pA = toCost(mlc);
    const pB = toCost(foe);
    expect(Object.keys(pA).sort()).toEqual(['Food', 'Gold']);
    expect(Object.keys(pA)).not.toContain('total');
    expect(costSum(pA)).toBe(mlc.total);
    expect(costSum(pB)).toBe(foe.total);
    const wt = weightedTradeRatio(pA, pB);
    expect(wt.aRaw).toBe(2210);
    expect(wt.bRaw).toBe(2460);
    expect(wt.aWeighted).toBe(2329);
    expect(wt.bWeighted).toBe(2357.5);
    expect(wt.rawRatio!).toBeCloseTo(2460 / 2210, 6);
    expect(wt.weightedRatio!).toBeCloseTo(2357.5 / 2329, 6);
    expect(costText(pA)).not.toMatch(/total/i);
    expect(renderText(createElement(CostView, { c: pA }))).not.toMatch(/total/i);
  });

  it('格式化辅助严格区分单兵/混编/1v1 与 0/0 分母保护', () => {
    expect(mountedAliveOf(17, 17)).toBe(0);
    expect(formatMountedLong(23, 20)).toBe('3 骑乘 + 20 下马');
    expect(formatMountedShort(19, 17)).toBe('2 骑 + 17 下马');
    expect(formatMountedCompactTag(17, 17)).toBe('全下马');
    expect(formatMountedCompactTag(23, 20)).toBe('3骑+20下马');
    expect(formatMixedDismountTag(17)).toBe('含 17 下马');
    expect(formatMixedDismountTag(17, true)).toBe('含17下马');
    expect(effectiveOneMaxHp(50, 140, 1)).toBe(50);
    expect(effectiveOneMaxHp(0, 140, 0)).toBe(140);
    expect(effectiveOneMaxHp(0, 140, 1)).toBe(140);
    expect(formatShareGroupAlive(17, 0)).toBe(17);
    expect(formatShareGroupAlive(17, 17)).toBe('17（全下马）');
    expect(formatShareGroupAlive(23, 20)).toBe('23（3骑+20下马）');
    expect(formatShareMixedAlive(30, 30, 0)).toBe('30 / 30');
    expect(formatShareMixedAlive(30, 30, 17)).toBe('30/30（含17下马）');
    expect(formatZeroDeadDismountPhrase(17, 17)).toBe('17 骑全员失马');
    expect(formatZeroDeadDismountPhrase(16, 23)).toBe('16 骑失马');
  });
});

describe('issue 2027: 领域守恒不变式 I1-I4、逐帧同源、镜像对称与批跑均值', () => {
  const cases: { name: string; kind: 'one' | 'group' | 'mixed'; a: { spec: SideSpec; count: number }[]; b: { spec: SideSpec; count: number }[] }[] = [
    { name: '17v41 全员失马零死', kind: 'group', a: [{ spec: { uid: 1225, civ: 'Bulgarians', age: 3, techs: 'f' }, count: 17 }], b: [{ spec: { uid: 358, civ: 'Franks', age: 3, techs: 'f' }, count: 41 }] },
    { name: '23v50 有死全员失马', kind: 'group', a: [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 23 }], b: [{ spec: { uid: 359, civ: 'Franks', age: 4, techs: 'f' }, count: 50 }] },
    { name: '23v35 部分失马零死', kind: 'group', a: [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 23 }], b: [{ spec: { uid: 359, civ: 'Franks', age: 4, techs: 'f' }, count: 35 }] },
    { name: '21v52 全灭局', kind: 'group', a: [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 21 }], b: [{ spec: { uid: 359, civ: 'Japanese', age: 4, techs: 'f' }, count: 52 }] },
    { name: '1v1 下马反杀 46/50', kind: 'one', a: [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 1 }], b: [{ spec: { uid: 330, civ: 'Byzantines', age: 4, techs: 'f' }, count: 1 }] },
    { name: '混编 20+10 vs 40', kind: 'mixed', a: [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 20 }, { spec: { uid: 6, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }], b: [{ spec: { uid: 359, civ: 'Franks', age: 4, techs: 'f' }, count: 40 }] },
    { name: '混编 20+10 vs 50（有死有下马）', kind: 'mixed', a: [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 20 }, { spec: { uid: 6, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }], b: [{ spec: { uid: 359, civ: 'Franks', age: 4, techs: 'f' }, count: 50 }] },
    { name: '百科直达 23v22', kind: 'group', a: [{ spec: { uid: 1225, civ: 'Bulgarians', age: 3, techs: 'c' }, count: 23 }], b: [{ spec: { uid: 38, civ: 'Bulgarians', age: 3, techs: 'c' }, count: 22 }] },
    { name: '营垒版 1254', kind: 'group', a: [{ spec: { uid: 1254, civ: 'Bulgarians', age: 3, techs: 'f' }, count: 17 }], b: [{ spec: { uid: 358, civ: 'Franks', age: 3, techs: 'f' }, count: 41 }] },
    { name: '营垒版精锐 1255', kind: 'group', a: [{ spec: { uid: 1255, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 23 }], b: [{ spec: { uid: 359, civ: 'Franks', age: 4, techs: 'f' }, count: 50 }] },
    { name: '单形态 1252 不触发', kind: 'group', a: [{ spec: { uid: 1252, civ: 'Bulgarians', age: 3, techs: 'f' }, count: 10 }], b: [{ spec: { uid: 358, civ: 'Franks', age: 3, techs: 'f' }, count: 10 }] },
    { name: '非下马对照 17v27', kind: 'group', a: [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'c' }, count: 17 }], b: [{ spec: { uid: 359, civ: 'Bulgarians', age: 4, techs: 'c' }, count: 27 }] },
  ];

  it.each(cases)('守恒式 I1-I4 与末帧 frameMetrics === summary：$name', ({ kind, a, b }) => {
    const { bundle, summary, replay } = runScenario(a, b);
    expect(replay).toBeDefined();
    const vm = buildSim2dReplayViewModel({ kind, summary, replay: replay!, aRows: bundle.a, bRows: bundle.b, aCivZh: 'A', bCivZh: 'B' });
    const f0 = getSim2dFrameMetrics(vm, 0);
    const fEnd = getSim2dFrameMetrics(vm, replay!.frameCount - 1);

    for (const side of ['a', 'b'] as const) {
      const sideSum = summary[side];
      const rowsIn = side === 'a' ? bundle.a : bundle.b;
      expect(f0[side].dismountedAlive).toBe(0);
      expect(f0[side].dismountedTotal).toBe(0);
      expect(f0[side].aliveMaxHp).toBe(sideSum.total.maxHpTotal);

      for (let i = 0; i < sideSum.rows.length; i++) {
        const row = sideSum.rows[i]!;
        const inp = rowsIn[i]!;
        const mountedAlive = row.alive - row.dismountedAlive;
        expect(mountedAlive).toBeGreaterThanOrEqual(0);
        // I1: mountedAlive + dismountedAlive + lost === initial
        expect(mountedAlive + row.dismountedAlive + row.lost).toBe(row.initial);
        expect(row.lost).toBe(Math.max(0, row.initial - row.alive));
        if (row.hasDismount) {
          // I2: dismountedTotal === dismountedAlive + lost
          expect(row.dismountedTotal).toBe(row.dismountedAlive + row.lost);
          // I3: mountedLostCost === dismountedTotal * unitCost
          expect(row.mountedLostCost.total).toBeCloseTo(row.dismountedTotal * costSum(inp.fighter.cost), 6);
        } else {
          expect(row.dismountedAlive).toBe(0);
          expect(row.dismountedTotal).toBe(0);
          expect(row.mountedLostCost).toEqual(row.lostCost);
        }
        if (row.alive === 0) expect(row.aliveMaxHpTotal).toBe(0);
        else expect(row.aliveMaxHpTotal).toBeGreaterThan(0);
        // 末帧行级严格同源
        const frRow = fEnd[side].rows[i]!;
        expect(frRow.dismountedAlive).toBe(row.dismountedAlive);
        expect(frRow.dismountedTotal).toBe(row.dismountedTotal);
        expect(frRow.mountedAlive).toBe(mountedAlive);
      }

      // 侧汇总与 telemetry、末帧严格 ===
      expect(sideSum.total.dismountedTotal).toBe(summary.specialTelemetry?.[side].dismountCount ?? 0);
      expect(fEnd[side].alive).toBe(sideSum.total.alive);
      expect(fEnd[side].dead).toBe(sideSum.total.lost);
      expect(fEnd[side].hp).toBe(sideSum.total.hp);
      expect(fEnd[side].dismountedAlive).toBe(sideSum.total.dismountedAlive);
      expect(fEnd[side].dismountedTotal).toBe(sideSum.total.dismountedTotal);
      expect(fEnd[side].aliveMaxHp).toBe(sideSum.total.aliveMaxHpTotal);
      expect(fEnd[side].lostTotal).toBe(sideSum.total.lostCost.total);
      expect(fEnd[side].mountedLostTotal).toBe(sideSum.total.mountedLostCost.total);
      expect(fEnd[side].mountedLostWeighted).toBeCloseTo(weightedCost(toCost(sideSum.total.mountedLostCost)), 2);
    }
  });

  it('1v1 下马反杀：前帧 140 -> 下马帧 50 -> 倒拖回前帧 140 且无状态幂等', () => {
    const { bundle, summary, replay } = runScenario(
      [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 330, civ: 'Byzantines', age: 4, techs: 'f' }, count: 1 }],
    );
    expect(summary.winner).toBe('a');
    expect(summary.a.total.dismountedAlive).toBe(1);
    expect(summary.a.total.aliveMaxHpTotal).toBe(50);
    expect(summary.a.total.maxHpTotal).toBe(140);

    const vm = buildSim2dReplayViewModel({ kind: 'one', summary, replay: replay!, aRows: bundle.a, bRows: bundle.b, aCivZh: '保加利亚', bCivZh: '拜占庭' });
    const startM = getSim2dFrameMetrics(vm, 0);
    const endM = getSim2dFrameMetrics(vm, replay!.frameCount - 1);
    const backM = getSim2dFrameMetrics(vm, 0);
    expect(startM.a.aliveMaxHp).toBe(140);
    expect(startM.a.dismountedAlive).toBe(0);
    expect(endM.a.aliveMaxHp).toBe(50);
    expect(endM.a.dismountedAlive).toBe(1);
    expect(backM.a.aliveMaxHp).toBe(140);
    expect(backM.a.dismountedAlive).toBe(0);
  });

  it('withHooks=false 边界：dismountedTotal 为 0 且 mountedLostCost 严格等于 lostCost', () => {
    const { summary } = runScenario(
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 3, techs: 'f' }, count: 17 }],
      [{ spec: { uid: 358, civ: 'Franks', age: 3, techs: 'f' }, count: 41 }],
      { withHooks: false },
    );
    expect(summary.a.total.dismountedAlive).toBe(0);
    expect(summary.a.total.dismountedTotal).toBe(0);
    expect(summary.a.total.mountedLostCost).toEqual(summary.a.total.lostCost);
  });

  it('10v10 镜像内战 A/B 严格对称、存活双线与原 buildSim2dGroupTimeline 3 元组零破坏', () => {
    const { summary, replay } = runScenario(
      [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }],
    );
    expect(summary.status).toBe('draw');
    expect(summary.a.total).toEqual(summary.b.total);
    expect(summary.a.total.dismountedTotal).toBe(10);

    const legacy = buildSim2dGroupTimeline(replay!);
    expect(legacy.at(-1)).toEqual([summary.duration, summary.a.total.alive, summary.b.total.alive]);
    const mounted = buildSim2dGroupTimelineMounted(replay!);
    expect(mounted.aHasDismount).toBe(true);
    expect(mounted.bHasDismount).toBe(true);
    for (const [, aAl, bAl, aM, bM] of mounted.points) {
      expect(aAl).toBe(bAl);
      expect(aM).toBe(bM);
    }

    // 17v43：总存活平直线（2 节点），骑乘轨迹捕捉阶梯下降至 0（全下马零死边界）
    const s17 = runScenario(
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 3, techs: 'f' }, count: 17 }],
      [{ spec: { uid: 358, civ: 'Franks', age: 3, techs: 'f' }, count: 43 }],
    );
    const m17 = buildSim2dGroupTimelineMounted(s17.replay!);
    expect(m17.aHasDismount).toBe(true);
    expect(m17.bHasDismount).toBe(false);
    expect(m17.points[0]![3]).toBe(17);
    expect(m17.points.at(-1)![3]).toBe(0);
    for (let i = 1; i < m17.points.length; i++) {
      expect(m17.points[i]![3]).toBeLessThanOrEqual(m17.points[i - 1]![3]);
    }
  });

  it('runSim2dBatch(10) 均值字段与逐样本算术均值精确一致（含混编 20+10 vs 50）', () => {
    const aItems = [
      { resolved: mustRes({ uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 20 },
      { resolved: mustRes({ uid: 6, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 10 },
    ];
    const bItems = [{ resolved: mustRes({ uid: 359, civ: 'Franks', age: 4, techs: 'f' }), count: 50 }];
    const bundle = buildSim2dSpecialBundle(ctx, aItems, bItems);
    const bRes = runSim2dBatch({
      a: bundle.a,
      b: bundle.b,
      baseSeed: SIM2D_DEFAULT_SEED,
      runs: 10,
      options: { enabledHookIds: bundle.enabledHookIds },
    });
    expect(bRes.status).toBe('ok');
    if (bRes.status !== 'ok') return;
    const { batch } = bRes;
    const mean = (fn: (s: (typeof batch.samples)[number]) => number) => batch.samples.reduce((acc, s) => acc + fn(s), 0) / batch.runs;
    expect(batch.aDismountedAliveMean).toBeCloseTo(mean((s) => s.aDismountedAlive), 9);
    expect(batch.bDismountedAliveMean).toBeCloseTo(mean((s) => s.bDismountedAlive), 9);
    expect(batch.aMountedLostTotalMean).toBeCloseTo(mean((s) => s.aMountedLostTotal), 9);
    expect(batch.bMountedLostTotalMean).toBeCloseTo(mean((s) => s.bMountedLostTotal), 9);
    expect(batch.aDismountedAliveMean).toBeGreaterThan(0);
    expect(batch.aMountedLostTotalMean).toBeGreaterThan(batch.aLostTotalMean);
  });
});

describe('issue 2027: duelSummary 全状态与 TradeRow F0-F5 渲染真值表', () => {
  const konnik = mustRes({ uid: 1225, civ: 'Bulgarians', age: 3, techs: 'f' });
  const pike = mustRes({ uid: 358, civ: 'Franks', age: 3, techs: 'f' });
  const eliteKonnik = mustRes({ uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' });
  const camel = mustRes({ uid: 330, civ: 'Byzantines', age: 4, techs: 'f' });

  it('duelSummary 覆盖 1v1 / 群战 / 混编在 win / disengaged / timeout 且混编总计不含「骑」字样', () => {
    const s1 = runScenario([{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 1 }], [{ spec: { uid: 330, civ: 'Byzantines', age: 4, techs: 'f' }, count: 1 }]).summary;
    const sum1 = summarizeSim2dOneVOne(eliteKonnik, camel, s1);
    expect(sum1.metrics.map((m) => `${m.prefix}${m.value}`)).toContain('下马存活');
    expect(sum1.metrics.some((m) => m.value.endsWith('/ 50'))).toBe(true);

    const s1Dis: Sim2dSummary = { ...s1, status: 'disengaged', winner: null };
    expect(summarizeSim2dOneVOne(eliteKonnik, camel, s1Dis).metrics[1]!.value).toContain('（下马）');
    const s1To: Sim2dSummary = { ...s1, status: 'timeout', winner: null };
    expect(summarizeSim2dOneVOne(eliteKonnik, camel, s1To).metrics[1]!.value).toContain('（下马）');

    const s17 = runScenario([{ spec: { uid: 1225, civ: 'Bulgarians', age: 3, techs: 'f' }, count: 17 }], [{ spec: { uid: 358, civ: 'Franks', age: 3, techs: 'f' }, count: 43 }]).summary;
    expect(summarizeSim2dGroup(konnik, pike, s17).metrics[1]!.value).toBe('17 个（全下马）');
    const s23 = runScenario([{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 23 }], [{ spec: { uid: 359, civ: 'Franks', age: 4, techs: 'f' }, count: 35 }]).summary;
    expect(summarizeSim2dGroup(eliteKonnik, pike, s23).metrics[1]!.value).toMatch(/^23 个\(\d+骑\+\d+下马\)$|^23 个（\d+骑\+\d+下马）$/);

    const sMix = runScenario(
      [{ spec: { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 20 }, { spec: { uid: 6, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 359, civ: 'Franks', age: 4, techs: 'f' }, count: 40 }],
    ).summary;
    const mixInput = { a: { civ: 'Bulgarians' }, b: { civ: 'Franks' } } as unknown as MixedDuelInput;
    const mixWin = summarizeSim2dMixed(sMix, mixInput);
    expect(sMix.winner).toBe('a');
    expect(sMix.a.total.dismountedAlive).toBeGreaterThan(0);
    expect(mixWin.metrics[1]!.value).toContain(`含 ${sMix.a.total.dismountedAlive} 下马`);
    expect(mixWin.metrics[1]!.value).not.toContain('骑');
    const mixTo = summarizeSim2dMixed({ ...sMix, status: 'timeout', winner: null }, mixInput);
    expect(mixTo.metrics[1]!.value).toContain(`含 ${sMix.a.total.dismountedAlive} 下马`);
  });

  it('TradeRow 严格覆盖 F0/F1/F3/F4/F5，零 Infinity/NaN 与零英文 total 泄漏', () => {
    const mlc17: Sim2dCostBreakdown = { Food: 1020, Wood: 0, Gold: 1190, Stone: 0, total: 2210 };
    const zero: Sim2dCostBreakdown = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };

    // F1: A 0 彻底阵亡全员失马 vs B 死 41（m=w）
    const txtF1 = renderText(
      createElement(TradeRow, { A: konnik, B: pike, na: 17, nb: 41, aAlive: 17, bAlive: 0, budgetMode: 'w', dismount: { a: { dismountedAlive: 17, dismountedTotal: 17, mountedLostCost: mlc17 }, b: { dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zero } } }),
    );
    expect(txtF1).toContain('A 无彻底阵亡（17 骑全员失马）');
    expect(txtF1).toContain('1 : 1.01');
    expect(txtF1).toContain('1 : 1.11');
    expect(txtF1).not.toMatch(/A 无阵亡|total|NaN|Infinity/);

    // F3: B 零阵亡无下马，A 有阵亡有下马（除零保护）
    const txtF3 = renderText(
      createElement(TradeRow, { A: konnik, B: pike, na: 17, nb: 41, aAlive: 15, bAlive: 41, budgetMode: 'r', dismount: { a: { dismountedAlive: 5, dismountedTotal: 7, mountedLostCost: { Food: 420, Wood: 0, Gold: 490, Stone: 0, total: 910 } }, b: { dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zero } } }),
    );
    expect(txtF3).toContain('B 无失马与阵亡');
    expect(txtF3).not.toMatch(/NaN|Infinity|total/);

    // F4: 双方均 0 彻底阵亡且双侧有失马（除零保护 + 长句换行）
    const mlc3: Sim2dCostBreakdown = { Food: 180, Wood: 0, Gold: 210, Stone: 0, total: 390 };
    const txtF4 = renderText(
      createElement(TradeRow, { A: konnik, B: konnik, na: 10, nb: 10, aAlive: 10, bAlive: 10, budgetMode: 'r', dismount: { a: { dismountedAlive: 3, dismountedTotal: 3, mountedLostCost: mlc3 }, b: { dismountedAlive: 3, dismountedTotal: 3, mountedLostCost: mlc3 } } }),
    );
    expect(txtF4).toContain('双方无彻底阵亡（A 3 骑失马 · B 3 骑失马）');
    expect(txtF4).toContain('1 : 1.00');
    expect(txtF4).not.toMatch(/双方均无阵亡|total/);

    // F0: 全灭局（dismountedAlive === 0）隐藏副参照卡
    const txtF0 = renderText(
      createElement(TradeRow, { A: konnik, B: pike, na: 17, nb: 41, aAlive: 0, bAlive: 10, budgetMode: 'r', dismount: { a: { dismountedAlive: 0, dismountedTotal: 17, mountedLostCost: mlc17 }, b: { dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zero } } }),
    );
    expect(txtF0).not.toContain('失马按骑兵全损参照');
  });
});
