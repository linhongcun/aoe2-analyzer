import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { runSim2d, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d';
import { OneVOne } from '../../src/features/duel/components/DuelOneVOneResult';
import { buildDuelBattleEnvView, buildSim2dEnvOptions } from '../../src/features/duel/logic/duelEnvView';
import { formatKeyClashText, keyClashSideLabels, resolveOneVOneKeyClash, type KeyClashEvidenceInput } from '../../src/features/duel/logic/duelOutcomeCopy';
import type { SideSpec } from '../../src/domain/duelState';
import { isUnavail, resolve, selectedTechsOf, type Resolved } from '../../src/features/duel/logic/duelSide';
import { summarizeSim2dOneVOne } from '../../src/features/duel/logic/duelSummary';
import { buildSim2dKiteSummary, deriveSim2dOpeningSummary, type DuelResolvedOutcome } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { SIM_CTX as ctx } from './helpers/coreContext';

type TechChoice = SideSpec['techs'];

const resolveSide = (uid: number, civ: string, age: number, techs: TechChoice): Resolved => {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`unavailable ${uid}/${civ}`);
  return r;
};

const runOneCase = (aSpec: [number, string, number, TechChoice], bSpec: [number, string, number, TechChoice], el: 'flat' | 'a' | 'b' = 'flat') => {
  const A = resolveSide(...aSpec);
  const B = resolveSide(...bSpec);
  const envView = buildDuelBattleEnvView({
    env: { elevation: el, terrain: 'open', staggered: 'none' }, isOneVOne: true,
    sideA: { civ: A.civ, age: A.age, techs: selectedTechsOf(A) },
    sideB: { civ: B.civ, age: B.age, techs: selectedTechsOf(B) },
  });
  const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: A, count: 1 }], [{ resolved: B, count: 1 }]);
  const res = runSim2d({
    a: bundle.a, b: bundle.b,
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}), ...buildSim2dEnvOptions(envView) },
  });
  if (res.status !== 'ok' || !res.replay) throw new Error('expected ok sim2d replay');
  return {
    A, B, envView, bundle, summary: res.summary, replay: res.replay,
    input: {
      mode: '1' as const, engineKind: 'sim2d' as const, summary: res.summary, replay: res.replay,
      aRow: bundle.a[0]!, bRow: bundle.b[0]!, activeSim2dMechs: bundle.activeMechs, aName: A.u.zh, bName: B.u.zh,
    },
  };
};

describe('1v1 终局关键交手短句判据、文案与无句防残留', () => {
  it('主例、互换、反问非必要正例、同名、长名及真零命中严格逐字匹配', () => {
    const main = runOneCase([569, 'Franks', 4, 'f'], [359, 'Japanese', 4, 'f']);
    const dMain = resolveOneVOneKeyClash(main.input)!;
    expect(dMain).toMatchObject({ winner: 'a', loser: 'b', winnerHits: 4, loserHits: 3, useCompactByLength: false });
    expect(formatKeyClashText(dMain, false)).toBe('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
    expect(formatKeyClashText(dMain, true)).toBe('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');

    const swapped = runOneCase([359, 'Japanese', 4, 'f'], [569, 'Franks', 4, 'f']);
    const dSwap = resolveOneVOneKeyClash(swapped.input)!;
    expect(dSwap).toMatchObject({ winner: 'b', loser: 'a', winnerHits: 4, loserHits: 3 });
    expect(formatKeyClashText(dSwap, false)).toBe('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');

    // 反问非必要条件：el=b 与 A 无科技下每击更高的长戟兵获胜，均正常输出中性短句
    const highGround = runOneCase([569, 'Franks', 4, 'f'], [359, 'Japanese', 4, 'f'], 'b');
    expect(highGround.summary.duration).toBeCloseTo(9.5, 4);
    expect(highGround.summary.b.total.hp).toBeCloseTo(3.75, 4);
    expect(formatKeyClashText(resolveOneVOneKeyClash(highGround.input)!, false)).toBe('终局 · 长戟兵第 5 击取胜，游侠命中 5 次。');

    const aNoTech = runOneCase([569, 'Franks', 4, []], [359, 'Japanese', 4, 'f']);
    expect(aNoTech.summary.duration).toBeCloseTo(9.5, 4);
    expect(aNoTech.summary.b.total.hp).toBeCloseTo(5, 4);
    expect(formatKeyClashText(resolveOneVOneKeyClash(aNoTech.input)!, false)).toBe('终局 · 长戟兵第 5 击取胜，游侠命中 5 次。');

    // 同名一律 A 方 / B 方
    const sameName = runOneCase([569, 'Franks', 4, 'f'], [569, 'Franks', 4, []]);
    const dSame = resolveOneVOneKeyClash(sameName.input)!;
    expect(formatKeyClashText(dSame, false)).toBe('终局 · A 方第 12 击取胜，B 方命中 12 次。');
    expect(formatKeyClashText(dSame, true)).toBe('终局 · A 方第 12 击取胜，B 方命中 12 次。');

    // 长名（7+7=14 > 8）：桌面全名，窄屏改用阵营代称
    const longPair = runOneCase([871, 'Magyars', 4, 'f'], [534, 'Celts', 4, 'f']);
    const dLong = resolveOneVOneKeyClash(longPair.input)!;
    expect(dLong.useCompactByLength).toBe(true);
    expect(formatKeyClashText(dLong, false)).toBe('终局 · 精锐靛蓝突袭者第 7 击取胜，精锐马扎尔骠骑命中 7 次。');
    expect(formatKeyClashText(dLong, true)).toBe('终局 · B 方第 7 击取胜，A 方命中 7 次。');
    expect(keyClashSideLabels({ ...dLong, useCompactByLength: false }, true)).toEqual({ winnerLabel: '精锐靛蓝突袭者', loserLabel: '精锐马扎尔骠骑' });

    // 8 字符边界不缩短，9 字符缩短
    expect(resolveOneVOneKeyClash({ ...main.input, aName: '甲乙丙丁', bName: '戊己庚辛' })?.useCompactByLength).toBe(false);
    expect(resolveOneVOneKeyClash({ ...main.input, aName: '甲乙丙丁戊', bName: '己庚辛壬' })?.useCompactByLength).toBe(true);

    // 真零命中（有 0 输出与满血证据）
    const zeroHit = runOneCase([531, 'Franks', 4, 'f'], [83, 'Franks', 1, []]);
    const dZero = resolveOneVOneKeyClash(zeroHit.input)!;
    expect(dZero).toMatchObject({ winner: 'a', loser: 'b', winnerHits: 3, loserHits: 0 });
    expect(formatKeyClashText(dZero, false)).toBe('终局 · 精锐掷斧兵第 3 击取胜，村民命中 0 次。');
  });

  it('非单挑、非 2D、缺值、多伤不明、矛盾零、错误身份、截断与无实战样本全部返回 null', () => {
    const base = runOneCase([569, 'Franks', 4, 'f'], [359, 'Japanese', 4, 'f']).input;
    const withRowA = (patch: Partial<typeof base.summary.a.rows[0]>) => ({
      ...base,
      summary: { ...base.summary, a: { ...base.summary.a, rows: [{ ...base.summary.a.rows[0]!, ...patch }] } },
    });
    const withRowB = (patch: Partial<typeof base.summary.b.rows[0]>) => ({
      ...base,
      summary: { ...base.summary, b: { ...base.summary.b, rows: [{ ...base.summary.b.rows[0]!, ...patch }] } },
    });
    const negCases: KeyClashEvidenceInput[] = [
      { ...base, mode: 'n' },
      { ...base, mode: 'r' },
      { ...base, mode: 'w' },
      { ...base, mode: 't' },
      { ...base, engineKind: 'analytic-fallback' },
      { ...base, engineKind: 'static-fallback' },
      { ...base, summary: undefined },
      { ...base, replay: undefined },
      { ...base, aRow: undefined },
      { ...base, bRow: undefined },
      { ...base, summary: { ...base.summary, status: 'draw', winner: 'draw' } },
      { ...base, summary: { ...base.summary, status: 'timeout', winner: null } },
      { ...base, summary: { ...base.summary, status: 'disengaged', winner: null } },
      { ...base, summary: { ...base.summary, stochasticRolls: 1 } },
      { ...base, summary: { ...base.summary, stochasticRolls: Number.NaN } },
      { ...base, summary: { ...base.summary, ticks: base.summary.ticks + 1 } },
      { ...base, activeSim2dMechs: new Set(['dismount']) },
      { ...base, aRow: { ...base.aRow, fighter: { ...base.aRow.fighter, projectiles: 2 } } },
      { ...base, aRow: { ...base.aRow, fighter: { ...base.aRow.fighter, accuracyMode: 'assume-hit' } } },
      { ...base, aRow: { ...base.aRow, fighter: { ...base.aRow.fighter, trample: { radius: 0.5, damage: 0.25 } } } },
      { ...base, aRow: { ...base.aRow, fighter: { ...base.aRow.fighter, ranged: true, rangedSplash: { radius: 0.5, damage: 0.5 } } } },
      { ...base, aRow: { ...base.aRow, fighter: { ...base.aRow.fighter, ranged: true, passThrough: { ratio: 0.5 } } } },
      { ...base, aRow: { ...base.aRow, fighter: { ...base.aRow.fighter, rof: 0.05 } } },
      { ...base, aRow: { ...base.aRow, special: { armorStrip: true } } },
      { ...base, summary: { ...base.summary, a: { ...base.summary.a, buildings: [] } }, aRow: { ...base.aRow, count: 2 } },
      // 缺值 / 非整数 / 出手与实中不一致 / 矛盾零
      withRowA({ shotsHit: Number.NaN }),
      withRowA({ shotsHit: 3.5 }),
      withRowA({ shotsFired: 5, shotsHit: 4 }),
      withRowA({ shotsHit: 0 }),
      withRowB({ shotsFired: 0, shotsHit: 0 }),
      withRowA({ strayHits: 1 }),
      withRowA({ friendlyFireDamage: 1 }),
      withRowA({ uid: 999 }),
      withRowA({ hasDismount: true }),
      withRowA({ damageDealt: 59 }),
      // 缺事件 / 多事件 / 错侧 / 间隔不等于 dt / 含模糊事件
      { ...base, replay: { ...base.replay, events: base.replay.events.filter((e) => e.kind !== 'row_depleted') } },
      { ...base, replay: { ...base.replay, events: base.replay.events.filter((e) => e.kind !== 'battle_end') } },
      { ...base, replay: { ...base.replay, events: [...base.replay.events, { kind: 'first_charge_hit', t: 0.5, side: 'a' }] } },
      { ...base, replay: { ...base.replay, events: base.replay.events.map((e) => e.kind === 'row_depleted' ? { ...e, side: 'a' as const } : e) } },
      { ...base, replay: { ...base.replay, events: base.replay.events.map((e) => e.kind === 'row_depleted' ? { ...e, t: 6.0 } : e) } },
      // 截断与末帧失配
      { ...base, replay: { ...base.replay, times: base.replay.times.slice(0, -1), frameCount: base.replay.frameCount - 1 } },
      { ...base, replay: { ...base.replay, rowHp: base.replay.rowHp.slice(0, -1) } },
      { ...base, replay: { ...base.replay, units: [{ ...base.replay.units[0]!, uid: 123 }, base.replay.units[1]!] } },
    ];
    for (let i = 0; i < negCases.length; i++) {
      expect(resolveOneVOneKeyClash(negCases[i]!), `case ${i}`).toBeNull();
    }

    // 下马实局与镜像平局均无短句
    const dismount = runOneCase([1227, 'Bulgarians', 4, 'f'], [330, 'Byzantines', 4, 'f']);
    expect(resolveOneVOneKeyClash(dismount.input)).toBeNull();
    const mirrorDraw = runOneCase([569, 'Franks', 4, 'f'], [569, 'Franks', 4, 'f']);
    expect(resolveOneVOneKeyClash(mirrorDraw.input)).toBeNull();
  });

  it('OneVOne SSR：有据渲染唯一静态短句且无焦点/播报属性，缺 rowInputs 或无据时零残留', () => {
    const main = runOneCase([569, 'Franks', 4, 'f'], [359, 'Japanese', 4, 'f']);
    const renderOne = (outcome: DuelResolvedOutcome) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1' }, createElement(OneVOne, {
        ctx, A: main.A, B: main.B, envView: main.envView, outcome,
      })));
    const validOutcome: DuelResolvedOutcome = {
      engineKind: 'sim2d', configSig: 'k1', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false,
      stickySummary: summarizeSim2dOneVOne(main.A, main.B, main.summary),
      sim2d: {
        summary: main.summary, replay: main.replay, activeSim2dMechs: main.bundle.activeMechs,
        rowInputs: { a: main.bundle.a, b: main.bundle.b },
        kiteSummary: buildSim2dKiteSummary(main.summary, main.bundle.a, main.bundle.b, main.replay),
        opening: deriveSim2dOpeningSummary(main.summary),
      },
    };
    const withCopy = renderOne(validOutcome);
    expect((withCopy.match(/data-t="duel-key-clash"/g) ?? []).length).toBe(1);
    expect(withCopy).toContain('has-key-clash');
    expect(withCopy.replace(/<[^>]+>/g, '')).toContain('终局 · 游侠第 4 击取胜，长戟兵命中 3 次。');
    expect(withCopy).toContain('class="duel-key-clash-stat is-a num nw">第 4 击</span>');
    expect(withCopy).toContain('class="duel-key-clash-stat is-b num nw">3 次</span>');
    expect(withCopy).not.toMatch(/data-t="duel-key-clash"[^>]*\b(tabindex|aria-live|role)=/i);
    // 仅近战接敌一项时，桌面与用时同排，不渲染多余副行
    expect(withCopy).not.toContain('duel-outcome-secondary');

    // 缺少 rowInputs（仅理论/不完整输入）时整段不挂载且不启用有句样式
    const withoutRows = renderOne({ ...validOutcome, sim2d: { ...validOutcome.sim2d!, rowInputs: undefined } });
    expect(withoutRows).not.toContain('data-t="duel-key-clash"');
    expect(withoutRows).not.toContain('has-key-clash');
    expect(withoutRows).toContain('duel-outcome-secondary');

    // 源码守卫：判定模块不硬编码兵种名、不解析中文问答
    const logicSrc = readFileSync('src/features/duel/logic/duelOutcomeCopy.ts', 'utf8');
    expect(logicSrc).not.toMatch(/游侠|长戟兵|为什么还是输了|duel-damage-answer/);
  });
});
