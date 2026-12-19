import { createElement } from 'react';
import { create } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { costSum } from '../../src/domain/duel';
import type { SideSpec } from '../../src/domain/duelState';
import type { MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { runSim2dBatch, SIM2D_DEFAULT_SEED, type Sim2dCostBreakdown, type Sim2dSummary } from '../../src/domain/sim2d/index';
import { weightedCost, weightedTradeRatio } from '../../src/domain/weightedCost';
import { TradeRow } from '../../src/features/duel/components/DuelTradeAndBudget';
import {
  effectiveOneMaxHp, formatMixedDismountTag, formatMountedCompactTag, formatMountedLong, formatMountedShort,
  formatShareGroupAlive, formatShareMixedAlive, formatZeroDeadDismountPhrase, mountedAliveOf, toCost,
} from '../../src/features/duel/logic/dismountFormat';
import { summarizeSim2dGroup, summarizeSim2dMixed, summarizeSim2dOneVOne } from '../../src/features/duel/logic/duelSummary';
import { buildSim2dGroupTimeline, buildSim2dGroupTimelineMounted } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { costText, CostView } from '../../src/shared/ui/art';
import { ctx } from './helpers';
import { mustOk, mustRes, runSpecialItems } from './helpers/sim2dFixtures';

const runScenario = (aList: readonly { spec: SideSpec; count: number }[], bList: readonly { spec: SideSpec; count: number }[], opts: { seed?: number; withHooks?: boolean; recordReplay?: boolean } = {}) => {
  const aItems = aList.map((x) => ({ resolved: mustRes(x.spec), count: x.count }));
  const bItems = bList.map((x) => ({ resolved: mustRes(x.spec), count: x.count }));
  const { bundle, res } = runSpecialItems(aItems, bItems, opts);
  const ok = mustOk(res);
  return { aItems, bItems, bundle, summary: ok.summary, replay: ok.replay };
};

const renderText = (node: ReturnType<typeof createElement>): string => {
  const walk = (x: unknown): string =>
    x == null || typeof x === 'boolean' ? '' : typeof x === 'string' || typeof x === 'number' ? String(x) : Array.isArray(x) ? x.map(walk).join('') : typeof x === 'object' && 'children' in x ? walk((x as { children?: unknown }).children) : '';
  return walk(create(node).toJSON());
};

const sp = (uid: number, civ: string, age: number, count: number, techs: 'f' | 'c' = 'f') => ({ spec: { uid, civ, age, techs } as SideSpec, count });

describe('toCost 4 键投影与 dismountFormat 纯函数', () => {
  it('toCost 仅保留非零 4 键且格式化辅助严格区分单兵/混编/1v1', () => {
    const mlc: Sim2dCostBreakdown = { Food: 1020, Wood: 0, Gold: 1190, Stone: 0, total: 2210 };
    const foe: Sim2dCostBreakdown = { Food: 1435, Wood: 1025, Gold: 0, Stone: 0, total: 2460 };
    const [pA, pB] = [toCost(mlc), toCost(foe)];
    const wt = weightedTradeRatio(pA, pB);
    expect([
      Object.keys(pA).sort(), Object.keys(pA).includes('total'), costSum(pA), costSum(pB),
      wt.aRaw, wt.bRaw, wt.aWeighted, wt.bWeighted,
      /total/i.test(costText(pA)), /total/i.test(renderText(createElement(CostView, { c: pA }))),
      mountedAliveOf(17, 17), formatMountedLong(23, 20), formatMountedShort(19, 17),
      formatMountedCompactTag(17, 17), formatMountedCompactTag(23, 20),
      formatMixedDismountTag(17), formatMixedDismountTag(17, true),
      effectiveOneMaxHp(50, 140, 1), effectiveOneMaxHp(0, 140, 0), effectiveOneMaxHp(0, 140, 1),
      formatShareGroupAlive(17, 0), formatShareGroupAlive(17, 17), formatShareGroupAlive(23, 20),
      formatShareMixedAlive(30, 30, 0), formatShareMixedAlive(30, 30, 17),
      formatZeroDeadDismountPhrase(17, 17), formatZeroDeadDismountPhrase(16, 23),
    ]).toEqual([
      ['Food', 'Gold'], false, mlc.total, foe.total, 2210, 2460, 2329, 2357.5, false, false,
      0, '3 骑乘 + 20 下马', '2 骑 + 17 下马', '全下马', '3骑+20下马', '含 17 下马', '含17下马',
      50, 140, 140, 17, '17（全下马）', '23（3骑+20下马）', '30 / 30', '30/30（含17下马）', '17 骑全员失马', '16 骑失马',
    ]);
    expect(wt.rawRatio!).toBeCloseTo(2460 / 2210, 6);
    expect(wt.weightedRatio!).toBeCloseTo(2357.5 / 2329, 6);
  });
});

describe('领域守恒不变式 I1-I4、逐帧同源、镜像对称、批跑均值与 UI 渲染', () => {
  const cases = [
    { name: '17v41 全员失马零死', kind: 'group' as const, a: [sp(1225, 'Bulgarians', 3, 17)], b: [sp(358, 'Franks', 3, 41)] },
    { name: '23v50 有死全员失马', kind: 'group' as const, a: [sp(1227, 'Bulgarians', 4, 23)], b: [sp(359, 'Franks', 4, 50)] },
    { name: '23v35 部分失马零死', kind: 'group' as const, a: [sp(1227, 'Bulgarians', 4, 23)], b: [sp(359, 'Franks', 4, 35)] },
    { name: '21v52 全灭局', kind: 'group' as const, a: [sp(1227, 'Bulgarians', 4, 21)], b: [sp(359, 'Japanese', 4, 52)] },
    { name: '1v1 下马反杀 46/50', kind: 'one' as const, a: [sp(1227, 'Bulgarians', 4, 1)], b: [sp(330, 'Byzantines', 4, 1)] },
    { name: '混编 20+10 vs 40', kind: 'mixed' as const, a: [sp(1227, 'Bulgarians', 4, 20), sp(6, 'Bulgarians', 4, 10)], b: [sp(359, 'Franks', 4, 40)] },
    { name: '混编 20+10 vs 50（有死有下马）', kind: 'mixed' as const, a: [sp(1227, 'Bulgarians', 4, 20), sp(6, 'Bulgarians', 4, 10)], b: [sp(359, 'Franks', 4, 50)] },
    { name: '百科直达 23v22', kind: 'group' as const, a: [sp(1225, 'Bulgarians', 3, 23, 'c')], b: [sp(38, 'Bulgarians', 3, 22, 'c')] },
    { name: '营垒版 1254', kind: 'group' as const, a: [sp(1254, 'Bulgarians', 3, 17)], b: [sp(358, 'Franks', 3, 41)] },
    { name: '营垒版精锐 1255', kind: 'group' as const, a: [sp(1255, 'Bulgarians', 4, 23)], b: [sp(359, 'Franks', 4, 50)] },
    { name: '单形态 1252 不触发', kind: 'group' as const, a: [sp(1252, 'Bulgarians', 3, 10)], b: [sp(358, 'Franks', 3, 10)] },
    { name: '非下马对照 17v27', kind: 'group' as const, a: [sp(569, 'Franks', 4, 17, 'c')], b: [sp(359, 'Bulgarians', 4, 27, 'c')] },
  ];

  it.each(cases)('守恒式 I1-I4 与末帧 frameMetrics === summary：$name', ({ kind, a, b }) => {
    const { bundle, summary, replay } = runScenario(a, b);
    const vm = buildSim2dReplayViewModel({ kind, summary, replay: replay!, aRows: bundle.a, bRows: bundle.b, aCivZh: 'A', bCivZh: 'B' });
    const [f0, fEnd] = [getSim2dFrameMetrics(vm, 0), getSim2dFrameMetrics(vm, replay!.frameCount - 1)];
    for (const side of ['a', 'b'] as const) {
      const sideSum = summary[side];
      const rowsIn = side === 'a' ? bundle.a : bundle.b;
      expect([f0[side].dismountedAlive, f0[side].dismountedTotal, f0[side].aliveMaxHp]).toEqual([0, 0, sideSum.total.maxHpTotal]);
      for (let i = 0; i < sideSum.rows.length; i++) {
        const [r, inp, frRow] = [sideSum.rows[i]!, rowsIn[i]!, fEnd[side].rows[i]!];
        const mountedAlive = r.alive - r.dismountedAlive;
        expect([mountedAlive >= 0, mountedAlive + r.dismountedAlive + r.lost, r.lost, r.alive === 0 ? r.aliveMaxHpTotal === 0 : r.aliveMaxHpTotal > 0, frRow.dismountedAlive, frRow.dismountedTotal, frRow.mountedAlive]).toEqual([
          true, r.initial, Math.max(0, r.initial - r.alive), true, r.dismountedAlive, r.dismountedTotal, mountedAlive,
        ]);
        if (r.hasDismount) {
          expect(r.dismountedTotal).toBe(r.dismountedAlive + r.lost);
          expect(r.mountedLostCost.total).toBeCloseTo(r.dismountedTotal * costSum(inp.fighter.cost), 6);
        } else {
          expect([r.dismountedAlive, r.dismountedTotal, r.mountedLostCost]).toEqual([0, 0, r.lostCost]);
        }
      }
      expect([
        sideSum.total.dismountedTotal, fEnd[side].alive, fEnd[side].dead, fEnd[side].hp, fEnd[side].dismountedAlive,
        fEnd[side].dismountedTotal, fEnd[side].aliveMaxHp, fEnd[side].lostTotal, fEnd[side].mountedLostTotal,
      ]).toEqual([
        summary.specialTelemetry?.[side].dismountCount ?? 0, sideSum.total.alive, sideSum.total.lost, sideSum.total.hp, sideSum.total.dismountedAlive,
        sideSum.total.dismountedTotal, sideSum.total.aliveMaxHpTotal, sideSum.total.lostCost.total, sideSum.total.mountedLostCost.total,
      ]);
      expect(fEnd[side].mountedLostWeighted).toBeCloseTo(weightedCost(toCost(sideSum.total.mountedLostCost)), 2);
    }
  });

  it('1v1 下马反杀幂等倒拖、withHooks=false、10v10 镜像双线与 runSim2dBatch(10) 均值精确一致', () => {
    const s1 = runScenario([sp(1227, 'Bulgarians', 4, 1)], [sp(330, 'Byzantines', 4, 1)]);
    const vm1 = buildSim2dReplayViewModel({ kind: 'one', summary: s1.summary, replay: s1.replay!, aRows: s1.bundle.a, bRows: s1.bundle.b, aCivZh: '保加利亚', bCivZh: '拜占庭' });
    const [m0, mEnd, mBack] = [getSim2dFrameMetrics(vm1, 0), getSim2dFrameMetrics(vm1, s1.replay!.frameCount - 1), getSim2dFrameMetrics(vm1, 0)];
    const noHook = runScenario([sp(1225, 'Bulgarians', 3, 17)], [sp(358, 'Franks', 3, 41)], { withHooks: false }).summary;
    const mir = runScenario([sp(1227, 'Bulgarians', 4, 10)], [sp(1227, 'Bulgarians', 4, 10)]);
    const mounted = buildSim2dGroupTimelineMounted(mir.replay!);
    const m17 = buildSim2dGroupTimelineMounted(runScenario([sp(1225, 'Bulgarians', 3, 17)], [sp(358, 'Franks', 3, 43)]).replay!);
    expect([
      s1.summary.winner, s1.summary.a.total.dismountedAlive, s1.summary.a.total.aliveMaxHpTotal, s1.summary.a.total.maxHpTotal,
      m0.a.aliveMaxHp, m0.a.dismountedAlive, mEnd.a.aliveMaxHp, mEnd.a.dismountedAlive, mBack.a.aliveMaxHp, mBack.a.dismountedAlive,
      noHook.a.total.dismountedAlive, noHook.a.total.dismountedTotal, noHook.a.total.mountedLostCost,
      mir.summary.status, mir.summary.a.total, mir.summary.a.total.dismountedTotal,
      buildSim2dGroupTimeline(mir.replay!).at(-1), mounted.aHasDismount, mounted.bHasDismount,
      mounted.points.every(([, aAl, bAl, aM, bM]) => aAl === bAl && aM === bM),
      m17.aHasDismount, m17.bHasDismount, m17.points[0]![3], m17.points.at(-1)![3],
      m17.points.slice(1).every((pt, i) => pt[3] <= m17.points[i]![3]),
    ]).toEqual([
      'a', 1, 50, 140, 140, 0, 50, 1, 140, 0, 0, 0, noHook.a.total.lostCost,
      'draw', mir.summary.b.total, 10, [mir.summary.duration, mir.summary.a.total.alive, mir.summary.b.total.alive], true, true, true,
      true, false, 17, 0, true,
    ]);

    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 20 }, { resolved: mustRes({ uid: 6, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 10 }], [{ resolved: mustRes({ uid: 359, civ: 'Franks', age: 4, techs: 'f' }), count: 50 }]);
    const bRes = runSim2dBatch({ a: bundle.a, b: bundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 10, options: { enabledHookIds: bundle.enabledHookIds } });
    expect(bRes.status).toBe('ok');
    if (bRes.status !== 'ok') return;
    const { batch } = bRes;
    const mean = (fn: (s: (typeof batch.samples)[number]) => number) => batch.samples.reduce((acc, s) => acc + fn(s), 0) / batch.runs;
    expect(batch.aDismountedAliveMean).toBeCloseTo(mean((s) => s.aDismountedAlive), 9);
    expect(batch.bDismountedAliveMean).toBeCloseTo(mean((s) => s.bDismountedAlive), 9);
    expect(batch.aMountedLostTotalMean).toBeCloseTo(mean((s) => s.aMountedLostTotal), 9);
    expect(batch.bMountedLostTotalMean).toBeCloseTo(mean((s) => s.bMountedLostTotal), 9);
    expect([batch.aDismountedAliveMean > 0, batch.aMountedLostTotalMean > batch.aLostTotalMean]).toEqual([true, true]);
  });

  it('duelSummary 全状态与 TradeRow F0/F1/F3/F4 渲染真值表', () => {
    const [konnik, pike, eliteKonnik, camel] = [
      mustRes({ uid: 1225, civ: 'Bulgarians', age: 3, techs: 'f' }), mustRes({ uid: 358, civ: 'Franks', age: 3, techs: 'f' }),
      mustRes({ uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }), mustRes({ uid: 330, civ: 'Byzantines', age: 4, techs: 'f' }),
    ];
    const s1 = runScenario([sp(1227, 'Bulgarians', 4, 1)], [sp(330, 'Byzantines', 4, 1)]).summary;
    const sum1 = summarizeSim2dOneVOne(eliteKonnik, camel, s1);
    const s17 = runScenario([sp(1225, 'Bulgarians', 3, 17)], [sp(358, 'Franks', 3, 43)]).summary;
    const s23 = runScenario([sp(1227, 'Bulgarians', 4, 23)], [sp(359, 'Franks', 4, 35)]).summary;
    const sMix = runScenario([sp(1227, 'Bulgarians', 4, 20), sp(6, 'Bulgarians', 4, 10)], [sp(359, 'Franks', 4, 40)]).summary;
    const mixInput = { a: { civ: 'Bulgarians' }, b: { civ: 'Franks' } } as unknown as MixedDuelInput;
    const mixWin = summarizeSim2dMixed(sMix, mixInput);
    const mixTo = summarizeSim2dMixed({ ...sMix, status: 'timeout', winner: null } as Sim2dSummary, mixInput);
    expect([
      sum1.metrics.map((m) => `${m.prefix}${m.value}`).includes('下马存活'), sum1.metrics.some((m) => m.value.endsWith('/ 50')),
      summarizeSim2dOneVOne(eliteKonnik, camel, { ...s1, status: 'disengaged', winner: null }).metrics[1]!.value.includes('（下马）'),
      summarizeSim2dOneVOne(eliteKonnik, camel, { ...s1, status: 'timeout', winner: null }).metrics[1]!.value.includes('（下马）'),
      summarizeSim2dGroup(konnik, pike, s17).metrics[1]!.value,
      /^23 个[（(]\d+骑\+\d+下马[）)]$/.test(summarizeSim2dGroup(eliteKonnik, pike, s23).metrics[1]!.value),
      sMix.winner, sMix.a.total.dismountedAlive > 0,
      mixWin.metrics[1]!.value.includes(`含 ${sMix.a.total.dismountedAlive} 下马`), mixWin.metrics[1]!.value.includes('骑'),
      mixTo.metrics[1]!.value.includes(`含 ${sMix.a.total.dismountedAlive} 下马`),
    ]).toEqual([true, true, true, true, '17 个（全下马）', true, 'a', true, true, false, true]);

    const mlc17: Sim2dCostBreakdown = { Food: 1020, Wood: 0, Gold: 1190, Stone: 0, total: 2210 };
    const mlc3: Sim2dCostBreakdown = { Food: 180, Wood: 0, Gold: 210, Stone: 0, total: 390 };
    const zero: Sim2dCostBreakdown = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
    const txtF1 = renderText(createElement(TradeRow, { A: konnik, B: pike, na: 17, nb: 41, aAlive: 17, bAlive: 0, budgetMode: 'w', dismount: { a: { dismountedAlive: 17, dismountedTotal: 17, mountedLostCost: mlc17 }, b: { dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zero } } }));
    const txtF3 = renderText(createElement(TradeRow, { A: konnik, B: pike, na: 17, nb: 41, aAlive: 15, bAlive: 41, budgetMode: 'r', dismount: { a: { dismountedAlive: 5, dismountedTotal: 7, mountedLostCost: { Food: 420, Wood: 0, Gold: 490, Stone: 0, total: 910 } }, b: { dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zero } } }));
    const txtF4 = renderText(createElement(TradeRow, { A: konnik, B: konnik, na: 10, nb: 10, aAlive: 10, bAlive: 10, budgetMode: 'r', dismount: { a: { dismountedAlive: 3, dismountedTotal: 3, mountedLostCost: mlc3 }, b: { dismountedAlive: 3, dismountedTotal: 3, mountedLostCost: mlc3 } } }));
    const txtF0 = renderText(createElement(TradeRow, { A: konnik, B: pike, na: 17, nb: 41, aAlive: 0, bAlive: 10, budgetMode: 'r', dismount: { a: { dismountedAlive: 0, dismountedTotal: 17, mountedLostCost: mlc17 }, b: { dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: zero } } }));
    expect([
      txtF1.includes('A 无彻底阵亡（17 骑全员失马）'), txtF1.includes('1 : 1.01'), txtF1.includes('1 : 1.11'), /A 无阵亡|total|NaN|Infinity/.test(txtF1),
      txtF3.includes('B 无失马与阵亡'), /NaN|Infinity|total/.test(txtF3),
      txtF4.includes('双方无彻底阵亡（A 3 骑失马 · B 3 骑失马）'), txtF4.includes('1 : 1.00'), /双方均无阵亡|total/.test(txtF4),
      txtF0.includes('失马按骑兵全损参照'),
    ]).toEqual([true, true, true, false, true, false, true, true, false, false]);
  });
});
