import type { Building } from './types';

// RegionalBuilding nodes in the pinned DE 188329 source (including Khitan Pasture).
// https://github.com/SiegeEngineers/aoe2techtree/tree/e56728e76b7d08301fba7b18d5f16bc8554c109a/data/trees
// The building export omits node_type; recheck this identity set when updating DE.
const REGIONAL_BUILDING_IDS = new Set([1754, 1806, 1808, 1889, 2556]);
// UniqueBuilding nodes in the same pinned source; separate from regional identity.
const UNIQUE_BUILDING_IDS = new Set([1021, 1189, 1251, 1665, 1734]);

/** 区域建筑的只读查询；归属始终使用当前目录，不按文明数量推断类别。 */
export function regionalBuildings<T extends Pick<Building, 'id' | 'civs'>>(civ: string, buildings: readonly T[]): T[] {
  return buildings.filter((b) => REGIONAL_BUILDING_IDS.has(b.id) && b.civs.includes(civ));
}

/** 独特建筑的只读查询；类别按来源识别，归属读取当前目录。 */
export function uniqueBuildings<T extends Pick<Building, 'id' | 'civs'>>(civ: string, buildings: readonly T[]): T[] {
  return buildings.filter((b) => UNIQUE_BUILDING_IDS.has(b.id) && b.civs.includes(civ));
}

/** 提取建筑说明完整第一段（保留首段全部句子，去掉「升级：…」后续段，绝不按句号截断）。 */
export function buildingFirstParagraph(desc: string): string {
  return desc.split('\n')[0]?.trim() ?? '';
}

/** 建筑身份只认官方名单，不按文明数量推断。 */
export function buildingMark(id: number): 'unique' | 'regional' | null {
  if (UNIQUE_BUILDING_IDS.has(id)) return 'unique';
  if (REGIONAL_BUILDING_IDS.has(id)) return 'regional';
  return null;
}
