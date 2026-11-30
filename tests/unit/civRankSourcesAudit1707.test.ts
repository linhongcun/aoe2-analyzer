import { expect, it } from 'vitest';
import { civByEn, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildingAge, trainingUnitAge } from '../../src/domain/availabilityAge';
import { buildingRankAgeBounds, buildBuildingCivRank, quantizeBuildingRankMetric, supportsBuildingCivRank } from '../../src/domain/buildingCivRank';
import { simulateBuilding } from '../../src/domain/buildingSim';
import { MANUAL_BUILDING_CIV_BONUSES } from '../../src/domain/buildingEffects.manual';
import { costSum } from '../../src/domain/duel';
import { applicableTrainingTechs, quoteTraining } from '../../src/domain/duelTrainingCost';
import { DAT, toEffects } from '../../src/domain/datEffects';
import { BONUS_SRC } from '../../src/domain/effects';
import { MANUAL_CIV_BONUSES, MANUAL_TEAM_BONUSES } from '../../src/domain/effects.manual';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import type { Building, Effect, Unit } from '../../src/domain/types';
import {
  buildCivRankDuelHref,
  buildCivRankSimHref,
  buildUnitCivRank,
  quantizeRankMetric,
  supportsUnitCivRank,
  unitRankAgeBounds,
} from '../../src/domain/unitCivRank';
import type { AutoMetric } from '../../src/domain/rankSource';

const trees = await loadTrees();
const ctx = makeSimContext(CORE.techs, trees);
const bctx = { core: CORE, trees };
const attrs = ['hp', 'atk', 'rof', 'ma', 'pa', 'rng', 'spd', 'bt'] as const;
const attribution = { status: 'idle' } as const;
const batch = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const bump = (counts: Record<string, number>, key: string) => {
  counts[key] = (counts[key] ?? 0) + 1;
};

function rawCandidates(entity: { unit: Unit } | { building: Building }, civ: string, age: number, counts: Record<string, number>) {
  const building = 'building' in entity ? entity.building : undefined;
  const unit = 'unit' in entity ? entity.unit : undefined;
  const id = (building ?? unit)!.id;
  const candidate = new Map<string, Effect[]>();
  const append = (key: string, effects: Effect[]) => candidate.set(key, [...(candidate.get(key) ?? []), ...effects]);
  const e = DAT.civs[civ];
  const hit = (r: { b?: 1; t: number[] }) => Boolean(r.b) === Boolean(building) && r.t.includes(id);
  for (const [idx] of (civByEn(civ)?.bon ?? []).entries()) {
    const key = `civ:${civ}:bonus:${idx}`;
    if (BONUS_SRC[civ]?.[idx] === 'manual') {
      if (building)
        for (const [pred, effects, , index] of MANUAL_BUILDING_CIV_BONUSES[civ] ?? []) {
          if (index === idx && pred(building)) append(key, effects(age));
        }
      if (unit)
        for (const [pred, effects, , index] of MANUAL_CIV_BONUSES[civ] ?? []) {
          if (index === idx && pred(unit)) append(key, effects(age));
        }
    }
    for (const dat of e?.bonus ?? []) {
      if (dat.idx !== idx || !dat.combat || dat.rulesUnowned || dat.age < 1 || dat.age > age) continue;
      const matched = dat.rules.filter(hit).flatMap((r) => toEffects(r.fx));
      if (!matched.length) continue;
      if (dat.req.length) bump(counts, 'needsResearch');
      else append(key, matched);
    }
  }
  for (const dat of e?.bonus ?? []) {
    if (dat.idx === null && dat.combat && !dat.rulesUnowned && dat.age <= age && dat.rules.some(hit)) bump(counts, 'unknownIdentity');
  }
  for (const g of DAT.generic) {
    if (g.age < 1 || g.age > age || !g.rules.some(hit)) continue;
    if (!g.civs?.length) bump(counts, 'genericBaseline');
    else if (!g.civs.includes(civ)) bump(counts, 'regionalNonMatch');
    else if (g.req.length || g.reqMarkers?.length) bump(counts, 'needsResearch');
    else if (unit)
      append(
        `regional:${g.tech}`,
        g.rules.filter(hit).flatMap((r) => toEffects(r.fx)),
      );
    else bump(counts, 'buildingRegionalOutOfScope');
  }
  if (e?.team.combat)
    append(
      `own-team:${civ}`,
      e.team.rules.filter(hit).flatMap((r) => toEffects(r.fx)),
    );
  else if (unit)
    for (const [teamCiv, , pred, effects] of MANUAL_TEAM_BONUSES) {
      if (teamCiv === civ && pred(unit)) append(`own-team:${civ}`, effects);
    }
  for (const [key, effects] of candidate) {
    if (effects.some((fx) => (building ? fx.s === 'hp' : attrs.some((attr) => attr === fx.s)))) continue;
    if (effects.length) bump(counts, 'noScopedAttribute');
    candidate.delete(key);
  }
  return candidate;
}

function stableUnitRow({ autoSources, rankQuote, modeledMechs, uniqueTechs, ...old }: ReturnType<typeof buildUnitCivRank>['rows'][number]) {
  const details = [...(modeledMechs?.map((m) => m.detail) ?? []), ...(autoSources?.flatMap((g) => g.notes) ?? [])].sort();
  return {
    ...old,
    details,
    hasQuote: Boolean(rankQuote),
    uniqueTechs: uniqueTechs?.map(({ unchangedArmor, ...tech }) => {
      void unchangedArmor;
      return tech;
    }),
  };
}

// Partition by entity so the independent audit is bounded without raising the per-test timeout.
const units = CORE.units.filter((unit) => supportsUnitCivRank(unit, false, false));
for (const [i, group] of batch(units, 7).entries()) {
  it(`units: independent raw source universe ${i + 1}/${Math.ceil(units.length / 7)}`, () => {
    const counts: Record<string, number> = {};
    for (const unit of group)
      for (const age of unitRankAgeBounds(unit).availableAges) {
        bump(counts, 'configurations');
        const events: string[] = [];
        const full = buildUnitCivRank(ctx, unit, age, { onEvent: (event, civ, key) => events.push(`${event}:${civ ?? ''}:${key ?? ''}`) });
        const old = buildUnitCivRank(ctx, unit, age);
        const available = unit.civs.filter((civ) => trainingUnitAge(civ, unit.id, unit.age) <= age);
        expect(full.rows.map((row) => row.civ).sort()).toEqual(available.sort());
        expect(full.rows.map((r) => r.civ)).toEqual(old.rows.map((r) => r.civ));
        expect(full.champions).toEqual(old.champions);
        expect(full.bestValues).toEqual(old.bestValues);
        expect(full.filterTechs).toEqual(old.filterTechs);
        expect(events.filter((e) => e.startsWith('build:'))).toHaveLength(1);
        expect(events.filter((e) => e.startsWith('full:'))).toHaveLength(available.length);
        expect(events.filter((e) => e.startsWith('quote:'))).toHaveLength(available.length);
        expect(new Set(events).size).toBe(events.length);
        for (const [j, row] of full.rows.entries()) {
          bump(counts, 'rows');
          const oldRow = old.rows[j]!;
          expect(stableUnitRow(row)).toEqual({ ...stableUnitRow(oldRow), hasQuote: !!row.rankQuote });
          expect(buildCivRankSimHref(unit.id, row, age, '?me=Saxons&opp=Franks&rankTech=219')).toBe(
            buildCivRankSimHref(unit.id, oldRow, age, '?me=Saxons&opp=Franks&rankTech=219'),
          );
          if (j)
            expect(buildCivRankDuelHref(unit.id, row, full.rows[0]!, age, full.combatKind)).toBe(
              buildCivRankDuelHref(unit.id, oldRow, old.rows[0]!, age, old.combatKind),
            );
          const { civ } = row;
          const candidates = rawCandidates({ unit }, civ, age, counts);
          const checked = new Map();
          const sel = new Set(oldRow.selTechIds);
          for (const [key, fx] of candidates) {
            bump(counts, 'candidates');
            const before = simulate(ctx, unit, civ, age, sel, new Set(), undefined, 0, { omit: key });
            const provided = (col: AutoMetric) => {
              if (col === 'atk' && full.combatKind === 'non-attacking') return null;
              if (col === 'rof' || col === 'dps') {
                if (full.combatKind !== 'normal' || before.rof <= 0) return null;
                return col === 'rof' ? before.rof : before.atk / before.rof;
              }
              return before[col];
            };
            const metrics: readonly AutoMetric[] = fx.some((f) => f.s === 'atk' || f.s === 'rof') ? [...attrs, 'dps'] : attrs;
            const diffs = metrics.flatMap((col) => {
              const a = provided(col),
                b = oldRow[col];
              return a !== null && b !== null && Number.isFinite(a) && Number.isFinite(b) && quantizeRankMetric(col, a) !== quantizeRankMetric(col, b)
                ? [{ col, before: a, after: b }]
                : [];
            });
            if (diffs.length) {
              bump(counts, 'hits');
              checked.set(key, diffs);
            } else bump(counts, 'sameOrInapplicable');
          }
          const diagnostic = events.filter((e) => e.startsWith(`omit:${civ}:`)).map((e) => e.slice(`omit:${civ}:`.length));
          expect([...diagnostic].sort(), `${unit.id}/${age}/${civ} candidate keys`).toEqual([...candidates.keys()].sort());
          expect(new Map((row.autoSources ?? []).map(({ key, diffs }) => [key, diffs])), `${unit.id}/${age}/${civ} visible`).toEqual(checked);
          if (row.autoSources?.length) bump(counts, 'hitRows');
          const kindOrder = { civ: 0, regional: 1, 'own-team': 2 };
          const order = (row.autoSources ?? []).map(({ kind }) => kindOrder[kind]);
          expect(order).toEqual([...order].sort());
          if (row.rankQuote) {
            bump(counts, 'quoted');
            const marker = age < unit.age ? { unitId: unit.id, civ, age } : undefined;
            const quote = quoteTraining(unit, civ, age, sel, applicableTrainingTechs(ctx, unit, civ, age, marker), undefined, marker);
            const final = row.rankQuote.stages.at(-1)!;
            expect(final.cost).toEqual(quote.price.cost);
            expect(final.total).toBe(costSum(quote.price.cost));
            expect(final.total).toBe(oldRow.totalCost);
            expect(final.cost.Gold ?? 0).toBe(oldRow.gold);
            expect(final.estimated).toBe(oldRow.estimatedCost);
          }
        }
      }
    console.info('1707 unit audit', JSON.stringify(counts));
  });
}

const buildings = CORE.buildings.filter(supportsBuildingCivRank);
for (const [i, group] of batch(buildings, 4).entries()) {
  it(`buildings: independent raw HP source universe ${i + 1}/${Math.ceil(buildings.length / 4)}`, () => {
    const counts: Record<string, number> = {};
    for (const building of group)
      for (const age of buildingRankAgeBounds(building, trees).availableAges) {
        bump(counts, 'configurations');
        const events: string[] = [];
        const full = buildBuildingCivRank(bctx, building, age, attribution, {
          onEvent: (event, civ, key) => events.push(`${event}:${civ ?? ''}:${key ?? ''}`),
        });
        const old = buildBuildingCivRank(bctx, building, age, attribution);
        expect({
          ...full,
          rows: full.rows.map(({ autoSources, ...r }) => {
            void autoSources;
            return r;
          }),
        }).toEqual(old);
        const available = building.civs.filter((civ) => buildingAge(building, civ, trees) <= age);
        expect(full.rows.map(({ civ }) => civ).sort()).toEqual(available.sort());
        expect(events.filter((e) => e.startsWith('build:'))).toHaveLength(1);
        expect(events.filter((e) => e.startsWith('full:'))).toHaveLength(available.length);
        expect(events.some((e) => e.startsWith('quote:'))).toBe(false);
        expect(new Set(events).size).toBe(events.length);
        for (const row of full.rows) {
          bump(counts, 'rows');
          const { civ } = row;
          const candidates = rawCandidates({ building }, civ, age, counts);
          const checked = new Map();
          for (const key of candidates.keys()) {
            bump(counts, 'candidates');
            const before = simulateBuilding(ctx, building, civ, age, new Set(row.simTechIds), new Set(), { omit: key }).hp;
            if (quantizeBuildingRankMetric('hp', before) !== quantizeBuildingRankMetric('hp', row.hp)) {
              bump(counts, 'hits');
              checked.set(key, [{ col: 'hp', before, after: row.hp }]);
            } else bump(counts, 'sameOrInapplicable');
          }
          const diagnostic = events.filter((e) => e.startsWith(`omit:${civ}:`)).map((e) => e.slice(`omit:${civ}:`.length));
          expect([...diagnostic].sort(), `${building.id}/${age}/${civ} candidate keys`).toEqual([...candidates.keys()].sort());
          expect(new Map((row.autoSources ?? []).map(({ key, diffs }) => [key, diffs])), `${building.id}/${age}/${civ} visible`).toEqual(checked);
          if (row.autoSources?.length) bump(counts, 'hitRows');
        }
      }
    console.info('1707 building audit', JSON.stringify(counts));
  });
}
