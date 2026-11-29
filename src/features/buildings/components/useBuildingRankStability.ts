import { useCallback, useState } from 'react';
import type { BuildingCivRankStability } from './BuildingCivRank';

export function useBuildingRankStability(buildingId: number | undefined, required: boolean) {
  const [rankStability, setRankStability] = useState<{ buildingId: number; state: BuildingCivRankStability } | null>(null);
  const handleRankStability = useCallback((id: number, state: BuildingCivRankStability) => {
    setRankStability({ buildingId: id, state });
  }, []);
  const current = buildingId !== undefined && rankStability?.buildingId === buildingId ? rankStability.state : null;
  const resourcesReady = !required || (!!current && current.trees !== 'pending' && current.garrison !== 'pending');
  return { handleRankStability, resourcesReady };
}
