export {
  SUPPLY_SAXONS_DROPOFF_MAX,
  SUPPLY_SAXONS_DROPOFF_STEP,
  type ProductionCivSupplyConfig,
  type ProductionSupplyLedger,
} from '../../domain/productionSupplyTypes';
import type { GatherRes } from '../../domain/realCost';

export const RES_ZH_SHORT: Readonly<Record<GatherRes, string>> = {
  Food: '食',
  Wood: '木',
  Gold: '金',
  Stone: '石',
};
