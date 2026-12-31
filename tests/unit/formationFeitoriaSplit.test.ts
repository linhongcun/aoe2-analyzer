import { describe, expect, it } from 'vitest';
import { civFormationContent } from '../../src/data/civFormations';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import { solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import {
  buildApplyBackfillHref,
  evaluateProductionBackfill,
  verifyFormationProductionOrigin,
} from '../../src/domain/formationProductionBackfill';
import {
  buildFormationProductionReturnOriginalHref,
  decodeFormationProductionOrigin,
  encodeFormationProductionOrigin,
  type FormationProductionOriginV1,
} from '../../src/domain/formationProductionOrigin';
import { calculateProduction } from '../../src/domain/production';
import { feitoriaRatesPerMin } from '../../src/domain/productionCivSupply';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import {
  computeAutoClampedSplitOnFeitoriaIncrease,
  computeSplitTargetBounds,
  shouldEmitExplicitZeroFeitoria,
  validateSplitTarget,
} from '../../src/domain/formationSplitBounds';
import { defaultFormationSteadyValues, parseFormationSteadyParams } from '../../src/domain/formationSteadyRoute';
import {
  sanitizeSteadyValuesForLineupSwitch,
  steadyToSearchParams,
} from '../../src/features/formations/logic/formationQueryParams';
import { findFormationRoute, resolveFormationPick } from '../../src/domain/civFormations';
import { FORMATION_CATALOG } from './helpers/formations';

const ptEntry = civFormationContent.find((e) => e.civ === 'Portuguese')!;
const ptRoutes = ptEntry.routes.filter((r) => r.age === 4 && r.style !== 'fun');

describe('葡萄牙大商站 split 边界、零村民自给、显式 feit=0 与出站门控', () => {
  it('葡萄牙全部 3 条正式帝王路线 × feit=0..10 × sv=0..180（开闭环）严格守恒与 fail-closed', () => {
    expect(ptRoutes.length).toBe(3);
    expect(feitoriaRatesPerMin()?.population).toBe(20);
    for (const route of ptRoutes) {
      const units = route.units.core;
      const unlockIds = evaluateFormationBatch({ civ: 'Portuguese', age: 4, effectiveOurUnits: units, catalog: FORMATION_CATALOG, batchRoleOverrides: route.batchRoleOverrides }).requiredUnlocks.map((u) => u.techId);
      for (let feit = 0; feit <= 10; feit += 1) {
        const pool = 200 - feit * 20;
        const minExact = units.length;
        const maxValid = feit > 0 ? pool - minExact : 180;
        for (const closeFarmReseed of [false, true]) {
          // 采样关键全段 + 全边界，并覆盖 sv=0..25 与 pool-3..pool+3 与 100..180
          const svList = new Set<number>([0, 1, 10, 17, 18, 19, 20, 76, 77, 78, 79, 80, 97, 98, 99, 100, 117, 118, 179, 180]);
          if (pool >= 0) {
            for (let d = -3; d <= 3; d += 1) {
              if (pool + d >= 0 && pool + d <= 180) svList.add(pool + d);
              if (maxValid + d >= 0 && maxValid + d <= 180) svList.add(maxValid + d);
            }
          }
          for (const sv of svList) {
            const res = solveFormationImperialSteady({
              ctx: FORMATION_CATALOG,
              civ: 'Portuguese',
              refillUnitIds: units,
              activePaidUnlockIds: unlockIds,
              closeFarmReseed,
              supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { feitoria: String(feit) } },
              steady: { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: sv, feitoria: feit },
            });
            expect(res.ok, `${route.id} f=${feit} sv=${sv}`).toBe(true);
            if (!res.ok) continue;
            expect(res.feitoriaUnitPopMilli).toBe(20_000);
            if (feit === 10) {
              expect(res.status).toBe('unreachable');
              expect(res.blockReason).toBe('facility-full');
              expect(res.queueRows).toEqual([]);
            } else if (feit === 0 && sv < 20) {
              expect(res.status).toBe('insufficient-army');
              expect(res.blockReason).toBe('split-below-min');
              expect(res.queueRows).toEqual([]);
            } else if (sv > maxValid) {
              expect(res.status, `${route.id} f=${feit} sv=${sv}`).toBe('insufficient-army');
              expect(res.blockReason).toBe('split-exceeds-pool');
              expect(res.queueRows).toEqual([]);
            } else if (res.status === 'ok') {
              expect(res.villagerPopMilli + res.remainingPopMilli + res.facilityPopMilli + res.fishingShipPopMilli + res.heroPopMilli).toBe(res.popCapMilli);
            } else if (sv === 0 && feit > 0) {
              expect(res.status).toBe('unreachable');
              expect(res.blockReason).toBe('split-zero-vil-short');
              expect(res.queueRows).toEqual([]);
            } else {
              throw new Error(`Unexpected blocked state: ${route.id} f=${feit} sv=${sv} -> ${res.status}/${res.blockReason}`);
            }
          }
        }
      }
    }
  });

  it('零村民纯大商站自给边界：R1 全不足、R2 8..9 为 [1,1,1]、R3 6..7 为 [1,1] 且 8..9 为 [2,1]', () => {
    const solveZero = (routeIdx: number, feit: number) => {
      const route = ptRoutes[routeIdx]!;
      const unlockIds = evaluateFormationBatch({ civ: 'Portuguese', age: 4, effectiveOurUnits: route.units.core, catalog: FORMATION_CATALOG, batchRoleOverrides: route.batchRoleOverrides }).requiredUnlocks.map((u) => u.techId);
      return solveFormationImperialSteady({
        ctx: FORMATION_CATALOG,
        civ: 'Portuguese',
        refillUnitIds: route.units.core,
        activePaidUnlockIds: unlockIds,
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { feitoria: String(feit) } },
        steady: { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: 0, feitoria: feit },
      });
    };
    for (let f = 1; f <= 9; f += 1) {
      const r1 = solveZero(0, f);
      expect(r1.ok && r1.status === 'unreachable' && r1.blockReason === 'split-zero-vil-short' && r1.queueRows.length === 0, `R1 f=${f}`).toBe(true);
    }
    for (let f = 1; f <= 7; f += 1) {
      const r2 = solveZero(1, f);
      expect(r2.ok && r2.status === 'unreachable' && r2.blockReason === 'split-zero-vil-short', `R2 f=${f}`).toBe(true);
    }
    for (const f of [8, 9]) {
      const r2 = solveZero(1, f);
      expect(r2.ok && r2.status === 'ok' && r2.villagers === 0 && r2.reseedVillagersApplied === 0, `R2 f=${f}`).toBe(true);
      if (r2.ok) expect(r2.queueRows.map((q) => q.count)).toEqual([1, 1, 1]);
    }
    for (let f = 1; f <= 5; f += 1) {
      const r3 = solveZero(2, f);
      expect(r3.ok && r3.status === 'unreachable' && r3.blockReason === 'split-zero-vil-short', `R3 f=${f}`).toBe(true);
    }
    for (const f of [6, 7]) {
      const r3 = solveZero(2, f);
      expect(r3.ok && r3.status === 'ok' && r3.villagers === 0, `R3 f=${f}`).toBe(true);
      if (r3.ok) expect(r3.queueRows.map((q) => q.count)).toEqual([1, 1]);
    }
    for (const f of [8, 9]) {
      const r3 = solveZero(2, f);
      expect(r3.ok && r3.status === 'ok' && r3.villagers === 0 && r3.reseedVillagersApplied === 0, `R3 f=${f}`).toBe(true);
      if (r3.ok) expect(r3.queueRows.map((q) => q.count)).toEqual([2, 1]);
    }
  });

  it('小数池统一边界、缺失人口数据安全降级与 B22 / bldg 满池行为', () => {
    const dec = computeSplitTargetBounds({ popCapMilli: 3900, facilityPopMilli: 1000, minExactMilli: 2100 });
    expect(dec.popPoolMilli).toBe(2900);
    expect(dec.canFieldArmy).toBe(true);
    expect(dec.minSplit).toBe(0);
    expect(dec.maxSplit).toBe(0);
    expect(validateSplitTarget(0, dec)).toEqual({ ok: true });
    expect(validateSplitTarget(1, dec)).toEqual({ ok: false, reason: 'split-exceeds-pool' });
    expect(validateSplitTarget(1.5, dec)).toEqual({ ok: false, reason: 'invalid-integer' });

    // 缺失 feitoriaUnitPopMilli 时不钳回、不当 0 人口
    expect(
      computeAutoClampedSplitOnFeitoriaIncrease({
        mode: 'split',
        prevFeitoria: 4,
        nextFeitoria: 5,
        currentSplit: 100,
        hasBadDraft: false,
        feitoriaUnitPopMilli: null,
        popCapMilli: 200_000,
        minExactMilli: 3_000,
      }),
    ).toEqual({ shouldClamp: false });

    // 正常页内 4->5 自动钳回 100->97；无效深链 / 坏草稿 / 降座 / 满池不钳回
    expect(
      computeAutoClampedSplitOnFeitoriaIncrease({
        mode: 'split',
        prevFeitoria: 4,
        nextFeitoria: 5,
        currentSplit: 100,
        hasBadDraft: false,
        feitoriaUnitPopMilli: 20_000,
        popCapMilli: 200_000,
        minExactMilli: 3_000,
      }),
    ).toEqual({ shouldClamp: true, fromSplit: 100, toSplit: 97, nextFeitoria: 5 });
    expect(
      computeAutoClampedSplitOnFeitoriaIncrease({
        mode: 'split',
        prevFeitoria: 6,
        nextFeitoria: 7,
        currentSplit: 100,
        hasBadDraft: false,
        feitoriaUnitPopMilli: 20_000,
        popCapMilli: 200_000,
        minExactMilli: 3_000,
      }),
    ).toEqual({ shouldClamp: false });
    expect(
      computeAutoClampedSplitOnFeitoriaIncrease({
        mode: 'split',
        prevFeitoria: 4,
        nextFeitoria: 5,
        currentSplit: 100,
        hasBadDraft: true,
        feitoriaUnitPopMilli: 20_000,
        popCapMilli: 200_000,
        minExactMilli: 3_000,
      }),
    ).toEqual({ shouldClamp: false });
    expect(
      computeAutoClampedSplitOnFeitoriaIncrease({
        mode: 'split',
        prevFeitoria: 9,
        nextFeitoria: 10,
        currentSplit: 17,
        hasBadDraft: false,
        feitoriaUnitPopMilli: 20_000,
        popCapMilli: 200_000,
        minExactMilli: 3_000,
      }),
    ).toEqual({ shouldClamp: false });

    // B22 (1/9/3, feit=6) 保留手动队列并报 building-insufficient-army
    const b22 = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Portuguese',
      refillUnitIds: [492, 359, 36],
      activePaidUnlockIds: [47],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { feitoria: '6' } },
      steady: { ...defaultFormationSteadyValues(true), mode: 'bldg', feitoria: 6 },
      manualQueueRows: [{ unit: 492, building: 87, count: 1 }, { unit: 359, building: 12, count: 9 }, { unit: 36, building: 49, count: 3 }],
    });
    expect(b22.ok).toBe(true);
    if (b22.ok) {
      expect(b22.status).toBe('insufficient-army');
      expect(b22.blockReason).toBe('building-insufficient-army');
      expect(b22.villagers).toBe(79);
      expect(b22.queueRows.map((q) => q.count)).toEqual([1, 9, 3]);
    }

    // bldg + feit=10 保留手动队列并清空虚假产速
    const bldgFull = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Portuguese',
      refillUnitIds: [492, 359, 36],
      activePaidUnlockIds: [47],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { feitoria: '10' } },
      steady: { ...defaultFormationSteadyValues(true), mode: 'bldg', feitoria: 10 },
      manualQueueRows: [{ unit: 492, building: 87, count: 3 }, { unit: 359, building: 12, count: 2 }, { unit: 36, building: 49, count: 1 }],
    });
    expect(bldgFull.ok).toBe(true);
    if (bldgFull.ok) {
      expect(bldgFull.status).toBe('unreachable');
      expect(bldgFull.blockReason).toBe('facility-full');
      expect(bldgFull.queueRows.map((q) => q.count)).toEqual([3, 2, 1]);
      expect(bldgFull.productionConfig.rows).toEqual([]);
    }
  });

  it('显式 feit=0 谓词、URL 解析、回填撤站/原样返回与 projectFormationBatch 阻断 downstream href', () => {
    // 1. 谓词矩阵
    expect(shouldEmitExplicitZeroFeitoria({ civ: 'Portuguese', mode: 'split', splitVillagerPop: 0, feitoria: 0 })).toBe(true);
    expect(shouldEmitExplicitZeroFeitoria({ civ: 'Portuguese', mode: 'split', splitVillagerPop: 10, feitoria: 0 })).toBe(true);
    expect(shouldEmitExplicitZeroFeitoria({ civ: 'Portuguese', mode: 'split', splitVillagerPop: 19, feitoria: 0 })).toBe(true);
    expect(shouldEmitExplicitZeroFeitoria({ civ: 'Portuguese', mode: 'split', splitVillagerPop: 20, feitoria: 0 })).toBe(false);
    expect(shouldEmitExplicitZeroFeitoria({ civ: 'Portuguese', mode: 'split', splitVillagerPop: 10, feitoria: 1 })).toBe(false);
    expect(shouldEmitExplicitZeroFeitoria({ civ: 'Portuguese', mode: 'pace', splitVillagerPop: 10, feitoria: 0 })).toBe(false);
    expect(shouldEmitExplicitZeroFeitoria({ civ: 'Franks', mode: 'split', splitVillagerPop: 10, feitoria: 0 })).toBe(false);
    expect(shouldEmitExplicitZeroFeitoria({ civ: undefined, mode: 'split', splitVillagerPop: 10, feitoria: 0 })).toBe(false);

    // 2. URL 解析：无 civ / Franks / 无 feit 均拒收 sv < 20
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=10&feit=0')).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=10&feit=1')).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=10&feit=0'), { civ: 'Franks' }).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=19'), { civ: 'Portuguese' }).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=0&feit=9'), { civ: 'Portuguese' }).kind).toBe('valid');
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=10&feit=0'), { civ: 'Portuguese' }).kind).toBe('valid');

    // 3. steadyToSearchParams & sanitizeSteadyValuesForLineupSwitch
    const ptZero = steadyToSearchParams({ kind: 'valid', values: { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: 10, feitoria: 0 } }, 'Portuguese');
    expect(ptZero.feit).toBe(0);
    const frZero = steadyToSearchParams({ kind: 'valid', values: { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: 10, feitoria: 0 } }, 'Franks');
    expect(frZero.feit).toBeUndefined();
    const clampedOnSwitch = sanitizeSteadyValuesForLineupSwitch(
      { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: 10, feitoria: 6 },
      { civChanged: true, nextCiv: 'Franks', lineupChanged: true, nextMaxSplit: 180 },
    );
    expect(clampedOnSwitch.splitVillagerPop).toBe(20);
    expect(clampedOnSwitch.feitoria).toBe(0);

    // 4. 回填撤站与原样返回（绝不把 '0' 写入 fm 快照）
    const makeOrigin = (prevSplit: number, feit = '6'): FormationProductionOriginV1 => ({
      v: 1,
      civ: 'Portuguese',
      route: 'portuguese-arbalest-halberdier-bbc',
      age: 4,
      unitIds: [492, 359, 36],
      prevMode: 'split',
      prevSplit,
      prevSupply: { feit },
      sentSupply: { feit },
      unlockIds: [47],
      sentRows: [{ unit: 492, building: 87, count: 1 }, { unit: 359, building: 12, count: 1 }, { unit: 36, building: 49, count: 1 }],
      sentTechs: [47],
      sentWalk: 3,
      sentFarm: 1,
      sentMaha: false,
    });
    const catalogIndex: import('../../src/domain/formationProductionBackfill').FormationOriginCatalogIndex = {
      findFormationRoute,
      resolveFormationPick: (route, rawPick) => resolveFormationPick(route as Parameters<typeof resolveFormationPick>[0], rawPick),
    };
    // fm 拒绝 '0' 与非葡萄牙低 prevSplit
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(makeOrigin(10, '0'))}`).kind).toBe('invalid');
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({ ...makeOrigin(10, '6'), civ: 'Franks' })}`).kind).toBe('invalid');
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(makeOrigin(10, '6'))}`).kind).toBe('parsed');

    for (const sv of [0, 10, 19, 20]) {
      const origin = makeOrigin(sv, '6');
      const ver = verifyFormationProductionOrigin(FORMATION_CATALOG, origin, catalogIndex);
      expect(ver.ok, `verify sv=${sv}`).toBe(true);
      if (!ver.ok) continue;
      // 原样返回保留正座 6
      const retUrl = new URL(buildFormationProductionReturnOriginalHref(origin), 'https://example.com');
      expect(retUrl.searchParams.get('feit')).toBe('6');
      // 撤站回填（关供给）
      const offCfg = {
        civ: 'Portuguese',
        age: 4,
        walk: 3,
        farm: 1,
        techs: [47],
        rows: origin.sentRows.map((r) => ({ ...r, count: String(r.count) })),
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: false },
      };
      const offEv = evaluateProductionBackfill({
        ctx: FORMATION_CATALOG,
        originState: { kind: 'verified', rawFm: '', verified: ver.verified },
        currentConfig: offCfg,
        currentResult: calculateProduction(FORMATION_CATALOG, offCfg),
        linkErrors: [],
        hasInvalidDraft: false,
        carryExtendedSupply: true,
      });
      expect(offEv.canApply).toBe(true);
      if (offEv.canApply) {
        const href = new URL(buildApplyBackfillHref(FORMATION_CATALOG, ver.verified, offEv, { carryExtendedSupply: true }), 'https://example.com');
        expect(href.searchParams.get('feit')).toBe(sv < 20 ? '0' : null);
      }
      // 改队列转 bldg 不带 sv / feit=0
      const modCfg = { ...offCfg, rows: [{ unit: 492, building: 87, count: '2' }, ...offCfg.rows.slice(1)] };
      const modEv = evaluateProductionBackfill({
        ctx: FORMATION_CATALOG,
        originState: { kind: 'verified', rawFm: '', verified: ver.verified },
        currentConfig: modCfg,
        currentResult: calculateProduction(FORMATION_CATALOG, modCfg),
        linkErrors: [],
        hasInvalidDraft: false,
        carryExtendedSupply: true,
      });
      expect(modEv.canApply).toBe(true);
      if (modEv.canApply) {
        const href = new URL(buildApplyBackfillHref(FORMATION_CATALOG, ver.verified, modEv, { carryExtendedSupply: true }), 'https://example.com');
        expect(href.searchParams.get('sm')).toBe('bldg');
        expect(href.searchParams.get('sv')).toBeNull();
        expect(href.searchParams.get('feit')).toBeNull();
      }
    }

    // 5. projectFormationBatch 核实阻断态 href === undefined & mainResultUsable === false
    const route = ptRoutes[0]!;
    const batchQuery = { kind: 'valid' as const, values: { hasExplicitTotal: false, unlockTechIds: [47] } };
    const ev = evaluateFormationBatch({ civ: 'Portuguese', age: 4, effectiveOurUnits: route.units.core, catalog: FORMATION_CATALOG, batchQuery });
    const blockedProj = projectFormationBatch({
      civ: 'Portuguese',
      route,
      effectiveUnitIds: route.units.core,
      activePick: '',
      catalog: FORMATION_CATALOG,
      batchQuery,
      steadyQuery: { kind: 'valid', values: { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: 100, feitoria: 6 } },
    });
    expect(ev.linkError).toBeNull();
    expect(blockedProj.production.href).toBeUndefined();
    expect(blockedProj.mainResultUsable).toBe(false);
    expect(blockedProj.production.activeQueue).toEqual([]);
  });
});
