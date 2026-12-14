/** 起点到目标摘要的纯视图模型：所有训练、维护与分民数字均来自同源稳态预览。 */
import type { Core } from '../../../data';
import type { Res, Stock } from '../../../domain/buildSim';
import { FISHING_SHIP_UNIT_ID } from '../../../domain/buildMapEnv';
import type { NormalizedCustomBuildGoal, SteadyStateSummary } from '../../../domain/customBuildPlanner';
import type { CustomBuildDraft } from './customBuildCodec';
import type { SandboxStartState } from './sandboxStartState';

export const SUMMARY_RES: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const zero = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });

export interface SummaryProductionLine {
  unitId: number;
  buildingId: number;
  count: number;
  perMinute: number;
  batchesPerMinute: number;
  spendPerMin: Stock;
  economic: boolean;
}

export interface SummaryResourceRow {
  res: Res;
  villagers: number;
  exactVillagers: number;
  ceilVillagers: number;
  needPerMin: number;
  outputPerMin: number;
  shortagePerMin: number;
  coveragePct: number | null;
  below98: boolean;
  uses: string;
}

export interface SandboxGoalSummaryModel {
  requiredTotalVillagers: number;
  landingVillagers: Record<Res, number>;
  ceilVillagers: Record<Res, number>;
  ceilTotalVillagers: number;
  targetBuildingCount: number;
  targetBuildings: { buildingId: number; count: number }[];
  /** true 表示无城开局，目标建筑清单中的城镇中心包含所需首城 */
  firstTcRequired: boolean;
  manualBuildingCount: number;
  manualCost: Stock;
  militaryLines: SummaryProductionLine[];
  economicLines: SummaryProductionLine[];
  resources: Record<Res, SummaryResourceRow>;
  woodSplit: { training: number; houses: number; farms: number };
}

const costOfBuilding = (core: Pick<Core, 'buildingById'>, buildingId: number): Stock => {
  const cost = core.buildingById[buildingId]?.cost as Record<string, number> | undefined;
  const out = zero();
  out.food = cost?.Food ?? 0;
  out.wood = cost?.Wood ?? 0;
  out.gold = cost?.Gold ?? 0;
  out.stone = cost?.Stone ?? 0;
  return out;
};

const unitName = (core: Pick<Core, 'unitById'>, id: number) => core.unitById[id]?.zh ?? `单位 ${id}`;

function usesForResource(res: Res, lines: readonly SummaryProductionLine[], steady: SteadyStateSummary, core: Pick<Core, 'unitById'>): string {
  const uses = [...new Set(lines.filter((line) => line.spendPerMin[res] > 0).map((line) => line.unitId))].map((id) => (id === 83 ? '村民' : unitName(core, id)));
  if (res === 'wood') {
    if (steady.houseMaintenancePerMin.wood > 0) uses.push('住房');
    if (steady.farmReseedMaintenancePerMin.wood > 0) uses.push('续田');
  }
  return uses.length ? uses.join('、') : '无需求';
}

/** 汇总目标建筑、手选目录价、生产行、收支与 98% 覆盖口径；不写死任何文明或资源数值。 */
export function buildSandboxGoalSummary(input: {
  draft: CustomBuildDraft;
  normalized: NormalizedCustomBuildGoal;
  steady: SteadyStateSummary;
  start: Pick<SandboxStartState, 'townCenterBuildingId' | 'townCenterCount' | 'extraBuildings'>;
  core: Pick<Core, 'unitById' | 'buildingById'>;
}): SandboxGoalSummaryModel {
  const { draft, normalized, steady, start, core } = input;
  const target = new Map<number, number>();
  const targetOrder: number[] = [];
  const addTarget = (buildingId: number, count: number) => {
    if (!target.has(buildingId)) targetOrder.push(buildingId);
    target.set(buildingId, (target.get(buildingId) ?? 0) + count);
  };
  const firstTcRequired = start.townCenterCount === 0;
  addTarget(start.townCenterBuildingId, 1);
  for (const row of start.extraBuildings) addTarget(row.buildingId, row.count);
  for (const row of [...normalized.requiredBuildings].sort((a, b) => a.buildingId - b.buildingId)) addTarget(row.buildingId, row.count);
  const targetBuildings = targetOrder.map((buildingId) => ({ buildingId, count: target.get(buildingId) ?? 0 }));

  const manualCost = zero();
  let manualBuildingCount = 0;
  for (const row of draft.buildings) {
    manualBuildingCount += row.count;
    const cost = costOfBuilding(core, row.buildingId);
    for (const res of SUMMARY_RES) manualCost[res] += cost[res] * row.count;
  }

  const lines: SummaryProductionLine[] = steady.productionLines.map((line) => ({
    unitId: line.unitId,
    buildingId: line.buildingId,
    count: line.count,
    perMinute: line.perMinute,
    batchesPerMinute: line.batchesPerMinute,
    spendPerMin: { ...line.spendPerMin },
    economic: line.unitId === 83 || line.unitId === FISHING_SHIP_UNIT_ID,
  }));
  const militaryLines = lines.filter((line) => !line.economic);
  const economicLines = lines.filter((line) => line.economic);
  const resources = Object.fromEntries(
    SUMMARY_RES.map((res) => {
      const need = steady.totalSpendPerMin[res];
      const output = steady.effectiveIncomePerMin[res];
      const shortage = Math.max(0, need - output);
      const coveragePct = need > 0 ? (output / need) * 100 : null;
      return [
        res,
        {
          res,
          villagers: steady.landingVillagers[res],
          exactVillagers: steady.requiredVillagersExact[res],
          ceilVillagers: steady.requiredVillagersCeil[res],
          needPerMin: need,
          outputPerMin: output,
          shortagePerMin: shortage,
          coveragePct,
          below98: coveragePct !== null && coveragePct < 98,
          uses: usesForResource(res, lines, steady, core),
        } satisfies SummaryResourceRow,
      ];
    }),
  ) as Record<Res, SummaryResourceRow>;

  return {
    requiredTotalVillagers: steady.requiredTotalVillagers,
    landingVillagers: { ...steady.landingVillagers },
    ceilVillagers: { ...steady.requiredVillagersCeil },
    ceilTotalVillagers: SUMMARY_RES.reduce((sum, res) => sum + steady.requiredVillagersCeil[res], 0),
    targetBuildingCount: targetBuildings.reduce((sum, row) => sum + row.count, 0),
    targetBuildings,
    firstTcRequired,
    manualBuildingCount,
    manualCost,
    militaryLines,
    economicLines,
    resources,
    woodSplit: {
      training: steady.trainingSpendPerMin.wood,
      houses: steady.houseMaintenancePerMin.wood,
      farms: steady.farmReseedMaintenancePerMin.wood,
    },
  };
}

export function summaryUnitName(core: Pick<Core, 'unitById'>, unitId: number): string {
  return unitId === 83 ? '村民' : unitName(core, unitId);
}
