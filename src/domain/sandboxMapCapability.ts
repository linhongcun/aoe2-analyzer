/** 四张物理建模地图 × 四档规模（16 档）唯一能力判定矩阵、水域证据双谓词与来源分离契约（CORE-free / ECO-free / 零 React）。 */
import { MAP_CATALOG } from '../data/mapCatalog';
import { getIndexedMapAvailableSizes, getMapModelIndex } from '../data/mapModelsIndex';
import { resolveMapCalibrationLightSummary, resolveMapCalibrationSummary } from './mapCalibrationSummary';
import { hasMapHerdChoice } from './mapHerdPresets';
import type { DistanceTier, MapHerdPresetId, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from './mapModelTypes';
import { getDefaultMatchSizeForMap, isMapMatchSize, lookupMapModelSync } from './mapSpatial';

export const NOMAD_TRIAL_PUBLIC_ENABLED = true;
let nomadTrialPublicOverride: boolean | null = null;
export const isNomadTrialPublicEnabled = (): boolean => nomadTrialPublicOverride ?? NOMAD_TRIAL_PUBLIC_ENABLED;
export const setNomadTrialPublicEnabledForTest = (enabled: boolean | null): void => { nomadTrialPublicOverride = enabled; };

export type SandboxMapCapabilityKind = 'generic' | 'full_plan' | 'single_match_trial' | 'nomad_first_vil_trial' | 'reference_only' | 'unmodeled_catalog' | 'unknown_map';
export type SandboxTrialKind = 'bf_1v1' | 'nomad_1v1';
export type SandboxWaterEvidence =
  | { readonly kind: 'assumed_available' } | { readonly kind: 'none_in_rms' } | { readonly kind: 'out_of_trial_scope' }
  | { readonly kind: 'unverified_in_sample'; readonly observedCount: number; readonly totalSpawns: number; readonly reasonZh: string };

export interface SandboxMapConvertibleTarget {
  readonly targetKind: 'full_plan' | 'single_match_trial' | 'nomad_first_vil_trial';
  readonly ctaLabelZh: string; readonly detailCtaLabelZh: string; readonly dropsTierChoice: boolean;
}
export interface SandboxMapCapability {
  readonly mapId: string | null; readonly mapNameZh: string; readonly matchSize: MapMatchSize | null;
  readonly kind: SandboxMapCapabilityKind; readonly trialKind: SandboxTrialKind | null; readonly model: MapPhysicalModel | null;
  readonly sampleMatchCount: number; readonly isMultiSeedCalibrated: boolean; readonly canSolveDirectly: boolean;
  readonly gatedByReleaseHold: boolean; readonly supportsTierChoice: boolean; readonly supportsHerdChoice: boolean;
  readonly supportsFullStrategy: boolean; readonly supportsUnitDuelPk: boolean; readonly waterEvidence: SandboxWaterEvidence;
  readonly convertibleTo1v1: SandboxMapConvertibleTarget | null;
  readonly catalogMeta: { readonly id: string; readonly name: string; readonly en: string; readonly hasPhysicalModel: boolean } | null;
}
export interface SandboxMapOrigin {
  readonly mapId: string; readonly mapNameZh: string; readonly matchSize: MapMatchSize | null; readonly sizeOmitted?: boolean;
  readonly seed?: DistanceTier; readonly herd?: MapHerdPresetId; readonly role?: MapPlayerRole; readonly route?: MapSpatialRouteId;
}
export interface SandboxSelectableMapOption {
  readonly mapId: string | null; readonly shortNameZh: string; readonly subLabelZh: string;
  readonly fullNameZh: string; readonly matchSize: MapMatchSize | null; readonly previewImage: string | null;
}

const FULL_PLAN_MAP_IDS: ReadonlySet<string> = new Set(['arabia', 'arena']);
const CATALOG_MAP_BY_ID = new Map(MAP_CATALOG.maps.map((m) => [m.id, m] as const));

export function getCatalogMapMeta(mapId: string | null | undefined) {
  const id = mapId?.trim() ?? '';
  return id ? (CATALOG_MAP_BY_ID.get(id) ?? null) : null;
}

const mapOpt = (mapId: string | null, shortNameZh: string, subLabelZh: string, fullNameZh: string, matchSize: MapMatchSize | null): SandboxSelectableMapOption =>
  Object.freeze({ mapId, shortNameZh, subLabelZh, fullNameZh, matchSize, previewImage: mapId ? (CATALOG_MAP_BY_ID.get(mapId)?.preview.image ?? null) : null });

export const SANDBOX_SELECTABLE_MAPS: readonly SandboxSelectableMapOption[] = Object.freeze([
  mapOpt(null, '通用', '标准陆图', '通用标准陆图', null),
  mapOpt('arabia', '阿拉伯', '1v1 方案', '阿拉伯半岛', '1v1'),
  mapOpt('arena', '竞技场', '1v1 方案', '竞技场', '1v1'),
  mapOpt('black-forest', '黑森林', '1v1 单局', '黑森林', '1v1'),
  mapOpt('nomad', '标准游牧', '1v1 算至首民', '标准游牧', '1v1'),
]);

export function resolveSandboxWaterEvidence(model: MapPhysicalModel | null): SandboxWaterEvidence {
  if (!model) return { kind: 'assumed_available' };
  if (model.mapId === 'nomad' || (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad') return { kind: 'out_of_trial_scope' };
  if (model.topology.enclosedKind === 'forest_choke') {
    const pond = model.chokepointProfile?.homePondPresenceRatio;
    return !pond || pond.count === 0
      ? { kind: 'unverified_in_sample', observedCount: pond?.count ?? 0, totalSpawns: pond?.total ?? 2, reasonZh: '本局两家均未观察到家池。请移除依赖水域的目标或换图。' }
      : { kind: 'assumed_available' };
  }
  return model.topology.hasWater ? { kind: 'assumed_available' } : { kind: 'none_in_rms' };
}

export const shouldAutoStripWaterGoals = (cap: Pick<SandboxMapCapability, 'kind' | 'waterEvidence'>): boolean =>
  cap.kind === 'full_plan' && cap.waterEvidence.kind === 'none_in_rms';

export const canSolveWaterGoals = (cap: Pick<SandboxMapCapability, 'kind' | 'waterEvidence'>): boolean =>
  cap.kind === 'generic' && cap.waterEvidence.kind === 'assumed_available';

function convertibleTargetFor(mapId: string): SandboxMapConvertibleTarget | null {
  if (FULL_PLAN_MAP_IDS.has(mapId)) return { targetKind: 'full_plan', ctaLabelZh: '改用 1v1 生成方案', detailCtaLabelZh: '改用 1v1 生成开局方案', dropsTierChoice: false };
  if (mapId === 'black-forest') return { targetKind: 'single_match_trial', ctaLabelZh: '改用 1v1 单局试算', detailCtaLabelZh: '改用 1v1 单局试算', dropsTierChoice: true };
  if (mapId === 'nomad') return { targetKind: 'nomad_first_vil_trial', ctaLabelZh: '改用 1v1 算至首民', detailCtaLabelZh: '改用 1v1 算至首民', dropsTierChoice: false };
  return null;
}

const makeCap = (patch: Partial<SandboxMapCapability> & Pick<SandboxMapCapability, 'mapId' | 'mapNameZh' | 'matchSize' | 'kind'>): SandboxMapCapability => ({
  trialKind: null, model: null, sampleMatchCount: 0, isMultiSeedCalibrated: false, canSolveDirectly: false,
  gatedByReleaseHold: false, supportsTierChoice: false, supportsHerdChoice: false, supportsFullStrategy: false,
  supportsUnitDuelPk: false, waterEvidence: { kind: 'assumed_available' }, convertibleTo1v1: null, catalogMeta: null,
  ...patch,
});

export function resolveSandboxMapCapability(
  mapId: string | null | undefined, matchSize?: MapMatchSize | null,
  options?: { readonly nomadPublicEnabled?: boolean; readonly modelOverride?: MapPhysicalModel | null },
): SandboxMapCapability {
  const trimmed = mapId?.trim() ?? '';
  if (!trimmed) return makeCap({ mapId: null, mapNameZh: '通用标准陆图', matchSize: null, kind: 'generic', canSolveDirectly: true, supportsUnitDuelPk: true });

  const validSize = matchSize && isMapMatchSize(matchSize) ? matchSize : null;
  const item = CATALOG_MAP_BY_ID.get(trimmed);
  if (!item) return makeCap({ mapId: null, mapNameZh: trimmed, matchSize: validSize, kind: 'unknown_map' });

  const availableSizes = getIndexedMapAvailableSizes(trimmed);
  const hasPhysicalModel = availableSizes.length > 0;
  const catalogMeta = { id: item.id, name: item.name, en: item.en, hasPhysicalModel };
  const mapNameZh = item.id === 'nomad' ? '标准游牧' : item.name;
  if (!hasPhysicalModel) return makeCap({ mapId: item.id, mapNameZh, matchSize: validSize, kind: 'unmodeled_catalog', catalogMeta });

  const effectiveSize: MapMatchSize = validSize ?? getDefaultMatchSizeForMap(trimmed, availableSizes);
  const model = options?.modelOverride ?? lookupMapModelSync(trimmed, effectiveSize) ?? null;
  const idx = getMapModelIndex(trimmed, effectiveSize);
  const cal = model ? resolveMapCalibrationSummary(model) : resolveMapCalibrationLightSummary(trimmed, effectiveSize);
  const waterEvidence: SandboxWaterEvidence = model
    ? resolveSandboxWaterEvidence(model)
    : idx
      ? idx.isScatteredNomad || idx.mapId === 'nomad'
        ? { kind: 'out_of_trial_scope' }
        : idx.enclosedKind === 'forest_choke'
          ? !idx.homePondPresence || idx.homePondPresence.count === 0
            ? { kind: 'unverified_in_sample', observedCount: idx.homePondPresence?.count ?? 0, totalSpawns: idx.homePondPresence?.total ?? 2, reasonZh: '本局两家均未观察到家池。请移除依赖水域的目标或换图。' }
            : { kind: 'assumed_available' }
          : idx.hasWater
            ? { kind: 'assumed_available' }
            : { kind: 'none_in_rms' }
      : { kind: 'assumed_available' };
  const supportsHerd = model ? hasMapHerdChoice(model) : Boolean(idx?.hasHerdChoice);
  const hasModelRef = model !== null || idx !== undefined;
  const shared = {
    mapId: item.id, mapNameZh, matchSize: effectiveSize, model, catalogMeta,
    sampleMatchCount: cal?.sampleMatchCount ?? 0, isMultiSeedCalibrated: cal?.isMultiSeedCalibrated ?? false,
    waterEvidence,
  };

  if (effectiveSize !== '1v1') return makeCap({ ...shared, kind: 'reference_only', convertibleTo1v1: convertibleTargetFor(item.id) });
  if (FULL_PLAN_MAP_IDS.has(item.id)) {
    return makeCap({
      ...shared, matchSize: '1v1', kind: 'full_plan', canSolveDirectly: hasModelRef,
      supportsTierChoice: true, supportsHerdChoice: supportsHerd, supportsFullStrategy: true, supportsUnitDuelPk: true,
    });
  }
  if (item.id === 'black-forest') {
    return makeCap({
      ...shared, mapId: 'black-forest', matchSize: '1v1', kind: 'single_match_trial', trialKind: 'bf_1v1',
      canSolveDirectly: hasModelRef, supportsHerdChoice: supportsHerd,
    });
  }
  if (item.id === 'nomad') {
    const nomadEnabled = options?.nomadPublicEnabled ?? isNomadTrialPublicEnabled();
    return makeCap({
      ...shared, mapId: 'nomad', matchSize: '1v1', kind: 'nomad_first_vil_trial', trialKind: 'nomad_1v1',
      canSolveDirectly: hasModelRef && nomadEnabled, gatedByReleaseHold: !nomadEnabled, supportsTierChoice: true,
    });
  }
  return makeCap({ ...shared, kind: 'reference_only' });
}

const BADGE_LABELS: Readonly<Record<SandboxMapCapabilityKind, string>> = {
  full_plan: '1v1 开局方案', single_match_trial: '1v1 单局试算', nomad_first_vil_trial: '1v1 首民试算',
  reference_only: '本档仅查资料', unmodeled_catalog: '尚未建模', unknown_map: '未知地图', generic: '通用标准陆图',
};

export const mapCapabilityBadgeLabelZh = (cap: SandboxMapCapability): string => BADGE_LABELS[cap.kind];

export function mapDetailSandboxCtaLabelZh(cap: SandboxMapCapability): string | null {
  if (cap.kind === 'full_plan') return '带入 1v1 开局方案';
  if (cap.kind === 'single_match_trial') return '带入 1v1 单局试算';
  if (cap.kind === 'nomad_first_vil_trial') return '算至首名新训村民';
  return cap.kind === 'reference_only' && cap.convertibleTo1v1 ? cap.convertibleTo1v1.detailCtaLabelZh : null;
}
