/** Shared DAT raw-record builders, canonical equality, and civ-economy physical helpers. */
import type { BuildOrder } from './buildOrder';
import type { EcoData, EffectRow } from './buildSim';
import { FARM_PHYSICS } from './farmPhysicsConstants';
import { roundHalfPrice } from './roundHalfPrice';

export interface DatCommand {
  Type: number;
  A: number;
  B: number;
  C: number;
  D: number;
}

export interface RawDatTech {
  tech: number;
  civ: number;
  effectId: number;
  requiredCount: number;
  requires: number[];
  researchLocation: number;
  researchAt: number[][];
  researchTime: number;
  cost: number[][];
  commands: DatCommand[];
}

export interface RawDatTree {
  civId: number;
  treeId: number;
  commands: DatCommand[];
}

export interface RawDatTeam {
  civId: number;
  teamId: number;
  commands: DatCommand[];
}

export interface RawFarmPhysical {
  civId: number;
  farms: { unit: number; type: number; class: number; workRate: number; capacity: number }[];
}

export interface MuleCartInfrastructure {
  civId: number;
  treeId: number;
  treeCommands: DatCommand[];
  enable: RawDatTech;
  buildingTech: RawDatTech;
  cart: { unit: number; type: number; class: number; buildTech: number; trainAt: number[][]; trainTime: number; cost: number[][] };
  researchSites: Record<string, number[][]>;
}

export const datCmd = (Type: number, A: number, B: number, C: number, D: number): DatCommand => ({ Type, A, B, C, D });
export const disableTechCmds = (ids: readonly number[]): DatCommand[] => ids.map((id) => datCmd(102, -1, -1, -1, id));

export const rawDatTech = (
  tech: number,
  civ: number,
  effectId: number,
  requires: number[] = [],
  requiredCount = 0,
  commands: DatCommand[] = [],
): RawDatTech => ({
  tech,
  civ,
  effectId,
  requires,
  requiredCount,
  researchLocation: -1,
  researchAt: [],
  researchTime: 0,
  cost: [],
  commands,
});

export const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, entry]) => [key, canonical(entry)]),
        )
      : value;

export const canonicalEqual = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export const stripEffectLabels = (effects: EffectRow['effects']) =>
  effects.map((effect) => Object.fromEntries(Object.entries(effect).filter(([key]) => key !== 'label')));

export const MILLS = [68, 129, 130, 131];

export const CAMP_RESEARCH_SITES: Record<string, number[][]> = {
  14: [[68, 20], [2556, 20]],
  22: [[109, 25]],
  199: [[103, 30]],
  202: [[562, 25], [1808, 25], [2556, 25]],
  203: [[562, 50], [1808, 50], [2556, 50]],
};

export const MULE_CART_RESEARCH_SITES: Record<string, number[][]> = {
  ...CAMP_RESEARCH_SITES,
  55: [[584, 30], [1808, 30], [2556, 30]],
  182: [[584, 75], [1808, 75], [2556, 75]],
  278: [[584, 30], [1808, 30], [2556, 30]],
  221: [[562, 100], [1808, 100], [2556, 100]],
  279: [[584, 75], [1808, 75], [2556, 75]],
};

export function validateMuleCartInfra(
  eco: EcoData,
  value: MuleCartInfrastructure | undefined,
  spec: { civId: number; treeId: number; treeCommands: DatCommand[]; enableTechId: number },
): MuleCartInfrastructure | null {
  if (!value) return null;
  const expected: MuleCartInfrastructure = {
    civId: spec.civId,
    treeId: spec.treeId,
    treeCommands: spec.treeCommands,
    enable: rawDatTech(spec.enableTechId, spec.civId, 944, [], 0, [datCmd(2, 1808, 1, -1, 0), datCmd(2, 562, 0, -1, 0), datCmd(2, 584, 0, -1, 0)]),
    buildingTech: rawDatTech(933, -1, -1, [], 1, []),
    cart: { unit: 1808, type: 80, class: 3, buildTech: 933, trainAt: [[118, 25]], trainTime: 25, cost: [[1, 80, 1], [0, 20, 1]] },
    researchSites: MULE_CART_RESEARCH_SITES,
  };
  return canonicalEqual(value, expected) &&
    canonicalEqual(eco.buildings[1808]?.cost, { Food: 20, Wood: 80 }) &&
    eco.buildings[1808]?.buildTime === 25 &&
    eco.buildings[1808]?.class === 3
    ? value
    : null;
}

export function muleCartResearchSites(
  infra: MuleCartInfrastructure | null | undefined,
  disabledTechs: readonly number[],
  tech: number,
): number[] | null {
  if (!infra) return null;
  if (disabledTechs.includes(tech)) return [];
  const locations = infra.researchSites[tech];
  return locations ? locations.map(([building]) => building!).filter((building) => ![562, 584, 2556].includes(building)) : null;
}

export function rewriteMuleCartBuildOrder(order: BuildOrder, eco: EcoData, discount = 1): BuildOrder {
  const cart = eco.buildings[1808]!;
  const fee = `每辆骡车按${roundHalfPrice((cart.cost.Wood ?? 0) * discount)}木、${roundHalfPrice((cart.cost.Food ?? 0) * discount)}食物计费。`;
  let changed = false;
  const steps = order.steps.map((step) => {
    let local = false;
    const actions = step.actions.map((action) => {
      if (action.type !== 'build' || ![562, 584].includes(action.building)) return action;
      local = true;
      const campTask = action.campTask ?? (action.building === 562 ? 'wood' : undefined);
      return { ...action, building: 1808, ...(campTask ? { campTask } : {}) };
    });
    const adapted = step.note
      ?.replace(/((?:\d+|一|两|二|三|四|五|六|七|八|九|十)\s*)座(?=伐木场|采矿场|金矿营地)/g, '$1辆')
      .replace(/伐木场|采矿场|金矿营地/g, '骡车');
    const note = local ? `${adapted ?? ''}${fee}` : adapted;
    if (!local && note === step.note) return step;
    changed = true;
    return { ...step, actions, ...(note !== undefined ? { note } : {}) };
  });
  return changed ? { ...order, steps } : order;
}

export const stdFarmPhysical = (civId: number): RawFarmPhysical => ({
  civId,
  farms: [50, 1187].map((unit) => ({ unit, type: 80, class: 49, workRate: 0.4, capacity: 15 })),
});

export const hasFarmAssignment = (bo: BuildOrder): boolean =>
  bo.steps.some((step) => step.actions.some((action) => action.type === 'gather' && action.task === 'farm'));

export const cappedFarmRate = (physical: RawFarmPhysical | null | undefined, supplyMultiplier: number, consumer: number): number =>
  physical ? Math.min(consumer, physical.farms[0]!.workRate * supplyMultiplier) : Math.min(consumer, FARM_PHYSICS.baseSupplyCap);

export function admitBonusRows(
  rows: readonly EffectRow[],
  ids: readonly number[],
  validRow: (row: EffectRow) => boolean,
  matchRow: (row: EffectRow, id: number) => boolean = (row, id) => row.tech === id,
): Map<number, EffectRow> {
  const admitted = new Map<number, EffectRow>();
  for (const id of ids) {
    const matches = rows.filter((row) => matchRow(row, id));
    if (matches.length === 1 && validRow(matches[0]!)) admitted.set(id, matches[0]!);
  }
  return admitted;
}

export interface SpawnContextShape {
  effectId: number;
  requiredCount: number;
  researchLocation: number;
  researchAt: number[][];
  researchTime: number;
  cost: number[][];
  commands: DatCommand[];
}

export function isSpawnContextShape(value: unknown): value is SpawnContextShape {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).length !== 7 ||
    !Number.isInteger(v.effectId) ||
    !Number.isInteger(v.requiredCount) ||
    !Number.isInteger(v.researchLocation) ||
    typeof v.researchTime !== 'number' ||
    !Number.isFinite(v.researchTime) ||
    !Array.isArray(v.researchAt) ||
    !Array.isArray(v.cost) ||
    !Array.isArray(v.commands)
  )
    return false;
  return (
    v.researchAt.every((x) => Array.isArray(x) && x.length === 2 && Number.isInteger(x[0]) && typeof x[1] === 'number' && Number.isFinite(x[1])) &&
    v.cost.every((x) => Array.isArray(x) && x.length === 3 && Number.isInteger(x[0]) && typeof x[1] === 'number' && Number.isFinite(x[1]) && Number.isInteger(x[2])) &&
    v.commands.every((cmd) => {
      if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) return false;
      const c = cmd as Record<string, unknown>;
      return (
        Object.keys(c).length === 5 &&
        Number.isInteger(c.Type) &&
        Number.isInteger(c.A) &&
        Number.isInteger(c.B) &&
        Number.isInteger(c.C) &&
        typeof c.D === 'number' &&
        Number.isFinite(c.D)
      );
    })
  );
}
