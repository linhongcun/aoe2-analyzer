/**
 * 沙盘预置经典场景双轨转换与计算口径辅助（issue 1953 · Rule 4 冻结契约）。
 * 零 React 依赖，可独立单测；仅位于懒加载自定义分包内。
 */
import { buildOrders } from '../../../data/buildOrders';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { cloneHarassmentEvents } from '../../../domain/buildHarassment';
import { detectWaterDependencies } from '../../../domain/buildMapEnv';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import {
  countDraftOverrides,
  resolveCompareSlot,
  snapshotFromTemplate,
  type CompareSlotSnapshot,
} from './buildCompareSlots';
import {
  cloneCustomBuildDraft,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  type CustomBuildDraft,
  type CustomTargetAge,
  type MilestoneGoalRow,
  type ProductionGoalRow,
} from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { reconcileDraftForCivAge, type CustomPlannerDataContext } from './customBuildCatalog';
import type { PlannerContext } from './plannerAdapter';
import type {
  SandboxCalcBasis,
  SandboxPresetConversionResult,
  SandboxSideConfig,
} from './sandboxAbTypes';

export interface ClassicPresetEnvInput {
  readonly civ: string;
  readonly mapId: string | null;
  readonly tier: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly dist: number;
  readonly house: boolean;
  readonly harassmentEvents?: readonly HarassmentEvent[];
}

interface PresetConversionSpec {
  readonly targetAge: CustomTargetAge;
  readonly buildings: readonly MilestoneGoalRow[];
  readonly tcVillagers: number;
  readonly militaryProduction: readonly ProductionGoalRow[];
  readonly feudalTransition: CustomBuildDraft['feudalTransition'];
  readonly ecoTechs: readonly number[];
  readonly loom: CustomBuildDraft['loom'];
  readonly deer: 0 | 1 | 2 | 3;
  readonly caveats: readonly string[];
}

const PRESET_CONVERSION_SPECS: Readonly<Record<string, PresetConversionSpec>> = {
  'archers-19': {
    targetAge: 2,
    buildings: [{ buildingId: 87, count: 1 }],
    tcVillagers: 1,
    militaryProduction: [{ unitId: 4, buildingId: 87, count: 1 }],
    feudalTransition: null,
    ecoTechs: [202],
    loom: 'dark',
    deer: 0,
    caveats: ['经典步骤含铁匠铺、箭羽（199）与零星长矛兵补位；自由推演不含铁匠铺与箭羽（199），按封建单靶场持续出弓手目标重算分民。'],
  },
  'drush-fc': {
    targetAge: 3,
    buildings: [
      { buildingId: 87, count: 1 },
      { buildingId: 103, count: 1 },
    ],
    tcVillagers: 1,
    militaryProduction: [{ unitId: 4, buildingId: 87, count: 1 }],
    feudalTransition: { unitId: 74, buildingId: 12, buildingCount: 1, count: 3 },
    ecoTechs: [14, 202],
    loom: 'dark',
    deer: 0,
    caveats: ['经典步骤为黑暗时代出 3 民兵骚扰并配箭羽（199）；自由推演以「封建 3 民兵军事过渡」近似黑暗压制、不含箭羽，按城堡单靶场目标重算。'],
  },
  'fast-castle-boom': {
    targetAge: 3,
    buildings: [{ buildingId: 109, count: 2 }],
    tcVillagers: 3,
    militaryProduction: [],
    feudalTransition: null,
    ecoTechs: [14, 202, 203],
    loom: 'none',
    deer: 0,
    caveats: ['经典步骤按 23+2 固定配村顺序运行；自由推演以城堡 3 TC 持续产农与经济科技为目标由求解器重算最短达城路径。'],
  },
  'fast-castle-knights': {
    targetAge: 3,
    buildings: [{ buildingId: 101, count: 2 }],
    tcVillagers: 1,
    militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
    feudalTransition: null,
    ecoTechs: [14, 202],
    loom: 'none',
    deer: 0,
    caveats: ['经典步骤沿用 23+2 暴经济前半段到城转双厩；自由推演直接以城堡双马厩持续出骑士与 1 TC 产农为目标重算路径。'],
  },
  'feudal-drush-18': {
    targetAge: 2,
    buildings: [{ buildingId: 12, count: 1 }],
    tcVillagers: 1,
    militaryProduction: [{ unitId: 74, buildingId: 12, count: 1 }],
    feudalTransition: null,
    ecoTechs: [202],
    loom: 'dark',
    deer: 0,
    caveats: ['经典步骤为 18 人口前置兵营出 2 民兵压制；自由推演按封建单兵营持续出民兵目标重新求解。'],
  },
  'maa-archers-18': {
    targetAge: 2,
    buildings: [
      { buildingId: 12, count: 1 },
      { buildingId: 87, count: 1 },
      { buildingId: 103, count: 1 },
    ],
    tcVillagers: 1,
    militaryProduction: [{ unitId: 4, buildingId: 87, count: 1 }],
    feudalTransition: null,
    ecoTechs: [202],
    loom: 'dark',
    deer: 2,
    caveats: ['经典步骤含 3 民兵升级武士（Man-at-Arms）与箭羽（199）；自由推演不含武士升级与箭羽军事科技，按封建推 2 鹿单靶场出弓手目标重算。'],
  },
  'scouts-18': {
    targetAge: 2,
    buildings: [{ buildingId: 101, count: 1 }],
    tcVillagers: 1,
    militaryProduction: [{ unitId: 448, buildingId: 101, count: 1 }],
    feudalTransition: null,
    ecoTechs: [14, 202],
    loom: 'dark',
    deer: 0,
    caveats: ['经典步骤含零星长矛兵补位；自由推演按封建单马厩持续出斥候骑兵目标重新求解分民。'],
  },
};

export const WATER_PRESET_CONVERSION_MESSAGE =
  '当前自由推演求解器仅支持陆图经济，不含船坞与渔船食物求解；本场景继续以「经典步骤实算」支持文明、走距与自动造房对照。';

export function isClassicPresetConvertible(boId: string): boolean {
  const order = buildOrders.find((b) => b.id === boId);
  if (!order) return false;
  if (detectWaterDependencies(order).dependent) return false;
  return Object.hasOwn(PRESET_CONVERSION_SPECS, boId);
}

export function classicPresetToCustomDraft(
  ctx: CustomPlannerDataContext,
  boId: string,
  env: ClassicPresetEnvInput,
): SandboxPresetConversionResult {
  const order = buildOrders.find((b) => b.id === boId);
  if (!order) {
    return {
      ok: false,
      boId,
      reason: 'unknown_bo',
      messageZh: `未找到编号为「${boId}」的预置经典场景，无法转为自由推演基线。`,
    };
  }
  if (detectWaterDependencies(order).dependent) {
    return {
      ok: false,
      boId,
      reason: 'water_dependent',
      messageZh: WATER_PRESET_CONVERSION_MESSAGE,
    };
  }
  const spec = PRESET_CONVERSION_SPECS[boId];
  if (!spec) {
    return {
      ok: false,
      boId,
      reason: 'unknown_bo',
      messageZh: `预置场景「${order.name.zh}」暂未定义自由推演目标映射。`,
    };
  }

  const mapId = env.mapId ?? null;
  const tier: DistanceTier = mapId ? env.tier : 'typical';
  const herd: MapHerdPresetId = mapId && supportsMapHerdChoice(mapId) && env.herd === 'cow' ? 'cow' : 'sheep';
  const raw: CustomBuildDraft = {
    ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
    civ: env.civ || 'Generic',
    mapId,
    tier,
    herd,
    targetAge: spec.targetAge,
    buildings: spec.buildings.map((x) => ({ ...x })),
    ecoTechs: [...spec.ecoTechs],
    loom: spec.loom,
    tcVillagers: spec.tcVillagers,
    militaryProduction: spec.militaryProduction.map((x) => ({ ...x })),
    maintenance: true,
    deer: spec.deer,
    dist: Math.max(1, Math.min(10, Math.round(env.dist || 4))),
    house: env.house,
    step: null,
    overrides: {},
    market: { strategy: 'none' },
    feudalTransition: spec.feudalTransition ? { ...spec.feudalTransition } : null,
    harassmentEvents: cloneHarassmentEvents(env.harassmentEvents),
  };
  const reconciled = reconcileDraftForCivAge(ctx, raw);
  return {
    ok: true,
    draft: reconciled.draft,
    boId,
    caveats: [...spec.caveats],
    reconcileNotices: reconciled.notices,
  };
}

export function calcBasisOfSide(side: SandboxSideConfig): SandboxCalcBasis {
  if (side.kind === 'preset') {
    return { kind: 'preset_steps', labelZh: '经典步骤实算' };
  }
  const overrideCount = countDraftOverrides(side.draft.overrides);
  if (overrideCount > 0) {
    return {
      kind: 'custom_overrides',
      overrideCount,
      labelZh: `自由推演 · 含手动微调（${overrideCount} 项）`,
    };
  }
  return { kind: 'custom_solved', labelZh: '自由推演 · 引擎求解' };
}

export function cloneSandboxSide(side: SandboxSideConfig): SandboxSideConfig {
  if (side.kind === 'preset') {
    const ev = cloneHarassmentEvents(side.harassmentEvents);
    return { ...side, ...(ev.length ? { harassmentEvents: ev } : { harassmentEvents: undefined }) };
  }
  return {
    ...side,
    draft: cloneCustomBuildDraft(side.draft),
    ...(side.conversionCaveats ? { conversionCaveats: [...side.conversionCaveats] } : {}),
  };
}

export function snapshotFromSandboxSide(ctx: PlannerContext, side: SandboxSideConfig): CompareSlotSnapshot | null {
  if (side.kind === 'preset') {
    return snapshotFromTemplate(ctx, side.boId, side.civ, {
      mapId: side.mapId,
      tier: side.tier,
      dist: side.dist,
      house: side.house,
      harassmentEvents: side.harassmentEvents,
    });
  }
  return resolveCompareSlot({
    ctx,
    source: {
      kind: 'sandbox_custom',
      draft: side.draft,
      label: side.label,
      savedId: side.savedId,
    },
    currentResult: null,
    savedItems: [],
  });
}
