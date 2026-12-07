/**
 * 地图物理工作台视图模式与能力声明（Issue 1988）。
 * 零 React / 零 CORE / 零 ECO，由 MapPhysicalModel 与可用规模列表确定性派生。
 */
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import { hasRoleChoiceForMatchSize } from '../../domain/mapSpatial';

export type MapWorkbenchViewMode = 'closed_1v1' | 'closed_team' | 'open_1v1';

export interface MapWorkbenchCapabilities {
  readonly viewMode: MapWorkbenchViewMode;
  readonly isOpenMap: boolean;
  readonly isTeamSize: boolean;
  readonly availableSizes: readonly MapMatchSize[];
  readonly supportsMultiSize: boolean;
  readonly supportsRoleChoice: boolean;
}

export function resolveMapWorkbenchCapabilities(model: MapPhysicalModel, availableSizes: readonly MapMatchSize[]): MapWorkbenchCapabilities {
  const isOpenMap = model.topology.enclosedKind === 'open';
  const isTeamSize = model.matchSize !== '1v1';
  const viewMode: MapWorkbenchViewMode = isOpenMap ? 'open_1v1' : isTeamSize ? 'closed_team' : 'closed_1v1';
  return {
    viewMode,
    isOpenMap,
    isTeamSize,
    availableSizes,
    supportsMultiSize: availableSizes.length > 1,
    supportsRoleChoice: hasRoleChoiceForMatchSize(model.matchSize),
  };
}
