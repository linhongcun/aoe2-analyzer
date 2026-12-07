import type { DistanceTier, MapHerdPresetId, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';

/** Issue 1988 纯物理建模 6 键 canonical 共享状态（size / role / route / seed / herd，map 由页面层持有）。 */
export interface MapAnalysisState {
  readonly size: MapMatchSize;
  readonly role: MapPlayerRole;
  readonly route: MapSpatialRouteId | null;
  readonly seed: DistanceTier;
  readonly herd: MapHerdPresetId;
}

export interface MapWorkbenchActions {
  readonly patchState: (patch: Partial<MapAnalysisState>) => void;
  readonly switchSize: (size: MapMatchSize) => void;
  readonly switchRole: (role: MapPlayerRole) => void;
  readonly selectRoute: (routeId: MapSpatialRouteId) => void;
}

export interface MapPhysicalWorkbenchProps {
  readonly mapId: string;
  readonly model: MapPhysicalModel;
  readonly availableSizes?: readonly MapMatchSize[];
  readonly params: URLSearchParams;
  readonly onUpdateParams: (next: URLSearchParams) => void;
  readonly reselectToken?: number;
  /** Maps.tsx 在清洗旧链后保留的物理降级提示；缺省时回退当前地址解析提示。 */
  readonly statusNotice?: string;
}
