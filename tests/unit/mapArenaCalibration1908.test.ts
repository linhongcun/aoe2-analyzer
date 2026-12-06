import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import type { EcoData } from '../../src/domain/buildSim';
import { makeCustomSimOptions, naturalFoodBudget, planCustomBuild, validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { createNaturalFoodRuntime } from '../../src/domain/customBuildPlanner/naturalFoodRuntime';
import { createMapAnalysisContext, type MapAnalysisContext } from '../../src/domain/mapAnalysis';
import { buildMapArenaTacticsModel } from '../../src/domain/mapArenaTactics';
import { resolveLivestockUnitFood } from '../../src/domain/mapHerdPresets';
import { projectMapToNaturalFoodConfig, resolveNaturalFoodUnitAmount, summarizeZoneResources, type MapPhysicalModel } from '../../src/domain/mapModel';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import type { Trees } from '../../src/domain/types';
import { compareBuilds, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import { BuildComparePanel } from '../../src/features/builds/custom/BuildComparePanel';
import { CUSTOM_BUILD_PRESETS, resolvePresetDraft, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
} from '../../src/features/builds/custom/customBuildCodec';
import { resolveTopBarHerd } from '../../src/features/builds/custom/customBuildHerdCodec';
import { draftFromSavedBuild, goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import { createSavedBuildsStore } from '../../src/features/builds/custom/savedBuildsStore';
import { MapArenaTacticsPanel } from '../../src/features/maps/components/MapArenaTacticsPanel';
import { MapRangeOverlayPanel } from '../../src/features/maps/components/MapRangeOverlayPanel';
import { MapTopologySvg } from '../../src/features/maps/components/MapTopologySvg';
import { MAP_ANALYSIS_CANONICAL_KEYS, parseMapAnalysisParams, serializeMapAnalysisParams } from '../../src/features/maps/mapAnalysisParams';
import { computeTopologyLayout, detectLabelOverlaps } from '../../src/features/maps/mapTopologyLayout';
import type { MapAnalysisState, MapWorkbenchSlotContext } from '../../src/features/maps/mapWorkbenchContract';
import { buildMapWorkbenchViewModel, hasPendingCalibration } from '../../src/features/maps/mapWorkbenchViewModel';

let core: Core;
let trees: Trees;
let analysisCtx: Required<MapAnalysisContext>;
let arena: MapPhysicalModel;
let relicData: RelicIncomeData;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  analysisCtx = createMapAnalysisContext(core, trees);
  arena = getMapPhysicalModel('arena')!;
  expect(arena).toBeDefined();
  expect(validRelicIncomeData(RELIC_INCOME_RAW)).toBe(true);
  relicData = RELIC_INCOME_RAW as RelicIncomeData;
});

function resolveLocalImport(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.json`, resolve(base, 'index.ts'), resolve(base, 'index.tsx')];
  return candidates.find((c) => existsSync(c)) ?? null;
}

function inspectStaticGraph(entryRel: string): { visited: Set<string>; cycles: string[][] } {
  const start = resolve(process.cwd(), entryRel);
  const visited = new Set<string>();
  const stack: string[] = [];
  const inStack = new Set<string>();
  const cycles: string[][] = [];
  const re = /(?:import|export)\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const dfs = (file: string) => {
    visited.add(file);
    if (!/\.(?:ts|tsx|mjs|js)$/.test(file)) return;
    stack.push(file);
    inStack.add(file);
    const src = readFileSync(file, 'utf8');
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const target = resolveLocalImport(file, m[1]!);
      if (!target) continue;
      if (inStack.has(target)) {
        cycles.push([...stack.slice(stack.indexOf(target)), target]);
      } else if (!visited.has(target)) {
        dfs(target);
      }
    }
    stack.pop();
    inStack.delete(file);
  };
  dfs(start);
  return { visited, cycles };
}

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

describe('#1908 1v1 竞技场模型校准：冷载守卫、牛群真源与墙内资源账', () => {
  it('冷载入口均不静态可达 eco.json、src/data/eco.ts 或 CORE，且无循环静态依赖', () => {
    const ecoJsonAbs = resolve(process.cwd(), 'data/game/eco.json');
    const ecoTsAbs = resolve(process.cwd(), 'src/data/eco.ts');
    const coreTsAbs = resolve(process.cwd(), 'src/data/core.ts');
    const unitsJsonAbs = resolve(process.cwd(), 'data/game/units.json');
    const techsJsonAbs = resolve(process.cwd(), 'data/game/techs.json');
    const buildingsJsonAbs = resolve(process.cwd(), 'data/game/buildings.json');
    const coldEntries = [
      'src/data/mapModels.ts',
      'src/domain/mapHerdPresets.ts',
      'src/domain/mapSpatial.ts',
      'src/features/maps/Maps.tsx',
      'src/features/maps/mapAnalysisParams.ts',
      'src/features/maps/mapSpatialUi.ts',
      'src/features/maps/mapWorkbenchCapabilities.ts',
      'src/features/maps/mapMultiTopologyLayout.ts',
      'src/features/maps/mapOpenTopologyLayout.ts',
      'src/domain/buildMapEnv.ts',
      'src/features/builds/BuildOrderList.tsx',
      'src/features/builds/custom/savedBuildsStore.ts',
      'src/features/builds/custom/customBuildHerdCodec.ts',
    ];
    for (const entry of coldEntries) {
      const { visited, cycles } = inspectStaticGraph(entry);
      expect(visited.has(ecoJsonAbs), `${entry} must not reach eco.json`).toBe(false);
      expect(visited.has(ecoTsAbs), `${entry} must not reach src/data/eco.ts`).toBe(false);
      expect(visited.has(coreTsAbs), `${entry} must not reach src/data/core.ts`).toBe(false);
      expect(visited.has(unitsJsonAbs), `${entry} must not reach data/game/units.json`).toBe(false);
      expect(visited.has(techsJsonAbs), `${entry} must not reach data/game/techs.json`).toBe(false);
      expect(visited.has(buildingsJsonAbs), `${entry} must not reach data/game/buildings.json`).toBe(false);
      expect(cycles, `${entry} must not contain static cycles`).toEqual([]);
    }
  });

  it('羊/牛单体食物取自固定 eco.json（Gaia 594 / 705），缺失时 fail-closed 抛错，5 国修正与墙内金石精确锁定', () => {
    expect(resolveNaturalFoodUnitAmount('eco.animals.sheep.food')).toBe(100);
    expect(resolveNaturalFoodUnitAmount('eco.civSupply.gurjaraMill.livestock.cow.food')).toBe(150);
    expect(() => resolveLivestockUnitFood({}, 'cow')).toThrow(/civSupply/);
    expect(() => resolveLivestockUnitFood({}, 'sheep')).toThrow(/animals\.sheep/);

    const sheepSum = summarizeZoneResources(arena, { herd: 'sheep' });
    expect(sheepSum.herd).toBe('sheep');
    expect(sheepSum.herdPreset).toMatchObject({
      id: 'sheep',
      shortLabelZh: '8 羊',
      unitZh: '羊',
      count: 8,
      unitFood: 100,
      grossFood: 800,
      netFoodTypical: 720,
    });
    expect(sheepSum.inside.grossFood).toEqual({ min: 2650, typical: 2650, max: 2790 });
    expect(sheepSum.inside.estimatedGatherableFood.min).toBeCloseTo(2438, 4);
    expect(sheepSum.inside.estimatedGatherableFood.max).toBeCloseTo(2561.2, 4);
    expect(sheepSum.decayProvenance.conditions).toContain('羊 10%');

    const cowSum = summarizeZoneResources(arena, { herd: 'cow' });
    expect(cowSum.herd).toBe('cow');
    expect(cowSum.herdPreset).toMatchObject({ id: 'cow', shortLabelZh: '7 牛', unitZh: '牛', count: 7, unitFood: 150, grossFood: 1050, netFoodTypical: 945 });
    expect(cowSum.inside.grossFood).toEqual({ min: 2900, typical: 2900, max: 3040 });
    expect(cowSum.inside.estimatedGatherableFood.min).toBeCloseTo(2663, 4);
    expect(cowSum.inside.estimatedGatherableFood.max).toBeCloseTo(2786.2, 4);
    expect(cowSum.decayProvenance.conditions).toContain('牛 10%');
    expect(cowSum.decayProvenance.conditions).not.toContain('羊');
    expect(cowSum.decayProvenance.assumptions?.join(' ')).not.toContain('羊');

    const tatarsCow = summarizeZoneResources(arena, { civ: 'Tatars', herd: 'cow' });
    expect(tatarsCow.inside.civAdjustedNetFood!.min).toBeCloseTo(3201.65, 2);
    expect(tatarsCow.inside.civAdjustedNetFood!.max).toBeCloseTo(3324.85, 2);
    const mayansCow = summarizeZoneResources(arena, { civ: 'Mayans', herd: 'cow' });
    expect(mayansCow.inside.civAdjustedNetFood!.min).toBeCloseTo(3062.45, 2);
    expect(mayansCow.inside.civAdjustedNetFood!.max).toBeCloseTo(3204.13, 2);

    expect(cowSum.inside.gold.nominalAmount).toBe(8800);
    expect(cowSum.inside.stone.nominalAmount).toBe(1750);
    expect(arena.playerCount).toBe(2);
    expect(arena.sizePreset).toBe('tiny');
  });
});

describe('#1908 自定义规划器牛群真实有限食物池穿透与校验', () => {
  it('draft(arena, cow) 全链路穿透至 naturalFoodRuntime（150/135/945）与 naturalFoodBudget，且求解步注含「吃牛」', () => {
    const plannerCtx = { core, trees, eco: ECO as unknown as EcoData };
    const draft = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
    Object.assign(draft, {
      civ: 'Franks',
      mapId: 'arena',
      tier: 'typical',
      herd: 'cow',
      buildings: [{ buildingId: 82, count: 1 }],
      militaryProduction: [],
      tcVillagers: 1,
    });

    const goal = goalFromDraft(draft);
    expect(goal.mapContext?.herd).toBe('cow');
    expect(goal.mapFood).toMatchObject({ herd: 'cow', sheep: 7, sheepUnitFood: 150 });

    const validated = validateCustomBuildGoal(plannerCtx, goal);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    expect(validated.normalized.mapFood).toEqual({ herd: 'cow', sheep: 7, sheepUnitFood: 150, boar: 2, berries: 6, deerCount: 0 });

    const budget = naturalFoodBudget(plannerCtx.eco, validated.normalized);
    expect(budget.herd).toBe('cow');
    expect(budget.sheepUnitFood).toBe(150);
    expect(budget.sheep).toMatchObject({ count: 7, unitFood: 150, grossFood: 1050 });
    expect(budget.sheep.netFood).toBeCloseTo(945, 4);
    expect(budget.assumptions[0]).toContain('牛按 10%');

    const zeroStock = { food: 0, wood: 0, gold: 0, stone: 0 };
    const unitVils = { food: 1, wood: 1, gold: 1, stone: 0 };
    const dummySteady = {
      trainingSpendPerMin: zeroStock,
      houseMaintenancePerMin: zeroStock,
      farmReseedMaintenancePerMin: zeroStock,
      totalSpendPerMin: zeroStock,
      incomePerVilPerMin: { food: 20, wood: 20, gold: 20, stone: 20 },
      requiredVillagersExact: unitVils,
      requiredVillagersCeil: unitVils,
      requiredTotalVillagers: 3,
      landingVillagers: unitVils,
      effectiveIncomePerMin: { food: 20, wood: 20, gold: 20, stone: 0 },
      coversSteadySpend: true,
      productionLines: [],
      warnings: [],
    };
    const simOpts = makeCustomSimOptions(
      validated.normalized,
      dummySteady,
      {
        feudalClickVils: 24,
        feudalAddedVils: 2,
        stoneStartVil: 16,
        goldStartVil: 18,
        heavyBuilders: 6,
        transitionFarms: 6,
        landing: unitVils,
        phaseSplits: {},
      },
      plannerCtx.eco,
      150,
      { 109: 5, 70: 5 },
      budget.farmCapacityModel,
    );
    expect(simOpts.naturalFood.sheep).toBe(7);
    expect(simOpts.naturalFood.animalFood.sheep).toBe(150);

    const pools = createNaturalFoodRuntime(simOpts.naturalFood, simOpts.farm).naturalFoodState();
    expect(pools.sheep.unitFood).toBe(150);
    expect(pools.sheep.decayedUnitFood).toBeCloseTo(135, 4);
    expect(pools.sheep.total).toBeCloseTo(945, 4);

    const solved = planCustomBuild(plannerCtx, goal);
    expect(solved.status).toBe('feasible');
    expect(solved.order?.steps.some((s) => s.note?.includes('吃牛'))).toBe(true);
    expect(solved.order?.steps.some((s) => s.note?.includes('吃羊'))).toBe(false);

    const sheepDraft = cloneCustomBuildDraft(draft);
    sheepDraft.herd = 'sheep';
    expect('herd' in (goalFromDraft(sheepDraft).mapContext ?? {})).toBe(false);
    expect(projectMapToNaturalFoodConfig(arena, { herd: 'cow' })).toMatchObject({ sheep: 7, animalFood: { sheep: 150 } });
  });

  it('P2-3：仅传 mapContext.herd=cow 省略 mapFood.sheep 归一为 7×150；非法或冲突 herd 报 invalid_map_food', () => {
    const plannerCtx = { core, trees, eco: ECO as unknown as EcoData };
    const base: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      mapContext: { mapId: 'arena', tier: 'typical', herd: 'cow' },
    };
    const ok = validateCustomBuildGoal(plannerCtx, base);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.normalized.mapFood).toMatchObject({ herd: 'cow', sheep: 7, sheepUnitFood: 150 });

    const badCtx = validateCustomBuildGoal(plannerCtx, { ...base, mapContext: { mapId: 'arena', herd: 'horse' as unknown as 'cow' } });
    expect(badCtx.ok).toBe(false);
    if (!badCtx.ok) expect(badCtx.errors.some((e) => e.code === 'invalid_map_food' && e.field === 'mapContext.herd')).toBe(true);

    const conflict = validateCustomBuildGoal(plannerCtx, { ...base, mapFood: { herd: 'sheep' } });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.errors.some((e) => e.code === 'invalid_map_food')).toBe(true);
  });
});

describe('#1908 跨页 URL、预设、收藏与双方案对照单句号', () => {
  it('地图 12 键往返与纯 1v1 忽略旧团队参数；开局 herd 容错、预设、收藏与对照单句号', () => {
    expect(MAP_ANALYSIS_CANONICAL_KEYS).toHaveLength(15);
    expect(MAP_ANALYSIS_CANONICAL_KEYS).toEqual(expect.arrayContaining(['size', 'role', 'route', 'herd', 'goldpos']));

    const mapParsed = parseMapAnalysisParams(new URLSearchParams('map=arena&herd=cow&goldpos=back&players=4&teamSize=2v2&role=flank'));
    expect(mapParsed.state).toMatchObject({ herd: 'cow', goldpos: 'back' });
    const serialized = serializeMapAnalysisParams('arena', mapParsed.state);
    expect(serialized.toString()).toBe('map=arena&herd=cow&goldpos=back');
    expect(serialized.has('players')).toBe(false);

    const mapBad = parseMapAnalysisParams(new URLSearchParams('map=arena&herd=goat&goldpos=side'));
    expect(mapBad.state).toMatchObject({ herd: 'sheep', goldpos: 'unknown' });
    expect(serializeMapAnalysisParams('arena', mapBad.state).toString()).toBe('map=arena');

    const rulesFor = rulesForCustomBuild({ core, trees });
    const cowCustom = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&civ=Franks&tier=max&herd=cow'), rulesFor);
    expect(cowCustom).toMatchObject({ hasPlanKeys: false, shouldCleanHerd: false, notices: [] });
    expect(cowCustom.draft.herd).toBe('cow');
    expect(encodeCustomBuildQuery(cowCustom.draft, { generated: false })).toBe('mode=custom&civ=Franks&map=arena&tier=max&herd=cow');

    const badHerd = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&herd=horse'), rulesFor);
    expect(badHerd).toMatchObject({ shouldCleanHerd: true, notices: ['起始牲畜参数无效，已回落为 8 羊'] });
    expect(badHerd.draft.herd).toBe('sheep');

    const genericHerd = decodeCustomBuildQuery(new URLSearchParams('mode=custom&herd=cow'), rulesFor);
    expect(genericHerd).toMatchObject({ shouldCleanHerd: true, notices: ['起始牲畜仅在支持牲畜变体的已建模地图下可选，已按 8 羊计算'] });
    expect(genericHerd.draft.herd).toBe('sheep');

    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&herd=horse'), rulesFor).notices).toEqual(['起始牲畜参数无效，已回落为 8 羊']);
    expect(resolveTopBarHerd(new URLSearchParams('map=arena&herd=cow'), 'arena')).toBe('cow');
    expect(resolveTopBarHerd(new URLSearchParams('herd=cow'), null)).toBe('sheep');

    const preset = CUSTOM_BUILD_PRESETS.find((p) => p.id === 'bengalis-ratha')!;
    const presetCow = resolvePresetDraft({ core, trees }, preset, 'Franks', { mapId: 'arena', tier: 'max', herd: 'cow' });
    expect(presetCow.herd).toBe('cow');
    expect(resolvePresetDraft({ core, trees }, preset, 'Franks', { mapId: null, tier: 'typical', herd: 'cow' }).herd).toBe('sheep');

    const storage = makeMemoryStorage();
    const store = createSavedBuildsStore(() => storage);
    expect(store.save({ name: '竞技场 7 牛', goal: goalFromDraft(presetCow), mapEnv: { mapId: 'arena', tier: 'max', herd: 'cow' } }).ok).toBe(true);
    const read1 = store.read();
    expect(read1.items[0]!.mapEnv).toEqual({ mapId: 'arena', tier: 'max', herd: 'cow' });
    expect(draftFromSavedBuild(read1.items[0]!).herd).toBe('cow');

    const rawJson = JSON.parse(storage.getItem('aoe2-custom-builds-v1')!) as { v: number; items: { mapEnv: Record<string, unknown> }[] };
    rawJson.items[0]!.mapEnv.herd = 'zebra';
    storage.setItem('aoe2-custom-builds-v1', JSON.stringify(rawJson));
    const afterCorrupt = store.read();
    expect(afterCorrupt.corruptedCount).toBe(0);
    expect(afterCorrupt.items).toHaveLength(1);
    expect(afterCorrupt.items[0]!.mapEnv).toEqual({ mapId: 'arena', tier: 'max' });

    const plannerCtx = { core, trees, eco: ECO as unknown as EcoData };
    const sheepDraft = resolvePresetDraft({ core, trees }, preset, 'Bengalis', { mapId: 'arena', tier: 'typical', herd: 'sheep' });
    const cowDraft = resolvePresetDraft({ core, trees }, preset, 'Bengalis', { mapId: 'arena', tier: 'typical', herd: 'cow' });
    const slotA = resolveCompareSlot({ ctx: plannerCtx, source: { kind: 'current' }, currentResult: planDraft(plannerCtx, sheepDraft), savedItems: [] })!;
    const slotB = resolveCompareSlot({ ctx: plannerCtx, source: { kind: 'current' }, currentResult: planDraft(plannerCtx, cowDraft), savedItems: [] })!;
    expect(slotA.conditions.naturalFood).toContain('8羊');
    expect(slotB.conditions.naturalFood).toContain('7牛');
    const report = compareBuilds(slotA, slotB);
    expect(report.conditionDiffs).toContain('起始牲畜不同（8 羊 / 7 牛）');
    expect(report.conditionDiffs.some((s) => s.endsWith('。'))).toBe(false);

    const panelHtml = renderToStaticMarkup(
      createElement(BuildComparePanel, {
        hasCurrent: true,
        currentLabel: '当前方案',
        savedItems: [],
        slotA: { kind: 'current' },
        slotB: { kind: 'current' },
        report,
        defaultCivForTemplate: 'Bengalis',
        onChangeSlotA: () => undefined,
        onChangeSlotB: () => undefined,
        onSwap: () => undefined,
      }),
    );
    expect(panelHtml).toContain('起始牲畜不同');
    expect(panelHtml).not.toContain('。。');

    const slotDeer = resolveCompareSlot({
      ctx: plannerCtx,
      source: { kind: 'current' },
      currentResult: planDraft(plannerCtx, { ...cowDraft, deer: 2 as const }),
      savedItems: [],
    })!;
    expect(compareBuilds(slotA, slotDeer).conditionDiffs).toContain('自然食物/模板口径不同');
  });
});

describe('#1908 距离双录像 4 方向回归与 goldpos 三态/拓扑/防守位隔离', () => {
  it('双录像 4 方向下界全部命中校准区间，分段和三档锁死，时间账精确吻合', () => {
    const d = arena.distances;
    if (
      d.tcToOwnGateTiles.status !== 'known' ||
      d.ownGateToEnemyGateTiles.status !== 'known' ||
      d.ownGateToEnemyGateOnlyTiles.status !== 'known' ||
      d.ownTcToEnemyWallTiles.status !== 'known' ||
      d.ownGateToRelicFarthestTiles.status !== 'known'
    ) {
      throw new Error('expected known distances');
    }
    for (const tier of ['min', 'typical', 'max'] as const) {
      expect(d.ownTcToEnemyWallTiles.range[tier]).toBe(d.tcToOwnGateTiles.range[tier] + d.ownGateToEnemyGateTiles.range[tier]);
    }
    for (const s of d.ownGateToEnemyGateTiles.samples!.directions) {
      expect(s.tiles).toBeGreaterThanOrEqual(d.ownGateToEnemyGateTiles.range.min);
      expect(s.tiles).toBeLessThanOrEqual(d.ownGateToEnemyGateTiles.range.max);
    }
    for (const s of d.ownGateToEnemyGateOnlyTiles.samples!.directions) {
      expect(s.tiles).toBeGreaterThanOrEqual(d.ownGateToEnemyGateOnlyTiles.range.min);
      expect(s.tiles).toBeLessThanOrEqual(d.ownGateToEnemyGateOnlyTiles.range.max);
    }
    for (const s of d.ownGateToRelicFarthestTiles.samples!.directions) {
      expect(Math.round(s.tiles)).toBeGreaterThanOrEqual(d.ownGateToRelicFarthestTiles.range.min);
      expect(s.tiles).toBeLessThanOrEqual(d.ownGateToRelicFarthestTiles.range.max);
    }
    expect(hasPendingCalibration(arena)).toBe(true);
    expect(d.ownGateToEnemyGateTiles.provenance.kind).toBe('modeled_estimate');
    expect(d.ownGateToEnemyGateOnlyTiles.provenance.kind).toBe('modeled_estimate');
    expect(d.ownGateToRelicFarthestTiles.provenance.kind).toBe('modeled_estimate');

    const baseState = parseMapAnalysisParams(new URLSearchParams('map=arena')).state;
    const derived = buildMapWorkbenchViewModel({ model: arena, state: baseState, analysisCtx, relicData });
    expect(derived.forwardDrop.travelSeconds?.typical).toBeCloseTo(72.5, 1);
    expect(derived.scoutActive.travel.gameSeconds?.typical).toBeCloseTo(38 / 1.55, 1);
    expect(derived.scoutGateOnly.travel.gameSeconds?.typical).toBeCloseTo(40 / 1.55, 1);
    expect(derived.relicEscortNearest?.gameSeconds?.typical).toBeCloseTo(10, 1);
    expect(derived.relicControl?.collection.escortTravel?.gameSeconds?.typical).toBeCloseTo(20 / 1.5, 1);
    expect(derived.relicEscortFarthest?.gameSeconds?.typical).toBeCloseTo(49 / 1.5, 1);
  });

  it('goldpos 三态联动、11 格未侦察禁绿、背金 unavailable 且去前金环、defense 隔离与卡 1 石料不变', () => {
    const makeState = (patch: Partial<MapAnalysisState>): MapAnalysisState => ({ ...parseMapAnalysisParams(new URLSearchParams('map=arena')).state, ...patch });
    const noopActions = {
      patchState: () => undefined,
      switchSize: () => undefined,
      switchRole: () => undefined,
      selectRoute: () => undefined,
      switchAge: () => undefined,
      switchOverlay: () => undefined,
      retryRelic: () => undefined,
    };

    const britUnknown = makeState({ civ: 'Britons', age: 4, rtech: [199, 200, 201], goldpos: 'unknown' });
    const britDerived = buildMapWorkbenchViewModel({ model: arena, state: britUnknown, analysisCtx, relicData });
    expect(britDerived.activeOverlayRange).toBe(11);
    const britLayout = computeTopologyLayout({
      model: arena,
      seed: 'typical',
      overlay: '82',
      pos: 'offense',
      goldpos: 'unknown',
      activeRangeTiles: 11,
      overlayLabel: '城堡 · 射程 11 格',
      selfStartSummary: '1 TC · 3 农 · 1 斥候',
      oppStartSummary: '1 TC · 3 农 · 1 斥候',
      targetStatuses: { mainGold: 'covered', mainStone: 'seedDependent', tc: 'outOfRange' },
    });
    expect(detectLabelOverlaps(britLayout.labelBoxes)).toEqual([]);
    expect(britLayout.targetMarkers.find((m) => m.id === 'mainGold')?.conditional).toBe(true);
    const svgUnknown = renderToStaticMarkup(
      createElement(MapTopologySvg, { model: arena, layout: britLayout, seedLabel: '典型', posLabel: '敌墙外贴墙位', pos: 'offense' }),
    );
    expect(svgUnknown).toContain('is-ghost');
    expect(svgUnknown).toContain('is-conditional');
    expect(svgUnknown).toMatch(/stroke="var\(--color-warn\)"[^>]*data-topo-target="mainGold"/);

    const rangeUnknownHtml = renderToStaticMarkup(
      createElement(MapRangeOverlayPanel, {
        model: arena,
        core,
        trees,
        state: britUnknown,
        activeOverlayRange: britDerived.activeOverlayRange,
        legalRangeTechs: [],
        rangeTargets: britDerived.rangeTargets,
        actions: noopActions,
        onToggleTech: () => undefined,
      }),
    );
    const goldRowHtml = rangeUnknownHtml.slice(rangeUnknownHtml.indexOf('data-target-id="mainGold"'), rangeUnknownHtml.indexOf('data-target-id="mainStone"'));
    expect(goldRowHtml).toContain('未侦察 · 仅前金可覆盖');
    expect(goldRowHtml).not.toContain('map-wb-pill-good');

    const forwardDerived = buildMapWorkbenchViewModel({
      model: arena,
      state: makeState({ civ: 'Franks', age: 3, rtech: [199, 200], goldpos: 'forward' }),
      analysisCtx,
      relicData,
    });
    expect(forwardDerived.castleOffenseMainGoldCoverage.marginByDistanceTier).toEqual({ min: 1, typical: 0, max: -1 });

    const franksBack = makeState({ civ: 'Franks', age: 3, rtech: [199, 200], goldpos: 'back', herd: 'cow' });
    const backDerived = buildMapWorkbenchViewModel({ model: arena, state: franksBack, analysisCtx, relicData });
    expect(backDerived.castleOffenseMainGoldCoverage).toMatchObject({ status: 'unavailable', marginTiles: null });
    expect(backDerived.castleOffenseMainGoldCoverage.reason).toContain('背金');

    const backLayout = computeTopologyLayout({
      model: arena,
      seed: 'typical',
      overlay: '82',
      pos: 'offense',
      goldpos: 'back',
      activeRangeTiles: 10,
      overlayLabel: '城堡 · 射程 10 格',
      selfStartSummary: '1 TC · 3 农 · 1 斥候',
      oppStartSummary: '1 TC · 3 农 · 1 斥候',
      targetStatuses: { mainGold: 'unavailable', mainStone: 'seedDependent', tc: 'outOfRange' },
    });
    expect(backLayout.targetMarkers.some((m) => m.id === 'mainGold')).toBe(false);

    const tacticsBack = buildMapArenaTacticsModel({
      model: arena,
      analysisCtx,
      civ: franksBack.civ,
      opp: franksBack.opp,
      age: franksBack.age,
      seed: franksBack.seed,
      builders: franksBack.builders,
      relics: franksBack.relics,
      rmin: franksBack.rmin,
      herd: franksBack.herd,
      goldpos: franksBack.goldpos,
      castleOffenseMainGoldCoverage: backDerived.castleOffenseMainGoldCoverage,
      forwardDrop: backDerived.forwardDrop,
      breachWall: backDerived.breachWall,
      breachGate: backDerived.breachGate,
      relicControl: backDerived.relicControl,
      relicEscortNearest: backDerived.relicEscortNearest,
      relicEscortFarthest: backDerived.relicEscortFarthest,
      zoneSummary: backDerived.zoneSummary,
      startingAssetsSelf: backDerived.startingAssetsSelf,
      relicStatus: 'ready',
    });
    expect(tacticsBack.castleDrop.coverage.status).toBe('unavailable');
    expect(tacticsBack.castleDrop.forwardCastle?.effectiveBuildingCost?.Stone).toBeCloseTo(552.5, 1);
    expect(tacticsBack.castleDrop.insideStoneCap).toBe(1750);
    expect(tacticsBack.castleDrop.castleStoneShare).toBeCloseTo(552.5 / 1750, 3);
    expect(tacticsBack.insideBoom.customPlannerLink).toContain('herd=cow');
    expect(tacticsBack.insideBoom.fcTemplateLink).not.toContain('herd=');

    const slotCtx: MapWorkbenchSlotContext = {
      mapId: 'arena',
      model: arena,
      state: franksBack,
      analysisCtx,
      relicData,
      relicStatus: 'ready',
      derived: backDerived,
      actions: noopActions,
    };
    const panelHtml = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(MapArenaTacticsPanel, { ctx: slotCtx })));
    expect(panelHtml).toContain('7 牛');
    expect(panelHtml).toContain('主金背金');
    expect(panelHtml).toContain('18.46–28.00 格');
    expect(panelHtml).toContain('552.5 / 1,750 石');

    const defStates = (['unknown', 'forward', 'back'] as const).map((goldpos) =>
      buildMapWorkbenchViewModel({
        model: arena,
        state: makeState({ civ: 'Franks', age: 3, pos: 'defense', rtech: [199, 200], goldpos }),
        analysisCtx,
        relicData,
      }),
    );
    expect(defStates[0]!.rangeTargets.find((r) => r.id === 'ownGoldDef')!.result).toEqual(
      defStates[2]!.rangeTargets.find((r) => r.id === 'ownGoldDef')!.result,
    );
    const defLayout = computeTopologyLayout({
      model: arena,
      seed: 'typical',
      overlay: '82',
      pos: 'defense',
      goldpos: 'unknown',
      activeRangeTiles: 10,
      overlayLabel: '城堡 · 射程 10 格',
      selfStartSummary: '1 TC · 3 农 · 1 斥候',
      oppStartSummary: '1 TC · 3 农 · 1 斥候',
      targetStatuses: { ownGoldDef: 'covered', ownStoneDef: 'covered', forwardWorkshop: 'outOfRange', nearestRelic: 'outOfRange' },
    });
    const defSvg = renderToStaticMarkup(
      createElement(MapTopologySvg, { model: arena, layout: defLayout, seedLabel: '典型', posLabel: '我方防守位', pos: 'defense' }),
    );
    expect(defSvg).not.toContain('map-topo-range-circle is-conditional');
    expect(defLayout.targetMarkers.every((m) => !m.conditional)).toBe(true);
  });
});
