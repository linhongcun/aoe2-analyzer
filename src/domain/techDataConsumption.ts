/**
 * 全站科技的数据消费分类与底部 DetailSource 三态说明（纯函数）。
 * 严格按站内工具/数据层实际解码消费的规则类目自动推导，零硬编码科技 ID；
 * 绝不以 dat.eco.length > 0 冒充已编码，仅不透明 res:33 与未消费杂项资源槽归入 unencoded。
 */
import { ECO, type EcoDataView } from '../data/eco';
import { RELIC_INCOME_RAW } from '../data/relicIncome';
import { BALLISTICS_TECH_ID } from './accuracyBoundary';
import { CONVERT_RESIST_MAX_RES, CONVERT_RESIST_MIN_RES, resistDelta } from './conversion';
import { DAT, type DatEco, type DatFile } from './datEffects';
import { getProjectileGuidanceScope } from './duelUnmodeledEco';
import { GARRISON_NUMERIC_EFFECT_TECH_IDS } from './garrisonTechs';
import { TRADE_FEE_RES, TRIBUTE_TAX_RES } from './marketFeeFacts';
import { matchesScriptedTechUnit, scriptedTechMechanism } from './scriptedUnmodeled';
import type { Building, Tech, Unit } from './types';
import { isUnitCostAttribute } from './unitCostAttrs';

export const TECH_COST_OPS = new Set(['set', 'mul', 'add']);
export const POPULATION_SPACE_ATTR = 110;
const CONVERSION_RES = new Set([27, 28, 29, 192, 193]);
const UNIT_COMBAT_NOTICE_ATTRS = new Set([22, 62, 63, 102, 107, 109, 118]);
const BUILDING_GARRISON_ATTRS = new Set([102, 107]);
const BUILDING_COMBAT_NOTICE_ATTRS = new Set([22, 24, 109]);
const PAYOFF_GATHER_TARGETS = new Set(['task:wood', 'task:gold', 'task:stone']);
const FARM_FOOD_RES = 36;
const FISHING_SHIP_CLASS = 21;

export interface RelicModifierSummary {
  techId?: number | null;
  resources?: readonly number[];
  value?: number;
}
export interface RelicDataSummary {
  modifiers?: Readonly<Record<string, RelicModifierSummary | undefined>>;
}

function readRelicTechIds(raw: unknown): ReadonlySet<number> {
  const mods = raw && typeof raw === 'object' ? (raw as RelicDataSummary).modifiers : undefined;
  if (!mods || typeof mods !== 'object') return new Set();
  const ids = new Set<number>();
  for (const m of Object.values(mods)) {
    if (
      m &&
      typeof m.techId === 'number' &&
      Number.isSafeInteger(m.techId) &&
      Array.isArray(m.resources) &&
      m.resources.length > 0 &&
      typeof m.value === 'number' &&
      Number.isFinite(m.value)
    ) {
      ids.add(m.techId);
    }
  }
  return ids;
}

const DEFAULT_RELIC_TECH_IDS: ReadonlySet<number> = readRelicTechIds(RELIC_INCOME_RAW);

export type TechDataConsumptionKind = 'simulated' | 'cost' | 'consumed' | 'unencoded';
export type TechAdoptedDomain =
  | 'market'
  | 'eco-payoff'
  | 'production'
  | 'construction'
  | 'real-cost'
  | 'relic-income'
  | 'eco-farm'
  | 'eco-fishing'
  | 'eco-build'
  | 'garrison-healing'
  | 'building-garrison'
  | 'building-civ-rank'
  | 'conversion'
  | 'army-cost';
export type TechNoticeDomain =
  'unit-sim-notice' | 'duel-unmodeled' | 'unit-civ-rank-notice' | 'ballistics-notice' | 'building-sim-notice' | 'building-combat-notice';
export type TechConsumedDomain = 'cost-unit' | 'cost-building' | TechAdoptedDomain | TechNoticeDomain;

export interface TechDataConsumption {
  kind: TechDataConsumptionKind;
  domains: TechConsumedDomain[];
  hasUndecoded: boolean;
  sourceNote: string;
}
export interface TechConsumptionDeps {
  dat?: DatFile;
  eco?: EcoDataView;
  relic?: RelicDataSummary | null;
  garrisonNumericTechIds?: ReadonlySet<number>;
  unitById?: Readonly<Record<number, Unit>>;
  buildingById?: Readonly<Record<number, Building>>;
}

export const validCostEffectsOf = (datEco: readonly DatEco[]): DatEco[] =>
  datEco.filter((e) => isUnitCostAttribute(e.a) && TECH_COST_OPS.has(e.op) && (e.t?.length ?? 0) > 0);

export const validPopulationEffectsOf = (datEco: readonly DatEco[]): DatEco[] =>
  datEco.filter((e) => e.a === POPULATION_SPACE_ATTR && e.op === 'set' && typeof e.v === 'number' && Number.isFinite(e.v) && e.v < 0 && (e.t?.length ?? 0) > 0);

const DOMAIN_LABEL: Record<TechAdoptedDomain | TechNoticeDomain, readonly [string, boolean]> = {
  market: ['市场', true],
  'eco-payoff': ['经济收益', true],
  production: ['持续生产', true],
  construction: ['多人施工', true],
  'real-cost': ['真实成本', false],
  'relic-income': ['圣物收益', true],
  'eco-farm': ['农田食物量', false],
  'eco-fishing': ['渔船采集', false],
  'eco-build': ['开局模拟', true],
  'garrison-healing': ['驻军回血', true],
  'building-garrison': ['建筑驻军', false],
  'building-civ-rank': ['建筑满科技对照', false],
  conversion: ['招降说明与阵容账本', false],
  'army-cost': ['阵容账本', true],
  'unit-sim-notice': ['单位科技模拟器', false],
  'duel-unmodeled': ['单位 PK', false],
  'unit-civ-rank-notice': ['单位满科技对照', false],
  'ballistics-notice': ['单位 PK 与科技模拟器', false],
  'building-sim-notice': ['建筑模拟器', false],
  'building-combat-notice': ['建筑满科技对照', false],
};

function formatConsumers(domains: readonly (TechAdoptedDomain | TechNoticeDomain)[]): string {
  const unique = [...new Set(domains)];
  const labels = unique.map((d) => DOMAIN_LABEL[d][0]);
  const appendTool = unique.length > 0 && unique.every((d) => DOMAIN_LABEL[d][1]);
  const joinAnd = (l: string, r: string) => (/[A-Za-z0-9]$/.test(l) ? `${l} 与${r}` : `${l}与${r}`);
  const text =
    labels.length <= 1
      ? (labels[0] ?? '站内')
      : labels.some((l) => l.includes('与'))
        ? labels.join('、')
        : labels.length === 2
          ? joinAnd(labels[0]!, labels[1]!)
          : joinAnd(labels.slice(0, -1).join('、'), labels[labels.length - 1]!);
  return appendTool ? `${text}工具` : text;
}

/** 按站内工具/数据层实际解码消费的规则分类单条科技，生成底部 DetailSource 三态说明。 */
export function classifyTechDataConsumption(
  tech: Pick<Tech, 'id' | 'en'> & Partial<Pick<Tech, 'type' | 'civs'>>,
  hasSimEntries: boolean,
  deps: TechConsumptionDeps = {},
): TechDataConsumption {
  if (hasSimEntries) {
    return { kind: 'simulated', domains: [], hasUndecoded: false, sourceNote: '结构化效果与科技模拟器同源；未编码效果以游戏说明为准' };
  }

  const dat = deps.dat ?? DAT;
  const ecoData = deps.eco ?? ECO;
  const datTech = dat.techs[tech.en];
  const datEco = datTech?.eco ?? [];
  const hasResMarker = datEco.some((e) => e.res !== undefined);

  const hasUnitTarget = (ids: readonly number[] | undefined): boolean =>
    Boolean(ids?.length && (deps.unitById ? ids.some((id) => !!deps.unitById![id]) : !deps.buildingById));
  const hasBuildingTarget = (ids: readonly number[] | undefined): boolean =>
    Boolean(ids?.length && deps.buildingById && ids.some((id) => !!deps.buildingById![id]));
  const techOwnedByEntity = (civs: readonly string[]) => !tech.civs?.length || tech.civs.some((c) => civs.includes(c));
  const hasMultiCiv = <T extends { civs: readonly string[] }>(ids: readonly number[] | undefined, map?: Readonly<Record<number, T>>): boolean =>
    Boolean(
      ids?.length &&
      map &&
      ids.some((id) => {
        const e = map[id];
        return Boolean(e && e.civs.length >= 2 && techOwnedByEntity(e.civs));
      }),
    );

  const costEffects = validCostEffectsOf(datEco);
  if (costEffects.length > 0) {
    const targetIds = [...new Set(costEffects.flatMap((e) => e.t ?? []))];
    const hasUnit = hasUnitTarget(targetIds);
    const hasBuilding = hasBuildingTarget(targetIds);
    const domains: TechConsumedDomain[] = [...(hasUnit ? (['cost-unit'] as const) : []), ...(hasBuilding ? (['cost-building'] as const) : [])];
    if (!domains.length) domains.push('cost-unit');
    const hasUndecoded = hasResMarker || datEco.some((e) => isUnitCostAttribute(e.a) && !TECH_COST_OPS.has(e.op));
    const scopeLabel = hasUnit && hasBuilding ? '训练与建造' : hasBuilding ? '建造' : '训练';
    return {
      kind: 'cost',
      domains,
      hasUndecoded,
      sourceNote: hasUndecoded
        ? `部分${scopeLabel}费用已按固定数据编码；其余效果以游戏说明为准`
        : `${scopeLabel}费用已按固定数据编码；未在站内消费的效果以游戏说明为准`,
    };
  }

  const adopted: TechAdoptedDomain[] = [];
  const notices: TechNoticeDomain[] = [];
  const inEcoTechs = Object.hasOwn(ecoData.ecoTechs, String(tech.id));
  const inCivEcoTechs = Boolean(ecoData.civEcoTechs && Object.hasOwn(ecoData.civEcoTechs, String(tech.id)));
  const ecoEffects = ecoData.ecoTechs[tech.id]?.effects ?? [];
  const isMarket =
    (inEcoTechs || inCivEcoTechs) && datEco.some((e) => (e.res === TRADE_FEE_RES || e.res === TRIBUTE_TAX_RES) && e.op === 'set' && Number.isFinite(e.v));

  if (inCivEcoTechs) adopted.push('production');
  if (isMarket) adopted.push('market');
  if ((deps.relic === undefined ? DEFAULT_RELIC_TECH_IDS : readRelicTechIds(deps.relic)).has(tech.id)) adopted.push('relic-income');

  if (inEcoTechs && !isMarket) {
    if (ecoEffects.some((e) => e.kind === 'attr' && e.attr === 'workRate' && PAYOFF_GATHER_TARGETS.has(e.target ?? ''))) {
      adopted.push('eco-payoff', 'production', 'construction', 'real-cost', 'eco-build');
    } else if (ecoEffects.some((e) => e.kind === 'res' && e.res === FARM_FOOD_RES)) {
      adopted.push('eco-farm');
      if (ecoEffects.some((e) => e.kind === 'attr' && e.target === 'task:farm' && e.attr === 'carry' && (e.v ?? 0) > 0)) {
        adopted.push('production', 'construction', 'eco-build');
      }
    } else if (
      ecoEffects.some((e) => e.target === `class:${FISHING_SHIP_CLASS}`) ||
      datEco.some((e) => (e.a === 13 || e.a === 14) && e.cls === FISHING_SHIP_CLASS)
    ) {
      adopted.push('eco-fishing', 'eco-build');
    }
  }

  const isUniqueOrUnspecified = tech.type === undefined || tech.type === 'UniqueTech';
  if (
    !inEcoTechs &&
    datEco.some(
      (e) => e.a === 13 && TECH_COST_OPS.has(e.op) && Number.isFinite(e.v) && ((e.op !== 'mul' && e.op !== 'set') || e.v > 0) && hasBuildingTarget(e.t),
    )
  ) {
    adopted.push('production');
    if (
      isUniqueOrUnspecified &&
      datEco.some((e) => e.a === 13 && e.op === 'mul' && e.v > 0 && (deps.buildingById ? hasMultiCiv(e.t, deps.buildingById) : true))
    ) {
      notices.push('building-combat-notice');
    }
  }

  if (datEco.some((e) => e.a === 108 && TECH_COST_OPS.has(e.op) && (deps.buildingById ? hasBuildingTarget(e.t) : (e.t?.length ?? 0) > 0))) {
    adopted.push('garrison-healing');
  }

  if (
    (deps.garrisonNumericTechIds ?? GARRISON_NUMERIC_EFFECT_TECH_IDS).has(tech.id) ||
    datEco.some((e) => e.a !== undefined && BUILDING_GARRISON_ATTRS.has(e.a) && TECH_COST_OPS.has(e.op) && hasBuildingTarget(e.t))
  ) {
    adopted.push('building-garrison');
  }
  if (
    isUniqueOrUnspecified &&
    datEco.some((e) => e.a === 102 && e.op === 'add' && e.v > 0 && (deps.buildingById ? hasMultiCiv(e.t, deps.buildingById) : hasBuildingTarget(e.t)))
  ) {
    adopted.push('building-civ-rank');
  }

  const hasMixedConvertResist =
    Boolean(datTech) &&
    resistDelta({ ...datTech!, rules: [], eco: datEco.filter((e) => e.res === CONVERT_RESIST_MIN_RES || e.res === CONVERT_RESIST_MAX_RES) }) !== null;
  if (resistDelta(datTech) !== null) {
    adopted.push('conversion');
  } else if (
    hasMixedConvertResist ||
    datEco.some((e) => e.res !== undefined && CONVERSION_RES.has(e.res)) ||
    datEco.some((e) => e.a === 10 && TECH_COST_OPS.has(e.op) && hasUnitTarget(e.t))
  ) {
    adopted.push('army-cost');
  }

  const hasPopulationSpace = validPopulationEffectsOf(datEco).some((e) =>
    Boolean(
      e.t?.length &&
      (deps.unitById
        ? e.t.some((id) => {
            const u = deps.unitById![id];
            return Boolean(u && techOwnedByEntity(u.civs));
          })
        : hasUnitTarget(e.t)),
    ),
  );
  if (hasPopulationSpace && !adopted.includes('army-cost')) adopted.push('army-cost');

  const poisonScope = dat.projectilePoison?.[tech.en];
  const passThroughScope = dat.projectilePassThrough?.[tech.en];
  const guidanceScope = getProjectileGuidanceScope(tech.en, dat);
  const scriptedScope = scriptedTechMechanism(tech.en);
  const scriptedTargetIds = scriptedScope
    ? [
        ...(scriptedScope.units ?? []),
        ...(scriptedScope.armorClasses?.length && deps.unitById
          ? Object.values(deps.unitById)
              .filter((u) => techOwnedByEntity(u.civs) && matchesScriptedTechUnit(scriptedScope, u.id, u.cls))
              .map((u) => u.id)
          : []),
      ]
    : [];

  if (tech.id === BALLISTICS_TECH_ID && Boolean(dat.ballistics)) notices.push('ballistics-notice');
  if ((guidanceScope?.units.length ?? 0) > 0) notices.push('unit-sim-notice');

  const duelUnmodeledTargetIds = [
    ...datEco.filter((e) => e.a !== undefined && UNIT_COMBAT_NOTICE_ATTRS.has(e.a) && TECH_COST_OPS.has(e.op)).flatMap((e) => e.t ?? []),
    ...(poisonScope?.units ?? []),
    ...(passThroughScope?.units ?? []),
    ...(guidanceScope?.units ?? []),
    ...scriptedTargetIds,
  ];
  if (
    hasUnitTarget(duelUnmodeledTargetIds) ||
    (poisonScope?.units.length ?? 0) > 0 ||
    (passThroughScope?.units.length ?? 0) > 0 ||
    (guidanceScope?.units.length ?? 0) > 0 ||
    Boolean(scriptedScope && (!deps.unitById || scriptedTargetIds.length > 0))
  ) {
    notices.push('duel-unmodeled');
    if (hasMultiCiv(duelUnmodeledTargetIds, deps.unitById)) notices.push('unit-civ-rank-notice');
  }

  if ((poisonScope?.buildings.length ?? 0) > 0 || (guidanceScope?.buildings.length ?? 0) > 0) notices.push('building-sim-notice');

  const hasGuidanceBuildingRank =
    isUniqueOrUnspecified &&
    (guidanceScope?.buildings.length ?? 0) > 0 &&
    (deps.buildingById ? hasMultiCiv(guidanceScope!.buildings, deps.buildingById) : true);
  if (
    (datEco.some((e) => e.a !== undefined && BUILDING_COMBAT_NOTICE_ATTRS.has(e.a) && TECH_COST_OPS.has(e.op) && hasBuildingTarget(e.t)) ||
      (poisonScope?.buildings.length ?? 0) > 0 ||
      (passThroughScope?.buildings.length ?? 0) > 0 ||
      hasGuidanceBuildingRank) &&
    !notices.includes('building-combat-notice')
  ) {
    notices.push('building-combat-notice');
  }

  const domains: TechConsumedDomain[] = [...adopted, ...notices];
  if (domains.length > 0) {
    const withGap = (subject: string, verb: string) => (/[A-Za-z0-9]$/.test(subject) ? `${subject} ${verb}` : `${subject}${verb}`);
    const clauses: string[] = [
      ...(adopted.length > 0 ? [withGap(formatConsumers(adopted), '已采用固定数据编码')] : []),
      ...(notices.length > 0 ? [withGap(formatConsumers(notices), '已读取固定数据编码作机制提示')] : []),
    ];
    return { kind: 'consumed', domains, hasUndecoded: hasResMarker, sourceNote: `本页不逐条模拟属性；${clauses.join('，')}，其余效果以游戏说明为准` };
  }
  return { kind: 'unencoded', domains: [], hasUndecoded: hasResMarker, sourceNote: '这条科技没有已解码数值规则，以游戏说明为准' };
}
