/** 2D 回放弹道随机种子重试、确定性说明与多局弹道波动参照条（issue 2700）。 */
import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import type { Sim2dSide, Sim2dStatus } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { formatGameSeconds } from '../logic/duelTime';
import type { Sim2dReplayKind } from '../logic/sim2dViewModel';
import '../battle-replay-retry.css';

export interface BattleReplayCurrentRun {
  readonly status: Sim2dStatus;
  readonly winner: Sim2dSide | 'draw' | null;
  readonly duration: number;
}

export interface BattleReplayRetryBarProps {
  readonly kind?: Sim2dReplayKind;
  readonly seed: number;
  readonly isCustomSeed: boolean;
  readonly envView?: DuelBattleEnvView;
  readonly currentRun?: BattleReplayCurrentRun;
  readonly buildingTotals?: { readonly aBuildings: number; readonly bBuildings: number; readonly aGarrison: number; readonly bGarrison: number };
  readonly onRetrySeed?: () => void;
  readonly onResetSeed?: () => void;
  readonly batch?: UseSim2dBatchController;
  readonly isDeterministic: boolean;
}

const r1 = (v: number) => formatGameSeconds(v);
const fmtFixed2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const ENV_ATOMIC_RE = /((?:高打低|低打高|[^\s（/·]+)\s×\d+\.\d+|\d+\.\d+\s*格)/g;

/** 仅按既有单局状态映射简洁战果标签，不做重算。 */
export function formatCurrentRunOutcome(run: BattleReplayCurrentRun): string {
  if (run.status === 'timeout') return '对局超时';
  if (run.status === 'disengaged') return '脱离接战';
  if (run.status === 'draw' || run.winner === 'draw') return '双方同时全灭';
  if (run.winner === 'a') return 'A 胜';
  if (run.winner === 'b') return 'B 胜';
  return '未分';
}

function renderEnvPhrase(phrase: string): ReactNode {
  const parts = phrase.split(ENV_ATOMIC_RE);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={idx} className="num nw">
        {part}
      </span>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

export function BattleReplayRetryBar({
  kind = 'group', seed, isCustomSeed, envView, currentRun, buildingTotals, onRetrySeed, onResetSeed, batch, isDeterministic,
}: BattleReplayRetryBarProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const runBtnRef = useRef<HTMLButtonElement | null>(null);
  const pendingRunFocusRef = useRef(false);

  const batchState = batch?.state ?? { status: 'idle' as const };
  const batchActive = batchState.status === 'running' || batchState.status === 'done';
  const doneBatch = batchState.status === 'done' ? batchState.batch : null;
  const doneRuns = doneBatch?.runs ?? 0;
  const doneRequestedRuns = doneBatch?.requestedRuns ?? batch?.runs ?? doneRuns;
  const detShortCircuit = doneBatch?.deterministic === true;
  const effectiveDeterministic = isDeterministic || detShortCircuit;
  const pct = (count: number) => (doneRuns > 0 ? Math.round((count / doneRuns) * 100) : 0);
  const rawPct = (count: number) => (doneRuns > 0 ? Math.max(0, Math.min(100, (count / doneRuns) * 100)) : 0);

  useEffect(() => {
    if (!pendingRunFocusRef.current || batchState.status !== 'idle') return;
    pendingRunFocusRef.current = false;
    const btn = runBtnRef.current;
    if (!btn) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || active === document.documentElement || (wrapRef.current?.contains(active) ?? false)) btn.focus({ preventScroll: true });
  }, [batchState.status]);

  if (!effectiveDeterministic && !onRetrySeed && !batch) return null;
  const dismissAndRefocusRun = () => { pendingRunFocusRef.current = true; batch?.dismiss(); };
  const timeoutCount = doneBatch && doneBatch.incomplete > 0 ? doneBatch.samples.filter((s) => s.status === 'timeout').length : 0;
  const disengagedCount = doneBatch && doneBatch.incomplete > 0 ? doneBatch.samples.filter((s) => s.status === 'disengaged').length : 0;

  return (
    <div className="br-retry-wrap" ref={wrapRef}>
      {effectiveDeterministic ? (
        <div className="br-retry-bar is-deterministic ds-row-wrap-between" data-t="replay-deterministic" role="status" aria-atomic="true" tabIndex={-1}>
          <div className="br-retry-copy ds-text2-xs">
            <strong className="br-retry-title">本局结果完全确定</strong>
            <p className="br-retry-desc">
              {isCustomSeed ? <>初始站位固定，无弹道随机波动。链接中的种子 <span className="num nw">#{seed}</span> 不影响本局结果。</> : '初始站位固定，无弹道随机波动。换种子或重复运行，结果都一样。'}
            </p>
            {detShortCircuit && <p className="br-det-single" data-t="replay-multi-single">只计算了 <span className="num nw">1 局</span>，已停止重复计算。</p>}
          </div>
          {isCustomSeed && onResetSeed && (
            <div className="br-retry-actions ds-row-wrap">
              <button type="button" className="br-link-btn" data-t="replay-reset-seed" onClick={onResetSeed}>恢复默认种子</button>
            </div>
          )}
        </div>
      ) : (
        <div className="br-retry-bar ds-row-wrap-between">
          <div className="br-retry-copy ds-text2-xs">
            <strong className="br-retry-title">{isCustomSeed ? <>弹道随机种子 <span className="num nw">#{seed}</span></> : '默认弹道随机种子'}</strong>
            <p className="br-retry-desc">初始站位固定，换种子只影响弹道命中与散射。同一版本下，相同链接可复现本局。</p>
            {batch && <p className="br-retry-meta" data-t="replay-multi-intro">从默认种子派生 <span className="num nw">{batch.runs} 局</span>，不含当前局。</p>}
          </div>
          <div className="br-retry-actions ds-row-wrap">
            {isCustomSeed && onResetSeed && <button type="button" className="br-link-btn" data-t="replay-reset-seed" onClick={onResetSeed}>恢复默认种子</button>}
            {onRetrySeed && (
              <button type="button" className="br-sub-btn ds-surface" data-t="replay-retry-seed" onClick={() => !effectiveDeterministic && onRetrySeed()}>
                <Icon name="refresh-cw" /><span>换弹道随机种子重试</span>
              </button>
            )}
            {batch && (
              <button type="button" className={`br-sub-btn ds-surface${batchActive ? ' is-on' : ''}`} data-t="replay-multi-run" disabled={batchState.status === 'running'} onClick={batch.start} ref={runBtnRef}>
                <Icon name="chart-scatter" />
                <span>{batchState.status === 'running' ? '正在运行' : batchState.status === 'done' ? '重新运行' : '运行'} <span className="num nw">{batch.runs} 局</span></span>
              </button>
            )}
          </div>
        </div>
      )}

      {!effectiveDeterministic && batch && batchState.status === 'running' && (
        <div className="br-multi-status ds-subcard" role="status" aria-atomic="true" data-t="replay-multi-running">
          <div className="br-multi-status-row ds-row-wrap-between">
            <span>正在计算弹道波动（已完成 <span className="num nw">{batchState.completed} / {batchState.total} 局</span>）…</span>
            <button type="button" className="br-sub-btn ds-surface" data-t="replay-multi-cancel" onClick={batch.cancel}><Icon name="x" /><span>取消计算</span></button>
          </div>
          <div className="br-bar" aria-hidden="true">
            <div className="br-bar-fill is-a" style={{ width: `${Math.max(4, Math.min(100, (batchState.completed / Math.max(1, batchState.total)) * 100))}%` }} />
          </div>
        </div>
      )}

      {!effectiveDeterministic && batch && (batchState.status === 'cancelled' || batchState.status === 'error') && (
        <div className="br-multi-status ds-subcard ds-row-wrap-between" role="status" aria-atomic="true" data-t={batchState.status === 'cancelled' ? 'replay-multi-cancelled' : 'replay-multi-error'}>
          <span>
            {batchState.status === 'cancelled'
              ? '计算已取消。本局与回放位置已保留。'
              : `多局计算失败。本局与回放位置已保留。${batchState.message && /[\u4e00-\u9fff]/u.test(batchState.message) ? `（${batchState.message.trim()}）` : ''}`}
          </span>
          <div className="ds-row-wrap">
            <button type="button" className="br-sub-btn ds-surface" data-t={batchState.status === 'cancelled' ? 'replay-multi-rerun' : undefined} onClick={batch.start}>
              <span>{batchState.status === 'cancelled' ? <>重新运行 <span className="num nw">{batch.runs} 局</span></> : '重试多局计算'}</span>
            </button>
            <button type="button" className="br-link-btn" onClick={dismissAndRefocusRun}>关闭提示</button>
          </div>
        </div>
      )}

      {!effectiveDeterministic && batch && doneBatch && doneBatch.runs === 0 && (
        <div className="br-multi-panel br-multi-empty ds-subcard" data-t="replay-multi-empty" role="status" aria-atomic="true">
          <strong>没有有效样本。</strong>
          <p className="br-multi-note">本局与回放位置已保留，暂无占比和均值。</p>
          <div className="br-multi-empty-actions">
            <button type="button" className="br-sub-btn ds-surface" data-t="replay-multi-rerun-empty" onClick={batch.start}>
              <Icon name="chart-scatter" /><span>运行 <span className="num nw">{batch.runs} 局</span></span>
            </button>
            <button type="button" className="br-link-btn" data-t="replay-multi-dismiss-empty" onClick={dismissAndRefocusRun}>关闭提示</button>
          </div>
        </div>
      )}

      {!effectiveDeterministic && batch && doneBatch && doneBatch.runs > 0 && (
        <div className="br-multi-panel ds-subcard" data-t="replay-multi-panel" role="status" aria-atomic="true">
          <div className="br-multi-head">
            <div className="br-multi-title-group">
              <strong className="br-multi-title">另跑样本（不含当前局）</strong>
              <span className="br-multi-returned">有效返回 <span className="num nw">{doneRuns} / {doneRequestedRuns} 局</span></span>
            </div>
            {currentRun && (
              <span className="br-multi-current" data-t="replay-multi-current">
                {isCustomSeed ? <>当前单局 <span className="num nw">#{seed}</span></> : '当前默认单局'}：{formatCurrentRunOutcome(currentRun)}（<span className="num nw">{fmtFixed2(currentRun.duration)} 秒</span>）
              </span>
            )}
            <button type="button" className="br-link-btn br-multi-collapse" onClick={dismissAndRefocusRun}>收起</button>
          </div>
          <p className="br-multi-lead">占比与均值按实际返回的 <span className="num nw">{doneRuns} 局</span>计算（含未分）。初始站位固定，仅对弹道命中与散射抽样。不能推断实战胜率。</p>
          {envView && !envView.isDefault && (
            <p className={`br-multi-env-line${envView.hasAnyCivPassive ? ' is-good' : ''}`}>
              <span className={`br-multi-env${envView.hasAnyCivPassive ? ' is-good' : ''}`} data-t="replay-multi-env">
                环境：{renderEnvPhrase(envView.envAndMultPhrase)}
              </span>{' '}
              <span className="br-multi-env-note">已按此环境实算。</span>
            </p>
          )}
          <div className="br-multi-dist" data-t="replay-multi-dist" role="group" aria-label="弹道波动分布">
            {([['a', 'A 胜', doneBatch.aWins], ['b', 'B 胜', doneBatch.bWins], ['draw', '平局', doneBatch.draws], ['incomplete', '未分', doneBatch.incomplete]] as const).map(([key, label, count]) => (
              <div key={key} className="br-multi-dist-row">
                <span className="br-multi-dist-label">{label}</span>
                <span className="br-multi-dist-bar" aria-hidden="true"><i className={`is-${key}`} style={{ width: `${rawPct(count)}%` }} /></span>
                <span className="br-multi-dist-value num nw">{count} 局 · {pct(count)}%</span>
              </div>
            ))}
          </div>
          {doneBatch.incomplete > 0 && (
            <p className="br-multi-incomplete-note" data-t="replay-multi-incomplete">
              未分含对局超时 <span className="num nw">{timeoutCount} 局</span>、脱离接战 <span className="num nw">{disengagedCount} 局</span>。
            </p>
          )}
          <dl className="br-multi-grid">
            <div className="br-multi-kpi ds-surface">
              <dt>平均对局时长</dt>
              <dd className="br-multi-val num nw">{r1(doneBatch.duration.mean)} 游戏秒</dd>
              <dd className="br-multi-sub num nw">范围 {r1(doneBatch.duration.min)}–{r1(doneBatch.duration.max)} 游戏秒</dd>
            </div>
            {(
              [
                ['a', 'A', doneBatch.aAlive, doneBatch.aLostTotalMean, doneBatch.aDismountedAliveMean, doneBatch.aMountedLostTotalMean, doneBatch.aBuildingsAliveMean, buildingTotals?.aBuildings ?? 0, doneBatch.aGarrisonAliveMean, buildingTotals?.aGarrison ?? 0],
                ['b', 'B', doneBatch.bAlive, doneBatch.bLostTotalMean, doneBatch.bDismountedAliveMean, doneBatch.bMountedLostTotalMean, doneBatch.bBuildingsAliveMean, buildingTotals?.bBuildings ?? 0, doneBatch.bGarrisonAliveMean, buildingTotals?.bGarrison ?? 0],
              ] as const
            ).map(([sideKey, sideLabel, aliveStat, lostMean, disMean, mountedLostMean, bMean, bTotal, gMean, gTotal]) => (
              <div key={sideKey} className="br-multi-kpi ds-surface">
                <dt>{sideLabel} 平均剩余</dt>
                <dd className="br-multi-val num nw">{r1(aliveStat.mean)} 个</dd>
                {bMean !== undefined && bTotal > 0 && <dd className="br-multi-sub num nw" data-t={`replay-multi-bldg-${sideKey}`}>建筑均存 {r1(bMean)} / {bTotal} 座</dd>}
                {gMean !== undefined && gTotal > 0 && <dd className="br-multi-sub num nw" data-t={`replay-multi-gar-${sideKey}`}>驻军均存 {r1(gMean)} / {gTotal} 人</dd>}
                {disMean > 0 ? (
                  <>
                    <dd className="br-multi-sub is-good num nw" data-t={`replay-multi-dismount-${sideKey}`}>
                      {kind === 'mixed' ? `平均含 ${r1(disMean)} 下马` : `均 ${r1(Math.max(0, aliveStat.mean - disMean))} 骑 + ${r1(disMean)} 下马`}
                    </dd>
                    <dd className="br-multi-sub num nw">范围 {aliveStat.min}–{aliveStat.max} · 彻底均损 {Math.round(lostMean)}</dd>
                    <dd className="br-multi-sub is-warn num nw" data-t={`replay-multi-mounted-lost-${sideKey}`}>失马全损均损 {Math.round(mountedLostMean)}</dd>
                  </>
                ) : (
                  <dd className="br-multi-sub num nw">范围 {aliveStat.min}–{aliveStat.max} · 均损 {Math.round(lostMean)}</dd>
                )}
              </div>
            ))}
          </dl>
          <p className="br-multi-note ds-muted-xs">批量运行不改变当前局战果、回放位置、种子与分享链接。</p>
        </div>
      )}
    </div>
  );
}
