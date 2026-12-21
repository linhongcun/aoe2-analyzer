/** 帝王 200 人口稳态 URL 参数轻编解码（零 CORE / eco / production 依赖，可被页面入口安全静态导入）。 */
import { FORMATION_PRODUCTION_ROW_LIMIT } from './formationBatchAlloc';
import type { FormationQueueRowSpec } from './formationBatchRoute';

export const FORMATION_STEADY_QUERY_KEYS = ['sm', 'pace', 'sv', 'sites', 'sw', 'sf', 'stech', 'maha'] as const;
export const FORMATION_STEADY_POP_CAP_MILLI = 200_000;
export const FORMATION_STEADY_DEFAULT_WALK = 3;
export const FORMATION_STEADY_DEFAULT_FARM = 1;
export const FORMATION_STEADY_DEFAULT_PACE = 3;
export const FORMATION_STEADY_DEFAULT_SPLIT = 100;

export type FormationSteadyMode = 'pace' | 'split' | 'bldg';
export type FormationSteadyPace = 4.5 | 3 | 2;
export interface FormationSteadySiteSpec { readonly unit: number; readonly building: number }
export type FormationSteadyTechOverride = readonly number[] | 'none';
export interface FormationSteadyQueryValues {
  readonly mode: FormationSteadyMode;
  readonly paceMinutes: FormationSteadyPace;
  readonly splitVillagerPop: number;
  readonly sites: readonly FormationSteadySiteSpec[];
  readonly walk: number;
  readonly farm: number;
  /** undefined 表示使用阵容默认帝王生产科技；'none' 表示显式清空。 */
  readonly stech?: FormationSteadyTechOverride;
  /** undefined 表示按文明默认（孟加拉帝王开，大乘；其他文明无关）。 */
  readonly mahayana?: boolean;
  /** queue 本身仍由一期 queue 编解码负责，这里只记录 sm=bldg 是否需要它。 */
  readonly requiresQueue: boolean;
}
export type FormationSteadyQuery =
  | { readonly kind: 'valid'; readonly values: FormationSteadyQueryValues }
  | { readonly kind: 'invalid'; readonly reason: string };

export interface FormationSteadySearchParams {
  readonly sm?: string;
  readonly pace?: string;
  readonly sv?: number | string;
  readonly sites?: string;
  readonly sw?: number | string;
  readonly sf?: number | string;
  readonly stech?: string;
  readonly maha?: string;
}

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const DISTANCE_RE = /^\d+(?:\.\d+)?$/;
const TECH_LIST_RE = /^[1-9]\d*(?:\.[1-9]\d*)*$/;

const invalid = (reason: string): FormationSteadyQuery => ({ kind: 'invalid', reason });

function duplicateKey(params: URLSearchParams, key: string): boolean {
  return params.getAll(key).length > 1;
}

function parseDistance(raw: string): number | null {
  if (!DISTANCE_RE.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
}

function parsePace(raw: string): FormationSteadyPace | null {
  return raw === '4.5' ? 4.5 : raw === '3' ? 3 : raw === '2' ? 2 : null;
}

function parseSites(raw: string): FormationSteadySiteSpec[] | null {
  if (!raw) return null;
  const items = raw.split(',');
  if (items.length > FORMATION_PRODUCTION_ROW_LIMIT) return null;
  const seen = new Set<number>();
  const rows: FormationSteadySiteSpec[] = [];
  for (const item of items) {
    const parts = item.split(':');
    if (parts.length !== 2 || !POSITIVE_INT_RE.test(parts[0]!) || !POSITIVE_INT_RE.test(parts[1]!)) return null;
    const unit = Number(parts[0]);
    const building = Number(parts[1]);
    if (!Number.isSafeInteger(unit) || !Number.isSafeInteger(building) || seen.has(unit)) return null;
    seen.add(unit);
    rows.push({ unit, building });
  }
  return rows.length ? rows : null;
}

function parseStech(raw: string): FormationSteadyTechOverride | null {
  if (raw === 'none') return 'none';
  if (!TECH_LIST_RE.test(raw)) return null;
  const ids = raw.split('.').map(Number);
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) return null;
  for (let i = 1; i < ids.length; i += 1) if (ids[i]! <= ids[i - 1]!) return null;
  return ids;
}

export function defaultFormationSteadyValues(queuePresent: boolean): FormationSteadyQueryValues {
  return {
    mode: queuePresent ? 'bldg' : 'pace',
    paceMinutes: FORMATION_STEADY_DEFAULT_PACE,
    splitVillagerPop: FORMATION_STEADY_DEFAULT_SPLIT,
    sites: [],
    walk: FORMATION_STEADY_DEFAULT_WALK,
    farm: FORMATION_STEADY_DEFAULT_FARM,
    requiresQueue: queuePresent,
  };
}

/** 解析帝王稳态键。age !== 4 的清理由导航层负责；本函数仍严格识别坏值，避免坏键被静默洗白。 */
export function parseFormationSteadyParams(params: URLSearchParams): FormationSteadyQuery {
  for (const key of FORMATION_STEADY_QUERY_KEYS) if (duplicateKey(params, key)) return invalid(`链接参数 ${key} 重复。`);

  const hasSm = params.has('sm');
  const rawSm = params.get('sm');
  const mode = !hasSm ? undefined : rawSm === 'pace' || rawSm === 'split' || rawSm === 'bldg' ? rawSm : null;
  if (mode === null) return invalid('链接中的稳态模式无效。');
  const queuePresent = params.has('queue');

  let paceMinutes: FormationSteadyPace = FORMATION_STEADY_DEFAULT_PACE;
  if (params.has('pace')) {
    const parsed = parsePace(params.get('pace')!);
    if (parsed === null) return invalid('链接中的战损节奏无效。');
    paceMinutes = parsed;
  }
  let splitVillagerPop = FORMATION_STEADY_DEFAULT_SPLIT;
  if (params.has('sv')) {
    const raw = params.get('sv')!;
    const n = POSITIVE_INT_RE.test(raw) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(n) || n < 20 || n > 180) return invalid('链接中的目标农人口无效。');
    splitVillagerPop = n;
  }
  let sites: readonly FormationSteadySiteSpec[] = [];
  if (params.has('sites')) {
    const parsed = parseSites(params.get('sites')!);
    if (parsed === null) return invalid('链接中的训练地点参数无效。');
    sites = parsed;
  }
  let walk = FORMATION_STEADY_DEFAULT_WALK;
  if (params.has('sw')) {
    const parsed = parseDistance(params.get('sw')!);
    if (parsed === null) return invalid('链接中的木金石距离无效。');
    walk = parsed;
  }
  let farm = FORMATION_STEADY_DEFAULT_FARM;
  if (params.has('sf')) {
    const parsed = parseDistance(params.get('sf')!);
    if (parsed === null) return invalid('链接中的农田距离无效。');
    farm = parsed;
  }
  let stech: FormationSteadyTechOverride | undefined;
  if (params.has('stech')) {
    const parsed = parseStech(params.get('stech')!);
    if (parsed === null) return invalid('链接中的生产科技覆盖参数无效。');
    stech = parsed;
  }
  let mahayana: boolean | undefined;
  if (params.has('maha')) {
    const raw = params.get('maha');
    if (raw !== '0' && raw !== '1') return invalid('链接中的大乘佛教参数无效。');
    mahayana = raw === '1';
  }

  const effectiveMode: FormationSteadyMode = mode ?? (queuePresent ? 'bldg' : 'pace');
  if (effectiveMode !== 'pace' && params.has('pace')) return invalid('战损节奏仅在按战损节奏模式下有效。');
  if (effectiveMode !== 'split' && params.has('sv')) return invalid('目标农人口仅在按农军人口模式下有效。');
  if (effectiveMode !== 'bldg' && queuePresent) return invalid('生产建筑队列仅在按建筑座数模式下有效。');
  if (effectiveMode === 'bldg' && !queuePresent) return invalid('按建筑座数模式缺少生产建筑队列。');

  return {
    kind: 'valid',
    values: {
      mode: effectiveMode,
      paceMinutes,
      splitVillagerPop,
      sites,
      walk,
      farm,
      ...(stech !== undefined ? { stech } : {}),
      ...(mahayana !== undefined ? { mahayana } : {}),
      requiresQueue: effectiveMode === 'bldg',
    },
  };
}

export function appendFormationSteadySearchParams(query: URLSearchParams, params: FormationSteadySearchParams): void {
  if (params.sm !== undefined) query.set('sm', params.sm);
  if (params.pace !== undefined) query.set('pace', params.pace);
  if (params.sv !== undefined) query.set('sv', String(params.sv));
  if (params.sites !== undefined) query.set('sites', params.sites);
  if (params.sw !== undefined) query.set('sw', String(params.sw));
  if (params.sf !== undefined) query.set('sf', String(params.sf));
  if (params.stech !== undefined) query.set('stech', params.stech);
  if (params.maha !== undefined) query.set('maha', params.maha);
}

export function formatFormationSteadySites(rows: readonly FormationSteadySiteSpec[]): string {
  return rows.map((row) => `${row.unit}:${row.building}`).join(',');
}

export function serializeFormationSteadyKey(query: FormationSteadyQuery): string {
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const v = query.values;
  const stech = v.stech === undefined ? 'default' : v.stech === 'none' ? 'none' : v.stech.join('.');
  return [
    v.mode,
    String(v.paceMinutes),
    String(v.splitVillagerPop),
    formatFormationSteadySites(v.sites),
    String(v.walk),
    String(v.farm),
    stech,
    v.mahayana === undefined ? 'default' : v.mahayana ? '1' : '0',
  ].join('|');
}

export function queueRowsFromSpecs(rows: readonly FormationQueueRowSpec[]): string {
  return rows.map((row) => `${row.unit}:${row.building}:${row.count}`).join(',');
}
