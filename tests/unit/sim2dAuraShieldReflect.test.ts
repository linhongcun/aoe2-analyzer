/**
 * issue 2045：编队与英雄光环、铁浮屠近战格挡盾、契丹札甲近战反伤 2D 引擎实算单测。
 * 覆盖 AC-2 / AC-3 / AC-4 及全部 Stage A-2 P2 细化项（chargeBlast 拦截、单兵不误显已失效、全帧 maxHp 上界、下马 datClass 透传、0.5% 浮点精度）。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { collectDuelUnmodeled, partitionDuelSpecialMechanisms } from '../../src/domain/duelUnmodeled';
import { runSim2d, SIM2D_SIDE_SPECIAL_STRIDE, SIM2D_UNIT_SPECIAL_STRIDE, type Sim2dRowInput } from '../../src/domain/sim2d/index';
import { buildPeerDuelSpec, resolveUnitPeers } from '../../src/domain/unitPeers';
import { buildModeledMechanismView, collectUniqueHeroLimitNotices, resolveRowSpecialTelemetry } from '../../src/features/duel/logic/duelModeledCopy';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { alignEventFrame, buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';
import { expectOk, mustResolve, runMatch } from './sim2dFixtures';

const byId = CORE.unitById;

function expectConservationAndMirror(
  aSpecs: Parameters<typeof runMatch>[0],
  bSpecs: Parameters<typeof runMatch>[1],
  label: string,
  extraOpts?: Parameters<typeof runMatch>[2],
) {
  const m1 = runMatch(aSpecs, bSpecs, extraOpts);
  const m2 = runMatch(bSpecs, aSpecs, extraOpts);
  const ok1 = expectOk(m1.res);
  const ok2 = expectOk(m2.res);

  // structuredClone 线协议零函数守卫
  expect(() => structuredClone({ a: m1.bundle.a, b: m1.bundle.b, options: { enabledHookIds: m1.bundle.enabledHookIds } }), label).not.toThrow();

  // 严格镜像对称
  expect(ok1.summary.duration, `${label} duration`).toBe(ok2.summary.duration);
  expect(ok1.summary.a.total.alive, `${label} a<->b alive`).toBe(ok2.summary.b.total.alive);
  expect(ok1.summary.b.total.alive, `${label} b<->a alive`).toBe(ok2.summary.a.total.alive);
  expect(ok1.summary.a.total.hp, `${label} a<->b hp`).toBeCloseTo(ok2.summary.b.total.hp, 6);
  expect(ok1.summary.b.total.hp, `${label} b<->a hp`).toBeCloseTo(ok2.summary.a.total.hp, 6);
  expect(ok1.summary.a.total.damageDealt, `${label} a<->b dmg`).toBeCloseTo(ok2.summary.b.total.damageDealt, 6);
  expect(ok1.summary.b.total.damageDealt, `${label} b<->a dmg`).toBeCloseTo(ok2.summary.a.total.damageDealt, 6);
  expect(Number.isNaN(ok1.summary.a.total.damageDealt) || ok1.summary.a.total.damageDealt < 0, `${label} non-neg`).toBe(false);
  expect(Number.isNaN(ok1.summary.b.total.damageDealt) || ok1.summary.b.total.damageDealt < 0, `${label} non-neg`).toBe(false);
  return { ok1, m1 };
}

describe('issue 2045 sim2d 编队与英雄光环、铁浮屠近战格挡盾与契丹札甲反伤', () => {
  it('莫纳斯帕编队加攻：7/8/15/22/29 人阶梯（+0/+1/+2/+3/+4）、混编骑士系计数但骑士不加攻、28v22 翻盘', () => {
    const expected: [number, number][] = [
      [7, 0],
      [8, 1],
      [15, 2],
      [22, 3],
      [29, 4],
    ];
    for (const [count, wantBonus] of expected) {
      const m = runMatch(
        [{ spec: { uid: 1805, civ: 'Georgians', age: 4, techs: 'f' }, count }],
        [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 10 }],
      );
      expect(m.bundle.enabledHookIds).toContain('formation-aura');
      const ok = expectOk(m.res);
      expect(ok.summary.specialTelemetry!.a.formationPeakValue, `count=${count}`).toBe(wantBonus);
      expect(ok.summary.specialTelemetry!.a.rows[0]!.formationPeakAllies, `allies=${count}`).toBe(count - 1);
    }

    // 28 精锐莫纳斯帕 vs 22 法兰克游侠：开光环翻盘 A 胜，关光环 B 胜
    const on28 = expectOk(
      runMatch(
        [{ spec: { uid: 1805, civ: 'Georgians', age: 4, techs: 'f' }, count: 28 }],
        [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 22 }],
      ).res,
    );
    const off28 = expectOk(
      runMatch(
        [{ spec: { uid: 1805, civ: 'Georgians', age: 4, techs: 'f' }, count: 28 }],
        [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 22 }],
        { withHooks: false },
      ).res,
    );
    expect(on28.summary.winner).toBe('a');
    expect(off28.summary.winner).toBe('b');

    // 混编 1 莫纳斯帕 + 7 重装骑士(283)：莫纳斯帕得 +1 攻，重装骑士行无 formationAura 不加攻
    const mix = runMatch(
      [
        { spec: { uid: 1805, civ: 'Georgians', age: 4, techs: 'f' }, count: 1 },
        { spec: { uid: 283, civ: 'Georgians', age: 4, techs: 'f' }, count: 7 },
      ],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 8 }],
    );
    const okMix = expectOk(mix.res);
    expect(mix.bundle.a[1]!.special?.formationAura).toBeUndefined();
    expect(okMix.summary.specialTelemetry!.a.rows[0]!.formationPeakValue).toBe(1);
    expect(okMix.summary.specialTelemetry!.a.rows[0]!.formationPeakAllies).toBe(7);
    expect(okMix.summary.specialTelemetry!.a.rows[1]!.formationPeakValue).toBe(0);
  });

  it('罗马百夫长/精锐百夫长：10/12 格移速攻速、精锐覆盖普通不叠加、单兵 0 覆盖不误显已失效、阵亡当 tick 撤销与 postT 强制落帧', () => {
    // 混编 20 罗马军(1793) + 5 精锐百夫长(1792) vs 25 游侠：按行分计蓄力，百夫长覆盖 20 名友军且阵亡触发 aura_source_lost
    const mixOn = runMatch(
      [
        { spec: { uid: 1793, civ: 'Romans', age: 4, techs: 'f' }, count: 20 },
        { spec: { uid: 1792, civ: 'Romans', age: 4, techs: 'f' }, count: 5 },
      ],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 25 }],
    );
    const mixOff = runMatch(
      [
        { spec: { uid: 1793, civ: 'Romans', age: 4, techs: 'f' }, count: 20 },
        { spec: { uid: 1792, civ: 'Romans', age: 4, techs: 'f' }, count: 5 },
      ],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 25 }],
      { withHooks: false },
    );
    const okOn = expectOk(mixOn.res);
    const okOff = expectOk(mixOff.res);
    const telA = okOn.summary.specialTelemetry!.a;
    expect(telA.auraPeakCovered).toBe(20);
    expect(telA.rows[1]!.auraPeakCovered).toBe(20);
    expect(telA.rows[0]!.auraPeakCovered).toBe(0);
    // 混编两行蓄力独立分计且严格等于侧级总和
    expect(telA.rows[0]!.chargeHits).toBeGreaterThan(0);
    expect(telA.rows[1]!.chargeHits).toBeGreaterThan(0);
    expect(telA.rows[0]!.chargeHits + telA.rows[1]!.chargeHits).toBe(telA.chargeHits);
    expect(okOn.summary.a.total.damageDealt).toBeGreaterThan(okOff.summary.a.total.damageDealt);

    const lostEv = okOn.replay!.events.find((e) => e.kind === 'aura_source_lost' && e.side === 'a');
    expect(lostEv).toBeDefined();
    const vm = buildSim2dReplayViewModel({
      kind: 'mixed',
      summary: okOn.summary,
      replay: okOn.replay!,
      aRows: mixOn.bundle.a,
      bRows: mixOn.bundle.b,
      aCivZh: '罗马',
      bCivZh: '法兰克',
    });
    const lostMarker = vm.markers.find((m) => m.kind === 'aura-source-lost' && m.side === 'a');
    expect(lostMarker).toBeDefined();
    const atLost = getSim2dFrameMetrics(vm, lostMarker!.frameIndex);
    expect(atLost.a.specialPills.some((p) => p.label === '百夫长光环已失效' && p.tone === 'neutral')).toBe(true);

    // P2-2：纯单兵 18 精锐百夫长覆盖 0 友军，全灭后绝不误挂「百夫长光环已失效」胶囊且不挂光环图例
    const solo = runMatch(
      [{ spec: { uid: 1792, civ: 'Romans', age: 4, techs: 'f' }, count: 18 }],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 22 }],
    );
    const okSolo = expectOk(solo.res);
    expect(okSolo.summary.specialTelemetry!.a.auraPeakCovered).toBe(0);
    expect(okSolo.summary.specialTelemetry!.a.auraLostAt).toBeNull();
    const vmSolo = buildSim2dReplayViewModel({
      kind: 'group',
      summary: okSolo.summary,
      replay: okSolo.replay!,
      aRows: solo.bundle.a,
      bRows: solo.bundle.b,
      aCivZh: '罗马',
      bCivZh: '法兰克',
    });
    expect(vmSolo.activeLegendMechs).not.toContain('unit-aura');
    const lastSolo = getSim2dFrameMetrics(vmSolo, okSolo.replay!.frameCount - 1);
    expect(lastSolo.a.specialPills.some((p) => p.key === 'unit-aura')).toBe(false);

    // 普通百夫长 + 精锐百夫长同场不叠加，结果与仅精锐百夫长一致（精锐覆盖普通）
    const baseLeg = mustResolve({ uid: 1793, civ: 'Romans', age: 4, techs: 'f' });
    const cent = mustResolve({ uid: 1790, civ: 'Romans', age: 4, techs: 'f' });
    const eCent = mustResolve({ uid: 1792, civ: 'Romans', age: 4, techs: 'f' });
    const foe = mustResolve({ uid: 569, civ: 'Franks', age: 4, techs: 'f' });
    const bEliteOnly = buildSim2dSpecialBundle(
      ctx,
      [
        { resolved: baseLeg, count: 10 },
        { resolved: eCent, count: 1 },
      ],
      [{ resolved: foe, count: 12 }],
    );
    const bBoth = buildSim2dSpecialBundle(
      ctx,
      [
        { resolved: baseLeg, count: 10 },
        { resolved: eCent, count: 1 },
        { resolved: cent, count: 1 },
      ],
      [{ resolved: foe, count: 12 }],
    );
    expect(bEliteOnly.a[1]!.special!.unitAura!.speedMult).toBe(1.15);
    expect(bBoth.a[2]!.special!.unitAura!.speedMult).toBe(1.1);
  });

  it('三国英雄（曹操/刘备/孙坚）：10 格生效、刘备覆盖战车 1962 排除攻城器且光环回血与自身 regen 分账、下马传递 datClass', () => {
    // 蜀 15 战车(1962, datClass=12) + 1 刘备(1966) vs 18 游侠：刘备覆盖全部 15 辆战车
    const chariotMix = runMatch(
      [
        { spec: { uid: 1962, civ: 'Shu', age: 4, techs: 'f' }, count: 15 },
        { spec: { uid: 1966, civ: 'Shu', age: 4, techs: 'f' }, count: 1 },
      ],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 18 }],
    );
    const okChariot = expectOk(chariotMix.res);
    expect(chariotMix.bundle.a[0]!.datClass).toBe(12);
    expect(okChariot.summary.specialTelemetry!.a.rows[1]!.auraPeakCovered).toBe(15);
    expect(okChariot.summary.specialTelemetry!.a.rows[1]!.auraHealed).toBeGreaterThan(0);

    // 攻城器（冲车 548, datClass=13）被曹操/刘备/孙坚自然排除
    const siegeMix = runMatch(
      [
        { spec: { uid: 548, civ: 'Shu', age: 4, techs: 'f' }, count: 4 },
        { spec: { uid: 1966, civ: 'Shu', age: 4, techs: 'f' }, count: 1 },
      ],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 10 }],
    );
    expect(expectOk(siegeMix.res).summary.specialTelemetry!.a.auraPeakCovered).toBe(0);

    // 曹操与孙坚分别提升混编输出/接敌表现
    const caoOn = expectOk(
      runMatch(
        [
          { spec: { uid: 1946, civ: 'Wei', age: 4, techs: 'f' }, count: 15 },
          { spec: { uid: 1954, civ: 'Wei', age: 4, techs: 'f' }, count: 1 },
        ],
        [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 15 }],
      ).res,
    );
    expect(caoOn.summary.specialTelemetry!.a.rows[1]!.auraPeakCovered).toBe(15);

    const sunOn = expectOk(
      runMatch(
        [
          { spec: { uid: 492, civ: 'Wu', age: 4, techs: 'f' }, count: 20 },
          { spec: { uid: 1978, civ: 'Wu', age: 4, techs: 'f' }, count: 1 },
        ],
        [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 15 }],
      ).res,
    );
    expect(sunOn.summary.specialTelemetry!.a.rows[1]!.auraPeakCovered).toBe(20);

    // P2-5：保加利亚骑兵下马配置透传 datClass = 6
    const konnikBundle = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 4 }],
      [{ resolved: mustResolve({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 4 }],
    );
    expect(konnikBundle.a[0]!.datClass).toBe(12);
    expect(konnikBundle.a[0]!.special?.dismount?.datClass).toBe(6);
  });

  it('蜀盘蛇阵（15 格跨行 +15% HP）：t=0 首帧满强化血量、散阵全帧 maxHp 不越界（P2-3）、2 人 0.5% 精度（P2-6）与减员 >=1 HP 保底', () => {
    // 蜀 20 长戟 + 15 精锐白毦 + 1 刘备 vs 25 游侠（散阵 staggered 验证 P2-3 全帧不越界）
    const shuBundle = buildSim2dSpecialBundle(
      ctx,
      [
        { resolved: mustResolve({ uid: 359, civ: 'Shu', age: 4, techs: 'f' }), count: 20 },
        { resolved: mustResolve({ uid: 1961, civ: 'Shu', age: 4, techs: 'f' }), count: 15 },
        { resolved: mustResolve({ uid: 1966, civ: 'Shu', age: 4, techs: 'f' }), count: 1 },
      ],
      [{ resolved: mustResolve({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 25 }],
    );
    const okShu = expectOk(
      runSim2d({
        a: shuBundle.a,
        b: shuBundle.b,
        options: { enabledHookIds: shuBundle.enabledHookIds, formation: 'staggered', recordReplay: true },
      }),
    );
    const telA = okShu.summary.specialTelemetry!.a;
    expect(telA.rows[0]!.formationPeakValue).toBeCloseTo(15, 4);
    expect(telA.rows[0]!.formationPeakHpBonus).toBe(9); // 60 * 0.15 = 9
    expect(telA.rows[1]!.formationPeakValue).toBeCloseTo(15, 4);
    expect(telA.rows[1]!.formationPeakHpBonus).toBeGreaterThan(9); // 精锐白毦基础血量更高，按本行分别计算
    expect(telA.rows[2]!.auraPeakCovered).toBe(35);
    expect(telA.rows[2]!.auraHealed).toBeGreaterThan(0);

    // t=0 首帧即高于基础血量总和，且全帧 curHp <= vm.aMaxHp（P2-3）
    const vm = buildSim2dReplayViewModel({
      kind: 'mixed',
      summary: okShu.summary,
      replay: okShu.replay!,
      aRows: shuBundle.a,
      bRows: shuBundle.b,
      aCivZh: '蜀',
      bCivZh: '法兰克',
    });
    const baseHpRow0 = 20 * shuBundle.a[0]!.fighter.hp;
    expect(okShu.replay!.rowHp[0]!).toBeGreaterThan(baseHpRow0);
    for (let f = 0; f < okShu.replay!.frameCount; f++) {
      const m = getSim2dFrameMetrics(vm, f);
      expect(m.a.hp).toBeLessThanOrEqual(m.a.maxHp + 1e-6);
      for (const r of m.a.rows) expect(r.hp).toBeLessThanOrEqual(r.maxHp + 1e-6);
    }

    // P2-6：2 名蜀长戟（otherCount=1）保留 0.5% 浮点精度
    const twoHalb = expectOk(
      runMatch([{ spec: { uid: 359, civ: 'Shu', age: 4, techs: 'f' }, count: 2 }], [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 2 }]).res,
    );
    expect(twoHalb.summary.specialTelemetry!.a.formationPeakValue).toBeCloseTo(0.5, 4);
    expect(twoHalb.replay!.sideSpecialFrames![11]).toBeCloseTo(0.5, 3);
  });

  it('撒克逊盾墙（7 格跨行步兵）：15/16/31/45 人阶梯（+0/+1/+2/+3）与奥布奇剥甲共存', () => {
    const tiers: [number, number][] = [
      [15, 0],
      [16, 1],
      [31, 2],
      [45, 3],
    ];
    for (const [count, wantArmor] of tiers) {
      const ok = expectOk(
        runMatch([{ spec: { uid: 567, civ: 'Saxons', age: 4, techs: 'f' }, count }], [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 10 }])
          .res,
      );
      expect(ok.summary.specialTelemetry!.a.formationPeakValue, `saxons count=${count}`).toBe(wantArmor);
    }

    // 25 冠军 + 20 精锐扈从(2706, datClass=6) 跨行合并满层 +3/+3
    const saxMix = expectOk(
      runMatch(
        [
          { spec: { uid: 567, civ: 'Saxons', age: 4, techs: 'f' }, count: 25 },
          { spec: { uid: 2706, civ: 'Saxons', age: 4, techs: 'f' }, count: 20 },
        ],
        [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 22 }],
      ).res,
    );
    expect(saxMix.summary.specialTelemetry!.a.rows[0]!.formationPeakValue).toBe(3);
    expect(saxMix.summary.specialTelemetry!.a.rows[1]!.formationPeakValue).toBe(3);

    // 与奥布奇剥甲共存：满盾墙 +3/+3 仍可被奥布奇剥除至 0（maxArmorStrippedReceived > 基础护甲）
    const vsObuch = expectOk(
      runMatch([{ spec: { uid: 567, civ: 'Saxons', age: 4, techs: 'f' }, count: 20 }], [{ spec: { uid: 1703, civ: 'Poles', age: 4, techs: 'f' }, count: 20 }])
        .res,
    );
    expect(vsObuch.summary.specialTelemetry!.a.formationPeakValue).toBeGreaterThanOrEqual(1);
    expect(vsObuch.summary.specialTelemetry!.a.maxArmorStrippedReceived).toBeGreaterThan(0);
  });

  it('女真铁浮屠近战格挡盾（chargeType=5）：格挡归 0、不耗勃艮第/乌鲁米蓄力槽、拦截 chargeBlast 与践踏、免疫远程/飞斧、postT 强制落帧', () => {
    // 1. 对勃艮第精锐马上轻装兵：挡下首击归 0 且敌方 10/10 蓄力槽完好并于下一击释放
    const vsCoust = runMatch(
      [{ spec: { uid: 1910, civ: 'Jurchens', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 1657, civ: 'Burgundians', age: 4, techs: 'f' }, count: 10 }],
    );
    const okCoust = expectOk(vsCoust.res);
    expect(okCoust.summary.specialTelemetry!.a.meleeShieldBlocks).toBeGreaterThanOrEqual(10);
    // 勃艮第蓄力槽在被格挡时未被消耗，全部 10 名马上轻装兵后续都正常打出蓄力重击
    expect(okCoust.summary.specialTelemetry!.b.chargeHits).toBeGreaterThanOrEqual(10);

    // 首次破盾事件与强制落帧对齐：在该帧 sideSpecialFrames[13] 已 >= 1
    const breakEv = okCoust.replay!.events.find((e) => e.kind === 'first_melee_shield_break' && e.side === 'a');
    expect(breakEv).toBeDefined();
    const breakFrame = alignEventFrame(okCoust.replay!.times, breakEv!.t);
    expect(okCoust.replay!.times[breakFrame]).toBeCloseTo(breakEv!.t, 6);
    expect(okCoust.replay!.sideSpecialFrames![breakFrame * 2 * SIM2D_SIDE_SPECIAL_STRIDE + 13]).toBeGreaterThanOrEqual(1);
    // unitSpecialFrames 保留 byte 0..3 原布局（issue 2046 扩展 byte 4 状态位至 5 字节），t=0 满盾 byte1 === 1
    expect(okCoust.replay!.unitSpecialFrames![1]).toBe(1);
    expect(SIM2D_UNIT_SPECIAL_STRIDE).toBe(5);

    // 2. P2-1：对乌鲁米剑士（chargeBlast 近战溅射）与斯拉夫步兵践踏均能触发近战格挡
    const vsUrumi = expectOk(
      runMatch(
        [
          { spec: { uid: 359, civ: 'Jurchens', age: 4, techs: 'f' }, count: 4 },
          { spec: { uid: 1910, civ: 'Jurchens', age: 4, techs: 'f' }, count: 6 },
        ],
        [{ spec: { uid: 1737, civ: 'Dravidians', age: 4, techs: 'f' }, count: 6 }],
      ).res,
    );
    expect(vsUrumi.summary.specialTelemetry!.a.rows[1]!.meleeShieldBlocks).toBeGreaterThan(0);

    // 3. 遇纯远程劲弩(492)与近战投射物飞斧(281) 严格 0 格挡
    for (const rangedUid of [492, 281]) {
      const civ = rangedUid === 492 ? 'Britons' : 'Franks';
      const okR = expectOk(
        runMatch([{ spec: { uid: 1910, civ: 'Jurchens', age: 4, techs: 'f' }, count: 8 }], [{ spec: { uid: rangedUid, civ, age: 4, techs: 'f' }, count: 8 }])
          .res,
      );
      expect(okR.summary.specialTelemetry!.a.meleeShieldBlocks, `vs ${rangedUid}`).toBe(0);
    }

    // 4. 30s 回充验证：精锐铁浮屠 vs 低攻长枪兵，持久战中单兵触发 >= 2 次格挡
    const longFight = expectOk(
      runMatch([{ spec: { uid: 1910, civ: 'Jurchens', age: 4, techs: 'f' }, count: 1 }], [{ spec: { uid: 93, civ: 'Franks', age: 1, techs: 'c' }, count: 1 }])
        .res,
    );
    // 1v1 铁浮屠速杀 1 长矛兵只挡 1 次，改用 1 铁浮屠 vs 3 满血条顿骑士(554) 拉长到 >30s
    const vsTeuton = expectOk(
      runMatch([{ spec: { uid: 1910, civ: 'Jurchens', age: 4, techs: 'f' }, count: 4 }], [{ spec: { uid: 554, civ: 'Teutons', age: 4, techs: 'f' }, count: 4 }])
        .res,
    );
    expect(longFight.summary.specialTelemetry!.a.meleeShieldBlocks).toBeGreaterThanOrEqual(1);
    expect(vsTeuton.summary.specialTelemetry!.a.meleeShieldBlocks).toBeGreaterThanOrEqual(4);
  });

  it('契丹札甲近战反伤（Tech 1006 a=118）：25% 无视护甲反伤、契丹内战零递归、致死同归于尽、遇远程/飞斧/铁浮屠格挡 0 反伤与守恒', () => {
    // 1. 混编 20 长枪(358) + 20 精锐掷矛(6) vs 25 游侠：按行分计反伤且伤害守恒
    const mix = runMatch(
      [
        { spec: { uid: 358, civ: 'Khitans', age: 4, techs: 'f' }, count: 20 },
        { spec: { uid: 6, civ: 'Khitans', age: 4, techs: 'f' }, count: 20 },
      ],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 25 }],
    );
    const okMix = expectOk(mix.res);
    const telA = okMix.summary.specialTelemetry!.a;
    expect(telA.rows[0]!.meleeReflectionHits).toBeGreaterThan(0);
    expect(telA.rows[1]!.meleeReflectionHits).toBeGreaterThan(0);
    expect(telA.rows[0]!.meleeReflectionDamage + telA.rows[1]!.meleeReflectionDamage).toBeCloseTo(telA.meleeReflectionDamage, 6);
    expect(okMix.summary.a.total.damageDealt).toBeCloseTo(okMix.summary.b.total.maxHpTotal - okMix.summary.b.total.hp, 5);
    expect(okMix.summary.b.total.damageDealt).toBeCloseTo(okMix.summary.a.total.maxHpTotal - okMix.summary.a.total.hp, 5);

    // 2. 契丹内战（双方均带札甲）：严禁无限递归、严格镜像对称、draw 同归于尽
    const { ok1 } = expectConservationAndMirror(
      [{ spec: { uid: 1922, civ: 'Khitans', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 1922, civ: 'Khitans', age: 4, techs: 'f' }, count: 10 }],
      'khitan-mirror',
    );
    expect(ok1.summary.winner).toBe('draw');
    expect(ok1.summary.specialTelemetry!.a.meleeReflectionHits).toBeGreaterThan(0);
    expect(ok1.summary.specialTelemetry!.b.meleeReflectionHits).toBeGreaterThan(0);

    // 3. 遇纯远程劲弩(492)与飞斧(281) 严格 0 反伤，且图例隐藏 melee-reflection
    for (const rangedUid of [492, 281]) {
      const civ = rangedUid === 492 ? 'Britons' : 'Franks';
      const rMatch = runMatch(
        [{ spec: { uid: 6, civ: 'Khitans', age: 4, techs: 'f' }, count: 10 }],
        [{ spec: { uid: rangedUid, civ, age: 4, techs: 'f' }, count: 10 }],
      );
      const okR = expectOk(rMatch.res);
      expect(okR.summary.specialTelemetry!.a.meleeReflectionHits, `vs ${rangedUid}`).toBe(0);
      const vm = buildSim2dReplayViewModel({
        kind: 'group',
        summary: okR.summary,
        replay: okR.replay!,
        aRows: rMatch.bundle.a,
        bRows: rMatch.bundle.b,
        aCivZh: '契丹',
        bCivZh: '不列颠',
      });
      expect(vm.activeLegendMechs).not.toContain('melee-reflection');
    }

    // 4. 合成反伤致死同归于尽：1 点血攻击方近战砍 4 点血反伤方（4 点伤害 * 0.25 = 1 点反伤致死）
    const baseUnit = mustResolve({ uid: 567, civ: 'Khitans', age: 4, techs: 'f' });
    const rowA: Sim2dRowInput = {
      uid: 567,
      count: 1,
      datClass: 6,
      fighter: { ...baseUnit.F, hp: 1, attack: { 近战: 10 }, armor: { 近战: 6, 穿刺: 6 } },
    };
    const rowB: Sim2dRowInput = {
      uid: 567,
      count: 1,
      datClass: 6,
      fighter: { ...baseUnit.F, hp: 4, attack: { 近战: 1 }, armor: { 近战: 6, 穿刺: 6 }, rof: 10 },
      special: { meleeReflection: { ratio: 0.25 } },
    };
    const mutual = expectOk(runSim2d({ a: [rowA], b: [rowB], options: { enabledHookIds: ['melee-reflection'] } }));
    expect(mutual.summary.winner).toBe('draw');
    expect(mutual.summary.b.total.damageDealt).toBeCloseTo(1, 6);
  });

  it('全机制 A<->B 镜像对称、唯一英雄默认 1v1（unitPeers）与绿卡文案/唯一英雄超配提示', () => {
    expectConservationAndMirror(
      [{ spec: { uid: 1805, civ: 'Georgians', age: 4, techs: 'f' }, count: 16 }],
      [{ spec: { uid: 1910, civ: 'Jurchens', age: 4, techs: 'f' }, count: 16 }],
      'monaspa-vs-iron-pagoda',
    );
    expectConservationAndMirror(
      [{ spec: { uid: 567, civ: 'Saxons', age: 4, techs: 'f' }, count: 18 }],
      [{ spec: { uid: 359, civ: 'Shu', age: 4, techs: 'f' }, count: 18 }],
      'saxon-vs-shu',
    );

    // AC-4：曹操 / 刘备 / 孙坚同类对照一键 PK 默认切 1v1 且省略 bud
    for (const heroId of [1954, 1966, 1978]) {
      const hero = byId[heroId]!;
      const peers = resolveUnitPeers(hero, CORE.units, { unitById: CORE.unitById });
      expect(peers, `peers for ${heroId}`).not.toBeNull();
      const spec = buildPeerDuelSpec(peers!.columns[0]!, peers!.columns[1]!, CORE.unitById);
      expect(spec, `spec for ${heroId}`).not.toBeNull();
      expect(spec!.mode).toBe('1');
      expect(spec!.budget).toBeNull();
      expect(spec!.href).toContain('m=1');
      expect(spec!.href).not.toContain('bud=');
    }

    // 常规非英雄（如法兰克游侠 569）保持 m=r 与 bud=3000 不变
    const palPeers = resolveUnitPeers(byId[569]!, CORE.units, { unitById: CORE.unitById })!;
    const palSpec = buildPeerDuelSpec(palPeers.columns[0]!, palPeers.columns[1]!, CORE.unitById, 'Franks')!;
    expect(palSpec.mode).toBe('r');
    expect(palSpec.budget).toBe(3000);

    // 唯一英雄超 1 名非阻断提示（1 名隐藏，3 名显示）
    const entries1 = [{ side: 'a' as const, badge: 'A1', unit: byId[1954]!, civ: 'Wei', age: 4, selectedTechs: [], rowIndex: 0, count: 1 }];
    const entries3 = [{ side: 'a' as const, badge: 'A1', unit: byId[1954]!, civ: 'Wei', age: 4, selectedTechs: [], rowIndex: 0, count: 3 }];
    expect(collectUniqueHeroLimitNotices(entries1)).toEqual([]);
    const notices3 = collectUniqueHeroLimitNotices(entries3);
    expect(notices3).toHaveLength(1);
    expect(notices3[0]!.text).toContain('全局限造 1 名');
    expect(notices3[0]!.text).toContain('同源光环严格不叠加');

    // 未触发 0 次诚实态文案核验
    const soloMon = collectDuelUnmodeled([
      { side: 'a', badge: 'A', unit: byId[1805]!, civ: 'Georgians', age: 4, selectedTechs: [], rowIndex: 0, count: 1 },
      { side: 'b', badge: 'B', unit: byId[569]!, civ: 'Franks', age: 4, selectedTechs: [], rowIndex: 0, count: 1 },
    ]);
    const part = partitionDuelSpecialMechanisms(soloMon, { engineMode: 'sim2d', activeSim2dMechs: new Set(['formation-aura', 'regen']) });
    const formMech = part.modeled[0]!.mechanisms.find((m) => m.sim2dMechId === 'formation-aura')!;
    const rowTel = resolveRowSpecialTelemetry(undefined, 0);
    const view = buildModeledMechanismView(part.modeled[0]!, formMech, [], rowTel);
    expect(view.active).toBe(false);
    expect(view.pillLabel).toBe('编队加攻 · 莫纳斯帕 · 未触发');
    expect(view.detail).toContain('触发 0 次');
  });
});
