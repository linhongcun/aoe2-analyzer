import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { buildPureMapModelHref, clampStrategyAge } from '../../src/domain/buildMapEnv';
import { evaluateRangeCoverage } from '../../src/domain/mapAnalysisCombat';
import { createMapAnalysisContext } from '../../src/domain/mapAnalysisTravel';
import { calculateForwardDropLedger } from '../../src/domain/mapForwardDrop';
import { buildSandboxArabiaStrategyModel } from '../../src/domain/sandboxArabiaStrategy';
import { buildSandboxArenaStrategyHref } from '../../src/features/builds/custom/SandboxResultSecondaryPanels';
import { buildStaticImportGraph, reachableFrom, TREES } from './helpers/coreContext';

const analysisCtx = createMapAnalysisContext(CORE, TREES);
const arena = getMapPhysicalModel('arena')!;
const arabia = getMapPhysicalModel('arabia')!;

describe('沙盘地图策略：56 文明 + Generic × 3 时代全矩阵与红线审计', () => {
  it('171 组合全量审计：阿拉伯实算与竞技场直达白名单链接（56 文明 + 异常回退）', () => {
    const allCivs = ['Generic', ...civs.map((c) => c.en)];
    expect(allCivs).toHaveLength(57);
    const expectedArReloc = arabia.distances.mainGoldToSecondaryGoldTiles?.status === 'known' ? arabia.distances.mainGoldToSecondaryGoldTiles.range.typical : -1;

    let combos = 0;
    for (const civ of allCivs) {
      const isGeneric = civ === 'Generic';
      for (const age of [2, 3, 4] as const) {
        combos += 1;
        const ar = buildSandboxArabiaStrategyModel({ model: arabia, core: CORE, trees: TREES, civ, tier: 'typical', age, analysisCtx });
        expect(ar.unitRows.length >= 2 && !ar.physicalHref.includes('civ=') && ar.calibration.state === 'calibrated' && !ar.straightLineNoticeZh.includes('3 局'), `ar:${civ}/a${age}`).toBe(true);
        expect(ar.goldRelocate.mainToSecondaryTiles).toBeCloseTo(expectedArReloc, 2);
        expect(buildSandboxArenaStrategyHref(civ), `href:${civ}/a${age}`).toBe(
          isGeneric ? '/strategy?map=arena&topic=relics' : `/strategy?map=arena&topic=relics&civ=${encodeURIComponent(civ)}`,
        );
      }
    }
    expect(combos).toBe(171);
    for (const bad of ['Generic', '', null, undefined, 'Atlantis', 'Turks&opp=Franks']) {
      expect(buildSandboxArenaStrategyHref(bad)).toBe('/strategy?map=arena&topic=relics');
    }
  });

  it('Generic 射程 9/10/11、禁 1665、builders 1–200 与辅助链接函数边界', () => {
    const mg = arena.distances.mainGoldToWallTiles;
    expect(evaluateRangeCoverage(analysisCtx, { buildingId: 1665, civ: 'Generic', age: 3, targetDistanceInsideWall: mg }).status).toBe('unavailable');
    expect([
      evaluateRangeCoverage(analysisCtx, { buildingId: 82, civ: 'Generic', age: 3, techIds: [199], targetDistanceInsideWall: mg }).effectiveRange,
      evaluateRangeCoverage(analysisCtx, { buildingId: 82, civ: 'Generic', age: 3, techIds: [199, 200], targetDistanceInsideWall: mg }).effectiveRange,
      evaluateRangeCoverage(analysisCtx, { buildingId: 82, civ: 'Generic', age: 4, techIds: [199, 200, 201], targetDistanceInsideWall: mg }).effectiveRange,
    ]).toEqual([9, 10, 11]);

    for (const [builders, expected] of [[1, 'ok'], [200, 'ok'], [0, 'invalid'], [201, 'invalid']] as const) {
      expect(calculateForwardDropLedger(analysisCtx, { civ: 'Generic', age: 3, buildingId: 82, builders, travelDistance: arena.distances.ownTcToEnemyWallTiles }).status).toBe(expected);
    }

    expect([buildPureMapModelHref('arena', 'max', 'cow'), clampStrategyAge(1), clampStrategyAge(2), clampStrategyAge(3), clampStrategyAge(4)]).toEqual(['/maps?map=arena&seed=max&herd=cow', 2, 2, 3, 4]);
  });

  it('静态值导入闭包隔离门禁：冷入口、结果次级面板、规划器、折叠壳、阿拉伯策略与页底说明零重依赖', () => {
    const adj = buildStaticImportGraph();
    const forbidden = [
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
      'src/domain/strategyRoute.ts',
      'src/domain/mapArenaTactics.ts',
      'src/domain/sandboxArenaStrategy.ts',
      'data/game/trees.json',
    ];
    for (const entry of [
      'src/features/builds/BuildOrderList.tsx',
      'src/features/builds/custom/SandboxResultSecondaryPanels.tsx',
      'src/features/builds/custom/CustomBuildPlanner.tsx',
      'src/features/builds/strategy/SandboxMapStrategySlot.tsx',
      'src/features/builds/strategy/SandboxArabiaStrategyPanel.tsx',
      'src/domain/sandboxArabiaStrategy.ts',
    ]) {
      const closure = reachableFrom(entry, adj);
      for (const bad of forbidden) expect(closure.has(bad), `${entry} -> ${bad}`).toBe(false);
      for (const mod of closure) expect(mod.startsWith('src/features/maps/'), `${entry} -> ${mod}`).toBe(false);
    }
    expect(reachableFrom('src/features/builds/BuildOrderList.tsx', adj).has('src/domain/simulator.ts')).toBe(false);
    const footerClosure = reachableFrom('src/features/builds/SandboxScienceFooter.tsx', adj);
    for (const bad of ['src/domain/buildSim.ts', 'src/data/eco.ts', 'src/data/core.ts', 'data/game/trees.json', 'src/domain/simulator.ts', 'src/domain/relicIncome.ts', 'src/data/relicIncome.ts']) {
      expect(footerClosure.has(bad), `footer -> ${bad}`).toBe(false);
    }
  });
});
