/** 自定义开局配置目录：按固定科技树与持续生产同源规则过滤可选项。 */
import type { Core } from '../../../data';
import { ECO } from '../../../data/eco';
import { buildingAge, litTreeIds, militaryTechAge } from '../../../domain/availabilityAge';
import { freeProductionTechs, productionBuildings, productionTechAge, productionUnits, type ProductionConfig } from '../../../domain/production';
import { requiredTrainingUnlockTech } from '../../../domain/trainingUnlocks';
import { trainingAtBuilding } from '../../../domain/unitTrainingSites';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { FISHING_SHIP_UNIT_ID, isWaterBuilding, isWaterDependentProduction, mapHasWater } from '../../../domain/buildMapEnv';
import type { Building, Tech, Trees, Unit } from '../../../domain/types';
import {
  cloneCustomBuildDraft,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  type CustomBuildCodecRules,
  type CustomBuildDraft,
  type CustomBuildRulesFor,
  type CustomTargetAge,
  type MilestoneGoalRow,
  type ProductionGoalRow,
} from './customBuildCodec';
import { FEUDAL_TRANSITION_BUILDING_IDS, FEUDAL_TRANSITION_DEFAULT_COUNT, FEUDAL_TRANSITION_UNIT_IDS, LEGACY_MARKET_CUSTOM_NOTICE } from './customBuildCodecAdvanced';

export interface CustomPlannerDataContext {
  core: Core;
  trees: Trees;
}
interface CatalogBuildingOption {
  buildingId: number;
  zh: string;
  building: Building;
  max: number;
  group: 'castle' | 'common';
}
interface CatalogTechOption {
  techId: number;
  zh: string;
  tech: Tech;
  available: boolean;
  free: boolean;
  hidden: boolean;
  reason: string | null;
}
interface CatalogUnitOption {
  unitId: number;
  zh: string;
  unit: Unit;
  sites: number[];
  defaultBuildingId: number;
  siteOptions: { buildingId: number; label: string }[];
}
export interface FeudalTransitionOption {
  unitId: number;
  buildingId: 12 | 87 | 101;
  zh: string;
  buildingZh: string;
  defaultCount: number;
  unit: Unit;
}
export interface CustomBuildCatalog {
  buildings: CatalogBuildingOption[];
  techs: CatalogTechOption[];
  units: CatalogUnitOption[];
  feudalTransitionUnits: FeudalTransitionOption[];
}

const CHURCH_CIVS = new Set(['Armenians', 'Georgians']);
const CASTLE_ONLY = new Set([82, 1251, 109, 49, 104, 1806, 209]);
const MILESTONE_IDS = [82, 1251, 109, 49, 104, 1806, 209, 12, 87, 101, 103, 84];
export const ECO_TECH_IDS = [202, 14, 55, 278, 213, 203, 13, 182, 279, 249, 221, 15, 12, 506];
const TECH_PREREQS: Record<number, number[]> = { 203: [202], 221: [202, 203], 13: [14], 12: [14, 13], 182: [55], 279: [278], 249: [213] };
export const CUSTOM_MILESTONE_LIMIT = 6;
export const CUSTOM_EXTRA_PRODUCTION_LIMIT = 3;

export function milestoneBuildingMax(buildingId: number, civ?: string, age?: CustomTargetAge): number {
  if (buildingId === 109 && civ === 'Cumans' && age === 2) return 1;
  if ([87, 101].includes(buildingId)) return 3;
  if ([103, 84, 209].includes(buildingId)) return 1;
  return 2;
}
export function productionBuildingMax(buildingId: number): number {
  if ([82, 1251].includes(buildingId)) return 2;
  return 4;
}
export function normalizeCatalogBuilding(civ: string, buildingId: number): number {
  return CHURCH_CIVS.has(civ) && [104, 1806].includes(buildingId) ? 1806 : buildingId;
}

const productionConfig = (civ: string, age: CustomTargetAge, techs: number[] = []): ProductionConfig => ({ civ, age, techs, walk: 4, farm: 2, rows: [] });
const genericBuildingAllowed = (building: Building) => building.civs.length >= 40 && building.age <= 4;

function chemUnlockTechs(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge): number[] {
  if (civ === 'Generic') return age >= 4 ? [47] : [];
  if (militaryTechAge(civ, 47, 4) <= age && litTreeIds(ctx.trees, civ, 't').has(47)) return [47];
  return [];
}

function isMilestoneAvailable(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge, rawId: number): boolean {
  const id = normalizeCatalogBuilding(civ, rawId);
  if (!MILESTONE_IDS.includes(id)) return false;
  const isCumansFeudalTc = civ === 'Cumans' && age === 2 && id === 109;
  if (CASTLE_ONLY.has(id) && age < 3 && !isCumansFeudalTc) return false;
  const building = ctx.core.buildingById[id];
  if (!building) return false;
  if (isCumansFeudalTc) return building.civs.includes(civ);
  if (civ === 'Generic') return genericBuildingAllowed(building);
  return building.civs.includes(civ) && buildingAge(building, civ, ctx.trees) <= age;
}

function buildingOptions(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge, hasWater = true): CatalogBuildingOption[] {
  const out: CatalogBuildingOption[] = [];
  for (const rawId of MILESTONE_IDS) {
    const id = normalizeCatalogBuilding(civ, rawId);
    if (!hasWater && isWaterBuilding(id)) continue;
    if ((rawId === 104 && id === 1806) || !isMilestoneAvailable(ctx, civ, age, id) || out.some((x) => x.buildingId === id)) continue;
    const building = ctx.core.buildingById[id]!;
    const isCumansFeudalTc = civ === 'Cumans' && age === 2 && id === 109;
    out.push({
      buildingId: id,
      zh: building.zh,
      building,
      max: milestoneBuildingMax(id, civ, age),
      group: CASTLE_ONLY.has(id) && !isCumansFeudalTc ? 'castle' : 'common',
    });
  }
  return out;
}

function isEcoTechAvailable(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge, techId: number): boolean {
  if (!ECO_TECH_IDS.includes(techId)) return false;
  const tech = ctx.core.techById[techId];
  if (!tech) return false;
  if (techId === 506) return civ === 'Hindustanis' && age >= 3;
  if (!ECO.ecoTechs[techId]) return false;
  if (civ !== 'Generic' && (ECO.ecoTechDisabledCivs?.[String(techId)] ?? []).includes(civ)) return false;
  if (civ === 'Generic') return tech.age <= age;
  return tech.civs.includes(civ) && litTreeIds(ctx.trees, civ, 't').has(techId) && productionTechAge(tech, civ) <= age;
}

function techOptions(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge): CatalogTechOption[] {
  let free = new Set<number>();
  if (civ !== 'Generic') {
    try {
      free = freeProductionTechs(ctx, productionConfig(civ, age));
    } catch {
      free = new Set();
    }
    if (civ === 'Muisca' && age >= 4) free.add(15);
  }
  return ECO_TECH_IDS.map((id) => {
    const tech = ctx.core.techById[id]!;
    const techAge = civ === 'Generic' ? tech.age : productionTechAge(tech, civ);
    const hidden = (id === 506 && civ !== 'Hindustanis') || techAge > age;
    const available = !hidden && isEcoTechAvailable(ctx, civ, age, id);
    return { techId: id, zh: tech.zh, tech, available, free: available && free.has(id), hidden, reason: available ? null : '当前文明或目标时代不可用' };
  });
}

function genericSites(ctx: CustomPlannerDataContext, unit: Unit, age: CustomTargetAge): number[] {
  const data = ECO.units[unit.id];
  if (!data || unit.civs.length < 40 || unit.age > age) return [];
  const ids = new Set<number>();
  for (const id of data.at) {
    const site = trainingAtBuilding(unit, id);
    const building = ctx.core.buildingById[id];
    if (site && site.civs.length === 0) continue;
    const unlock = requiredTrainingUnlockTech(unit.id, id);
    if (unlock !== undefined && !(unlock === 47 && age >= 4)) continue;
    if (building && genericBuildingAllowed(building) && building.age <= age) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}

function productionSitesForUnit(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge, unitId: number): number[] {
  const unit = ctx.core.unitById[unitId];
  if (!unit) return [];
  if (civ === 'Generic') return genericSites(ctx, unit, age);
  if (!unit.civs.includes(civ)) return [];
  try {
    return productionBuildings(ctx, productionConfig(civ, age, chemUnlockTechs(ctx, civ, age)), unit).map((id) => normalizeCatalogBuilding(civ, id));
  } catch {
    return [];
  }
}

function unitOptions(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge, hasWater = true): CatalogUnitOption[] {
  let units: Unit[];
  if (civ === 'Generic') units = ctx.core.units.filter((unit) => unit.id !== 83 && genericSites(ctx, unit, age).length > 0);
  else {
    try {
      units = productionUnits(ctx, productionConfig(civ, age, chemUnlockTechs(ctx, civ, age))).filter((unit) => unit.id !== 83);
    } catch {
      units = [];
    }
  }
  const out: CatalogUnitOption[] = [];
  for (const unit of units) {
    if (!hasWater && unit.id === FISHING_SHIP_UNIT_ID) continue;
    const rawSites = productionSitesForUnit(ctx, civ, age, unit.id);
    const sites = hasWater ? rawSites : rawSites.filter((id) => !isWaterBuilding(id));
    if (!sites.length) continue;
    const siteOptions = sites.map((id) => ({
      buildingId: id,
      label: sites.length > 1 ? `${unit.zh}（${ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`}）` : unit.zh,
    }));
    out.push({ unitId: unit.id, zh: unit.zh, unit, sites, defaultBuildingId: sites[0]!, siteOptions });
  }
  return out.sort((a, b) => a.unit.age - b.unit.age || a.unitId - b.unitId);
}

export function feudalTransitionOptions(ctx: CustomPlannerDataContext, civ: string): FeudalTransitionOption[] {
  const out: FeudalTransitionOption[] = [];
  for (const unitId of FEUDAL_TRANSITION_UNIT_IDS) {
    const unit = ctx.core.unitById[unitId];
    if (!unit) continue;
    const sites = (civ === 'Generic' ? genericSites(ctx, unit, 2) : productionSitesForUnit(ctx, civ, 2, unitId)).filter((b) =>
      FEUDAL_TRANSITION_BUILDING_IDS.has(b),
    );
    const buildingId = sites[0];
    if (buildingId !== 12 && buildingId !== 87 && buildingId !== 101) continue;
    out.push({
      unitId,
      buildingId,
      zh: unit.zh,
      buildingZh: ctx.core.buildingById[buildingId]?.zh ?? `建筑 ${buildingId}`,
      defaultCount: FEUDAL_TRANSITION_DEFAULT_COUNT[unitId] ?? 3,
      unit,
    });
  }
  return out;
}

export function createCustomBuildCatalog(
  ctx: CustomPlannerDataContext,
  civ: string,
  age: CustomTargetAge,
  options?: { hasWater?: boolean },
): CustomBuildCatalog {
  const hasWater = options?.hasWater ?? true;
  return {
    buildings: buildingOptions(ctx, civ, age, hasWater),
    techs: techOptions(ctx, civ, age),
    units: unitOptions(ctx, civ, age, hasWater),
    feudalTransitionUnits: feudalTransitionOptions(ctx, civ),
  };
}

export function isProductionAllowed(ctx: CustomPlannerDataContext, civ: string, age: CustomTargetAge, unitId: number, buildingId: number): boolean {
  return productionSitesForUnit(ctx, civ, age, unitId).includes(normalizeCatalogBuilding(civ, buildingId));
}

export function rulesForCustomBuild(ctx: CustomPlannerDataContext): CustomBuildRulesFor {
  return (): CustomBuildCodecRules => ({
    isCiv: (id) => id === 'Generic' || Object.hasOwn(ctx.trees.t, id),
    normalizeBuilding: normalizeCatalogBuilding,
    isMilestoneAllowed: (c, a, id) => isMilestoneAvailable(ctx, c, a, id),
    milestoneMax: milestoneBuildingMax,
    isTechAllowed: (c, a, id) => isEcoTechAvailable(ctx, c, a, id),
    isProductionAllowed: (c, a, unit, building) => isProductionAllowed(ctx, c, a, unit, building),
    productionMax: productionBuildingMax,
    isFeudalTransitionAllowed: (c, unit, building) => feudalTransitionOptions(ctx, c).some((x) => x.unitId === unit && x.buildingId === building),
  });
}

const zhBuilding = (ctx: CustomPlannerDataContext, id: number) => ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`;
const zhUnit = (ctx: CustomPlannerDataContext, id: number) => ctx.core.unitById[id]?.zh ?? `单位 ${id}`;
const zhTech = (ctx: CustomPlannerDataContext, id: number) => ctx.core.techById[id]?.zh ?? `科技 ${id}`;

/** 文明或时代变化后的草稿协调；返回新草稿与面向玩家的移除说明。 */
export function reconcileDraftForCivAge(ctx: CustomPlannerDataContext, input: CustomBuildDraft): { draft: CustomBuildDraft; notices: string[] } {
  const draft = cloneCustomBuildDraft(input);
  const notices: string[] = [];
  const mark = (text: string) => {
    if (!notices.includes(text)) notices.push(text);
  };

  const hasWater = mapHasWater(draft.mapId);
  const merged = new Map<number, number>();
  for (const row of draft.buildings) {
    const id = normalizeCatalogBuilding(draft.civ, row.buildingId);
    if (!hasWater && isWaterBuilding(id)) {
      mark('当前地图不含可建船坞水体，已自动移除船坞/海军产兵目标。');
      continue;
    }
    if (!isMilestoneAvailable(ctx, draft.civ, draft.targetAge, id)) {
      mark(`${zhBuilding(ctx, row.buildingId)}在当前文明或目标时代不可用，已从落地建筑移除。`);
      continue;
    }
    merged.set(id, (merged.get(id) ?? 0) + row.count);
  }
  const rows: MilestoneGoalRow[] = [];
  let total = 0;
  for (const [id, rawCount] of [...merged.entries()].sort((a, b) => a[0] - b[0])) {
    const count = Math.min(rawCount, milestoneBuildingMax(id, draft.civ, draft.targetAge), CUSTOM_MILESTONE_LIMIT - total);
    if (count < rawCount) mark(`${zhBuilding(ctx, id)}数量超出落地建筑上限，已自动下夹。`);
    if (count > 0) {
      rows.push({ buildingId: id, count });
      total += count;
    }
  }
  draft.buildings = rows;

  draft.ecoTechs = draft.ecoTechs.filter((id) => {
    const ok = isEcoTechAvailable(ctx, draft.civ, draft.targetAge, id);
    if (!ok) mark(`${zhTech(ctx, id)}在当前文明或目标时代不可用，已从过程经济科技移除。`);
    return ok;
  });
  for (const id of [...draft.ecoTechs]) {
    for (const pre of TECH_PREREQS[id] ?? []) {
      if (!draft.ecoTechs.includes(pre) && isEcoTechAvailable(ctx, draft.civ, draft.targetAge, pre)) draft.ecoTechs.push(pre);
    }
  }
  draft.ecoTechs = [...new Set(draft.ecoTechs)].sort((a, b) => a - b);

  const military: ProductionGoalRow[] = [];
  const seen = new Set<string>();
  for (const row of draft.militaryProduction.slice(0, CUSTOM_EXTRA_PRODUCTION_LIMIT)) {
    const buildingId = normalizeCatalogBuilding(draft.civ, row.buildingId);
    if (!hasWater && isWaterDependentProduction(row.unitId, buildingId)) {
      mark('当前地图不含可建船坞水体，已自动移除船坞/海军产兵目标。');
      continue;
    }
    const key = `${row.unitId}@${buildingId}`;
    if (seen.has(key) || !isProductionAllowed(ctx, draft.civ, draft.targetAge, row.unitId, buildingId)) {
      mark(`${zhUnit(ctx, row.unitId)}不可由当前文明或目标时代在${zhBuilding(ctx, buildingId)}训练，已从持续产兵中移除。`);
      continue;
    }
    seen.add(key);
    military.push({ ...row, buildingId, count: Math.min(row.count, productionBuildingMax(buildingId)) });
  }
  if (draft.militaryProduction.length > CUSTOM_EXTRA_PRODUCTION_LIMIT) mark('额外产兵目标最多 3 条，超出部分已移除。');
  draft.militaryProduction = military;
  const tcCap = Math.min(3, 1 + (draft.buildings.find((x) => x.buildingId === 109)?.count ?? 0));
  if (draft.tcVillagers > tcCap) {
    draft.tcVillagers = tcCap;
    mark(`城镇中心产民数量已随额外城镇中心下夹为 ${tcCap}。`);
  }
  if (draft.tcVillagers === 0 && draft.militaryProduction.length === 0) {
    draft.tcVillagers = 1;
    mark('未添加额外产兵目标时至少保留 1 座城镇中心产民。');
  }
  const hadLegacyOverrides =
    draft.overrides.heavyBuilders !== undefined ||
    Object.keys(draft.overrides.phaseSplits ?? {}).length > 0;
  if (hadLegacyOverrides) {
    delete draft.overrides.heavyBuilders;
    delete draft.overrides.phaseSplits;
    mark('旧链接中的高级施工人数或阶段分民微调已下线，已改由引擎自动计算。');
  } else if (draft.overrides.phaseSplits) {
    delete draft.overrides.phaseSplits;
  }
  if (draft.targetAge === 2) {
    const hadCastle = draft.overrides.feudalAddedVils !== undefined;
    delete draft.overrides.feudalAddedVils;
    if (hadCastle) mark('已切换至封建时代，已清理仅城堡时代有效的微调项。');
  }
  if (draft.targetAge < 4) {
    const hadImp = draft.overrides.castleAddedVils !== undefined;
    delete draft.overrides.castleAddedVils;
    if (hadImp) mark('已切换至非帝王目标，已清理仅帝王时代有效的微调项。');
    if (draft.horizonMin !== null && draft.horizonMin > 30) {
      draft.horizonMin = 30;
      mark('已切换至非帝王目标，观察终点已自动下夹至 30 分钟。');
    }
  }
  if (draft.feudalTransition) {
    if (draft.targetAge !== 3) {
      draft.feudalTransition = null;
      mark('仅城堡时代目标支持封建军事过渡，已自动关闭。');
    } else if (
      !feudalTransitionOptions(ctx, draft.civ).some((x) => x.unitId === draft.feudalTransition!.unitId && x.buildingId === draft.feudalTransition!.buildingId)
    ) {
      draft.feudalTransition = null;
      mark('当前文明在封建时代无法训练该过渡兵种，已自动关闭封建过渡。');
    }
  }
  const hasCastleGoal =
    draft.buildings.some((x) => x.buildingId === 82 || x.buildingId === 1251) ||
    draft.militaryProduction.some((x) => x.buildingId === 82 || x.buildingId === 1251);
  if (draft.market.strategy === 'custom') {
    draft.market = { strategy: 'none' };
    mark(LEGACY_MARKET_CUSTOM_NOTICE);
  } else if (draft.market.strategy === 'buy-stone-castle' && !hasCastleGoal) {
    draft.market = { strategy: 'none' };
    mark('当前目标不含城堡或营垒，已关闭用金买石拍堡策略。');
  } else if (draft.market.strategy === 'sell-stone-fast-castle' && (draft.targetAge < 3 || hasCastleGoal)) {
    draft.market = { strategy: 'none' };
    mark('当前目标不满足卖初始石抢升城条件，已切换为不使用市场。');
  }
  return { draft, notices };
}

function productionNeedsByBuilding(rows: readonly ProductionGoalRow[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const row of rows) out.set(row.buildingId, (out.get(row.buildingId) ?? 0) + row.count);
  return out;
}

interface BuildingShortfall {
  buildingId: number;
  needed: number;
  selected: number;
  missing: number;
}
export function buildingShortfalls(draft: CustomBuildDraft): BuildingShortfall[] {
  return [...productionNeedsByBuilding(draft.militaryProduction).entries()]
    .map(([buildingId, needed]) => {
      const selected = draft.buildings.find((x) => x.buildingId === buildingId)?.count ?? 0;
      return { buildingId, needed, selected, missing: Math.max(0, needed - selected) };
    })
    .filter((x) => x.missing > 0);
}

export function fillBuildingShortfall(
  draft: CustomBuildDraft,
  buildingId: number,
  buildingZh?: string,
): { draft: CustomBuildDraft | null; error: string | null } {
  const need = productionNeedsByBuilding(draft.militaryProduction).get(buildingId) ?? 0;
  if (need <= 0) return { draft: null, error: '当前没有需要该建筑的持续训练目标。' };
  const max = milestoneBuildingMax(buildingId, draft.civ, draft.targetAge);
  if (need > max) return { draft: null, error: `${buildingZh ?? ''}落地建筑上限为 ${max} 座，请先降低产兵数量。` };
  const next = cloneCustomBuildDraft(draft);
  const row = next.buildings.find((x) => x.buildingId === buildingId);
  const oldCount = row?.count ?? 0;
  const additional = Math.max(0, need - oldCount);
  const total = next.buildings.reduce((s, x) => s + x.count, 0);
  if (total + additional > CUSTOM_MILESTONE_LIMIT) return { draft: null, error: '补足后落地建筑总数将超过 6 座，请先减少其他落地建筑。' };
  if (row) row.count = need;
  else next.buildings.push({ buildingId, count: need });
  next.buildings.sort((a, b) => a.buildingId - b.buildingId);
  return { draft: next, error: null };
}

export interface CustomBuildPreset {
  id: string;
  title: string;
  sub: string;
  civ: string | null;
  age: CustomTargetAge;
  buildings: MilestoneGoalRow[];
  production: ProductionGoalRow[];
  ecoTechs: number[];
  market?: CustomBuildDraft['market'];
  feudalTransition?: CustomBuildDraft['feudalTransition'];
}
export const CUSTOM_BUILD_PRESETS: CustomBuildPreset[] = [
  {
    id: 'huns-scouts', title: '匈奴 · 封建斥候', sub: '封建 · 免房 · 1 马厩', civ: 'Huns', age: 2,
    buildings: [{ buildingId: 101, count: 1 }], production: [{ unitId: 448, buildingId: 101, count: 1 }], ecoTechs: [202],
  },
  {
    id: 'fc-knights', title: '直城双马厩骑士', sub: '城堡 · 2 马厩 · 当前文明', civ: null, age: 3,
    buildings: [{ buildingId: 101, count: 2 }], production: [{ unitId: 38, buildingId: 101, count: 2 }], ecoTechs: [202, 14],
  },
  {
    id: 'bengalis-ratha', title: '孟加拉 · 拍堡出战车', sub: '城堡 · 1 城堡 · 战车', civ: 'Bengalis', age: 3,
    buildings: [{ buildingId: 82, count: 1 }], production: [{ unitId: 1759, buildingId: 82, count: 1 }], ecoTechs: [202],
  },
  {
    id: 'franks-scouts-castle', title: '法兰克 · 斥候转双厩骑士', sub: '封建 4 斥候 · 转 2 马厩', civ: 'Franks', age: 3,
    buildings: [{ buildingId: 101, count: 2 }], production: [{ unitId: 38, buildingId: 101, count: 2 }], ecoTechs: [202, 14],
    feudalTransition: { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 },
  },
  {
    id: 'turks-fast-imp', title: '土耳其 · 直帝火枪手推炮', sub: '帝王 · 免费化学 · 靶场+攻城', civ: 'Turks', age: 4,
    buildings: [{ buildingId: 87, count: 1 }, { buildingId: 49, count: 1 }],
    production: [{ unitId: 5, buildingId: 87, count: 1 }, { unitId: 36, buildingId: 49, count: 1 }],
    ecoTechs: [202, 203],
  },
];

export function resolvePresetDraft(
  ctx: CustomPlannerDataContext,
  preset: CustomBuildPreset,
  currentCiv: string,
  mapEnv?: { mapId: string | null; tier: DistanceTier; herd?: MapHerdPresetId },
): CustomBuildDraft {
  let civ = preset.civ ?? currentCiv;
  if (preset.id === 'fc-knights' && !isProductionAllowed(ctx, civ, preset.age, 38, 101)) civ = 'Generic';
  const draft = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
  const mapId = mapEnv?.mapId ?? null;
  Object.assign(draft, {
    civ,
    mapId,
    tier: mapId ? (mapEnv?.tier ?? 'typical') : 'typical',
    herd: mapId && mapEnv?.herd === 'cow' ? 'cow' : 'sheep',
    targetAge: preset.age,
    buildings: preset.buildings.map((x) => ({ ...x })),
    ecoTechs: [...preset.ecoTechs],
    militaryProduction: preset.production.map((x) => ({ ...x })),
    tcVillagers: 1,
    overrides: {},
    market: preset.market
      ? { ...preset.market, ...(preset.market.orders ? { orders: preset.market.orders.map((o) => ({ ...o })) } : {}) }
      : { strategy: 'none' },
    feudalTransition: preset.feudalTransition ? { ...preset.feudalTransition } : null,
  });
  return reconcileDraftForCivAge(ctx, draft).draft;
}
