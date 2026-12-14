import type { SandboxOrderedStepItem, SandboxPlanIdentity } from './sandboxTimelineContract';

export type SandboxPracticeRate = 1 | 4 | 12;
export type SandboxPracticeStatus = 'idle' | 'running' | 'paused' | 'completed' | 'invalidated';
export type SandboxPracticeIdleReason = 'initial' | 'reset';
export type SandboxPracticePauseReason =
  | 'manual'
  | 'preview_play'
  | 'duel_modal'
  | 'editing'
  | 'clear_confirm'
  | 'clear_canceled'
  | 'all_views_hidden'
  | 'continuity_lost'
  | 'undo_from_completed';
export type SandboxPracticeInvalidationReason =
  | 'exited'
  | 'plan_changed'
  | 'plan_recomputed'
  | 'plan_stale'
  | 'plan_infeasible'
  | 'solve_error'
  | 'input_invalid'
  | 'no_confirmable_steps'
  | 'steps_unverifiable'
  | 'host_destroyed';
export type SandboxPracticeOperationLock = 'none' | 'duel_modal' | 'editing' | 'clear_confirm';
export type SandboxPracticeDeviationKind = 'early' | 'on_time' | 'late' | 'approx';

export type SandboxPracticeEligibility =
  | { readonly kind: 'eligible'; readonly totalConfirmable: number; readonly hasApproxOnly: boolean }
  | { readonly kind: 'no_plan' }
  | {
      readonly kind: 'plan_blocked';
      readonly reason: 'solving' | 'invalid_horizon' | 'invalid_config' | 'stale' | 'infeasible' | 'solve_error';
    }
  | { readonly kind: 'no_confirmable_steps' }
  | { readonly kind: 'steps_unverifiable' };

export interface SandboxPracticeStepRecord {
  readonly stepIndex: number;
  readonly displayStepNo: number;
  readonly confirmedAtTenth: number;
  readonly plannedStartTenth: number;
  readonly timePrecision: 'exact_0_1s' | 'approx';
  readonly deltaTenth: number | null;
  readonly deviationKind: SandboxPracticeDeviationKind;
  readonly confirmedSeq: number;
}

export interface SandboxPracticeSummaryCounts {
  readonly early: number;
  readonly onTime: number;
  readonly late: number;
  readonly approx: number;
}

export interface SandboxPracticeDerivedView {
  readonly totalConfirmable: number;
  readonly confirmedCount: number;
  readonly progressRatio: number;
  readonly currentStep: SandboxOrderedStepItem | null;
  readonly nextStep: SandboxOrderedStepItem | null;
  readonly latestRecord: SandboxPracticeStepRecord | null;
  readonly recordByStepIndex: Readonly<Record<number, SandboxPracticeStepRecord>>;
  readonly summaryCounts: SandboxPracticeSummaryCounts;
  readonly hasProgress: boolean;
  readonly canConfirm: boolean;
  readonly canUndo: boolean;
  readonly canResume: boolean;
}

export interface SandboxPracticeSessionState {
  readonly schemaVersion: 1;
  readonly hostInstanceId: string;
  readonly plan: SandboxPlanIdentity | null;
  readonly eligibility: SandboxPracticeEligibility;
  readonly sessionId: string;
  readonly revision: number;
  readonly panelOpen: boolean;
  readonly status: SandboxPracticeStatus;
  readonly idleReason: SandboxPracticeIdleReason | null;
  readonly pauseReason: SandboxPracticePauseReason | null;
  readonly invalidationReason: SandboxPracticeInvalidationReason | null;
  readonly operationLock: SandboxPracticeOperationLock;
  readonly accumulatedMs: number;
  readonly segmentStartedAtMs: number | null;
  readonly settledElapsedTenth: number;
  readonly rate: SandboxPracticeRate;
  readonly records: readonly SandboxPracticeStepRecord[];
  readonly visibleClientCount: number;
  readonly activeRemoteClientId: string | null;
  readonly activeRemoteConnectionEpoch: number | null;
  readonly derived: SandboxPracticeDerivedView;
}

export type SandboxPracticeClientKind = 'main' | 'inline_mini' | 'remote_window';

export interface SandboxPracticeCommandMeta {
  readonly sourceId: string;
  readonly clientKind: SandboxPracticeClientKind;
  readonly connectionEpoch: number;
  readonly commandId: string;
  readonly expectedResultGeneration: number;
  readonly expectedSessionId: string;
  readonly expectedRevision: number;
}

export type SandboxPracticeCommand =
  | { readonly type: 'START'; readonly meta: SandboxPracticeCommandMeta }
  | {
      readonly type: 'PAUSE';
      readonly meta: SandboxPracticeCommandMeta;
      readonly reason: SandboxPracticePauseReason;
      readonly freezeAccumulatedMs?: number;
    }
  | { readonly type: 'RESUME'; readonly meta: SandboxPracticeCommandMeta }
  | { readonly type: 'CONFIRM_STEP'; readonly meta: SandboxPracticeCommandMeta; readonly targetStepIndex: number }
  | { readonly type: 'UNDO_STEP'; readonly meta: SandboxPracticeCommandMeta; readonly targetStepIndex: number }
  | { readonly type: 'UNDO_LATEST'; readonly meta: SandboxPracticeCommandMeta; readonly expectedStepIndex: number }
  | { readonly type: 'SET_RATE'; readonly meta: SandboxPracticeCommandMeta; readonly rate: SandboxPracticeRate }
  | { readonly type: 'RESET'; readonly meta: SandboxPracticeCommandMeta }
  | { readonly type: 'EXIT'; readonly meta: SandboxPracticeCommandMeta };

export type SandboxPracticeCommandInput = SandboxPracticeCommand extends infer C
  ? C extends SandboxPracticeCommand
    ? Omit<C, 'meta'>
    : never
  : never;

export type SandboxPracticeRejectReason =
  | 'unauthorized_client'
  | 'forbidden_for_remote'
  | 'duplicate_command'
  | 'stale_generation'
  | 'stale_session'
  | 'stale_revision'
  | 'operation_locked'
  | 'invalid_status'
  | 'target_mismatch'
  | 'not_eligible';

export type SandboxPracticeDispatchResult =
  | {
      readonly ok: true;
      readonly commandId: string;
      readonly state: SandboxPracticeSessionState;
      readonly affectedRecord?: SandboxPracticeStepRecord;
    }
  | {
      readonly ok: false;
      readonly commandId: string;
      readonly reason: SandboxPracticeRejectReason;
      readonly latest: SandboxPracticeSessionState;
    };

export type SandboxPracticeRemoteRegistrationResult =
  | { readonly ok: true; readonly connectionEpoch: number; readonly state: SandboxPracticeSessionState }
  | { readonly ok: false; readonly reason: 'stale_session' | 'not_eligible'; readonly state: SandboxPracticeSessionState };

export interface SandboxPracticeClock {
  readonly now: () => number;
}

export interface SandboxPracticeStoreOptions {
  readonly clock?: SandboxPracticeClock;
  readonly hostInstanceId?: string;
  readonly mainClientId?: string;
  readonly initialMainVisible?: boolean;
}

export interface SandboxPracticeStore {
  readonly getState: () => SandboxPracticeSessionState;
  readonly getOrderedSteps: () => readonly SandboxOrderedStepItem[];
  readonly getLiveElapsedTenth: (nowMs?: number) => number;
  readonly getLiveElapsedMs: (nowMs?: number) => number;
  readonly hasLiveProgress: (nowMs?: number) => boolean;
  readonly subscribe: (listener: (state: SandboxPracticeSessionState) => void) => () => void;
  readonly dispatch: (cmd: SandboxPracticeCommand, nowMs?: number) => SandboxPracticeDispatchResult;
  readonly registerRemoteClient: (clientId: string) => SandboxPracticeRemoteRegistrationResult;
  readonly unregisterRemoteClient: (clientId: string, connectionEpoch: number, nowMs?: number) => void;
  readonly reportClientVisibility: (clientId: string, connectionEpoch: number, visible: boolean, nowMs?: number) => void;
  readonly syncPlan: (
    plan: SandboxPlanIdentity | null,
    orderedSteps: readonly SandboxOrderedStepItem[],
    eligibility: SandboxPracticeEligibility,
    invalidationHint?: SandboxPracticeInvalidationReason,
    nowMs?: number,
  ) => void;
  readonly setOperationLock: (
    lock: SandboxPracticeOperationLock,
    nowMs?: number,
    options?: { readonly fromClearCancel?: boolean },
  ) => void;
  readonly onSessionTerminated: (
    listener: (ev: {
      readonly sessionId: string;
      readonly reason: SandboxPracticeInvalidationReason | 'reset';
      readonly revokedRemoteClientId: string | null;
      readonly revokedConnectionEpoch: number | null;
    }) => void,
  ) => () => void;
  readonly destroy: (nowMs?: number) => void;
}

export interface SandboxPracticeWireBase {
  readonly protocol: 'sandbox-practice-v1';
  readonly hostInstanceId: string;
  readonly connectionEpoch: number;
  readonly authToken: string;
  readonly sentAtMs: number;
}

export type SandboxPracticeWireMessage =
  | (SandboxPracticeWireBase & { readonly kind: 'handshake_ready'; readonly clientId: string; readonly visible: boolean })
  | (SandboxPracticeWireBase & {
      readonly kind: 'snapshot_sync';
      readonly state: SandboxPracticeSessionState;
      readonly orderedSteps: readonly SandboxOrderedStepItem[];
      readonly liveElapsedMsAtSend: number;
    })
  | (SandboxPracticeWireBase & { readonly kind: 'command_submit'; readonly command: SandboxPracticeCommand })
  | (SandboxPracticeWireBase & { readonly kind: 'command_ack'; readonly result: SandboxPracticeDispatchResult; readonly liveElapsedMsAtSend: number })
  | (SandboxPracticeWireBase & { readonly kind: 'visibility_report'; readonly clientId: string; readonly visible: boolean })
  | (SandboxPracticeWireBase & { readonly kind: 'heartbeat_ping'; readonly seq: number })
  | (SandboxPracticeWireBase & { readonly kind: 'heartbeat_pong'; readonly seq: number; readonly visible: boolean })
  | (SandboxPracticeWireBase & { readonly kind: 'host_terminated'; readonly reason: SandboxPracticeInvalidationReason | 'reset'; readonly sessionId: string });
