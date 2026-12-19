import raw from '../../data/game/army_research.json';
import { deepFreeze } from '../shared/utils/deepFreeze';

export interface ResearchCommand {
  Type: number;
  A: number;
  B: number;
  C: number;
  D: number;
}
export interface ResearchNode {
  name: string | null;
  civ: number;
  requires: number[];
  count: number;
  location: number;
  time: number;
  cost: number[][];
  upgrades: number[][];
  enables: number[];
  mods: ResearchCommand[];
  combatUnits: number[];
  chargeOnlyCombatUnits?: number[];
  populationUnits?: number[];
}
export interface ArmyResearchData {
  meta: { generatedBy: string; patch: string; commit: string; sha256: string };
  nodes: Record<string, ResearchNode>;
  civs: Record<string, { id: number; disabled: number[]; enabled?: number[]; mods: ResearchCommand[] }>;
  buildingTechs: number[];
  fxTriggeredTechs?: number[];
  buildingTriggers: Record<string, number>;
}
export interface RawArmyResearchData extends Omit<ArmyResearchData, 'nodes'> {
  nodes: Record<string, Partial<ResearchNode>>;
}

export function hydrateArmyResearchData(data: RawArmyResearchData): ArmyResearchData {
  const nodes: Record<string, ResearchNode> = {};
  for (const [k, n] of Object.entries(data.nodes)) {
    const out: ResearchNode = {
      name: n.name ?? null,
      civ: n.civ ?? -1,
      requires: n.requires ?? [],
      count: n.count ?? 0,
      location: n.location ?? -1,
      time: n.time ?? 0,
      cost: n.cost ?? [],
      upgrades: n.upgrades ?? [],
      enables: n.enables ?? [],
      mods: n.mods ?? [],
      combatUnits: n.combatUnits ?? [],
    };
    if (n.chargeOnlyCombatUnits !== undefined) out.chargeOnlyCombatUnits = n.chargeOnlyCombatUnits;
    if (n.populationUnits !== undefined) out.populationUnits = n.populationUnits;
    nodes[k] = out;
  }
  return { ...data, nodes };
}

export const ARMY_RESEARCH = deepFreeze(hydrateArmyResearchData(raw as RawArmyResearchData));
