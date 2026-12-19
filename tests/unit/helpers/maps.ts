import { getMapPhysicalModel } from '../../../src/data/mapModels';
import type {
  DistanceQuantileSummary,
  DistanceTier,
  MapMatchSize,
  MapPhysicalModel,
  MapRatioSummary,
  Provenance,
} from '../../../src/domain/mapModelTypes';

export const MAP_SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
export const TEAM_SIZES: readonly MapMatchSize[] = ['2v2', '3v3', '4v4'];
export const MAP_TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];
export const PLAYERS_PER_MATCH: Readonly<Record<MapMatchSize, number>> = { '1v1': 2, '2v2': 4, '3v3': 6, '4v4': 8 };

export const qSummary = (min: number, p10: number, p50: number, p90: number, max: number): DistanceQuantileSummary => ({
  min,
  p10,
  p50,
  p90,
  max,
});

export const ratioSummary = (count: number, total: number): MapRatioSummary => ({
  count,
  total,
  ratio: Math.round((count / total) * 1000) / 1000,
});

export const seedProv = (summary = 'DE 188329 30 局官方录像实测统计。', unit = 'tiles'): Provenance => ({
  kind: 'seed_measured',
  version: 'DE Update 188329',
  sourceRef: 'official-replays-30',
  unit,
  conditions: '标准排位设置',
  summary,
});

export const makeUnkDist = (reason: string) => ({
  status: 'unknown' as const,
  range: null,
  unit: 'tiles' as const,
  reason,
  provenance: {
    kind: 'unknown' as const,
    version: 'DE Update 188329',
    sourceRef: 'unmeasured',
    unit: 'tiles',
    conditions: '夹具',
    summary: reason,
  },
});

export function makeCalibratedMetric(
  mapId: string,
  range = { min: 10, typical: 12, max: 14 },
  quant = qSummary(9, 10, 12, 14, 16),
) {
  const detour = qSummary(1.0, 1.04, 1.12, 1.24, 1.35);
  return {
    status: 'known' as const,
    range,
    unit: 'tiles' as const,
    measurementBasis: 'walkable_path_bfs' as const,
    detourRatio: detour,
    walkableCompanion: { range, quantiles: quant, detourRatio: detour, algorithm: 'weighted_8dir_no_squeeze' as const, provenance: seedProv() },
    samples: {
      version: 'DE Update 188329',
      matchIds: [] as string[],
      manifestMapId: mapId,
      sampleMatchCount: 30,
      observedCount: 60,
      isMultiSeedCalibrated: true,
      measurementNoteZh: '30 局 60 出生位可通行寻路分位。',
      directions: [],
      quantiles: quant,
      manifestSummary: {
        build: 188329,
        leaderboardSources: ['rm_1v1'],
        ratingBands: ['1200-1400', '1400-1600'],
        analyzedAt: '2026-12-07',
        revealMapModes: ['normal' as const],
        noteZh: '按图独立清单留痕。',
      },
    },
    provenance: seedProv(),
  };
}

export function clearAllDistances(reason: string): MapPhysicalModel['distances'] {
  const u = makeUnkDist(reason);
  return {
    mainGoldToWallTiles: u, mainStoneToWallTiles: u, tcToFrontWallTiles: u, tcToOwnGateTiles: u,
    ownGateToEnemyGateTiles: u, ownGateToEnemyGateOnlyTiles: u, ownTcToEnemyWallTiles: u,
    forwardWorkshopToEnemyWallTiles: u, ownGateToRelicNearestTiles: u, ownGateToRelicMedianTiles: u,
    ownGateToRelicFarthestTiles: u, siteGoldFromTcTiles: u, siteStoneFromTcTiles: u,
    siteWoodFromTcTiles: u, siteBerriesFromTcTiles: u, siteBoarFromTcTiles: u,
  };
}

export function makeBf1v1Fixture(mode: 'stateA' | 'stateB' | 'stateC'): MapPhysicalModel {
  const base = structuredClone(getMapPhysicalModel('black-forest', '1v1')!);
  if (mode === 'stateC') {
    delete base.spatialRoutes;
    delete base.roleSiteDistances;
    delete base.goldExposureStats;
    delete base.elevationProfile;
    delete base.chokepointProfile;
    delete base.goldPositionSamples;
    base.distances = clearAllDistances('0 局实测静态占位');
    return base;
  }
  const bf4 = structuredClone(getMapPhysicalModel('black-forest', '4v4')!);
  const isCal = mode === 'stateA';
  const n = isCal ? 32 : 14;
  const obs = n * 2;
  const reveal = isCal ? { normalMatchCount: 10, exploredMatchCount: 22 } : { normalMatchCount: 5, exploredMatchCount: 9 };
  const prov = (unit: string): Provenance =>
    isCal
      ? { kind: 'seed_measured', version: 'DE Update 188329', sourceRef: `DE 188329 bf 1v1 N=${n}`, unit, conditions: '1v1 校准夹具', summary: '1v1 校准夹具。' }
      : { kind: 'modeled_estimate', version: 'DE Update 188329', sourceRef: `DE 188329 bf 1v1 N=${n}`, unit, conditions: '1v1 小样本夹具', summary: '1v1 小样本夹具。', assumptions: ['同版标准 2 人局未满 30 局，区间按最小 / 中位 / 最大呈现。'] };
  const qBand = (q: DistanceQuantileSummary) => (isCal ? { min: q.p10, typical: q.p50, max: q.p90 } : { min: q.min, typical: q.p50, max: q.max });
  const mk = (stQ: DistanceQuantileSummary, wkQ: DistanceQuantileSummary, fromZh: string, toZh: string) => ({
    status: 'known' as const,
    range: qBand(stQ),
    unit: 'tiles' as const,
    fromZh,
    toZh,
    measurementBasis: 'straight_line_lower_bound' as const,
    samples: {
      version: 'DE Update 188329', matchIds: [] as string[], manifestMapId: 'black-forest', sampleMatchCount: n, observedCount: obs,
      isMultiSeedCalibrated: isCal, measurementNoteZh: `黑森林 1v1 ${n} 局夹具`, directions: [] as never[], quantiles: stQ,
      manifestSummary: { build: 188329, leaderboardSources: ['unranked'], analyzedAt: '2026-12-08', revealMapModes: ['normal', 'explored'] as ('normal' | 'explored')[] },
    },
    provenance: prov('tiles'),
    walkableCompanion: { range: qBand(wkQ), quantiles: wkQ, algorithm: 'weighted_8dir_no_squeeze' as const, detourRatio: qSummary(1.02, 1.05, 1.12, 1.24, 1.35), provenance: prov('tiles') },
  });
  base.spatialRoutes = [
    { routeId: 'solo_to_enemy_choke', fromRole: 'solo', toRole: 'solo', relationKind: 'direct_enemy', endpointKind: 'choke_corridor', labelZh: '单人位至敌方城镇中心（林道隘口）', metric: mk(qSummary(52, 58, 66, 74, 82), qSummary(58, 65, 76, 88, 98), '己方城镇中心边缘', '敌方城镇中心边缘') },
    { routeId: 'solo_to_relic_nearest', fromRole: 'solo', toRole: 'relic', relationKind: 'relic', endpointKind: 'relic', labelZh: '单人位至最近圣物', metric: mk(qSummary(18, 21, 26, 31, 35), qSummary(19, 22, 28, 34, 39), '己方城镇中心边缘', '最近圣物') },
    { routeId: 'solo_to_relic_farthest', fromRole: 'solo', toRole: 'relic', relationKind: 'relic', endpointKind: 'relic', labelZh: '单人位至最远圣物', metric: mk(qSummary(60, 68, 78, 88, 96), qSummary(66, 76, 90, 104, 118), '己方城镇中心边缘', '最远圣物') },
  ];
  base.distances.siteGoldFromTcTiles = mk(qSummary(6, 7, 8, 9, 11), qSummary(6.2, 7.2, 8.3, 9.4, 11.5), '己方城镇中心边缘', '主金矿簇边缘');
  const { allyFlankPocketConnectedRatio: _c, ...cpBase } = structuredClone(bf4.chokepointProfile!);
  void _c;
  base.chokepointProfile = { ...cpBase, sampleMatchCount: n, observedCount: n, isMultiSeedCalibrated: isCal, revealMapBreakdown: reveal, provenance: prov('tiles') };
  const { roleBreakdown: _g, ...geBase } = structuredClone(bf4.goldExposureStats!);
  void _g;
  const sideCnt = Math.floor(n / 2);
  base.goldExposureStats = {
    ...geBase, sampleMatchCount: n, observedCount: obs, totalSpawns: obs, forwardCount: n, backCount: n, forwardRatio: 0.5,
    sectorCounts: { forward: n, side: sideCnt, back: n - sideCnt },
    sectorRatios: { forward: Number((n / obs).toFixed(3)), side: Number((sideCnt / obs).toFixed(3)), back: Number(((n - sideCnt) / obs).toFixed(3)) },
    isMultiSeedCalibrated: isCal, provenance: prov('ratio'),
  };
  const { roleBreakdown: _e, ...elBase } = structuredClone(bf4.elevationProfile!);
  void _e;
  base.elevationProfile = {
    ...elBase, sampleMatchCount: n, observedCount: obs, isMultiSeedCalibrated: isCal, provenance: prov('tiles'),
    mainGoldElevationContrast: { higherCount: 2, flatCount: obs - 4, lowerCount: 2, totalSpawns: obs, higherRatio: Number((2 / obs).toFixed(3)), flatRatio: Number(((obs - 4) / obs).toFixed(3)), lowerRatio: Number((2 / obs).toFixed(3)) },
  };
  return base;
}

export function htmlText(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
