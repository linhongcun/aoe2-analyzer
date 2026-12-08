/**
 * 标准游牧（Nomad）工作台主躯干装配容器（Issue 1998）。
 * 依次编排：单幅 2D 环海拓扑 + 板块一散民落城卡 → 共享 MapBaseStatsSection 挂载板块二双卡 → 板块三全岛离散账本。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { MapBaseStatsSection, type MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapNomadPhysicalSlot } from './MapNomadPhysicalSlot';
import { MapNomadSpatialPanel } from './MapNomadSpatialPanel';
import { MapNomadTopologySvg } from './MapNomadTopologySvg';
import { MapNomadZoneLedger } from './MapNomadZoneLedger';

export interface MapNomadWorkbenchBodyProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly onJumpToProvenance?: () => void;
}

const renderNomadSpecificSlot = (props: MapSpecificPhysicalSlotProps) => <MapNomadPhysicalSlot {...props} />;

export function MapNomadWorkbenchBody({ model, seed, calibration, onJumpToProvenance }: MapNomadWorkbenchBodyProps) {
  return (
    <>
      <div className="map-wb-spatial-grid is-nomad">
        <MapNomadTopologySvg model={model} seed={seed} calibration={calibration} onJumpToProvenance={onJumpToProvenance} />
        <MapNomadSpatialPanel model={model} seed={seed} calibration={calibration} />
      </div>
      <MapBaseStatsSection
        model={model}
        role="solo"
        seed={seed}
        calibration={calibration}
        sectionTitle="靠海分层、落城 15 格可及资源与外环渔场实测"
        renderSpecificSlot={renderNomadSpecificSlot}
      />
      <MapNomadZoneLedger model={model} seed={seed} />
    </>
  );
}
