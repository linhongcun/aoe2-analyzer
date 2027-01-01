/**
 * Consolidated unit core preview, portrait radar/DPS, sustained production preview,
 * unit peers comparison, automatic age changes & multi-form projection domain tests
 * (#1339 / #1456 / #1811 / #1881 / #1941).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civByEn, civs, loadCore, loadTrees, type Core } from '../../src/data';
import { ageComparison } from '../../src/domain/ageComparison';
import { displayUnitAge, EARLY_UNIT_AGES, SPEARMAN_UNIT_ID } from '../../src/domain/availabilityAge';
import { parseSide } from '../../src/domain/duelState';
import { buildFamilies } from '../../src/domain/family';
import { formatProductionNumber, ratePerMinute } from '../../src/domain/formatTime';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { calculateProduction } from '../../src/domain/production';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { decodeTrainTotal } from '../../src/features/production/trainTotalCodec';
import { makeSimContext, simulate, type SimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { entryMatchesCiv, formatAutoStatDelta, formatAutoStatValue, unitAgeChanges } from '../../src/domain/unitAgeChanges';
import {
  ageAutoLinesFromSteps,
  DELTA_SOURCE_ORDER,
  deltaOf,
  fmtFixed2,
  fmtTrim2,
  formatDeltaText,
  reconcileDeltaParts,
  round2,
} from '../../src/domain/unitCoreDelta';
import {
  buildUnitCorePreview,
  resolveUnitCoreFullTechIds,
  sanitizeUnitSelectionForCiv,
  unitCoreAvailableAges,
  unitCoreNaturalAge,
} from '../../src/domain/unitCorePreview';
import {
  findFormOwnersForSubform,
  projectSubformUnit,
  resolveUnitOrForm,
  subformBudgetNote,
} from '../../src/domain/unitForm';
import {
  buildPeerDuelSpec,
  buildPeerManualDuelHref,
  isExcludedPeerUnit,
  resolveDefaultPeerPkCandidate,
  resolveUnitPeers,
  unitPeerArchetypeOf,
} from '../../src/domain/unitPeers';
import { DUPLICATE_TO_CANONICAL, SERIES_BASE_ARCHETYPE } from '../../src/domain/unitPeersCatalog';
import { buildPeerMetricRows, safeAtks } from '../../src/domain/unitPeersMetrics';
import {
  buildUnitPortraitDps,
  buildUnitPortraitRadar,
  clampRadarRatio,
  classifyUnitArchetype,
  deriveTechShortEffect,
  isMultiProjectileUnit,
  RADAR_SCALES,
  STAT_BAR_ATK_MAX,
  statBarScale,
} from '../../src/domain/unitPortrait';
import { computeUnitSustainedPreview, PRODUCTION_PREVIEW_RES_TASK } from '../../src/domain/unitSustainedPreview';
import { ECO } from '../../src/data/eco';
import { evaluateUnitPreviewTools } from '../../src/features/units/logic/unitPreviewTools';
import { productionBuildings, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { upgradeComparison } from '../../src/domain/upgradeComparison';
import { resolve, switchSideForm } from '../../src/features/duel/logic/duelSide';
import {
  buildCivSwitchTarget,
  buildCoreBaseTarget,
  buildCoreSyncTarget,
  computeTechToggleOutcome,
  splitTechsForTargetAge,
} from '../../src/features/units/unitCoreRoute';
import { buildUnitDetailToolLinks } from '../../src/features/units/unitDetailToolLinks';

let core: Core;
let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = makeSimContext(core.techs, trees);
});

describe('Unit automatic age changes & multi-form projection (#1339 / #1456)', () => {
  it('audits unitAgeChanges across all 248 units and validates subform projection/ownership/duel form switching', () => {
    let matchedCount = 0;
    for (const u of core.units) {
      const res = unitAgeChanges(u, undefined);
      if (res && res.state === 'ready' && (res.activeRows.length > 0 || res.upgradeStages.length > 0)) {
        matchedCount++;
        const firstAge = res.upgradeStages[0]?.age ?? res.earliestAge;
        const sim = simulate(ctx, u, '', firstAge, new Set(), new Set());
        expect(sim.hp).toBeGreaterThan(0);
      }
    }
    expect(matchedCount).toBeGreaterThanOrEqual(70);
    expect([
      formatAutoStatValue(12.5, 'hp'),
      formatAutoStatDelta(2, 'atk'),
      entryMatchesCiv({ id: 0, age: 2, cls: [], ids: [], ef: [] } as never, core.unitById[448]!, 'Franks'),
    ]).toEqual(['12.50', '+2', true]);

    // Multi-form units (e.g. Ratha 1759 melee/ranged)
    const ownersWithForms = core.units.filter((u) => u.form);
    expect(ownersWithForms.length).toBeGreaterThan(0);
    for (const owner of ownersWithForms) {
      const sub = projectSubformUnit(owner, owner.form!);
      expect(sub.id).toBe(owner.form!.id);
      expect(findFormOwnersForSubform(core.units, owner.form!.id).map((o) => o.id)).toContain(owner.id);
      expect(resolveUnitOrForm(core.units, core.unitById, owner.form!.id)?.unit.id).toBe(owner.form!.id);
      if (sub.formOrigin) expect(subformBudgetNote(sub.formOrigin).length).toBeGreaterThan(0);
      const civ0 = owner.civs[0] ?? '';
      expect(ageComparison(ctx, core.unitById, { uid: sub.id, civ: civ0 }, { uid: owner.id, civ: civ0 })).toBeDefined();
      const upSide = { uid: owner.id, civ: civ0, age: 4, techs: [] };
      expect(upgradeComparison(ctx, core.unitById, upSide, upSide, upSide, upSide)).toBeDefined();
    }
    const ratha = ownersWithForms.find((u) => u.id === 1759) ?? ownersWithForms[0]!;
    const switched = switchSideForm(ctx, core.unitById, { uid: ratha.id, civ: ratha.civs[0] ?? '', age: 4, techs: [] }, ratha.form!.id);
    expect(switched.uid).toBe(ratha.form!.id);
  });
});

describe('Unit core preview, portrait radar/DPS & core routes (#1941)', () => {
  it('computes core preview deltas, portrait radar/DPS archetypes & route transitions consistently', () => {
    const pal = core.unitById[569]!;
    const knight = core.unitById[38]!;
    expect([unitCoreNaturalAge('Franks', pal), unitCoreAvailableAges(4), unitCoreAvailableAges(3)]).toEqual([4, [], [3, 4]]);
    const fullIds = resolveUnitCoreFullTechIds(ctx, pal, pal, 'Franks');
    expect(fullIds.length).toBeGreaterThan(0);
    const sanitized = sanitizeUnitSelectionForCiv(ctx, pal, pal, 'Franks', 4, [...fullIds, 999999], core.techById);
    expect(sanitized.keptIds).not.toContain(999999);

    const preview = buildUnitCorePreview({
      ctx,
      unit: pal,
      owner: pal,
      civ: 'Franks',
      mode: 'full-tech',
      requestedAge: 4,
      selectedTechIds: fullIds,
    });
    expect(preview.simStats.hp).toBe(192);
    expect(preview.radar.axes.length).toBe(6);
    expect([
      DELTA_SOURCE_ORDER.length,
      round2(1.236),
      fmtTrim2(1.5),
      fmtFixed2(1.5),
      formatDeltaText(2.5),
      deltaOf(10, 12, { civ: 2 }),
    ]).toEqual([4, 1.24, '1.5', '1.50', '+2.5', expect.anything()]);
    expect(reconcileDeltaParts({ civ: 20 }, 20, false, '').reduce((s, p) => s + p.delta, 0)).toBeCloseTo(20, 6);
    expect(ageAutoLinesFromSteps([], { isSubform: false })).toEqual([]);
    // Portrait archetype, radar, DPS & short tech labels
    const arch = classifyUnitArchetype(pal, preview.baseStats.rng, preview.simStats.rng);
    const dps = buildUnitPortraitDps(pal, preview.baseStats, preview.simStats, undefined, true);
    const radar = buildUnitPortraitRadar(pal, preview.baseStats, preview.simStats, dps, true);
    expect([radar.axes.length, dps.value !== null, Object.keys(RADAR_SCALES).length > 0, STAT_BAR_ATK_MAX > 0]).toEqual([6, true, true, true]);
    expect([clampRadarRatio(150, 100, '150').ratio, statBarScale('atk', arch).max > 0, deriveTechShortEffect([{ s: 'hp', v: 20 }], false)]).toEqual([1, true, '+20生命']);

    // Route helpers
    const loc = { pathname: '/unit/569', search: '?civ=Franks' };
    const baseTarget = buildCoreBaseTarget(loc, 'Franks', false);
    const syncTarget = buildCoreSyncTarget(loc, 569, 'Franks', 4, fullIds);
    const civTarget = buildCivSwitchTarget(loc, ctx, pal, pal, 'Britons', core.techById);
    expect([baseTarget.pathname, syncTarget.pathname, civTarget.search]).toEqual([
      '/unit/569',
      expect.stringContaining('/unit/569'),
      expect.stringContaining('civ=Britons'),
    ]);
    // unitDetailToolLinks 全分支含 P1-2 显式自选空集（绝不偷补 .f/.c）
    const baseTool = { u: pal, owner: pal, cannotTrain: false, invalidCombatProjection: false, natAge: 4, activeAge: 4 };
    expect(buildUnitDetailToolLinks({ ...baseTool, effectiveCiv: 'Franks', effectiveMode: 'civ-bonus', activeSelIds: [], isExplicitEmptyCustom: true })).toMatchObject({
      simHref: '/simulator?u=569&civ=Franks&age=4&techs=',
      duelHref: '/duel?a=569.Franks.4.&m=1',
    });
    expect(buildUnitDetailToolLinks({ ...baseTool, effectiveCiv: 'Franks', effectiveMode: 'civ-bonus', activeSelIds: [], isExplicitEmptyCustom: false })).toMatchObject({
      simHref: '/simulator?u=569&civ=Franks&age=4&techs=',
      duelHref: '/duel?a=569.Franks.4.f&m=1',
    });
    expect(buildUnitDetailToolLinks({ ...baseTool, effectiveCiv: null, effectiveMode: 'base', activeSelIds: [], isExplicitEmptyCustom: false })).toMatchObject({
      simHref: '/simulator?u=569',
      duelHref: '/duel?a=569.Franks.4.f&m=1',
      defaultCiv: { en: 'Franks', zh: '法兰克' },
    });
    expect(buildUnitDetailToolLinks({ ...baseTool, u: core.unitById[1260]!, owner: core.unitById[1260]!, effectiveCiv: 'Cumans', effectiveMode: 'base', activeSelIds: [], isExplicitEmptyCustom: false })).toMatchObject({
      duelHref: null,
      duelDisabledReason: '免费召唤单位不支持单位 PK',
    });
    expect(buildUnitDetailToolLinks({ ...baseTool, u: core.unitById[125]!, owner: core.unitById[125]!, effectiveCiv: 'Franks', effectiveMode: 'base', activeSelIds: [], isExplicitEmptyCustom: false })).toMatchObject({
      duelHref: null,
      duelDisabledReason: '无普通攻击，无法进入单位 PK',
    });
    expect(buildUnitDetailToolLinks({ ...baseTool, effectiveCiv: null, cannotTrain: true, effectiveMode: 'base', activeSelIds: [], isExplicitEmptyCustom: false })).toMatchObject({
      simHref: '/simulator?u=569',
      duelHref: null,
    });
    const split = splitTechsForTargetAge('Franks', fullIds, 3, core.techById);
    expect([split.kept.length < fullIds.length, split.message.length > 0]).toEqual([true, true]);
    const toggled = computeTechToggleOutcome('Franks', fullIds[0]!, new Set(fullIds), 4, fullIds.map((id) => core.techById[id]!), core.techById);
    expect(toggled?.sortedNext).not.toContain(fullIds[0]!);
    expect(knight.id).toBe(38);
  });

  it('issue 2821: 255x56 全量扫描多弹丸裸 DPS 脚注，区分合法归属与非法跨国输入', () => {
    const subforms = core.units.filter((u) => u.form).map((owner) => ({ unit: projectSubformUnit(owner, owner.form!), owner }));
    expect(subforms).toHaveLength(7);
    const catalog255 = [...core.units.map((unit) => ({ unit, owner: unit })), ...subforms];
    expect(catalog255).toHaveLength(255);
    const staticMultiIds = catalog255.filter(({ unit }) => isMultiProjectileUnit(unit)).map(({ unit }) => unit.id);
    expect(staticMultiIds).toHaveLength(22);
    expect(subforms.filter(({ unit }) => isMultiProjectileUnit(unit)).map(({ unit }) => unit.id)).toEqual([1980]);

    const fullLegal: string[] = [];
    const fullIllegal: string[] = [];
    const bonusLegal: string[] = [];
    const bonusFallback: string[] = [];
    const subformDyn: string[] = [];
    for (const { unit, owner } of catalog255) {
      if (isMultiProjectileUnit(unit)) continue;
      for (const civ of civs) {
        const res = buildUnitCorePreview({ ctx, unit, owner, civ: civ.en, mode: 'full-tech', requestedAge: 4 });
        const bonusRes = buildUnitCorePreview({ ctx, unit, owner, civ: civ.en, mode: 'civ-bonus', requestedAge: 4 });
        const key = `${civ.en}:${unit.id}`;
        const legal = owner.civs.includes(civ.en);
        if (res.dps.isMultiProjectile) {
          expect(res.dps.footnote).toBe('按单发主攻击 ÷ 间隔，不含额外弹道');
          if (unit.formOrigin) subformDyn.push(key);
          if (legal) {
            fullLegal.push(key);
            if (bonusRes.dps.isMultiProjectile) {
              expect(bonusRes.dps.footnote).toBe('按单发主攻击 ÷ 间隔，不含额外弹道');
              bonusLegal.push(key);
            } else {
              expect(bonusRes.dps.footnote).toBe('单次主攻击 ÷ 攻击间隔');
              bonusFallback.push(key);
            }
          } else {
            fullIllegal.push(key);
          }
        } else if (legal) {
          expect(bonusRes.dps.isMultiProjectile, key).toBe(false);
        }
      }
    }
    const expectedFull = [
      'Armenians:21', 'Armenians:442', 'Armenians:539',
      'Jurchens:1948',
      'Khmer:1120', 'Khmer:1122', 'Khmer:279', 'Khmer:542',
      'Mayans:6', 'Mayans:7',
      'Shu:1948', 'Shu:24', 'Shu:4', 'Shu:492',
      'Wu:1942',
    ];
    expect(fullLegal.sort()).toEqual(expectedFull);
    expect(fullIllegal.sort()).toEqual(['Mayans:1010', 'Mayans:1012', 'Mayans:1155']);
    expect(bonusLegal.sort()).toEqual(['Armenians:21', 'Armenians:442', 'Armenians:539']);
    expect(bonusFallback).toHaveLength(12);
    expect(subformDyn).toEqual([]);
  });
});

describe('Unit sustained preview & peer comparisons (#1811 / #1881)', () => {
  it('validates sustained villager preview parity with calculateProduction and peer archetypes/PK specs', () => {
    expect(Object.keys(PRODUCTION_PREVIEW_RES_TASK)).toEqual(['Food', 'Wood', 'Gold', 'Stone']);
    const knight = core.unitById[38]!;
    const sustained = computeUnitSustainedPreview({
      u: knight,
      core,
      trees,
      context: { en: 'Franks', zh: '法兰克' },
      canTrain: true,
      isAlternateForm: false,
      routeAge: 3,
    });
    expect(sustained?.kind).toBe('ready');
    if (sustained?.kind === 'ready' && sustained.productionConfig) {
      const direct = calculateProduction({ core, trees }, sustained.productionConfig);
      expect(sustained.total).toBeCloseTo(direct.total, 4);
      expect(Number(formatProductionNumber(sustained.total))).toBeGreaterThan(0);
    }
    expect([
      ratePerMinute(1, 30),
      displayUnitAge(knight.id, knight.age, 'Franks'),
      civByEn('Franks')?.zh,
      CUMAN_MERCENARY_KIPCHAK_ID > 0,
    ]).toEqual([2, 3, '法兰克', true]);

    // Unit peers across catalog
    expect(isExcludedPeerUnit(83)).toBe(true);
    expect([Object.keys(DUPLICATE_TO_CANONICAL).length > 0, Object.keys(SERIES_BASE_ARCHETYPE).length > 0]).toEqual([true, true]);
    const fams = buildFamilies(core.units, core.unitById);
    expect(Object.keys(fams.baseOf).length).toBeGreaterThan(20);
    const pal = core.unitById[569]!;
    expect(unitPeerArchetypeOf(pal, core.units)).not.toBeNull();
    const peers = resolveUnitPeers(pal, core.units);
    expect(peers).not.toBeNull();
    expect(peers!.columns.length).toBeGreaterThanOrEqual(2);
    const pkCand = resolveDefaultPeerPkCandidate(peers!.columns, false);
    expect(pkCand).toBeDefined();
    const spec = buildPeerDuelSpec(peers!.columns[0]!, pkCand!, core.unitById, 'Franks');
    expect(spec).not.toBeNull();
    expect(buildPeerManualDuelHref(peers!.columns[0]!, 'Franks')).toContain('/duel?');
    expect(buildPeerMetricRows(peers!.archetype, 'melee', peers!.columns, false).length).toBeGreaterThan(0);
    expect(safeAtks(pal)).toBeDefined();
  });

  it('issue 2627: 单兵持续预览继承手选生产科技，trainTotalHref 严守不含 213/249', () => {
    const vil = core.unitById[83]!;
    const mk = (selectedTechIds: readonly number[]) =>
      computeUnitSustainedPreview({
        u: vil, core, trees, context: { en: 'Franks', zh: '法兰克' }, canTrain: true,
        isAlternateForm: false, routeAge: 4, selectedTechIds,
      });

    const pNone = mk([]);
    const pWb = mk([213]);
    const pBoth = mk([213, 249]);
    const pLoom = mk([22]);
    expect([pNone?.kind === 'ready' && pNone.total, pWb?.kind === 'ready' && pWb.total, pBoth?.kind === 'ready' && pBoth.total]).toEqual([5, 5, 4]);
    expect(pLoom?.kind === 'ready' && [pLoom.total, pLoom.hasUnapplicableSelection, pLoom.inheritedTechIds]).toEqual([5, true, []]);
    if (pBoth?.kind === 'ready') {
      expect(pBoth.productionHref).toContain('techs=213%2C249');
      expect(pBoth.trainTotalHref).not.toContain('213');
      expect(pBoth.trainTotalHref).not.toContain('249');
      const ttDecoded = decodeTrainTotal(pBoth.trainTotalHref.split('?')[1]!);
      expect(evaluateTrainTotal({ core, trees }, ttDecoded.config).invalidTechIds).toEqual([]);
      expect(pBoth.resources.reduce((s, r) => s + r.villagers, 0)).toBeCloseTo(3.98, 2);
    }

    // 16 项减价/加速/解锁代表样本与火枪手化学去重
    const checkCivUnit = (uid: number, civ: string, zh: string, age: number, sel: number[]) =>
      computeUnitSustainedPreview({ u: core.unitById[uid]!, core, trees, context: { en: civ, zh }, canTrain: true, isAlternateForm: false, routeAge: age, selectedTechIds: sel });
    const perBase = checkCivUnit(4, 'Persians', '波斯', 4, []);
    const perKam = checkCivUnit(4, 'Persians', '波斯', 4, [488]);
    expect([perBase?.kind === 'ready' && perBase.total, perKam?.kind === 'ready' && perKam.total]).toEqual([8, 5]);
    const polBase = checkCivUnit(38, 'Poles', '波兰', 4, []);
    const polSzl = checkCivUnit(38, 'Poles', '波兰', 4, [782]);
    expect([polBase?.kind === 'ready' && polBase.total, polSzl?.kind === 'ready' && polSzl.total]).toEqual([14, 9]);
    const malBase = checkCivUnit(473, 'Malay', '马来', 4, []);
    const malLev = checkCivUnit(473, 'Malay', '马来', 4, [625]);
    expect([malBase?.kind === 'ready' && malBase.total, malLev?.kind === 'ready' && malLev.total]).toEqual([10, 8]);
    const hcChem = checkCivUnit(5, 'Franks', '法兰克', 4, [47]);
    expect(hcChem?.kind === 'ready' && [hcChem.total, hcChem.unlockTechId, hcChem.inheritedTechIds]).toEqual([8, 47, []]);

    // 未选文明通用态保留显式 techs=
    const genKnight = computeUnitSustainedPreview({ u: core.unitById[38]!, core, trees, canTrain: true, isAlternateForm: false, routeAge: 3 });
    expect(genKnight?.kind === 'ready' && [genKnight.mode, genKnight.productionHref.includes('techs=')]).toEqual(['generic', true]);
  });

  it('issue 2759: 主点 104 全量回归、异速附加 104 缺失反例、营垒/聚落边界与树未就绪守卫', () => {
    const monk = core.unitById[125]!;
    const monkCivs = monk.civs.filter((civ) => civ !== 'Armenians' && civ !== 'Georgians');
    expect(monkCivs).toHaveLength(54);
    for (const age of [3, 4] as const) {
      for (const civ of monkCivs) {
        const civObj = civByEn(civ)!;
        const p = computeUnitSustainedPreview({ u: monk, core, trees, context: { en: civ, zh: civObj.zh }, canTrain: true, isAlternateForm: false, routeAge: age });
        expect(p?.kind, `${civ}-${age}`).toBe('ready');
        if (p?.kind === 'ready') {
          expect(p.buildingId).toBe(104);
          expect(p.seconds).toBeCloseTo(civ === 'Lithuanians' ? 51 / 1.2 : 51, 1);
          expect(p.productionHref).toContain('rows=125%3A104%3A1');
        }
        const t = evaluateUnitPreviewTools({
          unit: monk, core, trees, treesPending: false, treesError: false,
          filterCiv: civ, filterAge: String(age), pickedCiv: '', pickedAge: '', pickedOppId: null, pickedOppCiv: '',
        });
        expect(t.production.ready, `tool-${civ}-${age}`).toBe(true);
        expect(t.production.productionHref).toContain('rows=125%3A104%3A1');
      }
      const arm = computeUnitSustainedPreview({ u: monk, core, trees, context: { en: 'Armenians', zh: '亚美尼亚' }, canTrain: true, isAlternateForm: false, routeAge: age });
      expect(arm?.kind === 'ready' && [arm.buildingId, arm.productionHref.includes('rows=125%3A1806%3A1')]).toEqual([1806, true]);
    }

    const missionary = core.unitById[775]!;
    for (const age of [3, 4] as const) {
      for (const ctxCiv of [{ en: 'Spanish', zh: '西班牙' }, undefined] as const) {
        const mp = computeUnitSustainedPreview({ u: missionary, core, trees, context: ctxCiv, canTrain: Boolean(ctxCiv), isAlternateForm: false, routeAge: age });
        expect(mp?.kind === 'ready' && [mp.buildingId, mp.seconds, mp.total, mp.productionHref.includes('rows=775%3A104%3A1')]).toEqual([104, 51, 9, true]);
      }
      const mt = evaluateUnitPreviewTools({
        unit: missionary, core, trees, treesPending: false, treesError: false,
        filterCiv: '', filterAge: String(age), pickedCiv: '', pickedAge: '', pickedOppId: null, pickedOppCiv: '',
      });
      expect([mt.production.ready, mt.production.productionHref?.includes('rows=775%3A104%3A1')]).toEqual([true, true]);
    }

    const etg = core.unitById[2587]!;
    const pBar = computeUnitSustainedPreview({ u: etg, core, trees, context: { en: 'Muisca', zh: '穆伊斯卡' }, canTrain: true, isAlternateForm: false, routeAge: 4, selectedBuildingId: 12 });
    const pMon = computeUnitSustainedPreview({ u: etg, core, trees, context: { en: 'Muisca', zh: '穆伊斯卡' }, canTrain: true, isAlternateForm: false, routeAge: 4, selectedBuildingId: 104 });
    expect(pBar?.kind === 'ready' && [pBar.seconds, pBar.total, pBar.siteOptions.length, pBar.productionHref.includes('rows=2587%3A12%3A1')]).toEqual([24, 14, 2, true]);
    expect(pMon?.kind === 'ready' && [pMon.seconds, pMon.total, pMon.siteOptions.length, pMon.productionHref.includes('rows=2587%3A104%3A1')]).toEqual([18, 18, 2, true]);

    const origTimeAt = ECO.units[2587]!.timeAt;
    try {
      ECO.units[2587]!.timeAt = { 12: 24 };
      const pMissing = computeUnitSustainedPreview({ u: etg, core, trees, context: { en: 'Muisca', zh: '穆伊斯卡' }, canTrain: true, isAlternateForm: false, routeAge: 4, selectedBuildingId: 104 });
      expect(pMissing?.kind === 'ready' && [pMissing.buildingId, pMissing.seconds, pMissing.total, pMissing.siteOptions.length, pMissing.productionHref.includes('rows=2587%3A12%3A1')]).toEqual([12, 24, 14, 0, true]);
      const tMissing = evaluateUnitPreviewTools({
        unit: etg, core, trees, treesPending: false, treesError: false,
        filterCiv: '', filterAge: '4', pickedCiv: '', pickedAge: '', pickedOppId: null, pickedOppCiv: '', pickedBuildingId: 104,
      });
      expect([tMissing.production.ready, tMissing.production.buildingId, tMissing.production.siteOptions.length, tMissing.production.productionHref?.includes('rows=2587%3A12%3A1')]).toEqual([true, 12, 0, true]);
    } finally {
      ECO.units[2587]!.timeAt = origTimeAt;
    }

    const petard = core.unitById[440]!;
    const pKre = computeUnitSustainedPreview({ u: petard, core, trees, context: { en: 'Bulgarians', zh: '保加利亚' }, canTrain: true, isAlternateForm: false, routeAge: 4, selectedBuildingId: 1251 });
    const pTrial = computeUnitSustainedPreview({ u: petard, core, trees, context: { en: 'Bulgarians', zh: '保加利亚' }, canTrain: true, isAlternateForm: false, routeAge: 4, selectedBuildingId: 1251, isTrial: true });
    expect(pKre?.kind === 'ready' && [pKre.buildingId, pKre.siteOptions.length, pKre.productionHref.includes('rows=440%3A1251%3A1')]).toEqual([1251, 2, true]);
    expect(pTrial?.kind === 'ready' && [pTrial.buildingId, pTrial.siteOptions.length]).toEqual([82, 0]);

    const halb = core.unitById[359]!;
    expect(productionBuildings({ core, trees }, { ...DEFAULT_PRODUCTION, civ: 'Mapuche', age: 4, techs: [], rows: [] }, halb)).toContain(2556);
    expect(computeUnitSustainedPreview({ u: petard, core, trees: null, treesPending: true, canTrain: false, isAlternateForm: false })).toMatchObject({ kind: 'loading', mode: 'generic', productionHref: '/production' });
    expect(computeUnitSustainedPreview({ u: halb, core, trees: null, treesError: true, canTrain: false, isAlternateForm: false })).toMatchObject({ kind: 'error', mode: 'generic', productionHref: '/production' });
    expect(computeUnitSustainedPreview({ u: etg, core, trees: null, treesError: true, context: { en: 'Franks', zh: '法兰克' }, canTrain: false, isAlternateForm: false })).toBeNull();
  });

  it('unitPreviewTools 放行全部 10 项提前解锁单位双侧 PK，非提前与黑暗长矛兵及原型链键严格 fail-closed', () => {
    const evalDuel = (unitId: number, civ: string, age: number, oppId: number, oppCiv: string) =>
      evaluateUnitPreviewTools({ unit: core.unitById[unitId]!, core, trees, treesPending: false, treesError: false, filterCiv: civ, filterAge: String(age), pickedCiv: '', pickedAge: '', pickedOppId: oppId, pickedOppCiv: oppCiv }).duel;
    const earlyPairs = Object.entries(EARLY_UNIT_AGES).flatMap(([civ, map]) => Object.entries(map).map(([id, age]) => [civ, Number(id), age] as const));
    expect(earlyPairs).toHaveLength(10);
    for (const [civ, uid, age] of earlyPairs) {
      const oppId = age === 2 ? 74 : 38;
      const oppCiv = 'Britons';
      for (const [aId, aCiv, bId, bCiv] of [[uid, civ, oppId, oppCiv], [oppId, oppCiv, uid, civ]] as const) {
        const duel = evalDuel(aId, aCiv, age, bId, bCiv);
        expect(duel.ready, `${aCiv}:${aId} vs ${bCiv}:${bId}@${age}`).toBe(true);
        const q = new URLSearchParams(duel.href!.split('?')[1]);
        const sA = parseSide(q.get('a'), { uid: aId, civ: aCiv, age, techs: 'c' });
        const sB = parseSide(q.get('b'), { uid: bId, civ: bCiv, age, techs: 'c' });
        expect([resolve(ctx, core.unitById, sA, aId).u.id, resolve(ctx, core.unitById, sB, bId).u.id, sA.civ, sB.civ, sA.age, sB.age]).toEqual([aId, bId, aCiv, bCiv, age, age]);
      }
      if (age === 2) expect(evalDuel(uid, civ, 2, 38, oppCiv).ready, `${civ}:${uid}@2 vs Knight`).toBe(false);
    }
    let blockedNonEarly = 0;
    for (const [eCiv, uid, age] of earlyPairs) {
      for (const civ of core.unitById[uid]!.civs) {
        if (civ === eCiv || (EARLY_UNIT_AGES[civ]?.[uid] ?? Infinity) <= age) continue;
        expect(evalDuel(uid, civ, age, 74, 'Britons').ready, `non-early ${civ}:${uid}@${age}`).toBe(false);
        expect(evalDuel(74, 'Britons', age, uid, civ).ready, `non-early opp ${civ}:${uid}@${age}`).toBe(false);
        if (age === 3) {
          expect(evalDuel(uid, civ, age, 38, 'Britons').ready, `non-early ${civ}:${uid}@${age} vs 38`).toBe(false);
          expect(evalDuel(38, 'Britons', age, uid, civ).ready, `non-early opp ${civ}:${uid}@${age} vs 38`).toBe(false);
        }
        blockedNonEarly++;
      }
    }
    expect(blockedNonEarly).toBe(418);
    const nonArmSpear = core.unitById[SPEARMAN_UNIT_ID]!.civs.filter((c) => c !== 'Armenians');
    expect(nonArmSpear).toHaveLength(55);
    for (const civ of nonArmSpear) expect(evalDuel(SPEARMAN_UNIT_ID, civ, 1, 74, 'Britons').ready, `spear ${civ}`).toBe(false);
    expect(evalDuel(SPEARMAN_UNIT_ID, 'Armenians', 1, 74, 'Britons').ready).toBe(true);
    for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const res = evaluateUnitPreviewTools({ unit: core.unitById[283]!, core, trees, treesPending: false, treesError: false, filterCiv: key, filterAge: '3', pickedCiv: key, pickedAge: '', pickedOppId: 38, pickedOppCiv: 'Britons' });
      expect([res.minAge, res.duel.ready], key).toEqual([core.unitById[283]!.age, false]);
    }
  });
});
