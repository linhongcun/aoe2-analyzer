/** 多规模地图物理工作台 15 键 Canonical URL 编解码与容错清洗（issue 1867 / 1908 / 1952，CORE-free）。 */
import { civByEn } from '../../data';
import { getMapPhysicalModel } from '../../data/mapModels';
import { DEFAULT_MAP_HERD_PRESET_ID, isMapHerdPresetId } from '../../domain/mapHerdPresets';
import type { DistanceTier, MapEnemyGoldPosition, MapHerdPresetId, MapMatchSize } from '../../domain/mapModelTypes';
import { defaultRoleForMatchSize, isMapMatchSize, isMapPlayerRole, normalizeRoleForMatchSize } from '../../domain/mapSpatial';
import { parseEnumParam, parsePosInt, parsePosIntCsv, setIfNotDefault } from '../../shared/utils/queryCodec';
import { defaultPrimaryRouteFor, normalizePrimaryRouteId } from './mapSpatialUi';
import type { MapAnalysisAge, MapAnalysisState, MapOverlayBuilding, MapOverlayPosition, MapRelicMinutes } from './mapWorkbenchContract';

export const MAP_ANALYSIS_CANONICAL_KEYS = [
  'size', 'role', 'route', 'seed', 'civ', 'opp', 'age', 'overlay', 'pos', 'rtech', 'builders', 'relics', 'rmin', 'herd', 'goldpos',
] as const;
export const RESERVED_DOWNSTREAM_KEYS = ['tactic', 'bo', 'mode'] as const;

export const DEFAULT_MAP_ANALYSIS_SIZE: MapMatchSize = '1v1';
export const DEFAULT_MAP_ANALYSIS_CIV = 'Franks';
export const DEFAULT_MAP_ANALYSIS_AGE: MapAnalysisAge = 3;
export const DEFAULT_MAP_ANALYSIS_SEED: DistanceTier = 'typical';
export const DEFAULT_MAP_ANALYSIS_POS: MapOverlayPosition = 'offense';
export const DEFAULT_MAP_ANALYSIS_BUILDERS = 8;
export const DEFAULT_MAP_ANALYSIS_RELICS = 3;
export const DEFAULT_MAP_ANALYSIS_RMIN: MapRelicMinutes = 10;
export const DEFAULT_MAP_ANALYSIS_HERD: MapHerdPresetId = DEFAULT_MAP_HERD_PRESET_ID;
export const DEFAULT_MAP_ANALYSIS_GOLDPOS: MapEnemyGoldPosition = 'unknown';
export const MIN_FORWARD_BUILDERS = 1;
export const MAX_FORWARD_BUILDERS = 20;

const VALID_SEEDS = new Set(['min', 'typical', 'max']);
const VALID_POSITIONS = new Set(['offense', 'defense']);
const VALID_OVERLAYS = new Set(['none', '82', '79', '1665']);
const VALID_GOLDPOS = new Set(['unknown', 'forward', 'back']);
const LEGACY_AGE_MAP: Readonly<Record<string, MapAnalysisAge>> = { '2': 2, '3': 3, '4': 4, feudal: 2, castle: 3, imperial: 4 };
const OVERLAY_LABEL: Readonly<Record<'82' | '79' | '1665', string>> = { '82': '城堡（82）', '79': '瞭望箭塔（79）', '1665': '城楼（1665）' };

export interface ParseMapAnalysisOptions { readonly availableSizes?: readonly MapMatchSize[]; readonly mapName?: string; readonly isOpenMap?: boolean; }
export interface SerializeMapAnalysisOptions { readonly isOpenMap?: boolean; }
export interface ParsedMapAnalysisParams { readonly state: MapAnalysisState; readonly notices: readonly string[]; }

export const defaultOverlayFor = (civ: string, age: MapAnalysisAge): '82' | '79' | '1665' => (age >= 3 ? '82' : civ === 'Sicilians' ? '1665' : '79');

export function isOverlayAllowedByRules(overlay: MapOverlayBuilding, civ: string, age: MapAnalysisAge): boolean {
  return overlay === 'none' || (overlay === '82' ? age >= 3 : overlay === '79' ? civ !== 'Sicilians' : civ === 'Sicilians');
}

function parseCiv(raw: string | null): string {
  const t = raw?.trim() ?? '';
  return !t || t === 'Generic' ? DEFAULT_MAP_ANALYSIS_CIV : (civByEn(t)?.en ?? DEFAULT_MAP_ANALYSIS_CIV);
}

function parseAge(raw: string | null): MapAnalysisAge {
  const k = raw?.trim().toLowerCase() ?? '';
  return Object.hasOwn(LEGACY_AGE_MAP, k) ? LEGACY_AGE_MAP[k]! : DEFAULT_MAP_ANALYSIS_AGE;
}

export function parseMapAnalysisParams(params: URLSearchParams, options?: ParseMapAnalysisOptions): ParsedMapAnalysisParams {
  const notices: string[] = [];
  const rawMapId = params.get('map')?.trim() ?? '';
  const isOpenMap = options?.isOpenMap ?? (rawMapId !== '' && getMapPhysicalModel(rawMapId)?.topology.enclosedKind === 'open');

  const rawSize = params.get('size')?.trim() ?? '';
  let size: MapMatchSize = DEFAULT_MAP_ANALYSIS_SIZE;
  let downgradedSize = false;
  if (isMapMatchSize(rawSize)) {
    if (options?.availableSizes?.length && !options.availableSizes.includes(rawSize)) {
      size = options.availableSizes[0] ?? DEFAULT_MAP_ANALYSIS_SIZE;
      downgradedSize = true;
      notices.push(`「${options.mapName ?? '当前地图'}」暂仅含 ${size} 物理模型，${rawSize} 尚未建模，已自动切回 ${size}。`);
    } else size = rawSize;
  }

  const rawRole = params.get('role'), trimmedRole = rawRole?.trim() ?? '';
  const role = normalizeRoleForMatchSize(size, rawRole).role;
  if (!isOpenMap && !downgradedSize && trimmedRole && isMapPlayerRole(trimmedRole) && role !== trimmedRole) {
    notices.push(
      size === '1v1' ? '1v1 不区分边家／内家，已自动按 1v1 单人模式展示。' :
      size === '2v2' ? '2v2 仅含双边家（无内家），已自动切回「边家」。' : `${size} 请按边家或内家视角查看，已自动切回「边家」。`,
    );
  }

  const route = isOpenMap ? null : normalizePrimaryRouteId(size, role, params.get('route'));
  const seed = parseEnumParam<DistanceTier>(params.get('seed'), VALID_SEEDS, DEFAULT_MAP_ANALYSIS_SEED);
  const civ = parseCiv(params.get('civ'));
  const opp = parseCiv(params.get('opp'));
  const age = parseAge(params.get('age'));
  const rawHerd = params.get('herd')?.trim() ?? '';
  const herd: MapHerdPresetId = isMapHerdPresetId(rawHerd) ? rawHerd : DEFAULT_MAP_ANALYSIS_HERD;

  if (isOpenMap) {
    return {
      state: {
        size, role, route, seed, civ, opp, age, overlay: 'none', pos: DEFAULT_MAP_ANALYSIS_POS, rtech: [],
        builders: DEFAULT_MAP_ANALYSIS_BUILDERS, relics: DEFAULT_MAP_ANALYSIS_RELICS, rmin: DEFAULT_MAP_ANALYSIS_RMIN, herd, goldpos: DEFAULT_MAP_ANALYSIS_GOLDPOS,
      },
      notices,
    };
  }

  const pos = parseEnumParam<MapOverlayPosition>(params.get('pos'), VALID_POSITIONS, DEFAULT_MAP_ANALYSIS_POS);
  const fallbackOverlay = defaultOverlayFor(civ, age);
  const rawOverlay = params.get('overlay')?.trim() ?? '';
  let overlay: MapOverlayBuilding = fallbackOverlay;
  if (rawOverlay && VALID_OVERLAYS.has(rawOverlay)) {
    const candidate = rawOverlay as MapOverlayBuilding;
    if (isOverlayAllowedByRules(candidate, civ, age)) overlay = candidate;
    else if (candidate !== 'none') notices.push(`叠加建筑已由${OVERLAY_LABEL[candidate]}切换为${OVERLAY_LABEL[fallbackOverlay]}。`);
  }
  const rtech = overlay === 'none' ? [] : parsePosIntCsv(params.get('rtech'));
  const builders = parsePosInt(params.get('builders')?.trim(), MIN_FORWARD_BUILDERS, MAX_FORWARD_BUILDERS) ?? DEFAULT_MAP_ANALYSIS_BUILDERS;
  const relics = parsePosInt(params.get('relics')?.trim(), 1, 5) ?? DEFAULT_MAP_ANALYSIS_RELICS;
  const rmin: MapRelicMinutes = params.get('rmin')?.trim() === '20' ? 20 : DEFAULT_MAP_ANALYSIS_RMIN;
  const goldpos = parseEnumParam<MapEnemyGoldPosition>(params.get('goldpos'), VALID_GOLDPOS, DEFAULT_MAP_ANALYSIS_GOLDPOS);
  return { state: { size, role, route, seed, civ, opp, age, overlay, pos, rtech, builders, relics, rmin, herd, goldpos }, notices };
}

export function serializeMapAnalysisParams(
  mapId: string, state: MapAnalysisState, currentParams?: URLSearchParams, options?: SerializeMapAnalysisOptions,
): URLSearchParams {
  const isOpenMap = options?.isOpenMap ?? getMapPhysicalModel(mapId)?.topology.enclosedKind === 'open';
  const out = new URLSearchParams({ map: mapId });
  if (!isOpenMap) {
    setIfNotDefault(out, 'size', state.size, DEFAULT_MAP_ANALYSIS_SIZE);
    setIfNotDefault(out, 'role', state.role, defaultRoleForMatchSize(state.size));
    if (state.size !== '1v1') {
      const normRoute = normalizePrimaryRouteId(state.size, state.role, state.route);
      if (normRoute !== null && normRoute !== defaultPrimaryRouteFor(state.size, state.role)) out.set('route', normRoute);
    }
  }
  setIfNotDefault(out, 'seed', state.seed, DEFAULT_MAP_ANALYSIS_SEED);
  setIfNotDefault(out, 'civ', state.civ, DEFAULT_MAP_ANALYSIS_CIV);
  setIfNotDefault(out, 'opp', state.opp, DEFAULT_MAP_ANALYSIS_CIV);
  setIfNotDefault(out, 'age', state.age, DEFAULT_MAP_ANALYSIS_AGE);
  if (!isOpenMap) {
    setIfNotDefault(out, 'overlay', state.overlay, defaultOverlayFor(state.civ, state.age));
    setIfNotDefault(out, 'pos', state.pos, DEFAULT_MAP_ANALYSIS_POS);
    if (state.overlay !== 'none' && state.rtech.length > 0) {
      const sorted = [...new Set(state.rtech)].filter((id) => Number.isSafeInteger(id) && id > 0).sort((a, b) => a - b);
      if (sorted.length) out.set('rtech', sorted.join(','));
    }
    if (state.size === '1v1') {
      setIfNotDefault(out, 'builders', state.builders, DEFAULT_MAP_ANALYSIS_BUILDERS);
      setIfNotDefault(out, 'relics', state.relics, DEFAULT_MAP_ANALYSIS_RELICS);
      setIfNotDefault(out, 'rmin', state.rmin, DEFAULT_MAP_ANALYSIS_RMIN);
    }
  }
  setIfNotDefault(out, 'herd', state.herd, DEFAULT_MAP_ANALYSIS_HERD);
  if (!isOpenMap) setIfNotDefault(out, 'goldpos', state.goldpos, DEFAULT_MAP_ANALYSIS_GOLDPOS);
  if (currentParams) for (const key of RESERVED_DOWNSTREAM_KEYS) { const v = currentParams.get(key); if (v !== null) out.set(key, v); }
  return out;
}

export function buildMapShareUrlFromSearch(baseHref: string, canonicalSearch: string): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = `/maps?${canonicalSearch.replace(/^\?/, '')}`;
  return url.href;
}

export const buildMapAnalysisShareUrl = (
  baseHref: string, mapId: string, state: MapAnalysisState, currentParams?: URLSearchParams, options?: SerializeMapAnalysisOptions,
): string => buildMapShareUrlFromSearch(baseHref, serializeMapAnalysisParams(mapId, state, currentParams, options).toString());
