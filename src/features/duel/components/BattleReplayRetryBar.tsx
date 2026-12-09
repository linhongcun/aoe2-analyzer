/**
 * issue 2016：2D 回放次级复试（换一次布阵重试 / 恢复默认布阵）与多局均值参照（10 局异步进度、取消与 4 格汇总卡）。
 */
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';

export interface BattleReplayRetryBarProps {
  readonly seed: number;
  readonly isCustomSeed: boolean;
  readonly onRetrySeed?: () => void;
  readonly onResetSeed?: () => void;
  readonly batch?: UseSim2dBatchController;
}

const r1 = (v: number) => String(Math.round(v * 10) / 10);

export function BattleReplayRetryBar({ seed, isCustomSeed, onRetrySeed, onResetSeed, batch }: BattleReplayRetryBarProps) {
  if (!onRetrySeed && !batch) return null;
  const batchState = batch?.state ?? { status: 'idle' as const };
  const batchActive = batchState.status === 'running' || batchState.status === 'done';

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
                多局均值参照（<span className="num nw">{batch.runs} 局</span>）
              </span>
            </button>
          )}
        </div>
      </div>

      {batch && batchState.status === 'running' && (
        <div className="br-multi-status ds-subcard" role="status" data-t="replay-multi-running">
          <div className="br-multi-status-row ds-row-wrap-between">
            <span>
              正在后台计算多局均值（已完成 <span className="num nw">{batchState.completed} / {batchState.total} 局</span>）…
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
          <span>已取消多局均值参照计算，上方主战果与当前回放不受影响。</span>
          <button type="button" className="br-link-btn" onClick={batch.dismiss}>
            关闭提示
          </button>
        </div>
      )}

      {batch && batchState.status === 'error' && (
        <div className="br-multi-status ds-subcard ds-row-wrap-between" role="status" data-t="replay-multi-error">
          <span>多局均值计算失败：{batchState.message}</span>
          <div className="ds-row-wrap">
            <button type="button" className="br-sub-btn ds-surface" onClick={batch.start}>
              <span>重试</span>
            </button>
            <button type="button" className="br-link-btn" onClick={batch.dismiss}>
              关闭提示
            </button>
          </div>
        </div>
      )}

      {batch && batchState.status === 'done' && (
        <div className="br-multi-panel ds-subcard" data-t="replay-multi-panel" role="status">
          <div className="br-multi-head ds-row-wrap-between">
            <strong>
              多局均值参照（<span className="num nw">{batchState.batch.runs} 局</span>不同布阵种子）
            </strong>
            <button type="button" className="br-link-btn" onClick={batch.dismiss}>
              收起
            </button>
          </div>
          <dl className="br-multi-grid">
            <div className="br-multi-kpi ds-surface">
              <dt>胜率分布</dt>
              <dd className="br-live-val num nw">
                A {Math.round(batchState.batch.aWinRate * 100)}% / B {Math.round(batchState.batch.bWinRate * 100)}%
              </dd>
              <dd className="br-live-sub num nw">
                A {batchState.batch.aWins} 胜 · B {batchState.batch.bWins} 胜
                {batchState.batch.draws > 0 ? ` · 平 ${batchState.batch.draws}` : ''}
                {batchState.batch.incomplete > 0 ? ` · 未分 ${batchState.batch.incomplete}` : ''}
              </dd>
            </div>
            <div className="br-multi-kpi ds-surface">
              <dt>平均用时</dt>
              <dd className="br-live-val num nw">{r1(batchState.batch.duration.mean)} 秒</dd>
              <dd className="br-live-sub num nw">
                范围 {r1(batchState.batch.duration.min)}–{r1(batchState.batch.duration.max)} 秒
              </dd>
            </div>
            <div className="br-multi-kpi ds-surface">
              <dt>A 平均剩余</dt>
              <dd className="br-live-val num nw">{r1(batchState.batch.aAlive.mean)} 个</dd>
              <dd className="br-live-sub num nw">
                范围 {batchState.batch.aAlive.min}–{batchState.batch.aAlive.max} · 均损 {Math.round(batchState.batch.aLostTotalMean)}
              </dd>
            </div>
            <div className="br-multi-kpi ds-surface">
              <dt>B 平均剩余</dt>
              <dd className="br-live-val num nw">{r1(batchState.batch.bAlive.mean)} 个</dd>
              <dd className="br-live-sub num nw">
                范围 {batchState.batch.bAlive.min}–{batchState.batch.bAlive.max} · 均损 {Math.round(batchState.batch.bLostTotalMean)}
              </dd>
            </div>
          </dl>
          <p className="br-multi-note ds-muted-xs">仅作随机布阵与弹道波动参照，不改动当前默认固定种子及分享链接。</p>
        </div>
      )}
    </div>
  );
}
