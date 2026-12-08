// 地图环境解析、水体过滤、矿源毛实采追踪、四态阈值与稳态外推（合并 buildMineDepletion1868 / buildMapIntegration1868）。
import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import {
  buildPureMapModelHref,
  detectWaterDependencies,
  extractMapSiteDistances,
  formatMapEnvLabel,
  getSandboxMapPhysicalModel,
  isSandboxSupportedMapId,
  isSandboxSupportedMapModel,
  isWaterDependentBuildOrder,
  mapNominalMineCaps,
  resolveBuildMapEnv,
  SANDBOX_SUPPORTED_MAP_IDS,
} from '../../src/domain/buildMapEnv';
import {
  createMineExtractionTracker,
  evaluateBuildMineDepletion,
  evaluateMineResource,
  type MineralExtractionTrack,
} from '../../src/domain/buildMineDepletion';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { buildsPath } from '../../src/domain/buildRoute';
import { resolveSiteDistances, simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import { computeSteadyState, planCustomBuild, validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { compareBuilds, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import {
  createCustomBuildCatalog,
  CUSTOM_BUILD_PRESETS,
  reconcileDraftForCivAge,
  resolvePresetDraft,
  rulesForCustomBuild,
} from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { draftFromSavedBuild, goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import { createSavedBuildsStore } from '../../src/features/builds/custom/savedBuildsStore';
import { trees } from './helpers';

const arena = getMapPhysicalModel('arena')!;
const ctx = { core: CORE, trees, eco: ECO };
const rulesFor = rulesForCustomBuild({ core: CORE, trees });
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

const makeGoal = (overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal => ({
  schemaVersion: 1,
  civ: 'Bengalis',
  targetAge: 3,
  milestoneBuildings: [{ buildingId: 82, count: 1 }],
  steadyProduction: [
    { unitId: 83, buildingId: 109, count: 1 },
    { unitId: 1759, buildingId: 82, count: 1 },
  ],
  techs: { loom: 'dark', ecoTechs: [202] },
  mapFood: { sheep: 8, boar: 2, berries: 6, deerCount: 0 },
  simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true },
  overrides: {},
  ...overrides,
});

function makeMemStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => map.delete(k),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('地图环境解析、站距提取、水体规则与自定义集成', () => {
  it('buildMapEnv 解析、竞技场站距/矿上限、水体检测与路由生成', () => {
    expect(resolveBuildMapEnv(null, null)).toMatchObject({ kind: 'generic', mapId: null, tier: 'typical', shouldCleanUrl: false, notice: null });
    expect(resolveBuildMapEnv('', 'min')).toMatchObject({ kind: 'generic', mapId: null, shouldCleanUrl: true });
    expect(resolveBuildMapEnv('arena', 'min')).toMatchObject({ kind: 'modeled', mapId: 'arena', tier: 'min', shouldCleanUrl: false });
    expect(resolveBuildMapEnv('arena', 'bad')).toMatchObject({ kind: 'modeled', mapId: 'arena', tier: 'typical', shouldCleanUrl: true });
    expect(resolveBuildMapEnv('black-forest', null)).toMatchObject({ kind: 'unmodeled_known', mapId: null, shouldCleanUrl: false });
    expect(resolveBuildMapEnv('nomad', null)).toMatchObject({
      kind: 'unmodeled_known',
      mapId: null,
      shouldCleanUrl: false,
      unmodeledCatalogMap: { id: 'nomad', name: '游牧', en: 'Nomad', hasPhysicalModel: true },
      notice: '「游牧」为 0-TC 散民开局，暂不适用标准 TC 沙盘模型，已安全回退为「通用标准陆图」为您模拟。',
    });
    expect(resolveBuildMapEnv('islands', null)).toMatchObject({
      kind: 'unmodeled_known',
      mapId: null,
      shouldCleanUrl: false,
      unmodeledCatalogMap: { id: 'islands', name: '岛屿', en: 'Islands', hasPhysicalModel: false },
      notice: '「岛屿」暂未建立 1v1 物理模型，已安全回退为「通用标准陆图」为您模拟。',
    });
    expect(getSandboxMapPhysicalModel('nomad')).toBeNull();
    expect(formatMapEnvLabel('nomad', 'min')).toBe('通用标准陆图');
    const nomadGoalCheck = validateCustomBuildGoal(ctx, makeGoal({ mapContext: { mapId: 'nomad', tier: 'typical' } }));
    expect(nomadGoalCheck.ok).toBe(false);
    if (!nomadGoalCheck.ok) {
      expect(nomadGoalCheck.errors.some((e) => e.code === 'invalid_sim_params' && e.field === 'mapContext.mapId')).toBe(true);
    }
    expect(resolveBuildMapEnv('not-a-map', null)).toMatchObject({ kind: 'unknown', shouldCleanUrl: true });
    const mockNomad1v1 = structuredClone(arena);
    mockNomad1v1.mapId = 'nomad';
    mockNomad1v1.startingAssets.townCenterCount = 0;
    mockNomad1v1.teamLayout = { ...mockNomad1v1.teamLayout, spawnLayoutKind: 'scattered_nomad' };
    expect([
      SANDBOX_SUPPORTED_MAP_IDS.has('arena'),
      SANDBOX_SUPPORTED_MAP_IDS.has('arabia'),
      isSandboxSupportedMapId('arena'),
      isSandboxSupportedMapId('arabia'),
      isSandboxSupportedMapId('black-forest'),
      isSandboxSupportedMapId('nomad'),
      isSandboxSupportedMapModel(arena),
      isSandboxSupportedMapModel(mockNomad1v1),
    ]).toEqual([true, true, true, true, false, false, true, false]);

    expect(extractMapSiteDistances(null, 'typical')).toBeUndefined();
    for (const tier of ['min', 'typical', 'max'] as const) {
      const sd = extractMapSiteDistances(arena, tier)!;
      expect(Object.keys(sd).sort()).toEqual(['berries', 'boar', 'gold', 'stone', 'wood']);
      expect(sd.wood).toBe(arena.distances.siteWoodFromTcTiles.status === 'known' ? arena.distances.siteWoodFromTcTiles.range[tier] : undefined);
      expect(sd.berries).toBe(arena.distances.siteBerriesFromTcTiles.status === 'known' ? arena.distances.siteBerriesFromTcTiles.range[tier] : undefined);
      expect(sd.boar).toBe(arena.distances.siteBoarFromTcTiles.status === 'known' ? arena.distances.siteBoarFromTcTiles.range[tier] : undefined);
      expect(sd.gold).toBe(arena.distances.siteGoldFromTcTiles.status === 'known' ? arena.distances.siteGoldFromTcTiles.range[tier] : undefined);
      expect(sd.stone).toBe(arena.distances.siteStoneFromTcTiles.status === 'known' ? arena.distances.siteStoneFromTcTiles.range[tier] : undefined);
    }
    const typSites = extractMapSiteDistances(arena, 'typical')!;
    expect(resolveSiteDistances(4, typSites)).toEqual(typSites);
    expect([mapNominalMineCaps(arena), formatMapEnvLabel(null), formatMapEnvLabel('arena', 'min')]).toEqual([
      { gold: 8800, stone: 1750 },
      '通用标准陆图',
      '竞技场 1v1 · 偏近',
    ]);

    expect(buildOrders.filter((bo) => isWaterDependentBuildOrder(bo)).map((bo) => bo.id)).toEqual(['hybrid-fish-18']);
    expect(detectWaterDependencies(buildOrders.find((bo) => bo.id === 'hybrid-fish-18')!)).toMatchObject({ dependent: true, rules: ['dock', 'fishing_ship'] });
    expect([buildsPath('Spanish'), buildsPath('Spanish', { mapId: 'arena', tier: 'typical' }), buildsPath('Spanish', { mapId: 'arena', tier: 'min' })]).toEqual(
      ['/sandbox?civ=Spanish', '/sandbox?civ=Spanish&map=arena', '/sandbox?civ=Spanish&map=arena&tier=min'],
    );
    expect([
      buildPureMapModelHref(null),
      buildPureMapModelHref('arena', 'typical', 'sheep'),
      buildPureMapModelHref('arena', 'min', 'cow'),
      buildPureMapModelHref('arabia', 'max', 'cow'),
      buildPureMapModelHref('black-forest', 'max', 'cow'),
      buildPureMapModelHref('islands', 'max', 'cow'),
    ]).toEqual([
      '/maps',
      '/maps?map=arena',
      '/maps?map=arena&seed=min&herd=cow',
      '/maps?map=arabia&seed=max&herd=cow',
      '/maps?map=black-forest&seed=max&herd=cow',
      '/maps?map=islands&seed=max',
    ]);
  });

  it('无水体竞技场 URL 清理、目录隐藏船坞/海军、预设继承、收藏持久化与 8 组收藏对照', () => {
    const raw = 'mode=custom&v=1&civ=Bengalis&bld=82%3A1&prod=83%3A109%3A1%2C1759%3A82%3A1';
    const decV1 = decodeCustomBuildQuery(new URLSearchParams(raw), rulesFor);
    expect([decV1.draft.mapId, decV1.hasPlanKeys, encodeCustomBuildQuery(decV1.draft, { generated: true })]).toEqual([null, true, raw]);

    const decArena = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&tier=min&civ=Spanish'), rulesFor);
    expect([decArena.hasPlanKeys, decArena.draft.mapId, decArena.draft.tier]).toEqual([false, 'arena', 'min']);
    expect(encodeCustomBuildQuery(decArena.draft, { generated: false })).toBe('mode=custom&civ=Spanish&map=arena&tier=min');

    const decNaval = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&prod=83:109:1,539:45:1'), rulesFor);
    expect(decNaval.draft.militaryProduction).toEqual([]);
    expect(decNaval.notices.some((n) => n.includes('当前地图不含可建船坞水体'))).toBe(true);
    const arenaCat = createCustomBuildCatalog({ core: CORE, trees }, 'Malay', 3, { hasWater: false });
    expect(arenaCat.buildings.some((b) => b.buildingId === 45 || b.buildingId === 1189)).toBe(false);
    expect(arenaCat.units.some((u) => u.sites.includes(45) || u.sites.includes(1189) || u.unitId === 13)).toBe(false);
    expect(
      reconcileDraftForCivAge(
        { core: CORE, trees },
        { ...DEFAULT_CUSTOM_BUILD_DRAFT, mapId: 'arena', tier: 'typical', militaryProduction: [{ unitId: 539, buildingId: 45, count: 1 }] },
      ).draft.militaryProduction,
    ).toEqual([]);

    const preset = CUSTOM_BUILD_PRESETS.find((p) => p.id === 'bengalis-ratha')!;
    const genDraft = resolvePresetDraft({ core: CORE, trees }, preset, 'Bengalis');
    const arenaDraft = resolvePresetDraft({ core: CORE, trees }, preset, 'Spanish', { mapId: 'arena', tier: 'min' });
    expect(goalFromDraft(arenaDraft).mapContext).toEqual({ mapId: 'arena', tier: 'min', hasWater: false, mineCaps: { gold: 8800, stone: 1750 } });

    const storage = makeMemStorage();
    const store = createSavedBuildsStore(() => storage);
    expect(store.save({ name: '通用孟加拉', goal: goalFromDraft(genDraft) }).ok).toBe(true);
    expect(store.save({ name: '竞技场孟加拉', goal: goalFromDraft(arenaDraft), mapEnv: { mapId: 'arena', tier: 'max' } }).ok).toBe(true);
    const items = store.read().items;
    expect(draftFromSavedBuild(items.find((x) => x.name === '竞技场孟加拉')!)).toMatchObject({ mapId: 'arena', tier: 'max' });
    expect(draftFromSavedBuild(items.find((x) => x.name === '通用孟加拉')!)).toMatchObject({ mapId: null, tier: 'typical' });
    const rawSaved = JSON.parse(storage.getItem('aoe2-custom-builds-v1')!) as { v: number; items: Record<string, unknown>[] };
    rawSaved.items[0]!.mapEnv = { mapId: 'invalid-map', tier: 'min' };
    rawSaved.items[1]!.mapEnv = { mapId: 'nomad', tier: 'min' };
    storage.setItem('aoe2-custom-builds-v1', JSON.stringify(rawSaved));
    const readAfterTamper = store.read();
    expect([readAfterTamper.corruptedCount, readAfterTamper.items.length, 'mapEnv' in readAfterTamper.items[0]!, 'mapEnv' in readAfterTamper.items[1]!]).toEqual([
      0,
      2,
      false,
      false,
    ]);
    expect(goalFromDraft({ ...arenaDraft, mapId: 'nomad' }).mapContext).toBeUndefined();

    const slotGen = resolveCompareSlot({ ctx, source: { kind: 'current' }, currentResult: planDraft(ctx, genDraft), savedItems: [] })!;
    const slotArena = resolveCompareSlot({
      ctx,
      source: { kind: 'current' },
      currentResult: planDraft(ctx, resolvePresetDraft({ core: CORE, trees }, preset, 'Bengalis', { mapId: 'arena', tier: 'typical' })),
      savedItems: [],
    })!;
    expect([
      compareBuilds(slotGen, slotGen).groups.length,
      compareBuilds(slotArena, slotGen).groups.length,
      compareBuilds(slotArena, slotGen).groups[0]!.id,
    ]).toEqual([7, 8, 'mineCap']);
  });
});

describe('矿源毛实采追踪、四态阈值与 +60m 稳态外推', () => {
  it('多文明非矿源排除、玛雅/马里毛净分离、步骤触顶 vs 稳态尾段触顶与无水体拒收', () => {
    const fc = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
    expect('mineralExtraction' in simulateBuild(fc, 'Generic', ECO, UPS)).toBe(false);
    const withCaps = simulateBuild(
      fc,
      'Generic',
      ECO,
      UPS,
      { siteDistances: extractMapSiteDistances(arena, 'typical') },
      { mineCaps: { gold: 8800, stone: 1750 } },
    );
    expect(withCaps.mineralExtraction).toBeDefined();
    expect(withCaps.ageUps.every((a) => a.clickVils === undefined)).toBe(true);

    const mineBo: BuildOrder = {
      id: 'test-mine-order',
      name: { zh: '采矿', en: 'mine' },
      summary: 'test',
      map: 'arena',
      style: 'other',
      difficulty: 'beginner',
      civs: [],
      target: { vils: 16, age: 2 },
      sources: [],
      review: { status: 'reviewed', date: '2026-01-01', notes: 't' },
      license: 'CC0',
      steps: [
        {
          vils: 3,
          actions: [
            { type: 'gather', task: 'sheep', count: 3 },
            { type: 'build', building: 584 },
          ],
        },
        { vils: 6, actions: [{ type: 'gather', task: 'wood', count: 3 }] },
        { vils: 9, actions: [{ type: 'gather', task: 'gold', count: 3 }] },
        { vils: 12, actions: [{ type: 'gather', task: 'stone', count: 3 }] },
        {
          vils: 16,
          actions: [
            { type: 'gather', task: 'sheep', count: 4 },
            { type: 'build', building: 68 },
            { type: 'build', building: 562 },
            { type: 'research', tech: 22 },
          ],
        },
        { vils: 16, actions: [{ type: 'ageUp', age: 2 }] },
      ],
    };
    const run = (civ: string) => simulateBuild(mineBo, civ, ECO, UPS, {}, { mineCaps: { gold: 8800, stone: 1750 } }).mineralExtraction!;
    const mMay = run('Mayans'),
      mMal = run('Malians'),
      mPol = run('Poles');
    expect(mMay.gold.minedNet / mMay.gold.minedGross).toBeCloseTo(1.15, 2);
    expect(mMay.stone.minedNet / mMay.stone.minedGross).toBeCloseTo(1.15, 2);
    expect(mMal.gold.minedNet / mMal.gold.minedGross).toBeCloseTo(1.1, 2);
    expect(mPol.nonMineNotes.polishStoneGoldTotal).toBeGreaterThan(0);
    expect(mPol.gold.minedNet).toBeCloseTo(mPol.gold.minedGross, 2);
    expect([
      run('Ethiopians').nonMineNotes.ageUpGoldTotal,
      run('Spanish').nonMineNotes.spanishTechGoldTotal,
      run('Sicilians').nonMineNotes.startingStoneDelta,
      run('Aztecs').nonMineNotes.startingGoldDelta,
    ]).toEqual([100, 20, 100, 50]);
    expect(run('Varangians').nonMineNotes.varangianGoldTotal).toBeGreaterThan(0);

    const sarPlan = planCustomBuild(
      ctx,
      makeGoal({
        civ: 'Saracens',
        milestoneBuildings: [{ buildingId: 101, count: 2 }],
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 1 },
          { unitId: 38, buildingId: 101, count: 2 },
        ],
        market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 },
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical' },
      }),
    );
    expect([sarPlan.status, sarPlan.timeline!.mineralExtraction!.nonMineNotes.marketStoneNet, sarPlan.timeline!.mineralExtraction!.stone.minedGross]).toEqual([
      'feasible',
      -200,
      0,
    ]);

    // 双堡步骤内触顶 vs 单堡纯稳态尾段触顶
    const stepDeplete = planCustomBuild(
      ctx,
      makeGoal({
        milestoneBuildings: [{ buildingId: 82, count: 2 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: 8800, stone: 900 } },
      }),
    ).timeline!.mineralExtraction!.stone;
    expect([stepDeplete.firstDepletedStep !== null, stepDeplete.depletedInSteadyWindow]).toEqual([true, false]);

    const single = planCustomBuild(
      ctx,
      makeGoal({
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: 8800, stone: 1750 } },
      }),
    );
    const tailCap = Math.floor(single.timeline!.mineralExtraction!.gold.minedGross - 20);
    const tail = planCustomBuild(
      ctx,
      makeGoal({
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: tailCap, stone: 1750 } },
      }),
    ).timeline!.mineralExtraction!.gold;
    expect([tail.firstDepletedStep, tail.depletedInSteadyWindow]).toEqual([null, true]);

    // 无水体拒收船坞/海港/海军与未建模地图报错
    for (const bad of [
      makeGoal({
        civ: 'Malay',
        milestoneBuildings: [{ buildingId: 45, count: 1 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        mapContext: { mapId: 'arena', tier: 'typical' },
      }),
      makeGoal({
        civ: 'Malay',
        milestoneBuildings: [{ buildingId: 1189, count: 1 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        mapContext: { mapId: 'arena', tier: 'typical' },
      }),
      makeGoal({
        civ: 'Generic',
        milestoneBuildings: [],
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 1 },
          { unitId: 539, buildingId: 45, count: 1 },
        ],
        mapContext: { mapId: 'arena', tier: 'typical' },
      }),
      makeGoal({
        civ: 'Generic',
        milestoneBuildings: [],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        mapContext: { mapId: 'black-forest' },
      }),
    ])
      expect(validateCustomBuildGoal(ctx, bad).ok).toBe(false);
  });

  it('四态边界（<80%/=80%/=100%/>100%/null）、+60m 稳态外推、玛雅/马里毛耗分离与 Tracker', () => {
    const mk = (g: number, cap: number | null, at: number | null = null): MineralExtractionTrack => ({
      minedGross: g,
      minedNet: g,
      cap,
      firstDepletedAt: at,
      firstDepletedStep: at !== null ? 5 : null,
      depletedInSteadyWindow: false,
      grossByStep: [],
    });
    expect([
      evaluateMineResource({ resource: 'stone', track: mk(1399, 1750), allowExtrapolation: false }).status,
      evaluateMineResource({ resource: 'stone', track: mk(1400, 1750), allowExtrapolation: false }).status,
      evaluateMineResource({ resource: 'stone', track: mk(1750, 1750, 1000), allowExtrapolation: false }).status,
      evaluateMineResource({ resource: 'stone', track: mk(1950, 1750, 1000), allowExtrapolation: false }).deficit,
      evaluateMineResource({ resource: 'gold', track: mk(600, null), allowExtrapolation: true }).status,
    ]).toEqual(['safe', 'approaching', 'depleted', 200, 'insufficient_evidence']);

    expect(
      evaluateMineResource({
        resource: 'gold',
        track: mk(600, 8800),
        allowExtrapolation: true,
        observationEndAt: 1200,
        landingMiners: 0,
        grossDrainPerVilPerMin: 16.5,
      }).extrapolation?.kind,
    ).toBe('no_miners');
    const w60 = evaluateMineResource({
      resource: 'gold',
      track: mk(680, 8800),
      allowExtrapolation: true,
      observationEndAt: 1272.4,
      landingMiners: 13,
      grossDrainPerVilPerMin: 16.52,
    });
    expect(w60.extrapolation?.kind).toBe('depletes_within_60m');
    expect(
      evaluateMineResource({
        resource: 'gold',
        track: mk(800, 8800),
        allowExtrapolation: true,
        observationEndAt: 1200,
        landingMiners: 1,
        grossDrainPerVilPerMin: 16.52,
      }).extrapolation?.kind,
    ).toBe('safe_beyond_60m');

    const ss = (civ: string) => {
      const v = validateCustomBuildGoal(ctx, makeGoal({ civ, milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] }));
      if (!v.ok) throw new Error(civ);
      return computeSteadyState(ctx, v.normalized, ECO);
    };
    const [sGen, sMay, sMal] = [ss('Generic'), ss('Mayans'), ss('Malians')];
    expect(sGen.mineGrossDrainPerVilPerMin!.gold / sMay.mineGrossDrainPerVilPerMin!.gold).toBeCloseTo(1.15, 2);
    expect(sMal.incomePerVilPerMin.gold / sMal.mineGrossDrainPerVilPerMin!.gold).toBeCloseTo(1.1, 2);

    const tracker = createMineExtractionTracker({ gold: 100, stone: null }, 2);
    tracker.record('gold', 60, 60, 10, 0, false);
    tracker.snapshotStep(0);
    tracker.record('gold', 50, 50, 20, 1, false);
    tracker.snapshotStep(1);
    const rep = evaluateBuildMineDepletion({ mapId: 'arena', mapName: '竞技场', extraction: tracker.finish(), allowExtrapolation: false });
    expect([rep.gold.status, rep.gold.deficit, rep.gold.depletedAt, rep.gold.depletedStep, rep.stone.status]).toEqual([
      'depleted',
      10,
      20,
      1,
      'insufficient_evidence',
    ]);
  });
});
