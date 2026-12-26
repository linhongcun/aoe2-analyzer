/**
 * 契丹牧场储量阶梯与补种木耗共享纯域模块（issue 2627，归入 CIV_EFFECTS_FILES）。
 * - 数据单源取自 data/game/eco.json（DE 188329 .dat 导出）；
 * - 严守 fail-closed：任一不变式缺失或畸形即返回 null，绝不暗退普通农田 60 木 / 175 食；
 * - 禁止 src/domain/realCost.ts 或 production-core（含 productionCivSupply.ts）静态反向导入本模块。
 */
import { ECO } from '../data/eco';
import type { EcoData } from './buildSim';
import type { EcoDataView } from './ecoTypes';

export interface KhitanPastureSpec {
  readonly woodCost: number;
  readonly buildTime: number;
  readonly maxWorkers: number;
  readonly annexBuilding: number;
  readonly footprintTiles: number;
  readonly baseFood: number;
  readonly baseAnimals: number;
  readonly foodPerAnimal: number;
  readonly ageFood: readonly [number, number, number, number];
  readonly ageAnimals: readonly [number, number, number, number];
  readonly upgradeSteps: readonly {
    readonly tech: number;
    readonly age: number;
    readonly addFood: number;
    readonly addAnimals: number;
  }[];
  readonly steadyRateClosed: false;
}

const EXPECTED_TECHS = [1014, 1013, 1012] as const;
const EXPECTED_AGES = [2, 3, 4] as const;
const AGE_NAMES = ['', '黑暗', '封建', '城堡', '帝王'] as const;

const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isPosInt = (v: unknown): v is number => isPos(v) && Number.isSafeInteger(v);

const fmtNum = (v: number): string => v.toLocaleString('en-US');

export function readKhitanPastureSpec(eco?: EcoDataView | EcoData): KhitanPastureSpec | null {
  const source = (eco ?? ECO) as EcoDataView;
  const kp = source.civSupply?.khitanPasture;
  if (!kp) return null;
  if (
    kp.civ !== 'Khitans' ||
    kp.building !== 1889 ||
    kp.completedUnit !== 1897 ||
    kp.annexBuilding !== 1890 ||
    kp.footprintTiles !== 4 ||
    kp.maxWorkers !== 2 ||
    kp.steadyRateClosed !== false
  ) {
    return null;
  }
  const woodCost = kp.cost?.Wood;
  if (!isPos(woodCost) || !isPosInt(kp.buildTime)) return null;
  const { baseFood, baseAnimals, foodPerAnimal, ageFood, ageAnimals, upgradeSteps, upgradeTechs } = kp;
  if (!isPosInt(baseFood) || !isPosInt(baseAnimals) || !isPosInt(foodPerAnimal)) return null;
  if (baseFood !== baseAnimals * foodPerAnimal) return null;
  if (!Array.isArray(ageFood) || ageFood.length !== 4 || !Array.isArray(ageAnimals) || ageAnimals.length !== 4) return null;
  if (!ageFood.every(isPosInt) || !ageAnimals.every(isPosInt)) return null;
  if (ageFood[0] !== baseFood || ageAnimals[0] !== baseAnimals) return null;
  for (let i = 0; i < 4; i++) {
    if (ageFood[i] !== ageAnimals[i]! * foodPerAnimal) return null;
  }
  if (!Array.isArray(upgradeTechs) || upgradeTechs.length !== 3) return null;
  if (upgradeTechs.some((tid, idx) => tid !== EXPECTED_TECHS[idx])) return null;
  if (!Array.isArray(upgradeSteps) || upgradeSteps.length !== 3) return null;
  let accFood = baseFood;
  let accAnimals = baseAnimals;
  for (let i = 0; i < 3; i++) {
    const step = upgradeSteps[i];
    if (
      !step ||
      step.tech !== EXPECTED_TECHS[i] ||
      step.age !== EXPECTED_AGES[i] ||
      !isPosInt(step.addFood) ||
      !isPosInt(step.addAnimals) ||
      step.addFood !== step.addAnimals * foodPerAnimal
    ) {
      return null;
    }
    accFood += step.addFood;
    accAnimals += step.addAnimals;
    if (ageFood[i + 1] !== accFood || ageAnimals[i + 1] !== accAnimals) return null;
  }
  return {
    woodCost,
    buildTime: kp.buildTime,
    maxWorkers: kp.maxWorkers,
    annexBuilding: kp.annexBuilding,
    footprintTiles: kp.footprintTiles,
    baseFood,
    baseAnimals,
    foodPerAnimal,
    ageFood: [ageFood[0]!, ageFood[1]!, ageFood[2]!, ageFood[3]!],
    ageAnimals: [ageAnimals[0]!, ageAnimals[1]!, ageAnimals[2]!, ageAnimals[3]!],
    upgradeSteps: upgradeSteps.map((s) => ({
      tech: s.tech,
      age: s.age,
      addFood: s.addFood,
      addAnimals: s.addAnimals,
    })),
    steadyRateClosed: false,
  };
}

export function khitanPastureFoodForAge(age: number, eco?: EcoDataView | EcoData): number | null {
  const spec = readKhitanPastureSpec(eco);
  if (!spec || !Number.isInteger(age) || age < 1 || age > 4) return null;
  return spec.ageFood[age - 1] ?? null;
}

export function khitanPastureFoodForTechs(completed: ReadonlySet<number> | readonly number[], eco?: EcoDataView | EcoData): number | null {
  const spec = readKhitanPastureSpec(eco);
  if (!spec) return null;
  const set = completed instanceof Set ? completed : new Set(completed as readonly number[]);
  let food = spec.baseFood;
  for (const step of spec.upgradeSteps) {
    if (set.has(step.tech)) food += step.addFood;
  }
  return food;
}

export function khitanPastureWoodPer100Food(age: number, eco?: EcoDataView | EcoData): number | null {
  const spec = readKhitanPastureSpec(eco);
  if (!spec || !Number.isInteger(age) || age < 1 || age > 4) return null;
  const food = spec.ageFood[age - 1];
  if (!food || food <= 0) return null;
  return (spec.woodCost / food) * 100;
}

export const KHITAN_PASTURE_PROXY_NOTE = '排产建造步骤与产食速率暂按通用农田代理，双牧民实收待客户端实测。';

export function khitanSandboxSummaryNote(
  targetAge: number,
  includeFarmReseed: boolean,
  eco?: EcoDataView | EcoData,
): {
  readonly title: string;
  readonly primary: string;
  readonly detail: string | null;
  readonly detailMetrics: {
    readonly ageLabel: string;
    readonly woodCost: string;
    readonly food: string;
    readonly per100: string;
  } | null;
  readonly proxy: string;
  readonly flatNote: string;
} {
  const spec = readKhitanPastureSpec(eco);
  const food = spec ? khitanPastureFoodForAge(targetAge, eco) : null;
  const per100 = spec && food ? (spec.woodCost / food) * 100 : null;
  const ageLabel = AGE_NAMES[targetAge] ?? `${targetAge}`;
  if (!includeFarmReseed) {
    const primary = '已关闭维护木耗，本方案不计牧场补种用木。';
    return {
      title: '契丹牧场',
      primary,
      detail: null,
      detailMetrics: null,
      proxy: KHITAN_PASTURE_PROXY_NOTE,
      flatNote: `契丹牧场 · ${primary}${KHITAN_PASTURE_PROXY_NOTE}`,
    };
  }
  if (!spec || food === null || per100 === null) {
    const primary = '缺少有效牧场储量数据，暂未估算稳态补种木耗。';
    return {
      title: '契丹牧场',
      primary,
      detail: null,
      detailMetrics: null,
      proxy: KHITAN_PASTURE_PROXY_NOTE,
      flatNote: `契丹牧场 · ${primary}${KHITAN_PASTURE_PROXY_NOTE}`,
    };
  }
  const woodCost = fmtNum(spec.woodCost);
  const foodStr = fmtNum(food);
  const per100Str = per100.toFixed(2);
  const primary = '稳态补种木耗已按 DE 188329 牧场实数计入。';
  const detail = `${ageLabel}时代按 ${woodCost} 木 / ${foodStr} 食，每 100 食需 ${per100Str} 木。`;
  return {
    title: '契丹牧场',
    primary,
    detail,
    detailMetrics: { ageLabel, woodCost, food: foodStr, per100: per100Str },
    proxy: KHITAN_PASTURE_PROXY_NOTE,
    flatNote: `契丹牧场 · ${primary}${KHITAN_PASTURE_PROXY_NOTE}`,
  };
}
