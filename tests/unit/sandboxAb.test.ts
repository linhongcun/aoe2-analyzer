import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import { simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { canonicalMetaKey, pageKey } from '../../src/domain/sharePage';
import type { Trees } from '../../src/domain/types';
import { compareBuilds } from '../../src/features/builds/custom/buildCompare';
import { snapshotFromTemplate } from '../../src/features/builds/custom/buildCompareSlots';
import {
  createCustomBuildCatalog,
  CUSTOM_BUILD_PRESETS,
  milestoneBuildingMax,
  reconcileDraftForCivAge,
  resolvePresetDraft,
  rulesForCustomBuild,
} from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
  hasCustomOverrides,
} from '../../src/features/builds/custom/customBuildCodec';
import { goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import {
  calcBasisOfSide,
  classicPresetToCustomDraft,
  cloneSandboxSide,
  decodeSandboxAbQuery,
  diffSandboxInputs,
  encodeSandboxAbQuery,
  isClassicPresetConvertible,
  keepOnlyLastChangedVar,
  promoteVariantToBaseline,
  resetVariantToBaseline,
  SANDBOX_AB_B_KEYS,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  snapshotFromSandboxSide,
  type SandboxAbState,
  type SandboxSideConfig,
} from '../../src/features/builds/custom/sandboxAb';
import { buildMacroPresetAbState } from '../../src/features/builds/custom/sandboxMacroPresets';
import treesJson from '../../data/game/trees.json';

const TREES = treesJson as unknown as Trees;
const CTX = { core: CORE, trees: TREES };
const PLANNER_CTX = { core: CORE, trees: TREES, eco: ECO };
const RULES_FOR = rulesForCustomBuild(CTX);
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const LAND_PRESETS = ['archers-19', 'drush-fc', 'fast-castle-boom', 'fast-castle-knights', 'feudal-drush-18', 'maa-archers-18', 'scouts-18'] as const;

describe('sandboxAb: preset conversion, zero-drift template snapshots, diff & URL codec', () => {
  it('converts 7 land presets, rejects hybrid-fish-18, omits Blacksmith on archers-19, and reconciles civs', () => {
    for (const boId of LAND_PRESETS) {
      expect(isClassicPresetConvertible(boId)).toBe(true);
      const conv = classicPresetToCustomDraft(CTX, boId, { civ: 'Generic', mapId: null, tier: 'typical', dist: 4, house: true });
      expect(conv.ok, boId).toBe(true);
      if (!conv.ok) continue;
      expect(validateCustomBuildGoal(PLANNER_CTX, goalFromDraft(conv.draft)).ok).toBe(true);
      expect(planDraft(PLANNER_CTX, conv.draft).status, boId).toBe('feasible');
      expect(conv.caveats.length).toBeGreaterThan(0);
    }
    for (const c of [
      { civ: 'Britons', mapId: null },
      { civ: 'Mayans', mapId: null },
      { civ: 'Generic', mapId: 'arena', herd: 'cow' as const },
    ]) {
      const r = classicPresetToCustomDraft(CTX, 'archers-19', { civ: c.civ, mapId: c.mapId, tier: 'typical', herd: c.herd, dist: 4, house: true });
      expect(r.ok && r.draft.buildings).toEqual([{ buildingId: 87, count: 1 }]);
      if (r.ok) expect(planDraft(PLANNER_CTX, r.draft).status).toBe('feasible');
    }
    expect(isClassicPresetConvertible('hybrid-fish-18')).toBe(false);
    const fish = classicPresetToCustomDraft(CTX, 'hybrid-fish-18', { civ: 'Generic', mapId: null, tier: 'typical', dist: 4, house: true });
    expect(!fish.ok && fish.reason).toBe('water_dependent');
    const mayan = classicPresetToCustomDraft(CTX, 'fast-castle-knights', { civ: 'Mayans', mapId: null, tier: 'typical', dist: 4, house: true });
    expect(mayan.ok && mayan.draft.militaryProduction).toEqual([]);
    expect(classicPresetToCustomDraft(CTX, 'feudal-drush-18', { civ: 'Mapuche', mapId: null, tier: 'typical', dist: 4, house: true }).ok).toBe(true);
  }, 20000);

  it('snapshotFromTemplate matches simulateBuild with zero drift and Franks vs Bengalis 23+2 delta is B earlier 0:16', () => {
    for (const bo of buildOrders) {
      const snap = snapshotFromTemplate(PLANNER_CTX, bo.id, 'Franks', { mapId: null, tier: 'typical', dist: 7, house: false })!;
      const tl = simulateBuild(bo, 'Franks', ECO, UPS, { walkTiles: 7, autoHouses: false }, { includeAgeClickPop: true });
      expect(snap.ages.feudal).toBe(tl.ageUps.find((a) => a.age === 'feudal')?.reachAt ?? null);
      expect(snap.ages.castle).toBe(tl.ageUps.find((a) => a.age === 'castle')?.reachAt ?? null);
      expect(snap.tcIdleSec).toBe(tl.tcIdleTotal);
    }
    const arena = getMapPhysicalModel('arena')!;
    const aSnap = snapshotFromTemplate(PLANNER_CTX, 'fast-castle-boom', 'Bengalis', { mapId: 'arena', tier: 'max', dist: 4, house: true })!;
    const aTl = simulateBuild(
      buildOrders.find((b) => b.id === 'fast-castle-boom')!,
      'Bengalis',
      ECO,
      UPS,
      { walkTiles: 4, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'max')! },
      { includeAgeClickPop: true, mineCaps: mapNominalMineCaps(arena) ?? undefined },
    );
    expect(aSnap.ages.castle).toBe(aTl.ageUps.find((a) => a.age === 'castle')?.reachAt ?? null);
    expect(aSnap.mineReport).not.toBeNull();

    const sA = snapshotFromSandboxSide(PLANNER_CTX, { kind: 'preset', boId: 'fast-castle-boom', civ: 'Franks', mapId: null, tier: 'typical', dist: 4, house: true })!;
    const sB = snapshotFromSandboxSide(PLANNER_CTX, { kind: 'preset', boId: 'fast-castle-boom', civ: 'Bengalis', mapId: null, tier: 'typical', dist: 4, house: true })!;
    expect(compareBuilds(sA, sB).groups.find((g) => g.id === 'ages')!.rows.find((r) => r.id === 'age-3')!.diff).toBe('B 早 0:16');
  });

  it('diffSandboxInputs isolates civ cascades, Huns/Arena/Armenians, and keepOnlyLastChangedVar / reset / promote', () => {
    const bengalisRatha = resolvePresetDraft(CTX, CUSTOM_BUILD_PRESETS.find((p) => p.id === 'bengalis-ratha')!, 'Bengalis');
    const sideA: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(bengalisRatha) };
    expect(diffSandboxInputs(CTX, sideA, cloneSandboxSide(sideA)).status).toBe('identical');

    const sideBLoom: SandboxSideConfig = { kind: 'custom', draft: { ...cloneCustomBuildDraft(bengalisRatha), loom: 'none' } };
    expect(diffSandboxInputs(CTX, sideA, sideBLoom, 'loom')).toMatchObject({ status: 'single', singleChangedItem: { key: 'loom' } });

    const sideBFranks: SandboxSideConfig = { kind: 'custom', draft: { ...cloneCustomBuildDraft(bengalisRatha), civ: 'Franks', militaryProduction: [] } };
    const civDiff = diffSandboxInputs(CTX, sideA, sideBFranks, 'civ');
    expect(civDiff).toMatchObject({ status: 'single', targetChanged: true });
    expect(civDiff.cascade.some((c) => c.kind === 'removed_unit' && c.affectsTarget)).toBe(true);
    expect(civDiff.cascade.some((c) => c.kind === 'free_tech_diff' && c.textZh.includes('马轭'))).toBe(true);

    const turkDiff = diffSandboxInputs(
      CTX,
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Generic', targetAge: 4 } },
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Turks', targetAge: 4 } },
      'civ',
    );
    expect(turkDiff.cascade.some((c) => c.textZh.includes('化学'))).toBe(false);

    const armDiff = diffSandboxInputs(
      CTX,
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), buildings: [{ buildingId: 104, count: 1 }], militaryProduction: [{ unitId: 125, buildingId: 104, count: 1 }] } },
      { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Armenians', buildings: [{ buildingId: 1806, count: 1 }], militaryProduction: [{ unitId: 125, buildingId: 1806, count: 1 }] } },
      'civ',
    );
    expect(armDiff).toMatchObject({ status: 'single', targetChanged: false });
    expect(armDiff.cascade.some((c) => c.kind === 'normalized_building')).toBe(true);

    const basePreset: SandboxSideConfig = { kind: 'preset', boId: 'scouts-18', civ: 'Franks', mapId: null, tier: 'typical', dist: 4, house: true };
    expect(diffSandboxInputs(CTX, basePreset, { ...basePreset, civ: 'Huns', house: false }, 'civ').status).toBe('single');
    expect(
      diffSandboxInputs(
        CTX,
        { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), mapId: 'arena', herd: 'cow' } },
        { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), mapId: null, herd: 'sheep' } },
        'mapEnv',
      ).status,
    ).toBe('single');

    const multiB: SandboxSideConfig = { kind: 'custom', draft: { ...cloneCustomBuildDraft(bengalisRatha), civ: 'Franks', militaryProduction: [], loom: 'none' } };
    const st1: SandboxAbState = { sideA, sideB: multiB, lastChangedKey: 'loom', preservedFutureParams: [], unknownParams: [] };
    const kept1 = keepOnlyLastChangedVar(CTX, st1);
    expect(diffSandboxInputs(CTX, kept1.state.sideA, kept1.state.sideB)).toMatchObject({ status: 'single', singleChangedItem: { key: 'loom' } });
    const kept2 = keepOnlyLastChangedVar(CTX, { ...st1, lastChangedKey: 'civ' });
    expect(diffSandboxInputs(CTX, kept2.state.sideA, kept2.state.sideB)).toMatchObject({ status: 'single', targetChanged: true });
    expect(diffSandboxInputs(CTX, resetVariantToBaseline(st1).sideA, resetVariantToBaseline(st1).sideB).status).toBe('identical');
    const promoted = promoteVariantToBaseline(st1);
    expect(promoted.sideA.kind === 'custom' && promoted.sideA.draft.civ).toBe('Franks');
    expect(calcBasisOfSide(promoted.sideA).kind).toBe('custom_solved');
  });

  it('roundtrips default-reset b_*, cross-kind, hz/b_hz, Cumans legacy URL, pageKey & macro presets', () => {
    expect(SANDBOX_AB_B_KEYS).toHaveLength(20);
    expect(SANDBOX_FUTURE_EXTENSION_KEYS).toEqual(['tc', 'b_tc']);

    const nonDefaultA: SandboxSideConfig = {
      kind: 'custom',
      draft: {
        ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
        civ: 'Bengalis',
        mapId: 'arena',
        tier: 'max',
        herd: 'cow',
        buildings: [{ buildingId: 82, count: 1 }],
        ecoTechs: [],
        loom: 'none',
        militaryProduction: [{ unitId: 1759, buildingId: 82, count: 1 }],
        feudalTransition: { unitId: 74, buildingId: 12, buildingCount: 1, count: 3 },
        market: { strategy: 'buy-stone-castle', buyStoneLots: 2 },
        maintenance: false,
        deer: 2,
        dist: 7,
        house: false,
        overrides: { feudalClickVils: 24 },
      },
    };
    const defaultB: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT) };
    const st: SandboxAbState = { sideA: nonDefaultA, sideB: defaultB, lastChangedKey: null, preservedFutureParams: [['tc', '3'], ['b_tc', '1']], unknownParams: [['utm', 'test']] };
    const sp = new URLSearchParams(encodeSandboxAbQuery(st));
    for (const [k, v] of [['b_civ', 'Generic'], ['b_map', 'generic'], ['b_bld', 'none'], ['b_tech', '202'], ['b_loom', 'dark'], ['b_ov', 'none']]) {
      expect(sp.get(k!)).toBe(v);
    }
    const dec = decodeSandboxAbQuery(sp, RULES_FOR, CTX);
    expect(dec.notices).toEqual([]);
    expect(dec.state.preservedFutureParams).toEqual(st.preservedFutureParams);
    expect(dec.state.sideB.kind === 'custom' && hasCustomOverrides(dec.state.sideB.draft.overrides)).toBe(false);

    const crossSp = new URLSearchParams(
      encodeSandboxAbQuery({
        sideA: defaultB,
        sideB: { kind: 'preset', boId: 'fast-castle-boom', civ: 'Franks', mapId: 'arena', tier: 'typical', dist: 4, house: true },
        lastChangedKey: null,
        preservedFutureParams: [],
        unknownParams: [],
      }),
    );
    expect(crossSp.get('b_kind')).toBe('preset');
    expect(crossSp.has('b_bld')).toBe(false);
    expect(decodeSandboxAbQuery(crossSp, RULES_FOR, CTX).state.sideB.kind).toBe('preset');

    const coldAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&hz=25&b_hz=0'), RULES_FOR, CTX);
    expect(coldAb.state.sideA.kind === 'custom' && coldAb.state.sideA.draft.horizonMin).toBe(25);
    expect(coldAb.state.sideB.kind === 'custom' && coldAb.state.sideB.draft.horizonMin).toBeNull();
    const nomadAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&map=nomad&b_map=nomad'), RULES_FOR, CTX);
    expect(nomadAb.state.sideA.kind === 'custom' && nomadAb.state.sideA.draft.mapId).toBeNull();
    expect(nomadAb.state.sideB.kind === 'custom' && nomadAb.state.sideB.draft.mapId).toBeNull();
    const nomadPresetAb = decodeSandboxAbQuery(new URLSearchParams('mode=ab&bo=fast-castle-boom&map=nomad&b_map=nomad'), RULES_FOR, CTX);
    expect(nomadPresetAb.state.sideA.kind === 'preset' && nomadPresetAb.state.sideA.mapId).toBeNull();
    expect(nomadPresetAb.state.sideB.kind === 'preset' && nomadPresetAb.state.sideB.mapId).toBeNull();
    expect(nomadPresetAb.notices.some((n) => n.includes('0-TC 散民开局'))).toBe(true);
    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&age=3&hz=45'), RULES_FOR).draft.horizonMin).toBe(30);
    expect(reconcileDraftForCivAge(CTX, { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), targetAge: 3, horizonMin: 35 }).draft.horizonMin).toBe(30);
    expect(createCustomBuildCatalog(CTX, 'Cumans', 2).buildings.find((b) => b.buildingId === 109)?.max).toBe(1);
    expect([milestoneBuildingMax(109, 'Cumans', 2), milestoneBuildingMax(109, 'Cumans', 3)]).toEqual([1, 2]);
    const decCumans = decodeCustomBuildQuery(new URLSearchParams('mode=custom&v=1&civ=Cumans&age=2&bld=109%3A1&prod=83%3A109%3A2'), RULES_FOR);
    expect(decCumans.notices).toEqual([]);
    expect(decCumans.draft.tcVillagers).toBe(2);
    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&v=1&civ=Franks&age=2&bld=109%3A1&prod=83%3A109%3A2'), RULES_FOR).draft.tcVillagers).toBe(1);

    const raw = decodeCustomBuildQuery(new URLSearchParams('mode=custom&civ=Franks&b_civ=Bengalis&tc=3&hz=25&x=keep'), RULES_FOR);
    expect(new URLSearchParams(encodeCustomBuildQuery(raw.draft, { unknown: raw.unknown, preservedFutureParams: raw.preservedFutureParams })).has('b_civ')).toBe(false);
    expect(pageKey('/builds', '?mode=ab&bo=scouts-18')).toBe('/sandbox');
    expect(canonicalMetaKey('/sandbox', '/sandbox', '?bo=fast-castle-boom')).toBe('/sandbox/fast-castle-boom');
    expect(buildMacroPresetAbState(CTX, 'castle-1tc-knights-vs-3tc-boom')?.sideA.kind).toBe('custom');
    expect(buildMacroPresetAbState(CTX, 'cumans-feudal-2tc-vs-1tc-scouts')?.sideB.kind).toBe('custom');

    const dualArch = validateCustomBuildGoal(PLANNER_CTX, {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 2,
      milestoneBuildings: [{ buildingId: 87, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }, { unitId: 7, buildingId: 87, count: 1 }],
    });
    expect(dualArch.ok && dualArch.normalized.requiredBuildings.find((b) => b.buildingId === 87)?.count).toBe(2);
  });
});
