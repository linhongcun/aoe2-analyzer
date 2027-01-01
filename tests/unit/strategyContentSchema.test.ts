/** 战略内容 Schema 严格校验、交叉约束、全站 10/10 纯单方拒收与静态闭包守卫（issue 2666）。 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkDirectory, mapStrategiesSkeletonProblems, validateDocument } from '../../scripts/content-schema.mjs';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
import rawStrategies from '../../data/content/map-strategies.json';
import rawCivs from '../../data/game/civs.json';
import rawUnits from '../../data/game/units.json';
import rawBuildings from '../../data/game/buildings.json';
import rawTechs from '../../data/game/techs.json';
import rawTrees from '../../data/game/trees.json';
import rawEffects from '../../data/game/effects.json';
import rawRelicIncome from '../../data/game/relic_income.json';
import rawMapCatalog from '../../data/game/mapCatalog.json';
import rawMapModels from '../../data/game/mapModels.json';
import { getDefaultMatchSizeForMap } from '../../src/domain/mapMatchSizeSpecs';
import { resolveStrategyDefaultSize, STRATEGY_MAP_REGISTRY, type StrategyMapId } from '../../src/domain/strategyRoute';
import { civs } from '../../src/data';
import { ECO } from '../../src/data/eco';
import { resolveCivElevationModifiers } from '../../src/domain/datEffects';
import { availableUnitAge, buildingAge, treeNodeEarliestAge } from '../../src/domain/availabilityAge';
import type { Trees } from '../../src/domain/types';

function walkStaticClosure(roots: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const rel = queue.shift()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (!/\.(?:ts|tsx|js|jsx|mjs|cjs)$/u.test(rel)) continue;
    for (const edge of parseImports(rel)) {
      if (edge.to && !edge.dynamic && !edge.typeOnly && !seen.has(edge.to)) queue.push(edge.to);
    }
  }
  return seen;
}

const baseArgs = () => ({
  strategies: structuredClone(rawStrategies) as Record<string, unknown>,
  mapCatalog: rawMapCatalog,
  mapModels: rawMapModels,
  civs: rawCivs,
  units: rawUnits,
  buildings: rawBuildings,
  techs: rawTechs,
  trees: rawTrees,
  effects: rawEffects,
  relicIncome: rawRelicIncome,
});

describe('map-strategies schema, cross-checks & static closure guards (issue 2666)', () => {
  it('passes Ajv2020 strict validation and full directory checks with zero errors', () => {
    const docRes = validateDocument('data/content/map-strategies.json', rawStrategies);
    expect(docRes.valid).toBe(true);
    expect(docRes.problems).toEqual([]);
    const dirRes = checkDirectory(process.cwd());
    expect(dirRes.files).toContain('data/content/map-strategies.json');
    expect(dirRes.problems).toEqual([]);
  });

  it('forbids defaultOpp and civMode on ALL 11 topics and catches bad schema/content cases', () => {
    for (const [mi, m] of rawStrategies.maps.entries()) {
      for (const [ti] of m.topics.entries()) {
        const withOpp = structuredClone(rawStrategies) as unknown as { maps: { topics: Record<string, unknown>[] }[] };
        withOpp.maps[mi]!.topics[ti]!.defaultOpp = 'Britons';
        expect(validateDocument('data/content/map-strategies.json', withOpp).valid, `${mi}:${ti} opp`).toBe(false);
        expect(mapStrategiesSkeletonProblems({ ...baseArgs(), strategies: withOpp }).some((p) => p.message.includes('retired-default-opp'))).toBe(true);

        const withMode = structuredClone(rawStrategies) as unknown as { maps: { topics: Record<string, unknown>[] }[] };
        withMode.maps[mi]!.topics[ti]!.civMode = 'single';
        expect(validateDocument('data/content/map-strategies.json', withMode).valid, `${mi}:${ti} civMode`).toBe(false);
        expect(mapStrategiesSkeletonProblems({ ...baseArgs(), strategies: withMode }).some((p) => p.message.includes('retired-civ-mode'))).toBe(true);
      }
    }

    type LooseMap = { maps: { topics: { shortTitle: string; columns: { representativeCivs: string[] }[]; highlights: { civ: string; column: string; evidenceRef: Record<string, unknown> }[]; slug: string }[] }[] };
    const badPair = baseArgs();
    (badPair.strategies as LooseMap).maps[0]!.topics[1]!.slug = 'tree-cut';
    expect(mapStrategiesSkeletonProblems(badPair).some((p) => p.message.includes('topic-pair-mismatch'))).toBe(true);

    const badBare = baseArgs();
    (badBare.strategies as LooseMap).maps[0]!.topics[0]!.shortTitle = '圣物 1811 争夺';
    expect(mapStrategiesSkeletonProblems(badBare).some((p) => p.message.includes('bare-entity-id'))).toBe(true);

    // issue 2681 / issue 2725: all 13 topics require question (1..60 chars, no bare entity IDs)
    type LooseQuestionMap = { maps: { topics: { question?: string }[] }[] };
    const topicsFlat = (rawStrategies as unknown as LooseQuestionMap).maps.flatMap((m) => m.topics);
    expect(topicsFlat).toHaveLength(13);
    for (const t of topicsFlat) {
      expect(typeof t.question).toBe('string');
      expect(t.question!.trim().length).toBeGreaterThanOrEqual(1);
      expect(t.question!.length).toBeLessThanOrEqual(60);
    }

    const qMissing = structuredClone(rawStrategies) as unknown as LooseQuestionMap;
    delete qMissing.maps[0]!.topics[0]!.question;
    expect(validateDocument('data/content/map-strategies.json', qMissing).valid).toBe(false);

    const qEmpty = structuredClone(rawStrategies) as unknown as LooseQuestionMap;
    qEmpty.maps[0]!.topics[0]!.question = '';
    expect(validateDocument('data/content/map-strategies.json', qEmpty).valid).toBe(false);

    const qTooLong = structuredClone(rawStrategies) as unknown as LooseQuestionMap;
    qTooLong.maps[0]!.topics[0]!.question = '问'.repeat(61);
    expect(validateDocument('data/content/map-strategies.json', qTooLong).valid).toBe(false);

    const qBare = baseArgs();
    (qBare.strategies as unknown as LooseQuestionMap).maps[0]!.topics[0]!.question = '要不要出 1811 抢圣物？';
    expect(mapStrategiesSkeletonProblems(qBare).some((p) => p.message.includes('bare-entity-id'))).toBe(true);

    const badSchema = structuredClone(rawStrategies as unknown as Record<string, unknown>);
    const refItem = (badSchema.maps as { topics: { highlights: { participates: string; uncalculatedReason?: string }[] }[] }[])[0]!.topics[0]!.highlights.find((h) => h.participates === 'reference-only')!;
    delete refItem.uncalculatedReason;
    expect(validateDocument('data/content/map-strategies.json', badSchema).valid).toBe(false);
  });

  it('enforces static closure guards and zero sim2d-runtime leakage on StrategyPage & non-hill topics', () => {
    const shell = walkStaticClosure([
      'src/main.tsx',
      'src/features/share/PageMeta.tsx',
      'src/features/search/components/CommandPalette.tsx',
      'src/features/maps/Maps.tsx',
      'src/features/maps/components/MapDetailView.tsx',
      'src/features/maps/components/MapPhysicalWorkbench.tsx',
      'src/app/CivDetailPage.tsx',
    ]);
    for (const forbidden of [
      'src/features/strategy/StrategyPage.tsx',
      'data/content/map-strategies.json',
      'src/domain/strategyArenaRelics.ts',
      'src/domain/strategyArenaCastleDrop.ts',
      'src/data/relicIncome.ts',
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
    ]) {
      expect(shell.has(forbidden), `shell leaked ${forbidden}`).toBe(false);
    }

    const noSim2dRoots = [
      'src/features/strategy/StrategyPage.tsx',
      'src/features/strategy/strategyPageHelpers.ts',
      'src/domain/strategyArabiaHillStatic.ts',
      'src/features/strategy/comparison/arabiaVanillaStats.ts',
      'src/features/strategy/comparison/arabiaHillComparison.ts',
      'src/features/strategy/comparison/arabiaFeudalComparison.ts',
      'src/features/strategy/comparison/arabiaFlankComparison.ts',
      'src/features/strategy/comparison/arabiaPocketComparison.ts',
      'src/features/strategy/adapters/arabiaFeudalAdapter.tsx',
      'src/features/strategy/adapters/arabiaFlankAdapter.tsx',
      'src/features/strategy/adapters/arabiaPocketAdapter.tsx',
      'src/features/strategy/adapters/blackForestChokeAdapter.tsx',
      'src/features/strategy/adapters/blackForestTreeCutAdapter.tsx',
      'src/features/strategy/adapters/nomadDockAdapter.tsx',
      'src/features/strategy/adapters/nomadCloseNeighborAdapter.tsx',
      'src/features/strategy/adapters/arenaFlankAntiRamAdapter.tsx',
      'src/domain/strategyArenaFlankAntiRam.ts',
      'src/domain/strategyArenaFlankAntiRamEco.ts',
      'src/domain/strategyArenaFlankAntiRamComparison.ts',
      'src/domain/strategyArenaFlankAntiRamCases.ts',
      'src/features/strategy/components/StrategyFlankAntiRamDuelCases.tsx',
    ];
    for (const root of noSim2dRoots) {
      const closure = walkStaticClosure([root]);
      const runtimeLeaks = [...closure].filter((f) =>
        f === 'src/domain/sim2d/engine.ts'
        || f === 'src/domain/sim2d/workerClient.ts'
        || f === 'src/domain/sim2d/index.ts'
        || f === 'src/domain/sim2d/projectiles.ts'
        || f.startsWith('src/domain/sim2d/specialMechs/'),
      );
      expect(runtimeLeaks, `${root} leaked sim2d-runtime`).toEqual([]);
    }

    const nomadDockSrc = readFileSync('src/domain/strategyNomadDock.ts', 'utf8');
    expect(nomadDockSrc).not.toMatch(/from\s+['"][^'"]*buildSimPhysics/u);

    const strategyPageClosure = walkStaticClosure(['src/features/strategy/StrategyPage.tsx']);
    expect([...strategyPageClosure].some((f) => f.includes('strategyMatrixHelpers'))).toBe(false);
  });

  it('keeps defaultSize aligned and verifies hidden civ bonus ownership across 56 civs', () => {
    expect(rawStrategies.maps.map((m) => m.mapId)).toEqual(['arena', 'arabia', 'black-forest', 'nomad']);
    for (const m of rawStrategies.maps) {
      const reg = STRATEGY_MAP_REGISTRY.find((r) => r.mapId === m.mapId)!;
      expect(m.defaultSize).toBe(reg.defaultSize);
      expect(m.defaultSize).toBe(getDefaultMatchSizeForMap(m.mapId));
      expect(m.defaultTopic).toBe(reg.defaultTopic);
      expect(m.topics.map((t) => t.slug)).toEqual([...reg.topics]);
      for (const t of m.topics as readonly { slug: typeof reg.topics[number]; defaultSize?: string }[]) {
        if (t.defaultSize !== undefined) {
          expect(t.defaultSize, `${m.mapId}:${t.slug}`).toBe(resolveStrategyDefaultSize(m.mapId as StrategyMapId, t.slug));
          expect(rawMapModels.maps.some((mm) => mm.mapId === m.mapId && mm.matchSize === t.defaultSize)).toBe(true);
        }
      }
    }
    expect(civs).toHaveLength(56);
    expect(civs.filter((c) => resolveCivElevationModifiers(c.en, 4, []).highAttackBonus !== 0).map((c) => c.en)).toEqual(['Tatars']);
    expect(civs.filter((c) => resolveCivElevationModifiers(c.en, 4, []).lowDefenseMod !== 0).map((c) => c.en)).toEqual(['Georgians']);
    expect(civs.filter((c) => (ECO.civEco[c.en] ?? []).some((r) => r.tech === 1475)).map((c) => c.en)).toEqual(['Varangians']);
  });

  it('keeps highlight minAge, entities, and conditions consistent across all 282 highlights (issue 2796)', () => {
    const unitById = new Map(rawUnits.map((u) => [u.id, u]));
    const bldgById = new Map(rawBuildings.map((b) => [b.id, b]));
    const ageOf: Readonly<Record<string, number>> = { 黑暗: 1, 封建: 2, 城堡: 3, 帝王: 4 };
    const hls = rawStrategies.maps.flatMap((m) => m.topics.flatMap((t) => t.highlights.map((h) => ({ k: `${m.mapId}/${t.slug}:${h.civ}`, h }))));
    expect(hls).toHaveLength(282);
    const asRef = (h: (typeof hls)[number]['h']) => h.evidenceRef as { minAge?: number; unitIds?: number[]; buildingIds?: number[] };
    const get = (k: string) => hls.find((x) => x.k === k)!.h;
    expect(get('arena/flank-anti-ram:Shu').condition).toMatch(/^城堡至帝王 ·/u);
    for (const en of ['Mayans', 'Sicilians', 'Spanish']) expect(asRef(get(`black-forest/chokepoint:${en}`)).minAge, en).toBe(1);
    expect(asRef(get('black-forest/chokepoint:Byzantines')).buildingIds).toContain(72);
    expect(asRef(get('black-forest/chokepoint:Gurjaras')).unitIds).toEqual([1741, 1743]);
    for (const en of ['Tatars', 'Georgians', 'Vietnamese', 'Ethiopians', 'Mayans']) expect(asRef(get(`arabia/hill-control:${en}`)).unitIds, en).toContain(4);
    expect(get('arabia/hill-control:Vietnamese').condition).not.toContain('靶场单位');
    expect(get('arena/fast-imperial:Muisca').summary).not.toContain('三时代升级所需黄金减半');
    expect(get('arena/fast-imperial:Muisca').summary).toContain('城堡与帝王两时代升级所需黄金减半（升封建不耗金）');
    expect(get('arena/fast-imperial:Muisca').condition).not.toContain('全时代黄金升代');
    expect(get('arena/fast-imperial:Muisca').condition).toContain('城堡与帝王升代黄金减半自动生效（升封建不耗金）');
    expect(get('arena/relics:Magyars').condition).toBe('封建时代起对斥候系训练生效。');
    expect(get('arena/fast-imperial:Italians').condition).toBe('三时代升代折扣与城堡时代起大学折扣自动生效，化学抵帝后仍需等待百秒。');
    expect(get('arabia/hill-control:Vietnamese').condition).toBe('封建时代起对步弓手与掷矛手自动生效。');
    for (const { k, h } of hls) {
      const ref = asRef(h);
      const ma = ref.minAge ?? 1;
      const pm = /^(黑暗|封建|城堡|帝王)\s*·/u.exec(h.condition);
      if (pm) expect(ageOf[pm[1]!]!, `${k} prefix`).toBeLessThanOrEqual(ma);
      if (ref.buildingIds?.includes(72)) expect(ma, `${k} palisade`).toBe(1);
      // EARLY_UNIT_AGES/tree covers Cumans 1258/49 (arena/anti-fast-imperial, nomad/close-neighbor), Bohemians 5, Burgundians 283
      if (ref.unitIds?.length) {
        const minU = Math.min(...ref.unitIds.map((id) => availableUnitAge(h.civ, id, unitById.get(id)!.age, treeNodeEarliestAge(rawTrees as unknown as Trees, h.civ, 'u', id))));
        expect(minU, `${k} unitIds`).toBeLessThanOrEqual(ma);
      }
      if (ref.buildingIds?.length) {
        const minB = Math.min(...ref.buildingIds.map((id) => buildingAge(bldgById.get(id)!, h.civ, rawTrees as unknown as Trees)));
        expect(minB, `${k} buildingIds`).toBeLessThanOrEqual(ma);
      }
    }
  });
});
