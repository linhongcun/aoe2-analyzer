/** 经济看板 05 板块（单件圣物基准、按经济人口持续产金榜与 3 圣物单建筑产线收支映射）纯领域聚合。 */
import { ECO } from '../data/eco';
import {
  ECONOMY_PASSIVE_BUILDING as B,
  ECONOMY_PASSIVE_TECH as T,
  ECONOMY_PASSIVE_UNIT as U,
  imperialGatherTechIds,
  makeEnabledSupply,
} from './dashboardEconomyPopHybrid';
import type { EconomyContext } from './dashboardEconomyTypes';
import { fishTrapFoodAmount } from './foodAmountFacts';
import { calculateProduction, encodeProduction, type ProductionConfig, type ProductionResult } from './production';
import { feitoriaRatesPerMin } from './productionCivSupply';
import { productionRelicRates } from './productionSupply';
import { fishingShipUnitRates, productionSupplyGather } from './productionSupplyGather';
import type { RelicIncomeData } from './relicIncome';
import { civZhOf, fmtFixed, fmtSignedFixed, fmtSignedTrim, fmtTrim } from './shared/formatNumbers';
import { rankCompetition, type RankedRow } from './shared/rankViewHelpers';

export {
  computeHybridMapFoodSummary, computeNonVillagerPopHighlights, computePopGatherEfficiency, imperialGatherTechIds, mahayanaVillagerUnitPop,
  type DeepFishDistanceRow, type HybridFoodWoodRow, type HybridMapFoodSummary, type NonVillagerPopHighlights,
  type PopGatherEfficiencyRow, type PopGatherResourceRanking,
} from './dashboardEconomyPopHybrid';

export interface SingleRelicBenchmark {
  readonly genericGold: number; readonly aztecsGold: number; readonly hindustanisGtrGold: number;
  readonly burgundiansGold: number; readonly burgundiansFood: number; readonly atheismGold: number; readonly atheismMultiplier: number;
}
export type PassiveGoldSourceKey = 'feitoria' | 'varangian-trap' | 'paper-money' | 'vineyards';
export interface PassiveGoldSourceRow {
  readonly key: PassiveGoldSourceKey; readonly civ: string; readonly civZh: string; readonly sourceLabel: string; readonly conditionLabel: string;
  readonly goldPerPopPerMin: number; readonly goldPerPop100: number; readonly unitLabel: string; readonly subMetricText?: string;
  readonly conditionalEstimate?: {
    readonly goldPerSupplyPopPerMin: number; readonly woodcuttersPerShip: number; readonly assumedTrapFood: number;
    readonly datTrapFood: number | null; readonly trapWoodCost: number; readonly lumberRatePerMin: number;
  };
  readonly detailNote: string; readonly href: string;
}
export type ThreeRelicGroup = 'pure-relics' | 'joint-supply';
export interface ThreeRelicLineItem {
  readonly id: 'romans-scorpion' | 'poles-cavalier' | 'burgundians-hc' | 'varangians-guard' | 'varangians-hersir-joint';
  readonly group: ThreeRelicGroup; readonly civ: string; readonly civZh: string; readonly title: string; readonly unitCostMeta: string;
  readonly verdictLabel: string; readonly verdictTone: 'good' | 'warn'; readonly primaryGoldSpend: number; readonly primaryGoldInflow: number;
  readonly primaryGoldBalance: number; readonly comparisonGoldSpend?: number; readonly comparisonGoldBalance?: number;
  readonly goldLedgerSummary: string; readonly goldComparisonSummary: string; readonly fullPremiseNote: string;
  readonly buttonLabel: string; readonly href: string; readonly comparisonHref?: string;
}

const fmt2 = (v: number) => fmtTrim(v, 2);
const fix2 = (v: number) => fmtFixed(v, 2);
const sTrim2 = (v: number) => fmtSignedTrim(v, 2);
const sFix2 = (v: number) => fmtSignedFixed(v, 2);
const prodCfg = (civ: string, techs: number[], rows: ProductionConfig['rows'], supply = makeEnabledSupply()) => ({
  civ, age: 4, walk: 3, farm: 1, techs: [...techs].sort((a, b) => a - b), rows, supply,
});
const prodHref = (cfg: ProductionConfig) => `/production?${encodeProduction(cfg)}`;
const findRes = (res: ProductionResult, key: 'Food' | 'Wood' | 'Gold') => res.supply?.resources.find((r) => r.key === key);

export function computeSingleRelicBenchmark(data: RelicIncomeData): SingleRelicBenchmark {
  const burg = productionRelicRates('Burgundians', false, false, data);
  return {
    genericGold: productionRelicRates('Franks', false, false, data).Gold ?? 0,
    aztecsGold: productionRelicRates('Aztecs', false, false, data).Gold ?? 0,
    hindustanisGtrGold: productionRelicRates('Hindustanis', true, false, data).Gold ?? 0,
    burgundiansGold: burg.Gold ?? 0,
    burgundiansFood: burg.Food ?? 0,
    atheismGold: productionRelicRates('Franks', false, true, data).Gold ?? 0,
    atheismMultiplier: data.modifiers.atheism.value,
  };
}

function varangianTrapMaintenanceStats(ctx: EconomyContext) {
  const fish = fishingShipUnitRates('Varangians', 4, { fishSource: 'trap', fishWalk: 1, fishTechs: [T.FISHING_LINES, T.GILLNETS] });
  const trapWoodCost = ctx.core.buildingById[B.FISH_TRAP]?.cost.Wood ?? 100;
  const { base: assumedTrapFood, ordinaryDatResource88: datTrapFood } = fishTrapFoodAmount(ECO);
  const varTechs = imperialGatherTechIds(ctx, 'Varangians', true);
  const lumberRatePerMin = productionSupplyGather(prodCfg('Varangians', varTechs, []), new Set(varTechs)).ratesPerMinute.Wood;
  const woodcuttersPerShip = lumberRatePerMin > 0 ? ((fish.foodPerShipPerMin / assumedTrapFood) * trapWoodCost) / lumberRatePerMin : 0;
  return { fish, varTechs, trapWoodCost, assumedTrapFood, datTrapFood, lumberRatePerMin, woodcuttersPerShip, goldPerSupplyPopPerMin: fish.goldPerShipPerMin / (1 + woodcuttersPerShip) };
}

export function computePassiveGoldRanking(ctx: EconomyContext): readonly RankedRow<PassiveGoldSourceRow>[] {
  const rows: PassiveGoldSourceRow[] = [];
  const push = (
    key: PassiveGoldSourceKey, civ: string, sourceLabel: string, conditionLabel: string, goldPerPopPerMin: number,
    unitLabel: string, detailNote: string, cfg: ProductionConfig, extra?: Pick<PassiveGoldSourceRow, 'subMetricText' | 'conditionalEstimate'>,
  ) => rows.push({ key, civ, civZh: civZhOf(civ), sourceLabel, conditionLabel, goldPerPopPerMin, goldPerPop100: Math.round(goldPerPopPerMin * 100), unitLabel, detailNote, href: prodHref(cfg), ...extra });

  const feit = feitoriaRatesPerMin();
  if (feit && feit.population > 0) {
    push('feitoria', 'Portuguese', '大商站', `帝王时代建筑 · 占 ${feit.population} 人口`, feit.Gold / feit.population, '金/人口/分',
      `同时自动产出 ${fmt2(feit.Food)} 食/座/分、${fmt2(feit.Wood)} 木/座/分与 ${fmt2(feit.Stone)} 石/座/分，无需采点或往返路程。`,
      prodCfg('Portuguese', imperialGatherTechIds(ctx, 'Portuguese', true), [{ unit: U.CAVALIER, building: B.STABLE, count: '1' }], makeEnabledSupply({ civSpecific: { feitoria: '1' } })),
      { subMetricText: `整座 ${fmt2(feit.Gold)} 金/分` });
  }
  const vt = varangianTrapMaintenanceStats(ctx);
  if (vt.fish.goldPerShipPerMin > 0) {
    push('varangian-trap', 'Varangians', '养鱼场渔船', '帝王 · 钓线 + 刺网 · 航距 1 格', vt.fish.goldPerShipPerMin, '金/船/分',
      `纯船口径兼产 ${fix2(vt.fish.foodPerShipPerMin)} 食/船/分；条件估算按 ${vt.assumedTrapFood} 食/场（数据 ${vt.datTrapFood ?? 700}）、${vt.trapWoodCost} 木/场与帝王伐木 ${fix2(vt.lumberRatePerMin)} 木/分折算，未扣建场停工。`,
      prodCfg('Varangians', vt.varTechs, [{ unit: U.ELITE_VARANGIAN_GUARD, building: B.BARRACKS, count: '1' }], makeEnabledSupply({ ships: '10', fishSource: 'trap', fishWalk: 1, fishTechs: [T.FISHING_LINES, T.GILLNETS] })),
      { conditionalEstimate: { goldPerSupplyPopPerMin: vt.goldPerSupplyPopPerMin, woodcuttersPerShip: vt.woodcuttersPerShip, assumedTrapFood: vt.assumedTrapFood, datTrapFood: vt.datTrapFood, trapWoodCost: vt.trapWoodCost, lumberRatePerMin: vt.lumberRatePerMin } });
  }
  const byproducts: readonly ['paper-money' | 'vineyards', string, number, number, number, string, string, string, (r: { Wood: number; Food: number }) => string][] = [
    ['paper-money', 'Vietnamese', T.PAPER_MONEY, U.ARBALESTER, B.ARCHERY_RANGE, '纸币', '帝王全采集 · 伐木单程 3 格', '金/伐木工/分', (r) => `伐木工正常产出木材（${fix2(r.Wood)} 木/分）的同时稳定副产黄金，无额外人口开销。`],
    ['vineyards', 'Burgundians', T.VINEYARDS, U.CAVALIER, B.STABLE, '勃艮第葡萄园', '帝王全采集 · 农田 1 格', '金/农夫/分', (r) => `农夫耕田主产食物（${fix2(r.Food)} 食/分）的同时缓慢副产黄金，需配合持续补田木材。`],
  ];
  for (const [key, civ, extraTech, unit, building, label, cond, unitLabel, noteOf] of byproducts) {
    const techs = [...imperialGatherTechIds(ctx, civ, true), extraTech].sort((a, b) => a - b);
    const gather = productionSupplyGather(prodCfg(civ, techs, []), new Set(techs));
    const rate = gather.byproductEdges.find((e) => e.kind === key)?.perWorkerPerMin ?? 0;
    if (rate > 0) push(key, civ, label, cond, rate, unitLabel, noteOf(gather.ratesPerMinute), prodCfg(civ, techs, [{ unit, building, count: '1' }]));
  }
  return rankCompetition(rows, (r) => r.goldPerPop100, (a, b) => b.goldPerPop100 - a.goldPerPop100 || a.civ.localeCompare(b.civ));
}

function readGoldBalance(result: ProductionResult) {
  const gold = findRes(result, 'Gold');
  const spend = gold?.spend ?? 0;
  const inflow = (gold?.external ?? 0) + (gold?.byproduct ?? 0);
  const bal = inflow - spend;
  return { spend, inflow, balance: Math.abs(bal) < 1e-6 ? 0 : bal, byproduct: gold?.byproduct ?? 0 };
}

export function computeThreeRelicProductionMap(
  ctx: EconomyContext,
  relicData: RelicIncomeData,
): { readonly pureRelicItems: readonly ThreeRelicLineItem[]; readonly jointSupplyItems: readonly ThreeRelicLineItem[]; readonly baselineGoldPerMin: number } {
  const baselineGoldPerMin = (productionRelicRates('Franks', false, false, relicData).Gold ?? 0) * 3;
  const opts = { relicData };
  const s3 = makeEnabledSupply({ relics: '3' });
  const evalPair = (cfgA: ProductionConfig, cfgB: ProductionConfig) => {
    const resA = calculateProduction(ctx, cfgA, opts);
    const resB = calculateProduction(ctx, cfgB, opts);
    return { cfgA, cfgB, resA, resB, gA: readGoldBalance(resA), gB: readGoldBalance(resB) };
  };
  const makeItem = (
    id: ThreeRelicLineItem['id'], group: ThreeRelicGroup, civ: string, pair: ReturnType<typeof evalPair>,
    fields: Pick<ThreeRelicLineItem, 'title' | 'unitCostMeta' | 'verdictLabel' | 'verdictTone' | 'goldLedgerSummary' | 'goldComparisonSummary' | 'fullPremiseNote' | 'buttonLabel'>,
  ): ThreeRelicLineItem => ({
    id, group, civ, civZh: civZhOf(civ), ...fields,
    primaryGoldSpend: pair.gA.spend, primaryGoldInflow: pair.gA.inflow, primaryGoldBalance: pair.gA.balance,
    comparisonGoldSpend: pair.gB.spend, comparisonGoldBalance: pair.gB.balance, href: prodHref(pair.cfgA), comparisonHref: prodHref(pair.cfgB),
  });

  const romTechs = [...imperialGatherTechIds(ctx, 'Romans', true), T.CONSCRIPTION];
  const rom = evalPair(prodCfg('Romans', romTechs, [{ unit: U.HEAVY_SCORPION, building: B.SIEGE_WORKSHOP, count: '1' }], s3), prodCfg('Romans', romTechs, [{ unit: U.HEAVY_SCORPION, building: B.SIEGE_WORKSHOP, count: '2' }], s3));
  const romWood = findRes(rom.resA, 'Wood');

  const polG = imperialGatherTechIds(ctx, 'Poles', true);
  const pol = evalPair(prodCfg('Poles', [...polG, T.CONSCRIPTION, T.SZLACHTA], [{ unit: U.CAVALIER, building: B.STABLE, count: '1' }], s3), prodCfg('Poles', [...polG, T.SZLACHTA], [{ unit: U.CAVALIER, building: B.STABLE, count: '1' }], s3));
  const polFood = findRes(pol.resA, 'Food');

  const burgG = imperialGatherTechIds(ctx, 'Burgundians', true);
  const burg = evalPair(prodCfg('Burgundians', [...burgG, T.CHEMISTRY], [{ unit: U.HAND_CANNONEER, building: B.ARCHERY_RANGE, count: '1' }], s3), prodCfg('Burgundians', [...burgG, T.CHEMISTRY, T.CONSCRIPTION, T.VINEYARDS], [{ unit: U.HAND_CANNONEER, building: B.ARCHERY_RANGE, count: '1' }], s3));

  const varG = imperialGatherTechIds(ctx, 'Varangians', true);
  const varGuard = evalPair(prodCfg('Varangians', varG, [{ unit: U.ELITE_VARANGIAN_GUARD, building: B.BARRACKS, count: '1' }], s3), prodCfg('Varangians', [...varG, T.CONSCRIPTION], [{ unit: U.ELITE_VARANGIAN_GUARD, building: B.BARRACKS, count: '1' }], s3));
  const varOffFood = findRes(varGuard.resA, 'Food');

  const shipCount = 41;
  const varJoint = evalPair(
    prodCfg('Varangians', [...varG, T.CONSCRIPTION], [{ unit: U.ELITE_HERSIR, building: B.CASTLE, count: '1' }, { unit: U.HUSSAR, building: B.STABLE, count: '2' }],
      makeEnabledSupply({ relics: '3', ships: String(shipCount), fishSource: 'trap', fishWalk: 1, fishTechs: [T.FISHING_LINES, T.GILLNETS] })),
    prodCfg('Varangians', [...varG, T.CONSCRIPTION], [{ unit: U.ELITE_HERSIR, building: B.CASTLE, count: '1' }], s3),
  );
  const extraWoodcutters = shipCount * varangianTrapMaintenanceStats(ctx).woodcuttersPerShip;

  return {
    baselineGoldPerMin,
    pureRelicItems: [
      makeItem('romans-scorpion', 'pure-relics', 'Romans', rom, {
        title: '罗马 · 重型弩炮', unitCostMeta: `1 座攻城工坊 · 单价 ${fmt2(rom.resA.lines[0]?.cost.Gold ?? 0)} 金`, verdictLabel: '1 座可覆盖', verdictTone: 'good', buttonLabel: '复算（1 座）',
        goldLedgerSummary: `耗 ${fmt2(rom.gA.spend)} 金/分，余 ${sTrim2(rom.gA.balance)} 金/分`, goldComparisonSummary: `扩至 2 座即缺 ${sTrim2(rom.gB.balance)} 金/分`,
        fullPremiseNote: `攻城工坊不受征招影响；1 座另需 ${fmt2(romWood?.spend ?? 0)} 木/分（精确 ${(romWood?.villagers ?? 0).toFixed(2)} 名、取整 ${romWood?.rounded ?? 0} 名伐木工）。`,
      }),
      makeItem('poles-cavalier', 'pure-relics', 'Poles', pol, {
        title: '波兰 · 重装骑士（贵族特权）', unitCostMeta: `1 座马厩 · 单价 ${fmt2(pol.resA.lines[0]?.cost.Gold ?? 0)} 金`, verdictLabel: '开征招可覆盖', verdictTone: 'good', buttonLabel: '去复算',
        goldLedgerSummary: `开征招耗 ${fmt2(pol.gA.spend)} 金/分，余 ${sTrim2(pol.gA.balance)} 金/分`, goldComparisonSummary: `无征招耗 ${fmt2(pol.gB.spend)} 金/分（余 ${sTrim2(pol.gB.balance)}）`,
        fullPremiseNote: `已研贵族特权与征招；另需 ${fix2(polFood?.spend ?? 0)} 食/分（${polFood?.rounded ?? 0} 名农夫，不含庄园农田爆发）与补田木材。`,
      }),
      makeItem('burgundians-hc', 'pure-relics', 'Burgundians', burg, {
        title: '勃艮第 · 火枪手', unitCostMeta: `1 座靶场 · 单价 ${fmt2(burg.resA.lines[0]?.cost.Gold ?? 0)} 金`, verdictLabel: '仅无征招覆盖', verdictTone: 'warn', buttonLabel: '去复算',
        goldLedgerSummary: `无征招耗 ${fix2(burg.gA.spend)} 金/分，余 ${sFix2(burg.gA.balance)} 金/分`,
        goldComparisonSummary: `开征招耗 ${fix2(burg.gB.spend)}；配葡萄园副产（+${fix2(burg.gB.byproduct)}）仍缺 ${sFix2(burg.gB.balance)} 金/分`,
        fullPremiseNote: `3 圣物同时提供 ${fmt2(findRes(burg.resA, 'Food')?.external ?? 0)} 食/分；征招开关直接决定能否断金自持，仅配满足该线食需的 ${findRes(burg.resB, 'Food')?.rounded ?? 0} 名葡萄园农夫仍不足以补平开征招缺口。`,
      }),
      makeItem('varangians-guard', 'pure-relics', 'Varangians', varGuard, {
        title: '瓦兰吉 · 精锐瓦兰吉卫队', unitCostMeta: `1 座兵营 · 单价 ${fmt2(varGuard.resA.lines[0]?.cost.Gold ?? 0)} 金`, verdictLabel: '无征招恰好打平', verdictTone: 'warn', buttonLabel: '去复算',
        goldLedgerSummary: `无征招耗 ${fmt2(varGuard.gA.spend)} 金/分，打平 ${fmt2(varGuard.gA.balance)} 金/分`, goldComparisonSummary: `开征招耗 ${fix2(varGuard.gB.spend)} 金/分，缺 ${sFix2(varGuard.gB.balance)} 金/分`,
        fullPremiseNote: `在兵营训练；无征招另需 ${fix2(varOffFood?.spend ?? 0)} 食/分（${varOffFood?.rounded ?? 0} 名农夫）与补田木工，开征招须额外补金源。`,
      }),
    ],
    jointSupplyItems: [
      makeItem('varangians-hersir-joint', 'joint-supply', 'Varangians', varJoint, {
        title: '瓦兰吉 · 精锐首领 + 2 马厩翼骑兵', unitCostMeta: '1 城 + 2 马厩 · 开征招', verdictLabel: `联合供给余 ${sFix2(varJoint.gA.balance)}`, verdictTone: 'good', buttonLabel: '复算联合方案',
        goldLedgerSummary: `总金耗 ${fix2(varJoint.gA.spend)} 金/分（纯 3 圣物不够）`,
        goldComparisonSummary: `3 圣物 ${fmt2(baselineGoldPerMin)} + ${shipCount} 船 ${fix2(varJoint.resA.supply?.fishing.goldTotalPerMin ?? 0)} = ${fix2(varJoint.gA.inflow)}，余 ${sFix2(varJoint.gA.balance)} 金/分`,
        fullPremiseNote: `${shipCount} 艘养鱼场渔船另占 ${shipCount} 供给人口（同步产出 ${fix2(varJoint.resA.supply?.fishing.foodTotalPerMin ?? 0)} 食/分覆盖 ${fix2(findRes(varJoint.resA, 'Food')?.spend ?? 0)} 食/分）；持续生产木栏未计约 ${extraWoodcutters.toFixed(1)} 名养鱼场续建伐木工与建场停工。`,
      }),
    ],
  };
}
