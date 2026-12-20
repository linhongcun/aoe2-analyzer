/** 开放图（1v1 / 2v2 / 3v3 / 4v4）纯物理工作台主体编排（Issue 1988 / Issue 1995 / Issue 1996）。 */
import { useMemo, type ReactNode } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import type { MapPhysicalModel, MapSpatialRouteId, MapZoneResourceSummary } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { OpenTeamTopologyLayout } from '../mapOpenTeamTopologyLayout';
import { computeOpenTopologyLayout } from '../mapOpenTopologyLayout';
import type { SpatialRoutePairCard } from '../mapSpatialUi';
import type { MapAnalysisState } from '../mapWorkbenchContract';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { MapArabiaOpennessSlot } from './MapArabiaOpennessSlot';
import { MapBaseStatsSection, type MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapOpen1v1SpatialPanel } from './MapOpen1v1SpatialPanel';
import { MapOpenTeamRoutesPanel } from './MapOpenTeamRoutesPanel';
import { MapOpenTeamTopologySvg } from './MapOpenTeamTopologySvg';
import { MapOpenTopologySvg } from './MapOpenTopologySvg';
import type { MapSpatialRenderer, MapWorkbenchLayoutRenderer } from './MapWorkbenchLayout';
import { MapZoneLedger } from './MapZoneLedger';

const renderArabiaOpennessSlot = (props: MapSpecificPhysicalSlotProps) => <MapArabiaOpennessSlot {...props} />;

export interface MapOpenWorkbenchBodyProps {
  readonly model: MapPhysicalModel;
  readonly state: MapAnalysisState;
  readonly zoneSummary: MapZoneResourceSummary;
  readonly calibration: MapCalibrationSummary;
  readonly spatialCards: readonly SpatialRoutePairCard[];
  readonly activeSpatialCard: SpatialRoutePairCard | null;
  readonly openTeamLayout: OpenTeamTopologyLayout | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
  readonly renderLayout?: MapWorkbenchLayoutRenderer;
  readonly renderSpatial?: MapSpatialRenderer;
  readonly herdChoice?: ReactNode;
}

export function MapOpenWorkbenchBody({
  model,
  state,
  zoneSummary,
  calibration,
  spatialCards,
  activeSpatialCard,
  openTeamLayout,
  onSelectRoute,
  renderLayout,
  renderSpatial,
  herdChoice,
}: MapOpenWorkbenchBodyProps) {
  const isTeam = model.matchSize !== '1v1';
  const openTopoLayout = useMemo(() => (isTeam ? null : computeOpenTopologyLayout({ model, seed: state.seed })), [isTeam, model, state.seed]);

  const topology =
    isTeam && openTeamLayout ? (
      <MapOpenTeamTopologySvg
        model={model}
        role={state.role}
        seed={state.seed}
        calibration={calibration}
        layout={openTeamLayout}
        activeCard={activeSpatialCard}
        onSelectRoute={onSelectRoute}
      />
    ) : openTopoLayout ? (
      <MapOpenTopologySvg model={model} layout={openTopoLayout} seedLabel={formatSeedLabel(state.seed)} />
    ) : null;
  const panel =
    isTeam && openTeamLayout ? (
      <MapOpenTeamRoutesPanel
        model={model}
        role={state.role}
        seed={state.seed}
        calibration={calibration}
        cards={spatialCards}
        activeRouteId={state.route}
        onSelectRoute={onSelectRoute}
      />
    ) : openTopoLayout ? (
      <MapOpen1v1SpatialPanel model={model} seed={state.seed} calibration={calibration} />
    ) : null;
  const spatial =
    topology && panel ? (
      renderSpatial ? (
        renderSpatial(topology, panel, 'open')
      ) : (
        <div className="map-wb-spatial-grid map-open-spatial-grid" data-testid="map-open-spatial-section">
          {topology}
          {panel}
        </div>
      )
    ) : null;

  const rest = (
    <>
      <MapBaseStatsSection
        model={model}
        role={state.role}
        seed={state.seed}
        calibration={calibration}
        hideGoldExposure
        specificSlotPosition="before"
        sectionTitle="开放地形、高地起伏与基地资源实测"
        renderSpecificSlot={renderArabiaOpennessSlot}
      />

      <MapZoneLedger model={model} zoneSummary={zoneSummary} herdChoice={herdChoice} />

      <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-open-scope-note">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>开放地形的距离、高地与开阔度仅描述地图条件，不作策略推演。</span>
      </div>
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
