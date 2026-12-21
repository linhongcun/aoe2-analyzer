/** 帝王稳态默认生产科技分流（数据驱动，不含阵容目录）。供帝王稳态求解与生产回填共同使用。 */
import { ECO } from '../data/eco';
import { DAT } from './datEffects';
import {
  effectiveProductionTechs,
  freeProductionTechs,
  isCivEcoTech,
  productionTechs,
  type ProductionConfig,
  type ProductionContext,
} from './production';
import { isCivSupplyTech } from './productionCivSupply';
import { hasGatherAttrEffect } from './realCost';
import { TRAINING_UNLOCK_TECH_ID_SET } from './trainingUnlocks';

const COST_ATTRS = new Set([100, 103, 104, 105, 106]);
const uniqueSorted = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);

export interface ImperialProductionTechResolution {
  /** 可写入 ProductionConfig.techs 的完整默认集合（含前置闭包、确认解锁与合法费用科技；免费科技由引擎另自动并入）。 */
  readonly techIds: readonly number[];
  /** 排除免费 / 训练解锁 / 费用科技 / 文明专属供给后的默认 stech 覆盖基线。 */
  readonly defaultStechIds: readonly number[];
  /** 允许写入 stech 的候选生产科技（不含免费、训练解锁、费用科技与文明专属供给）。 */
  readonly overrideCandidateIds: readonly number[];
}

function hasCostEffect(en: string | undefined): boolean {
  if (!en) return false;
  return (DAT.techs[en]?.eco ?? []).some((effect) => effect.a !== undefined && COST_ATTRS.has(effect.a));
}

function hitsTrainingOrBuilding(en: string | undefined, refillUnitIds: ReadonlySet<number>, rowBuildings: ReadonlySet<number>): boolean {
  if (!en) return false;
  const data = DAT.techs[en];
  if (!data) return false;
  if (data.eco.some((effect) => (effect.a === 13 && effect.t?.some((id) => rowBuildings.has(id))) || (effect.a === 101 && effect.t?.some((id) => refillUnitIds.has(id))))) {
    return true;
  }
  return data.rules.some((rule) => !rule.b && rule.t.some((id) => refillUnitIds.has(id)) && rule.fx.some((fx) => fx.s === 'bt'));
}

/** 解析帝王默认生产科技；纯人口科技（如 924）绝不进入 ProductionConfig.techs。 */
export function resolveDefaultImperialProductionTechs({
  ctx,
  civ,
  refillUnitIds,
  rowBuildings,
  activePaidUnlockIds = [],
  activeCostTechIds = [],
}: {
  readonly ctx: ProductionContext;
  readonly civ: string;
  readonly refillUnitIds: readonly number[];
  readonly rowBuildings: readonly number[];
  readonly activePaidUnlockIds?: readonly number[];
  readonly activeCostTechIds?: readonly number[];
}): ImperialProductionTechResolution {
  const available = productionTechs(ctx, { civ, age: 4 });
  const availableIds = new Set(available.map((tech) => tech.id));
  const freeSet = freeProductionTechs(ctx, { civ, age: 4 });
  const refillSet = new Set(refillUnitIds);
  const buildingSet = new Set(rowBuildings);
  const hasGoldCost = refillUnitIds.some((uid) => (ECO.units[uid]?.cost.Gold ?? 0) > 0);
  const selected: number[] = [];

  for (const tech of available) {
    if (hasGatherAttrEffect(ECO.ecoTechs[tech.id]?.effects) || tech.id === 315) selected.push(tech.id);
    if (
      tech.type === 'UniqueTech' &&
      !TRAINING_UNLOCK_TECH_ID_SET.has(tech.id) &&
      !isCivSupplyTech(tech.id, civ) &&
      !hasCostEffect(tech.en) &&
      ((isCivEcoTech(tech.id) && hasGoldCost) || hitsTrainingOrBuilding(tech.en, refillSet, buildingSet))
    ) {
      selected.push(tech.id);
    }
  }
  for (const techId of [...activePaidUnlockIds, ...activeCostTechIds]) if (availableIds.has(techId)) selected.push(techId);

  const probe: ProductionConfig = { civ, age: 4, walk: 3, farm: 1, techs: uniqueSorted(selected), rows: [] };
  const fullTechIds = uniqueSorted([...effectiveProductionTechs(ctx, probe)]);
  const costTechSet = new Set(activeCostTechIds);
  const defaultStechIds = fullTechIds.filter(
    (techId) => !freeSet.has(techId) && !TRAINING_UNLOCK_TECH_ID_SET.has(techId) && !costTechSet.has(techId) && !isCivSupplyTech(techId, civ),
  );
  const overrideCandidateIds = available
    .map((tech) => tech.id)
    .filter((techId) => !freeSet.has(techId) && !TRAINING_UNLOCK_TECH_ID_SET.has(techId) && !costTechSet.has(techId) && !isCivSupplyTech(techId, civ));
  return { techIds: fullTechIds, defaultStechIds: uniqueSorted(defaultStechIds), overrideCandidateIds: uniqueSorted(overrideCandidateIds) };
}
