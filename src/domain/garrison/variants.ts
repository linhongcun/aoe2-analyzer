/**
 * Issue 1547: 驻军候选单位规范化映射、双建筑留驻权限合并与同源牲畜皮肤去重。
 *
 * - 4 对条件训练跨建筑变体直接复用 CONDITIONAL_TRAINING_FAMILIES（哥特 41/759、555/761；匈奴 755/886、757/887），
 *   严禁合并 catalogProduction，继续由 16（无政府）/ 483（掠夺者）的 relocatedProduction 门控。
 * - 7 对无条件双建筑变体（保加利亚 1225/1254、1227/1255；西西里 93/1786、358/1787、359/1788、1658/1660、1659/1661）
 *   在对应主 ID 可用时代合并至主 ID，并在判定 catalogProduction 时纳入其配对次要 ID 的建筑 produces 记录。
 * - 可放牧牲畜按相同 (zh, food, firepower, sizeClass) 分组，仅保留每组最小 ID 作为规范代表。
 */
import { CONDITIONAL_TRAINING_FAMILIES } from '../trainingUnlocks';
import { GENERAL_GARRISON_DATA, type GeneralGarrisonData } from './types';

/** 无条件双建筑跨建筑同名单位对：[规范主 ID, 次要建筑变体 ID]。 */
const DUAL_BUILDING_GARRISON_PAIRS: readonly (readonly [primary: number, secondary: number])[] = [
  [1225, 1254], // 保加利亚骑兵：城堡 82 / 营垒 1251
  [1227, 1255], // 精锐保加利亚骑兵：城堡 82 / 营垒 1251
  [93, 1786], // 长矛兵：兵营 12 / 城楼 1665
  [358, 1787], // 长枪兵：兵营 12 / 城楼 1665
  [359, 1788], // 长戟兵：兵营 12 / 城楼 1665
  [1658, 1660], // 萨金特卫兵：城堡 82（age=3）/ 城楼 1665（age=2）
  [1659, 1661], // 精锐萨金特卫兵：城堡 82 / 城楼 1665
] as const;

const secondaryToPrimary = new Map<number, number>();
for (const { pairs } of CONDITIONAL_TRAINING_FAMILIES) {
  for (const [primary, secondary] of pairs) secondaryToPrimary.set(secondary, primary);
}
for (const [primary, secondary] of DUAL_BUILDING_GARRISON_PAIRS) {
  secondaryToPrimary.set(secondary, primary);
}

/** 全部 11 个跨建筑次要变体 ID -> 对应规范主 ID 映射。 */
export const SECONDARY_GARRISON_PRIMARY: ReadonlyMap<number, number> = secondaryToPrimary;

const dualBuildingSecondaries = new Map<number, number[]>();
for (const [primary, secondary] of DUAL_BUILDING_GARRISON_PAIRS) {
  const list = dualBuildingSecondaries.get(primary) ?? [];
  list.push(secondary);
  dualBuildingSecondaries.set(primary, list);
}

/**
 * 判定建筑 catalogSources 是否生产 productionId；
 * 仅对 7 对无条件双建筑主 ID 额外合并其配对次要 ID 的 produces 归属（保加利亚 1251、西西里 1665）。
 */
export function hasMergedCatalogProduction(catalogSources: readonly number[], data: GeneralGarrisonData, productionId: number): boolean {
  const paired = dualBuildingSecondaries.get(productionId);
  return catalogSources.some((sourceId) => {
    const produces = data.buildings[sourceId]?.produces;
    if (!produces) return false;
    return produces.includes(productionId) || (paired !== undefined && paired.some((secondaryId) => produces.includes(secondaryId)));
  });
}

function buildSuppressedHerdableIds(data: GeneralGarrisonData): ReadonlySet<number> {
  const seenKeys = new Set<string>();
  const suppressed = new Set<number>();
  for (const id of [...data.herdableIds].sort((a, b) => a - b)) {
    const unit = data.units[id];
    if (!unit) continue;
    const key = `${unit.zh}\0${unit.food}\0${unit.firepower}\0${unit.sizeClass}`;
    if (seenKeys.has(key)) suppressed.add(id);
    else seenKeys.add(key);
  }
  return suppressed;
}

let defaultSuppressedHerdables: ReadonlySet<number> | null = null;

/** 返回同源牲畜中除每组最小代表 ID 以外的非代表皮肤 ID 集合。 */
export const suppressedHerdableIds = (data: GeneralGarrisonData): ReadonlySet<number> =>
  data === GENERAL_GARRISON_DATA || (data.herdableIds === GENERAL_GARRISON_DATA.herdableIds && data.units === GENERAL_GARRISON_DATA.units)
    ? (defaultSuppressedHerdables ??= buildSuppressedHerdableIds(GENERAL_GARRISON_DATA))
    : buildSuppressedHerdableIds(data);
