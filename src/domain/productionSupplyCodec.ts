import { setIfNotDefault } from '../shared/utils/queryCodec';
import { appendCivSupplyParams, formatCivSupplyUrlNotice, parseCivSupplyParams, pruneCivSupplyForContext } from './productionCivSupplyCodec';
import { fishingTechEarliestAge } from './productionSupplyGather';
import type { ProductionConfig, ProductionContext } from './production';
import type { FishingSource, FoodGatherTask, ProductionSupplyConfig } from './productionSupplyTypes';
import { DEFAULT_PRODUCTION_SUPPLY, SUPPLY_FISH_SOURCES, SUPPLY_FISH_TECH_IDS, SUPPLY_FISH_WALKS, SUPPLY_FOOD_TASKS } from './productionSupplyTypes';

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
  const anyExt = extKeys.some((k) => p.get(k) !== null) || civParsed.hasAny;
  if (sup !== null && sup !== '1') errors.push('链接中的供给开关格式无效，已使用默认设置。');
  if (sup !== '1' && !anyExt) return { errors };
  const supply: ProductionSupplyConfig = { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, fishTechs: [] };
  errors.push(...civParsed.errors);
  if (civParsed.civSpecific) supply.civSpecific = civParsed.civSpecific;
  for (const [k, field, label] of [['relics', 'relics', '圣物数量'], ['ships', 'ships', '渔船数量']] as const) {
    const raw = p.get(k);
    if (raw === null) continue;
    if (raw.length <= 8) supply[field] = raw;
    else errors.push(`链接中的${label}格式无效，已使用默认值。`);
  }
  for (const [k, field] of [['ath', 'atheism'], ['maha', 'mahayana'], ['gtr', 'grandTrunkRoad']] as const) {
    const raw = p.get(k);
    if (raw === null) continue;
    if (raw === '1') supply[field] = true;
    else errors.push('链接中的供给选项格式无效，已使用默认值。');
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
  return p.toString();
}

export function decodeProductionBase(
  search: string, defaults: ProductionConfig, rowLimit: number, validCiv: (civ: string) => boolean,
): { config: ProductionConfig; errors: string[] } {
  const p = new URLSearchParams(search), errors: string[] = [];
  const config: ProductionConfig = { ...defaults, rows: defaults.rows.map((r) => ({ ...r })), techs: [] };
  if (!search || search === '?') return { config, errors };
  const civ = p.get('civ');
  if (civ !== null) {
    if (validCiv(civ)) config.civ = civ;
    else errors.push('链接中的文明无效，已使用法兰克。');
  }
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
  return { config, errors };
}
