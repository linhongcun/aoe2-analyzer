import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import {
  findFormationRoute,
  projectFormationWithEnemy,
  type FormationCatalog,
} from '../../src/domain/civFormations';
import {
  allocateFormationBatchBaseline,
  computeFormationShareTenths,
} from '../../src/domain/formationBatchAlloc';
import { billRosterFromQuotedLines, evaluateFormationBatch } from '../../src/domain/formationBatch';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';

const trees = await loadTrees();
const catalog: FormationCatalog = { core: CORE, trees };

describe('同兵量两阶段注水均衡分配与受限让位池不变量', () => {
  it('R1 反例：受限让位池绝不挪用非让位行，超额精确报 donor-cap-exceeded', () => {
    const rows = [
      { unitId: 10, minQty: 1, unitZh: '兵A' },
      { unitId: 20, minQty: 1, unitZh: '兵B' },
      { unitId: 30, minQty: 1, lockedQty: 9, allowedDonorIds: [10], unitZh: '兵C' },
    ];
    const ok = allocateFormationBatchBaseline(rows, 30);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.qtys).toEqual([6, 15, 9]);
    }
    const over = allocateFormationBatchBaseline(
      [
        { unitId: 10, minQty: 1, unitZh: '兵A' },
        { unitId: 20, minQty: 1, unitZh: '兵B' },
        { unitId: 30, minQty: 1, lockedQty: 15, allowedDonorIds: [10], unitZh: '兵C' },
      ],
      30,
    );
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.code).toBe('donor-cap-exceeded');
      expect(over.donorMaxGive).toBe(14);
      expect(over.donorUnitIds).toEqual([10]);
    }
  });

  it('4 行局部让位池按上下界注水均衡，非让位行保持 before 不动', () => {
    const rows = [
      { unitId: 1, minQty: 1 },
      { unitId: 2, minQty: 1 },
      { unitId: 3, minQty: 1 },
      { unitId: 4, minQty: 1, lockedQty: 7, allowedDonorIds: [1, 2] },
    ];
    const res = allocateFormationBatchBaseline(rows, 30);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.qtys).toEqual([7, 6, 10, 7]);
    }
  });

  it('满池等价性与扩展属性扫描（含双受限锁、不等 minQty、混合 U+C）：0 反例', () => {
    for (const total of [11, 12, 29, 30, 31, 32, 100, 200]) {
      for (const m1 of [1, 2]) {
        for (const m2 of [1, 3]) {
          const unrestricted = allocateFormationBatchBaseline(
            [
              { unitId: 1, minQty: m1 },
              { unitId: 2, minQty: m2 },
              { unitId: 3, minQty: 1, lockedQty: 6 },
            ],
            total,
          );
          const fullPool = allocateFormationBatchBaseline(
            [
              { unitId: 1, minQty: m1 },
              { unitId: 2, minQty: m2 },
              { unitId: 3, minQty: 1, lockedQty: 6, allowedDonorIds: [1, 2] },
            ],
            total,
          );
          expect(fullPool.ok).toBe(unrestricted.ok);
          if (fullPool.ok && unrestricted.ok) {
            expect(fullPool.qtys).toEqual(unrestricted.qtys);
          }
        }
      }
    }

    let checked = 0;
    for (const total of [20, 30, 45]) {
      for (const mA of [1, 2]) {
        for (const mB of [1, 2]) {
          for (const lock1 of [1, 4, 8]) {
            for (const lock2 of [1, 3, 6]) {
              const before = allocateFormationBatchBaseline(
                [
                  { unitId: 1, minQty: mA },
                  { unitId: 2, minQty: mB },
                  { unitId: 3, minQty: 1 },
                ],
                total,
              );
              const res = allocateFormationBatchBaseline(
                [
                  { unitId: 1, minQty: mA },
                  { unitId: 2, minQty: mB },
                  { unitId: 3, minQty: 1 },
                  { unitId: 4, minQty: 1, lockedQty: lock1, allowedDonorIds: [1] },
                  { unitId: 5, minQty: 1, lockedQty: lock2, allowedDonorIds: [1, 2] },
                ],
                total,
              );
              checked += 1;
              if (res.ok && before.ok) {
                expect(res.qtys.reduce((a, b) => a + b, 0)).toBe(total);
                expect(res.qtys[2]).toBe(before.qtys[2]);
                expect(res.qtys[0]!).toBeLessThanOrEqual(before.qtys[0]!);
                expect(res.qtys[1]!).toBeLessThanOrEqual(before.qtys[1]!);
                expect(res.qtys[0]!).toBeGreaterThanOrEqual(mA);
                expect(res.qtys[1]!).toBeGreaterThanOrEqual(mB);
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('拒绝重复 unitId、全锁余量与锁定超上限', () => {
    const dup = allocateFormationBatchBaseline(
      [
        { unitId: 531, minQty: 1, unitZh: '精锐掷斧兵' },
        { unitId: 531, minQty: 1, unitZh: '精锐掷斧兵' },
      ],
      30,
    );
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.message).toContain('重复');

    const allLocked = allocateFormationBatchBaseline([{ unitId: 531, minQty: 1, lockedQty: 10 }], 30);
    expect(allLocked.ok).toBe(false);
    if (!allLocked.ok) expect(allLocked.code).toBe('all-locked-with-remainder');

    const overCap = allocateFormationBatchBaseline(
      [
        { unitId: 531, minQty: 1, lockedQty: 200 },
        { unitId: 546, minQty: 1 },
      ],
      200,
    );
    expect(overCap.ok).toBe(false);
    if (!overCap.ok) {
      expect(overCap.code).toBe('locked-exceeds-cap');
      expect(overCap.suggestedTotal).toBeUndefined();
    }
  });
});

describe('核心标杆算例与边界核验', () => {
  it('法兰克帝王 531+546：30/k=1、30/k=5、31、3、2 逐项精确吻合', () => {
    const k1 = evaluateFormationBatch({ civ: 'Franks', age: 4, effectiveOurUnits: [531, 546], catalog });
    expect(k1.pricingStatus).toBe('exact');
    expect(k1.tiers.map((t) => t.id)).toEqual(['high', 'base', 'low']);
    expect(k1.baseTier?.qtys).toEqual([15, 15]);
    expect(k1.baseTier?.total).toEqual({ Food: 2025, Wood: 0, Gold: 375, Stone: 0 });
    expect(k1.baseTier?.goldSharePct).toBe(15.625);
    expect(k1.tiers[0]?.qtys).toEqual([16, 14]);
    expect(k1.tiers[0]?.total).toEqual({ Food: 2000, Wood: 0, Gold: 400, Stone: 0 });
    expect(k1.tiers[2]?.qtys).toEqual([14, 16]);
    expect(k1.tiers[2]?.total).toEqual({ Food: 2050, Wood: 0, Gold: 350, Stone: 0 });

    const k5 = evaluateFormationBatch({
      civ: 'Franks',
      age: 4,
      effectiveOurUnits: [531, 546],
      catalog,
      batchQuery: {
        kind: 'valid',
        values: { total: 30, shift: 5, tier: 'low', hasExplicitTotal: true, hasExplicitShift: true, hasExplicitTier: true },
      },
    });
    expect(k5.tiers.map((t) => t.total.Gold)).toEqual([500, 375, 250]);
    expect(k5.activeTier?.qtys).toEqual([10, 20]);
    expect(k5.activeTier?.deltaFromBase).toEqual({ Food: 125, Wood: 0, Gold: -125, Stone: 0 });

    const n31 = evaluateFormationBatch({
      civ: 'Franks',
      age: 4,
      effectiveOurUnits: [531, 546],
      catalog,
      batchQuery: { kind: 'valid', values: { total: 31, shift: 1, tier: 'base', hasExplicitTotal: true, hasExplicitShift: false, hasExplicitTier: false } },
    });
    expect(n31.baseTier?.qtys).toEqual([16, 15]);

    const n3 = evaluateFormationBatch({
      civ: 'Franks',
      age: 4,
      effectiveOurUnits: [531, 546],
      catalog,
      batchQuery: { kind: 'valid', values: { total: 3, shift: 1, tier: 'base', hasExplicitTotal: true, hasExplicitShift: false, hasExplicitTier: false } },
    });
    expect(n3.tiers.map((t) => t.id)).toEqual(['base', 'low']);
    expect(n3.missingHighReason).toContain('另一行已到下限');

    const n2 = evaluateFormationBatch({
      civ: 'Franks',
      age: 4,
      effectiveOurUnits: [531, 546],
      catalog,
      batchQuery: { kind: 'valid', values: { total: 2, shift: 1, tier: 'base', hasExplicitTotal: true, hasExplicitShift: false, hasExplicitTier: false } },
    });
    expect(n2.maxShift).toBe(0);
    expect(n2.hideShiftControl).toBe(true);
    expect(n2.tiers.map((t) => t.id)).toEqual(['base']);
  });

  it('图皮帝王 2581+359：k=1 仅 2 档并建议 k=2，k=4 省金 11+19 留余 1 且 PK 派 30', async () => {
    const route = findFormationRoute('Tupi', 'tupi-blackwood-halberdier')!;
    const k1 = evaluateFormationBatch({ civ: 'Tupi', age: 4, effectiveOurUnits: [2581, 359], catalog });
    expect(k1.tiers.map((t) => t.id)).toEqual(['base', 'low']);
    expect(k1.baseTier?.total).toEqual({ Food: 525, Wood: 695, Gold: 360, Stone: 0 });
    expect(k1.baseTier?.totalDeliveredQty).toBe(31);
    expect(k1.baseTier?.totalSurplusQty).toBe(1);
    expect(k1.suggestedShiftK).toBe(2);

    const k4Bundle = (await projectFormationWithEnemy('Tupi', route, catalog, {
      enemy: { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'none', testSeenOnly: false },
      batchQuery: {
        kind: 'valid',
        values: { total: 30, shift: 4, tier: 'low', hasExplicitTotal: true, hasExplicitShift: true, hasExplicitTier: true },
      },
    }))!;
    const active = k4Bundle.batch!.evaluation.activeTier!;
    expect(active.qtys).toEqual([11, 19]);
    expect(active.total).toEqual({ Food: 665, Wood: 715, Gold: 270, Stone: 0 });
    expect(active.rows[0]?.billedBatches).toBe(6);
    expect(active.rows[0]?.deliveredQty).toBe(12);
    expect(active.rows[0]?.surplusQty).toBe(1);
    expect(active.totalDeliveredQty).toBe(31);
    expect(k4Bundle.batch!.duel.aFieldTotal).toBe(30);
    const decoded = decodeMixedDuel(new URLSearchParams(k4Bundle.batch!.duel.href!.split('?')[1]!));
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.a.rows).toEqual([
      { uid: '2581', qty: '11' },
      { uid: '359', qty: '19' },
    ]);
  });

  it('土耳其帝王 330+5+36：免费化学 47 不入 trainTotal techs，锁 36=9 得 11+10+9 / 11+11+9，n=10 原位报错', async () => {
    const route = findFormationRoute('Turks', 'turks-hussar-handcannon')!;
    const enemy = { mode: 'specific' as const, civ: 'Franks', age: 4 as const, mainUnitId: 569, partnerMode: 'known' as const, partnerUnitId: 6, testSeenOnly: false };
    const unlocked = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      includeBatch: true,
    }))!;
    expect(unlocked.batch!.evaluation.freeUnlocks.map((u) => u.techId)).toEqual([47]);
    expect(unlocked.batch!.trainTotal.techIds).toEqual([]);
    expect(unlocked.batch!.evaluation.baseTier?.qtys).toEqual([10, 10, 10]);

    const locked30 = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      batchQuery: {
        kind: 'valid',
        values: { total: 30, shift: 1, tier: 'base', locks: [{ uid: 36, qty: 9 }], hasExplicitTotal: true, hasExplicitShift: false, hasExplicitTier: false },
      },
    }))!;
    expect(locked30.batch!.evaluation.baseTier?.qtys).toEqual([11, 10, 9]);
    expect(locked30.batch!.evaluation.tiers.map((t) => t.qtys)).toEqual([
      [12, 9, 9],
      [11, 10, 9],
      [10, 11, 9],
    ]);

    const locked31 = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      batchQuery: {
        kind: 'valid',
        values: { total: 31, shift: 1, tier: 'base', locks: [{ uid: 36, qty: 9 }], hasExplicitTotal: true, hasExplicitShift: false, hasExplicitTier: false },
      },
    }))!;
    expect(locked31.batch!.evaluation.baseTier?.qtys).toEqual([11, 11, 9]);

    const locked10 = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      batchQuery: {
        kind: 'valid',
        values: { total: 10, shift: 1, tier: 'base', locks: [{ uid: 36, qty: 9 }], hasExplicitTotal: true, hasExplicitShift: false, hasExplicitTier: false },
      },
    }))!;
    expect(locked10.batch!.evaluation.linkError).toBeNull();
    expect(locked10.batch!.evaluation.inPlaceError?.kind).toBe('total-out-of-range');
    expect(locked10.batch!.evaluation.inPlaceError?.suggestedTotal).toBe(11);
  });

  it('零金/同金/3行平局原序决胜/付费解锁门控/马普切1380估算降级/撒克逊巨投/121名回落', async () => {
    const incas = evaluateFormationBatch({ civ: 'Incas', age: 4, effectiveOurUnits: [359, 185], catalog });
    expect(incas.baseTier?.total).toEqual({ Food: 892.5, Wood: 750, Gold: 0, Stone: 0 });
    expect(incas.tiers.length).toBe(1);
    expect(incas.hideShiftControl).toBe(true);

    const muisca = evaluateFormationBatch({ civ: 'Muisca', age: 4, effectiveOurUnits: [492, 2587], catalog });
    expect(muisca.baseTier?.total.Gold).toBe(1350);
    expect(muisca.tiers.length).toBe(1);

    const byz = evaluateFormationBatch({ civ: 'Byzantines', age: 4, effectiveOurUnits: [553, 359, 6], catalog });
    expect(byz.tiers[0]?.donorUnitId).toBe(359);
    expect(byz.tiers[0]?.receiverUnitId).toBe(553);
    expect(byz.tiers[2]?.donorUnitId).toBe(553);
    expect(byz.tiers[2]?.receiverUnitId).toBe(359);

    const spanishRoute = findFormationRoute('Spanish', 'handcannon-halberdier')!;
    const enemyFranks = { mode: 'specific' as const, civ: 'Franks', age: 4 as const, mainUnitId: 569, partnerMode: 'none' as const, testSeenOnly: false };
    const spLocked = (await projectFormationWithEnemy('Spanish', spanishRoute, catalog, { enemy: enemyFranks, includeBatch: true }))!;
    expect(spLocked.batch!.evaluation.pricingStatus).toBe('unlock-required');
    expect(spLocked.batch!.trainTotal.href).toBeUndefined();
    expect(spLocked.batch!.duel.href).toBeUndefined();
    expect(spLocked.batch!.production.canOpenModal).toBe(false);

    const spUnlocked = (await projectFormationWithEnemy('Spanish', spanishRoute, catalog, {
      enemy: enemyFranks,
      batchQuery: { kind: 'valid', values: { total: 30, shift: 1, tier: 'base', unlockTechIds: [47], hasExplicitTotal: false, hasExplicitShift: false, hasExplicitTier: false } },
    }))!;
    expect(spUnlocked.batch!.evaluation.pricingStatus).toBe('exact');
    expect(spUnlocked.batch!.trainTotal.techIds).toContain(47);
    expect(spUnlocked.batch!.duel.href).toBeDefined();
    expect(spUnlocked.batch!.duel.aTechIds).not.toContain(47);

    const mapucheRoute = findFormationRoute('Mapuche', 'mapuche-imperial-bolas-hold')!;
    const mapEst = (await projectFormationWithEnemy('Mapuche', mapucheRoute, catalog, {
      enemy: enemyFranks,
      batchQuery: { kind: 'valid', values: { total: 30, shift: 1, tier: 'base', costTechIds: [1380], hasExplicitTotal: false, hasExplicitShift: false, hasExplicitTier: false } },
    }))!;
    expect(mapEst.batch!.evaluation.pricingStatus).toBe('estimate');
    expect(mapEst.batch!.trainTotal.href).toBeUndefined();
    expect(mapEst.batch!.duel.href).toBeDefined();
    expect(mapEst.batch!.production.canOpenModal).toBe(true);

    const saxonRoute = findFormationRoute('Saxons', 'saxons-retainer-tower')!;
    const saxon = (await projectFormationWithEnemy('Saxons', saxonRoute, catalog, { enemy: enemyFranks, includeBatch: true }))!;
    expect(saxon.batch!.duel.trebuchetExcluded).toBe(true);
    expect(saxon.batch!.duel.aFieldTotal).toBe(15);
    expect(saxon.batch!.duel.label).toBe('仅测野战单位');
    expect(saxon.batch!.trainTotal.rows).toEqual([
      { unitId: 2706, qty: 15 },
      { unitId: 331, qty: 15 },
    ]);

    const franksRoute = findFormationRoute('Franks', 'franks-throwing-axeman-light-cav')!;
    const big121 = (await projectFormationWithEnemy('Franks', franksRoute, catalog, {
      enemy: enemyFranks,
      batchQuery: { kind: 'valid', values: { total: 121, shift: 1, tier: 'base', hasExplicitTotal: true, hasExplicitShift: false, hasExplicitTier: false } },
    }))!;
    expect(big121.batch!.duel.href).toBeDefined();
    expect(big121.batch!.duel.fastFallbackNotice).toContain('121 名');

    const zeroCostBill = billRosterFromQuotedLines(
      [{ unitId: 1, unitZh: '零费兵', trainCount: 1, cost: { Food: 0, Wood: 0, Gold: 0, Stone: 0 }, notes: [], pricingProblems: [], status: 'ok', reason: '', needUnlockId: null, unlockName: '', unlockSelectable: false }],
      [30],
      [{ unitId: 1, minQty: 1 }],
      30,
    );
    expect(zeroCostBill.goldSharePct).toBeNull();
  });
});

describe('全库 56 文明 286 完整组不变量扫描', () => {
  it('全部 286 完整组 × 4 场景：整数和、千分比、快算 vs evaluateTrainTotal 0 偏差、三工具编解码 0 失败', async () => {
    expect(civFormationContent.length).toBe(56);
    let groups = 0;
    let cases = 0;
    const enemy = { mode: 'specific' as const, civ: 'Franks', age: 4 as const, mainUnitId: 569, partnerMode: 'none' as const, testSeenOnly: false };

    for (const civEntry of civFormationContent) {
      for (const route of civEntry.routes) {
        const choiceList = route.units.choices?.length ? route.units.choices : [[]];
        for (const group of choiceList) {
          groups += 1;
          const unitIds = [...new Set([...route.units.core, ...group])];
          const probe = evaluateFormationBatch({ civ: civEntry.civ, age: route.age, effectiveOurUnits: unitIds, catalog });
          const unlockTechIds = probe.requiredUnlocks.filter((u) => u.selectable).map((u) => u.techId);

          for (const [total, shift] of [
            [30, 1],
            [31, 1],
            [30, 5],
            [200, 1],
          ] as const) {
            cases += 1;
            const res = evaluateFormationBatch({
              civ: civEntry.civ,
              age: route.age,
              effectiveOurUnits: unitIds,
              catalog,
              batchQuery: {
                kind: 'valid',
                values: {
                  total,
                  shift,
                  tier: 'base',
                  hasExplicitTotal: total !== 30,
                  hasExplicitShift: shift !== 1,
                  hasExplicitTier: false,
                  ...(unlockTechIds.length ? { unlockTechIds } : {}),
                },
              },
            });
            expect(res.pricingStatus, `${civEntry.civ}|${route.id}|${total}/${shift}`).toBe('exact');
            expect(res.linkError).toBeNull();

            for (const tier of res.tiers) {
              expect(tier.qtys.reduce((a, b) => a + b, 0)).toBe(total);
              const tenths = computeFormationShareTenths(tier.qtys, total);
              expect(tenths.reduce((a, b) => a + b, 0)).toBe(1000);

              const ref = evaluateTrainTotal(catalog, {
                civ: civEntry.civ,
                age: route.age,
                ageRaw: null,
                techs: [...res.activePaidUnlockIds],
                rows: tier.rows.map((r) => ({ unit: r.unitId, qty: String(r.qty) })),
              });
              expect(ref.invalidTechIds).toEqual([]);
              expect(tier.total.Food).toBe(ref.total.Food ?? 0);
              expect(tier.total.Wood).toBe(ref.total.Wood ?? 0);
              expect(tier.total.Gold).toBe(ref.total.Gold ?? 0);
              expect(tier.total.Stone).toBe(ref.total.Stone ?? 0);
            }

            const high = res.tiers.find((t) => t.id === 'high');
            const base = res.tiers.find((t) => t.id === 'base')!;
            const low = res.tiers.find((t) => t.id === 'low');
            if (high) expect(high.total.Gold).toBeGreaterThan(base.total.Gold);
            if (low) expect(low.total.Gold).toBeLessThan(base.total.Gold);
          }

          const enemyCiv = civEntry.civ === 'Franks' ? 'Japanese' : 'Franks';
          const enemyUnit = route.age === 2 ? 4 : route.age === 3 ? 38 : enemyCiv === 'Japanese' ? 283 : 569;
          const projected = (await projectFormationWithEnemy(civEntry.civ, route, catalog, {
            pick: group.length ? group : undefined,
            enemy: { ...enemy, civ: enemyCiv, age: route.age, mainUnitId: enemyUnit },
            batchQuery: {
              kind: 'valid',
              values: {
                total: 30,
                shift: 1,
                tier: 'base',
                hasExplicitTotal: false,
                hasExplicitShift: false,
                hasExplicitTier: false,
                ...(unlockTechIds.length ? { unlockTechIds } : {}),
              },
            },
          }))!;
          expect(projected.batch!.trainTotal.href, `${civEntry.civ}|${route.id}`).toBeDefined();
          expect(projected.batch!.duel.href, `${civEntry.civ}|${route.id}`).toBeDefined();
          expect(projected.batch!.production.href, `${civEntry.civ}|${route.id}`).toBeDefined();
          const prodDecoded = decodeProduction(projected.batch!.production.href!.split('?')[1]!);
          expect(prodDecoded.errors).toEqual([]);
          const duelDecoded = decodeMixedDuel(new URLSearchParams(projected.batch!.duel.href!.split('?')[1]!));
          expect(duelDecoded.errors, `${civEntry.civ}|${route.id}`).toEqual([]);
        }
      }
    }

    expect(groups).toBe(286);
    expect(cases).toBe(1144);
    expect(civs.length).toBe(56);
  }, 30000);
});
