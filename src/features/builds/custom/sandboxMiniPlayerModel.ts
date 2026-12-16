import type { SandboxPlaybackStatus, SandboxReadingTab } from '../../../domain/sandboxTimelineContract';

export function resolveSandboxMiniPlayerEligibility({
  blocked,
  isFeasible,
  effectiveEndTenth,
  activeTab,
}: {
  readonly blocked: boolean;
  readonly isFeasible: boolean;
  readonly effectiveEndTenth: number;
  readonly activeTab: SandboxReadingTab;
}): boolean {
  return !blocked && isFeasible && effectiveEndTenth > 0 && activeTab === 'animation';
}

export interface SandboxMiniPlayerVisibilityInput {
  readonly eligible: boolean;
  readonly viewportWidth: number;
  readonly innerHeight: number;
  readonly playerBottom: number;
  readonly topbarBottom: number;
  readonly midGridTop: number;
  readonly panelBottom: number;
  readonly overlayOpen: boolean;
  readonly inputFocused: boolean;
}

export function resolveSandboxMiniPlayerVisibility(input: SandboxMiniPlayerVisibilityInput): boolean {
  if (!input.eligible || input.overlayOpen || input.inputFocused) return false;
  if (input.viewportWidth > 960) return false;
  return input.playerBottom <= input.topbarBottom && input.midGridTop < input.innerHeight - 60 && input.panelBottom > input.innerHeight;
}

export function sandboxMiniPlayLabel(playback: SandboxPlaybackStatus, currentTenth: number, effectiveEndTenth: number): '播放' | '暂停' | '重播' {
  if (playback === 'playing') return '暂停';
  return playback === 'ended' || currentTenth >= effectiveEndTenth ? '重播' : '播放';
}

export function sandboxMiniPlayIcon(label: '播放' | '暂停' | '重播'): 'play' | 'pause' | 'rotate-ccw' {
  if (label === '暂停') return 'pause';
  return label === '重播' ? 'rotate-ccw' : 'play';
}
