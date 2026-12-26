import { DAT } from './datEffects';
import type { GatherRes } from './realCost';
import type { RelicIncomeData } from './relicIncome';
import type { ProductionConfig, ProductionContext } from './production';
import { solveCivSupplyFacilities, validateCivSupplyConfig } from './productionCivSupply';
import { fishingTechEarliestAge, type ProductionSupplyGatherModel } from './productionSupplyGather';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FISH_SOURCES,
  SUPPLY_FISH_TECH_IDS,
  SUPPLY_FISH_WALKS,
  SUPPLY_FOOD_TASKS,
  SUPPLY_RELIC_MAX,
  SUPPLY_RESOURCE_ORDER,
  SUPPLY_SHIP_MAX,
  emptySupplyLedger,
  type ProductionCalculateOptions,
  type ProductionSupplyConfig,
  type ProductionSupplyLedger,
  type SupplyByproductItem,
  type SupplyExternalItem,
  type SupplyFieldErrors,
  type SupplyResourceLedger,
} from './productionSupplyTypes';

const EPS = 1e-9;
const ceilCount = (value: number) => Math.max(0, Math.ceil(value - EPS));
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

export function parseSupplyCount(raw: string): number | null {
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

export function validateProductionSupply(
  ctx: ProductionContext,
  config: ProductionConfig,
  supply: ProductionSupplyConfig,
): { errors: string[]; fieldErrors: SupplyFieldErrors } {
  const errors: string[] = [];
  const fieldErrors: SupplyFieldErrors = {};
  const relics = parseSupplyCount(supply.relics);
  if (relics === null || relics > SUPPLY_RELIC_MAX) {
    const message = `圣物数量须为 0–${SUPPLY_RELIC_MAX} 的整数。`;
    errors.push(message);
    fieldErrors.relics = message;
  }
  const ships = parseSupplyCount(supply.ships);
  if (ships === null || ships > SUPPLY_SHIP_MAX) {
    const message = `捕鱼船数量须为 0–${SUPPLY_SHIP_MAX} 的整数。`;
    errors.push(message);
    fieldErrors.ships = message;
  }
  if (!(SUPPLY_FISH_SOURCES as readonly string[]).includes(supply.fishSource)) errors.push('鱼源类型无效，请重新选择。');
  if (!SUPPLY_FISH_WALKS.includes(supply.fishWalk as (typeof SUPPLY_FISH_WALKS)[number])) errors.push('渔船参数无效，请调整。');
  if (!(SUPPLY_FOOD_TASKS as readonly string[]).includes(supply.foodTask)) errors.push('食物采集任务无效，请重新选择。');
  if (typeof supply.atheism !== 'boolean') errors.push('无神论状态无效，请重新选择。');
  if (typeof supply.mahayana !== 'boolean') errors.push('大乘佛教状态无效，请重新选择。');
  if (supply.mahayana && (config.civ !== 'Bengalis' || config.age < 4)) errors.push('大乘佛教仅适用于孟加拉帝王时代。');
  if (supply.grandTrunkRoad === true && (config.civ !== 'Hindustanis' || config.age < 3)) errors.push('大干道仅适用于印度斯坦城堡时代及以后。');
  if (supply.civSpecific !== undefined) {
    const civRes = validateCivSupplyConfig(config.civ, config.age, new Set(config.techs), supply.civSpecific);
    errors.push(...civRes.errors);
    Object.assign(fieldErrors, civRes.fieldErrors);
  }
  const invalidFishTech = supply.fishTechs.some((id) => !(SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id));
  if (invalidFishTech || new Set(supply.fishTechs).size !== supply.fishTechs.length) errors.push('捕鱼科技参数无效，请调整。');
  else {
    if (supply.fishTechs.includes(65) && !supply.fishTechs.includes(906)) errors.push('刺网需要先研究钓线。');
    for (const id of supply.fishTechs) {
      const availableAge = fishingTechEarliestAge(ctx, config.civ, id);
      if (availableAge > config.age) errors.push(`当前文明或时代不可用${id === 906 ? '钓线' : '刺网'}。`);
    }
  }
  return { errors: [...new Set(errors)], fieldErrors };
}

/** 按 Kahn 拓扑排序解出局部无环副产求值序；若检测到环（出队节点数 < 4）fail-closed 返回 null。 */
export function topoSortByproductEdges(edges: readonly Pick<SupplyByproductItem, 'source' | 'target'>[]): GatherRes[] | null {
  const remaining = new Set<GatherRes>(SUPPLY_RESOURCE_ORDER);
  const order: GatherRes[] = [];
  while (remaining.size) {
    const next = SUPPLY_RESOURCE_ORDER.find((node) => remaining.has(node) && !edges.some((edge) => edge.target === node && remaining.has(edge.source)));
    if (!next) return null;
    remaining.delete(next);
    order.push(next);
  }
  return order.length === SUPPLY_RESOURCE_ORDER.length ? order : null;
}

function mahayanaVillagerPop(enabled: boolean): number {
  if (!enabled) return 1;
  const effect = DAT.techs.Mahayana?.eco?.find((item) => item.a === 110 && item.op === 'set' && item.cls === 4 && item.v < 0 && item.v > -1);
  return effect ? Math.abs(effect.v) : 1;
}

/** 仅依赖 RelicIncomeData 类型按固定 .dat 规则求单件圣物每分钟产出（不静态引入 relicIncome 运行时分包）。 */
export function productionRelicRates(
  civ: string,
  grandTrunkRoad: boolean,
  atheism: boolean,
  data: RelicIncomeData | null | undefined,
): Partial<Record<GatherRes, number>> {
  if (!data) return {};
  const rates = { ...data.baseRates };
  const apply = (id: keyof RelicIncomeData['modifiers']) => {
    const modifier = data.modifiers[id];
    for (const resource of LEDGER_RESOURCE_ORDER) {
      if (!modifier.resources.includes(data.resourceIds[resource])) continue;
      rates[resource] = modifier.operation === 'mul' ? rates[resource] * modifier.value : modifier.value;
    }
  };
  if (civ === data.modifiers.aztecs.civ) apply('aztecs');
  if (civ === data.modifiers.burgundians.civ) apply('burgundians');
  if (civ === 'Hindustanis' && grandTrunkRoad) apply('grandTrunkRoad');
  if (atheism) apply('atheism');
  const out: Partial<Record<GatherRes, number>> = {};
  for (const resource of LEDGER_RESOURCE_ORDER) {
    if (rates[resource] > 0) out[resource] = rates[resource];
  }
  return out;
}

function relicExternal(config: ProductionConfig, supply: ProductionSupplyConfig, relicCount: number, options: ProductionCalculateOptions | undefined) {
  const gtr = config.civ === 'Hindustanis' && config.age >= 3 && (supply.grandTrunkRoad === true || config.techs.includes(506));
  const perItem = productionRelicRates(config.civ, gtr, supply.atheism, options?.relicData);
  if (!relicCount || !options?.relicData) return { gold: 0, food: 0, perItem };
  return {
    gold: (perItem.Gold ?? 0) * relicCount,
    food: (perItem.Food ?? 0) * relicCount,
    perItem,
  };
}

export function solveProductionSupply(
  spend: Record<GatherRes, number>,
  gather: ProductionSupplyGatherModel,
  config: ProductionConfig,
  supply: ProductionSupplyConfig,
  options?: ProductionCalculateOptions,
  selected: ReadonlySet<number> = new Set(config.techs),
): { ledger: ProductionSupplyLedger; appliedLabels: string[]; error?: string } {
  const order = topoSortByproductEdges(gather.byproductEdges);
  if (!order) return { ledger: emptySupplyLedger(), appliedLabels: [], error: '副产联动规则出现循环依赖，已暂停计算。' };

  const relicCount = parseSupplyCount(supply.relics) ?? 0;
  const shipCount = parseSupplyCount(supply.ships) ?? 0;
  const relic = relicExternal(config, supply, relicCount, options);
  const fishFoodTotal = gather.fishing.foodPerShipPerMin * shipCount;
  const fishGoldTotal = gather.fishing.goldPerShipPerMin * shipCount;
  const civFacilities = solveCivSupplyFacilities(config, supply, selected);

  const externalItems: SupplyExternalItem[] = [];
  if (relic.gold > 0) externalItems.push({ sourceKind: 'relic', resource: 'Gold', amount: relic.gold, count: relicCount, label: '圣物黄金' });
  if (relic.food > 0) externalItems.push({ sourceKind: 'relic', resource: 'Food', amount: relic.food, count: relicCount, label: '圣物食物' });
  if (fishFoodTotal > 0) externalItems.push({ sourceKind: 'fishing-ship', resource: 'Food', amount: fishFoodTotal, count: shipCount, label: '渔船食物' });
  if (fishGoldTotal > 0) externalItems.push({ sourceKind: 'fishing-ship', resource: 'Gold', amount: fishGoldTotal, count: shipCount, label: '瓦兰吉渔船黄金' });
  externalItems.push(...civFacilities.externalItems);

  const external = Object.fromEntries(LEDGER_RESOURCE_ORDER.map((resource) => [resource, 0])) as Record<GatherRes, number>;
  for (const item of externalItems) external[item.resource] += item.amount;

  const byproductIncoming = Object.fromEntries(LEDGER_RESOURCE_ORDER.map((resource) => [resource, 0])) as Record<GatherRes, number>;
  const generated = Object.fromEntries(LEDGER_RESOURCE_ORDER.map((resource) => [resource, 0])) as Record<GatherRes, number>;
  const resources = new Map<GatherRes, SupplyResourceLedger>();
  for (const resource of order) {
    const balance = spend[resource] - external[resource] - byproductIncoming[resource];
    const netGap = Math.max(0, balance);
    const surplus = Math.max(0, -balance);
    const income = gather.ratesPerMinute[resource];
    const baseIncome = gather.baseRatesPerMinute[resource];
    const villagers = netGap > 0 && income > 0 ? netGap / income : 0;
    const rounded = netGap > 0 ? ceilCount(villagers) : 0;
    resources.set(resource, {
      key: resource,
      spend: spend[resource],
      external: external[resource],
      byproduct: byproductIncoming[resource],
      netGap,
      surplus,
      income,
      baseIncome,
      villagers,
      rounded,
    });
    generated[resource] = netGap;
    for (const edge of gather.byproductEdges.filter((item) => item.source === resource)) {
      if (netGap > 0) byproductIncoming[edge.target] += netGap * edge.ratio;
    }
  }

  const byproductItems: SupplyByproductItem[] = gather.byproductEdges.map((edge) => ({
    ...edge,
    amount: (generated[edge.source] ?? 0) * edge.ratio,
  }));
  const orderedResources = LEDGER_RESOURCE_ORDER.map((resource) => resources.get(resource)!);
  const villagerCount = orderedResources.reduce((sum, item) => sum + item.rounded, 0);
  const villagerUnitPop = mahayanaVillagerPop(Boolean(supply.mahayana));
  const populationVillagers = round6(villagerCount * villagerUnitPop);
  const facilityPopTotal = civFacilities.popFacilities.reduce((sum, item) => sum + item.population, 0);
  const populationTotal = round6(populationVillagers + shipCount + facilityPopTotal);
  const sameRateBaselineVillagers = LEDGER_RESOURCE_ORDER.reduce((sum, resource) => {
    const baseIncome = gather.baseRatesPerMinute[resource];
    return sum + (spend[resource] > 0 && baseIncome > 0 ? ceilCount(spend[resource] / baseIncome) : 0);
  }, 0);
  const rawSavedPopulation = round6(sameRateBaselineVillagers - populationTotal);
  const savedPopulation = rawSavedPopulation === 0 ? 0 : rawSavedPopulation;
  const otherFoodExternal = external.Food - fishFoodTotal;
  const foodGapAfterOtherExternal = Math.max(0, spend.Food - otherFoodExternal);
  const dropOffStone = externalItems
    .filter((item) => item.resource === 'Stone' && item.label.startsWith('撒克逊资源点外供'))
    .reduce((sum, item) => sum + item.amount, 0);
  const stoneGapBeforeDropOff = Math.max(0, spend.Stone - (external.Stone - dropOffStone));

  return {
    appliedLabels: civFacilities.appliedLabels,
    ledger: {
      resources: orderedResources,
      externalItems,
      byproductItems,
      entities: { villagers: villagerCount, fishingShips: shipCount, relics: relicCount, facilities: civFacilities.entities },
      population: {
        villagers: populationVillagers,
        villagerUnitPop,
        fishingShips: shipCount,
        relics: 0,
        facilities: civFacilities.popFacilities,
        total: populationTotal,
      },
      sameRateBaselineVillagers,
      savedVillagers: sameRateBaselineVillagers - villagerCount,
      savedPopulation,
      pureShips:
        spend.Food > 0 && gather.fishing.foodPerShipPerMin > 0 && foodGapAfterOtherExternal > 0
          ? {
              ships: ceilCount(foodGapAfterOtherExternal / gather.fishing.foodPerShipPerMin),
              foodGapAfterOtherExternal,
              singleShipFoodPerMin: gather.fishing.foodPerShipPerMin,
              hasOtherFoodExternal: otherFoodExternal > 0,
            }
          : null,
      fishing: {
        foodPerShipPerMin: gather.fishing.foodPerShipPerMin,
        goldPerShipPerMin: gather.fishing.goldPerShipPerMin,
        foodTotalPerMin: fishFoodTotal,
        goldTotalPerMin: fishGoldTotal,
        ratioGold: gather.fishing.ratioGold,
      },
      relicPerItem: relic.perItem,
      civMeta: civFacilities.civMeta,
      stoneGapBeforeDropOff,
    },
  };
}

export function applySupplyToResources(
  resources: { key: GatherRes; spend: number; income: number; villagers: number; rounded: number }[],
  spendTotals: Record<GatherRes, number>,
  gather: ProductionSupplyGatherModel,
  config: ProductionConfig,
  supply: ProductionSupplyConfig,
  errors: string[],
  options?: ProductionCalculateOptions,
  selected?: ReadonlySet<number>,
  applied?: string[],
): ProductionSupplyLedger {
  if (errors.length) return emptySupplyLedger();
  const solved = solveProductionSupply(spendTotals, gather, config, supply, options, selected);
  if (solved.error) {
    errors.push(solved.error);
    for (const row of resources) {
      row.spend = 0;
      row.villagers = 0;
      row.rounded = 0;
    }
    return emptySupplyLedger();
  }
  if (applied) applied.push(...solved.appliedLabels);
  for (const row of resources) {
    const ledger = solved.ledger.resources.find((item) => item.key === row.key);
    if (!ledger) continue;
    row.income = ledger.income;
    row.villagers = ledger.villagers;
    row.rounded = ledger.rounded;
  }
  return solved.ledger;
}
