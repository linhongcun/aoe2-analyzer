/**
 * issue 2016：2D 回放次级复试（换一次布阵重试 / 恢复默认布阵）与多局均值参照（10 局异步进度、取消与 4 格汇总卡）。
 */
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import type { Sim2dReplayKind } from '../logic/sim2dViewModel';
import { formatComputeMs, formatGameSeconds } from '../logic/duelTime';

export interface BattleReplayRetryBarProps {
  readonly kind?: Sim2dReplayKind;
  readonly seed: number;
  readonly isCustomSeed: boolean;
  readonly envView?: DuelBattleEnvView;
  readonly buildingTotals?: {
    readonly aBuildings: number;
    readonly bBuildings: number;
    readonly aGarrison: number;
    readonly bGarrison: number;
  };
  readonly onRetrySeed?: () => void;
  readonly onResetSeed?: () => void;
  readonly batch?: UseSim2dBatchController;
}

const r1 = (v: number) => formatGameSeconds(v);

export function BattleReplayRetryBar({
  kind = 'group',
  seed,
  isCustomSeed,
  envView,
  buildingTotals,
  onRetrySeed,
  onResetSeed,
  batch,
}: BattleReplayRetryBarProps) {
  if (!onRetrySeed && !batch) return null;
  const batchState = batch?.state ?? { status: 'idle' as const };
  const batchActive = batchState.status === 'running' || batchState.status === 'done';
  const doneBatch = batchState.status === 'done' ? batchState.batch : null;
  const doneRuns = doneBatch?.runs ?? 0;
  const doneTimeouts = doneBatch?.samples.filter((sample) => sample.status === 'timeout').length ?? 0;
  const doneDisengaged = doneBatch?.samples.filter((sample) => sample.status === 'disengaged').length ?? 0;
  const pct = (count: number) => (doneRuns > 0 ? Math.round((count / doneRuns) * 100) : 0);
  const outcomeRows = doneBatch
    ? [
        { key: 'a', label: 'A 胜', count: doneBatch.aWins },
        { key: 'b', label: 'B 胜', count: doneBatch.bWins },
        { key: 'draw', label: '平局', count: doneBatch.draws },
        { key: 'incomplete', label: '未分', count: doneBatch.incomplete },
      ]
    : [];

  return (
    <div className="br-retry-wrap">
      <div className="br-retry-bar ds-row-wrap-between">
        <div className="br-retry-copy ds-row-wrap ds-text2-xs">
          {isCustomSeed ? (
            <>
              <span>
                当前为复试布阵 <span className="num nw">#{seed}</span>（链接可复现本次布阵）
              </span>
              {onResetSeed && (
                <button type="button" className="br-link-btn" data-t="replay-reset-seed" onClick={onResetSeed}>
                  恢复默认布阵
                </button>
              )}
            </>
          ) : (
            <span>默认固定种子，相同分享链接打开结果一致</span>
          )}
          {batch && (
            <span data-t="replay-multi-intro">
              从默认种子派生 <span className="num nw">{batch.runs} 局</span>，不计入眼前这局。更换种子不保证站位不同。
            </span>
          )}
        </div>

        <div className="br-retry-actions ds-row-wrap">
          {onRetrySeed && (
            <button type="button" className="br-sub-btn ds-surface" data-t="replay-retry-seed" onClick={onRetrySeed}>
              <Icon name="refresh-cw" />
              <span>换一次布阵重试</span>
            </button>
          )}
          {batch && (
            <button
              type="button"
              className={`br-sub-btn ds-surface${batchActive ? ' is-on' : ''}`}
              data-t="replay-multi-run"
              disabled={batchState.status === 'running'}
              onClick={batch.start}
            >
              <Icon name="chart-scatter" />
              <span>
                {batchState.status === 'running' ? '正在运行' : batchState.status === 'done' ? '重新运行' : '运行'} <span className="num nw">{batch.runs} 局</span>
              </span>
            </button>
          )}
        </div>
      </div>

      {batch && batchState.status === 'running' && (
        <div className="br-multi-status ds-subcard" role="status" data-t="replay-multi-running">
          <div className="br-multi-status-row ds-row-wrap-between">
            <span>
              正在后台计算多局均值（已完成{' '}
              <span className="num nw">
                {batchState.completed} / {batchState.total} 局
              </span>
              ）…
            </span>
            <button type="button" className="br-sub-btn ds-surface" data-t="replay-multi-cancel" onClick={batch.cancel}>
              <Icon name="x" />
              <span>取消计算</span>
            </button>
          </div>
          <div className="br-bar" aria-hidden="true">
            <div
              className="br-bar-fill is-a"
              style={{ width: `${Math.max(4, Math.min(100, (batchState.completed / Math.max(1, batchState.total)) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {batch && batchState.status === 'cancelled' && (
        <div className="br-multi-status ds-subcard ds-row-wrap-between" role="status" data-t="replay-multi-cancelled">
          <span>计算已取消。本局与回放位置已保留。</span>
          <div className="ds-row-wrap">
            <button type="button" className="br-sub-btn ds-surface" data-t="replay-multi-rerun" onClick={batch.start}>
              <span>重新运行 10 局</span>
            </button>
            <button type="button" className="br-link-btn" onClick={batch.dismiss}>
              关闭提示
            </button>
          </div>
        </div>
      )}

      {batch && batchState.status === 'error' && (
        <div className="br-multi-status ds-subcard ds-row-wrap-between" role="status" data-t="replay-multi-error">
          <span>多局计算失败。本局与回放位置已保留。{batchState.message ? `（${batchState.message}）` : ''}</span>
          <div className="ds-row-wrap">
            <button type="button" className="br-sub-btn ds-surface" onClick={batch.start}>
              <span>重试多局计算</span>
            </button>
            <button type="button" className="br-link-btn" onClick={batch.dismiss}>
              关闭提示
            </button>
          </div>
        </div>
      )}

      {batch && batchState.status === 'done' && batchState.batch.runs === 0 && (
        <div className="br-multi-panel ds-subcard" data-t="replay-multi-empty" role="status">
          <strong>没有有效样本。</strong>
          <p className="br-multi-note">本局与回放位置已保留。N 为零时不显示百分比或均值。</p>
          <button type="button" className="br-sub-btn ds-surface" data-t="replay-multi-rerun-empty" onClick={batch.start}>
            <Icon name="chart-scatter" />
            <span>运行 10 局</span>
          </button>
        </div>
      )}
      {batch && batchState.status === 'done' && batchState.batch.runs > 0 && (
        <div className="br-multi-panel ds-subcard" data-t="replay-multi-panel" role="status">
          <div className="br-multi-head ds-row-wrap-between">
            <div className="br-multi-head-main ds-row-wrap">
              <strong>
                多局均值参照（有效返回{' '}
                <span className="num nw">
                  {batchState.batch.runs} / {batch.runs} 局
                </span>
                ，不含眼前单局）
              </strong>
              {envView && !envView.isDefault && (
                <span className={`br-multi-env${envView.hasAnyCivPassive ? ' is-good' : ''}`} data-t="replay-multi-env">
                  环境：{envView.shortLabel}
                </span>
              )}
            </div>
            <button type="button" className="br-link-btn" onClick={batch.dismiss}>
              收起
            </button>
          </div>
          <p className="br-multi-counts" data-t="replay-multi-counts">
            模型样本 <span className="num nw">{doneRuns}</span> 局：A 胜{' '}
            <span className="num nw">
              {batchState.batch.aWins}（{pct(batchState.batch.aWins)}%）
            </span>{' '}
            · B 胜{' '}
            <span className="num nw">
              {batchState.batch.bWins}（{pct(batchState.batch.bWins)}%）
            </span>{' '}
            · 平局{' '}
            <span className="num nw">
              {batchState.batch.draws}（{pct(batchState.batch.draws)}%）
            </span>{' '}
            · 未分{' '}
            <span className="num nw">
              {batchState.batch.incomplete}（{pct(batchState.batch.incomplete)}%）
            </span>
            {batchState.batch.incomplete > 0 && (
              <>
                ，未分含对局超时 <span className="num nw">{doneTimeouts}</span> 局、脱离接战 <span className="num nw">{doneDisengaged}</span> 局
              </>
            )}
            。
          </p>
          <div className="br-multi-dist" data-t="replay-multi-dist" aria-label="模型胜负分布">
            {outcomeRows.map((row) => (
              <div key={row.key} className="br-multi-dist-row">
                <span className="br-multi-dist-label">{row.label}</span>
                <span className="br-multi-dist-bar" aria-hidden="true">
                  <i className={`is-${row.key}`} style={{ width: `${pct(row.count)}%` }} />
                </span>
                <span className="br-multi-dist-value num nw">
                  {row.count} 局 · {pct(row.count)}%
                </span>
              </div>
            ))}
          </div>
          <dl className="br-multi-grid">
            <div className="br-multi-kpi ds-surface">
              <dt>模型胜负分布</dt>
              <dd className="br-live-val num nw">
                A {Math.round(batchState.batch.aWinRate * 100)}% / B {Math.round(batchState.batch.bWinRate * 100)}%
              </dd>
              <dd className="br-live-sub num nw">
                A {batchState.batch.aWins} 胜 · B {batchState.batch.bWins} 胜{batchState.batch.draws > 0 ? ` · 平 ${batchState.batch.draws}` : ''}
                {batchState.batch.incomplete > 0 ? ` · 未分 ${batchState.batch.incomplete}` : ''}
              </dd>
            </div>
            <div className="br-multi-kpi ds-surface">
              <dt>平均对局时长</dt>
              <dd className="br-live-val num nw">{formatGameSeconds(batchState.batch.duration.mean)} 游戏秒</dd>
              <dd className="br-live-sub num nw">
                范围 {formatGameSeconds(batchState.batch.duration.min)}–{formatGameSeconds(batchState.batch.duration.max)} 游戏秒
              </dd>
            </div>
            {(
              [
                [
                  'a',
                  'A',
                  batchState.batch.aAlive,
                  batchState.batch.aLostTotalMean,
                  batchState.batch.aDismountedAliveMean,
                  batchState.batch.aMountedLostTotalMean,
                  batchState.batch.aBuildingsAliveMean,
                  buildingTotals?.aBuildings ?? 0,
                  batchState.batch.aGarrisonAliveMean,
                  buildingTotals?.aGarrison ?? 0,
                ],
                [
                  'b',
                  'B',
                  batchState.batch.bAlive,
                  batchState.batch.bLostTotalMean,
                  batchState.batch.bDismountedAliveMean,
                  batchState.batch.bMountedLostTotalMean,
                  batchState.batch.bBuildingsAliveMean,
                  buildingTotals?.bBuildings ?? 0,
                  batchState.batch.bGarrisonAliveMean,
                  buildingTotals?.bGarrison ?? 0,
                ],
              ] as const
            ).map(([sideKey, sideLabel, aliveStat, lostMean, disMean, mountedLostMean, bMean, bTotal, gMean, gTotal]) => (
              <div key={sideKey} className="br-multi-kpi ds-surface">
                <dt>{sideLabel} 平均剩余</dt>
                <dd className="br-live-val num nw">{r1(aliveStat.mean)} 个</dd>
                {bMean !== undefined && bTotal > 0 && (
                  <dd className="br-live-sub num nw" data-t={`replay-multi-bldg-${sideKey}`}>
                    建筑均存 {r1(bMean)} / {bTotal} 座
                  </dd>
                )}
                {gMean !== undefined && gTotal > 0 && (
                  <dd className="br-live-sub num nw" data-t={`replay-multi-gar-${sideKey}`}>
                    驻军均存 {r1(gMean)} / {gTotal} 人
                  </dd>
                )}
                {disMean > 0 ? (
                  <>
                    <dd className="br-live-sub is-good num nw" data-t={`replay-multi-dismount-${sideKey}`}>
                      {kind === 'mixed' ? `平均含 ${r1(disMean)} 下马` : `均 ${r1(Math.max(0, aliveStat.mean - disMean))} 骑 + ${r1(disMean)} 下马`}
                    </dd>
                    <dd className="br-live-sub num nw">
                      范围 {aliveStat.min}–{aliveStat.max} · 彻底均损 {Math.round(lostMean)}
                    </dd>
                    <dd className="br-live-sub is-warn num nw" data-t={`replay-multi-mounted-lost-${sideKey}`}>
                      失马全损均损 {Math.round(mountedLostMean)}
                    </dd>
                  </>
                ) : (
                  <dd className="br-live-sub num nw">
                    范围 {aliveStat.min}–{aliveStat.max} · 均损 {Math.round(lostMean)}
                  </dd>
                )}
              </div>
            ))}
          </dl>
          <p className="br-multi-note ds-muted-xs">
            各占比与均值按这 <span className="num nw">{doneRuns}</span> 局计算。样本可能重复，不能推断实战胜率。
            {envView && !envView.isDefault ? `已按当前环境（${envView.envAndMultPhrase}）实算；` : ''}仅作随机布阵与弹道波动参照，不改动当前默认固定种子及分享链接。
          </p>
          {Number.isFinite(batchState.batch.computeMs) && (
            <p className="br-multi-compute ds-muted-xs" data-t="replay-multi-compute-ms">
              本机计算耗时（毫秒） <span className="num nw">{formatComputeMs(batchState.batch.computeMs)}</span>；此项只用于诊断，不属于对局战报。
            </p>
          )}
        </div>
      )}
    </div>
  );
}
