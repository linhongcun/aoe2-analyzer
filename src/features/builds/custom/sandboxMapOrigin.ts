/**
 * 沙盘只读来源（src_*）解析、地图参数编码、来源文案与返回原地图资料链接。
 * 零 features/maps 导入：回程链接统一消费纯领域 src/domain/mapDetailHref.ts。
 */
import { getMapModelIndex } from '../../../data/mapModelsIndex';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import { buildReturnToMapDetailHref, normalizeCanonicalMapRouteId } from '../../../domain/mapDetailHref';
import { isMapHerdPresetId } from '../../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId, MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import {
  defaultRoleForMatchSize,
  defaultRoleForModel,
  isMapMatchSize,
  lookupMapModelSync,
  normalizeRoleForMatchSize,
  normalizeRoleForModel,
} from '../../../domain/mapSpatial';
import { getCatalogMapMeta, resolveSandboxMapCapability, type SandboxMapCapability, type SandboxMapOrigin, type SandboxTrialKind } from '../../../domain/sandboxMapCapability';
import { setIfNotDefault } from '../../../shared/utils/queryCodec';

export const SANDBOX_MAP_QUERY_KEYS = Object.freeze([
  'size',
  'trial',
  'src_map',
  'src_size',
  'src_seed',
  'src_herd',
  'src_role',
  'src_route',
  'role',
  'route',
] as const);

export type SandboxMapRequestErrorKind =
  | 'unsupported_version'
  | 'duplicate_param'
  | 'missing_map_for_size'
  | 'unknown_map'
  | 'unmodeled_catalog'
  | 'invalid_size'
  | 'legacy_trial_link'
  | 'team_size_reference_only'
  | 'bf_tier_not_supported'
  | 'incompatible_map_params';

export interface SandboxMapRequestError {
  readonly kind: SandboxMapRequestErrorKind;
  readonly headlineZh: string;
  readonly requestLabelZh: string | null;
  readonly detailZh: string;
  readonly rawMap: string | null;
  readonly rawSize: string | null;
  readonly returnHref: string | null;
  readonly canConvertTo1v1: boolean;
  readonly convertTargetMapId: string | null;
  readonly convertCtaLabelZh: string | null;
  readonly convertDropsTier: boolean;
  readonly canStripHerdForNomad?: boolean;
  readonly canUseBfSingleValue?: boolean;
}

export interface ResolvedSandboxMapRequest {
  readonly mapId: string | null;
  readonly matchSize: MapMatchSize | null;
  readonly tier: DistanceTier;
  readonly trialKind: SandboxTrialKind | null;
  readonly capability: SandboxMapCapability;
  /** 仅当能力校验无阻断且为已支持 1v1 地图时非空；多人档/旧链/错链一律为 null，防止提前预支游牧补给 */
  readonly openingEffectiveMapId: string | null;
  readonly origin: SandboxMapOrigin | null;
  readonly error: SandboxMapRequestError | null;
  readonly versionFallback: boolean;
}

export const VALID_DISTANCE_TIERS = new Set<DistanceTier>(['min', 'typical', 'max']);

export function parseTierOrNull(raw: string | null): DistanceTier | null {
  if (!raw) return null;
  const t = raw.trim();
  return VALID_DISTANCE_TIERS.has(t as DistanceTier) ? (t as DistanceTier) : null;
}

export function mapDisplayName(mapId: string): string {
  if (mapId === 'nomad') return '标准游牧';
  return getCatalogMapMeta(mapId)?.name ?? mapId;
}

export function cloneSandboxMapOrigin(origin: SandboxMapOrigin | null | undefined): SandboxMapOrigin | null {
  return origin ? { ...origin } : null;
}

function extractRoleAndRoute(
  mapId: string,
  matchSize: MapMatchSize | null,
  rawRole: string | null,
  rawRoute: string | null,
): { readonly role?: MapPlayerRole; readonly route?: MapSpatialRouteId; readonly isNomad: boolean } {
  const model = matchSize ? lookupMapModelSync(mapId, matchSize) : undefined;
  const idx = matchSize ? getMapModelIndex(mapId, matchSize) : undefined;
  const isNomad = model ? (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad' : Boolean(idx?.isScatteredNomad);
  if (isNomad || !matchSize) return { isNomad };
  let role: MapPlayerRole | undefined;
  let route: MapSpatialRouteId | undefined;
  if (rawRole) {
    const norm = model ? normalizeRoleForModel(model, rawRole).role : normalizeRoleForMatchSize(matchSize, rawRole).role;
    const def = model ? defaultRoleForModel(model) : idx ? idx.defaultRole : defaultRoleForMatchSize(matchSize);
    if (norm !== def) role = norm;
  }
  if (rawRoute) {
    const effRole = role ?? (model ? defaultRoleForModel(model) : idx ? idx.defaultRole : defaultRoleForMatchSize(matchSize));
    const { route: normRoute, defaultRoute } = normalizeCanonicalMapRouteId(model, matchSize, effRole, rawRoute, undefined, { mapId, size: matchSize });
    if (normRoute && normRoute !== defaultRoute) route = normRoute;
  }
  return { ...(role ? { role } : {}), ...(route ? { route } : {}), isNomad };
}

export function parseOriginFromParams(sp: URLSearchParams): SandboxMapOrigin | null {
  const srcMap = sp.get('src_map')?.trim() ?? '';
  if (!srcMap || !getCatalogMapMeta(srcMap)) return null;
  const rawSize = sp.get('src_size')?.trim() ?? '';
  const matchSize: MapMatchSize | null = isMapMatchSize(rawSize) ? rawSize : null;
  const seed = parseTierOrNull(sp.get('src_seed')) ?? undefined;
  const rawHerd = sp.get('src_herd')?.trim() ?? '';
  const { role, route, isNomad } = extractRoleAndRoute(srcMap, matchSize, sp.get('src_role') ?? sp.get('role'), sp.get('src_route') ?? sp.get('route'));
  const herd: MapHerdPresetId | undefined = !isNomad && isMapHerdPresetId(rawHerd) ? rawHerd : undefined;
  return {
    mapId: srcMap,
    mapNameZh: mapDisplayName(srcMap),
    matchSize,
    ...(seed && seed !== 'typical' ? { seed } : {}),
    ...(herd === 'cow' ? { herd } : {}),
    ...(role ? { role } : {}),
    ...(route ? { route } : {}),
  };
}

export function buildInlineOriginFromRequest(
  mapId: string,
  matchSize: MapMatchSize | null,
  sp: URLSearchParams,
  sizeOmitted = false,
): SandboxMapOrigin | null {
  if (!getCatalogMapMeta(mapId)) return null;
  const seed = parseTierOrNull(sp.get('tier')) ?? parseTierOrNull(sp.get('seed')) ?? undefined;
  const rawHerd = sp.get('herd')?.trim() ?? '';
  const { role, route, isNomad } = extractRoleAndRoute(mapId, matchSize, sp.get('role'), sp.get('route'));
  const herd: MapHerdPresetId | undefined = !isNomad && isMapHerdPresetId(rawHerd) ? rawHerd : undefined;
  return {
    mapId,
    mapNameZh: mapDisplayName(mapId),
    matchSize,
    ...(sizeOmitted ? { sizeOmitted: true } : {}),
    ...(seed && seed !== 'typical' ? { seed } : {}),
    ...(herd === 'cow' ? { herd } : {}),
    ...(role ? { role } : {}),
    ...(route ? { route } : {}),
  };
}

/** 将当前有效地图、规模、档位、牲畜、试算标识与只读来源编码入 URLSearchParams。 */
export function encodeSandboxMapParams(
  sp: URLSearchParams,
  input: {
    readonly mapId: string | null;
    readonly tier: DistanceTier;
    readonly herd: MapHerdPresetId;
    readonly origin?: SandboxMapOrigin | null;
    readonly generated?: boolean;
  },
): void {
  const { mapId, tier, herd, origin, generated } = input;
  if (mapId === 'arabia' || mapId === 'arena') {
    sp.set('map', mapId);
    setIfNotDefault(sp, 'tier', tier, 'typical');
    if (getMapModelIndex(mapId, '1v1')?.hasHerdChoice && herd === 'cow') sp.set('herd', 'cow');
  } else if (mapId === 'black-forest') {
    const bfCap = resolveSandboxMapCapability('black-forest', '1v1');
    sp.set('map', 'black-forest');
    sp.set('size', '1v1');
    if (bfCap.supportsTierChoice) {
      if (generated) sp.set('tier', tier);
      else setIfNotDefault(sp, 'tier', tier, 'typical');
    }
    if (getMapModelIndex('black-forest', '1v1')?.hasHerdChoice && herd === 'cow') sp.set('herd', 'cow');
    if (generated) sp.set('trial', 'bf_1v1');
  } else if (mapId === 'nomad') {
    sp.set('map', 'nomad');
    sp.set('size', '1v1');
    setIfNotDefault(sp, 'tier', tier, 'typical');
    if (generated) sp.set('trial', 'nomad_1v1');
  }

  if (origin && origin.mapId && getCatalogMapMeta(origin.mapId)) {
    const sameEffective =
      origin.mapId === mapId &&
      origin.matchSize === (mapId ? '1v1' : null) &&
      !origin.role &&
      !origin.route &&
      (!origin.seed || origin.seed === tier) &&
      (!origin.herd || origin.herd === herd);
    if (!sameEffective) {
      sp.set('src_map', origin.mapId);
      if (origin.matchSize) sp.set('src_size', origin.matchSize);
      if (origin.role) sp.set('src_role', origin.role);
      if (origin.route) sp.set('src_route', origin.route);
      if (origin.seed && origin.seed !== 'typical') sp.set('src_seed', origin.seed);
      if (origin.herd === 'cow') sp.set('src_herd', 'cow');
    }
  }
}

export function formatOriginBannerZh(origin: SandboxMapOrigin | null, effectiveMapId: string | null): string | null {
  if (!origin) return null;
  const originParts: string[] = [origin.mapNameZh];
  if (origin.sizeOmitted) originParts.push('（未写人数）');
  else if (origin.matchSize) originParts.push(origin.matchSize);
  if (origin.role === 'pocket') originParts.push('内家');
  else if (origin.role === 'flank') originParts.push('边家');
  if (origin.seed && origin.seed !== 'typical') originParts.push(BUILD_MAP_TIER_LABELS[origin.seed]);
  const effectiveLabel = effectiveMapId ? `${mapDisplayName(effectiveMapId)} 1v1` : '通用标准陆图';
  return `来自${originParts.join(' ')}，按${effectiveLabel}计算。`;
}

export function buildSandboxReturnMapHref(input: {
  readonly origin?: SandboxMapOrigin | null;
  readonly mapId: string | null;
  readonly matchSize?: MapMatchSize | null;
  readonly tier?: DistanceTier;
  readonly herd?: MapHerdPresetId;
}): string | null {
  return buildReturnToMapDetailHref({
    origin: input.origin ?? null,
    current: {
      mapId: input.mapId,
      matchSize: input.matchSize ?? (input.mapId ? '1v1' : null),
      tier: input.tier,
      herd: input.herd,
    },
  });
}
