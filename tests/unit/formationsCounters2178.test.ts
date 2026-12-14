import { statSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadTrees } from '../../src/data';
import { CIV_FORMATION_COUNTERS } from '../../src/data/civFormationCounters';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { findFormationRoute, formationRoutesForAge, projectFormationRoute, projectFormationWithEnemy } from '../../src/domain/civFormations';
import {
  buildDirectedDuelLink,
  findAmbiguousSpecificMatches,
  isDeclaredTechEffective,
  matchFormationCounter,
  routeVerifiedCombinations,
} from '../../src/domain/formationCounters';
import {
  ENEMY_THREAT_KINDS,
  isEligibleEnemyLandUnit,
  listEnemyLandUnits,
  type EnemyIntel,
} from '../../src/domain/formationEnemyCatalog';
import { buildFormationsSearch, parseFormationsQuery } from '../../src/domain/formationRoute';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { unitAvailable } from '../../src/domain/unitAvailability';
import { describeDirectedFormationActions } from '../../src/features/formations/logic/formationActions';

let trees: Trees;
let catalog: { core: typeof CORE; trees: Trees };

beforeAll(async () => {
  trees = await loadTrees();
  catalog = { core: CORE, trees };
});

function paramsOf(href: string): URLSearchParams {
  const q = href.indexOf('?');
  return new URLSearchParams(q >= 0 ? href.slice(q + 1) : '');
}

describe('13-key formations URL protocol & hold coexistence boundaries', () => {
  it('parses valid enemy, action, hold coexistence and canonicalizes civ/ec casing', () => {
    const q1 = parseFormationsQuery('?civ=turks&age=4&ec=franks&ea=4&enemy=569.6&partner=known&act=330.5.36&field=1&hold=330.5.36', civs);
    expect(q1.kind).toBe('civ');
    if (q1.kind !== 'civ') return;
    expect(q1.civ).toBe('Turks');
    expect(q1.needsCanonicalize).toBe(true);
    expect(q1.canonicalSearch).toContain('civ=Turks');
    expect(q1.canonicalSearch).toContain('ec=Franks');
    expect(q1.enemy).toEqual({
      kind: 'valid',
      intel: { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'known', partnerUnitId: 6, testSeenOnly: false },
    });
    expect(q1.action).toEqual({
      kind: 'valid',
      values: { tight: false, act: [330, 5, 36], field: true, hold: [330, 5, 36] },
    });

    const q2 = parseFormationsQuery('?civ=Britons&age=2&kind=rush&eg=1&hold=4.93', civs);
    expect(q2.kind).toBe('civ');
    if (q2.kind !== 'civ') return;
    expect(q2.enemy).toEqual({ kind: 'valid', intel: { mode: 'kind', kind: 'rush', exampleActive: true } });
    expect(q2.action).toEqual({ kind: 'valid', values: { tight: false, field: false, hold: [4, 93] } });

    const serialized = buildFormationsSearch({
      civ: 'Armenians',
      age: 4,
      route: 'armenians-composite-bowman-infantry',
      ec: 'Japanese',
      ea: 4,
      enemy: '567.492',
      partner: 'known',
      act: '1802.567',
      tech: '921',
    });
    expect(serialized).toBe(
      '?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&ec=Japanese&ea=4&enemy=567.492&partner=known&act=1802.567&tech=921',
    );
  });

  it('rejects duplicate, conflicting, malformed, and missing-civ enemy/action params', () => {
    expect(parseFormationsQuery('?kind=rush', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-enemy' });
    expect(parseFormationsQuery('?hold=330.5.36', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-enemy' });

    const badEnemyUrls = [
      '?civ=Turks&age=4&kind=rush&ec=Franks&ea=4&enemy=569&partner=none',
      '?civ=Turks&age=4&kind=rush&wing=rush',
      '?civ=Turks&age=4&kind=rush&wing=skirm&eg=1',
      '?civ=Turks&age=4&kind=rush&eg=2',
      '?civ=Turks&age=4&ec=Franks&ea=4&enemy=569&partner=known',
      '?civ=Turks&age=4&ec=Franks&ea=4&enemy=569.6&partner=none',
      '?civ=Turks&age=4&ec=Franks&ea=4&enemy=569.569&partner=known',
      '?civ=Turks&age=4&ec=Franks&ea=4&enemy=569&partner=none&seen=1',
      '?civ=Turks&age=4&ec=Atlantis&ea=4&enemy=569&partner=none',
      '?civ=Turks&age=4&kind=rush&kind=archer',
    ];
    for (const url of badEnemyUrls) {
      const parsed = parseFormationsQuery(url, civs);
      expect(parsed.kind, url).toBe('civ');
      if (parsed.kind === 'civ') expect(parsed.enemy.kind, url).toBe('invalid');
    }

    const badActionUrls = [
      '?civ=Turks&age=4&tight=1',
      '?civ=Turks&age=4&act=330.5.36',
      '?civ=Turks&age=4&field=1',
      '?civ=Turks&age=4&ec=Franks&ea=4&enemy=569.6&partner=known&tight=1&act=330.5.36',
      '?civ=Turks&age=4&hold=330.330',
      '?civ=Turks&age=4&ec=Franks&ea=4&enemy=569.6&partner=known&tech=abc',
    ];
    for (const url of badActionUrls) {
      const parsed = parseFormationsQuery(url, civs);
      expect(parsed.kind, url).toBe('civ');
      if (parsed.kind === 'civ') expect(parsed.action.kind, url).toBe('invalid');
    }
  });
});

describe('Enemy land unit catalog & explicit B-side PK blockers', () => {
  it('filters land units accurately per civ & age (Armenians, Franks, Celts, Cumans, excludes 1260/navy/eco)', () => {
    const check = (civ: string, age: 2 | 3 | 4, uid: number) => {
      const u = CORE.unitById[uid];
      return u ? isEligibleEnemyLandUnit(catalog, civ, age, u) : false;
    };
    expect(check('Armenians', 3, 359)).toBe(true);
    expect(check('Armenians', 3, 567)).toBe(true);
    expect(check('Armenians', 3, 1800)).toBe(true);
    expect(check('Armenians', 3, 1802)).toBe(false);
    expect(check('Franks', 3, 38)).toBe(true);
    expect(check('Franks', 3, 569)).toBe(false);
    expect(check('Celts', 2, 280)).toBe(false);
    expect(check('Cumans', 2, 1258)).toBe(true);
    expect(check('Cumans', 4, 1260)).toBe(false);
    expect(check('Franks', 4, 331)).toBe(true); // Allowed in picker for honest reporting
    expect(check('Franks', 4, 83)).toBe(false); // Villager
    expect(check('Franks', 4, 125)).toBe(false); // Monk
    expect(check('Franks', 4, 539)).toBe(false); // Galley

    const franksMain = listEnemyLandUnits(catalog, 'Franks', 4);
    expect(franksMain.some((u) => u.id === 569)).toBe(true);
    const franksPartner = listEnemyLandUnits(catalog, 'Franks', 4, 569);
    expect(franksPartner.some((u) => u.id === 569)).toBe(false);
  });

  it('explicitly blocks enemy B-side 331 (Trebuchet) as well as 1263/1105/440 without stripping rows', () => {
    const cases: readonly [string, 2 | 3 | 4, number[]][] = [
      ['Franks', 4, [569, 331]],
      ['Tatars', 4, [441, 1263]],
      ['Franks', 3, [38, 1105]],
      ['Franks', 3, [38, 440]],
    ];
    for (const [bCiv, bAge, bUnits] of cases) {
      const res = buildDirectedDuelLink({
        ourCiv: 'Turks',
        ourAge: 4,
        effectiveOurUnits: [441, 5, 36],
        bSide: { civ: bCiv, age: bAge, unitIds: bUnits, isExample: false, seenOnly: false },
        aTechIds: [],
        catalog,
      });
      expect(res.duelHref, `${bCiv} ${bUnits.join('+')}`).toBeUndefined();
      expect(res.enemyUnsupportedUnits.length, `${bCiv} ${bUnits.join('+')}`).toBeGreaterThan(0);
    }
  });
});

describe('Four core matchup groups, zero tie ambiguity, Armenians 921 & hold four-state', () => {
  it('has zero specificity ties across all configured specificMatchups', () => {
    for (const rule of CIV_FORMATION_COUNTERS.specificMatchups) {
      const routeId = rule.ourRouteIds?.[0];
      const route = routeId ? findFormationRoute(rule.ourCiv, routeId) : formationRoutesForAge(rule.ourCiv, rule.ourAge)[0];
      expect(route, rule.id).toBeTruthy();
      const baseUnits = [...new Set([...route!.units.core, ...(route!.units.choices?.[0] ?? [])])];
      const em = rule.enemyMatch;
      const ec = em.civs?.[0] ?? 'Franks';
      const ea = em.ages?.[0] ?? rule.ourAge;
      const mainId = em.mainUnitIds?.[0] ?? 569;
      const pm = em.partnerMode?.[0] ?? 'none';
      const partnerId = pm === 'known' ? (em.partnerUnitIds?.[0] ?? 6) : undefined;
      const ties = findAmbiguousSpecificMatches({
        ourCiv: rule.ourCiv,
        ourAge: rule.ourAge,
        route: route!,
        baseUnits,
        enemy: { mode: 'specific', civ: ec, age: ea, mainUnitId: mainId, partnerMode: pm, ...(partnerId ? { partnerUnitId: partnerId } : {}), testSeenOnly: false },
        catalog,
      });
      expect(ties, `tie on ${rule.id}`).toEqual([]);
    }
  });

  it('verifies Turks 441+5+36 matchups, reversed B order 6.569, field=1 requireAdopted & hold four-state', async () => {
    const route = findFormationRoute('Turks', 'turks-hussar-handcannon')!;

    // 1. Franks 569+6: field=1 rejected without act, accepted with act=330.5.36
    const enemySkirm: EnemyIntel = { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'known', partnerUnitId: 6, testSeenOnly: false };
    const noActField = (await projectFormationWithEnemy('Turks', route, catalog, { enemy: enemySkirm, selection: { field: true } }))!;
    expect(noActField.directed.adjustmentError).toContain('所选调整与当前路线或敌情不符');
    expect(noActField.directed.duel.duelHref).toBeUndefined();

    const adopted = (await projectFormationWithEnemy('Turks', route, catalog, { enemy: enemySkirm, selection: { act: [330, 5, 36] } }))!;
    expect(adopted.directed.effectiveOurUnits).toEqual([330, 5, 36]);
    expect(adopted.directed.canToggleFieldDrop).toBe(true);
    const duelDec = decodeMixedDuel(paramsOf(adopted.directed.duel.duelHref!));
    expect(duelDec.errors).toEqual([]);
    expect(duelDec.input.a.techs).toEqual([]);
    expect(duelDec.input.b.techs).toEqual([]);
    expect(duelDec.input.b.rows).toEqual([{ uid: '569', qty: '10' }, { uid: '6', qty: '10' }]);
    const prodDec = decodeProduction(`?${paramsOf(adopted.directed.productionHref!).toString()}`);
    expect(prodDec.errors).toEqual([]);
    expect(prodDec.config.techs).toEqual([47]);
    expect(prodDec.config.rows).toEqual([
      { unit: 330, building: 101, count: '1' },
      { unit: 5, building: 87, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);

    // Reversed B order 6.569 still matches rule and preserves [6, 569] in PK
    const reversedB: EnemyIntel = { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 6, partnerMode: 'known', partnerUnitId: 569, testSeenOnly: false };
    const revRes = (await projectFormationWithEnemy('Turks', route, catalog, { enemy: reversedB, selection: { act: [330, 5, 36], field: true } }))!;
    expect(revRes.directed.effectiveOurUnits).toEqual([330, 5]);
    const revDuel = decodeMixedDuel(paramsOf(revRes.directed.duel.duelHref!));
    expect(revDuel.input.a.rows.map((r) => r.uid)).toEqual(['330', '5']);
    expect(revDuel.input.b.rows.map((r) => r.uid)).toEqual(['6', '569']);

    // Hold coexistence Path A/B + forged hold rejection
    const verified = routeVerifiedCombinations('Turks', 4, route, CIV_FORMATION_COUNTERS, catalog);
    expect(verified).toContainEqual([330, 5, 36]);
    expect(verified).toContainEqual([330, 5]);
    const holdWithNewEnemy = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'kind', kind: 'archer', exampleActive: false },
      selection: { hold: [330, 5] },
    }))!;
    expect(holdWithNewEnemy.directed.adjustmentError).toBeNull();
    expect(holdWithNewEnemy.directed.holdActive).toBe(true);
    expect(holdWithNewEnemy.directed.effectiveOurUnits).toEqual([330, 5]);

    const forgedHold = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'none' },
      selection: { hold: [5, 330, 36] },
    }))!;
    expect(forgedHold.directed.adjustmentError).toContain('所选调整与当前路线或敌情不符');

    // Unknown vs pure vs partial vs excluded vs halb+arb
    const unk = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'unknown', testSeenOnly: false },
    }))!;
    expect(unk.directed.duel.duelHref).toBeUndefined();
    expect(unk.directed.match?.coverage).toBe('insufficient');

    const seen = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'unknown', testSeenOnly: true },
    }))!;
    expect(seen.directed.duel.duelHref).toBeTruthy();

    const pure = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'none', testSeenOnly: false },
    }))!;
    expect(pure.directed.match?.ruleId).toBe('turks-imp-vs-paladin-pure');

    const partial = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'specific', civ: 'Franks', age: 4, mainUnitId: 569, partnerMode: 'known', partnerUnitId: 359, testSeenOnly: false },
    }))!;
    expect(partial.directed.match?.coverage).toBe('partial');

    const cataphract = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'specific', civ: 'Byzantines', age: 4, mainUnitId: 553, partnerMode: 'known', partnerUnitId: 6, testSeenOnly: false },
    }))!;
    expect(cataphract.directed.match?.coverage).toBe('none');
    expect(cataphract.directed.match?.proposal).toBeNull();

    const halbArb = (await projectFormationWithEnemy('Turks', route, catalog, {
      enemy: { mode: 'specific', civ: 'Britons', age: 4, mainUnitId: 359, partnerMode: 'known', partnerUnitId: 492, testSeenOnly: false },
    }))!;
    expect(halbArb.directed.match?.headline).toBe('火枪手守住距离，翼骑兵避开长戟');
    expect(halbArb.directed.effectiveOurUnits).toEqual([441, 5, 36]);
  });

  it('verifies Armenians 1802/359/567/921 two-step tech ef !== null, Burgundians 1699+5 & Hindustanis 1749+207', async () => {
    const armRoute = findFormationRoute('Armenians', 'armenians-composite-bowman-infantry')!;
    const jpEnemy: EnemyIntel = { mode: 'specific', civ: 'Japanese', age: 4, mainUnitId: 567, partnerMode: 'known', partnerUnitId: 492, testSeenOnly: false };

    // 921 ef !== null check: true for 567, false for 1802/359
    expect(isDeclaredTechEffective(catalog, 'Armenians', 4, { techId: 921, requiredUnitId: 567, toggleLabel: '', scopeNote: '' }, [1802, 567])).toBe(true);
    expect(isDeclaredTechEffective(catalog, 'Armenians', 4, { techId: 921, requiredUnitId: 1802, toggleLabel: '', scopeNote: '' }, [1802, 359])).toBe(false);
    expect(isDeclaredTechEffective(catalog, 'Armenians', 4, { techId: 921, requiredUnitId: 359, toggleLabel: '', scopeNote: '' }, [1802, 359])).toBe(false);

    // Non-champion lineup with tech=921 rejected
    const badTech = (await projectFormationWithEnemy('Armenians', armRoute, catalog, { enemy: jpEnemy, selection: { tech: [921] } }))!;
    expect(badTech.directed.adjustmentError).toContain('所选调整与当前路线或敌情不符');

    // Adopted 1802+567 + tech=921: PK ma.techs=['921'], mb.techs=[], prod techs=[]
    const armWith921 = (await projectFormationWithEnemy('Armenians', armRoute, catalog, {
      enemy: jpEnemy,
      selection: { act: [1802, 567], tech: [921] },
    }))!;
    expect(armWith921.directed.adjustmentError).toBeNull();
    const armDuel = decodeMixedDuel(paramsOf(armWith921.directed.duel.duelHref!));
    expect(armDuel.input.a.techs).toEqual(['921']);
    expect(armDuel.input.b.techs).toEqual([]);
    expect(armDuel.input.a.rows.map((r) => r.uid)).toEqual(['1802', '567']);
    const armProd = decodeProduction(`?${paramsOf(armWith921.directed.productionHref!).toString()}`);
    expect(armProd.config.techs).toEqual([]);
    expect(armProd.config.rows).toEqual([{ unit: 1802, building: 82, count: '1' }, { unit: 567, building: 12, count: '1' }]);

    // Burgundians 359+5+36 -> 1699+5 with Chemistry 47 in production
    const burgRoute = findFormationRoute('Burgundians', 'burgundians-halberdier-handcannon-bbc')!;
    const burgRes = (await projectFormationWithEnemy('Burgundians', burgRoute, catalog, {
      enemy: { mode: 'specific', civ: 'Britons', age: 4, mainUnitId: 359, partnerMode: 'known', partnerUnitId: 492, testSeenOnly: false },
      selection: { act: [1699, 5] },
    }))!;
    const burgProd = decodeProduction(`?${paramsOf(burgRes.directed.productionHref!).toString()}`);
    expect(burgProd.config.techs).toEqual([47]);
    expect(burgProd.config.rows).toEqual([{ unit: 1699, building: 12, count: '1' }, { unit: 5, building: 87, count: '1' }]);

    // Hindustanis 1749+5 -> 1749+207 order preserved, no 47 in production, assumed 840 continuation
    const hindRoute = findFormationRoute('Hindustanis', 'hindustani-ghulam-escort')!;
    const hindRes = (await projectFormationWithEnemy('Hindustanis', hindRoute, catalog, {
      enemy: { mode: 'specific', civ: 'Magyars', age: 4, mainUnitId: 569, partnerMode: 'known', partnerUnitId: 492, testSeenOnly: false },
      selection: { act: [1749, 207] },
    }))!;
    const hindProd = decodeProduction(`?${paramsOf(hindRes.directed.productionHref!).toString()}`);
    expect(hindProd.config.techs).toEqual([]);
    expect(hindProd.config.rows).toEqual([{ unit: 1749, building: 82, count: '1' }, { unit: 207, building: 101, count: '1' }]);
  });
});

describe('11 revised Imperial overrides, Danes 4-row fail-closed & full 1,008-cell coverage', () => {
  it('verifies all 11 revised Imperial overrides + Bohemians Castle + Sicilians independent field=1', async () => {
    const checks: readonly {
      civ: string;
      age: 2 | 3 | 4;
      routeId: string;
      kind: (typeof ENEMY_THREAT_KINDS)[number];
      expectedUnits: number[];
      expectedProdTechs: number[];
      expectDuelBlocked?: boolean;
      expectFieldDropWithoutAct?: number;
    }[] = [
      { civ: 'Aztecs', age: 4, routeId: 'aztecs-garland-infantry', kind: 'infantry', expectedUnits: [752, 726], expectedProdTechs: [] },
      { civ: 'Berbers', age: 4, routeId: 'berbers-camel-genitour-zero-castle', kind: 'infantry', expectedUnits: [1012, 5], expectedProdTechs: [47] },
      { civ: 'Bulgarians', age: 4, routeId: 'bulgarians-bagains-ths-siege', kind: 'siege', expectedUnits: [473, 588, 441], expectedProdTechs: [] },
      { civ: 'Burmese', age: 4, routeId: 'burmese-champion-skirmisher', kind: 'siege', expectedUnits: [567, 6, 36], expectedProdTechs: [47] },
      { civ: 'Danes', age: 4, routeId: 'danes-jomsviking-so-skirmisher', kind: 'siege', expectedUnits: [2712, 588, 6, 546], expectedProdTechs: [], expectDuelBlocked: true },
      { civ: 'Dravidians', age: 4, routeId: 'dravidians-champion-skirmisher', kind: 'siege', expectedUnits: [567, 6, 36], expectedProdTechs: [47] },
      { civ: 'Goths', age: 4, routeId: 'goths-huskarl-halberdier', kind: 'spear', expectedUnits: [761, 567], expectedProdTechs: [16] },
      { civ: 'Goths', age: 4, routeId: 'goths-huskarl-halberdier', kind: 'siege', expectedUnits: [761, 359, 36], expectedProdTechs: [16, 47] },
      { civ: 'Gurjaras', age: 4, routeId: 'gurjaras-hussar-elephant-archer', kind: 'spear', expectedUnits: [441, 5], expectedProdTechs: [47] },
      { civ: 'Sicilians', age: 4, routeId: 'sicilians-serjeant-light-cavalry', kind: 'skirm', expectedUnits: [1661, 546, 331], expectedProdTechs: [], expectFieldDropWithoutAct: 331 },
      { civ: 'Sicilians', age: 4, routeId: 'sicilians-serjeant-light-cavalry', kind: 'siege', expectedUnits: [1661, 546, 331], expectedProdTechs: [], expectFieldDropWithoutAct: 331 },
      { civ: 'Bohemians', age: 3, routeId: 'bohemians-castle-crossbowmen', kind: 'infantry', expectedUnits: [5], expectedProdTechs: [47] },
    ];

    for (const c of checks) {
      const route = findFormationRoute(c.civ, c.routeId)!;
      expect(route, `${c.civ}:${c.routeId}`).toBeTruthy();
      const enemy: EnemyIntel = { mode: 'kind', kind: c.kind, exampleActive: true };
      const initial = (await projectFormationWithEnemy(c.civ, route, catalog, { enemy }))!;
      expect(initial.directed.match?.proposal?.proposedUnits, `${c.civ}:${c.kind}`).toEqual(c.expectedUnits);

      const adopted = initial.directed.match?.proposal?.unchanged
        ? initial
        : (await projectFormationWithEnemy(c.civ, route, catalog, { enemy, selection: { act: c.expectedUnits } }))!;
      const prod = decodeProduction(`?${paramsOf(adopted.directed.productionHref!).toString()}`);
      expect(prod.errors, `${c.civ}:${c.kind} prod`).toEqual([]);
      expect(prod.config.rows.map((r) => r.unit), `${c.civ}:${c.kind} prod rows`).toEqual(c.expectedUnits);
      expect([...prod.config.techs].sort((a, b) => a - b), `${c.civ}:${c.kind} prod techs`).toEqual(c.expectedProdTechs);

      if (c.expectDuelBlocked) {
        expect(adopted.directed.duel.duelHref, `${c.civ} 4-row PK blocked`).toBeUndefined();
        expect(adopted.directed.duel.ourTooManyRows).toBe(true);
        const desc = describeDirectedFormationActions(adopted.directed);
        expect(desc.duelHref).toBeUndefined();
        expect(desc.partialNotes.some((n) => n.includes('3 行上限'))).toBe(true);
      } else {
        expect(adopted.directed.duel.duelHref, `${c.civ}:${c.kind} PK`).toBeTruthy();
        const duel = decodeMixedDuel(paramsOf(adopted.directed.duel.duelHref!));
        expect(duel.errors).toEqual([]);
        expect(duel.input.a.techs).toEqual([]);
        expect(duel.input.b.techs).toEqual([]);
      }

      if (c.expectFieldDropWithoutAct !== undefined) {
        expect(initial.directed.canToggleFieldDrop).toBe(true);
        const dropped = (await projectFormationWithEnemy(c.civ, route, catalog, { enemy, selection: { field: true } }))!;
        expect(dropped.directed.adjustmentError).toBeNull();
        expect(dropped.directed.effectiveOurUnits).toEqual(c.expectedUnits.filter((id) => id !== c.expectFieldDropWithoutAct));
        expect(routeVerifiedCombinations(c.civ, c.age, route, CIV_FORMATION_COUNTERS, catalog)).toContainEqual(dropped.directed.effectiveOurUnits);
      }
    }
  });

  it('audits all 168 formal grids × 6 threat kinds (1,008 cells) with zero illegal units and round-trip two-tool decoding', async () => {
    let checked = 0;
    let feudalSiegeUnconfirmed = 0;
    let fourRowBlocked = 0;

    for (const entry of civFormationContent) {
      for (const age of [2, 3, 4] as const) {
        const formal = formationRoutesForAge(entry.civ, age).filter((r) => r.candidate !== true);
        expect(formal.length, `${entry.civ} age ${age}`).toBeGreaterThan(0);
        const route = formal[0]!;
        const baseView = (await projectFormationRoute(entry.civ, route, catalog))!;

        for (const kind of ENEMY_THREAT_KINDS) {
          checked += 1;
          const noExample = matchFormationCounter({
            ourCiv: entry.civ,
            ourAge: age,
            route,
            baseUnits: baseView.activeUnits.map((u) => u.id),
            enemy: { mode: 'kind', kind, exampleActive: false },
            catalog,
          });
          expect(noExample, `${entry.civ} ${age} ${kind}`).toBeTruthy();
          if (age === 2 && kind === 'siege') {
            expect(noExample!.coverage).toBe('insufficient');
            feudalSiegeUnconfirmed += 1;
          }

          const withExample = (await projectFormationWithEnemy(entry.civ, route, catalog, {
            enemy: { mode: 'kind', kind, exampleActive: true },
          }))!;
          const proposed = withExample.directed.match?.proposal?.proposedUnits ?? withExample.directed.effectiveOurUnits;
          for (const uid of proposed) {
            expect(uid).not.toBe(1260);
            expect(unitAvailable(catalog, entry.civ, uid, age), `${entry.civ} age ${age} unit ${uid}`).toBe(true);
          }

          const finalProj =
            withExample.directed.match?.proposal && !withExample.directed.match.proposal.unchanged
              ? (await projectFormationWithEnemy(entry.civ, route, catalog, {
                  enemy: { mode: 'kind', kind, exampleActive: true },
                  selection: { act: proposed },
                }))!
              : withExample;

          const prod = decodeProduction(`?${paramsOf(finalProj.directed.productionHref!).toString()}`);
          expect(prod.errors, `${entry.civ} ${age} ${kind} prod`).toEqual([]);
          expect(prod.config.rows.every((r) => r.count === '1')).toBe(true);

          if (finalProj.directed.duel.ourTooManyRows) {
            expect(finalProj.directed.duel.duelHref).toBeUndefined();
            fourRowBlocked += 1;
          } else {
            expect(finalProj.directed.duel.duelHref, `${entry.civ} ${age} ${kind} duel`).toBeTruthy();
            const duel = decodeMixedDuel(paramsOf(finalProj.directed.duel.duelHref!));
            expect(duel.errors, `${entry.civ} ${age} ${kind} duel decode`).toEqual([]);
            expect(duel.input.a.techs).toEqual([]);
            expect(duel.input.b.techs).toEqual([]);
          }
        }
      }
    }

    expect(checked).toBe(1008);
    expect(feudalSiegeUnconfirmed).toBe(56);
    expect(fourRowBlocked).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('enforces the combined <= 451,924 B byte budget across all three formation content JSON files', () => {
    const totalBytes =
      statSync('data/content/civ-formations.json').size +
      statSync('data/content/civ-formation-playbooks.json').size +
      statSync('data/content/civ-formation-counters.json').size;
    expect(totalBytes).toBeLessThanOrEqual(451_924);
  });

  it('supports multi-hop hold + adopt + clear closures without false conflict while still rejecting forged holds', async () => {
    const britonsFeudal = findFormationRoute('Britons', 'britons-archer-progression')!;
    const verified = routeVerifiedCombinations('Britons', 2, britonsFeudal, CIV_FORMATION_COUNTERS, catalog);
    expect(verified).toContainEqual([4, 93]);
    expect(verified).toContainEqual([4, 93, 448]);
    expect(verified).toContainEqual([7, 93]);
    expect(verified).not.toContainEqual([93, 4]);

    // Step 1: hold [4, 93] + skirm -> adopt [4, 93, 448] -> clear enemy -> hold [4, 93, 448]
    const step1 = (await projectFormationWithEnemy('Britons', britonsFeudal, catalog, {
      enemy: { mode: 'kind', kind: 'skirm', exampleActive: false },
      selection: { hold: [4, 93], act: [4, 93, 448] },
    }))!;
    expect(step1.directed.adjustmentError).toBeNull();
    expect(step1.directed.effectiveOurUnits).toEqual([4, 93, 448]);

    const cleared2Hop = (await projectFormationWithEnemy('Britons', britonsFeudal, catalog, {
      enemy: { mode: 'none' },
      selection: { hold: [4, 93, 448] },
    }))!;
    expect(cleared2Hop.directed.adjustmentError).toBeNull();
    expect(cleared2Hop.directed.holdActive).toBe(true);
    expect(cleared2Hop.directed.effectiveOurUnits).toEqual([4, 93, 448]);

    // Step 2: from hold [4, 93, 448], switch to archer -> adopt [4, 93, 448, 7] -> clear -> still verified
    const step2 = (await projectFormationWithEnemy('Britons', britonsFeudal, catalog, {
      enemy: { mode: 'kind', kind: 'archer', exampleActive: false },
      selection: { hold: [4, 93, 448] },
    }))!;
    const nextProposed = step2.directed.match?.proposal?.proposedUnits ?? [];
    expect(nextProposed).toEqual([4, 93, 448, 7]);
    const cleared3Hop = (await projectFormationWithEnemy('Britons', britonsFeudal, catalog, {
      enemy: { mode: 'none' },
      selection: { hold: nextProposed },
    }))!;
    expect(cleared3Hop.directed.adjustmentError).toBeNull();
    expect(cleared3Hop.directed.effectiveOurUnits).toEqual([4, 93, 448, 7]);

    // Forged order & illegal unit still rejected
    const forgedOrder = (await projectFormationWithEnemy('Britons', britonsFeudal, catalog, {
      enemy: { mode: 'none' },
      selection: { hold: [93, 4] },
    }))!;
    expect(forgedOrder.directed.adjustmentError).toContain('所选调整与当前路线或敌情不符');
    const forgedUnit = (await projectFormationWithEnemy('Britons', britonsFeudal, catalog, {
      enemy: { mode: 'none' },
      selection: { hold: [4, 569] },
    }))!;
    expect(forgedUnit.directed.adjustmentError).toContain('所选调整与当前路线或敌情不符');
  });
});
