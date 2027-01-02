import { evaluateArmyCost, type ResearchEntry } from './armyCost';
import type { ArmyCostConfig } from './armyCostConfig';
import {
  BUILDING_LIMIT,
  isCivEcoTech,
  PRODUCTION_UNLOCK_TECH_IDS,
  productionBuildings,
  productionTechs,
  type ProductionConfig,
  type ProductionContext,
} from './production';
import { civSupplyTechIdsForContext, isCivSupplyTech } from './productionCivSupply';
import { fishingTechEarliestAge } from './productionSupplyGather';
import type { ProductionSupplyConfig } from './productionSupplyTypes';

export interface ArmySupplyRow {
  building: number;
  count: string;
  confirmed: boolean;
}
export interface ArmySupplySettings {
  stance: '' | 'current' | 'plan';
  planned: number[];
  walk: number;
  farm: number;
  rows: ArmySupplyRow[];
  supply?: ProductionSupplyConfig;
}

const heroLimitOf = (unit: { trainLimit?: number } | undefined): number | null =>
  unit && typeof unit.trainLimit === 'number' && Number.isFinite(unit.trainLimit) && unit.trainLimit > 0 ? Math.trunc(unit.trainLimit) : null;

export function armySupplyResearch(ctx: ProductionContext, source: ArmyCostConfig) {
  const production = { civ: source.civ, age: Number(source.age) };
  const available = new Set(
    productionTechs(ctx, production)
      .filter((tech) => !isCivEcoTech(tech.id) && !isCivSupplyTech(tech.id))
      .map((tech) => tech.id),
  );
  const evaluated = evaluateArmyCost(ctx, source);
  const ledger = evaluated.ledger;
  const heroBad = evaluated.training.lines.find(
    (line) => line.unit && heroLimitOf(line.unit) !== null && line.status === 'badqty' && (line.reason.includes('同场仅限') || line.reason.includes('合计')),
  );
  const heroError = heroBad ? (heroBad.reason || '原账本中的唯一英雄数量有误，请返回原账本修正。') : '';
  const withSupport = (entry: ResearchEntry) => ({ entry, supported: entry.id !== null && available.has(entry.id) && entry.status !== 'invalid' });
  return {
    heroError,
    completed: ledger
      .filter((entry) => entry.status === 'done' || entry.status === 'inferred-done' || (entry.status === 'invalid' && source.done.includes(entry.key)))
      .map(withSupport),
    planned: ledger.filter((entry) => entry.status === 'planned' || (entry.status === 'invalid' && !source.done.includes(entry.key))).map(withSupport),
    automatic: ledger.filter((entry) => entry.status === 'free'),
  };
}

interface ArmySupplySyncedTechs {
  completed: number[];
  planned: number[];
  automatic: number[];
}

/** 判定原账本已完成或已选计划研究中的供给相关科技；返回集合只供初次启用与科技口径切换时自动同步。 */
export function syncedArmySupplyTechs(
  ctx: ProductionContext,
  source: ArmyCostConfig,
  settings: ArmySupplySettings,
  research = armySupplyResearch(ctx, source),
): ArmySupplySyncedTechs {
  const age = Number(source.age);
  const usable = new Set<number>();
  for (const id of [906, 65]) if (fishingTechEarliestAge(ctx, source.civ, id) <= age) usable.add(id);
  if (source.civ === 'Hindustanis' && age >= 3) usable.add(506);
  if (source.civ === 'Bengalis' && age >= 4) usable.add(834);
  for (const id of civSupplyTechIdsForContext(source.civ, age)) usable.add(id);
  const completed = research.completed
    .filter(({ entry }) => entry.status !== 'invalid' && entry.id !== null && usable.has(entry.id))
    .map(({ entry }) => entry.id!);
  const planned = research.planned.filter(({ entry }) => entry.status === 'planned' && entry.id !== null && usable.has(entry.id)).map(({ entry }) => entry.id!);
  return {
    completed: [...new Set(completed)],
    planned: [...new Set(planned)],
    automatic: settings.stance === 'current' ? [...new Set(completed)] : settings.stance === 'plan' ? [...new Set([...completed, ...planned])] : [],
  };
}

export function projectArmySupply(ctx: ProductionContext, source: ArmyCostConfig, settings: ArmySupplySettings, research = armySupplyResearch(ctx, source)) {
  const availablePlan = research.planned.flatMap(({ entry, supported }) => (supported && entry.id !== null ? [entry.id] : []));
  const invalidPlan = settings.planned.some((id) => !availablePlan.includes(id));
  const researchIssue =
    settings.stance === ''
      ? '请选择科技口径。'
      : settings.stance !== 'plan'
        ? ''
        : invalidPlan
          ? '有计划研究在当前供给模型中不可用。'
          : settings.planned.length
            ? ''
            : '请明确选择要纳入的计划研究。';
  const completed = research.completed.flatMap(({ entry, supported }) => (supported && entry.id !== null ? [entry.id] : []));
  const baseTechs = [...(settings.stance ? completed : []), ...(settings.stance === 'plan' ? settings.planned.filter((id) => availablePlan.includes(id)) : [])];
  if (
    settings.supply?.enabled &&
    settings.supply.grandTrunkRoad === true &&
    source.civ === 'Hindustanis' &&
    Number(source.age) >= 3 &&
    !baseTechs.includes(506)
  )
    baseTechs.push(506);
  const config: ProductionConfig = {
    civ: source.civ,
    age: Number(source.age),
    techs: baseTechs,
    walk: settings.walk,
    farm: settings.farm,
    rows: [],
    ...(settings.supply?.enabled ? { supply: settings.supply } : {}),
  };
  const unlockedConfig = { ...config, techs: [...PRODUCTION_UNLOCK_TECH_IDS] };
  const rows = source.rows.map((original, index) => {
    const setup = settings.rows[index]!;
    const unit = ctx.core.unitById[original.unit];
    const trainLimit = heroLimitOf(unit);
    if (unit && trainLimit !== null) {
      return {
        original, setup, unit, buildings: [] as number[], issue: '', availableBuilding: false, validCount: true,
        isHeroExempt: true, trainLimit, configRowIndex: null as number | null,
      };
    }
    const buildings = unit ? productionBuildings(ctx, config, unit) : [];
    const availableBuilding = buildings.includes(setup.building);
    const validCount = /^\d+$/.test(setup.count) && Number(setup.count) <= BUILDING_LIMIT;
    let issue = '';
    if (!unit) issue = original.unit ? '无法识别来源兵种形态。' : '请返回账本补选兵种形态。';
    else if (!buildings.length) {
      const potential = productionBuildings(ctx, unlockedConfig, unit);
      if (!potential.length) issue = '现有供给模型无法确认这个形态的生产地点。';
      else {
        const unlocks = PRODUCTION_UNLOCK_TECH_IDS.filter((id) => productionBuildings(ctx, { ...config, techs: [...config.techs, id] }, unit).length).flatMap(
          (id) => ctx.core.techById[id]?.zh ?? [],
        );
        issue = unlocks.length ? `供给模型需要确认相关研究：${unlocks.join('、')}。` : '当前科技口径下，供给模型无法确认生产地点。';
      }
    } else if (!setup.confirmed) issue = '请确认所列形态可训练。';
    else if (!availableBuilding) issue = '请选择当前口径下的专用生产建筑。';
    else if (!validCount) issue = '请填写有效的建筑座数。';
    let configRowIndex: number | null = null;
    if (!issue) {
      configRowIndex = config.rows.length;
      config.rows.push({ unit: original.unit, building: setup.building, count: setup.count });
    }
    return { original, setup, unit, buildings, issue, availableBuilding, validCount, isHeroExempt: false, trainLimit: null, configRowIndex };
  });
  const regularRows = rows.filter((r) => !r.isHeroExempt);
  const allHeroExempt = rows.length > 0 && regularRows.length === 0;
  const heroError = research.heroError ?? '';
  const ready = !heroError && !researchIssue && regularRows.length > 0 && config.rows.length === regularRows.length;
  return { rows, research, researchIssue, heroError, invalidPlan, availablePlan, allHeroExempt, config: ready ? config : null };
}
