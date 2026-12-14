import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxNarrativeState } from '../../../domain/sandboxReadingModel';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { SandboxTimePlayer } from './SandboxTimePlayer';
import type { SandboxReadingState } from './useSandboxReadingState';

export function SandboxResultTimePlayer({
  reading,
  canPlay,
  sameTickSiblings,
  narrative,
}: {
  readonly reading: SandboxReadingState;
  readonly canPlay: boolean;
  readonly sameTickSiblings: readonly SandboxOrderedStepItem[];
  readonly narrative: SandboxNarrativeState;
}) {
  const firstStep = reading.orderedSteps[0];
  const lastStep = reading.orderedSteps[reading.orderedSteps.length - 1];
  return (
    <SandboxTimePlayer
      currentTenth={reading.currentTenth}
      displayTenth={reading.displayTenth}
      effectiveEndTenth={reading.plan.effectiveEndTenth}
      isHoverPreview={reading.hoverTenth !== null && reading.playback !== 'playing' && !reading.isCursorLocked}
      playback={reading.playback}
      rate={reading.rate}
      canPlay={canPlay}
      canStepPrev={Boolean(firstStep && (reading.currentTenth > firstStep.startAtTenth || (reading.selectedStepIndex !== null && reading.selectedStepIndex !== firstStep.stepIndex)))}
      canStepNext={Boolean(lastStep && (reading.currentTenth < lastStep.startAtTenth || (reading.selectedStepIndex !== null && reading.selectedStepIndex !== lastStep.stepIndex)))}
      activeStep={reading.focusedStep}
      sameTickSiblings={sameTickSiblings}
      narrative={narrative}
      onSeekSec={(sec, opts) => reading.seekSec(sec, opts)}
      onPause={() => reading.pause(`已暂停在 ${formatSandboxClock(reading.currentSec)}`)}
      onTogglePlay={reading.togglePlay}
      onResetToStart={reading.resetToStart}
      onStepPrev={() => reading.stepBy('prev')}
      onStepNext={() => reading.stepBy('next')}
      onRateChange={reading.setRate}
      onSelectStep={(idx) => reading.selectStep(idx, { seekToStart: true })}
    />
  );
}
