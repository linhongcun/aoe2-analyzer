/** 跨页与四图共享的多局实测校准三态派生摘要与背金不可判定文案（零 React / CORE / ECO）。 */
import { getMapModelIndex, type MapReplayLeaderboard } from '../data/mapModelsIndex';
import type { DistanceMetric, DistanceTier, KnownDistanceMetric, MapDistanceReplaySampleGroup, MapMatchSize, MapPhysicalModel, MapReplayManifestSummary } from './mapModelTypes';

const MULTI_SEED_MIN_MATCHES = 30;
const DEFAULT_DATA_BUILD = 188329;
const VALID_LEADERBOARDS: ReadonlySet<string> = new Set(['rm_1v1', 'rm_team', 'unranked']);
const CORE_BF_SITE_KEYS = [
  'siteWoodFromTcTiles',
  'secondWoodFromTcTiles',
  'siteBerriesFromTcTiles',
  'siteBoarFromTcTiles',
  'siteGoldFromTcTiles',
  'secondaryGoldFromTcTiles',
  'mainGoldToSecondaryGoldTiles',
  'siteStoneFromTcTiles',
] as const;

export type MapCalibrationState = 'calibrated' | 'small_sample' | 'rms_only';
export type MapEvidenceIntegrity = 'ranked' | 'unranked_standard_2p' | 'unverified';
export interface RevealMapBreakdown { readonly normalMatchCount: number; readonly exploredMatchCount: number; }
export interface MapCalibrationSummary {
  readonly state: MapCalibrationState; readonly isMultiSeedCalibrated: boolean; readonly sampleMatchCount: number;
  readonly observedCount: number | null; readonly manifestMapId: string | null; readonly manifestSummary: MapReplayManifestSummary | null;
  readonly dataBuild: number; readonly scriptFile: string; readonly hasWalkableMetrics: boolean;
  readonly leaderboardSources: readonly MapReplayLeaderboard[] | null;
  readonly revealMapBreakdown: RevealMapBreakdown | null;
  readonly evidenceIntegrity: MapEvidenceIntegrity;
  readonly isFlagOffWithEnoughSamples: boolean;
  readonly canUseMultiSeedTiers: boolean;
  readonly hasVerifiedWalkableMedian: boolean;
}
interface SampleSourceStat { readonly matchCount: number; readonly observedCount: number | null; readonly calibrated: boolean; }

const isPositiveFinite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

export function narrowLeaderboardSources(raw: readonly string[] | null | undefined): readonly MapReplayLeaderboard[] | null {
  if (!raw || raw.length === 0) return null;
  const out: MapReplayLeaderboard[] = [];
  for (const s of raw) {
    if (!VALID_LEADERBOARDS.has(s)) return null;
    if (!out.includes(s as MapReplayLeaderboard)) out.push(s as MapReplayLeaderboard);
  }
  return out;
}

function normalizeRevealBreakdown(raw: { readonly normalMatchCount?: unknown; readonly exploredMatchCount?: unknown } | null | undefined): RevealMapBreakdown | null {
  if (!raw || !isNonNegInt(raw.normalMatchCount) || !isNonNegInt(raw.exploredMatchCount)) return null;
  return { normalMatchCount: raw.normalMatchCount, exploredMatchCount: raw.exploredMatchCount };
}

function deriveEvidenceIntegrity(
  isBf1v1: boolean,
  dataBuild: number,
  sampleMatchCount: number,
  leaderboards: readonly MapReplayLeaderboard[] | null,
  reveal: RevealMapBreakdown | null,
): MapEvidenceIntegrity {
  if (sampleMatchCount <= 0) return 'unverified';
  if (isBf1v1) {
    if (dataBuild !== DEFAULT_DATA_BUILD) return 'unverified';
    if (!reveal || reveal.normalMatchCount + reveal.exploredMatchCount !== sampleMatchCount) return 'unverified';
  }
  if (!leaderboards || leaderboards.length === 0) return 'unverified';
  if (leaderboards.length === 1 && leaderboards[0] === 'unranked') return 'unranked_standard_2p';
  if (leaderboards.every((lb) => lb === 'rm_1v1' || lb === 'rm_team')) return 'ranked';
  return 'unverified';
}

function hasVerifiedBfWalkableMedian(model: MapPhysicalModel): boolean {
  for (const route of model.spatialRoutes ?? []) {
    if (route.routeId === 'solo_to_enemy_choke' && route.metric.status === 'known' && isPositiveFinite(route.metric.walkableCompanion?.range.typical)) {
      return true;
    }
  }
  for (const key of CORE_BF_SITE_KEYS) {
    const metric = model.distances[key] as DistanceMetric | undefined;
    if (metric?.status === 'known' && isPositiveFinite(metric.walkableCompanion?.range.typical)) return true;
  }
  return false;
}

export function isMetricMultiSeedCalibrated(metric: DistanceMetric | undefined): metric is KnownDistanceMetric {
  if (!metric || metric.status !== 'known' || !metric.samples) return false;
  const matchCount = metric.samples.sampleMatchCount ?? metric.samples.matchIds.length;
  return metric.samples.isMultiSeedCalibrated === true && matchCount >= MULTI_SEED_MIN_MATCHES;
}

function readSampleGroupStat(samples: MapDistanceReplaySampleGroup): SampleSourceStat {
  const matchCount = samples.sampleMatchCount ?? samples.matchIds.length;
  return {
    matchCount,
    observedCount: samples.observedCount ?? (samples.directions.length > 0 ? samples.directions.length : null),
    calibrated: samples.isMultiSeedCalibrated === true && matchCount >= MULTI_SEED_MIN_MATCHES,
  };
}

export function resolveMapCalibrationSummary(model: MapPhysicalModel): MapCalibrationSummary {
  const stats: SampleSourceStat[] = [];
  const meta: { manifestMapId: string | null; manifestSummary: MapReplayManifestSummary | null; hasWalkableMetrics: boolean } = {
    manifestMapId: null, manifestSummary: null, hasWalkableMetrics: false,
  };

  const ingestMetric = (metric: DistanceMetric | undefined) => {
    if (!metric || metric.status !== 'known') return;
    if (metric.walkableCompanion) meta.hasWalkableMetrics = true;
    if (!metric.samples) return;
    stats.push(readSampleGroupStat(metric.samples));
    if (meta.manifestMapId === null && metric.samples.manifestMapId?.trim()) meta.manifestMapId = metric.samples.manifestMapId.trim();
    if (meta.manifestSummary === null && metric.samples.manifestSummary) meta.manifestSummary = metric.samples.manifestSummary;
  };

  for (const route of model.spatialRoutes ?? []) ingestMetric(route.metric);
  for (const metric of Object.values(model.distances) as (DistanceMetric | undefined)[]) ingestMetric(metric);
  for (const slice of Object.values(model.roleSiteDistances ?? {})) {
    for (const metric of Object.values(slice ?? {}) as (DistanceMetric | undefined)[]) {
      if (metric?.status === 'known' && metric.walkableCompanion) meta.hasWalkableMetrics = true;
    }
  }
  for (const prof of [model.goldExposureStats, model.elevationProfile, model.enclosureProfile, model.opennessProfile, model.chokepointProfile, model.nomadProfile]) {
    if (prof) stats.push({ matchCount: prof.sampleMatchCount, observedCount: prof.observedCount, calibrated: prof.isMultiSeedCalibrated === true && prof.sampleMatchCount >= MULTI_SEED_MIN_MATCHES });
  }

  let sampleMatchCount = 0, hasAnyCalibrated = false, observedCount: number | null = null;
  for (const st of stats) {
    if (st.matchCount > sampleMatchCount) sampleMatchCount = st.matchCount;
    if (st.calibrated) hasAnyCalibrated = true;
  }
  if (sampleMatchCount > 0) {
    for (const st of stats) {
      if (st.matchCount === sampleMatchCount && st.observedCount !== null && (observedCount === null || st.observedCount > observedCount)) observedCount = st.observedCount;
    }
  }
  const isMultiSeedCalibrated = sampleMatchCount >= MULTI_SEED_MIN_MATCHES && hasAnyCalibrated;
  const state: MapCalibrationState = isMultiSeedCalibrated ? 'calibrated' : sampleMatchCount > 0 ? 'small_sample' : 'rms_only';
  const dataBuild = meta.manifestSummary?.build ?? DEFAULT_DATA_BUILD;
  const isBf1v1 = model.mapId === 'black-forest' && model.matchSize === '1v1';
  const leaderboardSources = narrowLeaderboardSources(meta.manifestSummary?.leaderboardSources);
  const revealMapBreakdown = normalizeRevealBreakdown(model.chokepointProfile?.revealMapBreakdown);
  const evidenceIntegrity = deriveEvidenceIntegrity(isBf1v1, dataBuild, sampleMatchCount, leaderboardSources, revealMapBreakdown);
  const hasVerifiedWalkableMedian = isBf1v1 ? hasVerifiedBfWalkableMedian(model) : meta.hasWalkableMetrics;
  const base = model.rmsAnchor.scriptFile.split('/').pop()?.trim();
  return {
    state, isMultiSeedCalibrated, sampleMatchCount, observedCount, manifestMapId: meta.manifestMapId, manifestSummary: meta.manifestSummary,
    dataBuild, scriptFile: base || `${model.en}.rms`, hasWalkableMetrics: meta.hasWalkableMetrics,
    leaderboardSources, revealMapBreakdown, evidenceIntegrity,
    isFlagOffWithEnoughSamples: sampleMatchCount >= MULTI_SEED_MIN_MATCHES && !isMultiSeedCalibrated,
    canUseMultiSeedTiers: state === 'calibrated' && evidenceIntegrity !== 'unverified',
    hasVerifiedWalkableMedian,
  };
}

export function resolveMapCalibrationLightSummary(mapId: string, matchSize: MapMatchSize = '1v1'): MapCalibrationSummary | null {
  const idx = getMapModelIndex(mapId, matchSize);
  if (!idx) return null;
  const isBf1v1 = mapId === 'black-forest' && matchSize === '1v1';
  const revealMapBreakdown = normalizeRevealBreakdown(idx.revealMapBreakdown);
  const evidenceIntegrity = deriveEvidenceIntegrity(isBf1v1, idx.dataBuild, idx.sampleMatchCount, idx.leaderboardSources, revealMapBreakdown);
  return {
    state: idx.state,
    isMultiSeedCalibrated: idx.isMultiSeedCalibrated,
    sampleMatchCount: idx.sampleMatchCount,
    observedCount: null,
    manifestMapId: null,
    manifestSummary: null,
    dataBuild: idx.dataBuild,
    scriptFile: idx.scriptFile,
    hasWalkableMetrics: idx.hasWalkableMetrics,
    leaderboardSources: idx.leaderboardSources,
    revealMapBreakdown,
    evidenceIntegrity,
    isFlagOffWithEnoughSamples: idx.sampleMatchCount >= MULTI_SEED_MIN_MATCHES && !idx.isMultiSeedCalibrated,
    canUseMultiSeedTiers: idx.state === 'calibrated' && evidenceIntegrity !== 'unverified',
    hasVerifiedWalkableMedian: idx.sampleMatchCount > 0 && idx.hasWalkableMetrics,
  };
}

export function resolveEffectiveForestTier(model: MapPhysicalModel | null | undefined, tier: DistanceTier = 'typical'): DistanceTier {
  if (!model || model.topology.enclosedKind !== 'forest_choke') return tier;
  return resolveMapCalibrationSummary(model).canUseMultiSeedTiers ? tier : 'typical';
}

export const formatMapSampleSourceZh = (cal: Pick<MapCalibrationSummary, 'sampleMatchCount' | 'dataBuild' | 'evidenceIntegrity'>): string => {
  const n = cal.sampleMatchCount.toLocaleString('en-US');
  if (cal.evidenceIntegrity === 'unranked_standard_2p') return `${n} 局 DE ${cal.dataBuild} 非排位标准 2 人局录像`;
  if (cal.evidenceIntegrity === 'ranked') return `${n} 局 DE ${cal.dataBuild} 排位录像`;
  return `${n} 局 DE ${cal.dataBuild} 录像 · 来源待核实`;
};

export const formatRevealBreakdownZh = (cal: Pick<MapCalibrationSummary, 'sampleMatchCount' | 'revealMapBreakdown'>): string => {
  const rb = cal.revealMapBreakdown;
  if (!rb || rb.normalMatchCount + rb.exploredMatchCount !== cal.sampleMatchCount) return '视野构成待核实';
  return `常规视野 ${rb.normalMatchCount} 局\u3000探索视野 ${rb.exploredMatchCount} 局`;
};

export const formatBfTierLabelZh = (tier: DistanceTier, canUseMultiSeedTiers: boolean): string =>
  !canUseMultiSeedTiers ? '样本中位' : tier === 'min' ? '偏近 P10' : tier === 'max' ? '偏远 P90' : '典型 P50';

export const isValidHomePondRatio = (pond: { readonly count: number; readonly total: number; readonly ratio?: number } | null | undefined): pond is { readonly count: number; readonly total: number; readonly ratio?: number } =>
  Boolean(
    pond &&
      Number.isInteger(pond.count) &&
      Number.isInteger(pond.total) &&
      pond.total >= 1 &&
      pond.count >= 0 &&
      pond.count <= pond.total &&
      (typeof pond.ratio !== 'number' || Math.abs(pond.ratio - pond.count / pond.total) <= 0.005),
  );

export function formatBfStatsLineZh(
  profile: {
    readonly channelCount?: { readonly p10: number; readonly p50: number; readonly p90: number };
    readonly extraChannelOccurrenceRatio?: { readonly count: number; readonly total: number; readonly ratio: number };
    readonly homePondPresenceRatio?: { readonly count: number; readonly total: number; readonly ratio: number };
  } | null | undefined,
  tier: DistanceTier = 'typical',
): string {
  const qKey = tier === 'min' ? 'p10' : tier === 'max' ? 'p90' : 'p50';
  const chVal = profile?.channelCount?.[qKey];
  const chText = typeof chVal === 'number' && Number.isFinite(chVal) ? `${chVal} 条` : '未确认';
  const extra = profile?.extraChannelOccurrenceRatio;
  const sideText = isValidHomePondRatio(extra) ? `${(extra.ratio !== undefined ? extra.ratio * 100 : (extra.count / extra.total) * 100).toFixed(1)}%（${extra.count}/${extra.total}）` : '未确认';
  const pond = profile?.homePondPresenceRatio;
  const pondText = isValidHomePondRatio(pond) ? `${(pond.ratio !== undefined ? pond.ratio * 100 : (pond.count / pond.total) * 100).toFixed(1)}%（${pond.count}/${pond.total}）` : '未确认';
  return `通道 ${chText}\u3000侧道占比 ${sideText}\u3000家池出现率 ${pondText}`;
}

export const resolveBackGoldUnavailableReason = (model: MapPhysicalModel): string =>
  model.enclosureProfile?.isMultiSeedCalibrated
    ? '已侦察背金：前金压金模型不适用；非前向主金距墙多局实测分位见下方对照。'
    : '已侦察背金：前金压金模型不适用，背金距墙的多局分布待校准。';

export function formatMapProvenanceSummaryHeading(calibration: MapCalibrationSummary, formattedMatches: string): string {
  if (calibration.evidenceIntegrity === 'unranked_standard_2p') {
    return `录像溯源与测距口径 · ${formatMapSampleSourceZh(calibration)}`;
  }
  if (calibration.state === 'calibrated') {
    return `多局实测统计摘要、距离口径与官方录像溯源（${formattedMatches} 局 DE ${calibration.dataBuild} · 含 min–max 极值）`;
  }
  if (calibration.state === 'small_sample') {
    return `小样本实测统计摘要、距离口径与录像溯源（${formattedMatches} 局 DE ${calibration.dataBuild} · 未满 30 局门槛）`;
  }
  return `物理模型来源与脚本约束口径说明（0 局实测 · 仅 ${calibration.scriptFile}）`;
}
