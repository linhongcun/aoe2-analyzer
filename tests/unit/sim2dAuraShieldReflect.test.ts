import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { collectDuelUnmodeled } from '../../src/domain/duelUnmodeled';
import { partitionDuelSpecialMechanisms } from '../../src/domain/duelUnmodeledPartition';
import { runSim2d, SIM2D_SIDE_SPECIAL_STRIDE, SIM2D_UNIT_SPECIAL_STRIDE, type Sim2dRowInput } from '../../src/domain/sim2d/index';
import { buildPeerDuelSpec, resolveUnitPeers } from '../../src/domain/unitPeers';
import { buildModeledMechanismView, collectUniqueHeroLimitNotices, resolveRowSpecialTelemetry } from '../../src/features/duel/logic/duelModeledCopy';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { alignEventFrame, buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';
import { byId, mustOk, mustRes } from './helpers/sim2dFixtures';
import { runMatch, specItem } from './sim2dFixtures';

const item = specItem;

function expectConservationAndMirror(aSpecs: Parameters<typeof runMatch>[0], bSpecs: Parameters<typeof runMatch>[1], label: string, extraOpts?: Parameters<typeof runMatch>[2]) {
  const [m1, m2] = [runMatch(aSpecs, bSpecs, extraOpts), runMatch(bSpecs, aSpecs, extraOpts)];
  const [ok1, ok2] = [mustOk(m1.res), mustOk(m2.res)];
  expect(() => structuredClone({ a: m1.bundle.a, b: m1.bundle.b, options: { enabledHookIds: m1.bundle.enabledHookIds } }), label).not.toThrow();
  expect([ok1.summary.duration, ok1.summary.a.total.alive, ok1.summary.b.total.alive], label).toEqual([ok2.summary.duration, ok2.summary.b.total.alive, ok2.summary.a.total.alive]);
  expect(ok1.summary.a.total.hp, `${label} a<->b hp`).toBeCloseTo(ok2.summary.b.total.hp, 6);
  expect(ok1.summary.b.total.hp, `${label} b<->a hp`).toBeCloseTo(ok2.summary.a.total.hp, 6);
  expect(ok1.summary.a.total.damageDealt, `${label} a<->b dmg`).toBeCloseTo(ok2.summary.b.total.damageDealt, 6);
  expect(ok1.summary.b.total.damageDealt, `${label} b<->a dmg`).toBeCloseTo(ok2.summary.a.total.damageDealt, 6);
  expect([ok1.summary.a.total.damageDealt >= 0, ok1.summary.b.total.damageDealt >= 0], `${label} non-neg`).toEqual([true, true]);
  return { ok1, m1 };
}

describe('sim2d 编队与英雄光环、铁浮屠近战格挡盾与契丹札甲反伤', () => {
  it.each([[7, 0], [8, 1], [15, 2], [22, 3], [29, 4]] as const)('莫纳斯帕编队阶梯 %i 人 -> +%i 攻', (count, wantBonus) => {
    const m = runMatch([item(1805, 'Georgians', count)], [item(569, 'Franks', 10)]);
    const ok = mustOk(m.res);
    expect([m.bundle.enabledHookIds.includes('formation-aura'), ok.summary.specialTelemetry!.a.formationPeakValue, ok.summary.specialTelemetry!.a.rows[0]!.formationPeakAllies]).toEqual([
      true, wantBonus, count - 1,
    ]);
  });

  it('莫纳斯帕 28v22 翻盘与混编骑士计数不加攻', () => {
    const on28 = mustOk(runMatch([item(1805, 'Georgians', 28)], [item(569, 'Franks', 22)]).res);
    const off28 = mustOk(runMatch([item(1805, 'Georgians', 28)], [item(569, 'Franks', 22)], { withHooks: false }).res);
    const mix = runMatch([item(1805, 'Georgians', 1), item(283, 'Georgians', 7)], [item(569, 'Franks', 8)]);
    const okMix = mustOk(mix.res);
    expect([
      on28.summary.winner, off28.summary.winner, mix.bundle.a[1]!.special?.formationAura,
      okMix.summary.specialTelemetry!.a.rows[0]!.formationPeakValue, okMix.summary.specialTelemetry!.a.rows[0]!.formationPeakAllies,
      okMix.summary.specialTelemetry!.a.rows[1]!.formationPeakValue,
    ]).toEqual(['a', 'b', undefined, 1, 7, 0]);
  });

  it('罗马百夫长/精锐百夫长：光环覆盖、不叠加、单兵不误显已失效与阵亡撤销', () => {
    const mixOn = runMatch([item(1793, 'Romans', 20), item(1792, 'Romans', 5)], [item(569, 'Franks', 25)]);
    const okOn = mustOk(mixOn.res);
    const okOff = mustOk(runMatch([item(1793, 'Romans', 20), item(1792, 'Romans', 5)], [item(569, 'Franks', 25)], { withHooks: false }).res);
    const telA = okOn.summary.specialTelemetry!.a;
    expect([
      telA.auraPeakCovered, telA.rows[1]!.auraPeakCovered, telA.rows[0]!.auraPeakCovered,
      telA.rows[0]!.chargeHits > 0, telA.rows[1]!.chargeHits > 0, telA.rows[0]!.chargeHits + telA.rows[1]!.chargeHits,
      okOn.summary.a.total.damageDealt > okOff.summary.a.total.damageDealt,
    ]).toEqual([20, 20, 0, true, true, telA.chargeHits, true]);

    expect(okOn.replay!.events.find((e) => e.kind === 'aura_source_lost' && e.side === 'a')).toBeDefined();
    const vm = buildSim2dReplayViewModel({ kind: 'mixed', summary: okOn.summary, replay: okOn.replay!, aRows: mixOn.bundle.a, bRows: mixOn.bundle.b, aCivZh: '罗马', bCivZh: '法兰克' });
    const lostMarker = vm.markers.find((m) => m.kind === 'aura-source-lost' && m.side === 'a')!;
    expect(getSim2dFrameMetrics(vm, lostMarker.frameIndex).a.specialPills.some((p) => p.label === '百夫长光环已失效' && p.tone === 'neutral')).toBe(true);

    const solo = runMatch([item(1792, 'Romans', 18)], [item(569, 'Franks', 22)]);
    const okSolo = mustOk(solo.res);
    const vmSolo = buildSim2dReplayViewModel({ kind: 'group', summary: okSolo.summary, replay: okSolo.replay!, aRows: solo.bundle.a, bRows: solo.bundle.b, aCivZh: '罗马', bCivZh: '法兰克' });
    expect([
      okSolo.summary.specialTelemetry!.a.auraPeakCovered, okSolo.summary.specialTelemetry!.a.auraLostAt,
      vmSolo.activeLegendMechs.includes('unit-aura'),
      getSim2dFrameMetrics(vmSolo, okSolo.replay!.frameCount - 1).a.specialPills.some((p) => p.key === 'unit-aura'),
    ]).toEqual([0, null, false, false]);

    const [baseLeg, cent, eCent, foe] = [
      mustRes({ uid: 1793, civ: 'Romans', age: 4, techs: 'f' }), mustRes({ uid: 1790, civ: 'Romans', age: 4, techs: 'f' }),
      mustRes({ uid: 1792, civ: 'Romans', age: 4, techs: 'f' }), mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }),
    ];
    const bEliteOnly = buildSim2dSpecialBundle(ctx, [{ resolved: baseLeg, count: 10 }, { resolved: eCent, count: 1 }], [{ resolved: foe, count: 12 }]);
    const bBoth = buildSim2dSpecialBundle(ctx, [{ resolved: baseLeg, count: 10 }, { resolved: eCent, count: 1 }, { resolved: cent, count: 1 }], [{ resolved: foe, count: 12 }]);
    expect([bEliteOnly.a[1]!.special!.unitAura!.speedMult, bBoth.a[2]!.special!.unitAura!.speedMult]).toEqual([1.15, 1.1]);
  });

  it('三国英雄（曹操/刘备/孙坚）覆盖与攻城器排除、下马透传 datClass', () => {
    const chariotMix = runMatch([item(1962, 'Shu', 15), item(1966, 'Shu', 1)], [item(569, 'Franks', 18)]);
    const okChariot = mustOk(chariotMix.res);
    const okSiege = mustOk(runMatch([item(548, 'Shu', 4), item(1966, 'Shu', 1)], [item(569, 'Franks', 10)]).res);
    const caoOn = mustOk(runMatch([item(1946, 'Wei', 15), item(1954, 'Wei', 1)], [item(569, 'Franks', 15)]).res);
    const sunOn = mustOk(runMatch([item(492, 'Wu', 20), item(1978, 'Wu', 1)], [item(569, 'Franks', 15)]).res);
    const konnikBundle = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 4 }], [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 4 }]);
    expect([
      chariotMix.bundle.a[0]!.datClass, okChariot.summary.specialTelemetry!.a.rows[1]!.auraPeakCovered,
      okChariot.summary.specialTelemetry!.a.rows[1]!.auraHealed > 0, okSiege.summary.specialTelemetry!.a.auraPeakCovered,
      caoOn.summary.specialTelemetry!.a.rows[1]!.auraPeakCovered, sunOn.summary.specialTelemetry!.a.rows[1]!.auraPeakCovered,
      konnikBundle.a[0]!.datClass, konnikBundle.a[0]!.special?.dismount?.datClass,
    ]).toEqual([12, 15, true, 0, 15, 20, 12, 6]);
  });

  it('蜀盘蛇阵（15 格跨行 +15% HP）：首帧满强化、散阵全帧不越界与 2 人 0.5% 精度', () => {
    const shuBundle = buildSim2dSpecialBundle(
      ctx,
      [
        { resolved: mustRes({ uid: 359, civ: 'Shu', age: 4, techs: 'f' }), count: 20 },
        { resolved: mustRes({ uid: 1961, civ: 'Shu', age: 4, techs: 'f' }), count: 15 },
        { resolved: mustRes({ uid: 1966, civ: 'Shu', age: 4, techs: 'f' }), count: 1 },
      ],
      [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 25 }],
    );
    const okShu = mustOk(runSim2d({ a: shuBundle.a, b: shuBundle.b, options: { enabledHookIds: shuBundle.enabledHookIds, formation: 'staggered', recordReplay: true } }));
    const telA = okShu.summary.specialTelemetry!.a;
    expect(telA.rows[0]!.formationPeakValue).toBeCloseTo(15, 4);
    expect(telA.rows[1]!.formationPeakValue).toBeCloseTo(15, 4);
    expect([telA.rows[0]!.formationPeakHpBonus, telA.rows[1]!.formationPeakHpBonus > 9, telA.rows[2]!.auraPeakCovered, telA.rows[2]!.auraHealed > 0]).toEqual([9, true, 35, true]);

    const vm = buildSim2dReplayViewModel({ kind: 'mixed', summary: okShu.summary, replay: okShu.replay!, aRows: shuBundle.a, bRows: shuBundle.b, aCivZh: '蜀', bCivZh: '法兰克' });
    expect(okShu.replay!.rowHp[0]!).toBeGreaterThan(20 * shuBundle.a[0]!.fighter.hp);
    for (let f = 0; f < okShu.replay!.frameCount; f++) {
      const m = getSim2dFrameMetrics(vm, f);
      expect(m.a.hp).toBeLessThanOrEqual(m.a.maxHp + 1e-6);
      for (const r of m.a.rows) expect(r.hp).toBeLessThanOrEqual(r.maxHp + 1e-6);
    }

    const twoHalb = mustOk(runMatch([item(359, 'Shu', 2)], [item(569, 'Franks', 2)]).res);
    expect(twoHalb.summary.specialTelemetry!.a.formationPeakValue).toBeCloseTo(0.5, 4);
    expect(twoHalb.replay!.sideSpecialFrames![11]).toBeCloseTo(0.5, 3);
  });

  it.each([[15, 0], [16, 1], [31, 2], [45, 3]] as const)('撒克逊盾墙阶梯 %i 人 -> +%i 甲', (count, wantArmor) => {
    const ok = mustOk(runMatch([item(567, 'Saxons', count)], [item(569, 'Franks', 10)]).res);
    expect(ok.summary.specialTelemetry!.a.formationPeakValue).toBe(wantArmor);
  });

  it('撒克逊跨行满层 +3/+3 与奥布奇剥甲共存', () => {
    const saxMix = mustOk(runMatch([item(567, 'Saxons', 25), item(2706, 'Saxons', 20)], [item(569, 'Franks', 22)]).res);
    const vsObuch = mustOk(runMatch([item(567, 'Saxons', 20)], [item(1703, 'Poles', 20)]).res);
    expect([
      saxMix.summary.specialTelemetry!.a.rows[0]!.formationPeakValue, saxMix.summary.specialTelemetry!.a.rows[1]!.formationPeakValue,
      vsObuch.summary.specialTelemetry!.a.formationPeakValue >= 1, vsObuch.summary.specialTelemetry!.a.maxArmorStrippedReceived > 0,
    ]).toEqual([3, 3, true, true]);
  });

  it('女真铁浮屠近战格挡盾：归 0、不耗蓄力槽、拦截 chargeBlast/践踏、免疫远程/飞斧与 30s 回充', () => {
    const okCoust = mustOk(runMatch([item(1910, 'Jurchens', 10)], [item(1657, 'Burgundians', 10)]).res);
    const breakEv = okCoust.replay!.events.find((e) => e.kind === 'first_melee_shield_break' && e.side === 'a')!;
    const breakFrame = alignEventFrame(okCoust.replay!.times, breakEv.t);
    expect([
      okCoust.summary.specialTelemetry!.a.meleeShieldBlocks >= 10, okCoust.summary.specialTelemetry!.b.chargeHits >= 10,
      okCoust.replay!.sideSpecialFrames![breakFrame * 2 * SIM2D_SIDE_SPECIAL_STRIDE + 13]! >= 1,
      okCoust.replay!.unitSpecialFrames![1], SIM2D_UNIT_SPECIAL_STRIDE,
    ]).toEqual([true, true, true, 1, 5]);
    expect(okCoust.replay!.times[breakFrame]).toBeCloseTo(breakEv.t, 6);

    const vsUrumi = mustOk(runMatch([item(359, 'Jurchens', 4), item(1910, 'Jurchens', 6)], [item(1737, 'Dravidians', 6)]).res);
    expect(vsUrumi.summary.specialTelemetry!.a.rows[1]!.meleeShieldBlocks).toBeGreaterThan(0);

    for (const [rangedUid, civ] of [[492, 'Britons'], [281, 'Franks']] as const) {
      expect(mustOk(runMatch([item(1910, 'Jurchens', 8)], [item(rangedUid, civ, 8)]).res).summary.specialTelemetry!.a.meleeShieldBlocks, `vs ${rangedUid}`).toBe(0);
    }
    const longFight = mustOk(runMatch([item(1910, 'Jurchens', 1)], [{ spec: { uid: 93, civ: 'Franks', age: 1, techs: 'c' }, count: 1 }]).res);
    const vsTeuton = mustOk(runMatch([item(1910, 'Jurchens', 4)], [item(554, 'Teutons', 4)]).res);
    expect([longFight.summary.specialTelemetry!.a.meleeShieldBlocks >= 1, vsTeuton.summary.specialTelemetry!.a.meleeShieldBlocks >= 4]).toEqual([true, true]);
  });

  it('契丹札甲近战反伤：25% 无视护甲反伤、内战零递归、远程 0 反伤与致死同归于尽', () => {
    const okMix = mustOk(runMatch([item(358, 'Khitans', 20), item(6, 'Khitans', 20)], [item(569, 'Franks', 25)]).res);
    const telA = okMix.summary.specialTelemetry!.a;
    expect([telA.rows[0]!.meleeReflectionHits > 0, telA.rows[1]!.meleeReflectionHits > 0]).toEqual([true, true]);
    expect(telA.rows[0]!.meleeReflectionDamage + telA.rows[1]!.meleeReflectionDamage).toBeCloseTo(telA.meleeReflectionDamage, 6);
    expect(okMix.summary.a.total.damageDealt).toBeCloseTo(okMix.summary.b.total.maxHpTotal - okMix.summary.b.total.hp, 5);
    expect(okMix.summary.b.total.damageDealt).toBeCloseTo(okMix.summary.a.total.maxHpTotal - okMix.summary.a.total.hp, 5);

    const { ok1 } = expectConservationAndMirror([item(1922, 'Khitans', 10)], [item(1922, 'Khitans', 10)], 'khitan-mirror');
    expect([ok1.summary.winner, ok1.summary.specialTelemetry!.a.meleeReflectionHits > 0, ok1.summary.specialTelemetry!.b.meleeReflectionHits > 0]).toEqual(['draw', true, true]);

    for (const [rangedUid, civ] of [[492, 'Britons'], [281, 'Franks']] as const) {
      const rMatch = runMatch([item(6, 'Khitans', 10)], [item(rangedUid, civ, 10)]);
      const okR = mustOk(rMatch.res);
      const vm = buildSim2dReplayViewModel({ kind: 'group', summary: okR.summary, replay: okR.replay!, aRows: rMatch.bundle.a, bRows: rMatch.bundle.b, aCivZh: '契丹', bCivZh: '不列颠' });
      expect([okR.summary.specialTelemetry!.a.meleeReflectionHits, vm.activeLegendMechs.includes('melee-reflection')], `vs ${rangedUid}`).toEqual([0, false]);
    }

    const baseUnit = mustRes({ uid: 567, civ: 'Khitans', age: 4, techs: 'f' });
    const rowA: Sim2dRowInput = { uid: 567, count: 1, datClass: 6, fighter: { ...baseUnit.F, hp: 1, attack: { 近战: 10 }, armor: { 近战: 6, 穿刺: 6 } } };
    const rowB: Sim2dRowInput = { uid: 567, count: 1, datClass: 6, fighter: { ...baseUnit.F, hp: 4, attack: { 近战: 1 }, armor: { 近战: 6, 穿刺: 6 }, rof: 10 }, special: { meleeReflection: { ratio: 0.25 } } };
    const mutual = mustOk(runSim2d({ a: [rowA], b: [rowB], options: { enabledHookIds: ['melee-reflection'] } }));
    expect(mutual.summary.winner).toBe('draw');
    expect(mutual.summary.b.total.damageDealt).toBeCloseTo(1, 6);
  });

  it('全机制镜像对称、唯一英雄默认 1v1（unitPeers）与绿卡文案/唯一英雄超配提示', () => {
    expectConservationAndMirror([item(1805, 'Georgians', 16)], [item(1910, 'Jurchens', 16)], 'monaspa-vs-iron-pagoda');
    expectConservationAndMirror([item(567, 'Saxons', 18)], [item(359, 'Shu', 18)], 'saxon-vs-shu');

    for (const heroId of [1954, 1966, 1978]) {
      const peers = resolveUnitPeers(byId[heroId]!, CORE.units, { unitById: CORE.unitById })!;
      const spec = buildPeerDuelSpec(peers.columns[0]!, peers.columns[1]!, CORE.unitById)!;
      expect([spec.mode, spec.budget, spec.href.includes('m=1'), spec.href.includes('bud=')], `hero ${heroId}`).toEqual(['1', null, true, false]);
    }
    const palPeers = resolveUnitPeers(byId[569]!, CORE.units, { unitById: CORE.unitById })!;
    const palSpec = buildPeerDuelSpec(palPeers.columns[0]!, palPeers.columns[1]!, CORE.unitById, 'Franks')!;
    expect([palSpec.mode, palSpec.budget]).toEqual(['r', 3000]);

    const notices3 = collectUniqueHeroLimitNotices([{ side: 'a', badge: 'A1', unit: byId[1954]!, civ: 'Wei', age: 4, selectedTechs: [], rowIndex: 0, count: 3 }]);
    expect([
      collectUniqueHeroLimitNotices([{ side: 'a', badge: 'A1', unit: byId[1954]!, civ: 'Wei', age: 4, selectedTechs: [], rowIndex: 0, count: 1 }]),
      notices3.length, notices3[0]!.text.includes('全局限造 1 名'), notices3[0]!.text.includes('同源光环严格不叠加'),
    ]).toEqual([[], 1, true, true]);

    const soloMon = collectDuelUnmodeled([
      { side: 'a', badge: 'A', unit: byId[1805]!, civ: 'Georgians', age: 4, selectedTechs: [], rowIndex: 0, count: 1 },
      { side: 'b', badge: 'B', unit: byId[569]!, civ: 'Franks', age: 4, selectedTechs: [], rowIndex: 0, count: 1 },
    ]);
    const part = partitionDuelSpecialMechanisms(soloMon, { engineMode: 'sim2d', activeSim2dMechs: new Set(['formation-aura', 'regen']) });
    const formMech = part.modeled[0]!.mechanisms.find((m) => m.sim2dMechId === 'formation-aura')!;
    const view = buildModeledMechanismView(part.modeled[0]!, formMech, [], resolveRowSpecialTelemetry(undefined, 0));
    expect([view.active, view.pillLabel, view.detail.includes('触发 0 次')]).toEqual([false, '编队加攻 · 莫纳斯帕 · 未触发', true]);
  });
});
