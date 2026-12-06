/**
 * 开放图（1v1）物理工作台主体编排（Issue 1958）。
 * 从 MapPhysicalWorkbench.tsx 拆出以保持主容器低于 500 行，内部零闭图重计算、零战术推演卡。
 */
import { useMemo } from 'react';
import type { MapAnalysisContext } from '../../../domain/mapAnalysis';
import type { MapPhysicalModel, MapStartingAssetSummary } from '../../../domain/mapModelTypes';
import { computeOpenTopologyLayout } from '../mapOpenTopologyLayout';
import type { MapAnalysisState } from '../mapWorkbenchContract';
import { formatSeedLabel, type CivSpecialNotice, type OpenMapBaseDerived } from '../mapWorkbenchViewModel';
import { MapOpenLedgers } from './MapOpenLedgers';
import { MapOpenTopologySvg } from './MapOpenTopologySvg';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapZoneLedger } from './MapZoneLedger';

export interface MapOpenWorkbenchBodyProps {
  readonly model: MapPhysicalModel;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly state: MapAnalysisState;
  readonly openBaseDerived: OpenMapBaseDerived;
  readonly civNotices: readonly CivSpecialNotice[];
}

function formatCompactStart(assets: MapStartingAssetSummary, scoutZh: string): string {
  const parts = [`${assets.townCenterCount} TC`, `${assets.startingVillagers} 农`];
  if (assets.noHousesRequired) parts.push('免房');
  else parts.push(`${assets.scoutCount} ${scoutZh}`);
  return parts.join(' · ');
}

export function MapOpenWorkbenchBody({ model, analysisCtx, state, openBaseDerived, civNotices }: MapOpenWorkbenchBodyProps) {
  const openTopoLayout = useMemo(() => {
    const selfScoutId = openBaseDerived.startingAssetsSelf.startingScoutUnitId;
    const oppScoutId = openBaseDerived.startingAssetsOpp.startingScoutUnitId;
    const selfScoutZh = selfScoutId !== null ? (analysisCtx.core.unitById[selfScoutId]?.zh.replace('骑兵', '') ?? '斥候') : '斥候';
    const oppScoutZh = oppScoutId !== null ? (analysisCtx.core.unitById[oppScoutId]?.zh.replace('骑兵', '') ?? '斥候') : '斥候';
    return computeOpenTopologyLayout({
      model,
      seed: state.seed,
      selfStartSummary: formatCompactStart(openBaseDerived.startingAssetsSelf, selfScoutZh),
      oppStartSummary: formatCompactStart(openBaseDerived.startingAssetsOpp, oppScoutZh),
    });
  }, [analysisCtx.core, model, openBaseDerived, state.seed]);

  return (
    <>
      <MapOpenTopologySvg model={model} layout={openTopoLayout} seed={state.seed} seedLabel={formatSeedLabel(state.seed)} />
      <MapZoneLedger
        model={model}
        zoneSummary={openBaseDerived.zoneSummary}
        startingAssetsSelf={openBaseDerived.startingAssetsSelf}
        startingAssetsOpp={openBaseDerived.startingAssetsOpp}
        civNotices={civNotices}
      />
      <MapOpenLedgers model={model} analysisCtx={analysisCtx} state={state} />
      <MapProvenanceDetails model={model} />
    </>
  );
}
