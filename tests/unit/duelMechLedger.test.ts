/**
 * issue 2586：二期机制贡献账本单测（蓄力精确残血公式、闪避盾吸收伤、副弹丸、
 * 46 标量五类分账、纯驻军峰值侧级明细行、缺行无数据阻断、图皮 0 驻军箭毒与 4 份新 CSS duelCssOnly）。
 */
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { runSim2d, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d';
import { buildDuelMechLedgerModel, LEDGER_CUMULATIVE_KEYS, LEDGER_INSTANT_KEYS, LEDGER_NULLABLE_TIME_KEYS, LEDGER_PEAK_KEYS, LEDGER_UNIQUE_KEYS, NON_FIELD_CUMULATIVE_LABEL, resolveStrictRowTelemetry } from '../../src/features/duel/logic/duelMechLedgerView';
import { summarizeContribution } from '../../src/features/duel/logic/duelMechLedgerTelemetry';
import { buildModeledMechanismView } from '../../src/features/duel/logic/duelModeledCopy';
import { isUnavail, resolve, selectedTechsOf } from '../../src/features/duel/logic/duelSide';
import { buildMixedSimSetup } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
import { buildMixedPresetInput } from '../../src/features/duel/logic/mixedPresets';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
// @ts-expect-error 纯 JS 样式校验脚本
import { duelCssOnly } from '../../scripts/ci-scope.mjs';
import { ctx } from './helpers';

describe('issue 2586: chargeBonusDamage, shieldBlockedDamage, secondaryHits/Damage', () => {
  it('computes exact Urumi chargeBonusDamage (primary + blast) and matches across recordReplay on/off', () => {
    const urumi = resolve(ctx, CORE.unitById, { uid: 1737, civ: 'Dravidians', age: 4, ageSet: true, techs: 'f' }, 1737);
    const pal = resolve(ctx, CORE.unitById, { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' }, 569);
    if (isUnavail(urumi) || isUnavail(pal)) throw new Error('expected valid');
    const b = buildSim2dSpecialBundle(ctx, [{ resolved: urumi, count: 20 }], [{ resolved: pal, count: 15 }]);
    const rTrue = runSim2d({ a: b.a, b: b.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: b.enabledHookIds } });
    const rFalse = runSim2d({ a: b.a, b: b.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: b.enabledHookIds } });
    expect(rTrue.status === 'ok' && rFalse.status === 'ok').toBe(true);
    if (rTrue.status === 'ok' && rFalse.status === 'ok') {
      const bonusTrue = rTrue.summary.specialTelemetry!.a.chargeBonusDamage;
      const bonusFalse = rFalse.summary.specialTelemetry!.a.chargeBonusDamage;
      expect(bonusTrue).toBe(bonusFalse);
      expect(bonusTrue).toBe(324 + 885);
    }
  });

  it('tracks Shrivamsha shieldBlockedDamage and Chu Ko Nu secondaryHits/secondaryDamage', () => {
    const shriv = resolve(ctx, CORE.unitById, { uid: 1753, civ: 'Gurjaras', age: 4, ageSet: true, techs: 'f' }, 1753);
    const arb = resolve(ctx, CORE.unitById, { uid: 492, civ: 'Britons', age: 4, ageSet: true, techs: 'f' }, 492);
    if (isUnavail(shriv) || isUnavail(arb)) throw new Error('expected valid');
    const b1 = buildSim2dSpecialBundle(ctx, [{ resolved: shriv, count: 10 }], [{ resolved: arb, count: 20 }]);
    const r1 = runSim2d({ a: b1.a, b: b1.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: b1.enabledHookIds } });
    expect(r1.status).toBe('ok');
    if (r1.status === 'ok') {
      expect(r1.summary.specialTelemetry!.a.shieldBlocks).toBeGreaterThan(0);
      expect(r1.summary.specialTelemetry!.a.shieldBlockedDamage).toBeGreaterThan(0);
    }

    const ckn = resolve(ctx, CORE.unitById, { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' }, 559);
    const pal = resolve(ctx, CORE.unitById, { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' }, 569);
    if (isUnavail(ckn) || isUnavail(pal)) throw new Error('expected valid');
    const b2 = buildSim2dSpecialBundle(ctx, [{ resolved: ckn, count: 15 }], [{ resolved: pal, count: 10 }]);
    const r2 = runSim2d({ a: b2.a, b: b2.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: b2.enabledHookIds } });
    expect(r2.status).toBe('ok');
    if (r2.status === 'ok') {
      expect(r2.summary.specialTelemetry!.a.secondaryHits).toBeGreaterThan(0);
      expect(r2.summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);
    }
  });
});

describe('issue 2586 / issue 2628: 53 scalar classification, strict missing-row guard, garrison & Curare', () => {
  it('classifies exactly 53 side telemetry scalars into 5 categories with zero overlap', () => {
    expect(LEDGER_CUMULATIVE_KEYS).toHaveLength(38);
    expect(LEDGER_PEAK_KEYS).toHaveLength(11);
    expect(LEDGER_UNIQUE_KEYS).toHaveLength(1);
    expect(LEDGER_INSTANT_KEYS).toHaveLength(2);
    expect(LEDGER_NULLABLE_TIME_KEYS).toHaveLength(1);
    const all = [
      ...LEDGER_CUMULATIVE_KEYS,
      ...LEDGER_PEAK_KEYS,
      ...LEDGER_UNIQUE_KEYS,
      ...LEDGER_INSTANT_KEYS,
      ...LEDGER_NULLABLE_TIME_KEYS,
    ];
    expect(new Set(all).size).toBe(53);
  });

  it('Wei 0-field garrison renders side-level aura/kill rows without delta label or 0s auraLostAt', () => {
    const input = {
      rule: 'frontline-v3',
      data: 'test',
      a: {
        civ: 'Wei',
        age: '4',
        techs: [],
        rows: [],
        buildings: [{ bid: '82', pos: 'front' as const, garrison: [{ uid: '1954', qty: '1', entry: 'enter' as const }, { uid: '1951', qty: '5', entry: 'enter' as const }] }],
      },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '30' }] },
    };
    const vA = resolveMixedSide(ctx, CORE, input.a, 'a');
    const vB = resolveMixedSide(ctx, CORE, input.b, 'b');
    const envView = buildMixedBattleEnvView(input, { a: vA, b: vB });
    const setup = buildMixedSimSetup({ ctx, input, aView: vA, bView: vB, seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, friendlyFireOnAllies: true, envView });
    const out = runSim2d(setup!.input);
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      const caocao = CORE.unitById[1954]!;
      const model = buildDuelMechLedgerModel({
        entries: [],
        garrisonEntries: [{ side: 'a', name: caocao.zh, unit: caocao, count: 1, ejected: 1, mechs: [{ mechId: 'unit-aura', label: '友军光环' }] }],
        mixed: true,
        group: true,
        engineKind: 'sim2d',
        specialTelemetry: out.summary.specialTelemetry,
        simSummary: out.summary,
      });
      const garRow = model.tableRows.find((r) => r.kind === 'garrison-side');
      expect(garRow).toBeDefined();
      expect(garRow?.unitTitle).toBe(caocao.zh);
      expect(garRow?.contribution).toContain('最高覆盖 5 名');
      if (out.summary.specialTelemetry?.a.auraSourceState === 2) {
        expect(garRow?.contribution).toContain('光环源已全灭');
      }
      if (out.summary.specialTelemetry?.a.auraLostAt == null) {
        expect(garRow?.contribution).not.toContain('0 秒');
        expect(garRow?.contribution).not.toContain('秒撤销');
      }
      expect(garRow?.unitTitle).not.toBe(NON_FIELD_CUMULATIVE_LABEL);
    }
  });

  it('R1 P1-4: 1 Elite Urumi vs 25 Arbalester reports idle (not triggered), zero-output reports triggered-zero, and Obuch 20v15 adds B receiving peak', () => {
    const urumi = resolve(ctx, CORE.unitById, { uid: 1737, civ: 'Dravidians', age: 4, ageSet: true, techs: 'f' }, 1737);
    const arb = resolve(ctx, CORE.unitById, { uid: 492, civ: 'Britons', age: 4, ageSet: true, techs: 'f' }, 492);
    if (isUnavail(urumi) || isUnavail(arb)) throw new Error('expected valid');
    const ub = buildSim2dSpecialBundle(ctx, [{ resolved: urumi, count: 1 }], [{ resolved: arb, count: 25 }]);
    const urumiOut = runSim2d({
      a: ub.a,
      b: ub.b,
      options: { recordReplay: false, seed: SIM2D_DEFAULT_SEED, enabledHookIds: ub.enabledHookIds },
    });
    expect(urumiOut.status).toBe('ok');
    if (urumiOut.status === 'ok') {
      expect(urumiOut.summary.specialTelemetry?.a.chargeHits).toBe(0);
      const model = buildDuelMechLedgerModel({
        entries: [
          { side: 'a', badge: 'A', unit: urumi.u, civ: urumi.civ, age: urumi.age, selectedTechs: selectedTechsOf(urumi), rowIndex: 0, count: 1 },
          { side: 'b', badge: 'B', unit: arb.u, civ: arb.civ, age: arb.age, selectedTechs: selectedTechsOf(arb), rowIndex: 0, count: 25 },
        ],
        group: true,
        engineKind: 'sim2d',
        activeSim2dMechs: new Set(['charge-attack']),
        specialTelemetry: urumiOut.summary.specialTelemetry,
        simSummary: urumiOut.summary,
      });
      const row = model.tableRows.find((r) => r.side === 'a' && r.mechId === 'charge-attack');
      expect(row?.status).toBe('idle');
      expect(row?.statusLabel).toBe('已启用 · 本局未触发');
    }

    // 触发但零输出
    const zeroRow = {
      ...Object.fromEntries(LEDGER_CUMULATIVE_KEYS.map((k) => [k, 0])),
      ...Object.fromEntries(LEDGER_PEAK_KEYS.map((k) => [k, 0])),
      slowUniqueTargets: 0,
      auraLostAt: null,
      chargeHits: 2,
      chargeBonusDamage: 0,
    } as never;
    const zeroModel = buildDuelMechLedgerModel({
      entries: [{ side: 'a', badge: 'A', unit: urumi.u, civ: urumi.civ, age: urumi.age, selectedTechs: selectedTechsOf(urumi), rowIndex: 0, count: 1 }],
      group: true,
      engineKind: 'sim2d',
      activeSim2dMechs: new Set(['charge-attack']),
      specialTelemetry: { a: { ...(zeroRow as object), auraCoveredNow: 0, auraSourceState: 0, rows: [zeroRow] }, b: { ...(zeroRow as object), chargeHits: 0, auraCoveredNow: 0, auraSourceState: 0, rows: [] } } as never,
    });
    expect(zeroModel.tableRows.find((r) => r.mechId === 'charge-attack')?.status).toBe('triggered-zero');
    expect(zeroModel.tableRows.find((r) => r.mechId === 'charge-attack')?.statusLabel).toBe('已触发 · 零输出');

    // 精锐奥布奇 20 vs 游侠 15 -> B 承受削甲峰值 -7
    const obuch = resolve(ctx, CORE.unitById, { uid: 1703, civ: 'Poles', age: 4, ageSet: true, techs: 'f' }, 1703);
    const pal = resolve(ctx, CORE.unitById, { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' }, 569);
    if (isUnavail(obuch) || isUnavail(pal)) throw new Error('expected valid');
    const obb = buildSim2dSpecialBundle(ctx, [{ resolved: obuch, count: 20 }], [{ resolved: pal, count: 15 }]);
    const obOut = runSim2d({
      a: obb.a,
      b: obb.b,
      options: { recordReplay: false, seed: SIM2D_DEFAULT_SEED, enabledHookIds: obb.enabledHookIds },
    });
    expect(obOut.status).toBe('ok');
    if (obOut.status === 'ok') {
      const obModel = buildDuelMechLedgerModel({
        entries: [
          { side: 'a', badge: 'A', unit: obuch.u, civ: obuch.civ, age: obuch.age, selectedTechs: selectedTechsOf(obuch), rowIndex: 0, count: 20 },
          { side: 'b', badge: 'B', unit: pal.u, civ: pal.civ, age: pal.age, selectedTechs: selectedTechsOf(pal), rowIndex: 0, count: 15 },
        ],
        group: true,
        engineKind: 'sim2d',
        activeSim2dMechs: new Set(['armor-strip']),
        specialTelemetry: obOut.summary.specialTelemetry,
        simSummary: obOut.summary,
      });
      expect(obModel.tableRows.find((r) => r.side === 'a' && r.mechId === 'armor-strip')?.contribution).toContain('削甲峰值 -7');
      expect(obModel.tableRows.find((r) => r.side === 'b' && r.mechId === 'armor-strip')?.contribution).toContain('承受削甲峰值 -7');
    }
  });

  it('R1 P1-5: unpopped garrison never inherits field kill-scaling, and non-field delta sums all rows', () => {
    const tiger = resolve(ctx, CORE.unitById, { uid: 1951, civ: 'Wei', age: 4, ageSet: true, techs: 'f' }, 1951);
    const pal = resolve(ctx, CORE.unitById, { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' }, 569);
    if (isUnavail(tiger) || isUnavail(pal)) throw new Error('expected valid');
    const input = {
      rule: 'frontline-v3',
      data: 'test',
      a: { civ: 'Wei', age: '4', techs: ['1062'], rows: [{ uid: '1951', qty: '20' }], buildings: [{ bid: '82', pos: 'front' as const, garrison: [{ uid: '1951', qty: '5', entry: 'enter' as const }] }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '5' }] },
    };
    const vA = resolveMixedSide(ctx, CORE, input.a, 'a');
    const vB = resolveMixedSide(ctx, CORE, input.b, 'b');
    const envView = buildMixedBattleEnvView(input, { a: vA, b: vB });
    const setup = buildMixedSimSetup({ ctx, input, aView: vA, bView: vB, seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, friendlyFireOnAllies: true, envView });
    const out = runSim2d(setup!.input);
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      const model = buildDuelMechLedgerModel({
        entries: [
          { side: 'a', badge: 'A1', unit: tiger.u, civ: 'Wei', age: 4, selectedTechs: selectedTechsOf(tiger), rowIndex: 0, count: 20 },
          { side: 'b', badge: 'B1', unit: pal.u, civ: 'Franks', age: 4, selectedTechs: selectedTechsOf(pal), rowIndex: 0, count: 5 },
        ],
        garrisonEntries: [{ side: 'a', name: tiger.u.zh, unit: tiger.u, count: 5, ejected: 0, mechs: [{ mechId: 'kill-scaling', label: '击杀属性成长' }] }],
        mixed: true,
        group: true,
        engineKind: 'sim2d',
        activeSim2dMechs: new Set(['kill-scaling']),
        specialTelemetry: out.summary.specialTelemetry,
        simSummary: out.summary,
      });
      const garRow = model.tableRows.find((r) => r.kind === 'garrison-side' && r.mechId === 'kill-scaling');
      expect(garRow?.status).toBe('idle');
      expect(garRow?.contribution).toContain('未弹出');
      expect(garRow?.contribution).not.toContain('累计');
    }

    // 确认非野战差额累加全部野战行（即便仅登记第 0 行也不把第 1 行伤害误计为非野战）
    const baseZero = {
      ...Object.fromEntries(LEDGER_CUMULATIVE_KEYS.map((k) => [k, 0])),
      ...Object.fromEntries(LEDGER_PEAK_KEYS.map((k) => [k, 0])),
      slowUniqueTargets: 0,
      auraLostAt: null,
    };
    const r0 = { ...baseZero };
    const r1 = { ...baseZero, secondaryHits: 12, secondaryDamage: 24 };
    const sumModel = buildDuelMechLedgerModel({
      entries: [{ side: 'a', badge: 'A1', unit: tiger.u, civ: 'Wei', age: 4, selectedTechs: selectedTechsOf(tiger), rowIndex: 0, count: 1 }],
      mixed: true,
      group: true,
      engineKind: 'sim2d',
      activeSim2dMechs: new Set(['kill-scaling']),
      specialTelemetry: {
        a: { ...baseZero, secondaryHits: 12, secondaryDamage: 24, auraCoveredNow: 0, auraSourceState: 0, rows: [r0, r1] },
        b: { ...baseZero, auraCoveredNow: 0, auraSourceState: 0, rows: [] },
      } as never,
    });
    expect(sumModel.tableRows.some((r) => r.kind === 'non-field-delta')).toBe(false);
  });

  it('Tupi 0-garrison Watch Tower with Curare emits poisonTriggers into non-field cumulative delta row', () => {
    const input = {
      rule: 'frontline-v3',
      data: 'test',
      a: { civ: 'Tupi', age: '4', techs: ['1393'], rows: [], buildings: [{ bid: '79', pos: 'front' as const }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] },
    };
    const vA = resolveMixedSide(ctx, CORE, input.a, 'a');
    const vB = resolveMixedSide(ctx, CORE, input.b, 'b');
    const envView = buildMixedBattleEnvView(input, { a: vA, b: vB });
    const setup = buildMixedSimSetup({ ctx, input, aView: vA, bView: vB, seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, friendlyFireOnAllies: true, envView });
    const out = runSim2d(setup!.input);
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      expect(out.summary.specialTelemetry?.a.poisonTriggers).toBeGreaterThan(0);
      const model = buildDuelMechLedgerModel({
        entries: [],
        mixed: true,
        group: true,
        engineKind: 'sim2d',
        specialTelemetry: out.summary.specialTelemetry,
        simSummary: out.summary,
      });
      const deltaPoison = model.tableRows.find((r) => r.kind === 'non-field-delta' && r.key === 'a-delta-poisonTriggers');
      expect(deltaPoison?.unitTitle).toBe(NON_FIELD_CUMULATIVE_LABEL);
    }
  });

  it('blocks non-field cumulative delta when any field row telemetry is missing', () => {
    const caocao = resolve(ctx, CORE.unitById, { uid: 1954, civ: 'Wei', age: 4, ageSet: true, techs: 'f' }, 1954);
    if (isUnavail(caocao)) throw new Error('expected valid');
    expect(resolveStrictRowTelemetry({ rows: [] } as never, 0)).toBeUndefined();
    const model = buildDuelMechLedgerModel({
      entries: [{ side: 'a', badge: 'A1', unit: caocao.u, civ: caocao.civ, age: caocao.age, selectedTechs: selectedTechsOf(caocao), rowIndex: 0, count: 1 }],
      mixed: true,
      group: true,
      engineKind: 'sim2d',
      activeSim2dMechs: new Set(['unit-aura']),
      specialTelemetry: {
        a: { auraPeakCovered: 5, rows: [] } as never,
        b: { rows: [] } as never,
      },
    });
    expect(model.tableRows.some((r) => r.status === 'no-data' && r.contribution === '无数据')).toBe(true);
    expect(model.tableRows.some((r) => r.kind === 'non-field-delta')).toBe(false);
  });

  it('R2 P1: dual castles with same unit distinguish ejected vs sheltered in both input orders and emit side-level total once', () => {
    const ckn = resolve(ctx, CORE.unitById, { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' }, 559);
    if (isUnavail(ckn)) throw new Error('expected valid');
    for (const order of [['front', 'rear'] as const, ['rear', 'front'] as const]) {
      const built = buildMixedPresetInput(ctx, CORE, 'test', {
        id: 'dual-castle-r2',
        name: 'dual-castle',
        conditionTag: '平地',
        summary: 'dual-castle',
        fieldCountLabel: '',
        a: {
          civ: 'Chinese',
          rows: [],
          buildings: [
            { bid: '82', pos: order[0], garrison: [{ uid: '559', qty: '5', entry: 'enter' as const }] },
            { bid: '82', pos: order[1], garrison: [{ uid: '559', qty: '5', entry: 'enter' as const }] },
          ],
        },
        b: { civ: 'Franks', rows: [{ uid: '569', qty: '40' }] },
      });
      expect(built.ok).toBe(true);
      if (!built.ok) continue;
      const input = built.input;
      const vA = resolveMixedSide(ctx, CORE, input.a, 'a');
      const vB = resolveMixedSide(ctx, CORE, input.b, 'b');
      const envView = buildMixedBattleEnvView(input, { a: vA, b: vB });
      const setup = buildMixedSimSetup({ ctx, input, aView: vA, bView: vB, seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, friendlyFireOnAllies: true, envView });
      const out = runSim2d(setup!.input);
      expect(out.status).toBe('ok');
      if (out.status !== 'ok') continue;
      const gSums = out.summary.a.garrison ?? [];
      expect(gSums).toHaveLength(2);
      const garrisonEntries = [0, 1].map((bIdx) => {
        const bg = gSums.find((x) => x.buildingIndex === bIdx && x.uid === 559);
        const pos = order[bIdx] === 'front' ? '阵前' : '阵后';
        return {
          side: 'a' as const,
          name: ckn.u.zh,
          unit: ckn.u,
          count: 5,
          ejected: bg?.ejected ?? 0,
          buildingIndex: bIdx,
          placementLabel: `${pos}城堡`,
          mechs: [{ mechId: 'secondary-projectile' as const, label: '独立副弹丸' }],
        };
      });
      const model = buildDuelMechLedgerModel({
        entries: [],
        garrisonEntries,
        mixed: true,
        group: true,
        engineKind: 'sim2d',
        activeSim2dMechs: new Set(['secondary-projectile']),
        specialTelemetry: out.summary.specialTelemetry,
        simSummary: out.summary,
      });
      const garRows = model.tableRows.filter((r) => r.kind === 'garrison-side' && r.mechId === 'secondary-projectile');
      expect(garRows, order.join(',')).toHaveLength(2);
      expect(garRows.filter((r) => r.rowNote.includes('已弹出')), order.join(',')).toHaveLength(1);
      expect(garRows.filter((r) => r.rowNote.includes('未弹出')), order.join(',')).toHaveLength(1);
      expect(new Set(garRows.map((r) => r.key)).size).toBe(2);
    }

    // 合成两座城堡均已弹出同兵种：全侧合计仅首行展示一次
    const baseZero = {
      ...Object.fromEntries(LEDGER_CUMULATIVE_KEYS.map((k) => [k, 0])),
      ...Object.fromEntries(LEDGER_PEAK_KEYS.map((k) => [k, 0])),
      slowUniqueTargets: 0,
      auraLostAt: null,
    };
    const bothPop = buildDuelMechLedgerModel({
      entries: [],
      garrisonEntries: [0, 1].map((bIdx) => ({
        side: 'a' as const, name: ckn.u.zh, unit: ckn.u, count: 5, ejected: 5, buildingIndex: bIdx, placementLabel: bIdx === 0 ? '阵前城堡' : '阵后城堡',
        mechs: [{ mechId: 'secondary-projectile' as const, label: '独立副弹丸' }],
      })),
      mixed: true, group: true, engineKind: 'sim2d', activeSim2dMechs: new Set(['secondary-projectile']),
      specialTelemetry: { a: { ...baseZero, secondaryHits: 56, secondaryDamage: 56, auraCoveredNow: 0, auraSourceState: 0, rows: [] }, b: { ...baseZero, auraCoveredNow: 0, auraSourceState: 0, rows: [] } } as never,
    });
    const popRows = bothPop.tableRows.filter((r) => r.kind === 'garrison-side');
    expect(popRows[0]?.contribution).toContain('56');
    expect(popRows[1]?.contribution).toContain('见上方同机制全侧合计');
  });

  it('R2 P1: Muisca 2 Guecha vs 50 Arbalester reports triggered (not idle) on sub-0.5 heal, and covers 0-zone idle and zero-output branches', () => {
    const guecha = resolve(ctx, CORE.unitById, { uid: 2564, civ: 'Muisca', age: 4, ageSet: true, techs: 'f' }, 2564);
    const arb = resolve(ctx, CORE.unitById, { uid: 492, civ: 'Britons', age: 4, ageSet: true, techs: 'f' }, 492);
    if (isUnavail(guecha) || isUnavail(arb)) throw new Error('expected valid');
    const gb = buildSim2dSpecialBundle(ctx, [{ resolved: guecha, count: 2 }], [{ resolved: arb, count: 50 }]);
    const out = runSim2d({ a: gb.a, b: gb.b, options: { recordReplay: false, seed: SIM2D_DEFAULT_SEED, enabledHookIds: gb.enabledHookIds } });
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      const telA = out.summary.specialTelemetry!.a;
      expect(telA.deathHealZones).toBe(1);
      expect(telA.deathHealHealed).toBeGreaterThan(0);
      expect(telA.deathHealHealed).toBeLessThan(0.5);
      const model = buildDuelMechLedgerModel({
        entries: [
          { side: 'a', badge: 'A', unit: guecha.u, civ: guecha.civ, age: guecha.age, selectedTechs: selectedTechsOf(guecha), rowIndex: 0, count: 2 },
          { side: 'b', badge: 'B', unit: arb.u, civ: arb.civ, age: arb.age, selectedTechs: selectedTechsOf(arb), rowIndex: 0, count: 50 },
        ],
        group: true,
        engineKind: 'sim2d',
        activeSim2dMechs: new Set(['death-heal']),
        specialTelemetry: out.summary.specialTelemetry,
        simSummary: out.summary,
      });
      const row = model.tableRows.find((r) => r.side === 'a' && r.mechId === 'death-heal');
      expect(row?.status).toBe('triggered');
      expect(row?.statusLabel).toBe('已触发');
      expect(row?.contribution).toContain('0.3 点');
      expect(row?.detail).toContain('0.3 点');
      expect(row?.detail).not.toContain('回复 0 点');
    }

    const baseZero = {
      ...Object.fromEntries(LEDGER_CUMULATIVE_KEYS.map((k) => [k, 0])),
      ...Object.fromEntries(LEDGER_PEAK_KEYS.map((k) => [k, 0])),
      slowUniqueTargets: 0,
      auraLostAt: null,
    };
    const mkModel = (zones: number, healed: number) =>
      buildDuelMechLedgerModel({
        entries: [{ side: 'a', badge: 'A', unit: guecha.u, civ: guecha.civ, age: guecha.age, selectedTechs: selectedTechsOf(guecha), rowIndex: 0, count: 2 }],
        group: true, engineKind: 'sim2d', activeSim2dMechs: new Set(['death-heal']),
        specialTelemetry: {
          a: { ...baseZero, deathHealZones: zones, deathHealHealed: healed, auraCoveredNow: 0, auraSourceState: 0, rows: [{ ...baseZero, deathHealZones: zones, deathHealHealed: healed }] },
          b: { ...baseZero, auraCoveredNow: 0, auraSourceState: 0, rows: [] },
        } as never,
      }).tableRows.find((r) => r.mechId === 'death-heal');

    expect(mkModel(0, 0)?.status).toBe('idle');
    expect(mkModel(1, 0)?.status).toBe('triggered-zero');
    expect(mkModel(1, 0)?.statusLabel).toBe('已触发 · 零输出');
  });

  it('verifies all 4 new CSS files pass duelCssOnly and stay under 600 lines', () => {
    for (const file of [
      'src/features/duel/duel-radar.css',
      'src/features/duel/duel-mech-ledger.css',
      'src/features/duel/mixed-presets.css',
      'src/features/duel/duel-env-stagger.css',
    ]) {
      const css = readFileSync(resolvePath(process.cwd(), file), 'utf8');
      expect(css.split('\n').length, file).toBeLessThanOrEqual(600);
      expect(duelCssOnly(null, css), `duelCssOnly failed for ${file}`).toBe(true);
    }
  });

  it('unifies fmtNum rounding across all 12 ledger items (14 places) plus meleePassThrough/deathHeal and preserves integer counters', () => {
    const baseZero = {
      ...Object.fromEntries(LEDGER_CUMULATIVE_KEYS.map((k) => [k, 0])),
      ...Object.fromEntries(LEDGER_PEAK_KEYS.map((k) => [k, 0])),
      slowUniqueTargets: 0,
      auraLostAt: null,
    };
    const cases: readonly { label: string; uid: number; mechId: Parameters<typeof summarizeContribution>[0]; techId?: number; patch: Record<string, number>; wantVal: string; wantInt?: string }[] = [
      { label: 'unit-aura auraHealed', uid: 1966, mechId: 'unit-aura', patch: { auraPeakCovered: 5, auraHealed: 114.45000000000609 }, wantVal: '114.5', wantInt: '5 名' },
      { label: 'charge-attack chargeBonusDamage', uid: 1793, mechId: 'charge-attack', techId: 884, patch: { chargeHits: 3, chargeBonusDamage: 12.46 }, wantVal: '12.5', wantInt: '3 次' },
      { label: 'dismount dismountDamage', uid: 1225, mechId: 'dismount', patch: { dismountCount: 2, dismountDamage: 88.45 }, wantVal: '88.5', wantInt: '2 次' },
      { label: 'regen regenHealed (Georgians 114.45)', uid: 1805, mechId: 'regen', patch: { regenHealed: 114.45000000000609 }, wantVal: '114.5' },
      { label: 'secondary-projectile combined', uid: 442, mechId: 'secondary-projectile', techId: 959, patch: { secondaryHits: 4, secondaryPassThroughHits: 2, secondaryDamage: 10.4, secondaryPassThroughDamage: 5.06 }, wantVal: '15.5', wantInt: '6 发' },
      { label: 'dodge-shield shieldBlockedDamage', uid: 1753, mechId: 'dodge-shield', patch: { shieldBlocks: 7, shieldBlockedDamage: 99.45 }, wantVal: '99.5', wantInt: '7 ' },
      { label: 'hussite-cover strip-zero', uid: 1699, mechId: 'hussite-cover', patch: { hussiteMitigated: 100 }, wantVal: '100' },
      { label: 'hussite-cover [N.45,N.5)', uid: 1699, mechId: 'hussite-cover', patch: { hussiteMitigated: 45.45 }, wantVal: '45.5' },
      { label: 'melee-shield meleeShieldBlockedDamage', uid: 1962, mechId: 'melee-shield', patch: { meleeShieldBlocks: 4, meleeShieldBlockedDamage: 64.45 }, wantVal: '64.5', wantInt: '4 次' },
      { label: 'melee-reflection meleeReflectionDamage', uid: 1922, mechId: 'melee-reflection', patch: { meleeReflectionHits: 9, meleeReflectionDamage: 543.3 }, wantVal: '543.3', wantInt: '9 次' },
      { label: 'melee-pass-through meleePassThroughDamage', uid: 567, mechId: 'melee-pass-through', patch: { meleePassThroughHits: 5, meleePassThroughDamage: 33.45 }, wantVal: '33.5', wantInt: '5 次' },
      { label: 'on-hit-dot poisonDamage', uid: 492, mechId: 'on-hit-dot', techId: 1393, patch: { poisonTriggers: 8, poisonDamage: 22.46 }, wantVal: '22.5', wantInt: '8 次' },
      { label: 'on-hit-dot poisonDamage 22.45-parity', uid: 492, mechId: 'on-hit-dot', techId: 1393, patch: { poisonTriggers: 8, poisonDamage: 22.45 }, wantVal: '22.4', wantInt: '8 次' },
      { label: 'on-hit-dot bleedDamage', uid: 1922, mechId: 'on-hit-dot', patch: { bleedTriggers: 81, bleedDamage: 723.1 }, wantVal: '723.1', wantInt: '81 次' },
      { label: 'damaged-bonus hamaskBonusDamage', uid: 567, mechId: 'damaged-bonus', techId: 1484, patch: { hamaskBonusMaxAtk: 3, hamaskBonusDamage: 18.46 }, wantVal: '18.5', wantInt: '+3 攻' },
      { label: 'damaged-bonus damagedBonusDamage', uid: 2568, mechId: 'damaged-bonus', patch: { damagedBonusMaxAtk: 4, damagedBonusDamage: 27.46 }, wantVal: '27.5', wantInt: '+4 攻' },
      { label: 'ranged-charge rangedChargeDamage', uid: 567, mechId: 'ranged-charge', techId: 1474, patch: { rangedChargeShots: 6, rangedChargeDamage: 41.45 }, wantVal: '41.5', wantInt: '6 ' },
      { label: 'death-heal strip-zero', uid: 2564, mechId: 'death-heal', patch: { deathHealZones: 2, deathHealHealed: 100 }, wantVal: '100', wantInt: '2 ' },
    ];
    for (const c of cases) {
      const unit = CORE.unitById[c.uid]!;
      const tel = { ...baseZero, ...c.patch } as never;
      const mech = { kind: 'charge' as const, pill: c.label, detail: '', sim2dMechId: c.mechId, ...(c.techId ? { techId: c.techId } : {}) };
      const entry = { side: 'a' as const, badge: 'A', unit, civ: 'Khitans', mechanisms: [mech] };
      const view = buildModeledMechanismView(entry, mech, [{ side: 'a', badge: 'A', unit, civ: 'Khitans', age: 4, selectedTechs: [], count: 5 }], tel, { group: true });
      const contrib = summarizeContribution(c.mechId, unit, tel, true, undefined, c.techId);
      expect(view.detail, `${c.label} detail`).toContain(`${c.wantVal} 点`);
      expect(contrib, `${c.label} contrib`).toContain(`${c.wantVal} 点`);
      if (c.wantInt) expect(contrib, `${c.label} int`).toContain(c.wantInt);
    }
  });
});
