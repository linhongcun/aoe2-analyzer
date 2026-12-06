/** issue 1872：经济看板 05 板块（单件圣物基准、按经济人口持续产金榜与 3 圣物单建筑产线收支映射）纯领域聚合。 */
import { civByEn } from '../data';
import { ECO } from '../data/eco';
import { calculateProduction, encodeProduction, type ProductionConfig, type ProductionResult } from './production';
import { feitoriaRatesPerMin } from './productionCivSupply';
import { productionRelicRates } from './productionSupply';
import { fishingShipUnitRates, productionSupplyGather } from './productionSupplyGather';
import { fishTrapFoodAmount } from './foodAmountFacts';
import type { RelicIncomeData } from './relicIncome';
import { rankCompetition, type RankedRow } from './dashboardRank';
import type { EconomyContext } from './dashboardEconomyProduction';
import {
  ECONOMY_PASSIVE_BUILDING,
  ECONOMY_PASSIVE_TECH,
  ECONOMY_PASSIVE_UNIT,
  imperialGatherTechIds,
  makeEnabledSupply,
} from './dashboardEconomyPopHybrid';

export {
  computeHybridMapFoodSummary,
  computeNonVillagerPopHighlights,
  computePopGatherEfficiency,
  imperialGatherTechIds,
  mahayanaVillagerUnitPop,
  type DeepFishDistanceRow,
  type HybridFoodWoodRow,
  type HybridMapFoodSummary,
  type NonVillagerPopHighlights,
  type PopGatherEfficiencyRow,
  type PopGatherResourceRanking,
} from './dashboardEconomyPopHybrid';

const MINUS = '−';
const civZhOf = (en: string) => civByEn(en)?.zh ?? en;
const fmtTrim2 = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
};
const fmtFixed2 = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(2);
};
const fmtSignedTrim2 = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded > 0 ? `+${rounded}` : rounded < 0 ? `${MINUS}${Math.abs(rounded)}` : '0';
};
const fmtSignedFixed2 = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded > 0 ? `+${rounded.toFixed(2)}` : rounded < 0 ? `${MINUS}${Math.abs(rounded).toFixed(2)}` : '0.00';
};

export interface SingleRelicBenchmark {
  readonly genericGold: number;
  readonly aztecsGold: number;
  readonly hindustanisGtrGold: number;
  readonly burgundiansGold: number;
  readonly burgundiansFood: number;
  readonly atheismGold: number;
  readonly atheismMultiplier: number;
}

export function computeSingleRelicBenchmark(data: RelicIncomeData): SingleRelicBenchmark {
  const generic = productionRelicRates('Franks', false, false, data);
  const aztecs = productionRelicRates('Aztecs', false, false, data);
  const hindustanis = productionRelicRates('Hindustanis', true, false, data);
  const burgundians = productionRelicRates('Burgundians', false, false, data);
  const atheism = productionRelicRates('Franks', false, true, data);
  return {
    genericGold: generic.Gold ?? 0,
    aztecsGold: aztecs.Gold ?? 0,
    hindustanisGtrGold: hindustanis.Gold ?? 0,
    burgundiansGold: burgundians.Gold ?? 0,
    burgundiansFood: burgundians.Food ?? 0,
    atheismGold: atheism.Gold ?? 0,
    atheismMultiplier: data.modifiers.atheism.value,
  };
}

export type PassiveGoldSourceKey = 'feitoria' | 'varangian-trap' | 'paper-money' | 'vineyards';

export interface PassiveGoldSourceRow {
  readonly key: PassiveGoldSourceKey;
  readonly civ: string;
  readonly civZh: string;
  readonly sourceLabel: string;
  readonly conditionLabel: string;
  readonly goldPerPopPerMin: number;
  readonly goldPerPop100: number;
  readonly unitLabel: string;
  readonly subMetricText?: string;
  readonly conditionalEstimate?: {
    readonly goldPerSupplyPopPerMin: number;
    readonly woodcuttersPerShip: number;
    readonly assumedTrapFood: number;
    readonly datTrapFood: number | null;
    readonly trapWoodCost: number;
    readonly lumberRatePerMin: number;
  };
  readonly detailNote: string;
  readonly href: string;
}

function varangianTrapMaintenanceStats(ctx: EconomyContext) {
  const fishTechs = [ECONOMY_PASSIVE_TECH.FISHING_LINES, ECONOMY_PASSIVE_TECH.GILLNETS];
  const fish = fishingShipUnitRates('Varangians', 4, { fishSource: 'trap', fishWalk: 1, fishTechs });
  const trapWoodCost = ctx.core.buildingById[ECONOMY_PASSIVE_BUILDING.FISH_TRAP]?.cost.Wood ?? 100;
  const trapInfo = fishTrapFoodAmount(ECO);
  const assumedTrapFood = trapInfo.base;
  const datTrapFood = trapInfo.ordinaryDatResource88;
  const varTechs = imperialGatherTechIds(ctx, 'Varangians', true);
  const varGather = productionSupplyGather(
    { civ: 'Varangians', age: 4, walk: 3, farm: 1, techs: varTechs, rows: [], supply: makeEnabledSupply() },
    new Set(varTechs),
  );
  const lumberRatePerMin = varGather.ratesPerMinute.Wood;
  const woodcuttersPerShip = lumberRatePerMin > 0 ? ((fish.foodPerShipPerMin / assumedTrapFood) * trapWoodCost) / lumberRatePerMin : 0;
  const goldPerSupplyPopPerMin = fish.goldPerShipPerMin / (1 + woodcuttersPerShip);
  return { fish, varTechs, trapWoodCost, assumedTrapFood, datTrapFood, lumberRatePerMin, woodcuttersPerShip, goldPerSupplyPopPerMin };
}

export function computePassiveGoldRanking(ctx: EconomyContext): readonly RankedRow<PassiveGoldSourceRow>[] {
  const rows: PassiveGoldSourceRow[] = [];

  const feit = feitoriaRatesPerMin();
  if (feit && feit.population > 0) {
    const portTechs = imperialGatherTechIds(ctx, 'Portuguese', true);
    const goldPerPop = feit.Gold / feit.population;
    const cfg: ProductionConfig = {
      civ: 'Portuguese', age: 4, walk: 3, farm: 1, techs: portTechs,
      rows: [{ unit: ECONOMY_PASSIVE_UNIT.CAVALIER, building: ECONOMY_PASSIVE_BUILDING.STABLE, count: '1' }],
      supply: makeEnabledSupply({ civSpecific: { feitoria: '1' } }),
    };
    rows.push({
      key: 'feitoria', civ: 'Portuguese', civZh: civZhOf('Portuguese'), sourceLabel: '大商站',
      conditionLabel: `帝王时代建筑 · 占 ${feit.population} 人口`,
      goldPerPopPerMin: goldPerPop, goldPerPop100: Math.round(goldPerPop * 100),
      unitLabel: '金/人口/分', subMetricText: `整座 ${fmtTrim2(feit.Gold)} 金/分`,
      detailNote: `同时自动产出 ${fmtTrim2(feit.Food)} 食/座/分、${fmtTrim2(feit.Wood)} 木/座/分与 ${fmtTrim2(feit.Stone)} 石/座/分，无需采点或往返路程。`,
      href: `/production?${encodeProduction(cfg)}`,
    });
  }

  const varTrap = varangianTrapMaintenanceStats(ctx);
  if (varTrap.fish.goldPerShipPerMin > 0) {
    const cfg: ProductionConfig = {
      civ: 'Varangians', age: 4, walk: 3, farm: 1, techs: varTrap.varTechs,
      rows: [{ unit: ECONOMY_PASSIVE_UNIT.ELITE_VARANGIAN_GUARD, building: ECONOMY_PASSIVE_BUILDING.BARRACKS, count: '1' }],
      supply: makeEnabledSupply({ ships: '10', fishSource: 'trap', fishWalk: 1, fishTechs: [ECONOMY_PASSIVE_TECH.FISHING_LINES, ECONOMY_PASSIVE_TECH.GILLNETS] }),
    };
    rows.push({
      key: 'varangian-trap', civ: 'Varangians', civZh: civZhOf('Varangians'), sourceLabel: '养鱼场渔船',
      conditionLabel: '帝王 · 钓线 + 刺网 · 航距 1 格',
      goldPerPopPerMin: varTrap.fish.goldPerShipPerMin, goldPerPop100: Math.round(varTrap.fish.goldPerShipPerMin * 100),
      unitLabel: '金/船/分',
      conditionalEstimate: {
        goldPerSupplyPopPerMin: varTrap.goldPerSupplyPopPerMin,
        woodcuttersPerShip: varTrap.woodcuttersPerShip,
        assumedTrapFood: varTrap.assumedTrapFood,
        datTrapFood: varTrap.datTrapFood,
        trapWoodCost: varTrap.trapWoodCost,
        lumberRatePerMin: varTrap.lumberRatePerMin,
      },
      detailNote: `纯船口径兼产 ${fmtFixed2(varTrap.fish.foodPerShipPerMin)} 食/船/分；条件估算按 ${varTrap.assumedTrapFood} 食/场（数据 ${varTrap.datTrapFood ?? 700}）、${varTrap.trapWoodCost} 木/场与帝王伐木 ${fmtFixed2(varTrap.lumberRatePerMin)} 木/分折算，未扣建场停工。`,
      href: `/production?${encodeProduction(cfg)}`,
    });
  }

  const vietTechs = [...imperialGatherTechIds(ctx, 'Vietnamese', true), ECONOMY_PASSIVE_TECH.PAPER_MONEY].sort((a, b) => a - b);
  const vietGather = productionSupplyGather({ civ: 'Vietnamese', age: 4, walk: 3, farm: 1, techs: vietTechs, rows: [], supply: makeEnabledSupply() }, new Set(vietTechs));
  const pmRate = vietGather.byproductEdges.find((edge) => edge.kind === 'paper-money')?.perWorkerPerMin ?? 0;
  if (pmRate > 0) {
    const cfg: ProductionConfig = {
      civ: 'Vietnamese', age: 4, walk: 3, farm: 1, techs: vietTechs,
      rows: [{ unit: ECONOMY_PASSIVE_UNIT.ARBALESTER, building: ECONOMY_PASSIVE_BUILDING.ARCHERY_RANGE, count: '1' }],
      supply: makeEnabledSupply(),
    };
    rows.push({
      key: 'paper-money', civ: 'Vietnamese', civZh: civZhOf('Vietnamese'), sourceLabel: '纸币',
      conditionLabel: '帝王全采集 · 伐木单程 3 格',
      goldPerPopPerMin: pmRate, goldPerPop100: Math.round(pmRate * 100), unitLabel: '金/伐木工/分',
      detailNote: `伐木工正常产出木材（${fmtFixed2(vietGather.ratesPerMinute.Wood)} 木/分）的同时稳定副产黄金，无额外人口开销。`,
      href: `/production?${encodeProduction(cfg)}`,
    });
  }

  const burgTechs = [...imperialGatherTechIds(ctx, 'Burgundians', true), ECONOMY_PASSIVE_TECH.VINEYARDS].sort((a, b) => a - b);
  const burgGather = productionSupplyGather({ civ: 'Burgundians', age: 4, walk: 3, farm: 1, techs: burgTechs, rows: [], supply: makeEnabledSupply() }, new Set(burgTechs));
  const vinRate = burgGather.byproductEdges.find((edge) => edge.kind === 'vineyards')?.perWorkerPerMin ?? 0;
  if (vinRate > 0) {
    const cfg: ProductionConfig = {
      civ: 'Burgundians', age: 4, walk: 3, farm: 1, techs: burgTechs,
      rows: [{ unit: ECONOMY_PASSIVE_UNIT.CAVALIER, building: ECONOMY_PASSIVE_BUILDING.STABLE, count: '1' }],
      supply: makeEnabledSupply(),
    };
    rows.push({
      key: 'vineyards', civ: 'Burgundians', civZh: civZhOf('Burgundians'), sourceLabel: '勃艮第葡萄园',
      conditionLabel: '帝王全采集 · 农田 1 格',
      goldPerPopPerMin: vinRate, goldPerPop100: Math.round(vinRate * 100), unitLabel: '金/农夫/分',
      detailNote: `农夫耕田主产食物（${fmtFixed2(burgGather.ratesPerMinute.Food)} 食/分）的同时缓慢副产黄金，需配合持续补田木材。`,
      href: `/production?${encodeProduction(cfg)}`,
    });
  }

  return rankCompetition(rows, (row) => row.goldPerPop100, (a, b) => b.goldPerPop100 - a.goldPerPop100 || a.civ.localeCompare(b.civ));
}

export type ThreeRelicGroup = 'pure-relics' | 'joint-supply';

export interface ThreeRelicLineItem {
  readonly id: 'romans-scorpion' | 'poles-cavalier' | 'burgundians-hc' | 'varangians-guard' | 'varangians-hersir-joint';
  readonly group: ThreeRelicGroup;
  readonly civ: string;
  readonly civZh: string;
  readonly title: string;
  readonly unitCostMeta: string;
  readonly verdictLabel: string;
  readonly verdictTone: 'good' | 'warn';
  readonly primaryGoldSpend: number;
  readonly primaryGoldInflow: number;
  readonly primaryGoldBalance: number;
  readonly comparisonGoldSpend?: number;
  readonly comparisonGoldBalance?: number;
  readonly goldLedgerSummary: string;
  readonly goldComparisonSummary: string;
  readonly fullPremiseNote: string;
  readonly buttonLabel: string;
  readonly href: string;
  readonly comparisonHref?: string;
}

function readGoldBalance(result: ProductionResult): { spend: number; inflow: number; balance: number; byproduct: number } {
  const gold = result.supply?.resources.find((r) => r.key === 'Gold');
  const spend = gold?.spend ?? 0;
  const inflow = (gold?.external ?? 0) + (gold?.byproduct ?? 0);
  const rawBalance = inflow - spend;
  return { spend, inflow, balance: Math.abs(rawBalance) < 1e-6 ? 0 : rawBalance, byproduct: gold?.byproduct ?? 0 };
}

export function computeThreeRelicProductionMap(
  ctx: EconomyContext,
  relicData: RelicIncomeData,
): { readonly pureRelicItems: readonly ThreeRelicLineItem[]; readonly jointSupplyItems: readonly ThreeRelicLineItem[]; readonly baselineGoldPerMin: number } {
  const baselineGoldPerMin = (productionRelicRates('Franks', false, false, relicData).Gold ?? 0) * 3;
  const opts = { relicData };

  const romTechs = [...imperialGatherTechIds(ctx, 'Romans', true), ECONOMY_PASSIVE_TECH.CONSCRIPTION].sort((a, b) => a - b);
  const rom1Cfg: ProductionConfig = {
    civ: 'Romans', age: 4, walk: 3, farm: 1, techs: romTechs,
    rows: [{ unit: ECONOMY_PASSIVE_UNIT.HEAVY_SCORPION, building: ECONOMY_PASSIVE_BUILDING.SIEGE_WORKSHOP, count: '1' }],
    supply: makeEnabledSupply({ relics: '3' }),
  };
  const rom2Cfg: ProductionConfig = { ...rom1Cfg, rows: [{ unit: ECONOMY_PASSIVE_UNIT.HEAVY_SCORPION, building: ECONOMY_PASSIVE_BUILDING.SIEGE_WORKSHOP, count: '2' }] };
  const rom1 = calculateProduction(ctx, rom1Cfg, opts);
  const rom2 = calculateProduction(ctx, rom2Cfg, opts);
  const rom1Gold = readGoldBalance(rom1);
  const rom2Gold = readGoldBalance(rom2);
  const romWood = rom1.supply?.resources.find((r) => r.key === 'Wood');

  const polGather = imperialGatherTechIds(ctx, 'Poles', true);
  const polOnCfg: ProductionConfig = {
    civ: 'Poles', age: 4, walk: 3, farm: 1,
    techs: [...polGather, ECONOMY_PASSIVE_TECH.CONSCRIPTION, ECONOMY_PASSIVE_TECH.SZLACHTA].sort((a, b) => a - b),
    rows: [{ unit: ECONOMY_PASSIVE_UNIT.CAVALIER, building: ECONOMY_PASSIVE_BUILDING.STABLE, count: '1' }],
    supply: makeEnabledSupply({ relics: '3' }),
  };
  const polOffCfg: ProductionConfig = { ...polOnCfg, techs: [...polGather, ECONOMY_PASSIVE_TECH.SZLACHTA].sort((a, b) => a - b) };
  const polOn = calculateProduction(ctx, polOnCfg, opts);
  const polOff = calculateProduction(ctx, polOffCfg, opts);
  const polOnGold = readGoldBalance(polOn);
  const polOffGold = readGoldBalance(polOff);
  const polFood = polOn.supply?.resources.find((r) => r.key === 'Food');

  const burgGather = imperialGatherTechIds(ctx, 'Burgundians', true);
  const burgOffCfg: ProductionConfig = {
    civ: 'Burgundians', age: 4, walk: 3, farm: 1,
    techs: [...burgGather, ECONOMY_PASSIVE_TECH.CHEMISTRY].sort((a, b) => a - b),
    rows: [{ unit: ECONOMY_PASSIVE_UNIT.HAND_CANNONEER, building: ECONOMY_PASSIVE_BUILDING.ARCHERY_RANGE, count: '1' }],
    supply: makeEnabledSupply({ relics: '3' }),
  };
  const burgOnCfg: ProductionConfig = {
    ...burgOffCfg,
    techs: [...burgGather, ECONOMY_PASSIVE_TECH.CHEMISTRY, ECONOMY_PASSIVE_TECH.CONSCRIPTION, ECONOMY_PASSIVE_TECH.VINEYARDS].sort((a, b) => a - b),
  };
  const burgOff = calculateProduction(ctx, burgOffCfg, opts);
  const burgOn = calculateProduction(ctx, burgOnCfg, opts);
  const burgOffGold = readGoldBalance(burgOff);
  const burgOnGold = readGoldBalance(burgOn);
  const burgRelicFood = burgOff.supply?.resources.find((r) => r.key === 'Food')?.external ?? 0;
  const burgOnFarmers = burgOn.supply?.resources.find((r) => r.key === 'Food')?.rounded ?? 0;

  const varGather = imperialGatherTechIds(ctx, 'Varangians', true);
  const varOffCfg: ProductionConfig = {
    civ: 'Varangians', age: 4, walk: 3, farm: 1, techs: varGather,
    rows: [{ unit: ECONOMY_PASSIVE_UNIT.ELITE_VARANGIAN_GUARD, building: ECONOMY_PASSIVE_BUILDING.BARRACKS, count: '1' }],
    supply: makeEnabledSupply({ relics: '3' }),
  };
  const varOnCfg: ProductionConfig = { ...varOffCfg, techs: [...varGather, ECONOMY_PASSIVE_TECH.CONSCRIPTION].sort((a, b) => a - b) };
  const varOff = calculateProduction(ctx, varOffCfg, opts);
  const varOn = calculateProduction(ctx, varOnCfg, opts);
  const varOffGold = readGoldBalance(varOff);
  const varOnGold = readGoldBalance(varOn);
  const varOffFood = varOff.supply?.resources.find((r) => r.key === 'Food');

  const shipCount = 41;
  const varJointCfg: ProductionConfig = {
    civ: 'Varangians', age: 4, walk: 3, farm: 1,
    techs: [...varGather, ECONOMY_PASSIVE_TECH.CONSCRIPTION].sort((a, b) => a - b),
    rows: [
      { unit: ECONOMY_PASSIVE_UNIT.ELITE_HERSIR, building: ECONOMY_PASSIVE_BUILDING.CASTLE, count: '1' },
      { unit: ECONOMY_PASSIVE_UNIT.HUSSAR, building: ECONOMY_PASSIVE_BUILDING.STABLE, count: '2' },
    ],
    supply: makeEnabledSupply({
      relics: '3', ships: String(shipCount), fishSource: 'trap', fishWalk: 1,
      fishTechs: [ECONOMY_PASSIVE_TECH.FISHING_LINES, ECONOMY_PASSIVE_TECH.GILLNETS],
    }),
  };
  const varPureHersirCfg: ProductionConfig = {
    civ: 'Varangians', age: 4, walk: 3, farm: 1,
    techs: [...varGather, ECONOMY_PASSIVE_TECH.CONSCRIPTION].sort((a, b) => a - b),
    rows: [{ unit: ECONOMY_PASSIVE_UNIT.ELITE_HERSIR, building: ECONOMY_PASSIVE_BUILDING.CASTLE, count: '1' }],
    supply: makeEnabledSupply({ relics: '3' }),
  };
  const varJoint = calculateProduction(ctx, varJointCfg, opts);
  const varPureHersir = calculateProduction(ctx, varPureHersirCfg, opts);
  const varJointGold = readGoldBalance(varJoint);
  const varPureGold = readGoldBalance(varPureHersir);
  const shipGoldTotal = varJoint.supply?.fishing.goldTotalPerMin ?? 0;
  const shipFoodTotal = varJoint.supply?.fishing.foodTotalPerMin ?? 0;
  const jointFoodSpend = varJoint.supply?.resources.find((r) => r.key === 'Food')?.spend ?? 0;
  const extraWoodcutters = shipCount * varangianTrapMaintenanceStats(ctx).woodcuttersPerShip;

  const pureRelicItems: ThreeRelicLineItem[] = [
    {
      id: 'romans-scorpion', group: 'pure-relics', civ: 'Romans', civZh: civZhOf('Romans'),
      title: '罗马 · 重型弩炮',
      unitCostMeta: `1 座攻城工坊 · 单价 ${fmtTrim2(rom1.lines[0]?.cost.Gold ?? 0)} 金`,
      verdictLabel: '1 座可覆盖', verdictTone: 'good',
      primaryGoldSpend: rom1Gold.spend, primaryGoldInflow: rom1Gold.inflow, primaryGoldBalance: rom1Gold.balance,
      comparisonGoldSpend: rom2Gold.spend, comparisonGoldBalance: rom2Gold.balance,
      goldLedgerSummary: `耗 ${fmtTrim2(rom1Gold.spend)} 金/分，余 ${fmtSignedTrim2(rom1Gold.balance)} 金/分`,
      goldComparisonSummary: `扩至 2 座即缺 ${fmtSignedTrim2(rom2Gold.balance)} 金/分`,
      fullPremiseNote: `攻城工坊不受征招影响；1 座另需 ${fmtTrim2(romWood?.spend ?? 0)} 木/分（精确 ${(romWood?.villagers ?? 0).toFixed(2)} 名、取整 ${romWood?.rounded ?? 0} 名伐木工）。`,
      buttonLabel: '复算（1 座）',
      href: `/production?${encodeProduction(rom1Cfg)}`,
      comparisonHref: `/production?${encodeProduction(rom2Cfg)}`,
    },
    {
      id: 'poles-cavalier', group: 'pure-relics', civ: 'Poles', civZh: civZhOf('Poles'),
      title: '波兰 · 重装骑士（贵族特权）',
      unitCostMeta: `1 座马厩 · 单价 ${fmtTrim2(polOn.lines[0]?.cost.Gold ?? 0)} 金`,
      verdictLabel: '开征招可覆盖', verdictTone: 'good',
      primaryGoldSpend: polOnGold.spend, primaryGoldInflow: polOnGold.inflow, primaryGoldBalance: polOnGold.balance,
      comparisonGoldSpend: polOffGold.spend, comparisonGoldBalance: polOffGold.balance,
      goldLedgerSummary: `开征招耗 ${fmtTrim2(polOnGold.spend)} 金/分，余 ${fmtSignedTrim2(polOnGold.balance)} 金/分`,
      goldComparisonSummary: `无征招耗 ${fmtTrim2(polOffGold.spend)} 金/分（余 ${fmtSignedTrim2(polOffGold.balance)}）`,
      fullPremiseNote: `已研贵族特权与征招；另需 ${fmtFixed2(polFood?.spend ?? 0)} 食/分（${polFood?.rounded ?? 0} 名农夫，不含庄园农田爆发）与补田木材。`,
      buttonLabel: '去复算',
      href: `/production?${encodeProduction(polOnCfg)}`,
      comparisonHref: `/production?${encodeProduction(polOffCfg)}`,
    },
    {
      id: 'burgundians-hc', group: 'pure-relics', civ: 'Burgundians', civZh: civZhOf('Burgundians'),
      title: '勃艮第 · 火枪手',
      unitCostMeta: `1 座靶场 · 单价 ${fmtTrim2(burgOff.lines[0]?.cost.Gold ?? 0)} 金`,
      verdictLabel: '仅无征招覆盖', verdictTone: 'warn',
      primaryGoldSpend: burgOffGold.spend, primaryGoldInflow: burgOffGold.inflow, primaryGoldBalance: burgOffGold.balance,
      comparisonGoldSpend: burgOnGold.spend, comparisonGoldBalance: burgOnGold.balance,
      goldLedgerSummary: `无征招耗 ${fmtFixed2(burgOffGold.spend)} 金/分，余 ${fmtSignedFixed2(burgOffGold.balance)} 金/分`,
      goldComparisonSummary: `开征招耗 ${fmtFixed2(burgOnGold.spend)}；配葡萄园副产（+${fmtFixed2(burgOnGold.byproduct)}）仍缺 ${fmtSignedFixed2(burgOnGold.balance)} 金/分`,
      fullPremiseNote: `3 圣物同时提供 ${fmtTrim2(burgRelicFood)} 食/分；征招开关直接决定能否断金自持，仅配满足该线食需的 ${burgOnFarmers} 名葡萄园农夫仍不足以补平开征招缺口。`,
      buttonLabel: '去复算',
      href: `/production?${encodeProduction(burgOffCfg)}`,
      comparisonHref: `/production?${encodeProduction(burgOnCfg)}`,
    },
    {
      id: 'varangians-guard', group: 'pure-relics', civ: 'Varangians', civZh: civZhOf('Varangians'),
      title: '瓦兰吉 · 精锐瓦兰吉卫队',
      unitCostMeta: `1 座兵营 · 单价 ${fmtTrim2(varOff.lines[0]?.cost.Gold ?? 0)} 金`,
      verdictLabel: '无征招恰好打平', verdictTone: 'warn',
      primaryGoldSpend: varOffGold.spend, primaryGoldInflow: varOffGold.inflow, primaryGoldBalance: varOffGold.balance,
      comparisonGoldSpend: varOnGold.spend, comparisonGoldBalance: varOnGold.balance,
      goldLedgerSummary: `无征招耗 ${fmtTrim2(varOffGold.spend)} 金/分，打平 ${fmtTrim2(varOffGold.balance)} 金/分`,
      goldComparisonSummary: `开征招耗 ${fmtFixed2(varOnGold.spend)} 金/分，缺 ${fmtSignedFixed2(varOnGold.balance)} 金/分`,
      fullPremiseNote: `在兵营训练；无征招另需 ${fmtFixed2(varOffFood?.spend ?? 0)} 食/分（${varOffFood?.rounded ?? 0} 名农夫）与补田木工，开征招须额外补金源。`,
      buttonLabel: '去复算',
      href: `/production?${encodeProduction(varOffCfg)}`,
      comparisonHref: `/production?${encodeProduction(varOnCfg)}`,
    },
  ];

  const jointSupplyItems: ThreeRelicLineItem[] = [
    {
      id: 'varangians-hersir-joint', group: 'joint-supply', civ: 'Varangians', civZh: civZhOf('Varangians'),
      title: '瓦兰吉 · 精锐首领 + 2 马厩翼骑兵',
      unitCostMeta: '1 城 + 2 马厩 · 开征招',
      verdictLabel: `联合供给余 ${fmtSignedFixed2(varJointGold.balance)}`, verdictTone: 'good',
      primaryGoldSpend: varJointGold.spend, primaryGoldInflow: varJointGold.inflow, primaryGoldBalance: varJointGold.balance,
      comparisonGoldSpend: varPureGold.spend, comparisonGoldBalance: varPureGold.balance,
      goldLedgerSummary: `总金耗 ${fmtFixed2(varJointGold.spend)} 金/分（纯 3 圣物不够）`,
      goldComparisonSummary: `3 圣物 ${fmtTrim2(baselineGoldPerMin)} + ${shipCount} 船 ${fmtFixed2(shipGoldTotal)} = ${fmtFixed2(varJointGold.inflow)}，余 ${fmtSignedFixed2(varJointGold.balance)} 金/分`,
      fullPremiseNote: `${shipCount} 艘养鱼场渔船另占 ${shipCount} 供给人口（同步产出 ${fmtFixed2(shipFoodTotal)} 食/分覆盖 ${fmtFixed2(jointFoodSpend)} 食/分）；持续生产木栏未计约 ${extraWoodcutters.toFixed(1)} 名养鱼场续建伐木工与建场停工。`,
      buttonLabel: '复算联合方案',
      href: `/production?${encodeProduction(varJointCfg)}`,
      comparisonHref: `/production?${encodeProduction(varPureHersirCfg)}`,
    },
  ];

  return { pureRelicItems, jointSupplyItems, baselineGoldPerMin };
}
