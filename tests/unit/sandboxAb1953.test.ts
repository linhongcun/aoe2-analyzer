import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import { simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { canonicalMetaKey, pageKey } from '../../src/domain/sharePage';
import { compareBuilds } from '../../src/features/builds/custom/buildCompare';
import { snapshotFromTemplate } from '../../src/features/builds/custom/buildCompareSlots';
import { CUSTOM_BUILD_PRESETS, resolvePresetDraft, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { cloneCustomBuildDraft, decodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery, hasCustomOverrides } from '../../src/features/builds/custom/customBuildCodec';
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
import trees from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';

const CTX = { core: CORE, trees: trees as unknown as Trees };
const PLANNER_CTX = { core: CORE, trees: trees as unknown as Trees, eco: ECO };
const RULES_FOR = rulesForCustomBuild(CTX);
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

const LAND_PRESET_IDS = [
  'archers-19',
  'drush-fc',
  'fast-castle-boom',
  'fast-castle-knights',
  'feudal-drush-18',
  'maa-archers-18',
  'scouts-18',
] as const;

describe('sandboxAb1953: classicPresetToCustomDraft', () => {
  it.each(LAND_PRESET_IDS)('converts land preset %s into a valid feasible CustomBuildDraft', (boId) => {
    expect(isClassicPresetConvertible(boId)).toBe(true);
    const converted = classicPresetToCustomDraft(CTX, boId, {
      civ: 'Generic',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    });
    expect(converted.ok, `convert ${boId}`).toBe(true);
    if (!converted.ok) return;
    const validation = validateCustomBuildGoal(PLANNER_CTX, goalFromDraft(converted.draft));
    expect(validation.ok, `validate ${boId}`).toBe(true);
    const solved = planDraft(PLANNER_CTX, converted.draft);
    expect(solved.status, `planDraft ${boId}`).toBe('feasible');
    expect(converted.caveats.length).toBeGreaterThan(0);
  });

  it('archers-19 omits Blacksmith 103 and passes 8/8 regression scenarios as feasible', () => {
    const cases: readonly { civ: string; mapId: string | null; herd?: 'sheep' | 'cow' }[] = [
      { civ: 'Generic', mapId: null },
      { civ: 'Britons', mapId: null },
      { civ: 'Mayans', mapId: null },
      { civ: 'Ethiopians', mapId: null },
      { civ: 'Tatars', mapId: null },
      { civ: 'Vikings', mapId: null },
      { civ: 'Generic', mapId: 'arena', herd: 'sheep' },
      { civ: 'Generic', mapId: 'arena', herd: 'cow' },
    ];
    for (const c of cases) {
      const res = classicPresetToCustomDraft(CTX, 'archers-19', {
        civ: c.civ,
        mapId: c.mapId,
        tier: 'typical',
        herd: c.herd,
        dist: 4,
        house: true,
      });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.draft.buildings).toEqual([{ buildingId: 87, count: 1 }]);
      expect(res.caveats.join(' ')).toContain('铁匠铺');
      expect(res.caveats.join(' ')).toContain('199');
      const solved = planDraft(PLANNER_CTX, res.draft);
      expect(solved.status, `archers-19 ${c.civ} ${c.mapId ?? 'generic'} ${c.herd ?? ''}`).toBe('feasible');
    }
  }, 20000);

  it('rejects water-dependent hybrid-fish-18 honestly and reconciles missing-unit civs safely', () => {
    expect(isClassicPresetConvertible('hybrid-fish-18')).toBe(false);
    const fish = classicPresetToCustomDraft(CTX, 'hybrid-fish-18', {
      civ: 'Generic',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    });
    expect(fish.ok).toBe(false);
    if (!fish.ok) expect(fish.reason).toBe('water_dependent');

    const mayanKnights = classicPresetToCustomDraft(CTX, 'fast-castle-knights', {
      civ: 'Mayans',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    });
    expect(mayanKnights.ok).toBe(true);
    if (mayanKnights.ok) {
      expect(mayanKnights.draft.militaryProduction).toEqual([]);
      expect(mayanKnights.reconcileNotices.length).toBeGreaterThan(0);
    }

    const mapucheDrush = classicPresetToCustomDraft(CTX, 'feudal-drush-18', {
      civ: 'Mapuche',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    });
    expect(mapucheDrush.ok).toBe(true);
  });
});

describe('sandboxAb1953: snapshotFromTemplate zero-drift & classic comparisons', () => {
  it('matches simulateBuild arrival times and mine caps with zero drift across all 8 presets and Arena env', () => {
    const arena = getMapPhysicalModel('arena')!;
    const siteDistances = extractMapSiteDistances(arena, 'max');
    const mineCaps = mapNominalMineCaps(arena);

    for (const bo of buildOrders) {
      const snap = snapshotFromTemplate(PLANNER_CTX, bo.id, 'Franks', {
        mapId: null,
        tier: 'typical',
        dist: 7,
        house: false,
      });
      expect(snap).not.toBeNull();
      const tl = simulateBuild(bo, 'Franks', ECO, UPS, { walkTiles: 7, autoHouses: false }, { includeAgeClickPop: true });
      const castle = tl.ageUps.find((a) => a.age === 'castle')?.reachAt ?? null;
      const feudal = tl.ageUps.find((a) => a.age === 'feudal')?.reachAt ?? null;
      expect(snap!.ages.feudal).toBe(feudal);
      expect(snap!.ages.castle).toBe(castle);
      expect(snap!.tcIdleSec).toBe(tl.tcIdleTotal);
      expect(snap!.calcBasisLabel).toBe('经典步骤实算');
    }

    const arenaSnap = snapshotFromTemplate(PLANNER_CTX, 'fast-castle-boom', 'Bengalis', {
      mapId: 'arena',
      tier: 'max',
      dist: 4,
      house: true,
    });
    const arenaTl = simulateBuild(
      buildOrders.find((b) => b.id === 'fast-castle-boom')!,
      'Bengalis',
      ECO,
      UPS,
      { walkTiles: 4, autoHouses: true, siteDistances: siteDistances! },
      { includeAgeClickPop: true, ...(mineCaps ? { mineCaps } : {}) },
    );
    expect(arenaSnap!.ages.castle).toBe(arenaTl.ageUps.find((a) => a.age === 'castle')?.reachAt ?? null);
    expect(arenaSnap!.mineReport).not.toBeNull();
    expect(arenaSnap!.conditions.mapId).toBe('arena');
  });

  it('produces exact Franks vs Bengalis 23+2 delta (B earlier by 0:16)', () => {
    const snapA = snapshotFromSandboxSide(PLANNER_CTX, {
      kind: 'preset',
      boId: 'fast-castle-boom',
      civ: 'Franks',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    })!;
    const snapB = snapshotFromSandboxSide(PLANNER_CTX, {
      kind: 'preset',
      boId: 'fast-castle-boom',
      civ: 'Bengalis',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    })!;
    const report = compareBuilds(snapA, snapB);
    const castleRow = report.groups.find((g) => g.id === 'ages')!.rows.find((r) => r.id === 'age-3')!;
    expect(castleRow.diff).toBe('B 早 0:16');
  });
});

describe('sandboxAb1953: diffSandboxInputs, cascade isolation & state transitions', () => {
  const bengalisRatha = resolvePresetDraft(CTX, CUSTOM_BUILD_PRESETS[0]!, 'Bengalis');

  it('identifies identical, single-var, and multi-var diffs accurately', () => {
    const sideA: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(bengalisRatha) };
    const identical = diffSandboxInputs(CTX, sideA, cloneSandboxSide(sideA));
    expect(identical.status).toBe('identical');
    expect(identical.count).toBe(0);

    const sideBLoom: SandboxSideConfig = {
      kind: 'custom',
      draft: { ...cloneCustomBuildDraft(bengalisRatha), loom: 'none' },
    };
    const single = diffSandboxInputs(CTX, sideA, sideBLoom, 'loom');
    expect(single.status).toBe('single');
    expect(single.singleChangedItem?.key).toBe('loom');
    expect(single.singleChangedItem?.valueA).toBe('黑暗末期');
    expect(single.singleChangedItem?.valueB).toBe('不开');

    const sideBMulti: SandboxSideConfig = {
      kind: 'custom',
      draft: { ...cloneCustomBuildDraft(bengalisRatha), loom: 'none', ecoTechs: [] },
    };
    const multi = diffSandboxInputs(CTX, sideA, sideBMulti, 'ecoTechs');
    expect(multi.status).toBe('multi');
    expect(multi.count).toBe(2);
    expect(multi.keepableKey).toBe('ecoTechs');
    expect(multi.items.find((x) => x.key === 'ecoTechs')?.isLastChanged).toBe(true);
  });

  it('isolates civ cascade (Bengalis Ratha -> Franks) as single-var with targetChanged and free eco tech filtering', () => {
    const sideA: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(bengalisRatha) };
    const franksDraft = { ...cloneCustomBuildDraft(bengalisRatha), civ: 'Franks', militaryProduction: [] };
    const sideB: SandboxSideConfig = { kind: 'custom', draft: franksDraft };
    const res = diffSandboxInputs(CTX, sideA, sideB, 'civ');
    expect(res.status).toBe('single');
    expect(res.items.map((x) => x.key)).toEqual(['civ']);
    expect(res.targetChanged).toBe(true);
    expect(res.cascade.some((c) => c.kind === 'removed_unit' && c.affectsTarget)).toBe(true);
    expect(res.cascade.some((c) => c.kind === 'free_tech_diff' && c.textZh.includes('马轭'))).toBe(true);

    // Turks free Chemistry (47) must NOT appear in eco tech cascade
    const turksDraft = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Turks', targetAge: 4 as const };
    const genericImp = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Generic', targetAge: 4 as const };
    const turkDiff = diffSandboxInputs(CTX, { kind: 'custom', draft: genericImp }, { kind: 'custom', draft: turksDraft }, 'civ');
    expect(turkDiff.cascade.some((c) => c.textZh.includes('化学'))).toBe(false);

    // Armenians Fortified Church (1806) normalizes Monastery (104) Monk without falsely flagging removed_unit
    const genericMonk = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Generic',
      buildings: [{ buildingId: 104, count: 1 }],
      militaryProduction: [{ unitId: 125, buildingId: 104, count: 1 }],
    };
    const armenianMonk = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Armenians',
      buildings: [{ buildingId: 1806, count: 1 }],
      militaryProduction: [{ unitId: 125, buildingId: 1806, count: 1 }],
    };
    const armDiff = diffSandboxInputs(CTX, { kind: 'custom', draft: genericMonk }, { kind: 'custom', draft: armenianMonk }, 'civ');
    expect(armDiff.status).toBe('single');
    expect(armDiff.targetChanged).toBe(false);
    expect(armDiff.cascade.some((c) => c.kind === 'removed_unit')).toBe(false);
    expect(armDiff.cascade.some((c) => c.kind === 'normalized_building')).toBe(true);
  });

  it('handles Huns house exemption and Arena cow -> Generic without false multi-var', () => {
    const basePreset: SandboxSideConfig = {
      kind: 'preset',
      boId: 'scouts-18',
      civ: 'Franks',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    };
    const hunsPreset: SandboxSideConfig = { ...basePreset, civ: 'Huns', house: false };
    const hunsDiff = diffSandboxInputs(CTX, basePreset, hunsPreset, 'civ');
    expect(hunsDiff.status).toBe('single');
    expect(hunsDiff.items.map((x) => x.key)).toEqual(['civ']);
    expect(hunsDiff.cascade.some((c) => c.textZh.includes('匈奴'))).toBe(true);

    const arenaCow: SandboxSideConfig = {
      kind: 'custom',
      draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), mapId: 'arena', herd: 'cow' },
    };
    const genericSheep: SandboxSideConfig = {
      kind: 'custom',
      draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), mapId: null, herd: 'sheep' },
    };
    const mapDiff = diffSandboxInputs(CTX, arenaCow, genericSheep, 'mapEnv');
    expect(mapDiff.status).toBe('single');
    expect(mapDiff.items.map((x) => x.key)).toEqual(['mapEnv']);
  });

  it('supports resetVariantToBaseline, promoteVariantToBaseline, and dual-order keepOnlyLastChangedVar with notices', () => {
    const sideA: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(bengalisRatha) };
    const sideB: SandboxSideConfig = {
      kind: 'custom',
      draft: { ...cloneCustomBuildDraft(bengalisRatha), civ: 'Franks', militaryProduction: [], loom: 'none' },
    };

    // Order 1: lastChanged = loom -> restores Bengalis + Ratha, keeps only loom=none
    const state1: SandboxAbState = { sideA, sideB, lastChangedKey: 'loom', preservedFutureParams: [], unknownParams: [] };
    const kept1 = keepOnlyLastChangedVar(CTX, state1);
    const diff1 = diffSandboxInputs(CTX, kept1.state.sideA, kept1.state.sideB);
    expect(diff1.status).toBe('single');
    expect(diff1.singleChangedItem?.key).toBe('loom');
    expect(kept1.state.sideB.kind === 'custom' && kept1.state.sideB.draft.militaryProduction[0]?.unitId).toBe(1759);

    // Order 2: lastChanged = civ -> restores loom=dark, keeps only civ=Franks + cascade
    const state2: SandboxAbState = { sideA, sideB, lastChangedKey: 'civ', preservedFutureParams: [], unknownParams: [] };
    const kept2 = keepOnlyLastChangedVar(CTX, state2);
    const diff2 = diffSandboxInputs(CTX, kept2.state.sideA, kept2.state.sideB);
    expect(diff2.status).toBe('single');
    expect(diff2.singleChangedItem?.key).toBe('civ');
    expect(diff2.targetChanged).toBe(true);

    // Dependency stripping notice: B keeps buy-stone-castle on castle-less A
    const noCastleA: SandboxSideConfig = { kind: 'custom', draft: cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT) };
    const castleBuyB: SandboxSideConfig = {
      kind: 'custom',
      draft: {
        ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
        buildings: [{ buildingId: 82, count: 1 }],
        market: { strategy: 'buy-stone-castle', buyStoneLots: 2 },
      },
    };
    const keptMkt = keepOnlyLastChangedVar(CTX, {
      sideA: noCastleA,
      sideB: castleBuyB,
      lastChangedKey: 'market',
      preservedFutureParams: [],
      unknownParams: [],
    });
    expect(keptMkt.notices.length).toBeGreaterThan(0);

    const reset = resetVariantToBaseline(state1);
    expect(diffSandboxInputs(CTX, reset.sideA, reset.sideB).status).toBe('identical');

    const promoted = promoteVariantToBaseline(state1);
    expect(diffSandboxInputs(CTX, promoted.sideA, promoted.sideB).status).toBe('identical');
    expect(promoted.sideA.kind === 'custom' && promoted.sideA.draft.civ).toBe('Franks');
    expect(calcBasisOfSide(promoted.sideA).kind).toBe('custom_solved');
  });
});

describe('sandboxAb1953: URL codec roundtrip, default-reset encoding, cross-kind & future extension keys', () => {
  it('roundtrips all default-reset b_* fields cleanly (including tech=[] vs [202])', () => {
    const nonDefaultA: SandboxSideConfig = {
      kind: 'custom',
      draft: {
        ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
        civ: 'Bengalis',
        mapId: 'arena',
        tier: 'max',
        herd: 'cow',
        targetAge: 3,
        buildings: [{ buildingId: 82, count: 1 }],
        ecoTechs: [],
        loom: 'none',
        tcVillagers: 1,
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
    const defaultB: SandboxSideConfig = {
      kind: 'custom',
      draft: cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
    };
    const state: SandboxAbState = {
      sideA: nonDefaultA,
      sideB: defaultB,
      lastChangedKey: null,
      preservedFutureParams: [
        ['ev', '600:idle:20'],
        ['b_ev', '600:idle:30'],
        ['tc', '3'],
        ['b_tc', '1'],
        ['hz', '25'],
        ['b_hz', '30'],
      ],
      unknownParams: [['utm', 'test']],
    };

    const query = encodeSandboxAbQuery(state);
    const sp = new URLSearchParams(query);
    expect(sp.get('b_civ')).toBe('Generic');
    expect(sp.get('b_map')).toBe('generic');
    expect(sp.get('b_bld')).toBe('none');
    expect(sp.get('b_tech')).toBe('202');
    expect(sp.get('b_loom')).toBe('dark');
    expect(sp.get('b_prod')).toBe('83:109:1');
    expect(sp.get('b_ft')).toBe('none');
    expect(sp.get('b_mkt')).toBe('none');
    expect(sp.get('b_maint')).toBe('1');
    expect(sp.get('b_deer')).toBe('0');
    expect(sp.get('b_dist')).toBe('4');
    expect(sp.get('b_house')).toBe('1');
    expect(sp.get('b_ov')).toBe('none');
    for (const k of SANDBOX_FUTURE_EXTENSION_KEYS) expect(sp.has(k)).toBe(true);

    const decoded = decodeSandboxAbQuery(sp, RULES_FOR, CTX);
    expect(decoded.notices).toEqual([]);
    expect(decoded.state.preservedFutureParams).toEqual(state.preservedFutureParams);
    expect(decoded.state.unknownParams).toEqual(state.unknownParams);
    expect(decoded.state.sideB.kind).toBe('custom');
    if (decoded.state.sideB.kind === 'custom') {
      expect(decoded.state.sideB.draft.civ).toBe('Generic');
      expect(decoded.state.sideB.draft.mapId).toBeNull();
      expect(decoded.state.sideB.draft.ecoTechs).toEqual([202]);
      expect(decoded.state.sideB.draft.loom).toBe('dark');
      expect(decoded.state.sideB.draft.buildings).toEqual([]);
      expect(decoded.state.sideB.draft.market.strategy).toBe('none');
      expect(hasCustomOverrides(decoded.state.sideB.draft.overrides)).toBe(false);
    }

    // Reverse check: A has default [202], B has empty [] -> emits b_tech=none and decodes to []
    const revState: SandboxAbState = {
      sideA: defaultB,
      sideB: { kind: 'custom', draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), ecoTechs: [] } },
      lastChangedKey: null,
      preservedFutureParams: [],
      unknownParams: [],
    };
    const revSp = new URLSearchParams(encodeSandboxAbQuery(revState));
    expect(revSp.get('b_tech')).toBe('none');
    const revDecoded = decodeSandboxAbQuery(revSp, RULES_FOR, CTX);
    expect(revDecoded.state.sideB.kind === 'custom' && revDecoded.state.sideB.draft.ecoTechs).toEqual([]);
  });

  it('supports bidirectional cross-kind encoding (A=custom, B=preset without spurious custom b_* keys)', () => {
    const state: SandboxAbState = {
      sideA: {
        kind: 'custom',
        draft: { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), civ: 'Bengalis', mapId: 'arena', tier: 'max' },
      },
      sideB: {
        kind: 'preset',
        boId: 'fast-castle-boom',
        civ: 'Franks',
        mapId: 'arena',
        tier: 'typical',
        dist: 4,
        house: true,
      },
      lastChangedKey: null,
      preservedFutureParams: [],
      unknownParams: [],
    };
    const sp = new URLSearchParams(encodeSandboxAbQuery(state));
    expect(sp.get('b_kind')).toBe('preset');
    expect(sp.get('b_bo')).toBe('fast-castle-boom');
    expect(sp.get('b_civ')).toBe('Franks');
    expect(sp.get('b_tier')).toBe('typical');
    expect(sp.has('b_bld')).toBe(false);
    expect(sp.has('b_ov')).toBe(false);
    expect(sp.has('b_tech')).toBe(false);

    const decoded = decodeSandboxAbQuery(sp, RULES_FOR, CTX);
    expect(decoded.notices).toEqual([]);
    expect(decoded.state.sideA.kind).toBe('custom');
    expect(decoded.state.sideB.kind).toBe('preset');
    if (decoded.state.sideB.kind === 'preset') {
      expect(decoded.state.sideB.boId).toBe('fast-castle-boom');
      expect(decoded.state.sideB.civ).toBe('Franks');
      expect(decoded.state.sideB.mapId).toBe('arena');
      expect(decoded.state.sideB.tier).toBe('typical');
    }
  });

  it('filters b_* in customBuildCodec RESERVED while preserving future extension keys in order', () => {
    const raw = new URLSearchParams('mode=custom&civ=Franks&b_civ=Bengalis&ev=300:raid&hz=25&x=keep');
    const decoded = decodeCustomBuildQuery(raw, RULES_FOR);
    expect(decoded.unknown).toEqual([['x', 'keep']]);
    expect(decoded.preservedFutureParams).toEqual([
      ['ev', '300:raid'],
      ['hz', '25'],
    ]);
    const encoded = encodeCustomBuildQuery(decoded.draft, {
      unknown: decoded.unknown,
      preservedFutureParams: decoded.preservedFutureParams,
    });
    const outSp = new URLSearchParams(encoded);
    expect(outSp.has('b_civ')).toBe(false);
    expect(outSp.get('ev')).toBe('300:raid');
    expect(outSp.get('hz')).toBe('25');
    expect(outSp.get('x')).toBe('keep');
    expect(SANDBOX_AB_B_KEYS).toHaveLength(18);
  });

  it('pageKey and canonicalMetaKey keep /sandbox for mode=ab and legacy /builds', () => {
    expect(pageKey('/sandbox', '?mode=ab&bo=scouts-18')).toBe('/sandbox');
    expect(pageKey('/builds', '?mode=ab&bo=scouts-18')).toBe('/sandbox');
    expect(pageKey('/sandbox', '?bo=scouts-18')).toBe('/sandbox/scouts-18');
    expect(canonicalMetaKey('/builds', '/builds', '')).toBe('/sandbox');
    expect(canonicalMetaKey('/builds', '/builds', '?mode=ab&bo=scouts-18')).toBe('/sandbox');
    expect(canonicalMetaKey('/sandbox', '/sandbox', '?bo=fast-castle-boom')).toBe('/sandbox/fast-castle-boom');
  });
});
