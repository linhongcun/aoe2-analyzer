/**
 * 自定义开局 URL 起始牲畜（herd）编解码与顶栏同步辅助（Issue 1908）。
 * 严守零 ECO 静态可达，由 customBuildCodec 与 useCustomBuildPlanner 共享。
 */
import { getMapModelIndex } from '../../../data/mapModelsIndex';
import { DEFAULT_MAP_HERD_PRESET_ID, isMapHerdPresetId } from '../../../domain/mapHerdPresets';
import type { MapHerdPresetId } from '../../../domain/mapModelTypes';

export interface CustomBuildHerdDecodeResult {
  readonly herd: MapHerdPresetId;
  readonly notice: string | null;
  readonly shouldCleanHerd: boolean;
}

export function supportsMapHerdChoice(mapId: string | null): boolean {
  if (mapId === null) return false;
  const idx = getMapModelIndex(mapId, '1v1');
  return Boolean(idx && !idx.isScatteredNomad && idx.townCenterCount > 0 && idx.hasHerdChoice);
}

export function resolveTopBarHerd(sp: URLSearchParams, mapId: string | null): MapHerdPresetId {
  if (supportsMapHerdChoice(mapId) && sp.get('herd')?.trim() === 'cow') return 'cow';
  return DEFAULT_MAP_HERD_PRESET_ID;
}

export function decodeCustomBuildHerd(rawHerd: string | null, mapId: string | null): CustomBuildHerdDecodeResult {
  if (rawHerd === null) return { herd: DEFAULT_MAP_HERD_PRESET_ID, notice: null, shouldCleanHerd: false };
  const trimmed = rawHerd.trim();
  if (!isMapHerdPresetId(trimmed)) {
    return {
      herd: DEFAULT_MAP_HERD_PRESET_ID,
      notice: '起始牲畜参数无效，已回落为 8 羊',
      shouldCleanHerd: true,
    };
  }
  if (!supportsMapHerdChoice(mapId)) {
    return {
      herd: DEFAULT_MAP_HERD_PRESET_ID,
      notice: '起始牲畜仅在支持牲畜变体的已建模地图下可选，已按 8 羊计算',
      shouldCleanHerd: true,
    };
  }
  return { herd: trimmed, notice: null, shouldCleanHerd: false };
}

export function encodeCustomBuildHerd(draft: { readonly mapId: string | null; readonly herd: MapHerdPresetId }): string | null {
  return supportsMapHerdChoice(draft.mapId) && draft.herd === 'cow' ? 'cow' : null;
}
