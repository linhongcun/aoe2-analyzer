/** issue 1872：经济看板 06 板块（200 人口折算采集效率、非村民人口空间与混合图木耗/航距）纯领域聚合。 */
import { civByEn, civs } from '../data';
import { ECO } from '../data/eco';
import { DAT } from './datEffects';
import { calculateProduction, encodeProduction, productionTechs, type ProductionConfig } from './production';
import { readCivSupplyData, tuntianFoodPerSoldierPerMin } from './productionCivSupply';
import { fishingShipUnitRates, productionSupplyGather } from './productionSupplyGather';
import { DEFAULT_PRODUCTION_SUPPLY, type ProductionSupplyConfig } from './productionSupplyTypes';
import { evaluateGenericFarmFood, fishTrapFoodAmount } from './foodAmountFacts';
import { hasGatherAttrEffect, type GatherRes } from './realCost';
import { rankCompetition, type RankedRow } from './dashboardRank';
import { collapseRankingForSummary, type CollapsedRanking } from './dashboardEconomyTypes';
import type { EconomyContext } from './dashboardEconomyProduction';

export const ECONOMY_PASSIVE_TECH = Object.freeze({
  CHEMISTRY: 47,
  GILLNETS: 65,
  CONSCRIPTION: 315,
  GRAND_TRUNK_ROAD: 506,
  PAPER_MONEY: 629,
  MALAY_TRAP_COST: 635,
  MALAY_TRAP_FOOD: 637,
  VINEYARDS: 754,
  SZLACHTA: 782,
  MAHAYANA: 834,
  FISHING_LINES: 906,
  AZNAURI: 924,
  TUNTIAN: 1061,
});

export const ECONOMY_PASSIVE_BUILDING = Object.freeze({
  BARRACKS: 12,
  SIEGE_WORKSHOP: 49,
  FARM: 50,
  CASTLE: 82,
  ARCHERY_RANGE: 87,
  STABLE: 101,
  TOWN_CENTER: 109,
  FISH_TRAP: 199,
  FEITORIA: 1021,
  FORTIFIED_CHURCH: 1806,
});

export const ECONOMY_PASSIVE_UNIT = Object.freeze({
  ARCHER: 4,
  HAND_CANNONEER: 5,
  VILLAGER: 83,
  CAVALIER: 283,
  HUSSAR: 441,
  ARBALESTER: 492,
  HEAVY_SCORPION: 542,
  LIGHT_CAVALRY: 546,
  ELITE_ELEPHANT_ARCHER: 875,
  ELITE_VARANGIAN_GUARD: 2704,
  ELITE_HERSIR: 2709,
});

export function makeEnabledSupply(overrides: Partial<ProductionSupplyConfig> = {}): ProductionSupplyConfig {
  return { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, fishTechs: [], ...overrides };
}

/** 帝王可用全采集科技动态收集（含文明专属采集科技如大干道 506）。 */
export function imperialGatherTechIds(ctx: EconomyContext, civ: string, includeCivEco = true): number[] {
  return productionTechs(ctx, { civ, age: 4 })
    .filter(
      (t) =>
        hasGatherAttrEffect(ECO.ecoTechs[t.id]?.effects) ||
        (includeCivEco && ECO.civEcoTechs?.[t.id]?.civ === civ && hasGatherAttrEffect(ECO.civEcoTechs[t.id]?.effects)),
    )
    .map((t) => t.id)
    .sort((a, b) => a - b);
}

/** 从固定 DAT 读取大乘佛教（834）村民人口系数（0.9）。 */
export function mahayanaVillagerUnitPop(): number {
  const effect = DAT.techs.Mahayana?.eco?.find(
    (item) => item.a === 110 && item.op === 'set' && item.cls === 4 && item.v < 0 && item.v > -1,
  );
  return effect ? Math.abs(effect.v) : 1;
}

/** 从固定 DAT/ECO 读取马来养鱼场造价乘数（科技 635，属性 100 或 104）。 */
function malayFishTrapCostMultiplier(): number {
  const datMul = DAT.civs.Malay?.bonus
    .find((b) => b.tech === ECONOMY_PASSIVE_TECH.MALAY_TRAP_COST)
    ?.eco.find((e) => (e.a === 100 || e.a === 104) && e.op === 'mul' && e.t?.includes(ECONOMY_PASSIVE_BUILDING.FISH_TRAP))?.v;
  if (typeof datMul === 'number' && Number.isFinite(datMul) && datMul > 0) return datMul;
  const ecoMul = ECO.civEco.Malay?.find((r) => r.tech === ECONOMY_PASSIVE_TECH.MALAY_TRAP_COST)?.effects.find(
    (e) => e.kind === 'attr' && e.attr === 'cost' && e.op === 'mul' && e.target === `unit:${ECONOMY_PASSIVE_BUILDING.FISH_TRAP}`,
  )?.v;
  if (typeof ecoMul === 'number' && Number.isFinite(ecoMul) && ecoMul > 0) return ecoMul;
  return 1;
}

export interface PopGatherEfficiencyRow {
  readonly civ: string;
  readonly civZh: string;
  readonly rawRatePerMin: number;
  readonly villagerUnitPop: number;
  readonly perPopRatePerMin: number;
  readonly rate100: number;
  readonly href: string;
}

export interface PopGatherResourceRanking {
  readonly resource: GatherRes;
  readonly ranked: readonly RankedRow<PopGatherEfficiencyRow>[];
  readonly collapsed: CollapsedRanking<PopGatherEfficiencyRow>;
}

const POP_GATHER_RESOURCES: readonly GatherRes[] = ['Wood', 'Gold', 'Food', 'Stone'];

export function computePopGatherEfficiency(ctx: EconomyContext): Readonly<Record<GatherRes, PopGatherResourceRanking>> {
  const mahaPop = mahayanaVillagerUnitPop();
  const buckets: Record<GatherRes, PopGatherEfficiencyRow[]> = { Wood: [], Gold: [], Food: [], Stone: [] };

  for (const civ of civs) {
    const techs = imperialGatherTechIds(ctx, civ.en, true);
    const isBengalis = civ.en === 'Bengalis';
    const villagerUnitPop = isBengalis ? mahaPop : 1;
    const supply = makeEnabledSupply({ mahayana: isBengalis });
    const gather = productionSupplyGather({ civ: civ.en, age: 4, walk: 3, farm: 1, techs, rows: [], supply }, new Set(techs));
    const archerHref = `/production?${encodeProduction({
      civ: civ.en, age: 4, walk: 3, farm: 1, techs,
      rows: [{ unit: ECONOMY_PASSIVE_UNIT.ARCHER, building: ECONOMY_PASSIVE_BUILDING.ARCHERY_RANGE, count: '1' }],
      supply,
    })}`;
    const vilHref = `/production?${encodeProduction({
      civ: civ.en, age: 4, walk: 3, farm: 1, techs,
      rows: [{ unit: ECONOMY_PASSIVE_UNIT.VILLAGER, building: ECONOMY_PASSIVE_BUILDING.TOWN_CENTER, count: '1' }],
      supply,
    })}`;

    for (const resource of POP_GATHER_RESOURCES) {
      const rawRatePerMin = gather.ratesPerMinute[resource];
      const perPopRatePerMin = rawRatePerMin / villagerUnitPop;
      buckets[resource].push({
        civ: civ.en,
        civZh: civ.zh,
        rawRatePerMin,
        villagerUnitPop,
        perPopRatePerMin,
        rate100: Math.round(perPopRatePerMin * 100),
        href: resource === 'Wood' || resource === 'Gold' ? archerHref : vilHref,
      });
    }
  }

  const out = {} as Record<GatherRes, PopGatherResourceRanking>;
  for (const resource of POP_GATHER_RESOURCES) {
    const ranked = rankCompetition(buckets[resource], (row) => row.rate100, (a, b) => b.rate100 - a.rate100 || a.civ.localeCompare(b.civ));
    out[resource] = { resource, ranked, collapsed: collapseRankingForSummary(ranked, { limit: 9, maxInlineTie: 6 }) };
  }
  return out;
}

export interface NonVillagerPopHighlights {
  readonly georgians: {
    readonly baseWoodPerMin: number;
    readonly churchAuraWoodPerMin: number;
    readonly churchMultiplier: number;
    readonly aznauriCavalryPop: number;
    readonly href: string;
  };
  readonly weiTuntian: {
    readonly foodPerSoldierPerMin: number;
    readonly foodPer100SoldiersPerMin: number;
  };
  readonly bengalisShowcase: {
    readonly villagers: number;
    readonly effectivePop: number;
    readonly savedPop: number;
    readonly href: string;
  };
}

export function computeNonVillagerPopHighlights(ctx: EconomyContext): NonVillagerPopHighlights {
  const geoTechs = imperialGatherTechIds(ctx, 'Georgians', true);
  const geoSupply = makeEnabledSupply({ civSpecific: { churchAura: ['Wood'] } });
  const geoGather = productionSupplyGather({ civ: 'Georgians', age: 4, walk: 3, farm: 1, techs: geoTechs, rows: [], supply: geoSupply }, new Set(geoTechs));
  const churchMultiplier = readCivSupplyData()?.fortifiedChurch.workRateMultiplier ?? 1.1;
  const aznauriEffect = DAT.techs['Aznauri Cavalry']?.eco?.find((item) => item.a === 110 && item.op === 'set' && item.v < 0 && item.v > -1);
  const aznauriCavalryPop = aznauriEffect ? Math.abs(aznauriEffect.v) : 0.8;
  const geoHref = `/production?${encodeProduction({
    civ: 'Georgians', age: 4, walk: 3, farm: 1, techs: geoTechs,
    rows: [{ unit: ECONOMY_PASSIVE_UNIT.ARCHER, building: ECONOMY_PASSIVE_BUILDING.ARCHERY_RANGE, count: '1' }],
    supply: geoSupply,
  })}`;

  const foodPerSoldierPerMin = tuntianFoodPerSoldierPerMin();
  const benTechs = [...imperialGatherTechIds(ctx, 'Bengalis', true), ECONOMY_PASSIVE_TECH.CONSCRIPTION].sort((a, b) => a - b);
  const benCfg: ProductionConfig = {
    civ: 'Bengalis',
    age: 4,
    walk: 3,
    farm: 1,
    techs: benTechs,
    rows: [
      { unit: ECONOMY_PASSIVE_UNIT.ELITE_ELEPHANT_ARCHER, building: ECONOMY_PASSIVE_BUILDING.ARCHERY_RANGE, count: '4' },
      { unit: ECONOMY_PASSIVE_UNIT.LIGHT_CAVALRY, building: ECONOMY_PASSIVE_BUILDING.STABLE, count: '4' },
    ],
    supply: makeEnabledSupply({ mahayana: true }),
  };
  const benResult = calculateProduction(ctx, benCfg);
  const villagers = benResult.supply?.entities.villagers ?? benResult.total;
  const effectivePop = benResult.supply?.population.villagers ?? villagers;
  return {
    georgians: {
      baseWoodPerMin: geoGather.baseRatesPerMinute.Wood,
      churchAuraWoodPerMin: geoGather.ratesPerMinute.Wood,
      churchMultiplier,
      aznauriCavalryPop,
      href: geoHref,
    },
    weiTuntian: {
      foodPerSoldierPerMin,
      foodPer100SoldiersPerMin: Math.round(foodPerSoldierPerMin * 100 * 100) / 100,
    },
    bengalisShowcase: {
      villagers,
      effectivePop,
      savedPop: Math.round((villagers - effectivePop) * 100) / 100,
      href: `/production?${encodeProduction(benCfg)}`,
    },
  };
}

export interface HybridFoodWoodRow {
  readonly key: 'heavy-plow' | 'crop-rotation' | 'generic-trap' | 'malay-trap';
  readonly label: string;
  readonly woodCost: number;
  readonly foodAmount: number;
  readonly woodPer1kFood: number;
  readonly altFoodAmount?: number;
  readonly altWoodPer1kFood?: number;
  readonly ratioVsHeavyPlow?: number;
  readonly ratioVsCropRot?: number;
  readonly depleteMinWalk1?: number;
  readonly depleteMinWalk3?: number;
  readonly highlight?: boolean;
}

export interface DeepFishDistanceRow {
  readonly civ: string;
  readonly civZh: string;
  readonly isGenericBaseline: boolean;
  readonly rates: readonly { readonly walk: 1 | 3 | 5 | 7; readonly foodPerMin: number }[];
}

export interface HybridMapFoodSummary {
  readonly woodCostRows: readonly HybridFoodWoodRow[];
  readonly deepFishRows: readonly DeepFishDistanceRow[];
  readonly maxDeepFishRate: number;
  readonly productionHref: string;
}

const DEEP_FISH_WALKS = [1, 3, 5, 7] as const;
const DEEP_FISH_CIVS = [
  { civ: 'Japanese', isGenericBaseline: false },
  { civ: 'Danes', isGenericBaseline: false },
  { civ: 'Dravidians', isGenericBaseline: false },
  { civ: 'Franks', isGenericBaseline: true },
] as const;

export function computeHybridMapFoodSummary(ctx: EconomyContext): HybridMapFoodSummary {
  const farmWoodCost = ctx.core.buildingById[ECONOMY_PASSIVE_BUILDING.FARM]?.cost.Wood ?? 60;
  const heavyPlowFood = evaluateGenericFarmFood(ctx, 3).value ?? 375;
  const cropRotFood = evaluateGenericFarmFood(ctx, 4).value ?? 550;
  const heavyPlowWoodPer1k = (farmWoodCost / heavyPlowFood) * 1000;
  const cropRotWoodPer1k = (farmWoodCost / cropRotFood) * 1000;

  const trapWoodCost = ctx.core.buildingById[ECONOMY_PASSIVE_BUILDING.FISH_TRAP]?.cost.Wood ?? 100;
  const trapInfo = fishTrapFoodAmount(ECO);
  const genericDatFood = trapInfo.ordinaryDatResource88 ?? 700;
  const genericAltFood = trapInfo.base;
  const genericDatWoodPer1k = (trapWoodCost / genericDatFood) * 1000;
  const genericAltWoodPer1k = (trapWoodCost / genericAltFood) * 1000;

  const malayWoodCost = trapWoodCost * malayFishTrapCostMultiplier();
  const malayFood = trapInfo.malay?.value ?? 2130;
  const malayWoodPer1k = (malayWoodCost / malayFood) * 1000;
  const fishTechs = [ECONOMY_PASSIVE_TECH.FISHING_LINES, ECONOMY_PASSIVE_TECH.GILLNETS];
  const malayRateW1 = fishingShipUnitRates('Malay', 4, { fishSource: 'trap', fishWalk: 1, fishTechs }).foodPerShipPerMin;
  const malayRateW3 = fishingShipUnitRates('Malay', 4, { fishSource: 'trap', fishWalk: 3, fishTechs }).foodPerShipPerMin;

  const woodCostRows: HybridFoodWoodRow[] = [
    { key: 'heavy-plow', label: '通用重犁农田（基准）', woodCost: farmWoodCost, foodAmount: heavyPlowFood, woodPer1kFood: heavyPlowWoodPer1k },
    { key: 'crop-rotation', label: '通用轮作农田', woodCost: farmWoodCost, foodAmount: cropRotFood, woodPer1kFood: cropRotWoodPer1k },
    {
      key: 'generic-trap', label: '通用养鱼场', woodCost: trapWoodCost, foodAmount: genericDatFood,
      woodPer1kFood: genericDatWoodPer1k, altFoodAmount: genericAltFood, altWoodPer1kFood: genericAltWoodPer1k,
    },
    {
      key: 'malay-trap', label: '马来养鱼场', woodCost: malayWoodCost, foodAmount: malayFood, woodPer1kFood: malayWoodPer1k,
      ratioVsHeavyPlow: heavyPlowWoodPer1k / malayWoodPer1k,
      ratioVsCropRot: cropRotWoodPer1k / malayWoodPer1k,
      depleteMinWalk1: malayRateW1 > 0 ? malayFood / malayRateW1 : undefined,
      depleteMinWalk3: malayRateW3 > 0 ? malayFood / malayRateW3 : undefined,
      highlight: true,
    },
  ];

  const deepFishRows: DeepFishDistanceRow[] = DEEP_FISH_CIVS.map(({ civ, isGenericBaseline }) => ({
    civ,
    civZh: isGenericBaseline ? '通用基线' : (civByEn(civ)?.zh ?? civ),
    isGenericBaseline,
    rates: DEEP_FISH_WALKS.map((walk) => ({
      walk,
      foodPerMin: fishingShipUnitRates(civ, 4, { fishSource: 'deep', fishWalk: walk, fishTechs }).foodPerShipPerMin,
    })),
  }));

  const maxDeepFishRate = Math.max(1, ...deepFishRows.flatMap((row) => row.rates.map((item) => item.foodPerMin)));
  const jpTechs = imperialGatherTechIds(ctx, 'Japanese', true);
  const productionHref = `/production?${encodeProduction({
    civ: 'Japanese', age: 4, walk: 3, farm: 1, techs: jpTechs,
    rows: [{ unit: ECONOMY_PASSIVE_UNIT.VILLAGER, building: ECONOMY_PASSIVE_BUILDING.TOWN_CENTER, count: '1' }],
    supply: makeEnabledSupply({ ships: '5', fishSource: 'deep', fishWalk: 1, fishTechs }),
  })}`;

  return { woodCostRows, deepFishRows, maxDeepFishRate, productionHref };
}
