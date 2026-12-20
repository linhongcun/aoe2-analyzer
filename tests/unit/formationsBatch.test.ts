import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { projectFormationBundle, type FormationBatchEvaluation } from '../../src/domain/civFormations';
import { billRosterFromQuotedLines, evaluateFormationBatch } from '../../src/domain/formationBatch';
import { allocateFormationBatchBaseline, hamiltonBoundedExact } from '../../src/domain/formationBatchAlloc';
import { validateProductionQueueDraft } from '../../src/domain/formationProductionQueue';
import { buildFormationsSearch, buildProductionTargetHref, parseFormationsQuery } from '../../src/domain/formationRoute';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction, encodeProduction } from '../../src/domain/production';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { FormationCostPanel } from '../../src/features/formations/components/FormationCostPanel';
import { FormationDetailsDrawer } from '../../src/features/formations/components/FormationDetailsDrawer';
import { describeBatchFormationActions } from '../../src/features/formations/logic/formationActions';
import { batchToSearchParams, serializeBatchKey } from '../../src/features/formations/logic/formationQueryParams';
import { FORMATION_CATALOG, makeBatchQuery, projectBundle } from './helpers/formations';

describe('同兵量两阶段注水均衡分配与受限让位池不变量', () => {
  it('受限让位池不挪用非让位行，满池等价与双受限锁属性扫描零反例', () => {
    const ok = allocateFormationBatchBaseline([
      { unitId: 10, minQty: 1, unitZh: '兵A' },
      { unitId: 20, minQty: 1, unitZh: '兵B' },
      { unitId: 30, minQty: 1, lockedQty: 9, allowedDonorIds: [10], unitZh: '兵C' },
    ], 30);
    expect(ok).toMatchObject({ ok: true, qtys: [6, 15, 9] });

    const over = allocateFormationBatchBaseline([
      { unitId: 10, minQty: 1 },
      { unitId: 20, minQty: 1 },
      { unitId: 30, minQty: 1, lockedQty: 15, allowedDonorIds: [10] },
    ], 30);
    expect(over).toMatchObject({ ok: false, code: 'donor-cap-exceeded', donorMaxGive: 14, donorUnitIds: [10] });

    const four = allocateFormationBatchBaseline([
      { unitId: 1, minQty: 1 }, { unitId: 2, minQty: 1 }, { unitId: 3, minQty: 1 },
      { unitId: 4, minQty: 1, lockedQty: 7, allowedDonorIds: [1, 2] },
    ], 30);
    expect(four).toMatchObject({ ok: true, qtys: [7, 6, 10, 7] });

    for (const total of [11, 12, 29, 30, 31, 32, 100, 200]) {
      for (const m1 of [1, 2]) {
        for (const m2 of [1, 3]) {
          const u = allocateFormationBatchBaseline([{ unitId: 1, minQty: m1 }, { unitId: 2, minQty: m2 }, { unitId: 3, minQty: 1, lockedQty: 6 }], total);
          const f = allocateFormationBatchBaseline([{ unitId: 1, minQty: m1 }, { unitId: 2, minQty: m2 }, { unitId: 3, minQty: 1, lockedQty: 6, allowedDonorIds: [1, 2] }], total);
          expect(f.ok).toBe(u.ok);
          if (f.ok && u.ok) expect(f.qtys).toEqual(u.qtys);
        }
      }
    }

    let checked = 0;
    for (const total of [20, 30, 45]) {
      for (const mA of [1, 2]) {
        for (const mB of [1, 2]) {
          for (const lock1 of [1, 4, 8]) {
            for (const lock2 of [1, 3, 6]) {
              const before = allocateFormationBatchBaseline([{ unitId: 1, minQty: mA }, { unitId: 2, minQty: mB }, { unitId: 3, minQty: 1 }], total);
              const res = allocateFormationBatchBaseline([
                { unitId: 1, minQty: mA }, { unitId: 2, minQty: mB }, { unitId: 3, minQty: 1 },
                { unitId: 4, minQty: 1, lockedQty: lock1, allowedDonorIds: [1] },
                { unitId: 5, minQty: 1, lockedQty: lock2, allowedDonorIds: [1, 2] },
              ], total);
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

  it('BigInt 分段水漫 oracle 与拒绝重复/全锁/超上限边界', () => {
    expect(hamiltonBoundedExact(10, [1, 1, 1], [5, 2, 2], [10, 10, 10])).toEqual([5, 3, 2]);
    expect(hamiltonBoundedExact(10, [1, 1, 1], [5, 2, 1], [10, 10, 10])).toEqual([5, 3, 2]);
    expect(hamiltonBoundedExact(36, [4, 20, 240, 1], [1, 1, 1, 1], [21, 8, 9, 25])).toEqual([15, 8, 9, 4]);

    const continuousWater = (budget: number, weights: readonly number[], mins: readonly number[], maxs: readonly number[]) => {
      const sumAt = (lambda: number) => weights.reduce((s, w, i) => s + Math.max(mins[i]!, Math.min(maxs[i]!, lambda * w)), 0);
      let lo = 0;
      let hi = Math.max(...weights.map((w, i) => maxs[i]! / w));
      for (let step = 0; step < 100; step += 1) {
        const mid = (lo + hi) / 2;
        if (sumAt(mid) <= budget) lo = mid;
        else hi = mid;
      }
      return weights.map((w, i) => Math.max(mins[i]!, Math.min(maxs[i]!, lo * w)));
    };
    let seed = 2340;
    const rand = (bound: number) => ((seed = (seed * 48271) % 2147483647), seed % bound);
    for (let t = 0; t < 500; t += 1) {
      const m = 1 + rand(8);
      const weights = Array.from({ length: m }, () => 1 + rand(500));
      const mins = Array.from({ length: m }, () => 1 + rand(5));
      const maxs = mins.map((min) => min + rand(31));
      const minSum = mins.reduce((a, b) => a + b, 0);
      const maxSum = maxs.reduce((a, b) => a + b, 0);
      if (maxSum <= minSum) continue;
      const budget = minSum + rand(maxSum - minSum + 1);
      const out = hamiltonBoundedExact(budget, weights, mins, maxs);
      const cont = continuousWater(budget, weights, mins, maxs);
      expect(out.reduce((a, b) => a + b, 0)).toBe(budget);
      out.forEach((q, i) => {
        expect(q).toBeGreaterThanOrEqual(mins[i]!);
        expect(q).toBeLessThanOrEqual(maxs[i]!);
        expect(Math.abs(q - cont[i]!)).toBeLessThan(1 + 1e-8);
      });
    }

    const dup = allocateFormationBatchBaseline([{ unitId: 531, minQty: 1 }, { unitId: 531, minQty: 1 }], 30);
    expect(dup.ok === false && dup.message.includes('重复')).toBe(true);
    expect(allocateFormationBatchBaseline([{ unitId: 531, minQty: 1, lockedQty: 10 }], 30)).toMatchObject({ ok: false, code: 'all-locked-with-remainder' });
    const overCap = allocateFormationBatchBaseline([{ unitId: 531, minQty: 1, lockedQty: 200 }, { unitId: 546, minQty: 1 }], 200);
    expect(overCap).toMatchObject({ ok: false, code: 'locked-exceeds-cap' });
    if (!overCap.ok) expect(overCap.suggestedTotal).toBeUndefined();
  });
});

describe('职责固定配比标杆、核费边界与全库 403 组不变量', () => {
  it('职责标杆配比与法兰克/图皮/土耳其/零金/解锁/估算/巨投/121名回落精确一致', async () => {
    for (const [ids, total, expected] of [
      [[359, 588], 30, [24, 6]], [[41, 588, 6], 30, [12, 6, 12]], [[1134, 542], 30, [15, 15]],
      [[1706, 5, 1709], 30, [14, 14, 2]], [[330, 588, 6], 30, [12, 6, 12]], [[559, 546, 331], 30, [14, 14, 2]],
      [[441, 5, 36], 30, [14, 14, 2]], [[2706, 331], 30, [28, 2]], [[1923, 1754], 30, [3, 27]],
      [[548, 359], 30, [3, 27]], [[1132, 359], 30, [10, 20]], [[1134, 1131], 30, [10, 20]],
      [[567, 588, 542], 30, [16, 6, 8]], [[567, 548, 588], 30, [22, 3, 5]], [[1132, 875], 30, [15, 15]],
      [[1134, 875, 492], 30, [6, 12, 12]], [[359, 588, 875], 30, [12, 6, 12]], [[359, 588, 1907], 30, [18, 6, 6]],
      [[359, 542, 588], 30, [16, 8, 6]], [[331, 548], 10, [5, 5]], [[559, 331, 548], 30, [25, 2, 3]],
    ] as const) {
      const res = allocateFormationBatchBaseline(ids.map((unitId) => ({ unitId, minQty: 1 })), total);
      expect(res.ok ? res.qtys : [], ids.join('+')).toEqual([...expected]);
    }

    const fr = evaluateFormationBatch({ civ: 'Franks', age: 4, effectiveOurUnits: [531, 546], catalog: FORMATION_CATALOG });
    expect([fr.pricingStatus, fr.rows?.map((r) => r.qty), fr.totals, fr.goldSharePct]).toEqual(['exact', [15, 15], { Food: 2025, Wood: 0, Gold: 375, Stone: 0 }, 15.625]);
    const frAt = (total: number) => evaluateFormationBatch({ civ: 'Franks', age: 4, effectiveOurUnits: [531, 546], catalog: FORMATION_CATALOG, batchQuery: makeBatchQuery({ total, hasExplicitTotal: total !== 30 }) });
    expect([frAt(31).rows?.map((r) => r.qty), frAt(3).rows?.map((r) => r.qty), frAt(2).rows?.map((r) => r.qty)]).toEqual([[16, 15], [2, 1], [1, 1]]);
    expect(frAt(1).inPlaceError).toMatchObject({ kind: 'total-out-of-range', minTotal: 2, suggestedTotal: 2 });

    const tupiEval = evaluateFormationBatch({ civ: 'Tupi', age: 4, effectiveOurUnits: [2581, 359], catalog: FORMATION_CATALOG });
    expect([tupiEval.totals, tupiEval.totalDeliveredQty, tupiEval.totalSurplusQty]).toEqual([{ Food: 525, Wood: 695, Gold: 360, Stone: 0 }, 31, 1]);
    expect(tupiEval.rows?.[0]).toMatchObject({ billedBatches: 8, deliveredQty: 16, surplusQty: 1 });
    const tupiBundle = await projectBundle('Tupi', 'tupi-blackwood-halberdier');
    expect(tupiBundle.batch.duel.aFieldTotal).toBe(30);
    expect(decodeMixedDuel(new URLSearchParams(tupiBundle.batch.duel.href!.split('?')[1]!))).toMatchObject({ errors: [], bPending: true });

    const turks = await projectBundle('Turks', 'turks-hussar-handcannon');
    expect([turks.batch.evaluation.freeUnlocks.map((u) => u.techId), turks.batch.trainTotal.techIds]).toEqual([[47], []]);
    const turksLow = await projectBundle('Turks', 'turks-hussar-handcannon', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    expect(turksLow.batch.evaluation.inPlaceError).toMatchObject({ kind: 'total-out-of-range', suggestedTotal: 3 });

    expect(evaluateFormationBatch({ civ: 'Incas', age: 4, effectiveOurUnits: [359, 185], catalog: FORMATION_CATALOG }).totals).toEqual({ Food: 892.5, Wood: 750, Gold: 0, Stone: 0 });
    expect(evaluateFormationBatch({ civ: 'Muisca', age: 4, effectiveOurUnits: [492, 2587], catalog: FORMATION_CATALOG }).totals?.Gold).toBe(1350);
    expect(evaluateFormationBatch({ civ: 'Byzantines', age: 4, effectiveOurUnits: [553, 359, 6], catalog: FORMATION_CATALOG, batchQuery: makeBatchQuery({ total: 31, hasExplicitTotal: true }) }).rows?.map((r) => [r.unitId, r.qty])).toEqual([[553, 11], [359, 10], [6, 10]]);

    const spLocked = await projectBundle('Spanish', 'handcannon-halberdier');
    expect([spLocked.batch.evaluation.pricingStatus, spLocked.batch.trainTotal.href, spLocked.batch.duel.href, spLocked.batch.production.canOpenModal]).toEqual(['unlock-required', undefined, undefined, false]);
    const spUnlocked = await projectBundle('Spanish', 'handcannon-halberdier', { batchQuery: makeBatchQuery({ unlockTechIds: [47] }) });
    expect([spUnlocked.batch.evaluation.pricingStatus, spUnlocked.batch.trainTotal.techIds.includes(47), spUnlocked.batch.duel.aTechIds.includes(47)]).toEqual(['exact', true, false]);

    const mapEst = await projectBundle('Mapuche', 'mapuche-imperial-bolas-hold', { batchQuery: makeBatchQuery({ costTechIds: [1380] }) });
    expect([mapEst.batch.evaluation.pricingStatus, mapEst.batch.trainTotal.href, mapEst.batch.production.canOpenModal]).toEqual(['estimate', undefined, true]);

    const saxon = await projectBundle('Saxons', 'saxons-retainer-tower');
    expect([saxon.batch.duel.trebuchetExcluded, saxon.batch.duel.aFieldTotal, saxon.batch.duel.label]).toEqual([true, 28, '仅测野战单位']);

    const big121 = await projectBundle('Franks', 'franks-throwing-axeman-light-cav', { batchQuery: makeBatchQuery({ total: 121, hasExplicitTotal: true }) });
    expect(big121.batch.duel.fastFallbackNotice).toBe('野战单位超过 120 名，单位 PK 将使用快速解析。');

    expect(
      billRosterFromQuotedLines(
        [{ unitId: 1, unitZh: '零费兵', trainCount: 1, cost: { Food: 0, Wood: 0, Gold: 0, Stone: 0 }, notes: [], pricingProblems: [], status: 'ok', reason: '', needUnlockId: null, unlockName: '', unlockSelectable: false }],
        [30],
        [{ unitId: 1, minQty: 1 }],
        30,
      ).goldSharePct,
    ).toBeNull();
  });

  it('全库 56 文明 403 组 × 4 场景：快算与 evaluateTrainTotal 零偏差、三工具编解码零失败', async () => {
    let groups = 0;
    let cases = 0;
    for (const civEntry of civFormationContent) {
      for (const route of civEntry.routes) {
        for (const group of route.units.choices?.length ? route.units.choices : [[]]) {
          groups += 1;
          const unitIds = [...new Set([...route.units.core, ...group])];
          const probe = evaluateFormationBatch({ civ: civEntry.civ, age: route.age, effectiveOurUnits: unitIds, catalog: FORMATION_CATALOG });
          const unlockTechIds = probe.requiredUnlocks.filter((u) => u.selectable).map((u) => u.techId);
          const totals = [...new Set([probe.minTotal, 30, 31, 200])];
          while (totals.length < 4) totals.push(totals.at(-1)!);
          for (const total of totals) {
            cases += 1;
            const res = evaluateFormationBatch({
              civ: civEntry.civ,
              age: route.age,
              effectiveOurUnits: unitIds,
              catalog: FORMATION_CATALOG,
              batchQuery: makeBatchQuery({ total, hasExplicitTotal: total !== 30, ...(unlockTechIds.length ? { unlockTechIds } : {}) }),
            });
            expect([res.pricingStatus, res.linkError, res.allocation.ok], `${civEntry.civ}|${route.id}|${total}`).toEqual(['exact', null, true]);
            expect(res.rows!.map((r) => r.unitId)).toEqual(unitIds);
            expect([res.rows!.reduce((s, r) => s + r.qty, 0), res.rows!.reduce((s, r) => s + r.shareTenths, 0)]).toEqual([total, 1000]);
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
          const dp = new URLSearchParams(proj.batch.duel.href!.split('?')[1]!);
          expect(dp.has('mb')).toBe(false);
          expect(decodeMixedDuel(dp)).toMatchObject({ errors: [], bPending: true });
        }
      }
    }
    expect([civs.length, groups, cases]).toEqual([56, 403, 1612]);
  }, 90000);
});

describe('批次与队列 URL 编解码、退役键剥离与错误分流', () => {
  it('默认洁净省略、完整分享链、缺 civ 分流与 17 退役键静默剥离', () => {
    expect([batchToSearchParams({ total: 30 }), batchToSearchParams({ total: 30 }, { fullShare: true })]).toEqual([{}, { n: 30 }]);
    expect(batchToSearchParams({ total: 32, unlockTechIds: [47], costTechIds: [488] }, { fullShare: true })).toEqual({ n: 32, unlock: '47', ctech: '488' });
    const search = buildFormationsSearch({ civ: 'Franks', age: 4, route: 'franks-throwing-axeman-light-cav', n: 30, unlock: '47', ctech: '488', queue: '531:82:1,546:101:2' });
    expect(search).not.toMatch(/[?&](?:k|tier|roster|lock|kind|ec|enemy|act)=/);
    const parsed = parseFormationsQuery(search, civs);
    expect(parsed).toMatchObject({
      kind: 'civ',
      batch: { kind: 'valid', values: { total: 30, unlockTechIds: [47], costTechIds: [488] } },
      queue: { kind: 'explicit', rows: [{ unit: 531, building: 82, count: 1 }, { unit: 546, building: 101, count: 2 }] },
    });
    if (parsed.kind === 'civ') expect(serializeBatchKey(parsed.batch)).toBe('v:30|47|488');

    expect(parseFormationsQuery('?n=30', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-batch' });
    expect(parseFormationsQuery('?queue=531:82:1', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-batch' });
    expect(parseFormationsQuery('?k=2&tier=high', civs)).toEqual({ kind: 'empty', age: { kind: 'default' }, needsCanonicalize: true, canonicalSearch: '' });
    expect(parseFormationsQuery('?age=4&roster=bad', civs)).toEqual({ kind: 'empty', age: { kind: 'explicit', age: 4 }, needsCanonicalize: true, canonicalSearch: '?age=4' });
    expect(parseFormationsQuery('?kind=rush&ec=Franks&lock=36:0&act=tight', civs)).toEqual({ kind: 'empty', age: { kind: 'default' }, needsCanonicalize: true, canonicalSearch: '' });

    for (const bad of ['?civ=Franks&n=0', '?civ=Franks&n=201', '?civ=Franks&n=10&n=20', '?civ=Franks&unlock=47.47', '?civ=Franks&ctech=abc']) {
      const r = parseFormationsQuery(bad, civs);
      expect(r.kind === 'civ' && r.batch.kind === 'invalid', bad).toBe(true);
    }
    for (const badQ of ['?civ=Franks&queue=', '?civ=Franks&queue=531:82:101', '?civ=Franks&queue=531:82:0,546:101:0', '?civ=Franks&queue=531:82:1,531:82:1', '?civ=Franks&queue=531:82:1&queue=546:101:1']) {
      const r = parseFormationsQuery(badQ, civs);
      expect(r.kind === 'civ' && r.batch.kind === 'valid' && r.queue.kind === 'invalid', badQ).toBe(true);
    }

    expect(parseFormationsQuery('?civ=Chinese&age=4&k=2&tier=high&roster=559:10,546:8,331:12', civs)).toMatchObject({ kind: 'civ', canonicalSearch: '?civ=Chinese&age=4', batch: { kind: 'valid', values: { total: 30 } } });
    expect(parseFormationsQuery('?civ=Franks&n=10&n=20&kind=rush&lock=1:2', civs)).toMatchObject({ kind: 'civ', needsCanonicalize: true, canonicalSearch: '?civ=Franks&n=10&n=20', batch: { kind: 'invalid' } });
    expect(parseFormationsQuery('?civ=Wei&age=4&kind=rush&eg=1&ec=Franks&ea=4&enemy=569&partner=none&act=tight&lock=2567:20&n=40', civs)).toMatchObject({ kind: 'civ', canonicalSearch: '?civ=Wei&age=4&n=40', batch: { kind: 'valid', values: { total: 40 } } });
  });

  it('损坏 queue 隔离持续生产与草稿实时校验对齐 encodeProduction', async () => {
    const res = await projectBundle('Franks', 'franks-throwing-axeman-light-cav', { queueQuery: { kind: 'invalid', reason: '生产建筑队列参数格式无效。' } });
    expect([res.batch.production.queueError, res.batch.production.href, res.batch.production.canOpenModal]).toEqual(['生产建筑队列参数格式无效。', undefined, true]);
    expect(res.batch.trainTotal.href && res.batch.duel.href && !res.batch.duel.href.includes('mb=')).toBe(true);

    const sites = { 2706: [82], 331: [82], 2587: [12, 104] };
    const names = { 82: '城堡', 12: '兵营', 104: '修道院' };
    expect(validateProductionQueueDraft([{ unit: 2706, building: 82, count: '1' }, { unit: 331, building: 82, count: '1' }], sites, names).repeatedBuildings).toHaveLength(1);
    expect(validateProductionQueueDraft([{ unit: 2706, building: 82, count: '1' }, { unit: 331, building: 82, count: '0' }], sites, names).repeatedBuildings).toEqual([]);
    expect(validateProductionQueueDraft([{ unit: 2706, building: 82, count: '0' }, { unit: 331, building: 82, count: '0' }], sites, names)).toMatchObject({ ok: false, allPaused: true });
    expect(validateProductionQueueDraft([{ unit: 2587, building: 104, count: '101' }], sites, names).rowErrors[0]).toContain('0–100');

    const href = buildProductionTargetHref('Saxons', 4, [], [{ unit: 2706, building: 82, count: 1 }, { unit: 331, building: 82, count: 0 }]);
    expect(href).toBe(`/production?${encodeProduction({ civ: 'Saxons', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 2706, building: 82, count: '1' }, { unit: 331, building: 82, count: '0' }] })}`);
  });

  it('低兵量无行显隐、核费原因优先级（含缺价/不可训练夹具）、估算批产保留与自定义队列校验', async () => {
    const noop = () => {};
    const renderCost = (evaluation: FormationBatchEvaluation, actions: ReturnType<typeof describeBatchFormationActions>) =>
      renderToStaticMarkup(createElement(FormationCostPanel, {
        evaluation, actions, totalDraft: String(evaluation.total), totalDraftError: null, minTotalLiftNotice: null, disabled: false,
        onTotalInputChange: noop, onStepTotal: noop, onRestoreValidTotal: noop, onResetTotalTo: noop, onToggleUnlockTech: noop, onToggleCostTech: noop,
      }));
    const renderDrawer = (civ: string, bundle: Awaited<ReturnType<typeof projectBundle>>, evalOverride?: Partial<FormationBatchEvaluation>) => {
      const batch = evalOverride ? { ...bundle.batch, evaluation: { ...bundle.batch.evaluation, ...evalOverride } } : bundle.batch;
      return renderToStaticMarkup(createElement(StaticRouter, { location: '/formations' }, createElement(FormationDetailsDrawer, {
        civ, view: bundle.view, batch, actions: describeBatchFormationActions(batch), detailsOpen: true, toolsDisabled: false,
        onDetailsOpenChange: noop, onOpenProductionModal: noop, onNavigateTool: noop, onEntityClick: noop,
      })));
    };

    const frLow = await projectBundle('Franks', 'franks-paladin-skirmisher', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }) });
    expect([frLow.batch.evaluation.pricingStatus, frLow.batch.evaluation.rows, frLow.batch.evaluation.totals, frLow.batch.evaluation.inPlaceError?.suggestedTotal]).toEqual(['exact', null, null, 2]);
    const frLowCost = renderCost(frLow.batch.evaluation, describeBatchFormationActions(frLow.batch));
    expect(frLowCost).toContain('data-testid="fm-low-count-price-note">总兵量不足，请在上方调整或恢复总兵量后再核对。</p>');
    expect(frLowCost).not.toContain('fm-total-prices');
    const frLowDrawer = renderDrawer('Franks', frLow);
    expect(frLowDrawer).not.toContain('fm-unit-price-breakdown');
    expect(frLowDrawer).not.toContain('单价与配比');
    expect(frLowDrawer).toContain('fm-gold-delta-list');
    expect(renderDrawer('Franks', frLow, { rows: [] })).not.toContain('fm-unit-price-breakdown');

    const spBoth = await projectBundle('Spanish', 'handcannon-halberdier', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }) });
    expect(renderCost(spBoth.batch.evaluation, describeBatchFormationActions(spBoth.batch))).toContain('需先确认化学，才能核费并带入其他工具。');
    expect(renderDrawer('Spanish', spBoth)).not.toContain('fm-unit-price-breakdown');
    const spUnlockedLow = await projectBundle('Spanish', 'handcannon-halberdier', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true, unlockTechIds: [47] }) });
    expect(renderCost(spUnlockedLow.batch.evaluation, describeBatchFormationActions(spUnlockedLow.batch))).toContain('总兵量不足，请在上方调整或恢复总兵量后再核对。');
    const spLockedTwo = await projectBundle('Spanish', 'handcannon-halberdier', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    expect(renderCost(spLockedTwo.batch.evaluation, describeBatchFormationActions(spLockedTwo.batch))).toContain('需先确认化学，才能核费并带入其他工具。');
    const spLockedTwoDrawer = renderDrawer('Spanish', spLockedTwo);
    expect(spLockedTwoDrawer).toContain('fm-unit-price-breakdown');
    expect(spLockedTwoDrawer).toContain('待确认解锁');

    const frTwo = await projectBundle('Franks', 'franks-paladin-skirmisher', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    const actionsTwo = describeBatchFormationActions(frTwo.batch);
    const missingFixture = renderCost({ ...frTwo.batch.evaluation, totals: null, inPlaceError: null, unavailableReason: null }, actionsTwo);
    expect(missingFixture).toContain('data-testid="fm-unavailable-price-note">当前搭配暂时无法核费。</p>');
    expect(missingFixture).not.toContain('总兵量不足');
    expect(missingFixture).not.toContain('fm-total-prices');
    const unavailFixture = renderCost({ ...frLow.batch.evaluation, pricingStatus: 'unavailable', unavailableReason: '当前时代不可训练示例兵种。' }, actionsTwo);
    expect(unavailFixture).toContain('data-testid="fm-unavailable-price-note">当前时代不可训练示例兵种。</p>');
    expect(unavailFixture).not.toContain('总兵量不足');
    expect(unavailFixture).not.toContain('fm-total-prices');

    const mapEst = await projectBundle('Mapuche', 'mapuche-imperial-bolas-hold', { batchQuery: makeBatchQuery({ costTechIds: [1380] }) });
    expect(renderCost(mapEst.batch.evaluation, describeBatchFormationActions(mapEst.batch))).toContain('data-testid="fm-estimate-note"');
    expect(renderDrawer('Mapuche', mapEst)).toContain('fm-unit-price-breakdown');
    const tupi = await projectBundle('Tupi', 'tupi-blackwood-halberdier');
    const tupiDrawer = renderDrawer('Tupi', tupi);
    expect(tupiDrawer).toContain('fm-unit-price-breakdown');
    expect(tupiDrawer).toContain('fm-batch-subbox-2581');
    expect(tupiDrawer).toContain('8 批');
    expect(tupiDrawer).toContain('1 名');

    const saxonValidQ = await projectBundle('Saxons', 'saxons-retainer-tower', {
      batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }),
      queueQuery: { kind: 'explicit', rows: [{ unit: 2706, building: 82, count: 1 }, { unit: 331, building: 82, count: 0 }] },
    });
    expect([saxonValidQ.batch.production.canOpenModal, saxonValidQ.batch.production.queueError, saxonValidQ.batch.production.isCustomQueue]).toEqual([false, null, true]);
    expect(saxonValidQ.batch.production.activeQueue).toEqual([{ unit: 2706, building: 82, count: 1 }, { unit: 331, building: 82, count: 0 }]);

    const frValidQ = await projectBundle('Franks', 'franks-paladin-skirmisher', {
      batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }),
      queueQuery: { kind: 'explicit', rows: [{ unit: 569, building: 101, count: 2 }, { unit: 6, building: 87, count: 1 }] },
    });
    expect([frValidQ.batch.production.canOpenModal, frValidQ.batch.production.queueError, frValidQ.batch.production.isCustomQueue]).toEqual([false, null, true]);
    expect(frValidQ.batch.production.activeQueue).toEqual([{ unit: 569, building: 101, count: 2 }, { unit: 6, building: 87, count: 1 }]);

    const wrongOrderQ = await projectBundle('Saxons', 'saxons-retainer-tower', {
      batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }),
      queueQuery: { kind: 'explicit', rows: [{ unit: 331, building: 82, count: 0 }, { unit: 2706, building: 82, count: 1 }] },
    });
    expect([wrongOrderQ.batch.production.canOpenModal, wrongOrderQ.batch.production.isCustomQueue, Boolean(wrongOrderQ.batch.production.queueError)]).toEqual([false, false, true]);
    expect(wrongOrderQ.batch.production.activeQueue).toEqual(wrongOrderQ.batch.production.defaultQueue);

    const parsedPaused = parseFormationsQuery('?civ=Saxons&age=4&route=saxons-retainer-tower&n=1&queue=2706:82:0,331:82:0', civs);
    expect(parsedPaused.kind === 'civ' && parsedPaused.queue.kind === 'invalid').toBe(true);
    if (parsedPaused.kind === 'civ') {
      const pausedQ = await projectBundle('Saxons', 'saxons-retainer-tower', { batchQuery: parsedPaused.batch, queueQuery: parsedPaused.queue });
      expect([pausedQ.batch.production.canOpenModal, pausedQ.batch.production.isCustomQueue, Boolean(pausedQ.batch.production.queueError)]).toEqual([false, false, true]);
    }
  });
});
