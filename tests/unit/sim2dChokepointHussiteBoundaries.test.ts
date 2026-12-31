import { describe, expect, it, vi } from 'vitest';
import * as scriptedMod from '../../src/domain/scriptedUnmodeled';
import { detectScriptedUnmodeled } from '../../src/domain/scriptedUnmodeled';
import {
  isChokepointMeleeBlockingBuilding,
  runSim2d,
  SIM2D_DEFAULT_SEED,
  SIM2D_SIDE_SPECIAL_STRIDE,
  type Sim2dBuildingSlotInput,
  type Sim2dInput,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
} from '../../src/domain/sim2d';
import { createSpecialMechTelemetry } from '../../src/domain/sim2d/specialMechs';
import { createHussiteCoverHook } from '../../src/domain/sim2d/specialMechs/hussiteCover';
import { createSpecialLookup, unitSpecialConfig } from '../../src/domain/sim2d/specialMechs/unitSpecial';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { buildSim2dSpecialBundle, type Sim2dSpecialBuildingSlotContext } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';
import { frameBase, gCtx, makeBuilding, makeUnitFighter, mustOk, mustRes } from './helpers/sim2dFixtures';

function buildFullGarrisonSlot(params: {
  civ: string;
  age: number;
  bid: number;
  placement: 'front' | 'middle' | 'rear';
  bldTechs?: readonly number[];
  garrison: readonly { uid: number; count: number; techs?: 'f' | 'c' | number[]; entry?: 'enter' | 'created' }[];
}): Sim2dSpecialBuildingSlotContext {
  const garSpecs = params.garrison.map((g) => {
    const r = mustRes({ uid: g.uid, civ: params.civ, age: params.age, techs: g.techs ?? 'f' });
    return {
      resolved: r,
      spec: {
        unitId: g.uid,
        count: g.count,
        entry: g.entry ?? ('enter' as const),
        fighter: r.F,
        pic: r.u.pic,
        ...(r.u.datClass !== undefined ? { datClass: r.u.datClass } : {}),
      },
    };
  });
  const compiled = compileSim2dBuildingSlot(gCtx, {
    civ: params.civ,
    age: params.age,
    buildingId: params.bid,
    placement: params.placement,
    selectedTechIds: params.bldTechs ?? [],
    garrison: garSpecs.map((x) => x.spec),
  });
  if (!compiled.ok || !compiled.slot) {
    throw new Error(`compile building ${params.bid} (${params.civ}): ${compiled.errors.join('; ')}`);
  }
  return { slot: compiled.slot, garrison: garSpecs.map((x) => x.resolved) };
}

describe('sim2d chokepoint defer, hussite cover dual-track, charge/trample & heal notify boundaries', () => {
  it('AC-3 + P2-2: defers blocking front buildings behind melee in chokepoint while preserving passable towers, 1665 exception & mirror symmetry', () => {
    const castle = makeBuilding(82, 'Franks', 4, 'front');
    const pal = makeUnitFighter(569, 'Franks', 4);
    const arb = makeUnitFighter(492, 'Britons', 4);

    const out = mustOk(runSim2d({
      a: [{ uid: 569, count: 10, fighter: pal }],
      b: [{ uid: 492, count: 30, fighter: arb }],
      buildings: { a: [castle, castle] },
      options: { seed: 258010, terrain: 'chokepoint' },
    }));
    expect(out.summary.status).not.toBe('timeout');
    expect(out.summary.a.rows[0]!.damageDealt).toBeGreaterThan(0);
    expect(out.summary.a.buildings!.every((b) => b.placement === 'front' && b.chokepointDeferred === true)).toBe(true);
    const r = out.replay!;
    for (let f = 0; f < r.frameCount; f++) {
      for (let u = 0; u < r.unitCount; u++) {
        const uy = r.unitFrames[frameBase(r, f, u) + 1]!;
        expect(Math.abs(uy)).toBeLessThanOrEqual(Math.max(0, 2.0 - r.units[u]!.collisionRadius) + 1e-3);
      }
    }

    const serj = makeUnitFighter(1659, 'Sicilians', 4);
    const ram = makeUnitFighter(1258, 'Franks', 4);
    const mixedFront = mustOk(runSim2d({
      a: [{ uid: 569, count: 4, fighter: pal }],
      b: [{ uid: 492, count: 10, fighter: arb }],
      buildings: { a: [makeBuilding(79, 'Franks', 4, 'front'), castle] },
      options: { seed: 258011, terrain: 'chokepoint', maxTime: 5 },
    }));
    expect(mixedFront.summary.a.buildings![0]!.chokepointDeferred).toBeUndefined();
    expect(mixedFront.summary.a.buildings![1]!.chokepointDeferred).toBe(true);

    const donjonSerj = mustOk(runSim2d({
      a: [{ uid: 1659, count: 4, fighter: serj }],
      b: [{ uid: 492, count: 10, fighter: arb }],
      buildings: { a: [makeBuilding(1665, 'Sicilians', 4, 'front')] },
      options: { seed: 258012, terrain: 'chokepoint', maxTime: 5 },
    }));
    expect(donjonSerj.summary.a.buildings![0]!.chokepointDeferred).toBeUndefined();

    const donjonRam = mustOk(runSim2d({
      a: [{ uid: 1258, count: 2, fighter: ram }],
      b: [{ uid: 492, count: 10, fighter: arb }],
      buildings: { a: [makeBuilding(1665, 'Sicilians', 4, 'front')] },
      options: { seed: 258013, terrain: 'chokepoint', maxTime: 5 },
    }));
    expect(donjonRam.summary.a.buildings![0]!.chokepointDeferred).toBe(true);

    // Pure-function boundary: Malay Karambit 1123 passes rOut=1.6 (not buildable with 1251/1806)
    expect(isChokepointMeleeBlockingBuilding(1.6, [{ count: 1, fighter: makeUnitFighter(1123, 'Malay', 4) }])).toBe(false);
    expect(isChokepointMeleeBlockingBuilding(1.6, [{ count: 1, fighter: serj }])).toBe(true);

    const mirrorIn: Sim2dInput = {
      a: [{ uid: 569, count: 4, fighter: pal }, { uid: 492, count: 6, fighter: arb }],
      b: [{ uid: 569, count: 4, fighter: pal }, { uid: 492, count: 6, fighter: arb }],
      buildings: { a: [castle], b: [castle] },
      options: { seed: 258014, terrain: 'chokepoint', maxTime: 10 },
    };
    const [mAB, mBA] = [mustOk(runSim2d(mirrorIn)), mustOk(runSim2d({ a: mirrorIn.b, b: mirrorIn.a, buildings: mirrorIn.buildings, options: mirrorIn.options }))];
    expect(mBA.summary.a.total.hp).toBeCloseTo(mAB.summary.b.total.hp, 6);
    expect(mBA.summary.b.total.hp).toBeCloseTo(mAB.summary.a.total.hp, 6);
  });

  it('AC-4 + P1-4 + P2-1 + P2-3 + P2-4 + P2-5: dual-track hussite cover, standby pill frame-0 sync & FIFO min-damage attribution', () => {
    const wRes = mustRes({ uid: 1704, civ: 'Bohemians', age: 4, techs: 'f' });
    const hRes = mustRes({ uid: 359, civ: 'Bohemians', age: 4, techs: 'f' });
    const hcRes = mustRes({ uid: 5, civ: 'Bohemians', age: 4, techs: 'f' });
    const saxRes = mustRes({ uid: 2706, civ: 'Saxons', age: 4, techs: 'f' });

    // Negative track (original 3 matchups): gate opens, projectiles arrive, melee in front -> geometry does not falsely mitigate
    const negCases = [
      {
        label: 'jp-keep-garrison',
        bRows: [] as { resolved: typeof saxRes; count: number }[],
        bBlds: [
          buildFullGarrisonSlot({ civ: 'Japanese', age: 4, bid: 235, placement: 'front', bldTechs: [199, 50, 93, 200, 322, 437, 484, 47, 201, 608], garrison: [{ uid: 4, count: 5 }] }),
          buildFullGarrisonSlot({ civ: 'Japanese', age: 4, bid: 235, placement: 'front', bldTechs: [199, 50, 93, 200, 322, 437, 484, 47, 201, 608], garrison: [{ uid: 4, count: 5 }] }),
          buildFullGarrisonSlot({ civ: 'Japanese', age: 4, bid: 235, placement: 'front', bldTechs: [199, 50, 93, 200, 322, 437, 484, 47, 201, 608], garrison: [{ uid: 4, count: 5 }] }),
        ],
      },
      {
        label: 'saxon-opener',
        bRows: [{ resolved: saxRes, count: 30 }],
        bBlds: [] as Sim2dSpecialBuildingSlotContext[],
      },
      {
        label: 'jp-castle-garrison',
        bRows: [] as { resolved: typeof saxRes; count: number }[],
        bBlds: [
          buildFullGarrisonSlot({ civ: 'Japanese', age: 4, bid: 82, placement: 'front', bldTechs: [199, 50, 93, 200, 322, 437, 47, 201, 379], garrison: [{ uid: 4, count: 20 }] }),
        ],
      },
    ];
    for (const nc of negCases) {
      const b = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }, { resolved: hRes, count: 30 }], nc.bRows, nc.bBlds.length ? { b: nc.bBlds } : undefined);
      expect(b.enabledHookIds, nc.label).toContain('hussite-cover');
      const r = mustOk(runSim2d({ a: b.a, b: b.b, buildings: b.buildings, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: b.enabledHookIds } }));
      expect(r.summary.specialTelemetry!.a.hussiteMitigated, nc.label).toBe(0);
    }

    // Positive track (3 projectile sources, real double gate, zero probe injection)
    const geoSvan = buildFullGarrisonSlot({ civ: 'Georgians', age: 4, bid: 235, placement: 'front', bldTechs: [923, 199, 200, 201], garrison: [] });
    const posBld = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }, { resolved: hcRes, count: 30 }], [], { b: [geoSvan, geoSvan, geoSvan] });
    expect(posBld.enabledHookIds).toContain('hussite-cover');
    const posBldOut = mustOk(runSim2d({ a: posBld.a, b: posBld.b, buildings: posBld.buildings, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: posBld.enabledHookIds } }));
    expect(posBldOut.summary.specialTelemetry!.a.hussiteMitigated).toBeGreaterThan(0);

    const posOpener = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }, { resolved: hcRes, count: 30 }], [{ resolved: saxRes, count: 30 }]);
    expect(posOpener.enabledHookIds).toContain('hussite-cover');
    const posOpenerOut = mustOk(runSim2d({ a: posOpener.a, b: posOpener.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: posOpener.enabledHookIds } }));
    expect(posOpenerOut.summary.specialTelemetry!.a.hussiteMitigated).toBeGreaterThan(0);

    // P2-3: Britons garrison positive explicitly sets selectedTechIds: [] on buildings + full-tech garrison 5×530
    const brTower = buildFullGarrisonSlot({ civ: 'Britons', age: 4, bid: 79, placement: 'front', bldTechs: [], garrison: [{ uid: 530, count: 5, techs: 'f' }] });
    const posGar = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }, { resolved: hcRes, count: 30 }], [], { b: [brTower, brTower, brTower] });
    expect(posGar.enabledHookIds).toContain('hussite-cover');
    const posGarOut = mustOk(runSim2d({ a: posGar.a, b: posGar.b, buildings: posGar.buildings, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: posGar.enabledHookIds } }));
    expect(posGarOut.summary.specialTelemetry!.a.hussiteMitigated).toBeGreaterThan(0);

    // Counter-examples: soloHussite & Varangian 2703/2704 with/without tech 1474
    const solo = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }], [{ resolved: mustRes({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 20 }]);
    expect(solo.enabledHookIds).not.toContain('hussite-cover');
    const varNo1474 = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }, { resolved: hRes, count: 30 }], [{ resolved: mustRes({ uid: 2704, civ: 'Varangians', age: 4, techs: [] }), count: 10 }]);
    expect(varNo1474.enabledHookIds).not.toContain('hussite-cover');
    const varWith1474 = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }, { resolved: hRes, count: 30 }], [{ resolved: mustRes({ uid: 2704, civ: 'Varangians', age: 4, techs: [1474] }), count: 10 }]);
    expect(varWith1474.enabledHookIds).toContain('hussite-cover');
    expect(detectScriptedUnmodeled({ unit: wRes.u, civ: 'Bohemians', selectedTechs: [], allies: [], opponents: [] })).toEqual([]);
  }, 15_000);

  it('AC-4 + P2-1 + P2-4 + P2-5: standby pill frame-0 sync & FIFO min-damage attribution', () => {
    const wRes = mustRes({ uid: 1704, civ: 'Bohemians', age: 4, techs: 'f' });

    // P2-4 & P2-1: sheltered allies -> frame 0 r(3) === 0 and no false "战车阵亡" pill
    const shelAlly = buildFullGarrisonSlot({ civ: 'Bohemians', age: 4, bid: 82, placement: 'rear', garrison: [{ uid: 359, count: 5 }] });
    const standby = buildSim2dSpecialBundle(ctx, [{ resolved: wRes, count: 8 }], [{ resolved: mustRes({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 20 }], { a: [shelAlly] });
    const standbyOut = mustOk(runSim2d({ a: standby.a, b: standby.b, buildings: standby.buildings, options: { seed: 258015, enabledHookIds: standby.enabledHookIds, recordReplay: true } }));
    expect(standbyOut.replay!.sideSpecialFrames![3]).toBe(0);
    const standbyVm = buildSim2dReplayViewModel({
      kind: 'mixed', summary: standbyOut.summary, replay: standbyOut.replay!,
      aRows: standby.a, bRows: standby.b, buildings: standby.buildings, aCivZh: '波希米亚', bCivZh: '不列颠',
    });
    expect(getSim2dFrameMetrics(standbyVm, 0).a.specialPills.some((p) => p.label.includes('战车阵亡'))).toBe(false);

    // P2-5: same-tick FIFO multi-hit where Shot 1 is 1->1 (zero mitigatedDamage) via garrison (-1) and Shot 2 is 8->4 via field (0)
    const wagonF = makeUnitFighter(1704, 'Bohemians', 4);
    const allyF = makeUnitFighter(5, 'Bohemians', 4);
    const fifoInput: Sim2dInput = {
      a: [{ uid: 1704, count: 1, fighter: wagonF, special: { hussiteCover: true } }, { uid: 5, count: 1, fighter: allyF }],
      b: [{ uid: 492, count: 1, fighter: makeUnitFighter(492, 'Britons', 4) }],
      buildings: { a: [{ bid: 82, placement: 'rear', fighter: makeBuilding(82, 'Bohemians', 4, 'rear').fighter, capacity: 20, primaryShots: 1, garrison: [{ uid: 1704, count: 1, fighter: wagonF, special: { hussiteCover: true } }] }] },
    };
    const fifoTel = createSpecialMechTelemetry(2, 1);
    const fifoHook = createHussiteCoverHook(fifoInput, fifoTel, createSpecialLookup(fifoInput));
    const mkUnit = (over: Partial<Sim2dRuntimeUnit>): Sim2dRuntimeUnit => ({
      id: 0, side: 'a', sideSign: 1, rowIndex: 0, formationRowIndex: 0, slotInRow: 0, uid: 1704, fighter: wagonF,
      collisionRadius: 0.5, outlineRadius: 0.8, combatRadius: 0.8, speed: 1, minRange: 0, attackDelay: 0,
      projectileSpeed: 7, accuracyDispersion: 0, blastAttackLevel: 0, friendlyFireDamage: 1, hasGuidance: false,
      entityKind: 'field', isDynamicSpawn: false, maxHp: 100, hp: 100, alive: true, x: 0, y: 0, vx: 0, vy: 0,
      facing: 0, state: 0, targetId: -1, nextAttackStartAt: 0, lastWindupStartAt: 0, windupStartAt: null,
      windupEndAt: null, windupTargetId: -1, windupIsRangedCharge: false, attackFlashUntil: -1,
      hasAttackedBefore: false, lastAttackAt: 0, stuckTime: 0, lastProgressDist: 99, rngState: 1, activeBurst: null, lastWindupEndAt: 0,
      special: { charge: 0, maxCharge: 0, shieldCharges: 0, kills: 0, killStacks: 0, bonusAttack: 0, bonusMaxHp: 0, armorStripMelee: 0, armorStripPierce: 0, auraSpeedMult: 1, auraReloadReduce: 0, auraRegenPerSec: 0, formationAttackBonus: 0, formationArmorBonus: 0, formationHpBonus: 0, formationHpPct: 0, meleeShieldMax: 0, meleeShieldCharge: 0, meleeShieldCharges: 0, dotInstances: [], slowSpeedMult: 1, slowUntil: -1, atkSpeedExpiries: [], attackSpeedReduce: 0, lowHpTransformed: false, lowHpAttackDelta: 0, lowHpMeleeArmorDelta: 0, lowHpPierceArmorDelta: 0, lowHpSpeedDelta: 0, lowHpRofDelta: 0, rangedCharge: 0, rangedChargeMax: 0 },
      ...over,
    });
    const garWagon = mkUnit({ id: 10, rowIndex: -1, entityKind: 'garrison', isDynamicSpawn: true, spawnKind: 'garrison', buildingIndex: 0, garrisonGroupIndex: 0, x: 0, y: 0 });
    const fieldWagon = mkUnit({ id: 11, rowIndex: 0, entityKind: 'field', isDynamicSpawn: false, x: 2, y: 0 });
    const ally = mkUnit({ id: 12, rowIndex: 1, uid: 5, fighter: allyF, x: -2, y: 0 });
    const enemy = mkUnit({ id: 13, side: 'b', sideSign: -1, rowIndex: 0, uid: 492, x: 4, y: 0 });
    const noopCtx = { time: 0, dt: 0.05, units: [garWagon, fieldWagon, ally, enemy], spawnUnit: () => null, spawnProjectile: () => {}, emitEffect: () => {} };
    fifoHook.onSpawn?.(noopCtx, garWagon);
    fifoHook.onSpawn?.(noopCtx, fieldWagon);
    fifoHook.onSpawn?.(noopCtx, ally);
    const proj = { id: 1, attackerId: 13, attackerSide: 'b', attackerRowIndex: 0, startX: 4, startY: 0, dirX: -1, dirY: 0 } as Sim2dRuntimeProjectile;
    expect(fifoHook.onProjectileIntercept?.(noopCtx, proj, ally)).toEqual({ action: 'mitigate', multiplier: 0.5 });
    garWagon.alive = false;
    expect(fifoHook.onProjectileIntercept?.(noopCtx, proj, ally)).toEqual({ action: 'mitigate', multiplier: 0.5 });
    fifoHook.onHit?.(noopCtx, enemy, ally, { damage: 1, appliedDamage: 1, isStray: false, isSplash: false, isPassThrough: false, isMelee: false, wasMitigated: true });
    fifoHook.onHit?.(noopCtx, enemy, ally, { damage: 4, appliedDamage: 4, isStray: false, isSplash: false, isPassThrough: false, isMelee: false, mitigatedDamage: 4, wasMitigated: true });
    expect(fifoTel.a.hussiteMitigated).toBe(4);
    expect(fifoTel.a.rows[0]!.hussiteMitigated).toBe(4);
    fifoHook.onAfterDamageCommit?.(noopCtx);

    const fifoTel2 = createSpecialMechTelemetry(2, 1);
    const fifoHook2 = createHussiteCoverHook(fifoInput, fifoTel2, createSpecialLookup(fifoInput));
    garWagon.alive = true;
    fifoHook2.onSpawn?.(noopCtx, garWagon);
    fifoHook2.onSpawn?.(noopCtx, fieldWagon);
    fifoHook2.onSpawn?.(noopCtx, ally);
    fifoHook2.onProjectileIntercept?.(noopCtx, proj, ally);
    garWagon.alive = false;
    fifoHook2.onProjectileIntercept?.(noopCtx, proj, ally);
    fifoHook2.onHit?.(noopCtx, enemy, ally, { damage: 4, appliedDamage: 4, isStray: false, isSplash: false, isPassThrough: false, isMelee: false, mitigatedDamage: 4, wasMitigated: true });
    fifoHook2.onHit?.(noopCtx, enemy, ally, { damage: 4, appliedDamage: 4, isStray: false, isSplash: false, isPassThrough: false, isMelee: false, mitigatedDamage: 4, wasMitigated: true });
    expect(fifoTel2.a.hussiteMitigated).toBe(8);
    expect(fifoTel2.a.rows[0]!.hussiteMitigated).toBe(4);

    const geoTel = createSpecialMechTelemetry(2, 1);
    const geoHook = createHussiteCoverHook(fifoInput, geoTel, createSpecialLookup(fifoInput));
    fieldWagon.x = 0; fieldWagon.y = 0; fieldWagon.alive = true;
    ally.x = -2; ally.y = 0;
    geoHook.onSpawn?.(noopCtx, fieldWagon);
    geoHook.onSpawn?.(noopCtx, ally);
    expect(geoHook.onProjectileIntercept?.(noopCtx, { ...proj, startX: 4, startY: 0 }, ally)).toEqual({ action: 'mitigate', multiplier: 0.5 });
    expect(geoHook.onProjectileIntercept?.(noopCtx, { ...proj, startX: -4, startY: 0 }, ally)).toBeUndefined();
    expect(geoHook.onProjectileIntercept?.(noopCtx, { ...proj, startX: 0, startY: 0 }, ally)).toBeUndefined();

    const lkp = createSpecialLookup(fifoInput);
    expect(unitSpecialConfig(lkp, { ...garWagon, spawnKind: 'dismount' })).toBeUndefined();
  });

  it('AC-5: excludes buildings from melee charge attacks and blocks trample when main hit is melee-shield blocked', () => {
    const emptyCastle: Sim2dBuildingSlotInput = { ...makeBuilding(82, 'Britons', 4, 'front'), primaryShots: 0, fighter: { ...makeBuilding(82, 'Britons', 4, 'front').fighter, canAttack: false } };
    for (const [uid, civ, techs] of [[1657, 'Burgundians', 'f'], [1737, 'Dravidians', 'f'], [1793, 'Romans', 'f']] as const) {
      const b = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid, civ, age: 4, techs }), count: 10 }], []);
      expect(b.enabledHookIds, `${civ} ${uid}`).toContain('charge-attack');
      const r = mustOk(runSim2d({ a: b.a, b: b.b, buildings: { b: [emptyCastle] }, options: { seed: 258020, enabledHookIds: b.enabledHookIds, maxTime: 15 } }));
      expect(r.summary.a.total.damageDealt, `${civ} ${uid} reached castle`).toBeGreaterThan(0);
      expect(r.summary.specialTelemetry!.a.chargeHits, `${civ} ${uid}`).toBe(0);
    }

    const bTrample = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustRes({ uid: 1910, civ: 'Jurchens', age: 4, techs: 'f' }), count: 5 }],
      [{ resolved: mustRes({ uid: 553, civ: 'Byzantines', age: 4, techs: 'f' }), count: 1 }],
    );
    const out = mustOk(runSim2d({ a: bTrample.a, b: bTrample.b, options: { seed: 258021, enabledHookIds: bTrample.enabledHookIds, maxTime: 15 } }));
    const blocks = out.summary.specialTelemetry!.a.meleeShieldBlocks;
    expect(blocks).toBeGreaterThanOrEqual(1);
    expect(blocks).toBeLessThanOrEqual(5);
    const firstBlockEv = out.replay!.events.find((e) => e.kind === 'first_melee_shield_break' && e.side === 'a')!;
    expect(firstBlockEv).toBeDefined();
    let firstFrame = 0;
    for (let f = 0; f < out.replay!.frameCount; f++) {
      if ((out.replay!.times[f] ?? 0) >= firstBlockEv.t - 1e-6) { firstFrame = f; break; }
    }
    expect(out.replay!.sideSpecialFrames![firstFrame * 2 * SIM2D_SIDE_SPECIAL_STRIDE + 13]).toBe(1);
  });

  it('AC-6 + P2-1: isolated unit-aura + low-hp-transform fixture asserts exact 4 onUnitHealed notifications & 1 revert (zero regen interference)', () => {
    const liubei = mustRes({ uid: 1966, civ: 'Shu', age: 4, techs: 'f' });
    const wu = mustRes({ uid: 1974, civ: 'Wu', age: 4, techs: 'f' });
    const halb = mustRes({ uid: 359, civ: 'Franks', age: 4, techs: 'f' });
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: liubei, count: 1 }, { resolved: wu, count: 1 }], [{ resolved: halb, count: 3 }]);

    let healNotifies = 0;
    const out = mustOk(runSim2d(
      {
        a: bundle.a, b: bundle.b,
        options: { seed: 258030, maxTime: 0.2, enabledHookIds: ['unit-aura', 'low-hp-transform'] },
      },
      {
        hooks: [{
          id: 'test-spy-on-unit-healed',
          onSpawn(_ctx, u) {
            if (u.side === 'a' && u.uid === 1974) u.hp = 44.99;
          },
          onUnitHealed(_ctx, u) {
            if (u.side === 'a' && u.uid === 1974) healNotifies++;
          },
        }],
      },
    ));
    const telA = out.summary.specialTelemetry!.a;
    expect(healNotifies).toBe(4);
    expect(telA.lowHpRevertCount).toBe(1);
    expect(telA.auraHealed).toBeCloseTo(0.15, 6);

    for (const mode of ['full', 'dead'] as const) {
      let notifies = 0;
      mustOk(runSim2d(
        {
          a: bundle.a, b: bundle.b,
          options: { seed: 258031, maxTime: 0.2, enabledHookIds: ['unit-aura', 'low-hp-transform'] },
        },
        {
          hooks: [{
            id: `test-spy-${mode}`,
            onSpawn(_ctx, u) {
              if (mode === 'dead' && u.side === 'a' && u.uid === 1974) {
                u.hp = 0;
                u.alive = false;
              }
            },
            onUnitHealed(_ctx, u) {
              if (u.side === 'a' && u.uid === 1974) notifies++;
            },
          }],
        },
      ));
      expect(notifies, mode).toBe(0);
    }
  });

  it('buildSim2dSpecialBundle forwards opponentHasBuildings to detectScriptedUnmodeled for field, ram garrison, and building garrison (issue 2762)', () => {
    const spy = vi.spyOn(scriptedMod, 'detectScriptedUnmodeled');
    try {
      const wuArcher = mustRes({ uid: 1970, civ: 'Wu', age: 4, techs: [1080] });
      const wuRam = mustRes({ uid: 1258, civ: 'Wu', age: 4, techs: [1080] });
      const pal = mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' });
      const castleB = buildFullGarrisonSlot({ civ: 'Spanish', age: 4, bid: 82, placement: 'front', garrison: [] });
      const wuCastle = buildFullGarrisonSlot({ civ: 'Wu', age: 4, bid: 82, placement: 'front', garrison: [{ uid: 1970, count: 1, techs: [1080], entry: 'enter' }] });
      const callsFor = (bBlds: Sim2dSpecialBuildingSlotContext[] | undefined) => {
        spy.mockClear();
        buildSim2dSpecialBundle(
          ctx,
          [{ resolved: wuArcher, count: 2 }, { resolved: wuRam, count: 1, ramGarrison: { resolved: wuArcher, countPerRam: 1 } }],
          [{ resolved: pal, count: 2 }],
          { a: [wuCastle], ...(bBlds ? { b: bBlds } : {}) },
        );
        return spy.mock.calls.filter(([arg]) => arg.civ === 'Wu').map(([arg]) => [arg.unit.id, arg.opponentHasBuildings]);
      };
      expect(callsFor([castleB])).toEqual([[1970, true], [1258, true], [1970, true], [1970, true]]);
      expect(callsFor(undefined)).toEqual([[1970, false], [1258, false], [1970, false], [1970, false]]);
    } finally {
      spy.mockRestore();
    }
  });
});
