import { useRef } from 'react';
import type { SandboxPracticeSessionState } from '../../../domain/sandboxPracticeContract';
import { formatPracticeClockTenth, practiceStatusLabel } from '../../../domain/sandboxPracticeCopy';
import { Icon } from '../../../shared/ui/Icon';
import { sameSandboxPracticeCommandContext, type SandboxPracticeCommandContext } from './sandboxPracticeTypes';

function focusPracticePanel() {
  const heading = document.getElementById('sbx-practice-heading');
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  heading?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  heading?.focus({ preventScroll: true });
}

export function SandboxPracticeMobileBar({
  state,
  liveElapsedTenth,
  overlayOpen,
  onConfirm,
  onStart,
  onPause,
  onResume,
  getCommandContext,
}: {
  readonly state: SandboxPracticeSessionState;
  readonly liveElapsedTenth: number;
  readonly overlayOpen: boolean;
  readonly getCommandContext: () => SandboxPracticeCommandContext;
  readonly onConfirm: (stepIndex: number) => void;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
}) {
  const current = state.derived.currentStep;
  const confirmIntentRef = useRef<SandboxPracticeCommandContext | null>(null);
  const completed = state.status === 'completed';
  return (
    <div className={`cbo-mobile-actions sbx-practice-mobile-bar${overlayOpen ? ' is-popup-open' : ''}`} data-testid="sbx-practice-mobile-bar">
      <button type="button" className="cbo-mobile-secondary sbx-practice-mobile-status" data-testid="sbx-practice-mobile-status" onClick={focusPracticePanel}>
        <span className="num nw">{formatPracticeClockTenth(liveElapsedTenth)}</span>
        <small>{practiceStatusLabel(state.status)}</small>
      </button>
      {completed ? (
        <button type="button" className="cbo-mobile-primary sbx-practice-mobile-review" data-testid="sbx-practice-mobile-review" onClick={focusPracticePanel}>
          <Icon name="flag" /> 查看本轮记录
        </button>
      ) : state.status === 'idle' ? (
        <button type="button" className="cbo-mobile-primary" data-testid="sbx-practice-mobile-start" onClick={onStart}>
          <Icon name="play" /> 开始跟练
        </button>
      ) : (
        <>
          {state.status === 'running' ? (
            <button type="button" className="sbx-practice-mobile-toggle" data-testid="sbx-practice-mobile-pause" aria-label="暂停跟练" onClick={onPause}>
              <Icon name="pause" />
            </button>
          ) : (
            <button type="button" className="sbx-practice-mobile-toggle" data-testid="sbx-practice-mobile-resume" aria-label="继续跟练" disabled={!state.derived.canResume} onClick={onResume}>
              <Icon name="play" />
            </button>
          )}
          {current ? (
            <button
              type="button"
              className="cbo-mobile-primary sbx-practice-mobile-confirm"
              data-testid="sbx-practice-mobile-confirm"
              disabled={!state.derived.canConfirm}
              onPointerDown={() => {
                confirmIntentRef.current = getCommandContext();
              }}
              onKeyDown={(event) => {
                if (event.repeat || event.nativeEvent.isComposing) event.preventDefault();
              }}
              onClick={() => {
                const rendered: SandboxPracticeCommandContext = { sessionId: state.sessionId, revision: state.revision, targetStepIndex: current.stepIndex };
                const locked = confirmIntentRef.current ?? rendered;
                confirmIntentRef.current = null;
                if (!sameSandboxPracticeCommandContext(locked, rendered) || !sameSandboxPracticeCommandContext(getCommandContext(), rendered)) return;
                onConfirm(current.stepIndex);
              }}
            >
              <Icon name="check" /> 确认第 <span className="num nw">{current.displayStepNo}</span> 步
            </button>
          ) : (
            <button type="button" className="cbo-mobile-primary" disabled>
              <Icon name="check" /> 本轮完成
            </button>
          )}
        </>
      )}
    </div>
  );
}
