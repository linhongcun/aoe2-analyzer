import { appendCivSupplyParams, formatCivSupplyUrlNotice, parseCivSupplyParams, pruneCivSupplyForContext } from './productionCivSupplyCodec';
import { fishingTechEarliestAge } from './productionSupplyGather';
import type { ProductionConfig, ProductionContext } from './production';
import type { FishingSource, FoodGatherTask, ProductionSupplyConfig } from './productionSupplyTypes';
import { DEFAULT_PRODUCTION_SUPPLY, SUPPLY_FISH_SOURCES, SUPPLY_FISH_TECH_IDS, SUPPLY_FISH_WALKS, SUPPLY_FOOD_TASKS } from './productionSupplyTypes';

export const SUPPLY_URL_NOTICE = '链接中部分不适用于当前文明或时代的供给参数（如大乘佛教）已按默认值忽略；其余配置已正常还原。';

const has = (value: string | null) => value !== null && value !== '';
const sortedFishTechs = (ids: readonly number[]) =>
  [...new Set(ids.filter((id) => (SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id)))].sort((a, b) => a - b);

function appendProductionSupplyParams(p: URLSearchParams, supply: ProductionSupplyConfig | undefined) {
  if (!supply?.enabled) return;
  p.set('sup', '1');
  if (supply.relics !== DEFAULT_PRODUCTION_SUPPLY.relics) p.set('relics', supply.relics);
  if (supply.atheism) p.set('ath', '1');
  if (supply.ships !== DEFAULT_PRODUCTION_SUPPLY.ships) p.set('ships', supply.ships);
  if (supply.fishSource !== DEFAULT_PRODUCTION_SUPPLY.fishSource) p.set('fsrc', supply.fishSource);
  if (supply.fishWalk !== DEFAULT_PRODUCTION_SUPPLY.fishWalk) p.set('fwalk', String(supply.fishWalk));
  const fishTechs = sortedFishTechs(supply.fishTechs);
  if (fishTechs.length) p.set('ftech', fishTechs.join(','));
  if (supply.foodTask !== DEFAULT_PRODUCTION_SUPPLY.foodTask) p.set('ftask', supply.foodTask);
  if (supply.mahayana) p.set('maha', '1');
  if (supply.grandTrunkRoad === true) p.set('gtr', '1');
  appendCivSupplyParams(p, supply.civSpecific);
}

function parseProductionSupplyParams(p: URLSearchParams): { supply?: ProductionSupplyConfig; errors: string[] } {
  const errors: string[] = [];
  const extensionKeys = ['relics', 'ath', 'ships', 'fsrc', 'fwalk', 'ftech', 'ftask', 'maha', 'gtr'] as const;
  const sup = p.get('sup');
  const civParsed = parseCivSupplyParams(p);
  const anyExtension = extensionKeys.some((key) => p.get(key) !== null) || civParsed.hasAny;
  if (sup !== null && sup !== '1') errors.push('链接中的供给开关格式无效，已使用默认设置。');
  if ((sup !== '1' && !anyExtension) || (sup === null && !anyExtension)) return { errors };
  const supply: ProductionSupplyConfig = { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, fishTechs: [] };
  errors.push(...civParsed.errors);
  if (civParsed.civSpecific) supply.civSpecific = civParsed.civSpecific;
  const relics = p.get('relics');
  if (relics !== null) {
    if (relics.length <= 8) supply.relics = relics;
    else errors.push('链接中的圣物数量格式无效，已使用默认值。');
  }
  const ships = p.get('ships');
  if (ships !== null) {
    if (ships.length <= 8) supply.ships = ships;
    else errors.push('链接中的渔船数量格式无效，已使用默认值。');
  }
  for (const [key, target] of [
    ['ath', 'atheism'],
    ['maha', 'mahayana'],
    ['gtr', 'grandTrunkRoad'],
  ] as const) {
    const raw = p.get(key);
    if (raw === null) continue;
    if (raw === '1') supply[target] = true;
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
    if (has(walk) && Number.isInteger(n) && (SUPPLY_FISH_WALKS as readonly number[]).includes(n)) supply.fishWalk = n;
    else errors.push('链接中的渔船航程格式无效，已使用默认值。');
  }
  const tech = p.get('ftech');
  if (tech !== null) {
    if (tech === '') supply.fishTechs = [];
    else if (/^\d+(,\d+)*$/.test(tech)) {
      const ids = tech.split(',').map(Number);
      if (ids.every((id) => (SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id)) && new Set(ids).size === ids.length)
        supply.fishTechs = [...ids].sort((a, b) => a - b);
      else errors.push('链接中的捕鱼科技格式无效，已使用默认值。');
    } else errors.push('链接中的捕鱼科技格式无效，已使用默认值。');
  }
  return { supply, errors };
}

/** URL 层只归一化跨文明/跨时代不适用的可选项；数值越界继续保留给字段错误承接。 */
export function normalizeProductionSupplyForContext(ctx: ProductionContext, config: ProductionConfig): { config: ProductionConfig; supplyNotices: string[] } {
  const supply = config.supply;
  if (!supply?.enabled) return { config, supplyNotices: [] };
  let changed = false;
  const next: ProductionSupplyConfig = { ...supply, fishTechs: [...supply.fishTechs] };
  if (next.mahayana && (config.civ !== 'Bengalis' || config.age < 4)) {
    next.mahayana = false;
    changed = true;
  }
  if (next.grandTrunkRoad === true && (config.civ !== 'Hindustanis' || config.age < 3)) {
    delete next.grandTrunkRoad;
    changed = true;
  }
  const usable = next.fishTechs.filter((id) => fishingTechEarliestAge(ctx, config.civ, id) <= config.age);
  if (usable.length !== next.fishTechs.length) {
    next.fishTechs = usable;
    changed = true;
  }
  const pruned = pruneCivSupplyForContext(config.civ, config.age, config.techs, next);
  const finalSupply = pruned.supply ?? next;
  if (!changed && pruned.ignoredLabels.length === 0 && finalSupply === next) return { config, supplyNotices: [] };
  const supplyNotices: string[] = [];
  if (pruned.ignoredLabels.length > 0) supplyNotices.push(formatCivSupplyUrlNotice(pruned.ignoredLabels));
  if (changed) supplyNotices.push(SUPPLY_URL_NOTICE);
  return { config: { ...config, supply: finalSupply }, supplyNotices };
}

export function encodeProductionBase(config: ProductionConfig): string {
  const p = new URLSearchParams({
    civ: config.civ,
    age: String(config.age),
    walk: String(config.walk),
    farm: String(config.farm),
    techs: [...new Set(config.techs)].sort((a, b) => a - b).join(','),
    rows: config.rows.map((row) => `${row.unit}:${row.building}:${row.count}`).join(','),
  });
  appendProductionSupplyParams(p, config.supply);
  return p.toString();
}

export function decodeProductionBase(
  search: string,
  defaults: ProductionConfig,
  rowLimit: number,
  validCiv: (civ: string) => boolean,
): { config: ProductionConfig; errors: string[] } {
  const p = new URLSearchParams(search),
    errors: string[] = [];
  const config: ProductionConfig = { ...defaults, rows: defaults.rows.map((row) => ({ ...row })), techs: [] };
  if (!search || search === '?') return { config, errors };
  const civ = p.get('civ');
  if (civ !== null) {
    if (validCiv(civ)) config.civ = civ;
    else errors.push('链接中的文明无效，已使用法兰克。');
  }
  for (const key of ['age', 'walk', 'farm'] as const) {
    const raw = p.get(key);
    if (raw === null) continue;
    const n = Number(raw),
      ok = raw.trim() !== '' && Number.isFinite(n) && (key === 'age' ? [1, 2, 3, 4].includes(n) : n >= 0 && n <= 10);
    if (ok) config[key] = n;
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
    else if (raw.split(',').length > rowLimit) {
      config.rows = [];
      errors.push('链接的生产需求超过上限，已清空。');
    } else
      config.rows = raw.split(',').flatMap((item) => {
        const match = /^(\d+):(\d+):([^:]*)$/.exec(item);
        if (!match) {
          errors.push('链接中的生产需求格式无效，该项已移除。');
          return [];
        }
        return [{ unit: Number(match[1]), building: Number(match[2]), count: match[3]! }];
      });
  }
  return { config, errors };
}
