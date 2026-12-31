/**
 * 前线持续拍防御建筑四资源外算、撒克逊 Tech 1469/1465、模式草稿与 fm 往返综合单测（issue 2636）。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO as eco } from '../../src/data/eco';
import {
  calculateConstruction,
  constructionLink,
  constructionShapeUnlockChain,
  decodeConstruction,
} from '../../src/domain/construction';
import { defenseBuildingUnitCost } from '../../src/domain/defenseBuildingCost';
import { unitCost } from '../../src/domain/unitCost';
import {
  availableFrontlineBuildings,
  deriveFormationFrontlinePresets,
  evaluateFrontlineBuildings,
  frontlineBuildingUnitCost,
  quoteFrontlineSpend,
} from '../../src/domain/frontlineBuildings';
import { FRONTLINE_DEFENSE_BUILDING_IDS, parseFrontlineParams } from '../../src/domain/frontlineRoute';
import { SIM2D_DEFENSE_BUILDING_IDS } from '../../src/domain/sim2d/buildingTypes';
import {
  calculateProduction,
  decodeProductionWithDiagnostics,
  DEFAULT_PRODUCTION,
  encodeProduction,
  type ProductionConfig,
  type ProductionContext,
} from '../../src/domain/production';
import { parseSaxonsDropOffRate, formatSaxonsDropOffRate, saxonsDropOffTargetRate } from '../../src/domain/productionCivSupply';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import { isDefaultProduction } from '../../src/domain/productionTransfer';
import { applyProductionDraft, sanitizeProductionForDraft } from '../../src/domain/productionDraft';
import { evaluateTrainTotal, encodeTrainTotal } from '../../src/domain/trainTotal';
import { gatherModel } from '../../src/domain/realCost';
import { ratePerMinute } from '../../src/domain/formatTime';
import { formationRoutesFor } from '../../src/domain/civFormations';
import { civFormationContent } from '../../src/data/civFormations';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import { productionBuildings, productionTechs } from '../../src/domain/productionCatalog';
import { bonusUsage } from '../../src/domain/bonusUsage';
import { allCivBonuses } from '../../src/domain/civBonus';
import { parseFormationsQuery } from '../../src/domain/formationRoute';
import { serializeBatchKey } from '../../src/features/formations/logic/formationQueryParams';
import { serializeFormationSteadyKey } from '../../src/domain/formationSteadyRoute';
import { solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import { decodeFormationProductionOrigin, encodeFormationProductionOrigin } from '../../src/domain/formationProductionOrigin';
import {
  buildApplyBackfillHref,
  buildFormationBackfillReceipt,
  evaluateProductionBackfill,
  verifyFormationProductionOrigin,
} from '../../src/domain/formationProductionBackfill';
import { findFormationRoute, resolveFormationPick } from '../../src/domain/civFormations';
import { computeProductionStepDiff } from '../../src/features/production/productionStepDiff';
import { decodeTrainTotal } from '../../src/features/production/trainTotalCodec';

let ctx: ProductionContext;

function fullEcoRates(civ: string, age: number, extraTechs: number[] = []) {
  const avail = productionTechs(ctx, { civ, age });
  const techs = [...new Set([...avail.filter((t) => Object.hasOwn(eco.ecoTechs, String(t.id))).map((t) => t.id), ...extraTechs])].sort((a, b) => a - b);
  const g = gatherModel(age, civ, { techIds: new Set(techs), walkTiles: 3, farmTiles: 1, includeCivEcoTechs: true });
  return {
    techs,
    rates: {
      Food: ratePerMinute(g.rate.farm, 1),
      Wood: ratePerMinute(g.rate.wood, 1),
      Gold: ratePerMinute(g.rate.gold, 1),
      Stone: ratePerMinute(g.rate.stone, 1),
    },
  };
}

describe('前线拍防御建筑与撒克逊 1469/1465 经济模型 (issue 2636)', () => {
  beforeAll(async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    ctx = { core, trees };
  });

  it('FRONTLINE_DEFENSE_BUILDING_IDS 与 SIM2D_DEFENSE_BUILDING_IDS 严格一致且 56 国×4 时代折叠上限 5 + 417 施工链接全合法', () => {
    expect([...FRONTLINE_DEFENSE_BUILDING_IDS]).toEqual([...SIM2D_DEFENSE_BUILDING_IDS]);
    let combos = 0;
    let bombardCivs = 0;
    for (const c of civs) {
      expect(availableFrontlineBuildings(ctx, c.en, 1)).toEqual([]);
      for (const age of [2, 3, 4] as const) {
        const list = availableFrontlineBuildings(ctx, c.en, age);
        expect(list.length, `${c.en}@${age}`).toBeLessThanOrEqual(age === 2 ? 2 : age === 3 ? 4 : 5);
        for (const b of list) {
          combos += 1;
          if (age === 4 && b.id === 236) bombardCivs += 1;
          const href = constructionLink(ctx, {
            buildingId: b.id,
            civ: c.en,
            age,
            hasTownCenter: true,
            techs: constructionShapeUnlockChain(ctx, b.id),
          });
          const decoded = decodeConstruction('?' + href.split('?')[1]);
          expect(decoded.errors, `${c.en}@${age}:${b.id}`).toEqual([]);
          const res = calculateConstruction(ctx, decoded.config);
          expect(res.errors, `${c.en}@${age}:${b.id} calc`).toEqual([]);
        }
      }
    }
    expect(combos).toBeGreaterThanOrEqual(400);
    expect(bombardCivs).toBe(18);
  });

  it('6 组前线基准与 .5 精确小数 + 16 条帝王预设及 #2635 duelBuildings 兼容去重上限 3', () => {
    const check = (civ: string, bid: number, periodMin: number, detinets: boolean, expectedRounded: number, expectedCost: Record<string, number>) => {
      const { rates } = fullEcoRates(civ, 4);
      const ev = evaluateFrontlineBuildings(ctx, { civ, age: 4, frontline: [{ buildingId: bid, periodMin }], frontlineDetinets: detinets }, rates);
      expect(ev.errors).toEqual([]);
      expect(ev.lines[0]!.unitCost).toEqual(expectedCost);
      expect(ev.standaloneRoundedTotal).toBe(expectedRounded);
    };
    check('Malians', 109, 2, false, 8, { Wood: 234, Stone: 100 });
    check('Koreans', 235, 1, false, 7, { Wood: 35, Stone: 125 });
    check('Sicilians', 1665, 1.5, false, 7, { Wood: 50, Stone: 175 });
    check('Byzantines', 236, 1.5, false, 7, { Gold: 100, Stone: 125, Wood: 0 });
    check('Slavs', 82, 3, true, 9, { Wood: 260, Stone: 390 });
    // .5 精确小数
    expect(frontlineBuildingUnitCost(ctx, 109, 'Britons', 3, false)).toEqual({ Wood: 137.5, Stone: 100 });
    expect(frontlineBuildingUnitCost(ctx, 82, 'Franks', 4, false)).toEqual({ Stone: 487.5, Wood: 0 });
    expect(frontlineBuildingUnitCost(ctx, 82, 'Incas', 4, false)).toEqual({ Stone: 552.5, Wood: 0 });

    // 帝王预设兼容 duelBuildings[].bid 去重并限 3
    let presetRoutes = 0;
    for (const c of civs) {
      for (const r of formationRoutesFor(c.en) ?? []) {
        if (r.age !== 4) continue;
        const p = deriveFormationFrontlinePresets(ctx, c.en, 4, r);
        if (p.length > 0) presetRoutes += 1;
      }
    }
    expect(presetRoutes).toBe(16);
    const mixed = deriveFormationFrontlinePresets(ctx, 'Byzantines', 4, {
      buildings: [82, 236, 82],
      duelBuildings: [{ bid: 235 }, { bid: 109 }, { bid: 236 }],
    });
    expect(mixed.map((r) => r.buildingId)).toEqual([82, 236, 235]);
  });

  it('撒克逊 1469 17 徒步士兵折扣 / 排除反例 / 线性 roundHalfPrice / 默认 0', () => {
    const lit = new Set(ctx.trees.t.Saxons!.flatMap((b) => b[3].filter((c) => c[2] === 'u' && c[4] === 1).map((c) => c[3])));
    const footIds = CORE.units.filter((u) => lit.has(u.id) && u.civs.includes('Saxons') && [6, 0, 44].includes(u.datClass ?? -1)).map((u) => u.id);
    expect(footIds.length).toBe(17);
    expect([6, 492, 2706, 2704, 359].every((id) => footIds.includes(id))).toBe(true);
    for (const excluded of [331, 2700, 2701, 441, 440, 83, 125]) {
      expect(footIds.includes(excluded), `excluded ${excluded}`).toBe(false);
      const base = unitCost({ id: excluded, cost: eco.units[excluded]!.cost }, 'Saxons', 4, [], { saxonsControlled: 0 }).cost;
      const stc4 = unitCost({ id: excluded, cost: eco.units[excluded]!.cost }, 'Saxons', 4, [], { saxonsControlled: 4 }).cost;
      expect(stc4, `unchanged ${excluded}`).toEqual(base);
    }
    // 2 城精锐扈从 2706 0..4 控合并与单价
    const baseCfg: ProductionConfig = {
      civ: 'Saxons', age: 4, walk: 3, farm: 1,
      techs: fullEcoRates('Saxons', 4, [315]).techs,
      rows: [{ unit: 2706, building: 82, count: '2' }],
    };
    const totals = [0, 1, 2, 3, 4].map((stc) => calculateProduction(ctx, { ...baseCfg, saxonTcCastles: stc }).total);
    expect(totals).toEqual([46, 44, 41, 40, 37]);
    expect(unitCost({ id: 2706, cost: eco.units[2706]!.cost }, 'Saxons', 4, [], { saxonsControlled: 2 }).cost).toEqual({ Wood: 72, Gold: 31.5 });
    // 训练总价 60 扈从 + 4 巨投
    const tt0 = evaluateTrainTotal(ctx, { civ: 'Saxons', age: 4, ageRaw: null, techs: [], rows: [{ unit: 2706, qty: '60' }, { unit: 331, qty: '4' }] });
    const tt4 = evaluateTrainTotal(ctx, { civ: 'Saxons', age: 4, ageRaw: null, techs: [], rows: [{ unit: 2706, qty: '60' }, { unit: 331, qty: '4' }], saxonTcCastles: 4 });
    expect(tt0.total).toEqual({ Wood: 5600, Gold: 2900 });
    expect(tt4.total).toEqual({ Wood: 4640, Gold: 2480 });
    expect(tt4.lines[1]!.subtotal).toEqual({ Wood: 800, Gold: 800 });
    expect(decodeTrainTotal(encodeTrainTotal({ civ: 'Saxons', age: 4, ageRaw: null, techs: [], rows: [{ unit: 2706, qty: '60' }], saxonTcCastles: 4 })).warnings).toEqual([]);
  });

  it('前线合并取整 53 vs 54、缺报价显式报错、sdrop 唯一加木与补齐 12.5、.0 容错规范化', () => {
    const baseCfg: ProductionConfig = {
      civ: 'Saxons', age: 4, walk: 3, farm: 1,
      techs: fullEcoRates('Saxons', 4, [315]).techs,
      rows: [{ unit: 2706, building: 82, count: '2' }],
      frontline: [{ buildingId: 235, periodMin: 1 }],
    };
    // 缺报价 / valid=false / NaN / 负值 全部显式报错
    expect(calculateProduction(ctx, baseCfg).errors.length).toBeGreaterThan(0);
    expect(calculateProduction(ctx, baseCfg, { frontline: { spendTotals: { Food: 0, Wood: 0, Gold: 0, Stone: 0 }, valid: false } }).errors.length).toBeGreaterThan(0);
    expect(calculateProduction(ctx, baseCfg, { frontline: { spendTotals: { Food: 0, Wood: Number.NaN, Gold: 0, Stone: 0 }, valid: true } }).errors.length).toBeGreaterThan(0);
    expect(calculateProduction(ctx, baseCfg, { frontline: { spendTotals: { Food: 0, Wood: -1, Gold: 0, Stone: 0 }, valid: true } }).errors.length).toBeGreaterThan(0);

    const fq = quoteFrontlineSpend(ctx, baseCfg)!;
    const merged = calculateProduction(ctx, baseCfg, { frontline: fq });
    expect(merged.errors).toEqual([]);
    expect(merged.total).toBe(53);

    // 步进差额 53 -> 76 (+23) (R3 P2)
    const afterCfg: ProductionConfig = { ...baseCfg, rows: [{ unit: 2706, building: 82, count: '3' }] };
    const diff = computeProductionStepDiff(
      ctx,
      {
        kind: 'count', rowIndex: 0, rowKey: 'r0',
        prevSearch: '?' + encodeProduction(baseCfg), prevConfig: baseCfg, prevRowKeys: ['r0'],
        afterSearch: '?' + encodeProduction(afterCfg), afterConfig: afterCfg,
        focusAfterUndo: { rowKey: 'r0', rowIndex: 0, control: 'count-input' },
      },
      afterCfg,
      null,
      false,
    );
    expect(diff?.beforeTotal).toBe(53);
    expect(diff?.afterTotal).toBe(76);
    expect(diff?.totalDelta).toBe(23);

    // sdrop 0 / 1 / 12.5 / 15 唯一加木与石盈余
    const dropTotals = ['0', '1', '12.5', '15'].map((rate) => {
      const cfg: ProductionConfig = {
        ...baseCfg,
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { saxonsDropOffRate: rate } },
      };
      const r = calculateProduction(ctx, cfg, { frontline: fq });
      return { total: r.total, wood: r.resources.find((x) => x.key === 'Wood')!.spend, stoneGap: r.supply!.resources.find((x) => x.key === 'Stone')!.netGap, stoneSurplus: r.supply!.resources.find((x) => x.key === 'Stone')!.surplus };
    });
    expect(dropTotals.map((x) => x.total)).toEqual([53, 56, 88, 96]);
    expect(dropTotals.map((x) => Math.round(x.wood))).toEqual([947, 1047, 2197, 2447]);
    expect(dropTotals.map((x) => x.stoneGap)).toEqual([125, 115, 0, 0]);
    expect(dropTotals[3]!.stoneSurplus).toBe(25);
    expect(saxonsDropOffTargetRate(125)).toBe(12.5);
    // .0 解码容错 vs 规范 URL 输出
    expect(parseSaxonsDropOffRate('1.0')).toBe(1);
    expect(parseSaxonsDropOffRate('12.0')).toBe(12);
    expect(parseSaxonsDropOffRate('15.0')).toBe(15);
    expect(formatSaxonsDropOffRate(1)).toBe('1');
    expect(formatSaxonsDropOffRate(12.5)).toBe('12.5');
    const dec = decodeProductionWithDiagnostics('?civ=Saxons&age=4&rows=&fb=235:1&sup=1&sdrop=12.0');
    expect(dec.errors).toEqual([]);
    expect(encodeProduction(dec.config)).toContain('sdrop=12');
    expect(encodeProduction(dec.config)).not.toContain('sdrop=12.0');
    expect(encodeProduction(dec.config)).toContain('rows=&');
    expect(encodeProduction(dec.config)).toContain('fb=235%3A1');
  });

  it('模式草稿保留 4 用例 + 跨时代 stc 与缓存键 + fm 最满往返与 2049 拒收', () => {
    // 1) 法兰克默认行 + 前线不算默认
    const frankFl: ProductionConfig = { ...DEFAULT_PRODUCTION, frontline: [{ buildingId: 109, periodMin: 2 }] };
    expect(isDefaultProduction(frankFl)).toBe(false);
    // 2) 斯拉夫 fb=82:3&fb455=1 往返恢复
    const slavDraft = sanitizeProductionForDraft({
      civ: 'Slavs', age: 3, walk: 3, farm: 1, techs: [], rows: [{ unit: 83, building: 109, count: '1' }],
      frontline: [{ buildingId: 82, periodMin: 3 }], frontlineDetinets: true,
    });
    const slavApplied = applyProductionDraft(ctx, { civ: 'Slavs', age: 3, walk: 3, farm: 1, techs: [], rows: [{ unit: 83, building: 109, count: '1' }] }, slavDraft).config;
    expect(slavApplied.frontline).toEqual([{ buildingId: 82, periodMin: 3 }]);
    expect(slavApplied.frontlineDetinets).toBe(true);
    // 3) 撒克逊 stc 4 -> 0 不被旧草稿覆盖
    const saxDraft = sanitizeProductionForDraft({ civ: 'Saxons', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 2706, building: 82, count: '2' }], saxonTcCastles: 4 });
    const saxApplied = applyProductionDraft(ctx, { civ: 'Saxons', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 2706, building: 82, count: '2' }], saxonTcCastles: 0 }, saxDraft).config;
    expect(saxApplied.saxonTcCastles ?? 0).toBe(0);
    // 4) 异文明清理
    const crossCiv = applyProductionDraft(ctx, { civ: 'Franks', age: 3, walk: 3, farm: 1, techs: [], rows: [{ unit: 83, building: 109, count: '1' }] }, slavDraft).config;
    expect(crossCiv.frontline).toBeUndefined();
    expect(crossCiv.frontlineDetinets).toBeUndefined();

    // 跨时代 stc 不被 age=2/3 剥离且纳入缓存键
    const q2 = parseFormationsQuery('?civ=Saxons&age=2&stc=4', civs);
    expect(q2.kind).toBe('civ');
    if (q2.kind === 'civ') {
      expect(q2.needsCanonicalize).toBe(false);
      expect(q2.batch.kind === 'valid' && q2.batch.values.saxonTcCastles).toBe(4);
      const q0 = parseFormationsQuery('?civ=Saxons&age=2', civs);
      if (q0.kind === 'civ') expect(serializeBatchKey(q2.batch)).not.toBe(serializeBatchKey(q0.batch));
    }
    expect(serializeFormationSteadyKey({ kind: 'valid', values: { ...defaultFormationSteadyValues(false), frontline: [{ buildingId: 235, periodMin: 1 }] } }))
      .not.toBe(serializeFormationSteadyKey({ kind: 'valid', values: defaultFormationSteadyValues(false) }));

    // 撒克逊帝王稳态 0 -> 4 实算（136/64 -> 114/86）
    const route = findFormationRoute('Saxons', 'saxons-retainer-tower')!;
    const s0 = solveFormationImperialSteady({ ctx, civ: 'Saxons', refillUnitIds: route.units.core, steady: defaultFormationSteadyValues(false) });
    const s4 = solveFormationImperialSteady({ ctx, civ: 'Saxons', refillUnitIds: route.units.core, steady: defaultFormationSteadyValues(false), saxonTcCastles: 4 });
    expect(s0.ok && s0.status === 'ok' && s0.villagers).toBe(136);
    expect(s4.ok && s4.status === 'ok' && s4.villagers).toBe(114);

    // fm 最满合法往返 + 2049 拒绝 + sdrop 归入 ignoredExternalSupplies
    const fullOrigin = {
      v: 1 as const, civ: 'Saxons', route: 'saxons-retainer-tower', age: 4 as const,
      unitIds: [...route.units.core], prevMode: 'pace' as const, prevWalk: 3, prevFarm: 1,
      prevStc: 4 as const, sentStc: 4 as const,
      prevFb: [{ buildingId: 235, periodMin: 1 }, { buildingId: 82, periodMin: 3 }, { buildingId: 109, periodMin: 2 }],
      sentFb: [{ buildingId: 235, periodMin: 1 }, { buildingId: 82, periodMin: 3 }, { buildingId: 109, periodMin: 2 }],
      sentRows: s4.ok ? s4.queueRows : [], sentTechs: s4.ok ? s4.productionConfig.techs : [], sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const enc = encodeFormationProductionOrigin(fullOrigin);
    expect(decodeURIComponent(enc).length).toBeLessThanOrEqual(2048);
    const decFm = decodeFormationProductionOrigin(`?fm=${enc}`);
    expect(decFm.kind).toBe('parsed');
    if (decFm.kind === 'parsed') {
      const ver = verifyFormationProductionOrigin(ctx, decFm.origin, { findFormationRoute, resolveFormationPick } as never);
      expect(ver.ok).toBe(true);
      if (ver.ok && s4.ok) {
        const curCfg: ProductionConfig = {
          ...s4.productionConfig, saxonTcCastles: 4, frontline: fullOrigin.sentFb,
          supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { saxonsDropOffRate: '12.5' } },
        };
        const fq = quoteFrontlineSpend(ctx, curCfg)!;
        const curRes = calculateProduction(ctx, curCfg, { frontline: fq });
        const applied = evaluateProductionBackfill({
          ctx, originState: { kind: 'verified', rawFm: enc, verified: ver.verified },
          currentConfig: curCfg, currentResult: curRes, linkErrors: [], hasInvalidDraft: false, carryExtendedSupply: true,
        });
        expect(applied.canApply).toBe(true);
        if (applied.canApply) {
          expect(applied.ignoredExternalSupplies.some((x) => x.includes('资源点木转石'))).toBe(true);
          expect(buildApplyBackfillHref(ctx, ver.verified, applied, { carryExtendedSupply: true })).toContain('stc=4');
          expect(buildFormationBackfillReceipt(ctx, ver.verified, applied, { carryExtendedSupply: true }).ignoredExternalSupplies.length).toBeGreaterThan(0);
        }
      }
    }
    const over2048 = encodeURIComponent('{' + 'a'.repeat(2050) + '}');
    expect(decodeFormationProductionOrigin(`?fm=${over2048}`).kind).toBe('invalid');
  });

  it('R3 P2: 27 套带 fb=109:2 缺解锁回填可正常反事实核验 & Saxons-0/1 双向反事实', () => {
    const coreCatalog = { ...ctx, data: civFormationContent };
    let unlockCount = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age !== 4 || route.style === 'fun') continue;
        const groups = route.units.choices?.length ? route.units.choices : [[]];
        for (const group of groups) {
          const unitIds = [...new Set([...route.units.core, ...group])];
          const baseEval = evaluateFormationBatch({ civ: entry.civ, age: 4, effectiveOurUnits: unitIds, catalog: coreCatalog as never, batchRoleOverrides: route.batchRoleOverrides });
          if (!baseEval.requiredUnlocks.length) continue;
          unlockCount += 1;
          const unlockIds = baseEval.requiredUnlocks.map((u) => u.techId);
          const sentRows = unitIds.map((uid) => ({
            unit: uid,
            building: productionBuildings(ctx, { civ: entry.civ, age: 4, walk: 3, farm: 1, techs: unlockIds, rows: [] }, ctx.core.unitById[uid]!)[0]!,
            count: 2,
          }));
          const ver = verifyFormationProductionOrigin(ctx, {
            v: 1, civ: entry.civ, route: route.id,
            ...(group.length && group !== route.units.choices?.[0] ? { pick: group.join('.') } : {}),
            age: 4, unitIds, prevMode: 'pace', prevPace: '3', unlockIds,
            sentRows, sentTechs: [...unlockIds, 315], sentWalk: 3, sentFarm: 1, sentMaha: entry.civ === 'Bengalis',
          }, { findFormationRoute, resolveFormationPick } as never);
          expect(ver.ok, `${entry.civ}/${route.id}`).toBe(true);
          if (!ver.ok) continue;
          const cfg: ProductionConfig = {
            civ: entry.civ, age: 4, walk: 3, farm: 1, techs: [315],
            rows: sentRows.map((r) => ({ ...r, count: String(r.count) })),
            frontline: [{ buildingId: 109, periodMin: 2 }],
          };
          const fq = quoteFrontlineSpend(ctx, cfg)!;
          const back = evaluateProductionBackfill({
            ctx, originState: { kind: 'verified', rawFm: 'raw', verified: ver.verified },
            currentConfig: cfg, currentResult: calculateProduction(ctx, cfg, { frontline: fq }), linkErrors: [], hasInvalidDraft: false,
          });
          expect(back.canApply, `${entry.civ}/${route.id} fb backfill`).toBe(true);
        }
      }
    }
    expect(unlockCount).toBe(27);

    // 双向反事实：Saxons-0 / Saxons-1
    const allB = allCivBonuses(civs);
    const s0 = allB.find((b) => b.id === 'Saxons-0')!;
    const s1 = allB.find((b) => b.id === 'Saxons-1')!;
    expect(bonusUsage(s0).some((l) => l.tool === 'supply' && l.on)).toBe(true);
    expect(bonusUsage(s1).some((l) => l.tool === 'production' && l.on)).toBe(true);
    // 封建双靶 4：带双刃斧 202 vs 空科技
    const feudalBase = (techs: number[], stc: number) =>
      calculateProduction(ctx, { civ: 'Saxons', age: 2, walk: 3, farm: 1, techs, rows: [{ unit: 4, building: 87, count: '2' }], saxonTcCastles: stc }).total;
    expect([0, 1, 4].map((stc) => feudalBase([202], stc))).toEqual([14, 13, 11]);
    expect([0, 1, 4].map((stc) => feudalBase([], stc))).toEqual([14, 14, 11]);
  }, 30_000);

  it('R1 回归: 重复/越界 sdrop、部分坏行 fb、不可建造城楼 1665 与损坏/不成对 fm 全部 fail-closed', () => {
    // P1-1: sdrop 重复参数、显式空值、16、未完成小数 12. 均报错
    const dupSdrop = decodeProductionWithDiagnostics('?civ=Saxons&age=4&rows=2706:82:2&sup=1&sdrop=1&sdrop=2');
    expect(dupSdrop.errors.some((e) => e.includes('重复'))).toBe(true);
    expect(dupSdrop.rawInvalid.supply?.sdrop).toBe('1,2');
    expect(decodeProductionWithDiagnostics('?civ=Saxons&age=4&rows=2706:82:2&sup=1&sdrop=').errors.length).toBeGreaterThan(0);
    expect(decodeProductionWithDiagnostics('?civ=Saxons&age=4&rows=2706:82:2&sup=1&sdrop=16').errors.length).toBeGreaterThan(0);
    expect(parseSaxonsDropOffRate('12.')).toBeNull();
    expect(parseSaxonsDropOffRate('16')).toBeNull();

    // P1-3: fb=235:1,109:0 保留合法行 235:1 与可修复坏行 109:0，并阻断报价
    const partial = parseFrontlineParams(new URLSearchParams('fb=235:1,109:0'));
    expect(partial.rows).toHaveLength(2);
    expect(partial.rows[0]).toEqual({ buildingId: 235, periodMin: 1 });
    expect(partial.rows[1]?.buildingId).toBe(109);
    expect(partial.rawInvalidPeriods?.[1]).toBe('0');
    expect(partial.errors.length).toBeGreaterThan(0);
    const partialQuote = quoteFrontlineSpend(ctx, { civ: 'Saxons', age: 4, frontline: partial.rows });
    expect(partialQuote?.valid).toBe(false);
    // Saxons 不可建造 1665（城楼）
    const saxonBad = evaluateFrontlineBuildings(ctx, {
      civ: 'Saxons', age: 4, frontline: [{ buildingId: 235, periodMin: 1 }, { buildingId: 1665, periodMin: 2 }],
    }, fullEcoRates('Saxons', 4, [315]).rates);
    expect(saxonBad.errors.length).toBeGreaterThan(0);
    expect(saxonBad.lines[0]?.valid).toBe(true);
    expect(saxonBad.lines[1]?.valid).toBe(false);
    const saxonOnly1665 = evaluateFrontlineBuildings(ctx, {
      civ: 'Saxons', age: 4, frontline: [{ buildingId: 1665, periodMin: 2 }],
    }, fullEcoRates('Saxons', 4, [315]).rates);
    expect(saxonOnly1665.errors.length).toBeGreaterThan(0);

    // P1-4: 损坏或不成对 fm 全部拒收；新字段全缺省的旧 fm 链保持向后兼容
    const baseFm = {
      v: 1 as const, civ: 'Saxons', route: 'saxons-retainer-tower', age: 4 as const,
      unitIds: [2706, 331], prevMode: 'pace' as const, prevPace: '3' as const,
      sentRows: [{ unit: 2706, building: 82, count: 2 }, { unit: 331, building: 82, count: 1 }], sentTechs: [315],
      sentWalk: 3, sentFarm: 1, sentMaha: false,
    };
    const legacy = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin(baseFm)}`);
    expect(legacy.kind).toBe('parsed');
    if (legacy.kind === 'parsed') {
      const verLegacy = verifyFormationProductionOrigin(ctx, legacy.origin, { findFormationRoute, resolveFormationPick } as never);
      expect(verLegacy.ok).toBe(true);
    }
    // buildingId=99999
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({
      ...baseFm, prevFb: [{ buildingId: 99999, periodMin: 1 }], sentFb: [{ buildingId: 99999, periodMin: 1 }],
    })}`).kind).toBe('invalid');
    // R2 P1-2: 合法同建筑分行（235:1,235:1.5）完整通过解码、真值核验与回填判定（仅推荐预设去重）
    const sameBldgRows = [{ buildingId: 235, periodMin: 1 }, { buildingId: 235, periodMin: 1.5 }];
    const sameBldgFm = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({
      ...baseFm, prevFb: sameBldgRows, sentFb: sameBldgRows,
    })}`);
    expect(sameBldgFm.kind).toBe('parsed');
    if (sameBldgFm.kind === 'parsed') {
      const verSame = verifyFormationProductionOrigin(ctx, sameBldgFm.origin, { findFormationRoute, resolveFormationPick } as never);
      expect(verSame.ok).toBe(true);
      if (verSame.ok) {
        const cfg: ProductionConfig = {
          civ: 'Saxons', age: 4, walk: 3, farm: 1, techs: [315],
          rows: [{ unit: 2706, building: 82, count: '2' }, { unit: 331, building: 82, count: '1' }],
          frontline: sameBldgRows,
        };
        const fq = quoteFrontlineSpend(ctx, cfg)!;
        const back = evaluateProductionBackfill({
          ctx, originState: { kind: 'verified', rawFm: sameBldgFm.rawFm, verified: verSame.verified },
          currentConfig: cfg, currentResult: calculateProduction(ctx, cfg, { frontline: fq }), linkErrors: [], hasInvalidDraft: false,
        });
        expect(back.canApply).toBe(true);
      }
    }
    // unpaired sentStc deleted while prevStc kept
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({ ...baseFm, prevStc: 4 })}`).kind).toBe('invalid');
    // unpaired prevFb / sentFb
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({ ...baseFm, prevFb: [{ buildingId: 235, periodMin: 1 }] })}`).kind).toBe('invalid');
    // unpaired / inapplicable fb455
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({
      ...baseFm, prevFb: [{ buildingId: 235, periodMin: 1 }], sentFb: [{ buildingId: 235, periodMin: 1 }], prevFb455: true, sentFb455: true,
    })}`).kind).toBe('invalid');
    expect(decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({
      ...baseFm, prevStc: 4, sentStc: 4, prevFb455: true,
    })}`).kind).toBe('invalid');
    // 第二层文明可用性校验：Saxons + 1665 虽是已知 ID，但在 verifyFormationProductionOrigin 中被拒
    const saxon1665Fm = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({
      ...baseFm, prevFb: [{ buildingId: 1665, periodMin: 2 }], sentFb: [{ buildingId: 1665, periodMin: 2 }],
    })}`);
    expect(saxon1665Fm.kind).toBe('parsed');
    if (saxon1665Fm.kind === 'parsed') {
      const ver1665 = verifyFormationProductionOrigin(ctx, saxon1665Fm.origin, { findFormationRoute, resolveFormationPick } as never);
      expect(ver1665.ok).toBe(false);
    }
    // 合法成对 Saxons stc=4 + fb=235:1 通过两层校验
    const validPaired = decodeFormationProductionOrigin(`?fm=${encodeFormationProductionOrigin({
      ...baseFm, prevStc: 4, sentStc: 4, prevFb: [{ buildingId: 235, periodMin: 1 }], sentFb: [{ buildingId: 235, periodMin: 1 }],
    })}`);
    expect(validPaired.kind).toBe('parsed');
    if (validPaired.kind === 'parsed') {
      const verOk = verifyFormationProductionOrigin(ctx, validPaired.origin, { findFormationRoute, resolveFormationPick } as never);
      expect(verOk.ok).toBe(true);
    }
  });

  it('defenseBuildingUnitCost 与 frontlineBuildingUnitCost 全量一致并锁定斯拉夫 455 独立向量（issue 2749）', () => {
    const castle = CORE.buildingById[82]!;
    const watchTower = CORE.buildingById[79]!;
    const guardTower = CORE.buildingById[234]!;
    const tc = CORE.buildingById[109]!;
    expect(defenseBuildingUnitCost(castle, 'Slavs', 4, true, CORE.techById)).toEqual({ Wood: 260, Stone: 390 });
    expect(defenseBuildingUnitCost(castle, 'Slavs', 4, false, CORE.techById)).toEqual({ Stone: 650, Wood: 0 });
    expect(defenseBuildingUnitCost(watchTower, 'Slavs', 3, true, CORE.techById)).toEqual({ Wood: 85, Stone: 75 });
    expect(defenseBuildingUnitCost(guardTower, 'Slavs', 4, true, CORE.techById)).toEqual({ Wood: 85, Stone: 75 });
    expect(defenseBuildingUnitCost(guardTower, 'Slavs', 4, false, CORE.techById)).toEqual({ Wood: 35, Stone: 125 });
    // 反例：Age 2 箭塔与 Age 4 城镇中心 109 强传 455 仍保持原价
    expect(defenseBuildingUnitCost(watchTower, 'Slavs', 2, true, CORE.techById)).toEqual({ Wood: 35, Stone: 125 });
    expect(defenseBuildingUnitCost(tc, 'Slavs', 4, true, CORE.techById)).toEqual({ Wood: 275, Stone: 100 });

    let buildableCombos = 0;
    for (const c of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        for (const bid of FRONTLINE_DEFENSE_BUILDING_IDS) {
          const b = CORE.buildingById[bid]!;
          if (!b.civs.includes(c.en)) continue;
          if (age < 2 && bid !== 109 && bid !== 1665) continue;
          buildableCombos += 1;
          for (const detinets of [false, true]) {
            expect(frontlineBuildingUnitCost(ctx, bid, c.en, age, detinets), `${c.en}@${age}:${bid}:${detinets}`).toEqual(
              defenseBuildingUnitCost(b, c.en, age, detinets, CORE.techById),
            );
          }
        }
      }
    }
    expect(buildableCombos).toBeGreaterThanOrEqual(600);
  });
});
