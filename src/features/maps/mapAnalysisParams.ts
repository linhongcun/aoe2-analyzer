/** Issue 1988 纯物理建模 6 键 Canonical URL 编解码、静默清洗与沙盘透传（CORE-free）。 */
import { getMapPhysicalModel } from '../../data/mapModels';
import { DEFAULT_MAP_HERD_PRESET_ID, hasMapHerdChoice, isMapHerdPresetId } from '../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId, MapMatchSize } from '../../domain/mapModelTypes';
import { defaultRoleForMatchSize, defaultRoleForModel, isMapMatchSize, isMapPlayerRole, normalizeRoleForMatchSize, normalizeRoleForModel } from '../../domain/mapSpatial';
import { parseEnumParam, setIfNotDefault } from '../../shared/utils/queryCodec';
import { defaultPrimaryRouteFor, normalizePrimaryRouteId, resolveRouteFamilyForModel } from './mapSpatialUi';
import type { MapAnalysisState } from './mapWorkbenchContract';

export const MAP_URL_CANONICAL_KEYS = ['map', 'size', 'role', 'route', 'seed', 'herd'] as const;
export const MAP_ANALYSIS_CANONICAL_KEYS = ['size', 'role', 'route', 'seed', 'herd'] as const;

export const DEFAULT_MAP_ANALYSIS_SIZE: MapMatchSize = '1v1';
export const DEFAULT_MAP_ANALYSIS_SEED: DistanceTier = 'typical';
export const DEFAULT_MAP_ANALYSIS_HERD: MapHerdPresetId = DEFAULT_MAP_HERD_PRESET_ID;

const VALID_SEEDS = new Set(['min', 'typical', 'max']);

export interface ParseMapAnalysisOptions {
  readonly availableSizes?: readonly MapMatchSize[];
  readonly mapId?: string;
  readonly mapName?: string;
  readonly isOpenMap?: boolean;
  readonly isScatteredNomad?: boolean;
  readonly hasHerdChoice?: boolean;
}
export interface SerializeMapAnalysisOptions {
  readonly isOpenMap?: boolean;
  readonly isScatteredNomad?: boolean;
  readonly hasHerdChoice?: boolean;
}
export interface ParsedMapAnalysisParams {
  readonly state: MapAnalysisState;
  readonly notices: readonly string[];
}

export function parseMapAnalysisParams(params: URLSearchParams, options?: ParseMapAnalysisOptions): ParsedMapAnalysisParams {
  const notices: string[] = [];
  const rawMapId = options?.mapId?.trim() || params.get('map')?.trim() || '';
  const model = rawMapId ? getMapPhysicalModel(rawMapId) : undefined;
  const isOpenMap = options?.isOpenMap ?? model?.topology.enclosedKind === 'open';

  const rawSize = params.get('size')?.trim() ?? '';
  let size: MapMatchSize = DEFAULT_MAP_ANALYSIS_SIZE;
  let downgradedSize = false;
  if (isMapMatchSize(rawSize)) {
    if (options?.availableSizes?.length && !options.availableSizes.includes(rawSize)) {
      size = options.availableSizes[0] ?? DEFAULT_MAP_ANALYSIS_SIZE;
      downgradedSize = true;
      notices.push(`「${options.mapName ?? '当前地图'}」暂仅含 ${size} 物理模型，${rawSize} 尚未建模，已自动切回 ${size}。`);
    } else {
      size = rawSize;
    }
  }

  const sizeModel = rawMapId ? getMapPhysicalModel(rawMapId, size) : undefined;
  const routeFamily = resolveRouteFamilyForModel(sizeModel ?? model, isOpenMap);
  const isNomadLayout = options?.isScatteredNomad ?? (sizeModel?.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  const rawRole = params.get('role');
  const trimmedRole = rawRole?.trim() ?? '';
  const role = isNomadLayout
    ? 'solo'
    : sizeModel
      ? normalizeRoleForModel(sizeModel, rawRole).role
      : normalizeRoleForMatchSize(size, rawRole).role;
  if (!downgradedSize && trimmedRole !== '' && role !== trimmedRole) {
    if (isNomadLayout) {
      notices.push('游牧为 3 散民随机分布开局（无固定边家/内家），已忽略链接中的站位参数并按当前规模全岛实测展示。');
    } else if (isMapPlayerRole(trimmedRole)) {
      notices.push(
        size === '1v1'
          ? '1v1 不区分边家／内家，已自动按 1v1 单人模式展示。'
          : size === '2v2'
            ? '2v2 仅含双边家（无内家），已自动切回「边家」。'
            : `${size} 请按边家或内家视角查看，已自动切回「边家」。`,
      );
    }
  }

  const route = isNomadLayout ? null : normalizePrimaryRouteId(size, role, params.get('route'), routeFamily, sizeModel);
  const seed = parseEnumParam<DistanceTier>(params.get('seed'), VALID_SEEDS, DEFAULT_MAP_ANALYSIS_SEED);
  const rawHerd = params.get('herd')?.trim() ?? '';
  const herd: MapHerdPresetId = isMapHerdPresetId(rawHerd) ? rawHerd : DEFAULT_MAP_ANALYSIS_HERD;
  return { state: { size, role, route, seed, herd }, notices };
}

function hasHerdChoiceFor(mapId: string, explicit?: boolean): boolean {
  if (explicit !== undefined) return explicit;
  const model = getMapPhysicalModel(mapId);
  return model ? hasMapHerdChoice(model) : false;
}

export function serializeMapAnalysisParams(mapId: string, state: MapAnalysisState, options?: SerializeMapAnalysisOptions): URLSearchParams {
  const sizeModel = getMapPhysicalModel(mapId, state.size);
  const model = sizeModel ?? getMapPhysicalModel(mapId);
  const isOpenMap = options?.isOpenMap ?? model?.topology.enclosedKind === 'open';
  const routeFamily = resolveRouteFamilyForModel(model, isOpenMap);
  const isNomadLayout = options?.isScatteredNomad ?? (model?.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  const out = new URLSearchParams({ map: mapId });
  setIfNotDefault(out, 'size', state.size, DEFAULT_MAP_ANALYSIS_SIZE);
  if (!isNomadLayout) {
    const defaultRole = sizeModel ? defaultRoleForModel(sizeModel) : defaultRoleForMatchSize(state.size);
    setIfNotDefault(out, 'role', state.role, defaultRole);
    if (state.size !== '1v1') {
      const normRoute = normalizePrimaryRouteId(state.size, state.role, state.route, routeFamily, sizeModel);
      if (normRoute !== null && normRoute !== defaultPrimaryRouteFor(state.size, state.role, routeFamily)) out.set('route', normRoute);
    }
  }
  setIfNotDefault(out, 'seed', state.seed, DEFAULT_MAP_ANALYSIS_SEED);
  if (!isNomadLayout && hasHerdChoiceFor(mapId, options?.hasHerdChoice)) setIfNotDefault(out, 'herd', state.herd, DEFAULT_MAP_ANALYSIS_HERD);
  return out;
}

export interface CanonicalizeMapSearchInput {
  readonly params: URLSearchParams;
  readonly rawMap: string | null;
  readonly missing: boolean;
  readonly selectedId: string | null;
  readonly selectedName: string | null;
  readonly availableSizes: readonly MapMatchSize[];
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

function parseWithInput(input: CanonicalizeMapSearchInput, params: URLSearchParams): ParsedMapAnalysisParams {
  return parseMapAnalysisParams(params, {
    availableSizes: input.availableSizes,
    mapId: input.selectedId ?? undefined,
    mapName: input.selectedName ?? undefined,
    isOpenMap: input.isOpenMap,
    hasHerdChoice: input.hasHerdChoice,
  });
}

/** 6 键白名单规范化器；废弃策略键与未知键静默剔除，合法物理键保真，非法物理值回落默认。 */
export function canonicalizeMapSearchParams(input: CanonicalizeMapSearchInput): CanonicalizeMapSearchResult {
  const { params, rawMap, missing, selectedId, availableSizes } = input;

  if (rawMap !== null && !missing && !selectedId) {
    return { canonicalParams: params, canonicalSearch: params.toString(), needsClean: false, parsed: null };
  }
  if (rawMap !== null && selectedId && rawMap !== selectedId) {
    return { canonicalParams: params, canonicalSearch: params.toString(), needsClean: false, parsed: null };
  }

  if (rawMap === null) {
    const empty = new URLSearchParams();
    let parsed: ParsedMapAnalysisParams | null = null;
    if (selectedId && availableSizes.length > 0) parsed = parseWithInput(input, new URLSearchParams());
    return result(empty, parsed, params);
  }

  if (missing || !selectedId) {
    const out = new URLSearchParams();
    out.set('map', rawMap);
    return result(out, null, params);
  }

  if (availableSizes.length === 0) {
    const out = new URLSearchParams({ map: selectedId });
    const rawSize = params.get('size')?.trim() ?? '';
    if (isMapMatchSize(rawSize) && rawSize !== DEFAULT_MAP_ANALYSIS_SIZE) out.set('size', rawSize);
    return result(out, null, params);
  }

  const parsed = parseWithInput(input, params);
  return result(serializeMapAnalysisParams(selectedId, parsed.state, { isOpenMap: input.isOpenMap, hasHerdChoice: input.hasHerdChoice }), parsed, params);
}

export function buildMapShareUrlFromSearch(baseHref: string, canonicalSearch: string): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = canonicalSearch ? `/maps?${canonicalSearch.replace(/^\?/, '')}` : '/maps';
  return url.href;
}

export const buildMapAnalysisShareUrl = (baseHref: string, mapId: string, state: MapAnalysisState, options?: SerializeMapAnalysisOptions): string =>
  buildMapShareUrlFromSearch(baseHref, serializeMapAnalysisParams(mapId, state, options).toString());

export function buildMapSandboxHref(mapId: string, state: Pick<MapAnalysisState, 'size' | 'seed'>): string {
  const sp = new URLSearchParams({ map: mapId });
  if (state.size === '1v1' && state.seed !== DEFAULT_MAP_ANALYSIS_SEED) sp.set('tier', state.seed);
  return `/sandbox?${sp.toString()}`;
}
