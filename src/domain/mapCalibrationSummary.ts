/** 跨页与四图共享的多局实测校准三态派生摘要与背金不可判定文案（零 React / CORE / ECO）。 */
import { getMapModelIndex } from '../data/mapModelsIndex';
import type { DistanceMetric, KnownDistanceMetric, MapDistanceReplaySampleGroup, MapMatchSize, MapPhysicalModel, MapReplayManifestSummary } from './mapModelTypes';

const MULTI_SEED_MIN_MATCHES = 30;
const DEFAULT_DATA_BUILD = 188329;

export type MapCalibrationState = 'calibrated' | 'small_sample' | 'rms_only';
export interface MapCalibrationSummary {
  readonly state: MapCalibrationState; readonly isMultiSeedCalibrated: boolean; readonly sampleMatchCount: number;
  readonly observedCount: number | null; readonly manifestMapId: string | null; readonly manifestSummary: MapReplayManifestSummary | null;
  readonly dataBuild: number; readonly scriptFile: string; readonly hasWalkableMetrics: boolean;
}
interface SampleSourceStat { readonly matchCount: number; readonly observedCount: number | null; readonly calibrated: boolean; }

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
  const base = model.rmsAnchor.scriptFile.split('/').pop()?.trim();
  return {
    state: isMultiSeedCalibrated ? 'calibrated' : sampleMatchCount > 0 ? 'small_sample' : 'rms_only',
    isMultiSeedCalibrated, sampleMatchCount, observedCount, manifestMapId: meta.manifestMapId, manifestSummary: meta.manifestSummary,
    dataBuild: meta.manifestSummary?.build ?? DEFAULT_DATA_BUILD, scriptFile: base || `${model.en}.rms`, hasWalkableMetrics: meta.hasWalkableMetrics,
  };
}

export function resolveMapCalibrationLightSummary(mapId: string, matchSize: MapMatchSize = '1v1'): MapCalibrationSummary | null {
  const idx = getMapModelIndex(mapId, matchSize);
  if (!idx) return null;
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
  };
}

export const resolveBackGoldUnavailableReason = (model: MapPhysicalModel): string =>
  model.enclosureProfile?.isMultiSeedCalibrated
    ? '已侦察背金：前金压金模型不适用；非前向主金距墙多局实测分位见下方对照。'
    : '已侦察背金：前金压金模型不适用，背金距墙的多局分布待校准。';

export function formatMapProvenanceSummaryHeading(calibration: MapCalibrationSummary, formattedMatches: string): string {
  if (calibration.state === 'calibrated') {
    return `多局实测统计摘要、距离口径与官方录像溯源（${formattedMatches} 局 DE ${calibration.dataBuild} · 含 min–max 极值）`;
  }
  if (calibration.state === 'small_sample') {
    return `小样本实测统计摘要、距离口径与录像溯源（${formattedMatches} 局 DE ${calibration.dataBuild} · 未满 30 局门槛）`;
  }
  return `物理模型来源与脚本约束口径说明（0 局实测 · 仅 ${calibration.scriptFile}）`;
}
