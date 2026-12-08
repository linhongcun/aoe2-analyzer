/**
 * 黑森林 forest_choke 工作台正文容器（Issue 1997）。
 * 100% 复用 Issue 1995 共享原语 MapBaseStatsSection 与 MapZoneLedger；确定性分流态 C（0 局 RMS 占位）vs 态 A/B（完整树海工作台）。
 */
import { useMemo } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import type { MapZoneResourceSummary } from '../../../domain/mapModel';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { computeForestChokeTopologyLayout } from '../mapForestChokeTopologyLayout';
import { buildForestChokeRouteCards, defaultPrimaryRouteFor } from '../mapSpatialUi';
import type { MapAnalysisState, MapWorkbenchActions } from '../mapWorkbenchContract';
import { MapBaseStatsSection, type MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapForestChokeEcoMiniCards, MapForestChokePhysicalSlot } from './MapForestChokePhysicalSlot';
import { MapForestChokeRmsPlaceholder } from './MapForestChokeRmsPlaceholder';
import { MapForestChokeRoutesPanel } from './MapForestChokeRoutesPanel';
import { MapForestChokeTopologySvg } from './MapForestChokeTopologySvg';
import { MapZoneLedger } from './MapZoneLedger';

interface MapForestChokeWorkbenchBodyProps {
  readonly model: MapPhysicalModel;
  readonly state: MapAnalysisState;
  readonly actions: MapWorkbenchActions;
  readonly calibration: MapCalibrationSummary;
  readonly zoneSummary: MapZoneResourceSummary;
  readonly onJumpToProvenance?: () => void;
}

const renderForestEcoMiniCards = (props: MapSpecificPhysicalSlotProps) => <MapForestChokeEcoMiniCards {...props} />;
const renderForestPhysicalSlot = (props: MapSpecificPhysicalSlotProps) => <MapForestChokePhysicalSlot {...props} />;

export function MapForestChokeWorkbenchBody({
  model,
  state,
  actions,
  calibration,
  zoneSummary,
  onJumpToProvenance,
}: MapForestChokeWorkbenchBodyProps) {
  const isRmsOnly = calibration.state === 'rms_only';

  const routeCards = useMemo(
    () => (isRmsOnly ? [] : buildForestChokeRouteCards(model, state.role)),
    [isRmsOnly, model, state.role],
  );
  const activeCard = useMemo(
    () => routeCards.find((c) => c.primaryRouteId === state.route) ?? routeCards[0] ?? null,
    [routeCards, state.route],
  );
  const topoLayout = useMemo(() => {
    if (isRmsOnly) return null;
    const routeId = activeCard?.primaryRouteId ?? state.route ?? defaultPrimaryRouteFor(model.matchSize, state.role, 'forest_choke');
    if (!routeId) return null;
    return computeForestChokeTopologyLayout({
      model,
      role: state.role,
      activeRouteId: routeId,
      seed: state.seed,
      calibrationState: calibration.state,
    });
  }, [isRmsOnly, activeCard?.primaryRouteId, state.route, state.role, state.seed, model, calibration.state]);

  return (
    <>
      {isRmsOnly ? (
        <MapForestChokeRmsPlaceholder model={model} calibration={calibration} onSwitchTo4v4={() => actions.switchSize('4v4')} />
      ) : (
        <>
          {topoLayout && (
            <div className="map-wb-spatial-grid">
              <MapForestChokeTopologySvg
                model={model}
                role={state.role}
                seed={state.seed}
                calibration={calibration}
                layout={topoLayout}
                activeCard={activeCard}
                onSelectRoute={actions.selectRoute}
              />
              <MapForestChokeRoutesPanel
                model={model}
                role={state.role}
                seed={state.seed}
                calibration={calibration}
                cards={routeCards}
                activeRouteId={activeCard?.primaryRouteId ?? state.route}
                onSelectRoute={actions.selectRoute}
                onJumpToProvenance={onJumpToProvenance}
              />
            </div>
          )}
          <MapBaseStatsSection
            model={model}
            role={state.role}
            seed={state.seed}
            calibration={calibration}
            sectionTitle="黑森林基地资源距离、主金方位与林道隘口实测"
            renderGoldExposureExtra={renderForestEcoMiniCards}
            renderSpecificSlot={renderForestPhysicalSlot}
          />
        </>
      )}

      <MapZoneLedger model={model} zoneSummary={zoneSummary} calibration={calibration} />

      <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-forest-scope-note">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>
          黑森林 1v1–4v4 工作台专注树海林道拓扑、最窄隘口格宽、8 邻接加权可通行绕行距离与自然资源分布检视，不含围口教学、兵种移速秒数、文明加成或后期商路（黑森林暂未接入沙盘）。
        </span>
      </div>
    </>
  );
}
