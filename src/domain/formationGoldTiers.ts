/**
 * 帝王离散黄金档位映射、全时代「换搭配」展开与同兵量金差投影。
 * 对 ./civFormations 仅允许 import type，保持 civFormations 动态分包子树零循环。
 */
import type { CivFormationContent, CivFormationRoute, FormationCatalog } from './civFormations';
import type { ImperialGoldTierId } from './formationBatchAlloc';
export type { ImperialGoldTierId } from './formationBatchAlloc';
import { quoteFormationBatchLineup, type FormationBatchEvaluation, type SingleLineupQuote } from './formationBatch';
import { round3 } from './formationBatchTiers';

export const IMPERIAL_GOLD_TIER_ORDER = ['low', 'balanced', 'high'] as const;
export const IMPERIAL_GOLD_TIER_SHORT_LABEL: Record<ImperialGoldTierId, string> = {
  low: '缺金',
  balanced: '常规',
  high: '充裕',
};

export interface FormalLineupOption {
  readonly routeId: string;
  readonly pick: string;
  readonly choiceIndex: number;
  readonly age: 2 | 3 | 4;
  readonly tier: ImperialGoldTierId | null;
  readonly unitIds: readonly number[];
  readonly displayTitle: string;
  readonly routeTitle: string;
  readonly active: boolean;
}

export type ImperialGoldTierSlot =
  | {
      readonly tierId: ImperialGoldTierId;
      readonly label: string;
      readonly status: 'available';
      readonly active: boolean;
      readonly targetRouteId: string;
      readonly targetPick: string;
      readonly displayTitle: string;
      readonly options: readonly FormalLineupOption[];
      readonly quote: SingleLineupQuote;
      readonly fallbackTotal: number | null;
      readonly goldDelta: number | null;
    }
  | {
      readonly tierId: ImperialGoldTierId;
      readonly label: string;
      readonly status: 'natural-gap' | 'not-curated';
      readonly active: false;
      readonly heading: string;
      readonly reason: string;
    };

export interface ImperialGoldTiersProjection {
  readonly activeTierId: ImperialGoldTierId | null;
  readonly isCandidateView: boolean;
  readonly currentHasExactQuote: boolean;
  readonly currentPriceInexactNote: string | null;
  readonly slots: readonly [ImperialGoldTierSlot, ImperialGoldTierSlot, ImperialGoldTierSlot];
  readonly availableSlots: readonly Extract<ImperialGoldTierSlot, { readonly status: 'available' }>[];
  readonly missingSlots: readonly Extract<ImperialGoldTierSlot, { readonly status: 'natural-gap' | 'not-curated' }>[];
}

const unique = (ids: readonly number[]) => [...new Set(ids)];

export function buildFormalLineupOptions({
  routes,
  age,
  tierId,
  activeRouteId,
  activePick,
  catalog,
}: {
  readonly routes: readonly CivFormationRoute[];
  readonly age: 2 | 3 | 4;
  readonly tierId: ImperialGoldTierId | null;
  readonly activeRouteId: string;
  readonly activePick: string;
  readonly catalog: FormationCatalog;
}): FormalLineupOption[] {
  if (age === 4 && tierId === null) return [];
  const out: FormalLineupOption[] = [];
  for (const route of routes) {
    if (route.age !== age || route.candidate === true) continue;
    const count = Math.max(1, route.units.choices?.length ?? 0);
    for (let choiceIndex = 0; choiceIndex < count; choiceIndex += 1) {
      const optionTier = route.age === 4 ? (route.choiceGoldTiers?.[choiceIndex] ?? route.goldTier ?? null) : null;
      if (age === 4 && optionTier !== tierId) continue;
      const group = route.units.choices?.[choiceIndex];
      const unitIds = unique([...route.units.core, ...(group ?? [])]);
      const names = unitIds.map((uid) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`);
      const pick = choiceIndex > 0 && group ? group.join('.') : '';
      out.push({
        routeId: route.id,
        pick,
        choiceIndex,
        age,
        tier: optionTier,
        unitIds,
        displayTitle: route.units.choices?.length ? names.join('＋') : route.title,
        routeTitle: route.title,
        active: route.id === activeRouteId && pick === activePick,
      });
    }
  }
  return out;
}

function exactQuote(quote: SingleLineupQuote): boolean {
  return quote.pricingStatus === 'exact' && quote.allocation.ok && quote.totals !== null;
}

function resolveActiveImperialTier(route: CivFormationRoute, activePick: string): ImperialGoldTierId | null {
  if (route.age !== 4 || route.candidate === true) return null;
  const groups = route.units.choices ?? [];
  if (!groups.length || !activePick) return route.choiceGoldTiers?.[0] ?? route.goldTier ?? null;
  const idx = groups.findIndex((group) => group.join('.') === activePick);
  const choiceIndex = idx >= 0 ? idx : 0;
  return route.choiceGoldTiers?.[choiceIndex] ?? route.goldTier ?? null;
}

/** 帝王三档升序映射与同人数金差投影；封建/城堡返回 null。 */
export function evaluateImperialGoldTiers({
  civ,
  route,
  activePick,
  evaluation,
  catalog,
  imperialRoutes,
  goldTierGaps,
}: {
  readonly civ: string;
  readonly route: CivFormationRoute;
  readonly activePick: string;
  readonly evaluation: FormationBatchEvaluation;
  readonly catalog: FormationCatalog;
  readonly imperialRoutes: readonly CivFormationRoute[];
  readonly goldTierGaps?: CivFormationContent['goldTierGaps'];
}): ImperialGoldTiersProjection | null {
  if (route.age !== 4) return null;
  const routeById = new Map<string, CivFormationRoute>(imperialRoutes.map((item) => [item.id, item]));
  const isCandidateView = route.candidate === true;
  const activeTierId = isCandidateView ? null : resolveActiveImperialTier(route, activePick);
  const currentHasExactQuote =
    evaluation.pricingStatus === 'exact' && evaluation.allocation.ok && evaluation.totals !== null && !evaluation.linkError && !evaluation.inPlaceError;
  const currentPriceInexactNote =
    !evaluation.linkError && !evaluation.inPlaceError && evaluation.pricingStatus !== 'exact' ? '当前方案暂不能精确核费，不显示金差。' : null;

  const slots = IMPERIAL_GOLD_TIER_ORDER.map((tierId): ImperialGoldTierSlot => {
    const label = IMPERIAL_GOLD_TIER_SHORT_LABEL[tierId];
    const options = buildFormalLineupOptions({
      routes: imperialRoutes,
      age: 4,
      tierId,
      activeRouteId: route.id,
      activePick,
      catalog,
    });
    const defaultTarget = options[0];
    if (!defaultTarget) {
      const gap = goldTierGaps?.[tierId];
      const status = gap?.kind ?? 'not-curated';
      return {
        tierId,
        label,
        status,
        active: false,
        heading: status === 'natural-gap' ? `${label}档不可用` : `${label}档暂未收录`,
        reason: gap?.reason ?? '该档位阵容暂未收录',
      };
    }

    const active = activeTierId === tierId;
    const currentOption = active ? options.find((opt) => opt.active) ?? defaultTarget : defaultTarget;
    const target = active ? currentOption : defaultTarget;
    const targetRoute = routeById.get(target.routeId);
    const targetMinTotal = target.unitIds.length;
    const currentN = evaluation.total;
    const effectiveTargetN = currentN >= targetMinTotal ? currentN : Math.max(30, targetMinTotal);
    const fallbackTotal = currentN < targetMinTotal ? effectiveTargetN : null;
    const quote = active
      ? evaluation
      : quoteFormationBatchLineup({
          civ,
          age: 4,
          unitIds: target.unitIds,
          total: effectiveTargetN,
          catalog,
          batchRoleOverrides: targetRoute?.batchRoleOverrides,
        });
    const targetHasExactQuote = exactQuote(quote);
    const goldDelta =
      !active && fallbackTotal === null && currentHasExactQuote && targetHasExactQuote && evaluation.totals && quote.totals
        ? round3(quote.totals.Gold - evaluation.totals.Gold)
        : null;
    return {
      tierId,
      label,
      status: 'available',
      active,
      targetRouteId: target.routeId,
      targetPick: target.pick,
      displayTitle: target.displayTitle,
      options,
      quote,
      fallbackTotal,
      goldDelta,
    };
  }) as [ImperialGoldTierSlot, ImperialGoldTierSlot, ImperialGoldTierSlot];

  const availableSlots = slots.filter(
    (slot): slot is Extract<ImperialGoldTierSlot, { readonly status: 'available' }> => slot.status === 'available',
  );
  const missingSlots = slots.filter(
    (slot): slot is Extract<ImperialGoldTierSlot, { readonly status: 'natural-gap' | 'not-curated' }> => slot.status !== 'available',
  );

  return {
    activeTierId,
    isCandidateView,
    currentHasExactQuote,
    currentPriceInexactNote,
    slots,
    availableSlots,
    missingSlots,
  };
}
