/**
 * 竞技场直帝全 56 国升时代合法建筑前置、骡车/大庄园折抵与窄屏防折行渲染测试。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import rawMapModels from '../../data/game/mapModels.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import {
  buildingAdjustedCost,
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computeFastImperialSiege,
  computePrereqWoodLedger,
  computeSafeRangeDiff,
  computeTimelineAndProduction,
  createDefaultFastImperialState,
  getArenaGoldExposureSnapshot,
  getArenaGoldSources,
  getArenaRouteSnapshot,
  getFastImperialAccess,
} from '../../src/domain/strategyArenaFastImperial';
import { buildFastImperialComparisonModel } from '../../src/domain/strategyArenaFastImperialComparison';
import { computeSelfVillagerRef, computeWallGoldLedger } from '../../src/domain/strategyArenaFastImperialEco';
import { buildingUsableInAge } from '../../src/domain/strategyMatrixHelpers';
import { StrategyFastImperialResults } from '../../src/features/strategy/components/StrategyFastImperialResults';
import { trees } from './helpers';

const model1v1 = (rawMapModels.maps as unknown as MapPhysicalModel[]).find(
  (m) => m.mapId === 'arena' && m.matchSize === '1v1',
)!;

const ARMENIANS_DISCLOSURE =
  '按升封建最小硬前置计 1 座磨坊与 1 辆折后骡车（60 木，替代伐木场，另耗 15 食未折入木税；建 2 辆骡车仅计 1 种前置）；若实战另建第 2 辆骡车另增 60 木、15 食。';
const GEORGIANS_DISCLOSURE =
  '开局免费骡车已计为 1 种升封建前置（不占人口），黑暗最小自建仅计 1 座磨坊（100 木，较标准前置省 100 木）；若实战另建第 2 辆骡车另增 80 木、20 食。';

function renderResultsMarkup(civ: string): string {
  const state = createDefaultFastImperialState();
  const access = getFastImperialAccess(CORE, trees, civ);
  const ageUp = computeAgeUpLedger(civ);
  const prereqWood = computePrereqWoodLedger(civ, CORE, trees);
  const chem = computeChemAndGoldLedger(civ, CORE, trees, ageUp);
  const route = getArenaRouteSnapshot(model1v1, '1v1', state.drole, state.dtier, CORE.unitById[36]?.spd ?? 0.7);
  const timeline = computeTimelineAndProduction(state, civ, CORE, trees, ageUp, chem, route, access, {
    timeValid: true,
    arValid: true,
    swValid: true,
    postValid: true,
  });
  const wallGold = computeWallGoldLedger(civ, CORE, state, ageUp, chem, timeline, access, getArenaGoldSources(model1v1), {
    armyValid: true,
    arValid: true,
    swValid: true,
  });
  return renderToStaticMarkup(
    createElement(StrategyFastImperialResults, {
      core: CORE,
      civ,
      state,
      access,
      ageUp,
      prereqWood,
      chem,
      route,
      goldExp: getArenaGoldExposureSnapshot(model1v1, '1v1', state.drole),
      timeline,
      wallGold,
      selfVil: computeSelfVillagerRef(civ, state.aimp, state.post, CORE),
      rangeDiff: computeSafeRangeDiff(CORE, state.se, state.gart, state.gsu, access),
      siege: computeFastImperialSiege(state, civ, CORE, trees, access),
      invalidParams: new Set<string>(),
    }),
  );
}

describe('fast-imperial legal prerequisite buildings across all 56 civs', () => {
  it('guarantees every prerequisite building ID is usable by Imperial Age and unique for all 56 civs', () => {
    expect(civs).toHaveLength(56);
    for (const c of civs) {
      const ledger = computePrereqWoodLedger(c.en, CORE, trees);
      expect(ledger.buildingIds.length, c.en).toBeGreaterThanOrEqual(2);
      expect(new Set(ledger.buildingIds).size, `${c.en} duplicate buildingId`).toBe(ledger.buildingIds.length);
      for (const bid of ledger.buildingIds) {
        expect(Number.isInteger(bid) && bid > 0, `${c.en}:${bid}`).toBe(true);
        expect(buildingUsableInAge(CORE, trees, c.en, bid, 4), `${c.en} unusable building ${bid}`).toBe(true);
      }
      expect(ledger.effectiveWood + ledger.savedWood, c.en).toBe(ledger.baseWood);
    }
  });

  it('prices Armenians, Georgians, and Poles accurately with exact disclosures and no outdated -50 food text', () => {
    expect(buildingAdjustedCost('Armenians', 1808, 'Wood')).toBe(60);
    expect(buildingAdjustedCost('Armenians', 1808, 'Food')).toBe(15);
    expect(buildingAdjustedCost('Georgians', 1808, 'Wood')).toBe(80);
    expect(buildingAdjustedCost('Georgians', 1808, 'Food')).toBe(20);

    const arm = computePrereqWoodLedger('Armenians', CORE, trees);
    expect(arm).toMatchObject({
      baseWood: 1275,
      effectiveWood: 1235,
      savedWood: 40,
      buildingIds: [68, 1808, 103, 84, 209, 49, 12, 87],
      isKhmerMinimalChain: false,
      isTurksNoUniversity: false,
      altWithMonasteryWood: null,
      disclosure: ARMENIANS_DISCLOSURE,
    });

    const geo = computePrereqWoodLedger('Georgians', CORE, trees);
    expect(geo).toMatchObject({
      baseWood: 1275,
      effectiveWood: 1175,
      savedWood: 100,
      buildingIds: [68, 103, 84, 209, 49, 12, 87],
      isKhmerMinimalChain: false,
      isTurksNoUniversity: false,
      altWithMonasteryWood: null,
      disclosure: GEORGIANS_DISCLOSURE,
    });
    expect(geo.disclosure).not.toMatch(/-50|−50|初始食物/u);

    const pol = computePrereqWoodLedger('Poles', CORE, trees);
    expect(pol).toMatchObject({
      baseWood: 1275,
      effectiveWood: 1275,
      savedWood: 0,
      buildingIds: [1734, 562, 103, 84, 209, 49, 12, 87],
      isKhmerMinimalChain: false,
      isTurksNoUniversity: false,
      altWithMonasteryWood: null,
      disclosure: null,
    });

    const cmp = buildFastImperialComparisonModel({
      state: createDefaultFastImperialState(),
      core: CORE,
      trees,
      model: model1v1,
      size: '1v1',
      effectiveBohemiansPre: true,
      evidenceByCiv: new Map(),
    });
    const rowOf = (civEn: string) => cmp.rows.find((r) => r.civEn === civEn)!;
    const prereqMetricOf = (civEn: string) => {
      const econ = rowOf(civEn).cells.econ;
      return econ?.kind === 'numeric' ? econ.secondary?.find((s) => s.key === 'prereqWood') : undefined;
    };

    expect(prereqMetricOf('Armenians')).toMatchObject({ formattedValue: '1,235 木', deltaRaw: -40 });
    expect(rowOf('Armenians').mechanism).toContain('骡车替伐木场省 40 木（另耗 15 食）');
    expect(prereqMetricOf('Georgians')).toMatchObject({ formattedValue: '1,175 木', deltaRaw: -100 });
    expect(rowOf('Georgians').mechanism).toContain('开局免费骡车折抵前置省 100 木');
    expect(rowOf('Georgians').mechanism).not.toMatch(/-50|−50|初始食物/u);
    expect(prereqMetricOf('Poles')).toMatchObject({ formattedValue: '1,275 木', deltaRaw: 0 });
    expect(rowOf('Poles').mechanism).toContain('大庄园代磨坊');
  });

  it('keeps all other 53 civs on their unchanged prerequisite wood totals', () => {
    const anchors: ReadonlyArray<readonly [string, number]> = [
      ['Incas', 1200],
      ['Mapuche', 1200],
      ['Tupi', 1200],
      ['Muisca', 1159],
      ['Khmer', 375],
      ['Turks', 1075],
      ['Bohemians', 1075],
      ['Malians', 1084],
      ['Japanese', 1175],
      ['Saracens', 1175],
      ['Cumans', 1200],
      ['Khitans', 1275],
    ];
    for (const [civEn, expectedWood] of anchors) {
      expect(computePrereqWoodLedger(civEn, CORE, trees).effectiveWood, civEn).toBe(expectedWood);
    }
    expect(computePrereqWoodLedger('Turks', CORE, trees).altWithMonasteryWood).toBe(1250);
    const special = new Set(['Armenians', 'Georgians', 'Poles', ...anchors.map(([en]) => en)]);
    for (const c of civs) {
      if (special.has(c.en)) continue;
      expect(computePrereqWoodLedger(c.en, CORE, trees), c.en).toMatchObject({
        effectiveWood: 1275,
        savedWood: 0,
        buildingIds: [68, 562, 103, 84, 209, 49, 12, 87],
        disclosure: null,
      });
    }
  });

  it('wraps numeric units with .num.nw in SSR disclosures and omits warn note for Poles', () => {
    for (const [civEn, expectedText, expectedSpans] of [
      ['Armenians', ARMENIANS_DISCLOSURE, ['1 座', '1 辆', '60 木', '15 食', '2 辆', '1 种', '2 辆', '60 木', '15 食']],
      ['Georgians', GEORGIANS_DISCLOSURE, ['1 种', '1 座', '100 木', '100 木', '2 辆', '80 木', '20 食']],
    ] as const) {
      const html = renderResultsMarkup(civEn);
      const match = html.match(/<p class="st-note-warn st-fi-mt">([\s\S]*?)<\/p>/);
      expect(match, civEn).toBeTruthy();
      expect(match![1]!.replace(/<[^>]+>/g, ''), civEn).toBe(expectedText);
      expect([...match![1]!.matchAll(/<span class="num nw">([^<]+)<\/span>/g)].map((x) => x[1]), civEn).toEqual(expectedSpans);
    }

    const polesHtml = renderResultsMarkup('Poles');
    expect(polesHtml).not.toContain('st-note-warn');
  });
});
