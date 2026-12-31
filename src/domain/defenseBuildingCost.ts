/**
 * 防御建筑含罗斯堡垒（Tech 455 / Detinets）折后造价单源纯函数（issue 2749）。
 * 仅依赖 unitCost（domain-effects）与 frontlineRoute 常量（production-core），严禁导入 frontlineBuildings / productionCatalog / CORE。
 */
import { DETINETS_BUILDING_ID_SET, DETINETS_TECH_ID } from './frontlineRoute';
import type { Building, Cost, Tech } from './types';
import { unitCost, type UnitCostTech } from './unitCost';

export function defenseBuildingUnitCost(
  building: Pick<Building, 'id' | 'cost'>,
  civ: string,
  age: number,
  detinetsActive: boolean,
  techById: Readonly<Record<number, Pick<Tech, 'id' | 'en' | 'zh'>>>,
): Cost {
  const techs: UnitCostTech[] = [];
  if (detinetsActive && civ === 'Slavs' && age >= 3 && DETINETS_BUILDING_ID_SET.has(building.id)) {
    const t455 = techById[DETINETS_TECH_ID];
    if (t455) techs.push({ id: t455.id, en: t455.en, zh: t455.zh });
  }
  return unitCost({ id: building.id, cost: building.cost }, civ, age, techs).cost;
}
