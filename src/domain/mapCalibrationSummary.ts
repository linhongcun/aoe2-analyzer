/**
 * 跨页与四图共享的多局实测校准三态派生摘要与背金不可判定文案（Issue 1995）。
 * 100% 纯领域模块：零 React、零 CORE、零 ECO、零运行时数据导入。
 */
import type {
  DistanceMetric,
  KnownDistanceMetric,
  MapDistanceReplaySampleGroup,
  MapPhysicalModel,
  MapReplayManifestSummary,
} from './mapModelTypes';

const MULTI_SEED_MIN_MATCHES = 30;
const DEFAULT_DATA_BUILD = 188329;

export type MapCalibrationState = 'calibrated' | 'small_sample' | 'rms_only';

export interface MapCalibrationSummary {
  readonly state: MapCalibrationState;
  readonly isMultiSeedCalibrated: boolean;
  readonly sampleMatchCount: number;
  readonly observedCount: number | null;
  readonly manifestMapId: string | null;
  readonly manifestSummary: MapReplayManifestSummary | null;
  readonly dataBuild: number;
  /** RMS 脚本文件名（仅 basename，如 'Arena.rms' / 'Black Forest.rms'，剥离 gamedata_x2/ 路径前缀） */
  readonly scriptFile: string;
  readonly hasWalkableMetrics: boolean;
}

interface SampleSourceStat {
  readonly matchCount: number;
  readonly observedCount: number | null;
  readonly calibrated: boolean;
}

export function isMetricMultiSeedCalibrated(metric: DistanceMetric | undefined): metric is KnownDistanceMetric {
  if (!metric || metric.status !== 'known' || !metric.samples) return false;
  const matchCount = metric.samples.sampleMatchCount ?? metric.samples.matchIds.length;
  return metric.samples.isMultiSeedCalibrated === true && matchCount >= MULTI_SEED_MIN_MATCHES;
}

function readSampleGroupStat(samples: MapDistanceReplaySampleGroup): SampleSourceStat {
  const matchCount = samples.sampleMatchCount ?? samples.matchIds.length;
  const observedCount = samples.observedCount ?? (samples.directions.length > 0 ? samples.directions.length : null);
  const calibrated = samples.isMultiSeedCalibrated === true && matchCount >= MULTI_SEED_MIN_MATCHES;
  return { matchCount, observedCount, calibrated };
}

function extractScriptBasename(scriptFile: string, fallbackEn: string): string {
  const base = scriptFile.split('/').pop()?.trim();
  return base && base.length > 0 ? base : `${fallbackEn}.rms`;
}

export function resolveMapCalibrationSummary(model: MapPhysicalModel): MapCalibrationSummary {
  const stats: SampleSourceStat[] = [];
  const meta: {
    manifestMapId: string | null;
    manifestSummary: MapReplayManifestSummary | null;
    hasWalkableMetrics: boolean;
  } = {
    manifestMapId: null,
    manifestSummary: null,
    hasWalkableMetrics: false,
  };

  const ingestMetric = (metric: DistanceMetric | undefined): void => {
    if (!metric || metric.status !== 'known') return;
    if (metric.walkableCompanion) meta.hasWalkableMetrics = true;
    if (!metric.samples) return;
    stats.push(readSampleGroupStat(metric.samples));
    if (meta.manifestMapId === null && metric.samples.manifestMapId) {
      const trimmed = metric.samples.manifestMapId.trim();
      if (trimmed) meta.manifestMapId = trimmed;
    }
    if (meta.manifestSummary === null && metric.samples.manifestSummary) {
      meta.manifestSummary = metric.samples.manifestSummary;
    }
  };

  if (model.spatialRoutes) {
    for (const route of model.spatialRoutes) {
      ingestMetric(route.metric);
    }
  }

  for (const metric of Object.values(model.distances) as (DistanceMetric | undefined)[]) {
    ingestMetric(metric);
  }

  if (model.roleSiteDistances) {
    for (const slice of Object.values(model.roleSiteDistances)) {
      if (!slice) continue;
      for (const metric of Object.values(slice) as (DistanceMetric | undefined)[]) {
        if (metric?.status === 'known' && metric.walkableCompanion) meta.hasWalkableMetrics = true;
      }
    }
  }

  const profiles: readonly ({ readonly sampleMatchCount: number; readonly observedCount: number; readonly isMultiSeedCalibrated: boolean } | undefined)[] = [
    model.goldExposureStats,
    model.elevationProfile,
    model.enclosureProfile,
    model.opennessProfile,
    model.chokepointProfile,
    model.nomadProfile,
  ];
  for (const prof of profiles) {
    if (!prof) continue;
    stats.push({
      matchCount: prof.sampleMatchCount,
      observedCount: prof.observedCount,
      calibrated: prof.isMultiSeedCalibrated === true && prof.sampleMatchCount >= MULTI_SEED_MIN_MATCHES,
    });
  }

  let sampleMatchCount = 0;
  let hasAnyCalibrated = false;
  for (const st of stats) {
    if (st.matchCount > sampleMatchCount) sampleMatchCount = st.matchCount;
    if (st.calibrated) hasAnyCalibrated = true;
  }

  let observedCount: number | null = null;
  if (sampleMatchCount > 0) {
    for (const st of stats) {
      if (st.matchCount === sampleMatchCount && st.observedCount !== null) {
        if (observedCount === null || st.observedCount > observedCount) {
          observedCount = st.observedCount;
        }
      }
    }
  }

  const isMultiSeedCalibrated = sampleMatchCount >= MULTI_SEED_MIN_MATCHES && hasAnyCalibrated;
  const state: MapCalibrationState = isMultiSeedCalibrated ? 'calibrated' : sampleMatchCount > 0 ? 'small_sample' : 'rms_only';
  const dataBuild = meta.manifestSummary?.build ?? DEFAULT_DATA_BUILD;
  const scriptFile = extractScriptBasename(model.rmsAnchor.scriptFile, model.en);

  return {
    state,
    isMultiSeedCalibrated,
    sampleMatchCount,
    observedCount,
    manifestMapId: meta.manifestMapId,
    manifestSummary: meta.manifestSummary,
    dataBuild,
    scriptFile,
    hasWalkableMetrics: meta.hasWalkableMetrics,
  };
}

export function resolveBackGoldUnavailableReason(model: MapPhysicalModel): string {
  if (model.enclosureProfile?.isMultiSeedCalibrated) {
    return '已侦察背金：前金压金模型不适用；非前向主金距墙多局实测分位见下方对照。';
  }
  return '已侦察背金：前金压金模型不适用，背金距墙的多局分布待校准。';
}
