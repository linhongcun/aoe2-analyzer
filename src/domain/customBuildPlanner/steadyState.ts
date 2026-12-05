/** Step A：稳态训练、房屋与续田维护开销及有限自然食物预算。 */
import { evaluateFarmFood } from '../foodAmountFacts';
import { gatherModel } from '../realCost';
import { calculateProduction, type ProductionConfig } from '../production';
import { applyEffects, baseMods } from '../buildSimEffects';
import type { EcoData, Res, Stock } from '../buildSim';
import type { CustomBuildPlannerContext, FoodBudgetReport, NaturalFoodSourceReport, NormalizedCustomBuildGoal, SteadyStateSummary } from './types';

export const FORAGE_BUSH_FOOD = 125;
const RES: Res[] = ['food', 'wood', 'gold', 'stone'];
const zero = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const addStock = (a: Stock, b: Stock) => {
  for (const r of RES) a[r] += b[r];
};
const COST_KEY: Record<string, Res> = { Food: 'food', Wood: 'wood', Gold: 'gold', Stone: 'stone' };
const stockOf = (cost: Record<string, number> | undefined): Stock => {
  const out = zero();
  for (const [k, v] of Object.entries(cost ?? {})) if (COST_KEY[k]) out[COST_KEY[k]!] = v;
  return out;
};

export function farmCapacityModel(ctx: CustomBuildPlannerContext, goal: NormalizedCustomBuildGoal) {
  const evalCtx = { core: ctx.core, trees: ctx.trees };
  const ev = goal.civ === 'Generic' ? evaluateFarmFood(evalCtx, '', 1) : evaluateFarmFood(evalCtx, goal.civ, 1);
  const base = ev.value ?? ev.evidence.baseResource36 ?? 175;
  const upgradeMultiplier = ev.modifiers.chineseTeamMultiplier ?? ev.modifiers.sicilianUpgradeMultiplier ?? 1;
  return {
    baseCapacity: base,
    techAdds: { ...ev.evidence.techResource36Adds },
    upgradeMultiplier,
    pendingReason: ev.pendingReason,
    capacityFor(completed: ReadonlySet<number> | number[]) {
      const set = Array.isArray(completed) ? new Set(completed) : completed;
      let cap = base;
      for (const [id, add] of Object.entries(ev.evidence.techResource36Adds)) if (set.has(Number(id))) cap += add * upgradeMultiplier;
      return Number.isFinite(cap) ? cap : base;
    },
  };
}

function productionLines(ctx: CustomBuildPlannerContext, goal: NormalizedCustomBuildGoal, eco: EcoData) {
  if (goal.civ === 'Generic') {
    const gather = gatherModel(goal.targetAge, '', { walkTiles: goal.simParams.walkTiles, farmTiles: goal.simParams.nearTiles });
    return {
      lines: goal.steadyProduction.map((row) => {
        const data = eco.units[row.unitId]!;
        const seconds = data.timeAt?.[String(row.buildingId)] ?? data.trainTime;
        const cost = stockOf(data.cost as Record<string, number>);
        const batchesPerMinute = (60 * row.count) / seconds;
        const spendPerMin = zero();
        for (const r of RES) spendPerMin[r] = cost[r] * batchesPerMinute;
        return {
          unitId: row.unitId,
          buildingId: row.buildingId,
          count: row.count,
          trainSeconds: seconds,
          cost,
          batchesPerMinute,
          perMinute: batchesPerMinute,
          spendPerMin,
        };
      }),
      incomes: { food: gather.rate.farm * 60, wood: gather.rate.wood * 60, gold: gather.rate.gold * 60, stone: gather.rate.stone * 60 },
      warnings: [] as string[],
    };
  }
  const config: ProductionConfig = {
    civ: goal.civ,
    age: goal.targetAge,
    techs: goal.techs.effectiveEcoTechs,
    walk: goal.simParams.walkTiles,
    farm: goal.simParams.nearTiles,
    rows: goal.steadyProduction.map((x) => ({ unit: x.unitId, building: x.buildingId, count: String(x.count) })),
  };
  const result = calculateProduction(ctx, config);
  const incomes = Object.fromEntries(
    result.resources.map((x) => [x.key === 'Food' ? 'food' : x.key === 'Wood' ? 'wood' : x.key === 'Gold' ? 'gold' : 'stone', x.income]),
  ) as Record<Res, number>;
  return {
    lines: result.lines.map((line) => {
      const cost = stockOf(line.cost as Record<string, number>);
      const spendPerMin = stockOf(line.spend as unknown as Record<string, number>);
      return {
        unitId: line.unit.id,
        buildingId: line.building,
        count: line.count,
        trainSeconds: line.seconds,
        cost,
        batchesPerMinute: line.batchesPerMinute,
        perMinute: line.perMinute,
        spendPerMin,
      };
    }),
    incomes,
    warnings: result.warnings,
  };
}

export function computeSteadyState(ctx: CustomBuildPlannerContext, goal: NormalizedCustomBuildGoal, eco: EcoData): SteadyStateSummary {
  const { lines, incomes, warnings } = productionLines(ctx, goal, eco);
  const training = zero();
  for (const line of lines) addStock(training, line.spendPerMin);
  const house = zero();
  const farm = zero();
  const houseWood = stockOf(eco.buildings[70]?.cost as Record<string, number>).wood || 25;
  if (goal.maintenance.includeHouses && goal.civ !== 'Huns') house.wood = (lines.reduce((s, x) => s + x.perMinute, 0) / 5) * houseWood;
  const model = farmCapacityModel(ctx, goal);
  const farmCap = model.capacityFor(goal.techs.effectiveEcoTechs);
  if (goal.maintenance.includeFarmReseed && training.food > 0)
    farm.wood = (training.food / Math.max(1, farmCap)) * (stockOf(eco.buildings[50]?.cost as Record<string, number>).wood || 60);
  const total = zero();
  addStock(total, training);
  addStock(total, house);
  addStock(total, farm);
  const exact = Object.fromEntries(RES.map((r) => [r, incomes[r] > 0 ? total[r] / incomes[r] : 0])) as Record<Res, number>;
  const ceil = Object.fromEntries(RES.map((r) => [r, total[r] > 1e-9 ? Math.ceil(exact[r] - 1e-9) : 0])) as Record<Res, number>;
  const effective = Object.fromEntries(RES.map((r) => [r, ceil[r] * incomes[r]])) as Stock;
  return {
    trainingSpendPerMin: training,
    houseMaintenancePerMin: house,
    farmReseedMaintenancePerMin: farm,
    totalSpendPerMin: total,
    incomePerVilPerMin: incomes,
    requiredVillagersExact: exact,
    requiredVillagersCeil: ceil,
    requiredTotalVillagers: RES.reduce((s, r) => s + ceil[r], 0),
    landingVillagers: ceil,
    effectiveIncomePerMin: effective,
    coversSteadySpend: RES.every((r) => effective[r] + 1e-9 >= total[r] * 0.98),
    productionLines: lines,
    warnings,
  };
}

function foodMultipliers(eco: EcoData, civ: string) {
  const m = baseMods();
  for (const row of eco.civEco[civ] ?? []) if (row.age === 1 && row.source !== 'team') applyEffects(m, row.effects);
  return {
    sheep: m.sheepFoodMul * (m.mayanProductivity.sheep ?? 1),
    hunt: m.huntFoodMul * (m.mayanProductivity.hunt ?? 1),
    berries: m.mayanProductivity.berries ?? 1,
  };
}

export function naturalFoodBudget(
  eco: EcoData,
  goal: NormalizedCustomBuildGoal,
  capacity?: { baseCapacity: number; techAdds: Record<string, number>; upgradeMultiplier: number; pendingReason: string | null },
): FoodBudgetReport {
  const mul = foodMultipliers(eco, goal.civ);
  const make = (count: number, unitFood: number, decayRate: number, yieldMultiplier: number): NaturalFoodSourceReport => ({
    count,
    unitFood,
    grossFood: count * unitFood,
    decayRate,
    yieldMultiplier,
    netFood: count * unitFood * (1 - decayRate) * yieldMultiplier,
    gatheredFood: 0,
    depletedAt: null,
  });
  const sheep = make(goal.mapFood.sheep, eco.animals?.sheep?.food ?? 100, 0.1, mul.sheep);
  const boar = make(goal.mapFood.boar, eco.animals?.boar?.food ?? 340, 0.12, mul.hunt);
  const berries = make(goal.mapFood.berries, FORAGE_BUSH_FOOD, 0, mul.berries);
  const deer = make(goal.mapFood.deerCount, eco.animals?.deer?.food ?? 140, 0.12, mul.hunt);
  const rows = [sheep, boar, berries, deer];
  return {
    sheep,
    boar,
    berries,
    deer,
    totalGrossFood: rows.reduce((s, x) => s + x.grossFood, 0),
    totalNetFood: rows.reduce((s, x) => s + x.netFood, 0),
    firstFarmPaidAt: null,
    firstFarmCompletedAt: null,
    transitionFarmsBuilt: 0,
    reseedCount: 0,
    fallowVillagerSeconds: 0,
    farmCapacityModel: capacity
      ? {
          baseCapacity: capacity.baseCapacity,
          techAdds: capacity.techAdds,
          upgradeMultiplier: capacity.upgradeMultiplier,
          pendingReason: capacity.pendingReason,
        }
      : { baseCapacity: 175, techAdds: { 14: 75, 63: 125, 299: 175 }, upgradeMultiplier: 1, pendingReason: null },
    assumptions: [
      '羊按 10%、野猪与鹿按 12% 模型腐损；浆果不腐损，以上为公开模型参数。',
      '浆果丛单体毛粮 125 来自固定 DE 数据口径；浆果须等磨坊、 大庄园或聚落完工后可达。',
      '野猪第 8/11 名村民、鹿第 10/12/14 名村民起按顺序可达；客户端微操与帧级腐损不在本模型内。',
    ],
  };
}
