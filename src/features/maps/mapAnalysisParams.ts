/**
 * 多规模地图物理工作台 15 键 Canonical URL 编解码与容错清洗（issue 1867 / issue 1908 / issue 1952）。
 * 保持 100% CORE-free 与零 ECO 静态可达，供 Maps.tsx 分享回退路径与工作台共享。
 */
import { civByEn } from '../../data';
import { getMapPhysicalModel } from '../../data/mapModels';
import { DEFAULT_MAP_HERD_PRESET_ID, isMapHerdPresetId } from '../../domain/mapHerdPresets';
import type { DistanceTier, MapEnemyGoldPosition, MapHerdPresetId, MapMatchSize } from '../../domain/mapModelTypes';
import { defaultRoleForMatchSize, isMapMatchSize, isMapPlayerRole, normalizeRoleForMatchSize } from '../../domain/mapSpatial';
import { defaultPrimaryRouteFor, normalizePrimaryRouteId } from './mapSpatialUi';
import type { MapAnalysisAge, MapAnalysisState, MapOverlayBuilding, MapOverlayPosition, MapRelicMinutes } from './mapWorkbenchContract';

export const MAP_ANALYSIS_CANONICAL_KEYS = [
  'size',
  'role',
  'route',
  'seed',
  'civ',
  'opp',
  'age',
  'overlay',
  'pos',
  'rtech',
  'builders',
  'relics',
  'rmin',
  'herd',
  'goldpos',
] as const;

/** issue 1868 预留键：与 15 canonical 键严格互斥，serialize 时原样透传 */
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

const VALID_SEEDS: ReadonlySet<string> = new Set(['min', 'typical', 'max']);
const VALID_POSITIONS: ReadonlySet<string> = new Set(['offense', 'defense']);
const VALID_OVERLAYS: ReadonlySet<string> = new Set(['none', '82', '79', '1665']);
const VALID_GOLDPOS: ReadonlySet<string> = new Set(['unknown', 'forward', 'back']);

const LEGACY_AGE_MAP: Readonly<Record<string, MapAnalysisAge>> = {
  '2': 2,
  '3': 3,
  '4': 4,
  feudal: 2,
  castle: 3,
  imperial: 4,
};

const OVERLAY_LABEL: Readonly<Record<'82' | '79' | '1665', string>> = {
  '82': '城堡（82）',
  '79': '瞭望箭塔（79）',
  '1665': '城楼（1665）',
};

export interface ParseMapAnalysisOptions {
  readonly availableSizes?: readonly MapMatchSize[];
  readonly mapName?: string;
  /** 开放图模式：固定 overlay='none'、rtech=[]、goldpos='unknown'，静默忽略闭图参数，绝不输出叠加建筑提示 */
  readonly isOpenMap?: boolean;
}

export interface SerializeMapAnalysisOptions {
  readonly isOpenMap?: boolean;
}

export interface ParsedMapAnalysisParams {
  readonly state: MapAnalysisState;
  readonly notices: readonly string[];
}

export function defaultOverlayFor(civ: string, age: MapAnalysisAge): '82' | '79' | '1665' {
  if (age >= 3) return '82';
  return civ === 'Sicilians' ? '1665' : '79';
}

export function isOverlayAllowedByRules(overlay: MapOverlayBuilding, civ: string, age: MapAnalysisAge): boolean {
  if (overlay === 'none') return true;
  if (overlay === '82') return age >= 3;
  if (overlay === '79') return civ !== 'Sicilians';
  return civ === 'Sicilians';
}

function parseCiv(raw: string | null): string {
  if (!raw) return DEFAULT_MAP_ANALYSIS_CIV;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'Generic') return DEFAULT_MAP_ANALYSIS_CIV;
  return civByEn(trimmed)?.en ?? DEFAULT_MAP_ANALYSIS_CIV;
}

function parseAge(raw: string | null): MapAnalysisAge {
  if (!raw) return DEFAULT_MAP_ANALYSIS_AGE;
  const key = raw.trim().toLowerCase();
  return Object.hasOwn(LEGACY_AGE_MAP, key) ? LEGACY_AGE_MAP[key]! : DEFAULT_MAP_ANALYSIS_AGE;
}

function parseSeed(raw: string | null): DistanceTier {
  if (!raw) return DEFAULT_MAP_ANALYSIS_SEED;
  const trimmed = raw.trim();
  return VALID_SEEDS.has(trimmed) ? (trimmed as DistanceTier) : DEFAULT_MAP_ANALYSIS_SEED;
}

function parsePos(raw: string | null): MapOverlayPosition {
  if (!raw) return DEFAULT_MAP_ANALYSIS_POS;
  const trimmed = raw.trim();
  return VALID_POSITIONS.has(trimmed) ? (trimmed as MapOverlayPosition) : DEFAULT_MAP_ANALYSIS_POS;
}

function parseBuilders(raw: string | null): number {
  if (!raw) return DEFAULT_MAP_ANALYSIS_BUILDERS;
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return DEFAULT_MAP_ANALYSIS_BUILDERS;
  const n = Number(trimmed);
  return n >= MIN_FORWARD_BUILDERS && n <= MAX_FORWARD_BUILDERS ? n : DEFAULT_MAP_ANALYSIS_BUILDERS;
}

function parseRelics(raw: string | null): number {
  if (!raw) return DEFAULT_MAP_ANALYSIS_RELICS;
  const trimmed = raw.trim();
  if (!/^[1-5]$/.test(trimmed)) return DEFAULT_MAP_ANALYSIS_RELICS;
  return Number(trimmed);
}

function parseRmin(raw: string | null): MapRelicMinutes {
  const trimmed = raw?.trim();
  if (trimmed === '20') return 20;
  return DEFAULT_MAP_ANALYSIS_RMIN;
}

function parseHerd(raw: string | null): MapHerdPresetId {
  const trimmed = raw?.trim() ?? '';
  return isMapHerdPresetId(trimmed) ? trimmed : DEFAULT_MAP_ANALYSIS_HERD;
}

function parseGoldpos(raw: string | null): MapEnemyGoldPosition {
  const trimmed = raw?.trim() ?? '';
  return VALID_GOLDPOS.has(trimmed) ? (trimmed as MapEnemyGoldPosition) : DEFAULT_MAP_ANALYSIS_GOLDPOS;
}

function parseRawRtech(raw: string | null, overlay: MapOverlayBuilding): number[] {
  if (!raw || overlay === 'none') return [];
  const ids = new Set<number>();
  for (const part of raw.split(',')) {
    const token = part.trim();
    if (/^[1-9]\d*$/.test(token)) {
      const id = Number(token);
      if (Number.isSafeInteger(id)) ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

/**
 * 解析并按静态规则清洗 15 个 canonical 参数：
 * - size 仅允许 1v1 / 2v2 / 3v3 / 4v4；非法静默回落 1v1，单规模图降级推入诚实提示
 * - role 旧书签 role=self 与非法串静默回落默认角色且零提示；合法角色跨规模冲突推入礼貌提示
 * - route 仅 2v2/3v3/4v4 生效，支持配对副路段（gate/farthest）规范映射为主路段
 * - 兼容 age=feudal/castle/imperial；冲突 overlay 自动回退当前合法默认建筑并记录提示
 */
export function parseMapAnalysisParams(params: URLSearchParams, options?: ParseMapAnalysisOptions): ParsedMapAnalysisParams {
  const notices: string[] = [];
  const rawMapId = params.get('map')?.trim() ?? '';
  const isOpenMap = options?.isOpenMap ?? (rawMapId !== '' && getMapPhysicalModel(rawMapId)?.topology.enclosedKind === 'open');

  const rawSize = params.get('size')?.trim() ?? '';
  let size: MapMatchSize = DEFAULT_MAP_ANALYSIS_SIZE;
  let downgradedSize = false;
  if (isMapMatchSize(rawSize)) {
    if (options?.availableSizes && options.availableSizes.length > 0 && !options.availableSizes.includes(rawSize)) {
      const fallbackSize = options.availableSizes[0] ?? DEFAULT_MAP_ANALYSIS_SIZE;
      size = fallbackSize;
      downgradedSize = true;
      const mapLabel = options.mapName ?? '当前地图';
      notices.push(`「${mapLabel}」暂仅含 ${fallbackSize} 物理模型，${rawSize} 尚未建模，已自动切回 ${fallbackSize}。`);
    } else {
      size = rawSize;
    }
  }

  const rawRole = params.get('role');
  const trimmedRole = rawRole?.trim() ?? '';
  const normRole = normalizeRoleForMatchSize(size, rawRole);
  const role = normRole.role;
  if (!isOpenMap && !downgradedSize && trimmedRole !== '' && isMapPlayerRole(trimmedRole) && normRole.role !== trimmedRole) {
    if (size === '1v1') {
      notices.push('1v1 不区分边家／内家，已自动按 1v1 单人模式展示。');
    } else if (size === '2v2') {
      notices.push('2v2 仅含双边家（无内家），已自动切回「边家」。');
    } else {
      notices.push(`${size} 请按边家或内家视角查看，已自动切回「边家」。`);
    }
  }

  const route = isOpenMap ? null : normalizePrimaryRouteId(size, role, params.get('route'));
  const seed = parseSeed(params.get('seed'));
  const civ = parseCiv(params.get('civ'));
  const opp = parseCiv(params.get('opp'));
  const age = parseAge(params.get('age'));
  const herd = parseHerd(params.get('herd'));
  if (isOpenMap) {
    return {
      state: {
        size,
        role,
        route,
        seed,
        civ,
        opp,
        age,
        overlay: 'none',
        pos: DEFAULT_MAP_ANALYSIS_POS,
        rtech: [],
        builders: DEFAULT_MAP_ANALYSIS_BUILDERS,
        relics: DEFAULT_MAP_ANALYSIS_RELICS,
        rmin: DEFAULT_MAP_ANALYSIS_RMIN,
        herd,
        goldpos: DEFAULT_MAP_ANALYSIS_GOLDPOS,
      },
      notices,
    };
  }
  const pos = parsePos(params.get('pos'));
  const fallbackOverlay = defaultOverlayFor(civ, age);
  const rawOverlay = params.get('overlay')?.trim() ?? '';
  let overlay: MapOverlayBuilding = fallbackOverlay;
  if (rawOverlay && VALID_OVERLAYS.has(rawOverlay)) {
    const candidate = rawOverlay as MapOverlayBuilding;
    if (isOverlayAllowedByRules(candidate, civ, age)) {
      overlay = candidate;
    } else {
      overlay = fallbackOverlay;
      if (candidate !== 'none') {
        notices.push(`叠加建筑已由${OVERLAY_LABEL[candidate]}切换为${OVERLAY_LABEL[fallbackOverlay]}。`);
      }
    }
  }
  const rtech = parseRawRtech(params.get('rtech'), overlay);
  const builders = parseBuilders(params.get('builders'));
  const relics = parseRelics(params.get('relics'));
  const rmin = parseRmin(params.get('rmin'));
  const goldpos = parseGoldpos(params.get('goldpos'));
  return {
    state: { size, role, route, seed, civ, opp, age, overlay, pos, rtech, builders, relics, rmin, herd, goldpos },
    notices,
  };
}

/**
 * 序列化 canonical 参数：
 * - 强制写入 map=<mapId>
 * - 开放图仅输出 map + 非默认 seed / civ / opp / age / herd，严禁泄露闭图专属键
 * - 默认值全部省略（1v1 全默认输出洁净 map=<mapId>）
 * - 2v2/3v3/4v4 省略 1v1 专属时间账键（builders / relics / rmin）
 * - 原样透传 currentParams 中的 RESERVED_DOWNSTREAM_KEYS（tactic/bo/mode）
 */
export function serializeMapAnalysisParams(
  mapId: string,
  state: MapAnalysisState,
  currentParams?: URLSearchParams,
  options?: SerializeMapAnalysisOptions,
): URLSearchParams {
  const isOpenMap = options?.isOpenMap ?? getMapPhysicalModel(mapId)?.topology.enclosedKind === 'open';
  const out = new URLSearchParams();
  out.set('map', mapId);
  if (isOpenMap) {
    if (state.seed !== DEFAULT_MAP_ANALYSIS_SEED) out.set('seed', state.seed);
    if (state.civ !== DEFAULT_MAP_ANALYSIS_CIV) out.set('civ', state.civ);
    if (state.opp !== DEFAULT_MAP_ANALYSIS_CIV) out.set('opp', state.opp);
    if (state.age !== DEFAULT_MAP_ANALYSIS_AGE) out.set('age', String(state.age));
    if (state.herd !== DEFAULT_MAP_ANALYSIS_HERD) out.set('herd', state.herd);
  } else {
    if (state.size !== DEFAULT_MAP_ANALYSIS_SIZE) out.set('size', state.size);
    const defRole = defaultRoleForMatchSize(state.size);
    if (state.role !== defRole) out.set('role', state.role);
    if (state.size !== '1v1') {
      const defRoute = defaultPrimaryRouteFor(state.size, state.role);
      const normRoute = normalizePrimaryRouteId(state.size, state.role, state.route);
      if (normRoute !== null && normRoute !== defRoute) out.set('route', normRoute);
    }
    if (state.seed !== DEFAULT_MAP_ANALYSIS_SEED) out.set('seed', state.seed);
    if (state.civ !== DEFAULT_MAP_ANALYSIS_CIV) out.set('civ', state.civ);
    if (state.opp !== DEFAULT_MAP_ANALYSIS_CIV) out.set('opp', state.opp);
    if (state.age !== DEFAULT_MAP_ANALYSIS_AGE) out.set('age', String(state.age));
    const defOverlay = defaultOverlayFor(state.civ, state.age);
    if (state.overlay !== defOverlay) out.set('overlay', state.overlay);
    if (state.pos !== DEFAULT_MAP_ANALYSIS_POS) out.set('pos', state.pos);
    if (state.overlay !== 'none' && state.rtech.length > 0) {
      const sorted = [...new Set(state.rtech)].filter((id) => Number.isSafeInteger(id) && id > 0).sort((a, b) => a - b);
      if (sorted.length > 0) out.set('rtech', sorted.join(','));
    }
    if (state.size === '1v1') {
      if (state.builders !== DEFAULT_MAP_ANALYSIS_BUILDERS) out.set('builders', String(state.builders));
      if (state.relics !== DEFAULT_MAP_ANALYSIS_RELICS) out.set('relics', String(state.relics));
      if (state.rmin !== DEFAULT_MAP_ANALYSIS_RMIN) out.set('rmin', String(state.rmin));
    }
    if (state.herd !== DEFAULT_MAP_ANALYSIS_HERD) out.set('herd', state.herd);
    if (state.goldpos !== DEFAULT_MAP_ANALYSIS_GOLDPOS) out.set('goldpos', state.goldpos);
  }
  if (currentParams) {
    for (const key of RESERVED_DOWNSTREAM_KEYS) {
      const value = currentParams.get(key);
      if (value !== null) out.set(key, value);
    }
  }
  return out;
}

/** 依据已有规范化查询串构造可分享完整 Hash URL，清空外部 search 以保 Pages 子路径兼容 */
export function buildMapShareUrlFromSearch(baseHref: string, canonicalSearch: string): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = `/maps?${canonicalSearch.replace(/^\?/, '')}`;
  return url.href;
}

/** 构造规范化分享链接（工作台未就绪时的回退路径及单测入口） */
export function buildMapAnalysisShareUrl(
  baseHref: string,
  mapId: string,
  state: MapAnalysisState,
  currentParams?: URLSearchParams,
  options?: SerializeMapAnalysisOptions,
): string {
  const qs = serializeMapAnalysisParams(mapId, state, currentParams, options).toString();
  return buildMapShareUrlFromSearch(baseHref, qs);
}
