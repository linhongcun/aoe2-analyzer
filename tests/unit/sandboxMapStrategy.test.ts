import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { buildPureMapModelHref, clampStrategyAge } from '../../src/domain/buildMapEnv';
import { decodeConstruction } from '../../src/domain/construction';
import { evaluateRangeCoverage, GENERIC_BREACH_UNIT_IDS } from '../../src/domain/mapAnalysisCombat';
import { calculateForwardDropLedger } from '../../src/domain/mapAnalysisEco';
import { createMapAnalysisContext } from '../../src/domain/mapAnalysisTravel';
import { calculateRelicIncome, decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { buildSandboxArabiaStrategyModel } from '../../src/domain/sandboxArabiaStrategy';
import { buildSandboxArenaStrategyModel, normalizeArenaOverlayState, toggleRangeTech } from '../../src/domain/sandboxArenaStrategy';
import { ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN } from '../../src/domain/sandboxArenaStrategyTypes';
import { decodeSiegeWithTrim } from '../../src/domain/siege';
import { buildStaticImportGraph, reachableFrom, TREES } from './helpers/coreContext';

const analysisCtx = createMapAnalysisContext(CORE, TREES);
if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('Invalid RELIC_INCOME_RAW');
const relicData: RelicIncomeData = RELIC_INCOME_RAW;
const arena = getMapPhysicalModel('arena')!;
const arabia = getMapPhysicalModel('arabia')!;

const EAST_ASIAN_ROCKET_CIVS = new Set(['Chinese', 'Jurchens', 'Khitans', 'Koreans']);
const REGIONAL_NON_GENERIC_BREACH_IDS = [1744, 1746, 1904, 1907, 1942] as const;

const arenaModel = (overrides: Partial<Parameters<typeof buildSandboxArenaStrategyModel>[0]> = {}) =>
  buildSandboxArenaStrategyModel({
    model: arena, core: CORE, trees: TREES, civ: 'Spanish', oppCiv: 'Byzantines', tier: 'typical', age: 3,
    overlayBuildingId: 82, anchor: 'enemy_outside_wall', goldpos: 'unknown', rangeTechIds: [],
    builders: 8, relics: 3, relicMinutes: 10, relicData, relicStatus: 'ready', analysisCtx, ...overrides,
  });

describe('沙盘地图策略：56 文明 + Generic × 3 时代全矩阵与红线审计', () => {
  it('171 组合全量审计：阿拉伯/竞技场实算、三工具深链、Generic 零坏链与 4 东亚 280/1904 虚线卡', () => {
    const siegeCat = { units: CORE.units, buildings: CORE.buildings, techs: CORE.techs, trees: TREES };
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

        const model = arenaModel({ civ, oppCiv: '', age, herd: 'sheep' });
        expect('insideBoom' in model.tactics || model.physicalHref.includes('civ=')).toBe(false);

        for (const link of [model.tactics.castleDrop.constructionLink, model.towerDrop.constructionLink]) {
          if (isGeneric) expect(link).toBeNull();
          else if (link) expect([link.includes('map='), link.includes('civ=Generic'), decodeConstruction('?' + link.split('?')[1]!).errors]).toEqual([false, false, []]);
        }
        if (age === 2) expect([model.towerDrop.forwardTower.status, model.towerDrop.buildingId]).toEqual(['ok', civ === 'Sicilians' ? 1665 : 79]);

        if (isGeneric) {
          expect(model.tactics.relicControl.relicToolLink).toBeNull();
          expect(model.tactics.relicControl.relicControl?.income.resources.Gold.perMinute).toBeCloseTo(90, 2);
          expect(model.tactics.relicControl.stoneWallEnclosure).toMatchObject({ allowed: true, totalStone: 20, singleVilBuildSec: 40 });
        } else {
          const rLink = model.tactics.relicControl.relicToolLink!;
          expect(!rLink.includes('map=') && decodeRelicIncome('?' + rLink.split('?')[1]!).errors.length === 0).toBe(true);
        }

        for (const row of model.tactics.wallBreach.verifiedRows) {
          if (isGeneric) expect(GENERIC_BREACH_UNIT_IDS.has(row.unitId) && !REGIONAL_NON_GENERIC_BREACH_IDS.includes(row.unitId as 1744)).toBe(true);
          for (const sLink of [row.wallSiegeLink, row.gateSiegeLink]) {
            if (!sLink) continue;
            expect(!sLink.includes('map=') && !sLink.includes('civ=Generic')).toBe(true);
            const dec = decodeSiegeWithTrim('?' + sLink.split('?')[1]!, siegeCat);
            expect([dec.trimmedTechs, dec.trimmedArmor]).toEqual([[], []]);
          }
        }
        for (const row of model.tactics.wallBreach.unverifiedRows) expect([row.wallSiegeLink, row.gateSiegeLink, row.unitLink]).toEqual([null, null, `/unit/${row.unitId}`]);
        if (age >= 3) {
          const unv = model.tactics.wallBreach.unverifiedRows;
          if (EAST_ASIAN_ROCKET_CIVS.has(civ)) {
            expect(unv.some((r) => r.unitId === 280 && r.rowKind === 'mangonel_unavailable') && unv.some((r) => r.unitId === 1904 && r.rowKind === 'rocket_cart')).toBe(true);
          } else {
            expect(unv.some((r) => r.unitId === 280 && r.rowKind === 'mangonel_unsupported') && !unv.some((r) => r.unitId === 1904)).toBe(true);
          }
        }
        if (isGeneric) expect(model.tactics.backForestCut.options.map((o) => o.unitId)).toEqual([588, 550, 331]);
        for (const opt of model.tactics.backForestCut.options) expect(opt.unitLink).toBe(`/unit/${opt.unitId}`);
      }
    }
    expect(combos).toBe(171);
  });

  it('Generic 射程 9/10/11、禁 1665、builders 1–200、allowGeneric 圣物与代表文明策略边界', () => {
    const mg = arena.distances.mainGoldToWallTiles;
    expect(evaluateRangeCoverage(analysisCtx, { buildingId: 1665, civ: 'Generic', age: 3, targetDistanceInsideWall: mg }).status).toBe('unavailable');
    expect([
      evaluateRangeCoverage(analysisCtx, { buildingId: 82, civ: 'Generic', age: 3, techIds: [199], targetDistanceInsideWall: mg }).effectiveRange,
      evaluateRangeCoverage(analysisCtx, { buildingId: 82, civ: 'Generic', age: 3, techIds: [199, 200], targetDistanceInsideWall: mg }).effectiveRange,
      evaluateRangeCoverage(analysisCtx, { buildingId: 82, civ: 'Generic', age: 4, techIds: [199, 200, 201], targetDistanceInsideWall: mg }).effectiveRange,
    ]).toEqual([9, 10, 11]);

    const genCfg = { civ: 'Generic', count: '3', minutes: '10', target: '0', grandTrunkRoad: false, atheism: 'none' as const };
    expect([
      calculateRelicIncome(genCfg, relicData).status,
      calculateRelicIncome(genCfg, relicData, { allowGeneric: true }).status,
      calculateRelicIncome({ ...genCfg, grandTrunkRoad: true }, relicData, { allowGeneric: true }).status,
    ]).toEqual(['invalid', 'valid', 'invalid']);

    for (const [builders, expected] of [[1, 'ok'], [200, 'ok'], [0, 'invalid'], [201, 'invalid']] as const) {
      expect(calculateForwardDropLedger(analysisCtx, { civ: 'Generic', age: 3, buildingId: 82, builders, travelDistance: arena.distances.ownTcToEnemyWallTiles }).status).toBe(expected);
    }

    const spUnk = arenaModel({ rangeTechIds: [199, 200] });
    const goldRow = spUnk.rangeTargets.find((r) => r.id === 'enemyGold')!;
    expect([spUnk.activeOverlayRange, goldRow.badge.tone, spUnk.backGoldRef]).toEqual([10, 'warn', null]);
    if (mg.status === 'known') {
      const wt = arena.topology.wallThicknessTiles;
      expect(goldRow.result.marginByDistanceTier?.typical).toBeCloseTo(10 - (mg.range.typical + wt), 4);
    }
    expect(spUnk.backGoldDistribution?.nearestWallExt).toEqual(arena.enclosureProfile!.nonFrontMainGoldNearestWallExt);
    expect(JSON.stringify(spUnk)).not.toMatch(/13\.42|525588965/);
    expect(arenaModel({ goldpos: 'back', rangeTechIds: [199, 200] }).rangeTargets.find((r) => r.id === 'enemyGold')!.result.status).toBe('unavailable');
    expect(spUnk.rangeTargets.find((r) => r.id === 'enemyBerries')!.result).toMatchObject({ status: 'unknown', reason: ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN.reason });
    expect(spUnk.tactics.wallBreach.defenderCaveats.length).toBeGreaterThan(0);

    const norm = normalizeArenaOverlayState(analysisCtx, 'Spanish', 3, 1665, [200]);
    expect([norm.buildingId, norm.techIds, toggleRangeTech(199, [199, 200], norm.legalTechs, CORE.techById)]).toEqual([82, [199, 200], []]);

    const cumans = arenaModel({ civ: 'Cumans', oppCiv: 'Huns', age: 2, overlayBuildingId: 79 });
    expect([cumans.tactics.castleDrop.ageLocked, cumans.tactics.castleDrop.constructionLink, cumans.towerDrop.forwardTower.status, cumans.tactics.wallBreach.wallHp, cumans.tactics.wallBreach.verifiedRows.some((r) => r.unitId === 1258), cumans.tactics.relicControl.stoneWallEnclosure.allowed]).toEqual([true, null, 'ok', 1080, true, false]);
    const khmer = arenaModel({ civ: 'Khmer', oppCiv: '', age: 3, goldpos: 'forward' });
    expect([khmer.tactics.backForestCut.earlyCastleCapable, khmer.tactics.backForestCut.unlockedNow, khmer.tactics.backForestCut.options.some((o) => o.unitId === 1120 && o.unlockedAtCurrentAge)]).toEqual([true, true, true]);
    expect([buildPureMapModelHref('arena', 'max', 'cow'), clampStrategyAge(1), clampStrategyAge(2), clampStrategyAge(3), clampStrategyAge(4)]).toEqual(['/maps?map=arena&seed=max&herd=cow', 2, 2, 3, 4]);
  });

  it('静态值导入闭包隔离门禁：冷入口、折叠壳、阿拉伯策略与页底说明零重依赖', () => {
    const adj = buildStaticImportGraph();
    const forbidden = ['src/domain/relicIncome.ts', 'src/data/relicIncome.ts', 'src/domain/mapArenaTactics.ts', 'src/domain/sandboxArenaStrategy.ts', 'data/game/trees.json'];
    for (const entry of [
      'src/features/builds/BuildOrderList.tsx',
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
