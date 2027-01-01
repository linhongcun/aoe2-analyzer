import { describe, expect, it } from 'vitest';
import {
  NON_MILITARY_UIDS, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_SPECIAL_STRIDE, SIM2D_UNIT_STATE,
  type Sim2dHookContext, type Sim2dInput, type Sim2dReflectionDamageRequest, type Sim2dSummary,
} from '../../src/domain/sim2d/index';
import { runPhase4CommitDamage, type CombatContext } from '../../src/domain/sim2d/combat';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { createSpecialMechTelemetry } from '../../src/domain/sim2d/specialMechs';
import { createMeleeReflectionHook } from '../../src/domain/sim2d/specialMechs/meleeReflection';
import { createEmptyRowCombatStats } from '../../src/domain/sim2d/summary';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { byId, mustOk, mustRes } from './helpers/sim2dFixtures';
import {
  createSecondarySpawnRecorder, makeSynth, runAccurateSecondaryProbe, runMatch, runOrphanSecondaryProbe,
  runSecondaryDispersionProbe, runTargetMissSecondaryProbe, SIM2D_SECONDARY_CASES, specItem, specNoThumbItem,
} from './sim2dFixtures';

const item = specItem;
const expectSecondaryAccounting = (summary: Sim2dSummary, label: string) => {
  for (const side of ['a', 'b'] as const) {
    const enemy = side === 'a' ? 'b' : 'a';
    for (const row of summary[side].rows) {
      expect([row.strayHits >= 0, row.shotsHit >= row.strayHits, row.shotsFired >= row.shotsHit], `${label} ${side} shots`).toEqual([true, true, true]);
    }
    const sec = summary.specialTelemetry?.[side].secondaryDamage ?? 0;
    expect([sec >= 0, sec <= summary[side].total.damageDealt + 1e-6], `${label} ${side} secondaryDamage`).toEqual([true, true]);
    expect(summary[side].total.damageDealt, `${label} ${side} hp`).toBe(summary[enemy].total.maxHpTotal - summary[enemy].total.hp);
  }
};

describe('sim2d 7 类高频特色战斗机制实算（DE 188329）', () => {
  it('① 蓄力攻击：勃艮第/乌鲁米/罗马野战军生效，排除 532+909 虹吸管', () => {
    const withChg = runMatch([item(1655, 'Burgundians', 1)], [item(554, 'Teutons', 1)]);
    const [okW, okN] = [mustOk(withChg.res), mustOk(runMatch([item(1655, 'Burgundians', 1)], [item(554, 'Teutons', 1)], { withHooks: false }).res)];
    const [okUOn, okUOff] = [mustOk(runMatch([item(1735, 'Dravidians', 6)], [item(567, 'Japanese', 6)]).res), mustOk(runMatch([item(1735, 'Dravidians', 6)], [item(567, 'Japanese', 6)], { withHooks: false }).res)];
    const roman = runMatch([item(38, 'Romans', 5)], [item(38, 'Franks', 5)]);
    const fireShip = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 532, civ: 'Byzantines', age: 4, techs: [909] }), count: 3 }], [{ resolved: mustRes({ uid: 442, civ: 'Franks', age: 4, techs: 'f' }), count: 3 }]);
    expect([
      withChg.bundle.enabledHookIds.includes('charge-attack'),
      okW.summary.specialTelemetry!.a.chargeHits >= 1,
      okW.replay!.events.some((e) => e.kind === 'first_charge_hit' && e.side === 'a'),
      okW.summary.a.total.damageDealt > okN.summary.a.total.damageDealt,
      okUOn.summary.specialTelemetry!.a.chargeHits >= 1,
      okUOn.summary.a.total.damageDealt > okUOff.summary.a.total.damageDealt,
      mustOk(roman.res).summary.specialTelemetry!.a.chargeHits >= 1,
      fireShip.enabledHookIds.includes('charge-attack'),
    ]).toEqual([true, true, true, true, true, true, true, false]);
    expect(roman.bundle.a[0]!.special?.charge).toMatchObject({ type: 1, maxCharge: 5, rechargeRate: 0.25 });
  });

  it('② 阵亡下马二阶段：科技继承、owner.pic、t=0 Unborn、战损不双算、单形态 1252 不触发', () => {
    const disOn = runMatch([item(1225, 'Bulgarians', 8)], [item(569, 'Franks', 8)]);
    const [okOn, okOff] = [mustOk(disOn.res), mustOk(runMatch([item(1225, 'Bulgarians', 8)], [item(569, 'Franks', 8)], { withHooks: false }).res)];
    const dCfg = disOn.bundle.a[0]!.special!.dismount!;
    const dynIndices = okOn.replay!.units.map((u, idx) => (u.isDynamicSpawn ? idx : -1)).filter((idx) => idx >= 0);
    const standalone = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 1252, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 5 }], [{ resolved: mustRes({ uid: 567, civ: 'Japanese', age: 4, techs: 'f' }), count: 5 }]);
    expect([
      dCfg.uid, dCfg.pic, dCfg.fighter.cost, (dCfg.fighter.attack['近战'] ?? 0) > 12, (dCfg.fighter.armor['近战'] ?? 0) > 2, dCfg.fighter.contact!.speed > 0.9,
      okOn.summary.specialTelemetry!.a.dismountCount > 0, okOn.summary.specialTelemetry!.a.dismountDamage > 0,
      okOn.summary.a.total.damageDealt > okOff.summary.a.total.damageDealt,
      okOn.replay!.events.some((e) => e.kind === 'first_dismount' && e.side === 'a'),
      okOn.summary.a.total.lost <= 8, okOn.summary.a.total.lost, okOn.summary.a.total.maxHpTotal,
      dynIndices.length > 0 && dynIndices.every((idx) => okOn.replay!.unitFrames[idx * SIM2D_UNIT_FRAME_STRIDE + 4] === SIM2D_UNIT_STATE.Unborn),
      standalone.enabledHookIds.includes('dismount'),
    ]).toEqual([
      1252, byId[1225]!.pic, {}, true, true, true, true, true, true, true, true,
      Math.max(0, 8 - okOn.summary.a.total.alive), 8 * disOn.bundle.a[0]!.fighter.hp, true, false,
    ]);
  });

  it('③ 战斗回血 & ④ 撕裂护甲（奥布奇不抬高冲车负防）', () => {
    const berserk = mustOk(runMatch([item(692, 'Vikings', 5)], [item(567, 'Japanese', 5)]).res);
    const georgian = runMatch([item(283, 'Georgians', 3)], [item(283, 'Franks', 3)]);
    const ordo = runMatch([item(1372, 'Khitans', 5)], [item(569, 'Franks', 5)]);
    expect(georgian.bundle.a[0]!.special?.regen?.flatRatePerSec).toBeCloseTo(14 / 60, 5);
    expect(ordo.bundle.a[0]!.special?.regen?.combatPctPerSec).toBeCloseTo(0.025, 5);

    const [okSOn, okSOff] = [mustOk(runMatch([item(1701, 'Poles', 8)], [item(554, 'Teutons', 4)]).res), mustOk(runMatch([item(1701, 'Poles', 8)], [item(554, 'Teutons', 4)], { withHooks: false }).res)];
    const [okRamOn, okRamOff] = [
      mustOk(runMatch([item(1701, 'Poles', 2)], [{ spec: { uid: 1258, civ: 'Franks', age: 4, techs: [] }, count: 2 }]).res),
      mustOk(runMatch([item(1701, 'Poles', 2)], [{ spec: { uid: 1258, civ: 'Franks', age: 4, techs: [] }, count: 2 }], { withHooks: false }).res),
    ];
    expect([
      berserk.summary.specialTelemetry!.a.regenHealed > 0,
      mustOk(georgian.res).summary.specialTelemetry!.a.regenHealed > 0,
      mustOk(ordo.res).summary.specialTelemetry!.a.regenHealed > 0,
      okSOn.summary.specialTelemetry!.a.maxArmorStrippedBySelf > 0,
      okSOn.summary.specialTelemetry!.b.maxArmorStrippedReceived > 0,
      okSOn.summary.a.total.damageDealt > okSOff.summary.a.total.damageDealt,
      okRamOn.summary.duration <= okRamOff.summary.duration + 1e-6,
    ]).toEqual([true, true, true, true, true, true, true]);
  });

  it('⑤ 击杀属性成长：豹勇士/虎豹骑叠满 4 层、排除贸易船/村民与下马双计、普通单位不泄露紫点', () => {
    const okJag = mustOk(runMatch([item(726, 'Aztecs', 1)], [{ spec: { uid: 74, civ: 'Franks', age: 1, techs: [] }, count: 8 }]).res);
    const tiger = runMatch([item(1951, 'Wei', 1)], [{ spec: { uid: 74, civ: 'Franks', age: 1, techs: [] }, count: 8 }]);
    const okTiger = mustOk(tiger.res);
    const okVil = mustOk(runMatch([item(726, 'Aztecs', 1)], [{ spec: { uid: 83, civ: 'Franks', age: 1, techs: [] }, count: 5 }]).res);
    const okKon = mustOk(runMatch([item(1951, 'Wei', 1)], [{ spec: { uid: 1225, civ: 'Bulgarians', age: 3, techs: [] }, count: 1 }]).res);
    const okPlain = mustOk(runMatch([item(569, 'Franks', 1)], [{ spec: { uid: 692, civ: 'Vikings', age: 3, techs: [] }, count: 3 }]).res);
    const r = okPlain.replay!;
    const palIdx = r.units.findIndex((u) => u.side === 'a');
    expect([
      NON_MILITARY_UIDS.has(17), NON_MILITARY_UIDS.has(83),
      okJag.summary.specialTelemetry!.a.maxKillStacks, okJag.summary.specialTelemetry!.a.totalKillStacksGained,
      okTiger.summary.specialTelemetry!.a.maxKillStacks, okTiger.summary.a.total.maxHpTotal,
      okVil.summary.specialTelemetry!.a.maxKillStacks, okKon.summary.specialTelemetry!.b.dismountCount, okKon.summary.specialTelemetry!.a.maxKillStacks,
      r.unitSpecialFrames![((r.frameCount - 1) * r.unitCount + palIdx) * SIM2D_UNIT_SPECIAL_STRIDE + 3]! & 0x0f,
    ]).toEqual([true, true, 4, 4, 4, tiger.bundle.a[0]!.fighter.hp + 40, 0, 1, 1, 0]);
  });

  it('⑥ 独立副弹丸与散射：诸葛弩/胡斯派/风琴炮/钦察/玛雅/亚美尼亚（严格 +1）', () => {
    const [okCknOn, okCknOff] = [mustOk(runMatch([item(73, 'Chinese', 10)], [item(569, 'Franks', 4)]).res), mustOk(runMatch([item(73, 'Chinese', 10)], [item(569, 'Franks', 4)], { withHooks: false }).res)];
    const ehussite = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 1706, civ: 'Bohemians', age: 4, techs: 'f' }), count: 3 }], [{ resolved: mustRes({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 10 }]);
    const organ = runMatch([item(1001, 'Portuguese', 4)], [item(567, 'Japanese', 12)]);
    const mayaSkirm = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 7, civ: 'Mayans', age: 4, techs: 'f' }), count: 5 }], [{ resolved: mustRes({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 5 }]);
    const armGalley = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 539, civ: 'Armenians', age: 4, techs: 'f' }), count: 5 }], [{ resolved: mustRes({ uid: 539, civ: 'Franks', age: 4, techs: 'f' }), count: 5 }]);
    expect([
      okCknOn.summary.specialTelemetry!.a.secondaryHits > 0, okCknOn.summary.specialTelemetry!.a.secondaryDamage > 0,
      okCknOn.summary.a.total.damageDealt > okCknOff.summary.a.total.damageDealt,
      ehussite.a[0]!.special?.secondaryProjectile?.attacks?.['穿刺'],
      mustOk(organ.res).summary.specialTelemetry!.a.secondaryDamage > 0,
      mayaSkirm.a[0]!.special?.secondaryProjectile?.count, armGalley.a[0]!.special?.secondaryProjectile?.count,
    ]).toEqual([true, true, true, 5, true, 1, 1]);
    expect(ehussite.a[0]!.special?.secondaryProjectile).toMatchObject({ mode: 'secondary-entity', count: 5, speed: 7.5 });
    expect(organ.bundle.a[0]!.special?.secondaryProjectile).toMatchObject({ mode: 'scatter-self', count: 4 });

    for (const [a, b] of [
      [item(1001, 'Portuguese', 1), item(567, 'Japanese', 1)], [item(1003, 'Portuguese', 1), item(567, 'Japanese', 1)],
      [item(1003, 'Portuguese', 4), item(567, 'Japanese', 12)], [item(1231, 'Cumans', 10), item(569, 'Franks', 4)],
      [item(1706, 'Bohemians', 3), item(492, 'Britons', 10)], [item(6, 'Mayans', 10), item(492, 'Britons', 10)],
      [item(539, 'Armenians', 5), item(539, 'Franks', 5)],
    ] as const) {
      expect(mustOk(runMatch([a], [b], { recordReplay: false }).res).summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);
    }
  });

  it('⑦ 躲箭盾、胡斯派后排减伤与保加利亚骑兵确定性/镜像对称', () => {
    const [okSOn, okSOff] = [mustOk(runMatch([item(1753, 'Gurjaras', 8)], [item(492, 'Britons', 12)]).res), mustOk(runMatch([item(1753, 'Gurjaras', 8)], [item(492, 'Britons', 12)], { withHooks: false }).res)];
    const okMango = mustOk(runMatch([item(1751, 'Gurjaras', 3)], [{ spec: { uid: 280, civ: 'Celts', age: 3, techs: [] }, count: 3 }]).res);
    const mixScorp = runMatch([item(1706, 'Bohemians', 6), item(5, 'Bohemians', 12)], [item(542, 'Celts', 12)]);
    const mixArb = runMatch([item(1704, 'Bohemians', 3), item(5, 'Bohemians', 16)], [item(492, 'Britons', 24)]);
    const soloHussite = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 1704, civ: 'Bohemians', age: 4, techs: 'f' }), count: 5 }], [{ resolved: mustRes({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 10 }]);
    expect([
      okSOn.summary.specialTelemetry!.a.shieldBlocks > 0, okSOn.replay!.events.some((e) => e.kind === 'first_shield_break' && e.side === 'a'),
      okSOn.summary.a.total.hp > okSOff.summary.a.total.hp, okMango.summary.specialTelemetry!.a.shieldBlocks,
      mixScorp.bundle.enabledHookIds.includes('hussite-cover'), mustOk(mixScorp.res).summary.specialTelemetry!.a.hussiteMitigated > 0,
      mixArb.bundle.enabledHookIds.includes('hussite-cover'), mustOk(mixArb.res).summary.specialTelemetry!.a.hussiteMitigated > 0,
      soloHussite.enabledHookIds.includes('hussite-cover'),
    ]).toEqual([true, true, true, 0, true, true, true, true, false]);

    const [ok1, ok2] = [mustOk(runMatch([item(1225, 'Bulgarians', 10)], [item(1225, 'Bulgarians', 10)], { seed: 77777 }).res), mustOk(runMatch([item(1225, 'Bulgarians', 10)], [item(1225, 'Bulgarians', 10)], { seed: 77777 }).res)];
    expect({ ...ok1.summary, computeMs: 0 }).toEqual({ ...ok2.summary, computeMs: 0 });
    expect([Array.from(ok1.replay!.unitFrames), Array.from(ok1.replay!.unitSpecialFrames!), ok1.summary.winner, ok1.summary.a.total.alive, ok1.summary.specialTelemetry!.a.dismountCount, ok1.summary.specialTelemetry!.b.dismountCount]).toEqual([
      Array.from(ok2.replay!.unitFrames), Array.from(ok2.replay!.unitSpecialFrames!), 'draw', ok1.summary.b.total.alive, 10, 10,
    ]);
    expect(ok1.summary.a.total.hp).toBeCloseTo(ok1.summary.b.total.hp, 6);
    expect(ok1.summary.specialTelemetry!.a.dismountDamage).toBeCloseTo(ok1.summary.specialTelemetry!.b.dismountDamage, 6);
  });
});

describe('secondary projectile dispersion boundary', () => {
  it('aligns large-outline miss geometry with the primary projectile, fallback, determinism and mirror symmetry', () => {
    for (const outlineRadius of [0.6, 0.8] as const) {
      const cap = outlineRadius + 0.35;
      const forward = runSecondaryDispersionProbe(outlineRadius, 0.33);
      expect(forward).toEqual(runSecondaryDispersionProbe(outlineRadius, 0.33));
      const swapped = runSecondaryDispersionProbe(outlineRadius, 0.33, { swapped: true });
      for (const key of ['primary', 'secondary'] as const) {
        expect(swapped[key].length).toBe(forward[key].length);
        for (let i = 0; i < forward[key].length; i++) {
          const [a, b] = [forward[key][i]!, swapped[key][i]!];
          expect([b.baseX, b.landX, b.baseY, b.landY, b.radial]).toEqual([-a.baseX, -a.landX, a.baseY, a.landY, a.radial]);
        }
      }
      for (const probe of [forward, runSecondaryDispersionProbe(outlineRadius, 0)]) {
        for (const shots of [probe.primary, probe.secondary]) {
          const maxRadial = Math.max(...shots.map((s) => s.radial));
          expect(shots.length > 0 && shots.every((s) => !s.isAccurate) && maxRadial > 0.35 && maxRadial > cap * 0.9 && maxRadial <= cap + 1e-9).toBe(true);
        }
      }
    }
    const withTarget = runTargetMissSecondaryProbe();
    const targetRadial = Math.hypot(withTarget.request!.targetX - withTarget.baseX, withTarget.request!.targetY - withTarget.baseY);
    for (const missingTargetId of [-1, 999] as const) {
      const probe = runOrphanSecondaryProbe(missingTargetId);
      const radial = Math.hypot(probe.request!.targetX - probe.baseX, probe.request!.targetY - probe.baseY);
      expect(Boolean(probe.request) && radial > 0.3 && radial <= 0.35 + 1e-9).toBe(true);
      expect(targetRadial / radial).toBeCloseTo(0.95 / 0.35, 9);
    }
  });

  it.each([
    ['hussite-elephant', item(1706, 'Bohemians', 15), item(558, 'Persians', 12)],
    ['hussite-ram', item(1706, 'Bohemians', 15), item(548, 'Celts', 12)],
    ['chu-ko-nu-elephant', specNoThumbItem(559, 'Chinese', 20), item(558, 'Persians', 10)],
    ['chu-ko-nu-war-wagon', specNoThumbItem(559, 'Chinese', 20), item(829, 'Koreans', 10)],
    ['kipchak-elephant', specNoThumbItem(1233, 'Cumans', 20), item(558, 'Persians', 10)],
    ['kipchak-war-wagon', specNoThumbItem(1233, 'Cumans', 20), item(829, 'Koreans', 10)],
    ['maya-elephant', specNoThumbItem(6, 'Mayans', 25), item(558, 'Persians', 10)],
    ['maya-war-wagon', specNoThumbItem(6, 'Mayans', 25), item(829, 'Koreans', 10)],
  ] as const)('DE stray trigger set & accounting: %s', (id, a, b) => {
    const recorder = createSecondarySpawnRecorder();
    const ok = mustOk(runMatch([a], [b], { recordReplay: false, runtimeHooks: [recorder.hook] }).res);
    expect([recorder.shots.some((s) => !s.isAccurate), ok.summary.a.rows[0]!.strayHits > 0], id).toEqual([true, true]);
    expectSecondaryAccounting(ok.summary, id);
  });

  it('guards zero 1v1 self-hits & keeps full-accuracy multi-projectile families free of stray shots', () => {
    for (const [a, seed] of [
      [item(1706, 'Bohemians', 1), 1], [specNoThumbItem(559, 'Chinese', 1), 1],
      [specNoThumbItem(1233, 'Cumans', 1), 1], [specNoThumbItem(6, 'Mayans', 1), 4],
    ] as const) {
      const recorder = createSecondarySpawnRecorder();
      const ok = mustOk(runMatch([a], [item(558, 'Persians', 1)], { seed, recordReplay: false, runtimeHooks: [recorder.hook] }).res);
      const r = ok.summary.a.rows[0]!;
      expect([recorder.shots.some((s) => !s.isAccurate), r.shotsFired > r.shotsHit, r.strayHits === 0], `1v1 ${a.spec.uid}`).toEqual([true, true, true]);
      expectSecondaryAccounting(ok.summary, `1v1 ${a.spec.uid}`);
    }

    const accurate = runAccurateSecondaryProbe();
    expect([accurate.request?.targetX, accurate.request?.targetY, accurate.request?.isAccurate]).toEqual([1, 0, true]);
    for (const [id, a, b] of [
      ['chu-ko-nu', item(559, 'Chinese', 20), item(558, 'Persians', 10)], ['kipchak', item(1233, 'Cumans', 20), item(558, 'Persians', 10)],
      ['maya', item(6, 'Mayans', 25), item(558, 'Persians', 10)], ['thirisadai', item(1750, 'Dravidians', 8), item(558, 'Persians', 10)],
      ['armenian-galley', item(539, 'Armenians', 10), item(442, 'Franks', 10)], ['armenian-war-galley', item(21, 'Armenians', 10), item(442, 'Franks', 10)],
      ['armenian-galleon', item(442, 'Armenians', 10), item(21, 'Franks', 10)],
    ] as const) {
      const recorder = createSecondarySpawnRecorder();
      const { bundle, res } = runMatch([a], [b], { recordReplay: false, runtimeHooks: [recorder.hook] });
      expect([bundle.a[0]!.fighter.acc, recorder.shots.length > 0, recorder.shots.every((s) => s.isAccurate), mustOk(res).summary.a.rows[0]!.strayHits], id).toEqual([1, true, true, 0]);
    }
  });
});

describe('issue 2795: AC1 overkill reflection & non-truncation, AC3 pure-field secondary conservation', () => {
  const expectPureFieldSecondary = (summary: Sim2dSummary, label: string) => {
    // Pure-field equality only; garrison shots (rowIndex === -1) belong in side total/breakdown without a field row.
    for (const side of ['a', 'b'] as const) {
      const tel = summary.specialTelemetry![side];
      const rowSum = tel.rows.reduce((s, r) => s + r.secondaryFired, 0);
      const bdSum = summary[side].rows.reduce((s, r) => s + r.combatBreakdown.secondaryFired, 0);
      const bdHits = summary[side].rows.reduce((s, r) => s + r.combatBreakdown.secondaryDirect.hits, 0);
      expect([tel.secondaryFired, rowSum, bdHits, tel.secondaryHits <= tel.secondaryFired], `${label}:${side}`).toEqual([rowSum, bdSum, tel.secondaryHits, true]);
    }
  };

  it('AC1: skips same-frame overkill reflection on 1657 vs 6 while keeping lethal reflection', () => {
    const ok = mustOk(runMatch([specItem(1657, 'Burgundians', 10)], [specItem(6, 'Khitans', 1)], { recordReplay: false }).res);
    const [aTel, bTel, aRow, bRow] = [ok.summary.specialTelemetry!.a, ok.summary.specialTelemetry!.b, ok.summary.a.rows[0]!, ok.summary.b.rows[0]!];
    expect([
      bTel.meleeReflectionHits, bTel.meleeReflectionDamage, bRow.damageDealt, ok.summary.a.total.hp,
      aRow.combatBreakdown.primaryDirect, aRow.combatBreakdown.chargePrimary, aTel.chargeHits, aTel.chargeBonusDamage, aRow.shotsHit,
    ]).toEqual([1, 9.25, 11.25, 1438.75, { hits: 1, damage: 35 }, { hits: 1, damage: 35 }, 2, 23, 2]);
  });

  it('AC1: blocks Phase 4b dead-attacker reflection (1->0) and filters appliedDamage=0 in meleeReflection', () => {
    const mk = (id: number, side: 'a' | 'b', uid: number, hp: number) =>
      createRuntimeUnit({ id, side, rowIndex: 0, slotInRow: 0, uid, fighter: makeSynth({ hp, attack: { 近战: 20 } }), x: side === 'a' ? -0.5 : 0.5, y: 0, facing: side === 'a' ? 0 : Math.PI, battleSeed: 1, isDynamicSpawn: false });
    const [uA, uB] = [mk(0, 'a', 1, 1), mk(1, 'b', 2, 1)];
    const input: Sim2dInput = { a: [{ uid: 1, count: 1, fighter: uA.fighter }], b: [{ uid: 2, count: 1, fighter: uB.fighter, special: { meleeReflection: { ratio: 0.25 } } }] };
    const queued: Sim2dReflectionDamageRequest[] = [];
    const tel = createSpecialMechTelemetry();
    const hook = createMeleeReflectionHook(input, tel);
    const hCtx: Sim2dHookContext = { time: 0, dt: 0.05, units: [uA, uB], spawnUnit: () => null, spawnProjectile: () => undefined, emitEffect: () => undefined, queueReflectionDamage: (r) => queued.push(r) };
    hook.onHit?.(hCtx, uA, uB, { damage: 37, appliedDamage: 0, isStray: false, isSplash: false, isPassThrough: false, isMelee: true });
    expect(queued).toHaveLength(0);
    hook.onHit?.(hCtx, uA, uB, { damage: 37, appliedDamage: 35, isStray: false, isSplash: false, isPassThrough: false, isMelee: true });
    expect([queued.length, queued[0]!.damage]).toEqual([1, 9.25]);

    const pendingReflections: Sim2dReflectionDamageRequest[] = [];
    const simTel = createSpecialMechTelemetry(1, 1);
    const realHook = createMeleeReflectionHook(input, simTel);
    const statsA = [createEmptyRowCombatStats()];
    const statsB = [createEmptyRowCombatStats()];
    const realHCtx: Sim2dHookContext = { time: 0, dt: 0.05, units: [uA, uB], spawnUnit: () => null, spawnProjectile: () => undefined, emitEffect: () => undefined, queueReflectionDamage: (r) => pendingReflections.push(r) };
    const cCtx: CombatContext = {
      units: [uA, uB], projectiles: [], pending: [
        { attackerId: 0, attackerSide: 'a', attackerRowIndex: 0, victimId: 1, damage: 20, isStray: false, isSplash: false, isPassThrough: false, isMelee: true },
        { attackerId: 1, attackerSide: 'b', attackerRowIndex: 0, victimId: 0, damage: 20, isStray: false, isSplash: false, isPassThrough: false, isMelee: true },
      ],
      pendingReflections, specialTelemetry: simTel, grid: new SpatialGrid(1.5, 8), neighbors: [], statsA, statsB,
      hooks: [realHook], hookCtx: realHCtx, friendlyFireOnAllies: false, maxOutlineR: 0.2, maxCombatR: 0.2,
      time: 0, dt: 0.05, nextProjId: () => 1, emitEffect: () => undefined, onRangedRelease: () => undefined, onMeleeContact: () => undefined, onRowDepleted: () => undefined, onDamageOccurred: () => undefined,
    };
    runPhase4CommitDamage(cCtx);
    expect([simTel.b.meleeReflectionHits, simTel.b.meleeReflectionDamage, simTel.b.rows[0]!.meleeReflectionHits, uA.alive, uB.alive]).toEqual([0, 0, 0, false, false]);
  });

  it('AC1: skips dead overkill entry without truncating later surviving pass-through or splash targets', () => {
    const mk = (id: number, side: 'a' | 'b', slot: number, hp: number) =>
      createRuntimeUnit({ id, side, rowIndex: 0, slotInRow: slot, uid: id + 1, fighter: makeSynth({ hp }), x: side === 'a' ? -1 : 1, y: slot, facing: side === 'a' ? 0 : Math.PI, battleSeed: 1, isDynamicSpawn: false });
    const [atk, dead, ptT, msT, rsT] = [mk(0, 'a', 0, 100), mk(1, 'b', 0, 30), mk(2, 'b', 1, 45), mk(3, 'b', 2, 45), mk(4, 'b', 3, 40)];
    const units = [atk, dead, ptT, msT, rsT];
    const statsA = [createEmptyRowCombatStats()];
    const statsB = [createEmptyRowCombatStats()];
    const hit = (victimId: number, damage: number, extra: Partial<CombatContext['pending'][number]>) =>
      ({ attackerId: 0, attackerSide: 'a' as const, attackerRowIndex: 0, victimId, damage, isStray: false, isSplash: false, isPassThrough: false, isMelee: true, ...extra });
    runPhase4CommitDamage({
      units, projectiles: [],
      pending: [hit(1, 30, {}), hit(1, 20, {}), hit(2, 7, { isPassThrough: true }), hit(3, 3, { isSplash: true }), hit(4, 5, { isMelee: false, isSplash: true })],
      grid: new SpatialGrid(1.5, 8), neighbors: [], statsA, statsB, hooks: [],
      hookCtx: { time: 0, dt: 0.05, units, spawnUnit: () => null, spawnProjectile: () => undefined, emitEffect: () => undefined },
      friendlyFireOnAllies: false, maxOutlineR: 0.2, maxCombatR: 0.2, time: 0, dt: 0.05, nextProjId: () => 1,
      emitEffect: () => undefined, onRangedRelease: () => undefined, onMeleeContact: () => undefined, onRowDepleted: () => undefined, onDamageOccurred: () => undefined,
    });
    expect([dead.alive, statsA[0]!.combatBreakdown.primaryDirect.hits, statsA[0]!.damageDealt, ptT.hp, msT.hp, rsT.hp]).toEqual([false, 1, 45, 38, 42, 35]);
  });

  it('AC3: conserves pure-field organ gun 1001/1003 and multi-family secondaryFired telemetry', () => {
    for (const [a, b, fired, hits] of [
      [specItem(1003, 'Portuguese', 5), specItem(569, 'Franks', 10), 80, 74],
      [specItem(1001, 'Portuguese', 4), specItem(567, 'Japanese', 12), 48, 31],
      [specItem(1001, 'Portuguese', 4), specItem(569, 'Franks', 12), 40, 35],
      [specItem(1001, 'Portuguese', 5), specItem(569, 'Franks', 10), 52, 45],
    ] as const) {
      const ok = mustOk(runMatch([a], [b], { recordReplay: false }).res);
      expectPureFieldSecondary(ok.summary, `${a.spec.uid}v${b.spec.uid}`);
      expect([ok.summary.specialTelemetry!.a.secondaryFired, ok.summary.specialTelemetry!.a.secondaryHits]).toEqual([fired, hits]);
    }
    const kh = mustOk(runMatch([{ spec: { uid: 542, civ: 'Khmer', age: 4, techs: [47, 93, 623] }, count: 5 }], [{ spec: { uid: 359, civ: 'Japanese', age: 4, techs: [] }, count: 15 }], { recordReplay: false }).res);
    expectPureFieldSecondary(kh.summary, 'khmer-542');
    expect([kh.summary.specialTelemetry!.a.secondaryFired, kh.summary.specialTelemetry!.a.secondaryHits, kh.summary.specialTelemetry!.a.secondaryPassThroughHits]).toEqual([19, 13, 16]);
    for (const c of SIM2D_SECONDARY_CASES.filter((x) => x.secondary)) {
      expectPureFieldSecondary(mustOk(runMatch([c.a], [c.b], { recordReplay: false }).res).summary, c.id);
    }
  });
});
