/** 沙盘规划器状态机共享类型与无副作用小工具（issue 2620）。 */
import type { BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import type { CustomBuildOverrides, CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import type { NomadFirstVillagerTrialResult } from '../../../domain/nomadTrial';
import type { CustomBuildDraft } from './customBuildCodec';
import type { BaselineRecommendations } from './plannerAdapter';

export type SandboxCommitIntent =
  | 'formEdit'
  | 'explicitGenerate'
  | 'resultTweak'
  | 'counterfactualApply'
  | 'externalNav'
  | 'retry';

export type SandboxReplayState = 'idle' | 'solving' | 'ready' | 'error';
export type AutoPreviewPhase = 'idle' | 'loading' | 'ready' | 'cancelled' | 'error';

export type PendingUrlWrite = { readonly key?: string; readonly query: string; readonly navigationType: 'PUSH' | 'REPLACE' };

export type ExecuteSolveOptions = {
  focus?: boolean;
  message?: string;
  replace?: boolean;
  preserveLocationState?: unknown;
  skipUrlWrite?: boolean;
  isDefaultPreview?: boolean;
  preserveExplicitStep?: boolean;
  dontUpdateLastSolve?: boolean;
};

export type UpdateDraftOptions = {
  readonly intent?: SandboxCommitIntent;
  readonly autosolve?: boolean;
  readonly message?: string;
  readonly debounceMs?: number;
  readonly syncUrl?: boolean;
  readonly manual?: boolean;
};

export interface FailedMapSwitchIntent {
  readonly requiredModelId: string;
  readonly mutate: (draft: CustomBuildDraft) => CustomBuildDraft;
  readonly options: UpdateDraftOptions;
}

export const SOLVE_FAILED_COPY = '方案生成失败。已保留配置，请重试或返回修改。';
export const AUTO_PREVIEW_FAILED_COPY = '未能生成默认方案。请重试，或手动选择条件。';

export function computeSandboxReplayState(state: {
  hasError: boolean;
  isSolving: boolean;
  pendingInitialReplay: boolean;
  hasBundle: boolean;
}): SandboxReplayState {
  if (state.hasError) return 'error';
  if (state.isSolving || state.pendingInitialReplay) return 'solving';
  return state.hasBundle ? 'ready' : 'idle';
}

export type PlannerResultBundle =
  | {
      readonly kind: 'plan';
      readonly trialKind: 'bf_1v1' | null;
      readonly isDefaultPreview: boolean;
      readonly resultGeneration: number;
      readonly draft: CustomBuildDraft;
      readonly result: CustomBuildPlanResult;
      readonly baseline: CustomBuildPlanResult;
      readonly recommendations: BaselineRecommendations;
      readonly blackForestChoke: BlackForestChokeStatus | null;
    }
  | {
      readonly kind: 'nomad_trial';
      readonly trialKind: 'nomad_1v1';
      readonly draft: CustomBuildDraft;
      readonly nomadResult: NomadFirstVillagerTrialResult;
    };

export const onlyCivDiffers = (a: string, b: string): boolean => {
  const pa = new URLSearchParams(a);
  const pb = new URLSearchParams(b);
  pa.delete('civ');
  pb.delete('civ');
  return pa.toString() === pb.toString();
};

export const overridesSignature = (ov: CustomBuildOverrides | undefined): string => {
  if (!ov) return '';
  return JSON.stringify([
    ov.feudalClickVils ?? null,
    ov.feudalAddedVils ?? null,
    ov.castleAddedVils ?? null,
    ov.stoneStartVil ?? null,
    ov.goldStartVil ?? null,
    ov.heavyBuilders ?? null,
    ov.phaseSplits ?? null,
  ]);
};
