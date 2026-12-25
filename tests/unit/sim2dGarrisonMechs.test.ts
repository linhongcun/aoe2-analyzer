import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { discountedCost } from '../../src/domain/costDiscount';
import {
  runSim2d,
  SIM2D_DEFAULT_SEED,
  SIM2D_SIDE_SPECIAL_STRIDE,
  type Sim2dSummary,
} from '../../src/domain/sim2d';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { weightedCost } from '../../src/domain/weightedCost';
import { DuelFinalLosses } from '../../src/features/duel/components/DuelFinalLosses';
import { availableDefenseBuildings } from '../../src/features/duel/logic/mixedBuildings';
import { getSim2dFrameLossBreakdown } from '../../src/features/duel/logic/sim2dFrameCost';
import { buildSim2dSpecialBundle, type Sim2dSpecialBuildingSlotContext } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, getSim2dFrameMetrics, type Sim2dReplayViewModel } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';
import { gCtx, makeUnitFighter, mustOk, mustRes } from './helpers/sim2dFixtures';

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

function assertI5EndFrame(vm: Sim2dReplayViewModel, summary: Sim2dSummary, side: 'a' | 'b', label: string) {
  const fEnd = Math.max(0, vm.replay.frameCount - 1);
  const fm = getSim2dFrameMetrics(vm, fEnd)[side];
  const sum = summary[side];
  const fl = getSim2dFrameLossBreakdown(vm, fEnd, side);

  expect(fm.alive, `${label} alive`).toBe(sum.total.alive);
  expect(fm.dead, `${label} dead`).toBe(sum.total.lost);
  expect(fm.hp, `${label} hp`).toBeCloseTo(sum.total.hp, 6);
  expect(fm.aliveMaxHp, `${label} aliveMaxHp`).toBe(sum.total.aliveMaxHpTotal);
  expect(fm.dismountedAlive, `${label} dismountedAlive`).toBe(sum.total.dismountedAlive);
  expect(fm.dismountedTotal, `${label} dismountedTotal`).toBe(sum.total.dismountedTotal);
  expect(fm.lostTotal, `${label} lostTotal`).toBeCloseTo(sum.total.lostCost.total, 3);
  expect(fm.mountedLostTotal, `${label} mountedLostTotal`).toBeCloseTo(sum.total.mountedLostCost.total, 3);
  expect(fm.garrisonEjected ?? 0, `${label} garrisonEjected`).toBe((sum.buildings ?? []).reduce((s, b) => s + b.garrisonEjected, 0));
  expect(fm.garrisonEjectedAlive ?? 0, `${label} garrisonEjectedAlive`).toBe((sum.garrison ?? []).reduce((s, g) => s + g.ejectedAlive, 0));
  expect(
    { Food: fl.Food, Wood: fl.Wood, Gold: fl.Gold, Stone: fl.Stone, total: fl.total },
    `${label} frame loss cost`,
  ).toEqual(sum.total.lostCost);
  expect(fl.weighted, `${label} frame loss weighted`).toBeCloseTo(
    weightedCost({ Food: sum.total.lostCost.Food, Wood: sum.total.lostCost.Wood, Gold: sum.total.lostCost.Gold, Stone: sum.total.lostCost.Stone }),
    2,
  );
}

describe('sim2d garrison mechs, discounts, chokepoint defer, hussite cover & boundaries', () => {
  it('AC-1: preserves garrison dismount (Bulgarians 2×1251 + 36×1227), zero double-counting & DuelFinalLosses dedup', () => {
    const k1 = buildFullGarrisonSlot({
      civ: 'Bulgarians', age: 4, bid: 1251, placement: 'front',
      garrison: [{ uid: 1227, count: 18, entry: 'enter' }],
    });
    const k2 = buildFullGarrisonSlot({
      civ: 'Bulgarians', age: 4, bid: 1251, placement: 'front',
      garrison: [{ uid: 1227, count: 18, entry: 'enter' }],
    });
    const bPal = mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' });
    const bundle = buildSim2dSpecialBundle(ctx, [], [{ resolved: bPal, count: 40 }], { a: [k1, k2] });
    expect(bundle.enabledHookIds).toContain('dismount');
    expect(() => structuredClone(bundle.buildings)).not.toThrow();

    const out = mustOk(runSim2d({
      a: bundle.a, b: bundle.b, buildings: bundle.buildings,
      options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: bundle.enabledHookIds, recordReplay: true },
    }));
    const telA = out.summary.specialTelemetry!.a;
    expect(telA.dismountCount).toBeGreaterThan(0);
    expect(out.summary.a.total.dismountedTotal).toBe(telA.dismountCount);
    expect(out.summary.a.total.mountedLostCost.total).toBeGreaterThanOrEqual(out.summary.a.total.lostCost.total);

    const gList = out.summary.a.garrison!;
    for (const g of gList) {
      expect(g.shelteredAlive + g.ejectedAlive + g.lost).toBe(g.initial);
      expect(g.alive).toBe(g.shelteredAlive + g.ejectedAlive);
      expect(g.hasDismount).toBe(true);
    }

    const vm = buildSim2dReplayViewModel({
      kind: 'mixed', summary: out.summary, replay: out.replay!,
      aRows: bundle.a, bRows: bundle.b, buildings: bundle.buildings, aCivZh: '保加利亚', bCivZh: '法兰克',
    });
    assertI5EndFrame(vm, out.summary, 'a', 'bulgarians-konnik-garrison');
    assertI5EndFrame(vm, out.summary, 'b', 'bulgarians-konnik-garrison-b');

    const lastFrame = vm.replay.frameCount - 1;
    expect(getSim2dFrameMetrics(vm, lastFrame).a.garrisonEjected).toBe(36);

    const html = renderToStaticMarkup(createElement(DuelFinalLosses, { summary: out.summary, vm }));
    const deathRows = html.match(/data-t="duel-garrison-death-\d+"/g) ?? [];
    expect(deathRows.length).toBe(gList.reduce((s, g) => s + g.lost, 0));

    // Check intermediate frame with mounted dead and dismount alive does not prematurely charge full cost
    let checkedMid = false;
    for (let f = 1; f < lastFrame; f++) {
      const fm = getSim2dFrameMetrics(vm, f).a;
      if (fm.dismountedAlive > 0 && fm.mountedLostTotal > fm.lostTotal) {
        checkedMid = true;
        break;
      }
    }
    expect(checkedMid).toBe(true);
  });

  it('AC-1: preserves Jurchen melee-shield, Chinese secondary-projectile & Saxon ranged-charge in garrison', () => {
    // Jurchen 1x82 + 20x1910 vs 30x569
    const jSlot = buildFullGarrisonSlot({ civ: 'Jurchens', age: 4, bid: 82, placement: 'front', garrison: [{ uid: 1910, count: 20, entry: 'created' }] });
    const jBundle = buildSim2dSpecialBundle(ctx, [], [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 30 }], { a: [jSlot] });
    const jOut = mustOk(runSim2d({ a: jBundle.a, b: jBundle.b, buildings: jBundle.buildings, options: { seed: 258001, enabledHookIds: jBundle.enabledHookIds } }));
    const jVm = buildSim2dReplayViewModel({
      kind: 'mixed', summary: jOut.summary, replay: jOut.replay!,
      aRows: jBundle.a, bRows: jBundle.b, buildings: jBundle.buildings, aCivZh: '女真', bCivZh: '法兰克',
    });
    expect(jOut.summary.specialTelemetry!.a.meleeShieldBlocks).toBeGreaterThan(0);
    expect(jVm.activeLegendMechs).toContain('melee-shield');

    // Chinese 1x82 + 20x73 vs 40x569
    const cSlot = buildFullGarrisonSlot({ civ: 'Chinese', age: 4, bid: 82, placement: 'front', garrison: [{ uid: 73, count: 20, entry: 'created' }] });
    const cBundle = buildSim2dSpecialBundle(ctx, [], [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 40 }], { a: [cSlot] });
    const cOut = mustOk(runSim2d({ a: cBundle.a, b: cBundle.b, buildings: cBundle.buildings, options: { seed: 258002, enabledHookIds: cBundle.enabledHookIds } }));
    expect(cOut.summary.specialTelemetry!.a.secondaryHits).toBeGreaterThan(0);
    expect(cOut.summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);

    // Saxons 1x82 + 15x2706 (ranged-charge opener) vs 30x569
    const sSlot = buildFullGarrisonSlot({ civ: 'Saxons', age: 4, bid: 82, placement: 'front', garrison: [{ uid: 2706, count: 15, entry: 'created' }] });
    const sBundle = buildSim2dSpecialBundle(ctx, [], [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 30 }], { a: [sSlot] });
    const sOut = mustOk(runSim2d({ a: sBundle.a, b: sBundle.b, buildings: sBundle.buildings, options: { seed: 258003, enabledHookIds: sBundle.enabledHookIds } }));
    expect(sOut.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    expect(sOut.summary.a.garrison![0]!.shotsFired).toBeGreaterThan(0);
  });

  it('AC-1 + P1-1: pure garrison Liu Bei (zero field rows) syncs auraSourceState 0 -> 1 on eject and heals damaged ally with notifyUnitHealed', () => {
    const shuSlot = buildFullGarrisonSlot({
      civ: 'Shu', age: 4, bid: 82, placement: 'front',
      garrison: [
        { uid: 1966, count: 1, entry: 'created' },
        { uid: 1961, count: 5, entry: 'enter' },
      ],
    });
    const bundle = buildSim2dSpecialBundle(
      ctx, [],
      [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 25 }],
      { a: [shuSlot] },
    );
    expect(bundle.enabledHookIds).toContain('unit-aura');

    let healedCalls = 0;
    const out = mustOk(runSim2d(
      { a: bundle.a, b: bundle.b, buildings: bundle.buildings, options: { seed: 258004, enabledHookIds: bundle.enabledHookIds, recordReplay: true } },
      {
        hooks: [{
          id: 'test-spy-gar-liubei',
          onSpawn(_ctx, unit) {
            if (unit.entityKind === 'garrison' && unit.uid === 1961) unit.hp = Math.max(1, unit.maxHp * 0.5);
          },
          onUnitHealed(_ctx, unit) {
            if (unit.side === 'a') healedCalls++;
          },
        }],
      },
    ));
    const telA = out.summary.specialTelemetry!.a;
    expect(telA.auraPeakCovered).toBeGreaterThan(0);
    expect(telA.auraHealed).toBeGreaterThan(0);
    expect(healedCalls).toBeGreaterThan(0);

    const rp = out.replay!;
    // Frame 0 sheltered -> auraSourceState === 0
    expect(rp.sideSpecialFrames![9]).toBe(0);
    // Exact eject force-capture frame -> auraSourceState === 1
    const ejectEv = rp.events.find((e) => e.kind === 'garrison_ejected' && e.side === 'a')!;
    let ejectFrame = -1;
    for (let f = 0; f < rp.frameCount; f++) {
      if ((rp.times[f] ?? 0) >= ejectEv.t + 0.05 - 1e-6) { ejectFrame = f; break; }
    }
    expect(ejectFrame).toBeGreaterThan(0);
    expect(rp.sideSpecialFrames![ejectFrame * 2 * SIM2D_SIDE_SPECIAL_STRIDE + 9]).toBe(1);
  });

  it('AC-1 + I6 + P1-2 + P1-3: kill-scaling no double stack on garrison Konnik, dynamic aliveMaxHp I5 alignment, non-field attribution & mirror symmetry', () => {
    // I6: Wei 1951 killing garrisoned Konnik 1227 gains only 1 stack (on dismount death, not mounted death)
    const kSlotRaw = buildFullGarrisonSlot({ civ: 'Bulgarians', age: 4, bid: 82, placement: 'front', garrison: [{ uid: 1227, count: 1, entry: 'created' }] });
    const kSlot: Sim2dSpecialBuildingSlotContext = {
      slot: { ...kSlotRaw.slot, primaryShots: 0, fighter: { ...kSlotRaw.slot.fighter, hp: 10, canAttack: false } },
      garrison: kSlotRaw.garrison,
    };
    const i6Bundle = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 1951, civ: 'Wei', age: 4, techs: 'f' }), count: 4 }], [], { b: [kSlot] });
    const i6Out = mustOk(runSim2d({ a: i6Bundle.a, b: i6Bundle.b, buildings: i6Bundle.buildings, options: { seed: 258005, enabledHookIds: i6Bundle.enabledHookIds } }));
    expect(i6Out.summary.specialTelemetry!.b.dismountCount).toBe(1);
    expect(i6Out.summary.specialTelemetry!.a.totalKillStacksGained).toBe(1);
    expect(i6Out.summary.specialTelemetry!.a.maxKillStacks).toBe(1);

    // P1-3 (a): Field Wei 10x1951 + rear castle vs 3x359
    const weiBld = buildFullGarrisonSlot({ civ: 'Wei', age: 4, bid: 82, placement: 'rear', garrison: [] });
    const weiField = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustRes({ uid: 1951, civ: 'Wei', age: 4, techs: 'f' }), count: 10 }],
      [{ resolved: mustRes({ uid: 359, civ: 'Britons', age: 4, techs: 'f' }), count: 3 }],
      { a: [weiBld] },
    );
    const weiOut = mustOk(runSim2d({ a: weiField.a, b: weiField.b, buildings: weiField.buildings, options: { seed: 258006, enabledHookIds: weiField.enabledHookIds } }));
    const weiVm = buildSim2dReplayViewModel({
      kind: 'mixed', summary: weiOut.summary, replay: weiOut.replay!,
      aRows: weiField.a, bRows: weiField.b, buildings: weiField.buildings, aCivZh: '魏', bCivZh: '不列颠',
    });
    expect(weiOut.summary.specialTelemetry!.a.totalKillStacksGained).toBeGreaterThan(0);
    assertI5EndFrame(weiVm, weiOut.summary, 'a', 'wei-field-growth-with-castle');
    assertI5EndFrame(weiVm, weiOut.summary, 'b', 'wei-field-growth-with-castle-b');

    // P1-3 (b): Garrisoned Wei 10x1951 inside castle vs 8x569 (garrison growth surviving)
    const weiGarBld = buildFullGarrisonSlot({ civ: 'Wei', age: 4, bid: 82, placement: 'front', garrison: [{ uid: 1951, count: 10, entry: 'created' }] });
    const weiGarBundle = buildSim2dSpecialBundle(ctx, [], [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 8 }], { a: [weiGarBld] });
    const weiGarOut = mustOk(runSim2d({ a: weiGarBundle.a, b: weiGarBundle.b, buildings: weiGarBundle.buildings, options: { seed: 258007, enabledHookIds: weiGarBundle.enabledHookIds } }));
    const weiGarVm = buildSim2dReplayViewModel({
      kind: 'mixed', summary: weiGarOut.summary, replay: weiGarOut.replay!,
      aRows: weiGarBundle.a, bRows: weiGarBundle.b, buildings: weiGarBundle.buildings, aCivZh: '魏', bCivZh: '法兰克',
    });
    expect(weiGarOut.summary.specialTelemetry!.a.totalKillStacksGained).toBeGreaterThan(0);
    assertI5EndFrame(weiGarVm, weiGarOut.summary, 'a', 'wei-garrison-growth');

    // P1-3 (c): Shu coiled-serpent 1070 with rear castle (staggered)
    const shuRear = buildFullGarrisonSlot({ civ: 'Shu', age: 4, bid: 82, placement: 'rear', garrison: [] });
    const shuBundle = buildSim2dSpecialBundle(
      ctx,
      [
        { resolved: mustRes({ uid: 359, civ: 'Shu', age: 4, techs: 'f' }), count: 20 },
        { resolved: mustRes({ uid: 1961, civ: 'Shu', age: 4, techs: 'f' }), count: 15 },
        { resolved: mustRes({ uid: 1966, civ: 'Shu', age: 4, techs: 'f' }), count: 1 },
      ],
      [{ resolved: mustRes({ uid: 569, civ: 'Franks', age: 4, techs: 'f' }), count: 8 }],
      { a: [shuRear] },
    );
    const shuOut = mustOk(runSim2d({
      a: shuBundle.a, b: shuBundle.b, buildings: shuBundle.buildings,
      options: { seed: 258008, enabledHookIds: shuBundle.enabledHookIds, formation: 'staggered' },
    }));
    const shuVm = buildSim2dReplayViewModel({
      kind: 'mixed', summary: shuOut.summary, replay: shuOut.replay!,
      aRows: shuBundle.a, bRows: shuBundle.b, buildings: shuBundle.buildings, aCivZh: '蜀', bCivZh: '法兰克',
    });
    assertI5EndFrame(shuVm, shuOut.summary, 'a', 'shu-coiled-serpent-with-castle');

    // P1-2: Non-field attribution: empty Tupi Curare tower (no garrison!) produces poison from building
    const tupiTower = compileSim2dBuildingSlot(gCtx, { civ: 'Tupi', age: 4, buildingId: 79, placement: 'front', selectedTechIds: [1393] }).slot!;
    const tupiOnly = mustOk(runSim2d({
      a: [], b: [{ uid: 492, count: 6, fighter: makeUnitFighter(492, 'Britons', 4) }],
      buildings: { a: [tupiTower] }, options: { seed: 207423, maxTime: 25 },
    }));
    expect(tupiOnly.summary.specialTelemetry!.a.rows).toEqual([]);
    expect(tupiOnly.summary.specialTelemetry!.a.poisonTriggers).toBeGreaterThan(0);
    expect(tupiOnly.summary.specialTelemetry!.a.poisonDamage).toBeGreaterThan(0);

    // No special mechs & no building DoT -> specialTelemetry is undefined
    const plain = mustOk(runSim2d({
      a: [{ uid: 359, count: 4, fighter: makeUnitFighter(359, 'Britons', 4) }],
      b: [{ uid: 359, count: 4, fighter: makeUnitFighter(359, 'Britons', 4) }],
      options: { seed: 258009 },
    }));
    expect(plain.summary.specialTelemetry).toBeUndefined();
  });

  it('AC-2 + P2-3: verifies all 668 buildable civ×building×age combos (exactly 30 discounted across 5 civs, 638 unchanged)', () => {
    let buildableCount = 0;
    const changedByCiv = new Map<string, number>();

    for (const civ of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        const avail = availableDefenseBuildings(gCtx, civ.en, age);
        for (const b of avail) {
          buildableCount++;
          const compiled = compileSim2dBuildingSlot(gCtx, { civ: civ.en, age, buildingId: b.id, placement: 'front', selectedTechIds: [] });
          expect(compiled.ok, `${civ.en} age ${age} bldg ${b.id}`).toBe(true);
          const want = discountedCost(b, civ.en, age).cost;
          expect(compiled.slot!.fighter.cost, `${civ.en} age ${age} bldg ${b.id} cost`).toEqual(want);
          const isChanged = Object.keys(b.cost).some((k) => (want[k as keyof typeof want] ?? 0) !== (b.cost[k as keyof typeof b.cost] ?? 0));
          if (isChanged) changedByCiv.set(civ.en, (changedByCiv.get(civ.en) ?? 0) + 1);
        }
      }
    }

    expect(buildableCount).toBe(668);
    expect(Object.fromEntries([...changedByCiv.entries()].sort())).toEqual({
      Britons: 2,
      Bulgarians: 4,
      Franks: 2,
      Incas: 12,
      Malians: 10,
    });
    expect([...changedByCiv.values()].reduce((s, n) => s + n, 0)).toBe(30);
    expect(compileSim2dBuildingSlot(gCtx, { civ: 'Franks', age: 4, buildingId: 82, placement: 'front', selectedTechIds: [] }).slot!.fighter.cost).toEqual({ Stone: 487.5, Wood: 0 });
    expect(compileSim2dBuildingSlot(gCtx, { civ: 'Incas', age: 2, buildingId: 79, placement: 'front', selectedTechIds: [] }).slot!.fighter.cost).toEqual({ Wood: 35, Stone: 106 });
    expect(compileSim2dBuildingSlot(gCtx, { civ: 'Malians', age: 2, buildingId: 79, placement: 'front', selectedTechIds: [] }).slot!.fighter.cost).toEqual({ Wood: 30, Stone: 125 });
    expect(compileSim2dBuildingSlot(gCtx, { civ: 'Britons', age: 3, buildingId: 109, placement: 'front', selectedTechIds: [] }).slot!.fighter.cost).toEqual({ Wood: 137.5, Stone: 100 });
    expect(compileSim2dBuildingSlot(gCtx, { civ: 'Bulgarians', age: 1, buildingId: 109, placement: 'front', selectedTechIds: [] }).slot!.fighter.cost).toEqual({ Wood: 275, Stone: 50 });
  });
});
