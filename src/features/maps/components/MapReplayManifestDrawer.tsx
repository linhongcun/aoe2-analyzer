/**
 * 原语 4 Layer 2：按地图懒加载 30+ 局官方录像溯源清单与 10 条/页分页抽屉（Issue 1995）。
 * 零预拉：仅首次展开 Layer 2 才加载当前地图独立 JSON；切图/切规模经派生键渲染期同步复位。
 */
import { Fragment, useRef, useState } from 'react';
import { loadMapReplayManifest } from '../../../data/mapReplayManifests';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapTiles2 } from '../../../domain/mapMetricFormat';
import type { MapMatchSize, MapReplayManifest, MapReplayManifestEntry } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { useMediaQuery } from '../../../shared/ui/ToolShell';

export interface MapReplayManifestDrawerProps {
  readonly mapId: string;
  readonly matchSize: MapMatchSize;
  readonly calibration: MapCalibrationSummary;
  readonly loadManifest?: (mapId: string, opts?: { readonly reload?: boolean }) => Promise<MapReplayManifest | null>;
  readonly pageSize?: number;
}

const LEADERBOARD_ZH: Readonly<Record<MapReplayManifestEntry['leaderboard'], string>> = {
  rm_1v1: '1v1 随机排位',
  rm_team: '团战随机排位',
  unranked: '非排位标准',
};

function formatSummaryMetricAtoms(metrics: MapReplayManifestEntry['summaryMetrics']): readonly string[] {
  if (!metrics) return [];
  const atoms: string[] = [];
  if (metrics.primaryRouteWalkableTiles !== undefined) atoms.push(`主路可走 ${formatMapTiles2(metrics.primaryRouteWalkableTiles)} 格`);
  if (metrics.primaryRouteStraightTiles !== undefined) atoms.push(`直线 ${formatMapTiles2(metrics.primaryRouteStraightTiles)} 格`);
  if (metrics.detourRatio !== undefined) atoms.push(`绕行 ×${metrics.detourRatio.toFixed(2)}`);
  if (metrics.chokeCount !== undefined) atoms.push(`通道 ${formatMapInt(metrics.chokeCount)} 条`);
  if (metrics.mainChokeWidthTiles !== undefined) atoms.push(`隘口 ${formatMapTiles2(metrics.mainChokeWidthTiles)} 格`);
  if (metrics.tcDropSecMedian !== undefined) atoms.push(`落城 ${formatMapTiles2(metrics.tcDropSecMedian)} 秒`);
  if (metrics.nearestEnemyTcTiles !== undefined) atoms.push(`最近敌TC ${formatMapTiles2(metrics.nearestEnemyTcTiles)} 格`);
  return atoms;
}

function MetricAtoms({ entry }: { readonly entry: MapReplayManifestEntry }) {
  const atoms = formatSummaryMetricAtoms(entry.summaryMetrics);
  if (atoms.length === 0) return <span className="map-stat-muted">—</span>;
  return (
    <span className="map-manifest-metrics">
      {atoms.map((atom, idx) => (
        <Fragment key={atom}>
          {idx > 0 && '、'}
          <span className="num nw">{atom}</span>
        </Fragment>
      ))}
    </span>
  );
}

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export function MapReplayManifestDrawer({
  mapId,
  matchSize,
  calibration,
  loadManifest = loadMapReplayManifest,
  pageSize = 10,
}: MapReplayManifestDrawerProps) {
  const scopeKey = `${mapId}:${matchSize}`;
  const isNarrow = useMediaQuery('(max-width: 720px)', false);
  const [drawerState, setDrawerState] = useState<{ readonly scopeKey: string; readonly open: boolean; readonly page: number }>({
    scopeKey,
    open: false,
    page: 1,
  });
  const [loadState, setLoadState] = useState<{
    readonly manifestId: string | null;
    readonly status: LoadStatus;
    readonly manifest: MapReplayManifest | null;
    readonly errorText: string | null;
  }>({ manifestId: null, status: 'idle', manifest: null, errorText: null });
  const reqIdRef = useRef(0);

  const open = drawerState.scopeKey === scopeKey ? drawerState.open : false;
  const page = drawerState.scopeKey === scopeKey ? drawerState.page : 1;
  const manifestMapId = calibration.manifestMapId;
  const effectiveStatus: LoadStatus = loadState.manifestId === manifestMapId ? loadState.status : 'idle';
  const effectiveManifest = loadState.manifestId === manifestMapId ? loadState.manifest : null;
  const effectiveError = loadState.manifestId === manifestMapId ? loadState.errorText : null;

  const triggerLoad = (reload: boolean) => {
    if (!manifestMapId) return;
    if (!reload && effectiveStatus === 'ready' && effectiveManifest) return;
    const reqId = ++reqIdRef.current;
    setLoadState({ manifestId: manifestMapId, status: 'loading', manifest: null, errorText: null });
    void loadManifest(manifestMapId, reload ? { reload: true } : undefined)
      .then((data) => {
        if (reqId !== reqIdRef.current) return;
        setLoadState({ manifestId: manifestMapId, status: 'ready', manifest: data, errorText: null });
      })
      .catch((err: unknown) => {
        if (reqId !== reqIdRef.current) return;
        const msg = err instanceof Error ? err.message : '加载官方录像溯源清单失败，请重试。';
        setLoadState({ manifestId: manifestMapId, status: 'error', manifest: null, errorText: msg });
      });
  };

  const handleToggle = (nextOpen: boolean) => {
    setDrawerState({ scopeKey, open: nextOpen, page: nextOpen ? page : 1 });
    if (nextOpen && manifestMapId && (effectiveStatus === 'idle' || effectiveStatus === 'error')) {
      triggerLoad(false);
    }
  };

  const slice = effectiveManifest?.sizes[matchSize] ?? null;
  const entries = slice?.entries ?? [];
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const safePage = Math.min(totalPages, Math.max(1, page));
  const startIdx = (safePage - 1) * pageSize;
  const pageEntries = entries.slice(startIdx, startIdx + pageSize);

  const summaryText =
    calibration.sampleMatchCount > 0
      ? `展开查看全部 ${formatMapInt(calibration.sampleMatchCount)} 局官方录像溯源清单（${matchSize} · 每页 ${formatMapInt(pageSize)} 条）`
      : `查看官方录像溯源清单（${matchSize} · 0 局实测）`;

  return (
    <details
      className="map-manifest-drawer ds-surface"
      data-testid="map-replay-manifest-details"
      open={open}
      onToggle={(e) => handleToggle(e.currentTarget.open)}
    >
      <summary className="map-manifest-summary">
        <span className="map-manifest-summary-text">{summaryText}</span>
      </summary>

      <div className="map-manifest-body ds-stack-md">
        {!manifestMapId || calibration.sampleMatchCount === 0 ? (
          <p className="note map-manifest-empty" data-testid="map-manifest-empty">
            当前规模暂无可供按需加载的官方录像溯源清单（0 局实测或沿用小样本内嵌参照）。
          </p>
        ) : effectiveStatus === 'loading' ? (
          <p className="note map-manifest-status" role="status" data-testid="map-manifest-loading">
            <Icon name="clock" className="ic map-wb-inline-ic" />
            <span>正在按需加载 {matchSize} 官方录像溯源清单…</span>
          </p>
        ) : effectiveStatus === 'error' ? (
          <div className="map-manifest-error" role="alert" data-testid="map-manifest-error">
            <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
            <span>{effectiveError ?? '加载官方录像溯源清单失败。'}</span>
            <button type="button" className="map-manifest-retry-btn nw" data-testid="map-manifest-retry" onClick={() => triggerLoad(true)}>
              <Icon name="refresh-cw" className="ic map-wb-inline-ic" />
              <span>重新加载</span>
            </button>
          </div>
        ) : effectiveStatus === 'ready' && (!slice || entries.length === 0) ? (
          <p className="note map-manifest-empty" data-testid="map-manifest-empty">
            {slice?.noteZh ?? `当前 ${matchSize} 规模暂无符合标准设置的 DE ${calibration.dataBuild} 官方录像样本。`}
          </p>
        ) : effectiveStatus === 'ready' && slice ? (
          <>
            <div className="map-manifest-meta ds-row-wrap-between" data-testid="map-manifest-meta">
              <span className="note">
                榜单：{slice.leaderboardSources.map((lb) => LEADERBOARD_ZH[lb] ?? lb).join(' / ')} · 分段：{slice.ratingBands.join(' / ')}
                {slice.revealMapBreakdown.exploredMatchCount > 0 && (
                  <>
                    {' '}
                    · 视野：常规 <span className="num nw">{slice.revealMapBreakdown.normalMatchCount} 局</span> / 探索{' '}
                    <span className="num nw">{slice.revealMapBreakdown.exploredMatchCount} 局</span>
                  </>
                )}
              </span>
              <span className="map-wb-pill map-wb-pill-good nw">
                共 <span className="num nw">{formatMapInt(entries.length)} 局</span>
              </span>
            </div>

            {isNarrow ? (
              <ul className="map-prov-stack-list ds-list-reset" data-testid="map-manifest-list">
                {pageEntries.map((entry, idx) => (
                  <li key={entry.matchId} className="map-prov-stack-card ds-subcard" data-manifest-match-id={entry.matchId}>
                    <div className="map-prov-stack-head ds-row-wrap-between">
                      <strong className="num nw">
                        {startIdx + idx + 1}. {entry.matchId}
                      </strong>
                      <span className="map-wb-pill map-wb-pill-good nw">
                        DE {entry.build} · {entry.actualGridDim}×{entry.actualGridDim} · 无 mod
                      </span>
                    </div>
                    <div className="map-manifest-card-sub">
                      <span>
                        {LEADERBOARD_ZH[entry.leaderboard]} · <span className="num nw">{entry.ratingBand}</span>
                        {slice.revealMapBreakdown.exploredMatchCount > 0 && (
                          <>
                            {' '}
                            · <span className="nw">{entry.revealMap === 'explored' ? '探索视野' : '常规视野'}</span>
                          </>
                        )}{' '}
                        · <span className="num nw">{entry.playedAt}</span>
                      </span>
                      <code className="map-manifest-sha">{entry.replaySha256.slice(0, 12)}</code>
                    </div>
                    <div className="map-manifest-card-metrics">
                      <MetricAtoms entry={entry} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="map-wb-table-wrap" tabIndex={0} aria-label={`${matchSize} 官方录像溯源清单`}>
                <table className="map-wb-prov-table map-manifest-table" data-testid="map-manifest-table">
                  <thead>
                    <tr>
                      <th>对局 ID 与日期</th>
                      <th>队列与分段</th>
                      <th>校验状态</th>
                      <th>录像 SHA-256</th>
                      <th>代表测距（原始 2 位小数）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageEntries.map((entry, idx) => (
                      <tr key={entry.matchId} data-manifest-match-id={entry.matchId}>
                        <td>
                          <span className="num nw">
                            {startIdx + idx + 1}. {entry.matchId}
                          </span>
                          <span className="map-manifest-date num nw">{entry.playedAt}</span>
                        </td>
                        <td>
                          <span>{LEADERBOARD_ZH[entry.leaderboard]}</span>
                          <span className="map-manifest-band num nw">
                            {entry.ratingBand}
                            {slice.revealMapBreakdown.exploredMatchCount > 0 ? ` · ${entry.revealMap === 'explored' ? '探索' : '常规'}` : ''}
                          </span>
                        </td>
                        <td>
                          <span className="map-wb-pill map-wb-pill-good nw">
                            DE {entry.build} · {entry.actualGridDim}×{entry.actualGridDim} · 无 mod
                          </span>
                        </td>
                        <td>
                          <code className="map-manifest-sha">{entry.replaySha256.slice(0, 12)}</code>
                        </td>
                        <td>
                          <MetricAtoms entry={entry} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <nav className="map-manifest-pager" aria-label="录像溯源清单分页" data-testid="map-manifest-pager">
              <button
                type="button"
                className="map-manifest-page-btn nw"
                disabled={safePage <= 1}
                data-testid="map-manifest-prev"
                onClick={() => setDrawerState({ scopeKey, open: true, page: Math.max(1, safePage - 1) })}
              >
                <Icon name="chevron-left" className="ic map-wb-inline-ic" />
                <span>上一页</span>
              </button>
              <span className="map-manifest-page-info num nw" data-testid="map-manifest-page-info">
                第 {safePage} / {totalPages} 页
              </span>
              <button
                type="button"
                className="map-manifest-page-btn nw"
                disabled={safePage >= totalPages}
                data-testid="map-manifest-next"
                onClick={() => setDrawerState({ scopeKey, open: true, page: Math.min(totalPages, safePage + 1) })}
              >
                <span>下一页</span>
                <Icon name="chevron-right" className="ic map-wb-inline-ic" />
              </button>
            </nav>
          </>
        ) : null}
      </div>
    </details>
  );
}
