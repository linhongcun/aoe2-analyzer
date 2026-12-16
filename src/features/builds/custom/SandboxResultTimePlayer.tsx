import { useMemo } from 'react';
import type { BuildTimeline } from '../../../domain/buildSim';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { resolveTimelineKeyMarkers } from './sandboxTimelineMarkers';
import { SandboxTimePlayer } from './SandboxTimePlayer';
import type { SandboxReadingState } from './useSandboxReadingState';

export function useSandboxStepAvailability(reading: SandboxReadingState) {
  const firstStep = reading.orderedSteps[0];
  const lastStep = reading.orderedSteps[reading.orderedSteps.length - 1];
  return {
    canStepPrev: Boolean(
      firstStep && (reading.currentTenth > firstStep.startAtTenth || (reading.selectedStepIndex !== null && reading.selectedStepIndex !== firstStep.stepIndex)),
    ),
    canStepNext: Boolean(
      lastStep && (reading.currentTenth < lastStep.startAtTenth || (reading.selectedStepIndex !== null && reading.selectedStepIndex !== lastStep.stepIndex)),
    ),
  };
}

export function SandboxResultTimePlayer({
  reading,
  canPlay,
  timeline,
  firstCombatUnitAt,
}: {
  readonly reading: SandboxReadingState;
  readonly canPlay: boolean;
  readonly timeline: BuildTimeline | null;
  readonly firstCombatUnitAt: number | null;
}) {
  const { canStepPrev, canStepNext } = useSandboxStepAvailability(reading);
  const keyMarkers = useMemo(
    () => resolveTimelineKeyMarkers(timeline, reading.plan.effectiveEndSec, firstCombatUnitAt),
    [timeline, reading.plan.effectiveEndSec, firstCombatUnitAt],
  );
  return (
    <SandboxTimePlayer
      currentTenth={reading.currentTenth}
      displayTenth={reading.displayTenth}
      effectiveEndTenth={reading.plan.effectiveEndTenth}
      playback={reading.playback}
      rate={reading.rate}
      canPlay={canPlay}
      canStepPrev={canStepPrev}
      canStepNext={canStepNext}
      keyMarkers={keyMarkers}
      onSeekSec={(sec, opts) => reading.seekSec(sec, opts)}
      onPause={() => reading.pause(`已暂停在 ${formatSandboxClock(reading.currentSec)}`)}
      onTogglePlay={reading.togglePlay}
      onResetToStart={reading.resetToStart}
      onStepPrev={() => reading.stepBy('prev')}
      onStepNext={() => reading.stepBy('next')}
      onRateChange={reading.setRate}
    />
  );
}
