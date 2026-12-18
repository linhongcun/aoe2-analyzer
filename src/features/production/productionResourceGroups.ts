import type { GatherRes } from '../../domain/realCost';
import type { SupplyByproductItem, SupplyExternalItem } from '../../domain/productionSupplyTypes';

export type ProductionResourceTier = 'villagers' | 'covered-spend' | 'zero-spend-supply';

export interface ActiveProductionResource<T> {
  resource: T;
  tier: ProductionResourceTier;
  external: SupplyExternalItem[];
  byproduct: SupplyByproductItem[];
}

export interface PartitionedProductionResources<T> {
  active: ActiveProductionResource<T>[];
  inactive: T[];
}

const RES_ORDER: readonly GatherRes[] = ['Food', 'Wood', 'Gold', 'Stone'];

const orderIndex = (key: GatherRes): number => {
  const idx = RES_ORDER.indexOf(key);
  return idx === -1 ? RES_ORDER.length : idx;
};

/**
 * 将四项资源严格按业务状态拆分为主显资源与纯无开销资源。
 * 仅同时满足零开销、零取整人数、零正向外部供给与零正向副产的资源收起；
 * 主显资源按「需分民 -> 有开销且外部已覆盖 -> 零开销但有外供/副产盈余」分层，同层保持食木金石固定序。
 */
export function partitionProductionResources<T extends { key: GatherRes; spend: number; rounded: number }>(
  resources: readonly T[],
  externalItems: readonly SupplyExternalItem[] = [],
  byproductItems: readonly SupplyByproductItem[] = [],
): PartitionedProductionResources<T> {
  const ordered = [...resources].sort((a, b) => orderIndex(a.key) - orderIndex(b.key));
  const villagersTier: ActiveProductionResource<T>[] = [];
  const coveredSpendTier: ActiveProductionResource<T>[] = [];
  const zeroSpendSupplyTier: ActiveProductionResource<T>[] = [];
  const inactive: T[] = [];

  for (const resource of ordered) {
    const external = externalItems.filter((item) => item.resource === resource.key && item.amount > 0);
    const byproduct = byproductItems.filter((item) => item.target === resource.key && item.amount > 0);
    if (resource.spend <= 0 && resource.rounded <= 0 && external.length === 0 && byproduct.length === 0) {
      inactive.push(resource);
      continue;
    }
    if (resource.rounded > 0) {
      villagersTier.push({ resource, tier: 'villagers', external, byproduct });
    } else if (resource.spend > 0) {
      coveredSpendTier.push({ resource, tier: 'covered-spend', external, byproduct });
    } else {
      zeroSpendSupplyTier.push({ resource, tier: 'zero-spend-supply', external, byproduct });
    }
  }

  return {
    active: [...villagersTier, ...coveredSpendTier, ...zeroSpendSupplyTier],
    inactive,
  };
}
