import type { GatherRes } from './realCost';
import { readCivSupplyData, validateCivSupplyShape, isCivSupplyTech, type ProductionConfig } from './productionCatalog';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_SAXONS_DROPOFF_MAX,
  SUPPLY_SAXONS_DROPOFF_STEP,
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

export { readCivSupplyData, validateCivSupplyShape, isCivSupplyTech };

const parseIntRaw = (raw: string): number | null => (/^\d+$/.test(raw) ? Number(raw) : null);

const PAPER_MONEY_TIER_LABELS = ['无伐木科技', '双刃斧', '弓锯', '双人锯'] as const;
const SDROP_RE = /^\d+(?:\.\d+)?$/;

/** 解析撒克逊资源点木转石建成节奏（接受 0..15、0.5 步进及整档 .0 写法，issue 2636）。 */
export function parseSaxonsDropOffRate(raw: string | undefined): number | null {
  if (raw === undefined || raw === '') return 0;
  const trimmed = raw.trim();
  if (!SDROP_RE.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0 || n > SUPPLY_SAXONS_DROPOFF_MAX) return null;
  const doubled = n / SUPPLY_SAXONS_DROPOFF_STEP;
  if (Math.abs(doubled - Math.round(doubled)) > 1e-9) return null;
  return Math.round(doubled) * SUPPLY_SAXONS_DROPOFF_STEP;
}

/** 规范 URL 与展示格式：整档去 .0，半档留 .5。 */
export function formatSaxonsDropOffRate(rate: number): string {
  const rounded = Math.round(rate * 2) / 2;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** 按扣除其他外供、未扣 1465 自身返石前的石料缺口计算一键补齐目标（向上进到 0.5，封顶 15）。 */
export function saxonsDropOffTargetRate(stoneGapBeforeDropOff: number): number {
  if (!Number.isFinite(stoneGapBeforeDropOff) || stoneGapBeforeDropOff <= 0) return 0;
  const cs = readCivSupplyData();
  const stonePerDrop = cs?.saxonsDropOff.grant.Stone ?? 10;
  return Math.min(SUPPLY_SAXONS_DROPOFF_MAX, Math.ceil((stoneGapBeforeDropOff / stonePerDrop) * 2 - 1e-9) / 2);
}

export function civSupplyTechIdsForContext(civ: string, age: number): number[] {
  const cs = readCivSupplyData();
  if (!cs) return [];
  return (['vineyards', 'paperMoney', 'tuntian'] as const)
    .filter((k) => civ === cs[k].civ && age >= cs[k].age)
    .map((k) => cs[k].tech);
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

  const checkBounded = (
    key: keyof SupplyFieldErrors,
    raw: string | undefined,
    canUse: boolean,
    max: number,
    mismatchMsg: string,
    label: string,
  ) => {
    if (raw === undefined) return;
    if (!canUse) {
      if (raw !== '0') errors.push(mismatchMsg);
      return;
    }
    const count = parseIntRaw(raw);
    if (count === null || count > max) {
      const message = `${label}须为 0–${max} 的整数。`;
      errors.push(message);
      fieldErrors[key] = message;
    }
  };

  checkBounded('feitoria', civSpecific.feitoria, civ === cs.feitoria.civ && age === cs.feitoria.age, SUPPLY_FEITORIA_MAX, '大商站仅适用于葡萄牙帝王时代。', '大商站座数');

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
  checkBounded('millSheep', civSpecific.millSheep, canGurjara, SUPPLY_LIVESTOCK_MAX, '磨坊驻扎牲畜仅适用于瞿折罗。', '绵羊类数量');
  checkBounded('millCows', civSpecific.millCows, canGurjara, SUPPLY_LIVESTOCK_MAX, '磨坊驻扎牲畜仅适用于瞿折罗。', '牛类数量');

  for (const [kind, msg] of [
    ['vineyards', '勃艮第葡萄园仅适用于勃艮第城堡时代及以后。'],
    ['paperMoney', '纸币仅适用于越南帝王时代。'],
    ['tuntian', '屯田仅适用于魏城堡时代及以后。'],
  ] as const) {
    const entry = cs[kind];
    if (civSpecific[kind] === true && (civ !== entry.civ || age < entry.age)) errors.push(msg);
  }

  checkBounded(
    'tuntianSoldiers',
    civSpecific.tuntianSoldiers,
    isCivSupplyTechActive('tuntian', civ, age, selected, civSpecific),
    SUPPLY_TUNTIAN_MAX,
    '屯田陆军存量仅在魏城堡时代及以上且已研究屯田时生效。',
    '合资格陆军存量',
  );

  if (civSpecific.saxonsDropOffRate !== undefined && civSpecific.saxonsDropOffRate !== '' && civSpecific.saxonsDropOffRate !== '0') {
    if (civ !== cs.saxonsDropOff.civ) {
      errors.push('资源点木转石仅适用于撒克逊人。');
    } else {
      const rate = parseSaxonsDropOffRate(civSpecific.saxonsDropOffRate);
      if (rate === null) {
        const message = '请填 0–15 座/分，每次调整 0.5 座/分。';
        errors.push(message);
        fieldErrors.saxonsDropOffRate = message;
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

  const pushByproduct = (kind: 'vineyards' | 'paper-money', source: GatherRes, pct: number, label: string, detail?: string) => {
    const rate = pct / 100;
    edges.push({
      source,
      target: 'Gold',
      ratio: rate / workRates[source],
      label,
      ...(detail ? { detail } : {}),
      perWorkerPerMin: 60 * rate * (ratesPerSecond[source] / workRates[source]),
      kind,
    });
  };

  if (isCivSupplyTechActive('vineyards', config.civ, config.age, selected, supply.civSpecific)) {
    if (supply.foodTask === 'farm' && workRates.Food > 0) {
      pushByproduct('vineyards', 'Food', cs.vineyards.res236, '勃艮第葡萄园副产');
      appliedLabels.push('勃艮第葡萄园农夫副产黄金已计入');
    } else {
      appliedLabels.push('勃艮第葡萄园仅在农田食物任务下计入副产黄金');
    }
  }

  if (isCivSupplyTechActive('paperMoney', config.civ, config.age, selected, supply.civSpecific) && workRates.Wood > 0) {
    const tier = paperMoneyTierState(selected);
    if (tier) {
      pushByproduct('paper-money', 'Wood', tier.res266, '纸币副产', tier.tierLabel);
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

  const intVal = (raw?: string) => parseIntRaw(raw ?? '0') ?? 0;
  const pushFac = (resource: GatherRes, amount: number, count: number, label: string) =>
    externalItems.push({ sourceKind: 'facility', resource, amount, count, label });

  if (cs && aura.length > 0) {
    appliedLabels.push(`格鲁吉亚强化教堂光环（已覆盖 ${aura.length} 项陆上村民）已计入`);
  }

  if (cs && config.civ === cs.feitoria.civ && config.age === cs.feitoria.age) {
    const count = intVal(supply.civSpecific?.feitoria);
    if (count > 0) {
      const perMin = feitoriaRatesPerMin()!;
      const label = `大商站外供（${count} 座）`;
      for (const r of LEDGER_RESOURCE_ORDER) pushFac(r, perMin[r] * count, count, label);
      const pop = perMin.population * count;
      entities.push({ kind: 'feitoria', label: '座大商站', count, population: pop });
      popFacilities.push({ kind: 'feitoria', label: '大商站', count, unitPop: perMin.population, population: pop });
      appliedLabels.push(`葡萄牙大商站外供（${count} 座）已计入`);
    }
  }

  if (cs && config.civ === cs.gurjaraMill.civ && config.age >= cs.gurjaraMill.age) {
    const sheep = intVal(supply.civSpecific?.millSheep);
    const cows = intVal(supply.civSpecific?.millCows);
    const mill = gurjaraMillFoodRate(sheep, cows);
    gurjaraMinMills = mill.minMills;
    if (mill.totalCount > 0 && mill.foodPerMin > 0) {
      const parts = [sheep > 0 ? `${sheep} 羊` : '', cows > 0 ? `${cows} 牛` : ''].filter(Boolean);
      const desc = parts.join(' + ');
      pushFac('Food', mill.foodPerMin, mill.totalCount, `磨坊牲畜外供（${desc}）`);
      entities.push({ kind: 'gurjara-mill', label: '只驻扎牲畜', count: mill.totalCount, population: 0, minMills: mill.minMills });
      appliedLabels.push(`瞿折罗磨坊驻扎牲畜（${desc}）已计入`);
    }
  }

  if (cs && isCivSupplyTechActive('tuntian', config.civ, config.age, selected, supply.civSpecific)) {
    const soldiers = intVal(supply.civSpecific?.tuntianSoldiers);
    if (soldiers > 0) {
      pushFac('Food', soldiers * tuntianFoodPerSoldierPerMin(), soldiers, `屯田外供（${soldiers} 名陆军）`);
      entities.push({ kind: 'tuntian', label: '名屯田陆军', count: soldiers, population: 0 });
      appliedLabels.push(`魏屯田陆军外供（${soldiers} 名）已计入`);
    }
  }

  if (cs && config.civ === cs.saxonsDropOff.civ) {
    const rate = parseSaxonsDropOffRate(supply.civSpecific?.saxonsDropOffRate);
    if (rate !== null && rate > 0) {
      const fmt = formatSaxonsDropOffRate(rate);
      const label = `撒克逊资源点外供（${fmt} 座/分）`;
      pushFac('Stone', rate * cs.saxonsDropOff.grant.Stone, rate, label);
      pushFac('Food', rate * cs.saxonsDropOff.grant.Food, rate, label);
      appliedLabels.push(`撒克逊资源点木转石（${fmt} 座/分）已计入`);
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
