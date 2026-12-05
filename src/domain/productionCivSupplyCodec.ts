import type { GatherRes } from './realCost';
import { readCivSupplyData } from './productionCivSupply';
import { LEDGER_RESOURCE_ORDER, type ProductionCivSupplyConfig, type ProductionSupplyConfig } from './productionSupplyTypes';

const QUERY_LIMIT = 8;
const TOKEN_TO_RES: Record<string, GatherRes> = { food: 'Food', wood: 'Wood', gold: 'Gold', stone: 'Stone' };
const CIV_QUERY_KEYS = ['feit', 'fc', 'msheep', 'mcow', 'tunt'] as const;

export function formatCivSupplyUrlNotice(ignoredLabels: readonly string[]): string {
  return `链接中部分不适用于当前文明或时代的专属供给参数（${ignoredLabels.join('、')}）已按默认值忽略；贡献为 0，其余配置已正常还原。`;
}

export function cleanCivSpecific(cs: ProductionCivSupplyConfig | undefined): ProductionCivSupplyConfig | undefined {
  if (!cs) return undefined;
  const out: ProductionCivSupplyConfig = {};
  if (cs.feitoria !== undefined && cs.feitoria !== '0') out.feitoria = cs.feitoria;
  if (cs.churchAura?.length) {
    const valid = LEDGER_RESOURCE_ORDER.filter((r) => cs.churchAura!.includes(r));
    if (valid.length) out.churchAura = valid;
  }
  if (cs.millSheep !== undefined && cs.millSheep !== '0') out.millSheep = cs.millSheep;
  if (cs.millCows !== undefined && cs.millCows !== '0') out.millCows = cs.millCows;
  if (cs.tuntianSoldiers !== undefined && cs.tuntianSoldiers !== '0') out.tuntianSoldiers = cs.tuntianSoldiers;
  if (cs.vineyards === true) out.vineyards = true;
  if (cs.paperMoney === true) out.paperMoney = true;
  if (cs.tuntian === true) out.tuntian = true;
  return Object.keys(out).length ? out : undefined;
}

export function appendCivSupplyParams(p: URLSearchParams, civSpecific: ProductionCivSupplyConfig | undefined) {
  if (!civSpecific) return;
  if (civSpecific.feitoria !== undefined && civSpecific.feitoria !== '0') p.set('feit', civSpecific.feitoria);
  if (civSpecific.churchAura?.length) {
    const tokens = [
      ...new Set(civSpecific.churchAura.filter((r) => (LEDGER_RESOURCE_ORDER as readonly string[]).includes(r)).map((r) => r.toLowerCase())),
    ].sort();
    if (tokens.length) p.set('fc', tokens.join(','));
  }
  if (civSpecific.millSheep !== undefined && civSpecific.millSheep !== '0') p.set('msheep', civSpecific.millSheep);
  if (civSpecific.millCows !== undefined && civSpecific.millCows !== '0') p.set('mcow', civSpecific.millCows);
  if (civSpecific.tuntianSoldiers !== undefined && civSpecific.tuntianSoldiers !== '0') p.set('tunt', civSpecific.tuntianSoldiers);
}

export function parseCivSupplyParams(p: URLSearchParams): { hasAny: boolean; civSpecific?: ProductionCivSupplyConfig; errors: string[] } {
  const hasAny = CIV_QUERY_KEYS.some((key) => p.get(key) !== null);
  if (!hasAny) return { hasAny: false, errors: [] };
  const errors: string[] = [];
  const cs: ProductionCivSupplyConfig = {};

  const readCount = (key: 'feit' | 'msheep' | 'mcow' | 'tunt', field: 'feitoria' | 'millSheep' | 'millCows' | 'tuntianSoldiers', label: string) => {
    const raw = p.get(key);
    if (raw === null) return;
    if (raw.length <= QUERY_LIMIT) cs[field] = raw;
    else errors.push(`链接中的${label}格式无效，已使用默认值。`);
  };

  readCount('feit', 'feitoria', '大商站座数');
  readCount('msheep', 'millSheep', '磨坊绵羊数量');
  readCount('mcow', 'millCows', '磨坊奶牛数量');
  readCount('tunt', 'tuntianSoldiers', '屯田陆军存量');

  const fcRaw = p.get('fc');
  if (fcRaw !== null) {
    if (fcRaw === '') cs.churchAura = [];
    else {
      const tokens = fcRaw.split(',');
      const mapped: GatherRes[] = [];
      let bad = false;
      for (const token of tokens) {
        const res = TOKEN_TO_RES[token];
        if (!res || mapped.includes(res)) {
          bad = true;
          break;
        }
        mapped.push(res);
      }
      if (bad) errors.push('链接中的强化教堂光环格式无效，已使用默认值。');
      else cs.churchAura = LEDGER_RESOURCE_ORDER.filter((r) => mapped.includes(r));
    }
  }

  return { hasAny: true, civSpecific: Object.keys(cs).length ? cs : undefined, errors };
}

/** 按目标文明、时代与已选科技清理/归零不适用专属字段；返回干净 supply 与被忽略项中文名列表。 */
export function pruneCivSupplyForContext(
  civ: string,
  age: number,
  techs: readonly number[],
  supply: ProductionSupplyConfig | undefined,
): { supply: ProductionSupplyConfig | undefined; ignoredLabels: string[] } {
  if (!supply?.civSpecific) return { supply, ignoredLabels: [] };
  const cs = readCivSupplyData();
  const src = supply.civSpecific;
  const next: ProductionCivSupplyConfig = {};
  const ignoredLabels: string[] = [];
  const addIgnored = (label: string) => {
    if (!ignoredLabels.includes(label)) ignoredLabels.push(label);
  };

  const canChurch = Boolean(cs && civ === cs.fortifiedChurch.civ && age >= cs.fortifiedChurch.age);
  if (src.churchAura !== undefined) {
    if (canChurch) {
      if (src.churchAura.length) next.churchAura = LEDGER_RESOURCE_ORDER.filter((r) => src.churchAura!.includes(r));
    } else if (src.churchAura.length > 0) {
      addIgnored('强化教堂光环');
    }
  }

  const canFeitoria = Boolean(cs && civ === cs.feitoria.civ && age === cs.feitoria.age);
  if (src.feitoria !== undefined) {
    if (canFeitoria) {
      if (src.feitoria !== '0') next.feitoria = src.feitoria;
    } else if (src.feitoria !== '0') {
      addIgnored('大商站');
    }
  }

  const canGurjara = Boolean(cs && civ === cs.gurjaraMill.civ && age >= cs.gurjaraMill.age);
  if (src.millSheep !== undefined) {
    if (canGurjara) {
      if (src.millSheep !== '0') next.millSheep = src.millSheep;
    } else if (src.millSheep !== '0') {
      addIgnored('磨坊驻扎牲畜');
    }
  }
  if (src.millCows !== undefined) {
    if (canGurjara) {
      if (src.millCows !== '0') next.millCows = src.millCows;
    } else if (src.millCows !== '0') {
      addIgnored('磨坊驻扎牲畜');
    }
  }

  const canVineyards = Boolean(cs && civ === cs.vineyards.civ && age >= cs.vineyards.age);
  if (src.vineyards === true) {
    if (canVineyards) next.vineyards = true;
    else addIgnored('勃艮第葡萄园');
  }

  const canPaperMoney = Boolean(cs && civ === cs.paperMoney.civ && age >= cs.paperMoney.age);
  if (src.paperMoney === true) {
    if (canPaperMoney) next.paperMoney = true;
    else addIgnored('纸币');
  }

  const canTuntian = Boolean(cs && civ === cs.tuntian.civ && age >= cs.tuntian.age);
  if (src.tuntian === true) {
    if (canTuntian) next.tuntian = true;
    else addIgnored('屯田');
  }

  const tuntianActive = Boolean(cs && canTuntian && (techs.includes(cs.tuntian.tech) || next.tuntian === true));
  if (src.tuntianSoldiers !== undefined) {
    if (tuntianActive) {
      if (src.tuntianSoldiers !== '0') next.tuntianSoldiers = src.tuntianSoldiers;
    } else if (src.tuntianSoldiers !== '0') {
      addIgnored('屯田陆军存量');
    }
  }

  const nextSupply: ProductionSupplyConfig = { ...supply };
  if (Object.keys(next).length > 0) nextSupply.civSpecific = next;
  else delete nextSupply.civSpecific;
  return { supply: nextSupply, ignoredLabels };
}
