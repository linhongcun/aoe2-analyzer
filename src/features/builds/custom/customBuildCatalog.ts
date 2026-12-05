/** 自定义开局配置目录：按固定科技树与持续生产同源规则过滤可选项。 */
import type { Core } from '../../../data';
import { ECO } from '../../../data/eco';
import { buildingAge, litTreeIds } from '../../../domain/availabilityAge';
import { freeProductionTechs, productionBuildings, productionTechAge, productionUnits, type ProductionConfig } from '../../../domain/production';
import { trainingAtBuilding } from '../../../domain/unitTrainingSites';
import type { Building, Tech, Trees, Unit } from '../../../domain/types';
import {
  cloneCustomBuildDraft,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  type CustomBuildCodecRules,
  type CustomBuildDraft,
  type CustomBuildRulesFor,
  type MilestoneGoalRow,
  type ProductionGoalRow,
} from './customBuildCodec';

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
export interface CustomBuildCatalog {
  buildings: CatalogBuildingOption[];
  techs: CatalogTechOption[];
  units: CatalogUnitOption[];
}

const CHURCH_CIVS = new Set(['Armenians', 'Georgians']);
const CASTLE_ONLY = new Set([82, 1251, 109, 49, 104, 1806, 209]);
const MILESTONE_IDS = [82, 1251, 109, 49, 104, 1806, 209, 12, 87, 101, 103, 84];
const ECO_TECH_IDS = [202, 14, 55, 278, 213, 203];
export const CUSTOM_MILESTONE_LIMIT = 6;
export const CUSTOM_EXTRA_PRODUCTION_LIMIT = 3;

export function milestoneBuildingMax(buildingId: number): number {
  if ([87, 101].includes(buildingId)) return 3;
  if ([103, 84, 209].includes(buildingId)) return 1;
  return 2;
}
export function productionBuildingMax(buildingId: number): number {
  if ([82, 1251].includes(buildingId)) return 2;
  return 4;
}
function normalizeCatalogBuilding(civ: string, buildingId: number): number {
  return CHURCH_CIVS.has(civ) && [104, 1806].includes(buildingId) ? 1806 : buildingId;
}

const productionConfig = (civ: string, age: 2 | 3): ProductionConfig => ({ civ, age, techs: [], walk: 4, farm: 2, rows: [] });
const genericBuildingAllowed = (building: Building) => building.civs.length >= 40 && building.age <= 4;

function isMilestoneAvailable(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3, rawId: number): boolean {
  const id = normalizeCatalogBuilding(civ, rawId);
  if (!MILESTONE_IDS.includes(id)) return false;
  if (CASTLE_ONLY.has(id) && age !== 3) return false;
  const building = ctx.core.buildingById[id];
  if (!building) return false;
  if (civ === 'Generic') return genericBuildingAllowed(building);
  return building.civs.includes(civ) && buildingAge(building, civ, ctx.trees) <= age;
}

function buildingOptions(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3): CatalogBuildingOption[] {
  const out: CatalogBuildingOption[] = [];
  for (const rawId of MILESTONE_IDS) {
    const id = normalizeCatalogBuilding(civ, rawId);
    if (rawId === 104 && id === 1806) continue;
    if (!isMilestoneAvailable(ctx, civ, age, id) || out.some((x) => x.buildingId === id)) continue;
    const building = ctx.core.buildingById[id]!;
    out.push({ buildingId: id, zh: building.zh, building, max: milestoneBuildingMax(id), group: CASTLE_ONLY.has(id) ? 'castle' : 'common' });
  }
  return out;
}

function isEcoTechAvailable(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3, techId: number): boolean {
  if (!ECO_TECH_IDS.includes(techId)) return false;
  if (techId === 203 && age !== 3) return false;
  const tech = ctx.core.techById[techId];
  if (!tech || !ECO.ecoTechs[techId]) return false;
  if (civ !== 'Generic' && (ECO.ecoTechDisabledCivs?.[String(techId)] ?? []).includes(civ)) return false;
  if (civ === 'Generic') return tech.civs.length >= 40 && tech.age <= age;
  return tech.civs.includes(civ) && litTreeIds(ctx.trees, civ, 't').has(techId) && productionTechAge(tech, civ) <= age;
}

function techOptions(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3): CatalogTechOption[] {
  let free = new Set<number>();
  if (civ !== 'Generic') {
    try {
      free = freeProductionTechs(ctx, productionConfig(civ, age));
    } catch {
      free = new Set();
    }
  }
  return ECO_TECH_IDS.map((id) => {
    const tech = ctx.core.techById[id]!;
    const hidden = id === 203 && age !== 3;
    const available = !hidden && isEcoTechAvailable(ctx, civ, age, id);
    return {
      techId: id,
      zh: tech.zh,
      tech,
      available,
      free: available && free.has(id),
      hidden,
      reason: available ? null : '当前文明或目标时代不可用',
    };
  });
}

function genericSites(ctx: CustomPlannerDataContext, unit: Unit, age: 2 | 3): number[] {
  const data = ECO.units[unit.id];
  if (!data || unit.civs.length < 40 || unit.age > age) return [];
  const ids = new Set<number>();
  for (const id of data.at) {
    const site = trainingAtBuilding(unit, id);
    const building = ctx.core.buildingById[id];
    if (site && site.civs.length === 0) continue;
    if (building && genericBuildingAllowed(building) && building.age <= age) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}

function productionSitesForUnit(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3, unitId: number): number[] {
  const unit = ctx.core.unitById[unitId];
  if (!unit) return [];
  if (civ === 'Generic') return genericSites(ctx, unit, age);
  if (!unit.civs.includes(civ)) return [];
  try {
    return productionBuildings(ctx, productionConfig(civ, age), unit).map((id) => normalizeCatalogBuilding(civ, id));
  } catch {
    return [];
  }
}

function unitOptions(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3): CatalogUnitOption[] {
  let units: Unit[];
  if (civ === 'Generic') units = ctx.core.units.filter((unit) => unit.id !== 83 && genericSites(ctx, unit, age).length > 0);
  else {
    try {
      units = productionUnits(ctx, productionConfig(civ, age)).filter((unit) => unit.id !== 83);
    } catch {
      units = [];
    }
  }
  const out: CatalogUnitOption[] = [];
  for (const unit of units) {
    const sites = productionSitesForUnit(ctx, civ, age, unit.id);
    if (!sites.length) continue;
    const siteOptions = sites.map((id) => {
      const buildingZh = ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`;
      return { buildingId: id, label: sites.length > 1 ? `${unit.zh}（${buildingZh}）` : unit.zh };
    });
    out.push({
      unitId: unit.id,
      zh: unit.zh,
      unit,
      sites,
      defaultBuildingId: sites[0]!,
      siteOptions,
    });
  }
  return out.sort((a, b) => a.unit.age - b.unit.age || a.unitId - b.unitId);
}

export function createCustomBuildCatalog(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3): CustomBuildCatalog {
  return { buildings: buildingOptions(ctx, civ, age), techs: techOptions(ctx, civ, age), units: unitOptions(ctx, civ, age) };
}

export function isProductionAllowed(ctx: CustomPlannerDataContext, civ: string, age: 2 | 3, unitId: number, buildingId: number): boolean {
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
  });
}

const zhBuilding = (ctx: CustomPlannerDataContext, id: number) => ctx.core.buildingById[id]?.zh ?? `建筑 ${id}`;
const zhUnit = (ctx: CustomPlannerDataContext, id: number) => ctx.core.unitById[id]?.zh ?? `单位 ${id}`;
const zhTech = (ctx: CustomPlannerDataContext, id: number) => ctx.core.techById[id]?.zh ?? `科技 ${id}`;

/** 文明或时代变化后的草稿协调；返回新草稿与面向玩家的移除说明。 */
export function reconcileDraftForCivAge(
  ctx: CustomPlannerDataContext,
  input: CustomBuildDraft,
): { draft: CustomBuildDraft; notices: string[] } {
  const draft = cloneCustomBuildDraft(input);
  const notices: string[] = [];
  const removed = new Set<string>();
  const mark = (text: string) => {
    if (!removed.has(text)) {
      removed.add(text);
      notices.push(text);
    }
  };

  const merged = new Map<number, number>();
  for (const row of draft.buildings) {
    const id = normalizeCatalogBuilding(draft.civ, row.buildingId);
    if (!isMilestoneAvailable(ctx, draft.civ, draft.targetAge, id)) {
      mark(`${zhBuilding(ctx, row.buildingId)}在当前文明或目标时代不可用，已从落地建筑移除。`);
      continue;
    }
    merged.set(id, (merged.get(id) ?? 0) + row.count);
  }
  const rows: MilestoneGoalRow[] = [];
  let total = 0;
  for (const [id, rawCount] of [...merged.entries()].sort((a, b) => a[0] - b[0])) {
    const count = Math.min(rawCount, milestoneBuildingMax(id), CUSTOM_MILESTONE_LIMIT - total);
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
  if (draft.ecoTechs.includes(203) && !draft.ecoTechs.includes(202) && isEcoTechAvailable(ctx, draft.civ, draft.targetAge, 202)) draft.ecoTechs.push(202);
  draft.ecoTechs = [...new Set(draft.ecoTechs)].sort((a, b) => a - b);

  const military: ProductionGoalRow[] = [];
  const seen = new Set<string>();
  for (const row of draft.militaryProduction.slice(0, CUSTOM_EXTRA_PRODUCTION_LIMIT)) {
    const buildingId = normalizeCatalogBuilding(draft.civ, row.buildingId);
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
  if (draft.targetAge === 2) {
    let clearedCastleOv = false;
    if (draft.overrides.feudalAddedVils !== undefined) {
      delete draft.overrides.feudalAddedVils;
      clearedCastleOv = true;
    }
    if (draft.overrides.phaseSplits?.castle !== undefined) {
      delete draft.overrides.phaseSplits.castle;
      clearedCastleOv = true;
    }
    if (clearedCastleOv) mark('已切换至封建时代，已清理仅城堡时代有效的微调项。');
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
  const needs = productionNeedsByBuilding(draft.militaryProduction);
  return [...needs.entries()]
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
  const max = milestoneBuildingMax(buildingId);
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
  age: 2 | 3;
  buildings: MilestoneGoalRow[];
  production: ProductionGoalRow[];
  ecoTechs: number[];
}
export const CUSTOM_BUILD_PRESETS: CustomBuildPreset[] = [
  {
    id: 'bengalis-ratha',
    title: '孟加拉 · 拍堡出战车',
    sub: '城堡 · 1 城堡 · 战车',
    civ: 'Bengalis',
    age: 3,
    buildings: [{ buildingId: 82, count: 1 }],
    production: [{ unitId: 1759, buildingId: 82, count: 1 }],
    ecoTechs: [202],
  },
  {
    id: 'fc-knights',
    title: '直城双马厩骑士',
    sub: '城堡 · 2 马厩 · 沿用当前文明',
    civ: null,
    age: 3,
    buildings: [{ buildingId: 101, count: 2 }],
    production: [{ unitId: 38, buildingId: 101, count: 2 }],
    ecoTechs: [202, 14],
  },
  {
    id: 'khmer-ballista',
    title: '高棉 · 免前置出重弩战象',
    sub: '城堡 · 免前置 · 1 城堡',
    civ: 'Khmer',
    age: 3,
    buildings: [{ buildingId: 82, count: 1 }],
    production: [{ unitId: 1120, buildingId: 82, count: 1 }],
    ecoTechs: [202],
  },
  {
    id: 'huns-scouts',
    title: '匈奴 · 封建免房斥候',
    sub: '封建 · 免房屋 · 1 马厩',
    civ: 'Huns',
    age: 2,
    buildings: [{ buildingId: 101, count: 1 }],
    production: [{ unitId: 448, buildingId: 101, count: 1 }],
    ecoTechs: [202],
  },
];

export function resolvePresetDraft(ctx: CustomPlannerDataContext, preset: CustomBuildPreset, currentCiv: string): CustomBuildDraft {
  let civ = preset.civ ?? currentCiv;
  if (preset.id === 'fc-knights' && !isProductionAllowed(ctx, civ, preset.age, 38, 101)) civ = 'Generic';
  const draft = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
  draft.civ = civ;
  draft.targetAge = preset.age;
  draft.buildings = preset.buildings.map((x) => ({ ...x }));
  draft.ecoTechs = [...preset.ecoTechs];
  draft.militaryProduction = preset.production.map((x) => ({ ...x }));
  draft.tcVillagers = 1;
  draft.overrides = {};
  return reconcileDraftForCivAge(ctx, draft).draft;
}
