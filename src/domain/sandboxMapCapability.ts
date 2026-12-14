/**
 * 四张物理建模地图 × 四档规模（16 档）唯一能力判定矩阵、水域证据双谓词与来源分离契约。
 * 纯领域模块：100% CORE-free、ECO-free、零 React、零 features/ 依赖。
 */
import { MAP_CATALOG } from '../data/mapCatalog';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../data/mapModels';
import { resolveMapCalibrationSummary } from './mapCalibrationSummary';
import { hasMapHerdChoice } from './mapHerdPresets';
import type { DistanceTier, MapHerdPresetId, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from './mapModelTypes';
import { getDefaultMatchSizeForMap, isMapMatchSize } from './mapSpatial';

/** 游牧 1v1 公开试算总闸（支持单行回滚；测试可通过 setter 覆盖以验证门控双态）。 */
export const NOMAD_TRIAL_PUBLIC_ENABLED = true;

let nomadTrialPublicOverride: boolean | null = null;

export function isNomadTrialPublicEnabled(): boolean {
  return nomadTrialPublicOverride ?? NOMAD_TRIAL_PUBLIC_ENABLED;
}

export function setNomadTrialPublicEnabledForTest(enabled: boolean | null): void {
  nomadTrialPublicOverride = enabled;
}

export type SandboxMapCapabilityKind =
  | 'generic'
  | 'full_plan'
  | 'single_match_trial'
  | 'nomad_first_vil_trial'
  | 'reference_only'
  | 'unmodeled_catalog'
  | 'unknown_map';

export type SandboxTrialKind = 'bf_1v1' | 'nomad_1v1';

export type SandboxWaterEvidence =
  | { readonly kind: 'assumed_available' }
  | { readonly kind: 'none_in_rms' }
  | {
      readonly kind: 'unverified_in_sample';
      readonly observedCount: number;
      readonly totalSpawns: number;
      readonly reasonZh: string;
    }
  | { readonly kind: 'out_of_trial_scope' };

export interface SandboxMapConvertibleTarget {
  readonly targetKind: 'full_plan' | 'single_match_trial' | 'nomad_first_vil_trial';
  readonly ctaLabelZh: string;
  readonly detailCtaLabelZh: string;
  readonly dropsTierChoice: boolean;
}

export interface SandboxMapCapability {
  readonly mapId: string | null;
  readonly mapNameZh: string;
  readonly matchSize: MapMatchSize | null;
  readonly kind: SandboxMapCapabilityKind;
  readonly trialKind: SandboxTrialKind | null;
  readonly model: MapPhysicalModel | null;
  readonly sampleMatchCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly canSolveDirectly: boolean;
  readonly gatedByReleaseHold: boolean;
  readonly supportsTierChoice: boolean;
  readonly supportsHerdChoice: boolean;
  readonly supportsFullStrategy: boolean;
  readonly supportsUnitDuelPk: boolean;
  readonly waterEvidence: SandboxWaterEvidence;
  readonly convertibleTo1v1: SandboxMapConvertibleTarget | null;
  readonly catalogMeta: {
    readonly id: string;
    readonly name: string;
    readonly en: string;
    readonly hasPhysicalModel: boolean;
  } | null;
}

/**
 * 只读来源上下文（仅用于显示「来自…，按…计算」和「查看/返回原资料」）。
 * 严禁参与任何求解计算，严禁在重开分享链时再次触发改用弹窗或阻断。
 */
export interface SandboxMapOrigin {
  readonly mapId: string;
  readonly mapNameZh: string;
  readonly matchSize: MapMatchSize | null;
  readonly sizeOmitted?: boolean;
  readonly seed?: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly role?: MapPlayerRole;
  readonly route?: MapSpatialRouteId;
}

export interface SandboxSelectableMapOption {
  readonly mapId: string | null;
  readonly shortNameZh: string;
  readonly subLabelZh: string;
  readonly fullNameZh: string;
  readonly matchSize: MapMatchSize | null;
  readonly previewImage: string | null;
}

const FULL_PLAN_MAP_IDS: ReadonlySet<string> = new Set(['arabia', 'arena']);

const CATALOG_MAP_BY_ID = new Map(MAP_CATALOG.maps.map((m) => [m.id, m] as const));

export function getCatalogMapMeta(mapId: string | null | undefined) {
  const id = mapId?.trim() ?? '';
  if (!id) return null;
  return CATALOG_MAP_BY_ID.get(id) ?? null;
}

export const SANDBOX_SELECTABLE_MAPS: readonly SandboxSelectableMapOption[] = Object.freeze([
  Object.freeze({
    mapId: null,
    shortNameZh: '通用',
    subLabelZh: '标准陆图',
    fullNameZh: '通用标准陆图',
    matchSize: null,
    previewImage: null,
  }),
  Object.freeze({
    mapId: 'arabia',
    shortNameZh: '阿拉伯',
    subLabelZh: '1v1 方案',
    fullNameZh: '阿拉伯半岛',
    matchSize: '1v1',
    previewImage: CATALOG_MAP_BY_ID.get('arabia')?.preview.image ?? null,
  }),
  Object.freeze({
    mapId: 'arena',
    shortNameZh: '竞技场',
    subLabelZh: '1v1 方案',
    fullNameZh: '竞技场',
    matchSize: '1v1',
    previewImage: CATALOG_MAP_BY_ID.get('arena')?.preview.image ?? null,
  }),
  Object.freeze({
    mapId: 'black-forest',
    shortNameZh: '黑森林',
    subLabelZh: '1v1 单局',
    fullNameZh: '黑森林',
    matchSize: '1v1',
    previewImage: CATALOG_MAP_BY_ID.get('black-forest')?.preview.image ?? null,
  }),
  Object.freeze({
    mapId: 'nomad',
    shortNameZh: '标准游牧',
    subLabelZh: '1v1 首民',
    fullNameZh: '标准游牧',
    matchSize: '1v1',
    previewImage: CATALOG_MAP_BY_ID.get('nomad')?.preview.image ?? null,
  }),
]);

export function resolveSandboxWaterEvidence(model: MapPhysicalModel | null): SandboxWaterEvidence {
  if (!model) return { kind: 'assumed_available' };
  const isNomad = model.mapId === 'nomad' || (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  if (isNomad) return { kind: 'out_of_trial_scope' };
  if (model.topology.enclosedKind === 'forest_choke') {
    const pondRatio = model.chokepointProfile?.homePondPresenceRatio;
    if (!pondRatio || pondRatio.count === 0) {
      return {
        kind: 'unverified_in_sample',
        observedCount: pondRatio?.count ?? 0,
        totalSpawns: pondRatio?.total ?? 2,
        reasonZh: '本局两家均未观察到家池。请移除依赖水域的目标或换图。',
      };
    }
    return { kind: 'assumed_available' };
  }
  if (!model.topology.hasWater) return { kind: 'none_in_rms' };
  return { kind: 'assumed_available' };
}

/** 仅阿拉伯 / 竞技场 1v1（RMS 明确无水体）允许目录隐藏与解码/换图静默清理水域目标。 */
export const shouldAutoStripWaterGoals = (cap: Pick<SandboxMapCapability, 'kind' | 'waterEvidence'>): boolean =>
  cap.kind === 'full_plan' && cap.waterEvidence.kind === 'none_in_rms';

/** 仅通用标准陆图允许直接求解船坞/海港/渔船目标。 */
export const canSolveWaterGoals = (cap: Pick<SandboxMapCapability, 'kind' | 'waterEvidence'>): boolean =>
  cap.kind === 'generic' && cap.waterEvidence.kind === 'assumed_available';

function displayMapNameFor(mapId: string, fallback: string): string {
  if (mapId === 'nomad') return '标准游牧';
  return fallback;
}

function convertibleTargetFor(mapId: string): SandboxMapConvertibleTarget | null {
  if (FULL_PLAN_MAP_IDS.has(mapId)) {
    return {
      targetKind: 'full_plan',
      ctaLabelZh: '改用 1v1 生成方案',
      detailCtaLabelZh: '改用 1v1 生成开局方案',
      dropsTierChoice: false,
    };
  }
  if (mapId === 'black-forest') {
    return {
      targetKind: 'single_match_trial',
      ctaLabelZh: '改用 1v1 单局试算',
      detailCtaLabelZh: '改用 1v1 单局试算',
      dropsTierChoice: true,
    };
  }
  if (mapId === 'nomad') {
    return {
      targetKind: 'nomad_first_vil_trial',
      ctaLabelZh: '改用 1v1 算至首民',
      detailCtaLabelZh: '改用 1v1 算至首民',
      dropsTierChoice: false,
    };
  }
  return null;
}

export function resolveSandboxMapCapability(
  mapId: string | null | undefined,
  matchSize?: MapMatchSize | null,
  options?: {
    readonly nomadPublicEnabled?: boolean;
    readonly modelOverride?: MapPhysicalModel | null;
  },
): SandboxMapCapability {
  const trimmed = mapId?.trim() ?? '';
  if (!trimmed) {
    return {
      mapId: null,
      mapNameZh: '通用标准陆图',
      matchSize: null,
      kind: 'generic',
      trialKind: null,
      model: null,
      sampleMatchCount: 0,
      isMultiSeedCalibrated: false,
      canSolveDirectly: true,
      gatedByReleaseHold: false,
      supportsTierChoice: false,
      supportsHerdChoice: false,
      supportsFullStrategy: false,
      supportsUnitDuelPk: true,
      waterEvidence: { kind: 'assumed_available' },
      convertibleTo1v1: null,
      catalogMeta: null,
    };
  }

  const catalogItem = CATALOG_MAP_BY_ID.get(trimmed);
  if (!catalogItem) {
    return {
      mapId: null,
      mapNameZh: trimmed,
      matchSize: matchSize && isMapMatchSize(matchSize) ? matchSize : null,
      kind: 'unknown_map',
      trialKind: null,
      model: null,
      sampleMatchCount: 0,
      isMultiSeedCalibrated: false,
      canSolveDirectly: false,
      gatedByReleaseHold: false,
      supportsTierChoice: false,
      supportsHerdChoice: false,
      supportsFullStrategy: false,
      supportsUnitDuelPk: false,
      waterEvidence: { kind: 'assumed_available' },
      convertibleTo1v1: null,
      catalogMeta: null,
    };
  }

  const availableSizes = getMapAvailableMatchSizes(trimmed);
  const hasPhysicalModel = availableSizes.length > 0;
  const catalogMeta = {
    id: catalogItem.id,
    name: catalogItem.name,
    en: catalogItem.en,
    hasPhysicalModel,
  };
  const mapNameZh = displayMapNameFor(catalogItem.id, catalogItem.name);

  if (!hasPhysicalModel) {
    return {
      mapId: catalogItem.id,
      mapNameZh,
      matchSize: matchSize && isMapMatchSize(matchSize) ? matchSize : null,
      kind: 'unmodeled_catalog',
      trialKind: null,
      model: null,
      sampleMatchCount: 0,
      isMultiSeedCalibrated: false,
      canSolveDirectly: false,
      gatedByReleaseHold: false,
      supportsTierChoice: false,
      supportsHerdChoice: false,
      supportsFullStrategy: false,
      supportsUnitDuelPk: false,
      waterEvidence: { kind: 'assumed_available' },
      convertibleTo1v1: null,
      catalogMeta,
    };
  }

  const effectiveSize: MapMatchSize =
    matchSize && isMapMatchSize(matchSize) ? matchSize : getDefaultMatchSizeForMap(trimmed, availableSizes);
  const model = options?.modelOverride ?? getMapPhysicalModel(trimmed, effectiveSize) ?? null;
  const cal = model ? resolveMapCalibrationSummary(model) : null;
  const sampleMatchCount = cal?.sampleMatchCount ?? 0;
  const isMultiSeedCalibrated = cal?.isMultiSeedCalibrated ?? false;
  const waterEvidence = resolveSandboxWaterEvidence(model);

  if (effectiveSize !== '1v1') {
    return {
      mapId: catalogItem.id,
      mapNameZh,
      matchSize: effectiveSize,
      kind: 'reference_only',
      trialKind: null,
      model,
      sampleMatchCount,
      isMultiSeedCalibrated,
      canSolveDirectly: false,
      gatedByReleaseHold: false,
      supportsTierChoice: false,
      supportsHerdChoice: false,
      supportsFullStrategy: false,
      supportsUnitDuelPk: false,
      waterEvidence,
      convertibleTo1v1: convertibleTargetFor(catalogItem.id),
      catalogMeta,
    };
  }

  if (FULL_PLAN_MAP_IDS.has(catalogItem.id)) {
    return {
      mapId: catalogItem.id,
      mapNameZh,
      matchSize: '1v1',
      kind: 'full_plan',
      trialKind: null,
      model,
      sampleMatchCount,
      isMultiSeedCalibrated,
      canSolveDirectly: model !== null,
      gatedByReleaseHold: false,
      supportsTierChoice: true,
      supportsHerdChoice: hasMapHerdChoice(model),
      supportsFullStrategy: true,
      supportsUnitDuelPk: true,
      waterEvidence,
      convertibleTo1v1: null,
      catalogMeta,
    };
  }

  if (catalogItem.id === 'black-forest') {
    return {
      mapId: 'black-forest',
      mapNameZh,
      matchSize: '1v1',
      kind: 'single_match_trial',
      trialKind: 'bf_1v1',
      model,
      sampleMatchCount,
      isMultiSeedCalibrated,
      canSolveDirectly: model !== null,
      gatedByReleaseHold: false,
      supportsTierChoice: false,
      supportsHerdChoice: hasMapHerdChoice(model),
      supportsFullStrategy: false,
      supportsUnitDuelPk: false,
      waterEvidence,
      convertibleTo1v1: null,
      catalogMeta,
    };
  }

  if (catalogItem.id === 'nomad') {
    const nomadEnabled = options?.nomadPublicEnabled ?? isNomadTrialPublicEnabled();
    return {
      mapId: 'nomad',
      mapNameZh,
      matchSize: '1v1',
      kind: 'nomad_first_vil_trial',
      trialKind: 'nomad_1v1',
      model,
      sampleMatchCount,
      isMultiSeedCalibrated,
      canSolveDirectly: model !== null && nomadEnabled,
      gatedByReleaseHold: !nomadEnabled,
      supportsTierChoice: true,
      supportsHerdChoice: false,
      supportsFullStrategy: false,
      supportsUnitDuelPk: false,
      waterEvidence,
      convertibleTo1v1: null,
      catalogMeta,
    };
  }

  return {
    mapId: catalogItem.id,
    mapNameZh,
    matchSize: effectiveSize,
    kind: 'reference_only',
    trialKind: null,
    model,
    sampleMatchCount,
    isMultiSeedCalibrated,
    canSolveDirectly: false,
    gatedByReleaseHold: false,
    supportsTierChoice: false,
    supportsHerdChoice: false,
    supportsFullStrategy: false,
    supportsUnitDuelPk: false,
    waterEvidence,
    convertibleTo1v1: null,
    catalogMeta,
  };
}

export function mapCapabilityBadgeLabelZh(cap: SandboxMapCapability): string {
  switch (cap.kind) {
    case 'full_plan':
      return '1v1 开局方案';
    case 'single_match_trial':
      return '1v1 单局试算';
    case 'nomad_first_vil_trial':
      return '1v1 首民试算';
    case 'reference_only':
      return '本档仅查资料';
    case 'unmodeled_catalog':
      return '尚未建模';
    case 'unknown_map':
      return '未知地图';
    default:
      return '通用标准陆图';
  }
}

export function mapDetailSandboxCtaLabelZh(cap: SandboxMapCapability): string | null {
  if (cap.kind === 'full_plan') return '带入 1v1 开局方案';
  if (cap.kind === 'single_match_trial') return '带入 1v1 单局试算';
  if (cap.kind === 'nomad_first_vil_trial') return '算至首名新训村民';
  if (cap.kind === 'reference_only' && cap.convertibleTo1v1) return cap.convertibleTo1v1.detailCtaLabelZh;
  return null;
}
