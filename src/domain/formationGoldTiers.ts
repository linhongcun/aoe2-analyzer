/**
 * 帝王黄金档位映射、目标路线报价与省金档新增耗金预警。
 * 对 ./civFormations 仅允许 import type，保持 civFormations 动态分包子树零循环。
 */
import type { CivFormationContent, CivFormationRoute, DirectedFormationProjection, FormationCatalog } from './civFormations';
import type { ImperialGoldTierId } from './formationBatchAlloc';
export type { ImperialGoldTierId } from './formationBatchAlloc';
import { quoteFormationBatchLineup, type FormationBatchEvaluation, type SingleLineupQuote } from './formationBatch';
import { round3 } from './formationBatchTiers';
import { freeProductionTechs } from './production';
import { evaluateTrainTotal } from './trainTotal';

export type ImperialGoldTierCardState =
  | {
      readonly tierId: ImperialGoldTierId;
      readonly label: string;
      readonly status: 'available';
      readonly active: boolean;
      readonly targetRouteId: string;
      readonly targetPick: string;
      readonly displayTitle: string;
      readonly quote: SingleLineupQuote;
      readonly fallbackTotal: number | null;
      readonly goldDelta: number | null;
      readonly adoptedGoldNotice: boolean;
    }
  | {
      readonly tierId: ImperialGoldTierId;
      readonly label: string;
      readonly status: 'natural-gap' | 'not-curated';
      readonly active: false;
      readonly reason: string;
    };

export interface ImperialGoldTiersProjection {
  readonly activeTierId: ImperialGoldTierId | null;
  readonly isCandidateView: boolean;
  readonly hasLowTierOption: boolean;
  readonly currentHasExactQuote: boolean;
  readonly currentPriceInexactNote: string | null;
  readonly cards: readonly [ImperialGoldTierCardState, ImperialGoldTierCardState, ImperialGoldTierCardState];
}

export interface LowTierGoldWarning {
  readonly active: boolean;
  readonly warn: boolean;
  readonly adopted: boolean;
  readonly hasTightFallback: boolean;
  readonly probedUnlockIds: readonly number[];
}

const TIER_ORDER = ['high', 'balanced', 'low'] as const;
const TIER_LABEL: Record<ImperialGoldTierId, string> = {
  high: '黄金充裕 · 双金强攻',
  balanced: '常规金流 · 单金主力',
  low: '缺金 / 断金 · 免金续航',
};

interface ExpandedFormalVariant {
  readonly route: CivFormationRoute;
  readonly choiceIndex: number;
  readonly tier: ImperialGoldTierId;
  readonly pick: string;
  readonly unitIds: readonly number[];
  readonly displayTitle: string;
}

const unique = (ids: readonly number[]) => [...new Set(ids)];

function expandVariant(route: CivFormationRoute, choiceIndex: number, catalog: FormationCatalog): ExpandedFormalVariant | null {
  const tier = route.choiceGoldTiers?.[choiceIndex] ?? route.goldTier;
  if (!tier) return null;
  const group = route.units.choices?.[choiceIndex];
  const unitIds = unique([...route.units.core, ...(group ?? [])]);
  const names = unitIds.map((uid) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`);
  return {
    route,
    choiceIndex,
    tier,
    pick: choiceIndex > 0 && group ? group.join('.') : '',
    unitIds,
    displayTitle: route.units.choices?.length ? names.join('＋') : route.title,
  };
}

function expandFormalRoutes(routes: readonly CivFormationRoute[], catalog: FormationCatalog): ExpandedFormalVariant[] {
  const out: ExpandedFormalVariant[] = [];
  for (const route of routes) {
    if (route.candidate === true || route.age !== 4) continue;
    const count = Math.max(1, route.units.choices?.length ?? 0);
    for (let choiceIndex = 0; choiceIndex < count; choiceIndex += 1) {
      const expanded = expandVariant(route, choiceIndex, catalog);
      if (expanded) out.push(expanded);
    }
  }
  return out;
}

function sameUnits(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function currentVariant(route: CivFormationRoute, directed: DirectedFormationProjection, catalog: FormationCatalog): ExpandedFormalVariant | null {
  if (route.candidate === true || route.age !== 4) return null;
  const count = Math.max(1, route.units.choices?.length ?? 0);
  for (let choiceIndex = 0; choiceIndex < count; choiceIndex += 1) {
    const expanded = expandVariant(route, choiceIndex, catalog);
    if (expanded && sameUnits(expanded.unitIds, directed.defaultUnits)) return expanded;
  }
  return expandVariant(route, 0, catalog);
}

function exactQuote(quote: SingleLineupQuote): boolean {
  return quote.pricingStatus === 'exact' && quote.allocation.ok && quote.totals !== null;
}

/** 帝王三档映射与差价投影；封建/城堡返回 null。 */
export function evaluateImperialGoldTiers({
  route,
  directed,
  evaluation,
  catalog,
  imperialRoutes,
  goldTierGaps,
}: {
  readonly route: CivFormationRoute;
  readonly directed: DirectedFormationProjection;
  readonly evaluation: FormationBatchEvaluation;
  readonly catalog: FormationCatalog;
  readonly imperialRoutes: readonly CivFormationRoute[];
  readonly goldTierGaps?: CivFormationContent['goldTierGaps'];
}): ImperialGoldTiersProjection | null {
  if (route.age !== 4) return null;
  const variants = expandFormalRoutes(imperialRoutes, catalog);
  const defaultTargets = new Map<ImperialGoldTierId, ExpandedFormalVariant>();
  for (const variant of variants) if (!defaultTargets.has(variant.tier)) defaultTargets.set(variant.tier, variant);

  const current = currentVariant(route, directed, catalog);
  const isCandidateView = route.candidate === true;
  const activeTierId = isCandidateView ? null : (current?.tier ?? null);
  const currentHasExactQuote =
    evaluation.pricingStatus === 'exact' && evaluation.allocation.ok && evaluation.totals !== null && !evaluation.linkError && !evaluation.inPlaceError;
  const currentPriceInexactNote =
    !evaluation.linkError && !evaluation.inPlaceError && evaluation.pricingStatus !== 'exact' ? '当前方案暂不能精确核费，不显示金差。' : null;

  const lowTierGoldWarning = evaluateLowTierGoldWarning({ directed, evaluation, catalog, activeTierId });
  const cards = TIER_ORDER.map((tierId): ImperialGoldTierCardState => {
    const label = TIER_LABEL[tierId];
    const active = activeTierId === tierId && current !== null;
    const defaultTarget = defaultTargets.get(tierId);
    if (!defaultTarget) {
      const gap = goldTierGaps?.[tierId];
      return {
        tierId,
        label,
        status: gap?.kind ?? 'not-curated',
        active: false,
        reason: gap?.reason ?? '该档位阵容暂未收录',
      };
    }

    const target = active && current ? current : defaultTarget;
    const targetMinTotal = target.unitIds.length;
    const currentN = evaluation.total;
    const effectiveTargetN = currentN >= targetMinTotal ? currentN : Math.max(30, targetMinTotal);
    const fallbackTotal = currentHasExactQuote && effectiveTargetN !== currentN ? effectiveTargetN : null;
    const quote = active
      ? evaluation
      : quoteFormationBatchLineup({
          civ: directed.ourCiv,
          age: 4,
          unitIds: target.unitIds,
          total: effectiveTargetN,
          catalog,
          batchRoleOverrides: target.route.batchRoleOverrides,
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
      targetRouteId: target.route.id,
      targetPick: target.pick,
      displayTitle: target.displayTitle,
      quote,
      fallbackTotal,
      goldDelta,
      adoptedGoldNotice: active && tierId === 'low' && lowTierGoldWarning.warn && directed.adopted,
    };
  }) as [ImperialGoldTierCardState, ImperialGoldTierCardState, ImperialGoldTierCardState];

  return {
    activeTierId,
    isCandidateView,
    hasLowTierOption: cards.some((card) => card.tierId === 'low' && card.status === 'available'),
    currentHasExactQuote,
    currentPriceInexactNote,
    cards,
  };
}

function trainGoldProbe(catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, unitIds: readonly number[], techIds: readonly number[]) {
  return evaluateTrainTotal(catalog, {
    civ,
    age,
    ageRaw: null,
    techs: [...techIds],
    rows: unitIds.map((unit) => ({ unit, qty: '1' })),
  });
}

function collectProbedUnlocks(catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, unitIds: readonly number[], techIds: readonly number[]): number[] {
  const freeSet = freeProductionTechs(catalog, { civ, age });
  const first = trainGoldProbe(catalog, civ, age, unitIds, techIds);
  const out: number[] = [];
  for (const line of first.lines) {
    if (
      line.status === 'unavail' &&
      line.needUnlockId !== null &&
      line.unlockSelectable &&
      !freeSet.has(line.needUnlockId) &&
      !out.includes(line.needUnlockId)
    ) {
      out.push(line.needUnlockId);
    }
  }
  return out.sort((a, b) => a - b);
}

/** 省金档新增耗金预警；必须用真实训练核价引擎并探测可选解锁，绝不凭原始基础价猜测。 */
export function evaluateLowTierGoldWarning({
  directed,
  evaluation,
  catalog,
  activeTierId,
}: {
  readonly directed: DirectedFormationProjection;
  readonly evaluation: FormationBatchEvaluation;
  readonly catalog: FormationCatalog;
  readonly activeTierId: ImperialGoldTierId | null;
}): LowTierGoldWarning {
  const proposal = directed.match?.proposal;
  const base = {
    active: false,
    warn: false,
    adopted: directed.adopted,
    hasTightFallback: Boolean(proposal?.tightFallback),
    probedUnlockIds: [] as readonly number[],
  };
  if (directed.ourAge !== 4 || activeTierId !== 'low' || !proposal || proposal.unchanged || directed.tightActive) return base;

  const initialTechs = [...evaluation.activePaidUnlockIds, ...evaluation.activeCostTechIds].sort((a, b) => a - b);
  const probeSet = new Set<number>([
    ...collectProbedUnlocks(catalog, directed.ourCiv, directed.ourAge, directed.baseUnits, initialTechs),
    ...collectProbedUnlocks(catalog, directed.ourCiv, directed.ourAge, proposal.proposedUnits, initialTechs),
  ]);
  const probedUnlockIds = [...probeSet].sort((a, b) => a - b);
  const techIds = [...new Set([...initialTechs, ...probedUnlockIds])].sort((a, b) => a - b);
  const before = trainGoldProbe(catalog, directed.ourCiv, directed.ourAge, directed.baseUnits, techIds);
  const after = trainGoldProbe(catalog, directed.ourCiv, directed.ourAge, proposal.proposedUnits, techIds);

  const lineGold = (evaluationResult: typeof before, index: number) => evaluationResult.lines[index]?.cost?.Gold ?? null;
  const allPriced = (evaluationResult: typeof before) =>
    evaluationResult.lines.length > 0 && evaluationResult.lines.every((line) => line.status === 'ok' && line.cost !== null);
  const sumGold = (evaluationResult: typeof before) => evaluationResult.lines.reduce((sum, line) => sum + (line.cost?.Gold ?? 0), 0);

  const addedIds = proposal.addedIds ?? [];
  const conditionA = addedIds.some((uid) => {
    const index = proposal.proposedUnits.indexOf(uid);
    return index >= 0 && (lineGold(after, index) ?? 0) > 0;
  });
  const conditionB = allPriced(before) && allPriced(after) && sumGold(before) === 0 && sumGold(after) > 0;

  return {
    active: true,
    warn: conditionA || conditionB,
    adopted: directed.adopted,
    hasTightFallback: Boolean(proposal.tightFallback),
    probedUnlockIds,
  };
}
