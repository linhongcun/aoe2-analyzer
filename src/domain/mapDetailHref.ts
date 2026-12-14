/**
 * 纯领域 6 键地图详情规范化与地图页 ↔ 沙盘双向带参链接真源。
 * 100% CORE-free、ECO-free、零 React、零 features/ 依赖，供 features/maps/ 与 features/builds/ 共同消费。
 */
import { MAP_CATALOG } from '../data/mapCatalog';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../data/mapModels';
import { DEFAULT_MAP_HERD_PRESET_ID, hasMapHerdChoice, isMapHerdPresetId } from './mapHerdPresets';
import type { DistanceTier, EnclosedKind, MapHerdPresetId, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from './mapModelTypes';
import {
  defaultRoleForMatchSize,
  defaultRoleForModel,
  getDefaultMatchSizeForMap,
  getSpatialRoutes,
  isMapMatchSize,
  normalizeRoleForMatchSize,
  normalizeRoleForModel,
} from './mapSpatial';
import { resolveSandboxMapCapability, type SandboxMapOrigin } from './sandboxMapCapability';
import { setIfNotDefault } from '../shared/utils/queryCodec';

const DEFAULT_SEED: DistanceTier = 'typical';
const CATALOG_IDS = new Set(MAP_CATALOG.maps.map((m) => m.id));

const CLOSED_SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = {
  flank_to_direct_enemy_gate: 'flank_to_direct_enemy_wall',
  flank_to_ally_flank_gate: 'flank_to_ally_flank_wall',
  flank_to_cross_enemy_gate: 'flank_to_cross_enemy_wall',
  flank_to_ally_pocket_gate: 'flank_to_ally_pocket_wall',
  flank_to_relic_farthest: 'flank_to_relic_nearest',
  pocket_to_ally_same_flank_gate: 'pocket_to_ally_same_flank_wall',
  pocket_to_ally_opposite_flank_gate: 'pocket_to_ally_opposite_flank_wall',
  pocket_to_ally_pocket_gate: 'pocket_to_ally_pocket_wall',
  pocket_to_direct_enemy_pocket_gate: 'pocket_to_direct_enemy_pocket_wall',
  pocket_to_same_enemy_flank_gate: 'pocket_to_same_enemy_flank_wall',
  pocket_to_opposite_enemy_flank_gate: 'pocket_to_opposite_enemy_flank_wall',
  pocket_to_relic_farthest: 'pocket_to_relic_nearest',
};

const OPEN_OR_FOREST_SECONDARY_TO_PRIMARY: Readonly<Record<string, MapSpatialRouteId>> = {
  solo_to_relic_farthest: 'solo_to_relic_nearest',
  flank_to_relic_farthest: 'flank_to_relic_nearest',
  pocket_to_relic_farthest: 'pocket_to_relic_nearest',
};

function defaultRouteFor(enclosedKind: EnclosedKind | undefined, size: MapMatchSize, role: MapPlayerRole): MapSpatialRouteId | null {
  if (enclosedKind === 'forest_choke') {
    if (size === '1v1') return 'solo_to_enemy_choke';
    if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_choke';
    return 'flank_to_direct_enemy_choke';
  }
  if (size === '1v1' || role === 'solo') return null;
  if (enclosedKind === 'open') {
    if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_tc';
    return 'flank_to_direct_enemy_tc';
  }
  if (role === 'pocket' && (size === '3v3' || size === '4v4')) return 'pocket_to_ally_same_flank_wall';
  return 'flank_to_direct_enemy_wall';
}

function isSecondaryRoute(enclosedKind: EnclosedKind | undefined, routeId: string): boolean {
  if (enclosedKind === 'open' || enclosedKind === 'forest_choke') {
    return Object.hasOwn(OPEN_OR_FOREST_SECONDARY_TO_PRIMARY, routeId);
  }
  return Object.hasOwn(CLOSED_SECONDARY_TO_PRIMARY, routeId);
}

/** 校验并规范化地图页主路线 ID（基于 model.topology.enclosedKind 与 getSpatialRoutes，零 features/maps 依赖）。 */
export function normalizeCanonicalMapRouteId(
  model: MapPhysicalModel | undefined,
  size: MapMatchSize,
  role: MapPlayerRole,
  rawRoute: string | null | undefined,
  enclosedKindOverride?: EnclosedKind,
): { readonly route: MapSpatialRouteId | null; readonly defaultRoute: MapSpatialRouteId | null } {
  const isNomad = (model?.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  if (isNomad) return { route: null, defaultRoute: null };

  const enclosedKind = enclosedKindOverride ?? model?.topology.enclosedKind;
  const defRoute = defaultRouteFor(enclosedKind, size, role);
  if (defRoute === null) return { route: null, defaultRoute: null };

  const modelRoutes = model ? getSpatialRoutes(model, { role }) : [];
  const primaryAllowed = modelRoutes
    .map((r) => r.routeId)
    .filter((id) => !isSecondaryRoute(enclosedKind, id));
  const fallback = primaryAllowed.length === 0 || primaryAllowed.includes(defRoute) ? defRoute : (primaryAllowed[0] ?? null);
  if (fallback === null) return { route: null, defaultRoute: null };

  const trimmed = rawRoute?.trim() ?? '';
  if (!trimmed) return { route: fallback, defaultRoute: defRoute };

  if (primaryAllowed.length === 0) {
    const mapped =
      enclosedKind === 'open' || enclosedKind === 'forest_choke'
        ? OPEN_OR_FOREST_SECONDARY_TO_PRIMARY[trimmed]
        : CLOSED_SECONDARY_TO_PRIMARY[trimmed];
    return { route: (mapped ?? (trimmed as MapSpatialRouteId)), defaultRoute: defRoute };
  }

  if (primaryAllowed.includes(trimmed as MapSpatialRouteId)) {
    return { route: trimmed as MapSpatialRouteId, defaultRoute: defRoute };
  }
  const secondaryMap =
    enclosedKind === 'open' || enclosedKind === 'forest_choke' ? OPEN_OR_FOREST_SECONDARY_TO_PRIMARY : CLOSED_SECONDARY_TO_PRIMARY;
  const mappedPrimary = secondaryMap[trimmed];
  if (mappedPrimary && primaryAllowed.includes(mappedPrimary)) {
    return { route: mappedPrimary, defaultRoute: defRoute };
  }
  return { route: fallback, defaultRoute: defRoute };
}

export interface CanonicalMapDetailParamsInput {
  readonly mapId: string;
  readonly size?: MapMatchSize | null;
  readonly role?: MapPlayerRole | null;
  readonly route?: MapSpatialRouteId | string | null;
  readonly seed?: DistanceTier | null;
  readonly herd?: MapHerdPresetId | null;
  readonly options?: {
    readonly defaultSize?: MapMatchSize;
    readonly enclosedKind?: EnclosedKind;
    readonly isScatteredNomad?: boolean;
    readonly hasHerdChoice?: boolean;
  };
}

/**
 * 纯领域 6 键规范化序列化（唯一真源）：
 * - 已建模图：基于 getMapPhysicalModel + normalizeRoleForModel + getSpatialRoutes 核验并省略默认键；
 * - 未建模目录图（如 four-lakes）：保留 map 及合法非默认 size（如 size=4v4），不写建模键；
 * - 未知地图：返回 null（绝不伪造坏 /maps?map=... 链接）。
 */
export function serializeCanonicalMapDetailParams(input: CanonicalMapDetailParamsInput): URLSearchParams | null {
  const mapId = input.mapId.trim();
  if (!mapId || !CATALOG_IDS.has(mapId)) return null;

  const availableSizes = getMapAvailableMatchSizes(mapId);
  if (availableSizes.length === 0) {
    const out = new URLSearchParams({ map: mapId });
    if (input.size && isMapMatchSize(input.size) && input.size !== '1v1') {
      out.set('size', input.size);
    }
    return out;
  }

  const defaultSize = input.options?.defaultSize ?? getDefaultMatchSizeForMap(mapId, availableSizes);
  const effectiveSize: MapMatchSize =
    input.size && isMapMatchSize(input.size) && availableSizes.includes(input.size) ? input.size : defaultSize;
  const sizeModel = getMapPhysicalModel(mapId, effectiveSize);
  const model = sizeModel ?? getMapPhysicalModel(mapId, defaultSize) ?? getMapPhysicalModel(mapId);
  const isNomadLayout =
    input.options?.isScatteredNomad ?? (model?.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';

  const out = new URLSearchParams({ map: mapId });
  setIfNotDefault(out, 'size', effectiveSize, defaultSize);

  if (!isNomadLayout) {
    const defaultRole = sizeModel ? defaultRoleForModel(sizeModel) : defaultRoleForMatchSize(effectiveSize);
    const normRole = sizeModel ? normalizeRoleForModel(sizeModel, input.role).role : normalizeRoleForMatchSize(effectiveSize, input.role).role;
    setIfNotDefault(out, 'role', normRole, defaultRole);

    const { route: normRoute, defaultRoute } = normalizeCanonicalMapRouteId(
      sizeModel ?? model,
      effectiveSize,
      normRole,
      input.route,
      input.options?.enclosedKind,
    );
    if (normRoute !== null && normRoute !== defaultRoute) {
      out.set('route', normRoute);
    }
  }

  const seed: DistanceTier = input.seed === 'min' || input.seed === 'max' ? input.seed : DEFAULT_SEED;
  setIfNotDefault(out, 'seed', seed, DEFAULT_SEED);

  const allowHerd = input.options?.hasHerdChoice ?? (model ? hasMapHerdChoice(model) : false);
  if (!isNomadLayout && allowHerd && input.herd && isMapHerdPresetId(input.herd)) {
    setIfNotDefault(out, 'herd', input.herd, DEFAULT_MAP_HERD_PRESET_ID);
  }
  return out;
}

/** 地图详情页进入沙盘（由 features/maps/mapAnalysisParams.ts 直接转发，100% 复用 resolveSandboxMapCapability）。 */
export function buildDomainMapSandboxHref(
  mapId: string,
  state: {
    readonly size: MapMatchSize;
    readonly seed: DistanceTier;
    readonly role?: MapPlayerRole;
    readonly route?: MapSpatialRouteId | null;
    readonly herd?: MapHerdPresetId;
  },
  mode: 'same_size' | 'convert_to_1v1' = state.size === '1v1' ? 'same_size' : 'convert_to_1v1',
): string {
  const cap = resolveSandboxMapCapability(mapId, state.size);
  const sp = new URLSearchParams();

  if (cap.kind === 'unknown_map') return '/sandbox';
  if (cap.kind === 'unmodeled_catalog') {
    sp.set('map', mapId);
    if (state.size !== '1v1') sp.set('size', state.size);
    return `/sandbox?${sp.toString()}`;
  }

  const isConvert = mode === 'convert_to_1v1' && state.size !== '1v1' && cap.convertibleTo1v1 !== null;
  sp.set('map', mapId);

  if (isConvert || state.size === '1v1') {
    // 目标为 1v1（同档直入或详情已明示改用 1v1）
    if (mapId === 'black-forest' || mapId === 'nomad') {
      sp.set('size', '1v1');
    }
    if (mapId === 'arabia' || mapId === 'arena') {
      if (!isConvert && state.seed !== DEFAULT_SEED) sp.set('tier', state.seed);
      else if (isConvert && state.seed !== DEFAULT_SEED) sp.set('tier', state.seed);
      if (state.herd === 'cow') sp.set('herd', 'cow');
    } else if (mapId === 'black-forest') {
      // 黑森林 1v1 不传 tier（仅单局中位）；保留有效 herd=cow
      if (state.herd === 'cow') sp.set('herd', 'cow');
      if (!isConvert && state.seed !== DEFAULT_SEED) {
        sp.set('src_map', 'black-forest');
        sp.set('src_size', '1v1');
        sp.set('src_seed', state.seed);
      }
    } else if (mapId === 'nomad') {
      // 游牧 1v1 仅传非默认汇合档位，不传 herd/role/route
      if (state.seed !== DEFAULT_SEED) sp.set('tier', state.seed);
    }

    if (isConvert) {
      sp.set('src_map', mapId);
      sp.set('src_size', state.size);
      const srcModel = getMapPhysicalModel(mapId, state.size);
      const isNomad = (srcModel?.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
      if (!isNomad) {
        const defRole = srcModel ? defaultRoleForModel(srcModel) : defaultRoleForMatchSize(state.size);
        const normRole = srcModel ? normalizeRoleForModel(srcModel, state.role).role : normalizeRoleForMatchSize(state.size, state.role).role;
        setIfNotDefault(sp, 'src_role', normRole, defRole);
        const { route: normRoute, defaultRoute } = normalizeCanonicalMapRouteId(srcModel, state.size, normRole, state.route);
        if (normRoute !== null && normRoute !== defaultRoute) sp.set('src_route', normRoute);
      }
      if (state.seed !== DEFAULT_SEED) sp.set('src_seed', state.seed);
      if (!isNomad && srcModel && hasMapHerdChoice(srcModel) && state.herd === 'cow') sp.set('src_herd', 'cow');
    }
    return `/sandbox?${sp.toString()}`;
  }

  // same_size 且为多人档（直链带入查看阻断态）
  sp.set('size', state.size);
  if (state.seed !== DEFAULT_SEED && mapId !== 'black-forest') sp.set('tier', state.seed);
  if (state.herd === 'cow' && mapId !== 'nomad') sp.set('herd', 'cow');
  return `/sandbox?${sp.toString()}`;
}

/** 沙盘返回原地图资料（由 features/builds/custom/sandboxMapCodec.ts 直接消费，零 features/maps 导入）。 */
export function buildReturnToMapDetailHref(input: {
  readonly origin?: SandboxMapOrigin | null;
  readonly current?: {
    readonly mapId: string | null;
    readonly matchSize: MapMatchSize | null;
    readonly tier?: DistanceTier;
    readonly herd?: MapHerdPresetId;
  };
}): string | null {
  const { origin, current } = input;
  if (origin && origin.mapId) {
    const params = serializeCanonicalMapDetailParams({
      mapId: origin.mapId,
      size: origin.matchSize,
      role: origin.role ?? null,
      route: origin.route ?? null,
      seed: origin.seed ?? null,
      herd: origin.herd ?? null,
    });
    return params ? `/maps?${params.toString()}` : null;
  }
  if (current?.mapId) {
    const params = serializeCanonicalMapDetailParams({
      mapId: current.mapId,
      size: current.matchSize,
      seed: current.mapId === 'black-forest' && current.matchSize === '1v1' ? null : (current.tier ?? null),
      herd: current.mapId === 'nomad' ? null : (current.herd ?? null),
    });
    return params ? `/maps?${params.toString()}` : null;
  }
  return null;
}
