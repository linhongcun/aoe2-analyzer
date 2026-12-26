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
    const badSchema = structuredClone(rawStrategies);
    const refItem = badSchema.maps[0]!.topics[0]!.highlights.find((h) => h.participates === 'reference-only')!;
    delete (refItem as { uncalculatedReason?: string }).uncalculatedReason;
    expect(validateDocument('data/content/map-strategies.json', badSchema).valid).toBe(false);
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

    // 3. Relic panel must not statically import mapModels / MixedDuel / features/relicIncome
    const relicPanel = walkStaticClosure([
      'src/features/strategy/adapters/arenaRelicsAdapter.tsx',
      'src/domain/strategyArenaRelics.ts',
    ]);
    for (const forbidden of ['src/data/mapModels.ts', 'data/game/mapModels.json']) {
      expect(relicPanel.has(forbidden), `relic panel leaked ${forbidden}`).toBe(false);
    }
    expect([...relicPanel].some((f) => f.startsWith('src/features/relicIncome/'))).toBe(false);
    expect([...relicPanel].some((f) => f.includes('MixedDuel'))).toBe(false);

    // Verify no #/relic-income links in strategy source
    const deepLinksSrc = readFileSync('src/domain/strategyDeepLinks.ts', 'utf8');
    expect(deepLinksSrc).not.toContain('/relic-income');
  });
});
