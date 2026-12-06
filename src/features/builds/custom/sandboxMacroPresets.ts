/**
 * 沙盘中前期多 TC 纵深一键宏观 A/B 对照预设（2 组，经 reconcileDraftForCivAge 规范化并实算驱动，issue 1955）。
 */
import { reconcileDraftForCivAge, type CustomPlannerDataContext } from './customBuildCatalog';
import { cloneCustomBuildDraft, DEFAULT_CUSTOM_BUILD_DRAFT, type CustomBuildDraft } from './customBuildCodec';
import type { SandboxAbState } from './sandboxAbTypes';

export interface SandboxMacroPreset {
  readonly id: 'castle-1tc-knights-vs-3tc-boom' | 'cumans-feudal-2tc-vs-1tc-scouts';
  readonly title: string;
  readonly sub: string;
  readonly badge: string;
  readonly horizonMin: number;
  readonly sideA: Partial<CustomBuildDraft>;
  readonly sideB: Partial<CustomBuildDraft>;
}

export const SANDBOX_MACRO_PRESETS: readonly SandboxMacroPreset[] = [
  {
    id: 'castle-1tc-knights-vs-3tc-boom',
    title: '城堡 1TC 双厩出兵进攻 vs 3TC 爆经济',
    sub: '法兰克 · 城堡 1TC 双马厩骑士 对照 3TC 爆农 · 观察至 25:00',
    badge: '至 25:00',
    horizonMin: 25,
    sideA: {
      civ: 'Franks',
      targetAge: 3,
      buildings: [{ buildingId: 101, count: 2 }],
      tcVillagers: 1,
      militaryProduction: [{ unitId: 38, buildingId: 101, count: 2 }],
      ecoTechs: [14, 202],
      loom: 'dark',
      horizonMin: 25,
    },
    sideB: {
      civ: 'Franks',
      targetAge: 3,
      buildings: [{ buildingId: 109, count: 2 }],
      tcVillagers: 3,
      militaryProduction: [],
      ecoTechs: [14, 202],
      loom: 'dark',
      horizonMin: 25,
    },
  },
  {
    id: 'cumans-feudal-2tc-vs-1tc-scouts',
    title: '库曼封建 2TC 扩张 vs 1TC 封建快攻',
    sub: '库曼 · 封建 1TC 单马厩斥候 对照 封建双 TC 扩张 · 观察至 20:00',
    badge: '至 20:00',
    horizonMin: 20,
    sideA: {
      civ: 'Cumans',
      targetAge: 2,
      buildings: [{ buildingId: 101, count: 1 }],
      tcVillagers: 1,
      militaryProduction: [{ unitId: 448, buildingId: 101, count: 1 }],
      ecoTechs: [14, 202],
      loom: 'dark',
      horizonMin: 20,
    },
    sideB: {
      civ: 'Cumans',
      targetAge: 2,
      buildings: [{ buildingId: 109, count: 1 }],
      tcVillagers: 2,
      militaryProduction: [],
      ecoTechs: [14, 202],
      loom: 'dark',
      horizonMin: 20,
    },
  },
];

function buildDraftFromPatch(ctx: CustomPlannerDataContext, patch: Partial<CustomBuildDraft>): CustomBuildDraft {
  const base = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
  const merged: CustomBuildDraft = {
    ...base,
    ...patch,
    buildings: (patch.buildings ?? base.buildings).map((x) => ({ ...x })),
    ecoTechs: [...(patch.ecoTechs ?? base.ecoTechs)],
    militaryProduction: (patch.militaryProduction ?? base.militaryProduction).map((x) => ({ ...x })),
    overrides: {},
    market: { strategy: 'none' },
    feudalTransition: null,
    harassmentEvents: [],
    step: null,
  };
  return reconcileDraftForCivAge(ctx, merged).draft;
}

/** 根据宏观纵深预设 ID 构造规范化的 A/B 状态对象。 */
export function buildMacroPresetAbState(
  ctx: CustomPlannerDataContext,
  presetId: SandboxMacroPreset['id'],
  preservedFutureParams: readonly (readonly [string, string])[] = [],
  unknownParams: readonly (readonly [string, string])[] = [],
): SandboxAbState | null {
  const preset = SANDBOX_MACRO_PRESETS.find((p) => p.id === presetId);
  if (!preset) return null;
  const draftA = buildDraftFromPatch(ctx, preset.sideA);
  const draftB = buildDraftFromPatch(ctx, preset.sideB);
  return {
    sideA: { kind: 'custom', draft: draftA },
    sideB: { kind: 'custom', draft: draftB },
    lastChangedKey: null,
    preservedFutureParams,
    unknownParams,
  };
}
