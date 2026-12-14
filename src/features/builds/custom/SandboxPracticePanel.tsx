import { useRef } from 'react';
import type {
  SandboxPracticeRate,
  SandboxPracticeSessionState,
  SandboxPracticeStepRecord,
} from '../../../domain/sandboxPracticeContract';
import {
  actionFactLines,
  actionGuidanceLines,
  deviationLongText,
  deviationShortText,
  distanceText,
  formatPracticeClockTenth,
  pauseReasonText,
  practiceStatusLabel,
} from '../../../domain/sandboxPracticeCopy';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import type { Core } from '../../../data';
import { PracticeNumericText } from './PracticeNumericText';
import { sameSandboxPracticeCommandContext, type SandboxPracticeCommandContext } from './sandboxPracticeTypes';
import { Icon } from '../../../shared/ui/Icon';

const RATE_OPTIONS: readonly SandboxPracticeRate[] = [1, 4, 12];
const RES_LABELS = { food: '食', wood: '木', gold: '金', stone: '石', build: '建', harassed: '扰', idle: '闲' } as const;

function stepVillagersParts(step: SandboxOrderedStepItem): readonly string[] {
  return (Object.keys(RES_LABELS) as Array<keyof typeof RES_LABELS>)
    .filter((key) => step.stepVillagers[key] !== 0)
    .map((key) => `${RES_LABELS[key]} ${step.stepVillagers[key]}`);
}

function resolvePracticeEntityLabel(core: Core, entityKind: string | undefined, entityId: number | undefined, fallback: string): string {
  if (entityId === undefined) return fallback;
  if (entityKind === 'unit') return core.unitById[entityId]?.zh ?? fallback;
  if (entityKind === 'building') return core.buildingById[entityId]?.zh ?? fallback;
  if (entityKind === 'tech') return core.techById[entityId]?.zh ?? fallback;
  return fallback;
}

function StepFacts({ step, core }: { readonly step: SandboxOrderedStepItem; readonly core: Core }) {
  const facts = actionFactLines(step, (kind, id, fallback) => resolvePracticeEntityLabel(core, kind, id, fallback));
  if (!facts.costLineZh && !facts.eventLineZh) return null;
  return (
    <div className="sbx-practice-subevents" aria-label="当前步骤扣费与时刻">
      {facts.costLineZh ? <p className="sbx-practice-costline"><PracticeNumericText text={facts.costLineZh} /></p> : null}
      {facts.eventLineZh ? <p className="sbx-practice-eventline"><PracticeNumericText text={facts.eventLineZh} /></p> : null}
    </div>
  );
}

function CurrentTask({
  state,
  liveElapsedTenth,
  onReveal,
  core,
}: {
  readonly state: SandboxPracticeSessionState;
  readonly liveElapsedTenth: number;
  readonly onReveal: () => void;
  readonly core: Core;
}) {
  const step = state.derived.currentStep;
  if (state.status === 'completed') {
    const counts = state.derived.summaryCounts;
    return (
      <section className="sbx-practice-current is-complete" aria-label="本轮完成摘要">
        <span className="sbx-practice-complete-icon" aria-hidden="true">
          <Icon name="check" />
        </span>
        <strong>本轮已全部确认</strong>
        <p>计时已停止。可逐步查看记录，撤销后手动继续。</p>
        <p className="sbx-practice-complete-counts">
          早记 <span className="num nw">{counts.early}</span>　同刻 <span className="num nw">{counts.onTime}</span>　晚记{' '}
          <span className="num nw">{counts.late}</span>
          {counts.approx > 0 ? (
            <>
              　仅约时 <span className="num nw">{counts.approx}</span>
            </>
          ) : null}
        </p>
      </section>
    );
  }
  if (!step) return null;
  const guidance = actionGuidanceLines(step);
  const distance = distanceText(step, liveElapsedTenth);
  const villagers = stepVillagersParts(step);
  const next = state.derived.nextStep;
  return (
    <section className="sbx-practice-current" aria-label="当前任务">
      <div className="sbx-practice-current-head">
        <span className="sbx-practice-now-label">现在做</span>
        <span className="sbx-practice-current-badge num nw">第 {step.displayStepNo} 步</span>
        {step.timePrecision === 'exact_0_1s' && step.sameTickTotal > 1 ? (
          <span className="sbx-practice-current-row-badge num nw">同刻 {step.sameTickPos}/{step.sameTickTotal}</span>
        ) : null}
        <button type="button" className="sbx-practice-find-row" data-testid="sbx-practice-reveal" onClick={onReveal}>
          找原行 <Icon name="crosshair" />
        </button>
      </div>
      <h3><PracticeNumericText text={step.noteZh} /></h3>
      <div className="sbx-practice-plan-row">
        <span>
          计划开始{step.timePrecision === 'approx' ? ' 约 ' : ' '}
          <span className="num nw">{formatPracticeClockTenth(step.startAtTenth)}</span>
        </span>
        {distance ? <span className="sbx-practice-distance num nw">{distance}</span> : null}
      </div>
      {guidance.length > 0 ? (
        <div className="sbx-practice-guidance">
          {guidance.map((line) => (
            <p key={line}><PracticeNumericText text={line} /></p>
          ))}
        </div>
      ) : null}
      <StepFacts step={step} core={core} />
      {villagers.length > 0 ? (
        <div className="sbx-practice-villagers">
          <span>本步分民</span>
          <div>
            {villagers.map((part) => (
              <span key={part} className="num nw">
                {part}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <p className="sbx-practice-next">
        <span className="sbx-practice-next-label">接下来</span>
        {next ? (
          <>
            <span className="sbx-practice-next-body">
              第 <span className="num nw">{next.displayStepNo}</span> 步 · <PracticeNumericText text={next.noteZh} />
            </span>
            <span className="sbx-practice-next-time num nw">
              {next.startAtTenth === step.startAtTenth ? '同刻 ' : ''}
              {formatPracticeClockTenth(next.startAtTenth)}
            </span>
          </>
        ) : (
          <span className="sbx-practice-next-body">没有下一步</span>
        )}
      </p>
    </section>
  );
}

function LatestRecordBlock({ record }: { readonly record: SandboxPracticeStepRecord | null }) {
  if (!record) return <p className="sbx-practice-latest">本轮暂无记录</p>;
  return (
    <div className={`sbx-practice-latest is-${record.deviationKind}`} data-testid="sbx-practice-latest-record">
      <p>
        第 <span className="num nw">{record.displayStepNo}</span> 步 · 已记{' '}
        <span className="num nw">{formatPracticeClockTenth(record.confirmedAtTenth)}</span>
      </p>
      <p><PracticeNumericText text={deviationLongText(record)} /></p>
    </div>
  );
}

function ConfirmStepButton({
  state,
  onConfirm,
  getCommandContext,
}: {
  readonly state: SandboxPracticeSessionState;
  readonly onConfirm: (stepIndex: number) => void;
  readonly getCommandContext: () => SandboxPracticeCommandContext;
}) {
  const step = state.derived.currentStep;
  const confirmIntentRef = useRef<SandboxPracticeCommandContext | null>(null);
  if (!step || state.status === 'completed' || state.status === 'idle') return null;
  return (
    <button
      type="button"
      className="sbx-practice-confirm"
      data-testid="sbx-practice-confirm"
      disabled={!state.derived.canConfirm}
      onPointerDown={() => {
        confirmIntentRef.current = getCommandContext();
      }}
      onKeyDown={(event) => {
        if (event.repeat || event.nativeEvent.isComposing) event.preventDefault();
      }}
      onClick={() => {
        const rendered: SandboxPracticeCommandContext = { sessionId: state.sessionId, revision: state.revision, targetStepIndex: step.stepIndex };
        const locked = confirmIntentRef.current ?? rendered;
        confirmIntentRef.current = null;
        if (!sameSandboxPracticeCommandContext(locked, rendered) || !sameSandboxPracticeCommandContext(getCommandContext(), rendered)) return;
        onConfirm(step.stepIndex);
      }}
    >
      <Icon name="check" /> 确认第 <span className="num nw">{step.displayStepNo}</span> 步
    </button>
  );
}

export function SandboxPracticePanel({
  state,
  orderedSteps,
  liveElapsedTenth,
  announcement,
  onStart,
  onPause,
  onResume,
  onConfirm,
  onUndoLatest,
  onSetRate,
  onReset,
  onExit,
  onReveal,
  core,
  getCommandContext,
}: {
  readonly state: SandboxPracticeSessionState;
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
  readonly core: Core;
  readonly getCommandContext: () => SandboxPracticeCommandContext;
  readonly liveElapsedTenth: number;
  readonly announcement: string;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onConfirm: (stepIndex: number) => void;
  readonly onUndoLatest: () => void;
  readonly onSetRate: (rate: SandboxPracticeRate) => void;
  readonly onReset: (trigger: HTMLElement | null) => void;
  readonly onExit: (trigger: HTMLElement | null) => void;
  readonly onReveal: () => void;
}) {
  const notice =
    state.status === 'idle' && state.idleReason === 'reset' && announcement.startsWith('已重置')
      ? announcement
      : state.status === 'paused' && (announcement.startsWith('已撤销') || announcement.startsWith('已取消'))
        ? announcement
        : state.status === 'paused'
          ? pauseReasonText(state.pauseReason)
          : null;
  const latest = state.derived.latestRecord;
  return (
    <aside className="sbx-practice-panel" data-testid="sbx-practice-panel" aria-labelledby="sbx-practice-heading">
      <header className="sbx-practice-head">
        <div className="sbx-practice-title-row">
          <h2 id="sbx-practice-heading" tabIndex={-1}>
            计时跟练
          </h2>
          <p className={`sbx-practice-status is-${state.status}`}>{practiceStatusLabel(state.status)}</p>
        </div>
        <div className="sbx-practice-top-actions">
          <button
            type="button"
            data-testid="sbx-practice-reset"
            disabled={state.status === 'idle' || state.status === 'invalidated'}
            onClick={(event) => onReset(event.currentTarget)}
          >
            重置
          </button>
          <button type="button" data-testid="sbx-practice-exit" onClick={(event) => onExit(event.currentTarget)}>
            退出
          </button>
        </div>
      </header>

      <div className="sbx-practice-metrics">
        <div className="sbx-practice-clock-wrap" role="timer" aria-live="off" aria-label="练习用时">
          <span className="sbx-practice-metric-label">练习用时</span>
          <span className="sbx-practice-clock num nw" data-testid="sbx-practice-clock">
            {formatPracticeClockTenth(liveElapsedTenth)}
          </span>
        </div>
        <div className="sbx-practice-confirmed">
          <span className="sbx-practice-metric-label">已确认</span>
          <strong className="num nw">
            {state.derived.confirmedCount} <small>/ {state.derived.totalConfirmable} 步</small>
          </strong>
        </div>
      </div>
      <div className="sbx-practice-progress" role="group" aria-label={`已确认 ${state.derived.confirmedCount} / ${state.derived.totalConfirmable} 步`}>
        <span className="sr-only">
          已确认 {state.derived.confirmedCount} / {state.derived.totalConfirmable} 步
        </span>
        <span className="sbx-practice-progress-track" aria-hidden="true">
          <span style={{ width: `${Math.round(state.derived.progressRatio * 100)}%` }} />
        </span>
      </div>

      {state.status === 'running' || state.status === 'paused' || state.status === 'idle' ? (
        <div className="sbx-practice-rate-row" role="group" aria-label="练习速度">
          <span>练习速度</span>
          <div>
            {RATE_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                className={state.rate === rate ? 'is-on' : undefined}
                aria-pressed={state.rate === rate}
                data-testid={`sbx-practice-rate-${rate}`}
                disabled={state.status === 'idle'}
                onClick={() => onSetRate(rate)}
              >
                <span className="num nw">{rate}×</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {notice ? <p className="sbx-practice-pause-note">{notice}</p> : null}
      {state.eligibility.kind === 'eligible' && state.eligibility.hasApproxOnly ? (
        <p className="sbx-practice-approx-note">仅有约时，不比较早晚。</p>
      ) : null}

      <CurrentTask state={state} liveElapsedTenth={liveElapsedTenth} onReveal={onReveal} core={core} />
      {state.status !== 'completed' ? <p className="sbx-practice-confirm-note">开始做这一步时再确认。只记录按键时间。</p> : null}

      {state.status !== 'completed' && state.status !== 'invalidated' ? (
        <div className="sbx-practice-controls" role="group" aria-label="跟练控制">
          {state.status === 'idle' ? (
            <button type="button" className="is-primary" data-testid="sbx-practice-panel-start" onClick={onStart}>
              <Icon name="play" /> 开始跟练
            </button>
          ) : state.status === 'running' ? (
            <button type="button" data-testid="sbx-practice-pause" onClick={onPause}>
              <Icon name="pause" /> 暂停
            </button>
          ) : (
            <button type="button" data-testid="sbx-practice-resume" disabled={!state.derived.canResume} onClick={onResume}>
              <Icon name="play" /> 继续
            </button>
          )}
          <ConfirmStepButton state={state} onConfirm={onConfirm} getCommandContext={getCommandContext} />
        </div>
      ) : null}

      {state.status === 'completed' ? <p className="sbx-practice-compare-note">只比较按键与计划开始时间。</p> : null}
      <div className="sbx-practice-latest-row">
        <LatestRecordBlock record={latest} />
        <button type="button" data-testid="sbx-practice-undo-latest" disabled={!state.derived.canUndo} onClick={onUndoLatest}>
          <Icon name="rotate-ccw" /> {latest ? <>撤销第 <span className="num nw">{latest.displayStepNo}</span> 步</> : '撤销'}
        </button>
      </div>

      <details className="sbx-practice-keynodes">
        <summary>计划关键节点</summary>
        <p>按练习用时对照。到点不会自动确认。</p>
        <KeyNodeList orderedSteps={orderedSteps} liveElapsedTenth={liveElapsedTenth} state={state} />
      </details>
      <div className="sr-only" role="status" aria-live="polite" data-testid="sbx-practice-live">
        {announcement}
      </div>
    </aside>
  );
}

function KeyNodeList({
  orderedSteps,
  liveElapsedTenth,
  state,
}: {
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
  readonly liveElapsedTenth: number;
  readonly state: SandboxPracticeSessionState;
}) {
  const keyNodes = orderedSteps.filter((step) => step.isKeyNode);
  if (keyNodes.length === 0) return <p className="sbx-practice-keynode-empty">这份方案没有额外关键节点。</p>;
  return (
    <div className="sbx-practice-keynode-list">
      {keyNodes.map((step) => {
        const record = state.derived.recordByStepIndex[step.stepIndex];
        const comparison = record
          ? deviationShortText(record)
          : step.timePrecision === 'approx'
            ? '仅约时'
            : liveElapsedTenth >= step.startAtTenth
              ? '已到点'
              : '未到点';
        return (
          <div key={step.stepIndex} className="sbx-practice-keynode-row">
            <span className="num nw">{formatPracticeClockTenth(step.startAtTenth)}</span>
            <span>{step.noteZh}</span>
            <span>{comparison}</span>
          </div>
        );
      })}
    </div>
  );
}
