import { createElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { armyResearchChoices, evaluateArmyCost, researchResolver, type ArmyCostConfig } from '../../src/domain/armyCost';
import { encodeArmyCost } from '../../src/domain/armyCostConfig';
import { armyResearchConditions } from '../../src/domain/armyResearchEvidence';
import { researchPrice } from '../../src/domain/armyResearchRules';
import { resolveLegacyDashboardRedirect } from '../../src/domain/dashboardLegacyRedirect';
import { boardAnchorTarget } from '../../src/domain/dashboardUrl';
import { imperialFarmWoodCost, resolveImperialSteadyMaxSplit, resolveImperialSteadyPopCapMilli } from '../../src/domain/formationImperialSteadyRules';
import { parseFormationSteadyParams } from '../../src/domain/formationSteadyRoute';
import { prepareTechFilterReachability } from '../../src/domain/garrison/techFilterReachability';
import { getGarrisonTechs } from '../../src/domain/garrison/techFilter';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrisonGeneral';
import { freeGarrisonTechs, GARRISON_TECH_DATA } from '../../src/domain/garrisonTechs';
import { collectBuildingCombatTechs, computeEraMixedCombatTechIdsWithBuildings } from '../../src/domain/mixedBuildingTechs';
import type { MixedDuelInput, MixedSideInput } from '../../src/domain/mixedDuelParams';
import { calculateSiege } from '../../src/domain/siege';
import { buildSiegeDuelHref, collectDefenseBuildingCombatTechIds } from '../../src/domain/siegeDuelLink';
import { isSiegeCostOnlyTech, isSiegeSpeedOnlyTech, siegeArmorTechs, siegeAttackerTechs } from '../../src/domain/siegeTechs';
import { decodeSiegeWithTrim } from '../../src/domain/siegeUrl';
import type { Building, Trees } from '../../src/domain/types';
import CivDetail from '../../src/features/civs/components/CivDetail';
import CivList from '../../src/features/civs/components/CivList';
import { normalizeBrowseFilters, typeLabel } from '../../src/features/civs/logic/browse';
import { availableDefenseBuildings, getMixedBuildingGarrisonCandidates, resolveMixedBuildingSlot } from '../../src/features/duel/logic/mixedBuildings';
import { canonicalizeSideBuildingGarrisons, sanitizeMixedDuelBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { buildMixedTechOptionReceipt } from '../../src/features/duel/logic/mixedTechReceipt';
import ArmyCost from '../../src/features/production/ArmyCost';
import { unitGarrisonSummary } from '../../src/features/units/garrisonSummary';
import { BuildingOptionPicker } from '../../src/shared/ui/BuildingOptionPicker';
import { CORE_CATALOG as ctx, renderInRouter, SIM_CTX } from './helpers/coreContext';

const PROTO_KEYS = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf'] as const;
const EDGE_STRINGS = ['', 'NaN', 'Infinity'] as const;
const BAD_NUMS = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY] as const;
const ALL_BAD_KEYS = [...PROTO_KEYS, ...EDGE_STRINGS] as const;
const SAFE_TREES: Trees = { b: ctx.trees.b, t: Object.create(null) };

const baseArmyCfg = (civ: string, over: Partial<ArmyCostConfig> = {}): ArmyCostConfig => ({
  civ,
  age: '4',
  rows: [{ unit: 279, qty: '5' }],
  done: [],
  targets: ['t:213'],
  ...over,
});

const siegeCatalog = { units: ctx.core.units, buildings: ctx.core.buildings, techs: ctx.core.techs, trees: ctx.trees };

function assertNoProtoLeak(html: string, label: string): void {
  expect(html, `${label} [native code]`).not.toContain('[native code]');
  expect(html, `${label} [object Object]`).not.toContain('[object Object]');
  expect(html, `${label} bare Object`).not.toMatch(/\bObject\b/);
}

describe('non-sandbox prototype-key safety (M15-A C2)', () => {
  it('C1: guards dashboard legacy sub and cross-board anchor lookups', () => {
    const invAnchor = boardAnchorTarget('#InvalidCiv');
    expect(invAnchor).toBeNull();
    for (const key of ALL_BAD_KEYS) {
      expect(boardAnchorTarget(`#${key}`), key).toBeNull();
      for (const tab of ['economy', 'military', 'civ'] as const) {
        const res = resolveLegacyDashboardRedirect(`?tab=${tab}&sub=${encodeURIComponent(key)}`, '');
        const inv = resolveLegacyDashboardRedirect(`?tab=${tab}&sub=InvalidCiv`, '');
        expect(res, `${tab}:${key}`).toEqual(inv);
      }
      const hashRes = resolveLegacyDashboardRedirect('?tab=windows', `#${key}`);
      const hashInv = resolveLegacyDashboardRedirect('?tab=windows', '#InvalidCiv');
      expect(hashRes, `hash:${key}`).toEqual(hashInv);
    }
  });

  it('C2: guards armyCost without early return so unavail training lines match InvalidCiv', () => {
    const invCfg = baseArmyCfg('InvalidCiv');
    const invEval = evaluateArmyCost(ctx, invCfg);
    expect(invEval.blocked.length).toBeGreaterThan(0);
    expect(invEval.training.lines[0]?.status).toBe('unavail');
    const invNoTarget = evaluateArmyCost(ctx, baseArmyCfg('InvalidCiv', { targets: [] }));
    const invPrice = researchPrice(ARMY_RESEARCH, 'InvalidCiv', 4, 213, new Set());
    const invConds = armyResearchConditions(ARMY_RESEARCH, invCfg, invEval.ledger, 213);

    for (const key of ALL_BAD_KEYS) {
      const cfg = baseArmyCfg(key);
      const ev = evaluateArmyCost(ctx, cfg);
      expect(ev, key).toEqual(invEval);
      expect(evaluateArmyCost(ctx, baseArmyCfg(key, { targets: [] })), `${key}:noTarget`).toEqual(invNoTarget);
      const resv = researchResolver(ARMY_RESEARCH, key, 4);
      expect(resv.available(213), `${key}:avail`).toBe(false);
      expect(resv.resolve(213).state, `${key}:resolve`).toBe('unknown');
      expect(researchPrice(ARMY_RESEARCH, key, 4, 213, new Set()), `${key}:price`).toEqual(invPrice);
      expect(armyResearchChoices(ctx, cfg), `${key}:choices`).toEqual([]);
      expect(armyResearchConditions(ARMY_RESEARCH, cfg, ev.ledger, 213), `${key}:conds`).toEqual(invConds);
    }
    for (const n of BAD_NUMS) {
      const resv = researchResolver(ARMY_RESEARCH, 'Franks', 4);
      expect(resv.available(n), `num:${n}`).toBe(false);
      expect(resv.resolve(n).state, `resolve:${n}`).toBe('unknown');
      expect(researchPrice(ARMY_RESEARCH, 'Franks', 4, n, new Set()).cost, `price:${n}`).toBeNull();
    }
  });

  it('C3 & C4: guards civ browse filters and formation steady params/rules', () => {
    const invPop = resolveImperialSteadyPopCapMilli('InvalidCiv');
    const invSplit = resolveImperialSteadyMaxSplit('InvalidCiv');
    const invFarm = imperialFarmWoodCost(ctx, 'InvalidCiv');
    expect([invPop, invSplit, invFarm]).toEqual([200_000, 180, 60]);
    for (const key of ALL_BAD_KEYS) {
      expect(normalizeBrowseFilters({ q: '', ty: key, dlc: '' }).ty, key).toBe('');
      expect(typeLabel(key), key).toBe(key);
      expect([resolveImperialSteadyPopCapMilli(key), resolveImperialSteadyMaxSplit(key), imperialFarmWoodCost(ctx, key)], key).toEqual([invPop, invSplit, invFarm]);
      const fc1 = parseFormationSteadyParams(new URLSearchParams(`fc=${encodeURIComponent(key)}`), { civ: 'Armenians' });
      const fc2 = parseFormationSteadyParams(new URLSearchParams(`fc=food,${encodeURIComponent(key)}`), { civ: 'Armenians' });
      expect([fc1.kind, fc2.kind], `fc:${key}`).toEqual(['invalid', 'invalid']);
    }
  });

  it('C5: guards mixed buildings sanitization, techs, receipts, and siege-duel links', () => {
    const castle = ctx.core.buildingById[82]!;
    const ram = ctx.core.unitById[422]!;
    const forging = ctx.core.techById[67]!;
    const sampleBuildings = [{ bid: '82', pos: 'front' as const }];
    const side = (civ: string): MixedSideInput => ({ civ, age: '4', techs: [], rows: [], buildings: sampleBuildings });
    const duelIn = (civ: string): MixedDuelInput => ({ rule: 'mixed-v1', data: '188329', a: side(civ), b: side(civ) });

    for (const key of ALL_BAD_KEYS) {
      const san = sanitizeMixedDuelBuildings(ctx, duelIn(key));
      expect(san.changed, `san:${key}`).toBe(false);
      expect(san.input.a.buildings, `sanA:${key}`).toEqual(sampleBuildings);
      expect(san.input.b.buildings, `sanB:${key}`).toEqual(sampleBuildings);
      expect(canonicalizeSideBuildingGarrisons(ctx, side(key)).buildings, `canon:${key}`).toEqual(sampleBuildings);
      expect(availableDefenseBuildings(ctx, key, 4), `avail:${key}`).toEqual([]);
      expect(getMixedBuildingGarrisonCandidates(ctx, castle, key, 4), `cands:${key}`).toEqual([]);
      const slot = resolveMixedBuildingSlot({
        simCtx: SIM_CTX, gctx: ctx, civ: key, age: 4, side: 'a', slotIndex: 0,
        slotInput: sampleBuildings[0]!, selectedTechIds: [], sideRelics: 0, hasMurderHolesTech: false,
      });
      expect(slot.available, `slot:${key}`).toBe(false);
      expect(collectBuildingCombatTechs(SIM_CTX, ctx, castle, key), `btech:${key}`).toEqual([]);
      expect(computeEraMixedCombatTechIdsWithBuildings({ simCtx: SIM_CTX, gctx: ctx, civ: key, age: 4, unitIds: [422] }), `era:${key}`).toEqual([]);
      expect(collectDefenseBuildingCombatTechIds(SIM_CTX, ctx, castle, key), `defTech:${key}`).toEqual([]);
      const receipt = buildMixedTechOptionReceipt({
        ctx: SIM_CTX,
        side: 'a',
        opt: { t: forging, rows: [0], cost: true, numeric: true },
        input: { civ: key, age: '4', techs: [], rows: [{ uid: '422', qty: '1' }] },
        sideView: { rows: [{ unit: ram, owner: ram, state: null }], techs: [], age: 4 } as unknown as Parameters<typeof buildMixedTechOptionReceipt>[0]['sideView'],
      });
      expect(receipt.useLegacyFixedFormat, `receipt:${key}`).toBeTypeOf('boolean');
      const fakeOk = { verified: true } as Parameters<typeof buildSiegeDuelHref>[0]['result'];
      const hrefArgs = { result: fakeOk, isCountInvalid: false, unit: ram, building: castle, count: 1, attackerAge: 4 as const, attackerTechs: [], defenderAge: 4 as const, defenderArmorTechs: [], gctx: ctx, trees: ctx.trees };
      expect(buildSiegeDuelHref({ ...hrefArgs, attackerCiv: key, defenderCiv: 'Franks' }), `hrefA:${key}`).toBeNull();
      expect(buildSiegeDuelHref({ ...hrefArgs, attackerCiv: 'Franks', defenderCiv: key }), `hrefD:${key}`).toBeNull();
    }
  });

  it('C6: guards garrison tech caches (frozen/shallow/deep x safeTrees/trees) and reachability', () => {
    const castle = ctx.core.buildingById[82]!;
    const shallowG = { ...GENERAL_GARRISON_DATA };
    const deepG = structuredClone(GENERAL_GARRISON_DATA);
    const dataModes = [['frozen', GENERAL_GARRISON_DATA], ['shallow', shallowG], ['deep', deepG]] as const;
    const treeModes = [['trees', ctx.trees], ['safeTrees', SAFE_TREES]] as const;
    const invSummary = unitGarrisonSummary(ctx, 83, 'InvalidCiv');

    for (const key of ALL_BAD_KEYS) {
      const hostWithKey: Building = { ...castle, civs: [...castle.civs, key] };
      for (const [dName, gData] of dataModes) {
        for (const [tName, tr] of treeModes) {
          const gCtx = { core: ctx.core, trees: tr };
          expect(getGarrisonTechs(gCtx, hostWithKey, { civ: key, age: 4, techs: [], rows: [] }, gData), `${key}:${dName}:${tName}`).toEqual([]);
          expect(prepareTechFilterReachability(gCtx, hostWithKey, { civ: key, age: 4, techs: [], rows: [] }, gData, {}), `reach:${key}:${dName}:${tName}`).toBeNull();
        }
      }
      expect(freeGarrisonTechs(ctx, hostWithKey, { civ: key, age: 4, techs: [], rows: [] }, { ...GARRISON_TECH_DATA }), `free:${key}`).toEqual([]);
      expect(unitGarrisonSummary(ctx, 83, key), `summary:${key}`).toEqual(key === '' ? { kind: 'select', rows: [] } : invSummary);
    }
  });

  it('C7: guards siege URL decoding, attacker/defender techs, speed/cost checks, and calculation', () => {
    const castle = ctx.core.buildingById[82]!;
    const ram = ctx.core.unitById[422]!;
    const forging = ctx.core.techById[67]!;
    const invCalcA = calculateSiege(ram, castle, 1, 'InvalidCiv', [], [], siegeCatalog, 4, 4, 'Franks');
    const invCalcD = calculateSiege(ram, castle, 1, 'Franks', [], [], siegeCatalog, 4, 4, 'InvalidCiv');
    expect(invCalcA).toMatchObject({ verified: false, reason: '当前文明的单位可用性或效果数据未核实。' });
    expect(invCalcD).toMatchObject({ verified: false, reason: '当前守方文明的建筑效果数据未核实。' });
    expect(calculateSiege(ram, castle, 1, '', [], [], siegeCatalog, 4, 4, '').verified).toBe(true);
    const genericArmor = siegeArmorTechs(castle, '', siegeCatalog);
    const genericAtk = siegeAttackerTechs(ram, '', siegeCatalog, 4);
    expect([genericArmor.length, genericAtk.length > 0]).toEqual([3, true]);
    for (const key of ALL_BAD_KEYS) {
      const dec = decodeSiegeWithTrim(`?civ=${encodeURIComponent(key)}&dciv=${encodeURIComponent(key)}`, siegeCatalog);
      expect([dec.config.civ, dec.config.dciv], `dec:${key}`).toEqual(['', '']);
      expect(siegeArmorTechs(castle, key, siegeCatalog), `armor:${key}`).toEqual(key === '' ? genericArmor : []);
      expect(siegeAttackerTechs(ram, key, siegeCatalog, 4), `atk:${key}`).toEqual(key === '' ? genericAtk : []);
      expect(isSiegeSpeedOnlyTech(ram, { ...forging, en: key }, key, 4), `spd:${key}`).toBe(false);
      expect(isSiegeCostOnlyTech(ram, { ...forging, en: key }, key, 4), `cost:${key}`).toBe(false);
      if (key !== '') {
        expect(calculateSiege(ram, castle, 1, key, [], [], siegeCatalog, 4, 4, 'Franks'), `calcA:${key}`).toEqual(invCalcA);
        expect(calculateSiege(ram, castle, 1, 'Franks', [], [], siegeCatalog, 4, 4, key), `calcD:${key}`).toEqual(invCalcD);
      }
    }
  });

  it('SSR equivalence (R1 P2): distinguishes legitimate raw URL param echo from prototype leaks', () => {
    const castle = ctx.core.buildingById[82]!;
    const ctrlToken = 'InvalidCiv';
    const civListCtrl = renderInRouter(createElement(CivList), [`/civs?ty=${ctrlToken}`]);
    expect(civListCtrl).toContain('法兰克');
    const civDetailCtrl = renderInRouter(
      createElement(Routes, null, createElement(Route, { path: '/civ/:en', element: createElement(CivDetail, { techTree: () => null }) })),
      [`/civ/Franks?tab=${ctrlToken}`],
    );
    const pickerCtrl = renderInRouter(
      createElement(BuildingOptionPicker, { id: 'b', value: '82', options: [castle], civ: ctrlToken, trees: ctx.trees, label: '防御建筑', onChange: () => {} }),
      ['/duel'],
    );
    const makeArmyHtml = (civ: string, doneKey = 't:constructor') =>
      renderInRouter(createElement(ArmyCost, { context: ctx, loadingError: false }), [`/production?${encodeArmyCost(baseArmyCfg(civ, { done: [doneKey] }))}`]);
    const armyCtrl = makeArmyHtml(ctrlToken);
    assertNoProtoLeak(civListCtrl, 'CivList:ctrl');
    assertNoProtoLeak(civDetailCtrl, 'CivDetail:ctrl');
    assertNoProtoLeak(pickerCtrl, 'BuildingOptionPicker:ctrl');
    assertNoProtoLeak(armyCtrl, 'ArmyCost:ctrl');

    for (const key of [...PROTO_KEYS, 'NaN', 'Infinity'] as const) {
      const civListHtml = renderInRouter(createElement(CivList), [`/civs?ty=${encodeURIComponent(key)}`]);
      const pickerHtml = renderInRouter(
        createElement(BuildingOptionPicker, { id: 'b', value: '82', options: [castle], civ: key, trees: ctx.trees, label: '防御建筑', onChange: () => {} }),
        ['/duel'],
      );
      expect(civListHtml, `CivList:${key}`).toBe(civListCtrl);
      expect(pickerHtml, `BuildingOptionPicker:${key}`).toBe(pickerCtrl);

      // CivDetail echoes ?tab=...#techtree in civ-head-techtree; ArmyCost echoes civ in feedback link and keeps acdone raw.
      const civDetailHtml = renderInRouter(
        createElement(Routes, null, createElement(Route, { path: '/civ/:en', element: createElement(CivDetail, { techTree: () => null }) })),
        [`/civ/Franks?tab=${encodeURIComponent(key)}`],
      );
      const armyHtml = makeArmyHtml(key);
      expect(civDetailHtml, `CivDetail:${key}`).toBe(civDetailCtrl.replaceAll(ctrlToken, key));
      expect(armyHtml, `ArmyCost:${key}`).toBe(armyCtrl.replaceAll(ctrlToken, key));
      expect(armyHtml, `ArmyCost:rawDone:${key}`).toContain('t%3Aconstructor');
      for (const [name, html] of [['CivList', civListHtml], ['CivDetail', civDetailHtml], ['BuildingOptionPicker', pickerHtml], ['ArmyCost', armyHtml]] as const) {
        assertNoProtoLeak(html, `${name}:${key}`);
      }
    }
  });

  it('56-civ zero drift: mixed vs siege defense building combat tech unions stay 100% aligned', () => {
    const civNames = Object.keys(ctx.trees.t);
    expect(civNames).toHaveLength(56);
    let pairs = 0;
    let mismatches = 0;
    for (const civ of civNames) {
      expect(resolveImperialSteadyPopCapMilli(civ), civ).toBeGreaterThanOrEqual(200_000);
      for (const b of availableDefenseBuildings(ctx, civ, 4)) {
        pairs++;
        const a = collectBuildingCombatTechs(SIM_CTX, ctx, b, civ).map((x) => x.t.id);
        const s = collectDefenseBuildingCombatTechIds(SIM_CTX, ctx, b, civ);
        if (JSON.stringify(a) !== JSON.stringify(s)) mismatches++;
      }
    }
    expect(pairs).toBe(277);
    expect(mismatches).toBe(0);
  });
});
