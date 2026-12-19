/** 隔墙射程覆盖判定、守方墙血警示与破石墙/拆城门端到端时间账。 */
import { civByEn } from '../data';
import { availableUnitAge, buildingAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import { BUILDING_EFFECTS, buildingSimTechs, simulateBuilding } from './buildingSim';
import {
  addRangeScalar, calculateTravelTime, divideRange, getSimCtx, isValidAge, isValidTileRange,
  MAP_GAME_SPEED_STANDARD, normalizeEngineCiv, positiveCostOnly, uniqueSortedIds,
} from './mapAnalysisTravel';
import type { BreachLedgerInput, BreachLedgerResult, DefenderWallCaveat, MapAnalysisContext, RangeCoverageInput, RangeCoverageResult } from './mapAnalysisTypes';
import type { TileRange } from './mapModelTypes';
import {
  calculateSiege, normalizeSiegeTechs, SIEGE_MANGONEL_IDS, SIEGE_MANGONEL_REASON, SIEGE_MAX_COUNT,
  SIEGE_UNIT_IDS, siegeArmorTechs, siegeAttackerTechs, type SiegeConfig,
} from './siege';
import { applyEffects, simTechs, type SimContext } from './simulator';
import type { Building, Effect, Tech } from './types';
import { unitCost } from './unitCost';

export const ARENA_BREACH_CANDIDATE_UNIT_IDS: readonly number[] = [1258, 1744, 422, 548, 1746, 440, 280, 550, 588, 1904, 1907, 331, 1942, 36];
export const GENERIC_BREACH_UNIT_IDS: ReadonlySet<number> = new Set([1258, 422, 548, 36, 331, 440, 280, 550, 588]);

const RANGE_GEOMETRY_ASSUMPTIONS: readonly string[] = [
  '建筑射程按边缘起算，不因建筑半径缩减贴墙外射有效射程。',
  '按单层法向叠算墙厚与墙外退距，不含高地落差、拐角斜距或建筑遮挡。',
];
const BREACH_COST_SCOPE_NOTE = '仅含单位有效训练造价，不含科技研究费与生产建筑造价。';

/** 通用文明建筑射程科技：直接按 .dat 建筑效果表反查非独特科技，绕开空科技树。 */
export function genericRangeTechsForBuilding(
  simCtx: Pick<SimContext, 'techByEn'>, building: Building, age: 1 | 2 | 3 | 4,
): readonly { readonly t: Tech; readonly ef: readonly Effect[] }[] {
  const byId = new Map<number, { t: Tech; ef: readonly Effect[] }>();
  for (const [en, rules] of Object.entries(BUILDING_EFFECTS)) {
    const t = simCtx.techByEn[en];
    if (!t || t.type === 'UniqueTech' || t.age > age || byId.has(t.id)) continue;
    const ef = rules.filter(([pred]) => pred(building)).flatMap(([, effects]) => effects).filter((e) => e.s === 'rng');
    if (ef.length) byId.set(t.id, { t, ef });
  }
  return [...byId.values()].sort((a, b) => a.t.age - b.t.age || a.t.id - b.t.id);
}

export function evaluateRangeCoverage(ctx: MapAnalysisContext, input: RangeCoverageInput): RangeCoverageResult {
  const wallThicknessTiles = input.wallThicknessTiles ?? 1;
  const wallExternalSetbackTiles = input.wallExternalSetbackTiles ?? 0;
  const base: RangeCoverageResult = {
    status: 'unavailable', buildingId: input.buildingId, civ: input.civ, age: input.age, effectiveRange: null,
    appliedTechIds: [], droppedTechIds: [], wallThicknessTiles, wallExternalSetbackTiles,
    buildingFootprint: input.buildingFootprint ?? null, targetDistanceInsideWall: input.targetDistanceInsideWall,
    effectiveShotDistance: null, marginTiles: null, marginByDistanceTier: null, coveredByDistanceTier: null,
    geometryAssumptions: RANGE_GEOMETRY_ASSUMPTIONS, reason: null,
  };
  const engineCiv = normalizeEngineCiv(input.civ);
  if (engineCiv !== '' && !civByEn(engineCiv)) return { ...base, reason: '文明不存在，无法计算隔墙射程。' };
  if (!isValidAge(input.age)) return { ...base, reason: '时代须为黑暗至帝王时代。' };
  if (!Number.isFinite(wallThicknessTiles) || wallThicknessTiles < 0 || !Number.isFinite(wallExternalSetbackTiles) || wallExternalSetbackTiles < 0) {
    return { ...base, reason: '墙厚与墙外退距须为非负有限数。' };
  }
  const building = ctx.core.buildingById[input.buildingId];
  if (!building) return { ...base, reason: `建筑 ${input.buildingId} 不存在。` };
  const available = engineCiv !== '' ? building.civs.includes(engineCiv) && buildingAge(building, engineCiv, ctx.trees) <= input.age : building.civs.length > 1 && building.age <= input.age;
  if (!available) return { ...base, reason: '当前文明或时代不可建造该建筑。' };

  const simCtx = getSimCtx(ctx);
  const genericTechs = engineCiv === '' ? genericRangeTechsForBuilding(simCtx, building, input.age) : null;
  const validTechIds = engineCiv === ''
    ? new Set(genericTechs!.map((x) => x.t.id))
    : new Set(buildingSimTechs(simCtx, building, engineCiv).filter((x) => x.ef && militaryTechAge(engineCiv, x.t.id, x.t.age) <= input.age).map((x) => x.t.id));
  const uniqueRaw = uniqueSortedIds(input.techIds);
  const appliedTechIds = uniqueRaw.filter((id) => validTechIds.has(id));
  const droppedTechIds = uniqueRaw.filter((id) => !validTechIds.has(id));
  const stats = simulateBuilding(simCtx, building, engineCiv, input.age, new Set(engineCiv === '' ? [] : appliedTechIds));
  if (engineCiv === '' && genericTechs) for (const item of genericTechs) if (appliedTechIds.includes(item.t.id)) applyEffects(stats, item.ef);

  if (!Number.isFinite(stats.rng) || stats.rng <= 0) return { ...base, effectiveRange: 0, appliedTechIds, droppedTechIds, reason: '该建筑在当前时代无有效攻击射程。' };
  if (input.targetDistanceInsideWall.status === 'unknown') return { ...base, status: 'unknown', effectiveRange: stats.rng, appliedTechIds, droppedTechIds, reason: input.targetDistanceInsideWall.reason };
  const inner = input.targetDistanceInsideWall.range;
  if (!isValidTileRange(inner)) return { ...base, status: 'unknown', effectiveRange: stats.rng, appliedTechIds, droppedTechIds, reason: '目标墙内距离区间无效。' };

  const shot = addRangeScalar(inner, wallThicknessTiles + wallExternalSetbackTiles);
  const rng = stats.rng;
  const marginTiles: TileRange = { min: rng - shot.max, typical: rng - shot.typical, max: rng - shot.min };
  return {
    ...base, status: marginTiles.min >= 0 ? 'covered' : marginTiles.max >= 0 ? 'seedDependent' : 'outOfRange',
    effectiveRange: rng, appliedTechIds, droppedTechIds, effectiveShotDistance: shot, marginTiles,
    marginByDistanceTier: { min: rng - shot.min, typical: rng - shot.typical, max: rng - shot.max },
    coveredByDistanceTier: { min: rng >= shot.min, typical: rng >= shot.typical, max: rng >= shot.max }, reason: null,
  };
}

export function detectDefenderWallCaveats(
  ctx: MapAnalysisContext, targetBuildingId: number, defenderCiv: string | undefined, defenderAge: 1 | 2 | 3 | 4, defenderArmorTechIds?: readonly number[],
): DefenderWallCaveat[] {
  const engineDefCiv = defenderCiv ? normalizeEngineCiv(defenderCiv) : '';
  const defInfo = engineDefCiv ? civByEn(engineDefCiv) : undefined;
  const building = ctx.core.buildingById[targetBuildingId];
  if (!defInfo || !building || !isValidAge(defenderAge)) return [];
  const simCtx = getSimCtx(ctx);
  const allowedArmor = new Set(siegeArmorTechs(building).map((t) => t.id));
  const armorSet = new Set((defenderArmorTechIds ?? []).filter((id) => allowedArmor.has(id)));
  const genericHp = Math.round(simulateBuilding(simCtx, building, '', defenderAge, armorSet).hp);
  const defenderHp = Math.round(simulateBuilding(simCtx, building, engineDefCiv, defenderAge, armorSet).hp);
  const caveats: DefenderWallCaveat[] = [];
  if (defenderHp > genericHp) {
    caveats.push({ kind: 'defender_civ_hp_bonus', civ: engineDefCiv, genericHp, defenderHp, message: `${defInfo.zh}固有建筑生命加成使目标当前时代生命为 ${defenderHp}（通用基准 ${genericHp}），攻城耗时仍按通用基准计算。` });
  }
  const uniqueTechs = buildingSimTechs(simCtx, building, engineDefCiv).filter(
    (item) => item.t.type === 'UniqueTech' && item.t.civs.includes(engineDefCiv) &&
      militaryTechAge(engineDefCiv, item.t.id, item.t.age) <= defenderAge &&
      Boolean(item.ef?.some((e) => e.s === 'hp' || e.s === 'ma' || e.s === 'pa' || e.s === 'barm')),
  );
  for (const { t } of uniqueTechs) {
    const withTechHp = Math.round(simulateBuilding(simCtx, building, engineDefCiv, defenderAge, new Set([...armorSet, t.id])).hp);
    if (withTechHp > defenderHp) {
      caveats.push({ kind: 'defender_unique_tech_bonus', civ: engineDefCiv, techId: t.id, techZh: t.zh, genericHp, defenderHp: withTechHp, message: `${defInfo.zh}在当前时代可研究独特科技「${t.zh}」，使目标生命提升至 ${withTechHp}（通用基准 ${genericHp}），未自动计入破口耗时。` });
    }
  }
  return caveats;
}

/** 判定优先级：unavailable 严格先于 unsupported；攻方科技分流并按 militaryTechAge 与 normalizeSiegeTechs 规范化。 */
export function calculateBreachLedger(ctx: MapAnalysisContext, input: BreachLedgerInput): BreachLedgerResult {
  const count = input.count ?? 1, engineCiv = normalizeEngineCiv(input.attackerCiv);
  const base: BreachLedgerResult = {
    breachStatus: 'unavailable', unitId: input.unitId, count, attackerCiv: input.attackerCiv, attackerAge: input.attackerAge,
    defenderCiv: input.defenderCiv ? normalizeEngineCiv(input.defenderCiv) || null : null, defenderAge: input.defenderAge,
    targetBuildingId: input.targetBuildingId, siegeToolSupported: false, effectiveSpeed: null, travel: null, unitCost: null,
    totalTrainingCost: null, costScopeNote: BREACH_COST_SCOPE_NOTE, targetHp: null, breachSeconds: null, breachRealSeconds: null,
    totalSeconds: null, totalRealSeconds: null, appliedSpeedTechIds: [], appliedSiegeTechIds: [], droppedTechIds: [],
    siegeConfig: null, siegeResult: null,
    defenderCaveats: detectDefenderWallCaveats(ctx, input.targetBuildingId, input.defenderCiv, input.defenderAge, input.defenderArmorTechIds),
    reason: null,
  };
  if (engineCiv !== '' && !civByEn(engineCiv)) return { ...base, reason: '攻方文明不存在。' };
  if (!isValidAge(input.attackerAge) || !isValidAge(input.defenderAge)) return { ...base, reason: '时代须为黑暗至帝王时代。' };
  if (!Number.isInteger(count) || count < 1 || count > SIEGE_MAX_COUNT) return { ...base, reason: `攻城单位数量须为 1 至 ${SIEGE_MAX_COUNT} 的整数。` };
  const unit = ctx.core.unitById[input.unitId], target = ctx.core.buildingById[input.targetBuildingId];
  if (!unit || !target) return { ...base, reason: '攻城单位或目标建筑不存在。' };

  const trainable = engineCiv !== ''
    ? unit.civs.includes(engineCiv) && hasLitTreeNode(ctx.trees, engineCiv, 'u', unit.id) &&
      availableUnitAge(engineCiv, unit.id, unit.age, treeNodeEarliestAge(ctx.trees, engineCiv, 'u', unit.id)) <= input.attackerAge
    : GENERIC_BREACH_UNIT_IDS.has(unit.id) && unit.age <= input.attackerAge;
  if (!trainable) return { ...base, reason: '当前攻方文明或时代无法训练该单位。' };

  const simCtx = getSimCtx(ctx), rawAttackerTechs = uniqueSortedIds(input.attackerTechIds);
  const speedTechPool = new Set(
    simTechs(simCtx, unit, engineCiv)
      .filter((item) => Boolean(item.ef?.some((e) => e.s === 'spd')) && militaryTechAge(engineCiv, item.t.id, item.t.age) <= input.attackerAge)
      .map((item) => item.t.id),
  );
  const appliedSpeedTechIds = rawAttackerTechs.filter((id) => speedTechPool.has(id));
  const travel = calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: unit.id, civ: engineCiv, age: input.attackerAge, distance: input.travelDistance, techIds: appliedSpeedTechIds } });
  const costRes = unitCost(unit, engineCiv, input.attackerAge, []);
  const shared = { ...base, effectiveSpeed: travel.outbound.effectiveSpeed, travel, unitCost: costRes, totalTrainingCost: positiveCostOnly(costRes.cost, count), appliedSpeedTechIds };

  if (SIEGE_MANGONEL_IDS.includes(unit.id)) {
    return { ...shared, breachStatus: 'unsupported', droppedTechIds: rawAttackerTechs.filter((id) => !speedTechPool.has(id)), siegeResult: { verified: false, reason: SIEGE_MANGONEL_REASON }, reason: SIEGE_MANGONEL_REASON };
  }
  if (!SIEGE_UNIT_IDS.includes(unit.id)) {
    return { ...shared, breachStatus: 'unsupported', droppedTechIds: rawAttackerTechs.filter((id) => !speedTechPool.has(id)), reason: `${unit.zh}未纳入既有攻城计算引擎核实范围，暂不推算破口耗时。` };
  }

  const siegeTechCtx = { techs: ctx.core.techs, trees: ctx.trees };
  const availSiegeTechs = siegeAttackerTechs(unit, engineCiv, siegeTechCtx).filter((t) => militaryTechAge(engineCiv, t.id, t.age) <= input.attackerAge);
  const appliedSiegeTechIds = normalizeSiegeTechs(rawAttackerTechs, availSiegeTechs, ctx.core.techById);
  const used = new Set([...appliedSpeedTechIds, ...appliedSiegeTechIds]);
  const droppedTechIds = rawAttackerTechs.filter((id) => !used.has(id));
  const allowedArmorIds = new Set(siegeArmorTechs(target).map((t) => t.id));
  const filteredArmor = uniqueSortedIds(input.defenderArmorTechIds).filter((id) => allowedArmorIds.has(id));
  const siegeResult = calculateSiege(unit, target, count, engineCiv, filteredArmor, appliedSiegeTechIds, siegeTechCtx, input.defenderAge);
  if (!siegeResult.verified) return { ...shared, breachStatus: 'unsupported', appliedSiegeTechIds, droppedTechIds, siegeResult, reason: siegeResult.reason };

  const siegeConfig: SiegeConfig = { unit: unit.id, n: count, bldg: target.id, civ: engineCiv, armor: filteredArmor, techs: appliedSiegeTechIds, bage: input.defenderAge };
  const totalSeconds = travel.status === 'known' && travel.gameSeconds ? addRangeScalar(travel.gameSeconds, siegeResult.gameSeconds) : null;
  return {
    ...shared, breachStatus: 'supported', siegeToolSupported: true, targetHp: siegeResult.targetHp,
    breachSeconds: siegeResult.gameSeconds, breachRealSeconds: siegeResult.realSeconds,
    totalSeconds, totalRealSeconds: totalSeconds ? divideRange(totalSeconds, MAP_GAME_SPEED_STANDARD) : null,
    appliedSiegeTechIds, droppedTechIds, siegeConfig, siegeResult, reason: null,
  };
}

export const evaluateBreachOptions = (
  ctx: MapAnalysisContext, input: Omit<BreachLedgerInput, 'unitId'> & { unitIds?: readonly number[] },
): BreachLedgerResult[] => {
  const { unitIds, ...rest } = input;
  return (unitIds ?? ARENA_BREACH_CANDIDATE_UNIT_IDS).map((unitId) => calculateBreachLedger(ctx, { ...rest, unitId }));
};
