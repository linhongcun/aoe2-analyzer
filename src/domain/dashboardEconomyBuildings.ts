/** 经济看板板块 C 静态核心通道：建筑石料与耐久杠杆；不依赖施工数据分包。 */
import { civs } from '../data';
import { buildingAge } from './availabilityAge';
import { simulateBuilding } from './buildingSim';
import { discountedCost } from './costDiscount';
import type { EconomyContext } from './dashboardEconomyTypes';
import { formatHp } from './hpFormat';
import { makeSimContext } from './simulator';

export type { EconomyContext };

/** 建筑模拟器直达链接严格只含四个自有键，绝不带 team。 */
export const buildBuildingSimHref = (buildingId: number, civ: string, age: number, techs: readonly number[]): string =>
  `/building/${buildingId}?${new URLSearchParams({ tab: 'sim', civ, age: String(age), techs: techs.join(',') }).toString()}`;

export interface BuildingStoneRow {
  readonly civ: string;
  readonly civZh: string;
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly age: number;
  readonly baseStone: number;
  readonly effectiveStone: number;
  readonly exactStone: number;
  readonly label: string;
  readonly nominalText: string;
  readonly simHref: string;
}
export interface BuildingDurabilityRow {
  readonly civ: string;
  readonly civZh: string;
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly baseHp: number;
  readonly hp: number;
  readonly hpDisplay: string;
  readonly simHref: string;
}

export function computeBuildingStoneDiscounts(ctx: EconomyContext): BuildingStoneRow[] {
  const rows: BuildingStoneRow[] = [],
    seen = new Set<string>();
  for (const civ of civs) {
    for (const building of ctx.core.buildings) {
      const base = Number(building.cost.Stone ?? 0);
      if (!building.civs.includes(civ.en) || !base) continue;
      for (const age of [2, 3, 4] as const) {
        if (buildingAge(building, civ.en, ctx.trees) > age) continue;
        const discount = discountedCost(building, civ.en, age);
        const effective = Number(discount.cost.Stone ?? 0);
        if (effective >= base) continue;
        const key = `${civ.en}|${building.id}|${effective}|${discount.applied.map((i) => i.idx).join('+')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          civ: civ.en,
          civZh: civ.zh,
          buildingId: building.id,
          buildingZh: building.zh,
          age,
          baseStone: base,
          effectiveStone: effective,
          exactStone: Number(discount.exact.Stone ?? effective),
          label: discount.applied.map((i) => i.label).join(' + '),
          nominalText: discount.applied.map((i) => i.text).join('；'),
          simHref: buildBuildingSimHref(building.id, civ.en, age, []),
        });
      }
    }
  }
  return rows.sort((a, b) => a.civ.localeCompare(b.civ) || a.buildingId - b.buildingId || a.age - b.age);
}

export function computeBuildingDurability(ctx: EconomyContext): BuildingDurabilityRow[] {
  const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
  const rows: BuildingDurabilityRow[] = [];
  for (const buildingId of [109, 82] as const) {
    const building = ctx.core.buildingById[buildingId];
    if (!building) continue;
    for (const civ of civs) {
      if (!building.civs.includes(civ.en)) continue;
      const simulated = simulateBuilding(simCtx, building, civ.en, 3, new Set());
      if (simulated.hp === building.hp) continue;
      rows.push({
        civ: civ.en,
        civZh: civ.zh,
        buildingId,
        buildingZh: building.zh,
        baseHp: building.hp,
        hp: simulated.hp,
        hpDisplay: formatHp(simulated.hp),
        simHref: buildBuildingSimHref(buildingId, civ.en, 3, []),
      });
    }
  }
  return rows.sort((a, b) => a.buildingId - b.buildingId || b.hp - a.hp || a.civ.localeCompare(b.civ));
}
