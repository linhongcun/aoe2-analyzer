/**
 * 科技体检对手方合法科技集合纯域计算（issue 2619）。
 * 零 sim2d / zero armyResearch / zero core 静态依赖，供 simTechAudit.ts 与 duelToSimulator.ts 同源复用。
 */
import { militaryTechAge } from './availabilityAge';
import { resolveDuelSelection, resolveSideAge } from './duelSideContract';
import { applicableTrainingTechs, type TrainingCostTech } from './duelTrainingCost';
import { applicableUnmodeledTechIds } from './duelUnmodeled';
import { applicableSimCostTechs } from './simEffectiveCost';
import { inspectAuditTechSignals } from './simTechAuditClassify';
import { simTechs, type SimContext, type SimTech } from './simulator';
import type { Tech, Unit } from './types';

export interface AuditOpponentAllowedTechsResult {
  readonly avail: SimTech[];
  readonly availIds: ReadonlySet<number>;
  readonly trainingCosts: TrainingCostTech[];
  readonly simCostIds: ReadonlySet<number>;
  readonly unmodeledIds: ReadonlySet<number>;
  readonly allowedExplicit: ReadonlySet<number>;
  readonly fullSet: ReadonlySet<number>;
}

/** 计算指定对手在 (civ, age) 下被科技体检接受的全部显式科技 ID 及对应时代满科集合。 */
export function resolveAuditOpponentAllowedTechs(
  ctx: SimContext,
  unitById: Record<number, Unit>,
  techById: Record<number, Tech>,
  unit: Unit,
  owner: Unit,
  civ: string,
  age: number,
): AuditOpponentAllowedTechsResult {
  const avail = simTechs(ctx, unit, civ);
  const availIds = new Set(avail.map((x) => x.t.id));
  const { earlyAgeMarker } = resolveSideAge({ byId: unitById, trees: ctx.trees }, civ, owner, age, true);
  const trainingCosts = applicableTrainingTechs(ctx, owner, civ, age, earlyAgeMarker);
  const simCostIds = new Set((unit.formOrigin ? [] : applicableSimCostTechs(ctx, unit, civ)).map((x) => x.tech.id));
  const unmodeledIds = applicableUnmodeledTechIds(avail, unit.id, unit.combatAbility ?? 0, unit.chargeType ?? 0, unit.cls);
  const fullSet = resolveDuelSelection(age < 4 ? 'c' : 'f', avail, age, trainingCosts, civ, unit);
  const allowedExplicit = new Set<number>(resolveDuelSelection('c', avail, age, trainingCosts, civ, unit));
  for (const id of new Set<number>([...availIds, ...simCostIds, ...trainingCosts.map((c) => c.tech.id)])) {
    const t = techById[id];
    if (!t || militaryTechAge(civ, id, t.age) > age) continue;
    if (
      inspectAuditTechSignals({
        tech: t,
        myUnit: unit,
        myOwner: owner,
        myCiv: civ,
        myAge: age,
        costTechIds: simCostIds,
        scopedUnmodeledIds: unmodeledIds,
        techById,
      }).isTargetRelevant
    ) {
      allowedExplicit.add(id);
    }
  }
  return { avail, availIds, trainingCosts, simCostIds, unmodeledIds, allowedExplicit, fullSet };
}
