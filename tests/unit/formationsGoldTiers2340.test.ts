import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { findFormationRoute, projectFormationWithEnemy, type FormationCatalog } from '../../src/domain/civFormations';
import { evaluateLowTierGoldWarning } from '../../src/domain/formationGoldTiers';
import { quoteFormationBatchLineup } from '../../src/domain/formationBatch';
import { resolveFormationBatchRole } from '../../src/domain/formationBatchAlloc';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import type { FormationBatchQuery } from '../../src/domain/formationRoute';
import type { EnemyIntel } from '../../src/domain/formationEnemyCatalog';

const trees = await loadTrees();
const catalog: FormationCatalog = { core: CORE, trees };

const batch = (values: Partial<Extract<FormationBatchQuery, { kind: 'valid' }>['values']> = {}): FormationBatchQuery => ({
  kind: 'valid',
  values: { total: 30, hasExplicitTotal: false, ...values },
});

async function project(
  civ: string,
  routeId: string,
  options: { pick?: string | readonly number[]; batchQuery?: FormationBatchQuery; enemy?: EnemyIntel } = {},
) {
  const route = findFormationRoute(civ, routeId);
  expect(route, `${civ}/${routeId}`).toBeTruthy();
  const bundle = await projectFormationWithEnemy(civ, route!, catalog, {
    pick: options.pick ?? null,
    enemy: options.enemy,
    batchQuery: options.batchQuery,
    includeBatch: true,
  });
  expect(bundle?.batch).toBeTruthy();
  return bundle!;
}

describe('2340 全库帝王黄金档位内容契约', () => {
  it('56 文明、325 路线、403 组合、210 条帝王正式路线、287 组正式变体与 2 条候选全部吻合', () => {
    expect(civFormationContent.length).toBe(56);
    expect(civFormationContent.reduce((sum, entry) => sum + entry.routes.length, 0)).toBe(325);
    expect(civFormationContent.reduce((sum, entry) => sum + entry.routes.reduce((n, route) => n + Math.max(1, route.units.choices?.length ?? 0), 0), 0)).toBe(403);
    expect(civFormationContent.flatMap((entry) => entry.routes).filter((route) => route.candidate === true).length).toBe(2);

    let imperialRoutes = 0;
    let imperialVariants = 0;
    let crossTierChoiceRoutes = 0;
    const tiers = new Set(['high', 'balanced', 'low']);
    for (const entry of civFormationContent) {
      const mappedTiers = new Set<string>();
      for (const route of entry.routes) {
        const formalImperial = route.age === 4 && route.candidate !== true;
        if (formalImperial) {
          imperialRoutes += 1;
          expect(route.goldTier, `${entry.civ}/${route.id}`).toBeTruthy();
          expect(tiers.has(route.goldTier!)).toBe(true);
        } else {
          expect(route.goldTier, `${entry.civ}/${route.id}`).toBeUndefined();
          expect(route.choiceGoldTiers, `${entry.civ}/${route.id}`).toBeUndefined();
        }
        const variantCount = Math.max(1, route.units.choices?.length ?? 0);
        if (formalImperial) imperialVariants += variantCount;
        if (route.choiceGoldTiers) {
          expect(route.choiceGoldTiers.length, `${entry.civ}/${route.id}`).toBe(route.units.choices?.length ?? 0);
          expect(route.choiceGoldTiers[0], `${entry.civ}/${route.id}`).toBe(route.goldTier);
          if (new Set(route.choiceGoldTiers).size > 1) crossTierChoiceRoutes += 1;
        }
        if (formalImperial) {
          for (let i = 0; i < variantCount; i += 1) mappedTiers.add(route.choiceGoldTiers?.[i] ?? route.goldTier!);
        }
        for (const [unitId, role] of Object.entries(route.batchRoleOverrides ?? {})) {
          const ids = new Set([...route.units.core, ...(route.units.choices ?? []).flat()]);
          expect(ids.has(Number(unitId)), `${entry.civ}/${route.id}/${unitId}`).toBe(true);
          expect(['field', 'field-heavy', 'siege-field', 'siege-burst', 'siege-anchor-ranged', 'siege-anchor-push']).toContain(role);
        }
      }
      for (const [tier, gap] of Object.entries(entry.goldTierGaps ?? {})) {
        expect(['high', 'balanced', 'low']).toContain(tier);
        expect(['natural-gap', 'not-curated']).toContain(gap.kind);
        expect(gap.reason.length).toBeGreaterThan(0);
        expect(mappedTiers.has(tier), `${entry.civ} gap ${tier}`).toBe(false);
      }
    }
    expect(imperialRoutes).toBe(210);
    expect(imperialVariants).toBe(287);
    expect(crossTierChoiceRoutes).toBe(17);
  });

  it('全部 287 组正式变体的档位标注与有效耗金统一口径逐项自洽', () => {
    const anchorIds = new Set([331, 36, 1709, 1942, 548, 1923]);
    let checked = 0;
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        if (route.age !== 4 || route.candidate === true) continue;
        const choiceCount = Math.max(1, route.units.choices?.length ?? 0);
        for (let choiceIndex = 0; choiceIndex < choiceCount; choiceIndex += 1) {
          const unitIds = [...new Set([...route.units.core, ...(route.units.choices?.[choiceIndex] ?? [])])];
          const quote = quoteFormationBatchLineup({ civ: entry.civ, age: 4, unitIds, total: 30, catalog });
          const probeTechs = [
            ...new Set([...quote.requiredUnlocks.filter((u) => u.selectable).map((u) => u.techId), ...quote.freeGoldTechHints.map((h) => h.techId)]),
          ].sort((a, b) => a - b);
          const train = evaluateTrainTotal(catalog, {
            civ: entry.civ,
            age: 4,
            ageRaw: null,
            techs: probeTechs,
            rows: unitIds.map((unit) => ({ unit, qty: '1' })),
          });
          let goldFieldCount = 0;
          train.lines.forEach((line, index) => {
            if (!anchorIds.has(unitIds[index]!) && (line.cost?.Gold ?? 0) > 0) goldFieldCount += 1;
          });
          const expected = goldFieldCount >= 2 ? 'high' : goldFieldCount === 1 || unitIds.includes(1923) ? 'balanced' : 'low';
          const actual = route.choiceGoldTiers?.[choiceIndex] ?? route.goldTier;
          expect(actual, `${entry.civ}/${route.id}[${choiceIndex}] goldFieldCount=${goldFieldCount}`).toBe(expected);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(287);
  });

  it('攻城器 56 条与近战象兵 10 条覆盖全集，高棉与缅甸象兵攻城组合相交', () => {
    const siegeIds = new Set([279, 280, 331, 36, 548, 542, 550, 588, 1709, 1904, 1907, 1923, 1942]);
    const meleeElephantIds = new Set([1132, 1134, 239, 558]);
    const siegeRoutes = new Set<string>();
    const elephantRoutes = new Set<string>();
    for (const entry of civFormationContent) {
      for (const route of entry.routes) {
        const ids = new Set([...route.units.core, ...(route.units.choices ?? []).flat()]);
        if (ids.size && [...ids].some((id) => siegeIds.has(id))) siegeRoutes.add(`${entry.civ}/${route.id}`);
        if (ids.size && [...ids].some((id) => meleeElephantIds.has(id))) elephantRoutes.add(`${entry.civ}/${route.id}`);
      }
    }
    expect(siegeRoutes.size).toBe(56);
    expect(elephantRoutes.size).toBe(10);
    expect([...siegeRoutes].filter((id) => elephantRoutes.has(id))).toEqual(['Khmer/khmer-elephant-heavy-scorpion', 'Burmese/burmese-elephant-onager-scorpion']);

    expect(resolveFormationBatchRole(1942)).toBe('siege-anchor-ranged');
    expect(resolveFormationBatchRole(1923)).toBe('siege-anchor-push');
    expect(resolveFormationBatchRole(588)).toBe('siege-burst');
    expect(resolveFormationBatchRole(1134)).toBe('field-heavy');
    expect(resolveFormationBatchRole(492)).toBe('field');
    expect(resolveFormationBatchRole(492, { 492: 'siege-field' })).toBe('siege-field');
  });

  it('关键数据标定：魏三档原顺序、法兰克第二搭档 531、土/瞿两例 natural-gap、全站 56 国 53+2+1 完备定档', () => {
    const wei = civFormationContent.find((entry) => entry.civ === 'Wei')!;
    expect(wei.routes.filter((route) => route.age === 4).map((route) => [route.id, route.goldTier])).toEqual([['wei-heavy-cavalry-heavy-scorpion', 'high'], ['wei-heavy-cavalry-elite-skirmisher', 'balanced'], ['wei-hussar-elite-skirmisher', 'low']]);
    const franks = findFormationRoute('Franks', 'franks-paladin-skirmisher')!;
    expect([franks.units, franks.goldTier, franks.choiceGoldTiers]).toEqual([{ core: [569], choices: [[6], [531]] }, 'balanced', ['balanced', 'high']]);
    const naturalGapCivs = new Set(['Turks', 'Gurjaras']);
    expect(civFormationContent.find((entry) => entry.civ === 'Turks')!.goldTierGaps?.low).toEqual({ kind: 'natural-gap', reason: '缺长枪兵、长戟兵和精锐掷矛手。断金后仅剩翼骑兵袭扰，难以组成正面免金阵容。' });
    expect(civFormationContent.find((entry) => entry.civ === 'Gurjaras')!.goldTierGaps?.low).toEqual({ kind: 'natural-gap', reason: '缺长枪兵、长戟兵、鼓风炉和射手锁甲。断金后仅剩折价翼骑兵多线袭扰，难以组成正面免金阵容。' });
    let fullThree = 0;
    let naturalGaps = 0;
    let byzHighNotCurated = 0;
    for (const entry of civFormationContent) {
      const mapped = new Set<string>();
      for (const route of entry.routes) {
        if (route.age !== 4 || route.candidate === true) continue;
        for (let i = 0; i < Math.max(1, route.units.choices?.length ?? 0); i += 1) mapped.add(route.choiceGoldTiers?.[i] ?? route.goldTier!);
      }
      const hasNatural = Object.values(entry.goldTierGaps ?? {}).some((gap) => gap.kind === 'natural-gap');
      expect(hasNatural, entry.civ).toBe(naturalGapCivs.has(entry.civ));
      if (mapped.size === 3) fullThree += 1;
      else if (naturalGapCivs.has(entry.civ) && mapped.has('high') && mapped.has('balanced') && entry.goldTierGaps?.low?.kind === 'natural-gap') naturalGaps += 1;
      else if (entry.civ === 'Byzantines' && !mapped.has('high') && mapped.has('balanced') && mapped.has('low')) byzHighNotCurated += 1;
      else expect.unreachable(`未完备定档文明：${entry.civ}`);
    }
    expect([fullThree, naturalGaps, byzHighNotCurated]).toEqual([53, 2, 1]);
    const chinaImperial = civFormationContent.find((entry) => entry.civ === 'Chinese')!.routes.filter((route) => route.age === 4 && route.candidate !== true);
    expect(chinaImperial.map((route) => [route.id, route.goldTier])).toEqual([['china-chu-ko-nu', 'balanced'], ['china-fire-lancer-tower', 'balanced'], ['china-arbalest-zero-castle', 'balanced'], ['china-cavalier-chu-ko-nu', 'high'], ['china-halberdier-skirmisher-zero-gold', 'low']]);
  });
});

describe('2340 帝王黄金档位投影与唯一报价', () => {
  it('魏帝王三档双向精确报价、人数与金差完全符合 2050/975/0', async () => {
    const high = await project('Wei', 'wei-heavy-cavalry-heavy-scorpion');
    const gt = high.batch!.goldTiers!;
    expect(gt.activeTierId).toBe('high');
    expect(gt.cards.map((card) => card.status)).toEqual(['available', 'available', 'available']);
    const [highCard, balancedCard, lowCard] = gt.cards;
    expect([highCard.status, balancedCard.status, lowCard.status]).toEqual(['available', 'available', 'available']);
    if (highCard.status === 'available') expect([highCard.active, highCard.quote.rows?.map((r) => r.qty), highCard.quote.totals?.Gold]).toEqual([true, [20, 10], 2050]);
    if (balancedCard.status === 'available') expect([balancedCard.quote.totals?.Gold, balancedCard.goldDelta]).toEqual([975, -1075]);
    if (lowCard.status === 'available') expect([lowCard.quote.totals?.Gold, lowCard.goldDelta]).toEqual([0, -2050]);

    const low = await project('Wei', 'wei-hussar-elite-skirmisher');
    const lowGt = low.batch!.goldTiers!;
    expect(lowGt.activeTierId).toBe('low');
    const lowHighCard = lowGt.cards[0];
    expect(lowHighCard.status).toBe('available');
    if (lowHighCard.status === 'available') expect(lowHighCard.goldDelta).toBe(2050);
  });

  it('法兰克 pick=531 高金变体、默认均衡变体与正式零金低档严格分列', async () => {
    const bundle = await project('Franks', 'franks-paladin-skirmisher', { pick: '531' });
    const gt = bundle.batch!.goldTiers!;
    expect(gt.activeTierId).toBe('high');
    const [highCard, balancedCard, lowCard] = gt.cards;
    expect([highCard.status, balancedCard.status, lowCard.status]).toEqual(['available', 'available', 'available']);
    if (highCard.status === 'available') expect([highCard.active, highCard.displayTitle, highCard.targetPick, highCard.quote.rows?.map((r) => r.qty), highCard.quote.totals?.Gold]).toEqual([true, '游侠＋精锐掷斧兵', '531', [15, 15], 1500]);
    if (balancedCard.status === 'available') expect([balancedCard.targetRouteId, balancedCard.targetPick, balancedCard.displayTitle, balancedCard.quote.totals?.Gold, balancedCard.goldDelta]).toEqual(['franks-paladin-skirmisher', '', '游侠＋精锐掷矛手', 1125, -375]);
    if (lowCard.status === 'available') expect([lowCard.targetRouteId, lowCard.displayTitle, lowCard.quote.rows?.map((r) => r.qty), lowCard.quote.totals?.Gold, lowCard.goldDelta]).toEqual(['franks-halberdier-light-cavalry-zero-gold', '长戟兵＋轻型骑兵', [15, 15], 0, -1500]);
  });

  it('中国同档多路线不回跳首条，土耳其 natural-gap 与候选 0 高亮正确', async () => {
    const china = await project('Chinese', 'china-fire-lancer-tower');
    const chinaBalanced = china.batch!.goldTiers!.cards[1];
    expect(chinaBalanced.status).toBe('available');
    if (chinaBalanced.status === 'available') {
      expect(chinaBalanced.active).toBe(true);
      expect(chinaBalanced.targetRouteId).toBe('china-fire-lancer-tower');
      expect(chinaBalanced.displayTitle).toBe('前线大型箭塔＋驻扎精锐火矛兵＋轻型骑兵＋巨投');
    }
    expect(china.batch!.goldTiers!.cards[0]).toMatchObject({ status: 'available', targetRouteId: 'china-cavalier-chu-ko-nu' });
    expect(china.batch!.goldTiers!.cards[2]).toMatchObject({ status: 'available', targetRouteId: 'china-halberdier-skirmisher-zero-gold' });

    const turks = await project('Turks', 'turks-hussar-handcannon');
    expect(turks.batch!.goldTiers!.cards[2]).toMatchObject({
      status: 'natural-gap',
      reason: '缺长枪兵、长戟兵和精锐掷矛手。断金后仅剩翼骑兵袭扰，难以组成正面免金阵容。',
    });

    const candidate = await project('Incas', 'incas-champi-candidate');
    const candidateGt = candidate.batch!.goldTiers!;
    expect(candidateGt.activeTierId).toBeNull();
    expect(candidateGt.isCandidateView).toBe(true);
    for (const card of candidateGt.cards) if (card.status === 'available') expect(card.active).toBe(false);
    const balanced = candidateGt.cards[1];
    expect(balanced.status).toBe('available');
    if (balanced.status === 'available') {
      expect(balanced.targetRouteId).toBe('incas-kamayuk-ranged-trebuchet');
      expect(balanced.quote.pricingStatus).toBe('exact');
      expect(balanced.goldDelta).toBe(70);
    }

    const persianHigh = await project('Persians', 'persians-savar-handcannon');
    const persianBalanced = persianHigh.batch!.goldTiers!.cards[1];
    expect(persianHigh.batch!.goldTiers!.activeTierId).toBe('high');
    expect(persianBalanced.status).toBe('available');
    if (persianBalanced.status === 'available') {
      expect(persianBalanced.targetRouteId).toBe('persian-savar-crossbow-bombard');
      expect(persianBalanced.quote.pricingStatus).toBe('unlock-required');
      expect(persianBalanced.goldDelta).toBeNull();
    }
  });

  it('第 2 批 7 国三档全齐、同档双选不跨档且关键配比精确', async () => {
    const expected = {
      Spanish: ['spanish-paladin-handcannon', 'spanish-halberdier-skirmisher-zero-gold'], Lithuanians: ['lithuanians-leitis-handcannon', 'lithuanians-halberdier-skirmisher-zero-gold'],
      Poles: ['poles-obuch-arbalest', 'poles-pikeman-winged-hussar-zero-gold'], Japanese: ['japanese-champion-arbalester', 'japanese-halberdier-skirmisher-zero-gold'],
      Bohemians: ['bohemians-hussite-wagon-handcannon-houfnice', 'bohemians-halberdier-skirmisher-zero-gold'], Khmer: ['khmer-elephant-heavy-scorpion', 'khmer-halberdier-trash-zero-gold'],
      Ethiopians: ['ethiopians-heavy-camel-siege-onager-skirmisher', 'ethiopians-halberdier-skirmisher-zero-gold'],
    } as const;
    for (const [civ, [highId, lowId]] of Object.entries(expected)) {
      const entry = civFormationContent.find((item) => item.civ === civ)!;
      const imperial = entry.routes.filter((route) => route.age === 4 && route.candidate !== true);
      expect([imperial.find((route) => route.goldTier === 'high')?.id, imperial.some((route) => route.goldTier === 'balanced'), imperial.find((route) => route.goldTier === 'low')?.id, entry.goldTierGaps], civ).toEqual([highId, true, lowId, undefined]);
    }
    const japanese = findFormationRoute('Japanese', 'japanese-champion-arbalester')!;
    expect([japanese.units, japanese.choiceGoldTiers]).toEqual([{ core: [567], choices: [[492], [474]] }, undefined]);
    const khmerLow = findFormationRoute('Khmer', 'khmer-halberdier-trash-zero-gold')!;
    expect([khmerLow.units, khmerLow.choiceGoldTiers]).toEqual([{ core: [359], choices: [[441], [6]] }, undefined]);
    const khmer = await project('Khmer', 'khmer-elephant-heavy-scorpion');
    expect([khmer.batch!.evaluation.rows?.map((row) => row.qty), khmer.batch!.goldTiers?.activeTierId]).toEqual([[15, 15], 'high']);
    const bohemians = await project('Bohemians', 'bohemians-hussite-wagon-handcannon-houfnice');
    expect(bohemians.batch!.evaluation.rows?.map((row) => row.qty)).toEqual([14, 14, 2]);
    const ethiopians = await project('Ethiopians', 'ethiopians-heavy-camel-siege-onager-skirmisher');
    expect(ethiopians.batch!.evaluation.rows?.map((row) => row.qty)).toEqual([12, 6, 12]);
  });

  it('第 3 批 8 国三档全齐、双选不跨档、独科边界与关键配比精确', async () => {
    const expected = {
      Koreans: ['koreans-fire-lancer-wagon-arbalester', 'koreans-war-wagon-halberdier', 'koreans-halberdier-skirmisher-zero-gold'],
      Vietnamese: ['vietnamese-elephant-rattan-arbalester', 'vietnamese-light-cav-rattan', 'vietnamese-halberdier-imperial-skirmisher-zero-gold'],
      Aztecs: ['aztecs-garland-infantry', 'aztecs-pikeman-so-jaguar-skirmisher', 'aztecs-pikeman-skirmisher-zero-gold'],
      Georgians: ['georgians-cavalry-so-ranged', 'monaspa-towers', 'georgians-halberdier-hussar-zero-gold'],
      Cumans: ['cumans-paladin-kipchak-so', 'cumans-hussar-kipchak', 'cumans-halberdier-trash-zero-gold'],
      Saracens: ['saracens-mameluke-so-champion', 'saracens-hussar-mameluke', 'saracens-pikeman-trash-zero-gold'],
      Celts: ['celts-champion-siege-push', 'celts-halberdier-siege-deathball', 'celts-halberdier-skirmisher-zero-gold'],
      Italians: ['italians-champion-hc-cavalier-genoese', 'italians-genoese-hussar-bbc', 'italians-pikeman-hussar-zero-gold'],
    } as const;
    for (const [civ, [highId, balancedId, lowId]] of Object.entries(expected)) {
      const entry = civFormationContent.find((item) => item.civ === civ)!;
      const imperial = entry.routes.filter((route) => route.age === 4 && route.candidate !== true);
      for (const [id, tier] of [[highId, 'high'], [balancedId, 'balanced'], [lowId, 'low']] as const) expect(imperial.some((route) => route.id === id && route.goldTier === tier), `${civ} ${tier}`).toBe(true);
      expect(entry.goldTierGaps, civ).toBeUndefined();
    }
    expect(findFormationRoute('Koreans', 'koreans-fire-lancer-garrison')?.techs).toEqual([486]);
    const vietnameseGuard = findFormationRoute('Vietnamese', 'vietnamese-halberdier-rattan')!;
    expect([vietnameseGuard.candidate, vietnameseGuard.techs, vietnameseGuard.goldTier, vietnameseGuard.reviewIssue]).toEqual([undefined, [629], 'balanced', 2352]);
    for (const [civ, routeId, units] of [
      ['Koreans', 'koreans-fire-lancer-wagon-arbalester', { core: [1903], choices: [[829], [492]] }], ['Vietnamese', 'vietnamese-elephant-rattan-arbalester', { core: [1134], choices: [[1131], [492]] }],
      ['Aztecs', 'aztecs-pikeman-so-jaguar-skirmisher', { core: [], choices: [[358, 588, 6], [726, 6]] }], ['Georgians', 'georgians-cavalry-so-ranged', { core: [], choices: [[441, 588, 474], [1805, 588, 6]] }],
      ['Cumans', 'cumans-paladin-kipchak-so', { core: [], choices: [[569, 1233], [569, 588, 1233]] }], ['Cumans', 'cumans-halberdier-trash-zero-gold', { core: [359], choices: [[441], [6]] }],
      ['Saracens', 'saracens-mameluke-so-champion', { core: [], choices: [[441, 588, 556], [567, 556]] }], ['Saracens', 'saracens-pikeman-trash-zero-gold', { core: [358], choices: [[441], [6]] }],
      ['Celts', 'celts-champion-siege-push', { core: [], choices: [[567, 588, 542], [567, 548, 588]] }], ['Italians', 'italians-champion-hc-cavalier-genoese', { core: [], choices: [[567, 5], [283, 868]] }],
    ] as const) {
      const route = findFormationRoute(civ, routeId)!;
      expect([route.units, route.choiceGoldTiers], routeId).toEqual([units, undefined]);
    }
    expect([findFormationRoute('Saracens', 'saracens-mameluke-so-champion')?.techs, findFormationRoute('Cumans', 'cumans-halberdier-trash-zero-gold')?.techs, findFormationRoute('Italians', 'italians-champion-hc-cavalier-genoese')?.techs]).toEqual([undefined, undefined, undefined]);
    expect(civFormationContent.flatMap((entry) => entry.routes).some((route) => route.techs?.includes(47))).toBe(false);
    expect((await project('Vietnamese', 'vietnamese-elephant-rattan-arbalester')).batch!.evaluation.rows?.map((row) => row.qty)).toEqual([10, 20]);
    expect((await project('Celts', 'celts-champion-siege-push')).batch!.evaluation.rows?.map((row) => row.qty)).toEqual([16, 6, 8]);
    expect((await project('Celts', 'celts-champion-siege-push', { pick: '567.548.588' })).batch!.evaluation.rows?.map((row) => row.qty)).toEqual([22, 3, 5]);
    for (const [civ, routeId, pick] of [['Aztecs', 'aztecs-pikeman-so-jaguar-skirmisher', undefined], ['Georgians', 'georgians-cavalry-so-ranged', undefined], ['Cumans', 'cumans-paladin-kipchak-so', '569.588.1233'], ['Saracens', 'saracens-mameluke-so-champion', undefined]] as const) {
      expect((await project(civ, routeId, { pick })).batch!.evaluation.rows?.map((row) => row.qty), `${civ}/${routeId}`).toEqual([12, 6, 12]);
    }
  });

  it('第 4 批 7 国三档全齐、550 覆写配比与撒克逊跨档转正精确', async () => {
    const expected = {
      Jurchens: ['jurchens-iron-pagoda-fire-lancer-steppe', 'jurchens-steppe-siege-field', 'jurchens-halberdier-trash-zero-gold'],
      Tupi: ['tupi-halberdier-onager-blackwood', 'tupi-blackwood-halberdier', 'tupi-halberdier-slinger-skirmisher-zero-gold'],
      Saxons: ['saxons-halberdier-onager-arbalester', 'saxons-mounted-crossbow-field', 'saxons-halberdier-skirmisher-zero-gold'],
      Burmese: ['burmese-elephant-onager-scorpion', 'burmese-elephant-skirmisher', 'burmese-halberdier-hussar-zero-gold'],
      Dravidians: ['dravidians-infantry-so-elephant-archer', 'dravidians-champion-skirmisher', 'dravidians-halberdier-skirmisher-zero-gold'],
      Danes: ['danes-jomsviking-so-skirmisher', 'danes-halberdier-so-skirmisher', 'danes-halberdier-skirmisher-zero-gold'],
      Varangians: ['varangians-vg-cavalier', 'varangians-jarl-hussar-siege', 'varangians-halberdier-trash-zero-gold'],
    } as const;
    for (const [civ, [highId, balancedId, lowId]] of Object.entries(expected)) {
      const entry = civFormationContent.find((item) => item.civ === civ)!;
      const imperial = entry.routes.filter((route) => route.age === 4 && route.candidate !== true);
      for (const [id, tier] of [[highId, 'high'], [balancedId, 'balanced'], [lowId, 'low']] as const) expect(imperial.some((route) => route.id === id && route.goldTier === tier), `${civ} ${tier}`).toBe(true);
      expect(entry.goldTierGaps, civ).toBeUndefined();
    }

    const saxonsEntry = civFormationContent.find((entry) => entry.civ === 'Saxons')!;
    expect(saxonsEntry.routes.map((route) => route.id).slice(0, 3)).toEqual(['saxons-mounted-crossbow-field', 'saxons-halberdier-onager-arbalester', 'saxons-arbalester-guard']);
    const guard = findFormationRoute('Saxons', 'saxons-arbalester-guard')!;
    expect([guard.candidate, guard.units, guard.techs, guard.reviewIssue, guard.goldTier, guard.choiceGoldTiers]).toEqual([undefined, { core: [], choices: [[359, 492], [2704, 492]] }, [1464], 2355, 'balanced', ['balanced', 'high']]);
    for (const [civ, routeId] of [['Tupi', 'tupi-halberdier-onager-blackwood'], ['Saxons', 'saxons-halberdier-onager-arbalester'], ['Burmese', 'burmese-elephant-onager-scorpion']] as const) {
      expect(findFormationRoute(civ, routeId)?.batchRoleOverrides).toEqual({ 550: 'siege-burst' });
    }
    for (const [civ, routeId, techs] of [
      ['Jurchens', 'jurchens-fire-lancer-tower', [996]], ['Saxons', 'saxons-retainer-tower', [1464]], ['Burmese', 'burmese-elephant-skirmisher', [626, 627]], ['Dravidians', 'dravidians-champion-skirmisher', [832]], ['Dravidians', 'dravidians-halberdier-elephant-archer', [831, 832]],
      ['Tupi', 'tupi-blackwood-halberdier', [1393]], ['Tupi', 'tupi-champi-slinger', [1392]], ['Danes', 'danes-jomsviking-so-skirmisher', [1484, 1483]], ['Danes', 'danes-hmc-jomsviking-ram', [1484]], ['Varangians', 'varangians-gothikon-vg-skirmisher', [1474]],
    ] as const) {
      expect(findFormationRoute(civ, routeId)?.techs).toEqual(techs);
    }
    expect(findFormationRoute('Tupi', 'tupi-halberdier-slinger-skirmisher-zero-gold')?.techs).toBeUndefined();

    const saxons = await project('Saxons', 'saxons-halberdier-onager-arbalester');
    expect([saxons.batch!.evaluation.rows?.map((row) => row.qty), saxons.batch!.evaluation.totals?.Gold]).toEqual([[12, 6, 12], 1350]);
    expect(saxons.batch!.goldTiers?.cards[0]).toMatchObject({ active: true, targetRouteId: 'saxons-halberdier-onager-arbalester' });
    for (const [civ, routeId, pick, qtys, gold] of [
      ['Tupi', 'tupi-halberdier-onager-blackwood', undefined, [12, 6, 12], 1080], ['Tupi', 'tupi-halberdier-onager-blackwood', '359.550.492', [12, 6, 12], 1350], ['Tupi', 'tupi-halberdier-onager-blackwood', '2554.2581', [15, 15], 735],
      ['Burmese', 'burmese-elephant-onager-scorpion', undefined, [12, 6, 12], 2550], ['Burmese', 'burmese-elephant-onager-scorpion', '1134.542', [15, 15], 2175],
    ] as const) {
      const bundle = await project(civ, routeId, { pick });
      expect([bundle.batch!.evaluation.rows?.map((row) => row.qty), bundle.batch!.evaluation.totals?.Gold], `${civ}/${routeId}`).toEqual([qtys, gold]);
    }
  });

  it('第 5 批 8 国三档全齐、断金行序与 4 条独科补标精确', async () => {
    const expected = {
      Hindustanis: ['hindustanis-pikeman-trash-zero-gold', { core: [358], choices: [[441], [6]] }, undefined], Goths: ['goths-halberdier-skirmisher-zero-gold', { core: [359, 6] }, undefined],
      Teutons: ['teutons-halberdier-skirmisher-zero-gold', { core: [359, 6] }, undefined], Mongols: ['mongols-pikeman-hussar-zero-gold', { core: [358], choices: [[441], [6]] }, undefined],
      Huns: ['huns-halberdier-hussar-zero-gold', { core: [359], choices: [[441], [6]] }, undefined], Malians: ['malians-pikeman-light-cavalry-zero-gold', { core: [358, 546] }, [577]],
      Vikings: ['vikings-pikeman-skirmisher-zero-gold', { core: [358, 6] }, [463]], Portuguese: ['portuguese-halberdier-skirmisher-zero-gold', { core: [359, 6] }, undefined],
    } as const;
    for (const [civ, [routeId, units, techs]] of Object.entries(expected)) {
      const entry = civFormationContent.find((item) => item.civ === civ)!;
      expect(entry.routes.filter((route) => route.age === 4 && route.candidate !== true).at(-1)?.id, `${civ} low appended`).toBe(routeId);
      const route = findFormationRoute(civ, routeId)!;
      expect([route.age, route.goldTier, route.reviewIssue, route.choiceGoldTiers, route.units, route.techs, route.techs?.includes(47) ?? false], routeId).toEqual([4, 'low', 2358, undefined, units, techs, false]);
      expect(entry.goldTierGaps, civ).toBeUndefined();
      const bundle = await project(civ, routeId);
      expect(bundle.batch!.goldTiers!.cards.map((card) => card.status), civ).toEqual(['available', 'available', 'available']);
      expect(bundle.batch!.goldTiers!.cards[2]).toMatchObject({ active: true, targetRouteId: routeId });
      expect([bundle.batch!.evaluation.rows?.map((row) => row.qty), bundle.batch!.evaluation.totals?.Gold], civ).toEqual([[15, 15], 0]);
    }
    for (const [civ, routeId, spear] of [['Hindustanis', 'hindustanis-pikeman-trash-zero-gold', 358], ['Mongols', 'mongols-pikeman-hussar-zero-gold', 358], ['Huns', 'huns-halberdier-hussar-zero-gold', 359]] as const) {
      const skirmisher = await project(civ, routeId, { pick: '6' });
      expect([skirmisher.batch!.evaluation.rows?.map((row) => [row.unitId, row.qty]), skirmisher.batch!.evaluation.totals?.Gold], civ).toEqual([[[spear, 15], [6, 15]], 0]);
      expect(skirmisher.batch!.goldTiers?.cards[2]).toMatchObject({ active: true, targetRouteId: routeId, targetPick: '6' });
    }
    for (const [routeId, techs] of [['hindustani-handcannon-hussar', [507]], ['goths-huskarl-halberdier', [16, 457]], ['portuguese-arbalest-halberdier-bbc', [573]], ['portuguese-cavalier-gunpowder-bbc', [573]]] as const) {
      expect(civFormationContent.flatMap((entry) => entry.routes).find((route) => route.id === routeId)?.techs, routeId).toEqual(techs);
    }
  });

  it('第 6 批 8 国三档全齐、断金行序、柏柏尔 550 覆写与 5 条独科补标精确', async () => {
    const lowCivs = {
      Burgundians: ['burgundians-halberdier-trash-zero-gold', { core: [359], choices: [[6], [441]] }, undefined, '441', [359, 441]],
      Slavs: ['slavs-halberdier-trash-zero-gold', { core: [359], choices: [[441], [6]] }, [513], '6', [359, 6]],
      Bulgarians: ['bulgarians-halberdier-trash-zero-gold', { core: [359], choices: [[441], [6]] }, undefined, '6', [359, 6]],
      Sicilians: ['sicilians-halberdier-trash-zero-gold', { core: [359], choices: [[546], [6]] }, undefined, '6', [359, 6]],
      Romans: ['romans-halberdier-trash-zero-gold', { core: [359], choices: [[6], [546]] }, undefined, '546', [359, 546]],
      Tatars: ['tatars-halberdier-trash-zero-gold', { core: [359], choices: [[441], [6]] }, undefined, '6', [359, 6]],
      Armenians: ['armenians-halberdier-skirmisher-zero-gold', { core: [359, 6] }, undefined, undefined, undefined],
    } as const;
    for (const [civ, [routeId, units, techs, altPick, altIds]] of Object.entries(lowCivs)) {
      const entry = civFormationContent.find((item) => item.civ === civ)!;
      expect(entry.routes.filter((route) => route.age === 4 && route.candidate !== true).at(-1)?.id, `${civ} appended`).toBe(routeId);
      const route = findFormationRoute(civ, routeId)!;
      expect([route.age, route.goldTier, route.reviewIssue, route.choiceGoldTiers, route.units, route.techs], routeId).toEqual([4, 'low', 2361, undefined, units, techs]);
      expect(entry.goldTierGaps, civ).toBeUndefined();
      const bundle = await project(civ, routeId);
      expect(bundle.batch!.goldTiers!.cards.map((card) => card.status), civ).toEqual(['available', 'available', 'available']);
      expect(bundle.batch!.goldTiers!.cards[2]).toMatchObject({ active: true, targetRouteId: routeId });
      expect([bundle.batch!.evaluation.rows?.map((row) => [row.unitId, row.qty]), bundle.batch!.evaluation.totals?.Gold], civ).toEqual([[[359, 15], ['choices' in units ? units.choices[0][0] : 6, 15]], 0]);
      if (altPick && altIds) {
        const alt = await project(civ, routeId, { pick: altPick });
        expect([alt.batch!.evaluation.rows?.map((row) => [row.unitId, row.qty]), alt.batch!.evaluation.totals?.Gold], `${civ} alt`).toEqual([[[altIds[0], 15], [altIds[1], 15]], 0]);
        expect(alt.batch!.goldTiers?.cards[2]).toMatchObject({ active: true, targetRouteId: routeId, targetPick: altPick });
      }
    }
    const berbersEntry = civFormationContent.find((item) => item.civ === 'Berbers')!;
    const berbersRoute = findFormationRoute('Berbers', 'berbers-heavy-camel-camel-archer-high-gold')!;
    expect(berbersEntry.routes.filter((route) => route.age === 4 && route.candidate !== true).at(-1)?.id).toBe('berbers-heavy-camel-camel-archer-high-gold');
    expect([berbersRoute.age, berbersRoute.goldTier, berbersRoute.reviewIssue, berbersRoute.choiceGoldTiers, berbersRoute.units, berbersRoute.techs, berbersRoute.batchRoleOverrides]).toEqual([
      4, 'high', 2361, undefined, { core: [], choices: [[330, 1009], [330, 550, 1009]] }, [579], { 550: 'siege-burst' },
    ]);
    expect(berbersEntry.goldTierGaps).toBeUndefined();
    const berbersBase = await project('Berbers', 'berbers-heavy-camel-camel-archer-high-gold');
    expect(berbersBase.batch!.goldTiers!.cards.map((card) => card.status)).toEqual(['available', 'available', 'available']);
    expect(berbersBase.batch!.goldTiers!.cards[0]).toMatchObject({ active: true, targetRouteId: 'berbers-heavy-camel-camel-archer-high-gold' });
    expect([berbersBase.batch!.evaluation.rows?.map((row) => [row.unitId, row.qty]), berbersBase.batch!.evaluation.totals?.Gold]).toEqual([[[330, 15], [1009, 15]], 1620]);
    const berbersOnager = await project('Berbers', 'berbers-heavy-camel-camel-archer-high-gold', { pick: '330.550.1009' });
    expect([berbersOnager.batch!.evaluation.rows?.map((row) => [row.unitId, row.qty]), berbersOnager.batch!.evaluation.totals?.Gold]).toEqual([[[330, 12], [550, 6], [1009, 12]], 2106]);
    expect(berbersOnager.batch!.goldTiers!.cards[0]).toMatchObject({ active: true, targetRouteId: 'berbers-heavy-camel-camel-archer-high-gold', targetPick: '330.550.1009' });
    for (const [routeId, techs] of [['slavs-druzhina-infantry-hussar-siege', [513]], ['slavs-halberdier-heavy-scorpion', [513]], ['bulgarians-stirrups-cav-hca-siege', [685]], ['tatars-keshik-hca-trebuchet', [688]], ['berbers-hussar-camel-archer', [579]]] as const) {
      expect(civFormationContent.flatMap((entry) => entry.routes).find((route) => route.id === routeId)?.techs, routeId).toEqual(techs);
    }
  });

  it('第 7 批收官 8 国定档、瞿折罗转正与缺档、吴 550 覆写、马来均衡与 6 条独科补标精确', async () => {
    const lowCivs = {
      Mayans: ['mayans-halberdier-skirmisher-zero-gold', { core: [359, 6] }, [485], [359, 6], undefined, undefined],
      Mapuche: ['mapuche-halberdier-skirmisher-zero-gold', { core: [359], choices: [[6], [185]] }, [1379], [359, 6], '185', [359, 185]],
      Muisca: ['muisca-skirmisher-slinger-pikeman-zero-gold', { core: [], choices: [[6, 185], [358, 6]] }, undefined, [6, 185], '358.6', [358, 6]],
      Khitans: ['khitans-pikeman-skirmisher-hussar-zero-gold', { core: [358], choices: [[6], [441]] }, [1006], [358, 6], '441', [358, 441]],
      Bengalis: ['bengalis-halberdier-trash-zero-gold', { core: [359], choices: [[6], [546]] }, undefined, [359, 6], '546', [359, 546]],
    } as const;
    for (const [civ, [routeId, units, techs, baseIds, altPick, altIds]] of Object.entries(lowCivs)) {
      const entry = civFormationContent.find((item) => item.civ === civ)!;
      expect(entry.routes.filter((route) => route.age === 4 && route.candidate !== true).at(-1)?.id, `${civ} appended`).toBe(routeId);
      const route = findFormationRoute(civ, routeId)!;
      expect([route.age, route.goldTier, route.reviewIssue, route.choiceGoldTiers, route.units, route.techs], routeId).toEqual([4, 'low', 2363, undefined, units, techs]);
      const base = await project(civ, routeId);
      expect([base.batch!.goldTiers!.cards.map((c) => c.status), base.batch!.evaluation.rows?.map((r) => [r.unitId, r.qty]), base.batch!.evaluation.totals?.Gold], civ).toEqual([['available', 'available', 'available'], [[baseIds[0], 15], [baseIds[1], 15]], 0]);
      if (altPick && altIds) {
        const alt = await project(civ, routeId, { pick: altPick });
        expect([alt.batch!.evaluation.rows?.map((r) => [r.unitId, r.qty]), alt.batch!.evaluation.totals?.Gold], `${civ} alt`).toEqual([[[altIds[0], 15], [altIds[1], 15]], 0]);
      }
    }
    const gurjarasPromoted = findFormationRoute('Gurjaras', 'gurjaras-camel-elephant-archer')!;
    expect([gurjarasPromoted.candidate, gurjarasPromoted.goldTier, gurjarasPromoted.techs, gurjarasPromoted.reviewIssue]).toEqual([undefined, 'high', [835, 836], 2363]);
    const gurjarasProj = await project('Gurjaras', 'gurjaras-camel-elephant-archer');
    expect([gurjarasProj.batch!.goldTiers!.activeTierId, gurjarasProj.batch!.goldTiers!.cards.map((c) => c.status), gurjarasProj.batch!.evaluation.rows?.map((r) => [r.unitId, r.qty]), gurjarasProj.batch!.evaluation.totals?.Gold]).toEqual(['high', ['available', 'available', 'natural-gap'], [[330, 15], [875, 15]], 2100]);
    const wuRoute = findFormationRoute('Wu', 'wu-halberdier-onager-ranged')!;
    expect([wuRoute.goldTier, wuRoute.choiceGoldTiers, wuRoute.techs, wuRoute.batchRoleOverrides]).toEqual(['high', undefined, undefined, { 550: 'siege-burst' }]);
    for (const [pick, ids] of [[undefined, [359, 550, 492]], ['1970', [359, 550, 1970]]] as const) {
      const wuProj = await project('Wu', 'wu-halberdier-onager-ranged', { pick });
      expect([wuProj.batch!.evaluation.rows?.map((r) => [r.unitId, r.qty]), wuProj.batch!.evaluation.totals?.Gold]).toEqual([[[ids[0], 12], [ids[1], 6], [ids[2], 12]], 1350]);
    }
    const malayRoute = findFormationRoute('Malay', 'malay-elephant-skirmisher-halb-arb')!;
    expect([malayRoute.goldTier, malayRoute.choiceGoldTiers, malayRoute.techs]).toEqual(['balanced', undefined, undefined]);
    const malayBase = await project('Malay', 'malay-elephant-skirmisher-halb-arb');
    expect([malayBase.batch!.evaluation.rows?.map((r) => [r.unitId, r.qty]), malayBase.batch!.evaluation.totals?.Gold]).toEqual([[[1134, 10], [6, 20]], 455]);
    const malayAlt = await project('Malay', 'malay-elephant-skirmisher-halb-arb', { pick: '359.492' });
    expect([malayAlt.batch!.evaluation.rows?.map((r) => [r.unitId, r.qty]), malayAlt.batch!.evaluation.totals?.Gold]).toEqual([[[359, 15], [492, 15]], 675]);
    for (const [routeId, techs] of [['mapuche-imperial-bolas-hold', [1379, 1380]], ['khitans-steppe-mounted-trebuchet', [1007]], ['khitans-liaodao-rocket-cart', [1006]], ['gurjaras-hussar-elephant-archer', [835, 836]], ['gurjaras-camel-chakram', [835, 836]], ['gurjaras-camel-elephant-archer', [835, 836]]] as const) {
      expect(civFormationContent.flatMap((entry) => entry.routes).find((route) => route.id === routeId)?.techs, routeId).toEqual(techs);
    }
  });

  it('inPlaceError 下 currentHasExactQuote=false，目标卡金差全空且绝不把未知当 0', async () => {
    const bundle = await project('Wei', 'wei-heavy-cavalry-heavy-scorpion', { batchQuery: batch({ total: 1, hasExplicitTotal: true }) });
    const evaluation = bundle.batch!.evaluation;
    const gt = bundle.batch!.goldTiers!;
    expect(evaluation.inPlaceError?.kind).toBe('total-out-of-range');
    expect(evaluation.rows).toBeNull();
    expect(evaluation.totals).toBeNull();
    expect(gt.currentHasExactQuote).toBe(false);
    for (const card of gt.cards) {
      if (card.status === 'available' && !card.active) expect(card.goldDelta).toBeNull();
    }
  });

  it('契丹 1923 支点边界、4 类免金提示与特科勾选前后报价一致', async () => {
    const khitans = await project('Khitans', 'khitans-steppe-mounted-trebuchet');
    expect(khitans.batch!.evaluation.rows?.map((row) => [row.unitId, row.qty])).toEqual([
      [1923, 3],
      [1372, 27],
    ]);
    expect(khitans.batch!.evaluation.totals?.Gold).toBe(1605);
    const khitansHussar = await project('Khitans', 'khitans-steppe-mounted-trebuchet', { pick: '441' });
    expect(khitansHussar.batch!.evaluation.totals?.Gold).toBe(525);

    const malay = await project('Malay', 'malay-two-handed-swordsman-sustain');
    expect(malay.batch!.evaluation.totals?.Gold).toBe(600);
    expect(malay.batch!.evaluation.freeGoldTechHints[0]?.text).toBe('研究强征兵役后，双手剑士训练 0 金，升级费另计。');
    const malayFree = await project('Malay', 'malay-two-handed-swordsman-sustain', { batchQuery: batch({ costTechIds: [625] }) });
    expect(malayFree.batch!.evaluation.totals?.Gold).toBe(0);
    expect(malayFree.batch!.evaluation.freeGoldTechHints[0]?.text).toBe('已研究强征兵役，双手剑士训练 0 金，升级费另计。');

    const persian = await project('Persians', 'persian-savar-crossbow-bombard', { batchQuery: batch({ unlockTechIds: [47] }) });
    expect(persian.batch!.evaluation.totals?.Gold).toBe(2130);
    expect(persian.batch!.evaluation.freeGoldTechHints[0]?.text).toBe('研究波斯步弓手后，弩手训练 0 金，升级费另计。');
    const persianFree = await project('Persians', 'persian-savar-crossbow-bombard', { batchQuery: batch({ unlockTechIds: [47], costTechIds: [488] }) });
    expect(persianFree.batch!.evaluation.totals?.Gold).toBe(1500);
    expect(persianFree.batch!.evaluation.freeGoldTechHints[0]?.text).toBe('已研究波斯步弓手，弩手训练 0 金，升级费另计。');

    const magyar = await project('Magyars', 'magyars-huszar-hca');
    expect(magyar.batch!.evaluation.totals?.Gold).toBe(1870);
    const magyarFree = await project('Magyars', 'magyars-huszar-hca', { batchQuery: batch({ costTechIds: [514] }) });
    expect(magyarFree.batch!.evaluation.totals?.Gold).toBe(1240);
    expect(magyarFree.batch!.evaluation.freeGoldTechHints[0]?.affectedUnitNames).toEqual(['精锐马扎尔骠骑']);

    const incas = await project('Incas', 'incas-halberdier-slinger-zero-gold');
    expect(incas.batch!.evaluation.totals?.Gold).toBe(0);
    expect(incas.batch!.goldTiers?.activeTierId).toBe('low');
    const tupi = await project('Tupi', 'tupi-champi-slinger');
    expect(tupi.batch!.evaluation.totals?.Gold).toBeGreaterThan(0);
    expect(tupi.batch!.goldTiers?.activeTierId).toBe('balanced');
  });
});

describe('2340 省金档新增耗金预警', () => {
  it('马来省金对攻城器：探测解锁 47 后在未选/已选强征兵役两种状态均准确触发', async () => {
    const enemy = { mode: 'kind' as const, kind: 'siege' as const, exampleActive: false };
    const before = await project('Malay', 'malay-two-handed-swordsman-sustain', { enemy });
    expect(before.batch!.lowTierGoldWarning).toMatchObject({ active: true, warn: true, adopted: false, hasTightFallback: false, probedUnlockIds: [47] });
    expect(before.directed.match?.proposal?.addedIds).toEqual([36]);

    const freeTech = await project('Malay', 'malay-two-handed-swordsman-sustain', { enemy, batchQuery: batch({ costTechIds: [625] }) });
    expect(freeTech.batch!.lowTierGoldWarning).toMatchObject({ active: true, warn: true, probedUnlockIds: [47] });
  });

  it('魏省金对步兵正例、对快攻反例；合成 tightFallback 时仅透传真实存在标志', async () => {
    const infantry = await project('Wei', 'wei-hussar-elite-skirmisher', { enemy: { mode: 'kind', kind: 'infantry', exampleActive: false } });
    expect(infantry.batch!.lowTierGoldWarning).toMatchObject({ active: true, warn: true, hasTightFallback: false, probedUnlockIds: [] });
    expect(infantry.directed.match?.proposal?.addedIds).toEqual([24]);

    const rush = await project('Wei', 'wei-hussar-elite-skirmisher', { enemy: { mode: 'kind', kind: 'rush', exampleActive: false } });
    expect(rush.batch!.lowTierGoldWarning).toMatchObject({ active: true, warn: false, hasTightFallback: false });
    expect(rush.directed.match?.proposal?.addedIds).toEqual([359]);

    const directed = {
      ...infantry.directed,
      match: {
        ...infantry.directed.match!,
        proposal: {
          ...infantry.directed.match!.proposal!,
          tightFallback: { headline: '金紧先守', reason: '合成单测验证标志位。' },
        },
      },
    };
    const synthetic = evaluateLowTierGoldWarning({ directed, evaluation: infantry.batch!.evaluation, catalog, activeTierId: 'low' });
    expect(synthetic.warn).toBe(true);
    expect(synthetic.hasTightFallback).toBe(true);
  });

  it('候选、高/均衡档与金紧退路不触发省金预警', async () => {
    const high = await project('Wei', 'wei-heavy-cavalry-heavy-scorpion', { enemy: { mode: 'kind', kind: 'infantry', exampleActive: false } });
    expect(high.batch!.lowTierGoldWarning.active).toBe(false);
    const candidate = await project('Incas', 'incas-champi-candidate', {
      enemy: { mode: 'kind', kind: 'infantry', exampleActive: false },
    });
    expect(candidate.batch!.lowTierGoldWarning.active).toBe(false);
    const tight = await project('Wei', 'wei-hussar-elite-skirmisher', {
      enemy: { mode: 'kind', kind: 'infantry', exampleActive: false },
    });
    const directed = { ...tight.directed, tightActive: true };
    const warning = evaluateLowTierGoldWarning({ directed, evaluation: tight.batch!.evaluation, catalog, activeTierId: 'low' });
    expect(warning.active).toBe(false);
    expect(warning.warn).toBe(false);
  });
});
