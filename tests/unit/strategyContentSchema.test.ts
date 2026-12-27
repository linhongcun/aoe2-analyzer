/** 战略内容 Schema 严格校验、交叉约束、B 栏集合相等与三类静态闭包守卫（issue 2644）。 */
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
import { STRATEGY_MAP_REGISTRY } from '../../src/domain/strategyRoute';
import { civs } from '../../src/data';
import { ECO } from '../../src/data/eco';
import { resolveCivElevationModifiers } from '../../src/domain/datEffects';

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

describe('map-strategies schema, cross-checks & static closure guards (issue 2644)', () => {
  it('passes Ajv2020 strict validation and full directory checks with zero errors', () => {
    const docRes = validateDocument('data/content/map-strategies.json', rawStrategies);
    expect(docRes.valid).toBe(true);
    expect(docRes.problems).toEqual([]);
    const dirRes = checkDirectory(process.cwd());
    expect(dirRes.files).toContain('data/content/map-strategies.json');
    expect(dirRes.problems).toEqual([]);
  });

  it('rejects wrong map-topic pairs, swapped B-column civ set, missing rep highlight, and bare IDs', () => {
    type LooseMap = { maps: { defaultSize: string; topics: { shortTitle: string; columns: { representativeCivs: string[] }[]; highlights: { civ: string; column: string; evidenceRef: Record<string, unknown> }[]; slug: string }[] }[] };
    // Wrong pair: arena/tree-cut
    const badPair = baseArgs();
    (badPair.strategies as LooseMap).maps[0]!.topics[1]!.slug = 'tree-cut';
    expect(mapStrategiesSkeletonProblems(badPair).some((p) => p.message.includes('topic-pair-mismatch'))).toBe(true);

    // Equal-size swapped B-column civ set (replace Huns with Franks)
    const badBSet = baseArgs();
    const hunsIdx = (badBSet.strategies as LooseMap).maps[0]!.topics[0]!.highlights.findIndex((h) => h.column === 'B' && h.civ === 'Huns');
    (badBSet.strategies as LooseMap).maps[0]!.topics[0]!.highlights[hunsIdx]!.civ = 'Franks';
    (badBSet.strategies as LooseMap).maps[0]!.topics[0]!.highlights[hunsIdx]!.evidenceRef = { kind: 'civ-bonus', sourceLabel: '错误替换项' };
    expect(mapStrategiesSkeletonProblems(badBSet).some((p) => p.message.includes('exact-civ-set-mismatch'))).toBe(true);

    // Missing representative civ highlight
    const badRep = baseArgs();
    (badRep.strategies as LooseMap).maps[0]!.topics[1]!.columns[0]!.representativeCivs = ['Spanish', 'Franks'];
    (badRep.strategies as LooseMap).maps[0]!.topics[1]!.highlights = (badRep.strategies as LooseMap).maps[0]!.topics[1]!.highlights.filter((h) => !(h.column === 'A' && h.civ === 'Franks'));
    expect(mapStrategiesSkeletonProblems(badRep).some((p) => p.message.includes('missing-rep-highlight'))).toBe(true);

    // Bare ID token inside text fields
    const badBare = baseArgs();
    (badBare.strategies as LooseMap).maps[0]!.topics[0]!.shortTitle = '圣物 1811 争夺';
    expect(mapStrategiesSkeletonProblems(badBare).some((p) => p.message.includes('bare-entity-id'))).toBe(true);

    // Missing physical slice for defaultSize
    const badSlice = baseArgs();
    badSlice.mapModels = { ...rawMapModels, maps: rawMapModels.maps.filter((m) => !(m.mapId === 'arena' && m.matchSize === '1v1')) };
    expect(mapStrategiesSkeletonProblems(badSlice).some((p) => p.message.includes('missing-physical-slice'))).toBe(true);

    // Invalid Ajv2020 schema: reference-only without uncalculatedReason
    const badSchema = structuredClone(rawStrategies as unknown as Record<string, unknown>);
    const badSchemaMaps = badSchema.maps as { topics: { highlights: { participates: string; uncalculatedReason?: string }[] }[] }[];
    const refItem = badSchemaMaps[0]!.topics[0]!.highlights.find((h) => h.participates === 'reference-only')!;
    delete refItem.uncalculatedReason;
    expect(validateDocument('data/content/map-strategies.json', badSchema).valid).toBe(false);

    // Single-civ contract (issue 2661): single forbids defaultOpp (including empty string); dual requires valid defaultOpp
    const singleWithOpp = structuredClone(rawStrategies as unknown as Record<string, unknown>);
    ((singleWithOpp as { maps: { topics: Record<string, unknown>[] }[] }).maps[0]!.topics[2]!).defaultOpp = 'Italians';
    expect(validateDocument('data/content/map-strategies.json', singleWithOpp).valid).toBe(false);
    expect(mapStrategiesSkeletonProblems({ ...baseArgs(), strategies: singleWithOpp }).some((p) => p.message.includes('single-civ-default-opp'))).toBe(true);

    const singleWithEmptyOpp = structuredClone(rawStrategies as unknown as Record<string, unknown>);
    ((singleWithEmptyOpp as { maps: { topics: Record<string, unknown>[] }[] }).maps[0]!.topics[2]!).defaultOpp = '';
    expect(validateDocument('data/content/map-strategies.json', singleWithEmptyOpp).valid).toBe(false);
    expect(mapStrategiesSkeletonProblems({ ...baseArgs(), strategies: singleWithEmptyOpp }).some((p) => p.message.includes('single-civ-default-opp'))).toBe(true);

    const singleRelicsWithOpp = structuredClone(rawStrategies as unknown as Record<string, unknown>);
    ((singleRelicsWithOpp as { maps: { topics: Record<string, unknown>[] }[] }).maps[0]!.topics[0]!).defaultOpp = 'Britons';
    expect(validateDocument('data/content/map-strategies.json', singleRelicsWithOpp).valid).toBe(false);
    expect(mapStrategiesSkeletonProblems({ ...baseArgs(), strategies: singleRelicsWithOpp }).some((p) => p.message.includes('single-civ-default-opp'))).toBe(true);

    const singleCdWithOpp = structuredClone(rawStrategies as unknown as Record<string, unknown>);
    ((singleCdWithOpp as { maps: { topics: Record<string, unknown>[] }[] }).maps[0]!.topics[1]!).defaultOpp = 'Teutons';
    expect(validateDocument('data/content/map-strategies.json', singleCdWithOpp).valid).toBe(false);
    expect(mapStrategiesSkeletonProblems({ ...baseArgs(), strategies: singleCdWithOpp }).some((p) => p.message.includes('single-civ-default-opp'))).toBe(true);

    const dualMissingOpp = structuredClone(rawStrategies as unknown as Record<string, unknown>);
    delete ((dualMissingOpp as { maps: { topics: Record<string, unknown>[] }[] }).maps[1]!.topics[0]!).defaultOpp;
    expect(validateDocument('data/content/map-strategies.json', dualMissingOpp).valid).toBe(false);
    expect(mapStrategiesSkeletonProblems({ ...baseArgs(), strategies: dualMissingOpp }).some((p) => p.message.includes('unknown-civ'))).toBe(true);
  });

  it('enforces all three static closure guards (shell / castle-drop / relic panel)', () => {
    // 1. Main shell & non-strategy routes must not statically pull strategy heavy modules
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
      'src/domain/strategyArenaFastImperial.ts',
      'src/domain/strategyArenaFastImperialEco.ts',
      'src/data/relicIncome.ts',
      'src/domain/relicIncome.ts',
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
    ]) {
      expect(shell.has(forbidden), `shell leaked ${forbidden}`).toBe(false);
    }

    // 2. Strategy shell & castle-drop panel must not statically import relicIncome / mapModels / MixedDuel
    const castleDrop = walkStaticClosure([
      'src/features/strategy/StrategyPage.tsx',
      'src/features/strategy/components/StrategyWorkbenchShell.tsx',
      'src/features/strategy/adapters/arenaCastleDropAdapter.tsx',
      'src/domain/strategyArenaCastleDrop.ts',
    ]);
    for (const forbidden of [
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
    ]) {
      expect(castleDrop.has(forbidden), `castle-drop leaked ${forbidden}`).toBe(false);
    }
    expect([...castleDrop].some((f) => f.startsWith('src/features/relicIncome/'))).toBe(false);
    expect([...castleDrop].some((f) => f.includes('MixedDuel'))).toBe(false);

    // 3. Relic panel must not statically import mapModels / MixedDuel / features/relicIncome / sim2d engine
    const relicPanel = walkStaticClosure([
      'src/features/strategy/adapters/arenaRelicsAdapter.tsx',
      'src/domain/strategyArenaRelics.ts',
    ]);
    for (const forbidden of [
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
      'src/domain/sim2d/engine.ts',
      'src/domain/sim2d/workerClient.ts',
      'src/domain/sim2d/index.ts',
    ]) {
      expect(relicPanel.has(forbidden), `relic panel leaked ${forbidden}`).toBe(false);
    }
    expect([...relicPanel].some((f) => f.startsWith('src/features/relicIncome/'))).toBe(false);
    expect([...relicPanel].some((f) => f.includes('MixedDuel'))).toBe(false);
    expect([...castleDrop].some((f) => f.includes('strategyArenaAntiFastImperial'))).toBe(false);

    // Verify no #/relic-income links in strategy source
    const deepLinksSrc = readFileSync('src/domain/strategyDeepLinks.ts', 'utf8');
    expect(deepLinksSrc).not.toContain('/relic-income');
    expect(deepLinksSrc).not.toContain("from './civFormations'");
    expect(deepLinksSrc).not.toContain("from './formationBatchRoute'");
    expect(deepLinksSrc).toContain("from './formationRoute'");

    // Phase 2 adapters & nomad dock must not pull buildSimPhysics or relicIncome
    const nomadDockSrc = readFileSync('src/domain/strategyNomadDock.ts', 'utf8');
    expect(nomadDockSrc).not.toMatch(/from\s+['"][^'"]*buildSimPhysics/u);
    const phase2Closure = walkStaticClosure([
      'src/features/strategy/adapters/arabiaHillAdapter.tsx',
      'src/features/strategy/adapters/arabiaFeudalAdapter.tsx',
      'src/features/strategy/adapters/blackForestChokeAdapter.tsx',
      'src/features/strategy/adapters/blackForestTreeCutAdapter.tsx',
      'src/features/strategy/adapters/nomadDockAdapter.tsx',
      'src/features/strategy/adapters/nomadCloseNeighborAdapter.tsx',
    ]);
    for (const forbidden of [
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
      'src/domain/buildSimPhysics.ts',
      'src/domain/civFormations.ts',
    ]) {
      expect(phase2Closure.has(forbidden), `phase2 leaked ${forbidden}`).toBe(false);
    }

    // Fast-imperial 4-root closure guard (issue 2659 + R2 P2-2):
    // Keep repo LOADERS rule for core JSONs (src/data/eco.ts -> eco.json allowed),
    // and strictly block heavy data/domain modules, MixedDuel UI, and sim2d execution engine.
    const fiRoots = [
      'src/features/strategy/adapters/arenaFastImperialAdapter.tsx',
      'src/domain/strategyArenaFastImperial.ts',
      'src/domain/strategyArenaFastImperialEco.ts',
      'src/domain/strategyMixLink.ts',
    ] as const;
    const fiClosure = walkStaticClosure(fiRoots);
    for (const forbidden of [
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
      'src/domain/buildSim.ts',
      'src/domain/buildSimPhysics.ts',
      'src/domain/civFormations.ts',
      'src/domain/sim2d/engine.ts',
      'src/domain/sim2d/workerClient.ts',
      'src/domain/sim2d/index.ts',
      'src/domain/sim2d/projectiles.ts',
    ]) {
      expect(fiClosure.has(forbidden), `fast-imperial leaked ${forbidden}`).toBe(false);
    }
    expect([...fiClosure].some((f) => f.startsWith('src/domain/sim2d/specialMechs/'))).toBe(false);
    expect([...fiClosure].some((f) => f.includes('MixedDuel'))).toBe(false);
    for (const root of fiRoots) {
      const src = readFileSync(root, 'utf8');
      expect(src, `${root} must not directly import core data/game/*.json`).not.toMatch(/data\/game\/(?:civs|units|techs|buildings|trees|eco|effects)\.json/);
    }

    // Anti-fast-imperial 5-root closure guard (issue 2662): forbid garrison_general, sim2d engine, MixedDuel, full mapModels.json.
    const afiRoots = [
      'src/features/strategy/adapters/arenaAntiFastImperialAdapter.tsx',
      'src/domain/strategyArenaAntiFastImperial.ts',
      'src/domain/strategyArenaAntiFastImperialCombat.ts',
      'src/domain/strategyArenaAntiFastImperialMatrix.ts',
      'src/domain/strategyMixLink.ts',
    ] as const;
    const afiClosure = walkStaticClosure(afiRoots);
    for (const forbidden of [
      'data/game/garrison_general.json',
      'src/domain/garrison/calculate.ts',
      'src/domain/relicIncome.ts',
      'src/data/relicIncome.ts',
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
      'src/domain/buildSim.ts',
      'src/domain/buildSimPhysics.ts',
      'src/domain/civFormations.ts',
      'src/domain/sim2d/engine.ts',
      'src/domain/sim2d/workerClient.ts',
      'src/domain/sim2d/index.ts',
      'src/domain/sim2d/projectiles.ts',
    ]) {
      expect(afiClosure.has(forbidden), `anti-fast-imperial leaked ${forbidden}`).toBe(false);
    }
    expect([...afiClosure].some((f) => f.startsWith('src/domain/sim2d/specialMechs/'))).toBe(false);
    expect([...afiClosure].some((f) => f.includes('MixedDuel'))).toBe(false);
    for (const root of afiRoots) {
      const src = readFileSync(root, 'utf8');
      expect(src, `${root} must not directly import core data/game/*.json`).not.toMatch(/data\/game\/(?:civs|units|techs|buildings|trees|eco|effects|garrison_general)\.json/);
    }
  });

  it('keeps defaultSize aligned across map-strategies.json, STRATEGY_MAP_REGISTRY, and getDefaultMatchSizeForMap, and verifies hidden civ bonus ownership across 56 civs', () => {
    expect(rawStrategies.maps.map((m) => m.mapId)).toEqual(['arena', 'arabia', 'black-forest', 'nomad']);
    expect(rawStrategies.maps[0]!.topics.map((t) => t.slug)).toEqual(['relics', 'castle-drop', 'fast-imperial', 'anti-fast-imperial']);
    expect(rawStrategies.maps[1]!.topics).toHaveLength(2);
    expect(rawStrategies.maps[2]!.topics).toHaveLength(2);
    expect(rawStrategies.maps[3]!.topics).toHaveLength(2);
    for (const m of rawStrategies.maps) {
      const reg = STRATEGY_MAP_REGISTRY.find((r) => r.mapId === m.mapId);
      expect(reg, m.mapId).toBeDefined();
      expect(m.defaultSize, m.mapId).toBe(reg!.defaultSize);
      expect(m.defaultSize, m.mapId).toBe(getDefaultMatchSizeForMap(m.mapId));
      expect(m.defaultTopic, m.mapId).toBe(reg!.defaultTopic);
      expect(m.topics.map((t) => t.slug)).toEqual([...reg!.topics]);
      for (const t of m.topics) {
        for (const h of t.highlights) {
          const ref = h.evidenceRef as { readonly techIds?: readonly number[]; readonly effectIds?: readonly number[] };
          for (const tid of ref.techIds ?? []) expect([696, 926, 1475]).not.toContain(tid);
          for (const eid of ref.effectIds ?? []) expect([696, 926, 1475]).not.toContain(eid);
        }
      }
    }

    // 56-civ hidden bonus attribution check (696 Tatars, 926 Georgians, 1475 Varangians)
    expect(civs).toHaveLength(56);
    const highDmgCivs = civs.filter((c) => resolveCivElevationModifiers(c.en, 4, []).highAttackBonus !== 0);
    const lowDefCivs = civs.filter((c) => resolveCivElevationModifiers(c.en, 4, []).lowDefenseMod !== 0);
    expect(highDmgCivs.map((c) => c.en)).toEqual(['Tatars']);
    expect(lowDefCivs.map((c) => c.en)).toEqual(['Georgians']);
    expect(resolveCivElevationModifiers('Tatars', 4, []).highAttackBonus).toBe(0.25);
    expect(resolveCivElevationModifiers('Georgians', 4, []).lowDefenseMod).toBe(-0.15);

    const varangianBonusCivs = civs.filter((c) => (ECO.civEco[c.en] ?? []).some((r) => r.tech === 1475));
    expect(varangianBonusCivs.map((c) => c.en)).toEqual(['Varangians']);
    const vRow = ECO.civEco.Varangians!.find((r) => r.tech === 1475)!;
    expect(vRow.effects.find((e) => e.kind === 'res' && e.res === 298)?.v).toBe(10.01);

    // R1 P1-4 semantic guards against cross-civ bonus misattribution
    const maliRow = ECO.civEco.Malians!.find((r) => r.tech === 594)!;
    expect(maliRow.effects.find((e) => e.kind === 'res' && e.res === 276)?.v).toBe(10);
    const maliHl = rawStrategies.maps.find((m) => m.mapId === 'arabia')!.topics.find((t) => t.slug === 'feudal-pressure')!.highlights.find((h) => h.civ === 'Malians')!;
    expect(maliHl.summary).toContain('黄金交存');
    expect(maliHl.summary).not.toContain('免费');
    expect(maliHl.condition).not.toContain('免费');
    expect(maliHl.participates).toBe('calculated');
    expect((maliHl.evidenceRef as { minAge?: number }).minAge).toBe(1);

    const korHl = rawStrategies.maps.find((m) => m.mapId === 'black-forest')!.topics.find((t) => t.slug === 'chokepoint')!.highlights.find((h) => h.civ === 'Koreans')!;
    expect(korHl.summary).toContain('神机箭');
    expect((korHl.evidenceRef as { techIds?: number[] }).techIds).toContain(445);

    const sicHl = rawStrategies.maps.find((m) => m.mapId === 'nomad')!.topics.find((t) => t.slug === 'close-neighbor')!.highlights.find((h) => h.civ === 'Sicilians' && h.column === 'A')!;
    expect(sicHl.condition).toContain('黑暗时代');
    expect((sicHl.evidenceRef as { minAge?: number }).minAge).toBe(1);
  });
});
