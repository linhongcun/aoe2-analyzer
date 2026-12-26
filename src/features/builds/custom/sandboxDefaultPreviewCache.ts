/**
 * 沙盘裸进默认基准方案单槽内存缓存（issue 2620）。
 * 写入四重守卫：isDefaultPreview && configKey === DEFAULT_CONFIG_KEY && !hasCustomOverrides && status === 'feasible'。
 * 同步缓存无微调基线 baseline，供暖缓存恢复后首次微调复用，避免重复求解基线。
 */
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import {
  cloneCustomBuildDraft,
  customBuildConfigKey,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  hasCustomOverrides,
  type CustomBuildDraft,
} from './customBuildCodec';
import type { BaselineRecommendations } from './plannerAdapter';

export const DEFAULT_SANDBOX_CONFIG_KEY = customBuildConfigKey(DEFAULT_CUSTOM_BUILD_DRAFT);

export interface CachedDefaultPreviewPlan {
  readonly kind: 'plan';
  readonly trialKind: null;
  readonly isDefaultPreview: true;
  readonly configKey: string;
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly baseline: CustomBuildPlanResult;
  readonly recommendations: BaselineRecommendations;
}

let cachedEntry: CachedDefaultPreviewPlan | null = null;

export function readDefaultPreviewCache(): CachedDefaultPreviewPlan | null {
  if (!cachedEntry) return null;
  return {
    ...cachedEntry,
    draft: cloneCustomBuildDraft({ ...cachedEntry.draft, step: null }),
  };
}

export function writeDefaultPreviewCache(input: {
  readonly isDefaultPreview: boolean;
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly baseline: CustomBuildPlanResult;
  readonly recommendations: BaselineRecommendations;
}): boolean {
  if (!input.isDefaultPreview) return false;
  if (input.result.status !== 'feasible') return false;
  if (hasCustomOverrides(input.draft.overrides)) return false;
  const key = customBuildConfigKey(input.draft);
  if (key !== DEFAULT_SANDBOX_CONFIG_KEY) return false;
  const cleanDraft = cloneCustomBuildDraft({ ...input.draft, step: null });
  cachedEntry = {
    kind: 'plan',
    trialKind: null,
    isDefaultPreview: true,
    configKey: key,
    draft: cleanDraft,
    result: input.result,
    baseline: input.baseline,
    recommendations: input.recommendations,
  };
  return true;
}

export function clearDefaultPreviewCacheForTest(): void {
  cachedEntry = null;
}
