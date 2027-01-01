import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { evaluateRangeCoverage } from '../../src/domain/mapAnalysisCombat';
import { calculateForwardDropLedger } from '../../src/domain/mapForwardDrop';
import { createMapAnalysisContext } from '../../src/domain/mapTravelCore';
import {
  buildSandboxArabiaStrategyHref,
  buildSandboxArenaStrategyHref,
} from '../../src/features/builds/custom/SandboxResultSecondaryPanels';
import { buildStaticImportGraph, reachableFrom, TREES } from './helpers/coreContext';

const analysisCtx = createMapAnalysisContext(CORE, TREES);
const arena = getMapPhysicalModel('arena')!;

describe('沙盘地图战略轻链：56 文明 + Generic 白名单与静态隔离门禁', () => {
  it('双图轻链覆盖全部 56 个具名文明、Generic 与异常输入 prototype-safe 回退', () => {
    const allCivs = ['Generic', ...civs.map((c) => c.en)];
    expect(allCivs).toHaveLength(57);

    for (const civ of allCivs) {
      const isGeneric = civ === 'Generic';
      const suffix = isGeneric ? '' : `&civ=${encodeURIComponent(civ)}`;
      expect(buildSandboxArabiaStrategyHref(civ), `arabia:${civ}`).toBe(`/strategy?map=arabia&topic=feudal-pressure${suffix}`);
      expect(buildSandboxArenaStrategyHref(civ), `arena:${civ}`).toBe(`/strategy?map=arena&topic=relics${suffix}`);
    }

    const badCivs = [
      'Generic',
      '',
      null,
      undefined,
      'Atlantis',
      'franks',
      'Turks&opp=Franks',
      'Spanish&age=3&tier=max&size=1v1',
      'constructor',
      '__proto__',
      'toString',
      'hasOwnProperty',
    ] as const;
    for (const bad of badCivs) {
      expect(buildSandboxArabiaStrategyHref(bad), `bad-ar:${String(bad)}`).toBe('/strategy?map=arabia&topic=feudal-pressure');
      expect(buildSandboxArenaStrategyHref(bad), `bad-an:${String(bad)}`).toBe('/strategy?map=arena&topic=relics');
    }
  });

  it('Generic 射程 9/10/11、禁 1665 与 builders 1–200 核心物理边界保持有效', () => {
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
  });

  it('已删旧面板与聚合文件不可存在，且冷入口/次级面板/规划器/页底说明静态闭包隔离', () => {
    for (const deleted of [
      'src/features/builds/strategy/SandboxArabiaStrategyPanel.tsx',
      'src/features/builds/strategy/SandboxMapStrategySlot.tsx',
      'src/domain/sandboxArabiaStrategy.ts',
      'src/domain/mapAnalysisTravel.ts',
    ]) {
      expect(existsSync(resolve(deleted)), deleted).toBe(false);
    }

    const adj = buildStaticImportGraph();
    const forbidden = [
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
      'src/domain/strategyRoute.ts',
      'src/domain/mapArenaTactics.ts',
      'src/domain/sandboxArenaStrategy.ts',
      'src/domain/sandboxArabiaStrategy.ts',
      'src/domain/mapAnalysisTravel.ts',
      'data/game/trees.json',
    ];
    for (const entry of [
      'src/features/builds/BuildOrderList.tsx',
      'src/features/builds/custom/SandboxResultSecondaryPanels.tsx',
      'src/features/builds/custom/CustomBuildPlanner.tsx',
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
