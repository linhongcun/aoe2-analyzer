import { trainingUnitAge } from './availabilityAge';
import { duel, fighterFrom } from './duel';
import { resolveSecondaryVolley } from './secondaryProjectileModel';
import { presetUpTo, simTechs, simulate, type SimContext } from './simulator';
import type { Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';
import { projectSubformUnit, resolveUnitOrFormFromMap } from './unitForm';

/** 回溯所选版本的前置单位，不猜测旁支或文明替代单位；子形态沿父单位升级链回溯同类型子形态。 */
export function unitAtAge(byId: Record<number, Unit>, id: number, civ: string, age: number, trees?: Trees): Unit | null {
  const resolved = resolveUnitOrFormFromMap(byId, id);
  if (!resolved) return null;
  let u: Unit | undefined = resolved.owner;
  const subKind = resolved.isSubform ? resolved.alternate?.kind : undefined;
  const seen = new Set<number>();
  while (u && !seen.has(u.id)) {
    seen.add(u.id);
    const available = trees
      ? unitAvailable({ core: { unitById: byId }, trees }, civ, u.id, age)
      : u.civs.includes(civ) && trainingUnitAge(civ, u.id, u.age) <= age;
    if (available) {
      if (!subKind) return u;
      return u.form && u.form.kind === subKind ? projectSubformUnit(u, u.form) : null;
    }
    u = u.from_ === null ? undefined : byId[u.from_];
  }
  return null;
}

export interface AgeSide {
  uid: number;
  civ: string;
  relics?: number;
}
export function ageComparison(ctx: SimContext, byId: Record<number, Unit>, a: AgeSide, b: AgeSide) {
  const resolve = (side: AgeSide, age: number) => {
    const u = unitAtAge(byId, side.uid, side.civ, age, ctx.trees);
    if (!u) return null;
    const avail = simTechs(ctx, u, side.civ);
    const sel = presetUpTo(avail, age, side.civ);
    const stats = simulate(ctx, u, side.civ, age, sel, new Set(), undefined, side.relics ?? 0);
    const selectedTechs = avail.filter(({ t }) => sel.has(t.id)).map(({ t }) => t);
    const secondaryVolley = resolveSecondaryVolley(u, stats, { civ: side.civ, age, selectedTechs });
    return { u, stats, fighter: fighterFrom(u, stats, secondaryVolley ? { secondaryVolley } : undefined) };
  };
  return [1, 2, 3, 4].map((age) => {
    const A = resolve(a, age),
      B = resolve(b, age);
    return { age, a: A, b: B, result: A && B ? duel(A.fighter, B.fighter) : null };
  });
}
