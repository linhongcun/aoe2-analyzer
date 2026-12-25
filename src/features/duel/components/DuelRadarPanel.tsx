/**
 * issue 2586：一键地形 / 建筑摆位敏感度雷达面板组件（挂载于完整 BattleReplay 之后）。
 * 严禁展示 computeMs；支持入口、准备/扫描进度与取消、6/9/12 行对照表、双向零轴条、
 * 单项超时重试与回焦、切换回放失败保留上一局与降级态提示。
 */
import { useEffect, useRef } from 'react';
import {
  formatRadarHpPct,
  RADAR_COPY,
  radarEntryDescription,
  summarizeRadarChanges,
  type RadarMode,
  type RadarRowResult,
} from '../../../domain/duelRadar';
import type { Sim2dSummary } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import type { DuelRadarController } from '../hooks/useDuelRadar';
import '../duel-radar.css';

export interface DuelRadarPanelProps<TMeta> {
  readonly mode: RadarMode;
  readonly engineKind: string;
  readonly summary?: Sim2dSummary | null;
  readonly bldgSideCount: 0 | 1 | 2;
  readonly radar: DuelRadarController<TMeta>;
  readonly onRequestScan: () => void;
}

const GROUP_HEADINGS: Readonly<Record<string, string>> = {
  baseline: '扫描前原配置',
  env: '标准环境（固定当前建筑配置）',
  'bldg-a': '仅调 A 建筑（锁住当前环境与 B 建筑）',
  'bldg-b': '仅调 B 建筑（锁住当前环境与 A 建筑）',
};

function deltaBarStyle(deltaPp: number | null | undefined): { className: string; width: string } | null {
  if (deltaPp === null || deltaPp === undefined || !Number.isFinite(deltaPp) || Math.abs(deltaPp) < 0.05) return null;
  const pct = Math.min(50, (Math.abs(deltaPp) / 100) * 50);
  return {
    className: `duel-radar-bar-fill ${deltaPp > 0 ? 'is-pos' : 'is-neg'}`,
    width: `${Math.max(2, pct).toFixed(1)}%`,
  };
}

function winnerText(winner: RadarRowResult['winner']): { text: string; cls: string } {
  if (winner === 'a') return { text: 'A 胜', cls: 'duel-radar-win-a' };
  if (winner === 'b') return { text: 'B 胜', cls: 'duel-radar-win-b' };
  if (winner === 'draw') return { text: '平局', cls: '' };
  return { text: '—', cls: '' };
}

function failureText(kind: RadarRowResult['failureKind']): string {
  if (kind === 'timeout') return RADAR_COPY.timeoutLabel;
  if (kind === 'disengaged') return RADAR_COPY.disengagedLabel;
  return RADAR_COPY.errorLabel;
}

export function DuelRadarPanel<TMeta>({
  mode,
  engineKind,
  summary,
  bldgSideCount,
  radar,
  onRequestScan,
}: DuelRadarPanelProps<TMeta>) {
  const rowBtnRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const retryBtnRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const lastRetriedRef = useRef<string | null>(null);

  // 单项重试完成后回焦该行（成功）或重试按钮（仍失败）
  useEffect(() => {
    const id = lastRetriedRef.current;
    if (!id) return;
    const row = radar.rows.find((r) => r.spec.id === id);
    if (!row || row.status === 'retrying') return;
    lastRetriedRef.current = null;
    if (row.status === 'ok') rowBtnRefs.current.get(id)?.focus();
    else if (row.status === 'failed') retryBtnRefs.current.get(id)?.focus();
  }, [radar.rows]);

  if (mode === '1') return null;

  // 非 sim2d 回落态：明确不计地形与摆位
  if (engineKind !== 'sim2d') {
    return (
      <section className="duel-radar" data-t="duel-radar" aria-label={RADAR_COPY.heading}>
        <div className="duel-radar-head">
          <div className="duel-radar-title-wrap">
            <h3 className="duel-radar-title">
              <Icon name="compass" className="ic" />
              <span>{RADAR_COPY.heading}</span>
            </h3>
            <p className="duel-radar-desc" data-t="duel-radar-disabled-reason">{RADAR_COPY.fallbackNotice}</p>
          </div>
        </div>
      </section>
    );
  }

  // 本局 2D 自身不完整（超时 / 脱离）
  if (summary && summary.status !== 'win' && summary.status !== 'draw') {
    return (
      <section className="duel-radar" data-t="duel-radar" aria-label={RADAR_COPY.heading}>
        <div className="duel-radar-head">
          <div className="duel-radar-title-wrap">
            <h3 className="duel-radar-title">
              <Icon name="compass" className="ic" />
              <span>{RADAR_COPY.heading}</span>
            </h3>
            <p className="duel-radar-desc" data-t="duel-radar-disabled-reason">{RADAR_COPY.incompleteBaseline}</p>
          </div>
        </div>
      </section>
    );
  }

  if (!summary) return null;

  const isRunning = radar.phase === 'preparing' || radar.phase === 'scanning';
  const stats = radar.hasTable ? summarizeRadarChanges(radar.rows) : null;
  const hasPartialFailure = radar.phase === 'done' && stats !== null && stats.comparableCount < stats.totalScenarios;
  const showBackToBaseline =
    radar.hasTable &&
    radar.baselineRowId !== null &&
    radar.currentRowId !== null &&
    radar.currentRowId !== radar.baselineRowId;

  const grouped: { key: string; rows: RadarRowResult[] }[] = [];
  for (const r of radar.rows) {
    const g = r.spec.group;
    const prev = grouped[grouped.length - 1];
    if (prev && prev.key === g) prev.rows.push(r);
    else grouped.push({ key: g, rows: [r] });
  }

  return (
    <section className="duel-radar" data-t="duel-radar" aria-label={RADAR_COPY.heading}>
      <div className="duel-radar-head">
        <div className="duel-radar-title-wrap">
          <h3 className="duel-radar-title">
            <Icon name="compass" className="ic" />
            <span>{RADAR_COPY.heading}</span>
          </h3>
          <p className="duel-radar-desc">{radarEntryDescription(bldgSideCount)}</p>
        </div>
        <div className="duel-radar-actions">
          {showBackToBaseline && (
            <button
              type="button"
              className="duel-radar-btn"
              data-t="duel-radar-restore"
              onClick={radar.restoreBaseline}
            >
              <Icon name="rotate-ccw" className="ic" />
              <span>{RADAR_COPY.backToBaseline}</span>
            </button>
          )}
          {isRunning ? (
            <button
              type="button"
              className="duel-radar-btn"
              data-t="duel-radar-cancel"
              onClick={radar.cancelScan}
            >
              <Icon name="x" className="ic" />
              <span>{RADAR_COPY.cancelBtn}</span>
            </button>
          ) : (
            <button
              type="button"
              className="duel-radar-btn is-primary"
              data-t="duel-radar-scan"
              onClick={onRequestScan}
            >
              <Icon name="crosshair" className="ic" />
              <span>{RADAR_COPY.scanBtn}</span>
            </button>
          )}
        </div>
      </div>

      {isRunning && (
        <div className="duel-radar-progress" role="status" aria-live="polite" data-t="duel-radar-progress">
          <span>
            {radar.phase === 'preparing' ? RADAR_COPY.preparing : RADAR_COPY.scanningItem(radar.currentLabel)}
          </span>
          <span className="num nw">
            {radar.completedCount}/{radar.totalCount}
          </span>
        </div>
      )}

      {radar.notice && !isRunning && (
        <p className="duel-radar-notice" role="status" aria-live="polite" data-t="duel-radar-notice">
          <span>{radar.notice}</span>
        </p>
      )}

      {radar.switchError && (
        <div className="duel-radar-notice is-warn" role="status" aria-live="polite" data-t="duel-radar-switch-error">
          <span>{radar.switchError.message}</span>
          <button
            type="button"
            className="duel-radar-btn"
            data-t="duel-radar-switch-retry"
            onClick={() => radar.switchToRow(radar.switchError!.row)}
          >
            {RADAR_COPY.retryBtn}
          </button>
        </div>
      )}

      {radar.hasTable && (
        <>
          <div className="duel-radar-status-bar">
            {hasPartialFailure && stats && (
              <span className="num nw" data-t="duel-radar-partial-count">
                {stats.comparableCount}/{stats.totalScenarios} 可对照
              </span>
            )}
            {radar.phase === 'done' && stats?.showNoSignificantNote && (
              <span data-t="duel-radar-no-change">{RADAR_COPY.noSignificantChange}</span>
            )}
            {radar.switchingRowId && (
              <span role="status" aria-live="polite" data-t="duel-radar-switching">
                {RADAR_COPY.preparingReplay}
              </span>
            )}
          </div>

          <div className="duel-radar-table" data-t="duel-radar-table" role="region" aria-label="环境与摆位对照表">
            <div className="duel-radar-thead" aria-hidden="true">
              {RADAR_COPY.headers.map((h) => (
                <span key={h} className={h === '指数差' || h === '切换回放' ? 'is-right' : undefined}>
                  {h}
                </span>
              ))}
            </div>

            {grouped.map((g) => (
              <div key={g.key}>
                {g.key !== 'baseline' && (
                  <div className="duel-radar-group-label">{GROUP_HEADINGS[g.key]}</div>
                )}
                {g.rows.map((row) => {
                  const isCurrent = radar.currentRowId === row.spec.id;
                  const isSwitching = radar.switchingRowId === row.spec.id;
                  const win = winnerText(row.winner);
                  const bar = deltaBarStyle(row.deltaPp);
                  const wrapCls = `duel-radar-row-wrap${isCurrent ? ' is-current' : ''}`;

                  if (row.status === 'failed' || row.status === 'retrying') {
                    return (
                      <div key={row.spec.id} className={wrapCls} data-t={`duel-radar-row-${row.spec.id}`} data-status={row.status}>
                        <div className="duel-radar-row-static">
                          <div className="duel-radar-cell-scen">
                            <span className="duel-radar-scen-title">{row.spec.label}</span>
                            <span className="duel-radar-scen-sub">{row.spec.detail}</span>
                          </div>
                          <div className="duel-radar-cell-win">
                            <span>{row.status === 'retrying' ? RADAR_COPY.retryingBtn : failureText(row.failureKind)}</span>
                          </div>
                          <div className="duel-radar-cell-a">—</div>
                          <div className="duel-radar-cell-b">—</div>
                          <div className="duel-radar-delta-cell">
                            <span>{RADAR_COPY.notCounted}</span>
                          </div>
                          <div className="duel-radar-play-cell">
                            <button
                              ref={(el) => {
                                retryBtnRefs.current.set(row.spec.id, el);
                              }}
                              type="button"
                              className="duel-radar-btn"
                              disabled={isRunning || row.status === 'retrying' || Boolean(radar.retryingRowId)}
                              data-t={`duel-radar-retry-${row.spec.id}`}
                              onClick={() => {
                                lastRetriedRef.current = row.spec.id;
                                radar.retryRow(row);
                              }}
                            >
                              {row.status === 'retrying' ? RADAR_COPY.retryingBtn : RADAR_COPY.retryBtn}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (row.status === 'pending' || row.status === 'scanning') {
                    return (
                      <div key={row.spec.id} className={wrapCls} data-t={`duel-radar-row-${row.spec.id}`} data-status={row.status}>
                        <div className="duel-radar-row-static">
                          <div className="duel-radar-cell-scen">
                            <span className="duel-radar-scen-title">{row.spec.label}</span>
                            <span className="duel-radar-scen-sub">{row.spec.detail}</span>
                          </div>
                          <div className="duel-radar-cell-win">
                            <span>{row.status === 'scanning' ? '扫描中' : '待扫'}</span>
                          </div>
                          <div className="duel-radar-cell-a">—</div>
                          <div className="duel-radar-cell-b">—</div>
                          <div className="duel-radar-delta-cell">—</div>
                          <div className="duel-radar-play-cell">—</div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={row.spec.id} className={wrapCls} data-t={`duel-radar-row-${row.spec.id}`} data-current={isCurrent ? '1' : '0'}>
                      <button
                        ref={(el) => {
                          rowBtnRefs.current.set(row.spec.id, el);
                        }}
                        type="button"
                        className="duel-radar-row-btn"
                        aria-current={isCurrent ? 'true' : undefined}
                        onClick={() => radar.switchToRow(row)}
                      >
                        <div className="duel-radar-cell-scen">
                          <span className="duel-radar-scen-title">
                            <span>{row.spec.label}</span>
                            {row.spec.isBaseline && <span className="duel-radar-badge">基准</span>}
                            {isCurrent && <span className="duel-radar-badge is-current">当前</span>}
                            {row.highlight === 'reversal' && (
                              <span className="duel-radar-badge is-warn" data-t="duel-radar-badge-reversal">反转</span>
                            )}
                            {row.highlight === 'delta15' && (
                              <span className="duel-radar-badge is-warn" data-t="duel-radar-badge-delta15">变化 ≥15 pp</span>
                            )}
                            {row.chokepointDeferredNotes.length > 0 && (
                              <span className="duel-radar-badge" data-t="duel-radar-badge-deferred">窄口顺延</span>
                            )}
                          </span>
                          <span className="duel-radar-scen-sub">{row.spec.detail}</span>
                        </div>
                        <div className="duel-radar-cell-win">
                          <span className={win.cls}>{win.text}</span>
                        </div>
                        <div className="duel-radar-cell-a">
                          <span className="num nw">{row.a ? `${row.a.alive}/${row.a.initial}` : '—'}</span>
                          <span> · </span>
                          <span className="num nw">{row.a ? formatRadarHpPct(row.a.hpPct) : '—'}</span>
                        </div>
                        <div className="duel-radar-cell-b">
                          <span className="num nw">{row.b ? `${row.b.alive}/${row.b.initial}` : '—'}</span>
                          <span> · </span>
                          <span className="num nw">{row.b ? formatRadarHpPct(row.b.hpPct) : '—'}</span>
                        </div>
                        <div className="duel-radar-delta-cell">
                          <span className="num nw">{row.deltaText ?? '—'}</span>
                          {bar && (
                            <span className="duel-radar-bar" aria-hidden="true">
                              <span className="duel-radar-bar-axis" />
                              <span className={bar.className} style={{ width: bar.width }} />
                            </span>
                          )}
                        </div>
                        <div className="duel-radar-play-cell">
                          {isSwitching ? (
                            <span>准备中</span>
                          ) : (
                            <>
                              <Icon name="play" className="ic" />
                              <span>{isCurrent ? '重播' : '回放'}</span>
                            </>
                          )}
                        </div>
                      </button>
                      {row.chokepointDeferredNotes.map((note) => (
                        <p key={`${row.spec.id}-def-${note.side}`} className="duel-radar-defer-note" data-t="duel-radar-defer-note">
                          {note.message}
                        </p>
                      ))}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <p className="duel-radar-foot">{RADAR_COPY.indexNote}</p>
        </>
      )}
    </section>
  );
}
