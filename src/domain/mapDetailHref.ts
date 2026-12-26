/** 纯领域 6 键地图详情规范化与地图页 ↔ 沙盘双向带参链接真源（CORE-free / ECO-free / 零 React）。 */
import { MAP_CATALOG } from '../data/mapCatalog';
import { getIndexedMapAvailableSizes, getMapModelIndex } from '../data/mapModelsIndex';
import { setIfNotDefault } from '../shared/utils/queryCodec';
import { DEFAULT_MAP_HERD_PRESET_ID, hasMapHerdChoice, isMapHerdPresetId } from './mapHerdPresets';
import type { DistanceTier, EnclosedKind, MapHerdPresetId, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from './mapModelTypes';
import { defaultRoleForMatchSize, defaultRoleForModel, getDefaultMatchSizeForMap, getSpatialRoutes, isMapMatchSize, lookupMapModelSync, normalizeRoleForMatchSize, normalizeRoleForModel } from './mapSpatial';
import { resolveSandboxMapCapability, type SandboxMapOrigin } from './sandboxMapCapability';

const DEFAULT_SEED: DistanceTier = 'typical';
const CATALOG_IDS = new Set(MAP_CATALOG.maps.map((m) => m.id));

const CLOSED_SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = {
  flank_to_direct_enemy_gate: 'flank_to_direct_enemy_wall', flank_to_ally_flank_gate: 'flank_to_ally_flank_wall',
  flank_to_cross_enemy_gate: 'flank_to_cross_enemy_wall', flank_to_ally_pocket_gate: 'flank_to_ally_pocket_wall',
  flank_to_relic_farthest: 'flank_to_relic_nearest', pocket_to_ally_same_flank_gate: 'pocket_to_ally_same_flank_wall',
  pocket_to_ally_opposite_flank_gate: 'pocket_to_ally_opposite_flank_wall', pocket_to_ally_pocket_gate: 'pocket_to_ally_pocket_wall',
  pocket_to_direct_enemy_pocket_gate: 'pocket_to_direct_enemy_pocket_wall', pocket_to_same_enemy_flank_gate: 'pocket_to_same_enemy_flank_wall',
  pocket_to_opposite_enemy_flank_gate: 'pocket_to_opposite_enemy_flank_wall', pocket_to_relic_farthest: 'pocket_to_relic_nearest',
};
const OPEN_OR_FOREST_SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = {
  solo_to_relic_farthest: 'solo_to_relic_nearest', flank_to_relic_farthest: 'flank_to_relic_nearest', pocket_to_relic_farthest: 'pocket_to_relic_nearest',
};

const secondaryMapFor = (kind: EnclosedKind | undefined) =>
  kind === 'open' || kind === 'forest_choke' ? OPEN_OR_FOREST_SECONDARY_TO_PRIMARY : CLOSED_SECONDARY_TO_PRIMARY;

function defaultRouteFor(enclosedKind: EnclosedKind | undefined, size: MapMatchSize, role: MapPlayerRole): MapSpatialRouteId | null {
  const isPocketTeam = role === 'pocket' && (size === '3v3' || size === '4v4');
  if (enclosedKind === 'forest_choke') return size === '1v1' ? 'solo_to_enemy_choke' : isPocketTeam ? 'pocket_to_ally_same_flank_choke' : 'flank_to_direct_enemy_choke';
  if (size === '1v1' || role === 'solo') return null;
  if (enclosedKind === 'open') return isPocketTeam ? 'pocket_to_ally_same_flank_tc' : 'flank_to_direct_enemy_tc';
  return isPocketTeam ? 'pocket_to_ally_same_flank_wall' : 'flank_to_direct_enemy_wall';
}

/** 校验并规范化地图页主路线 ID（零 features/maps 依赖）。 */
export function normalizeCanonicalMapRouteId(
  model: MapPhysicalModel | undefined, size: MapMatchSize, role: MapPlayerRole,
  rawRoute: string | null | undefined, enclosedKindOverride?: EnclosedKind,
  fallbackIndex?: { readonly mapId: string; readonly size: MapMatchSize },
): { readonly route: MapSpatialRouteId | null; readonly defaultRoute: MapSpatialRouteId | null } {
  const idx = !model && fallbackIndex ? getMapModelIndex(fallbackIndex.mapId, fallbackIndex.size) : undefined;
  const isNomad = model ? (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad' : Boolean(idx?.isScatteredNomad);
  if (isNomad) return { route: null, defaultRoute: null };
  const enclosedKind = enclosedKindOverride ?? model?.topology.enclosedKind ?? idx?.enclosedKind;
  const defRoute = defaultRouteFor(enclosedKind, size, role);
  if (defRoute === null) return { route: null, defaultRoute: null };
  const secMap = secondaryMapFor(enclosedKind);
  const primaryAllowed = model
    ? getSpatialRoutes(model, { role }).map((r) => r.routeId).filter((id) => !Object.hasOwn(secMap, id))
    : [...(idx?.primaryRoutesByRole[role] ?? [])];
  const fallback = primaryAllowed.length === 0 || primaryAllowed.includes(defRoute) ? defRoute : (primaryAllowed[0] ?? null);
  if (fallback === null) return { route: null, defaultRoute: null };
  const trimmed = rawRoute?.trim() ?? '';
  if (!trimmed) return { route: fallback, defaultRoute: defRoute };
  if (primaryAllowed.length === 0) return { route: secMap[trimmed] ?? (trimmed as MapSpatialRouteId), defaultRoute: defRoute };
  if (primaryAllowed.includes(trimmed as MapSpatialRouteId)) return { route: trimmed as MapSpatialRouteId, defaultRoute: defRoute };
  const mappedPrimary = secMap[trimmed];
  return { route: mappedPrimary && primaryAllowed.includes(mappedPrimary) ? mappedPrimary : fallback, defaultRoute: defRoute };
}

export interface CanonicalMapDetailParamsInput {
  readonly mapId: string; readonly size?: MapMatchSize | null; readonly role?: MapPlayerRole | null;
  readonly route?: MapSpatialRouteId | string | null; readonly seed?: DistanceTier | null; readonly herd?: MapHerdPresetId | null;
  readonly options?: { readonly defaultSize?: MapMatchSize; readonly enclosedKind?: EnclosedKind; readonly isScatteredNomad?: boolean; readonly hasHerdChoice?: boolean };
}

/** 纯领域 6 键规范化序列化（唯一真源）。 */
export function serializeCanonicalMapDetailParams(input: CanonicalMapDetailParamsInput): URLSearchParams | null {
  const mapId = input.mapId.trim();
  if (!mapId || !CATALOG_IDS.has(mapId)) return null;
  const availableSizes = getIndexedMapAvailableSizes(mapId);
  if (availableSizes.length === 0) {
    const out = new URLSearchParams({ map: mapId });
    if (input.size && isMapMatchSize(input.size) && input.size !== '1v1') out.set('size', input.size);
    return out;
  }
  const defaultSize = input.options?.defaultSize ?? getDefaultMatchSizeForMap(mapId, availableSizes);
  const effectiveSize: MapMatchSize = input.size && isMapMatchSize(input.size) && availableSizes.includes(input.size) ? input.size : defaultSize;
  const sizeIdx = getMapModelIndex(mapId, effectiveSize);
  const sizeModel = lookupMapModelSync(mapId, effectiveSize);
  const model = sizeModel ?? lookupMapModelSync(mapId, defaultSize);
  const isNomadLayout = input.options?.isScatteredNomad ?? (model ? (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad' : Boolean(sizeIdx?.isScatteredNomad));

  const out = new URLSearchParams({ map: mapId });
  setIfNotDefault(out, 'size', effectiveSize, defaultSize);
  if (!isNomadLayout) {
    const defaultRole = sizeModel ? defaultRoleForModel(sizeModel) : sizeIdx ? sizeIdx.defaultRole : defaultRoleForMatchSize(effectiveSize);
    const normRole = sizeModel ? normalizeRoleForModel(sizeModel, input.role).role : normalizeRoleForMatchSize(effectiveSize, input.role).role;
    setIfNotDefault(out, 'role', normRole, defaultRole);
    const { route: normRoute, defaultRoute } = normalizeCanonicalMapRouteId(sizeModel ?? model, effectiveSize, normRole, input.route, input.options?.enclosedKind, { mapId, size: effectiveSize });
    if (normRoute !== null && normRoute !== defaultRoute) out.set('route', normRoute);
  }
  setIfNotDefault(out, 'seed', input.seed === 'min' || input.seed === 'max' ? input.seed : DEFAULT_SEED, DEFAULT_SEED);
  const allowHerd = input.options?.hasHerdChoice ?? (model ? hasMapHerdChoice(model) : Boolean(sizeIdx?.hasHerdChoice));
  if (!isNomadLayout && allowHerd && input.herd && isMapHerdPresetId(input.herd)) setIfNotDefault(out, 'herd', input.herd, DEFAULT_MAP_HERD_PRESET_ID);
  return out;
}

/** 地图详情页进入沙盘（100% 复用 resolveSandboxMapCapability）。 */
export function buildDomainMapSandboxHref(
  mapId: string,
  state: { readonly size: MapMatchSize; readonly seed: DistanceTier; readonly role?: MapPlayerRole; readonly route?: MapSpatialRouteId | null; readonly herd?: MapHerdPresetId },
  mode: 'same_size' | 'convert_to_1v1' = state.size === '1v1' ? 'same_size' : 'convert_to_1v1',
): string {
  const cap = resolveSandboxMapCapability(mapId, state.size);
  if (cap.kind === 'unknown_map') return '/sandbox';
  const sp = new URLSearchParams({ map: mapId });
  if (cap.kind === 'unmodeled_catalog') {
    if (state.size !== '1v1') sp.set('size', state.size);
    return `/sandbox?${sp.toString()}`;
  }
  const isConvert = mode === 'convert_to_1v1' && state.size !== '1v1' && cap.convertibleTo1v1 !== null;
  if (isConvert || state.size === '1v1') {
    if (mapId === 'black-forest' || mapId === 'nomad') sp.set('size', '1v1');
    if (mapId === 'arabia' || mapId === 'arena') {
      if (state.seed !== DEFAULT_SEED) sp.set('tier', state.seed);
      if (state.herd === 'cow') sp.set('herd', 'cow');
    } else if (mapId === 'black-forest') {
      const bf1v1Cap = resolveSandboxMapCapability('black-forest', '1v1');
      if (!isConvert && bf1v1Cap.supportsTierChoice) {
        sp.set('trial', 'bf_1v1');
        sp.set('tier', state.seed);
      }
      if (state.herd === 'cow') sp.set('herd', 'cow');
      if (!isConvert && !bf1v1Cap.supportsTierChoice && state.seed !== DEFAULT_SEED) {
        sp.set('src_map', 'black-forest'); sp.set('src_size', '1v1'); sp.set('src_seed', state.seed);
      }
    } else if (mapId === 'nomad' && state.seed !== DEFAULT_SEED) {
      sp.set('tier', state.seed);
    }
    if (isConvert) {
      sp.set('src_map', mapId); sp.set('src_size', state.size);
      const srcModel = lookupMapModelSync(mapId, state.size);
      const srcIdx = getMapModelIndex(mapId, state.size);
      const isNomad = srcModel ? (srcModel.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad' : Boolean(srcIdx?.isScatteredNomad);
      if (!isNomad) {
        const defRole = srcModel ? defaultRoleForModel(srcModel) : srcIdx ? srcIdx.defaultRole : defaultRoleForMatchSize(state.size);
        const normRole = srcModel ? normalizeRoleForModel(srcModel, state.role).role : normalizeRoleForMatchSize(state.size, state.role).role;
        setIfNotDefault(sp, 'src_role', normRole, defRole);
        const { route: normRoute, defaultRoute } = normalizeCanonicalMapRouteId(srcModel, state.size, normRole, state.route, undefined, { mapId, size: state.size });
        if (normRoute !== null && normRoute !== defaultRoute) sp.set('src_route', normRoute);
      }
      if (state.seed !== DEFAULT_SEED) sp.set('src_seed', state.seed);
      const srcHasHerd = srcModel ? hasMapHerdChoice(srcModel) : Boolean(srcIdx?.hasHerdChoice);
      if (!isNomad && srcHasHerd && state.herd === 'cow') sp.set('src_herd', 'cow');
    }
    return `/sandbox?${sp.toString()}`;
  }
  sp.set('size', state.size);
  if (state.seed !== DEFAULT_SEED && mapId !== 'black-forest') sp.set('tier', state.seed);
  if (state.herd === 'cow' && mapId !== 'nomad') sp.set('herd', 'cow');
  return `/sandbox?${sp.toString()}`;
}

/** 沙盘返回原地图资料（零 features/maps 导入）。 */
export function buildReturnToMapDetailHref(input: {
  readonly origin?: SandboxMapOrigin | null;
  readonly current?: { readonly mapId: string | null; readonly matchSize: MapMatchSize | null; readonly tier?: DistanceTier; readonly herd?: MapHerdPresetId };
}): string | null {
  const { origin, current } = input;
  const spec: CanonicalMapDetailParamsInput | null = origin?.mapId
    ? { mapId: origin.mapId, size: origin.matchSize, role: origin.role ?? null, route: origin.route ?? null, seed: origin.seed ?? null, herd: origin.herd ?? null }
    : current?.mapId
      ? { mapId: current.mapId, size: current.matchSize, seed: current.tier ?? null, herd: current.mapId === 'nomad' ? null : (current.herd ?? null) }
      : null;
  const params = spec ? serializeCanonicalMapDetailParams(spec) : null;
  return params ? `/maps?${params.toString()}` : null;
}
