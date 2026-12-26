/**
 * 帝王稳态三档阶梯、激战补兵压力预警与同文明正式变阵筛选（issue 2584）。
 * 仅由 formationBatchActions 导入，严格留在 civFormations 动态分包子树内。
 */
import type { CivFormationRoute, FormationCatalog } from './civFormations';
import type { FormationBatchRole } from './formationBatchAlloc';
import { evaluateFormationBatch } from './formationBatch';
import { IMPERIAL_GOLD_TIER_SHORT_LABEL, resolveImperialRouteGoldTier, type ImperialGoldTierId } from './formationGoldTiers';
import {
  solveFormationImperialSteady,
  type FormationImperialSteadyResult,
  type FormationImperialSteadySuccess,
} from './formationImperialSteady';
import { buildFormationSteadySupply } from './formationProductionSupplyDiff';
import {
  type FormationSteadyPace,
  type FormationSteadyQueryValues,
  type FormationSteadyTechOverride,
} from './formationSteadyRoute';
import { productionTechs, freeProductionTechs, type ProductionContext } from './production';
import { applicableTrainingTechs } from './duelTrainingCost';
import { makeSimContext } from './simulator';
import { TRAINING_UNLOCK_TECH_ID_SET } from './trainingUnlocks';
import { applicablePopSpaceTechs } from './unitPopulation';
import { evaluateTrainTotal } from './trainTotal';
import type { ProductionCalculateOptions } from './productionSupplyTypes';

export const IMPERIAL_STEADY_LADDER_PACES: readonly FormationSteadyPace[] = [4.5, 3, 2];

const PACE_LABELS: Readonly<Record<FormationSteadyPace, '稳健 4.5 分' | '常规 3.0 分' | '激战 2.0 分'>> = {
  4.5: '稳健 4.5 分',
  3: '常规 3.0 分',
  2: '激战 2.0 分',
};

export const PRESSURE_LOW_ARMY_MILLI = 65_000;
export const PRESSURE_SHARP_DROP_MILLI = 40_000;
export const PRESSURE_SHARP_DROP_ARMY_CAP_MILLI = 75_000;
export const ALTERNATIVE_MIN_GAIN_MILLI = 5_000;
export const ALTERNATIVE_MIN_ARMY_MILLI = 65_000;

export interface ImperialPaceTierItem {
  readonly paceMinutes: FormationSteadyPace;
  readonly label: '稳健 4.5 分' | '常规 3.0 分' | '激战 2.0 分';
  readonly active: boolean;
  readonly status: FormationImperialSteadySuccess['status'] | 'invalid';
  readonly armyPopMilli: number | null;
  readonly actualRebuildMinutes: number | null;
  readonly barPct: number;
  readonly unavailableReason: string | null;
}

export interface SameCivSteadyAlternative {
  readonly routeId: string;
  readonly pick: string;
  readonly displayTitle: string;
  readonly goldTier: ImperialGoldTierId;
  readonly goldTierLabel: string;
  readonly army20Milli: number;
  readonly actualRebuild20Minutes: number | null;
  readonly requiredPaidUnlockIds: readonly number[];
  readonly missingUnlockIds: readonly number[];
  readonly unlockStatus: 'none' | 'confirmed' | 'needs-confirm';
  readonly unlockLabel: string;
  readonly preservedCostTechIds: readonly number[];
  readonly preservedStech: FormationSteadyTechOverride | undefined;
}

export interface ImperialPressureWarning {
  readonly triggered: true;
  readonly triggerKind: 'low-army' | 'sharp-drop';
  readonly army20Milli: number;
  readonly dropMilli: number;
  readonly reasonText: string;
  readonly recommendation: SameCivSteadyAlternative | null;
}

export interface ImperialSteadyAnalysis {
  readonly ladder: readonly [ImperialPaceTierItem, ImperialPaceTierItem, ImperialPaceTierItem];
  readonly warning: ImperialPressureWarning | null;
}

function fmtPop(milli: number): string {
  const val = milli / 1000;
  return Number.isInteger(val) ? String(val) : String(Math.round(val * 10) / 10);
}

function toTierItem(
  paceMinutes: FormationSteadyPace,
  active: boolean,
  result: FormationImperialSteadyResult,
): ImperialPaceTierItem {
  const label = PACE_LABELS[paceMinutes];
  if (!result.ok) {
    return {
      paceMinutes,
      label,
      active,
      status: 'invalid',
      armyPopMilli: null,
      actualRebuildMinutes: null,
      barPct: 0,
      unavailableReason: result.reason || '当前配置无法计算。',
    };
  }
  if (result.status === 'unreachable') {
    return {
      paceMinutes,
      label,
      active,
      status: 'unreachable',
      armyPopMilli: null,
      actualRebuildMinutes: null,
      barPct: 0,
      unavailableReason: result.facilityPopMilli >= result.popCapMilli
        ? `大商站已占满 ${Math.floor(result.popCapMilli / 1000)} 人口上限，没有剩余人口。`
        : '不可达',
    };
  }
  if (result.status === 'insufficient-army') {
    return {
      paceMinutes,
      label,
      active,
      status: 'insufficient-army',
      armyPopMilli: null,
      actualRebuildMinutes: null,
      barPct: 0,
      unavailableReason: '余军不足以编齐各路，请减少建筑座数。',
    };
  }
  const armyPopMilli = result.heroPopMilli + result.remainingPopMilli;
  const barPct = result.popCapMilli > 0 ? Math.max(0, Math.min(100, (armyPopMilli / result.popCapMilli) * 100)) : 0;
  return {
    paceMinutes,
    label,
    active,
    status: result.status,
    armyPopMilli,
    actualRebuildMinutes: result.status === 'hero-only' ? null : result.actualRebuildMinutes,
    barPct,
    unavailableReason: result.status === 'hero-only' ? '仅有固定英雄，无需持续补兵。' : null,
  };
}

function requiredPaidUnlocksForUnits(ctx: ProductionContext, civ: string, unitIds: readonly number[]): number[] {
  if (!unitIds.length) return [];
  const freeSet = freeProductionTechs(ctx, { civ, age: 4 });
  const probe = evaluateTrainTotal(ctx, {
    civ,
    age: 4,
    ageRaw: null,
    techs: [],
    rows: unitIds.map((unit) => ({ unit, qty: '1' })),
  });
  return [...new Set(
    probe.lines.flatMap((line) =>
      line.status === 'unavail' && line.needUnlockId !== null && !freeSet.has(line.needUnlockId)
        ? [line.needUnlockId]
        : [],
    ),
  )].sort((a, b) => a - b);
}

function preservedStechForTarget(
  catalog: FormationCatalog,
  civ: string,
  currentStech: FormationSteadyTechOverride | undefined,
): FormationSteadyTechOverride | undefined {
  if (currentStech === undefined) return undefined;
  if (currentStech === 'none') return 'none';
  const availIds = new Set(productionTechs(catalog, { civ, age: 4 }).map((t) => t.id));
  const kept = currentStech.filter((id) => availIds.has(id)).sort((a, b) => a - b);
  return kept.length > 0 ? kept : 'none';
}

function preservedCostTechsForTarget(
  catalog: FormationCatalog,
  civ: string,
  unitIds: readonly number[],
  activeCostTechIds: readonly number[],
): number[] {
  if (activeCostTechIds.length === 0) return [];
  const freeSet = freeProductionTechs(catalog, { civ, age: 4 });
  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const eligible = new Set<number>();
  for (const uid of unitIds) {
    const unit = catalog.core.unitById[uid];
    if (!unit) continue;
    for (const item of applicableTrainingTechs(simCtx, unit, civ, 4)) {
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(item.tech.id) && !freeSet.has(item.tech.id)) eligible.add(item.tech.id);
    }
    for (const opt of applicablePopSpaceTechs(simCtx, unit, civ, 4)) {
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(opt.tech.id) && !freeSet.has(opt.tech.id)) eligible.add(opt.tech.id);
    }
  }
  return activeCostTechIds.filter((id) => eligible.has(id)).sort((a, b) => a - b);
}

export function analyzeImperialSteady({
  catalog,
  civ,
  routeId,
  activePick,
  refillUnitIds,
  heroUnitIds,
  activePaidUnlockIds,
  activeCostTechIds,
  roleOverrides,
  steadyValues,
  currentSteadyResult,
  ageRoutes,
  productionOptions,
  saxonTcCastles,
}: {
  readonly catalog: FormationCatalog;
  readonly civ: string;
  readonly routeId: string;
  readonly activePick: string;
  readonly refillUnitIds: readonly number[];
  readonly heroUnitIds: readonly number[];
  readonly activePaidUnlockIds: readonly number[];
  readonly activeCostTechIds: readonly number[];
  readonly roleOverrides?: Readonly<Record<string, FormationBatchRole>>;
  readonly steadyValues: FormationSteadyQueryValues;
  readonly currentSteadyResult: FormationImperialSteadyResult;
  readonly ageRoutes: readonly CivFormationRoute[];
  readonly productionOptions?: ProductionCalculateOptions;
  readonly saxonTcCastles?: number;
}): ImperialSteadyAnalysis {
  const stcField = civ === 'Saxons' && saxonTcCastles && saxonTcCastles > 0 ? { saxonTcCastles } : {};
  const supply = buildFormationSteadySupply(civ, steadyValues);
  const solveForPace = (pace: FormationSteadyPace): FormationImperialSteadyResult => {
    if (pace === steadyValues.paceMinutes) return currentSteadyResult;
    return solveFormationImperialSteady({
      ctx: catalog,
      civ,
      refillUnitIds,
      heroUnitIds,
      activePaidUnlockIds,
      activeCostTechIds,
      roleOverrides,
      steady: { ...steadyValues, mode: 'pace', paceMinutes: pace },
      closeFarmReseed: steadyValues.closeFarmReseed,
      supply,
      ...(productionOptions ? { productionOptions } : {}),
      ...stcField,
    });
  };

  const tier45 = toTierItem(4.5, steadyValues.paceMinutes === 4.5, solveForPace(4.5));
  const tier3 = toTierItem(3, steadyValues.paceMinutes === 3, solveForPace(3));
  const tier2 = toTierItem(2, steadyValues.paceMinutes === 2, solveForPace(2));
  const ladder = [tier45, tier3, tier2] as const;

  if (
    tier45.status !== 'ok' ||
    tier2.status !== 'ok' ||
    tier45.armyPopMilli === null ||
    tier2.armyPopMilli === null
  ) {
    return { ladder, warning: null };
  }

  const army20Milli = tier2.armyPopMilli;
  const dropMilli = tier45.armyPopMilli - army20Milli;
  const lowArmy = army20Milli < PRESSURE_LOW_ARMY_MILLI;
  const sharpDrop = dropMilli > PRESSURE_SHARP_DROP_MILLI && army20Milli < PRESSURE_SHARP_DROP_ARMY_CAP_MILLI;

  if (!lowArmy && !sharpDrop) {
    return { ladder, warning: null };
  }

  const triggerKind: 'low-army' | 'sharp-drop' = lowArmy ? 'low-army' : 'sharp-drop';
  const reasonText = lowArmy
    ? `激战余军 ${fmtPop(army20Milli)} 人口，低于 65 人口。`
    : `从稳健到激战减少 ${fmtPop(dropMilli)} 人口，超过 40 人口。激战余军 ${fmtPop(army20Milli)} 人口，低于 75 人口。`;

  const techName = (id: number) => catalog.core.techById[id]?.zh ?? `科技 ${id}`;
  const candidates: Array<{ alt: SameCivSteadyAlternative; order: number }> = [];
  let order = 0;

  for (const route of ageRoutes) {
    if (route.style === 'fun' || route.age !== 4 || route.candidate === true) continue;
    const count = Math.max(1, route.units.choices?.length ?? 0);
    for (let choiceIndex = 0; choiceIndex < count; choiceIndex += 1) {
      const currentOrder = order;
      order += 1;
      const group = route.units.choices?.[choiceIndex];
      const pick = choiceIndex > 0 && group ? group.join('.') : '';
      if (route.id === routeId && pick === activePick) continue;

      const unitIds = [...new Set([...route.units.core, ...(group ?? [])])];
      const targetHeroIds = unitIds.filter((uid) => catalog.core.unitById[uid]?.trainLimit !== undefined);
      const targetRefillIds = unitIds.filter((uid) => catalog.core.unitById[uid]?.trainLimit === undefined);
      const requiredPaidUnlockIds = requiredPaidUnlocksForUnits(catalog, civ, targetRefillIds);
      const preservedCostTechIds = preservedCostTechsForTarget(catalog, civ, unitIds, activeCostTechIds);
      const preservedStech = preservedStechForTarget(catalog, civ, steadyValues.stech);

      const targetSteadyValues: FormationSteadyQueryValues = {
        ...steadyValues,
        mode: 'pace',
        paceMinutes: 2,
        sites: [],
        ...(preservedStech !== undefined ? { stech: preservedStech } : {}),
        requiresQueue: false,
      };
      if (preservedStech === undefined) {
        delete (targetSteadyValues as { stech?: FormationSteadyTechOverride }).stech;
      }

      const targetEval = evaluateFormationBatch({
        civ,
        age: 4,
        effectiveOurUnits: unitIds,
        catalog,
        batchRoleOverrides: route.batchRoleOverrides,
      });
      if (targetEval.pricingStatus === 'unavailable') continue;

      const res = solveFormationImperialSteady({
        ctx: catalog,
        civ,
        refillUnitIds: targetRefillIds,
        heroUnitIds: targetHeroIds,
        activePaidUnlockIds: requiredPaidUnlockIds,
        activeCostTechIds: preservedCostTechIds,
        roleOverrides: route.batchRoleOverrides,
        steady: targetSteadyValues,
        closeFarmReseed: steadyValues.closeFarmReseed,
        supply,
        ...(productionOptions ? { productionOptions } : {}),
        ...stcField,
      });
      if (!res.ok || res.status !== 'ok') continue;
      const targetArmy20Milli = res.heroPopMilli + res.remainingPopMilli;
      if (targetArmy20Milli < army20Milli + ALTERNATIVE_MIN_GAIN_MILLI || targetArmy20Milli < ALTERNATIVE_MIN_ARMY_MILLI) {
        continue;
      }

      const goldTier = resolveImperialRouteGoldTier(route, catalog.core.unitById, pick) ?? 'balanced';
      const missingUnlockIds = requiredPaidUnlockIds.filter((id) => !activePaidUnlockIds.includes(id));
      const unlockStatus: SameCivSteadyAlternative['unlockStatus'] =
        requiredPaidUnlockIds.length === 0 ? 'none' : missingUnlockIds.length > 0 ? 'needs-confirm' : 'confirmed';
      const unlockLabel =
        unlockStatus === 'none'
          ? '无需解锁科技'
          : unlockStatus === 'needs-confirm'
            ? `需确认${missingUnlockIds.map(techName).join('、')}`
            : `已确认${requiredPaidUnlockIds.map(techName).join('、')}`;
      const displayTitle = route.units.choices?.length
        ? unitIds.map((uid) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`).join('＋')
        : route.title;

      candidates.push({
        order: currentOrder,
        alt: {
          routeId: route.id,
          pick,
          displayTitle,
          goldTier,
          goldTierLabel: IMPERIAL_GOLD_TIER_SHORT_LABEL[goldTier],
          army20Milli: targetArmy20Milli,
          actualRebuild20Minutes: res.actualRebuildMinutes,
          requiredPaidUnlockIds,
          missingUnlockIds,
          unlockStatus,
          unlockLabel,
          preservedCostTechIds,
          preservedStech,
        },
      });
    }
  }

  candidates.sort((a, b) => {
    if (b.alt.army20Milli !== a.alt.army20Milli) return b.alt.army20Milli - a.alt.army20Milli;
    const ra = a.alt.actualRebuild20Minutes ?? Infinity;
    const rb = b.alt.actualRebuild20Minutes ?? Infinity;
    if (ra !== rb) return ra - rb;
    return a.order - b.order;
  });

  return {
    ladder,
    warning: {
      triggered: true,
      triggerKind,
      army20Milli,
      dropMilli,
      reasonText,
      recommendation: candidates[0]?.alt ?? null,
    },
  };
}
