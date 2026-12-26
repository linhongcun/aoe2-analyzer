/** 帝王离散黄金档位映射、全时代「换搭配」展开与同兵量金差投影（civFormations 动态分包子树内）。 */
import type { CivFormationContent, CivFormationRoute, FormationBatchRole, FormationCatalog } from './civFormations';
import { quoteFormationBatchLineup, type FormationBatchEvaluation, type SingleLineupQuote } from './formationBatch';
import type { ImperialGoldTierId } from './formationBatchAlloc';
import { round3 } from './formationBatchTiers';
import { computeFormationMinPop, FORMATION_AGE_DEFAULT_POP, type FormationPopRowConstraint } from './formationBatchAlloc';
import { unitTrainCount } from './trainBatch';
import type { Unit } from './types';
import { resolveEffectiveUnitPopSpace } from './unitPopulation';

export type { ImperialGoldTierId } from './formationBatchAlloc';

export const IMPERIAL_GOLD_TIER_ORDER = ['low', 'balanced', 'high'] as const;
export const IMPERIAL_GOLD_TIER_SHORT_LABEL: Record<ImperialGoldTierId, string> = { low: '缺金', balanced: '常规', high: '充裕' };

export interface FormalLineupOption {
  readonly routeId: string; readonly pick: string; readonly choiceIndex: number; readonly age: 2 | 3 | 4;
  readonly tier: ImperialGoldTierId | null; readonly unitIds: readonly number[];
  readonly displayTitle: string; readonly routeTitle: string; readonly active: boolean;
}
export type ImperialGoldTierSlot =
  | {
      readonly tierId: ImperialGoldTierId; readonly label: string; readonly status: 'available'; readonly active: boolean;
      readonly targetRouteId: string; readonly targetPick: string; readonly displayTitle: string;
      readonly options: readonly FormalLineupOption[]; readonly quote: SingleLineupQuote;
      readonly fallbackTotal: number | null; readonly goldDelta: number | null;
    }
  | { readonly tierId: ImperialGoldTierId; readonly label: string; readonly status: 'natural-gap' | 'not-curated'; readonly active: false; readonly heading: string; readonly reason: string };

export interface ImperialGoldTiersProjection {
  readonly activeTierId: ImperialGoldTierId | null; readonly isCandidateView: boolean;
  /** 候选路线按锚点排除规则推导的近似常规/缺金/充裕档（issue 2621）；正式路线恒为 null。 */
  readonly candidateInferredTierId: ImperialGoldTierId | null;
  readonly currentHasExactQuote: boolean; readonly currentPriceInexactNote: string | null;
  readonly slots: readonly [ImperialGoldTierSlot, ImperialGoldTierSlot, ImperialGoldTierSlot];
  readonly availableSlots: readonly Extract<ImperialGoldTierSlot, { readonly status: 'available' }>[];
  readonly missingSlots: readonly Extract<ImperialGoldTierSlot, { readonly status: 'natural-gap' | 'not-curated' }>[];
}

export function buildFormalLineupOptions({ routes, age, tierId, activeRouteId, activePick, catalog }: {
  readonly routes: readonly CivFormationRoute[]; readonly age: 2 | 3 | 4; readonly tierId: ImperialGoldTierId | null;
  readonly activeRouteId: string; readonly activePick: string; readonly catalog: FormationCatalog;
}): FormalLineupOption[] {
  if (age === 4 && tierId === null) return [];
  const out: FormalLineupOption[] = [];
  for (const route of routes) {
    if (route.style === 'fun' || route.age !== age || route.candidate === true) continue;
    const count = Math.max(1, route.units.choices?.length ?? 0);
    for (let choiceIndex = 0; choiceIndex < count; choiceIndex += 1) {
      const optionTier = route.age === 4 ? (route.choiceGoldTiers?.[choiceIndex] ?? route.goldTier ?? null) : null;
      if (age === 4 && optionTier !== tierId) continue;
      const group = route.units.choices?.[choiceIndex];
      const unitIds = [...new Set([...route.units.core, ...(group ?? [])])];
      const pick = choiceIndex > 0 && group ? group.join('.') : '';
      out.push({
        routeId: route.id, pick, choiceIndex, age, tier: optionTier, unitIds,
        displayTitle: route.units.choices?.length ? unitIds.map((uid) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`).join('＋') : route.title,
        routeTitle: route.title, active: route.id === activeRouteId && pick === activePick,
      });
    }
  }
  return out;
}

export function formationLineupMinPop(
  catalog: FormationCatalog,
  age: 2 | 3 | 4,
  civ: string,
  unitIds: readonly number[],
  batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>,
): number {
  const constraints: FormationPopRowConstraint[] = unitIds.map((uid) => {
    const unit = catalog.core.unitById[uid];
    return {
      unitId: uid,
      popPerUnit: resolveEffectiveUnitPopSpace(uid, civ, [], { ...catalog.core, trees: catalog.trees, age }),
      trainCount: unitTrainCount(unit),
      ...(unit?.trainLimit !== undefined ? { trainLimit: unit.trainLimit } : {}),
      unitZh: unit?.zh ?? `单位 ${uid}`,
    };
  });
  return computeFormationMinPop(constraints, batchRoleOverrides).minPop;
}

const exactQuote = (q: SingleLineupQuote) => q.pricingStatus === 'exact' && q.allocation.ok && q.totals !== null;

const IMPERIAL_GOLD_TIER_ANCHOR_IDS = new Set([331, 36, 1709, 1942, 548, 1923]);

/** 读取帝王路线当前变体的有效金耗档位；正式路线保留显式定档，候选路线按锚点排除规则推导，非帝王返回 null。 */
export function resolveImperialRouteGoldTier(
  route: Pick<CivFormationRoute, 'age' | 'candidate' | 'goldTier' | 'choiceGoldTiers' | 'units' | 'style'>,
  unitsById: Readonly<Record<number, Pick<Unit, 'cost'> | undefined>>,
  activePick = '',
): ImperialGoldTierId | null {
  if (route.style === 'fun' || route.age !== 4) return null;
  const groups = route.units.choices ?? [];
  const choiceIndex = groups.length && activePick ? Math.max(0, groups.findIndex((g) => g.join('.') === activePick)) : 0;
  if (route.candidate !== true) {
    return route.choiceGoldTiers?.[choiceIndex] ?? route.goldTier ?? null;
  }
  const unitIds = [...new Set([...route.units.core, ...(groups[choiceIndex] ?? [])])];
  const goldFields = unitIds.filter((uid) => !IMPERIAL_GOLD_TIER_ANCHOR_IDS.has(uid) && (unitsById[uid]?.cost?.Gold ?? 0) > 0).length;
  return goldFields >= 2 ? 'high' : goldFields === 1 || unitIds.includes(1923) ? 'balanced' : 'low';
}

function resolveActiveImperialTier(route: CivFormationRoute, activePick: string): ImperialGoldTierId | null {
  if (route.style === 'fun' || route.age !== 4 || route.candidate === true) return null;
  const groups = route.units.choices ?? [];
  if (!groups.length || !activePick) return route.choiceGoldTiers?.[0] ?? route.goldTier ?? null;
  const idx = groups.findIndex((g) => g.join('.') === activePick);
  return route.choiceGoldTiers?.[idx >= 0 ? idx : 0] ?? route.goldTier ?? null;
}

/** 帝王三档升序映射与同人数金差投影；封建/城堡返回 null。 */
export function evaluateImperialGoldTiers({ civ, route, activePick, evaluation, catalog, imperialRoutes, goldTierGaps, steadyPopCap }: {
  readonly civ: string; readonly route: CivFormationRoute; readonly activePick: string;
  readonly evaluation: FormationBatchEvaluation; readonly catalog: FormationCatalog;
  readonly imperialRoutes: readonly CivFormationRoute[]; readonly goldTierGaps?: CivFormationContent['goldTierGaps'];
  /** 仅稳态同预算比较传入实际文明人口上限（如哥特 210）；默认保持 200（issue 2621）。 */
  readonly steadyPopCap?: number;
}): ImperialGoldTiersProjection | null {
  if (route.style === 'fun' || route.age !== 4) return null;
  const routeById = new Map(imperialRoutes.map((i) => [i.id, i]));
  const isCandidateView = route.candidate === true;
  const activeTierId = isCandidateView ? null : resolveActiveImperialTier(route, activePick);
  const candidateInferredTierId = isCandidateView ? resolveImperialRouteGoldTier(route, catalog.core.unitById, activePick) : null;
  const currentHasExactQuote = exactQuote(evaluation) && !evaluation.linkError && !evaluation.inPlaceError;
  const currentPriceInexactNote = !evaluation.linkError && !evaluation.inPlaceError && evaluation.pricingStatus !== 'exact' ? '当前方案暂不能精确核费，不显示金差。' : null;

  const slots = IMPERIAL_GOLD_TIER_ORDER.map((tierId): ImperialGoldTierSlot => {
    const label = IMPERIAL_GOLD_TIER_SHORT_LABEL[tierId];
    const options = buildFormalLineupOptions({ routes: imperialRoutes, age: 4, tierId, activeRouteId: route.id, activePick, catalog });
    const defaultTarget = options[0];
    if (!defaultTarget) {
      const gap = goldTierGaps?.[tierId], status = gap?.kind ?? 'not-curated';
      return { tierId, label, status, active: false, heading: status === 'natural-gap' ? `${label}档不可用` : `${label}档暂未收录`, reason: gap?.reason ?? '该档位阵容暂未收录' };
    }
    const active = activeTierId === tierId;
    const target = active ? (options.find((o) => o.active) ?? defaultTarget) : defaultTarget;
    const targetRoute = routeById.get(target.routeId);
    const targetMinTotal = formationLineupMinPop(catalog, 4, civ, target.unitIds, targetRoute?.batchRoleOverrides), currentN = evaluation.total;
    const effectiveTargetN = currentN >= targetMinTotal ? currentN : Math.max(FORMATION_AGE_DEFAULT_POP[4], targetMinTotal);
    const fallbackTotal = currentN < targetMinTotal ? effectiveTargetN : null;
    const quote = active ? evaluation : quoteFormationBatchLineup({
      civ, age: 4, unitIds: target.unitIds, total: effectiveTargetN, catalog, batchRoleOverrides: targetRoute?.batchRoleOverrides,
      ...(steadyPopCap !== undefined ? { maxPop: steadyPopCap } : {}),
      ...(civ === 'Saxons' && evaluation.saxonTcCastles ? { saxonTcCastles: evaluation.saxonTcCastles } : {}),
    });
    const goldDelta = !active && fallbackTotal === null && currentHasExactQuote && exactQuote(quote) && evaluation.totals && quote.totals
      ? round3(quote.totals.Gold - evaluation.totals.Gold) : null;
    return { tierId, label, status: 'available', active, targetRouteId: target.routeId, targetPick: target.pick, displayTitle: target.displayTitle, options, quote, fallbackTotal, goldDelta };
  }) as [ImperialGoldTierSlot, ImperialGoldTierSlot, ImperialGoldTierSlot];

  return {
    activeTierId, isCandidateView, candidateInferredTierId, currentHasExactQuote, currentPriceInexactNote, slots,
    availableSlots: slots.filter((s): s is Extract<ImperialGoldTierSlot, { readonly status: 'available' }> => s.status === 'available'),
    missingSlots: slots.filter((s): s is Extract<ImperialGoldTierSlot, { readonly status: 'natural-gap' | 'not-curated' }> => s.status !== 'available'),
  };
}
