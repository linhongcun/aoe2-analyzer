import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import { scaleFormationDuelRows } from '../../src/domain/formationDuelScale';
import { solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import { parseFormationsQuery } from '../../src/domain/formationRoute';
import { parseFormationSteadyParams } from '../../src/domain/formationSteadyRoute';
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
  it('全库 56 国 288 套帝王搭配在三节奏与农军比下守恒且满足单调性', () => {
    let checked = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age !== 4) continue;
        const groups = route.units.choices?.length ? route.units.choices : [[]];
        for (const group of groups) {
          const allUnits = [...new Set([...route.units.core, ...group])];
          const heroIds = allUnits.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit !== undefined);
          const refillIds = allUnits.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit === undefined);
          const baseEval = evaluateFormationBatch({ civ: entry.civ, age: 4, effectiveOurUnits: allUnits, catalog: FORMATION_CATALOG, batchRoleOverrides: route.batchRoleOverrides });
          const unlockIds = baseEval.requiredUnlocks.map((u) => u.techId);
          const paceResults = ([4.5, 3, 2] as const).map((paceMinutes) => solveFormationImperialSteady({
            ctx: FORMATION_CATALOG,
            civ: entry.civ,
            refillUnitIds: refillIds,
            heroUnitIds: heroIds,
            activePaidUnlockIds: unlockIds,
            roleOverrides: route.batchRoleOverrides,
            steady: { mode: 'pace', paceMinutes, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false },
          }));
          for (const res of paceResults) {
            expect(res.ok, `${entry.civ}/${route.id}`).toBe(true);
            if (!res.ok) continue;
            expect(res.villagerPopMilli + res.heroPopMilli + res.armyPopUsedMilli + res.unspentPopMilli).toBe(200_000);
            expect(res.remainingPopMilli).toBeGreaterThanOrEqual(0);
            if (res.actualRebuildMinutes !== null) expect(Number.isFinite(res.actualRebuildMinutes)).toBe(true);
            if (entry.civ === 'Khitans' && res.productionResult.resources.find((r) => r.key === 'Food')!.spend > 0) expect(res.farmReseed.kind).toBe('unmodeled-khitans');
            if (entry.civ === 'Mayans' && res.productionResult.resources.find((r) => r.key === 'Food')!.spend > 0) expect(res.farmReseed.kind).toBe('unmodeled-pending');
            if (entry.civ === 'Poles' && res.farmReseed.kind === 'ok') expect(res.farmReseed.polishNote).toBe(true);
            if (entry.civ === 'Teutons' && res.farmReseed.kind === 'ok') expect(res.farmReseed.farmWoodCost).toBe(36);
          }
          if (paceResults[0]!.ok && paceResults[1]!.ok && paceResults[2]!.ok) {
            expect(paceResults[2]!.villagerPopMilli >= paceResults[0]!.villagerPopMilli - 5000 || paceResults[2]!.rows.every((r) => r.maxQty !== null)).toBe(true);
          }
          checked += 1;
        }
      }
    }
    expect(checked).toBe(288);
  }, 60_000);

  it('代表数值、纯攻城封顶、Pattern B 英雄隔离、大乘与 924 隔离', () => {
    const fr = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [569, 6],
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false },
    });
    expect(fr.ok && fr.status === 'ok').toBe(true);
    if (fr.ok) {
      expect([fr.villagers, fr.remainingPopMilli, fr.rows.map((r) => r.count)]).toEqual([104, 96_000, [4, 4]]);
      expect(fr.farmReseed.kind === 'ok' ? fr.farmReseed.villagers : -1).toBe(5);
    }

    const frSiege = ([4.5, 3, 2] as const).map((paceMinutes) => solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Franks', refillUnitIds: [331, 542],
      steady: { mode: 'pace', paceMinutes, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false },
    }));
    for (const r of frSiege) {
      expect(r.ok && r.status === 'ok').toBe(true);
      if (r.ok) expect(r.armyPopUsedMilli).toBe(21_000);
    }

    const benOn = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, mahayana: true, requiresQueue: false },
    });
    const benOff = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: [359, 6],
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, mahayana: false, requiresQueue: false },
    });
    expect(benOn.ok && benOff.ok).toBe(true);
    if (benOn.ok && benOff.ok) {
      expect([benOn.villagers, benOn.villagerPopMilli, benOn.remainingPopMilli]).toEqual([87, 78_300, 121_700]);
      expect([benOff.villagers, benOff.villagerPopMilli, benOff.remainingPopMilli]).toEqual([87, 87_000, 113_000]);
    }

    const geo = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Georgians', refillUnitIds: [441, 474], activeCostTechIds: [924],
      steady: { mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true },
      manualQueueRows: [{ unit: 441, building: 101, count: 5 }, { unit: 474, building: 87, count: 5 }],
    });
    expect(geo.ok && geo.status === 'ok').toBe(true);
    if (geo.ok) {
      expect([geo.villagers, geo.armyPopUsedMilli, geo.unspentPopMilli, geo.productionConfig.techs.includes(924)]).toEqual([90, 109_600, 400, false]);
    }

    const weiMixed = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Wei', heroUnitIds: [1954], refillUnitIds: [359],
      steady: { mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true },
      manualQueueRows: [{ unit: 359, building: 12, count: 5 }],
    });
    expect(weiMixed.ok && weiMixed.status === 'ok' && weiMixed.heroPopMilli === 1000).toBe(true);

    const weiPure = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Wei', heroUnitIds: [1954], refillUnitIds: [],
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false },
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
      steadyQuery: { kind: 'valid', values: { mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true } },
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
      batchQuery: { kind: 'valid', values: { total: 70, hasExplicitTotal: true, unlockTechIds: [], costTechIds: [] } },
      queueQuery: { kind: 'explicit', rows: [{ unit: 569, building: 101, count: 100 }, { unit: 6, building: 87, count: 100 }] },
      steadyQuery: { kind: 'valid', values: { mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true } },
    });
    expect(frManual.evaluation.total).toBe(70);
    expect(frManual.evaluation.rows?.length).toBe(2);
    expect(frManual.trainTotal.href).toBeTruthy();

    const perRoute = civFormationContent.find((c) => c.civ === 'Persians')!.routes.find((r) => r.id === 'persians-halberdier-crossbow-zero-gold')!;
    const perBlocked = projectFormationBatch({
      civ: 'Persians',
      route: perRoute,
      effectiveUnitIds: [359, 24],
      activePick: '',
      catalog: FORMATION_CATALOG,
      queueQuery: { kind: 'explicit', rows: [{ unit: 359, building: 12, count: 13 }, { unit: 24, building: 87, count: 14 }] },
      steadyQuery: { kind: 'valid', values: { mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true } },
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
      batchQuery: { kind: 'valid', values: { total: 150, hasExplicitTotal: true, unlockTechIds: [], costTechIds: [] } },
      steadyQuery: { kind: 'valid', values: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false } },
    });
    expect(tupiManual.duel.duelOverCapNotice).toContain('手动本批');
  });

  it('纯展示格式函数与差异去重边界（亚分钟、进位、整分、整数、非整人口、去负零与补种边界）', () => {
    expect([
      fmtDurationSec(null),
      fmtDurationSec(undefined),
      fmtDurationSec(0.5),
      fmtDurationSec(59.6 / 60),
      fmtDurationSec(2),
      fmtDurationSec(3.308),
      fmtDurationSec(4.5),
      fmtDurationSec(5.1),
    ]).toEqual(['', '', '30 秒', '1 分', '2 分', '3 分 18 秒', '4 分 30 秒', '5 分 6 秒']);

    expect([fmtInt(1256.487), fmtInt(-0.1), fmtOneDec(14.896), fmtOneDec(-0.02), fmtOneDec(67.0)]).toEqual([
      '1,256', '0', '14.9', '0', '67',
    ]);
    expect([fmtPopMilli(96_000), fmtPopMilli(78_300), fmtPopMilli(108_000), fmtPopMilli(-0)]).toEqual([
      '96', '78.3', '108', '0',
    ]);
    expect([fmtSignedPp(-0.02), fmtSignedPp(0), fmtSignedPp(-0.4), fmtSignedPp(1.25)]).toEqual([
      '0 pp', '0 pp', '−0.4 pp', '+1.3 pp',
    ]);
    expect([
      formatSteadyModeBadge({ mode: 'pace', paceMinutes: 4.5, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false }),
      formatSteadyModeBadge({ mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false }),
      formatSteadyModeBadge({ mode: 'pace', paceMinutes: 2, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false }),
      formatSteadyModeBadge({ mode: 'split', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false }),
      formatSteadyModeBadge({ mode: 'bldg', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: true }),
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
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false },
    });
    expect(fr.ok).toBe(true);
    if (fr.ok) {
      expect(isImperialBudgetSameAsSteady(96, fr)).toBe(true);
      expect(isImperialBudgetSameAsSteady(70, fr)).toBe(false);
      expect(formatSteadyReseedNotice(fr)).toEqual({
        primary: '与持续生产一致，不含农田补种。',
        detail: '补种另需约 5 名伐木工，预留后余军少 5 人口。',
      });
    }
    const benRoute = civFormationContent.find((c) => c.civ === 'Bengalis')!.routes.find((r) => r.id === 'bengalis-elephant-elephant-archer')!;
    const benUnits = [...benRoute.units.core, ...(benRoute.units.choices?.[0] ?? [])];
    const ben = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Bengalis', refillUnitIds: benUnits,
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, mahayana: true, requiresQueue: false },
    });
    expect(ben.ok).toBe(true);
    if (ben.ok) {
      expect(isImperialBudgetSameAsSteady(66, ben)).toBe(false);
      expect(isImperialBudgetSameAsSteady(65.9, ben)).toBe(true);
    }
    const khi = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Khitans', refillUnitIds: [569, 6],
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false },
    });
    if (khi.ok) {
      expect(formatSteadyReseedNotice(khi)?.detail).toBe('牧场取代农田，暂不估算农田补种木耗。');
    }
    const pol = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG, civ: 'Poles', refillUnitIds: [569, 6],
      steady: { mode: 'pace', paceMinutes: 3, splitVillagerPop: 100, sites: [], walk: 3, farm: 1, requiresQueue: false },
    });
    if (pol.ok && pol.farmReseed.kind === 'ok') {
      expect(formatSteadyReseedNotice(pol)?.detail).toContain('未计入大庄园即时收获。');
    }
  });
});
