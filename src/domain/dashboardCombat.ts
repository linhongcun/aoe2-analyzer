import { computeCombatBreakpoints, type BreakpointCard } from './dashboardCombatBreakpoints';
import { computeHighMultiplierCounters, computeNegativeArmorUnits, type HighCounterCatalog, type NegativeArmorCatalog } from './dashboardCombatCounters';
import { computeSpecialMechanisms, type SpecialMechanismCatalog } from './dashboardCombatMechanisms';
import { computeTeamBonusHighlights, type TeamBonusCatalog } from './dashboardCombatTeamBonuses';
import { buildReverseCounterCatalogMeta } from './reverseCounters';
import type { Civ, Tech, Trees, Unit } from './types';
import type { SimContext } from './simulator';
import type { CivBonusEnt } from './civBonus';
import type { BonusLevel } from './bonusUsage';

export interface DashboardCombatInput {
  readonly ctx: SimContext;
  readonly civs: readonly Civ[];
  readonly units: readonly Unit[];
  readonly unitById: Readonly<Record<number, Unit>>;
  readonly techs: readonly Tech[];
  readonly trees: Trees;
  readonly resolveBonusLevel: (bonus: CivBonusEnt) => BonusLevel;
}

export interface DashboardCombatData {
  readonly breakpoints: readonly BreakpointCard[];
  readonly highCounters: HighCounterCatalog;
  readonly negativeArmor: NegativeArmorCatalog;
  readonly specialMechanisms: SpecialMechanismCatalog;
  readonly teamBonuses: TeamBonusCatalog;
}

export function computeDashboardCombatData(input: DashboardCombatInput): DashboardCombatData {
  const highCounters = computeHighMultiplierCounters(input);
  const meta = buildReverseCounterCatalogMeta(input.units, input.unitById);
  const civNames = Object.fromEntries(input.civs.map((civ) => [civ.en, civ.zh]));
  return {
    breakpoints: computeCombatBreakpoints(input),
    highCounters,
    negativeArmor: computeNegativeArmorUnits(meta.canonicalUnits),
    specialMechanisms: computeSpecialMechanisms({ ...input, civNames }),
    teamBonuses: computeTeamBonusHighlights(input.civs, input.resolveBonusLevel),
  };
}
