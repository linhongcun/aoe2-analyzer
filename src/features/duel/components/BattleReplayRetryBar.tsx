/**
 * issue 2016：2D 回放次级复试（换一次布阵重试 / 恢复默认布阵）与多局均值参照（10 局异步进度、取消与 4 格汇总卡）。
 */
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import type { Sim2dReplayKind } from '../logic/sim2dViewModel';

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

const r1 = (v: number) => String(Math.round(v * 10) / 10);

export function BattleReplayRetryBar({ kind = 'group', seed, isCustomSeed, envView, buildingTotals, onRetrySeed, onResetSeed, batch }: BattleReplayRetryBarProps) {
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
            <div className="br-multi-head-main ds-row-wrap">
              <strong>
                多局均值参照（<span className="num nw">{batchState.batch.runs} 局</span>不同布阵种子）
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
                      {kind === 'mixed'
                        ? `平均含 ${r1(disMean)} 下马`
                        : `均 ${r1(Math.max(0, aliveStat.mean - disMean))} 骑 + ${r1(disMean)} 下马`}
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
            {envView && !envView.isDefault
              ? `已按当前环境（${envView.envAndMultPhrase}）实算；仅作随机布阵与弹道波动参照，不改动当前默认固定种子及分享链接。`
              : '仅作随机布阵与弹道波动参照，不改动当前默认固定种子及分享链接。'}
          </p>
        </div>
      )}
    </div>
  );
}
