import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { civs } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { projectFormationBundle, type FormationBatchEvaluation } from '../../src/domain/civFormations';
import { billRosterFromQuotedLines, evaluateFormationBatch } from '../../src/domain/formationBatch';
import { buildBatchDuelAction } from '../../src/domain/formationBatchActions';
import {
  allocateFormationPop,
  computeFormationMinPop,
  FORMATION_AGE_DEFAULT_POP,
  FORMATION_AGE_POP_PRESETS,
  type FormationPopAllocationSuccess,
  type FormationPopRowConstraint,
} from '../../src/domain/formationBatchAlloc';
import { validateProductionQueueDraft } from '../../src/domain/formationProductionQueue';
import { buildFormationsSearch, buildProductionTargetHref, parseFormationsQuery } from '../../src/domain/formationRoute';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import * as mixedCombatTechs from '../../src/domain/mixedCombatTechs';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction, encodeProduction } from '../../src/domain/production';
import { makeSimContext } from '../../src/domain/simulator';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { resolveEffectiveUnitPopSpace } from '../../src/domain/unitPopulation';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedTechOptionReceipt } from '../../src/features/duel/logic/mixedTechReceipt';
import { FormationCostPanel } from '../../src/features/formations/components/FormationCostPanel';
import { FormationDetailsDrawer } from '../../src/features/formations/components/FormationDetailsDrawer';
import { FormationLineupCard } from '../../src/features/formations/components/FormationLineupCard';
import { describeBatchFormationActions } from '../../src/features/formations/logic/formationActions';
import { batchToSearchParams, serializeBatchKey } from '../../src/features/formations/logic/formationQueryParams';
import { FORMATION_CATALOG, makeBatchQuery, projectBundle } from './helpers/formations';

const SIEGE_ROLES = new Set(['siege-anchor-ranged', 'siege-anchor-push', 'siege-burst', 'siege-field', 'siege-shield']);
const MAIN_ROLES = new Set(['field', 'field-heavy']);

function assertFrozenInvariants(res: FormationPopAllocationSuccess, inputRows: readonly FormationPopRowConstraint[], label: string) {
  expect(res.rows.map((r) => r.unitId), `${label}: row order`).toEqual(inputRows.map((r) => r.unitId));
  expect(res.rows.reduce((s, r) => s + r.popUsedMilli, 0), `${label}: pop sum`).toBe(res.totalPopUsedMilli);
  expect(res.totalPopUsedMilli + res.unspentPopMilli, `${label}: budget sum`).toBe(res.popBudgetMilli);
  expect(res.totalPopUsedMilli, `${label}: used <= budget`).toBeLessThanOrEqual(res.popBudgetMilli);
  expect(res.unspentPopMilli, `${label}: unspent >= 0`).toBeGreaterThanOrEqual(0);
  expect(res.totalSurplusQty, `${label}: zero surplus`).toBe(0);
  if (res.totalPopUsedMilli > 0) {
    expect(res.rows.reduce((s, r) => s + r.popShareTenths, 0), `${label}: share sum`).toBe(1000);
  }
  const hasUncappedField = res.rows.some((r) => !r.lockedByTrainLimit && MAIN_ROLES.has(r.role));
  let siegeMilli = 0n;
  for (let i = 0; i < res.rows.length; i += 1) {
    const r = res.rows[i]!;
    const c = inputRows[i]!;
    expect(r.qty + r.surplusQty, `${label}: delivered`).toBe(r.deliveredQty);
    expect(r.surplusQty, `${label}: row surplus`).toBe(0);
    expect(r.qty, `${label}: qty >= min`).toBeGreaterThanOrEqual(r.minQty);
    if (r.maxQty !== null) expect(r.qty, `${label}: qty <= max`).toBeLessThanOrEqual(r.maxQty);
    if (c.trainLimit !== undefined) {
      expect([r.lockedByTrainLimit, r.maxQty, r.qty], `${label}: hero limit`).toEqual([true, c.trainLimit, c.trainLimit]);
    }
    if (!r.lockedByTrainLimit && SIEGE_ROLES.has(r.role)) siegeMilli += BigInt(r.popUsedMilli);
  }
  if (hasUncappedField) {
    expect(siegeMilli * 20n <= BigInt(res.popBudgetMilli) * 7n, `${label}: siege <= 35%`).toBe(true);
  }
  // §6.4.7 无可增整步终态断言
  const pool = hasUncappedField ? res.rows.filter((r) => !r.lockedByTrainLimit && MAIN_ROLES.has(r.role)) : res.rows.filter((r) => !r.lockedByTrainLimit);
  for (const r of pool) {
    const canStepMax = r.maxQty === null || r.qty + r.trainCount <= r.maxQty;
    const stepPop = r.trainCount * r.popPerUnitMilli;
    const siegeOk = !hasUncappedField || !SIEGE_ROLES.has(r.role) || (siegeMilli + BigInt(stepPop)) * 20n <= BigInt(res.popBudgetMilli) * 7n;
    if (canStepMax && siegeOk) {
      expect(stepPop, `${label}: unspent ${res.unspentPopMilli} can fit unit ${r.unitId}`).toBeGreaterThan(res.unspentPopMilli);
    }
  }
}

describe('R3 分配器冻结契约、7 条反例、唯一英雄与二期小数精度', () => {
  it('三时代默认人口与快捷档常量符合契约', () => {
    expect(FORMATION_AGE_DEFAULT_POP).toEqual({ 2: 10, 3: 24, 4: 70 });
    expect(FORMATION_AGE_POP_PRESETS).toEqual({ 2: [6, 10, 16], 3: [16, 24, 40], 4: [30, 70, 100] });
  });

  it('7 条反例回归、矛盾约束拒绝与二期浮点归一化', () => {
    const counterexamples: readonly [readonly FormationPopRowConstraint[], number, readonly number[], string][] = [
      [[{ unitId: 542, minQty: 12 }, { unitId: 331 }], 21, [16, 5], 'ce1'],
      [[{ unitId: 1125, minQty: 5, popPerUnit: 0.5 }, { unitId: 359 }], 4, [6, 1], 'ce2'],
      [[{ unitId: 359 }, { unitId: 441, minQty: 4, popPerUnit: 0.8 }], 5, [1, 5], 'ce3'],
      [[{ unitId: 1125, minQty: 5, popPerUnit: 0.5 }, { unitId: 2581, popPerUnit: 0.5, trainCount: 2 }], 4, [6, 2], 'ce4'],
      [[{ unitId: 542, minQty: 8 }, { unitId: 331 }, { unitId: 1706 }], 23, [9, 5, 9], 'ce5'],
      [[{ unitId: 1125, popPerUnit: 0.5 }, { unitId: 1134 }], 1.5, [1, 1], 'ce6'],
      [[{ unitId: 569, minQty: 3 }, { unitId: 6 }], 4, [3, 1], 'ce7'],
    ];
    for (const [rows, budget, expectedQtys, label] of counterexamples) {
      const res = allocateFormationPop(4, budget, rows);
      expect(res.ok, label).toBe(true);
      if (!res.ok) continue;
      expect(res.rows.map((r) => r.qty), label).toEqual([...expectedQtys]);
      assertFrozenInvariants(res, rows, label);
    }

    // 矛盾约束与非法格式 fail-closed
    expect(allocateFormationPop(4, 30, [{ unitId: 331, minQty: 6 }])).toMatchObject({ ok: false, code: 'invalid-rows' });
    expect(allocateFormationPop(4, 30, [{ unitId: 1954, trainLimit: 1, minQty: 2 }])).toMatchObject({ ok: false, code: 'invalid-rows' });
    expect(allocateFormationPop(4, 30, [{ unitId: 1954, trainLimit: 1, trainCount: 2 }])).toMatchObject({ ok: false, code: 'invalid-rows' });
    expect(allocateFormationPop(4, 30, [{ unitId: 569 }, { unitId: 569 }])).toMatchObject({ ok: false, code: 'invalid-rows' });
    expect(allocateFormationPop(4, 73.6005, [{ unitId: 569 }])).toMatchObject({ ok: false, code: 'invalid-budget-format' });
    expect(allocateFormationPop(4, 201, [{ unitId: 569 }])).toMatchObject({ ok: false, code: 'above-max' });
    expect(allocateFormationPop(4, 10.5, [{ unitId: 569 }], { requireIntegerBudget: true })).toMatchObject({ ok: false, code: 'invalid-budget-format' });

    // 二期浮点误差归一化与 Pattern B 英雄剥离
    const floatBudget = 200 - 74 * 0.9; // 133.39999999999998
    const floatRes = allocateFormationPop(4, floatBudget, [{ unitId: 441, popPerUnit: 0.8 }, { unitId: 474, popPerUnit: 0.8 }]);
    expect(floatRes.ok).toBe(true);
    if (floatRes.ok) {
      expect([floatRes.popBudget, floatRes.popBudgetMilli]).toEqual([133.4, 133400]);
      assertFrozenInvariants(floatRes, [{ unitId: 441, popPerUnit: 0.8 }, { unitId: 474, popPerUnit: 0.8 }], 'phase2-float');
    }

    // 魏：Pattern A（一期含英雄总预算 23）vs Pattern B（二期剥离英雄后传 22）
    const weiA = allocateFormationPop(4, 23, [{ unitId: 1954, trainLimit: 1 }, { unitId: 359 }, { unitId: 542 }]);
    expect(weiA.ok).toBe(true);
    if (weiA.ok) {
      expect(weiA.rows.map((r) => r.qty)).toEqual([1, 17, 5]);
      assertFrozenInvariants(weiA, [{ unitId: 1954, trainLimit: 1 }, { unitId: 359 }, { unitId: 542 }], 'wei-A');
    }
    const weiB = allocateFormationPop(4, 22, [{ unitId: 359 }, { unitId: 542 }]);
    expect(weiB.ok).toBe(true);
    if (weiB.ok) {
      expect(weiB.rows.map((r) => r.qty)).toEqual([18, 4]);
      assertFrozenInvariants(weiB, [{ unitId: 359 }, { unitId: 542 }], 'wei-B');
    }
  });

  it('三国唯一英雄（1954/1966/1978）单编与混编在 10/30/70/100/200 恒为 qty=1', () => {
    for (const heroId of [1954, 1966, 1978]) {
      for (const pop of [10, 30, 70, 100, 200]) {
        const soloRows: FormationPopRowConstraint[] = [{ unitId: heroId, trainLimit: 1 }];
        const solo = allocateFormationPop(4, pop, soloRows);
        expect(solo.ok).toBe(true);
        if (solo.ok) {
          expect([solo.rows[0]!.qty, solo.rows[0]!.lockedByTrainLimit, solo.unspentPop]).toEqual([1, true, pop - 1]);
          assertFrozenInvariants(solo, soloRows, `hero-solo-${heroId}-${pop}`);
        }
        const mixedRows: FormationPopRowConstraint[] = [{ unitId: heroId, trainLimit: 1 }, { unitId: 359 }, { unitId: 542 }];
        const mixed = allocateFormationPop(4, pop, mixedRows);
        expect(mixed.ok).toBe(true);
        if (mixed.ok) {
          expect(mixed.rows[0]!.qty).toBe(1);
          assertFrozenInvariants(mixed, mixedRows, `hero-mixed-${heroId}-${pop}`);
        }
      }
    }
  });

  it('马来爪刀单只训练与 100 人口 200 只', () => {
    const malayRows: FormationPopRowConstraint[] = [{ unitId: 1125, popPerUnit: 0.5, trainCount: 1 }];
    const res = allocateFormationPop(4, 100, malayRows);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect([res.totalQty, res.totalPopUsed, res.unspentPop, res.totalSurplusQty]).toEqual([200, 100, 0, 0]);
      assertFrozenInvariants(res, malayRows, 'malay-karambit-100');
    }
  });
});

describe('失真配比收敛、全库 409 组扫描与 26 套低预算下限', () => {
  it('缅甸/凯尔特/高棉/罗马/波希米亚/图皮/格鲁吉亚代表数值精确锁定', () => {
    const check = (age: 2 | 3 | 4, civ: string, unitIds: number[], pop: number, qtys: number[], ctechs: number[] = []) => {
      const ev = evaluateFormationBatch({
        civ, age, effectiveOurUnits: unitIds, catalog: FORMATION_CATALOG,
        batchQuery: makeBatchQuery({ total: pop, hasExplicitTotal: pop !== FORMATION_AGE_DEFAULT_POP[age], ...(ctechs.length ? { costTechIds: ctechs } : {}) }),
      });
      expect([ev.linkError, ev.inPlaceError, ev.allocation.ok], `${civ}@${pop}`).toEqual([null, null, true]);
      expect(ev.rows!.map((r) => r.qty), `${civ}@${pop}`).toEqual(qtys);
      return ev;
    };
    check(4, 'Burmese', [1134, 550, 542], 100, [76, 8, 16]);
    check(4, 'Celts', [567, 588, 542], 100, [76, 8, 16]);
    check(4, 'Khmer', [1134, 542], 100, [84, 16]);
    check(4, 'Romans', [1793, 1792], 100, [92, 8]);
    check(4, 'Romans', [1793, 1792], 70, [62, 8]);
    check(4, 'Bohemians', [1706, 5, 1709], 100, [12, 83, 5]);
    check(4, 'Bohemians', [1706, 5, 1709], 70, [11, 54, 5]);

    const t30 = check(4, 'Tupi', [2581, 359], 30, [30, 15]);
    expect([t30.totalQty, t30.totalPopUsed, t30.totalSurplusQty, t30.totals]).toEqual([45, 30, 0, { Food: 525, Wood: 975, Gold: 675, Stone: 0 }]);
    const t70 = check(4, 'Tupi', [2581, 359], 70, [70, 35]);
    expect([t70.totalQty, t70.totalPopUsed, t70.totalSurplusQty, t70.totals]).toEqual([105, 70, 0, { Food: 1225, Wood: 2275, Gold: 1575, Stone: 0 }]);
    const t100 = check(4, 'Tupi', [2581, 359], 100, [100, 50]);
    expect([t100.totalQty, t100.totalPopUsed, t100.totalSurplusQty, t100.totals]).toEqual([150, 100, 0, { Food: 1750, Wood: 3250, Gold: 2250, Stone: 0 }]);
    const t150 = check(4, 'Tupi', [2581, 359], 150, [150, 75]);
    expect([t150.totalQty, t150.totalPopUsed, t150.totalSurplusQty, t150.totals]).toEqual([225, 150, 0, { Food: 2625, Wood: 4875, Gold: 3375, Stone: 0 }]);

    const g100Off = check(4, 'Georgians', [441, 474], 100, [50, 50]);
    expect([g100Off.totals, g100Off.researchCostTotals]).toEqual([{ Food: 4000, Wood: 2000, Gold: 3000, Stone: 0 }, null]);
    const g100On = check(4, 'Georgians', [441, 474], 100, [63, 62], [924]);
    expect([g100On.totalQty, g100On.totalPopUsed, g100On.unspentPop, g100On.totals]).toEqual([125, 100, 0, { Food: 5040, Wood: 2480, Gold: 3720, Stone: 0 }]);
    expect(g100On.researchCostTotals).toEqual({ Food: 550, Wood: 0, Gold: 250, Stone: 0 });
    const g70On = check(4, 'Georgians', [441, 474], 70, [44, 43], [924]);
    expect([g70On.totalQty, g70On.totalPopUsed, g70On.unspentPop, g70On.rows!.map((r) => r.popShareTenths)]).toEqual([87, 69.6, 0.4, [506, 494]]);
    expect(g70On.totals).toEqual({ Food: 3520, Wood: 1720, Gold: 2580, Stone: 0 });
  });

  it('全库 56 文明 403 搭配 + 6 套格鲁吉亚 924 = 409 组：26 套抬高 minPop、不变量全绿、零 ma.buildings 注入', async () => {
    let groups = 0;
    let raisedCount = 0;
    let buildingRoutes = 0;
    let buildingPairs = 0;
    let georgian924Count = 0;

    for (const civEntry of civFormationContent) {
      for (const route of civEntry.routes.filter((r) => r.style !== 'fun')) {
        if (route.buildings?.length) buildingRoutes += 1;
        for (const group of route.units.choices?.length ? route.units.choices : [[]]) {
          groups += 1;
          if (route.buildings?.length) buildingPairs += 1;
          const unitIds = [...new Set([...route.units.core, ...group])];
          const baseConstraints: FormationPopRowConstraint[] = unitIds.map((uid) => {
            const unit = FORMATION_CATALOG.core.unitById[uid];
            return {
              unitId: uid,
              popPerUnit: resolveEffectiveUnitPopSpace(uid, civEntry.civ, [], { ...FORMATION_CATALOG.core, trees: FORMATION_CATALOG.trees, age: route.age }),
              trainCount: unitTrainCount(unit),
              ...(unit?.trainLimit !== undefined ? { trainLimit: unit.trainLimit } : {}),
            };
          });
          const minInfo = computeFormationMinPop(baseConstraints, route.batchRoleOverrides);
          if (minInfo.raisedBySiegeCap) raisedCount += 1;

          const probe = evaluateFormationBatch({ civ: civEntry.civ, age: route.age, effectiveOurUnits: unitIds, catalog: FORMATION_CATALOG });
          const unlockTechIds = probe.requiredUnlocks.filter((u) => u.selectable).map((u) => u.techId);
          const presets = FORMATION_AGE_POP_PRESETS[route.age];
          const totals = [...new Set([minInfo.minPop, ...presets, 200])];
          for (const total of totals) {
            const res = evaluateFormationBatch({
              civ: civEntry.civ, age: route.age, effectiveOurUnits: unitIds, catalog: FORMATION_CATALOG,
              batchQuery: makeBatchQuery({ total, hasExplicitTotal: total !== FORMATION_AGE_DEFAULT_POP[route.age], ...(unlockTechIds.length ? { unlockTechIds } : {}) }),
            });
            expect([res.pricingStatus, res.linkError, res.allocation.ok], `${civEntry.civ}|${route.id}|${total}`).toEqual(['exact', null, true]);
            if (res.allocation.ok) assertFrozenInvariants(res.allocation, res.constraints, `${civEntry.civ}|${route.id}|${total}`);
            const ref = evaluateTrainTotal(FORMATION_CATALOG, {
              civ: civEntry.civ, age: route.age, ageRaw: null, techs: [...res.activePaidUnlockIds],
              rows: res.rows!.map((r) => ({ unit: r.unitId, qty: String(r.qty) })),
            });
            expect([ref.invalidTechIds, res.totals!.Food, res.totals!.Wood, res.totals!.Gold, res.totals!.Stone]).toEqual([
              [], ref.total.Food ?? 0, ref.total.Wood ?? 0, ref.total.Gold ?? 0, ref.total.Stone ?? 0,
            ]);
          }

          const proj = (await projectFormationBundle(civEntry.civ, route, FORMATION_CATALOG, {
            pick: group.length ? group : undefined,
            batchQuery: makeBatchQuery(unlockTechIds.length ? { unlockTechIds } : {}),
          }))!;
          expect(decodeProduction(proj.batch.production.href!.split('?')[1]!).errors).toEqual([]);
          if (proj.batch.duel.href) {
            const dp = new URLSearchParams(proj.batch.duel.href.split('?')[1]!);
            expect(dp.has('mb')).toBe(false);
            const ma = JSON.parse(dp.get('ma') ?? '{}') as { buildings?: unknown };
            expect(ma.buildings).toBeUndefined();
            expect(decodeMixedDuel(dp)).toMatchObject({ errors: [], bPending: true });
          }

          // 格鲁吉亚 924 变体全量扫描
          if (civEntry.civ === 'Georgians' && route.age === 4 && probe.costTechOptions.some((o) => o.techId === 924)) {
            georgian924Count += 1;
            const ctechs = [924];
            for (const total of [...new Set([minInfo.minPop, 30, 70, 100, 200])]) {
              const gRes = evaluateFormationBatch({
                civ: civEntry.civ, age: 4, effectiveOurUnits: unitIds, catalog: FORMATION_CATALOG,
                batchQuery: makeBatchQuery({ total, hasExplicitTotal: total !== 70, costTechIds: ctechs, ...(unlockTechIds.length ? { unlockTechIds } : {}) }),
              });
              expect([gRes.pricingStatus, gRes.linkError, gRes.allocation.ok]).toEqual(['exact', null, true]);
              if (gRes.allocation.ok) assertFrozenInvariants(gRes.allocation, gRes.constraints, `geo924|${route.id}|${total}`);
            }
          }
        }
      }
    }
    expect([civs.length, groups, raisedCount, buildingRoutes, buildingPairs, georgian924Count]).toEqual([56, 403, 26, 18, 21, 6]);
    expect(computeFormationMinPop([{ unitId: 569 }, { unitId: 6 }]).minPop).toBe(2);
    expect(computeFormationMinPop([{ unitId: 2706 }, { unitId: 331 }]).minPop).toBe(3);
    expect(computeFormationMinPop([{ unitId: 1706 }, { unitId: 5 }, { unitId: 1709 }]).minPop).toBe(6);
  }, 90000);
});

describe('924 全链路核价/PK/生产隔离、120/200 实体门槛与低预算/队列边界', () => {
  it('924 在 trainTotal、duel、mixedTechReceipt 与持续生产隔离全链路打通', async () => {
    // 1. formations -> trainTotal -> duel -> production
    const geo = await projectBundle('Georgians', 'georgians-monaspa-field', {
      batchQuery: makeBatchQuery({ total: 100, hasExplicitTotal: true, costTechIds: [924] }),
    });
    expect(geo.batch.evaluation.linkError).toBeNull();
    expect(geo.batch.trainTotal.techIds).toContain(924);
    expect(geo.batch.duel.aTechIds).toContain(924);
    expect(geo.batch.production.techIds).not.toContain(924);

    // 2. evaluateTrainTotal 精准回执（跳过费用兜底）且不改单价
    const tt = evaluateTrainTotal(FORMATION_CATALOG, {
      civ: 'Georgians', age: 4, ageRaw: null, techs: [924],
      rows: [{ unit: 441, qty: '63' }, { unit: 474, qty: '62' }],
    });
    expect(tt.invalidTechIds).toEqual([]);
    expect(tt.incomplete).toBe(false);
    expect(tt.total).toEqual({ Food: 5040, Wood: 2480, Gold: 3720 });
    const c924 = tt.techs.find((c) => c.id === 924);
    expect(c924?.effectKind).toBe('pop-space');
    expect(c924?.hint).toContain('仅影响人口占用');
    expect(c924?.hint).toContain('0.8');

    // 3. 非格鲁吉亚拒绝 924
    const wrongCiv = evaluateTrainTotal(FORMATION_CATALOG, {
      civ: 'Franks', age: 4, ageRaw: null, techs: [924], rows: [{ unit: 569, qty: '10' }],
    });
    expect(wrongCiv.invalidTechIds).toContain(924);

    // 4. mixedDuel + mixedTechReceipt 按独立 popSpaceRows 区分骑乘与非骑乘（重投 588）
    const simCtx = makeSimContext(FORMATION_CATALOG.core.techs, FORMATION_CATALOG.trees);
    const sideInput = {
      civ: 'Georgians',
      age: '4',
      techs: ['924'],
      rows: [{ uid: '441', qty: '10' }, { uid: '588', qty: '2' }],
    };
    const sideView = resolveMixedSide(simCtx, FORMATION_CATALOG.core, sideInput, 'a');
    const opt924 = sideView.techs.find((t) => t.t.id === 924);
    expect(opt924?.popSpace).toBe(true);
    expect(opt924?.popSpaceRows).toEqual([0]);
    if (opt924) {
      const receipt = buildMixedTechOptionReceipt({ ctx: simCtx, side: 'a', opt: opt924, input: sideInput, sideView });
      expect(receipt.segments.some((s) => s.text.includes('仅影响人口占用') && s.rowCodes.includes('A1'))).toBe(true);
      expect(receipt.segments.some((s) => s.kind === 'excluded' && s.rowCodes.includes('A2'))).toBe(true);
    }
  });

  it('120/121/200/201/225 实体门槛互斥、低兵量无行与队列守卫', async () => {
    const t80 = await projectBundle('Tupi', 'tupi-blackwood-halberdier', { batchQuery: makeBatchQuery({ total: 80, hasExplicitTotal: true }) });
    expect([t80.batch.duel.aFieldTotal, t80.batch.duel.fastFallbackNotice, t80.batch.duel.duelOverCapNotice]).toEqual([120, null, null]);
    expect(t80.batch.duel.href).toBeTruthy();

    const t100 = await projectBundle('Tupi', 'tupi-blackwood-halberdier', { batchQuery: makeBatchQuery({ total: 100, hasExplicitTotal: true }) });
    expect([t100.batch.duel.aFieldTotal, Boolean(t100.batch.duel.fastFallbackNotice), t100.batch.duel.duelOverCapNotice]).toEqual([150, true, null]);

    const t150 = await projectBundle('Tupi', 'tupi-blackwood-halberdier', { batchQuery: makeBatchQuery({ total: 150, hasExplicitTotal: true }) });
    expect([t150.batch.duel.aFieldTotal, t150.batch.duel.href, t150.batch.duel.fastFallbackNotice, Boolean(t150.batch.duel.duelOverCapNotice)]).toEqual([225, undefined, null, true]);
    expect(t150.batch.trainTotal.href).toBeTruthy();
    expect(t150.batch.production.canOpenModal).toBe(false);
    expect(t150.batch.production.href).toBeTruthy();
    expect(t150.batch.duel.scale120?.scaledTotal).toBeLessThanOrEqual(120);
    expect(t150.batch.duel.scale200?.scaledTotal).toBeLessThanOrEqual(200);

    const g160 = await projectBundle('Georgians', 'georgians-monaspa-field', { batchQuery: makeBatchQuery({ total: 160, hasExplicitTotal: true, costTechIds: [924] }) });
    expect([g160.batch.duel.aFieldTotal, Boolean(g160.batch.duel.fastFallbackNotice), g160.batch.duel.duelOverCapNotice]).toEqual([200, true, null]);
    const g161 = await projectBundle('Georgians', 'georgians-monaspa-field', { batchQuery: makeBatchQuery({ total: 161, hasExplicitTotal: true, costTechIds: [924] }) });
    expect([g161.batch.duel.aFieldTotal, g161.batch.duel.fastFallbackNotice, Boolean(g161.batch.duel.duelOverCapNotice)]).toEqual([201, null, true]);

    const saxon = await projectBundle('Saxons', 'saxons-retainer-tower');
    expect([saxon.batch.duel.trebuchetExcluded, saxon.batch.duel.label]).toEqual([true, '仅测野战单位']);

    // SSR 渲染检查
    const noop = () => {};
    const renderCost = (evaluation: FormationBatchEvaluation, actions: ReturnType<typeof describeBatchFormationActions>) =>
      renderToStaticMarkup(createElement(FormationCostPanel, {
        evaluation, actions, totalDraft: String(evaluation.total), totalDraftError: null, minTotalLiftNotice: null, disabled: false,
        onTotalInputChange: noop, onStepTotal: noop, onRestoreValidTotal: noop, onResetTotalTo: noop, onToggleUnlockTech: noop, onToggleCostTech: noop,
      }));
    const renderDrawer = (civ: string, bundle: Awaited<ReturnType<typeof projectBundle>>, evalOverride?: Partial<FormationBatchEvaluation>) => {
      const batch = evalOverride ? { ...bundle.batch, evaluation: { ...bundle.batch.evaluation, ...evalOverride } } : bundle.batch;
      return renderToStaticMarkup(createElement(StaticRouter, { location: '/formations' }, createElement(FormationDetailsDrawer, {
        civ, view: bundle.view, batch, catalog: FORMATION_CATALOG, actions: describeBatchFormationActions(batch), detailsOpen: true, toolsDisabled: false,
        onDetailsOpenChange: noop, onOpenProductionModal: noop, onNavigateTool: noop, onEntityClick: noop,
      })));
    };
    const renderLineup = (civ: string, bundle: Awaited<ReturnType<typeof projectBundle>>) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: '/formations' }, createElement(FormationLineupCard, {
        civ, view: bundle.view, batch: bundle.batch, catalog: FORMATION_CATALOG, candidateRoutes: [], lineupOptions: [],
        altTriggerRef: { current: null }, disabled: false, onOpenAltModal: noop, onOpenCandidate: noop, onBackToFormal: noop, onEntityClick: noop,
      })));

    const t150Cost = renderCost(t150.batch.evaluation, describeBatchFormationActions(t150.batch));
    expect(t150Cost).toContain('data-testid="fm-duel-cap-note"');
    expect(t150Cost).not.toContain('fm-fast-fallback-note');
    expect(t150Cost).toContain('<span class="num nw">200 实体</span>');
    expect(renderDrawer('Tupi', t150)).toContain('aria-describedby="fm-duel-cap-note"');

    const burmese100 = await projectBundle('Burmese', 'burmese-elephant-onager-scorpion', { batchQuery: makeBatchQuery({ total: 100, hasExplicitTotal: true }) });
    expect(renderLineup('Burmese', burmese100)).toContain('data-testid="fm-cap-notices"');

    const frLow = await projectBundle('Franks', 'franks-paladin-skirmisher', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }) });
    expect([frLow.batch.evaluation.pricingStatus, frLow.batch.evaluation.rows, frLow.batch.evaluation.totals, frLow.batch.evaluation.inPlaceError?.suggestedTotal]).toEqual(['exact', null, null, 2]);
    const frLowCost = renderCost(frLow.batch.evaluation, describeBatchFormationActions(frLow.batch));
    expect(frLowCost).toContain('data-testid="fm-low-count-price-note">人口预算不足，请在上方调整或恢复人口预算后再核对。</p>');
    expect(frLowCost).not.toContain('fm-total-prices');
    expect(frLowCost).not.toContain('fm-pop-preset-30');
    const frLowDrawer = renderDrawer('Franks', frLow);
    expect(frLowDrawer).not.toContain('fm-unit-price-breakdown');
    expect(frLowDrawer).not.toContain('单价与配比');
    expect(frLowDrawer).toContain('人口不足，暂不比较');

    const frBadLink = await projectBundle('Franks', 'franks-paladin-skirmisher', { batchQuery: { kind: 'invalid', reason: 'test' } });
    const frBadCost = renderCost(frBadLink.batch.evaluation, describeBatchFormationActions(frBadLink.batch));
    expect(frBadCost).not.toContain('fm-pop-preset-30');
    expect(frBadCost).not.toContain('fm-pop-preset-70');
    expect(frBadCost).not.toContain('fm-pop-preset-100');

    const spBoth = await projectBundle('Spanish', 'handcannon-halberdier', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }) });
    expect(renderCost(spBoth.batch.evaluation, describeBatchFormationActions(spBoth.batch))).toContain('需先确认化学，才能核费并带入其他工具。');
    const spUnlockedLow = await projectBundle('Spanish', 'handcannon-halberdier', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true, unlockTechIds: [47] }) });
    expect(renderCost(spUnlockedLow.batch.evaluation, describeBatchFormationActions(spUnlockedLow.batch))).toContain('人口预算不足，请在上方调整或恢复人口预算后再核对。');
    const spLockedOk = await projectBundle('Spanish', 'handcannon-halberdier', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    const spLockedDrawer = renderDrawer('Spanish', spLockedOk);
    expect(spLockedDrawer).toContain('data-testid="fm-breakdown-total-cost"');
    expect(spLockedDrawer).toContain('待确认解锁');
    expect(spLockedDrawer).not.toContain('fm-batch-subbox-620');

    const t70 = await projectBundle('Tupi', 'tupi-blackwood-halberdier');
    const t70Cost = renderCost(t70.batch.evaluation, describeBatchFormationActions(t70.batch));
    expect(t70Cost).toContain('实编');
    expect(t70Cost).not.toContain('未用 <span class="num nw">0 人口</span>');
    const t70Drawer = renderDrawer('Tupi', t70);
    expect(t70Drawer).toContain('fm-unit-price-breakdown');
    expect(t70Drawer).toContain('fm-breakdown-summary');
    expect(t70Drawer).toContain('fm-batch-subbox-359');
    expect(t70Drawer).toContain('实付 <span class="num nw">35 批</span>（每批 <span class="num nw">1 只</span>）');
    expect(t70Drawer).toContain('1,225 食');
    expect(t70Drawer).toContain('875 木');
    expect(t70Drawer).toContain('每批 2 只');
    expect(t70Drawer).toContain('留余 <span class="num nw">0 只</span>');
    expect(t70Drawer.indexOf('fm-unit-price-breakdown')).toBeLessThan(t70Drawer.indexOf('formation-readiness'));

    const gDual100 = await projectBundle('Georgians', 'georgians-monaspa-field', { pick: '441.474', batchQuery: makeBatchQuery({ total: 100, hasExplicitTotal: true, costTechIds: [924] }) });
    const gDual100Cost = renderCost(gDual100.batch.evaluation, describeBatchFormationActions(gDual100.batch));
    expect(gDual100Cost).toContain('aria-describedby="fm-pop-tech-hint-924"');
    expect(gDual100Cost).toContain('id="fm-pop-tech-hint-924"');
    expect(gDual100Cost).toContain('实编');
    expect(gDual100Cost).not.toContain('未用 <span class="num nw">0 人口</span>');
    const gDual100Drawer = renderDrawer('Georgians', gDual100);
    expect(gDual100Drawer).toContain('fm-batch-subbox-441');
    expect(gDual100Drawer).toContain('fm-batch-subbox-474');
    expect(gDual100Drawer).toContain('5,040 食');
    expect(gDual100Drawer).toContain('2,480 木');
    expect(gDual100Drawer).toContain('3,720 金');
    expect(gDual100Drawer).toContain('fm-breakdown-summary');

    const steadyPace3 = { kind: 'valid' as const, values: { ...defaultFormationSteadyValues(false), mahayana: true } };
    const benEleRoute = civFormationContent.find((c) => c.civ === 'Bengalis')!.routes.find((r) => r.id === 'bengalis-elephant-elephant-archer')!;
    const benEle = (await projectFormationBundle('Bengalis', benEleRoute, FORMATION_CATALOG, { steadyQuery: steadyPace3 }))!;
    expect(renderDrawer('Bengalis', benEle)).toContain('单价与配比 · 稳态 65.9 人口');
    expect(renderDrawer('Bengalis', benEle)).not.toContain('单价与配比 · 稳态 66 人口');

    const benTrashRoute = civFormationContent.find((c) => c.civ === 'Bengalis')!.routes.find((r) => r.id === 'bengalis-halberdier-trash-zero-gold')!;
    const benTrash = (await projectFormationBundle('Bengalis', benTrashRoute, FORMATION_CATALOG, { steadyQuery: steadyPace3 }))!;
    expect(renderDrawer('Bengalis', benTrash)).toContain('单价与配比 · 稳态 121.7 人口');
    expect(renderDrawer('Bengalis', benTrash)).not.toContain('单价与配比 · 稳态 122 人口');

    expect(
      billRosterFromQuotedLines(
        [{ unitId: 1, unitZh: '零费兵', trainCount: 1, cost: { Food: 0, Wood: 0, Gold: 0, Stone: 0 }, notes: [], pricingProblems: [], status: 'ok', reason: '', needUnlockId: null, unlockName: '', unlockSelectable: false }],
        [{ unitId: 1, role: 'field', qty: 30, popPerUnit: 1, popPerUnitMilli: 1000, popUsed: 30, popUsedMilli: 30000, popShareTenths: 1000, trainCount: 1, billedBatches: 30, deliveredQty: 30, surplusQty: 0, minQty: 1, maxQty: null, hitCap: false, lockedByTrainLimit: false }],
        30000,
      ).goldSharePct,
    ).toBeNull();
  });

  it('URL 省略、坏链与队列隔离', async () => {
    expect([
      batchToSearchParams({ total: 70, age: 4 }),
      batchToSearchParams({ total: 70, age: 4, explicitTotal: false }, { fullShare: true }),
      batchToSearchParams({ total: 70, age: 4, explicitTotal: true }, { fullShare: true }),
    ]).toEqual([{}, {}, { n: 70 }]);
    expect([batchToSearchParams({ total: 24, age: 3 }), batchToSearchParams({ total: 10, age: 2 })]).toEqual([{}, {}]);
    expect(batchToSearchParams({ total: 32, age: 4, unlockTechIds: [47], costTechIds: [488] }, { fullShare: true })).toEqual({ n: 32, unlock: '47', ctech: '488' });
    const search = buildFormationsSearch({ civ: 'Franks', age: 4, route: 'franks-throwing-axeman-light-cav', n: 30, unlock: '47', ctech: '488', queue: '531:82:1,546:101:2' });
    const parsed = parseFormationsQuery(search, civs);
    expect(parsed).toMatchObject({
      kind: 'civ',
      batch: { kind: 'valid', values: { total: 30, unlockTechIds: [47], costTechIds: [488] } },
      queue: { kind: 'explicit', rows: [{ unit: 531, building: 82, count: 1 }, { unit: 546, building: 101, count: 2 }] },
    });
    if (parsed.kind === 'civ') expect(serializeBatchKey(parsed.batch)).toBe('v:explicit:30|47|488');

    const noN = parseFormationsQuery('?civ=Franks&age=2', civs);
    expect(noN).toMatchObject({ kind: 'civ', batch: { kind: 'valid', values: { hasExplicitTotal: false } } });
    if (noN.kind === 'civ') expect(noN.batch.kind === 'valid' && noN.batch.values.total).toBeUndefined();

    expect(parseFormationsQuery('?civ=Franks&n=0', civs)).toMatchObject({ kind: 'civ', batch: { kind: 'invalid' } });
    expect(parseFormationsQuery('?civ=Franks&n=201', civs)).toMatchObject({ kind: 'civ', batch: { kind: 'invalid' } });
    expect(parseFormationsQuery('?civ=Franks&queue=531:82:0,546:101:0', civs)).toMatchObject({ kind: 'civ', queue: { kind: 'invalid' } });

    const sites = { 2706: [82], 331: [82], 2587: [12, 104] };
    const names = { 82: '城堡', 12: '兵营', 104: '修道院' };
    expect(validateProductionQueueDraft([{ unit: 2706, building: 82, count: '1' }, { unit: 331, building: 82, count: '0' }], sites, names).repeatedBuildings).toEqual([]);
    expect(validateProductionQueueDraft([{ unit: 2706, building: 82, count: '0' }, { unit: 331, building: 82, count: '0' }], sites, names)).toMatchObject({ ok: false, allPaused: true });
    const href = buildProductionTargetHref('Saxons', 4, [], [{ unit: 2706, building: 82, count: 1 }, { unit: 331, building: 82, count: 0 }]);
    expect(href).toBe(`/production?${encodeProduction({ civ: 'Saxons', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 2706, building: 82, count: '1' }, { unit: 331, building: 82, count: '0' }] })}`);
  });

  it('全 56 文明 403 展开组合 ctech OFF 零泄漏（14 清零）且 ON 精确携带（20 同步）', async () => {
    const simCtx = makeSimContext(FORMATION_CATALOG.core.techs, FORMATION_CATALOG.trees);
    let expanded = 0, trebGroups = 0, unlockGroups = 0, leakedOff = 0, ctechOnCount = 0, geo924 = 0, scale120Count = 0, scale200Count = 0;
    const isPureCostUnique = (t: { t: { type: string }; cost: boolean; partial?: boolean; numeric: boolean; ballistics?: boolean; trample?: boolean; rangedSplash?: boolean; passThrough?: boolean; unmodeled?: boolean }) =>
      t.t.type === 'UniqueTech' && Boolean(t.cost || t.partial) && !t.numeric && !t.ballistics && !t.trample && !t.rangedSplash && !t.passThrough && !t.unmodeled;
    const leakedKeys: string[] = [];

    for (const entry of civFormationContent) {
      for (const route of entry.routes.filter((r) => r.style !== 'fun')) {
        const count = Math.max(1, route.units.choices?.length ?? 0);
        for (let i = 0; i < count; i += 1) {
          expanded += 1;
          const group = route.units.choices?.[i];
          const pick = i > 0 && group ? group.join('.') : undefined;
          const key = `${entry.civ}/${route.id}/${pick ?? 'default'}`;
          let bundle = (await projectFormationBundle(entry.civ, route, FORMATION_CATALOG, { ...(pick ? { pick } : {}), batchQuery: makeBatchQuery({ total: 200, hasExplicitTotal: true }) }))!;
          const reqUnlocks = bundle.batch.evaluation.requiredUnlocks.map((u) => u.techId);
          if (reqUnlocks.length > 0) {
            unlockGroups += 1;
            expect(bundle.batch.duel.href).toBeUndefined();
            bundle = (await projectFormationBundle(entry.civ, route, FORMATION_CATALOG, { ...(pick ? { pick } : {}), batchQuery: makeBatchQuery({ total: 200, hasExplicitTotal: true, unlockTechIds: reqUnlocks }) }))!;
          }
          const duel = bundle.batch.duel;
          if (duel.trebuchetExcluded) trebGroups += 1;
          expect(duel.aTechIds.length, `${key} non-empty`).toBeGreaterThan(0);
          const fieldInput = { civ: entry.civ, age: String(route.age), techs: [] as string[], rows: duel.aFieldRows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })) };
          const probe = resolveMixedSide(simCtx, FORMATION_CATALOG.core, fieldInput, 'a');
          const rawExpected = mixedCombatTechs.selectEraMixedCombatTechIds(probe.techs, entry.civ, route.age);
          const expectedIds = mixedCombatTechs.selectEraMixedCombatTechIds(probe.techs.filter((t) => !isPureCostUnique(t)), entry.civ, route.age);
          if (rawExpected.length !== expectedIds.length) {
            leakedOff += 1;
            leakedKeys.push(`${key}:${rawExpected.filter((id) => !expectedIds.includes(id)).join(',')}`);
            expect(duel.href, `${key} off href`).toBeTruthy();
            const decOff = decodeMixedDuel(new URL(`https://test.local${duel.href!}`).searchParams);
            expect([decOff.errors, decOff.input.a.techs.map(Number)], `${key} off ma.techs`).toEqual([[], expectedIds]);
          }
          expect(duel.aTechIds, `${key} ctech=OFF`).toEqual(expectedIds);
          if (duel.aFieldTotal <= 200) expect(resolveMixedSide(simCtx, FORMATION_CATALOG.core, { ...fieldInput, techs: duel.aTechIds.map(String) }, 'a').errors, `${key}`).toEqual([]);
          for (const act of [duel.scale120, duel.scale200]) {
            if (!act) continue;
            if (act.targetCap === 120) scale120Count += 1; else scale200Count += 1;
            const dec = decodeMixedDuel(new URL(`https://test.local${act.href}`).searchParams);
            expect([dec.errors, dec.input.a.techs.map(Number), resolveMixedSide(simCtx, FORMATION_CATALOG.core, dec.input.a, 'a').errors]).toEqual([[], duel.aTechIds, []]);
          }
          const ctechIds = bundle.batch.evaluation.costTechOptions.map((o) => o.techId).sort((a, b) => a - b);
          if (ctechIds.length === 0) continue;
          ctechOnCount += 1;
          const onB = (await projectFormationBundle(entry.civ, route, FORMATION_CATALOG, { ...(pick ? { pick } : {}), batchQuery: makeBatchQuery({ total: 100, hasExplicitTotal: true, unlockTechIds: reqUnlocks, costTechIds: ctechIds }) }))!;
          const onDuel = onB.batch.duel;
          const onExpected = mixedCombatTechs.selectEraMixedCombatTechIds(probe.techs, entry.civ, route.age, ctechIds);
          expect(onDuel.aTechIds, `${key} ctech=ON`).toEqual(onExpected);
          expect(onDuel.href, `${key} on href`).toBeTruthy();
          const decOn = decodeMixedDuel(new URL(`https://test.local${onDuel.href!}`).searchParams);
          expect([decOn.errors, decOn.input.a.techs.map(Number)], `${key} on ma.techs`).toEqual([[], onExpected]);
          if (entry.civ === 'Georgians' && ctechIds.includes(924)) {
            geo924 += 1;
            expect(duel.aTechIds).not.toContain(924);
            expect(onB.batch.production.techIds).not.toContain(924);
          } else {
            for (const tid of ctechIds) expect(onB.batch.production.techIds, `${key} prod`).toContain(tid);
          }
        }
      }
    }
    expect([expanded, trebGroups, unlockGroups, leakedOff, ctechOnCount, geo924]).toEqual([403, 12, 27, 14, 20, 6]);
    expect(leakedKeys.some((k) => k.startsWith('Poles/poles-discount-knights/') && k.endsWith(':782'))).toBe(true);
    expect(leakedKeys.some((k) => k.startsWith('Gurjaras/gurjaras-castle-camels/') && k.endsWith(':835'))).toBe(true);
    expect(FORMATION_CATALOG.core.techById[373]?.type).not.toBe('UniqueTech');
    expect([scale120Count > 0, scale200Count > 0]).toEqual([true, true]);
    const mkSyn = (id: number, type: string, extra: Partial<mixedCombatTechs.MixedTechOption>): [number, mixedCombatTechs.MixedTechOption] => [id, { t: { id, type, age: 4, zh: '合成', en: 'syn' } as never, numeric: false, cost: false, rows: [0], ...extra }];
    const malayOff = await projectBundle('Malay', 'malay-two-handed-swordsman-sustain');
    const spy = vi.spyOn(mixedCombatTechs, 'collectFieldMixedTechOptions').mockReturnValueOnce(new Map([
      mkSyn(9901, 'UniqueTech', { cost: true }), mkSyn(9902, 'UniqueTech', { partial: true }), mkSyn(9903, 'UniqueTech', { cost: true, numeric: true }), mkSyn(9904, 'UniqueTech', { cost: true, ballistics: true }), mkSyn(9905, 'UniqueTech', { partial: true, trample: true }),
      mkSyn(9906, 'UniqueTech', { cost: true, rangedSplash: true }), mkSyn(9907, 'UniqueTech', { cost: true, passThrough: true }), mkSyn(9908, 'UniqueTech', { cost: true, unmodeled: true }), mkSyn(9909, 'Research', { cost: true }), mkSyn(9910, 'UniqueTech', { popSpace: true }),
    ]));
    try {
      expect(buildBatchDuelAction(malayOff.batch.evaluation, FORMATION_CATALOG).aTechIds).toEqual([9903, 9904, 9905, 9906, 9907, 9908, 9909]);
    } finally { spy.mockRestore(); }

    // 法兰克三时代精确科技 ID 与动作区「本次参战」SSR 标注
    const frFeudal = await projectBundle('Franks', 'franks-feudal-scouts');
    expect(frFeudal.batch.duel.aTechIds).toEqual([67, 81]);
    const frCastle = await projectBundle('Franks', 'franks-castle-knights');
    expect(frCastle.batch.duel.aTechIds).toEqual([39, 67, 68, 81, 82]);
    const frImpRoute = civFormationContent.find((c) => c.civ === 'Franks')!.routes.find((r) => r.id === 'franks-paladin-skirmisher')!;
    const frImp = (await projectFormationBundle('Franks', frImpRoute, FORMATION_CATALOG, {
      steadyQuery: { kind: 'valid', values: defaultFormationSteadyValues(false) },
    }))!;
    expect(frImp.batch.duel.aTechIds).toEqual([39, 47, 67, 68, 75, 80, 81, 82, 93, 199, 200, 211, 212]);
    const noop = () => {};
    const frDrawer = renderToStaticMarkup(createElement(StaticRouter, { location: '/formations' }, createElement(FormationDetailsDrawer, {
      civ: 'Franks', view: frImp.view, batch: frImp.batch, catalog: FORMATION_CATALOG, actions: describeBatchFormationActions(frImp.batch),
      detailsOpen: true, toolsDisabled: false, onDetailsOpenChange: noop, onOpenProductionModal: noop, onNavigateTool: noop, onEntityClick: noop,
    })));
    expect(frDrawer).toContain('fm-duel-roster-strip');
    expect(frDrawer).toContain('本次参战');
    expect(frDrawer).toContain('稳态 88 名');
    expect(frDrawer).toContain('含帝王战斗科技');
  }, 60_000);
});
