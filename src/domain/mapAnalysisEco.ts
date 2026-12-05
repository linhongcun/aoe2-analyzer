/**
 * 前置拍堡/拍塔端到端时间账（含文明折后造价）与中场 5 圣物端到端时间账（Issue 1866）。
 */
import { civByEn } from '../data';
import { buildingAge } from './availabilityAge';
import { calculateConstruction, constructionTechs, type ConstructionConfig, type ConstructionTask } from './construction';
import {
  addRangeScalar,
  calculateTravelTime,
  divideRange,
  isValidAge,
  MAP_GAME_SPEED_STANDARD,
  positiveCostOnly,
  scaleRange,
  uniqueSortedIds,
} from './mapAnalysisTravel';
import type {
  ForwardDropInput,
  ForwardDropLedgerResult,
  MapAnalysisContext,
  RelicControlInput,
  RelicControlLedgerResult,
  RelicInvestment,
  RelicPaybackSummary,
} from './mapAnalysisTypes';
import { resolveRelicEscortUnit } from './mapModel';
import { calculateRelicIncome, validRelicIncomeData, type RelicIncomeConfig } from './relicIncome';
import { unitCost } from './unitCost';

const VILLAGER_UNIT_ID = 83;
const MONK_UNIT_ID = 125;
const MONK_CARRYING_RELIC_UNIT_ID = 286;

const CARRYING_RELIC_RULE_NOTE = '携圣物僧侣（286）未单列于单位目录，返程行军沿用普通僧侣（125）同移速口径（含文明与狂热加成）。';
const DEPOSIT_START_RULE_NOTE = '圣物收益自首件圣物送回修道院交存后开始累计；端到端回本包含首件往返采集时间。';
const CROSS_RESOURCE_NOTE = '黄金回本仅折算黄金投入，食物、木材与石料投入单列展示，不跨资源按市场汇率折算；勃艮第圣物食物收益单独核算食物回本。';

export function calculateForwardDropLedger(ctx: MapAnalysisContext, input: ForwardDropInput): ForwardDropLedgerResult {
  const hasTownCenter = input.hasTownCenter ?? true;
  const originalTask: ConstructionTask = input.originalTask ?? '';
  const gatherWalkTiles = input.gatherWalkTiles ?? 3;
  const gatherFarmTiles = input.gatherFarmTiles ?? 0;
  const baselineBuilders = input.baselineBuilders ?? 1;
  const base: ForwardDropLedgerResult = {
    status: 'invalid',
    civ: input.civ,
    age: input.age,
    buildingId: input.buildingId,
    builders: input.builders,
    originalTask,
    gatherWalkTiles,
    villagerSpeed: null,
    travel: null,
    travelSeconds: null,
    travelVillagerSeconds: null,
    travelForgone: null,
    buildSeconds: null,
    buildVillagerSeconds: null,
    buildForgone: null,
    totalSeconds: null,
    totalRealSeconds: null,
    totalVillagerSeconds: null,
    totalForgone: null,
    gatherRatePerSec: null,
    baseBuildingCost: null,
    buildingCost: null,
    effectiveBuildingCost: null,
    constructionConfig: null,
    constructionResult: null,
    errors: [],
    warnings: [],
  };
  if (!civByEn(input.civ)) {
    return { ...base, errors: ['前置拍堡仅支持 56 个具名文明，不支持空文明或 Generic。'] };
  }
  if (!isValidAge(input.age)) {
    return { ...base, errors: ['时代须为黑暗至帝王时代。'] };
  }
  if (!Number.isInteger(input.builders) || input.builders < 1 || input.builders > 200) {
    return { ...base, errors: ['施工人数须为 1 至 200 的整数。'] };
  }
  if (!Number.isInteger(baselineBuilders) || baselineBuilders < 1 || baselineBuilders > 200) {
    return { ...base, errors: ['基准施工人数须为 1 至 200 的整数。'] };
  }
  const building = ctx.core.buildingById[input.buildingId];
  if (!building) {
    return { ...base, errors: [`建筑 ${input.buildingId} 不存在。`] };
  }
  if (!building.civs.includes(input.civ) || buildingAge(building, input.civ, ctx.trees) > input.age) {
    return { ...base, status: 'unavailable', errors: ['当前文明或时代无法建造该建筑。'] };
  }
  const cCtx = { core: ctx.core, trees: ctx.trees };
  const probeConfig: ConstructionConfig = {
    buildingId: input.buildingId,
    civ: input.civ,
    age: input.age,
    techs: [],
    builders: String(input.builders),
    baseline: String(baselineBuilders),
    hasTownCenter,
    task: originalTask,
    walk: String(gatherWalkTiles),
    farm: String(gatherFarmTiles),
  };
  const validConsTechIds = new Set(constructionTechs(cCtx, probeConfig).map((t) => t.id));
  const consTechIds = uniqueSortedIds(input.techIds).filter((id) => validConsTechIds.has(id));
  const constructionConfig: ConstructionConfig = { ...probeConfig, techs: consTechIds };
  const constructionResult = calculateConstruction(cCtx, constructionConfig);
  if (constructionResult.errors.length > 0 || !constructionResult.target) {
    return {
      ...base,
      status: 'invalid',
      constructionConfig,
      constructionResult,
      errors: constructionResult.errors,
      warnings: constructionResult.warnings,
    };
  }
  const baseBuildingCost = positiveCostOnly(building.cost);
  const buildingCost = unitCost(building, input.civ, input.age, []);
  const effectiveBuildingCost = positiveCostOnly(buildingCost.cost);
  const travel = calculateTravelTime(ctx, {
    mode: 'one_way',
    outbound: {
      unitId: VILLAGER_UNIT_ID,
      civ: input.civ,
      age: input.age,
      distance: input.travelDistance,
      techIds: input.techIds,
    },
  });
  const gatherRatePerSec = originalTask !== '' && constructionResult.gather ? constructionResult.gather.rate[originalTask] : null;
  const buildSeconds = constructionResult.target.seconds;
  const buildVillagerSeconds = constructionResult.target.villagerSeconds;
  const buildForgone = constructionResult.target.forgone;
  if (travel.status === 'invalid') {
    return {
      ...base,
      status: 'invalid',
      villagerSpeed: travel.outbound.effectiveSpeed,
      travel,
      buildSeconds,
      buildVillagerSeconds,
      buildForgone,
      gatherRatePerSec,
      baseBuildingCost,
      buildingCost,
      effectiveBuildingCost,
      constructionConfig,
      constructionResult,
      errors: [travel.reason ?? '村民行军参数无效。'],
      warnings: constructionResult.warnings,
    };
  }
  if (travel.status === 'unknown' || !travel.gameSeconds) {
    return {
      ...base,
      status: 'unknown_travel',
      villagerSpeed: travel.outbound.effectiveSpeed,
      travel,
      buildSeconds,
      buildVillagerSeconds,
      buildForgone,
      gatherRatePerSec,
      baseBuildingCost,
      buildingCost,
      effectiveBuildingCost,
      constructionConfig,
      constructionResult,
      errors: [],
      warnings: constructionResult.warnings,
    };
  }
  const travelSeconds = travel.gameSeconds;
  const travelVillagerSeconds = scaleRange(travelSeconds, input.builders);
  const travelForgone = gatherRatePerSec !== null ? scaleRange(travelVillagerSeconds, gatherRatePerSec) : null;
  const totalSeconds = addRangeScalar(travelSeconds, buildSeconds);
  const totalRealSeconds = divideRange(totalSeconds, MAP_GAME_SPEED_STANDARD);
  const totalVillagerSeconds = addRangeScalar(travelVillagerSeconds, buildVillagerSeconds);
  const totalForgone = travelForgone !== null && buildForgone !== null ? addRangeScalar(travelForgone, buildForgone) : null;
  return {
    ...base,
    status: 'ok',
    villagerSpeed: travel.outbound.effectiveSpeed,
    travel,
    travelSeconds,
    travelVillagerSeconds,
    travelForgone,
    buildSeconds,
    buildVillagerSeconds,
    buildForgone,
    totalSeconds,
    totalRealSeconds,
    totalVillagerSeconds,
    totalForgone,
    gatherRatePerSec,
    baseBuildingCost,
    buildingCost,
    effectiveBuildingCost,
    constructionConfig,
    constructionResult,
    errors: [],
    warnings: constructionResult.warnings,
  };
}

function validateInvestment(investment: RelicInvestment | undefined): string | null {
  if (!investment) return null;
  for (const key of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const val = investment[key];
    if (val !== undefined && (!Number.isFinite(val) || val < 0)) {
      return '圣物控制投入资源须为非负有限数。';
    }
  }
  return null;
}

function buildRelicPayback(
  investment: RelicInvestment | undefined,
  goldPerMinute: number | null,
  foodPerMinute: number | null,
  firstRelicCollectionSec: { min: number; typical: number; max: number } | null,
): RelicPaybackSummary {
  const goldInvestment = investment?.Gold ?? 0;
  const nonGoldInvestment: Partial<Record<'Food' | 'Wood' | 'Stone', number>> = {};
  for (const key of ['Food', 'Wood', 'Stone'] as const) {
    const val = investment?.[key];
    if (typeof val === 'number' && val > 0) nonGoldInvestment[key] = val;
  }
  const postDepositGoldPaybackMinutes = goldInvestment > 0 && goldPerMinute !== null && goldPerMinute > 0 ? goldInvestment / goldPerMinute : null;
  const endToEndGoldPaybackMinutes =
    postDepositGoldPaybackMinutes !== null && firstRelicCollectionSec !== null
      ? {
          min: postDepositGoldPaybackMinutes + firstRelicCollectionSec.min / 60,
          typical: postDepositGoldPaybackMinutes + firstRelicCollectionSec.typical / 60,
          max: postDepositGoldPaybackMinutes + firstRelicCollectionSec.max / 60,
        }
      : null;
  const foodInvestment = investment?.Food ?? 0;
  const postDepositFoodPaybackMinutes = foodInvestment > 0 && foodPerMinute !== null && foodPerMinute > 0 ? foodInvestment / foodPerMinute : null;
  const endToEndFoodPaybackMinutes =
    postDepositFoodPaybackMinutes !== null && firstRelicCollectionSec !== null
      ? {
          min: postDepositFoodPaybackMinutes + firstRelicCollectionSec.min / 60,
          typical: postDepositFoodPaybackMinutes + firstRelicCollectionSec.typical / 60,
          max: postDepositFoodPaybackMinutes + firstRelicCollectionSec.max / 60,
        }
      : null;
  return {
    goldInvestment,
    nonGoldInvestment,
    postDepositGoldPaybackMinutes,
    endToEndGoldPaybackMinutes,
    postDepositFoodPaybackMinutes,
    endToEndFoodPaybackMinutes,
    crossResourceNote: CROSS_RESOURCE_NOTE,
  };
}

export function calculateRelicControlLedger(ctx: MapAnalysisContext, input: RelicControlInput): RelicControlLedgerResult {
  const age = input.age ?? 3;
  const atheism = input.atheism ?? 'none';
  const grandTrunkRoad = input.grandTrunkRoad ?? false;
  const relicIncomeConfig: RelicIncomeConfig = {
    civ: input.civ,
    count: String(input.relicCount),
    minutes: String(input.holdMinutes),
    target: '0',
    grandTrunkRoad,
    atheism,
  };
  const income = calculateRelicIncome(relicIncomeConfig, input.relicData);
  const extraErrors: string[] = [];
  if (!isValidAge(age)) extraErrors.push('时代须为黑暗至帝王时代。');
  const invErr = validateInvestment(input.investment);
  if (invErr) extraErrors.push(invErr);
  const monkOutboundPreview = calculateTravelTime(ctx, {
    mode: 'one_way',
    outbound: {
      unitId: MONK_UNIT_ID,
      civ: input.civ,
      age,
      distance: input.distances.outboundToRelic,
      techIds: input.monkTechIds,
    },
  });
  const returnDistance = input.distances.returnToMonastery ?? input.distances.outboundToRelic;
  const monkSpeed = monkOutboundPreview.outbound.effectiveSpeed;
  const monkRoundTrip = calculateTravelTime(ctx, {
    mode: 'round_trip',
    outbound: {
      unitId: MONK_UNIT_ID,
      civ: input.civ,
      age,
      distance: input.distances.outboundToRelic,
      techIds: input.monkTechIds,
    },
    returnLeg: {
      unitId: MONK_CARRYING_RELIC_UNIT_ID,
      civ: input.civ,
      age,
      distance: returnDistance,
      ...(monkSpeed !== null ? { effectiveSpeedOverride: monkSpeed } : {}),
    },
  });
  const monkAvailableAtAge = age >= 3;
  const firstRelicCollectionSec = monkAvailableAtAge && monkRoundTrip.status === 'known' ? monkRoundTrip.gameSeconds : null;
  const escortUnit = resolveRelicEscortUnit(input.civ, age, ctx.core, ctx.trees);
  const escortDistance = input.distances.escortToRelic ?? input.distances.outboundToRelic;
  const escortTravel =
    escortUnit.unitId !== null
      ? calculateTravelTime(ctx, {
          mode: 'one_way',
          outbound: {
            unitId: escortUnit.unitId,
            civ: input.civ,
            age,
            distance: escortDistance,
            techIds: input.escortTechIds,
          },
        })
      : null;
  const civHighlights = {
    burmeseRelicsVisibleAtStart: input.civ === 'Burmese',
    armenianFreeRelicNote: input.civ === 'Armenians' ? '亚美尼亚建造强化教堂后自动获得 1 件免费圣物，统计数量时请计入已存放总数，勿重复叠加。' : null,
    opponentHunsAtheismWarning:
      input.opponentCiv === 'Huns' ? '对手为匈奴，帝王时代无神论（Atheism）会使圣物产金与产食效率减半，请结合无神论状态核对收益。' : null,
    lithuanianAttackBonus:
      input.civ === 'Lithuanians' && income.lithuanian && validRelicIncomeData(input.relicData)
        ? {
            bonus: income.lithuanian.bonus,
            cap: income.lithuanian.cap,
            thresholds: income.lithuanian.thresholds,
            applicableUnitIds: input.relicData.lithuanians.units.map((u) => u.id),
          }
        : null,
  };
  const errors = [...income.errors, ...extraErrors];
  const status = errors.length > 0 || income.status === 'invalid' ? 'invalid' : income.status;
  const warnings = [...income.warnings];
  if (!monkAvailableAtAge) {
    warnings.push('僧侣须城堡时代方可训练；当前仅展示护送探路与预设已存放圣物收益。');
  }
  const payback =
    status === 'invalid'
      ? null
      : buildRelicPayback(
          input.investment,
          status === 'valid' ? income.resources.Gold.perMinute : null,
          status === 'valid' ? income.resources.Food.perMinute : null,
          firstRelicCollectionSec,
        );
  return {
    status,
    civ: input.civ,
    age,
    relicCount: input.relicCount,
    holdMinutes: input.holdMinutes,
    collection: {
      monkAvailableAtAge,
      monkOutboundUnitId: MONK_UNIT_ID,
      monkReturnUnitId: MONK_CARRYING_RELIC_UNIT_ID,
      carryingRelicRuleNote: CARRYING_RELIC_RULE_NOTE,
      depositStartRuleNote: DEPOSIT_START_RULE_NOTE,
      monkRoundTrip,
      firstRelicCollectionSec,
      escortUnit,
      escortTravel,
    },
    income,
    civHighlights,
    payback,
    relicIncomeConfig,
    errors,
    warnings,
  };
}
