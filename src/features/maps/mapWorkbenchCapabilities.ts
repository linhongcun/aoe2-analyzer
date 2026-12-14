/**
 * 地图物理工作台视图模式与能力声明（Issue 1988 / Issue 1994）。
 * 零 React / 零 CORE / 零 ECO，由 MapPhysicalModel 与可用规模列表确定性派生。
 */
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import { hasRoleChoiceForModel } from '../../domain/mapSpatial';
import { resolveSandboxMapCapability, type SandboxMapCapability } from '../../domain/sandboxMapCapability';

export type MapWorkbenchViewMode = 'closed_1v1' | 'closed_team' | 'open_1v1' | 'open_team' | 'forest_choke' | 'nomad' | 'unsupported';

export interface MapWorkbenchCapabilities {
  readonly viewMode: MapWorkbenchViewMode;
  readonly isOpenMap: boolean;
  readonly isForestChoke: boolean;
  readonly isTeamSize: boolean;
  readonly isScatteredNomad: boolean;
  readonly isSupportedViewMode: boolean;
  readonly supportsSandbox: boolean;
  readonly sandboxCapability: SandboxMapCapability;
  readonly hasMultiSeedCalibration: boolean;
  readonly availableSizes: readonly MapMatchSize[];
  readonly supportsMultiSize: boolean;
  readonly supportsRoleChoice: boolean;
}

function detectMultiSeedCalibration(model: MapPhysicalModel): boolean {
  for (const metric of Object.values(model.distances)) {
    if (metric?.status === 'known' && metric.samples?.isMultiSeedCalibrated === true) return true;
  }
  if (model.spatialRoutes?.some((r) => r.metric.status === 'known' && r.metric.samples?.isMultiSeedCalibrated === true)) {
    return true;
  }
  const profiles = [
    model.goldExposureStats,
    model.elevationProfile,
    model.enclosureProfile,
    model.opennessProfile,
    model.chokepointProfile,
    model.nomadProfile,
  ];
  return profiles.some((p) => p?.isMultiSeedCalibrated === true);
}

export function resolveMapWorkbenchCapabilities(model: MapPhysicalModel, availableSizes: readonly MapMatchSize[]): MapWorkbenchCapabilities {
  const enclosedKind = model.topology.enclosedKind;
  const isOpenMap = enclosedKind === 'open';
  const isForestChoke = enclosedKind === 'forest_choke';
  const isClosedWall = enclosedKind === 'full_wall' || enclosedKind === 'mixed_wall_forest';
  const isTeamSize = model.matchSize !== '1v1';
  const isScatteredNomad = (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';

  let viewMode: MapWorkbenchViewMode = 'unsupported';
  if (isScatteredNomad) {
    viewMode = 'nomad';
  } else {
    if (isOpenMap) viewMode = isTeamSize ? 'open_team' : 'open_1v1';
    else if (isForestChoke) viewMode = 'forest_choke';
    else if (isClosedWall) viewMode = isTeamSize ? 'closed_team' : 'closed_1v1';
  }

  const sandboxCapability = resolveSandboxMapCapability(model.mapId, model.matchSize);
  const supportsSandbox = sandboxCapability.canSolveDirectly || sandboxCapability.convertibleTo1v1 !== null;

  return {
    viewMode,
    isOpenMap,
    isForestChoke,
    isTeamSize,
    isScatteredNomad,
    isSupportedViewMode: viewMode !== 'unsupported',
    supportsSandbox,
    sandboxCapability,
    hasMultiSeedCalibration: detectMultiSeedCalibration(model),
    availableSizes,
    supportsMultiSize: availableSizes.length > 1,
    supportsRoleChoice: hasRoleChoiceForModel(model),
  };
}
