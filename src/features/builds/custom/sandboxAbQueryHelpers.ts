/**
 * 从自由推演草稿构造 A/B 实验与深度编辑查询串的轻量辅助函数（供 SandboxAbWorkbench 转出）。
 */
import { cloneCustomBuildDraft, encodeCustomBuildQuery, type CustomBuildDraft } from './customBuildCodec';
import { cloneSandboxSide, encodeSandboxAbQuery, type SandboxSideConfig } from './sandboxAb';

export function buildAbQueryFromCustomDraft(
  draft: CustomBuildDraft,
  preservedFutureParams: readonly (readonly [string, string])[] = [],
  unknownParams: readonly (readonly [string, string])[] = [],
): string {
  const clean = { ...cloneCustomBuildDraft(draft), step: null };
  const side: SandboxSideConfig = { kind: 'custom', draft: clean };
  return encodeSandboxAbQuery({
    sideA: side,
    sideB: cloneSandboxSide(side),
    lastChangedKey: null,
    preservedFutureParams,
    unknownParams,
  });
}

export function buildCustomEditQueryFromDraft(
  draft: CustomBuildDraft,
  preservedFutureParams: readonly (readonly [string, string])[] = [],
  unknownParams: readonly (readonly [string, string])[] = [],
): string {
  return encodeCustomBuildQuery(draft, {
    generated: true,
    preservedFutureParams,
    unknown: unknownParams,
  });
}
