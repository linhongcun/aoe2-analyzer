/**
 * 战略竞技场 4 专题与阿拉伯边路免费瞬得经济科技 56 国回归与展示契约单测。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import rawMapModels from '../../data/game/mapModels.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { calculateForwardDropLedger } from '../../src/domain/mapForwardDrop';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { createMapAnalysisContext } from '../../src/domain/mapTravelCore';
import { makeSimContext } from '../../src/domain/simulator';
import { computeArabiaFlank, createDefaultArabiaFlankState, evaluateFlankFarmReseed } from '../../src/domain/strategyArabiaFlank';
import {
  computeTrushLedger,
  createDefaultAntiFiState,
  getAntiFiRouteSnapshot,
  resolveTrushStoneTechIds,
} from '../../src/domain/strategyArenaAntiFastImperial';
import { buildAntiFiComparisonModel } from '../../src/domain/strategyArenaAntiFastImperialComparison';
import { buildAntiFiMatrix56 } from '../../src/domain/strategyArenaAntiFastImperialMatrix';
import { buildCastleDropComparisonModel, buildCastleDropStage1, readCastleDropTravelDistTiles } from '../../src/domain/strategyArenaCastleDropMatrix';
import { computeAgeUpLedger, computeChemAndGoldLedger, freeMiningTechIds } from '../../src/domain/strategyArenaFastImperial';
import {
  buildTargetFighter,
  computeMapDefenseMetrics,
  createDefaultFlankAntiRamState,
  evaluateAntiRamCombat,
  resolveCivAntiRamRole,
  resolveTargetSpec,
} from '../../src/domain/strategyArenaFlankAntiRam';
import { computeAntiRamProductionLedger, computeFirstCastleStoneLedger, computeImperialResearchLedger } from '../../src/domain/strategyArenaFlankAntiRamEco';
import type { Trees } from '../../src/domain/types';
import { arenaFlankAntiRamAdapter } from '../../src/features/strategy/adapters/arenaFlankAntiRamAdapter';
import { StrategyFlankAntiRamResults } from '../../src/features/strategy/components/StrategyFlankAntiRamResults';
import { trees } from './helpers';

const mapModels = (rawMapModels as unknown as { maps: MapPhysicalModel[] }).maps;
const modelOf = (mapId: 'arena' | 'arabia', size: MapMatchSize) =>
  mapModels.find((m) => m.mapId === mapId && m.matchSize === size)!;

function disableTechOnTree(src: Trees, civ: string, techId: number): Trees {
  const cloned = structuredClone(src);
  for (const block of cloned.t[civ] ?? []) {
    for (const cell of block[3]) {
      if (cell[2] === 't' && cell[3] === techId) cell[4] = 0;
    }
  }
  return cloned;
}

describe('strategy free eco techs across 56 civs and UX contracts', () => {
  const arena1v1 = modelOf('arena', '1v1');
  const arabia1v1 = modelOf('arabia', '1v1');
  const mapCtx = createMapAnalysisContext(CORE, trees);

  it('guards prototype keys in anti-FI and fast-imperial free tech helpers', () => {
    for (const key of ['constructor', 'toString', '__proto__']) {
      expect(resolveTrushStoneTechIds(key, 0)).toEqual([]);
      expect(freeMiningTechIds(key, 3)).toEqual([]);
    }
  });

  it('applies Vikings free wheelbarrow and exact stoneTechNote rules in anti-FI', () => {
    const route = getAntiFiRouteSnapshot(arena1v1, '1v1', 'flank', 'p50');
    const trushOf = (civ: string, sm: 0 | 1 | 2 = 0) =>
      computeTrushLedger(CORE, trees, { ...createDefaultAntiFiState(CORE, trees, civ), plan: 'trush', sm }, civ, route, arena1v1);

    const vik0 = trushOf('Vikings', 0);
    const vik1 = trushOf('Vikings', 1);
    expect(vik0.marchSec).toBeCloseTo(52.715909, 5);
    expect(vik0.arrivalSec).toBeCloseTo(632.715909, 5);
    expect(vik0.stoneRatePerMinBack).toBeCloseTo(72.40138, 4);
    expect(vik1.stoneRatePerMinBack).toBeCloseTo(81.286079, 4);
    expect(vik0.sustainRows.map((r) => r.waitSec)).toEqual([
      expect.closeTo(41.435674, 4),
      expect.closeTo(145.02486, 4),
      expect.closeTo(352.203231, 4),
      expect.closeTo(662.970787, 4),
    ]);
    expect(vik0.stoneTechNote).toBe('独轮推车 · 免费');
    expect(vik1.stoneTechNote).toBe('独轮推车 · 免费');

    expect(trushOf('Bohemians', 0).stoneTechNote).toBe('采石术 · 免费');
    expect(trushOf('Bohemians', 0).stoneRatePerMinBack).toBeCloseTo(75.81839, 4);
    expect(trushOf('Burgundians', 2).stoneTechNote).toBe('双层采石术');
    expect(trushOf('Poles', 0).polishGoldPerMinBack).not.toBeNull();
    expect(trushOf('Poles', 0).stoneTechNote).toBeNull();
    expect(trushOf('Chinese', 0).stoneTechNote).toBeNull();

    for (const c of civs) {
      if (c.en === 'Berbers' || c.en === 'Vikings') continue;
      expect(trushOf(c.en, 0).marchSec).toBeCloseTo(57.9875, 6);
    }

    const matrix = buildAntiFiMatrix56(CORE, trees);
    expect(matrix.find((r) => r.civEn === 'Vikings')?.stoneRate4).toBeCloseTo(72.40138, 4);
    expect(matrix.find((r) => r.civEn === 'Bohemians')?.stoneRate4).toBeCloseTo(75.81839, 4);

    const cmp = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Vikings'), plan: 'trush', sm: 0 },
      currentCiv: 'Vikings', core: CORE, trees, ruExplicit: false, bnExplicit: false, evidenceByCiv: new Map(),
    });
    const vikRow = cmp.rows.find((r) => r.civEn === 'Vikings')!;
    expect(vikRow.cells.stone?.kind).toBe('numeric');
    if (vikRow.cells.stone?.kind === 'numeric') {
      expect(vikRow.cells.stone.primary.rawValue).toBeCloseTo(72.40138, 4);
    }
  });

  it('matches task=none and task=wood travel/total across all 56 civs in castle drop', () => {
    const rawTc = arena1v1.distances.ownTcToEnemyWallTiles;
    const tcDist = rawTc.status === 'known' && rawTc.walkableCompanion ? { ...rawTc, range: rawTc.walkableCompanion.range } : rawTc;
    const distTiles = readCastleDropTravelDistTiles(arena1v1, 'tc', 'typical');

    for (const age of [2, 3, 4] as const) {
      const buildingId = age === 2 ? 79 : 82;
      const stage1 = age >= 3 ? buildCastleDropStage1(CORE, trees, age) : null;
      const cmp = (task: 'none' | 'wood') => stage1 ? buildCastleDropComparisonModel({
        stage1, core: CORE, trees, size: '1v1', age, from: 'tc', tier: 'typical',
        builders: 8, ct: [], task, travelDistTiles: distTiles, evidenceByCiv: new Map(),
      }) : null;
      const cmpNone = cmp('none');
      const cmpWood = cmp('wood');

      for (const c of civs) {
        const bid = age === 2 && c.en === 'Sicilians' ? 1665 : buildingId;
        const none = calculateForwardDropLedger(mapCtx, { civ: c.en, age, buildingId: bid, builders: 8, originalTask: '', travelDistance: tcDist, techIds: [] });
        const wood = calculateForwardDropLedger(mapCtx, { civ: c.en, age, buildingId: bid, builders: 8, originalTask: 'wood', travelDistance: tcDist, techIds: [] });
        expect(none.status).toBe('ok');
        expect(wood.status).toBe('ok');
        expect(Math.abs(none.travelSeconds!.typical - wood.travelSeconds!.typical)).toBeLessThan(1e-9);
        expect(Math.abs(none.totalSeconds!.typical - wood.totalSeconds!.typical)).toBeLessThan(1e-9);
        expect(none.gatherRatePerSec).toBeNull();
        expect(none.totalForgone).toBeNull();
        if (c.en === 'Vikings' && age === 3) {
          expect(none.travelSeconds!.typical).toBeCloseTo(67.789256, 5);
          expect(none.totalSeconds!.typical).toBeCloseTo(127.789256, 5);
        }
        if (c.en === 'Vikings' && age === 2) {
          expect(none.travelSeconds!.typical).toBeCloseTo(74.568182, 5);
          expect(none.totalSeconds!.typical).toBeCloseTo(98.568182, 5);
        }
        if (cmpNone && cmpWood && stage1!.entries.find((e) => e.civEn === c.en)?.hasCastle) {
          const rn = cmpNone.rows.find((r) => r.civEn === c.en)!.cells.buildTotal!;
          const rw = cmpWood.rows.find((r) => r.civEn === c.en)!.cells.buildTotal!;
          expect(rn.kind === 'numeric' && rw.kind === 'numeric').toBe(true);
          if (rn.kind === 'numeric' && rw.kind === 'numeric') {
            expect(Math.abs(rn.primary.rawValue - rw.primary.rawValue)).toBeLessThan(1e-9);
          }
        }
      }
    }
  });

  it('fixes fast-imperial freeMiningTechIds age filtering and Vikings gold workload', () => {
    expect(freeMiningTechIds('Bohemians', 2)).toEqual([55]);
    expect(freeMiningTechIds('Bohemians', 3)).toEqual([55, 182]);
    expect(freeMiningTechIds('Vikings', 2)).toEqual([213]);
    expect(freeMiningTechIds('Vikings', 3)).toEqual([213, 249]);

    const vik = computeChemAndGoldLedger('Vikings', CORE, trees, computeAgeUpLedger('Vikings'));
    expect(vik.goldTechIds).toEqual([55, 213, 249]);
    expect(vik.goldRatePerMin).toBeCloseTo(22.954819, 5);
    expect(vik.goldVillagerMinutes).toBeCloseTo(34.85107, 4);
  });

  it('renders flank anti-ram free stone tiers, card4 rounding/collapse, and conditional hint', () => {
    const bo = computeFirstCastleStoneLedger(CORE, trees, 'Bohemians', 82);
    expect(bo.freeEcoTechIds).toEqual([278, 279]);
    expect(bo.tiers.map((t) => t.seconds)).toEqual([
      expect.closeTo(213.779931, 4),
      expect.closeTo(213.779931, 4),
      expect.closeTo(197.810642, 4),
      expect.closeTo(181.942483, 4),
    ]);

    const vik = computeFirstCastleStoneLedger(CORE, trees, 'Vikings', 87);
    expect(vik.freeEcoTechIds).toEqual([213, 249]);
    expect(vik.tiers.map((t) => t.seconds)).toEqual([
      expect.closeTo(232.745886, 4),
      expect.closeTo(205.571973, 4),
      expect.closeTo(205.571973, 4),
      expect.closeTo(205.571973, 4),
    ]);

    const card4Of = (civ: string, core = CORE) => arenaFlankAntiRamAdapter.compute(
      createDefaultFlankAntiRamState(3),
      { map: 'arena', topic: 'flank-anti-ram', size: '3v3', civ, age: 3, civExplicit: true },
      { core, trees, model: arena1v1, modelStatus: 'ready', relicData: null, relicStatus: 'ready' },
    ).physicalCards.find((c) => c.id === 'far-stone-xbow')!.valueText;
    expect(card4Of('Bohemians')).toBe('213.8 秒');
    expect(card4Of('Vikings')).toBe('205.6–232.7 秒');
    expect(card4Of('Chinese')).toBe('237.4–264.6 秒');
    const zeroCore = { ...CORE, buildingById: { ...CORE.buildingById, 82: { ...CORE.buildingById[82]!, cost: { ...CORE.buildingById[82]!.cost, Stone: 200 } } } };
    expect(card4Of('Chinese', zeroCore)).toBe('0.0 秒');

    const renderHint = (civ: string, t: Trees) => {
      const simCtx = makeSimContext(CORE.techs, t);
      const role = resolveCivAntiRamRole(CORE, t, civ, 3);
      const targetSpec = resolveTargetSpec('ram-castle', 3);
      const targetFighter = buildTargetFighter(simCtx, CORE, targetSpec);
      return renderToStaticMarkup(createElement(StrategyFlankAntiRamResults, {
        civ, civZh: civ, age: 3, role, targetSpec,
        combat: evaluateAntiRamCombat(simCtx, CORE, civ, 3, role.combatUnitId, role.trainUnitId, targetFighter),
        prod: computeAntiRamProductionLedger(CORE, t, civ, 3, role.trainUnitId, role.buildingId, 1),
        stone: computeFirstCastleStoneLedger(CORE, t, civ, role.buildingId),
        research: computeImperialResearchLedger(CORE, t, civ),
        defense: computeMapDefenseMetrics(CORE, t, arena1v1, '3v3', 'p50', 3),
        warnings: [], invalidParams: new Set<string>(),
      }));
    };
    expect(renderHint('Bohemians', trees)).toContain('<p class="st-muted-xs st-civ-cond">两级采石术均免费，前两档用时相同。</p>');
    const no279 = disableTechOnTree(trees, 'Bohemians', 279);
    expect(computeFirstCastleStoneLedger(CORE, no279, 'Bohemians', 82).freeEcoTechIds).toEqual([278]);
    expect(renderHint('Bohemians', no279)).not.toContain('两级采石术均免费');
    expect(renderHint('Vikings', trees)).toContain('靶场出兵，无需先建城堡');
    expect(renderHint('Vikings', trees)).not.toContain('两级采石术均免费');
    expect(renderHint('Chinese', trees)).not.toContain('两级采石术均免费');
  });

  it('includes Franks free Horse Collar in arabia flank mythSelfReseed while keeping generic rows untouched', () => {
    for (const ranges of [1, 2] as const) {
      const state = { ...createDefaultArabiaFlankState(CORE, trees, 'Franks', 2), ranges };
      const res = computeArabiaFlank(state, 'Franks', 2, '1v1', arabia1v1, CORE, trees);
      expect(res.mythRows[0]!.reseedWoodPerMin).toBeCloseTo(28.8, 5);
      expect(res.mythRows[0]!.reseedWoodPerMin).toBeCloseTo(res.ledger.reseedActive.woodPerMin!, 6);
      expect(res.mythRows[1]!.reseedWoodPerMin).toBeCloseTo(109.9, 1);
      expect(res.mythRows[2]!.reseedWoodPerMin).toBeCloseTo(93.65, 2);
      expect(evaluateFlankFarmReseed(CORE, trees, 'Franks', 2, res.mythRows[0]!.foodSpend, new Set([202])).woodPerMin).toBeCloseTo(41.142857, 5);
    }
  });
});
