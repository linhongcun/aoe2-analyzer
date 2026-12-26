/**
 * Consolidated unit civilization ranking domain tests:
 * full 89-unit catalog ranking parity, tech filter & URL codecs,
 * modeled civ/team mechanisms, and unique-tech derivation (#1387 / #1494 / #1567 / #1697).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { finiteOr } from '../../src/domain/civRankShared';
import { applicableTrainingTechs, quoteTraining, selectTrainingIds } from '../../src/domain/duelTrainingCost';
import { makeSimContext, simTechs, simulate, type SimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import {
  buildCivRankDuelHref,
  buildCivRankSimHref,
  buildUnitCivRank,
  computeUnitCivRankSummary,
  DUEL_BUDGET_DEFAULT,
  filterUnitCivRankRows,
  isRankBestCell,
  quantizeRankMetric,
  RANK_METRIC_COLS,
  sortUnitCivRankRows,
  supportsUnitCivRank,
  unitHasApplicableRange,
  unitRankAgeBounds,
  unitRankCombatKind,
} from '../../src/domain/unitCivRank';
import {
  classifyUnitRankEmptyState,
  deriveUnitRankFilterTechs,
  filterRowsByTechs,
  hasUnitRankTechParam,
  readUnitRankQuery,
  reconcilePkOnTechFilter,
  reconcileTechFilterOnAgeChange,
  resolveUnitRankUrl,
  stripUnitRankQuery,
  withUnitRankQuery,
} from '../../src/domain/unitCivRankFilter';
import {
  createUnitRankTraceCollector,
  formatIgnoreArmorDetail,
  hasMountedReductionArmc,
  suppressCommonModeledMechs,
} from '../../src/domain/unitCivRankModeled';
import { deriveRowUniqueTechs, mergeUniqueTechModeledMechs } from '../../src/domain/unitCivRankUniqueTech';

let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  trees = await loadTrees();
  ctx = makeSimContext(CORE.techs, trees);
});

describe('Unit civilization ranking full-catalog invariants (#1387)', () => {
  it('traverses all 248 units (89 multi-civ eligible), verifies bounds, best-cell parity, sorting & duel/sim links', () => {
    const eligible = CORE.units.filter((u) => supportsUnitCivRank(u, false, false));
    expect(eligible.length).toBe(89);
    expect([
      supportsUnitCivRank(CORE.unitById[569], true, false),
      supportsUnitCivRank(CORE.unitById[569], false, true),
      DUEL_BUDGET_DEFAULT,
    ]).toEqual([false, false, 3000]);

    let totalRows = 0;
    let totalUnitAges = 0;
    for (const u of eligible) {
      const bounds = unitRankAgeBounds(u);
      expect(bounds.availableAges.length).toBeGreaterThan(0);
      for (const age of bounds.availableAges) {
        totalUnitAges++;
        const res = buildUnitCivRank(ctx, u, age);
        expect(res.rows.length, `u=${u.id} age=${age}`).toBeGreaterThanOrEqual(age < bounds.standardAge ? 1 : 2);
        totalRows += res.rows.length;
        for (const r of res.rows) {
          expect(Number.isFinite(r.hp) && r.hp > 0).toBe(true);
          expect(Number.isFinite(r.totalCost) && r.totalCost >= 0).toBe(true);
          expect(buildCivRankSimHref(u.id, r, age)).toContain(`/simulator?u=${u.id}&`);
        }
        const summary = computeUnitCivRankSummary(res.rows, res.applicableCols);
        expect(summary.bestValues).toBeDefined();
        const sortedHp = sortUnitCivRankRows(res.rows, 'hp', 'desc');
        expect(sortedHp[0]!.hp).toBeGreaterThanOrEqual(sortedHp[sortedHp.length - 1]!.hp);
      }
    }
    expect(totalUnitAges).toBeGreaterThanOrEqual(160);
    expect(totalRows).toBeGreaterThan(4000);

    // Representative unit checks: Paladin (569), Cavalier (283 early unlock Burgundians), Crossbow (24), Spearman (93)
    const pal = buildUnitCivRank(ctx, CORE.unitById[569]!, 4);
    const frPal = pal.rows.find((r) => r.civ === 'Franks')!;
    expect(frPal.hp).toBe(192);
    expect(isRankBestCell(pal, 'hp', frPal.hp)).toBe(true);
    expect(filterUnitCivRankRows(pal.rows, '法兰克', CORE.unitById[569]!, 4).rows.map((r) => r.civ)).toEqual(['Franks']);
    const duelHref = buildCivRankDuelHref(569, pal.rows[0]!, pal.rows[1]!, 4, unitRankCombatKind(CORE.unitById[569]!));
    expect(duelHref).toContain('/duel?');
    expect(unitHasApplicableRange(CORE.unitById[24]!)).toBe(true);
    expect(unitHasApplicableRange(CORE.unitById[128]!)).toBe(false);
    expect(unitRankAgeBounds(CORE.unitById[93]!).standardAge).toBe(2);
    expect(buildUnitCivRank(ctx, CORE.unitById[283]!, 3).rows.map((r) => r.civ)).toContain('Burgundians');
  });
});

describe('Unit civ rank tech filter & URL codecs (#1567)', () => {
  it('validates 1:1 filter duality, empty-state classification, PK reconciliation & canonical query codec', () => {
    const pal = buildUnitCivRank(ctx, CORE.unitById[569]!, 4);
    expect(pal.filterTechs.length).toBeGreaterThan(0);
    const bloodlines = pal.filterTechs.find((t) => t.id === 435);
    expect(bloodlines).toBeDefined();
    expect(deriveUnitRankFilterTechs(pal.filterTechs.map((f) => CORE.techById[f.id]!), pal.rows).length).toBeGreaterThan(0);

    const filtered = filterRowsByTechs(pal.rows, [435]);
    expect(filtered.every((r) => !r.missingTechs.some((m) => m.id === 435))).toBe(true);
    expect(filtered.some((r) => r.civ === 'Franks')).toBe(false);

    // Empty-state & reconciliation
    const allIds = pal.filterTechs.map((t) => t.id);
    const emptyFiltered = filterRowsByTechs(pal.rows, allIds);
    const emptyState = classifyUnitRankEmptyState({
      selectedTechs: pal.filterTechs,
      techFilteredRows: emptyFiltered,
      allAgeRows: pal.rows,
      filteredResult: filterUnitCivRankRows(emptyFiltered, '', CORE.unitById[569]!, 4),
      rawQuery: '',
      unit: CORE.unitById[569]!,
      age: 4,
    });
    expect(emptyState).toBeDefined();

    const rowByCiv = new Map(pal.rows.map((r) => [r.civ, r]));
    const pkRec = reconcilePkOnTechFilter(['Franks', 'Lithuanians'], filtered, rowByCiv);
    expect(pkRec.keptCivs).toEqual(['Lithuanians']);
    expect(pkRec.removedNames).toEqual(['法兰克']);
    const ageRec = reconcileTechFilterOnAgeChange([435, pal.filterTechs[0]!.id], pal.filterTechs, [bloodlines!]);
    expect(ageRec.keptIds).toEqual([435]);
    expect(Array.isArray(ageRec.removedTechs)).toBe(true);

    // URL codec roundtrip + corruption guard + strip
    const qs = withUnitRankQuery('?tab=rank&civ=Franks', [435], 4);
    expect(hasUnitRankTechParam(qs)).toBe(true);
    const parsed = readUnitRankQuery(qs, [4]);
    expect(parsed.tokens).toEqual([{ kind: 'id', id: 435, raw: '435' }]);
    const resolved = resolveUnitRankUrl(qs, pal.filterTechs, [4]);
    expect(resolved.validTechIds).toEqual([435]);
    expect(hasUnitRankTechParam(stripUnitRankQuery(qs))).toBe(false);
    expect(readUnitRankQuery('?rankTech=%E0%A4%A', [4]).tokens[0]?.kind).toBe('invalid');
  });
});

describe('Unit civ rank modeled mechanisms & unique techs (#1494 / #1697)', () => {
  it('audits modeled mechanisms, suppression, unique-tech derivation & quantized stat parity across catalog', () => {
    expect(formatIgnoreArmorDetail('乌兹钢')).toContain('乌兹钢');
    const u = CORE.unitById[569]!;
    const pal = buildUnitCivRank(ctx, u, 4);
    const fr = pal.rows.find((r) => r.civ === 'Franks')!;
    const avail = simTechs(ctx, u, 'Franks');
    const collector = createUnitRankTraceCollector(u, avail, 4);
    const frSim = simulate(ctx, u, 'Franks', 4, new Set(avail.filter((t) => t.t.age <= 4).map((t) => t.t.id)), new Set(), collector.trace);
    expect(collector.finish(frSim)).toBeDefined();

    // Common mechanism suppression
    const synthetic = [
      { modeledMechs: [{ key: 'shared', kind: 'bonus-add' as const, sourceKind: 'civ' as const, targets: ['骑兵'], label: 'A', segments: [], detail: 'd' }] },
      { modeledMechs: [{ key: 'shared', kind: 'bonus-add' as const, sourceKind: 'civ' as const, targets: ['骑兵'], label: 'A', segments: [], detail: 'd' }] },
    ];
    suppressCommonModeledMechs(synthetic);
    expect(synthetic[0]!.modeledMechs).toBeUndefined();
    expect(hasMountedReductionArmc(fr.modeledMechs)).toBe(false);

    // Unique tech derivation & quantized parity across representative units (569 Paladin, 448 Scout, 24 Crossbow, 1105 Steppe Lancer)
    for (const uid of [569, 448, 24, 1105]) {
      const unit = CORE.unitById[uid]!;
      const res = buildUnitCivRank(ctx, unit, 4);
      for (const row of res.rows) {
        const av = simTechs(ctx, unit, row.civ);
        const sel = new Set(row.selTechIds);
        const simRes = simulate(ctx, unit, row.civ, 4, sel, new Set());
        const trTechs = applicableTrainingTechs(ctx, unit, row.civ, 4);
        const trSel = selectTrainingIds('f', av, 4, trTechs, row.civ, unit.id, unit.chargeType ?? 0, unit.combatAbility ?? 0, unit.cls);
        const trQuote = quoteTraining(unit, row.civ, 4, trSel, trTechs);
        expect(quantizeRankMetric('hp', simRes.hp)).toBe(quantizeRankMetric('hp', row.hp));
        expect(finiteOr(trQuote.price.cost.Gold ?? 0, -1)).toBe(trQuote.price.cost.Gold ?? 0);
        const uts = deriveRowUniqueTechs({
          ctx,
          unit,
          civ: row.civ,
          age: 4,
          combatKind: res.combatKind,
          avail: av,
          costs: trTechs,
          sel,
          selTechIds: row.selTechIds,
          validTechIds: new Set(av.map((t) => t.t.id)),
          after: {
            hp: row.hp,
            atk: row.atk,
            rof: row.rof,
            dps: row.dps,
            ma: row.ma,
            pa: row.pa,
            rng: row.rng,
            spd: row.spd,
            totalCost: row.totalCost,
            gold: row.gold,
            bt: row.bt,
            estimatedCost: row.estimatedCost,
          },
        });
        expect(Array.isArray(uts)).toBe(true);
      }
      mergeUniqueTechModeledMechs(res.rows);
    }
    expect(RANK_METRIC_COLS.length).toBeGreaterThan(0);
  });
});
