/** issue 1796 板块 C 静态核心通道：建筑石料与耐久杠杆；不依赖施工数据分包。 */
import { civs } from '../data';
import type { Trees } from './types';
import type { Core } from '../data/core';
import { discountedCost } from './costDiscount';
import { buildingAge } from './availabilityAge';
import { simulateBuilding } from './buildingSim';
import { makeSimContext } from './simulator';
import { formatHp } from './hpFormat';

export interface EconomyContext {
  readonly core: Core;
  readonly trees: Trees;
}

/** 建筑模拟器直达链接严格只含四个自有键，绝不带 team。 */
export function buildBuildingSimHref(buildingId: number, civ: string, age: number, techs: readonly number[]): string {
  const query = new URLSearchParams();
  query.set('tab', 'sim');
  query.set('civ', civ);
  query.set('age', String(age));
  query.set('techs', techs.join(','));
  return `/building/${buildingId}?${query.toString()}`;
}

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

export function computeBuildingStoneDiscounts(ctx: EconomyContext): BuildingStoneRow[] {
  const rows: BuildingStoneRow[] = [];
  const seen = new Set<string>();
  for (const civ of civs) {
    for (const building of ctx.core.buildings) {
      if (!building.civs.includes(civ.en) || !(building.cost.Stone ?? 0)) continue;
      for (const age of [2, 3, 4] as const) {
        if (buildingAge(building, civ.en, ctx.trees) > age) continue;
        const discount = discountedCost(building, civ.en, age);
        const effective = Number(discount.cost.Stone ?? 0);
        const base = Number(building.cost.Stone ?? 0);
        if (effective >= base) continue;
        const key = `${civ.en}|${building.id}|${effective}|${discount.applied.map((item) => item.idx).join('+')}`;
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
          label: discount.applied.map((item) => item.label).join(' + '),
          nominalText: discount.applied.map((item) => item.text).join('；'),
          simHref: buildBuildingSimHref(building.id, civ.en, age, []),
        });
      }
    }
  }
  return rows.sort((a, b) => a.civ.localeCompare(b.civ) || a.buildingId - b.buildingId || a.age - b.age);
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
