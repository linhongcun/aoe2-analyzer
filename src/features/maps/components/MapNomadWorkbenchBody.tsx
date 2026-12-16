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
import type { MapSpatialRenderer, MapWorkbenchLayoutRenderer } from './MapWorkbenchLayout';

export interface MapNomadWorkbenchBodyProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly renderLayout?: MapWorkbenchLayoutRenderer;
  readonly renderSpatial?: MapSpatialRenderer;
}

const renderNomadSpecificSlot = (props: MapSpecificPhysicalSlotProps) => <MapNomadPhysicalSlot {...props} />;

export function MapNomadWorkbenchBody({ model, seed, calibration, renderLayout, renderSpatial }: MapNomadWorkbenchBodyProps) {
  const topology = <MapNomadTopologySvg model={model} seed={seed} calibration={calibration} />;
  const panel = <MapNomadSpatialPanel model={model} seed={seed} calibration={calibration} />;
  const spatial = renderSpatial ? (
    renderSpatial(topology, panel, 'nomad')
  ) : (
    <div className="map-wb-spatial-grid is-nomad">
      {topology}
      {panel}
    </div>
  );
  const rest = (
    <>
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

  if (renderLayout) return <>{renderLayout({ spatial, rest })}</>;
  return (
    <>
      {spatial}
      {rest}
    </>
  );
}
