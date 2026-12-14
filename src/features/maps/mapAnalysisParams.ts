/** 纯物理建模 6 键 Canonical URL 编解码、无效条件校验提示、同图切档保留与沙盘透传（CORE-free）。 */
import { getMapPhysicalModel } from '../../data/mapModels';
import { DEFAULT_MAP_HERD_PRESET_ID, hasMapHerdChoice, isMapHerdPresetId } from '../../domain/mapHerdPresets';
import type { DistanceTier, EnclosedKind, MapHerdPresetId, MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';
import {
  defaultRoleForMatchSize,
  defaultRoleForModel,
  getAvailableRolesForModel,
  getDefaultMatchSizeForMap,
  isMapMatchSize,
  normalizeRoleForMatchSize,
  normalizeRoleForModel,
} from '../../domain/mapSpatial';
import { parseEnumParam, setIfNotDefault } from '../../shared/utils/queryCodec';
import { allowedPrimaryRoutesFor, defaultPrimaryRouteFor, normalizePrimaryRouteId, resolveRouteFamilyForModel } from './mapSpatialUi';
import type { MapAnalysisState } from './mapWorkbenchContract';

export const MAP_URL_CANONICAL_KEYS = ['map', 'size', 'role', 'route', 'seed', 'herd'] as const;
export const MAP_ANALYSIS_CANONICAL_KEYS = ['size', 'role', 'route', 'seed', 'herd'] as const;

export const DEFAULT_MAP_ANALYSIS_SIZE: MapMatchSize = '1v1';
export const DEFAULT_MAP_ANALYSIS_SEED: DistanceTier = 'typical';
export const DEFAULT_MAP_ANALYSIS_HERD: MapHerdPresetId = DEFAULT_MAP_HERD_PRESET_ID;

const VALID_SEEDS = new Set(['min', 'typical', 'max']);

export type MapDetailTarget =
  | { readonly kind: 'catalog' }
  | { readonly kind: 'valid'; readonly id: string }
  | { readonly kind: 'error'; readonly reason: 'missing' | 'unknown' | 'conflict'; readonly rawMap: string };

export function resolveMapDetailTarget(params: URLSearchParams, knownIds: readonly string[]): MapDetailTarget {
  if (!params.has('map')) return { kind: 'catalog' };
  const rawValues = params.getAll('map');
  if (rawValues.length > 1) {
    return { kind: 'error', reason: 'conflict', rawMap: rawValues.join(',') };
  }
  const raw = rawValues[0] ?? '';
  if (raw.trim() === '') {
    return { kind: 'error', reason: 'missing', rawMap: raw };
  }
  if (!knownIds.includes(raw)) {
    return { kind: 'error', reason: 'unknown', rawMap: raw };
  }
  return { kind: 'valid', id: raw };
}

export interface ParseMapAnalysisOptions {
  readonly availableSizes?: readonly MapMatchSize[];
  readonly defaultSize?: MapMatchSize;
  readonly enclosedKind?: EnclosedKind;
  readonly mapId?: string;
  readonly mapName?: string;
  readonly isOpenMap?: boolean;
  readonly isScatteredNomad?: boolean;
  readonly hasHerdChoice?: boolean;
}

export interface SerializeMapAnalysisOptions {
  readonly defaultSize?: MapMatchSize;
  readonly enclosedKind?: EnclosedKind;
  readonly isOpenMap?: boolean;
  readonly isScatteredNomad?: boolean;
  readonly hasHerdChoice?: boolean;
}

export interface ParsedMapAnalysisParams {
  readonly state: MapAnalysisState;
  readonly notices: readonly string[];
  readonly invalidFields: readonly string[];
}

function isEquivalentSecondaryRoute(
  rawRoute: string,
  normalized: MapSpatialRouteId | null,
  size: MapMatchSize,
  role: MapPlayerRole,
  routeFamily: ReturnType<typeof resolveRouteFamilyForModel>,
  model?: ReturnType<typeof getMapPhysicalModel>,
): boolean {
  if (!normalized || rawRoute === normalized) return true;
  const allowed = allowedPrimaryRoutesFor(size, role, routeFamily, model);
  if (allowed.includes(rawRoute as MapSpatialRouteId)) return true;
  if (rawRoute.endsWith('_gate') && normalized === (`${rawRoute.slice(0, -5)}_wall` as MapSpatialRouteId)) return true;
  if (rawRoute.endsWith('_relic_farthest') && normalized === (`${rawRoute.slice(0, -9)}_nearest` as MapSpatialRouteId)) return true;
  return false;
}

export function parseMapAnalysisParams(params: URLSearchParams, options?: ParseMapAnalysisOptions): ParsedMapAnalysisParams {
  const invalidFields: string[] = [];
  const rawMapId = options?.mapId?.trim() || params.get('map')?.trim() || '';
  const defaultSize = options?.defaultSize ?? getDefaultMatchSizeForMap(rawMapId, options?.availableSizes);
  const model = rawMapId ? (getMapPhysicalModel(rawMapId, defaultSize) ?? getMapPhysicalModel(rawMapId)) : undefined;
  const isOpenMap = options?.isOpenMap ?? model?.topology.enclosedKind === 'open';

  const sizeValues = params.getAll('size');
  const rawSize = sizeValues.length === 1 ? (sizeValues[0]?.trim() ?? '') : '';
  let size: MapMatchSize =
    options?.availableSizes?.length && !options.availableSizes.includes(defaultSize) ? (options.availableSizes[0] ?? defaultSize) : defaultSize;

  if (sizeValues.length > 1) {
    invalidFields.push('人数');
  } else if (sizeValues.length === 1 && rawSize !== '') {
    if (isMapMatchSize(rawSize)) {
      if (options?.availableSizes?.length && !options.availableSizes.includes(rawSize)) {
        size = options.availableSizes.includes(defaultSize) ? defaultSize : (options.availableSizes[0] ?? defaultSize);
        invalidFields.push('人数');
      } else {
        size = rawSize;
      }
    } else {
      invalidFields.push('人数');
    }
  } else if (sizeValues.length === 1 && rawSize === '') {
    invalidFields.push('人数');
  }

  const sizeModel = rawMapId ? getMapPhysicalModel(rawMapId, size) : undefined;
  const enclosedKind = options?.enclosedKind ?? sizeModel?.topology.enclosedKind ?? model?.topology.enclosedKind;
  const routeFamily = resolveRouteFamilyForModel(sizeModel ?? model, isOpenMap, enclosedKind);
  const isNomadLayout = options?.isScatteredNomad ?? (sizeModel?.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';

  const roleValues = params.getAll('role');
  const rawRole = roleValues.length === 1 ? roleValues[0] : null;
  const trimmedRole = rawRole?.trim() ?? '';
  const role: MapPlayerRole = isNomadLayout
    ? 'solo'
    : sizeModel
      ? normalizeRoleForModel(sizeModel, rawRole).role
      : normalizeRoleForMatchSize(size, rawRole).role;

  if (roleValues.length > 1) {
    invalidFields.push('站位');
  } else if (roleValues.length === 1) {
    if (trimmedRole === '' || (isNomadLayout ? trimmedRole !== 'solo' : trimmedRole !== role)) {
      invalidFields.push('站位');
    }
  }

  const routeValues = params.getAll('route');
  const rawRoute = routeValues.length === 1 ? (routeValues[0]?.trim() ?? '') : '';
  const route = isNomadLayout ? null : normalizePrimaryRouteId(size, role, rawRoute || null, routeFamily, sizeModel);
  if (routeValues.length > 1) {
    invalidFields.push('路线');
  } else if (routeValues.length === 1) {
    if (rawRoute === '' || isNomadLayout || route === null || !isEquivalentSecondaryRoute(rawRoute, route, size, role, routeFamily, sizeModel)) {
      invalidFields.push('路线');
    }
  }

  const seedValues = params.getAll('seed');
  const rawSeed = seedValues.length === 1 ? (seedValues[0]?.trim() ?? '') : '';
  const seed = parseEnumParam<DistanceTier>(rawSeed || null, VALID_SEEDS, DEFAULT_MAP_ANALYSIS_SEED);
  if (seedValues.length > 1 || (seedValues.length === 1 && !VALID_SEEDS.has(rawSeed))) {
    invalidFields.push('距离档位');
  }

  const hasHerd = !isNomadLayout && hasHerdChoiceFor(rawMapId, defaultSize, options?.hasHerdChoice);
  const herdValues = params.getAll('herd');
  const rawHerd = herdValues.length === 1 ? (herdValues[0]?.trim() ?? '') : '';
  const herd: MapHerdPresetId = hasHerd && isMapHerdPresetId(rawHerd) ? rawHerd : DEFAULT_MAP_ANALYSIS_HERD;
  if (herdValues.length > 1) {
    invalidFields.push('牲畜');
  } else if (herdValues.length === 1) {
    if (rawHerd === '' || !isMapHerdPresetId(rawHerd) || (!hasHerd && rawHerd !== DEFAULT_MAP_ANALYSIS_HERD)) {
      invalidFields.push('牲畜');
    }
  }

  const notices = invalidFields.length > 0 ? [`${invalidFields.join('、')}与当前地图或人数不符，已按有效条件显示。`] : [];

  return { state: { size, role, route, seed, herd }, notices, invalidFields };
}

function hasHerdChoiceFor(mapId: string, defaultSize: MapMatchSize, explicit?: boolean): boolean {
  if (explicit !== undefined) return explicit;
  if (!mapId) return true;
  const model = getMapPhysicalModel(mapId, defaultSize) ?? getMapPhysicalModel(mapId);
  return model ? hasMapHerdChoice(model) : false;
}

export function serializeMapAnalysisParams(mapId: string, state: MapAnalysisState, options?: SerializeMapAnalysisOptions): URLSearchParams {
  const defaultSize = options?.defaultSize ?? getDefaultMatchSizeForMap(mapId);
  const sizeModel = getMapPhysicalModel(mapId, state.size);
  const model = sizeModel ?? getMapPhysicalModel(mapId, defaultSize) ?? getMapPhysicalModel(mapId);
  const isOpenMap = options?.isOpenMap ?? model?.topology.enclosedKind === 'open';
  const enclosedKind = options?.enclosedKind ?? model?.topology.enclosedKind;
  const routeFamily = resolveRouteFamilyForModel(model, isOpenMap, enclosedKind);
  const isNomadLayout = options?.isScatteredNomad ?? (model?.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  const out = new URLSearchParams({ map: mapId });
  setIfNotDefault(out, 'size', state.size, defaultSize);
  if (!isNomadLayout) {
    const defaultRole = sizeModel ? defaultRoleForModel(sizeModel) : defaultRoleForMatchSize(state.size);
    setIfNotDefault(out, 'role', state.role, defaultRole);
    const normRoute = normalizePrimaryRouteId(state.size, state.role, state.route, routeFamily, sizeModel);
    const defRoute = defaultPrimaryRouteFor(state.size, state.role, routeFamily);
    if (normRoute !== null && normRoute !== defRoute) out.set('route', normRoute);
  }
  setIfNotDefault(out, 'seed', state.seed, DEFAULT_MAP_ANALYSIS_SEED);
  if (!isNomadLayout && hasHerdChoiceFor(mapId, defaultSize, options?.hasHerdChoice)) {
    setIfNotDefault(out, 'herd', state.herd, DEFAULT_MAP_ANALYSIS_HERD);
  }
  return out;
}

export interface SwitchSizeTransitionResult {
  readonly nextState: MapAnalysisState;
  readonly notice: string;
}

/** 同图换人数：先校验站位兼容性，再校验路线兼容性，保留适用档位与牲畜；仅在确有不兼容重置时播报一次。 */
export function computeSwitchSizeTransition(args: {
  readonly mapId: string;
  readonly current: MapAnalysisState;
  readonly nextSize: MapMatchSize;
  readonly isOpenMap: boolean;
  readonly isScatteredNomad: boolean;
}): SwitchSizeTransitionResult {
  const { mapId, current, nextSize, isOpenMap, isScatteredNomad } = args;
  const nextModel = getMapPhysicalModel(mapId, nextSize);
  const nextFamily = resolveRouteFamilyForModel(nextModel, isOpenMap);

  if (isScatteredNomad) {
    return {
      nextState: { ...current, size: nextSize, role: 'solo', route: null },
      notice: '',
    };
  }

  const nextRoles = nextModel
    ? getAvailableRolesForModel(nextModel)
    : nextSize === '1v1'
      ? (['solo'] as const)
      : nextSize === '2v2'
        ? (['flank'] as const)
        : (['flank', 'pocket'] as const);
  const roleStillValid = nextRoles.includes(current.role);
  const nextRole: MapPlayerRole = roleStillValid ? current.role : nextModel ? defaultRoleForModel(nextModel) : defaultRoleForMatchSize(nextSize);

  const allowedRoutes = allowedPrimaryRoutesFor(nextSize, nextRole, nextFamily, nextModel);
  const defaultRoute = defaultPrimaryRouteFor(nextSize, nextRole, nextFamily);
  let nextRoute: MapSpatialRouteId | null = defaultRoute;
  let routeReset = false;

  if (roleStillValid && current.route && allowedRoutes.includes(current.route)) {
    nextRoute = current.route;
  } else if (roleStillValid && current.route && defaultRoute !== null) {
    const normalized = normalizePrimaryRouteId(nextSize, nextRole, current.route, nextFamily, nextModel);
    if (normalized && allowedRoutes.includes(normalized) && isEquivalentSecondaryRoute(current.route, normalized, nextSize, nextRole, nextFamily, nextModel)) {
      nextRoute = normalized;
    } else {
      nextRoute = defaultRoute;
      routeReset = true;
    }
  }

  let notice = '';
  if (!roleStillValid) {
    if (nextSize === '1v1') notice = '1v1 不分站位，已改看单人路线。';
    else if (nextSize === '2v2') notice = '2v2 每队都是边家，已改看边家路线。';
  } else if (routeReset) {
    notice = '原路线在此人数下不可用，已改看默认路线。';
  }

  return {
    nextState: {
      size: nextSize,
      role: nextRole,
      route: nextRoute,
      seed: current.seed,
      herd: current.herd,
    },
    notice,
  };
}

export interface CanonicalizeMapSearchInput {
  readonly params: URLSearchParams;
  readonly rawMap: string | null;
  readonly missing: boolean;
  readonly selectedId: string | null;
  readonly selectedName: string | null;
  readonly availableSizes: readonly MapMatchSize[];
  readonly defaultSize?: MapMatchSize;
  readonly enclosedKind?: EnclosedKind;
  readonly isOpenMap: boolean;
  readonly hasHerdChoice: boolean;
}

export interface CanonicalizeMapSearchResult {
  readonly canonicalParams: URLSearchParams;
  readonly canonicalSearch: string;
  readonly needsClean: boolean;
  readonly parsed: ParsedMapAnalysisParams | null;
}

function result(params: URLSearchParams, parsed: ParsedMapAnalysisParams | null, current: URLSearchParams): CanonicalizeMapSearchResult {
  const canonicalSearch = params.toString();
  return { canonicalParams: params, canonicalSearch, needsClean: canonicalSearch !== current.toString(), parsed };
}

function parseWithInput(input: CanonicalizeMapSearchInput, params: URLSearchParams, defaultSize: MapMatchSize): ParsedMapAnalysisParams {
  return parseMapAnalysisParams(params, {
    availableSizes: input.availableSizes,
    defaultSize,
    enclosedKind: input.enclosedKind,
    mapId: input.selectedId ?? undefined,
    mapName: input.selectedName ?? undefined,
    isOpenMap: input.isOpenMap,
    hasHerdChoice: input.hasHerdChoice,
  });
}

/** 6 键白名单规范化器；废弃策略键、目录键与未知键静默剔除，合法物理键保真，非法物理值回落默认并给提示。 */
export function canonicalizeMapSearchParams(input: CanonicalizeMapSearchInput): CanonicalizeMapSearchResult {
  const { params, rawMap, missing, selectedId, availableSizes } = input;
  const defaultSize = input.defaultSize ?? getDefaultMatchSizeForMap(selectedId, availableSizes);

  if (rawMap !== null && !missing && !selectedId) {
    return { canonicalParams: params, canonicalSearch: params.toString(), needsClean: false, parsed: null };
  }
  if (rawMap !== null && selectedId && rawMap !== selectedId) {
    return { canonicalParams: params, canonicalSearch: params.toString(), needsClean: false, parsed: null };
  }

  if (rawMap === null) {
    const empty = new URLSearchParams();
    let parsed: ParsedMapAnalysisParams | null = null;
    if (selectedId && availableSizes.length > 0) parsed = parseWithInput(input, new URLSearchParams(), defaultSize);
    return result(empty, parsed, params);
  }

  if (missing || !selectedId) {
    const out = new URLSearchParams();
    out.set('map', rawMap);
    return result(out, null, params);
  }

  if (availableSizes.length === 0) {
    const out = new URLSearchParams({ map: selectedId });
    const sizeValues = params.getAll('size');
    const rawSize = sizeValues.length === 1 ? (sizeValues[0]?.trim() ?? '') : '';
    if (isMapMatchSize(rawSize) && rawSize !== DEFAULT_MAP_ANALYSIS_SIZE) out.set('size', rawSize);
    return result(out, null, params);
  }

  const parsed = parseWithInput(input, params, defaultSize);
  return result(
    serializeMapAnalysisParams(selectedId, parsed.state, {
      defaultSize,
      enclosedKind: input.enclosedKind,
      isOpenMap: input.isOpenMap,
      hasHerdChoice: input.hasHerdChoice,
    }),
    parsed,
    params,
  );
}

export function buildMapShareUrlFromSearch(baseHref: string, canonicalSearch: string): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = canonicalSearch ? `/maps?${canonicalSearch.replace(/^\?/u, '')}` : '/maps';
  return url.href;
}

export const buildMapAnalysisShareUrl = (baseHref: string, mapId: string, state: MapAnalysisState, options?: SerializeMapAnalysisOptions): string =>
  buildMapShareUrlFromSearch(baseHref, serializeMapAnalysisParams(mapId, state, options).toString());

export function buildMapSandboxHref(mapId: string, state: Pick<MapAnalysisState, 'size' | 'seed'>): string {
  const sp = new URLSearchParams({ map: mapId });
  if (state.size === '1v1' && state.seed !== DEFAULT_MAP_ANALYSIS_SEED) sp.set('tier', state.seed);
  return `/sandbox?${sp.toString()}`;
}
