/**
 * issue 2586：一键地形 / 建筑摆位敏感度雷达纯领域与 switchSeq 竞态单测。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import {
  buildRadarScenarioPlan,
  canStartRadarScan,
  computeRadarHighlight,
  evaluateRadarRow,
  extractChokepointDeferredNotes,
  formatRadarDeltaPp,
  radarConfigsEqual,
  summarizeRadarChanges,
  type RadarScenarioSpec,
  type RadarTargetConfig,
} from '../../src/domain/duelRadar';
import { runSim2d, SIM2D_DEFAULT_SEED, type Sim2dSummary } from '../../src/domain/sim2d';
import { buildDuelBattleEnvView, buildSim2dEnvOptions } from '../../src/features/duel/logic/duelEnvView';
import { isUnavail, resolve, selectedTechsOf } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';

const flatOpen: RadarTargetConfig = {
  env: { elevation: 'flat', terrain: 'open', staggered: 'none' },
  bldgPosA: [],
  bldgPosB: [],
};

describe('issue 2586 duelRadar: 情景清单、基准去重、临界精度与无显著变化守卫', () => {
  it('准入严格限制群战/混编 + sim2d + win/draw', () => {
    const okSum = { status: 'win' as const, a: {} as Sim2dSummary['a'], b: {} as Sim2dSummary['b'] };
    expect(canStartRadarScan({ mode: '1', engineKind: 'sim2d', summary: okSum })).toEqual({ allowed: false, reason: 'mode-unsupported' });
    expect(canStartRadarScan({ mode: 'n', engineKind: 'analytic-fallback', summary: okSum })).toEqual({ allowed: false, reason: 'not-sim2d' });
    expect(canStartRadarScan({ mode: 'mix', engineKind: 'sim2d', summary: { ...okSum, status: 'timeout' } })).toEqual({ allowed: false, reason: 'incomplete' });
    expect(canStartRadarScan({ mode: 'mix', engineKind: 'sim2d', summary: { ...okSum, status: 'disengaged' } })).toEqual({ allowed: false, reason: 'incomplete' });
    expect(canStartRadarScan({ mode: 'w', engineKind: 'sim2d', summary: okSum }).allowed).toBe(true);
    expect(canStartRadarScan({ mode: 'mix', engineKind: 'sim2d', summary: { ...okSum, status: 'draw' } }).allowed).toBe(true);
  });

  it('构建 6/9/12 情景并精确去重基准行（优先标准环境行）', () => {
    const p6 = buildRadarScenarioPlan(flatOpen, false);
    expect(p6.scenarios).toHaveLength(6);
    expect(p6.originRow).toBeNull();
    expect(p6.baselineRowId).toBe('std-flat');

    const p9: RadarTargetConfig = { env: flatOpen.env, bldgPosA: ['front'], bldgPosB: [] };
    const plan9 = buildRadarScenarioPlan(p9, true);
    expect(plan9.scenarios).toHaveLength(9);
    expect(plan9.originRow).toBeNull();
    expect(plan9.baselineRowId).toBe('std-flat');
    expect(plan9.scenarios.find((s) => s.id === 'bldg-a-front')?.sameAsBaseline).toBe(true);

    const p12: RadarTargetConfig = { env: { elevation: 'a', terrain: 'chokepoint', staggered: 'a' }, bldgPosA: ['middle', 'front'], bldgPosB: ['front', 'rear'] };
    const plan12 = buildRadarScenarioPlan(p12, true);
    expect(plan12.scenarios).toHaveLength(12);
    expect(plan12.originRow?.id).toBe('baseline-origin');
    expect(plan12.baselineRowId).toBe('baseline-origin');
    expect(plan12.scenarios.every((s) => !s.isBaseline)).toBe(true);
  });

  it('临界精度守卫直接判定 Math.abs(deltaPp) < 15 且绝不误伤反转行', () => {
    expect(formatRadarDeltaPp(0)).toBe('0.0 pp');
    expect(formatRadarDeltaPp(-0.033)).toBe('0.0 pp');
    expect(formatRadarDeltaPp(15)).toBe('+15.0 pp');
    expect(formatRadarDeltaPp(14.999)).toBe('+14.999 pp');
    expect(formatRadarDeltaPp(-14.999)).toBe('-14.999 pp');
    expect(formatRadarDeltaPp(14.9999)).toBe('<+15 pp');
    expect(formatRadarDeltaPp(-14.9999)).toBe('>-15 pp');
    expect(formatRadarDeltaPp(59.904)).toBe('+59.9 pp');

    expect(computeRadarHighlight('b', 'a', 59.904)).toBe('reversal');
    expect(computeRadarHighlight('b', 'a', 2.0)).toBe('reversal');
    expect(computeRadarHighlight('a', 'a', 15.0)).toBe('delta15');
    expect(computeRadarHighlight('draw', 'a', 16.2)).toBe('delta15');
    expect(computeRadarHighlight('a', 'a', 14.999)).toBe('none');
  });

  it('无显著变化结论排除基准与 sameAsBaseline 重复行', () => {
    const mkSpec = (id: string, isBaseline: boolean, sameAsBaseline: boolean): RadarScenarioSpec => ({
      id, group: 'env', label: id, detail: id, targetConfig: flatOpen, isOriginOnly: false, isBaseline, sameAsBaseline,
    });
    const fakeSum = (hpA: number, hpB: number): Sim2dSummary => ({
      engine: 'sim2d-v1', seed: 1, dt: 0.05, ticks: 1, status: 'win', winner: 'a', duration: 1,
      a: { rows: [], total: { initial: 10, spawned: 0, lost: 0, alive: 10, hp: hpA, maxHpTotal: 100, lostCost: { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 }, damageDealt: 0, hasDismount: false, dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 }, aliveMaxHpTotal: 100, friendlyFireDamage: 0, friendlyFireKills: 0 }, kite: { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null } },
      b: { rows: [], total: { initial: 10, spawned: 0, lost: 0, alive: 10, hp: hpB, maxHpTotal: 100, lostCost: { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 }, damageDealt: 0, hasDismount: false, dismountedAlive: 0, dismountedTotal: 0, mountedLostCost: { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 }, aliveMaxHpTotal: 100, friendlyFireDamage: 0, friendlyFireKills: 0 }, kite: { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null } },
      keyTimes: { firstFireAt: null, firstFireSide: null, firstFireAtA: null, firstFireAtB: null, returnFireAt: null, returnFireSide: null, meleeContactAt: null, disengagedAt: null },
      stochasticRolls: 0, opening: null, computeMs: 0,
    });
    const onlyBase = [
      evaluateRadarRow(mkSpec('std-flat', true, false), fakeSum(80, 20), 'a', 60),
      evaluateRadarRow(mkSpec('bldg-a-front', false, true), fakeSum(80, 20), 'a', 60),
    ];
    expect(summarizeRadarChanges(onlyBase).comparableNonBaseCount).toBe(0);
    expect(summarizeRadarChanges(onlyBase).showNoSignificantNote).toBe(false);

    const withOther = [...onlyBase, evaluateRadarRow(mkSpec('std-el-a', false, false), fakeSum(85, 18), 'a', 60)];
    expect(summarizeRadarChanges(withOther).comparableNonBaseCount).toBe(1);
    expect(summarizeRadarChanges(withOther).showNoSignificantNote).toBe(true);
  });

  it('平地基线重算格鲁吉亚莫纳斯帕 A 高地时保留文明 elevationModifiers 并精确产出反转', () => {
    const a = resolve(ctx, CORE.unitById, { uid: 1805, civ: 'Georgians', age: 4, ageSet: true, techs: 'f' }, 1805);
    const b = resolve(ctx, CORE.unitById, { uid: 207, civ: 'Hindustanis', age: 4, ageSet: true, techs: 'f' }, 207);
    if (isUnavail(a) || isUnavail(b)) throw new Error('expected valid units');
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: a, count: 36 }], [{ resolved: b, count: 33 }]);

    const runWithEl = (el: 'flat' | 'a', recordReplay: boolean) => {
      const envView = buildDuelBattleEnvView({
        env: { elevation: el, terrain: 'open', staggered: 'none' },
        isOneVOne: false,
        sideA: { civ: a.civ, age: a.age, techs: selectedTechsOf(a) },
        sideB: { civ: b.civ, age: b.age, techs: selectedTechsOf(b) },
      });
      const out = runSim2d({
        a: bundle.a,
        b: bundle.b,
        options: {
          seed: SIM2D_DEFAULT_SEED,
          recordReplay,
          ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
          ...buildSim2dEnvOptions(envView),
        },
      });
      if (out.status !== 'ok') throw new Error('expected ok');
      return out.summary;
    };

    const flatSum = runWithEl('flat', false);
    const highSum = runWithEl('a', false);
    const highReplaySum = runWithEl('a', true);
    expect(flatSum.winner).toBe('b');
    expect(highSum.winner).toBe('a');
    expect(highSum.a.total.alive).toBe(20);
    expect(highReplaySum.a.total.hp).toBe(highSum.a.total.hp);
  });

  it('extractChokepointDeferredNotes 仅在实算发生顺延时产出文案', () => {
    const mkBld = (deferred?: boolean) => ({
      buildingIndex: 0, bid: 82, name: '城堡', placement: 'front' as const, alive: true, hp: 100, maxHp: 100,
      cost: { Food: 0, Wood: 0, Gold: 0, Stone: 650, total: 650 }, lostCost: { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 },
      damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0,
      garrisonInitial: 0, garrisonEjected: 0, relicCount: 0, ...(deferred ? { chokepointDeferred: true } : {}),
    });
    expect(extractChokepointDeferredNotes({ a: { buildings: [mkBld(false)] } as unknown as Sim2dSummary['a'], b: {} as Sim2dSummary['b'] })).toEqual([]);
    const notes = extractChokepointDeferredNotes({ a: { buildings: [mkBld(true)] } as unknown as Sim2dSummary['a'], b: {} as Sim2dSummary['b'] });
    expect(notes).toHaveLength(1);
    expect(notes[0]?.message).toBe('A方阵前城堡在窄口挡住近战通道，已顺延至近战后方。配置仍为阵前抗伤。');
  });

  it('switchSeqRef 前置取号：Y 准备期点回同参 X′ 下，迟到 Y 成功与迟到 Y 失败均被丢弃（R2 P1-1 回归）', async () => {
    const createController = () => {
      let seq = 0;
      let currentRowId = 'std-flat';
      let url = 'flat';
      let lastCommitted: RadarTargetConfig = { env: flatOpen.env, bldgPosA: ['front'], bldgPosB: [] };
      let switchingRowId: string | null = null;
      let switchError: string | null = null;
      let focus = '';
      let autoPlayNonce = 0;

      const switchTo = (rowId: string, target: RadarTargetConfig, focusMode: 'replay' | 'baseline' = 'replay') => {
        const req = ++seq;
        switchingRowId = null;
        switchError = null;
        if (radarConfigsEqual(target, lastCommitted)) {
          currentRowId = rowId;
          autoPlayNonce++;
          focus = focusMode;
          return null;
        }
        switchingRowId = rowId;
        let resolveP!: (v: { ok: boolean }) => void;
        const p = new Promise<{ ok: boolean }>((resolve) => {
          resolveP = resolve;
        });
        return {
          req,
          finish: async (ok: boolean) => {
            resolveP({ ok });
            const res = await p;
            if (seq !== req) return;
            if (!res.ok) {
              switchError = '回放未完成，已保留上一局。';
            } else {
              lastCommitted = target;
              currentRowId = rowId;
              url = `${target.env.elevation}`;
              autoPlayNonce++;
              focus = focusMode;
            }
            if (seq === req) switchingRowId = null;
          },
        };
      };
      return {
        switchTo,
        state: () => ({ currentRowId, url, switchingRowId, switchError, focus, autoPlayNonce }),
      };
    };

    const targetX: RadarTargetConfig = { env: flatOpen.env, bldgPosA: ['front'], bldgPosB: [] };
    const targetY: RadarTargetConfig = { env: { elevation: 'a', terrain: 'open', staggered: 'none' }, bldgPosA: ['front'], bldgPosB: [] };

    // 迟到 Y 成功
    const c1 = createController();
    const jobY1 = c1.switchTo('std-el-a', targetY)!;
    c1.switchTo('bldg-a-front', targetX); // 同参重复行 X′
    await jobY1.finish(true);
    expect(c1.state()).toEqual({ currentRowId: 'bldg-a-front', url: 'flat', switchingRowId: null, switchError: null, focus: 'replay', autoPlayNonce: 1 });

    // 迟到 Y 失败
    const c2 = createController();
    const jobY2 = c2.switchTo('std-el-a', targetY)!;
    c2.switchTo('std-flat', targetX, 'baseline'); // 重选 X 恢复基准
    await jobY2.finish(false);
    expect(c2.state()).toEqual({ currentRowId: 'std-flat', url: 'flat', switchingRowId: null, switchError: null, focus: 'baseline', autoPlayNonce: 1 });
  });
});
