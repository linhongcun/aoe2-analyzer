/** 帝王 200 人口稳态 URL 参数轻编解码（零 CORE / eco / production 依赖，可被页面入口安全静态导入）。 */
import { FORMATION_PRODUCTION_ROW_LIMIT } from './formationBatchAlloc';
import type { FormationQueueRowSpec } from './formationBatchRoute';
import { SPLIT_NO_FACILITY_MIN } from './formationSplitBounds';
import {
  parseFrontlineParams,
  serializeFrontlineKey,
  type FrontlineBuildingRow,
} from './frontlineRoute';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_RELIC_MAX,
  SUPPLY_TUNTIAN_MAX,
} from './productionSupplyTypes';
import type { GatherRes } from './realCost';

export const FORMATION_STEADY_QUERY_KEYS = [
  'sm', 'pace', 'sv', 'sites', 'sw', 'sf', 'stech', 'maha',
  'reseed',
  'relics', 'ath', 'feit', 'fc', 'msheep', 'mcow', 'tunt', 'vin', 'pm', 'tuntian',
  'fb', 'fb455',
] as const;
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
  /** 是否计入农田补种木耗闭环（issue 2584，默认关）。 */
  readonly closeFarmReseed: boolean;
  /** 圣物数量（0..20，默认 0）。 */
  readonly relics: number;
  /** 无神论（默认关）。 */
  readonly atheism: boolean;
  /** 葡萄牙大商站座数（0..10，默认 0）。 */
  readonly feitoria: number;
  /** 格鲁吉亚强化教堂光环覆盖资源（按 LEDGER_RESOURCE_ORDER 归一）。 */
  readonly churchAura: readonly GatherRes[];
  /** 瞿折罗磨坊绵羊数量（0..30，默认 0）。 */
  readonly millSheep: number;
  /** 瞿折罗磨坊牛数量（0..30，默认 0）。 */
  readonly millCows: number;
  /** 魏屯田开关（默认关）。 */
  readonly tuntian: boolean;
  /** 魏屯田合资格陆军存量（0..200，默认 0）。 */
  readonly tuntianSoldiers: number;
  /** 勃艮第葡萄园开关（默认关）。 */
  readonly vineyards: boolean;
  /** 越南纸币开关（默认关）。 */
  readonly paperMoney: boolean;
  /** 前线拍防御建筑计划（仅帝王外算另计，issue 2636）。 */
  readonly frontline?: readonly FrontlineBuildingRow[];
  /** 斯拉夫罗斯堡垒开关（仅帝王前线另计，issue 2636）。 */
  readonly frontlineDetinets?: boolean;
  /** 非法 fb/fb455 诊断信息；保留不拖垮主稳态求解（issue 2636）。 */
  readonly frontlineError?: string;
  readonly rawInvalidFb?: string;
  readonly rawInvalidFb455?: string;
  readonly rawInvalidPeriods?: Readonly<Record<number, string>>;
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
  readonly reseed?: string;
  readonly relics?: number | string;
  readonly ath?: string;
  readonly feit?: number | string;
  readonly fc?: string;
  readonly msheep?: number | string;
  readonly mcow?: number | string;
  readonly tunt?: number | string;
  readonly vin?: string;
  readonly pm?: string;
  readonly tuntian?: string;
  readonly fb?: string;
  readonly fb455?: string;
}

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const NON_NEG_CANONICAL_INT_RE = /^(?:0|[1-9]\d*)$/;
const DISTANCE_RE = /^\d+(?:\.\d+)?$/;
const TECH_LIST_RE = /^[1-9]\d*(?:\.[1-9]\d*)*$/;
const FC_TOKEN_TO_RES: Readonly<Record<string, GatherRes>> = {
  food: 'Food',
  wood: 'Wood',
  gold: 'Gold',
  stone: 'Stone',
};

const invalid = (reason: string): FormationSteadyQuery => ({ kind: 'invalid', reason });

function duplicateKey(params: URLSearchParams, key: string): boolean {
  return params.getAll(key).length > 1;
}

function parseDistance(raw: string): number | null {
  if (!DISTANCE_RE.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
}

function parseBoundedInt(raw: string, max: number): number | null {
  if (!NON_NEG_CANONICAL_INT_RE.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 && n <= max ? n : null;
}

function parseChurchAura(raw: string): readonly GatherRes[] | null {
  if (!raw) return null;
  const mapped: GatherRes[] = [];
  for (const token of raw.split(',')) {
    const res = Object.hasOwn(FC_TOKEN_TO_RES, token) ? FC_TOKEN_TO_RES[token] : undefined;
    if (!res || mapped.includes(res)) return null;
    mapped.push(res);
  }
  return LEDGER_RESOURCE_ORDER.filter((r) => mapped.includes(r));
}

function parseFlagOne(params: URLSearchParams, key: string, label: string): { ok: true; value: boolean } | { ok: false; reason: string } {
  if (!params.has(key)) return { ok: true, value: false };
  const raw = params.get(key);
  if (raw !== '1') return { ok: false, reason: `链接中的${label}参数无效。` };
  return { ok: true, value: true };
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
    closeFarmReseed: false,
    relics: 0,
    atheism: false,
    feitoria: 0,
    churchAura: [],
    millSheep: 0,
    millCows: 0,
    tuntian: false,
    tuntianSoldiers: 0,
    vineyards: false,
    paperMoney: false,
    frontline: [],
    frontlineDetinets: false,
    requiresQueue: queuePresent,
  };
}

/** 切换文明时剥离异文明专属稳态供给，保留通用节奏、距离、补种闭环、圣物与无神论。 */
export function stripCivSpecificSteadyValues(
  values: FormationSteadyQueryValues,
  nextCiv: string,
): FormationSteadyQueryValues {
  return {
    ...values,
    mahayana: nextCiv === 'Bengalis' ? values.mahayana : undefined,
    feitoria: nextCiv === 'Portuguese' ? values.feitoria : 0,
    churchAura: nextCiv === 'Georgians' ? values.churchAura : [],
    millSheep: nextCiv === 'Gurjaras' ? values.millSheep : 0,
    millCows: nextCiv === 'Gurjaras' ? values.millCows : 0,
    tuntian: nextCiv === 'Wei' ? values.tuntian : false,
    tuntianSoldiers: nextCiv === 'Wei' ? values.tuntianSoldiers : 0,
    vineyards: nextCiv === 'Burgundians' ? values.vineyards : false,
    paperMoney: nextCiv === 'Vietnamese' ? values.paperMoney : false,
    frontlineDetinets: nextCiv === 'Slavs' ? values.frontlineDetinets : false,
  };
}

export function hasNonDefaultSteadySupply(civ: string, values: FormationSteadyQueryValues): boolean {
  if (values.relics > 0 || values.atheism) return true;
  if (civ === 'Bengalis' && values.mahayana === false) return true;
  if (civ === 'Portuguese' && values.feitoria > 0) return true;
  if (civ === 'Georgians' && values.churchAura.length > 0) return true;
  if (civ === 'Gurjaras' && (values.millSheep > 0 || values.millCows > 0)) return true;
  if (civ === 'Wei' && (values.tuntian || values.tuntianSoldiers > 0)) return true;
  if (civ === 'Burgundians' && values.vineyards) return true;
  if (civ === 'Vietnamese' && values.paperMoney) return true;
  return false;
}

/** 解析帝王稳态键。age !== 4 的清理由导航层负责；本函数仍严格识别坏值，避免坏键被静默洗白。 */
export function parseFormationSteadyParams(
  params: URLSearchParams,
  options: { readonly maxSplit?: number; readonly civ?: string } = {},
): FormationSteadyQuery {
  const maxSplit =
    options.maxSplit !== undefined && Number.isSafeInteger(options.maxSplit) && options.maxSplit >= SPLIT_NO_FACILITY_MIN
      ? options.maxSplit
      : 180;
  for (const key of FORMATION_STEADY_QUERY_KEYS) {
    if (key === 'fb' || key === 'fb455') continue;
    if (duplicateKey(params, key)) return invalid(`链接参数 ${key} 重复。`);
  }
  const fl = parseFrontlineParams(params);

  const hasSm = params.has('sm');
  const rawSm = params.get('sm');
  const mode = !hasSm ? undefined : rawSm === 'pace' || rawSm === 'split' || rawSm === 'bldg' ? rawSm : null;
  if (mode === null) return invalid('链接中的稳态模式无效。');
  const queuePresent = params.has('queue');

  let feitoria = 0;
  if (params.has('feit')) {
    const parsed = parseBoundedInt(params.get('feit')!, SUPPLY_FEITORIA_MAX);
    if (parsed === null) return invalid('链接中的大商站座数无效。');
    feitoria = parsed;
  }
  const allowZeroMin = options.civ === 'Portuguese' && params.has('feit');

  let paceMinutes: FormationSteadyPace = FORMATION_STEADY_DEFAULT_PACE;
  if (params.has('pace')) {
    const parsed = parsePace(params.get('pace')!);
    if (parsed === null) return invalid('链接中的战损节奏无效。');
    paceMinutes = parsed;
  }
  let splitVillagerPop = FORMATION_STEADY_DEFAULT_SPLIT;
  if (params.has('sv')) {
    const raw = params.get('sv')!;
    const n = NON_NEG_CANONICAL_INT_RE.test(raw) ? Number(raw) : NaN;
    const minSplit = allowZeroMin ? 0 : SPLIT_NO_FACILITY_MIN;
    if (!Number.isSafeInteger(n) || n < minSplit || n > maxSplit) return invalid('链接中的目标村民人口无效。');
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

  const reseedFlag = parseFlagOne(params, 'reseed', '农田补种闭环');
  if (!reseedFlag.ok) return invalid(reseedFlag.reason);
  const athFlag = parseFlagOne(params, 'ath', '无神论');
  if (!athFlag.ok) return invalid(athFlag.reason);
  const tuntianFlag = parseFlagOne(params, 'tuntian', '屯田');
  if (!tuntianFlag.ok) return invalid(tuntianFlag.reason);
  const vinFlag = parseFlagOne(params, 'vin', '葡萄园');
  if (!vinFlag.ok) return invalid(vinFlag.reason);
  const pmFlag = parseFlagOne(params, 'pm', '纸币');
  if (!pmFlag.ok) return invalid(pmFlag.reason);

  let relics = 0;
  if (params.has('relics')) {
    const parsed = parseBoundedInt(params.get('relics')!, SUPPLY_RELIC_MAX);
    if (parsed === null) return invalid('链接中的圣物数量无效。');
    relics = parsed;
  }
  let churchAura: readonly GatherRes[] = [];
  if (params.has('fc')) {
    const parsed = parseChurchAura(params.get('fc')!);
    if (parsed === null) return invalid('链接中的强化教堂光环参数无效。');
    churchAura = parsed;
  }
  let millSheep = 0;
  if (params.has('msheep')) {
    const parsed = parseBoundedInt(params.get('msheep')!, SUPPLY_LIVESTOCK_MAX);
    if (parsed === null) return invalid('链接中的磨坊绵羊数量无效。');
    millSheep = parsed;
  }
  let millCows = 0;
  if (params.has('mcow')) {
    const parsed = parseBoundedInt(params.get('mcow')!, SUPPLY_LIVESTOCK_MAX);
    if (parsed === null) return invalid('链接中的磨坊牛数量无效。');
    millCows = parsed;
  }
  let tuntianSoldiers = 0;
  if (params.has('tunt')) {
    const parsed = parseBoundedInt(params.get('tunt')!, SUPPLY_TUNTIAN_MAX);
    if (parsed === null) return invalid('链接中的屯田陆军存量无效。');
    tuntianSoldiers = parsed;
  }

  const effectiveMode: FormationSteadyMode = mode ?? (queuePresent ? 'bldg' : 'pace');
  if (effectiveMode !== 'pace' && params.has('pace')) return invalid('战损节奏仅在按战损节奏模式下有效。');
  if (effectiveMode !== 'split' && params.has('sv')) return invalid('目标村民人口仅在按农军人口模式下有效。');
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
      closeFarmReseed: reseedFlag.value,
      relics,
      atheism: athFlag.value,
      feitoria,
      churchAura,
      millSheep,
      millCows,
      tuntian: tuntianFlag.value,
      tuntianSoldiers,
      vineyards: vinFlag.value,
      paperMoney: pmFlag.value,
      frontline: fl.rows,
      frontlineDetinets: fl.detinets,
      ...(fl.errors.length ? { frontlineError: fl.errors[0]! } : {}),
      ...(fl.rawInvalidFb !== undefined ? { rawInvalidFb: fl.rawInvalidFb } : {}),
      ...(fl.rawInvalidFb455 !== undefined ? { rawInvalidFb455: fl.rawInvalidFb455 } : {}),
      ...(fl.rawInvalidPeriods ? { rawInvalidPeriods: fl.rawInvalidPeriods } : {}),
      requiresQueue: effectiveMode === 'bldg',
    },
  };
}

export function formatChurchAuraParam(aura: readonly GatherRes[]): string {
  return [...new Set(aura.filter((r) => (LEDGER_RESOURCE_ORDER as readonly string[]).includes(r)).map((r) => r.toLowerCase()))]
    .sort()
    .join(',');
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
  if (params.reseed !== undefined) query.set('reseed', params.reseed);
  if (params.relics !== undefined) query.set('relics', String(params.relics));
  if (params.ath !== undefined) query.set('ath', params.ath);
  if (params.feit !== undefined) query.set('feit', String(params.feit));
  if (params.fc !== undefined) query.set('fc', params.fc);
  if (params.msheep !== undefined) query.set('msheep', String(params.msheep));
  if (params.mcow !== undefined) query.set('mcow', String(params.mcow));
  if (params.tunt !== undefined) query.set('tunt', String(params.tunt));
  if (params.vin !== undefined) query.set('vin', params.vin);
  if (params.pm !== undefined) query.set('pm', params.pm);
  if (params.tuntian !== undefined) query.set('tuntian', params.tuntian);
  if (params.fb !== undefined) query.set('fb', params.fb);
  if (params.fb455 !== undefined) query.set('fb455', params.fb455);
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
    v.closeFarmReseed ? '1' : '0',
    String(v.relics),
    v.atheism ? '1' : '0',
    String(v.feitoria),
    formatChurchAuraParam(v.churchAura),
    String(v.millSheep),
    String(v.millCows),
    v.tuntian ? '1' : '0',
    String(v.tuntianSoldiers),
    v.vineyards ? '1' : '0',
    v.paperMoney ? '1' : '0',
    serializeFrontlineKey(v.frontline, v.frontlineDetinets),
    v.frontlineError ?? '',
  ].join('|');
}

export function queueRowsFromSpecs(rows: readonly FormationQueueRowSpec[]): string {
  return rows.map((row) => `${row.unit}:${row.building}:${row.count}`).join(',');
}
