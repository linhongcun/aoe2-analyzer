/** 沙盘求解执行与初始状态构造纯函数（无 React，issue 2620）。 */
import type { Core } from '../../../data';
import { ECO } from '../../../data/eco';
import { getLoadedMapModel, loadMapModel } from '../../../data/mapModelsLoader';
import { evaluateBlackForestChoke } from '../../../domain/blackForestTrial';
import { getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import { resolveOpeningState, type CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { runNomadFirstVillagerTrial } from '../../../domain/nomadTrial';
import { resolveSandboxMapCapability } from '../../../domain/sandboxMapCapability';
import type { Trees } from '../../../domain/types';
import { hasPendingSandboxLegacyClean, isStrictEmptySandboxSearch } from '../sandboxLegacyKeys';
import { reconcileDraftForCivAge, type rulesForCustomBuild } from './customBuildCatalog';
import {
  cloneCustomBuildDraft, customBuildConfigKey, decodeCustomBuildQuery, hasCustomOverrides,
  type CustomBuildDraft,
} from './customBuildCodec';
import { planDraft, recommendationsFromResult, stripDraftOverrides } from './plannerAdapter';
import { writeDefaultPreviewCache } from './sandboxDefaultPreviewCache';
import {
  isSandboxAutoPreviewCancelled, readSandboxHistoryEntry, type SandboxHistoryEntrySnapshot, type SandboxResolvedBundleRef,
} from './sandboxHistoryStore';
import { requiredForDraft } from './sandboxMapModelRequirement';
import { overridesSignature, type ExecuteSolveOptions, type PlannerResultBundle } from './sandboxPlannerHelpers';

const copyDraft = (draft: CustomBuildDraft) => cloneCustomBuildDraft(draft);

export const bundleRefFromBundle = (b: PlannerResultBundle | null): SandboxResolvedBundleRef =>
  !b ? null
    : b.kind === 'plan' ? { kind: 'plan', isDefaultPreview: b.isDefaultPreview, bundleDraft: copyDraft(b.draft), trialKind: b.trialKind }
    : { kind: 'nomad_trial', bundleDraft: copyDraft(b.draft) };

export function computeInitialPlannerState(input: {
  readonly ctx: { readonly core: Core; readonly trees: Trees };
  readonly rulesFor: ReturnType<typeof rulesForCustomBuild>;
  readonly query: string;
  readonly locationKey: string;
  readonly initialAutoPreviewCancelled?: boolean;
}) {
  const sp = new URLSearchParams(input.query);
  const snap = readSandboxHistoryEntry(input.locationKey, input.query);
  const decoded = decodeCustomBuildQuery(sp, input.rulesFor);
  const reconciled = reconcileDraftForCivAge(input.ctx, snap ? snap.draft : decoded.draft);
  const cancelledOnMount =
    Boolean(input.initialAutoPreviewCancelled) ||
    Boolean(snap?.cancelledAutoPreview) ||
    isSandboxAutoPreviewCancelled(input.locationKey);
  const isStrictEmpty = isStrictEmptySandboxSearch(sp);
  return {
    ...decoded,
    draft: reconciled.draft,
    notices: snap ? [] : [...decoded.notices, ...reconciled.notices],
    historySnap: snap,
    cancelledOnMount,
    isStrictEmpty,
    initialKey: input.locationKey,
    initialQuery: input.query,
    initialAutoPreviewPhase: snap?.resolvedBundleRef
      ? ('ready' as const)
      : cancelledOnMount && isStrictEmpty
        ? ('cancelled' as const)
        : isStrictEmpty && !hasPendingSandboxLegacyClean(sp) && !snap
          ? ('loading' as const)
          : ('idle' as const),
    initialEditingPlan: Boolean(snap?.editingPlan || (cancelledOnMount && isStrictEmpty && !snap?.resolvedBundleRef)),
  };
}

export function resolveSolveInput(
  curBundle: PlannerResultBundle | null,
  input: CustomBuildDraft,
  opts: ExecuteSolveOptions,
): CustomBuildDraft {
  const configChanged = Boolean(curBundle) && customBuildConfigKey(curBundle!.draft) !== customBuildConfigKey(input);
  const overridesChanged =
    Boolean(curBundle) && overridesSignature(curBundle!.draft.overrides) !== overridesSignature(input.overrides);
  // 主动改配置或有效 overrides 清旧步号；外部深链显式 step 通过 preserveExplicitStep 保留（issue 2620）。
  const shouldDropOldStep = opts.preserveExplicitStep !== true && (configChanged || overridesChanged);
  return shouldDropOldStep ? { ...copyDraft(input), step: null } : input;
}

export function computeNextSolveBundle(params: {
  readonly ctx: { readonly core: Core; readonly trees: Trees };
  readonly solveInput: CustomBuildDraft;
  readonly opts: ExecuteSolveOptions;
  readonly baselineCache: Map<string, CustomBuildPlanResult>;
  readonly nextGen: () => number;
  readonly curSearch: string;
}): { readonly bundle: PlannerResultBundle; readonly nomadWriteGenerated: boolean | null } {
  const { ctx, solveInput, opts, baselineCache, nextGen, curSearch } = params;
  const cap = resolveSandboxMapCapability(solveInput.mapId, solveInput.mapId ? '1v1' : null);

  if (cap.kind === 'nomad_first_vil_trial') {
    const opening = resolveOpeningState({
      config: solveInput.opening,
      civ: solveInput.civ,
      effectiveMapId: 'nomad',
      core: ctx.core,
      eco: ECO,
      tier: solveInput.tier,
    });
    const nomadResult = runNomadFirstVillagerTrial({
      civ: solveInput.civ,
      opening,
      tier: solveInput.tier,
      loom: solveInput.loom,
      targetAge: solveInput.targetAge,
      eco: ECO,
    });
    return {
      bundle: { kind: 'nomad_trial', trialKind: 'nomad_1v1', draft: copyDraft(solveInput), nomadResult },
      nomadWriteGenerated: nomadResult.status === 'blocked' ? null : nomadResult.status === 'completed',
    };
  }

  const result = planDraft(ctx, solveInput);
  const baseDraft = stripDraftOverrides(solveInput);
  const baseKey = customBuildConfigKey(baseDraft);
  let baseline = baselineCache.get(baseKey);
  if (!baseline) {
    baseline = hasCustomOverrides(solveInput.overrides) ? planDraft(ctx, baseDraft) : result;
    if (baselineCache.size >= 8) baselineCache.delete(baselineCache.keys().next().value!);
    baselineCache.set(baseKey, baseline);
  }
  const isBfTrial = cap.kind === 'forest_choke_trial';
  const isDefaultPreview = Boolean(opts.isDefaultPreview && !isBfTrial && result.status === 'feasible');
  const recommendations = recommendationsFromResult(baseline);
  if (isDefaultPreview && isStrictEmptySandboxSearch(new URLSearchParams(curSearch))) {
    writeDefaultPreviewCache({ isDefaultPreview: true, draft: solveInput, result, baseline, recommendations });
  }
  return {
    bundle: {
      kind: 'plan',
      trialKind: isBfTrial ? 'bf_1v1' : null,
      isDefaultPreview,
      resultGeneration: nextGen(),
      draft: copyDraft(solveInput),
      result,
      baseline,
      recommendations,
      blackForestChoke: isBfTrial ? evaluateBlackForestChoke(getSandboxEconomyMapModel('black-forest'), solveInput.civ, ECO, solveInput.tier) : null,
    },
    nomadWriteGenerated: null,
  };
}

export function loadMissingModelsForHistory(snap: SandboxHistoryEntrySnapshot): Promise<unknown> | null {
  const needed = new Set<string>();
  const draftModel = requiredForDraft(snap.draft);
  if (draftModel && !getLoadedMapModel(draftModel, '1v1')) needed.add(draftModel);
  const bundleModel = snap.resolvedBundleRef ? requiredForDraft(snap.resolvedBundleRef.bundleDraft) : null;
  if (bundleModel && !getLoadedMapModel(bundleModel, '1v1')) needed.add(bundleModel);
  return needed.size === 0 ? null : Promise.all([...needed].map((id) => loadMapModel(id, '1v1')));
}
