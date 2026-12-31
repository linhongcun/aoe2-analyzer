import { describe, expect, it } from 'vitest';
import { projectFormationBatch } from '../../src/domain/formationBatchActions';
import { mergeImperialSteadyAllocation } from '../../src/domain/formationBatchSteadyMerge';
import { solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import { CORE_CATALOG } from './helpers/coreContext';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import { civFormationContent } from '../../src/data/civFormations';
import { evaluateFormationBatch, quoteFormationBatchLineup } from '../../src/domain/formationBatch';
import { resolveFormationBatchRole } from '../../src/domain/formationBatchAlloc';
import { buildFormalLineupOptions, IMPERIAL_GOLD_TIER_ORDER, resolveImperialRouteGoldTier } from '../../src/domain/formationGoldTiers';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import {
  civEntryOrThrow,
  findRouteOrThrow,
  FORMATION_CATALOG,
  makeBatchQuery,
  projectBundle,
} from './helpers/formations';

describe('全库帝王黄金档位内容契约与换搭配展开', () => {
  it('56 文明、325 路线、403 组合、210 帝王正式路线、287 变体与 53+2+1 完备定档自洽', () => {
    expect(civFormationContent).toHaveLength(56);
    const stdRoutes = (routes: typeof civFormationContent[number]['routes']) => routes.filter((r) => r.style !== 'fun');
    expect(civFormationContent.reduce((s, e) => s + stdRoutes(e.routes).length, 0)).toBe(325);
    expect(civFormationContent.reduce((s, e) => s + stdRoutes(e.routes).reduce((n, r) => n + Math.max(1, r.units.choices?.length ?? 0), 0), 0)).toBe(403);
    expect(civFormationContent.flatMap((e) => stdRoutes(e.routes)).filter((r) => r.candidate === true)).toHaveLength(2);
    expect(civFormationContent.flatMap((e) => e.routes).some((r) => r.techs?.includes(47))).toBe(false);

    const anchorIds = new Set([331, 36, 1709, 1942, 548, 1923]);
    const siegeIds = new Set([279, 280, 331, 36, 548, 542, 550, 588, 1709, 1904, 1907, 1923, 1942]);
    const meleeElephantIds = new Set([1132, 1134, 239, 558]);
    const naturalGapCivs = new Set(['Turks', 'Gurjaras']);
    const tiers = new Set(['high', 'balanced', 'low']);
    const siegeRoutes = new Set<string>();
    const elephantRoutes = new Set<string>();
    let imperialRoutes = 0;
    let imperialVariants = 0;
    let crossTierRoutes = 0;
    let fullThree = 0;
    let naturalGaps = 0;
    let byzNotCurated = 0;

    for (const entry of civFormationContent) {
      const mapped = new Set<string>();
      for (const route of entry.routes.filter((r) => r.style !== 'fun')) {
        const ids = new Set([...route.units.core, ...(route.units.choices ?? []).flat()]);
        if ([...ids].some((id) => siegeIds.has(id))) siegeRoutes.add(`${entry.civ}/${route.id}`);
        if ([...ids].some((id) => meleeElephantIds.has(id))) elephantRoutes.add(`${entry.civ}/${route.id}`);
        const formalImperial = route.age === 4 && route.candidate !== true;
        if (formalImperial) {
          imperialRoutes += 1;
          expect(tiers.has(route.goldTier!), route.id).toBe(true);
        } else {
          expect([route.goldTier, route.choiceGoldTiers], route.id).toEqual([undefined, undefined]);
        }
        const choiceCount = Math.max(1, route.units.choices?.length ?? 0);
        if (route.choiceGoldTiers) {
          expect([route.choiceGoldTiers.length, route.choiceGoldTiers[0]], route.id).toEqual([route.units.choices?.length ?? 0, route.goldTier]);
          if (new Set(route.choiceGoldTiers).size > 1) crossTierRoutes += 1;
        }
        for (const [unitId, role] of Object.entries(route.batchRoleOverrides ?? {})) {
          expect(ids.has(Number(unitId)), route.id).toBe(true);
          expect(['field', 'field-heavy', 'siege-field', 'siege-burst', 'siege-anchor-ranged', 'siege-anchor-push', 'aura-support', 'siege-shield']).toContain(role);
        }
        if (!formalImperial) continue;
        for (let i = 0; i < choiceCount; i += 1) {
          imperialVariants += 1;
          const tier = route.choiceGoldTiers?.[i] ?? route.goldTier!;
          mapped.add(tier);
          const unitIds = [...new Set([...route.units.core, ...(route.units.choices?.[i] ?? [])])];
          const quote = quoteFormationBatchLineup({ civ: entry.civ, age: 4, unitIds, total: 30, catalog: FORMATION_CATALOG });
          const probeTechs = [...new Set([...quote.requiredUnlocks.filter((u) => u.selectable).map((u) => u.techId), ...quote.freeGoldTechHints.map((h) => h.techId)])].sort((a, b) => a - b);
          const train = evaluateTrainTotal(FORMATION_CATALOG, { civ: entry.civ, age: 4, ageRaw: null, techs: probeTechs, rows: unitIds.map((unit) => ({ unit, qty: '1' })) });
          const goldFields = train.lines.filter((line, idx) => !anchorIds.has(unitIds[idx]!) && (line.cost?.Gold ?? 0) > 0).length;
          expect(tier, `${entry.civ}/${route.id}[${i}]`).toBe(goldFields >= 2 ? 'high' : goldFields === 1 || unitIds.includes(1923) ? 'balanced' : 'low');
        }
      }
      for (const [tier, gap] of Object.entries(entry.goldTierGaps ?? {})) {
        expect(tiers.has(tier) && ['natural-gap', 'not-curated'].includes(gap.kind) && gap.reason.length > 0 && !mapped.has(tier), entry.civ).toBe(true);
      }
      expect(Object.values(entry.goldTierGaps ?? {}).some((g) => g.kind === 'natural-gap'), entry.civ).toBe(naturalGapCivs.has(entry.civ));
      if (mapped.size === 3) fullThree += 1;
      else if (naturalGapCivs.has(entry.civ) && mapped.has('high') && mapped.has('balanced') && entry.goldTierGaps?.low?.kind === 'natural-gap') naturalGaps += 1;
      else if (entry.civ === 'Byzantines' && !mapped.has('high') && mapped.has('balanced') && mapped.has('low')) byzNotCurated += 1;
      else expect.unreachable(`未完备定档文明：${entry.civ}`);
    }

    expect([imperialRoutes, imperialVariants, crossTierRoutes, fullThree, naturalGaps, byzNotCurated]).toEqual([210, 287, 17, 53, 2, 1]);
    expect([siegeRoutes.size, elephantRoutes.size]).toEqual([56, 10]);
    expect([...siegeRoutes].filter((id) => elephantRoutes.has(id))).toEqual(['Khmer/khmer-elephant-heavy-scorpion', 'Burmese/burmese-elephant-onager-scorpion']);
    expect([resolveFormationBatchRole(1942), resolveFormationBatchRole(1923), resolveFormationBatchRole(588), resolveFormationBatchRole(1134), resolveFormationBatchRole(492), resolveFormationBatchRole(492, { 492: 'siege-field' })]).toEqual([
      'siege-anchor-ranged', 'siege-anchor-push', 'siege-burst', 'field-heavy', 'field', 'siege-field',
    ]);
  }, 15_000);

  it('resolveImperialRouteGoldTier 覆盖全库 288 帝王变体（含印加候选）与 115 非帝王 null', () => {
    const counts = { low: 0, balanced: 0, high: 0 };
    let imperialCount = 0;
    let nonImperialCount = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes.filter((r) => r.style !== 'fun')) {
        const groups = route.units.choices?.length ? route.units.choices : [[]];
        for (let i = 0; i < groups.length; i += 1) {
          const pick = i > 0 ? groups[i]!.join('.') : '';
          const tier = resolveImperialRouteGoldTier(route, FORMATION_CATALOG.core.unitById, pick);
          if (route.age !== 4) {
            expect(tier, `${entry.civ}/${route.id}[${i}]`).toBeNull();
            nonImperialCount += 1;
          } else {
            expect(tier, `${entry.civ}/${route.id}[${i}]`).not.toBeNull();
            counts[tier!] += 1;
            imperialCount += 1;
          }
        }
      }
    }
    expect([imperialCount, nonImperialCount, counts]).toEqual([288, 115, { low: 75, balanced: 129, high: 84 }]);
    const incaCand = findRouteOrThrow('Incas', 'incas-champi-candidate');
    expect(resolveImperialRouteGoldTier(incaCand, FORMATION_CATALOG.core.unitById)).toBe('balanced');
    const frCross = findRouteOrThrow('Franks', 'franks-paladin-skirmisher');
    expect(resolveImperialRouteGoldTier(frCross, FORMATION_CATALOG.core.unitById, '')).toBe('balanced');
    expect(resolveImperialRouteGoldTier(frCross, FORMATION_CATALOG.core.unitById, '531')).toBe('high');
  });

  it('全时代「换搭配」展开：帝王 90 组多搭配、城堡 2 国、封建 0 国且跨档不串档', () => {
    let imperialMulti = 0;
    const castleMulti: string[] = [];
    const feudalMulti: string[] = [];
    for (const entry of civFormationContent) {
      for (const tierId of IMPERIAL_GOLD_TIER_ORDER) {
        const opts = buildFormalLineupOptions({ routes: entry.routes, age: 4, tierId, activeRouteId: '', activePick: '', catalog: FORMATION_CATALOG });
        if (opts.length >= 2) imperialMulti += 1;
        for (const opt of opts) expect(opt.tier).toBe(tierId);
      }
      if (buildFormalLineupOptions({ routes: entry.routes, age: 3, tierId: null, activeRouteId: '', activePick: '', catalog: FORMATION_CATALOG }).length >= 2) castleMulti.push(entry.civ);
      if (buildFormalLineupOptions({ routes: entry.routes, age: 2, tierId: null, activeRouteId: '', activePick: '', catalog: FORMATION_CATALOG }).length >= 2) feudalMulti.push(entry.civ);
    }
    expect([imperialMulti, castleMulti.sort(), feudalMulti]).toEqual([90, ['Jurchens', 'Mapuche'], []]);
    const franksRoutes = civEntryOrThrow('Franks').routes;
    const bal = buildFormalLineupOptions({ routes: franksRoutes, age: 4, tierId: 'balanced', activeRouteId: 'franks-paladin-skirmisher', activePick: '', catalog: FORMATION_CATALOG });
    const high = buildFormalLineupOptions({ routes: franksRoutes, age: 4, tierId: 'high', activeRouteId: 'franks-paladin-skirmisher', activePick: '531', catalog: FORMATION_CATALOG });
    expect(bal.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '' && o.active)).toBe(true);
    expect(bal.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '531')).toBe(false);
    expect(high.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '531' && o.active)).toBe(true);
    expect(high.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '')).toBe(false);
  });
});

describe('帝王黄金档位投影、报价、回退与分批标定', () => {
  it('魏三档双向金差、法兰克跨档变体、中国同档保位、土耳其缺档、印加候选与波斯未解锁', async () => {
    expect(IMPERIAL_GOLD_TIER_ORDER).toEqual(['low', 'balanced', 'high']);
    const weiHigh = await projectBundle('Wei', 'wei-heavy-cavalry-heavy-scorpion');
    const [wLow, wBal, wHigh] = weiHigh.batch.goldTiers!.slots;
    expect(weiHigh.batch.goldTiers!.activeTierId).toBe('high');
    if (wHigh.status === 'available') expect([wHigh.active, wHigh.quote.rows?.map((r) => r.qty), wHigh.quote.totals?.Gold]).toEqual([true, [56, 14], 4690]);
    if (wBal.status === 'available') expect([wBal.quote.totals?.Gold, wBal.goldDelta]).toEqual([2275, -2415]);
    if (wLow.status === 'available') expect([wLow.quote.totals?.Gold, wLow.goldDelta]).toEqual([0, -4690]);
    const weiLow = await projectBundle('Wei', 'wei-hussar-elite-skirmisher');
    expect(weiLow.batch.goldTiers!.slots[2].status === 'available' ? weiLow.batch.goldTiers!.slots[2].goldDelta : null).toBe(4690);

    const franks = await projectBundle('Franks', 'franks-paladin-skirmisher', { pick: '531' });
    expect(franks.batch.goldTiers!.activeTierId).toBe('high');
    const [fLow, fBal, fHigh] = franks.batch.goldTiers!.slots;
    if (fHigh.status === 'available') expect([fHigh.targetPick, fHigh.quote.totals?.Gold]).toEqual(['531', 3500]);
    if (fBal.status === 'available') expect([fBal.targetPick, fBal.quote.totals?.Gold, fBal.goldDelta]).toEqual(['', 2625, -875]);
    if (fLow.status === 'available') expect([fLow.targetRouteId, fLow.quote.totals?.Gold, fLow.goldDelta]).toEqual(['franks-halberdier-light-cavalry-zero-gold', 0, -3500]);

    const china = await projectBundle('Chinese', 'china-fire-lancer-tower');
    expect(china.batch.goldTiers!.slots[1]).toMatchObject({ status: 'available', active: true, targetRouteId: 'china-fire-lancer-tower' });
    const turks = await projectBundle('Turks', 'turks-hussar-handcannon');
    expect(turks.batch.goldTiers!.slots[0]).toMatchObject({ status: 'natural-gap' });
    const incasCand = await projectBundle('Incas', 'incas-champi-candidate');
    expect([incasCand.batch.goldTiers!.activeTierId, incasCand.batch.goldTiers!.isCandidateView]).toEqual([null, true]);
    if (incasCand.batch.goldTiers!.slots[1].status === 'available') expect(incasCand.batch.goldTiers!.slots[1].goldDelta).toBe(240);

    const persianHigh = await projectBundle('Persians', 'persians-savar-handcannon');
    if (persianHigh.batch.goldTiers!.slots[1].status === 'available') {
      expect([persianHigh.batch.goldTiers!.slots[1].quote.pricingStatus, persianHigh.batch.goldTiers!.slots[1].goldDelta]).toEqual(['unlock-required', null]);
    }
  });

  it('inPlaceError 与 currentN < targetMinTotal 时优先返回 fallbackTotal 且不把未知当 0', async () => {
    const errBundle = await projectBundle('Wei', 'wei-heavy-cavalry-heavy-scorpion', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }) });
    expect([errBundle.batch.evaluation.inPlaceError?.kind, errBundle.batch.evaluation.rows, errBundle.batch.goldTiers!.currentHasExactQuote]).toEqual(['total-out-of-range', null, false]);
    for (const s of errBundle.batch.goldTiers!.slots) if (s.status === 'available' && !s.active) expect(s.goldDelta).toBeNull();

    const pLocked = await projectBundle('Persians', 'persians-savar-handcannon', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    expect(pLocked.batch.evaluation.pricingStatus).toBe('unlock-required');
    const pSlot = pLocked.batch.goldTiers!.slots[1];
    expect(pSlot.status === 'available' ? [pSlot.fallbackTotal, pSlot.goldDelta] : null).toEqual([70, null]);

    const mapEst = await projectBundle('Mapuche', 'mapuche-imperial-bolas-hold', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true, costTechIds: [1380] }) });
    expect(mapEst.batch.evaluation.pricingStatus).toBe('estimate');
    for (const s of mapEst.batch.goldTiers!.slots) {
      if (s.status === 'available' && !s.active && s.quote.minTotal > 2) expect([s.fallbackTotal, s.goldDelta]).toEqual([70, null]);
    }

    const frOne = await projectBundle('Franks', 'franks-paladin-skirmisher', { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }) });
    const frOneSlots = frOne.batch.goldTiers!.slots;
    expect(frOneSlots[0].status === 'available' ? [frOneSlots[0].fallbackTotal, frOneSlots[0].goldDelta] : null).toEqual([70, null]);
    expect(frOneSlots[2].status === 'available' ? [frOneSlots[2].fallbackTotal, frOneSlots[2].goldDelta] : null).toEqual([70, null]);

    const frTwo = await projectBundle('Franks', 'franks-paladin-skirmisher', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    expect(frTwo.batch.evaluation.totals).toEqual({ Food: 85, Wood: 35, Gold: 75, Stone: 0 });
    expect(frTwo.batch.goldTiers!.slots[0].status === 'available' ? frTwo.batch.goldTiers!.slots[0].goldDelta : null).toBe(-75);
    expect(frTwo.batch.goldTiers!.slots[2].status === 'available' ? frTwo.batch.goldTiers!.slots[2].goldDelta : null).toBe(25);

    const turksTwo = await projectBundle('Turks', 'turks-hussar-handcannon', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    expect(turksTwo.batch.goldTiers!.slots[0].status).toBe('natural-gap');
    expect(turksTwo.batch.goldTiers!.slots[2].status === 'available' ? [turksTwo.batch.goldTiers!.slots[2].fallbackTotal, turksTwo.batch.goldTiers!.slots[2].goldDelta] : null).toEqual([70, null]);
    const turksThree = await projectBundle('Turks', 'turks-hussar-handcannon', { batchQuery: makeBatchQuery({ total: 3, hasExplicitTotal: true }) });
    expect(turksThree.batch.evaluation.totals).toEqual({ Food: 125, Wood: 225, Gold: 275, Stone: 0 });
    expect(turksThree.batch.goldTiers!.slots[2].status === 'available' ? turksThree.batch.goldTiers!.slots[2].goldDelta : null).toBe(60);

    const chinaTwo = await projectBundle('Chinese', 'china-chu-ko-nu', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    expect(chinaTwo.batch.goldTiers!.slots[0].status === 'available' ? [chinaTwo.batch.goldTiers!.slots[0].fallbackTotal, chinaTwo.batch.goldTiers!.slots[0].goldDelta] : null).toEqual([null, null]);
    expect(chinaTwo.batch.goldTiers!.slots[2].status === 'available' ? [chinaTwo.batch.goldTiers!.slots[2].fallbackTotal, chinaTwo.batch.goldTiers!.slots[2].goldDelta] : null).toEqual([70, null]);

    const saxonTwo = await projectBundle('Saxons', 'saxons-halberdier-onager-arbalester', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    const [sxLow, sxBal, sxHigh] = saxonTwo.batch.goldTiers!.slots;
    expect(sxLow.status === 'available' ? [sxLow.options[0]?.unitIds.length, sxLow.fallbackTotal, sxLow.goldDelta] : null).toEqual([2, null, null]);
    expect(sxBal.status === 'available' ? [sxBal.options[0]?.unitIds.length, sxBal.fallbackTotal, sxBal.goldDelta] : null).toEqual([1, null, null]);
    expect(sxHigh.status === 'available' ? sxHigh.options[0]?.unitIds.length : null).toBe(3);
    if (sxBal.status === 'available') {
      const saxonBalOne = await projectBundle('Saxons', sxBal.targetRouteId, { batchQuery: makeBatchQuery({ total: 1, hasExplicitTotal: true }) });
      expect([saxonBalOne.batch.evaluation.pricingStatus, saxonBalOne.batch.evaluation.minTotal, saxonBalOne.batch.evaluation.rows?.[0]?.shareTenths]).toEqual(['exact', 1, 1000]);
    }

    const hindTwo = await projectBundle('Hindustanis', 'hindustani-handcannon-hussar', { batchQuery: makeBatchQuery({ total: 2, hasExplicitTotal: true }) });
    expect(hindTwo.batch.goldTiers!.slots[0].status === 'available' ? [hindTwo.batch.goldTiers!.slots[0].fallbackTotal, hindTwo.batch.goldTiers!.slots[0].goldDelta] : null).toEqual([null, null]);
    expect(hindTwo.batch.goldTiers!.slots[2].status === 'available' ? [hindTwo.batch.goldTiers!.slots[2].fallbackTotal, hindTwo.batch.goldTiers!.slots[2].goldDelta] : null).toEqual([null, null]);
  });

  it.each([
    ['Khmer', 'khmer-elephant-heavy-scorpion', undefined, [56, 14], undefined],
    ['Bohemians', 'bohemians-hussite-wagon-handcannon-houfnice', undefined, [11, 54, 5], undefined],
    ['Ethiopians', 'ethiopians-heavy-camel-siege-onager-skirmisher', undefined, [32, 7, 31], undefined],
    ['Vietnamese', 'vietnamese-elephant-rattan-arbalester', undefined, [23, 47], undefined],
    ['Celts', 'celts-champion-siege-push', undefined, [49, 7, 14], undefined],
    ['Celts', 'celts-champion-siege-push', '567.548.588', [57, 6, 7], undefined],
    ['Aztecs', 'aztecs-pikeman-so-jaguar-skirmisher', undefined, [32, 7, 31], undefined],
    ['Georgians', 'georgians-cavalry-so-ranged', undefined, [32, 7, 31], undefined],
    ['Cumans', 'cumans-paladin-kipchak-so', '569.588.1233', [32, 7, 31], undefined],
    ['Saracens', 'saracens-mameluke-so-champion', undefined, [32, 7, 31], undefined],
    ['Saxons', 'saxons-halberdier-onager-arbalester', undefined, [32, 7, 31], 2340],
    ['Tupi', 'tupi-halberdier-onager-blackwood', undefined, [32, 7, 62], 2340],
    ['Tupi', 'tupi-halberdier-onager-blackwood', '359.550.492', [32, 7, 31], 2340],
    ['Tupi', 'tupi-halberdier-onager-blackwood', '2554.2581', [35, 70], 2450],
    ['Burmese', 'burmese-elephant-onager-scorpion', undefined, [49, 7, 14], 5425],
    ['Burmese', 'burmese-elephant-onager-scorpion', '1134.542', [56, 14], 4970],
    ['Berbers', 'berbers-heavy-camel-camel-archer-high-gold', undefined, [35, 35], 3780],
    ['Berbers', 'berbers-heavy-camel-camel-archer-high-gold', '330.550.1009', [32, 7, 31], 4341],
    ['Gurjaras', 'gurjaras-camel-elephant-archer', undefined, [35, 35], 4900],
    ['Wu', 'wu-halberdier-onager-ranged', undefined, [32, 7, 31], 2340],
    ['Wu', 'wu-halberdier-onager-ranged', '1970', [32, 7, 31], 2340],
    ['Malay', 'malay-elephant-skirmisher-halb-arb', undefined, [23, 47], 1046.5],
    ['Malay', 'malay-elephant-skirmisher-halb-arb', '359.492', [35, 35], 1575],
    ['Khitans', 'khitans-steppe-mounted-trebuchet', undefined, [6, 64], 3610],
    ['Khitans', 'khitans-steppe-mounted-trebuchet', '441', [6, 64], 1050],
  ] as const)('关键配比与黄金报价锁定：%s / %s (pick=%s)', async (civ, routeId, pick, qtys, gold) => {
    const bundle = await projectBundle(civ, routeId, { pick });
    expect(bundle.batch.evaluation.rows?.map((r) => r.qty)).toEqual([...qtys]);
    if (gold !== undefined) expect(bundle.batch.evaluation.totals?.Gold).toBe(gold);
  });

  it('550 默认归入爆发攻城（已清 5 处冗余覆写）、独科标定、零金低档与 4 类免金提示精确一致', async () => {
    for (const [civ, routeId] of [
      ['Tupi', 'tupi-halberdier-onager-blackwood'],
      ['Saxons', 'saxons-halberdier-onager-arbalester'],
      ['Burmese', 'burmese-elephant-onager-scorpion'],
      ['Berbers', 'berbers-heavy-camel-camel-archer-high-gold'],
      ['Wu', 'wu-halberdier-onager-ranged'],
    ] as const) {
      expect(findRouteOrThrow(civ, routeId).batchRoleOverrides).toBeUndefined();
      expect(resolveFormationBatchRole(550)).toBe('siege-burst');
    }
    for (const [civ, routeId, techs] of [
      ['Koreans', 'koreans-fire-lancer-garrison', [486]], ['Vietnamese', 'vietnamese-halberdier-rattan', [629]],
      ['Jurchens', 'jurchens-fire-lancer-tower', [996]], ['Saxons', 'saxons-retainer-tower', [1464]],
      ['Burmese', 'burmese-elephant-skirmisher', [626, 627]], ['Dravidians', 'dravidians-champion-skirmisher', [832]],
      ['Tupi', 'tupi-blackwood-halberdier', [1393]], ['Danes', 'danes-jomsviking-so-skirmisher', [1484, 1483]],
      ['Varangians', 'varangians-gothikon-vg-skirmisher', [1474]], ['Hindustanis', 'hindustani-handcannon-hussar', [507]],
      ['Goths', 'goths-huskarl-halberdier', [16, 457]], ['Portuguese', 'portuguese-arbalest-halberdier-bbc', [573]],
      ['Slavs', 'slavs-druzhina-infantry-hussar-siege', [513]], ['Bulgarians', 'bulgarians-stirrups-cav-hca-siege', [685]],
      ['Tatars', 'tatars-keshik-hca-trebuchet', [688]], ['Berbers', 'berbers-hussar-camel-archer', [579]],
      ['Mapuche', 'mapuche-imperial-bolas-hold', [1379, 1380]], ['Khitans', 'khitans-steppe-mounted-trebuchet', [1007]],
      ['Gurjaras', 'gurjaras-camel-elephant-archer', [835, 836]],
    ] as const) {
      expect(findRouteOrThrow(civ, routeId).techs, routeId).toEqual([...techs]);
    }
    const malay = await projectBundle('Malay', 'malay-two-handed-swordsman-sustain');
    const malayFree = await projectBundle('Malay', 'malay-two-handed-swordsman-sustain', { batchQuery: makeBatchQuery({ costTechIds: [625] }) });
    expect([malay.batch.evaluation.totals?.Gold, malayFree.batch.evaluation.totals?.Gold]).toEqual([1400, 0]);
    expect(malay.batch.evaluation.freeGoldTechHints[0]?.text).toBe('研究强征兵役后，双手剑士训练 0 金，升级费另计。');
    expect(malayFree.batch.evaluation.freeGoldTechHints[0]?.text).toBe('已研究强征兵役，双手剑士训练 0 金，升级费另计。');

    const persian = await projectBundle('Persians', 'persian-savar-crossbow-bombard', { batchQuery: makeBatchQuery({ unlockTechIds: [47] }) });
    const persianFree = await projectBundle('Persians', 'persian-savar-crossbow-bombard', { batchQuery: makeBatchQuery({ unlockTechIds: [47], costTechIds: [488] }) });
    expect([persian.batch.evaluation.totals?.Gold, persianFree.batch.evaluation.totals?.Gold]).toEqual([5040, 3600]);

    const magyar = await projectBundle('Magyars', 'magyars-huszar-hca');
    const magyarFree = await projectBundle('Magyars', 'magyars-huszar-hca', { batchQuery: makeBatchQuery({ costTechIds: [514] }) });
    expect([magyar.batch.evaluation.totals?.Gold, magyarFree.batch.evaluation.totals?.Gold, magyarFree.batch.evaluation.freeGoldTechHints[0]?.affectedUnitNames]).toEqual([
      4405, 2920, ['精锐马扎尔骠骑'],
    ]);

    const incas = await projectBundle('Incas', 'incas-halberdier-slinger-zero-gold');
    expect([incas.batch.evaluation.totals?.Gold, incas.batch.goldTiers?.activeTierId]).toEqual([0, 'low']);
    const tupi = await projectBundle('Tupi', 'tupi-champi-slinger');
    expect(tupi.batch.evaluation.totals?.Gold).toBeGreaterThan(0);
    expect(tupi.batch.goldTiers?.activeTierId).toBe('balanced');
  });

  it('issue 2621: 印加候选推导近似常规档（JSON 零改动）与哥特 201 稳态金差透传', async () => {
    const incasRoute = findRouteOrThrow('Incas', 'incas-champi-candidate');
    expect(incasRoute.goldTier).toBeUndefined();
    const incasBundle = await projectBundle('Incas', 'incas-champi-candidate');
    expect([incasBundle.batch.goldTiers?.isCandidateView, incasBundle.batch.goldTiers?.activeTierId, incasBundle.batch.goldTiers?.candidateInferredTierId]).toEqual([true, null, 'balanced']);

    const gZero = findRouteOrThrow('Goths', 'goths-halberdier-skirmisher-zero-gold');
    const gProj = projectFormationBatch({
      civ: 'Goths', route: gZero, effectiveUnitIds: [359, 6], activePick: '', catalog: CORE_CATALOG,
      queueQuery: { kind: 'explicit', rows: [{ unit: 359, building: 12, count: 0 }, { unit: 6, building: 87, count: 1 }] },
      steadyQuery: { kind: 'valid', values: { ...defaultFormationSteadyValues(true), mode: 'bldg' } },
      trialPopQuery: { kind: 'valid', total: 30 },
    });
    expect(gProj.evaluation.total).toBe(201);
    expect(gProj.evaluation.allocation.ok && gProj.evaluation.allocation.maxPop).toBe(210);
    expect(gProj.evaluation.maxTotal).toBe(210);
    expect(gProj.evaluation.allocation.ok && gProj.evaluation.allocation.popBudget).toBe(201);
    expect([gProj.duel.aFieldTotal, gProj.duel.href, Boolean(gProj.duel.duelOverCapNotice), gProj.manualTrial?.maxTotal]).toEqual([201, undefined, true, 200]);
    expect(gProj.goldTiers?.slots.every((s) => s.status !== 'available' || s.quote.allocation.ok)).toBe(true);
  });

  it('全 56 国 287 条正式帝王变体守住 maxPop/maxTotal 不变量，并覆盖 hero-only 与非整千毫人口边界', () => {
    const defaultSteady = { kind: 'valid' as const, values: defaultFormationSteadyValues(false) };
    let count = 0;
    let gothCount = 0;
    for (const entry of civFormationContent) {
      const imperialRoutes = entry.routes.filter((r) => r.age === 4 && r.candidate !== true && r.style !== 'fun');
      for (const route of imperialRoutes) {
        const groups = route.units.choices?.length ? route.units.choices : [[]];
        for (let i = 0; i < groups.length; i += 1) {
          count += 1;
          const unitIds = [...new Set([...route.units.core, ...(groups[i] ?? [])])];
          const pick = i > 0 ? groups[i]!.join('.') : '';
          const probe = evaluateFormationBatch({ civ: entry.civ, age: 4, effectiveOurUnits: unitIds, catalog: CORE_CATALOG });
          const unlockTechIds = probe.requiredUnlocks.filter((u) => u.selectable).map((u) => u.techId);
          const batchQuery = unlockTechIds.length ? makeBatchQuery({ unlockTechIds }) : undefined;
          const proj = projectFormationBatch({ civ: entry.civ, route, effectiveUnitIds: unitIds, activePick: pick, catalog: CORE_CATALOG, batchQuery, steadyQuery: defaultSteady, ageRoutes: imperialRoutes });
          const expectedMax = entry.civ === 'Goths' ? 210 : 200;
          if (entry.civ === 'Goths') gothCount += 1;
          expect(proj.evaluation.allocation.ok, `${entry.civ}/${route.id}/${pick}`).toBe(true);
          if (!proj.evaluation.allocation.ok) continue;
          expect([proj.evaluation.allocation.maxPop, proj.evaluation.maxTotal], `${entry.civ}/${route.id}/${pick}`).toEqual([expectedMax, expectedMax]);
          expect(proj.evaluation.allocation.popBudget, `${entry.civ}/${route.id}/${pick}`).toBeLessThanOrEqual(proj.evaluation.allocation.maxPop);
          expect(proj.evaluation.total, `${entry.civ}/${route.id}/${pick}`).toBeLessThanOrEqual(proj.evaluation.maxTotal);
        }
      }
    }
    expect([count, gothCount]).toEqual([287, 3]);

    const heroEval = evaluateFormationBatch({ civ: 'Wei', age: 4, effectiveOurUnits: [1954], catalog: CORE_CATALOG });
    const heroSteady = solveFormationImperialSteady({ ctx: CORE_CATALOG, civ: 'Wei', refillUnitIds: [], heroUnitIds: [1954], activePaidUnlockIds: [], activeCostTechIds: [], steady: defaultFormationSteadyValues(false) });
    expect(heroSteady.ok && [heroSteady.status, heroSteady.allocation]).toEqual(['hero-only', null]);
    if (!heroSteady.ok) return;
    const mergedHero = mergeImperialSteadyAllocation(heroEval, heroSteady);
    expect([mergedHero.total, mergedHero.maxTotal, mergedHero.allocation.ok && mergedHero.allocation.maxPop]).toEqual([1, 200, 200]);
    const undef2055 = mergeImperialSteadyAllocation(heroEval, { ...heroSteady, allocation: undefined as never, popCapMilli: 205_500 });
    expect([undef2055.maxTotal, undef2055.allocation.ok && undef2055.allocation.maxPop]).toEqual([206, 206]);
    const okLow2055 = mergeImperialSteadyAllocation(heroEval, { ...heroSteady, allocation: { ok: true, maxPop: 200, rows: [], siegeCapApplied: false } as never, popCapMilli: 205_500 });
    expect([okLow2055.maxTotal, okLow2055.allocation.ok && okLow2055.allocation.maxPop]).toEqual([206, 206]);
    const low150 = mergeImperialSteadyAllocation(heroEval, { ...heroSteady, allocation: undefined as never, popCapMilli: 150_000 });
    expect([low150.maxTotal, low150.allocation.ok && low150.allocation.maxPop]).toEqual([200, 200]);
  }, 60_000);
});
