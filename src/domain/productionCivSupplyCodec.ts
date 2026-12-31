import { pushUnique } from '../shared/utils/queryCodec';
import { formatSaxonsDropOffRate, parseSaxonsDropOffRate, readCivSupplyData } from './productionCivSupply';
import { LEDGER_RESOURCE_ORDER, type ProductionCivSupplyConfig, type ProductionSupplyConfig } from './productionSupplyTypes';
import type { GatherRes } from './realCost';

const QUERY_LIMIT = 8;
const TOKEN_TO_RES: Record<string, GatherRes> = { food: 'Food', wood: 'Wood', gold: 'Gold', stone: 'Stone' };
const COUNT_FIELDS = [
  ['feit', 'feitoria', '大商站座数'], ['msheep', 'millSheep', '磨坊绵羊数量'],
  ['mcow', 'millCows', '磨坊奶牛数量'], ['tunt', 'tuntianSoldiers', '屯田陆军存量'],
] as const;
const CIV_QUERY_KEYS = ['feit', 'fc', 'msheep', 'mcow', 'tunt', 'sdrop'] as const;

export const formatCivSupplyUrlNotice = (ignoredLabels: readonly string[]): string =>
  `链接中部分不适用于当前文明或时代的专属供给参数（${ignoredLabels.join('、')}）已按默认值忽略；贡献为 0，其余配置已正常还原。`;

const hasNonZeroRate = (raw: string | undefined): raw is string => raw !== undefined && raw !== '' && raw !== '0';

export function cleanCivSpecific(cs: ProductionCivSupplyConfig | undefined): ProductionCivSupplyConfig | undefined {
  if (!cs) return undefined;
  const out: ProductionCivSupplyConfig = {};
  for (const [, field] of COUNT_FIELDS) if (cs[field] !== undefined && cs[field] !== '0') out[field] = cs[field];
  if (cs.churchAura?.length) {
    const valid = LEDGER_RESOURCE_ORDER.filter((r) => cs.churchAura!.includes(r));
    if (valid.length) out.churchAura = valid;
  }
  for (const flag of ['vineyards', 'paperMoney', 'tuntian'] as const) if (cs[flag] === true) out[flag] = true;
  if (hasNonZeroRate(cs.saxonsDropOffRate)) {
    const parsed = parseSaxonsDropOffRate(cs.saxonsDropOffRate);
    if (parsed === null) out.saxonsDropOffRate = cs.saxonsDropOffRate;
    else if (parsed > 0) out.saxonsDropOffRate = formatSaxonsDropOffRate(parsed);
  }
  return Object.keys(out).length ? out : undefined;
}

export function appendCivSupplyParams(p: URLSearchParams, cs: ProductionCivSupplyConfig | undefined) {
  if (!cs) return;
  for (const [key, field] of COUNT_FIELDS) if (cs[field] !== undefined && cs[field] !== '0') p.set(key, cs[field]!);
  if (cs.churchAura?.length) {
    const tokens = LEDGER_RESOURCE_ORDER.filter((r) => cs.churchAura!.includes(r)).map((r) => r.toLowerCase());
    if (tokens.length) p.set('fc', tokens.sort().join(','));
  }
  if (hasNonZeroRate(cs.saxonsDropOffRate)) {
    const parsed = parseSaxonsDropOffRate(cs.saxonsDropOffRate);
    if (parsed !== null && parsed > 0) p.set('sdrop', formatSaxonsDropOffRate(parsed));
  }
}

export function parseCivSupplyParams(p: URLSearchParams): { hasAny: boolean; civSpecific?: ProductionCivSupplyConfig; errors: string[] } {
  if (!CIV_QUERY_KEYS.some((k) => p.get(k) !== null)) return { hasAny: false, errors: [] };
  const errors: string[] = [], cs: ProductionCivSupplyConfig = {};
  const bad = (label: string) => errors.push(`链接中的${label}格式无效，已使用默认值。`);
  for (const [key, field, label] of COUNT_FIELDS) {
    const raw = p.get(key);
    if (raw !== null) { if (raw.length <= QUERY_LIMIT) cs[field] = raw; else bad(label); }
  }
  const fcRaw = p.get('fc');
  if (fcRaw !== null) {
    if (fcRaw === '') cs.churchAura = [];
    else {
      const mapped: GatherRes[] = [];
      let invalid = false;
      for (const token of fcRaw.split(',')) {
        const res = TOKEN_TO_RES[token];
        if (!res || mapped.includes(res)) { invalid = true; break; }
        mapped.push(res);
      }
      if (invalid) bad('强化教堂光环');
      else cs.churchAura = LEDGER_RESOURCE_ORDER.filter((r) => mapped.includes(r));
    }
  }
  const sdropValues = p.getAll('sdrop');
  if (sdropValues.length > 1) {
    cs.saxonsDropOffRate = sdropValues.join(',');
    errors.push('链接中的资源点木转石节奏参数重复。');
  } else if (sdropValues.length === 1) {
    const sdropRaw = sdropValues[0]!;
    const parsed = sdropRaw.trim() !== '' && sdropRaw.length <= QUERY_LIMIT ? parseSaxonsDropOffRate(sdropRaw) : null;
    if (parsed === null) {
      cs.saxonsDropOffRate = sdropRaw;
      errors.push('请填 0–15 座/分，每次调整 0.5 座/分。');
    } else if (parsed > 0) {
      cs.saxonsDropOffRate = formatSaxonsDropOffRate(parsed);
    }
  }
  return { hasAny: true, civSpecific: Object.keys(cs).length ? cs : undefined, errors };
}

export function pruneCivSupplyForContext(
  civ: string, age: number, techs: readonly number[], supply: ProductionSupplyConfig | undefined,
): { supply: ProductionSupplyConfig | undefined; ignoredLabels: string[] } {
  if (!supply?.civSpecific) return { supply, ignoredLabels: [] };
  const cs = readCivSupplyData(), src = supply.civSpecific, next: ProductionCivSupplyConfig = {}, ignoredLabels: string[] = [];
  const keepCount = (field: 'feitoria' | 'millSheep' | 'millCows' | 'tuntianSoldiers', ok: boolean, label: string) => {
    const val = src[field];
    if (val === undefined || val === '0') return;
    if (ok) next[field] = val; else pushUnique(ignoredLabels, label);
  };
  const keepBool = (field: 'vineyards' | 'paperMoney' | 'tuntian', ok: boolean, label: string) => {
    if (src[field] !== true) return;
    if (ok) next[field] = true; else pushUnique(ignoredLabels, label);
  };
  const okCiv = (k: 'fortifiedChurch' | 'gurjaraMill' | 'vineyards' | 'paperMoney' | 'tuntian') =>
    Boolean(cs && civ === cs[k].civ && age >= cs[k].age);
  if (src.churchAura !== undefined) {
    if (okCiv('fortifiedChurch')) {
      if (src.churchAura.length) next.churchAura = LEDGER_RESOURCE_ORDER.filter((r) => src.churchAura!.includes(r));
    } else if (src.churchAura.length) pushUnique(ignoredLabels, '强化教堂光环');
  }
  keepCount('feitoria', Boolean(cs && civ === cs.feitoria.civ && age === cs.feitoria.age), '大商站');
  const canGurjara = okCiv('gurjaraMill');
  keepCount('millSheep', canGurjara, '磨坊驻扎牲畜');
  keepCount('millCows', canGurjara, '磨坊驻扎牲畜');
  keepBool('vineyards', okCiv('vineyards'), '勃艮第葡萄园');
  keepBool('paperMoney', okCiv('paperMoney'), '纸币');
  const canTuntian = okCiv('tuntian');
  keepBool('tuntian', canTuntian, '屯田');
  keepCount('tuntianSoldiers', Boolean(cs && canTuntian && (techs.includes(cs.tuntian.tech) || next.tuntian === true)), '屯田陆军存量');
  if (hasNonZeroRate(src.saxonsDropOffRate)) {
    if (cs && civ === cs.saxonsDropOff.civ) next.saxonsDropOffRate = src.saxonsDropOffRate;
    else pushUnique(ignoredLabels, '资源点木转石');
  }
  const nextSupply: ProductionSupplyConfig = { ...supply };
  if (Object.keys(next).length) nextSupply.civSpecific = next; else delete nextSupply.civSpecific;
  return { supply: nextSupply, ignoredLabels };
}
