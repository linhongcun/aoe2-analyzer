/** 盈亏平衡标题、环境快照、快速估算卡与当前战场 2D 结论/任务控制卡。 */
import type { RefObject } from 'react';
import type { BreakEvenResult } from '../../../domain/breakEven';
import { BREAK_EVEN_2D_MAX_PROBE_RUNS, type BreakEven2dAnalysis, type BreakEven2dSample, type BreakEven2dTaskPhase } from '../../../domain/breakEven2d';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { buildBreakEvenVerdictView, narrowestKnownLine, probeButtonLabel, type BreakEvenSnapshot } from '../logic/breakEven2dView';
import { STOP_LABELS } from './ContactSummary';
import { NumericText } from './NumericText';

export interface BreakEvenHeaderAndVerdictsProps {
  readonly snapshot: BreakEvenSnapshot;
  readonly quick: BreakEvenResult;
  readonly stale: boolean;
  readonly analysis: BreakEven2dAnalysis;
  readonly samples: ReadonlyMap<number, BreakEven2dSample>;
  readonly taskPhase: BreakEven2dTaskPhase;
  readonly panelHeadingRef: RefObject<HTMLHeadingElement>;
  readonly verdictHeadingRef: RefObject<HTMLHeadingElement>;
  readonly cancelButtonRef: RefObject<HTMLButtonElement>;
  readonly retryButtonRef: RefObject<HTMLButtonElement>;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
  readonly onStartProbe: () => void;
}

function SideLine({ side, count }: { side: BreakEvenSnapshot['aSide']; count?: number }) {
  return (
    <span className="be-side-line">
      <UnitIcon u={side.unit} />
      <span>
        <b>{count !== undefined ? <span className="num nw">B × {count}</span> : 'A'} · {side.civZh} {side.unitZh}</b>
        <small>
          {side.ageZh} · <NumericText text={side.techLabel} />
          {side.relics > 0 && <> · 驻守 <span className="num nw">{side.relics} 件</span>圣物</>}
          {side.kite && ' · 边走边射'}
        </small>
      </span>
    </span>
  );
}

function QuickEstimateCard({ quick, stale }: { quick: BreakEvenResult; stale: boolean }) {
  return (
    <section className="bx-card bx-est" aria-label="快速解析估算">
      <h3><Icon name="calculator" /> {stale ? '上次计算 · 快速解析估算' : '快速解析估算 · 开阔平地'}<span className="duel-engine-pill is-fallback">快速解析</span></h3>
      {quick.interrupted ? (
        <div className="be-cap"><b>盈亏平衡计算中止</b><span>A 方 <span className="num nw">{quick.interrupted.n} 个单位</span>一档未完成。{quick.interrupted.result.reason}</span></div>
      ) : quick.n !== null ? (
        <>
          <p className="be-hero"><span>A 方</span> <strong className="be-n num nw" data-t="be-n">{quick.n} 人</strong></p>
          <p className="be-sub" data-t="be-sub">仅按快速解析，<span className="num nw">{quick.n}–{quick.cap} 人</span>各档均胜。</p>
        </>
      ) : (
        <div className="be-cap" data-t="be-cap">
          <b><span className="num nw">{quick.cap} 个</span>以内未找到稳定获胜门槛</b>
          <span>下方保留 A 方 <span className="num nw">{quick.cap} 个单位</span>的估算战损。</span>
        </div>
      )}
      <p className="note">不计高地、散阵、窄口、友伤及 2D 特色机制。</p>
      {quick.incomplete && <p className="note">A 方 <span className="num nw">{quick.incomplete.n} 个单位</span>一档{STOP_LABELS[quick.incomplete.status]}。</p>}
    </section>
  );
}

function TaskControl({ taskPhase, samples, analysis, stale, cancelButtonRef, retryButtonRef, onCancel, onRetry, onStartProbe }: BreakEvenHeaderAndVerdictsProps) {
  if (stale) return null;
  const retained = samples.size;
  if (taskPhase.status === 'auto-running' || taskPhase.status === 'probing') {
    const isProbe = taskPhase.status === 'probing';
    const max = isProbe ? taskPhase.budget : Math.max(1, taskPhase.total);
    return (
      <div className="bx-task bx-progress" data-t="be-progress" data-kind={isProbe ? 'probe' : undefined}>
        <div className="bx-task-copy">
          <b>{isProbe ? <>已探测 <span className="num nw">{taskPhase.completed} / {taskPhase.budget} 档</span></> : '正在复核临界档'}</b>
          <span>
            {!isProbe && <>已复核 <span className="num nw">{taskPhase.completed} / {taskPhase.total} 档</span>{taskPhase.currentN !== null && <> · 正在复核 <span className="num nw">A × {taskPhase.currentN}</span></>}</>}
            {isProbe && <>{taskPhase.currentN !== null && <>正在复核 <span className="num nw">A × {taskPhase.currentN}</span> · </>}最多另测 <span className="num nw">{BREAK_EVEN_2D_MAX_PROBE_RUNS} 档</span>，限时 <span className="num nw">15 秒</span>。可随时取消。</>}
          </span>
          <progress value={taskPhase.completed} max={max} aria-label={isProbe ? '探测进度' : '自动复核进度'} />
        </div>
        <button type="button" className="be-sec" data-t="be-cancel" ref={cancelButtonRef} onClick={onCancel}>{isProbe ? '取消探测' : '取消复核'}</button>
      </div>
    );
  }
  if (taskPhase.status === 'cancelled' || taskPhase.status === 'limit-runs' || taskPhase.status === 'limit-timeout' || taskPhase.status === 'error') {
    const isProbe = taskPhase.status === 'limit-runs' || taskPhase.status === 'limit-timeout' || taskPhase.mode === 'probe';
    const dataT = taskPhase.status === 'cancelled' ? 'be-cancelled' : taskPhase.status === 'limit-runs' ? 'be-limit-runs' : taskPhase.status === 'limit-timeout' ? 'be-limit-timeout' : 'be-error';
    return (
      <div className="bx-task bx-note" data-t={dataT}>
        <span>
          {taskPhase.status === 'error' ? (
            <><b>{taskPhase.error.errorKind === 'timeout' ? '后台超时，该档未完成' : '后台异常，该档未完成'}</b><small><NumericText text={taskPhase.error.message} /></small></>
          ) : (
            <>
              <b>{taskPhase.status === 'cancelled' ? (isProbe ? '已取消探测' : '已取消复核') : <NumericText text={taskPhase.status === 'limit-runs' ? '已达 12 局上限' : '已到 15 秒时限'} />}</b>
              {' '}· 保留 <span className="num nw">{retained} 档</span>结果
              {taskPhase.status !== 'cancelled' && <small><NumericText text={narrowestKnownLine(samples)} /></small>}
            </>
          )}
        </span>
        <button type="button" className="be-sec" data-t="be-retry" ref={retryButtonRef} onClick={onRetry}>{isProbe ? '重试探测' : '重试复核'}</button>
      </div>
    );
  }
  if (taskPhase.status === 'done' && taskPhase.mode === 'probe') {
    return (
      <div className="bx-task bx-done" data-t="be-probe-done">
        探测完成 · 另测 <span className="num nw">{taskPhase.probeRunsUsed} 档</span>
        {analysis.testedRangeText && <> · 已测人数 · <span className="num nw">{analysis.testedRangeText} 人</span></>}
      </div>
    );
  }
  if (analysis.probeDirection) {
    return (
      <div className="bx-task bx-probe-entry" data-t="be-probe-entry">
        <button type="button" className="be-sec" data-t="be-probe-start" onClick={onStartProbe}><Icon name="arrow-right" /> <NumericText text={probeButtonLabel(analysis.probeDirection)} /></button>
        <small>每次最多另测 <span className="num nw">12 档</span>，限时 <span className="num nw">15 秒</span></small>
      </div>
    );
  }
  return null;
}

export function BreakEvenHeaderAndVerdicts(props: BreakEvenHeaderAndVerdictsProps) {
  const { snapshot, quick, stale, analysis, taskPhase, panelHeadingRef, verdictHeadingRef } = props;
  const verdict = buildBreakEvenVerdictView(analysis, quick, snapshot.nb);
  const pendingTitle = taskPhase.status === 'probing' ? '探测中' : taskPhase.status === 'auto-running' ? '复核中' : analysis.autoIncomplete ? '复核未完成' : '等待复核';
  return (
    <>
      <h2 className="be-title" ref={panelHeadingRef} tabIndex={-1}><Icon name="scale" /> 盈亏平衡点 <span className="be-title-side">B 方人数固定</span></h2>
      <div className="be-sum" data-t="be-sum">
        <SideLine side={snapshot.aSide} />
        <SideLine side={snapshot.bSide} count={snapshot.nb} />
        <p className="be-conditions">
          {snapshot.conditions.map((item) => (
            <span key={item} className="be-cond">{item.startsWith('种子 #') ? <>种子 <span className="num nw">#{snapshot.seed}</span></> : <NumericText text={item} />}</span>
          ))}
        </p>
      </div>
      <div className="be-result-grid">
        <QuickEstimateCard quick={quick} stale={stale} />
        <section className="bx-card bx-2d" data-t="be-verdict" aria-label="当前战场 2D 复核">
          <h3 ref={verdictHeadingRef} tabIndex={-1}><Icon name={verdict?.icon ?? 'clock'} /> {stale ? '上次战场 2D' : '当前战场 2D'} · {verdict?.title ?? pendingTitle}<span className="duel-engine-pill">2D 逐单位仿真</span></h3>
          {verdict ? <div className={`bx-verdict-copy is-${verdict.tone}`}>{verdict.lines.map((line) => <p key={line}><NumericText text={line} /></p>)}</div> : <p className="note">2D 复核尚无完整结论，完成后只汇总已返回档位。</p>}
          {analysis.testedCount > 0 && <p className="bx-tested-note">已测 <span className="num nw">{analysis.testedCount} 档</span>{analysis.testedRangeText && <> · <span className="num nw">{analysis.testedRangeText} 人</span></>}</p>}
          <TaskControl {...props} />
        </section>
      </div>
    </>
  );
}
