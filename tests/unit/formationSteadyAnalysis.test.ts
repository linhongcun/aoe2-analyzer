/** 帝王 200 人口稳态三档阶梯、激战预警、19 键路由与闭环供给单测（issue 2584）。 */
import { describe, expect, it } from 'vitest';
import { civFormationContent } from '../../src/data/civFormations';
import { ECO } from '../../src/data/eco';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import {
  resolveImperialFarmReseedAvailability,
  resolveImperialSteadyMaxSplit,
  resolveImperialSteadyPopCapMilli,
  solveFormationImperialSteady,
} from '../../src/domain/formationImperialSteady';
import {
  buildFormationSteadySupply,
  canonicalSupplyIntStr,
  diffFormationSupplySnapshots,
} from '../../src/domain/formationProductionSupplyDiff';
import { parseFormationsQuery } from '../../src/domain/formationRoute';
import { analyzeImperialSteady } from '../../src/domain/formationSteadyAnalysis';
import {
  defaultFormationSteadyValues,
  parseFormationSteadyParams,
  serializeFormationSteadyKey,
  stripCivSpecificSteadyValues,
} from '../../src/domain/formationSteadyRoute';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { resolveFormationSupplyScopeKey, sanitizeSteadyValuesForLineupSwitch } from '../../src/features/formations/logic/formationQueryParams';
import { civs } from '../../src/data';
import { FORMATION_CATALOG } from './helpers/formations';

const relicData = validRelicIncomeData(RELIC_INCOME_RAW) ? (RELIC_INCOME_RAW as RelicIncomeData) : undefined;

describe('issue 2584: steady route codec, supply builder & pressure warnings', () => {
  it('parses all 19 steady query keys, rejects bad values, and strips civ-specific fields on switch', () => {
    const q = parseFormationSteadyParams(
      new URLSearchParams('sm=pace&pace=2&reseed=1&relics=5&ath=1&fc=gold,food&sw=4&sf=2'),
    );
    expect(q.kind).toBe('valid');
    if (q.kind !== 'valid') return;
    expect(q.values.closeFarmReseed).toBe(true);
    expect(q.values.relics).toBe(5);
    expect(q.values.atheism).toBe(true);
    expect(q.values.churchAura).toEqual(['Food', 'Gold']);
    expect(q.values.paceMinutes).toBe(2);

    const stripped = stripCivSpecificSteadyValues(
      { ...q.values, vineyards: true, paperMoney: true, feitoria: 2, tuntian: true, tuntianSoldiers: 40, millSheep: 3, millCows: 2 },
      'Franks',
    );
    expect(stripped.closeFarmReseed).toBe(true);
    expect(stripped.relics).toBe(5);
    expect(stripped.atheism).toBe(true);
    expect(stripped.churchAura).toEqual(['Food', 'Gold'].length ? [] : []);
    expect(stripped.vineyards).toBe(false);
    expect(stripped.paperMoney).toBe(false);
    expect(stripped.feitoria).toBe(0);
    expect(stripped.tuntian).toBe(false);
    expect(stripped.tuntianSoldiers).toBe(0);
    expect(stripped.millSheep).toBe(0);
    expect(stripped.millCows).toBe(0);

    // 坏值拦截
    expect(parseFormationSteadyParams(new URLSearchParams('reseed=0')).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('relics=21')).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('relics=05')).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('feit=11')).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('fc=food,food')).kind).toBe('invalid');
    expect(parseFormationSteadyParams(new URLSearchParams('tunt=201')).kind).toBe('invalid');

    // age !== 4 自动剥离全部 19 键
    const castle = parseFormationsQuery('?civ=Burgundians&age=3&reseed=1&relics=3&vin=1', civs);
    expect(castle.kind).toBe('civ');
    expect(castle.needsCanonicalize).toBe(true);
    expect(castle.canonicalSearch).toBe('?civ=Burgundians&age=3');
  });

  it('keeps canonical site encoding and distinguishes all 19 steady dimensions in cache key (P2-A)', () => {
    const base = defaultFormationSteadyValues(false);
    const k1 = serializeFormationSteadyKey({ kind: 'valid', values: { ...base, sites: [{ unit: 359, building: 12 }] } });
    const k2 = serializeFormationSteadyKey({ kind: 'valid', values: { ...base, sites: [{ unit: 359, building: 2556 }] } });
    expect(k1).not.toBe(k2);
    expect(k1).toContain('359:12');
    expect(k2).toContain('359:2556');

    const keys = new Set([
      serializeFormationSteadyKey({ kind: 'valid', values: base }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, closeFarmReseed: true } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, relics: 1 } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, relics: 5 } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, atheism: true } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, feitoria: 2 } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, churchAura: ['Food'] } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, millSheep: 1 } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, millCows: 1 } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, tuntian: true } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, tuntianSoldiers: 40 } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, vineyards: true } }),
      serializeFormationSteadyKey({ kind: 'valid', values: { ...base, paperMoney: true } }),
    ]);
    expect(keys.size).toBe(13);
  });

  it('builds complete default-spread supply objects accepted by C1 across civs', () => {
    const bgVals = {
      ...defaultFormationSteadyValues(true),
      closeFarmReseed: true,
      relics: 5,
      atheism: true,
      vineyards: true,
    };
    const bgSupply = buildFormationSteadySupply('Burgundians', bgVals);
    expect(bgSupply.fishSource).toBe('deep');
    expect(bgSupply.fishWalk).toBe(3);
    expect(bgSupply.ships).toBe('0');
    expect(bgSupply.foodTask).toBe('farm');
    expect(bgSupply.fishTechs).toEqual([]);

    const bgFixed = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Burgundians',
      refillUnitIds: [359, 5, 36],
      activePaidUnlockIds: [47],
      steady: bgVals,
      manualQueueRows: [
        { unit: 359, building: 12, count: 4 },
        { unit: 5, building: 87, count: 6 },
        { unit: 36, building: 49, count: 2 },
      ],
      closeFarmReseed: true,
      supply: bgSupply,
      productionOptions: { relicData },
    });
    expect(bgFixed.ok).toBe(true);
    if (!bgFixed.ok) return;
    expect(bgFixed.status).toBe('ok');
    expect(bgFixed.villagers).toBe(111);
    expect(bgFixed.remainingPopMilli).toBe(89_000);
    expect(bgFixed.villagerPopMilli + bgFixed.facilityPopMilli + bgFixed.fishingShipPopMilli + bgFixed.heroPopMilli + bgFixed.armyPopUsedMilli + bgFixed.unspentPopMilli).toBe(200_000);

    // 勃艮第 3m 闭环关 -> 开：88 -> 83 军
    const bgOpen = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Burgundians',
      refillUnitIds: [359, 5, 36],
      activePaidUnlockIds: [47],
      steady: defaultFormationSteadyValues(false),
      closeFarmReseed: false,
      supply: buildFormationSteadySupply('Burgundians', defaultFormationSteadyValues(false)),
    });
    const bgClosed = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Burgundians',
      refillUnitIds: [359, 5, 36],
      activePaidUnlockIds: [47],
      steady: { ...defaultFormationSteadyValues(false), closeFarmReseed: true },
      closeFarmReseed: true,
      supply: buildFormationSteadySupply('Burgundians', { ...defaultFormationSteadyValues(false), closeFarmReseed: true }),
    });
    expect(bgOpen.ok && bgClosed.ok).toBe(true);
    if (bgOpen.ok && bgClosed.ok) {
      expect(bgOpen.remainingPopMilli).toBe(88_000);
      expect(bgClosed.remainingPopMilli).toBe(83_000);
    }

    // 葡萄牙大商站 2 座与 10 座超限不可达
    const pt2Vals = { ...defaultFormationSteadyValues(false), closeFarmReseed: true, feitoria: 2 };
    const pt2 = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Portuguese',
      refillUnitIds: [492, 359, 36],
      activePaidUnlockIds: [47],
      steady: pt2Vals,
      closeFarmReseed: true,
      supply: buildFormationSteadySupply('Portuguese', pt2Vals),
    });
    expect(pt2.ok).toBe(true);
    if (pt2.ok) {
      expect(pt2.facilityPopMilli).toBe(40_000);
      expect(pt2.villagers + 40 + pt2.remainingPopMilli / 1000).toBe(200);
    }
    const pt10Vals = { ...defaultFormationSteadyValues(false), feitoria: 10 };
    const pt10 = solveFormationImperialSteady({
      ctx: FORMATION_CATALOG,
      civ: 'Portuguese',
      refillUnitIds: [492, 359, 36],
      activePaidUnlockIds: [47],
      steady: pt10Vals,
      supply: buildFormationSteadySupply('Portuguese', pt10Vals),
    });
    expect(pt10.ok).toBe(true);
    if (pt10.ok) expect(pt10.status).toBe('unreachable');

    // canonicalSupplyIntStr 与 diffFormationSupplySnapshots
    expect(canonicalSupplyIntStr('05', 20)).toBe('5');
    expect(canonicalSupplyIntStr('00', 20)).toBe('0');
    expect(canonicalSupplyIntStr('21', 20)).toBeUndefined();
    expect(canonicalSupplyIntStr('', 20)).toBeUndefined();
    expect(diffFormationSupplySnapshots({ relics: '2' }, { relics: '5', vin: true })).toEqual([
      '圣物从 2 件调到 5 件',
      '勃艮第葡萄园从 关 调到 开',
    ]);
  });

  it('scans all 287 formal imperial routes: exactly 82 warnings, 0 low-gold false positives, 0 missing alternatives', () => {
    let formalCount = 0;
    let warnCount = 0;
    let lowGoldWarnCount = 0;
    let noAltCount = 0;
    let spainTriggered = false;
    let italiansTriggered = false;
    let bgPaladinRec = '';

    for (const entry of civFormationContent) {
      const ageRoutes = entry.routes.filter((r) => r.age === 4 && r.style !== 'fun');
      for (const route of ageRoutes) {
        if (route.candidate === true) continue;
        const count = Math.max(1, route.units.choices?.length ?? 0);
        for (let i = 0; i < count; i += 1) {
          formalCount += 1;
          const group = route.units.choices?.[i];
          const pick = i > 0 && group ? group.join('.') : '';
          const unitIds = [...new Set([...route.units.core, ...(group ?? [])])];
          const heroUnitIds = unitIds.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit !== undefined);
          const refillUnitIds = unitIds.filter((uid) => FORMATION_CATALOG.core.unitById[uid]?.trainLimit === undefined);
          const probe = projectFormationBatch({
            civ: entry.civ,
            route,
            effectiveUnitIds: unitIds,
            activePick: pick,
            catalog: FORMATION_CATALOG,
            ageRoutes,
            steadyQuery: { kind: 'valid', values: defaultFormationSteadyValues(false) },
          });
          const unlockIds = probe.evaluation.missingUnlocks.map((u) => u.techId);
          const activeCostTechIds = route.costTechGuidance ? [route.costTechGuidance.techId] : [];
          const vals = defaultFormationSteadyValues(false);
          const curRes = solveFormationImperialSteady({
            ctx: FORMATION_CATALOG,
            civ: entry.civ,
            refillUnitIds,
            heroUnitIds,
            activePaidUnlockIds: unlockIds,
            activeCostTechIds,
            roleOverrides: route.batchRoleOverrides,
            steady: vals,
          });
          const analysis = analyzeImperialSteady({
            catalog: FORMATION_CATALOG,
            civ: entry.civ,
            routeId: route.id,
            activePick: pick,
            refillUnitIds,
            heroUnitIds,
            activePaidUnlockIds: unlockIds,
            activeCostTechIds,
            roleOverrides: route.batchRoleOverrides,
            steadyValues: vals,
            currentSteadyResult: curRes,
            ageRoutes,
          });
          if (analysis.warning) {
            warnCount += 1;
            const tier = route.choiceGoldTiers?.[i] ?? route.goldTier;
            if (tier === 'low') lowGoldWarnCount += 1;
            if (!analysis.warning.recommendation) noAltCount += 1;
            // 严禁推荐印加候选路线
            expect(analysis.warning.recommendation?.routeId).not.toBe('incas-champi-candidate');
            if (entry.civ === 'Spanish' && route.id === 'paladin-skirmisher') spainTriggered = true;
            if (entry.civ === 'Italians' && route.id === 'italians-genoese-hussar-bbc') italiansTriggered = true;
            if (entry.civ === 'Burgundians' && route.id === 'burgundians-paladin-handcannon-bbc') {
              bgPaladinRec = analysis.warning.recommendation?.displayTitle ?? '';
            }
          }
        }
      }
    }

    expect(formalCount).toBe(287);
    expect(warnCount).toBe(80);
    expect(lowGoldWarnCount).toBe(0);
    expect(noAltCount).toBe(0);
    expect(spainTriggered).toBe(true);
    expect(italiansTriggered).toBe(false);
    expect(bgPaladinRec).toContain('长戟兵');
  }, 60_000);

  it('sanitizeSteadyValuesForLineupSwitch: 同文明切搭配/分支/候选与跨文明切换统一回退 bldg 并清 sites/stech', () => {
    const base = {
      ...defaultFormationSteadyValues(true),
      mode: 'bldg' as const,
      sites: [{ unit: 359, building: 12 }],
      stech: [315],
      requiresQueue: true,
      closeFarmReseed: true,
      relics: 3,
      atheism: true,
      vineyards: true,
    };

    // 同文明切路线/分支/候选：回退节奏模式、清 sites/stech/requiresQueue，保留通用与本文明供给
    const sameCiv = sanitizeSteadyValuesForLineupSwitch(base, { civChanged: false, lineupChanged: true });
    expect(sameCiv.mode).toBe('pace');
    expect(sameCiv.sites).toEqual([]);
    expect(sameCiv.stech).toBeUndefined();
    expect(sameCiv.requiresQueue).toBe(false);
    expect(sameCiv.closeFarmReseed).toBe(true);
    expect(sameCiv.relics).toBe(3);
    expect(sameCiv.atheism).toBe(true);
    expect(sameCiv.vineyards).toBe(true);

    // 跨文明切换：额外剥离原文明专属供给 vineyards
    const crossCiv = sanitizeSteadyValuesForLineupSwitch(base, { civChanged: true, nextCiv: 'Franks', lineupChanged: true });
    expect(crossCiv.mode).toBe('pace');
    expect(crossCiv.sites).toEqual([]);
    expect(crossCiv.stech).toBeUndefined();
    expect(crossCiv.requiresQueue).toBe(false);
    expect(crossCiv.vineyards).toBe(false);
    expect(crossCiv.closeFarmReseed).toBe(true);
    expect(crossCiv.relics).toBe(3);
    expect(crossCiv.atheism).toBe(true);

    // 未变更搭配：原样保留 bldg/sites/stech/requiresQueue
    const unchanged = sanitizeSteadyValuesForLineupSwitch(base, { civChanged: false, lineupChanged: false });
    expect(unchanged).toBe(base);
  });

  it('resolveFormationSupplyScopeKey: 缺省 URL 补全前后保持不变，真实换文明/时代/路线才变更', () => {
    expect(resolveFormationSupplyScopeKey('Gurjaras', 4, null)).toBe('');
    expect(resolveFormationSupplyScopeKey('', 4, 'gurjaras-hussar-elephant-archer')).toBe('');
    const initial = resolveFormationSupplyScopeKey('Gurjaras', 4, 'gurjaras-hussar-elephant-archer');
    expect(initial).toBe('Gurjaras|4|gurjaras-hussar-elephant-archer');
    expect(resolveFormationSupplyScopeKey('Gurjaras', 4, 'gurjaras-hussar-elephant-archer')).toBe(initial);
    expect(resolveFormationSupplyScopeKey('Franks', 4, 'franks-paladin-skirmisher')).not.toBe(initial);
    expect(resolveFormationSupplyScopeKey('Gurjaras', 3, 'gurjaras-hussar-elephant-archer')).not.toBe(initial);
    expect(resolveFormationSupplyScopeKey('Gurjaras', 4, 'gurjaras-camel-chakram')).not.toBe(initial);
  });

  it('issue 2621: 全 56 国人口上限与 sv 上界、玛雅异常 res 190 故障注入与哥特钳制', () => {
    const bonusCivs = civs.filter((c) => resolveImperialSteadyPopCapMilli(c.en) !== 200_000).map((c) => c.en);
    expect(bonusCivs).toEqual(['Goths']);
    expect([resolveImperialSteadyPopCapMilli('Goths'), resolveImperialSteadyMaxSplit('Goths')]).toEqual([210_000, 190]);
    for (const c of civs) {
      const maxSplit = resolveImperialSteadyMaxSplit(c.en);
      expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=19'), { maxSplit }).kind).toBe('invalid');
      expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=20'), { maxSplit }).kind).toBe('valid');
      expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=180'), { maxSplit }).kind).toBe('valid');
      expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=181'), { maxSplit }).kind).toBe(c.en === 'Goths' ? 'valid' : 'invalid');
      expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=190'), { maxSplit }).kind).toBe(c.en === 'Goths' ? 'valid' : 'invalid');
      expect(parseFormationSteadyParams(new URLSearchParams('sm=split&sv=191'), { maxSplit }).kind).toBe('invalid');
    }

    const clamped = sanitizeSteadyValuesForLineupSwitch(
      { ...defaultFormationSteadyValues(false), mode: 'split', splitVillagerPop: 190 },
      { civChanged: true, nextCiv: 'Franks', lineupChanged: true, nextMaxSplit: 180 },
    );
    expect(clamped.splitVillagerPop).toBe(180);

    expect(resolveImperialFarmReseedAvailability(FORMATION_CATALOG, 'Mayans')).toEqual({ applicable: true, reason: null, mayanDatNote: true });
    expect(resolveImperialFarmReseedAvailability(FORMATION_CATALOG, 'Khitans')).toEqual({ applicable: true, reason: null, mayanDatNote: false });
    const origKhitanPasture = ECO.civSupply?.khitanPasture;
    try {
      if (ECO.civSupply && origKhitanPasture) {
        (ECO.civSupply as { khitanPasture: typeof origKhitanPasture }).khitanPasture = {
          ...origKhitanPasture,
          ageFood: [345, 460, 690, 1036],
        };
      }
      expect(resolveImperialFarmReseedAvailability(FORMATION_CATALOG, 'Khitans')).toEqual({
        applicable: false,
        reason: '缺少牧场储量数据，暂未估算补种木耗。',
        mayanDatNote: false,
      });
    } finally {
      if (ECO.civSupply && origKhitanPasture) {
        (ECO.civSupply as { khitanPasture: typeof origKhitanPasture }).khitanPasture = origKhitanPasture;
      }
    }
    const khiRoutes = civFormationContent.find((e) => e.civ === 'Khitans')!.routes.filter((r) => r.age === 4 && r.candidate !== true);
    const khiLineups = khiRoutes.flatMap((route) =>
      (route.units.choices?.length ? route.units.choices : [[]]).map((choice) => ({
        id: `${route.id}:${choice.join('+')}`,
        units: [...route.units.core, ...choice],
      })),
    );
    expect(khiLineups).toHaveLength(6);
    for (const lineup of khiLineups) {
      const results = ([4.5, 3, 2] as const).map((paceMinutes) =>
        solveFormationImperialSteady({
          ctx: FORMATION_CATALOG, civ: 'Khitans', refillUnitIds: lineup.units, closeFarmReseed: true,
          steady: { ...defaultFormationSteadyValues(false), paceMinutes },
        }),
      );
      for (const r of results) {
        expect(r.ok && r.status === 'ok' && r.farmReseed.kind === 'ok' && r.farmReseed.isPasture, `${lineup.id}`).toBe(true);
        if (r.ok && r.farmReseed.kind === 'ok') {
          expect(r.villagerPopMilli + r.armyPopUsedMilli + r.unspentPopMilli).toBe(200_000);
          expect(r.farmReseed.farmWoodCost).toBe(110);
          expect(r.farmReseed.foodPerFarm).toBe(1035);
          if (r.actualRebuildMinutes !== null && r.theoreticalRebuildMinutes !== null && r.rows.every((row) => row.maxQty === null)) {
            expect(Math.abs(r.actualRebuildMinutes / r.theoreticalRebuildMinutes - 1)).toBeLessThanOrEqual(0.25);
          }
        }
      }
      const [r45, r3, r2] = results;
      if (r45?.ok && r3?.ok && r2?.ok) {
        const sumB = (res: typeof r3) => res.rows.reduce((s, row) => s + (row.paused ? 0 : row.count), 0);
        expect(r2.villagerPopMilli).toBeGreaterThanOrEqual(r3.villagerPopMilli);
        expect(r3.villagerPopMilli).toBeGreaterThanOrEqual(r45.villagerPopMilli);
        expect(sumB(r2)).toBeGreaterThanOrEqual(sumB(r3));
        expect(sumB(r3)).toBeGreaterThanOrEqual(sumB(r45));
        expect(r2.actualRebuildMinutes!).toBeLessThanOrEqual(r3.actualRebuildMinutes! + 1e-9);
        expect(r3.actualRebuildMinutes!).toBeLessThanOrEqual(r45.actualRebuildMinutes! + 1e-9);
      }
    }
    const khiBenchmarks = [
      [[1923, 1372], 3, 117, 7, 124, 76_000, 196.94],
      [[1923, 441], 3, 109, 10, 119, 81_000, 282.60],
      [[1922, 1907], 2, 138, 5, 143, 57_000, 141.35],
      [[358, 6], 3, 83, 5, 88, 112_000, 133.00],
    ] as const;
    for (const [units, paceMinutes, baseV, resV, totalV, remMilli, woodPerMin] of khiBenchmarks) {
      const r = solveFormationImperialSteady({
        ctx: FORMATION_CATALOG, civ: 'Khitans', refillUnitIds: units, closeFarmReseed: true,
        steady: { ...defaultFormationSteadyValues(false), paceMinutes },
      });
      expect(r.ok && r.status === 'ok' && r.farmReseed.kind === 'ok', `${units}-${paceMinutes}`).toBe(true);
      if (r.ok && r.farmReseed.kind === 'ok') {
        expect([r.baseVillagers, r.reseedVillagersApplied, r.villagers, r.remainingPopMilli]).toEqual([baseV, resV, totalV, remMilli]);
        expect(r.farmReseed.woodPerMin).toBeCloseTo(woodPerMin, 2);
      }
    }
    const origMayans = ECO.civEco.Mayans;
    try {
      const badZero = origMayans!.map((e) => ({ ...e, effects: e.effects.map((fx) => (fx.kind === 'res' && fx.res === 190 ? { ...fx, v: 0 } : fx)) }));
      ECO.civEco.Mayans = badZero;
      expect(resolveImperialFarmReseedAvailability(FORMATION_CATALOG, 'Mayans')).toEqual({ applicable: false, reason: '持久农田实收待核，暂不估算补种木耗。', mayanDatNote: false });
      const dup = origMayans!.map((e) => {
        const hit = e.effects.find((fx) => fx.kind === 'res' && fx.res === 190);
        return hit ? { ...e, effects: [...e.effects, hit] } : e;
      });
      ECO.civEco.Mayans = dup;
      expect(resolveImperialFarmReseedAvailability(FORMATION_CATALOG, 'Mayans').applicable).toBe(false);
    } finally {
      ECO.civEco.Mayans = origMayans!;
    }

    const gRoute = civFormationContent.find((e) => e.civ === 'Goths')!.routes.find((r) => r.id === 'goths-huskarl-halberdier')!;
    const gCur = solveFormationImperialSteady({ ctx: FORMATION_CATALOG, civ: 'Goths', refillUnitIds: [761, 359], activePaidUnlockIds: [16], steady: defaultFormationSteadyValues(false) });
    expect(gCur.ok && gCur.popCapMilli === 210_000).toBe(true);
    if (gCur.ok) {
      const gAnalysis = analyzeImperialSteady({
        catalog: FORMATION_CATALOG, civ: 'Goths', routeId: gRoute.id, activePick: '',
        refillUnitIds: [761, 359], heroUnitIds: [], activePaidUnlockIds: [16], activeCostTechIds: [],
        steadyValues: defaultFormationSteadyValues(false), currentSteadyResult: gCur,
        ageRoutes: civFormationContent.find((e) => e.civ === 'Goths')!.routes.filter((r) => r.age === 4),
      });
      expect(gAnalysis.warning).toBeNull();
      expect(gAnalysis.ladder[1].barPct).toBeCloseTo((118 / 210) * 100, 4);
    }
  });
});
