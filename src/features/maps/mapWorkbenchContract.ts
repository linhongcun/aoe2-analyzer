import type { ReactNode, RefObject } from 'react';
import type { DistanceTier, MapHerdPresetId, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';

/** 纯物理建模 6 键 canonical 共享状态（size / role / route / seed / herd，map 由页面层持有）。 */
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
  /** 页面层当前正在请求的档位；切档在途时可能不同于 model.matchSize，用于点回原档撤销请求（issue 2624）。 */
  readonly requestedSize?: MapMatchSize;
  readonly params: URLSearchParams;
  readonly onUpdateParams: (next: URLSearchParams) => void;
  /** 页面清洗旧链后保留的物理降级提示；缺省时回退当前地址解析提示。 */
  readonly statusNotice?: string;
  /** 可选外部受控溯源展开态，供章节导航与辅栏入口同步控制。 */
  readonly provenanceOpen?: boolean;
  readonly onProvenanceOpenChange?: (open: boolean) => void;
  readonly provenanceDetailsRef?: RefObject<HTMLDetailsElement>;
  /** 窄屏在地形与空间距离区之后直显的沙盘去向卡槽。 */
  readonly mobileAfterSpatial?: ReactNode;
}
