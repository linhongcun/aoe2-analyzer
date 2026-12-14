/** 沙盘标准开局只读起点：直接复用模拟初始化的文明机制与地图标准 TC 资产。 */
import { ECO } from '../../../data/eco';
import { civByEn, type Core } from '../../../data';
import type { EcoData, Stock } from '../../../domain/buildSim';
import { BUILD_MAP_TIER_LABELS, getSandboxMapPhysicalModel } from '../../../domain/buildMapEnv';
import { civMechanism, mechanismContext } from '../../../domain/buildSimMechanisms';
import { simScope } from '../../../domain/buildSimCoverage';
import { resolveMapStartingAssets } from '../../../domain/mapModel';
import type { Trees } from '../../../domain/types';
import type { CustomBuildDraft } from './customBuildCodec';

const BASE_STOCK: Stock = { food: 200, wood: 200, gold: 100, stone: 200 };
const STANDARD_MODEL_IDS = ['arabia', 'arena'] as const;

export interface SandboxStartState {
  villagers: number;
  villagerUnitId: number;
  scoutUnitId: number | null;
  scoutCount: number;
  townCenterBuildingId: number;
  townCenterCount: number;
  extraBuildings: { buildingId: number; count: number }[];
  stock: Stock;
}

function standardTcModel(mapId: string | null) {
  const selected = getSandboxMapPhysicalModel(mapId);
  if (selected) return selected;
  for (const id of STANDARD_MODEL_IDS) {
    const model = getSandboxMapPhysicalModel(id);
    if (model) return model;
  }
  return null;
}

export function sandboxContextLabel(draft: Pick<CustomBuildDraft, 'civ' | 'mapId' | 'tier'>): string {
  const mapModel = getSandboxMapPhysicalModel(draft.mapId);
  const mapLabel = mapModel ? `${mapModel.name} · ${BUILD_MAP_TIER_LABELS[draft.tier]}` : '通用地图';
  return `${civByEn(draft.civ)?.zh ?? '通用文明'} · ${mapLabel}`;
}

/** 解析标准 TC 开局；通用地图只借用标准 1v1 TC 资产壳，文明加成仍按黑暗时代初始化规则计算。 */
export function resolveSandboxStartState(civ: string, mapId: string | null, core: Pick<Core, 'unitById' | 'buildingById'>, trees: Trees): SandboxStartState {
  const model = standardTcModel(mapId);
  const mechanismCtx = mechanismContext(ECO as unknown as EcoData, civ);
  const extras = new Map<number, number>();
  for (const id of civMechanism(civ).startingBuildings?.(mechanismCtx) ?? []) extras.set(id, (extras.get(id) ?? 0) + 1);
  if (!model) {
    return {
      villagers: civMechanism(civ).startingVillagers?.(simScope(ECO as unknown as EcoData, [], civ)) ?? 3,
      villagerUnitId: 83,
      scoutUnitId: core.unitById[448] ? 448 : null,
      scoutCount: 1,
      townCenterBuildingId: 109,
      townCenterCount: 1,
      extraBuildings: [...extras.entries()].map(([buildingId, count]) => ({ buildingId, count })),
      stock: { ...BASE_STOCK },
    };
  }
  const assets = resolveMapStartingAssets(model, civ, { core, trees });
  return {
    villagers: assets.startingVillagers,
    villagerUnitId: assets.villagerUnitId,
    scoutUnitId: assets.startingScoutUnitId,
    scoutCount: assets.startingScoutUnitId === null ? 0 : assets.scoutCount,
    townCenterBuildingId: assets.townCenterBuildingId,
    townCenterCount: assets.townCenterCount,
    extraBuildings: [...extras.entries()].map(([buildingId, count]) => ({ buildingId, count })),
    stock: {
      food: BASE_STOCK.food + assets.startingResourceDeltas.food,
      wood: BASE_STOCK.wood + assets.startingResourceDeltas.wood,
      gold: BASE_STOCK.gold + assets.startingResourceDeltas.gold,
      stone: BASE_STOCK.stone + assets.startingResourceDeltas.stone,
    },
  };
}
