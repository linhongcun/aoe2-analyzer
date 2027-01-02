/** 自定义开局目标校验与文明替代建筑规范化。 */
import { civByEn } from '../../data';
import { ECO } from '../../data/eco';
import { lookupMapModelSync } from '../mapSpatial';
import { DAT } from '../datEffects';
import { buildingAge, litTreeIds } from '../availabilityAge';
import { SAXONS_UNMODELED_NOTE_ZH, WU_UNMODELED_NOTE_ZH } from '../buildSimNotes';
import { khitanSandboxSummaryNote } from '../khitanPasture';
import { FISHING_SHIP_UNIT_ID, isSandboxEconomyMapModel, mapNominalMineCaps, parseDistanceTier, WATER_BUILDING_IDS } from '../buildMapEnv';
import { resolveEffectiveForestTier } from '../mapCalibrationSummary';
import { validateBlackForestTrialGoal } from '../blackForestTrial';
import { DEFAULT_MAP_HERD_PRESET_ID, isMapHerdPresetId, resolveLivestockUnitFood, resolveMapHerdPreset } from '../mapHerdPresets';
import type { MapHerdPresetId, MapPhysicalModel } from '../mapModelTypes';
import { productionBuildings, productionTechAge, type ProductionConfig } from '../production';
import { trainingAtBuilding } from '../unitTrainingSites';
import type { EcoData, SimParams } from '../buildSim';
import { validateSiteDistances } from '../buildSimPhysics';
import { extractMapGoldRelocateDefaults, validateHarassmentEvents } from '../buildHarassment';
import { resolveOpeningState } from '../sandboxStartConfig';
import type {
  CustomBuildMapContext,
  CustomBuildPlannerContext,
  GoalValidationError,
  MilestoneBuildingGoal,
  NormalizedCustomBuildGoal,
  ValidationResult,
} from './types';
import { checkGunpowderUnlock, isHindustaniGrandTrunk, validateFeudalTransition, validateMarketGoal } from './validateAdvanced';

const err = (code: GoalValidationError['code'], field: string, messageZh: string): GoalValidationError => ({ code, field, messageZh });
const int = (x: unknown, min: number, max: number) => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
const CHURCH_CIVS = new Set(['Armenians', 'Georgians']);
const SETTLEMENT_CIVS = new Set(['Incas', 'Mapuche', 'Muisca', 'Tupi']);

export function normalizeCivBuilding(civ: string, building: number): { building: number; note: string | null } {
  if (CHURCH_CIVS.has(civ) && [104, 1806].includes(building))
    return { building: 1806, note: building === 104 ? '亚美尼亚/格鲁吉亚的普通修道院按固定科技树规范化为强化教堂。' : null };
  if (CHURCH_CIVS.has(civ) && [562, 584, 1808].includes(building))
    return { building: 1808, note: building === 1808 ? null : '亚美尼亚/格鲁吉亚的伐木/采矿营地按固定科技树规范化为骡车。' };
  if (civ === 'Poles' && [68, 1734].includes(building)) return { building: 1734, note: building === 68 ? '波兰磨坊按固定科技树规范化为大庄园。' : null };
  if (SETTLEMENT_CIVS.has(civ) && [68, 562, 584, 2556].includes(building))
    return { building: 2556, note: building === 2556 ? null : '该文明资源营地按固定科技树规范化为聚落。' };
  return { building, note: null };
}

function validCiv(ctx: CustomBuildPlannerContext, civ: string) {
  return civ === 'Generic' || civByEn(civ) !== undefined || Object.hasOwn(ctx.trees.t, civ);
}

function genericBuildingAllowed(building: { civs: string[]; age: number }) {
  return building.civs.length >= 40 && building.age <= 4;
}

function checkBuilding(ctx: CustomBuildPlannerContext, civ: string, rawId: number, targetAge: number, field: string, errors: GoalValidationError[]) {
  const normalized = normalizeCivBuilding(civ, rawId);
  const id = normalized.building;
  const b = ctx.core.buildingById[id];
  if (!b) {
    errors.push(err('invalid_building', field, `建筑 ${rawId} 不存在。`));
    return null;
  }
  const available = civ === 'Generic' ? genericBuildingAllowed(b) : b.civs.includes(civ) && buildingAge(b, civ, ctx.trees) <= 4;
  if (!available) errors.push(err('unavailable_building', field, `建筑 ${id} 不属于文明 ${civ}。`));
  const age = civ === 'Generic' ? b.age : buildingAge(b, civ, ctx.trees);
  if (id === 109 && targetAge === 2 && civ !== 'Cumans') errors.push(err('unavailable_building', field, '非库曼文明封建时代不能新增城镇中心。'));
  else if (id !== 109 && age > targetAge) errors.push(err('unavailable_building', field, `建筑 ${id} 需要时代 ${age}，超出目标时代。`));
  if (civ === 'Huns' && id === 70) errors.push(err('unavailable_building', field, '匈奴不需要也不能规划房屋。'));
  return { id, note: normalized.note };
}

function genericProductionOk(ctx: CustomBuildPlannerContext, eco: EcoData, unitId: number, buildingId: number, age: number) {
  const u = ctx.core.unitById[unitId];
  const b = ctx.core.buildingById[buildingId];
  if (!u || !b || u.civs.length < 40 || !genericBuildingAllowed(b) || u.age > age) return false;
  const site = trainingAtBuilding(u, buildingId);
  return site ? site.civs.length > 0 : (eco.units[unitId]?.at ?? []).includes(buildingId);
}

function productionConfig(goal: Pick<NormalizedCustomBuildGoal, 'civ' | 'targetAge' | 'techs'>, extraTechs: number[] = []): ProductionConfig {
  return { civ: goal.civ, age: goal.targetAge, techs: [...goal.techs.effectiveEcoTechs, ...extraTechs], walk: 4, farm: 2, rows: [] };
}

export function validateCustomBuildGoal(ctx: CustomBuildPlannerContext, goal: import('./types').CustomBuildGoal): ValidationResult {
  const eco = ctx.eco ?? ECO;
  const errors: GoalValidationError[] = [];
  const notes: string[] = [];
  if (goal.schemaVersion !== undefined && goal.schemaVersion !== 1) errors.push(err('invalid_schema_version', 'schemaVersion', 'schemaVersion 只支持 1。'));
  if (!validCiv(ctx, goal.civ)) errors.push(err('unknown_civ', 'civ', `未知文明 ${goal.civ}。`));
  if (![2, 3, 4].includes(goal.targetAge)) errors.push(err('unsupported_target_age', 'targetAge', '目标时代只支持封建 2、城堡 3 或帝王 4。'));
  const targetAge = ([2, 3, 4].includes(goal.targetAge) ? goal.targetAge : 2) as 2 | 3 | 4;

  let mapContext: CustomBuildMapContext | null = null;
  let mapModel: MapPhysicalModel | undefined;
  let validContextHerd: MapHerdPresetId | undefined;
  if (goal.mapContext !== undefined) {
    if (goal.mapContext.herd !== undefined) {
      if (isMapHerdPresetId(goal.mapContext.herd)) validContextHerd = goal.mapContext.herd;
      else errors.push(err('invalid_map_food', 'mapContext.herd', `起始牲畜预设「${String(goal.mapContext.herd)}」无效，仅支持 sheep 或 cow。`));
    }
    const rawMapId = typeof goal.mapContext.mapId === 'string' ? goal.mapContext.mapId.trim() : '';
    const model =
      ctx.mapModelOverride && ctx.mapModelOverride.mapId === rawMapId
        ? ctx.mapModelOverride
        : rawMapId
          ? lookupMapModelSync(rawMapId, '1v1')
          : undefined;
    if (!isSandboxEconomyMapModel(model)) {
      errors.push(err('invalid_sim_params', 'mapContext.mapId', `地图环境「${rawMapId || '空'}」暂未建立物理模型。`));
    } else {
      mapModel = model;
      const isForestChoke = model.topology.enclosedKind === 'forest_choke';
      const parsedTier = parseDistanceTier(goal.mapContext.tier);
      if (parsedTier.invalid) {
        errors.push(err('invalid_sim_params', 'mapContext.tier', `地图布局档位「${String(goal.mapContext.tier)}」无效。`));
      }
      const effectiveTier = isForestChoke ? resolveEffectiveForestTier(model, parsedTier.tier) : parsedTier.tier;
      const derivedCaps = mapNominalMineCaps(model) ?? { gold: null, stone: null };
      mapContext = {
        mapId: model.mapId,
        tier: effectiveTier,
        ...(validContextHerd !== undefined ? { herd: validContextHerd } : {}),
        hasWater: goal.mapContext.hasWater ?? model.topology.hasWater,
        mineCaps: goal.mapContext.mineCaps ?? derivedCaps,
      };
      if (isForestChoke) {
        const bfErrors = validateBlackForestTrialGoal(ctx, goal, model, eco, effectiveTier);
        errors.push(...bfErrors);
      }
    }
  }
  const effectiveHasWater = mapContext?.hasWater ?? goal.mapContext?.hasWater ?? true;

  const milestones: MilestoneBuildingGoal[] = [];
  const seen = new Set<number>();
  for (const [i, row] of (goal.milestoneBuildings ?? []).entries()) {
    const field = `milestoneBuildings[${i}]`;
    if (!int(row.buildingId, 0, 9999) || !int(row.count, 0, 4)) {
      errors.push(err('invalid_building', field, '里程碑建筑 ID 或数量越界。'));
      continue;
    }
    if ([82, 109].includes(row.buildingId) && row.count > 2) errors.push(err('invalid_building', field, '城堡与额外城镇中心单类最多 2 座。'));
    if (row.buildingId === 109 && targetAge === 2 && goal.civ === 'Cumans' && row.count > 1)
      errors.push(err('invalid_building', field, '库曼文明封建时代最多只能新增 1 座城镇中心。'));
    const normalizedId = normalizeCivBuilding(goal.civ, row.buildingId).building;
    if (!effectiveHasWater && WATER_BUILDING_IDS.has(normalizedId)) {
      errors.push(err('unavailable_building', field, '当前地图不含可建船坞水体，不能规划船坞或海港。'));
      continue;
    }
    if (seen.has(normalizedId)) errors.push(err('invalid_building', field, '里程碑建筑重复。'));
    seen.add(normalizedId);
    const checked = checkBuilding(ctx, goal.civ, row.buildingId, targetAge, field, errors);
    if (checked) {
      if (checked.note) notes.push(checked.note);
      milestones.push({ buildingId: checked.id, count: row.count });
    }
  }
  if (milestones.reduce((s, x) => s + x.count, 0) > 8) errors.push(err('invalid_building', 'milestoneBuildings', '里程碑建筑总数最多 8 座。'));

  const techInput = goal.techs?.ecoTechs ?? [];
  const ecoTechs: number[] = [];
  const hasCastlePlan =
    milestones.some((x) => x.buildingId === 82 && x.count > 0) ||
    (goal.steadyProduction ?? []).some((x) => normalizeCivBuilding(goal.civ, x.buildingId).building === 82);
  const treeDisabled = DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, goal.civ) ? DAT.treeDisabled[goal.civ] : undefined;
  for (const id of techInput) {
    const t = ctx.core.techById[id];
    const grandTrunk = isHindustaniGrandTrunk(goal.civ, targetAge, id);
    if (!int(id, 1, 9999) || !t || (!eco.ecoTechs[id] && !grandTrunk)) {
      errors.push(err('invalid_tech', 'techs.ecoTechs', `经济科技 ${id} 不存在或不是采集经济科技。`));
    } else if (grandTrunk) {
      if (!litTreeIds(ctx.trees, goal.civ, 't').has(506)) errors.push(err('unavailable_tech', 'techs.ecoTechs', '印度斯坦科技树未启用大干道。'));
      else if (!hasCastlePlan) errors.push(err('unavailable_tech', 'techs.ecoTechs', '印度斯坦大干道（506）需先配置城堡（82）方可研究。'));
      else if (!ecoTechs.includes(id)) ecoTechs.push(id);
    } else if (
      goal.civ === 'Generic'
        ? t.age > targetAge
        : !t.civs.includes(goal.civ) || !litTreeIds(ctx.trees, goal.civ, 't').has(id) || treeDisabled?.includes(id) || productionTechAge(t, goal.civ) > targetAge
    ) {
      errors.push(err('unavailable_tech', 'techs.ecoTechs', `科技 ${id} 在 ${goal.civ} 目标时代不可用。`));
    } else if (!ecoTechs.includes(id)) ecoTechs.push(id);
  }
  const addedPrereqs: number[] = [];
  const addPre = (id: number) => {
    const pre = ctx.core.techById[id]?.pre;
    if (!pre || ecoTechs.includes(pre) || addedPrereqs.includes(pre)) return;
    const t = ctx.core.techById[pre];
    const ok =
      !!t &&
      (goal.civ === 'Generic'
        ? t.age <= targetAge
        : t.civs.includes(goal.civ) && litTreeIds(ctx.trees, goal.civ, 't').has(pre) && !treeDisabled?.includes(pre) && productionTechAge(t, goal.civ) <= targetAge);
    if (!ok) {
      errors.push(err('unavailable_tech', 'techs.ecoTechs', `科技 ${id} 的前置 ${pre} 不可用。`));
      return;
    }
    addedPrereqs.unshift(pre);
    addPre(pre);
  };
  for (const id of [...ecoTechs]) addPre(id);
  const effectiveEcoTechs = [...new Set([...addedPrereqs, ...ecoTechs])];
  if (addedPrereqs.length) notes.push(`已自动补入经济科技前置：${addedPrereqs.join('、')}。`);
  if (effectiveEcoTechs.includes(12)) notes.push('轮作（12）已计入流程，当前基础模拟不计农田耗尽，不产生额外采集提速。');
  if (effectiveEcoTechs.includes(15) && goal.civ === 'Muisca' && targetAge === 4)
    notes.push('穆伊斯卡到达帝王时代免费获得行会（15），市场手续费自动切至 15%。');
  if (goal.techs?.loom !== undefined && !['none', 'dark', 'feudal'].includes(goal.techs.loom))
    errors.push(err('invalid_tech', 'techs.loom', '织布机时机无效。'));

  const requiredUnlockTechs: number[] = [];
  const normalizedBase: Pick<NormalizedCustomBuildGoal, 'civ' | 'targetAge' | 'techs'> = {
    civ: goal.civ,
    targetAge,
    techs: { loom: goal.techs?.loom ?? 'dark', ecoTechs, effectiveEcoTechs, addedPrereqs, requiredUnlockTechs },
  };
  const prodRows = goal.steadyProduction ?? [{ unitId: 83, buildingId: 109, count: 1 }];
  const production: { unitId: number; buildingId: number; count: number }[] = [];
  const prodSeen = new Set<string>();
  if (prodRows.length < 1 || prodRows.length > 6) errors.push(err('invalid_production', 'steadyProduction', '持续生产条目须为 1–6 条。'));
  for (const [i, row] of prodRows.entries()) {
    const field = `steadyProduction[${i}]`;
    if (!int(row.unitId, 1, 9999) || !int(row.buildingId, 0, 9999) || !int(row.count, 1, 10)) {
      errors.push(err('invalid_production', field, '持续生产单位、产地或数量越界。'));
      continue;
    }
    const normalizedSite = normalizeCivBuilding(goal.civ, row.buildingId);
    if (!effectiveHasWater && (WATER_BUILDING_IDS.has(normalizedSite.building) || row.unitId === FISHING_SHIP_UNIT_ID)) {
      errors.push(err('unavailable_unit', field, '当前地图不含可建船坞水体，无法持续训练船坞/海港单位或渔船。'));
      continue;
    }
    if (normalizedSite.note) notes.push(normalizedSite.note);
    const key = `${row.unitId}@${normalizedSite.building}`;
    if (prodSeen.has(key)) errors.push(err('invalid_production', field, '持续生产单位与产地组合重复。'));
    prodSeen.add(key);
    const unit = ctx.core.unitById[row.unitId];
    if (!unit || !eco.units[row.unitId]) {
      errors.push(err('unavailable_unit', field, `单位 ${row.unitId} 不存在或不可单独训练。`));
      continue;
    }
    if (normalizedSite.building === 109 && row.count > 1 && targetAge === 2) {
      if (goal.civ !== 'Cumans') {
        errors.push(err('unavailable_building', field, '非库曼文明封建时代不能新增城镇中心。'));
        continue;
      }
      if (row.count > 2) {
        errors.push(err('invalid_production', field, '库曼文明封建时代最多允许 2 座城镇中心（初始 1 座加额外 1 座）。'));
        continue;
      }
    }
    const gun = checkGunpowderUnlock(ctx, goal.civ, targetAge, row.unitId, normalizedSite.building);
    if (gun.requiresChemistry && !gun.chemistryAllowed) {
      errors.push(err('unavailable_unit', field, `${goal.civ} 在目标时代无法完成化学（47）解锁单位 ${row.unitId}。`));
      continue;
    }
    const extraTechs = gun.requiresChemistry ? [47] : [];
    const hasTrainLimit = typeof unit.trainLimit === 'number' && Number.isFinite(unit.trainLimit) && unit.trainLimit > 0;
    const ok =
      !hasTrainLimit &&
      (goal.civ === 'Generic'
        ? genericProductionOk(ctx, eco, row.unitId, normalizedSite.building, targetAge)
        : productionBuildings(ctx, productionConfig({ ...normalizedBase, targetAge }, extraTechs), unit).includes(normalizedSite.building));
    if (!ok) errors.push(err('unavailable_unit', field, `${goal.civ} 不能在建筑 ${normalizedSite.building} 持续训练单位 ${row.unitId}。`));
    else {
      if (gun.requiresChemistry && !requiredUnlockTechs.includes(47)) requiredUnlockTechs.push(47);
      if (row.unitId === 1709) notes.push('榴弹炮（1709）按已升级态估算持续训练与出兵，不含榴弹炮升级费（1100 食 800 金 / 140 秒）。');
      production.push({ unitId: row.unitId, buildingId: normalizedSite.building, count: row.count });
    }
  }

  const mf = goal.mapFood ?? {};
  let validFoodHerd: MapHerdPresetId | undefined;
  if (mf.herd !== undefined) {
    if (isMapHerdPresetId(mf.herd)) validFoodHerd = mf.herd;
    else errors.push(err('invalid_map_food', 'mapFood.herd', `起始牲畜预设「${String(mf.herd)}」无效，仅支持 sheep 或 cow。`));
  }
  if (validFoodHerd !== undefined && validContextHerd !== undefined && validFoodHerd !== validContextHerd) {
    errors.push(err('invalid_map_food', 'mapFood.herd', 'mapFood.herd 与 mapContext.herd 冲突。'));
  }
  const herd: MapHerdPresetId = validFoodHerd ?? validContextHerd ?? DEFAULT_MAP_HERD_PRESET_ID;
  const herdPreset = mapModel ? resolveMapHerdPreset(mapModel, herd) : null;
  const defaultSheep = herdPreset ? herdPreset.count.typical : herd === 'cow' ? 7 : 8;
  const explicitUnitFood = mf.sheepUnitFood ?? mf.animalFood?.sheep;
  let sheepUnitFood: number;
  if (explicitUnitFood !== undefined) {
    if (typeof explicitUnitFood !== 'number' || !Number.isFinite(explicitUnitFood) || explicitUnitFood < 50 || explicitUnitFood > 500) {
      errors.push(err('invalid_map_food', 'mapFood.sheepUnitFood', '起始牲畜单体食物量须为 50–500 的有限数。'));
      sheepUnitFood = resolveLivestockUnitFood(eco, herd);
    } else {
      sheepUnitFood = explicitUnitFood;
    }
  } else {
    sheepUnitFood = resolveLivestockUnitFood(eco, herd);
  }
  const mapFood = {
    herd,
    sheep: mf.sheep ?? defaultSheep,
    sheepUnitFood,
    boar: mf.boar ?? 2,
    berries: mf.berries ?? 6,
    deerCount: (mf.deerCount ?? 0) as 0 | 1 | 2 | 3,
  };
  if (!int(mapFood.sheep, 0, 16) || !int(mapFood.boar, 0, 4) || !int(mapFood.berries, 0, 12) || ![0, 1, 2, 3].includes(mapFood.deerCount))
    errors.push(err('invalid_map_food', 'mapFood', '自然食物数量越界。'));
  const sp = goal.simParams ?? {};
  const siteCheck = validateSiteDistances(sp.siteDistances);
  if (!siteCheck.ok) {
    errors.push(err('invalid_sim_params', siteCheck.key ? `simParams.siteDistances.${siteCheck.key}` : 'simParams.siteDistances', siteCheck.reasonZh));
  }
  const harassCheck = validateHarassmentEvents(sp.harassmentEvents);
  if (!harassCheck.ok) {
    errors.push(err('invalid_sim_params', 'simParams.harassmentEvents', harassCheck.reasonZh));
  }
  const mapGoldDefaults = mapModel ? extractMapGoldRelocateDefaults(mapModel, mapContext?.tier ?? 'typical') : sp.harassmentMapGoldDefaults;
  const simParams: SimParams = {
    walkTiles: sp.walkTiles ?? 4,
    nearTiles: sp.nearTiles ?? 2,
    idleThreshold: sp.idleThreshold ?? 2,
    team: sp.team ?? false,
    autoHouses: goal.civ === 'Huns' ? false : (sp.autoHouses ?? true),
    ...(siteCheck.ok && siteCheck.value ? { siteDistances: siteCheck.value } : {}),
    ...(harassCheck.ok && harassCheck.value ? { harassmentEvents: harassCheck.value } : {}),
    ...(mapGoldDefaults ? { harassmentMapGoldDefaults: mapGoldDefaults } : {}),
  };
  if (!int(simParams.walkTiles, 1, 10) || !int(simParams.nearTiles, 0, 10) || !(simParams.idleThreshold >= 0 && simParams.idleThreshold <= 30))
    errors.push(err('invalid_sim_params', 'simParams', '模拟距离或闲置阈值越界。'));

  const ov = goal.overrides ?? {};
  const ranges: [keyof typeof ov, number, number][] = [
    ['feudalClickVils', 14, 40],
    ['feudalAddedVils', 0, 15],
    ['castleAddedVils', 0, 15],
    ['stoneStartVil', 4, 60],
    ['goldStartVil', 4, 60],
    ['heavyBuilders', 1, 12],
  ];
  for (const [key, min, max] of ranges)
    if (ov[key] !== undefined && !int(ov[key], min, max)) errors.push(err('invalid_overrides', `overrides.${key}`, '覆写参数越界。'));
  if (ov.castleAddedVils !== undefined && targetAge !== 4)
    errors.push(err('override_conflict', 'overrides.castleAddedVils', '城堡补民覆写仅在帝王时代目标有效。'));
  for (const [phase, split] of Object.entries(ov.phaseSplits ?? {})) {
    const total = Object.values(split ?? {}).reduce((s, n) => s + (n ?? 0), 0);
    if (
      !['dark', 'feudal', 'castle', 'imperial'].includes(phase) ||
      (phase === 'imperial' && targetAge !== 4) ||
      Object.values(split ?? {}).some((n) => n === undefined || !int(n, 0, 80)) ||
      total > 80
    )
      errors.push(err('override_conflict', `overrides.phaseSplits.${phase}`, '阶段分配覆写不是非负整数、时代不匹配或总量越界。'));
  }
  const maxIterations = goal.maxIterations ?? 24;
  if (!int(maxIterations, 1, 40)) errors.push(err('invalid_max_iterations', 'maxIterations', '迭代上限须为 1–40 的整数。'));

  let horizonSec: number | undefined;
  if (goal.horizonSec !== undefined) {
    const maxHorizonSec = targetAge === 4 ? 2100 : 1800;
    if (!int(goal.horizonSec, 720, maxHorizonSec)) {
      errors.push(err('invalid_horizon', 'horizonSec', `观察终点须在 12–${Math.round(maxHorizonSec / 60)} 分钟内（720–${maxHorizonSec} 秒整数）。`));
    } else {
      horizonSec = goal.horizonSec;
    }
  }

  const required = new Map<number, number>();
  const addNeed = (building: number, count: number) => required.set(building, Math.max(required.get(building) ?? 0, count));
  for (const x of milestones) addNeed(x.buildingId, x.count);
  const prodByBuilding = new Map<number, number>();
  for (const row of production) {
    if (row.buildingId === 109) addNeed(109, Math.max(0, row.count - 1));
    else prodByBuilding.set(row.buildingId, (prodByBuilding.get(row.buildingId) ?? 0) + row.count);
  }
  for (const [bId, sumCount] of prodByBuilding.entries()) addNeed(bId, sumCount);
  const requiredList = [...required.entries()].filter(([, count]) => count > 0).map(([buildingId, count]) => ({ buildingId, count }));

  const market = validateMarketGoal(goal.market, targetAge, milestones, requiredList, eco, goal.civ, errors, notes);
  const feudalTransition = validateFeudalTransition(ctx, eco, goal.civ, targetAge, goal.feudalTransition, errors, notes);
  if (errors.length) return { ok: false, errors };
  const opening = resolveOpeningState({
    config: goal.opening,
    civ: goal.civ,
    effectiveMapId: mapContext?.mapId ?? null,
    core: ctx.core,
    eco,
  });
  const includeFarmReseed = goal.maintenance?.includeFarmReseed ?? true;
  if (goal.civ === 'Khitans') notes.push(khitanSandboxSummaryNote(targetAge, includeFarmReseed, eco).flatNote);
  if (goal.civ === 'Saxons') notes.push(SAXONS_UNMODELED_NOTE_ZH);
  if (goal.civ === 'Wu') notes.push(WU_UNMODELED_NOTE_ZH);
  if (goal.civ === 'Cumans' && targetAge === 2 && (required.get(109) ?? 0) > 0) notes.push('库曼封建额外城镇中心按 270 秒基础工期施工。');

  return {
    ok: true,
    normalized: {
      schemaVersion: 1,
      civ: goal.civ,
      targetAge,
      milestoneBuildings: milestones,
      steadyProduction: production,
      maintenance: { includeHouses: goal.maintenance?.includeHouses ?? true, includeFarmReseed: goal.maintenance?.includeFarmReseed ?? true },
      techs: normalizedBase.techs,
      mapFood,
      simParams,
      mapContext,
      overrides: { ...ov },
      market,
      feudalTransition,
      maxIterations,
      requiredBuildings: requiredList,
      notes: [...new Set(notes)],
      ...(horizonSec !== undefined ? { horizonSec } : {}),
      opening,
    },
  };
}
