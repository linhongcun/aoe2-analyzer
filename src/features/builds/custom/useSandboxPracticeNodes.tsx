import { useCallback, useMemo } from 'react';
import type { Core } from '../../../data';
import { deviationShortText, formatPracticeClockTenth } from '../../../domain/sandboxPracticeCopy';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { PracticeNumericText } from './PracticeNumericText';
import { SandboxPracticeEntryBar } from './SandboxPracticeEntryBar';
import { SandboxPracticeMobileBar } from './SandboxPracticeMobileBar';
import { SandboxPracticePanel } from './SandboxPracticePanel';
import type { SandboxPracticeStepDecoration } from './sandboxPracticeTypes';
import type { useSandboxPracticeHost } from './useSandboxPracticeHost';

type PracticeHost = ReturnType<typeof useSandboxPracticeHost>;

function rowUndoable(host: PracticeHost): boolean {
  const status = host.state.status;
  return (status === 'running' || status === 'paused' || status === 'completed') && host.state.operationLock === 'none';
}

function PracticeRowInfo({
  item,
  host,
}: {
  readonly item: SandboxOrderedStepItem;
  readonly host: PracticeHost;
}) {
  const record = host.state.derived.recordByStepIndex[item.stepIndex];
  if (record) {
    return (
      <div className={`sbx-practice-row-info is-${record.deviationKind}`} data-testid={`sbx-practice-row-record-${item.stepIndex}`}>
        <span className="sbx-practice-row-check">
          <Icon name="check" /> 已记 <span className="num nw">{formatPracticeClockTenth(record.confirmedAtTenth)}</span>
        </span>
        <span className="sbx-practice-row-deviation"><PracticeNumericText text={deviationShortText(record)} /></span>
        <button
          type="button"
          className="sbx-practice-row-undo"
          data-testid={`sbx-practice-row-undo-${item.stepIndex}`}
          aria-label={`撤销第 ${item.displayStepNo} 步的确认`}
          disabled={!rowUndoable(host)}
          onClick={(event) => {
            event.stopPropagation();
            host.undoStep(item.stepIndex);
          }}
        >
          撤销
        </button>
      </div>
    );
  }
  if (host.state.derived.currentStep?.stepIndex === item.stepIndex && host.state.panelOpen) {
    return (
      <div className="sbx-practice-row-info is-current" data-testid={`sbx-practice-row-current-${item.stepIndex}`}>
        <span className="sbx-practice-current-row-badge">当前任务</span>
        <span>未记录</span>
      </div>
    );
  }
  if (host.state.panelOpen) {
    return (
      <div className="sbx-practice-row-info is-future" data-testid={`sbx-practice-row-future-${item.stepIndex}`}>
        <span>未记录</span>
        <span>仅供查看</span>
      </div>
    );
  }
  return null;
}

export function useSandboxPracticeNodes({
  host,
  onModifyGoal,
  onRegenerate,
  core,
}: {
  readonly host: PracticeHost;
  readonly core: Core;
  readonly onModifyGoal: () => void;
  readonly onRegenerate: () => void;
}) {
  const getCommandContext = useCallback(
    () => {
      const live = host.store.getState();
      return { sessionId: live.sessionId, revision: live.revision, targetStepIndex: live.derived.currentStep?.stepIndex ?? null };
    },
    [host.store],
  );
  const entrySlot = <SandboxPracticeEntryBar state={host.state} onStart={() => host.startPractice()} onModifyGoal={onModifyGoal} onRegenerate={onRegenerate} />;
  const practiceOpen = host.state.panelOpen && host.state.status !== 'invalidated' && host.state.eligibility.kind === 'eligible';
  const panel = practiceOpen ? (
    <SandboxPracticePanel
      state={host.state}
      core={core}
      orderedSteps={host.orderedSteps}
      liveElapsedTenth={host.liveElapsedTenth}
      announcement={host.announcement}
      onStart={host.startPractice}
      onPause={host.pausePractice}
      onResume={host.resumePractice}
      onConfirm={host.confirmStep}
      onUndoLatest={host.undoLatest}
      onSetRate={host.setRate}
      onReset={host.requestReset}
      onExit={host.requestExit}
      onReveal={host.revealCurrent}
      getCommandContext={getCommandContext}
    />
  ) : null;
  const mobileBar = practiceOpen ? (
    <SandboxPracticeMobileBar
      state={host.state}
      liveElapsedTenth={host.liveElapsedTenth}
      overlayOpen={host.overlayOpen}
      onConfirm={host.confirmStep}
      onStart={host.startPractice}
      onPause={host.pausePractice}
      onResume={host.resumePractice}
      getCommandContext={getCommandContext}
    />
  ) : null;

  const decoration = useMemo<SandboxPracticeStepDecoration | undefined>(() => {
    if (!practiceOpen) return undefined;
    const current = host.state.derived.currentStep;
    const filteredOut = Boolean(current && host.readingSnapshot?.filter === 'key' && !current.isKeyNode);
    return {
      currentStepIndex: current?.stepIndex ?? null,
      recordByStepIndex: host.state.derived.recordByStepIndex,
      renderAfterRow: (item) => <PracticeRowInfo item={item} host={host} />,
      recoveryStrip: filteredOut && current ? (
        <div className="sbx-practice-filtered-current" data-testid="sbx-practice-filtered-current">
          <span>
            当前任务 · 第 <span className="num nw">{current.displayStepNo}</span> 步已隐藏
          </span>
          <button type="button" onClick={host.revealCurrent}>
            找到这一步
          </button>
        </div>
      ) : undefined,
    };
  }, [host, practiceOpen]);

  return { entrySlot, panel, mobileBar, decoration, practiceOpen };
}
