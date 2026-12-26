import { clampSaxonControlled, formatFrontlineParam, isValidFrontlinePeriod, parseFrontlineParams, parseSaxonControlledParam } from './frontlineRoute';
import { setIfNotDefault } from '../shared/utils/queryCodec';
import type { ProductionConfig, ProductionContext } from './productionCatalog';
import { appendCivSupplyParams, formatCivSupplyUrlNotice, parseCivSupplyParams, pruneCivSupplyForContext } from './productionCivSupplyCodec';
import { fishingTechEarliestAge } from './productionSupplyGather';
import { DEFAULT_PRODUCTION_SUPPLY, SUPPLY_FISH_SOURCES, SUPPLY_FISH_TECH_IDS, SUPPLY_FISH_WALKS, SUPPLY_FOOD_TASKS, type FishingSource, type FoodGatherTask, type ProductionSupplyConfig } from './productionSupplyTypes';
import { asSearchParams } from './shared/queryCodec';

export const SUPPLY_URL_NOTICE = '链接中部分不适用于当前文明或时代的供给参数（如大乘佛教）已按默认值忽略；其余配置已正常还原。';

const sortedFishTechs = (ids: readonly number[]) =>
  [...new Set(ids.filter((id) => (SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id)))].sort((a, b) => a - b);

function appendProductionSupplyParams(p: URLSearchParams, supply: ProductionSupplyConfig | undefined) {
  if (!supply?.enabled) return;
  p.set('sup', '1');
  if (supply.relics !== DEFAULT_PRODUCTION_SUPPLY.relics) p.set('relics', supply.relics);
  if (supply.atheism) p.set('ath', '1');
  if (supply.ships !== DEFAULT_PRODUCTION_SUPPLY.ships) p.set('ships', supply.ships);
  setIfNotDefault(p, 'fsrc', supply.fishSource, DEFAULT_PRODUCTION_SUPPLY.fishSource);
  setIfNotDefault(p, 'fwalk', supply.fishWalk, DEFAULT_PRODUCTION_SUPPLY.fishWalk);
  const fishTechs = sortedFishTechs(supply.fishTechs);
  if (fishTechs.length) p.set('ftech', fishTechs.join(','));
  setIfNotDefault(p, 'ftask', supply.foodTask, DEFAULT_PRODUCTION_SUPPLY.foodTask);
  if (supply.mahayana) p.set('maha', '1');
  if (supply.grandTrunkRoad === true) p.set('gtr', '1');
  appendCivSupplyParams(p, supply.civSpecific);
}

function parseProductionSupplyParams(p: URLSearchParams): { supply?: ProductionSupplyConfig; errors: string[] } {
  const errors: string[] = [];
  const extKeys = ['relics', 'ath', 'ships', 'fsrc', 'fwalk', 'ftech', 'ftask', 'maha', 'gtr'] as const;
  const sup = p.get('sup'), civParsed = parseCivSupplyParams(p);
  if (sup !== null && sup !== '1') errors.push('链接中的供给开关格式无效，已使用默认设置。');
  if (sup !== '1' && !extKeys.some((k) => p.get(k) !== null) && !civParsed.hasAny) return { errors };
  const supply: ProductionSupplyConfig = { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, fishTechs: [], ...(civParsed.civSpecific ? { civSpecific: civParsed.civSpecific } : {}) };
  errors.push(...civParsed.errors);
  for (const [k, field, label] of [['relics', 'relics', '圣物数量'], ['ships', 'ships', '渔船数量']] as const) {
    const raw = p.get(k);
    if (raw !== null) { if (raw.length <= 8) supply[field] = raw; else errors.push(`链接中的${label}格式无效，已使用默认值。`); }
  }
  for (const [k, field] of [['ath', 'atheism'], ['maha', 'mahayana'], ['gtr', 'grandTrunkRoad']] as const) {
    const raw = p.get(k);
    if (raw !== null) { if (raw === '1') supply[field] = true; else errors.push('链接中的供给选项格式无效，已使用默认值。'); }
  }
  const source = p.get('fsrc');
  if (source !== null) {
    if ((SUPPLY_FISH_SOURCES as readonly string[]).includes(source)) supply.fishSource = source as FishingSource;
    else errors.push('链接中的捕鱼来源格式无效，已使用默认值。');
  }
  const task = p.get('ftask');
  if (task !== null) {
    if ((SUPPLY_FOOD_TASKS as readonly string[]).includes(task)) supply.foodTask = task as FoodGatherTask;
    else errors.push('链接中的食物采集任务格式无效，已使用默认值。');
  }
  const walk = p.get('fwalk');
  if (walk !== null) {
    const n = Number(walk);
    if (walk !== '' && Number.isInteger(n) && (SUPPLY_FISH_WALKS as readonly number[]).includes(n)) supply.fishWalk = n;
    else errors.push('链接中的渔船航程格式无效，已使用默认值。');
  }
  const tech = p.get('ftech');
  if (tech !== null) {
    if (tech === '') supply.fishTechs = [];
    else if (/^\d+(,\d+)*$/.test(tech)) {
      const ids = tech.split(',').map(Number);
      if (ids.every((id) => (SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id)) && new Set(ids).size === ids.length) supply.fishTechs = [...ids].sort((a, b) => a - b);
      else errors.push('链接中的捕鱼科技格式无效，已使用默认值。');
    } else errors.push('链接中的捕鱼科技格式无效，已使用默认值。');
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
  if (config.frontlineDetinets && config.civ === 'Slavs' && config.age >= 3 && config.frontline?.some((r) => r.buildingId === 79 || r.buildingId === 234 || r.buildingId === 82)) {
    p.set('fb455', '1');
  }
  return p.toString();
}

export function decodeProductionBase(
  search: string, defaults: ProductionConfig, rowLimit: number, validCiv: (civ: string) => boolean,
): { config: ProductionConfig; errors: string[] } {
  const p = asSearchParams(search), errors: string[] = [];
  const config: ProductionConfig = { ...defaults, rows: defaults.rows.map((r) => ({ ...r })), techs: [] };
  if (!search || search === '?') return { config, errors };
  const civ = p.get('civ');
  if (civ !== null) { if (validCiv(civ)) config.civ = civ; else errors.push('链接中的文明无效，已使用法兰克。'); }
  for (const key of ['age', 'walk', 'farm'] as const) {
    const raw = p.get(key);
    if (raw === null) continue;
    const n = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(n) && (key === 'age' ? [1, 2, 3, 4].includes(n) : n >= 0 && n <= 10)) config[key] = n;
    else errors.push(`链接中的${key === 'age' ? '时代' : '采集距离'}无效，已使用默认值。`);
  }
  if (p.has('techs')) {
    const raw = p.get('techs')!;
    if (raw && !/^\d+(,\d+)*$/.test(raw)) errors.push('链接中的科技格式无效，已清空。');
    else config.techs = raw ? [...new Set(raw.split(',').map(Number))] : [];
  }
  const supplyParsed = parseProductionSupplyParams(p);
  errors.push(...supplyParsed.errors);
  if (supplyParsed.supply) config.supply = supplyParsed.supply;
  if (p.has('rows')) {
    const raw = p.get('rows')!;
    if (!raw) config.rows = [];
    else if (raw.split(',').length > rowLimit) { config.rows = []; errors.push('链接的生产需求超过上限，已清空。'); }
    else config.rows = raw.split(',').flatMap((item) => {
      const m = /^(\d+):(\d+):([^:]*)$/.exec(item);
      if (!m) { errors.push('链接中的生产需求格式无效，该项已移除。'); return []; }
      return [{ unit: Number(m[1]), building: Number(m[2]), count: m[3]! }];
    });
  }
  if (p.has('stc')) {
    const stcParsed = parseSaxonControlledParam(p.get('stc'));
    if (p.getAll('stc').length > 1) errors.push('链接中的已控数量参数重复。');
    else if (stcParsed.error) errors.push(stcParsed.error);
    else if (config.civ !== 'Saxons' && stcParsed.value > 0) errors.push('已控数量仅适用于撒克逊人，已忽略。');
    else if (stcParsed.value > 0) config.saxonTcCastles = stcParsed.value;
  }
  const fl = parseFrontlineParams(p);
  if (fl.errors.length) errors.push(...fl.errors);
  if (fl.rows.length) config.frontline = fl.rows;
  if (fl.detinets && config.civ === 'Slavs' && config.age >= 3 && fl.rows.some((r) => r.buildingId === 79 || r.buildingId === 234 || r.buildingId === 82)) {
    config.frontlineDetinets = true;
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
  const base = decodeProductionBase(search, defaults, rowLimit, validCiv);
  const p = asSearchParams(search);
  const rawInvalid: {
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
  } = {};

  const civ = p.get('civ');
  if (civ !== null && !validCiv(civ)) rawInvalid.civ = civ;
  for (const key of ['age', 'walk', 'farm'] as const) {
    const raw = p.get(key);
    if (raw === null) continue;
    const n = Number(raw);
    const ok = raw.trim() !== '' && Number.isFinite(n) && (key === 'age' ? [1, 2, 3, 4].includes(n) : n >= 0 && n <= 10);
    if (!ok) rawInvalid[key] = raw;
  }
  if (p.has('techs')) {
    const raw = p.get('techs')!;
    if (raw && !/^\d+(,\d+)*$/.test(raw)) rawInvalid.techs = raw;
  }
  if (p.has('rows')) {
    const raw = p.get('rows')!;
    if (raw) {
      const items = raw.split(',');
      if (items.length > rowLimit) rawInvalid.rowsOverflowRaw = raw;
      else {
        const dropped = items.filter((item) => !/^(\d+):(\d+):([^:]*)$/.test(item));
        if (dropped.length > 0) rawInvalid.droppedRows = dropped;
      }
    }
  }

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
  if (p.has('stc')) {
    const stcParsed = parseSaxonControlledParam(p.get('stc'));
    if (p.getAll('stc').length > 1) rawInvalid.stc = p.getAll('stc').join(',');
    else if (stcParsed.rawInvalid !== undefined) rawInvalid.stc = stcParsed.rawInvalid;
    else if (base.config.civ !== 'Saxons' && stcParsed.value > 0) rawInvalid.stc = String(stcParsed.value);
  }
  const fl = parseFrontlineParams(p);
  if (fl.rawInvalidFb !== undefined) rawInvalid.fb = fl.rawInvalidFb;
  if (fl.rawInvalidFb455 !== undefined) rawInvalid.fb455 = fl.rawInvalidFb455;
  if (fl.rawInvalidPeriods) rawInvalid.fbPeriods = fl.rawInvalidPeriods;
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

  if (editAction.kind !== 'civ' && prevRawInvalid.civ !== undefined) p.set('civ', prevRawInvalid.civ);
  if (editAction.kind !== 'age' && prevRawInvalid.age !== undefined) p.set('age', prevRawInvalid.age);
  if (editAction.kind !== 'walk' && prevRawInvalid.walk !== undefined) p.set('walk', prevRawInvalid.walk);
  if (editAction.kind !== 'farm' && prevRawInvalid.farm !== undefined) p.set('farm', prevRawInvalid.farm);
  if (editAction.kind !== 'techs' && prevRawInvalid.techs !== undefined) p.set('techs', prevRawInvalid.techs);
  if (editAction.kind !== 'stc' && editAction.kind !== 'civ' && prevRawInvalid.stc !== undefined) p.set('stc', prevRawInvalid.stc);
  if (editAction.kind !== 'frontline' && editAction.kind !== 'civ' && editAction.kind !== 'age') {
    if (prevRawInvalid.fb !== undefined) p.set('fb', prevRawInvalid.fb);
    if (prevRawInvalid.fb455 !== undefined) p.set('fb455', prevRawInvalid.fb455);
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
