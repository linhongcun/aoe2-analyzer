import type { EcoData, EffectRow } from './buildSim';

/** eco.json 的类型化视图；字段定义仍以 buildSim.ts 的 EcoData 为唯一来源。 */
export type EcoRow = EffectRow;
export type CivEcoRow = EcoRow & { name: string };
export type EcoMeta = {
  patch?: string;
  tasks?: string;
  units?: string;
  generated_by?: string;
  source?: string;
};
type CivSupplyResourceKey = 'Food' | 'Wood' | 'Gold' | 'Stone';
interface CivSupplyFeitoria {
  civ: 'Portuguese';
  building: number;
  enableTech: number;
  enableEffectId: number;
  age: number;
  population: number;
  ratesPerSecond: Record<CivSupplyResourceKey, number>;
  taskSources: readonly {
    resource: CivSupplyResourceKey;
    resOut: number;
    resMul: number;
    workValue: number;
    civMultiplier: number;
  }[];
}
interface CivSupplyVineyards {
  civ: 'Burgundians';
  tech: number;
  effectId: number;
  age: number;
  researchBuilding: number;
  res236: number;
  effectFunction: number;
}
interface CivSupplyPaperMoneyTier {
  tech: number;
  requiresLumberTech: number;
  mul: number;
}
interface CivSupplyPaperMoney {
  civ: 'Vietnamese';
  tech: number;
  effectId: number;
  age: number;
  researchBuilding: number;
  baseRes266: number;
  effectFunction: number;
  lumberTiers: readonly CivSupplyPaperMoneyTier[];
}
interface CivSupplyFortifiedChurch {
  civ: 'Georgians';
  building: number;
  upgradeTech: number;
  upgradeEffectId: number;
  baseBuilding: number;
  baseEnableTech: number;
  age: number;
  auraTech: number;
  auraEffectId: number;
  effectFunction: number;
  radiusTiles: number;
  workRateMultiplier: number;
  stacks: false;
  appliesTo: 'landVillagers';
  engineSemanticsNote: string;
}
interface CivSupplyGurjaraMill {
  civ: 'Gurjaras';
  tech: number;
  effectId: number;
  age: number;
  millUnits: readonly number[];
  capacityPerMill: number;
  res254: number;
  formulaDivisor: number;
  globalDiminishing: true;
  livestock: {
    sheep: { unit: number; food: number };
    cow: { unit: number; food: number };
  };
}
interface CivSupplyTuntian {
  civ: 'Wei';
  tech: number;
  effectId: number;
  age: number;
  researchBuilding: number;
  res287: number;
  effectFunction: number;
  periodSeconds: number;
}
interface CivSupplyKhitanPastureHerder {
  unit: number;
  workRate: number;
  carry: number;
  speed: number;
}
interface CivSupplyKhitanPastureUpgradeStep {
  tech: number;
  age: number;
  addFood: number;
  addAnimals: number;
}
interface CivSupplyKhitanPasture {
  civ: 'Khitans';
  building: number;
  completedUnit: number;
  annexBuilding: number;
  footprintTiles: number;
  enableTech: number;
  cost: Partial<Record<CivSupplyResourceKey, number>>;
  buildTime: number;
  maxWorkers: number;
  baseFood: number;
  baseAnimals: number;
  foodPerAnimal: number;
  ageFood: readonly [number, number, number, number];
  ageAnimals: readonly [number, number, number, number];
  upgradeSteps: readonly CivSupplyKhitanPastureUpgradeStep[];
  herders: {
    female: CivSupplyKhitanPastureHerder;
    male: CivSupplyKhitanPastureHerder;
  };
  upgradeTechs: readonly number[];
  steadyRateClosed: false;
}
interface CivSupplySaxonsDropOff {
  civ: 'Saxons';
  tech: number;
  effectId: number;
  age: number;
  buildings: readonly number[];
  cost: Partial<Record<CivSupplyResourceKey, number>>;
  buildTime: number;
  grant: { Food: number; Stone: number };
  storageFlag: number;
}
interface CivSupplySaxonsFootDiscount {
  civ: 'Saxons';
  tech: number;
  effectId: number;
  builtTech: number;
  destroyedTech: number;
  counterRes: number;
  builtEffectFunction: number;
  destroyedEffectFunction: number;
  countBuildings: readonly number[];
  age: number;
  stepDiscount: number;
  maxStacks: number;
  stacking: 'linear';
  targetClasses: readonly number[];
}
export interface CivSupplyData {
  feitoria: CivSupplyFeitoria;
  vineyards: CivSupplyVineyards;
  paperMoney: CivSupplyPaperMoney;
  fortifiedChurch: CivSupplyFortifiedChurch;
  gurjaraMill: CivSupplyGurjaraMill;
  tuntian: CivSupplyTuntian;
  khitanPasture: CivSupplyKhitanPasture;
  saxonsDropOff: CivSupplySaxonsDropOff;
  saxonsFootDiscount: CivSupplySaxonsFootDiscount;
}
export type EcoDataView = Omit<EcoData, 'civEco'> & { civEco: Record<string, CivEcoRow[]>; meta?: EcoMeta; civSupply?: CivSupplyData };
