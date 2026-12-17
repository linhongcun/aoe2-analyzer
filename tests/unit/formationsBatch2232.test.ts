import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { findFormationRoute, projectFormationWithEnemy, type FormationCatalog } from '../../src/domain/civFormations';
import { allocateFormationBatchBaseline, hamiltonBoundedExact } from '../../src/domain/formationBatchAlloc';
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

  it('BigInt 分段水漫 R1 反例精确命中，随机有界用例与独立连续水漫 oracle 0 反例', () => {
    expect(hamiltonBoundedExact(10, [1, 1, 1], [5, 2, 2], [10, 10, 10])).toEqual([5, 3, 2]);
    expect(hamiltonBoundedExact(10, [1, 1, 1], [5, 2, 1], [10, 10, 10])).toEqual([5, 3, 2]);
    expect(hamiltonBoundedExact(36, [4, 20, 240, 1], [1, 1, 1, 1], [21, 8, 9, 25])).toEqual([15, 8, 9, 4]);

    const continuousWater = (budget: number, weights: readonly number[], mins: readonly number[], maxs: readonly number[]) => {
      const sumAt = (lambda: number) => weights.reduce((sum, weight, index) => sum + Math.max(mins[index]!, Math.min(maxs[index]!, lambda * weight)), 0);
      let lo = 0;
      let hi = Math.max(...weights.map((weight, index) => maxs[index]! / weight));
      for (let step = 0; step < 100; step += 1) {
        const mid = (lo + hi) / 2;
        if (sumAt(mid) <= budget) lo = mid;
        else hi = mid;
      }
      return weights.map((weight, index) => Math.max(mins[index]!, Math.min(maxs[index]!, lo * weight)));
    };

    let seed = 2340;
    const rand = (bound: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % bound;
    };
    for (let testIndex = 0; testIndex < 500; testIndex += 1) {
      const m = 1 + rand(8);
      const weights = Array.from({ length: m }, () => 1 + rand(500));
      const mins = Array.from({ length: m }, () => 1 + rand(5));
      const maxs = mins.map((min) => min + rand(31));
      const minSum = mins.reduce((sum, value) => sum + value, 0);
      const maxSum = maxs.reduce((sum, value) => sum + value, 0);
      if (maxSum <= minSum) continue;
      const budget = minSum + rand(maxSum - minSum + 1);
      const out = hamiltonBoundedExact(budget, weights, mins, maxs);
      const continuous = continuousWater(budget, weights, mins, maxs);
      expect(
        out.reduce((sum, value) => sum + value, 0),
        `sum case ${testIndex}`,
      ).toBe(budget);
      out.forEach((qty, index) => {
        expect(qty, `min case ${testIndex}.${index}`).toBeGreaterThanOrEqual(mins[index]!);
        expect(qty, `max case ${testIndex}.${index}`).toBeLessThanOrEqual(maxs[index]!);
        expect(Math.abs(qty - continuous[index]!), `water case ${testIndex}.${index}`).toBeLessThan(1 + 1e-8);
      });
    }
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

describe('兵种职责固定配比核心标杆算例与边界核验', () => {
  it('职责标杆：溅射 24+6、三行支点 14+14+2、前推支点、近战大象与溅射混合精确吻合', () => {
    const alloc = (ids: readonly number[], total = 30) => {
      const res = allocateFormationBatchBaseline(
        ids.map((unitId) => ({ unitId, minQty: 1 })),
        total,
      );
      expect(res.ok).toBe(true);
      return res.ok ? res.qtys : [];
    };
    expect(alloc([359, 588])).toEqual([24, 6]);
    expect(alloc([41, 588, 6])).toEqual([12, 6, 12]);
    expect(alloc([1134, 542])).toEqual([15, 15]);
    expect(alloc([1706, 5, 1709])).toEqual([14, 14, 2]);
    expect(alloc([330, 588, 6])).toEqual([12, 6, 12]);
    expect(alloc([559, 546, 331])).toEqual([14, 14, 2]);
    expect(alloc([441, 5, 36])).toEqual([14, 14, 2]);
    expect(alloc([2706, 331])).toEqual([28, 2]);
    expect(alloc([1923, 1754])).toEqual([3, 27]);
    expect(alloc([548, 359])).toEqual([3, 27]);
    expect(alloc([1132, 359])).toEqual([10, 20]);
    expect(alloc([1134, 1131])).toEqual([10, 20]);
    expect(alloc([567, 588, 542])).toEqual([16, 6, 8]);
    expect(alloc([567, 548, 588])).toEqual([22, 3, 5]);
    expect(alloc([1132, 875])).toEqual([15, 15]);
    expect(alloc([1134, 875, 492])).toEqual([6, 12, 12]);
    expect(alloc([359, 588, 875])).toEqual([12, 6, 12]);
    expect(alloc([567, 588, 875])).toEqual([12, 6, 12]);
    expect(alloc([359, 588, 6])).toEqual([12, 6, 12]);
    expect(alloc([359, 588, 1907])).toEqual([18, 6, 6]);
    expect(alloc([359, 542, 588])).toEqual([16, 8, 6]);
    expect(alloc([331, 548], 10)).toEqual([5, 5]);
    expect(alloc([559, 331, 548])).toEqual([25, 2, 3]);
  });

  it('法兰克帝王 531+546：常规双野战行等权，30/31/3/2 逐项精确吻合', () => {
    const base = evaluateFormationBatch({ civ: 'Franks', age: 4, effectiveOurUnits: [531, 546], catalog });
    expect(base.pricingStatus).toBe('exact');
    expect(base.rows?.map((row) => row.qty)).toEqual([15, 15]);
    expect(base.totals).toEqual({ Food: 2025, Wood: 0, Gold: 375, Stone: 0 });
    expect(base.goldSharePct).toBe(15.625);

    const at = (total: number) =>
      evaluateFormationBatch({
        civ: 'Franks',
        age: 4,
        effectiveOurUnits: [531, 546],
        catalog,
        batchQuery: { kind: 'valid', values: { total, hasExplicitTotal: total !== 30 } },
      });
    expect(at(31).rows?.map((row) => row.qty)).toEqual([16, 15]);
    expect(at(3).rows?.map((row) => row.qty)).toEqual([2, 1]);
    expect(at(2).rows?.map((row) => row.qty)).toEqual([1, 1]);
    expect(at(1).inPlaceError).toMatchObject({ kind: 'total-out-of-range', minTotal: 2, suggestedTotal: 2 });
    expect(at(1).rows).toBeNull();
    expect(at(1).totals).toBeNull();
  });

  it('图皮帝王 2581+359：30 名 15+15，首行交付 16、实际训练 31、多 1 留队且 PK 只派 30', async () => {
    const route = findFormationRoute('Tupi', 'tupi-blackwood-halberdier')!;
    const evalOnly = evaluateFormationBatch({ civ: 'Tupi', age: 4, effectiveOurUnits: [2581, 359], catalog });
    expect(evalOnly.rows?.map((row) => row.qty)).toEqual([15, 15]);
    expect(evalOnly.totals).toEqual({ Food: 525, Wood: 695, Gold: 360, Stone: 0 });
    expect(evalOnly.rows?.[0]).toMatchObject({ billedBatches: 8, deliveredQty: 16, surplusQty: 1 });
    expect(evalOnly.totalDeliveredQty).toBe(31);
    expect(evalOnly.totalSurplusQty).toBe(1);

    const bundle = (await projectFormationWithEnemy('Tupi', route, catalog, {
      enemy: { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'none', testSeenOnly: false },
      includeBatch: true,
    }))!;
    expect(bundle.batch!.duel.aFieldTotal).toBe(30);
    const decoded = decodeMixedDuel(new URLSearchParams(bundle.batch!.duel.href!.split('?')[1]!));
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.a.rows).toEqual([
      { uid: '2581', qty: '15' },
      { uid: '359', qty: '15' },
    ]);
  });

  it('土耳其帝王 330+5+36：免费化学不入 trainTotal techs，锁 36=9 保持职责再分配，n=10 原位报错', async () => {
    const route = findFormationRoute('Turks', 'turks-hussar-handcannon')!;
    const enemy = {
      mode: 'specific' as const,
      civ: 'Franks',
      age: 4 as const,
      mainUnitId: 569,
      partnerMode: 'known' as const,
      partnerUnitId: 6,
      testSeenOnly: false,
    };
    const unlocked = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      includeBatch: true,
    }))!;
    expect(unlocked.batch!.evaluation.freeUnlocks.map((u) => u.techId)).toEqual([47]);
    expect(unlocked.batch!.trainTotal.techIds).toEqual([]);
    expect(unlocked.batch!.evaluation.rows?.map((row) => row.qty)).toEqual([14, 14, 2]);

    const locked30 = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      batchQuery: { kind: 'valid', values: { total: 30, locks: [{ uid: 36, qty: 9 }], hasExplicitTotal: true } },
      includeBatch: true,
    }))!;
    expect(locked30.batch!.evaluation.rows?.map((row) => row.qty)).toEqual([11, 10, 9]);

    const locked31 = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      batchQuery: { kind: 'valid', values: { total: 31, locks: [{ uid: 36, qty: 9 }], hasExplicitTotal: true } },
      includeBatch: true,
    }))!;
    expect(locked31.batch!.evaluation.rows?.map((row) => row.qty)).toEqual([11, 11, 9]);

    const locked10 = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy,
      selection: { act: [330, 5, 36] },
      batchQuery: { kind: 'valid', values: { total: 10, locks: [{ uid: 36, qty: 9 }], hasExplicitTotal: true } },
      includeBatch: true,
    }))!;
    expect(locked10.batch!.evaluation.linkError).toBeNull();
    expect(locked10.batch!.evaluation.inPlaceError?.kind).toBe('total-out-of-range');
    expect(locked10.batch!.evaluation.inPlaceError?.suggestedTotal).toBe(11);
    expect(locked10.batch!.evaluation.rows).toBeNull();
  });

  it('零金、同金平局原序、多行原行序、付费解锁门控、马普切1380估算降级、撒克逊巨投与 121 名回落', async () => {
    const incas = evaluateFormationBatch({ civ: 'Incas', age: 4, effectiveOurUnits: [359, 185], catalog });
    expect(incas.rows?.map((row) => row.qty)).toEqual([15, 15]);
    expect(incas.totals).toEqual({ Food: 892.5, Wood: 750, Gold: 0, Stone: 0 });

    const muisca = evaluateFormationBatch({ civ: 'Muisca', age: 4, effectiveOurUnits: [492, 2587], catalog });
    expect(muisca.rows?.map((row) => row.qty)).toEqual([15, 15]);
    expect(muisca.totals?.Gold).toBe(1350);

    const byz = evaluateFormationBatch({
      civ: 'Byzantines',
      age: 4,
      effectiveOurUnits: [553, 359, 6],
      catalog,
      batchQuery: { kind: 'valid', values: { total: 31, hasExplicitTotal: true } },
    });
    expect(byz.rows?.map((row) => [row.unitId, row.qty])).toEqual([
      [553, 11],
      [359, 10],
      [6, 10],
    ]);

    const spanishRoute = findFormationRoute('Spanish', 'handcannon-halberdier')!;
    const enemyFranks = { mode: 'specific' as const, civ: 'Franks', age: 4 as const, mainUnitId: 569, partnerMode: 'none' as const, testSeenOnly: false };
    const spLocked = (await projectFormationWithEnemy('Spanish', spanishRoute, catalog, { enemy: enemyFranks, includeBatch: true }))!;
    expect(spLocked.batch!.evaluation.pricingStatus).toBe('unlock-required');
    expect(spLocked.batch!.trainTotal.href).toBeUndefined();
    expect(spLocked.batch!.duel.href).toBeUndefined();
    expect(spLocked.batch!.production.canOpenModal).toBe(false);

    const spUnlocked = (await projectFormationWithEnemy('Spanish', spanishRoute, catalog, {
      enemy: enemyFranks,
      batchQuery: { kind: 'valid', values: { total: 30, unlockTechIds: [47], hasExplicitTotal: false } },
      includeBatch: true,
    }))!;
    expect(spUnlocked.batch!.evaluation.pricingStatus).toBe('exact');
    expect(spUnlocked.batch!.trainTotal.techIds).toContain(47);
    expect(spUnlocked.batch!.duel.href).toBeDefined();
    expect(spUnlocked.batch!.duel.aTechIds).not.toContain(47);

    const mapucheRoute = findFormationRoute('Mapuche', 'mapuche-imperial-bolas-hold')!;
    const mapEst = (await projectFormationWithEnemy('Mapuche', mapucheRoute, catalog, {
      enemy: enemyFranks,
      batchQuery: { kind: 'valid', values: { total: 30, costTechIds: [1380], hasExplicitTotal: false } },
      includeBatch: true,
    }))!;
    expect(mapEst.batch!.evaluation.pricingStatus).toBe('estimate');
    expect(mapEst.batch!.trainTotal.href).toBeUndefined();
    expect(mapEst.batch!.duel.href).toBeDefined();
    expect(mapEst.batch!.production.canOpenModal).toBe(true);

    const saxonRoute = findFormationRoute('Saxons', 'saxons-retainer-tower')!;
    const saxon = (await projectFormationWithEnemy('Saxons', saxonRoute, catalog, { enemy: enemyFranks, includeBatch: true }))!;
    expect(saxon.batch!.duel.trebuchetExcluded).toBe(true);
    expect(saxon.batch!.duel.aFieldTotal).toBe(28);
    expect(saxon.batch!.duel.label).toBe('仅测野战单位');
    expect(saxon.batch!.trainTotal.rows).toEqual([
      { unitId: 2706, qty: 28 },
      { unitId: 331, qty: 2 },
    ]);

    const franksRoute = findFormationRoute('Franks', 'franks-throwing-axeman-light-cav')!;
    const big121 = (await projectFormationWithEnemy('Franks', franksRoute, catalog, {
      enemy: enemyFranks,
      batchQuery: { kind: 'valid', values: { total: 121, hasExplicitTotal: true } },
      includeBatch: true,
    }))!;
    expect(big121.batch!.duel.href).toBeDefined();
    expect(big121.batch!.duel.fastFallbackNotice).toContain('121 名');

    const zeroCostBill = billRosterFromQuotedLines(
      [
        {
          unitId: 1,
          unitZh: '零费兵',
          trainCount: 1,
          cost: { Food: 0, Wood: 0, Gold: 0, Stone: 0 },
          notes: [],
          pricingProblems: [],
          status: 'ok',
          reason: '',
          needUnlockId: null,
          unlockName: '',
          unlockSelectable: false,
        },
      ],
      [30],
      [{ unitId: 1, minQty: 1 }],
      30,
    );
    expect(zeroCostBill.goldSharePct).toBeNull();
  });
});

describe('全库 56 文明 403 完整组不变量扫描', () => {
  it('全部 403 完整组 × 4 场景：整数和、千分比、原行序、快算 vs evaluateTrainTotal 0 偏差、三工具编解码 0 失败', async () => {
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
          const totals = [...new Set([probe.minTotal, 30, 31, 200])];
          while (totals.length < 4) totals.push(totals[totals.length - 1]!);

          for (const total of totals) {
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
                  hasExplicitTotal: total !== 30,
                  ...(unlockTechIds.length ? { unlockTechIds } : {}),
                },
              },
            });
            expect(res.pricingStatus, `${civEntry.civ}|${route.id}|${total}`).toBe('exact');
            expect(res.linkError).toBeNull();
            expect(res.allocation.ok).toBe(true);
            expect(res.rows).not.toBeNull();
            expect(res.rows!.map((row) => row.unitId)).toEqual(unitIds);
            expect(res.rows!.reduce((sum, row) => sum + row.qty, 0)).toBe(total);
            expect(res.rows!.every((row) => row.qty >= row.minQty)).toBe(true);
            expect(res.rows!.reduce((sum, row) => sum + row.shareTenths, 0)).toBe(1000);

            const ref = evaluateTrainTotal(catalog, {
              civ: civEntry.civ,
              age: route.age,
              ageRaw: null,
              techs: [...res.activePaidUnlockIds],
              rows: res.rows!.map((r) => ({ unit: r.unitId, qty: String(r.qty) })),
            });
            expect(ref.invalidTechIds).toEqual([]);
            expect(res.totals!.Food).toBe(ref.total.Food ?? 0);
            expect(res.totals!.Wood).toBe(ref.total.Wood ?? 0);
            expect(res.totals!.Gold).toBe(ref.total.Gold ?? 0);
            expect(res.totals!.Stone).toBe(ref.total.Stone ?? 0);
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
                hasExplicitTotal: false,
                ...(unlockTechIds.length ? { unlockTechIds } : {}),
              },
            },
            includeBatch: true,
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

    expect(groups).toBe(403);
    expect(cases).toBe(1612);
    expect(civs.length).toBe(56);
  }, 30000);
});
