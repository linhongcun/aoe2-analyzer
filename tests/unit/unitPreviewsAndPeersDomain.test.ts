/**
 * Consolidated unit core preview, portrait radar/DPS, sustained production preview,
 * unit peers comparison, automatic age changes & multi-form projection domain tests
 * (#1339 / #1456 / #1811 / #1881 / #1941).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civByEn, loadCore, loadTrees, type Core } from '../../src/data';
import { ageComparison } from '../../src/domain/ageComparison';
import { displayUnitAge } from '../../src/domain/availabilityAge';
import { buildFamilies } from '../../src/domain/family';
import { formatProductionNumber, ratePerMinute } from '../../src/domain/formatTime';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { calculateProduction } from '../../src/domain/production';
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
  RADAR_SCALES,
  STAT_BAR_ATK_MAX,
  statBarScale,
} from '../../src/domain/unitPortrait';
import { computeUnitSustainedPreview, PRODUCTION_PREVIEW_RES_TASK } from '../../src/domain/unitSustainedPreview';
import { upgradeComparison } from '../../src/domain/upgradeComparison';
import { switchSideForm } from '../../src/features/duel/logic/duelSide';
import {
  buildCivSwitchTarget,
  buildCloseSimTarget,
  buildCoreBaseTarget,
  buildCoreSyncTarget,
  buildOpenSimPresetTarget,
  computeTechToggleOutcome,
  splitTechsForTargetAge,
} from '../../src/features/units/unitCoreRoute';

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
      typeof entryMatchesCiv({ id: 0, age: 2, cls: [], ids: [], ef: [] } as never, core.unitById[448]!, 'Franks'),
    ]).toEqual([expect.any(String), expect.stringContaining('+'), 'boolean']);

    // Multi-form units (e.g. Ratha 1759 melee/ranged)
    const ownersWithForms = core.units.filter((u) => u.form);
    expect(ownersWithForms.length).toBeGreaterThan(0);
    for (const owner of ownersWithForms) {
      const sub = projectSubformUnit(owner, owner.form!);
      expect(sub.id).toBe(owner.form!.id);
      expect(findFormOwnersForSubform(core.units, owner.form!.id).map((o) => o.id)).toContain(owner.id);
      expect(resolveUnitOrForm(core.units, core.unitById, owner.form!.id)?.unit.id).toBe(owner.form!.id);
      if (sub.formOrigin) expect(typeof subformBudgetNote(sub.formOrigin)).toBe('string');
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
    expect(Array.isArray(ageAutoLinesFromSteps([], { isSubform: false }))).toBe(true);

    // Portrait archetype, radar, DPS & short tech labels
    const arch = classifyUnitArchetype(pal, preview.baseStats.rng, preview.simStats.rng);
    const dps = buildUnitPortraitDps(pal, preview.baseStats, preview.simStats, undefined, true);
    const radar = buildUnitPortraitRadar(pal, preview.baseStats, preview.simStats, dps, true);
    expect([radar.axes.length, dps.value !== null, Object.keys(RADAR_SCALES).length > 0, STAT_BAR_ATK_MAX > 0]).toEqual([6, true, true, true]);
    expect([clampRadarRatio(150, 100, '150').ratio, statBarScale('atk', arch).max > 0, typeof deriveTechShortEffect([{ s: 'hp', v: 20 }], false)]).toEqual([1, true, 'string']);

    // Route helpers
    const loc = { pathname: '/unit/569', search: '?civ=Franks' };
    const baseTarget = buildCoreBaseTarget(loc, 'Franks', false);
    const syncTarget = buildCoreSyncTarget(loc, 569, 'Franks', 4, fullIds);
    const civTarget = buildCivSwitchTarget(loc, ctx, pal, pal, 'Britons', core.techById);
    const presetTarget = buildOpenSimPresetTarget(loc, 569, 'Franks', 4, fullIds);
    const closeTarget = buildCloseSimTarget({ pathname: '/unit/569', search: '?tab=sim&civ=Franks', hash: '' }, null);
    expect([baseTarget.pathname, syncTarget.pathname, civTarget.search, presetTarget.search, closeTarget.search]).toEqual([
      '/unit/569',
      expect.stringContaining('/unit/569'),
      expect.stringContaining('civ=Britons'),
      expect.stringContaining('tab=sim'),
      expect.not.stringContaining('tab=sim'),
    ]);
    const split = splitTechsForTargetAge('Franks', fullIds, 3, core.techById);
    expect(Array.isArray(split.kept)).toBe(true);
    const toggled = computeTechToggleOutcome('Franks', fullIds[0]!, new Set(fullIds), 4, fullIds.map((id) => core.techById[id]!), core.techById);
    expect(toggled?.sortedNext).not.toContain(fullIds[0]!);
    expect(knight.id).toBe(38);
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
      expect(typeof formatProductionNumber(sustained.total)).toBe('string');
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
});
