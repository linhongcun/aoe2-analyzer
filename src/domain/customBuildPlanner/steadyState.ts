/** Step A：稳态训练、房屋与续田维护开销及有限自然食物预算。 */
import { evaluateFarmFood } from '../foodAmountFacts';
import { estimateSteadyEffectiveCamps } from '../buildSimCampPayback';
import { EXPANDABLE_CAMP_TASKS, computeTaskTotalRatePerMin, type ExpandableCampTask } from '../buildSimCampSlots';
import { calibratedFarmTrip } from '../buildSimPhysics';
import { calculateProduction, productionTechs, type ProductionConfig } from '../production';
import { applyEffects, baseMods } from '../buildSimEffects';
import { civMechanism, mechanismFarmRate, mechanismRowAllowed, mechanismTeamRowAllowed, rowApplication } from '../buildSimMechanisms';
import { hasUniqueMayanTree } from '../buildSimCivRules';
import { simScope, techAtomicOk } from '../buildSimCoverage';
import type { EcoData, Res, Stock } from '../buildSim';
import type { CustomBuildPlannerContext, FoodBudgetReport, NaturalFoodSourceReport, NormalizedCustomBuildGoal, SteadyStateSummary } from './types';
import { buildCivCampPhysicsSnapshot, type CivCampPhysicsSnapshot } from './planCampExpansion';
import { hasFreeGuilds } from './planImperial';

const steadyCampPhysicsCache = new WeakMap<SteadyStateSummary, CivCampPhysicsSnapshot>();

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

export function freeEcoTechIds(eco: EcoData, civ: string, targetAge: number, team = false): number[] {
  if (civ === 'Generic') return [];
  const rows = (eco.civEco[civ] ?? []).filter((r) => (team || r.source !== 'team') && r.age <= targetAge);
  const freeNames = new Set(rows.flatMap((r) => r.effects.filter((e) => e.kind === 'freeTech').map((e) => (e.techName ?? '').toLowerCase())));
  const ids: number[] = [];
  for (const [id, et] of Object.entries(eco.ecoTechs)) {
    const row = et as { en?: string; name?: string; age?: number };
    const age = row.age ?? 1;
    if (age > targetAge) continue;
    const names = [row.en, row.name].filter((n): n is string => !!n).map((n) => n.toLowerCase());
    if (names.some((n) => freeNames.has(n))) ids.push(Number(id));
  }
  if (targetAge >= 4 && hasFreeGuilds(eco, civ) && !ids.includes(15)) ids.push(15);
  return ids;
}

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

function buildSimSteadyRates(eco: EcoData, goal: NormalizedCustomBuildGoal, allTechs: number[]) {
  const civ = goal.civ;
  const m = baseMods();
  const scope = simScope(eco, [], civ);
  const mech = civMechanism(civ);
  m.farmNoWalk = !!mech.farmNoWalk?.(scope);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  const rows = (eco.civEco[civ] ?? []).filter(
    (r) =>
      (goal.simParams.team || r.source !== 'team') &&
      r.age <= goal.targetAge &&
      !mech.deferAgeTechs?.includes(r.tech ?? -1) &&
      mechanismRowAllowed(r, scope, uniqueMayanTree) &&
      mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) &&
      techAtomicOk(r, scope),
  );
  for (const r of rows) {
    applyEffects(
      m,
      r.effects.filter((e) => e.kind !== 'freeTech'),
      rowApplication(civ, r, scope, 'timeline', () => true),
    );
  }
  const applied = new Set<number>();
  for (const id of allTechs) {
    if (applied.has(id)) continue;
    applied.add(id);
    const et = eco.ecoTechs[id];
    if (et) applyEffects(m, et.effects);
    else if (id === 506 && civ === 'Hindustanis' && eco.civEcoTechs?.[506]) {
      applyEffects(
        m,
        eco.civEcoTechs[506].effects.filter((e) => e.kind === 'attr' && e.target === 'task:gold'),
      );
    }
  }
  const farmRateMin = (): number => {
    const base = eco.villager.tasks.farm!;
    const wr = base.workRate * (m.rate.farm ?? 1) * (m.rate.villager ?? 1) * (m.mayanProductivity.farm ?? 1);
    const carry = base.carry * (m.carry.farm ?? 1) * (m.carry.villager ?? 1) + (m.carry['add:farm'] ?? 0) + (m.carry['add:villager'] ?? 0);
    const speed = eco.villager.speed * m.speed;
    const avg = calibratedFarmTrip({
      workRate: wr,
      carry,
      speed,
      nearTiles: goal.simParams.nearTiles,
      farmNoWalk: m.farmNoWalk,
      supplyCap: Number.POSITIVE_INFINITY,
    }).rawRate;
    const perSec = mechanismFarmRate(scope, 'farm', avg);
    return perSec * (1 + (m.depositBonus.food ?? 0)) * 60;
  };
  const campPhysics = buildCivCampPhysicsSnapshot(eco, goal, allTechs);
  const baseHouseWood = stockOf(eco.buildings[70]?.cost as Record<string, number>).wood || 25;
  const houseClassMul = m.buildingWoodCost[eco.buildings[70]?.class ?? -1] ?? 1;
  const houseWood = Math.round(baseHouseWood * (m.costMul['unit:70']?.all ?? 1) * (m.costMul['unit:70']?.wood ?? 1) * houseClassMul);
  const baseFarmWood = stockOf(eco.buildings[50]?.cost as Record<string, number>).wood || 60;
  const farmClassMul = m.buildingWoodCost[eco.buildings[50]?.class ?? -1] ?? 1;
  const farmWood = Math.round(baseFarmWood * (m.costMul['unit:50']?.all ?? 1) * (m.costMul['unit:50']?.wood ?? 1) * farmClassMul);
  return { farmPerMin: farmRateMin(), campPhysics, houseWood: Math.max(1, houseWood), farmWood: Math.max(1, farmWood) };
}

function evalCampTaskSteady(
  phys: CivCampPhysicsSnapshot,
  task: ExpandableCampTask,
  workerCount: number,
  effectiveCamps: number,
): { totalPerMin: number; avgPerVilPerMin: number; grossDrainPerVilPerMin: number } {
  const p = phys.byTask[task];
  const n = Math.max(0, workerCount);
  const k = Math.max(0, Math.floor(effectiveCamps));
  if (n <= 1e-9) {
    const refRaw = computeTaskTotalRatePerMin({
      task,
      workerCount: 1,
      effectiveCamps: Math.max(1, k),
      workRate: p.workRate,
      carry: p.carry,
      speed: p.speed,
      walkTiles: phys.walkTiles,
      fallbackTcTiles: phys.siteDistances[task],
    });
    return {
      totalPerMin: 0,
      avgPerVilPerMin: refRaw * p.depositBonusMul,
      grossDrainPerVilPerMin: p.mayanMul > 1e-9 ? refRaw / p.mayanMul : refRaw,
    };
  }
  const rawTotal = computeTaskTotalRatePerMin({
    task,
    workerCount: n,
    effectiveCamps: k,
    workRate: p.workRate,
    carry: p.carry,
    speed: p.speed,
    walkTiles: phys.walkTiles,
    fallbackTcTiles: phys.siteDistances[task],
  });
  const totalPerMin = rawTotal * p.depositBonusMul;
  const avgPerVilPerMin = totalPerMin / n;
  const grossDrainPerVilPerMin = p.mayanMul > 1e-9 ? rawTotal / n / p.mayanMul : rawTotal / n;
  return { totalPerMin, avgPerVilPerMin, grossDrainPerVilPerMin };
}

function productionLines(ctx: CustomBuildPlannerContext, goal: NormalizedCustomBuildGoal, eco: EcoData, allTechs: number[]) {
  if (goal.civ === 'Generic') {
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
      warnings: [] as string[],
    };
  }
  const allowedProdTechs = new Set(productionTechs(ctx, { civ: goal.civ, age: goal.targetAge }).map((t) => t.id));
  const prodTechIds = allTechs.filter((id) => allowedProdTechs.has(id));
  const config: ProductionConfig = {
    civ: goal.civ,
    age: goal.targetAge,
    techs: prodTechIds,
    walk: goal.simParams.walkTiles,
    farm: goal.simParams.nearTiles,
    rows: goal.steadyProduction.map((x) => ({ unit: x.unitId, building: x.buildingId, count: String(x.count) })),
  };
  const result = calculateProduction(ctx, config);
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
    warnings: result.warnings.filter((w) => w !== '磨坊科技的农田食物容量收益未计入；本模型不计农田补种，重犁携带量效果仍按数据计入。'),
  };
}

export function withActualLanding(
  steady: SteadyStateSummary,
  actualLanding: Record<Res, number>,
  actualCamps?: Readonly<Record<ExpandableCampTask, number>>,
): SteadyStateSummary {
  const phys = steadyCampPhysicsCache.get(steady);
  if (phys && actualCamps) {
    const effective: Stock = {
      food: actualLanding.food * steady.incomePerVilPerMin.food,
      wood: 0,
      gold: 0,
      stone: 0,
    };
    const incomePerVil: Record<Res, number> = {
      food: steady.incomePerVilPerMin.food,
      wood: steady.incomePerVilPerMin.wood,
      gold: steady.incomePerVilPerMin.gold,
      stone: steady.incomePerVilPerMin.stone,
    };
    const mineGross = {
      gold: steady.mineGrossDrainPerVilPerMin?.gold ?? 0,
      stone: steady.mineGrossDrainPerVilPerMin?.stone ?? 0,
    };
    for (const task of EXPANDABLE_CAMP_TASKS) {
      const ev = evalCampTaskSteady(phys, task, actualLanding[task], actualCamps[task]);
      effective[task] = ev.totalPerMin;
      incomePerVil[task] = ev.avgPerVilPerMin;
      if (task === 'gold' || task === 'stone') mineGross[task] = ev.grossDrainPerVilPerMin;
    }
    const covers = RES.every((r) => effective[r] + 1e-9 >= steady.totalSpendPerMin[r] * 0.98);
    const out: SteadyStateSummary = {
      ...steady,
      landingVillagers: { ...actualLanding },
      effectiveIncomePerMin: effective,
      incomePerVilPerMin: incomePerVil,
      mineGrossDrainPerVilPerMin: mineGross,
      actualCamps: { wood: actualCamps.wood, gold: actualCamps.gold, stone: actualCamps.stone },
      coversSteadySpend: covers,
    };
    steadyCampPhysicsCache.set(out, phys);
    return out;
  }
  const effective = Object.fromEntries(RES.map((r) => [r, actualLanding[r] * steady.incomePerVilPerMin[r]])) as Stock;
  const covers = RES.every((r) => effective[r] + 1e-9 >= steady.totalSpendPerMin[r] * 0.98);
  const out: SteadyStateSummary = {
    ...steady,
    landingVillagers: { ...actualLanding },
    effectiveIncomePerMin: effective,
    ...(actualCamps ? { actualCamps: { wood: actualCamps.wood, gold: actualCamps.gold, stone: actualCamps.stone } } : {}),
    coversSteadySpend: covers,
  };
  if (phys) steadyCampPhysicsCache.set(out, phys);
  return out;
}

export function computeSteadyState(ctx: CustomBuildPlannerContext, goal: NormalizedCustomBuildGoal, eco: EcoData): SteadyStateSummary {
  const autoFree = freeEcoTechIds(eco, goal.civ, goal.targetAge, goal.simParams.team);
  const allTechs = [...new Set([...goal.techs.effectiveEcoTechs, ...goal.techs.requiredUnlockTechs, ...autoFree])];
  const { lines, warnings } = productionLines(ctx, goal, eco, allTechs);
  const { farmPerMin, campPhysics, houseWood, farmWood } = buildSimSteadyRates(eco, goal, allTechs);
  const training = zero();
  for (const line of lines) addStock(training, line.spendPerMin);
  const house = zero();
  const farm = zero();
  if (goal.maintenance.includeHouses && goal.civ !== 'Huns') house.wood = (lines.reduce((s, x) => s + x.perMinute, 0) / 5) * houseWood;
  const model = farmCapacityModel(ctx, goal);
  const farmCap = model.capacityFor(allTechs);
  if (goal.maintenance.includeFarmReseed && training.food > 0) farm.wood = (training.food / Math.max(1, farmCap)) * farmWood;
  const total = zero();
  addStock(total, training);
  addStock(total, house);
  addStock(total, farm);

  const estLandingSec = goal.targetAge === 2 ? 750 : goal.targetAge === 3 ? 1050 : 1400;
  const steadyRemainWin = goal.horizonSec !== undefined ? Math.max(240, goal.horizonSec - estLandingSec) : 300;
  const kEst: Record<ExpandableCampTask, number> = { wood: 1, gold: 1, stone: 1 };
  const incomes: Record<Res, number> = {
    food: farmPerMin,
    wood: evalCampTaskSteady(campPhysics, 'wood', 1, 1).avgPerVilPerMin,
    gold: evalCampTaskSteady(campPhysics, 'gold', 1, 1).avgPerVilPerMin,
    stone: evalCampTaskSteady(campPhysics, 'stone', 1, 1).avgPerVilPerMin,
  };
  const exact: Record<Res, number> = {
    food: incomes.food > 0 ? total.food / incomes.food : 0,
    wood: incomes.wood > 0 ? total.wood / incomes.wood : 0,
    gold: incomes.gold > 0 ? total.gold / incomes.gold : 0,
    stone: incomes.stone > 0 ? total.stone / incomes.stone : 0,
  };

  for (let iter = 0; iter < 6; iter++) {
    let changed = false;
    for (const task of EXPANDABLE_CAMP_TASKS) {
      const p = campPhysics.byTask[task];
      const nEst = total[task] > 1e-9 ? Math.max(1, exact[task]) : 0;
      const nextK =
        nEst > 0
          ? estimateSteadyEffectiveCamps({
              task,
              workerCount: Math.ceil(nEst),
              workRate: p.workRate,
              carry: p.carry,
              speed: p.speed,
              depositBonusMul: p.depositBonusMul,
              walkTiles: campPhysics.walkTiles,
              campCost: p.campCost,
              campBuildTimeSec: p.campBuildTimeSec,
              builderMultiplier: campPhysics.builderMultiplier,
              remainingWindowSec: steadyRemainWin,
            })
          : 1;
      const ev = evalCampTaskSteady(campPhysics, task, nEst, nextK);
      const nextExact = total[task] > 1e-9 && ev.avgPerVilPerMin > 1e-9 ? total[task] / ev.avgPerVilPerMin : 0;
      if (nextK !== kEst[task] || Math.abs(nextExact - exact[task]) > 0.05) changed = true;
      kEst[task] = nextK;
      incomes[task] = ev.avgPerVilPerMin;
      exact[task] = nextExact;
    }
    if (!changed) break;
  }

  const ceil = Object.fromEntries(RES.map((r) => [r, total[r] > 1e-9 ? Math.ceil(exact[r] - 1e-9) : 0])) as Record<Res, number>;
  const allocate = (count: number): Stock => {
    const landing: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
    for (let i = 0; i < count; i++) {
      let best: Res = 'food';
      let worst = -Infinity;
      for (const r of RES) {
        if (exact[r] <= 0) continue;
        const deficit = exact[r] - landing[r];
        if (deficit > worst) {
          worst = deficit;
          best = r;
        }
      }
      if (worst > -Infinity) landing[best] += 1;
      else landing.food += 1;
    }
    return landing;
  };
  const effectiveForLanding = (landing: Stock): Stock => ({
    food: landing.food * farmPerMin,
    wood: evalCampTaskSteady(campPhysics, 'wood', landing.wood, kEst.wood).totalPerMin,
    gold: evalCampTaskSteady(campPhysics, 'gold', landing.gold, kEst.gold).totalPerMin,
    stone: evalCampTaskSteady(campPhysics, 'stone', landing.stone, kEst.stone).totalPerMin,
  });
  const covers = (landing: Stock) => {
    const eff = effectiveForLanding(landing);
    return RES.every((r) => eff[r] + 1e-9 >= total[r] * 0.98);
  };
  let totalVillagers = Math.max(1, Math.ceil(RES.reduce((sum, r) => sum + exact[r], 0) - 1e-9));
  let landing = allocate(totalVillagers);
  const ceilTotal = RES.reduce((sum, r) => sum + ceil[r], 0);
  while (!covers(landing) && totalVillagers < ceilTotal + 4) {
    totalVillagers += 1;
    landing = allocate(totalVillagers);
  }
  const finalEffective: Stock = { food: landing.food * farmPerMin, wood: 0, gold: 0, stone: 0 };
  const finalIncomes: Record<Res, number> = { food: farmPerMin, wood: incomes.wood, gold: incomes.gold, stone: incomes.stone };
  const mineGrossDrainPerVilPerMin = { gold: 0, stone: 0 };
  for (const task of EXPANDABLE_CAMP_TASKS) {
    const ev = evalCampTaskSteady(campPhysics, task, landing[task], kEst[task]);
    finalEffective[task] = ev.totalPerMin;
    finalIncomes[task] = ev.avgPerVilPerMin;
    if (task === 'gold' || task === 'stone') mineGrossDrainPerVilPerMin[task] = ev.grossDrainPerVilPerMin;
  }
  const summary: SteadyStateSummary = {
    trainingSpendPerMin: training,
    houseMaintenancePerMin: house,
    farmReseedMaintenancePerMin: farm,
    totalSpendPerMin: total,
    incomePerVilPerMin: finalIncomes,
    mineGrossDrainPerVilPerMin,
    estimatedCamps: { ...kEst },
    requiredVillagersExact: exact,
    requiredVillagersCeil: ceil,
    requiredTotalVillagers: totalVillagers,
    landingVillagers: landing,
    effectiveIncomePerMin: finalEffective,
    coversSteadySpend: covers(landing),
    productionLines: lines,
    warnings,
  };
  steadyCampPhysicsCache.set(summary, campPhysics);
  return summary;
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
  const sheep = make(goal.mapFood.sheep, goal.mapFood.sheepUnitFood, 0.1, mul.sheep);
  const boar = make(goal.mapFood.boar, eco.animals?.boar?.food ?? 340, 0.12, mul.hunt);
  const berries = make(goal.mapFood.berries, FORAGE_BUSH_FOOD, 0, mul.berries);
  const deer = make(goal.mapFood.deerCount, eco.animals?.deer?.food ?? 140, 0.12, mul.hunt);
  const rows = [sheep, boar, berries, deer];
  const herdWord = goal.mapFood.herd === 'cow' ? '牛' : '羊';
  return {
    herd: goal.mapFood.herd,
    sheepUnitFood: goal.mapFood.sheepUnitFood,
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
      : { baseCapacity: 175, techAdds: { 14: 75, 13: 125, 12: 175 }, upgradeMultiplier: 1, pendingReason: null },
    assumptions: [
      `${herdWord}按 10%、野猪与鹿按 12% 模型腐损；浆果不腐损，以上为公开模型参数。`,
      '浆果丛单体毛粮 125 来自固定 DE 数据口径；浆果须等磨坊、大庄园或聚落完工后可达。',
      '野猪第 8/11 名村民、鹿第 10/12/14 名村民起按顺序可达；客户端微操与帧级腐损不在本模型内。',
    ],
  };
}
