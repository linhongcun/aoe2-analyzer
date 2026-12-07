/** 开放图（1v1）纯物理工作台主体编排（Issue 1988）。 */
import { useMemo } from 'react';
import type { MapPhysicalModel, MapZoneResourceSummary } from '../../../domain/mapModelTypes';
import { computeOpenTopologyLayout } from '../mapOpenTopologyLayout';
import type { MapAnalysisState } from '../mapWorkbenchContract';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { Icon } from '../../../shared/ui/Icon';
import { MapOpenDistancesCard } from './MapOpenDistancesCard';
import { MapOpenTopologySvg } from './MapOpenTopologySvg';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapZoneLedger } from './MapZoneLedger';

export interface MapOpenWorkbenchBodyProps {
  readonly model: MapPhysicalModel;
  readonly state: MapAnalysisState;
  readonly zoneSummary: MapZoneResourceSummary;
}

export function MapOpenWorkbenchBody({ model, state, zoneSummary }: MapOpenWorkbenchBodyProps) {
  const openTopoLayout = useMemo(() => computeOpenTopologyLayout({ model, seed: state.seed }), [model, state.seed]);
  return (
    <>
      <MapOpenTopologySvg model={model} layout={openTopoLayout} seed={state.seed} seedLabel={formatSeedLabel(state.seed)} />
      <MapOpenDistancesCard model={model} seed={state.seed} />
      <MapZoneLedger model={model} zoneSummary={zoneSummary} />
      <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-open-scope-note">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>
          开放图模式专注阿拉伯半岛 1v1
          物理尺度、开放地形拓扑、资源规则与纯空间几何距离；如需结合文明、开局流程、兵种行军或骚扰转矿做策略推演，请通过页头「进入沙盘推演」前往沙盘。
        </span>
      </div>
      <MapProvenanceDetails model={model} />
    </>
  );
}
