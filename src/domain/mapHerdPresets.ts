/**
 * 1v1 地图可放牧起始牲畜预设查询与单头食物量解析（Issue 1908）。
 * 保持 100% 零 ECO / 零运行时外部依赖，确保 mapAnalysisParams、customBuildCodec、
 * savedBuildsStore、BuildOrderList 等冷载入口绝不静态可达 data/game/eco.json。
 */
import type { EcoData } from './buildSim';
import type { MapHerdPreset, MapHerdPresetId, MapPhysicalModel } from './mapModelTypes';

export const DEFAULT_MAP_HERD_PRESET_ID: MapHerdPresetId = 'sheep';
export const MAP_HERD_PRESET_IDS: readonly MapHerdPresetId[] = ['sheep', 'cow'] as const;

export function isMapHerdPresetId(value: unknown): value is MapHerdPresetId {
  return value === 'sheep' || value === 'cow';
}

export function getMapHerdPresets(model: MapPhysicalModel | null | undefined): readonly MapHerdPreset[] {
  return model?.zones.inside.naturalFood.herdPresets ?? [];
}

export function hasMapHerdChoice(model: MapPhysicalModel | null | undefined): boolean {
  return getMapHerdPresets(model).length > 1;
}

export function resolveMapHerdPreset(model: MapPhysicalModel | null | undefined, herd?: MapHerdPresetId): MapHerdPreset | null {
  const presets = getMapHerdPresets(model);
  if (presets.length === 0) return null;
  const targetId: MapHerdPresetId = isMapHerdPresetId(herd)
    ? herd
    : (model?.zones.inside.naturalFood.defaultHerd ?? DEFAULT_MAP_HERD_PRESET_ID);
  return presets.find((p) => p.id === targetId) ?? presets.find((p) => p.id === DEFAULT_MAP_HERD_PRESET_ID) ?? presets[0] ?? null;
}

export function resolveLivestockUnitFood(
  eco: Pick<EcoData, 'animals' | 'civSupply'>,
  herd: MapHerdPresetId,
): number {
  const amount = herd === 'cow' ? eco.civSupply?.gurjaraMill?.livestock?.cow?.food : eco.animals?.sheep?.food;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    throw new Error(
      herd === 'cow'
        ? '固定经济数据缺少牛单体食物量：eco.civSupply.gurjaraMill.livestock.cow.food'
        : '固定经济数据缺少羊单体食物量：eco.animals.sheep.food',
    );
  }
  return amount;
}
