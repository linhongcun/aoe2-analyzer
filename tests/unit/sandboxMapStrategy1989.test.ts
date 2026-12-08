// Issue 1989：沙盘阿拉伯/竞技场 1v1 策略领域 171 组合全矩阵、Generic 10 处闭环、4 东亚破墙、射程口径纠偏与静态导入隔离门禁。
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { buildPureMapModelHref, clampStrategyAge } from '../../src/domain/buildMapEnv';
import { decodeConstruction } from '../../src/domain/construction';
import {
  calculateForwardDropLedger,
  createMapAnalysisContext,
  evaluateRangeCoverage,
  GENERIC_BREACH_UNIT_IDS,
  type MapAnalysisContext,
} from '../../src/domain/mapAnalysis';
import { calculateRelicIncome, decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { buildSandboxArabiaStrategyModel } from '../../src/domain/sandboxArabiaStrategy';
import { buildSandboxArenaStrategyModel, normalizeArenaOverlayState, toggleRangeTech } from '../../src/domain/sandboxArenaStrategy';
import { ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN } from '../../src/domain/sandboxArenaStrategyTypes';
import { decodeSiegeWithTrim } from '../../src/domain/siege';
import type { Trees } from '../../src/domain/types';

let core: Core;
let trees: Trees;
let analysisCtx: Readonly<Required<MapAnalysisContext>>;
let relicData: RelicIncomeData;

const EAST_ASIAN_ROCKET_CIVS = new Set(['Chinese', 'Jurchens', 'Khitans', 'Koreans']);
const REGIONAL_NON_GENERIC_BREACH_IDS = [1744, 1746, 1904, 1907, 1942] as const;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  analysisCtx = createMapAnalysisContext(core, trees);
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('Invalid RELIC_INCOME_RAW fixture');
  relicData = RELIC_INCOME_RAW;
});

function collectStaticValueClosure(entryRel: string): Set<string> {
  const visited = new Set<string>();
  const queue = [entryRel];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    if (!/\.(ts|tsx|mjs|js)$/.test(cur)) continue;
    const edges = parseImports(resolve(process.cwd(), cur));
    for (const edge of edges) {
      if (!edge.to || edge.typeOnly || edge.dynamic) continue;
      if (!visited.has(edge.to)) queue.push(edge.to);
    }
  }
  return visited;
}

describe('Issue 1989 · 沙盘地图策略 56 文明 + Generic × 3 时代全矩阵与红线审计', () => {
  it('171 组合全量审计：三工具合规深链、Generic 零坏链与 4 东亚文明 280/1904 虚线卡完整透出', () => {
    const arena = getMapPhysicalModel('arena')!;
    const arabia = getMapPhysicalModel('arabia')!;
    const siegeCat = { units: core.units, buildings: core.buildings, techs: core.techs, trees };
    const allCivs = ['Generic', ...civs.map((c) => c.en)];
    expect(allCivs).toHaveLength(57);

    let combos = 0;
    for (const civ of allCivs) {
      const isGeneric = civ === 'Generic';
      for (const age of [2, 3, 4] as const) {
        combos++;
        // 阿拉伯 1v1 策略实算无报错（动态对齐校准后分位，零旧 3 局文案残留）
        const ar = buildSandboxArabiaStrategyModel({ model: arabia, core, trees, civ, tier: 'typical', age, analysisCtx });
        const expectedArReloc =
          arabia.distances.mainGoldToSecondaryGoldTiles?.status === 'known' ? arabia.distances.mainGoldToSecondaryGoldTiles.range.typical : -1;
        expect(ar.unitRows.length, `arabia ${civ}/a${age}`).toBeGreaterThanOrEqual(2);
        expect(ar.physicalHref).not.toContain('civ=');
        expect(ar.goldRelocate.mainToSecondaryTiles).toBeCloseTo(expectedArReloc, 2);
        expect(ar.calibration.state).toBe('calibrated');
        expect(ar.calibration.sampleMatchCount).toBeGreaterThanOrEqual(30);
        expect(ar.straightLineNoticeZh).toContain(`${ar.calibration.sampleMatchCount} 局`);
        expect(ar.straightLineNoticeZh).not.toContain('3 局');

        // 竞技场 1v1 策略实算
        const model = buildSandboxArenaStrategyModel({
          model: arena,
          core,
          trees,
          civ,
          oppCiv: '',
          tier: 'typical',
          age,
          herd: 'sheep',
          overlayBuildingId: 82,
          anchor: 'enemy_outside_wall',
          goldpos: 'unknown',
          rangeTechIds: [],
          builders: 8,
          relics: 3,
          relicMinutes: 10,
          relicData,
          relicStatus: 'ready',
          analysisCtx,
        });
        expect('insideBoom' in model.tactics).toBe(false);
        expect(model.physicalHref).not.toContain('civ=');

        // 拍堡 & 拍塔深链协议校验
        for (const link of [model.tactics.castleDrop.constructionLink, model.towerDrop.constructionLink]) {
          if (isGeneric) {
            expect(link, `${civ}/a${age} generic construction link`).toBeNull();
          } else if (link) {
            expect(link).not.toContain('map=');
            expect(link).not.toContain('civ=Generic');
            expect(decodeConstruction('?' + link.split('?')[1]!).errors, `${civ}/a${age} construction`).toEqual([]);
          }
        }
        // 拍塔封建不锁定
        if (age === 2) {
          expect(model.towerDrop.forwardTower.status, `${civ}/a2 tower drop`).toBe('ok');
          expect(model.towerDrop.buildingId).toBe(civ === 'Sicilians' ? 1665 : 79);
        }

        // 圣物深链校验
        if (isGeneric) {
          expect(model.tactics.relicControl.relicToolLink).toBeNull();
          expect(model.tactics.relicControl.relicControl?.status).toBe('valid');
          expect(model.tactics.relicControl.relicControl?.income.resources.Gold.perMinute).toBeCloseTo(90, 2);
          expect(model.tactics.relicControl.stoneWallEnclosure).toMatchObject({ allowed: true, totalStone: 20, singleVilBuildSec: 40 });
        } else {
          const rLink = model.tactics.relicControl.relicToolLink;
          expect(rLink, `${civ}/a${age} relic link`).toBeTruthy();
          expect(rLink!).not.toContain('map=');
          expect(decodeRelicIncome('?' + rLink!.split('?')[1]!).errors, `${civ}/a${age} relic`).toEqual([]);
        }

        // 破墙 verified & unverified 校验
        for (const row of model.tactics.wallBreach.verifiedRows) {
          if (isGeneric) {
            expect(GENERIC_BREACH_UNIT_IDS.has(row.unitId)).toBe(true);
            for (const banned of REGIONAL_NON_GENERIC_BREACH_IDS) expect(row.unitId).not.toBe(banned);
          }
          for (const sLink of [row.wallSiegeLink, row.gateSiegeLink]) {
            if (!sLink) continue;
            expect(sLink).not.toContain('map=');
            expect(sLink).not.toContain('civ=Generic');
            const dec = decodeSiegeWithTrim('?' + sLink.split('?')[1]!, siegeCat);
            expect([dec.trimmedTechs, dec.trimmedArmor], `${civ}/a${age}/u${row.unitId}`).toEqual([[], []]);
          }
        }
        for (const row of model.tactics.wallBreach.unverifiedRows) {
          expect(row.wallSiegeLink).toBeNull();
          expect(row.gateSiegeLink).toBeNull();
          expect(row.unitLink).toBe(`/unit/${row.unitId}`);
        }
        if (age >= 3) {
          const unv = model.tactics.wallBreach.unverifiedRows;
          if (EAST_ASIAN_ROCKET_CIVS.has(civ)) {
            expect(
              unv.some((r) => r.unitId === 280 && r.rowKind === 'mangonel_unavailable'),
              `${civ}/a${age} 280`,
            ).toBe(true);
            expect(
              unv.some((r) => r.unitId === 1904 && r.rowKind === 'rocket_cart'),
              `${civ}/a${age} 1904`,
            ).toBe(true);
          } else {
            expect(
              unv.some((r) => r.unitId === 280 && r.rowKind === 'mangonel_unsupported'),
              `${civ}/a${age} 280`,
            ).toBe(true);
            expect(
              unv.some((r) => r.unitId === 1904),
              `${civ}/a${age} no 1904`,
            ).toBe(false);
          }
        }

        // 切树仅跳 /unit/<id>，Generic 严格 [588, 550, 331]
        if (isGeneric) {
          expect(model.tactics.backForestCut.options.map((o) => o.unitId)).toEqual([588, 550, 331]);
        }
        for (const opt of model.tactics.backForestCut.options) {
          expect(opt.unitLink).toBe(`/unit/${opt.unitId}`);
        }
      }
    }
    expect(combos).toBe(171);
  });

  it('Generic 射程科技 199/200/201 实算 9/10/11 格、禁选 1665、默认 calculateRelicIncome 维持拒收 Generic', () => {
    const arena = getMapPhysicalModel('arena')!;
    // Generic 禁选西西里城楼 1665
    const donjonRes = evaluateRangeCoverage(analysisCtx, {
      buildingId: 1665,
      civ: 'Generic',
      age: 3,
      targetDistanceInsideWall: arena.distances.mainGoldToWallTiles,
    });
    expect(donjonRes.status).toBe('unavailable');

    // Generic 城堡 82 + 199/200/201 射程 9/10/11
    expect(
      evaluateRangeCoverage(analysisCtx, {
        buildingId: 82,
        civ: 'Generic',
        age: 3,
        techIds: [199],
        targetDistanceInsideWall: arena.distances.mainGoldToWallTiles,
      }).effectiveRange,
    ).toBe(9);
    expect(
      evaluateRangeCoverage(analysisCtx, {
        buildingId: 82,
        civ: 'Generic',
        age: 3,
        techIds: [199, 200],
        targetDistanceInsideWall: arena.distances.mainGoldToWallTiles,
      }).effectiveRange,
    ).toBe(10);
    expect(
      evaluateRangeCoverage(analysisCtx, {
        buildingId: 82,
        civ: 'Generic',
        age: 4,
        techIds: [199, 200, 201],
        targetDistanceInsideWall: arena.distances.mainGoldToWallTiles,
      }).effectiveRange,
    ).toBe(11);

    // 默认 calculateRelicIncome 继续拒收 Generic；显式 allowGeneric 允许且仍拒绝大干道
    const genCfg = { civ: 'Generic', count: '3', minutes: '10', target: '0', grandTrunkRoad: false, atheism: 'none' as const };
    expect(calculateRelicIncome(genCfg, relicData).status).toBe('invalid');
    expect(calculateRelicIncome(genCfg, relicData, { allowGeneric: true }).status).toBe('valid');
    expect(calculateRelicIncome({ ...genCfg, grandTrunkRoad: true }, relicData, { allowGeneric: true }).status).toBe('invalid');

    // builders 1–200 边界校验
    expect(
      calculateForwardDropLedger(analysisCtx, {
        civ: 'Generic',
        age: 3,
        buildingId: 82,
        builders: 1,
        travelDistance: arena.distances.ownTcToEnemyWallTiles,
      }).status,
    ).toBe('ok');
    expect(
      calculateForwardDropLedger(analysisCtx, {
        civ: 'Generic',
        age: 3,
        buildingId: 82,
        builders: 200,
        travelDistance: arena.distances.ownTcToEnemyWallTiles,
      }).status,
    ).toBe('ok');
    expect(
      calculateForwardDropLedger(analysisCtx, {
        civ: 'Generic',
        age: 3,
        buildingId: 82,
        builders: 0,
        travelDistance: arena.distances.ownTcToEnemyWallTiles,
      }).status,
    ).toBe('invalid');
    expect(
      calculateForwardDropLedger(analysisCtx, {
        civ: 'Generic',
        age: 3,
        buildingId: 82,
        builders: 201,
        travelDistance: arena.distances.ownTcToEnemyWallTiles,
      }).status,
    ).toBe('invalid');
  });

  it('P1-3 射程口径纠偏（浆果未采样常量 + 动态 18.46/28 背金样本零 13.42）与关键文明正反例', () => {
    const arena = getMapPhysicalModel('arena')!;
    // 西班牙 199+200 = 10 格（典型 0 / 偏近 +1 / 偏远 -1），未侦察禁绿
    const spUnknown = buildSandboxArenaStrategyModel({
      model: arena,
      core,
      trees,
      civ: 'Spanish',
      oppCiv: 'Byzantines',
      tier: 'typical',
      age: 3,
      overlayBuildingId: 82,
      anchor: 'enemy_outside_wall',
      goldpos: 'unknown',
      rangeTechIds: [199, 200],
      builders: 8,
      relics: 3,
      relicMinutes: 10,
      relicData,
      relicStatus: 'ready',
      analysisCtx,
    });
    expect(spUnknown.activeOverlayRange).toBe(10);
    const goldRow = spUnknown.rangeTargets.find((r) => r.id === 'enemyGold')!;
    expect(goldRow.badge.tone).toBe('warn');
    const mg = arena.distances.mainGoldToWallTiles;
    expect(mg.status).toBe('known');
    if (mg.status === 'known') {
      const wt = arena.topology.wallThicknessTiles;
      expect(goldRow.result.marginByDistanceTier?.min).toBeCloseTo(10 - (mg.range.min + wt), 4);
      expect(goldRow.result.marginByDistanceTier?.typical).toBeCloseTo(10 - (mg.range.typical + wt), 4);
      expect(goldRow.result.marginByDistanceTier?.max).toBeCloseTo(10 - (mg.range.max + wt), 4);
    }
    expect(spUnknown.calibration.state).toBe('calibrated');
    expect(spUnknown.calibration.sampleMatchCount).toBeGreaterThanOrEqual(30);
    expect(spUnknown.backGoldRef).toBeNull();
    expect(spUnknown.backGoldDistribution?.nearestWallExt).toEqual(arena.enclosureProfile!.nonFrontMainGoldNearestWallExt);
    expect(spUnknown.backGoldDistribution?.enemyGateWallExt).toEqual(arena.enclosureProfile!.nonFrontMainGoldEnemyGateWallExt);
    expect(JSON.stringify(spUnknown)).not.toContain('13.42');
    expect(JSON.stringify(spUnknown)).not.toContain('525588965');

    const spBack = buildSandboxArenaStrategyModel({
      model: arena,
      core,
      trees,
      civ: 'Spanish',
      oppCiv: 'Byzantines',
      tier: 'typical',
      age: 3,
      overlayBuildingId: 82,
      anchor: 'enemy_outside_wall',
      goldpos: 'back',
      rangeTechIds: [199, 200],
      builders: 8,
      relics: 3,
      relicMinutes: 10,
      relicData,
      relicStatus: 'ready',
      analysisCtx,
    });
    const backGoldRow = spBack.rangeTargets.find((r) => r.id === 'enemyGold')!;
    expect(backGoldRow.result.status).toBe('unavailable');
    expect(backGoldRow.result.reason).toContain('非前向主金距墙多局实测分位');
    expect(backGoldRow.result.reason).not.toContain('待校准');

    // 敌方浆果丛采用专用未采样常量，绝不绑定 siteBerriesFromTcTiles
    const berryRow = spUnknown.rangeTargets.find((r) => r.id === 'enemyBerries')!;
    expect(berryRow.result.status).toBe('unknown');
    expect(berryRow.result.reason).toBe(ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN.reason);
    expect(berryRow.result.reason).toContain('距石墙净距');

    // 对手拜占庭守方墙血警示
    expect(spUnknown.tactics.wallBreach.defenderCaveats.length).toBeGreaterThan(0);

    // 西西里 1665 城楼自动切离回退 + 射程科技前置链联动
    const normBack = normalizeArenaOverlayState(analysisCtx, 'Spanish', 3, 1665, [200]);
    expect(normBack.buildingId).toBe(82);
    expect(normBack.autoNormalizeNote).toContain('自动切换为城堡');
    expect(normBack.techIds).toEqual([199, 200]);
    const toggledOff = toggleRangeTech(199, [199, 200], normBack.legalTechs, core.techById);
    expect(toggledOff).toEqual([]);

    // 库曼封建：拍堡锁 + 拍塔可用 + 1,080 HP 锤墙 + 禁围圣物 + 对手匈奴无神论
    const cumans = buildSandboxArenaStrategyModel({
      model: arena,
      core,
      trees,
      civ: 'Cumans',
      oppCiv: 'Huns',
      tier: 'typical',
      age: 2,
      overlayBuildingId: 79,
      anchor: 'enemy_outside_wall',
      goldpos: 'unknown',
      rangeTechIds: [],
      builders: 8,
      relics: 3,
      relicMinutes: 10,
      relicData,
      relicStatus: 'ready',
      analysisCtx,
    });
    expect(cumans.tactics.castleDrop.ageLocked).toBe(true);
    expect(cumans.tactics.castleDrop.constructionLink).toBeNull();
    expect(cumans.towerDrop.forwardTower.status).toBe('ok');
    expect(cumans.tactics.wallBreach.wallHp).toBe(1080);
    expect(cumans.tactics.wallBreach.verifiedRows.some((r) => r.unitId === 1258)).toBe(true);
    expect(cumans.tactics.relicControl.stoneWallEnclosure.allowed).toBe(false);
    expect(cumans.tactics.relicControl.civNotes.some((n) => n.includes('匈奴'))).toBe(true);

    // 高棉城堡 1120 切树
    const khmer = buildSandboxArenaStrategyModel({
      model: arena,
      core,
      trees,
      civ: 'Khmer',
      oppCiv: '',
      tier: 'typical',
      age: 3,
      overlayBuildingId: 82,
      anchor: 'enemy_outside_wall',
      goldpos: 'forward',
      rangeTechIds: [],
      builders: 8,
      relics: 3,
      relicMinutes: 10,
      relicData,
      relicStatus: 'ready',
      analysisCtx,
    });
    expect(khmer.tactics.backForestCut.earlyCastleCapable).toBe(true);
    expect(khmer.tactics.backForestCut.unlockedNow).toBe(true);
    expect(khmer.tactics.backForestCut.options.some((o) => o.unitId === 1120 && o.unlockedAtCurrentAge)).toBe(true);

    // 纯物理回跳与 clampStrategyAge
    expect(buildPureMapModelHref('arena', 'max', 'cow')).toBe('/maps?map=arena&seed=max&herd=cow');
    expect([clampStrategyAge(1), clampStrategyAge(2), clampStrategyAge(3), clampStrategyAge(4)]).toEqual([2, 2, 3, 4]);
  });

  it('静态值导入闭包隔离门禁：冷入口、折叠壳与阿拉伯策略零 relic/arena/maps/trees 静态依赖', () => {
    const forbidden = [
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
      'src/domain/mapArenaTactics.ts',
      'src/domain/mapAnalysis.ts',
      'src/domain/sandboxArenaStrategy.ts',
      'data/game/trees.json',
    ];
    for (const entry of [
      'src/features/builds/BuildOrderList.tsx',
      'src/features/builds/BuildTimelineView.tsx',
      'src/features/builds/strategy/SandboxMapStrategySlot.tsx',
      'src/features/builds/strategy/SandboxArabiaStrategyPanel.tsx',
      'src/domain/sandboxArabiaStrategy.ts',
    ]) {
      const closure = collectStaticValueClosure(entry);
      for (const bad of forbidden) {
        expect(closure.has(bad), `${entry} must not statically import ${bad}`).toBe(false);
      }
      for (const mod of closure) {
        expect(mod.startsWith('src/features/maps/'), `${entry} must not import features/maps (${mod})`).toBe(false);
      }
    }
    // 沙盘列表首页与预置时间线对 simulator.ts 保持零静态值依赖
    expect(collectStaticValueClosure('src/features/builds/BuildOrderList.tsx').has('src/domain/simulator.ts')).toBe(false);
    expect(collectStaticValueClosure('src/features/builds/BuildTimelineView.tsx').has('src/domain/simulator.ts')).toBe(false);
    // 页底模型说明严格零仿真引擎冷载依赖（issue 2004）
    const footerClosure = collectStaticValueClosure('src/features/builds/SandboxScienceFooter.tsx');
    for (const bad of [
      'src/domain/buildSim.ts',
      'src/data/eco.ts',
      'src/data/core.ts',
      'data/game/trees.json',
      'src/domain/simulator.ts',
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
    ]) {
      expect(footerClosure.has(bad), `SandboxScienceFooter must not statically import ${bad}`).toBe(false);
    }
  });
});
