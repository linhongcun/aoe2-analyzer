import { ECO as eco } from '../data/eco';
import type { CivSupplyData } from './ecoTypes';
import type { GatherRes } from './realCost';
import type { ProductionConfig } from './production';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_TUNTIAN_MAX,
  type CivSupplyLedgerMeta,
  type ProductionCivSupplyConfig,
  type ProductionSupplyConfig,
  type SupplyByproductItem,
  type SupplyExternalItem,
  type SupplyFacilityEntity,
  type SupplyFacilityPop,
  type SupplyFieldErrors,
} from './productionSupplyTypes';

const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isPosInt = (v: unknown): v is number => isPos(v) && Number.isSafeInteger(v);
const parseIntRaw = (raw: string): number | null => (/^\d+$/.test(raw) ? Number(raw) : null);

const PAPER_MONEY_TIER_LABELS = ['无伐木科技', '双刃斧', '弓锯', '双人锯'] as const;

let cachedSource: unknown;
let cachedValidated: CivSupplyData | null = null;

export function readCivSupplyData(): CivSupplyData | null {
  const cs = eco.civSupply;
  if (cs === cachedSource) return cachedValidated;
  cachedSource = cs;
  cachedValidated = validateCivSupplyShape(cs);
  return cachedValidated;
}

function isValidKhitanPasture(kp: CivSupplyData['khitanPasture'] | undefined): boolean {
  if (!kp || kp.civ !== 'Khitans' || kp.building !== 1889 || kp.completedUnit !== 1897 || kp.annexBuilding !== 1890 || kp.footprintTiles !== 4 || kp.maxWorkers !== 2 || kp.steadyRateClosed !== false) return false;
  const { baseFood: bf, baseAnimals: ba, foodPerAnimal: fpa, ageFood: af, ageAnimals: aa, upgradeSteps: us, upgradeTechs: ut } = kp;
  if (!isPos(kp.cost?.Wood) || !isPosInt(kp.buildTime) || !isPosInt(bf) || !isPosInt(ba) || !isPosInt(fpa) || bf !== ba * fpa) return false;
  if (!isPos(kp.herders?.female?.workRate) || !isPos(kp.herders?.male?.workRate)) return false;
  if (!Array.isArray(af) || !Array.isArray(aa) || af.length !== 4 || aa.length !== 4 || af[0] !== bf || aa[0] !== ba) return false;
  if (!af.every((f, i) => isPosInt(f) && isPosInt(aa[i]) && f === aa[i]! * fpa)) return false;
  if (!Array.isArray(us) || !Array.isArray(ut) || us.length !== 3 || ut.length !== 3) return false;
  let accF = bf;
  let accA = ba;
  return us.every((s, i) => {
    const tech = [1014, 1013, 1012][i];
    if (ut[i] !== tech || !s || s.tech !== tech || s.age !== i + 2 || !isPosInt(s.addFood) || !isPosInt(s.addAnimals) || s.addFood !== s.addAnimals * fpa) return false;
    accF += s.addFood;
    accA += s.addAnimals;
    return af[i + 1] === accF && aa[i + 1] === accA;
  });
}

function validateCivSupplyShape(cs: CivSupplyData | undefined): CivSupplyData | null {
  if (!cs) return null;
  const { feitoria, vineyards, paperMoney, fortifiedChurch, gurjaraMill, tuntian, khitanPasture } = cs;
  if (
    !feitoria ||
    feitoria.civ !== 'Portuguese' ||
    feitoria.building !== 1021 ||
    feitoria.age !== 4 ||
    !isPosInt(feitoria.population) ||
    !LEDGER_RESOURCE_ORDER.every((r) => isPos(feitoria.ratesPerSecond[r]))
  )
    return null;
  if (
    !vineyards ||
    vineyards.civ !== 'Burgundians' ||
    vineyards.tech !== 754 ||
    vineyards.age !== 3 ||
    !isPos(vineyards.res236) ||
    vineyards.effectFunction !== 14
  )
    return null;
  if (
    !paperMoney ||
    paperMoney.civ !== 'Vietnamese' ||
    paperMoney.tech !== 629 ||
    paperMoney.age !== 4 ||
    !isPos(paperMoney.baseRes266) ||
    paperMoney.effectFunction !== 15 ||
    paperMoney.lumberTiers.length !== 3 ||
    !paperMoney.lumberTiers.every((t) => isPosInt(t.requiresLumberTech) && isPos(t.mul))
  )
    return null;
  if (
    !fortifiedChurch ||
    fortifiedChurch.civ !== 'Georgians' ||
    fortifiedChurch.building !== 1806 ||
    fortifiedChurch.upgradeTech !== 930 ||
    fortifiedChurch.baseEnableTech !== 210 ||
    fortifiedChurch.age !== 3 ||
    fortifiedChurch.effectFunction !== 9 ||
    !isPos(fortifiedChurch.workRateMultiplier) ||
    fortifiedChurch.workRateMultiplier <= 1 ||
    fortifiedChurch.stacks !== false ||
    fortifiedChurch.appliesTo !== 'landVillagers'
  )
    return null;
  if (
    !gurjaraMill ||
    gurjaraMill.civ !== 'Gurjaras' ||
    gurjaraMill.tech !== 856 ||
    !isPosInt(gurjaraMill.capacityPerMill) ||
    !isPos(gurjaraMill.res254) ||
    !isPos(gurjaraMill.formulaDivisor) ||
    gurjaraMill.globalDiminishing !== true ||
    !isPos(gurjaraMill.livestock.sheep.food) ||
    !isPos(gurjaraMill.livestock.cow.food)
  )
    return null;
  if (!tuntian || tuntian.civ !== 'Wei' || tuntian.tech !== 1061 || tuntian.age !== 3 || !isPos(tuntian.res287) || !isPosInt(tuntian.periodSeconds))
    return null;
  if (!isValidKhitanPasture(khitanPasture)) return null;
  return cs;
}

/** 数据驱动判定某科技是否属于文明专属供给科技（754/629/1061），零硬编码 ID。 */
export function isCivSupplyTech(id: number, civ?: string): boolean {
  const cs = readCivSupplyData();
  if (!cs) return false;
  const entries = [cs.vineyards, cs.paperMoney, cs.tuntian] as const;
  return entries.some((entry) => entry.tech === id && (civ === undefined || entry.civ === civ));
}

export function civSupplyTechIdsForContext(civ: string, age: number): number[] {
  const cs = readCivSupplyData();
  if (!cs) return [];
  const out: number[] = [];
  if (civ === cs.vineyards.civ && age >= cs.vineyards.age) out.push(cs.vineyards.tech);
  if (civ === cs.paperMoney.civ && age >= cs.paperMoney.age) out.push(cs.paperMoney.tech);
  if (civ === cs.tuntian.civ && age >= cs.tuntian.age) out.push(cs.tuntian.tech);
  return out;
}

export function isCivSupplyTechActive(
  kind: 'vineyards' | 'paperMoney' | 'tuntian',
  civ: string,
  age: number,
  selected: ReadonlySet<number>,
  civSpecific?: ProductionCivSupplyConfig,
): boolean {
  const cs = readCivSupplyData();
  if (!cs) return false;
  const entry = cs[kind];
  if (civ !== entry.civ || age < entry.age) return false;
  return selected.has(entry.tech) || civSpecific?.[kind] === true;
}

export function activeChurchAura(civ: string, age: number, civSpecific?: ProductionCivSupplyConfig): GatherRes[] {
  const cs = readCivSupplyData();
  if (!cs || civ !== cs.fortifiedChurch.civ || age < cs.fortifiedChurch.age) return [];
  const raw = civSpecific?.churchAura;
  if (!raw?.length) return [];
  const set = new Set<GatherRes>(raw.filter((r) => (LEDGER_RESOURCE_ORDER as readonly string[]).includes(r)));
  return LEDGER_RESOURCE_ORDER.filter((r) => set.has(r));
}

export function churchAuraMultiplier(civ: string, age: number, resource: GatherRes, civSpecific?: ProductionCivSupplyConfig): number {
  const cs = readCivSupplyData();
  if (!cs) return 1;
  return activeChurchAura(civ, age, civSpecific).includes(resource) ? cs.fortifiedChurch.workRateMultiplier : 1;
}

export function feitoriaRatesPerMin(): (Record<GatherRes, number> & { population: number }) | null {
  const cs = readCivSupplyData();
  if (!cs) return null;
  const r = cs.feitoria.ratesPerSecond;
  return {
    Food: r.Food * 60,
    Wood: r.Wood * 60,
    Gold: r.Gold * 60,
    Stone: r.Stone * 60,
    population: cs.feitoria.population,
  };
}

export function paperMoneyTierState(selected: ReadonlySet<number>): {
  res266: number;
  tierIndex: number;
  tierLabel: string;
  tiers: { label: string; value: number; active: boolean }[];
} | null {
  const cs = readCivSupplyData();
  if (!cs) return null;
  let current = cs.paperMoney.baseRes266;
  const tierValues = [Math.round(current * 1e6) / 1e6];
  let activeIndex = 0;
  let effective = cs.paperMoney.baseRes266;
  cs.paperMoney.lumberTiers.forEach((tier, index) => {
    current *= tier.mul;
    tierValues.push(Math.round(current * 1e6) / 1e6);
    if (selected.has(tier.requiresLumberTech)) {
      effective *= tier.mul;
      activeIndex = index + 1;
    }
  });
  return {
    res266: Math.round(effective * 1e6) / 1e6,
    tierIndex: activeIndex,
    tierLabel: PAPER_MONEY_TIER_LABELS[activeIndex] ?? PAPER_MONEY_TIER_LABELS[0],
    tiers: PAPER_MONEY_TIER_LABELS.map((label, idx) => ({
      label,
      value: tierValues[idx] ?? cs.paperMoney.baseRes266,
      active: idx === activeIndex,
    })),
  };
}

export function gurjaraMillFoodRate(sheep: number, cows: number): { foodPerMin: number; totalCount: number; minMills: number; capacityPerMill: number } {
  const cs = readCivSupplyData();
  if (!cs) return { foodPerMin: 0, totalCount: 0, minMills: 0, capacityPerMill: 10 };
  const s = Math.max(0, sheep);
  const c = Math.max(0, cows);
  const totalCount = s + c;
  const totalFood = s * cs.gurjaraMill.livestock.sheep.food + c * cs.gurjaraMill.livestock.cow.food;
  const foodPerMin = totalFood > 0 ? cs.gurjaraMill.res254 * Math.log(totalFood / cs.gurjaraMill.formulaDivisor + 1) : 0;
  const minMills = totalCount > 0 ? Math.ceil(totalCount / cs.gurjaraMill.capacityPerMill) : 0;
  return { foodPerMin, totalCount, minMills, capacityPerMill: cs.gurjaraMill.capacityPerMill };
}

export function tuntianFoodPerSoldierPerMin(): number {
  const cs = readCivSupplyData();
  if (!cs) return 0;
  return (cs.tuntian.res287 / cs.tuntian.periodSeconds) * 60;
}

export function validateCivSupplyConfig(
  civ: string,
  age: number,
  selected: ReadonlySet<number>,
  civSpecific?: ProductionCivSupplyConfig,
): { errors: string[]; fieldErrors: Partial<SupplyFieldErrors> } {
  const errors: string[] = [];
  const fieldErrors: Partial<SupplyFieldErrors> = {};
  if (!civSpecific) return { errors, fieldErrors };
  const cs = readCivSupplyData();
  if (!cs) {
    errors.push('文明专属供给数据不完整，已暂停计算。');
    return { errors, fieldErrors };
  }

  if (civSpecific.feitoria !== undefined) {
    const canFeitoria = civ === cs.feitoria.civ && age === cs.feitoria.age;
    if (!canFeitoria) {
      if (civSpecific.feitoria !== '0') errors.push('大商站仅适用于葡萄牙帝王时代。');
    } else {
      const count = parseIntRaw(civSpecific.feitoria);
      if (count === null || count > SUPPLY_FEITORIA_MAX) {
        const message = `大商站座数须为 0–${SUPPLY_FEITORIA_MAX} 的整数。`;
        errors.push(message);
        fieldErrors.feitoria = message;
      }
    }
  }

  if (civSpecific.churchAura !== undefined) {
    if (!Array.isArray(civSpecific.churchAura)) errors.push('强化教堂光环资源参数无效，请重新选择。');
    else {
      const invalid = civSpecific.churchAura.some((r) => !(LEDGER_RESOURCE_ORDER as readonly string[]).includes(r));
      const dup = new Set(civSpecific.churchAura).size !== civSpecific.churchAura.length;
      if (invalid || dup) errors.push('强化教堂光环资源参数无效，请重新选择。');
      else if (civSpecific.churchAura.length > 0 && (civ !== cs.fortifiedChurch.civ || age < cs.fortifiedChurch.age))
        errors.push('强化教堂光环仅适用于格鲁吉亚城堡时代及以后。');
    }
  }

  const canGurjara = civ === cs.gurjaraMill.civ && age >= cs.gurjaraMill.age;
  if (civSpecific.millSheep !== undefined) {
    if (!canGurjara) {
      if (civSpecific.millSheep !== '0') errors.push('磨坊驻扎牲畜仅适用于瞿折罗。');
    } else {
      const count = parseIntRaw(civSpecific.millSheep);
      if (count === null || count > SUPPLY_LIVESTOCK_MAX) {
        const message = `绵羊类数量须为 0–${SUPPLY_LIVESTOCK_MAX} 的整数。`;
        errors.push(message);
        fieldErrors.millSheep = message;
      }
    }
  }
  if (civSpecific.millCows !== undefined) {
    if (!canGurjara) {
      if (civSpecific.millCows !== '0') errors.push('磨坊驻扎牲畜仅适用于瞿折罗。');
    } else {
      const count = parseIntRaw(civSpecific.millCows);
      if (count === null || count > SUPPLY_LIVESTOCK_MAX) {
        const message = `牛类数量须为 0–${SUPPLY_LIVESTOCK_MAX} 的整数。`;
        errors.push(message);
        fieldErrors.millCows = message;
      }
    }
  }

  if (civSpecific.vineyards === true && (civ !== cs.vineyards.civ || age < cs.vineyards.age)) errors.push('勃艮第葡萄园仅适用于勃艮第城堡时代及以后。');
  if (civSpecific.paperMoney === true && (civ !== cs.paperMoney.civ || age < cs.paperMoney.age)) errors.push('纸币仅适用于越南帝王时代。');
  if (civSpecific.tuntian === true && (civ !== cs.tuntian.civ || age < cs.tuntian.age)) errors.push('屯田仅适用于魏城堡时代及以后。');

  if (civSpecific.tuntianSoldiers !== undefined) {
    const tuntianActive = isCivSupplyTechActive('tuntian', civ, age, selected, civSpecific);
    if (!tuntianActive) {
      if (civSpecific.tuntianSoldiers !== '0') errors.push('屯田陆军存量仅在魏城堡时代及以上且已研究屯田时生效。');
    } else {
      const count = parseIntRaw(civSpecific.tuntianSoldiers);
      if (count === null || count > SUPPLY_TUNTIAN_MAX) {
        const message = `合资格陆军存量须为 0–${SUPPLY_TUNTIAN_MAX} 的整数。`;
        errors.push(message);
        fieldErrors.tuntianSoldiers = message;
      }
    }
  }

  return { errors: [...new Set(errors)], fieldErrors };
}

export function civSupplyByproductEdges(
  config: ProductionConfig,
  supply: ProductionSupplyConfig,
  selected: ReadonlySet<number>,
  ratesPerSecond: Record<GatherRes, number>,
  workRates: Record<GatherRes, number>,
): { edges: Omit<SupplyByproductItem, 'amount'>[]; appliedLabels: string[] } {
  const cs = readCivSupplyData();
  if (!cs) return { edges: [], appliedLabels: [] };
  const edges: Omit<SupplyByproductItem, 'amount'>[] = [];
  const appliedLabels: string[] = [];

  if (isCivSupplyTechActive('vineyards', config.civ, config.age, selected, supply.civSpecific)) {
    if (supply.foodTask === 'farm' && workRates.Food > 0) {
      const ratio = cs.vineyards.res236 / 100 / workRates.Food;
      const perWorkerPerMin = 60 * (cs.vineyards.res236 / 100) * (ratesPerSecond.Food / workRates.Food);
      edges.push({
        source: 'Food',
        target: 'Gold',
        ratio,
        label: '勃艮第葡萄园副产',
        perWorkerPerMin,
        kind: 'vineyards',
      });
      appliedLabels.push('勃艮第葡萄园农夫副产黄金已计入');
    } else {
      appliedLabels.push('勃艮第葡萄园仅在农田食物任务下计入副产黄金');
    }
  }

  if (isCivSupplyTechActive('paperMoney', config.civ, config.age, selected, supply.civSpecific) && workRates.Wood > 0) {
    const tier = paperMoneyTierState(selected);
    if (tier) {
      const ratio = tier.res266 / 100 / workRates.Wood;
      const perWorkerPerMin = 60 * (tier.res266 / 100) * (ratesPerSecond.Wood / workRates.Wood);
      edges.push({
        source: 'Wood',
        target: 'Gold',
        ratio,
        label: '纸币副产',
        detail: tier.tierLabel,
        perWorkerPerMin,
        kind: 'paper-money',
      });
      appliedLabels.push(`越南纸币伐木副产黄金（${tier.tierLabel}档位）已计入`);
    }
  }

  return { edges, appliedLabels };
}

export function solveCivSupplyFacilities(
  config: ProductionConfig,
  supply: ProductionSupplyConfig,
  selected: ReadonlySet<number>,
): {
  externalItems: SupplyExternalItem[];
  entities: SupplyFacilityEntity[];
  popFacilities: SupplyFacilityPop[];
  appliedLabels: string[];
  civMeta: CivSupplyLedgerMeta;
} {
  const cs = readCivSupplyData();
  const externalItems: SupplyExternalItem[] = [];
  const entities: SupplyFacilityEntity[] = [];
  const popFacilities: SupplyFacilityPop[] = [];
  const appliedLabels: string[] = [];
  const aura = activeChurchAura(config.civ, config.age, supply.civSpecific);
  let gurjaraMinMills = 0;

  if (cs && aura.length > 0) {
    appliedLabels.push(`格鲁吉亚强化教堂光环（已覆盖 ${aura.length} 项陆上村民）已计入`);
  }

  if (cs && config.civ === cs.feitoria.civ && config.age === cs.feitoria.age) {
    const count = parseIntRaw(supply.civSpecific?.feitoria ?? '0') ?? 0;
    if (count > 0) {
      const perMin = feitoriaRatesPerMin()!;
      const label = `大商站外供（${count} 座）`;
      for (const r of LEDGER_RESOURCE_ORDER) {
        externalItems.push({ sourceKind: 'facility', resource: r, amount: perMin[r] * count, count, label });
      }
      const pop = perMin.population * count;
      entities.push({ kind: 'feitoria', label: '座大商站', count, population: pop });
      popFacilities.push({ kind: 'feitoria', label: '大商站', count, unitPop: perMin.population, population: pop });
      appliedLabels.push(`葡萄牙大商站外供（${count} 座）已计入`);
    }
  }

  if (cs && config.civ === cs.gurjaraMill.civ && config.age >= cs.gurjaraMill.age) {
    const sheep = parseIntRaw(supply.civSpecific?.millSheep ?? '0') ?? 0;
    const cows = parseIntRaw(supply.civSpecific?.millCows ?? '0') ?? 0;
    const mill = gurjaraMillFoodRate(sheep, cows);
    gurjaraMinMills = mill.minMills;
    if (mill.totalCount > 0 && mill.foodPerMin > 0) {
      const parts = [sheep > 0 ? `${sheep} 羊` : '', cows > 0 ? `${cows} 牛` : ''].filter(Boolean);
      externalItems.push({
        sourceKind: 'facility',
        resource: 'Food',
        amount: mill.foodPerMin,
        count: mill.totalCount,
        label: `磨坊牲畜外供（${parts.join(' + ')}）`,
      });
      entities.push({ kind: 'gurjara-mill', label: '只驻扎牲畜', count: mill.totalCount, population: 0, minMills: mill.minMills });
      appliedLabels.push(`瞿折罗磨坊驻扎牲畜（${parts.join(' + ')}）已计入`);
    }
  }

  if (cs && isCivSupplyTechActive('tuntian', config.civ, config.age, selected, supply.civSpecific)) {
    const soldiers = parseIntRaw(supply.civSpecific?.tuntianSoldiers ?? '0') ?? 0;
    if (soldiers > 0) {
      const foodPerMin = soldiers * tuntianFoodPerSoldierPerMin();
      externalItems.push({
        sourceKind: 'facility',
        resource: 'Food',
        amount: foodPerMin,
        count: soldiers,
        label: `屯田外供（${soldiers} 名陆军）`,
      });
      entities.push({ kind: 'tuntian', label: '名屯田陆军', count: soldiers, population: 0 });
      appliedLabels.push(`魏屯田陆军外供（${soldiers} 名）已计入`);
    }
  }

  return {
    externalItems,
    entities,
    popFacilities,
    appliedLabels,
    civMeta: {
      churchAura: aura,
      churchMultiplier: cs?.fortifiedChurch.workRateMultiplier ?? 1.1,
      gurjaraMinMills,
      khitanPasture: Boolean(cs && config.civ === cs.khitanPasture.civ),
    },
  };
}
