/**
 * 标准游牧（Nomad）工作台纯格式化辅件（Issue 1998，零 React / 零 CORE / 零 ECO）。
 * 提供 mm:ss 时长格式器、分位键映射与范围拼接，不修改共享 mapMetricFormat.ts。
 */
import { formatMapTiles1 } from '../../domain/mapMetricFormat';
import type { DistanceQuantileSummary, DistanceTier } from '../../domain/mapModelTypes';

export type NomadQuantileKey = 'p10' | 'p50' | 'p90';

export function tierToQuantileKey(seed: DistanceTier): NomadQuantileKey {
  if (seed === 'min') return 'p10';
  if (seed === 'max') return 'p90';
  return 'p50';
}

export function pickNomadQuantile(q: DistanceQuantileSummary, seed: DistanceTier): number {
  return q[tierToQuantileKey(seed)];
}

/** 将秒数格式化为 mm:ss（四舍五入至整秒，负值归零），用于主屏双锚点落城与首船坞耗时。 */
export function formatMapDurationMmSs(sec: number): string {
  if (!Number.isFinite(sec)) return '—';
  const clamped = Math.max(0, Math.round(sec));
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatDurationTriplet(q: DistanceQuantileSummary): string {
  return `${formatMapDurationMmSs(q.p10)} / ${formatMapDurationMmSs(q.p50)} / ${formatMapDurationMmSs(q.p90)}`;
}

export function formatDurationExtreme(q: DistanceQuantileSummary): string {
  return `${formatMapDurationMmSs(q.min)}–${formatMapDurationMmSs(q.max)}`;
}

export function formatQuantileTriplet1(q: DistanceQuantileSummary, unit = '格'): string {
  return `${formatMapTiles1(q.p10)} / ${formatMapTiles1(q.p50)} / ${formatMapTiles1(q.p90)}${unit ? ` ${unit}` : ''}`;
}

export function formatQuantileExtreme1(q: DistanceQuantileSummary, unit = '格'): string {
  return `${formatMapTiles1(q.min)}–${formatMapTiles1(q.max)}${unit ? ` ${unit}` : ''}`;
}

export function formatRatioPct1(ratio: number): string {
  if (!Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(1)}%`;
}
