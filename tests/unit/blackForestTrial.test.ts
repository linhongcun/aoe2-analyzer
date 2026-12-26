import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { trees } from './helpers';
import { evaluateBlackForestChoke, resolveDarkAgeVillagerSpeed, validateBlackForestTrialGoal } from '../../src/domain/blackForestTrial';
import { extractMapGoldRelocateDefaults } from '../../src/domain/buildHarassment';
import {
  extractMapGoldRelocateDistances,
  extractMapSiteDistances,
  isSandboxEconomyMapModel,
  isSandboxFullPlanMapModel,
  resolveMapSiteDistancesWithBasis,
} from '../../src/domain/buildMapEnv';
import { validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { DEFAULT_CUSTOM_BUILD_DRAFT, type CustomBuildDraft } from '../../src/features/builds/custom/customBuildCodec';
import { goalFromDraft, planDraft, targetAgeTiming } from '../../src/features/builds/custom/plannerAdapter';
import { supportsMapHerdChoice } from '../../src/features/builds/custom/customBuildHerdCodec';

const ctx = { core: CORE, trees, eco: ECO };
const bf1v1 = getMapPhysicalModel('black-forest', '1v1')!;

function makeBfGoal(overrides: Partial<CustomBuildGoal> = {}): CustomBuildGoal {
  return {
    schemaVersion: 1,
    civ: 'Franks',
    targetAge: 3,
    milestoneBuildings: [],
    steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    techs: { loom: 'dark', ecoTechs: [202] },
    mapFood: { sheep: 8, boar: 2, berries: 6, deerCount: 0 },
    simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true },
    overrides: {},
    mapContext: { mapId: 'black-forest', tier: 'typical', hasWater: true },
    ...overrides,
  };
}

describe('黑森林 1v1 林道约束、可走站距与夹具注入反例（DE 188329）', () => {
  it('模型谓词与牲畜开关隔离：黑森林属经济试算图而非完整策略图', () => {
    expect(isSandboxFullPlanMapModel(bf1v1)).toBe(false);
    expect(isSandboxEconomyMapModel(bf1v1)).toBe(true);
    expect(supportsMapHerdChoice('black-forest')).toBe(true);
    expect(supportsMapHerdChoice('nomad')).toBe(false);
  });

  it('DE 188329 solo_to_enemy_choke 三档正例：动态核对实模可走/直线/单调性与法兰克/柏柏尔移速', () => {
    expect(resolveDarkAgeVillagerSpeed('Franks', ECO)).toBeCloseTo(0.8, 6);
    expect(resolveDarkAgeVillagerSpeed('Berbers', ECO)).toBeCloseTo(0.84, 6);

    const route = bf1v1.spatialRoutes!.find((r) => r.routeId === 'solo_to_enemy_choke')!;
    expect(route.metric.status).toBe('known');
    const wk = route.metric.status === 'known' ? route.metric.walkableCompanion!.range : null;
    const st = route.metric.status === 'known' ? route.metric.range : null;
    expect(wk && st).toBeTruthy();

    const walkSecs: number[] = [];
    for (const tier of ['min', 'typical', 'max'] as const) {
      const franksChoke = evaluateBlackForestChoke(bf1v1, 'Franks', ECO, tier);
      expect(franksChoke.kind, tier).toBe('ok');
      if (franksChoke.kind === 'ok') {
        expect(franksChoke.tier).toBe(tier);
        expect(franksChoke.canUseMultiSeedTiers).toBe(true);
        expect(franksChoke.walkableTiles).toBeCloseTo(wk![tier], 2);
        expect(franksChoke.straightLowerBoundTiles).toBeCloseTo(st![tier], 2);
        expect(franksChoke.detourRatio).toBeCloseTo(wk![tier] / st![tier], 3);
        expect(franksChoke.villagerSpeedTilesPerSec).toBeCloseTo(0.8, 6);
        expect(franksChoke.singleVillagerWalkSec).toBeCloseTo(wk![tier] / 0.8, 4);
        expect(franksChoke.assumptionZh).toContain('林道连通');
        walkSecs.push(franksChoke.singleVillagerWalkSec);
      }
    }
    expect(walkSecs[0]! <= walkSecs[1]! && walkSecs[1]! <= walkSecs[2]!).toBe(true);

    const berbersChoke = evaluateBlackForestChoke(bf1v1, 'Berbers', ECO, 'typical');
    expect(berbersChoke.kind).toBe('ok');
    if (berbersChoke.kind === 'ok') {
      expect(berbersChoke.villagerSpeedTilesPerSec).toBeCloseTo(0.84, 6);
      expect(berbersChoke.singleVillagerWalkSec).toBeCloseTo(wk!.typical / 0.84, 4);
    }
  });

  it('可走站距严格取 walkableCompanion[tier] 零二次绕行，转矿不误标石墙外且零 RMS 回落', () => {
    const d = bf1v1.distances;
    for (const tier of ['min', 'typical', 'max'] as const) {
      const expected = {
        wood: d.siteWoodFromTcTiles.status === 'known' ? d.siteWoodFromTcTiles.walkableCompanion!.range[tier] : undefined,
        berries: d.siteBerriesFromTcTiles.status === 'known' ? d.siteBerriesFromTcTiles.walkableCompanion!.range[tier] : undefined,
        gold: d.siteGoldFromTcTiles.status === 'known' ? d.siteGoldFromTcTiles.walkableCompanion!.range[tier] : undefined,
        stone: d.siteStoneFromTcTiles.status === 'known' ? d.siteStoneFromTcTiles.walkableCompanion!.range[tier] : undefined,
        boar: d.siteBoarFromTcTiles.status === 'known' ? d.siteBoarFromTcTiles.walkableCompanion!.range[tier] : undefined,
      };
      const withBasis = resolveMapSiteDistancesWithBasis(bf1v1, tier);
      expect(withBasis.basis).toBe('walkable_path_bfs');
      expect(withBasis.distances).toEqual(expected);
      expect(extractMapSiteDistances(bf1v1, tier)).toEqual(expected);

      const goldReloc = extractMapGoldRelocateDistances(bf1v1, tier);
      const secGold = d.secondaryGoldFromTcTiles;
      const mgToSec = d.mainGoldToSecondaryGoldTiles;
      expect(goldReloc).toMatchObject({
        secondarySourceBasis: 'walkable_path_bfs',
        relocateSourceBasis: 'walkable_path_bfs',
        secondaryGoldFromTcTiles: secGold?.status === 'known' ? secGold.walkableCompanion!.range[tier] : null,
        mainGoldToSecondaryGoldTiles: mgToSec?.status === 'known' ? mgToSec.walkableCompanion!.range[tier] : null,
        thirdGoldIsOutsideWall: false,
      });
    }

    const defaults = extractMapGoldRelocateDefaults(bf1v1, 'typical');
    expect(defaults).toBeDefined();
    expect(defaults!.thirdGoldIsOutsideWall).toBe(false);
  });

  it('反例夹具 1：移除 walkableCompanion -> missing_corridor 停止报时且转矿默认不滑入 RMS 半径', () => {
    const noWalk: MapPhysicalModel = structuredClone(bf1v1);
    const route = noWalk.spatialRoutes?.find((r) => r.routeId === 'solo_to_enemy_choke');
    expect(route).toBeDefined();
    if (route && route.metric.status === 'known') {
      delete route.metric.walkableCompanion;
    }
    if (noWalk.distances.secondaryGoldFromTcTiles?.status === 'known') {
      delete noWalk.distances.secondaryGoldFromTcTiles.walkableCompanion;
    }
    if (noWalk.distances.mainGoldToSecondaryGoldTiles?.status === 'known') {
      delete noWalk.distances.mainGoldToSecondaryGoldTiles.walkableCompanion;
    }

    const origStraight = bf1v1.spatialRoutes?.find((r) => r.routeId === 'solo_to_enemy_choke')?.metric;
    const expectedStraight = origStraight?.status === 'known' ? origStraight.range.typical : 0;
    const res = evaluateBlackForestChoke(noWalk, 'Franks', ECO);
    expect(res.kind).toBe('missing_corridor');
    if (res.kind !== 'ok') {
      expect(res.singleVillagerWalkSec).toBeNull();
      expect(res.straightLowerBoundTiles).toBeCloseTo(expectedStraight, 2);
      expect(res.headlineZh).toBe('缺少可走林道记录');
      expect(res.badgeZh).toBe('暂不报时');
      expect(res.detailZh).toContain('直线下界');
      expect(res.detailZh).toContain('不能用来报时');
    }

    const reloc = extractMapGoldRelocateDistances(noWalk, 'typical');
    expect(reloc?.secondaryGoldFromTcTiles).toBeNull();
    expect(reloc?.secondarySourceBasis).toBeNull();
    expect(reloc?.mainGoldToSecondaryGoldTiles).toBeNull();
    expect(extractMapGoldRelocateDefaults(noWalk, 'typical')).toBeUndefined();
  });

  it('反例夹具 2：设 channelCount.p50 = 0 -> disconnected_choke 停止报时', () => {
    const blocked: MapPhysicalModel = structuredClone(bf1v1);
    if (blocked.chokepointProfile) {
      blocked.chokepointProfile = {
        ...blocked.chokepointProfile,
        channelCount: { min: 0, p10: 0, p50: 0, p90: 0, max: 0 },
      };
    }

    const res = evaluateBlackForestChoke(blocked, 'Franks', ECO);
    expect(res.kind).toBe('disconnected_choke');
    if (res.kind !== 'ok') {
      expect(res.singleVillagerWalkSec).toBeNull();
      expect(res.headlineZh).toBe('隘口未连通两端');
      expect(res.badgeZh).toBe('暂不报时');
    }
  });

  it('反例夹具 3：移除主金可走距 + 城堡/织布目标 -> 经 mapModelOverride 返回 black_forest_unreachable_resource 含 focusAnchor', () => {
    const noGold: MapPhysicalModel = structuredClone(bf1v1);
    if (noGold.distances.siteGoldFromTcTiles.status === 'known') {
      delete noGold.distances.siteGoldFromTcTiles.walkableCompanion;
    }

    const checked = validateCustomBuildGoal({ ...ctx, mapModelOverride: noGold }, makeBfGoal({ targetAge: 3 }));
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      const err = checked.errors.find((e) => e.code === 'black_forest_unreachable_resource');
      expect(err).toBeDefined();
      expect(err!.headlineZh).toBe('所需金矿不可达');
      expect(err!.focusAnchor).toEqual({ section: 'targetAge' });
    }

    // 仅采石缺口（拍城堡但无可达石矿）
    const noStone: MapPhysicalModel = structuredClone(bf1v1);
    if (noStone.distances.siteStoneFromTcTiles.status === 'known') {
      delete noStone.distances.siteStoneFromTcTiles.walkableCompanion;
    }
    const stoneErrs = validateBlackForestTrialGoal(
      ctx,
      makeBfGoal({ targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }] }),
      noStone,
      ECO,
    );
    expect(stoneErrs.some((e) => e.code === 'black_forest_unreachable_resource' && e.headlineZh === '所需石矿不可达')).toBe(true);
  });

  it('反例夹具 4：家池为 0 或缺失时阻断船坞/渔船目标（不补 0/2），实模有家池时放行', () => {
    const pondCount = bf1v1.chokepointProfile?.homePondPresenceRatio?.count ?? 0;
    if (pondCount > 0) {
      const realDock = validateCustomBuildGoal(ctx, makeBfGoal({ targetAge: 2, milestoneBuildings: [{ buildingId: 45, count: 1 }] }));
      expect(realDock.ok).toBe(true);
    }

    const zeroPond: MapPhysicalModel = structuredClone(bf1v1);
    zeroPond.chokepointProfile = { ...zeroPond.chokepointProfile!, homePondPresenceRatio: { count: 0, total: 64, ratio: 0 } };
    const dockChecked = validateCustomBuildGoal(
      { ...ctx, mapModelOverride: zeroPond },
      makeBfGoal({ targetAge: 2, milestoneBuildings: [{ buildingId: 45, count: 1 }] }),
    );
    expect(dockChecked.ok).toBe(false);
    if (!dockChecked.ok) {
      const err = dockChecked.errors.find((e) => e.code === 'black_forest_unverified_water');
      expect(err).toBeDefined();
      expect(err!.headlineZh).toBe('水域条件未确认');
      expect(err!.messageZh).toContain('样本中未观察到家池');
      expect(err!.focusAnchor).toEqual({ section: 'buildings', rowIndex: 0, entityId: 45 });
    }

    const missingPond: MapPhysicalModel = structuredClone(bf1v1);
    const { homePondPresenceRatio: _omitPond, ...restChoke } = missingPond.chokepointProfile!;
    void _omitPond;
    missingPond.chokepointProfile = restChoke as unknown as MapPhysicalModel['chokepointProfile'];
    const fishChecked = validateCustomBuildGoal(
      { ...ctx, mapModelOverride: missingPond },
      makeBfGoal({
        targetAge: 2,
        steadyProduction: [
          { unitId: 83, buildingId: 109, count: 1 },
          { unitId: 13, buildingId: 45, count: 1 },
        ],
      }),
    );
    expect(fishChecked.ok).toBe(false);
    if (!fishChecked.ok) {
      const err = fishChecked.errors.find((e) => e.code === 'black_forest_unverified_water');
      expect(err).toBeDefined();
      expect(err!.headlineZh).toBe('水域条件未确认');
      expect(err!.messageZh).toContain('家池记录不完整');
      expect(err!.focusAnchor).toEqual({ section: 'production', rowIndex: 1, entityId: 13 });
    }
  });

  it('P1-1：goalFromDraft 与 planDraft 贯通黑森林三档（站距、转矿与求解哈希互异，小样本降级 typical）', () => {
    const baseDraft: CustomBuildDraft = { ...DEFAULT_CUSTOM_BUILD_DRAFT, mapId: 'black-forest', herd: 'cow' };
    const seenHashes = new Set<string>();
    const reachByTier: Record<string, number | undefined> = {};
    const firstUnitByTier: Record<string, number | undefined> = {};
    const goldByTier: Record<string, number | undefined> = {};

    for (const tier of ['min', 'typical', 'max'] as const) {
      const draft: CustomBuildDraft = { ...baseDraft, tier };
      const goal = goalFromDraft(draft, bf1v1);
      expect(goal.mapContext?.tier, tier).toBe(tier);
      goldByTier[tier] = goal.simParams?.siteDistances?.gold;
      expect(goal.simParams?.harassmentMapGoldDefaults).toEqual(extractMapGoldRelocateDefaults(bf1v1, tier));

      const res = planDraft({ ...ctx, mapModelOverride: bf1v1 }, draft);
      expect(res.status, tier).toBe('feasible');
      seenHashes.add(JSON.stringify(res));
      reachByTier[tier] = targetAgeTiming(res).at ?? undefined;
      firstUnitByTier[tier] = res.milestones?.firstUnitDoneAt ?? undefined;
    }

    expect(seenHashes.size).toBe(3);
    expect(goldByTier.min).toBeCloseTo(7.66, 2);
    expect(goldByTier.typical).toBeCloseTo(8.24, 2);
    expect(goldByTier.max).toBeCloseTo(9.24, 2);
    expect(reachByTier.min).toBeCloseTo(1065.5, 1);
    expect(reachByTier.typical).toBeCloseTo(1029.5, 1);
    expect(reachByTier.max).toBeCloseTo(1040.4, 1);
    expect(firstUnitByTier.min).toBeCloseTo(1090.5, 1);
    expect(firstUnitByTier.typical).toBeCloseTo(1054.5, 1);
    expect(firstUnitByTier.max).toBeCloseTo(1065.4, 1);

    // 小样本（整档未满多局校准）仍自动降级 typical，不误放开三档
    const uncalibrated: MapPhysicalModel = structuredClone(bf1v1);
    for (const r of uncalibrated.spatialRoutes ?? []) {
      if (r.metric.status === 'known' && r.metric.samples) {
        r.metric.samples = { ...r.metric.samples, isMultiSeedCalibrated: false, sampleMatchCount: 1 };
      }
    }
    for (const metric of Object.values(uncalibrated.distances)) {
      if (metric?.status === 'known' && metric.samples) {
        metric.samples = { ...metric.samples, isMultiSeedCalibrated: false, sampleMatchCount: 1 };
      }
    }
    if (uncalibrated.goldExposureStats) uncalibrated.goldExposureStats = { ...uncalibrated.goldExposureStats, isMultiSeedCalibrated: false, sampleMatchCount: 1 };
    if (uncalibrated.elevationProfile) uncalibrated.elevationProfile = { ...uncalibrated.elevationProfile, isMultiSeedCalibrated: false, sampleMatchCount: 1 };
    if (uncalibrated.chokepointProfile) uncalibrated.chokepointProfile = { ...uncalibrated.chokepointProfile, isMultiSeedCalibrated: false, sampleMatchCount: 1 };
    const fallbackGoal = goalFromDraft({ ...baseDraft, tier: 'max' }, uncalibrated);
    expect(fallbackGoal.mapContext?.tier).toBe('typical');
    expect(fallbackGoal.simParams?.siteDistances?.gold).toBeCloseTo(8.24, 2);
  });
});
