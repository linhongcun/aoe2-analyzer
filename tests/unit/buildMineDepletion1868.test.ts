import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import {
  detectWaterDependencies,
  extractMapSiteDistances,
  formatMapEnvLabel,
  isWaterDependentBuildOrder,
  mapNominalMineCaps,
  resolveBuildMapEnv,
} from '../../src/domain/buildMapEnv';
import {
  createMineExtractionTracker,
  evaluateBuildMineDepletion,
  evaluateMineResource,
  type MineralExtractionTrack,
} from '../../src/domain/buildMineDepletion';
import { buildsPath } from '../../src/domain/buildRoute';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { resolveSiteDistances, simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import { computeSteadyState, planCustomBuild, validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { trees } from './helpers';

const arena = getMapPhysicalModel('arena')!;
const ctx = { core: CORE, trees, eco: ECO };
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

function makeGoal(overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal {
  return {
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
  };
}

describe('issue 1868 buildMapEnv 地图环境解析、站距提取与水体规则', () => {
  it('解析通用 / 竞技场 / 目录未建模 / 未知参数与非默认档位', () => {
    expect(resolveBuildMapEnv(null, null)).toMatchObject({ kind: 'generic', mapId: null, tier: 'typical', shouldCleanUrl: false, notice: null });
    expect(resolveBuildMapEnv('', 'min')).toMatchObject({ kind: 'generic', mapId: null, shouldCleanUrl: true });
    expect(resolveBuildMapEnv('arena', 'min')).toMatchObject({ kind: 'modeled', mapId: 'arena', tier: 'min', shouldCleanUrl: false });
    expect(resolveBuildMapEnv('arena', 'bad')).toMatchObject({ kind: 'modeled', mapId: 'arena', tier: 'typical', shouldCleanUrl: true });
    const unmodeled = resolveBuildMapEnv('black-forest', null);
    expect(unmodeled.kind).toBe('unmodeled_known');
    expect(unmodeled.mapId).toBeNull();
    expect(unmodeled.shouldCleanUrl).toBe(false);
    expect(unmodeled.unmodeledCatalogMap?.id).toBe('black-forest');
    expect(unmodeled.notice).toContain('黑森林');
    const invalid = resolveBuildMapEnv('not-a-map', null);
    expect(invalid.kind).toBe('unknown');
    expect(invalid.shouldCleanUrl).toBe(true);
    expect(invalid.notice).toContain('地图参数无效');
  });

  it('竞技场仅提取 status === known 的 gold/stone 站距，绝不伪造 unknown 资源步距', () => {
    expect(extractMapSiteDistances(null, 'typical')).toBeUndefined();
    expect(extractMapSiteDistances(arena, 'min')).toEqual({ gold: 10, stone: 10 });
    expect(extractMapSiteDistances(arena, 'typical')).toEqual({ gold: 10.5, stone: 10.5 });
    expect(extractMapSiteDistances(arena, 'max')).toEqual({ gold: 11, stone: 11 });
    expect(resolveSiteDistances(4, extractMapSiteDistances(arena, 'typical'))).toEqual({
      wood: 11,
      berries: 12,
      gold: 10.5,
      stone: 10.5,
      boar: 16,
    });
    expect(mapNominalMineCaps(arena)).toEqual({ gold: 8800, stone: 1750 });
    expect(formatMapEnvLabel(null)).toBe('通用标准陆图');
    expect(formatMapEnvLabel('arena', 'min')).toBe('竞技场 1v1 · 偏近');
  });

  it('AC5：水体依赖数据规则遍历全库 8 套模板仅命中 hybrid-fish-18，且诚实列出实际命中的规则', () => {
    const hits = buildOrders.filter((bo) => isWaterDependentBuildOrder(bo)).map((bo) => bo.id);
    expect(hits).toEqual(['hybrid-fish-18']);
    const fishBo = buildOrders.find((bo) => bo.id === 'hybrid-fish-18')!;
    const check = detectWaterDependencies(fishBo);
    expect(check.dependent).toBe(true);
    expect(check.rules).toEqual(['dock', 'fishing_ship']);
    expect(check.labelsZh).toEqual(['建造船坞', '训练渔船']);
    expect(buildsPath('Spanish')).toBe('/sandbox?civ=Spanish');
    expect(buildsPath('Spanish', { mapId: 'arena', tier: 'typical' })).toBe('/sandbox?civ=Spanish&map=arena');
    expect(buildsPath('Spanish', { mapId: 'arena', tier: 'min' })).toBe('/sandbox?civ=Spanish&map=arena&tier=min');
  });
});

describe('issue 1868 AC1/AC2/AC3 矿源毛实采追踪、四态阈值与 +60m 稳态外推', () => {
  it('AC1：未传 mineCaps 时 simulateBuild 零差异且无 mineralExtraction；传 mineCaps 不污染 includeAgeClickPop', () => {
    const fc = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
    const baseline = simulateBuild(fc, 'Generic', ECO, UPS);
    const sameNoSite = simulateBuild(fc, 'Generic', ECO, UPS, { siteDistances: undefined });
    expect(JSON.stringify(sameNoSite)).toBe(JSON.stringify(baseline));
    expect('mineralExtraction' in baseline).toBe(false);

    const withCaps = simulateBuild(
      fc,
      'Generic',
      ECO,
      UPS,
      { siteDistances: extractMapSiteDistances(arena, 'typical') },
      { mineCaps: { gold: 8800, stone: 1750 } },
    );
    expect(withCaps.mineralExtraction).toBeDefined();
    expect(withCaps.ageUps.every((a) => a.clickVils === undefined && a.clickPop === undefined)).toBe(true);
  });

  it('AC2：排除初始库存、埃塞俄比亚升时代赠金、萨拉森市场买卖、波兰采石副产金、瓦兰吉野食副产金与西班牙科技返金；准确折算玛雅与马里', () => {
    // 构造极简受控采矿开局：先建采矿营地，派民采金/采石 + 升封建 + 市场买卖
    const mineBo: BuildOrder = {
      id: 'test-mine-order',
      name: { zh: '测试采矿', en: 'Test Mine' },
      summary: '测试',
      map: 'arena',
      style: 'other',
      difficulty: 'beginner',
      civs: [],
      target: { vils: 12, age: 2 },
      sources: [],
      review: { status: 'reviewed', date: '2026-01-01', notes: 'test' },
      license: 'CC0',
      steps: [
        {
          vils: 3,
          actions: [
            { type: 'gather', task: 'sheep', count: 3 },
            { type: 'build', building: 584 },
          ],
          note: '开局',
        },
        { vils: 6, actions: [{ type: 'gather', task: 'wood', count: 3 }], note: '伐木' },
        { vils: 9, actions: [{ type: 'gather', task: 'gold', count: 3 }], note: '采金' },
        { vils: 12, actions: [{ type: 'gather', task: 'stone', count: 3 }], note: '采石' },
        { vils: 16, actions: [{ type: 'gather', task: 'sheep', count: 4 }], note: '食物' },
        {
          vils: 16,
          actions: [
            { type: 'build', building: 68 },
            { type: 'build', building: 562 },
            { type: 'research', tech: 22 },
          ],
          note: '织布机与前置',
        },
        { vils: 16, actions: [{ type: 'ageUp', age: 2 }], note: '升封建' },
      ],
    };
    const cleanMineBo: BuildOrder = { ...mineBo, target: { vils: 16, age: 2 } };

    const caps = { gold: 8800, stone: 1750 };
    const tlGeneric = simulateBuild(cleanMineBo, 'Generic', ECO, UPS, {}, { mineCaps: caps });
    const tlMayans = simulateBuild(cleanMineBo, 'Mayans', ECO, UPS, {}, { mineCaps: caps });
    const tlMalians = simulateBuild(cleanMineBo, 'Malians', ECO, UPS, {}, { mineCaps: caps });
    const tlPoles = simulateBuild(cleanMineBo, 'Poles', ECO, UPS, {}, { mineCaps: caps });
    const tlEthiopians = simulateBuild(cleanMineBo, 'Ethiopians', ECO, UPS, {}, { mineCaps: caps });
    const tlSpanish = simulateBuild(cleanMineBo, 'Spanish', ECO, UPS, {}, { mineCaps: caps });
    const tlSicilians = simulateBuild(cleanMineBo, 'Sicilians', ECO, UPS, {}, { mineCaps: caps });
    const tlAztecs = simulateBuild(cleanMineBo, 'Aztecs', ECO, UPS, {}, { mineCaps: caps });
    const tlVarangians = simulateBuild(cleanMineBo, 'Varangians', ECO, UPS, {}, { mineCaps: caps });

    // 玛雅：minedNet / minedGross ≈ 1.15（矿源耐采 +15%）
    expect(tlMayans.mineralExtraction!.gold.minedGross).toBeGreaterThan(0);
    expect(tlMayans.mineralExtraction!.gold.minedNet / tlMayans.mineralExtraction!.gold.minedGross).toBeCloseTo(1.15, 2);
    expect(tlMayans.mineralExtraction!.stone.minedNet / tlMayans.mineralExtraction!.stone.minedGross).toBeCloseTo(1.15, 2);

    // 马里：minedNet / minedGross ≈ 1.10（+10% 交仓不增加矿耗）
    expect(tlMalians.mineralExtraction!.gold.minedNet / tlMalians.mineralExtraction!.gold.minedGross).toBeCloseTo(1.1, 2);
    expect(tlMalians.mineralExtraction!.gold.minedGross).toBeCloseTo(tlGeneric.mineralExtraction!.gold.minedGross, 0);

    // 波兰：采石副产金单独记入 polishStoneGoldTotal，不计入 minedGross.gold / minedNet.gold
    expect(tlPoles.mineralExtraction!.nonMineNotes.polishStoneGoldTotal).toBeGreaterThan(0);
    expect(tlPoles.mineralExtraction!.gold.minedNet).toBeCloseTo(tlPoles.mineralExtraction!.gold.minedGross, 2);

    // 埃塞俄比亚：升封建 +100 金计入 ageUpGoldTotal；西班牙升时代抵消净 0，但织布机返 +20 金计入 spanishTechGoldTotal
    expect(tlEthiopians.mineralExtraction!.nonMineNotes.ageUpGoldTotal).toBe(100);
    expect(tlSpanish.mineralExtraction!.nonMineNotes.ageUpGoldTotal).toBe(0);
    expect(tlSpanish.mineralExtraction!.nonMineNotes.spanishTechGoldTotal).toBe(20);

    // 西西里 +100 初始石、阿兹特克 +50 初始金记入 startingDelta 而非 minedGross
    expect(tlSicilians.mineralExtraction!.nonMineNotes.startingStoneDelta).toBe(100);
    expect(tlAztecs.mineralExtraction!.nonMineNotes.startingGoldDelta).toBe(50);

    // 瓦兰吉牧羊副产金记入 varangianGoldTotal 而非 minedGross.gold
    expect(tlVarangians.mineralExtraction!.nonMineNotes.varangianGoldTotal).toBeGreaterThan(0);

    // 萨拉森市场卖石买肉：marketStoneNet 为负且不计入 minedGross.stone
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
    expect(sarPlan.status).toBe('feasible');
    expect(sarPlan.timeline!.mineralExtraction!.nonMineNotes.marketStoneNet).toBe(-200);
    expect(sarPlan.timeline!.mineralExtraction!.nonMineNotes.marketGoldNet).toBeGreaterThan(0);
    expect(sarPlan.timeline!.mineralExtraction!.stone.minedGross).toBe(0);
  });

  it('AC2（R1 P1-2）：双堡方案在城堡到达后的显式步骤内触顶精确落步骤下标，纯稳态尾段触顶才置 depletedInSteadyWindow=true', () => {
    // 双堡需 1300 石，设金上限在 castleReach 后的显式建堡/收尾步骤间触顶（isSteadyObserving() 已 true 但 allStepsDone 仍 false）
    const dualProbe = planCustomBuild(
      ctx,
      makeGoal({
        civ: 'Bengalis',
        milestoneBuildings: [{ buildingId: 82, count: 2 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: 8800, stone: 1750 } },
      }),
    );
    expect(dualProbe.timeline).not.toBeNull();
    const castleReachAt = dualProbe.timeline!.ageUps.find((a) => a.age === 'castle')!.reachAt;
    const lastStepDoneAt = dualProbe.timeline!.steps.at(-1)!.doneAt;
    expect(lastStepDoneAt).toBeGreaterThan(castleReachAt);
    // 选一个位于显式步骤内（< 末步开始已采石量）的石上限，验证触顶精确落步标且 depletedInSteadyWindow === false
    const dualCastleStepDeplete = planCustomBuild(
      ctx,
      makeGoal({
        civ: 'Bengalis',
        milestoneBuildings: [{ buildingId: 82, count: 2 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: 8800, stone: 900 } },
      }),
    );
    const st = dualCastleStepDeplete.timeline!.mineralExtraction!.stone;
    expect(st.minedGross).toBeGreaterThan(900);
    expect(st.firstDepletedAt).not.toBeNull();
    expect(st.firstDepletedStep).not.toBeNull();
    expect(st.depletedInSteadyWindow).toBe(false);

    // 验证抵达城堡之后、全部步骤完成之前（castleReach < t < lastStepDone）显式步骤内触顶也不误标成 steadyTail
    const singleProbe = planCustomBuild(
      ctx,
      makeGoal({
        civ: 'Bengalis',
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: 8800, stone: 1750 } },
      }),
    );
    expect(singleProbe.status).toBe('feasible');
    const castleReach = singleProbe.timeline!.ageUps.find((a) => a.age === 'castle')!.reachAt;
    const castleStepIdx = singleProbe.timeline!.steps.findIndex((s) => s.startAt >= castleReach - 1e-6);
    const goldAtCastleReach = singleProbe.timeline!.mineralExtraction!.gold.grossByStep[castleStepIdx]!;
    const lastStepGross = singleProbe.timeline!.mineralExtraction!.gold.grossByStep.at(-1)!;
    const endGross = singleProbe.timeline!.mineralExtraction!.gold.minedGross;
    // 在 castleReach 之后但全部步骤结束之前触顶（若步骤间有增量，设 midStepCap）
    if (lastStepGross > goldAtCastleReach + 10) {
      const midStepCap = Math.round((goldAtCastleReach + lastStepGross) / 2);
      const midStepPlan = planCustomBuild(
        ctx,
        makeGoal({
          civ: 'Bengalis',
          simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
          mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: midStepCap, stone: 1750 } },
        }),
      );
      const gMid = midStepPlan.timeline!.mineralExtraction!.gold;
      expect(gMid.firstDepletedAt).toBeGreaterThanOrEqual(castleReach - 0.1);
      expect(gMid.firstDepletedStep).not.toBeNull();
      expect(gMid.depletedInSteadyWindow).toBe(false);
    }

    // 验证纯稳态尾段触顶：把金矿上限设为「终点前少量余量」确保在全部步骤（含末步建堡）完工后的纯稳态观察尾段触顶
    expect(endGross).toBeGreaterThan(lastStepGross + 40);
    const tailCap = Math.floor(endGross - 20);
    const tailPlan = planCustomBuild(
      ctx,
      makeGoal({
        civ: 'Bengalis',
        simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arena, 'typical') },
        mapContext: { mapId: 'arena', tier: 'typical', mineCaps: { gold: tailCap, stone: 1750 } },
      }),
    );
    const gTail = tailPlan.timeline!.mineralExtraction!.gold;
    expect(gTail.firstDepletedAt).not.toBeNull();
    expect(gTail.firstDepletedAt!).toBeGreaterThanOrEqual(singleProbe.timeline!.steps.at(-1)!.doneAt);
    expect(gTail.firstDepletedStep).toBeNull();
    expect(gTail.depletedInSteadyWindow).toBe(true);
  });

  it('AC3：四态边界（<80% / =80% / 99.9% / =100% / >100% / cap=null）与 +60 分钟稳态外推及玛雅/马里毛耗分离', () => {
    const mkTrack = (minedGross: number, cap: number | null, firstDepletedAt: number | null = null): MineralExtractionTrack => ({
      minedGross,
      minedNet: minedGross,
      cap,
      firstDepletedAt,
      firstDepletedStep: firstDepletedAt !== null ? 5 : null,
      depletedInSteadyWindow: false,
      grossByStep: [],
    });

    expect(evaluateMineResource({ resource: 'stone', track: mkTrack(1399, 1750), allowExtrapolation: false }).status).toBe('safe');
    expect(evaluateMineResource({ resource: 'stone', track: mkTrack(1400, 1750), allowExtrapolation: false }).status).toBe('approaching');
    expect(evaluateMineResource({ resource: 'stone', track: mkTrack(1748, 1750), allowExtrapolation: false }).status).toBe('approaching');

    const exact100 = evaluateMineResource({ resource: 'stone', track: mkTrack(1750, 1750, 1000), allowExtrapolation: false });
    expect(exact100.status).toBe('depleted');
    expect(exact100.deficit).toBe(0);
    expect(exact100.depletedAt).toBe(1000);

    const over100 = evaluateMineResource({ resource: 'stone', track: mkTrack(1950, 1750, 1000), allowExtrapolation: false });
    expect(over100.status).toBe('depleted');
    expect(over100.deficit).toBe(200);

    const noCap = evaluateMineResource({ resource: 'gold', track: mkTrack(600, null), allowExtrapolation: true });
    expect(noCap.status).toBe('insufficient_evidence');
    expect(noCap.ratio).toBeNull();
    expect(noCap.extrapolation).toBeNull();

    // 稳态外推：0 矿工 / <=60m / >60m
    const zeroMiners = evaluateMineResource({
      resource: 'gold',
      track: mkTrack(600, 8800),
      allowExtrapolation: true,
      observationEndAt: 1200,
      landingMiners: 0,
      grossDrainPerVilPerMin: 16.5,
    });
    expect(zeroMiners.extrapolation?.kind).toBe('no_miners');

    const within60 = evaluateMineResource({
      resource: 'gold',
      track: mkTrack(680, 8800),
      allowExtrapolation: true,
      observationEndAt: 1272.4,
      landingMiners: 13,
      grossDrainPerVilPerMin: 16.52,
    });
    expect(within60.extrapolation?.kind).toBe('depletes_within_60m');
    if (within60.extrapolation?.kind === 'depletes_within_60m') {
      expect(within60.extrapolation.sustainableMinutes).toBeCloseTo(37.8, 0);
      expect(within60.extrapolation.estimatedDepletedAt).toBeGreaterThan(3500);
    }

    const beyond60 = evaluateMineResource({
      resource: 'gold',
      track: mkTrack(800, 8800),
      allowExtrapolation: true,
      observationEndAt: 1200,
      landingMiners: 1,
      grossDrainPerVilPerMin: 16.52,
    });
    expect(beyond60.extrapolation?.kind).toBe('safe_beyond_60m');
    if (beyond60.extrapolation?.kind === 'safe_beyond_60m') {
      expect(beyond60.extrapolation.remainingAfter60m).toBeCloseTo(7008.8, 0);
    }

    // 稳态矿源毛耗速率分离：玛雅 < 通用，马里毛耗 = 通用、净入 > 通用
    const gGen = validateCustomBuildGoal(
      ctx,
      makeGoal({ civ: 'Generic', milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] }),
    );
    const gMay = validateCustomBuildGoal(
      ctx,
      makeGoal({ civ: 'Mayans', milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] }),
    );
    const gMal = validateCustomBuildGoal(
      ctx,
      makeGoal({ civ: 'Malians', milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] }),
    );
    expect(gGen.ok && gMay.ok && gMal.ok).toBe(true);
    if (gGen.ok && gMay.ok && gMal.ok) {
      const sGen = computeSteadyState(ctx, gGen.normalized, ECO);
      const sMay = computeSteadyState(ctx, gMay.normalized, ECO);
      const sMal = computeSteadyState(ctx, gMal.normalized, ECO);
      expect(sGen.mineGrossDrainPerVilPerMin!.gold / sMay.mineGrossDrainPerVilPerMin!.gold).toBeCloseTo(1.15, 2);
      expect(sMal.mineGrossDrainPerVilPerMin!.gold).toBeCloseTo(sGen.mineGrossDrainPerVilPerMin!.gold, 2);
      expect(sMal.incomePerVilPerMin.gold / sMal.mineGrossDrainPerVilPerMin!.gold).toBeCloseTo(1.1, 2);
    }

    // Tracker 边界核验
    const tracker = createMineExtractionTracker({ gold: 100, stone: null }, 2);
    tracker.record('gold', 60, 60, 10, 0, false);
    tracker.snapshotStep(0);
    tracker.record('gold', 50, 50, 20, 1, false);
    tracker.snapshotStep(1);
    const report = evaluateBuildMineDepletion({
      mapId: 'arena',
      mapName: '竞技场',
      extraction: tracker.finish(),
      allowExtrapolation: false,
    });
    expect(report.gold.status).toBe('depleted');
    expect(report.gold.deficit).toBe(10);
    expect(report.gold.depletedAt).toBe(20);
    expect(report.gold.depletedStep).toBe(1);
    expect(report.stone.status).toBe('insufficient_evidence');
  });

  it('AC5（R1 P1-4）：validateGoal 在 hasWater=false 时拒绝船坞 45 / 海港 1189 与全部船坞海军单位，通用陆图不变', () => {
    const dockBld = validateCustomBuildGoal(
      ctx,
      makeGoal({
        civ: 'Malay',
        targetAge: 3,
        milestoneBuildings: [{ buildingId: 45, count: 1 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        mapContext: { mapId: 'arena', tier: 'typical' },
      }),
    );
    expect(dockBld.ok).toBe(false);
    if (!dockBld.ok) expect(dockBld.errors.some((e) => e.code === 'unavailable_building')).toBe(true);

    const harborBld = validateCustomBuildGoal(
      ctx,
      makeGoal({
        civ: 'Malay',
        targetAge: 3,
        milestoneBuildings: [{ buildingId: 1189, count: 1 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        mapContext: { mapId: 'arena', tier: 'typical' },
      }),
    );
    expect(harborBld.ok).toBe(false);

    // 船坞海军（箭船 539、龙头战舰 250、渔船 13）
    for (const [civ, unitId] of [
      ['Generic', 539],
      ['Vikings', 250],
      ['Generic', 13],
    ] as const) {
      const naval = validateCustomBuildGoal(
        ctx,
        makeGoal({
          civ,
          targetAge: 3,
          milestoneBuildings: [],
          steadyProduction: [
            { unitId: 83, buildingId: 109, count: 1 },
            { unitId, buildingId: 45, count: 1 },
          ],
          mapContext: { mapId: 'arena', tier: 'typical' },
        }),
      );
      expect(naval.ok, `${civ}:${unitId}`).toBe(false);
      if (!naval.ok) expect(naval.errors.some((e) => e.code === 'unavailable_unit')).toBe(true);
    }

    // 未建模地图 mapContext 报错 invalid_sim_params
    const badMap = validateCustomBuildGoal(
      ctx,
      makeGoal({
        civ: 'Generic',
        milestoneBuildings: [],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        mapContext: { mapId: 'black-forest' },
      }),
    );
    expect(badMap.ok).toBe(false);
    if (!badMap.ok) expect(badMap.errors.some((e) => e.code === 'invalid_sim_params')).toBe(true);
  });
});
