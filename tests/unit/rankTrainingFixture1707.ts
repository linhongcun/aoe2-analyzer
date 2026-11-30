import type { VisibleDiscount } from '../../src/domain/costDiscount';
import { applicableTrainingTechs, quoteTraining } from '../../src/domain/duelTrainingCost';
import { simTechs, simulate, type SimContext } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import type { AppliedCostOp } from '../../src/domain/unitCost';
import { projectRankTrainingQuote } from '../../src/domain/unitCivRankSources';
import { deriveRowUniqueTechs } from '../../src/domain/unitCivRankUniqueTech';

export function trainingFixture(ctx: SimContext, unit: Unit, civ: string, age: number, ids: number[]) {
  const costs = applicableTrainingTechs(ctx, unit, civ, age);
  const avail = simTechs(ctx, unit, civ);
  const ok = new Set(avail.map(({ t }) => t.id));
  const sel = new Set(ids);
  const discounts: VisibleDiscount[] = [];
  const ops = new Map<number, AppliedCostOp[]>();
  const quote = quoteTraining(unit, civ, age, sel, costs, ok, undefined, {
    discountProbe: { onVisible: (item) => discounts.push(item) },
    onAppliedOps: (id, item) => ops.set(id, item),
  });
  const totalCost = Object.values(quote.price.cost).reduce((sum, n) => sum + (n ?? 0), 0);
  const gold = quote.price.cost.Gold ?? 0;
  const estimatedCost = costs.some((entry) => entry.partial || !entry.supported) || !!(quote.price.undecoded.length || quote.price.discount.unsupported.length);
  const rankQuote = projectRankTrainingQuote(unit.id, civ, quote, estimatedCost, discounts, ops);
  const s = simulate(ctx, unit, civ, age, sel, new Set());
  const combatKind = s.rof > 0 ? 'normal' : 'non-attacking';
  const uniqueTechs = deriveRowUniqueTechs({
    ctx,
    unit,
    civ,
    age,
    combatKind,
    avail,
    costs,
    sel,
    selTechIds: ids,
    validTechIds: ok,
    after: { ...s, dps: s.rof > 0 ? s.atk / s.rof : null, totalCost, gold, estimatedCost },
  });
  return { quote, rankQuote, uniqueTechs, totalCost, gold, estimatedCost };
}
