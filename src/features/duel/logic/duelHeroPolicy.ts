import { resolveSideBudgetCount, type DuelBudgetPart } from '../../../domain/duelBudget';
import type { DuelNumericKey } from '../../../domain/duelParams';
import type { Mode } from '../../../domain/duelState';
import { realCostOf } from '../../../domain/realCost';
import { unitTrainCount } from '../../../domain/trainBatch';
import type { Cost, Unit } from '../../../domain/types';
import { isUnavail, type Resolved, type SideState } from './duelSide';

export const DUEL_HERO_N_ALERT_ID = 'duel-hero-n-alert';
export const DUEL_HERO_BUDGET_REASON_ID = 'duel-hero-budget-reason';
const HERO_BUDGET_MIN = 100;
const HERO_BUDGET_MAX = 100_000;
const HERO_TIME_VIL_MAX = 200;
const HERO_TIME_MIN_MAX = 120;
const HERO_GROUP_MAX = 200;

export function getDuelHeroTrainLimit(unit: Pick<Unit, 'trainLimit'> | null | undefined): number | null {
  const lim = unit?.trainLimit;
  return typeof lim === 'number' && Number.isFinite(lim) && lim > 0 ? Math.trunc(lim) : null;
}

export function clampHeroCountForMixed(unit: Pick<Unit, 'trainLimit'> | null | undefined, qty: number): number {
  const lim = getDuelHeroTrainLimit(unit);
  const safe = Math.max(1, Math.floor(qty) || 1);
  return lim !== null ? Math.min(lim, safe) : safe;
}

export function clampImplicitHeroGroupParams(
  sp: URLSearchParams,
  mode: Mode,
  a: SideState | null,
  b: SideState | null,
  na: number,
  nb: number,
): { na: number; nb: number } {
  if (mode !== 'n') return { na, nb };
  const limA = a && !isUnavail(a) ? getDuelHeroTrainLimit(a.owner) : null;
  const limB = b && !isUnavail(b) ? getDuelHeroTrainLimit(b.owner) : null;
  const nextNa = !sp.has('na') && limA !== null && na > limA ? limA : na;
  const nextNb = !sp.has('nb') && limB !== null && nb > limB ? limB : nb;
  return { na: nextNa, nb: nextNb };
}

export function heroUnitSwitchQtyPatch(
  mode: Mode,
  qtyKey: 'na' | 'nb',
  nextOwner: Pick<Unit, 'trainLimit'> | null | undefined,
  fallbackPatch: Record<string, string>,
): Record<string, string> {
  if (mode !== 'n') return fallbackPatch;
  const lim = getDuelHeroTrainLimit(nextOwner);
  return lim !== null ? { [qtyKey]: String(lim) } : fallbackPatch;
}

export type HeroBudgetPrimaryAction =
  | { readonly enabled: true; readonly mode: 'r' | 'w'; readonly bud: number }
  | { readonly enabled: true; readonly mode: 't'; readonly vils: number; readonly mins: number }
  | { readonly enabled: false; readonly disabledReason: string };

export type HeroBudgetSecondaryAction =
  | { readonly enabled: true; readonly label: string; readonly na: number; readonly nb: number }
  | { readonly enabled: false; readonly label: string; readonly disabledReason: string };

export type DuelHeroBlock =
  | {
      readonly kind: 'n';
      readonly overA: boolean;
      readonly overB: boolean;
      readonly limA: number | null;
      readonly limB: number | null;
      readonly message: string;
      readonly actionLabel: string;
      readonly patch: Partial<Record<'na' | 'nb', number>>;
      readonly focusKey: 'na' | 'nb';
    }
  | {
      readonly kind: 'budget';
      readonly mode: 'r' | 'w' | 't';
      readonly overA: boolean;
      readonly overB: boolean;
      readonly limA: number | null;
      readonly limB: number | null;
      readonly rawA: number;
      readonly rawB: number;
      readonly message: string;
      readonly primary: HeroBudgetPrimaryAction;
      readonly secondary: HeroBudgetSecondaryAction;
      readonly focusId: string;
    };

function findHeroBudgetPrimary(
  mode: 'r' | 'w' | 't',
  a: { cost: Cost; unitSec: number; tc: number; lim: number | null },
  b: { cost: Cost; unitSec: number; tc: number; lim: number | null },
  curVils: number,
  curMins: number,
): HeroBudgetPrimaryAction {
  const matches = (ra: ReturnType<typeof resolveSideBudgetCount>, rb: ReturnType<typeof resolveSideBudgetCount>) => {
    if (ra.error || rb.error || ra.count === null || rb.count === null || ra.count < 1 || rb.count < 1) return false;
    if (a.lim !== null && ra.count !== a.lim) return false;
    if (b.lim !== null && rb.count !== b.lim) return false;
    return true;
  };
  if (mode === 'r' || mode === 'w') {
    for (let bud = HERO_BUDGET_MIN; bud <= HERO_BUDGET_MAX; bud += 1) {
      const ra = resolveSideBudgetCount(mode, a.cost, 0, { bud, vils: 1, mins: 1 }, a.tc);
      const rb = resolveSideBudgetCount(mode, b.cost, 0, { bud, vils: 1, mins: 1 }, b.tc);
      if (matches(ra, rb)) return { enabled: true, mode, bud };
    }
    return { enabled: false, disabledReason: '没有双方都能训练的单英雄预算。' };
  }
  let best: { v: number; m: number; prod: number; dv: number; dm: number } | null = null;
  for (let v = 1; v <= HERO_TIME_VIL_MAX; v += 1) {
    for (let m = 1; m <= HERO_TIME_MIN_MAX; m += 1) {
      const prod = v * m;
      const dv = Math.abs(v - curVils);
      const dm = Math.abs(m - curMins);
      if (
        best &&
        (prod > best.prod ||
          (prod === best.prod && dv > best.dv) ||
          (prod === best.prod && dv === best.dv && dm > best.dm) ||
          (prod === best.prod && dv === best.dv && dm === best.dm && (v > best.v || (v === best.v && m >= best.m))))
      ) {
        continue;
      }
      const ra = resolveSideBudgetCount('t', a.cost, a.unitSec, { bud: 0, vils: v, mins: m }, a.tc);
      const rb = resolveSideBudgetCount('t', b.cost, b.unitSec, { bud: 0, vils: v, mins: m }, b.tc);
      if (matches(ra, rb)) best = { v, m, prod, dv, dm };
    }
  }
  return best
    ? { enabled: true, mode: 't', vils: best.v, mins: best.m }
    : { enabled: false, disabledReason: '没有双方都能训练的单英雄预算。' };
}

function buildHeroBudgetSecondary(
  rawA: number,
  rawB: number,
  limA: number | null,
  limB: number | null,
  tcA: number,
  tcB: number,
): HeroBudgetSecondaryAction {
  const targetA = limA !== null ? limA : rawA;
  const targetB = limB !== null ? limB : rawB;
  const label = `切 N vs M（${targetA} vs ${targetB}）`;
  const validSide = (n: number, tc: number) => Number.isInteger(n) && n >= 1 && n <= HERO_GROUP_MAX && n % Math.max(1, tc) === 0;
  if (!validSide(targetA, tcA) || !validSide(targetB, tcB)) {
    return { enabled: false, label, disabledReason: '对方人数超出范围，请手动设置数量。' };
  }
  return { enabled: true, label, na: targetA, nb: targetB };
}

export function evaluateDuelHeroBlock(input: {
  readonly mode: Mode;
  readonly A: SideState | null;
  readonly B: SideState | null;
  readonly cntA: number | null;
  readonly cntB: number | null;
  readonly budgetErrorParts: readonly DuelBudgetPart[] | null;
  readonly hasNumericErrors: boolean;
  readonly vils: number;
  readonly mins: number;
  readonly unitSecA?: number;
  readonly unitSecB?: number;
}): DuelHeroBlock | null {
  const { mode, A, B, cntA, cntB, budgetErrorParts, hasNumericErrors, vils, mins } = input;
  if (mode === '1' || hasNumericErrors || !A || !B || isUnavail(A) || isUnavail(B) || budgetErrorParts) return null;
  const limA = getDuelHeroTrainLimit(A.owner);
  const limB = getDuelHeroTrainLimit(B.owner);
  const overA = limA !== null && cntA !== null && cntA > limA;
  const overB = limB !== null && cntB !== null && cntB > limB;
  if (!overA && !overB) return null;

  if (mode === 'n') {
    if (overA && overB) {
      return {
        kind: 'n',
        overA: true,
        overB: true,
        limA,
        limB,
        message: `双方英雄各限 ${limA} 名。`,
        actionLabel: `双方调回 ${limA} 名`,
        patch: { na: limA!, nb: limB! },
        focusKey: 'na',
      };
    }
    const isA = overA;
    const lim = isA ? limA! : limB!;
    const heroName = isA ? A.u.zh : B.u.zh;
    return {
      kind: 'n',
      overA,
      overB,
      limA,
      limB,
      message: `${isA ? 'A' : 'B'} 方${heroName}同场限 ${lim} 名。`,
      actionLabel: `调回 ${lim} 名`,
      patch: isA ? { na: lim } : { nb: lim },
      focusKey: isA ? 'na' : 'nb',
    };
  }

  const rawA = cntA ?? 0;
  const rawB = cntB ?? 0;
  const unitSecA =
    input.unitSecA ??
    (mode === 't' ? realCostOf({ ...A.disc, cost: A.training.price.cost, exact: A.training.price.exact }, A.age, A.civ).rc.total : 0);
  const unitSecB =
    input.unitSecB ??
    (mode === 't' ? realCostOf({ ...B.disc, cost: B.training.price.cost, exact: B.training.price.exact }, B.age, B.civ).rc.total : 0);
  const tcA = unitTrainCount(A.owner);
  const tcB = unitTrainCount(B.owner);
  const message =
    overA && overB
      ? rawA === rawB
        ? `双方英雄各折算 ${rawA} 名，各限 ${limA} 名。`
        : `A 方 ${rawA} 名，B 方 ${rawB} 名，各限 ${limA} 名。`
      : overA
        ? `A 方${A.u.zh}折算 ${rawA} 名，同场限 ${limA} 名。`
        : `B 方${B.u.zh}折算 ${rawB} 名，同场限 ${limB} 名。`;
  return {
    kind: 'budget',
    mode,
    overA,
    overB,
    limA,
    limB,
    rawA,
    rawB,
    message,
    primary: findHeroBudgetPrimary(
      mode,
      { cost: A.training.price.cost, unitSec: unitSecA, tc: tcA, lim: limA },
      { cost: B.training.price.cost, unitSec: unitSecB, tc: tcB, lim: limB },
      vils,
      mins,
    ),
    secondary: buildHeroBudgetSecondary(rawA, rawB, limA, limB, tcA, tcB),
    focusId: mode === 't' ? 'duel-vil' : 'duel-bud',
  };
}

export function buildBreakEvenHeroLimit(sideA: Resolved, sideB: Resolved): {
  aBlocked: boolean;
  bMax: number | null;
} {
  const limA = getDuelHeroTrainLimit(sideA.owner);
  const limB = getDuelHeroTrainLimit(sideB.owner);
  return { aBlocked: limA !== null, bMax: limB };
}

export function duelNumericHeroBounds(
  key: DuelNumericKey,
  mode: Mode,
  A: SideState | null,
  B: SideState | null,
): { min: number; max: number } | null {
  if (mode !== 'n') return null;
  if (key === 'na' && A && !isUnavail(A)) {
    const lim = getDuelHeroTrainLimit(A.owner);
    if (lim !== null) return { min: 1, max: lim };
  }
  if (key === 'nb' && B && !isUnavail(B)) {
    const lim = getDuelHeroTrainLimit(B.owner);
    if (lim !== null) return { min: 1, max: lim };
  }
  return null;
}
