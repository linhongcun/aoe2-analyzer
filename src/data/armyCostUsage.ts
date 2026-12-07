import raw from '../../data/game/army_cost_usage.json';
import { deepFreeze } from '../shared/utils/deepFreeze';

export type EcoOnlyUnitId = 83 | 128 | 17;

export interface ArmyCostUsageEntry {
  readonly tids: readonly number[];
  readonly allFree: boolean;
  readonly ecoOnlyUnits: readonly EcoOnlyUnitId[];
}

interface ArmyCostUsageData {
  readonly meta: {
    readonly generatedBy: string;
    readonly patch: string;
    readonly commit: string;
    readonly sha256: string;
  };
  readonly bonuses: Readonly<Record<string, ArmyCostUsageEntry>>;
}

export const ARMY_COST_USAGE = deepFreeze(raw as ArmyCostUsageData);
