/** 纯物理建模 6 键 Canonical URL 编解码、无效条件校验提示、同图切档保留与沙盘透传（CORE-free）。 */
import { getMapModelIndex } from '../../data/mapModelsIndex';
import { buildDomainMapSandboxHref, serializeCanonicalMapDetailParams } from '../../domain/mapDetailHref';
import { DEFAULT_MAP_HERD_PRESET_ID, isMapHerdPresetId } from '../../domain/mapHerdPresets';
import type { DistanceTier, EnclosedKind, MapHerdPresetId, MapMatchSize, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';
import {
  defaultRoleForMatchSize,
  defaultRoleForModel,
  getAvailableRolesForModel,
  getDefaultMatchSizeForMap,
  isMapMatchSize,
  lookupMapModelSync,
  normalizeRoleForMatchSize,
  normalizeRoleForModel,
} from '../../domain/mapSpatial';
import { parseEnumParam } from '../../domain/shared/queryCodec';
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
  if (rawValues.length > 1) return { kind: 'error', reason: 'conflict', rawMap: rawValues.join(',') };
  const raw = rawValues[0] ?? '';
  if (raw.trim() === '') return { kind: 'error', reason: 'missing', rawMap: raw };
  return knownIds.includes(raw) ? { kind: 'valid', id: raw } : { kind: 'error', reason: 'unknown', rawMap: raw };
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

function readSingleParam(params: URLSearchParams, key: string): { readonly count: number; readonly raw: string } {
  const vals = params.getAll(key);
  return { count: vals.length, raw: vals.length === 1 ? (vals[0]?.trim() ?? '') : '' };
}

function isEquivalentSecondaryRoute(
  rawRoute: string,
  normalized: MapSpatialRouteId | null,
  size: MapMatchSize,
  role: MapPlayerRole,
  routeFamily: ReturnType<typeof resolveRouteFamilyForModel>,
  model?: MapPhysicalModel,
): boolean {
  if (!normalized || rawRoute === normalized) return true;
  if (allowedPrimaryRoutesFor(size, role, routeFamily, model).includes(rawRoute as MapSpatialRouteId)) return true;
  return (
    (rawRoute.endsWith('_gate') && normalized === (`${rawRoute.slice(0, -5)}_wall` as MapSpatialRouteId)) ||
    (rawRoute.endsWith('_relic_farthest') && normalized === (`${rawRoute.slice(0, -9)}_nearest` as MapSpatialRouteId))
  );
}

function hasHerdChoiceFor(mapId: string, defaultSize: MapMatchSize, explicit?: boolean): boolean {
  if (explicit !== undefined) return explicit;
  if (!mapId) return true;
  const idx = getMapModelIndex(mapId, defaultSize);
  return Boolean(idx?.hasHerdChoice);
}

export function parseMapAnalysisParams(params: URLSearchParams, options?: ParseMapAnalysisOptions): ParsedMapAnalysisParams {
  const invalidFields: string[] = [];
  const rawMapId = options?.mapId?.trim() || params.get('map')?.trim() || '';
  const defaultSize = options?.defaultSize ?? getDefaultMatchSizeForMap(rawMapId, options?.availableSizes);
  const model = rawMapId ? (lookupMapModelSync(rawMapId, defaultSize) ?? lookupMapModelSync(rawMapId, '1v1')) : undefined;
  const idx = rawMapId ? getMapModelIndex(rawMapId, defaultSize) : undefined;
  const isOpenMap = options?.isOpenMap ?? (model?.topology.enclosedKind ?? idx?.enclosedKind) === 'open';

  const sizeP = readSingleParam(params, 'size');
  const fallbackSize =
    options?.availableSizes?.length && !options.availableSizes.includes(defaultSize) ? (options.availableSizes[0] ?? defaultSize) : defaultSize;
  let size: MapMatchSize = fallbackSize;
  if (sizeP.count > 1 || (sizeP.count === 1 && (!isMapMatchSize(sizeP.raw) || (options?.availableSizes?.length && !options.availableSizes.includes(sizeP.raw))))) {
    invalidFields.push('人数');
  } else if (sizeP.count === 1 && isMapMatchSize(sizeP.raw)) {
    size = sizeP.raw;
  }

  const sizeModel = rawMapId ? lookupMapModelSync(rawMapId, size) : undefined;
  const sizeIdx = rawMapId ? getMapModelIndex(rawMapId, size) : undefined;
  const enclosedKind = options?.enclosedKind ?? sizeModel?.topology.enclosedKind ?? sizeIdx?.enclosedKind ?? model?.topology.enclosedKind;
  const routeFamily = resolveRouteFamilyForModel(sizeModel ?? model, isOpenMap, enclosedKind);
  const isNomadLayout = options?.isScatteredNomad ?? (sizeModel ? (sizeModel.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad' : Boolean(sizeIdx?.isScatteredNomad));

  const roleP = readSingleParam(params, 'role');
  const role: MapPlayerRole = isNomadLayout
    ? 'solo'
    : sizeModel
      ? normalizeRoleForModel(sizeModel, roleP.count === 1 ? roleP.raw : null).role
      : normalizeRoleForMatchSize(size, roleP.count === 1 ? roleP.raw : null).role;
  if (roleP.count > 1 || (roleP.count === 1 && (roleP.raw === '' || (isNomadLayout ? roleP.raw !== 'solo' : roleP.raw !== role)))) {
    invalidFields.push('站位');
  }

  const routeP = readSingleParam(params, 'route');
  const route = isNomadLayout ? null : normalizePrimaryRouteId(size, role, routeP.raw || null, routeFamily, sizeModel);
  if (routeP.count > 1 || (routeP.count === 1 && (routeP.raw === '' || isNomadLayout || route === null || !isEquivalentSecondaryRoute(routeP.raw, route, size, role, routeFamily, sizeModel)))) {
    invalidFields.push('路线');
  }

  const seedP = readSingleParam(params, 'seed');
  const seed = parseEnumParam<DistanceTier>(seedP.raw || null, VALID_SEEDS, DEFAULT_MAP_ANALYSIS_SEED);
  if (seedP.count > 1 || (seedP.count === 1 && !VALID_SEEDS.has(seedP.raw))) invalidFields.push('距离档位');

  const hasHerd = !isNomadLayout && hasHerdChoiceFor(rawMapId, defaultSize, options?.hasHerdChoice);
  const herdP = readSingleParam(params, 'herd');
  const herd: MapHerdPresetId = hasHerd && isMapHerdPresetId(herdP.raw) ? herdP.raw : DEFAULT_MAP_ANALYSIS_HERD;
  if (herdP.count > 1 || (herdP.count === 1 && (herdP.raw === '' || !isMapHerdPresetId(herdP.raw) || (!hasHerd && herdP.raw !== DEFAULT_MAP_ANALYSIS_HERD)))) {
    invalidFields.push('牲畜');
  }

  return {
    state: { size, role, route, seed, herd },
    notices: invalidFields.length > 0 ? [`${invalidFields.join('、')}与当前地图或人数不符，已按有效条件显示。`] : [],
    invalidFields,
  };
}

export function serializeMapAnalysisParams(mapId: string, state: MapAnalysisState, options?: SerializeMapAnalysisOptions): URLSearchParams {
  return (
    serializeCanonicalMapDetailParams({
      mapId,
      size: state.size,
      role: state.role,
      route: state.route,
      seed: state.seed,
      herd: state.herd,
      options: {
        defaultSize: options?.defaultSize,
        enclosedKind: options?.enclosedKind ?? (options?.isOpenMap ? 'open' : undefined),
        isScatteredNomad: options?.isScatteredNomad,
        hasHerdChoice: options?.hasHerdChoice,
      },
    }) ?? new URLSearchParams({ map: mapId })
  );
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
  if (isScatteredNomad) return { nextState: { ...current, size: nextSize, role: 'solo', route: null }, notice: '' };

  const nextModel = lookupMapModelSync(mapId, nextSize);
  const nextIdx = getMapModelIndex(mapId, nextSize);
  const nextFamily = resolveRouteFamilyForModel(nextModel, isOpenMap, nextIdx?.enclosedKind);
  const nextRoles = nextModel
    ? getAvailableRolesForModel(nextModel)
    : nextIdx
      ? nextIdx.availableRoles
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
      routeReset = true;
    }
  }

  const notice = !roleStillValid
    ? nextSize === '1v1'
      ? '1v1 不分站位，已改看单人路线。'
      : nextSize === '2v2'
        ? '2v2 每队都是边家，已改看边家路线。'
        : ''
    : routeReset
      ? '原路线在此人数下不可用，已改看默认路线。'
      : '';
  return { nextState: { ...current, size: nextSize, role: nextRole, route: nextRoute }, notice };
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

const makeCanonResult = (params: URLSearchParams, parsed: ParsedMapAnalysisParams | null, current: URLSearchParams): CanonicalizeMapSearchResult => {
  const canonicalSearch = params.toString();
  return { canonicalParams: params, canonicalSearch, needsClean: canonicalSearch !== current.toString(), parsed };
};

const parseWithInput = (input: CanonicalizeMapSearchInput, params: URLSearchParams, defaultSize: MapMatchSize) =>
  parseMapAnalysisParams(params, {
    availableSizes: input.availableSizes,
    defaultSize,
    enclosedKind: input.enclosedKind,
    mapId: input.selectedId ?? undefined,
    mapName: input.selectedName ?? undefined,
    isOpenMap: input.isOpenMap,
    hasHerdChoice: input.hasHerdChoice,
  });

/** 6 键白名单规范化器；废弃策略键、目录键与未知键静默剔除，合法物理键保真，非法物理值回落默认并给提示。 */
export function canonicalizeMapSearchParams(input: CanonicalizeMapSearchInput): CanonicalizeMapSearchResult {
  const { params, rawMap, missing, selectedId, availableSizes } = input;
  const defaultSize = input.defaultSize ?? getDefaultMatchSizeForMap(selectedId, availableSizes);
  if (rawMap !== null && ((!missing && !selectedId) || (selectedId && rawMap !== selectedId))) {
    return { canonicalParams: params, canonicalSearch: params.toString(), needsClean: false, parsed: null };
  }
  if (rawMap === null) {
    const parsed = selectedId && availableSizes.length > 0 ? parseWithInput(input, new URLSearchParams(), defaultSize) : null;
    return makeCanonResult(new URLSearchParams(), parsed, params);
  }
  if (missing || !selectedId) return makeCanonResult(new URLSearchParams({ map: rawMap }), null, params);
  if (availableSizes.length === 0) {
    const out = new URLSearchParams({ map: selectedId });
    const sizeP = readSingleParam(params, 'size');
    if (isMapMatchSize(sizeP.raw) && sizeP.raw !== DEFAULT_MAP_ANALYSIS_SIZE) out.set('size', sizeP.raw);
    return makeCanonResult(out, null, params);
  }
  const parsed = parseWithInput(input, params, defaultSize);
  return makeCanonResult(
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

export const buildMapSandboxHref = (
  mapId: string,
  state: Pick<MapAnalysisState, 'size' | 'seed'> & Partial<Pick<MapAnalysisState, 'role' | 'route' | 'herd'>>,
  mode?: 'same_size' | 'convert_to_1v1',
): string => buildDomainMapSandboxHref(mapId, state, mode);
