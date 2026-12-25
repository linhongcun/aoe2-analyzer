/**
 * 帝王稳态供给构造、前导零规范化与前后差量（issue 2584）。
 * 严守零 CORE / eco / production 静态依赖，仅引用轻量类型与常量。
 */
import type { FormationOriginSupplySnapshot } from './formationProductionOrigin';
import type { FormationSteadyMode, FormationSteadyQueryValues } from './formationSteadyRoute';
import {
  DEFAULT_PRODUCTION_SUPPLY,
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_RELIC_MAX,
  SUPPLY_TUNTIAN_MAX,
  type FoodGatherTask,
  type ProductionCivSupplyConfig,
  type ProductionSupplyConfig,
} from './productionSupplyTypes';
import type { GatherRes } from './realCost';

export const FOOD_TASK_ZH: Readonly<Record<FoodGatherTask, string>> = {
  farm: '农田',
  berries: '浆果丛',
  sheep: '牧羊',
  hunt: '狩猎',
  fish: '村民岸鱼',
};

export const STEADY_MODE_LABEL: Readonly<Record<FormationSteadyMode, string>> = {
  pace: '按战损节奏',
  split: '按农军人口',
  bldg: '按建筑座数',
};

const RES_ZH: Readonly<Record<GatherRes, string>> = {
  Food: '食物',
  Wood: '木材',
  Gold: '黄金',
  Stone: '石料',
};

const DIGITS_RE = /^\d+$/;

/** 将合法的非负整数字符串去前导零规范化（'05' -> '5'，'00' -> '0'）；空串或越界返回 undefined 绝不归零。 */
export function canonicalSupplyIntStr(raw: string | undefined, max: number): string | undefined {
  if (raw === undefined || !DIGITS_RE.test(raw)) return undefined;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0 || n > max) return undefined;
  return String(n);
}

/** 唯一权威稳态供给构造函数；展开完整默认值以确保 C1 校验通过。 */
export function buildFormationSteadySupply(
  civ: string,
  values: FormationSteadyQueryValues,
): ProductionSupplyConfig {
  const cs: ProductionCivSupplyConfig = {};
  if (civ === 'Portuguese' && values.feitoria > 0) cs.feitoria = String(values.feitoria);
  if (civ === 'Georgians' && values.churchAura.length > 0) {
    cs.churchAura = LEDGER_RESOURCE_ORDER.filter((r) => values.churchAura.includes(r));
  }
  if (civ === 'Gurjaras') {
    if (values.millSheep > 0) cs.millSheep = String(values.millSheep);
    if (values.millCows > 0) cs.millCows = String(values.millCows);
  }
  if (civ === 'Burgundians' && values.vineyards) cs.vineyards = true;
  if (civ === 'Vietnamese' && values.paperMoney) cs.paperMoney = true;
  if (civ === 'Wei' && values.tuntian) {
    cs.tuntian = true;
    if (values.tuntianSoldiers > 0) cs.tuntianSoldiers = String(values.tuntianSoldiers);
  }
  const hasCs = Object.keys(cs).length > 0;
  const mahayana = civ === 'Bengalis' && values.mahayana !== false;
  const enabled = values.relics > 0 || values.atheism || mahayana || hasCs;
  return {
    ...DEFAULT_PRODUCTION_SUPPLY,
    enabled,
    relics: String(values.relics),
    atheism: values.atheism,
    mahayana,
    ...(hasCs ? { civSpecific: cs } : {}),
  };
}

/** 从已携带的 ProductionSupplyConfig 构造规范化 fm 供给快照；无有效非默认项时返回 undefined。 */
export function snapshotFromCarriedSupply(
  supply: ProductionSupplyConfig | undefined,
): FormationOriginSupplySnapshot | undefined {
  if (!supply?.enabled) return undefined;
  const relics = canonicalSupplyIntStr(supply.relics, SUPPLY_RELIC_MAX);
  const cs = supply.civSpecific;
  const feit = canonicalSupplyIntStr(cs?.feitoria, SUPPLY_FEITORIA_MAX);
  const msheep = canonicalSupplyIntStr(cs?.millSheep, SUPPLY_LIVESTOCK_MAX);
  const mcow = canonicalSupplyIntStr(cs?.millCows, SUPPLY_LIVESTOCK_MAX);
  const tunt = canonicalSupplyIntStr(cs?.tuntianSoldiers, SUPPLY_TUNTIAN_MAX);
  const aura = cs?.churchAura?.length
    ? LEDGER_RESOURCE_ORDER.filter((r) => cs.churchAura!.includes(r))
    : [];

  const out: {
    relics?: string;
    ath?: true;
    feit?: string;
    fc?: readonly GatherRes[];
    msheep?: string;
    mcow?: string;
    tuntian?: true;
    tunt?: string;
    vin?: true;
    pm?: true;
  } = {};

  if (relics && relics !== '0') out.relics = relics;
  if (supply.atheism === true) out.ath = true;
  if (feit && feit !== '0') out.feit = feit;
  if (aura.length > 0) out.fc = aura;
  if (msheep && msheep !== '0') out.msheep = msheep;
  if (mcow && mcow !== '0') out.mcow = mcow;
  if (cs?.tuntian === true) {
    out.tuntian = true;
    if (tunt && tunt !== '0') out.tunt = tunt;
  }
  if (cs?.vineyards === true) out.vin = true;
  if (cs?.paperMoney === true) out.pm = true;

  return Object.keys(out).length > 0 ? out : undefined;
}

/** 从稳态参数直接构造规范化 fm 供给快照（含文明归属过滤）。 */
export function snapshotFromSteadyValues(
  civ: string,
  values: FormationSteadyQueryValues,
): FormationOriginSupplySnapshot | undefined {
  return snapshotFromCarriedSupply(buildFormationSteadySupply(civ, values));
}

export function appendOriginSupplySnapshotParams(
  query: URLSearchParams,
  snap: FormationOriginSupplySnapshot | undefined,
): void {
  if (!snap) return;
  if (snap.relics) query.set('relics', snap.relics);
  if (snap.ath) query.set('ath', '1');
  if (snap.feit) query.set('feit', snap.feit);
  if (snap.fc?.length) {
    const tokens = [...new Set(snap.fc.map((r) => r.toLowerCase()))].sort();
    if (tokens.length) query.set('fc', tokens.join(','));
  }
  if (snap.msheep) query.set('msheep', snap.msheep);
  if (snap.mcow) query.set('mcow', snap.mcow);
  if (snap.tuntian) query.set('tuntian', '1');
  if (snap.tuntian && snap.tunt) query.set('tunt', snap.tunt);
  if (snap.vin) query.set('vin', '1');
  if (snap.pm) query.set('pm', '1');
}

function formatAuraZh(aura: readonly GatherRes[] | undefined): string {
  if (!aura?.length) return '关';
  return LEDGER_RESOURCE_ORDER.filter((r) => aura.includes(r)).map((r) => RES_ZH[r]).join('、');
}

/** 生成供给快照前后变更列表，格式「{项目}从 {原值} 调到 {新值}」。 */
export function diffFormationSupplySnapshots(
  prev: FormationOriginSupplySnapshot | undefined,
  next: FormationOriginSupplySnapshot | undefined,
): string[] {
  const changes: string[] = [];

  const pRelics = prev?.relics ?? '0';
  const nRelics = next?.relics ?? '0';
  if (pRelics !== nRelics) changes.push(`圣物从 ${pRelics} 件调到 ${nRelics} 件`);

  const pAth = prev?.ath === true;
  const nAth = next?.ath === true;
  if (pAth !== nAth) changes.push(`无神论从 ${pAth ? '开' : '关'} 调到 ${nAth ? '开' : '关'}`);

  const pFeit = prev?.feit ?? '0';
  const nFeit = next?.feit ?? '0';
  if (pFeit !== nFeit) changes.push(`大商站从 ${pFeit} 座调到 ${nFeit} 座`);

  const pFc = formatAuraZh(prev?.fc);
  const nFc = formatAuraZh(next?.fc);
  if (pFc !== nFc) changes.push(`强化教堂光环从 ${pFc} 调到 ${nFc}`);

  const pSheep = prev?.msheep ?? '0';
  const nSheep = next?.msheep ?? '0';
  if (pSheep !== nSheep) changes.push(`磨坊绵羊从 ${pSheep} 头调到 ${nSheep} 头`);

  const pCow = prev?.mcow ?? '0';
  const nCow = next?.mcow ?? '0';
  if (pCow !== nCow) changes.push(`磨坊牛从 ${pCow} 头调到 ${nCow} 头`);

  const pTuntian = prev?.tuntian === true;
  const nTuntian = next?.tuntian === true;
  if (pTuntian !== nTuntian) changes.push(`屯田从 ${pTuntian ? '开' : '关'} 调到 ${nTuntian ? '开' : '关'}`);

  const pTunt = prev?.tunt ?? '0';
  const nTunt = next?.tunt ?? '0';
  if (pTunt !== nTunt) changes.push(`屯田陆军存量从 ${pTunt} 名调到 ${nTunt} 名`);

  const pVin = prev?.vin === true;
  const nVin = next?.vin === true;
  if (pVin !== nVin) changes.push(`勃艮第葡萄园从 ${pVin ? '开' : '关'} 调到 ${nVin ? '开' : '关'}`);

  const pPm = prev?.pm === true;
  const nPm = next?.pm === true;
  if (pPm !== nPm) changes.push(`纸币从 ${pPm ? '开' : '关'} 调到 ${nPm ? '开' : '关'}`);

  return changes;
}

export function checkOriginSupplyCivOwnership(
  civ: string,
  snap: FormationOriginSupplySnapshot | undefined,
  field: string,
): string | null {
  if (!snap) return null;
  if (snap.feit !== undefined && civ !== 'Portuguese') return `${field}-feit-non-portuguese`;
  if (snap.fc !== undefined && civ !== 'Georgians') return `${field}-fc-non-georgians`;
  if ((snap.msheep !== undefined || snap.mcow !== undefined) && civ !== 'Gurjaras') return `${field}-mill-non-gurjaras`;
  if ((snap.tuntian !== undefined || snap.tunt !== undefined) && civ !== 'Wei') return `${field}-tuntian-non-wei`;
  if (snap.vin !== undefined && civ !== 'Burgundians') return `${field}-vin-non-burgundians`;
  if (snap.pm !== undefined && civ !== 'Vietnamese') return `${field}-pm-non-vietnamese`;
  return null;
}
