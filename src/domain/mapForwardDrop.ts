/** 无圣物静态依赖的前置拍堡/拍塔端到端时间账（issue 2644）。 */
import { civByEn } from '../data';
import { buildingAge } from './availabilityAge';
import { calculateConstruction, constructionTechs, effectiveConstructionTechs, freeConstructionTechs, idealConstructionSeconds, type ConstructionConfig, type ConstructionTask } from './construction';
import type { ForwardDropInput, ForwardDropLedgerResult, MapAnalysisContext } from './mapAnalysisTypes';
import {
  addRangeScalar, calculateTravelTime, divideRange, isValidAge, MAP_GAME_SPEED_STANDARD,
  normalizeEngineCiv, positiveCostOnly, scaleRange, uniqueSortedIds,
} from './mapTravelCore';
import { gatherModel } from './realCost';
import { unitCost } from './unitCost';

const VILLAGER_UNIT_ID = 83;

function finalizeForwardDrop(
  withBuild: ForwardDropLedgerResult, builders: number, buildSeconds: number, buildVillagerSeconds: number,
  buildForgone: number | null, gatherRatePerSec: number | null,
): ForwardDropLedgerResult {
  const travel = withBuild.travel!;
  if (travel.status === 'invalid') return { ...withBuild, status: 'invalid', errors: [travel.reason ?? '村民行军参数无效。'] };
  if (travel.status === 'unknown' || !travel.gameSeconds) return { ...withBuild, status: 'unknown_travel', errors: [] };
  const travelSeconds = travel.gameSeconds;
  const travelVillagerSeconds = scaleRange(travelSeconds, builders);
  const travelForgone = gatherRatePerSec !== null ? scaleRange(travelVillagerSeconds, gatherRatePerSec) : null;
  const totalSeconds = addRangeScalar(travelSeconds, buildSeconds);
  return {
    ...withBuild, status: 'ok', travelSeconds, travelVillagerSeconds, travelForgone, totalSeconds,
    totalRealSeconds: divideRange(totalSeconds, MAP_GAME_SPEED_STANDARD),
    totalVillagerSeconds: addRangeScalar(travelVillagerSeconds, buildVillagerSeconds),
    totalForgone: travelForgone !== null && buildForgone !== null ? addRangeScalar(travelForgone, buildForgone) : null,
    errors: [],
  };
}

export function calculateForwardDropLedger(ctx: MapAnalysisContext, input: ForwardDropInput): ForwardDropLedgerResult {
  const hasTownCenter = input.hasTownCenter ?? true, originalTask: ConstructionTask = input.originalTask ?? '';
  const gatherWalkTiles = input.gatherWalkTiles ?? 3, gatherFarmTiles = input.gatherFarmTiles ?? 0, baselineBuilders = input.baselineBuilders ?? 1;
  const base: ForwardDropLedgerResult = {
    status: 'invalid', civ: input.civ, age: input.age, buildingId: input.buildingId, builders: input.builders,
    originalTask, gatherWalkTiles, villagerSpeed: null, travel: null, travelSeconds: null, travelVillagerSeconds: null,
    travelForgone: null, buildSeconds: null, buildVillagerSeconds: null, buildForgone: null, totalSeconds: null,
    totalRealSeconds: null, totalVillagerSeconds: null, totalForgone: null, gatherRatePerSec: null, baseBuildingCost: null,
    buildingCost: null, effectiveBuildingCost: null, constructionConfig: null, constructionResult: null, errors: [], warnings: [],
  };
  const engineCiv = normalizeEngineCiv(input.civ);
  if (engineCiv !== '' && !civByEn(engineCiv)) return { ...base, errors: ['文明不存在，无法计算前置施工时间账。'] };
  if (!isValidAge(input.age)) return { ...base, errors: ['时代须为黑暗至帝王时代。'] };
  if (!Number.isInteger(input.builders) || input.builders < 1 || input.builders > 200) return { ...base, errors: ['施工人数须为 1 至 200 的整数。'] };
  if (!Number.isInteger(baselineBuilders) || baselineBuilders < 1 || baselineBuilders > 200) return { ...base, errors: ['基准施工人数须为 1 至 200 的整数。'] };
  const building = ctx.core.buildingById[input.buildingId];
  if (!building) return { ...base, errors: [`建筑 ${input.buildingId} 不存在。`] };
  const available = engineCiv !== '' ? building.civs.includes(engineCiv) && buildingAge(building, engineCiv, ctx.trees) <= input.age : building.civs.length > 1 && building.age <= input.age;
  if (!available) return { ...base, status: 'unavailable', errors: ['当前文明或时代无法建造该建筑。'] };

  const baseBuildingCost = positiveCostOnly(building.cost);
  const buildingCost = unitCost(building, engineCiv, input.age, []);
  const effectiveBuildingCost = positiveCostOnly(buildingCost.cost);

  if (engineCiv === '') {
    const travel = calculateTravelTime(ctx, {
      mode: 'one_way',
      outbound: { unitId: VILLAGER_UNIT_ID, civ: 'Generic', age: input.age, distance: input.travelDistance, techIds: input.techIds },
    });
    const buildSeconds = idealConstructionSeconds(building.bt, input.builders);
    if (buildSeconds === null) return { ...base, status: 'unavailable', errors: ['该建筑缺少有效建造时长。'] };
    const buildVillagerSeconds = buildSeconds * input.builders;
    const gather = originalTask !== '' ? gatherModel(input.age, '', { techIds: new Set(), walkTiles: gatherWalkTiles, farmTiles: gatherFarmTiles }) : null;
    const gatherRatePerSec = originalTask !== '' && gather ? gather.rate[originalTask] : null;
    const buildForgone = gatherRatePerSec !== null ? buildVillagerSeconds * gatherRatePerSec : null;
    return finalizeForwardDrop(
      { ...base, villagerSpeed: travel.outbound.effectiveSpeed, travel, buildSeconds, buildVillagerSeconds, buildForgone, gatherRatePerSec, baseBuildingCost, buildingCost, effectiveBuildingCost },
      input.builders, buildSeconds, buildVillagerSeconds, buildForgone, gatherRatePerSec,
    );
  }

  const cCtx = { core: ctx.core, trees: ctx.trees };
  const rawInputTechs = uniqueSortedIds(input.techIds);
  const probeConfig: ConstructionConfig = {
    buildingId: input.buildingId, civ: input.civ, age: input.age, techs: [], builders: String(input.builders),
    baseline: String(baselineBuilders), hasTownCenter, task: originalTask, walk: String(gatherWalkTiles), farm: String(gatherFarmTiles),
  };
  const validConsTechIds = new Set(constructionTechs(cCtx, { ...probeConfig, techs: rawInputTechs }).map((t) => t.id));
  // task === '' (none) 时仍须保留合法的村民移速科技（213/249），停采损失单独按 task 决定（issue 2644 R3 P1-2）
  const freeMoveIds = originalTask === ''
    ? [...freeConstructionTechs(cCtx, { ...probeConfig, task: 'wood' })].filter((id) => id === 213 || id === 249)
    : [];
  const rawFiltered = [...new Set([
    ...rawInputTechs.filter((id) => validConsTechIds.has(id) || id === 213 || id === 249),
    ...freeMoveIds,
  ])].sort((a, b) => a - b);
  const effTechSet = effectiveConstructionTechs(cCtx, { ...probeConfig, techs: rawFiltered });
  const effectiveTechs = [...effTechSet].sort((a, b) => a - b);
  const travel = calculateTravelTime(ctx, {
    mode: 'one_way',
    outbound: { unitId: VILLAGER_UNIT_ID, civ: input.civ, age: input.age, distance: input.travelDistance, techIds: effectiveTechs },
  });
  const constructionConfig: ConstructionConfig = { ...probeConfig, techs: effectiveTechs };
  const constructionResult = calculateConstruction(cCtx, constructionConfig);
  if (constructionResult.errors.length > 0 || !constructionResult.target) {
    return { ...base, status: 'invalid', constructionConfig, constructionResult, errors: constructionResult.errors, warnings: constructionResult.warnings };
  }
  const gatherRatePerSec = originalTask !== '' && constructionResult.gather ? constructionResult.gather.rate[originalTask] : null;
  const { seconds: buildSeconds, villagerSeconds: buildVillagerSeconds, forgone: buildForgone } = constructionResult.target;
  return finalizeForwardDrop(
    { ...base, villagerSpeed: travel.outbound.effectiveSpeed, travel, buildSeconds, buildVillagerSeconds, buildForgone, gatherRatePerSec, baseBuildingCost, buildingCost, effectiveBuildingCost, constructionConfig, constructionResult, warnings: constructionResult.warnings },
    input.builders, buildSeconds, buildVillagerSeconds, buildForgone, gatherRatePerSec,
  );
}
