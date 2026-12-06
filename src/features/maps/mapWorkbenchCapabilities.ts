/**
 * 地图物理工作台视图模式与能力声明（Issue 1952；为后续 Issue 1958 开放图预留零冲突扩展口）。
 * 100% 零 React / 零 CORE / 零 ECO，由 MapPhysicalModel 与可用规模列表确定性派生。
 */
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import { hasRoleChoiceForMatchSize } from '../../domain/mapSpatial';

export type MapWorkbenchViewMode = 'closed_1v1' | 'closed_team' | 'open_1v1';

export interface MapWorkbenchCapabilities {
  readonly viewMode: MapWorkbenchViewMode;
  readonly isOpenMap: boolean;
  readonly hasPerimeterWall: boolean;
  readonly isTeamSize: boolean;
  readonly availableSizes: readonly MapMatchSize[];
  readonly supportsMultiSize: boolean;
  readonly supportsRoleChoice: boolean;
  readonly supportsGoldposScout: boolean;
  readonly supportsWallRangeOverlay: boolean;
  readonly supports1v1WallLedgers: boolean;
  readonly supportsArenaTactics: boolean;
}

export function resolveMapWorkbenchCapabilities(model: MapPhysicalModel, availableSizes: readonly MapMatchSize[]): MapWorkbenchCapabilities {
  const isOpenMap = model.topology.enclosedKind === 'open';
  const hasPerimeterWall = !isOpenMap && model.startingAssets.initialPresetWall && model.topology.wallThicknessTiles > 0;
  const isTeamSize = model.matchSize !== '1v1';
  const viewMode: MapWorkbenchViewMode = isOpenMap ? 'open_1v1' : isTeamSize ? 'closed_team' : 'closed_1v1';

  return {
    viewMode,
    isOpenMap,
    hasPerimeterWall,
    isTeamSize,
    availableSizes,
    supportsMultiSize: availableSizes.length > 1,
    supportsRoleChoice: hasRoleChoiceForMatchSize(model.matchSize),
    supportsGoldposScout: hasPerimeterWall,
    supportsWallRangeOverlay: hasPerimeterWall,
    supports1v1WallLedgers: viewMode === 'closed_1v1',
    supportsArenaTactics: viewMode === 'closed_1v1' && model.mapId === 'arena',
  };
}
