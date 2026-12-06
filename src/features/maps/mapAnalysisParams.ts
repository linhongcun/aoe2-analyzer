/**
 * 1v1 地图物理工作台 12 键 Canonical URL 编解码与容错清洗（issue 1867 / issue 1908）。
 * 保持 100% CORE-free 与零 ECO 静态可达，供 Maps.tsx 分享回退路径与工作台共享。
 */
import { civByEn } from '../../data';
import { DEFAULT_MAP_HERD_PRESET_ID, isMapHerdPresetId } from '../../domain/mapHerdPresets';
import type { DistanceTier, MapEnemyGoldPosition, MapHerdPresetId } from '../../domain/mapModelTypes';
import type { MapAnalysisAge, MapAnalysisState, MapOverlayBuilding, MapOverlayPosition, MapRelicMinutes } from './mapWorkbenchContract';

export const MAP_ANALYSIS_CANONICAL_KEYS = [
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

/** issue 1868 预留键：与 12 canonical 键严格互斥，serialize 时原样透传 */
export const RESERVED_DOWNSTREAM_KEYS = ['tactic', 'bo', 'mode'] as const;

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
 * 解析并按静态规则清洗 10 个 canonical 参数：
 * - 旧书签键（role/tier/statsMode/statsElo/statsPeriod）静默忽略不报错
 * - 兼容 age=feudal/castle/imperial
 * - 冲突 overlay 自动回退当前合法默认建筑并记录提示
 */
export function parseMapAnalysisParams(params: URLSearchParams): ParsedMapAnalysisParams {
  const notices: string[] = [];
  const seed = parseSeed(params.get('seed'));
  const civ = parseCiv(params.get('civ'));
  const opp = parseCiv(params.get('opp'));
  const age = parseAge(params.get('age'));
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
  const herd = parseHerd(params.get('herd'));
  const goldpos = parseGoldpos(params.get('goldpos'));
  return {
    state: { seed, civ, opp, age, overlay, pos, rtech, builders, relics, rmin, herd, goldpos },
    notices,
  };
}

/**
 * 序列化 10 键 canonical 参数：
 * - 强制写入 map=<mapId>
 * - 默认值全部省略（全默认时输出洁净 map=<mapId>）
 * - 原样透传 currentParams 中的 RESERVED_DOWNSTREAM_KEYS（tactic/bo/mode）
 */
export function serializeMapAnalysisParams(mapId: string, state: MapAnalysisState, currentParams?: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  out.set('map', mapId);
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
  if (state.builders !== DEFAULT_MAP_ANALYSIS_BUILDERS) out.set('builders', String(state.builders));
  if (state.relics !== DEFAULT_MAP_ANALYSIS_RELICS) out.set('relics', String(state.relics));
  if (state.rmin !== DEFAULT_MAP_ANALYSIS_RMIN) out.set('rmin', String(state.rmin));
  if (state.herd !== DEFAULT_MAP_ANALYSIS_HERD) out.set('herd', state.herd);
  if (state.goldpos !== DEFAULT_MAP_ANALYSIS_GOLDPOS) out.set('goldpos', state.goldpos);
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
export function buildMapAnalysisShareUrl(baseHref: string, mapId: string, state: MapAnalysisState, currentParams?: URLSearchParams): string {
  const qs = serializeMapAnalysisParams(mapId, state, currentParams).toString();
  return buildMapShareUrlFromSearch(baseHref, qs);
}
