import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import { coScaleFormationDuelPair, scaleFormationDuelRows } from '../../src/domain/formationDuelScale';
import {
  resolveImperialSteadyMaxSplit,
  resolveImperialSteadyPopCapMilli,
  solveFormationImperialSteady,
} from '../../src/domain/formationImperialSteady';
import { parseFormationsQuery } from '../../src/domain/formationRoute';
import { defaultFormationSteadyValues, parseFormationSteadyParams } from '../../src/domain/formationSteadyRoute';
import { decodeProduction, encodeProduction } from '../../src/domain/production';
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import {
  describePopulationDiff,
  fmtDurationSec,
  fmtInt,
  fmtOneDec,
  fmtPopMilli,
  fmtSignedPp,
  formatSteadyModeBadge,
  formatSteadyReseedNotice,
  isImperialBudgetSameAsSteady,
} from '../../src/features/formations/logic/formationQueryParams';
import { FORMATION_CATALOG } from './helpers/formations';

describe('帝王 200 人口稳态模型、补种预留、Pattern B 英雄与 PK 双档缩编', () => {
  it('全库 56 国 288 套帝王搭配在三节奏与农军比下守恒且满足单调性（开环与闭环）', () => {
    const sumB = (r: { readonly queueRows: readonly { readonly count: number }[] }) => r.queueRows.reduce((s, q) => s + q.count, 0);
    const totalQ = (r: { readonly allocation: { readonly ok: boolean; readonly totalQty?: number } | null }) => (r.allocation?.ok ? r.allocation.totalQty ?? 0 : -1);
    let checked = 0;
    let over25Count = 0;
    const deadzones: string[] = [];
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age !== 4 || route.style === 'fun') continue;
        const groups = route.units.choices?.length ? route.units.choices : [[]];
        for (const group of groups) {
          const allUnits = [...new Set([...route.units.core, ...group])];
          const heroIds = allUnits.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit !== undefined);
          const refillIds = allUnits.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit === undefined);
          const baseEval = evaluateFormationBatch({ civ: entry.civ, age: 4, effectiveOurUnits: allUnits, catalog: FORMATION_CATALOG, batchRoleOverrides: route.batchRoleOverrides });
          const unlockIds = baseEval.requiredUnlocks.map((u) => u.techId);
          for (const closeFarmReseed of [false, true]) {
            const paceResults = ([4.5, 3, 2] as const).map((paceMinutes) => solveFormationImperialSteady({
              ctx: FORMATION_CATALOG, civ: entry.civ, refillUnitIds: refillIds, heroUnitIds: heroIds,
              activePaidUnlockIds: unlockIds, roleOverrides: route.batchRoleOverrides, closeFarmReseed,
              steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes },
            }));
            for (const res of paceResults) {
              expect(res.ok && res.status === 'ok', `${entry.civ}/${route.id}/${closeFarmReseed}`).toBe(true);
              if (!res.ok) continue;
              expect(res.villagerPopMilli + res.facilityPopMilli + res.fishingShipPopMilli + res.heroPopMilli + res.armyPopUsedMilli + res.unspentPopMilli).toBe(res.popCapMilli);
              expect(res.baseVillagers).toBe(res.productionResult.total);
              expect(res.baseVillagers + res.reseedVillagersApplied).toBe(res.villagers);
              if (!closeFarmReseed) {
                expect(res.farmReseedClosed).toBe(false);
                if (res.actualRebuildMinutes !== null && res.theoreticalRebuildMinutes !== null && res.rows.every((r) => r.maxQty === null)) {
                  if (Math.abs(res.actualRebuildMinutes / res.theoreticalRebuildMinutes - 1) > 0.25) over25Count += 1;
                }
              } else if (res.farmReseed.kind === 'ok') {
                expect(res.farmReseedClosed).toBe(true);
                expect(res.reseedVillagersApplied).toBe(res.farmReseed.villagers);
              } else if (res.farmReseed.kind !== 'zero-food') {
                expect([res.farmReseedClosed, res.reseedVillagersApplied]).toEqual([false, 0]);
              }
              if (entry.civ === 'Khitans' && res.productionResult.resources.find((r) => r.key === 'Food')!.spend > 0) expect(res.farmReseed.kind === 'ok' && res.farmReseed.isPasture && res.farmReseed.foodPerFarm === 1035).toBe(true);
              if (entry.civ === 'Mayans' && res.productionResult.resources.find((r) => r.key === 'Food')!.spend > 0) {
                expect(res.farmReseed.kind === 'ok' && res.farmReseed.foodPerFarm === 632.5 && res.farmReseed.mayanDatNote).toBe(true);
              }
              if (entry.civ === 'Poles' && res.farmReseed.kind === 'ok') expect(res.farmReseed.polishNote).toBe(true);
              if (entry.civ === 'Teutons' && res.farmReseed.kind === 'ok') expect(res.farmReseed.farmWoodCost).toBe(36);
            }
            const [r45, r3, r2] = paceResults;
            if (r45?.ok && r3?.ok && r2?.ok && r3.rows.every((r) => r.maxQty === null)) {
              if (!closeFarmReseed) {
                const k45 = r45.queueRows.map((q) => q.count).join(',');
                const k3 = r3.queueRows.map((q) => q.count).join(',');
                const k2 = r2.queueRows.map((q) => q.count).join(',');
                if (k45 === k3 || k3 === k2) deadzones.push(`${entry.civ}/${route.id}`);
              }
              expect(r2.villagerPopMilli).toBeGreaterThanOrEqual(r3.villagerPopMilli);
              expect(r3.villagerPopMilli).toBeGreaterThanOrEqual(r45.villagerPopMilli);
              expect(sumB(r2)).toBeGreaterThanOrEqual(sumB(r3));
              expect(sumB(r3)).toBeGreaterThanOrEqual(sumB(r45));
              expect(r2.actualRebuildMinutes!).toBeLessThanOrEqual(r3.actualRebuildMinutes! + 1e-9);
              expect(r3.actualRebuildMinutes!).toBeLessThanOrEqual(r45.actualRebuildMinutes! + 1e-9);
            }
            if (entry.civ === 'Georgians' || entry.civ === 'Bengalis') {
              for (const paceMinutes of [4.5, 3, 2] as const) {
                const off = solveFormationImperialSteady({
                  ctx: FORMATION_CATALOG, civ: entry.civ, refillUnitIds: refillIds, heroUnitIds: heroIds,
                  activePaidUnlockIds: unlockIds, roleOverrides: route.batchRoleOverrides, closeFarmReseed,
                  steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes, mahayana: false },
                });
                const on = solveFormationImperialSteady({
                  ctx: FORMATION_CATALOG, civ: entry.civ, refillUnitIds: refillIds, heroUnitIds: heroIds,
                  activePaidUnlockIds: unlockIds, activeCostTechIds: entry.civ === 'Georgians' ? [924] : [],
                  roleOverrides: route.batchRoleOverrides, closeFarmReseed,
                  steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes, mahayana: entry.civ === 'Bengalis' },
                });
                expect(off.ok && on.ok && off.status === 'ok' && on.status === 'ok', `${entry.civ}/${route.id}/${paceMinutes}`).toBe(true);
                if (off.ok && on.ok) expect(totalQ(on), `${entry.civ}/${route.id}/${paceMinutes}`).toBeGreaterThanOrEqual(totalQ(off));
              }
            }
          }
          checked += 1;
        }
      }
    }
    expect(checked).toBe(288);
    expect(over25Count).toBeLessThanOrEqual(5);
    // issue 2621: 第 3 处为哥特无政府兵营离散自然死区（[1,2] vs [2,2]）。
    expect(deadzones.length).toBeLessThanOrEqual(3);
  }, 60_000);

  it('代表数值、纯攻城封顶、Pattern B 英雄隔离、大乘与 924 隔离', () => {
    const fr = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [569, 6],
      steady: defaultFormationSteadyValues(false),
    });
    expect(fr.ok && fr.status === 'ok').toBe(true);
    if (fr.ok) {
      expect([fr.villagers, fr.remainingPopMilli, fr.rows.map((r) => r.count)]).toEqual([112, 88_000, [4, 5]]);
      expect(fr.farmReseed.kind === 'ok' ? fr.farmReseed.villagers : -1).toBe(6);
    }

    const frSiege = ([4.5, 3, 2] as const).map((paceMinutes) => solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [331, 542],
      steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes },
    }));
    for (const r of frSiege) {
      expect(r.ok && r.status === 'ok').toBe(true);
      if (r.ok) expect(r.armyPopUsedMilli).toBe(21_000);
    }

    const benOn = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
      steady: { ...defaultFormationSteadyValues(false), mahayana: true },
    });
    const benOff = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
      steady: { ...defaultFormationSteadyValues(false), mahayana: false },
    });
    expect(benOn.ok && benOff.ok).toBe(true);
    if (benOn.ok && benOff.ok) {
      expect([benOn.villagers, benOn.villagerPopMilli, benOn.remainingPopMilli]).toEqual([87, 78_300, 121_700]);
      expect([benOff.villagers, benOff.villagerPopMilli, benOff.remainingPopMilli]).toEqual([80, 80_000, 120_000]);
    }

    const geo = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [441, 474], activeCostTechIds: [924],
      steady: { ...defaultFormationSteadyValues(true), mode: 'bldg', paceMinutes: 3 },
      manualQueueRows: [{ unit: 441, building: 101, count: 5 }, { unit: 474, building: 87, count: 5 }],
    });
    expect(geo.ok && geo.status === 'ok').toBe(true);
    if (geo.ok) {
      expect([geo.villagers, geo.armyPopUsedMilli, geo.unspentPopMilli, geo.productionConfig.techs.includes(924)]).toEqual([90, 109_600, 400, false]);
    }

    const weiMixed = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Wei', heroUnitIds: [1954], refillUnitIds: [359],
      steady: { ...defaultFormationSteadyValues(true), mode: 'bldg', paceMinutes: 3 },
      manualQueueRows: [{ unit: 359, building: 12, count: 5 }],
    });
    expect(weiMixed.ok && weiMixed.status === 'ok' && weiMixed.heroPopMilli === 1000).toBe(true);

    const weiPure = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Wei', heroUnitIds: [1954], refillUnitIds: [],
      steady: defaultFormationSteadyValues(false),
    });
    expect(weiPure.ok && weiPure.status === 'hero-only' && weiPure.villagers === 0 && weiPure.heroPopMilli === 1000).toBe(true);
  });

  it('稳态 URL 协议校验、跨代清理与 PK 双档按野战实体占比无损缩编', () => {
    expect(parseFormationSteadyParams(new URLSearchParams('sm=pace&pace=2&sw=4&sf=0.5&maha=0'))).toMatchObject({
      kind: 'valid',
      values: { mode: 'pace', paceMinutes: 2, walk: 4, farm: 0.5, mahayana: false },
    });
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=120'))).toMatchObject({ kind: 'valid', values: { mode: 'split', splitVillagerPop: 120 } });
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split'))).toMatchObject({ kind: 'valid', values: { mode: 'split', splitVillagerPop: 100 } });
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=19'))).toMatchObject({ kind: 'invalid' });
    expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=181'))).toMatchObject({ kind: 'invalid' });
    expect(parseFormationSteadyParams(new URLSearchParams('sm=bldg'))).toMatchObject({ kind: 'invalid' });
    expect(parseFormationSteadyParams(new URLSearchParams('sm=pace&sv=100'))).toMatchObject({ kind: 'invalid' });
    expect(parseFormationSteadyParams(new URLSearchParams('sm=bldg&queue=569:101:4&stech=none'))).toMatchObject({ kind: 'valid', values: { mode: 'bldg', stech: 'none' } });
    expect(parseFormationSteadyParams(new URLSearchParams('pace=2&pace=3'))).toMatchObject({ kind: 'invalid' });
    expect(parseFormationsQuery('?civ=Franks&age=3&sm=split&sv=120&queue=569:101:4', civs)).toMatchObject({ kind: 'civ', needsCanonicalize: true, canonicalSearch: '?civ=Franks&age=3' });

    const heroPaired = scaleFormationDuelRows([
      { unitId: 1954, qty: 1, trainLimit: 1 },
      { unitId: 2579, qty: 150, trainCount: 2 },
    ], 120);
    expect(heroPaired.ok).toBe(true);
    if (heroPaired.ok) {
      expect(heroPaired.rows.map((r) => r.scaledQty)).toEqual([1, 118]);
      expect(heroPaired.scaledTotal).toBe(119);
    }

    const tupi215 = scaleFormationDuelRows([
      { unitId: 2579, qty: 144, trainCount: 2 },
      { unitId: 359, qty: 71, trainCount: 1 },
    ], 120);
    expect(tupi215.ok).toBe(true);
    if (tupi215.ok) {
      expect(tupi215.rows.map((r) => r.scaledQty)).toEqual([80, 40]);
      expect(tupi215.scaledTotal).toBe(120);
      expect(Math.abs(tupi215.rows[0]!.deltaPp - (80 / 120 - 144 / 215) * 100)).toBeLessThan(1e-9);
    }
    const tupi200 = scaleFormationDuelRows([
      { unitId: 2579, qty: 144, trainCount: 2 },
      { unitId: 359, qty: 71, trainCount: 1 },
    ], 200);
    expect(tupi200.ok && tupi200.scaledTotal === 200 && tupi200.rows[0]!.scaledQty % 2 === 0).toBe(true);
  });

  it('自动稳态余军 0/1 阻断时不泄漏 70 人口报价，手动覆盖恢复并标示手动本批', () => {
    const frRoute = civFormationContent.find((c) => c.civ === 'Franks')!.routes.find((r) => r.id === 'franks-paladin-skirmisher')!;
    const frBlocked = projectFormationBatch({
      civ: 'Franks',
      route: frRoute,
      effectiveUnitIds: [569, 6],
      activePick: '',
      catalog: FORMATION_CATALOG,
      queueQuery: { kind: 'explicit', rows: [{ unit: 569, building: 101, count: 100 }, { unit: 6, building: 87, count: 100 }] },
      steadyQuery: { kind: 'valid', values: { ...defaultFormationSteadyValues(true), mode: 'bldg', paceMinutes: 3 } },
    });
    expect(frBlocked.production.steady?.ok && frBlocked.production.steady.status === 'unreachable').toBe(true);
    expect([frBlocked.evaluation.total, frBlocked.evaluation.rows, frBlocked.evaluation.totals]).toEqual([0, null, null]);
    expect(frBlocked.trainTotal.href).toBeUndefined();
    expect(frBlocked.duel.href).toBeUndefined();
    expect(frBlocked.production.href).toBeTruthy();

    const frManual = projectFormationBatch({
      civ: 'Franks',
      route: frRoute,
      effectiveUnitIds: [569, 6],
      activePick: '',
      catalog: FORMATION_CATALOG,
      trialPopQuery: { kind: 'valid', total: 70 },
      queueQuery: { kind: 'explicit', rows: [{ unit: 569, building: 101, count: 100 }, { unit: 6, building: 87, count: 100 }] },
      steadyQuery: { kind: 'valid', values: { ...defaultFormationSteadyValues(true), mode: 'bldg', paceMinutes: 3 } },
    });
    expect([frManual.evaluation.total, frManual.mainResultUsable]).toEqual([0, false]);
    expect(frManual.manualTrial?.status).toBe('ready');
    expect(frManual.manualTrial?.evaluation?.total).toBe(70);
    expect(frManual.manualTrial?.trainTotal?.href).toBeTruthy();

    const perRoute = civFormationContent.find((c) => c.civ === 'Persians')!.routes.find((r) => r.id === 'persians-halberdier-crossbow-zero-gold')!;
    const perBlocked = projectFormationBatch({
      civ: 'Persians',
      route: perRoute,
      effectiveUnitIds: [359, 24],
      activePick: '',
      catalog: FORMATION_CATALOG,
      queueQuery: { kind: 'explicit', rows: [{ unit: 359, building: 12, count: 13 }, { unit: 24, building: 87, count: 14 }] },
      steadyQuery: { kind: 'valid', values: { ...defaultFormationSteadyValues(true), mode: 'bldg', paceMinutes: 3 } },
    });
    expect(perBlocked.production.steady?.ok && perBlocked.production.steady.status === 'insufficient-army').toBe(true);
    expect([perBlocked.evaluation.total, perBlocked.evaluation.rows, perBlocked.evaluation.totals]).toEqual([0, null, null]);
    expect(perBlocked.trainTotal.href).toBeUndefined();
    expect(perBlocked.duel.href).toBeUndefined();
    expect(perBlocked.production.href).toBeTruthy();

    const tupiRoute = civFormationContent.find((c) => c.civ === 'Tupi')!.routes.find((r) => r.id === 'tupi-blackwood-halberdier')!;
    const tupiManual = projectFormationBatch({
      civ: 'Tupi',
      route: tupiRoute,
      effectiveUnitIds: [2579, 359],
      activePick: '',
      catalog: FORMATION_CATALOG,
      trialPopQuery: { kind: 'valid', total: 150 },
      steadyQuery: { kind: 'valid', values: defaultFormationSteadyValues(false) },
    });
    expect(tupiManual.manualTrial?.duel?.duelOverCapNotice).toContain('手动本批');
  });

  it('纯展示格式函数与差异去重边界（亚分钟、进位、整分、整数、非整人口、去负零与补种边界）', () => {
    expect([fmtDurationSec(null), fmtDurationSec(undefined), fmtDurationSec(0.5), fmtDurationSec(59.6 / 60), fmtDurationSec(2), fmtDurationSec(3.308), fmtDurationSec(4.5), fmtDurationSec(5.1)]).toEqual(['', '', '30 秒', '1 分', '2 分', '3 分 18 秒', '4 分 30 秒', '5 分 6 秒']);
    expect([fmtInt(1256.487), fmtInt(-0.1), fmtOneDec(14.896), fmtOneDec(-0.02), fmtOneDec(67.0)]).toEqual(['1,256', '0', '14.9', '0', '67']);
    expect([fmtPopMilli(96_000), fmtPopMilli(78_300), fmtPopMilli(108_000), fmtPopMilli(-0)]).toEqual(['96', '78.3', '108', '0']);
    expect([fmtSignedPp(-0.02), fmtSignedPp(0), fmtSignedPp(-0.4), fmtSignedPp(1.25)]).toEqual(['0 pp', '0 pp', '−0.4 pp', '+1.3 pp']);
    expect([
      formatSteadyModeBadge({ ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes: 4.5 }),
      formatSteadyModeBadge(defaultFormationSteadyValues(false)),
      formatSteadyModeBadge({ ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes: 2 }),
      formatSteadyModeBadge({ ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3 }),
      formatSteadyModeBadge({ ...defaultFormationSteadyValues(true), mode: 'bldg', paceMinutes: 3 }),
    ]).toEqual(['稳健 · 4 分 30 秒目标', '常规 · 3 分目标', '激战 · 2 分目标', '按农军人口', '按建筑座数']);

    // Franks equal 96 -> simple; Tupi 111 / 167 -> showQty; Bengalis 65.9 / 65 / 0.9 -> showUsed & showUnspent
    expect(describePopulationDiff({ targetMilli: 96_000, usedMilli: 96_000, unspentMilli: 0, totalQty: 96, hasHero: false, allCapped: false })).toMatchObject({
      isSimple: true, showUsed: false, showQty: false, showUnspent: false,
    });
    expect(describePopulationDiff({ targetMilli: 111_000, usedMilli: 111_000, unspentMilli: 0, totalQty: 167, hasHero: false, allCapped: false })).toMatchObject({
      isSimple: false, showUsed: false, showQty: true, showUnspent: false,
    });
    expect(describePopulationDiff({ targetMilli: 65_900, usedMilli: 65_000, unspentMilli: 900, totalQty: 65, hasHero: false, allCapped: false })).toMatchObject({
      isSimple: false, showUsed: true, showQty: false, showUnspent: true, unspentReason: '不足一整步',
    });
    expect(describePopulationDiff({ targetMilli: 74_000, usedMilli: 73_600, unspentMilli: 400, totalQty: 92, hasHero: false, allCapped: false })).toMatchObject({
      isSimple: false, showUsed: true, showQty: true, showUnspent: true, unspentReason: '不足一整步',
    });

    const fr = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [569, 6],
      steady: defaultFormationSteadyValues(false),
    });
    expect(fr.ok).toBe(true);
    if (fr.ok) {
      expect(isImperialBudgetSameAsSteady(88, fr)).toBe(true);
      expect(isImperialBudgetSameAsSteady(70, fr)).toBe(false);
      expect(formatSteadyReseedNotice(fr)).toEqual({
        primary: '与持续生产一致，不含农田补种。',
        detail: '补种另需约 6 名伐木工，预留后余军少 6 人口。',
      });
    }
    const benRoute = civFormationContent.find((c) => c.civ === 'Bengalis')!.routes.find((r) => r.id === 'bengalis-elephant-elephant-archer')!;
    const benUnits = [...benRoute.units.core, ...(benRoute.units.choices?.[0] ?? [])];
    const ben = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: benUnits,
      steady: { ...defaultFormationSteadyValues(false), mahayana: true },
    });
    expect(ben.ok).toBe(true);
    if (ben.ok) {
      expect(isImperialBudgetSameAsSteady(66, ben)).toBe(false);
      expect(isImperialBudgetSameAsSteady(65.9, ben)).toBe(true);
    }
    const khi = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Khitans', refillUnitIds: [569, 6],
      steady: defaultFormationSteadyValues(false),
    });
    if (khi.ok && khi.farmReseed.kind === 'ok') {
      expect(formatSteadyReseedNotice(khi)?.detail).toContain('产食村民人数暂以农田速率代理');
    }
    const pol = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Poles', refillUnitIds: [569, 6],
      steady: defaultFormationSteadyValues(false),
    });
    if (pol.ok && pol.farmReseed.kind === 'ok') {
      expect(formatSteadyReseedNotice(pol)?.detail).toContain('未计入大庄园即时收获。');
    }
  });

  it('R1 P1-1 葡萄牙大商站空池/无根拦截、R1 P1-2 去程供给科技往返、圣物 0/3/20、格鲁吉亚单调与双侧等比共缩编', () => {
    // 1. 格鲁吉亚 monaspa-towers ([1805]) 924 减人口科技在 4.5 / 3.0 / 2.0 三节奏零反转
    for (const [paceMinutes, expectedBase, expectedReduced] of [[4.5, 109, 136], [3, 87, 108], [2, 63, 78]] as const) {
      const geoBase = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [1805],
        steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes },
      });
      const geoRed = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [1805], activeCostTechIds: [924],
        steady: { ...defaultFormationSteadyValues(false), mode: 'pace', paceMinutes },
      });
      expect(geoBase.ok && geoRed.ok).toBe(true);
      if (geoBase.ok && geoRed.ok) {
        expect(geoBase.allocation?.ok ? geoBase.allocation.totalQty : -1).toBe(expectedBase);
        expect(geoRed.allocation?.ok ? geoRed.allocation.totalQty : -1).toBe(expectedReduced);
        expect((geoRed.allocation?.ok ? geoRed.allocation.totalQty : 0) >= (geoBase.allocation?.ok ? geoBase.allocation.totalQty : 0)).toBe(true);
      }
    }

    // 2. R1 P1-1: 葡萄牙 [359, 6] split 空池/无根边界（开环 + 闭环）
    const ptCases = [
      { feit: '5', ships: '0', sv: 99, status: 'ok', theoNull: false },
      { feit: '5', ships: '0', sv: 100, status: 'ok', theoNull: true },
      { feit: '5', ships: '0', sv: 101, status: 'ok', theoNull: true },
      { feit: '9', ships: '0', sv: 20, status: 'ok', theoNull: true },
      { feit: '9', ships: '18', sv: 20, status: 'ok', theoNull: true },
      { feit: '9', ships: '19', sv: 20, status: 'insufficient-army', theoNull: true },
      { feit: '10', ships: '0', sv: 20, status: 'unreachable', theoNull: true },
      { feit: '5', ships: '100', sv: 20, status: 'unreachable', theoNull: true },
    ] as const;
    for (const tc of ptCases) {
      for (const closeFarmReseed of [false, true]) {
        const res = solveFormationImperialSteady({
          ctx: FORMATION_CATALOG, civ: 'Portuguese', refillUnitIds: [359, 6], closeFarmReseed,
          supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: tc.ships, civSpecific: { feitoria: tc.feit } },
          steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: tc.sv },
        });
        expect(res.ok, `pt ${tc.feit}/${tc.ships}/${tc.sv}/${closeFarmReseed}`).toBe(true);
        if (!res.ok) continue;
        expect(res.status, `pt status ${tc.feit}/${tc.ships}/${tc.sv}`).toBe(tc.status);
        expect(res.theoreticalRebuildMinutes === null, `pt theo ${tc.feit}/${tc.ships}/${tc.sv}`).toBe(tc.theoNull);
        if (tc.theoNull) expect(res.queueRows.map((q) => q.count)).toEqual([1, 1]);
        if (res.status === 'ok') {
          expect(res.villagerPopMilli + res.facilityPopMilli + res.fishingShipPopMilli + res.heroPopMilli + res.armyPopUsedMilli + res.unspentPopMilli).toBe(200_000);
        }
      }
    }

    // 3. R1 P1-2: 勃艮第 754 / 越南 629 / 魏 1061 去程同步与 encodeProduction/decodeProduction 无损往返
    const syncCases = [
      { civ: 'Burgundians', units: [569, 6], tech: 754, cs: { vineyards: true } },
      { civ: 'Vietnamese', units: [359, 1129], tech: 629, cs: { paperMoney: true } },
      { civ: 'Wei', units: [441, 6], tech: 1061, cs: { tuntian: true, tuntianSoldiers: '100' } },
    ] as const;
    for (const tc of syncCases) {
      const on = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: tc.civ, refillUnitIds: tc.units,
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: tc.cs },
        steady: defaultFormationSteadyValues(false),
      });
      expect(on.ok, `${tc.civ} on`).toBe(true);
      if (on.ok) {
        expect(on.productionConfig.techs.includes(tc.tech)).toBe(true);
        expect(on.productionTechResolution.defaultStechIds.includes(tc.tech)).toBe(false);
        const decoded = decodeProduction(`?${encodeProduction(on.productionConfig)}`);
        expect(decoded.errors, `${tc.civ} roundtrip`).toEqual([]);
        expect(decoded.config.techs.includes(tc.tech)).toBe(true);
      }
      const off = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: tc.civ, refillUnitIds: tc.units,
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: false },
        steady: defaultFormationSteadyValues(false),
      });
      expect(off.ok && !off.productionConfig.techs.includes(tc.tech)).toBe(true);
    }

    // 4. 圣物 0 / 3 / 20 递减村民 + 无 relicData 静默零贡献 + 闭环农田补种代表值
    expect(validRelicIncomeData(RELIC_INCOME_RAW)).toBe(true);
    const relicData = RELIC_INCOME_RAW as RelicIncomeData;
    const relicVils = (['0', '3', '20'] as const).map((relics) => {
      const r = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [569, 6],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics },
        productionOptions: { relicData },
        steady: defaultFormationSteadyValues(false),
      });
      return r.ok ? r.villagers : -1;
    });
    expect(relicVils[0]! > relicVils[1]! && relicVils[1]! > relicVils[2]!).toBe(true);
    const noRelicData = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [569, 6],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '3' },
      steady: defaultFormationSteadyValues(false),
    });
    expect(noRelicData.ok && noRelicData.villagers === relicVils[0]).toBe(true);

    // 5. C3 双侧等比共缩编（固定 167v113 -> 120v81、实时 156v113 -> 120v87、交换对称、未超限零改动、英雄锁/爪刀/fail-closed）
    const fixedA = [{ unitId: 2581, qty: 112, trainCount: 2 }, { unitId: 359, qty: 55, trainCount: 1 }];
    const fixedB = [{ unitId: 492, qty: 57, trainCount: 1 }, { unitId: 359, qty: 56, trainCount: 1 }];
    const fixedAB = coScaleFormationDuelPair(fixedA, fixedB, 120);
    const fixedBA = coScaleFormationDuelPair(fixedB, fixedA, 120);
    expect(fixedAB.ok && fixedBA.ok).toBe(true);
    if (fixedAB.ok && fixedBA.ok) {
      expect([fixedAB.scaled, fixedAB.a.rows.map((r) => r.scaledQty), fixedAB.b.rows.map((r) => r.scaledQty)]).toEqual([true, [80, 40], [41, 40]]);
      expect(fixedBA.a).toEqual(fixedAB.b);
      expect(fixedBA.b).toEqual(fixedAB.a);
    }
    const liveA = [{ unitId: 2581, qty: 104, trainCount: 2 }, { unitId: 359, qty: 52, trainCount: 1 }];
    const liveAB = coScaleFormationDuelPair(liveA, fixedB, 120);
    expect(liveAB.ok).toBe(true);
    if (liveAB.ok) {
      expect([liveAB.a.scaledTotal, liveAB.b.scaledTotal, liveAB.a.rows.map((r) => r.scaledQty), liveAB.b.rows.map((r) => r.scaledQty)]).toEqual([120, 87, [80, 40], [44, 43]]);
    }
    const unscaled = coScaleFormationDuelPair([{ unitId: 569, qty: 44 }], [{ unitId: 359, qty: 50 }], 120);
    expect(unscaled.ok && !unscaled.scaled && unscaled.a.scaledTotal === 44 && unscaled.b.scaledTotal === 50).toBe(true);
    const heroPair = coScaleFormationDuelPair(
      [{ unitId: 1954, qty: 1, trainLimit: 1 }, { unitId: 2581, qty: 140, trainCount: 2 }],
      [{ unitId: 1126, qty: 100, trainCount: 1 }],
      120,
    );
    expect(heroPair.ok && heroPair.a.rows[0]!.scaledQty === 1 && heroPair.a.rows[1]!.scaledQty === 118 && heroPair.b.rows[0]!.scaledQty === 85).toBe(true);
    expect(coScaleFormationDuelPair([], fixedB, 120).ok).toBe(false);
    expect(coScaleFormationDuelPair(fixedA, fixedB, 0).ok).toBe(false);
    expect(coScaleFormationDuelPair([{ unitId: 1, qty: 1, trainLimit: 2 }], fixedB, 120).ok).toBe(false);
  });

  it('R1 P1 split 溢出减座基线单调护栏与 P2-2 闭环行级 villagersPerArmyPop 一致性', () => {
    const qtyOf = (r: ReturnType<typeof solveFormationImperialSteady>) => (r.ok && r.allocation?.ok ? r.allocation.totalQty : -1);
    const assertConserved = (r: ReturnType<typeof solveFormationImperialSteady>, tag: string) => {
      expect(r.ok && r.status === 'ok', tag).toBe(true);
      if (r.ok) expect(r.villagerPopMilli + r.facilityPopMilli + r.fishingShipPopMilli + r.heroPopMilli + r.armyPopUsedMilli + r.unspentPopMilli, tag).toBe(200_000);
    };

    // 1. 格鲁吉亚 38 船 sv=160：基线减座 [10,15](10兵) -> 开启 924 命中合格常规候选 [9,16](11兵)
    const geoOff = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [359, 441],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: '38' },
      steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: 160 },
    });
    const geoOn = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [359, 441], activeCostTechIds: [924],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: '38' },
      steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: 160 },
    });
    assertConserved(geoOff, 'geoOff'); assertConserved(geoOn, 'geoOn');
    expect(geoOff.ok && [geoOff.queueRows.map((q) => q.count), qtyOf(geoOff)]).toEqual([[10, 15], 10]);
    expect(geoOn.ok && [geoOn.queueRows.map((q) => q.count), qtyOf(geoOn)]).toEqual([[9, 16], 11]);

    // 2. 孟加拉 50 船（双边减座 -> 回退基线 [10,11] 得 23 兵）与 100 船（基线减座 [9,10] 得 6 兵 -> 开启命中合格候选 [10,10] 得 10 兵）
    for (const [ships, sv, walk, farm, baseCounts, baseQty, onCounts, onQty] of [
      ['50', 149, 10, 0, [10, 11], 9, [10, 11], 23],
      ['100', 99, 10, 0, [9, 10], 6, [10, 10], 10],
    ] as const) {
      const bOff = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships, mahayana: false },
        steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: sv, walk, farm, mahayana: false },
      });
      const bOn = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships, mahayana: true },
        steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: sv, walk, farm, mahayana: true },
      });
      assertConserved(bOff, `benOff-${ships}`); assertConserved(bOn, `benOn-${ships}`);
      expect(bOff.ok && [bOff.queueRows.map((q) => q.count), qtyOf(bOff)]).toEqual([baseCounts, baseQty]);
      expect(bOn.ok && [bOn.queueRows.map((q) => q.count), qtyOf(bOn)]).toEqual([onCounts, onQty]);
    }

    // 3. 高渔船占用抽检（20..100 步长 10，目标农人口 = 200 - ships - 2）验证零反转与精确守恒
    for (let ships = 20; ships <= 100; ships += 10) {
      const sv = Math.min(180, Math.max(20, 200 - ships - 2));
      const gOff = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [359, 441],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: String(ships) },
        steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: sv },
      });
      const gOn = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [359, 441], activeCostTechIds: [924],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: String(ships) },
        steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: sv },
      });
      if (gOff.ok && gOn.ok && gOff.status === 'ok' && gOn.status === 'ok') {
        expect(qtyOf(gOn), `geo ships=${ships} sv=${sv}`).toBeGreaterThanOrEqual(qtyOf(gOff));
        assertConserved(gOn, `geo-conserved-${ships}`);
      }
      const mOff = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: String(ships), mahayana: false },
        steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: sv, walk: 10, farm: 0, mahayana: false },
      });
      const mOn = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
        supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, ships: String(ships), mahayana: true },
        steady: { ...defaultFormationSteadyValues(false), mode: 'split', paceMinutes: 3, splitVillagerPop: sv, walk: 10, farm: 0, mahayana: true },
      });
      if (mOff.ok && mOn.ok && mOff.status === 'ok' && mOn.status === 'ok') {
        expect(qtyOf(mOn), `ben ships=${ships} sv=${sv}`).toBeGreaterThanOrEqual(qtyOf(mOff));
        assertConserved(mOn, `ben-conserved-${ships}`);
      }
    }

    // 4. P2-2: 闭环行级 villagersPerArmyPop 计入补种伐木工
    const frOpen = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [569, 6], closeFarmReseed: false,
      steady: defaultFormationSteadyValues(false),
    });
    const frClosed = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [569, 6], closeFarmReseed: true,
      steady: defaultFormationSteadyValues(false),
    });
    expect(frOpen.ok && frClosed.ok && frClosed.farmReseedClosed && frClosed.farmReseed.kind === 'ok').toBe(true);
    if (frOpen.ok && frClosed.ok && frClosed.farmReseed.kind === 'ok') {
      const openPal = frOpen.rows[0]!.villagersPerArmyPop;
      const closedPal = frClosed.rows[0]!.villagersPerArmyPop;
      const woodIncome = frClosed.productionResult.resources.find((r) => r.key === 'Wood')!.income;
      const expectedDelta = (60 * frClosed.farmReseed.farmWoodCost) / (frClosed.farmReseed.foodPerFarm * woodIncome);
      expect(closedPal).toBeGreaterThan(openPal);
      expect(Math.abs(closedPal - openPal - expectedDelta)).toBeLessThan(1e-9);
      expect(closedPal).toBeCloseTo(5.113827, 5);
    }
  });

  it('issue 2621: 哥特 210 人口（18 组+sv=190）与玛雅 ×1.15 农田补种（632.5 粮/田）', () => {
    const resList = [
      ['Goths', [761, 359], [16], 190, 210_000, 196, 14_000] as const,
    ];
    for (const [civ, units, unlocks, sv, cap, vil, rem] of resList) {
      expect([resolveImperialSteadyPopCapMilli(civ), resolveImperialSteadyMaxSplit(civ)]).toEqual([cap, sv]);
      const r = solveFormationImperialSteady({ ctx: FORMATION_CATALOG, civ, refillUnitIds: units, activePaidUnlockIds: unlocks, steady: { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: sv } });
      expect(r.ok && [r.popCapMilli, r.villagers, r.remainingPopMilli]).toEqual([cap, vil, rem]);
    }
    const gDef = solveFormationImperialSteady({ ctx: FORMATION_CATALOG, civ: 'Goths', refillUnitIds: [761, 359], activePaidUnlockIds: [16], steady: defaultFormationSteadyValues(false) });
    expect(gDef.ok && [gDef.villagers, gDef.remainingPopMilli, gDef.queueRows.map((q) => q.count)]).toEqual([92, 118_000, [2, 2]]);
    for (const [units, paceMinutes, vil, reseedVil] of [
      [[492, 752], 4.5, 78, 1], [[492, 752], 3, 96, 2], [[492, 752], 2, 112, 2],
      [[763, 359], 4.5, 78, 2], [[763, 359], 3, 99, 2], [[763, 359], 2, 115, 3],
      [[359, 6], 4.5, 71, 3], [[359, 6], 3, 87, 4], [[359, 6], 2, 102, 5],
    ] as const) {
      const r = solveFormationImperialSteady({ ctx: FORMATION_CATALOG, civ: 'Mayans', refillUnitIds: units, closeFarmReseed: true, steady: { ...defaultFormationSteadyValues(false), paceMinutes } });
      expect(r.ok && r.status === 'ok' && r.farmReseed.kind === 'ok' && r.farmReseed.foodPerFarm === 632.5 && r.farmReseed.mayanDatNote, `${units}-${paceMinutes}`).toBe(true);
      if (r.ok) expect([r.villagers, r.reseedVillagersApplied, r.villagerPopMilli + r.armyPopUsedMilli + r.unspentPopMilli]).toEqual([vil, reseedVil, 200_000]);
    }
  });
});
