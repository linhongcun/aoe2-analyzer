/**
 * 沙盘 1v1 物理模型按需加载唯一推导纯函数（issue 2624）。
 * openingPreset 改为必传，在 tsc --strict 编译期阻断误传整份 CustomBuildDraft。
 */
import { hasMapModel } from '../../../data/mapModelsIndex';
import type { StartConditionPresetId } from '../../../domain/sandboxStartConfig';
import type { CustomBuildDraft } from './customBuildCodec';

export function resolveRequiredSandboxMapModelId(input: {
  readonly mapId: string | null;
  readonly openingPreset: StartConditionPresetId | null;
}): string | null {
  if (input.mapId && hasMapModel(input.mapId, '1v1')) return input.mapId;
  if (input.mapId === null && input.openingPreset === 'nomad') return 'nomad';
  return null;
}

/** 全仓草稿唯一适配入口：初判、提交复核、POP 与重试统一走此函数。 */
export const requiredForDraft = (d: CustomBuildDraft): string | null =>
  resolveRequiredSandboxMapModelId({ mapId: d.mapId, openingPreset: d.opening.preset });

/** 供 CustomBuildLoader 首挂 Promise.all 使用（与 sandboxStartCodec 对齐）。 */
export function resolveInitialSandboxMapModelIdFromSearch(search: string): string | null {
  const sp = new URLSearchParams(search);
  const rawMap = sp.get('map')?.trim() ?? '';
  if (rawMap && hasMapModel(rawMap, '1v1')) return rawMap;
  if (!rawMap && sp.get('sv')?.trim() === '1' && sp.get('sp')?.trim() === 'nomad') return 'nomad';
  return null;
}
