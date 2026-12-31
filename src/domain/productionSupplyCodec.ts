import { clampSaxonControlled, formatFrontlineParam, isValidFrontlinePeriod, parseFrontlineParams, parseSaxonControlledParam } from './frontlineRoute';
import { asSearchParams, setIfNotDefault } from '../shared/utils/queryCodec';
import type { ProductionConfig, ProductionContext } from './productionCatalog';
import { appendCivSupplyParams, formatCivSupplyUrlNotice, parseCivSupplyParams, pruneCivSupplyForContext } from './productionCivSupplyCodec';
import { fishingTechEarliestAge } from './productionSupplyGather';
import { DEFAULT_PRODUCTION_SUPPLY, SUPPLY_FISH_SOURCES, SUPPLY_FISH_TECH_IDS, SUPPLY_FISH_WALKS, SUPPLY_FOOD_TASKS, type ProductionSupplyConfig } from './productionSupplyTypes';

export const SUPPLY_URL_NOTICE = '链接中部分不适用于当前文明或时代的供给参数（如大乘佛教）已按默认值忽略；其余配置已正常还原。';

const sortedFishTechs = (ids: readonly number[]) =>
  [...new Set(ids.filter((id) => (SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id)))].sort((a, b) => a - b);

const BOOL_FLAGS = [['ath', 'atheism'], ['maha', 'mahayana'], ['gtr', 'grandTrunkRoad']] as const;

function appendProductionSupplyParams(p: URLSearchParams, supply: ProductionSupplyConfig | undefined) {
  if (!supply?.enabled) return;
  p.set('sup', '1');
  for (const [k, f] of [
    ['relics', 'relics'], ['ships', 'ships'], ['fsrc', 'fishSource'], ['fwalk', 'fishWalk'], ['ftask', 'foodTask'],
  ] as const) setIfNotDefault(p, k, supply[f], DEFAULT_PRODUCTION_SUPPLY[f]);
  for (const [k, f] of BOOL_FLAGS) if (supply[f] === true) p.set(k, '1');
  const fishTechs = sortedFishTechs(supply.fishTechs);
  if (fishTechs.length) p.set('ftech', fishTechs.join(','));
  appendCivSupplyParams(p, supply.civSpecific);
}

function parseProductionSupplyParams(p: URLSearchParams): { supply?: ProductionSupplyConfig; errors: string[] } {
  const errors: string[] = [];
  const bad = (label: string) => errors.push(`链接中的${label}格式无效，已使用默认值。`);
  const extKeys = ['relics', 'ath', 'ships', 'fsrc', 'fwalk', 'ftech', 'ftask', 'maha', 'gtr'] as const;
  const sup = p.get('sup'), civParsed = parseCivSupplyParams(p);
  if (sup !== null && sup !== '1') errors.push('链接中的供给开关格式无效，已使用默认设置。');
  if (sup !== '1' && !extKeys.some((k) => p.get(k) !== null) && !civParsed.hasAny) return { errors };
  const supply: ProductionSupplyConfig = { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, fishTechs: [], ...(civParsed.civSpecific ? { civSpecific: civParsed.civSpecific } : {}) };
  errors.push(...civParsed.errors);
  for (const [k, field, label] of [['relics', 'relics', '圣物数量'], ['ships', 'ships', '渔船数量']] as const) {
    const raw = p.get(k);
    if (raw !== null) { if (raw.length <= 8) supply[field] = raw; else bad(label); }
  }
  for (const [k, field] of BOOL_FLAGS) {
    const raw = p.get(k);
    if (raw !== null) { if (raw === '1') supply[field] = true; else bad('供给选项'); }
  }
  for (const [k, f, list, label] of [
    ['fsrc', 'fishSource', SUPPLY_FISH_SOURCES, '捕鱼来源'],
    ['ftask', 'foodTask', SUPPLY_FOOD_TASKS, '食物采集任务'],
  ] as const) {
    const raw = p.get(k);
    if (raw === null) continue;
    if ((list as readonly string[]).includes(raw)) (supply as unknown as Record<string, string>)[f] = raw;
    else bad(label);
  }
  const walk = p.get('fwalk');
  if (walk !== null) {
    const n = Number(walk);
    if (walk !== '' && Number.isInteger(n) && (SUPPLY_FISH_WALKS as readonly number[]).includes(n)) supply.fishWalk = n;
    else bad('渔船航程');
  }
  const tech = p.get('ftech');
  if (tech !== null) {
    if (tech === '') supply.fishTechs = [];
    else {
      const ids = TECHS_RE.test(tech) ? tech.split(',').map(Number) : null;
      if (ids && ids.every((id) => (SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id)) && new Set(ids).size === ids.length)
        supply.fishTechs = ids.sort((a, b) => a - b);
      else bad('捕鱼科技');
    }
  }
  return { supply, errors };
}

export function normalizeProductionSupplyForContext(ctx: ProductionContext, config: ProductionConfig): { config: ProductionConfig; supplyNotices: string[] } {
  const supply = config.supply;
  if (!supply?.enabled) return { config, supplyNotices: [] };
  let changed = false;
  const next: ProductionSupplyConfig = { ...supply, fishTechs: [...supply.fishTechs] };
  if (next.mahayana && (config.civ !== 'Bengalis' || config.age < 4)) { next.mahayana = false; changed = true; }
  if (next.grandTrunkRoad === true && (config.civ !== 'Hindustanis' || config.age < 3)) { delete next.grandTrunkRoad; changed = true; }
  const usable = next.fishTechs.filter((id) => fishingTechEarliestAge(ctx, config.civ, id) <= config.age);
  if (usable.length !== next.fishTechs.length) { next.fishTechs = usable; changed = true; }
  const pruned = pruneCivSupplyForContext(config.civ, config.age, config.techs, next);
  const finalSupply = pruned.supply ?? next;
  if (!changed && !pruned.ignoredLabels.length && finalSupply === next) return { config, supplyNotices: [] };
  const supplyNotices = [...(pruned.ignoredLabels.length ? [formatCivSupplyUrlNotice(pruned.ignoredLabels)] : []), ...(changed ? [SUPPLY_URL_NOTICE] : [])];
  return { config: { ...config, supply: finalSupply }, supplyNotices };
}

const hasDetinetsTarget = (civ: string, age: number, rows?: readonly { buildingId: number }[]) =>
  civ === 'Slavs' && age >= 3 && Boolean(rows?.some((r) => r.buildingId === 79 || r.buildingId === 234 || r.buildingId === 82));

export function encodeProductionBase(config: ProductionConfig): string {
  const p = new URLSearchParams({
    civ: config.civ, age: String(config.age), walk: String(config.walk), farm: String(config.farm),
    techs: [...new Set(config.techs)].sort((a, b) => a - b).join(','),
    rows: config.rows.map((r) => `${r.unit}:${r.building}:${r.count}`).join(','),
  });
  appendProductionSupplyParams(p, config.supply);
  const stc = clampSaxonControlled(config.saxonTcCastles);
  if (config.civ === 'Saxons' && stc > 0) p.set('stc', String(stc));
  if (config.frontline?.length && config.frontline.every((r) => isValidFrontlinePeriod(r.periodMin))) {
    p.set('fb', formatFrontlineParam(config.frontline));
  }
  if (config.frontlineDetinets && hasDetinetsTarget(config.civ, config.age, config.frontline)) p.set('fb455', '1');
  return p.toString();
}

const ROW_ITEM_RE = /^(\d+):(\d+):([^:]*)$/;
const TECHS_RE = /^\d+(,\d+)*$/;

type MutableRawInvalid = {
  civ?: string;
  age?: string;
  walk?: string;
  farm?: string;
  techs?: string;
  droppedRows?: readonly string[];
  rowsOverflowRaw?: string;
  supply?: Readonly<Record<string, string>>;
  stc?: string;
  fb?: string;
  fb455?: string;
  fbPeriods?: Readonly<Record<number, string>>;
};

export function decodeProductionBase(
  search: string,
  defaults: ProductionConfig,
  rowLimit: number,
  validCiv: (civ: string) => boolean,
  rawInvalid?: MutableRawInvalid,
): { config: ProductionConfig; errors: string[] } {
  const p = asSearchParams(search), errors: string[] = [];
  const config: ProductionConfig = { ...defaults, rows: defaults.rows.map((r) => ({ ...r })), techs: [] };
  if (!search || search === '?') return { config, errors };
  const civ = p.get('civ');
  if (civ !== null) {
    if (validCiv(civ)) config.civ = civ;
    else { errors.push('链接中的文明无效，已使用法兰克。'); if (rawInvalid) rawInvalid.civ = civ; }
  }
  for (const key of ['age', 'walk', 'farm'] as const) {
    const raw = p.get(key);
    if (raw === null) continue;
    const n = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(n) && (key === 'age' ? [1, 2, 3, 4].includes(n) : n >= 0 && n <= 10)) config[key] = n;
    else { errors.push(`链接中的${key === 'age' ? '时代' : '采集距离'}无效，已使用默认值。`); if (rawInvalid) rawInvalid[key] = raw; }
  }
  if (p.has('techs')) {
    const raw = p.get('techs')!;
    if (raw && !TECHS_RE.test(raw)) { errors.push('链接中的科技格式无效，已清空。'); if (rawInvalid) rawInvalid.techs = raw; }
    else config.techs = raw ? [...new Set(raw.split(',').map(Number))] : [];
  }
  const supplyParsed = parseProductionSupplyParams(p);
  errors.push(...supplyParsed.errors);
  if (supplyParsed.supply) config.supply = supplyParsed.supply;
  if (p.has('rows')) {
    const raw = p.get('rows')!;
    if (!raw) config.rows = [];
    else {
      const items = raw.split(',');
      if (items.length > rowLimit) {
        config.rows = [];
        errors.push('链接的生产需求超过上限，已清空。');
        if (rawInvalid) rawInvalid.rowsOverflowRaw = raw;
      } else {
        const dropped: string[] = [];
        config.rows = items.flatMap((item) => {
          const m = ROW_ITEM_RE.exec(item);
          if (!m) { errors.push('链接中的生产需求格式无效，该项已移除。'); dropped.push(item); return []; }
          return [{ unit: Number(m[1]), building: Number(m[2]), count: m[3]! }];
        });
        if (rawInvalid && dropped.length > 0) rawInvalid.droppedRows = dropped;
      }
    }
  }
  if (p.has('stc')) {
    const stcValues = p.getAll('stc');
    const stcParsed = parseSaxonControlledParam(p.get('stc'));
    if (stcValues.length > 1) { errors.push('链接中的已控数量参数重复。'); if (rawInvalid) rawInvalid.stc = stcValues.join(','); }
    else if (stcParsed.error) { errors.push(stcParsed.error); if (rawInvalid && stcParsed.rawInvalid !== undefined) rawInvalid.stc = stcParsed.rawInvalid; }
    else if (config.civ !== 'Saxons' && stcParsed.value > 0) { errors.push('已控数量仅适用于撒克逊人，已忽略。'); if (rawInvalid) rawInvalid.stc = String(stcParsed.value); }
    else if (stcParsed.value > 0) config.saxonTcCastles = stcParsed.value;
  }
  const fl = parseFrontlineParams(p);
  if (fl.errors.length) errors.push(...fl.errors);
  if (fl.rows.length) config.frontline = fl.rows;
  if (fl.detinets && hasDetinetsTarget(config.civ, config.age, fl.rows)) {
    config.frontlineDetinets = true;
  }
  if (rawInvalid) {
    if (fl.rawInvalidFb !== undefined) rawInvalid.fb = fl.rawInvalidFb;
    if (fl.rawInvalidFb455 !== undefined) rawInvalid.fb455 = fl.rawInvalidFb455;
    if (fl.rawInvalidPeriods) rawInvalid.fbPeriods = fl.rawInvalidPeriods;
  }
  return { config, errors };
}

export interface RawInvalidFields {
  readonly civ?: string;
  readonly age?: string;
  readonly walk?: string;
  readonly farm?: string;
  readonly techs?: string;
  readonly droppedRows?: readonly string[];
  readonly rowsOverflowRaw?: string;
  readonly supply?: Readonly<Record<string, string>>;
  readonly stc?: string;
  readonly fb?: string;
  readonly fb455?: string;
  readonly fbPeriods?: Readonly<Record<number, string>>;
}

export type SupplyParamKey =
  | 'sup' | 'relics' | 'ath' | 'ships' | 'fsrc' | 'fwalk' | 'ftech' | 'ftask' | 'maha' | 'gtr'
  | 'feit' | 'fc' | 'msheep' | 'mcow' | 'tunt' | 'sdrop';

export type ProductionEditAction =
  | { readonly kind: 'civ' }
  | { readonly kind: 'age' }
  | { readonly kind: 'walk' }
  | { readonly kind: 'farm' }
  | { readonly kind: 'techs' }
  | { readonly kind: 'stc' }
  | { readonly kind: 'frontline' }
  | { readonly kind: 'supply-keys'; readonly keys: readonly SupplyParamKey[] }
  | { readonly kind: 'supply-reset-all' }
  | { readonly kind: 'rows-edit' }
  | { readonly kind: 'rows-discard-dropped' }
  | { readonly kind: 'rows-restore-origin' }
  | { readonly kind: 'reset-all' };

export const SUPPLY_PARAM_KEYS: readonly SupplyParamKey[] = [
  'sup', 'relics', 'ath', 'ships', 'fsrc', 'fwalk', 'ftech', 'ftask', 'maha', 'gtr', 'feit', 'fc', 'msheep', 'mcow', 'tunt', 'sdrop',
];

/** 在既有宽松解码之外并行给出按字段持久化所需的原始坏段，不改变既有 config/errors 契约。 */
export function decodeProductionBaseWithDiagnostics(
  search: string,
  defaults: ProductionConfig,
  rowLimit: number,
  validCiv: (civ: string) => boolean,
): { config: ProductionConfig; errors: string[]; rawInvalid: RawInvalidFields } {
  const rawInvalid: MutableRawInvalid = {};
  const base = decodeProductionBase(search, defaults, rowLimit, validCiv, rawInvalid);
  const p = asSearchParams(search);
  if (base.errors.length > 0 && SUPPLY_PARAM_KEYS.some((key) => p.has(key))) {
    const badSupply: Record<string, string> = {};
    for (const key of SUPPLY_PARAM_KEYS) {
      if (!p.has(key)) continue;
      if (key === 'sdrop' && p.getAll('sdrop').length > 1) {
        badSupply[key] = p.getAll('sdrop').join(',');
        continue;
      }
      const probe = decodeProductionBase(`civ=Franks&age=4&${key}=${encodeURIComponent(p.get(key)!)}`, defaults, rowLimit, validCiv);
      if (probe.errors.length > 0) badSupply[key] = p.get(key)!;
    }
    if (Object.keys(badSupply).length > 0) rawInvalid.supply = badSupply;
  }
  return { ...base, rawInvalid };
}

/** 统一编辑编码器：仅显式修复的字段出 URL，其余未修正坏段逐字保留；可追加单份已透传 fm。 */
export function encodeProductionPreservingUnfixed(
  nextConfig: ProductionConfig,
  prevRawInvalid: RawInvalidFields,
  editAction: ProductionEditAction,
  carryRawFm: string | null = null,
): string {
  if (editAction.kind === 'reset-all') return '?' + encodeProductionBase(nextConfig);
  const p = new URLSearchParams(encodeProductionBase(nextConfig));
  for (const key of ['civ', 'age', 'walk', 'farm', 'techs'] as const) {
    if (editAction.kind !== key && prevRawInvalid[key] !== undefined) p.set(key, prevRawInvalid[key]!);
  }
  if (editAction.kind !== 'stc' && editAction.kind !== 'civ' && prevRawInvalid.stc !== undefined) p.set('stc', prevRawInvalid.stc);
  if (editAction.kind !== 'frontline' && editAction.kind !== 'civ' && editAction.kind !== 'age') {
    for (const key of ['fb', 'fb455'] as const) if (prevRawInvalid[key] !== undefined) p.set(key, prevRawInvalid[key]!);
  }

  if (editAction.kind !== 'supply-reset-all' && prevRawInvalid.supply) {
    const cleared = editAction.kind === 'supply-keys' ? new Set<string>(editAction.keys) : new Set<string>();
    for (const [key, value] of Object.entries(prevRawInvalid.supply)) if (!cleared.has(key)) p.set(key, value);
  }

  if (editAction.kind !== 'rows-discard-dropped' && editAction.kind !== 'rows-restore-origin') {
    if (prevRawInvalid.rowsOverflowRaw !== undefined) {
      p.set('rows', prevRawInvalid.rowsOverflowRaw);
    } else if (prevRawInvalid.droppedRows?.length) {
      const validRows = nextConfig.rows.map((row) => `${row.unit}:${row.building}:${row.count}`).join(',');
      const droppedRows = prevRawInvalid.droppedRows.join(',');
      p.set('rows', validRows ? `${validRows},${droppedRows}` : droppedRows);
    }
  }

  if (carryRawFm !== null) {
    const body = p.toString();
    return '?' + (body ? `${body}&fm=${carryRawFm}` : `fm=${carryRawFm}`);
  }
  return '?' + p.toString();
}
