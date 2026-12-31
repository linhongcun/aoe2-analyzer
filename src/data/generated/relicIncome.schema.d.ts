/**
 * Auto-generated from data/schemas/data-relic-income.json by scripts/gen-schema-types.mjs.
 * Do not edit manually; run `npm run schema:types` to regenerate.
 */

export interface AoE2RelicIncomeData {
  meta: {
    generatedBy: string;
    datSha256: string;
    patch: string;
    datSource: {
      repo: string;
      commit: string;
      path: string;
    };
    engineVerifiedInPinnedBuild: false;
    fieldSemantics: {
      resources: string;
      effectTypes: string;
    };
    semanticsChecked: string;
    semanticsEvidence: string;
    numberEvidence: string;
    rateUnit: string;
  };
  resourceIds: {
    Food: number;
    Wood: number;
    Gold: number;
    Stone: number;
  };
  baseRates: {
    Food: number;
    Wood: number;
    Gold: number;
    Stone: number;
  };
  civs: {
    [k: string]: {
      datCiv: number;
      baseResources: {
        [k: string]: number;
      };
    };
  };
  modifiers: {
    aztecs: Modifier;
    burgundians: Modifier;
    grandTrunkRoad: Modifier;
    atheism: {
      effectId: number;
      commandIndices: number[];
      commands: Command[];
      resources: number[];
      operation: 'set' | 'mul';
      value: number;
      displayValue: number;
      civ: string;
      scope: 'team' | 'self' | 'enemy-or-neutral';
      techId: number | null;
      neutralCommands: Command[];
    };
  };
  lithuanians: {
    countResource: number;
    thresholds: {
      count: number;
      tech: Tech;
      effect: Effect;
    }[];
    cap: number;
    attackIncrement: number;
    attackClass: number;
    units: NamedUnit[];
    extraRawTargets: NamedUnit[];
  };
  armenianChain: {
    techs: Tech[];
    effects: Effect[];
    helper: Unit | null;
  };
  carriers: {
    monk: Carrier;
    missionary: Carrier;
    warriorPriest: Carrier;
  };
  carryingSpeedEffectAudit: {
    effectId: number;
    index: number;
    name: string;
    command: Command;
    techIds: number[];
  }[];
  audit: {
    civCount: number;
    techCount: number;
    effectCount: number;
    unitTaskCount: number;
    headerTaskCount: number;
    generateResourceTaskCount: number;
    resourceTaskReferences: [number, number, number, Task][];
    headerResourceTaskReferences: [number, number, Task][];
    resourceCommands: {
      effectId: number;
      index: number;
      command: Command;
    }[];
    gaiaRelics: {
      [k: string]: Unit | null;
    };
    monasteries: {
      [k: string]: Unit | null;
    };
    armenianHelper: Unit | null;
  };
}
export interface Modifier {
  effectId: number;
  commandIndices: number[];
  commands: Command[];
  resources: number[];
  operation: 'set' | 'mul';
  value: number;
  displayValue: number;
  civ: string;
  scope: 'team' | 'self' | 'enemy-or-neutral';
  techId: number | null;
}
export interface Command {
  Type: number;
  A: number;
  B: number;
  C: number;
  D: number;
}
export interface Tech {
  id: number;
  name: string;
  civ: number;
  effectId: number;
  requires: number[];
  requiredCount: number;
  costs: {
    type: number;
    amount: number;
    flag: number;
  }[];
  researchLocations: {
    button_id: number;
    hot_key_id: number;
    location_id: number;
    research_time: number;
  }[];
  repeatable: number;
}
export interface Effect {
  id: number;
  name: string;
  commands: Command[];
}
export interface NamedUnit {
  id: number;
  zh: string;
  en: string;
}
export interface Unit {
  id: number;
  name: string;
  class: number;
  workRate: number | null;
  tasks: Task[];
  buildingTech: number | null;
}
export interface Task {
  action_type: number;
  auto_search_targets: number;
  carry_check: number;
  carrying_graphic_id: number;
  class_id: number;
  combat_level_flag: number;
  enable_targeting: number;
  enabled: number;
  gather_type: number;
  id: number;
  is_default: number;
  moving_graphic_id: number;
  pick_for_construction: number;
  proceeding_graphic_id: number;
  resource_deposit_sound_id: number;
  resource_gathering_sound_id: number;
  resource_in: number;
  resource_multiplier: number;
  resource_out: number;
  search_wait_time: number;
  target_diplomacy: number;
  task_type: number;
  terrain_id: number;
  unit_id: number;
  unused_resource: number;
  work_flag_2: number;
  work_range: number;
  work_value_1: number;
  work_value_2: number;
  working_graphic_id: number;
  wwise_resource_deposit_sound_id: number;
  wwise_resource_gathering_sound_id: number;
}
export interface Carrier {
  emptyId: number;
  carryingId: number;
  civ: string | null;
  cost: {
    Food: number;
    Wood: number;
    Gold: number;
    Stone: number;
  };
  trainTime: number;
  hp: number;
  meleeArmor: number;
  pierceArmor: number;
  attack: number;
  range: number;
  emptySpeed: number;
  carryingSpeed: number;
  canConvert: boolean;
  canHeal: boolean;
  canAttackEmpty: boolean;
  canAttackCarrying: boolean;
  canHealCarrying: boolean;
  affectingTechIds: number[];
  carryingSpeedEffects: {
    techId: number;
    effectId: number;
    targetUnitId: number;
    targetClassId: number;
    type: number;
    multiplier: number;
    displayMultiplier: number;
  }[];
  rawTrainLocationIds: number[];
  effectiveTrainingBuildingByCiv: {
    [k: string]: number;
  };
}
