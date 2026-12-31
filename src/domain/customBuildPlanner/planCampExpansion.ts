/**
 * 规划期与稳态共享的文明营地物理/折后报价构建器，以及规划期增建分流营地适配器（issue 2387）。
 * 零 React / CORE / JSON 依赖，供 steadyState.ts、planGenerator.ts、planAdvanced.ts、planImperial.ts 共用。
 */
import type { Action } from '../buildOrder';
import type { EcoData, Res, Stock } from '../buildSim';
import {
  CAMP_PAYBACK_DEFAULTS,
  evaluateCampExpansion,
  resolveCampBuildingForTask,
} from '../buildSimCampPayback';
import {
  CAMP_TASK_LABEL_ZH,
  EXPANDABLE_CAMP_TASKS,
  type ExpandableCampTask,
} from '../buildSimCampSlots';
import { hasUniqueMayanTree } from '../buildSimCivRules';
import { simScope, techAtomicOk } from '../buildSimCoverage';
import { applyEffects, baseMods } from '../buildSimEffects';
import {
  civMechanism,
  mechanismFarmRate,
  mechanismRowAllowed,
  mechanismTeamRowAllowed,
  resolveBuilderMultiplier,
  rowApplication,
} from '../buildSimMechanisms';
import { computeMultiRingFarmRates } from '../buildSimFarmRings';
import { resolveSiteDistances, type SiteDistances } from '../buildSimPhysics';
import { applyAggregatedResource } from '../unitCost';
import { isGsEcoRow } from '../gameIds';
import type { NormalizedCustomBuildGoal } from './types';

const RES_LIST: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const COST_KEY: Record<string, Res> = { Food: 'food', Wood: 'wood', Gold: 'gold', Stone: 'stone' };

export interface CampTaskPhysicsParams {
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly depositBonusMul: number;
  readonly mayanMul: number;
  readonly campBuildingId: number;
  readonly campCost: Readonly<Stock>;
  readonly campBuildTimeSec: number;
}

export interface FarmSteadyPhysicsParams {
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly nearTiles: number;
  readonly farmNoWalk: boolean;
  readonly depositBonusMul: number;
  readonly resolveEffectiveRate: (rawRate: number) => number;
  readonly houseWood: number;
  readonly farmWood: number;
}

export interface CivCampPhysicsSnapshot {
  readonly walkTiles: number;
  readonly siteDistances: Readonly<SiteDistances>;
  readonly builderMultiplier: number;
  readonly byTask: Readonly<Record<ExpandableCampTask, CampTaskPhysicsParams>>;
  readonly farm: FarmSteadyPhysicsParams;
}

function discountedBuildingCost(eco: EcoData, m: ReturnType<typeof baseMods>, scope: ReturnType<typeof simScope>, civ: string, id: number): Stock {
  const mech = civMechanism(civ);
  const raw = mech.buildingCost?.(scope, id) ?? eco.buildings[id]?.cost ?? {};
  const out: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (const [k, v] of Object.entries(raw)) {
    const res = COST_KEY[k];
    if (res && typeof v === 'number') out[res] = v;
  }
  const add = m.costAdd['unit:' + id];
  const mul = m.costMul['unit:' + id];
  const bldgClass = eco.buildings[id]?.class ?? -1;
  const buildingWood = m.buildingWoodCost[bldgClass];
  const buildingStone = bldgClass >= 0 ? m.costMul['class:' + bldgClass]?.stone : undefined;
  const mayanWall = m.mayanWallCost[bldgClass];
  const multiply = Boolean(mul || buildingWood !== undefined || buildingStone !== undefined || mayanWall !== undefined);
  for (const r of RES_LIST) {
    let factor: number | undefined;
    if (multiply) {
      if (r === 'wood' && buildingWood !== undefined) {
        const rawMul = (mul?.all ?? 1) * (mul?.[r] ?? 1);
        factor = Math.round(rawMul * buildingWood * 1e6) / 1e6;
      } else {
        factor = (mul?.all ?? 1) * (mul?.[r] ?? 1) * (r === 'stone' ? (buildingStone ?? 1) : 1) * (mayanWall ?? 1);
      }
    }
    const extra = add?.[r];
    out[r] = applyAggregatedResource(out[r], { ...(extra !== undefined ? { add: extra } : {}), ...(factor !== undefined ? { factor } : {}) }, false);
  }
  return out;
}

/**
 * 构建指定文明、目标时代与已启用经济科技下的营地采集物理与折后报价快照（与 buildSim 同源）。
 */
export function buildCivCampPhysicsSnapshot(
  eco: EcoData,
  goal: NormalizedCustomBuildGoal,
  allTechs: readonly number[],
  ageOverride?: number,
): CivCampPhysicsSnapshot {
  const civ = goal.civ;
  const maxAge = ageOverride ?? goal.targetAge;
  const m = baseMods();
  const scope = simScope(eco, [], civ);
  const mech = civMechanism(civ);
  m.farmNoWalk = !!mech.farmNoWalk?.(scope);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  const rows = (eco.civEco[civ] ?? []).filter(
    (r) =>
      (goal.simParams.team || r.source !== 'team') &&
      !isGsEcoRow(r) &&
      r.age <= maxAge &&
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
    const tAge = (et as { age?: number } | undefined)?.age ?? (id === 506 ? 3 : 1);
    if (tAge > maxAge) continue;
    if (et) applyEffects(m, et.effects);
    else if (id === 506 && civ === 'Hindustanis' && eco.civEcoTechs?.[506]) {
      applyEffects(
        m,
        eco.civEcoTechs[506].effects.filter((e) => e.kind === 'attr' && e.target === 'task:gold'),
      );
    }
  }

  const speed = eco.villager.speed * m.speed;
  const builderMultiplier = resolveBuilderMultiplier(scope, rows, maxAge);
  const makeTask = (task: ExpandableCampTask): CampTaskPhysicsParams => {
    const base = eco.villager.tasks[task]!;
    const mayanMul = m.mayanProductivity[task] ?? 1;
    const workRate = base.workRate * (m.rate[task] ?? 1) * (m.rate.villager ?? 1) * mayanMul;
    const carry = base.carry * (m.carry[task] ?? 1) * (m.carry.villager ?? 1) + (m.carry['add:' + task] ?? 0) + (m.carry['add:villager'] ?? 0);
    const campBuildingId = resolveCampBuildingForTask(civ, task);
    const campCost = discountedBuildingCost(eco, m, scope, civ, campBuildingId);
    const baseBt = mech.buildingTime?.(scope, eco, m, campBuildingId, maxAge, eco.buildings[campBuildingId]?.buildTime ?? 35);
    const campBuildTimeSec = baseBt ?? (eco.buildings[campBuildingId]?.buildTime ?? 35) * (m.timeMul['unit:' + campBuildingId] ?? 1);
    return {
      workRate,
      carry,
      speed,
      depositBonusMul: 1 + (m.depositBonus[task] ?? 0),
      mayanMul,
      campBuildingId,
      campCost,
      campBuildTimeSec,
    };
  };

  const farmBase = eco.villager.tasks.farm!;
  const farmWorkRate = farmBase.workRate * (m.rate.farm ?? 1) * (m.rate.villager ?? 1) * (m.mayanProductivity.farm ?? 1);
  const farmCarry =
    farmBase.carry * (m.carry.farm ?? 1) * (m.carry.villager ?? 1) + (m.carry['add:farm'] ?? 0) + (m.carry['add:villager'] ?? 0);
  const baseHouseWood = (eco.buildings[70]?.cost as Record<string, number> | undefined)?.Wood || 25;
  const houseClassMul = m.buildingWoodCost[eco.buildings[70]?.class ?? -1] ?? 1;
  const houseWood = Math.max(
    1,
    Math.round(baseHouseWood * (m.costMul['unit:70']?.all ?? 1) * (m.costMul['unit:70']?.wood ?? 1) * houseClassMul),
  );
  const baseFarmWood = (eco.buildings[50]?.cost as Record<string, number> | undefined)?.Wood || 60;
  const farmClassMul = m.buildingWoodCost[eco.buildings[50]?.class ?? -1] ?? 1;
  const farmWood = Math.max(
    1,
    Math.round(baseFarmWood * (m.costMul['unit:50']?.all ?? 1) * (m.costMul['unit:50']?.wood ?? 1) * farmClassMul),
  );

  return {
    walkTiles: goal.simParams.walkTiles,
    siteDistances: resolveSiteDistances(goal.simParams.walkTiles, goal.simParams.siteDistances),
    builderMultiplier,
    byTask: {
      wood: makeTask('wood'),
      gold: makeTask('gold'),
      stone: makeTask('stone'),
    },
    farm: {
      workRate: farmWorkRate,
      carry: farmCarry,
      speed,
      nearTiles: goal.simParams.nearTiles,
      farmNoWalk: m.farmNoWalk,
      depositBonusMul: 1 + (m.depositBonus.food ?? 0),
      resolveEffectiveRate: (rawRate: number) => mechanismFarmRate(scope, 'farm', rawRate),
      houseWood,
      farmWood,
    },
  };
}

/** 同源稳态多圈农田速率评估（支持连续人数用于定点迭代，整数人数与 computeMultiRingFarmRates 逐位等价）。 */
export function evalFarmTaskSteady(
  phys: CivCampPhysicsSnapshot,
  workerCount: number,
  farmAnchors: number,
): { totalPerMin: number; avgPerVilPerMin: number } {
  const f = phys.farm;
  const n = Math.max(0, workerCount);
  const evalInt = (cnt: number) =>
    computeMultiRingFarmRates({
      farmCount: cnt,
      farmAnchors,
      workRate: f.workRate,
      carry: f.carry,
      speed: f.speed,
      nearTiles: f.nearTiles,
      farmNoWalk: f.farmNoWalk,
      depositBonusMul: f.depositBonusMul,
      resolveEffectiveRate: f.resolveEffectiveRate,
    });
  if (n <= 1e-9) {
    const ref = evalInt(1);
    return { totalPerMin: 0, avgPerVilPerMin: ref.avgPerVilPerMin };
  }
  const full = Math.floor(n);
  const frac = n - full;
  if (frac <= 1e-12) {
    const res = evalInt(full);
    return { totalPerMin: res.totalPerMin, avgPerVilPerMin: res.avgPerVilPerMin };
  }
  const baseTotal = full > 0 ? evalInt(full).totalPerMin : 0;
  const nextTotal = evalInt(full + 1).totalPerMin;
  const totalPerMin = baseTotal + frac * (nextTotal - baseTotal);
  return { totalPerMin, avgPerVilPerMin: totalPerMin / n };
}

export interface PlannedCampExpansionWriter {
  plannedCampCount(task: ExpandableCampTask): number;
  addSame(note: string, actions: Action[]): void;
}

/**
 * 规划期按统一净回本模型尝试为指定工种发射增建分流营地步骤（仅当 K >= 1 且净回本通过时插入）。
 */
export function maybeEmitPlannedCampExpansion(input: {
  readonly task: ExpandableCampTask;
  readonly workerCount: number;
  readonly remainingWindowSec: number;
  readonly physics: CivCampPhysicsSnapshot;
  readonly writer: PlannedCampExpansionWriter;
  readonly maxTotalCamps?: number;
}): boolean {
  const { task, workerCount, remainingWindowSec, physics, writer, maxTotalCamps } = input;
  const currentCamps = writer.plannedCampCount(task);
  if (currentCamps < 1 || workerCount < 5) return false;
  if (maxTotalCamps !== undefined && currentCamps >= maxTotalCamps) return false;
  const p = physics.byTask[task];
  const evalRes = evaluateCampExpansion({
    task,
    workerCount,
    currentCamps,
    buildingCampsInFlight: 0,
    workRate: p.workRate,
    carry: p.carry,
    speed: p.speed,
    depositBonusMul: p.depositBonusMul,
    walkTiles: physics.walkTiles,
    campCost: p.campCost,
    campBuildTimeSec: p.campBuildTimeSec,
    builderMultiplier: physics.builderMultiplier,
    remainingWindowSec,
    ...(maxTotalCamps !== undefined ? { maxCamps: maxTotalCamps } : {}),
  });
  if (!evalRes.shouldExpand) return false;
  writer.addSame(`高人数${CAMP_TASK_LABEL_ZH[task]}增建分流营地。`, [{ type: 'build', building: p.campBuildingId, count: 1, campTask: task }]);
  return true;
}

/** 规划期计算给定节点的保守剩余有效采集窗（秒）。 */
export function plannedCampRemainingWindowSec(goal: NormalizedCustomBuildGoal, estCurrentSec: number, estRemainingToLandingSec: number): number {
  if (goal.horizonSec !== undefined) return Math.max(0, goal.horizonSec - estCurrentSec);
  return Math.max(CAMP_PAYBACK_DEFAULTS.defaultSteadyRemainSec, estRemainingToLandingSec + 180);
}

export function maybeEmitLandingCampExpansions(input: {
  readonly goal: NormalizedCustomBuildGoal;
  readonly alloc: Readonly<Record<ExpandableCampTask, number>>;
  readonly estCurrentSec: number;
  readonly physics: CivCampPhysicsSnapshot;
  readonly writer: PlannedCampExpansionWriter;
}): void {
  const remainingWindowSec = plannedCampRemainingWindowSec(input.goal, input.estCurrentSec, 60);
  for (const task of EXPANDABLE_CAMP_TASKS) {
    // 落地收尾节点仅在高拥挤区（>= 8 人进入最外档）才插规划建营，避免低人数落地与续田争木造成长等待；常规延展由 Stage 2 auto_camp 留底线按需增建
    if (input.alloc[task] < 8) continue;
    maybeEmitPlannedCampExpansion({
      task,
      workerCount: input.alloc[task],
      remainingWindowSec,
      physics: input.physics,
      writer: input.writer,
      maxTotalCamps: 2,
    });
  }
}
