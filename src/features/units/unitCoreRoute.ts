/** 单位详情页实时画像与底部模拟器共用 URL 路径的路由构造、切文明校验与交互播报助手。 */
import { militaryTechAge } from '../../domain/availabilityAge';
import { toggleTech } from '../../domain/prereq';
import { AGE_SHORT_ZH } from '../../domain/ratings';
import { parseUnitPath, unitPath, type SimContext } from '../../domain/simulator';
import type { Tech, Unit } from '../../domain/types';
import { resolveUnitCoreFullTechIds, unitCoreNaturalAge, type UnitCoreMode } from '../../domain/unitCorePreview';
import { buildUnitTargetTransition, sanitizeTechSelectionWithPrereqs } from '../../domain/unitCoreTransition';
import { replaceUnitCiv, stripUnitRouteToBase } from '../../domain/unitDetailView';
import { asSearchParams } from '../../shared/utils/queryCodec';

export interface UnitSimLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}

export interface CivSwitchNotice {
  readonly unitId: number;
  readonly civ: string;
  readonly text: string;
}

export interface ExplicitEmptyCustomEntry {
  readonly unitId: number;
  readonly civ: string;
  readonly age: number;
  readonly pathname: string;
  readonly search: string;
}

export interface PendingCustomEmptyEntry extends ExplicitEmptyCustomEntry {
  readonly boundLocKey: string | null;
  readonly originPathname: string;
  readonly originSearch: string;
  readonly originLocKey: string;
}

export function matchesExplicitEmpty(
  entry: ExplicitEmptyCustomEntry | null | undefined,
  current: ExplicitEmptyCustomEntry,
): boolean {
  return Boolean(
    entry &&
    entry.unitId === current.unitId &&
    entry.civ === current.civ &&
    entry.age === current.age &&
    entry.pathname === current.pathname &&
    entry.search === current.search,
  );
}

/** 协调待绑定自选空集：仅跟随本次切换落地并绑定单个 locKey，切文明或离开后立即失效（issue 2619）。 */
export function reconcilePendingCustomEmpty(
  pending: PendingCustomEmptyEntry | null,
  currentCandidate: ExplicitEmptyCustomEntry | null,
  loc: { pathname: string; search: string; locKey: string },
): { action: 'none' | 'bind' | 'clear'; next: PendingCustomEmptyEntry | null } {
  if (!pending) return { action: 'none', next: null };
  if (currentCandidate && matchesExplicitEmpty(pending, currentCandidate)) {
    if (pending.boundLocKey === null) {
      return { action: 'bind', next: { ...pending, boundLocKey: loc.locKey } };
    }
    return pending.boundLocKey === loc.locKey
      ? { action: 'none', next: pending }
      : { action: 'clear', next: null };
  }
  if (
    pending.boundLocKey !== null ||
    loc.pathname !== pending.originPathname ||
    loc.search !== pending.originSearch ||
    loc.locKey !== pending.originLocKey
  ) {
    return { action: 'clear', next: null };
  }
  return { action: 'none', next: pending };
}

export interface FirstPickEligibilityInput {
  readonly hasUnit: boolean;
  readonly hasPeerTable: boolean;
  readonly isSingleCiv: boolean;
  readonly invalidCombatProjection: boolean;
  readonly effectiveCiv: string | null;
  readonly cannotTrain: boolean;
  readonly hasUnknownCivInput: boolean;
  readonly hasEncodedRoute: boolean;
  readonly needsCanonicalReplace: boolean;
  readonly search: string;
}

export interface PendingFirstPick {
  readonly unitId: number;
  readonly civ: string;
  readonly pathname: string;
  readonly search: string;
  readonly locKey: string;
}

export function isBareFirstPickEligible(input: FirstPickEligibilityInput): boolean {
  if (
    !input.hasUnit ||
    !input.hasPeerTable ||
    input.isSingleCiv ||
    input.invalidCombatProjection ||
    input.effectiveCiv !== null ||
    input.cannotTrain ||
    input.hasUnknownCivInput ||
    input.hasEncodedRoute ||
    input.needsCanonicalReplace
  ) {
    return false;
  }
  const params = asSearchParams(input.search);
  return !params.has('civ') && !params.has('preset');
}

export function isPendingFirstPickValid(
  pending: PendingFirstPick | null,
  current: { readonly unitId: number; readonly pathname: string; readonly search: string; readonly locKey: string },
): pending is PendingFirstPick {
  return Boolean(
    pending &&
    pending.unitId === current.unitId &&
    pending.pathname === current.pathname &&
    pending.search === current.search &&
    pending.locKey === current.locKey,
  );
}

export type ModeSelectAction =
  | { readonly kind: 'noop' }
  | { readonly kind: 'base'; readonly civ: string | null }
  | { readonly kind: 'need-civ' }
  | { readonly kind: 'civ-bonus'; readonly civ: string }
  | { readonly kind: 'full-pending'; readonly civ: string }
  | { readonly kind: 'full-now'; readonly civ: string };

export function decideUnitCoreModeSelect(input: {
  readonly target: 'base' | 'civ-bonus' | 'full-tech';
  readonly effectiveCiv: string | null;
  readonly pendingFirstPickCiv: string | null;
  readonly isSingleCiv: boolean;
  readonly ownerSingleCiv: string | null;
  readonly cannotTrain: boolean;
  readonly invalidCombatProjection: boolean;
  readonly treesReady: boolean;
}): ModeSelectAction {
  if (input.invalidCombatProjection && input.target !== 'base') return { kind: 'noop' };
  const targetCiv = input.effectiveCiv ?? input.pendingFirstPickCiv;
  if (input.target === 'base') return { kind: 'base', civ: targetCiv };
  if (input.cannotTrain) return { kind: 'noop' };
  const anchorCiv = targetCiv ?? (input.isSingleCiv ? input.ownerSingleCiv : null);
  if (!anchorCiv) return { kind: 'need-civ' };
  if (input.target === 'civ-bonus') return { kind: 'civ-bonus', civ: anchorCiv };
  return input.treesReady ? { kind: 'full-now', civ: anchorCiv } : { kind: 'full-pending', civ: anchorCiv };
}

function strippedParams(search: string): URLSearchParams {
  const params = asSearchParams(search);
  params.delete('civ');
  params.delete('relics');
  params.delete('preset');
  return params;
}

export function buildCivSwitchTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>,
  simCtx: SimContext | null,
  u: Unit,
  owner: Unit,
  nextCiv: string,
  techById: Record<number, Tech>,
  currentMode: UnitCoreMode = 'base',
): { pathname: string; search: string; notice: CivSwitchNotice | null } {
  const rt = parseUnitPath(loc.pathname);
  const isEncoded = Boolean(rt && (rt.age !== undefined || rt.ids.length > 0));
  if (isEncoded && nextCiv && owner.civs.includes(nextCiv) && simCtx) {
    const params = strippedParams(loc.search);
    if (currentMode === 'full-tech') {
      const nextFullIds = resolveUnitCoreFullTechIds(simCtx, u, owner, nextCiv);
      if (nextFullIds.length === 0) params.set('preset', 'full');
      const q = params.toString();
      return { pathname: unitPath(u.id, nextCiv, 4, nextFullIds), search: q ? `?${q}` : '', notice: null };
    }
    const { nextAge, keptIds, removedTechs } = sanitizeTechSelectionWithPrereqs(
      simCtx,
      u,
      owner,
      nextCiv,
      rt?.age ?? unitCoreNaturalAge(nextCiv, owner),
      rt?.ids ?? [],
      techById,
    );
    const q = params.toString();
    const notice = removedTechs.length
      ? { unitId: u.id, civ: nextCiv, text: `已移除不适用的科技：${removedTechs.map((t) => t.zh).join('、')}。` }
      : null;
    return { pathname: unitPath(u.id, nextCiv, nextAge, keptIds), search: q ? `?${q}` : '', notice };
  }
  return { ...replaceUnitCiv(loc.pathname, loc.search, nextCiv), notice: null };
}

export function buildCoreSyncTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>,
  unitId: number,
  civ: string,
  age: number,
  techIds: Iterable<number>,
  preset?: 'full',
): { pathname: string; search: string } {
  const params = strippedParams(loc.search);
  if (preset === 'full') params.set('preset', 'full');
  const q = params.toString();
  return { pathname: unitPath(unitId, civ, age, [...new Set(techIds)].sort((a, b) => a - b)), search: q ? `?${q}` : '' };
}

export const buildCoreBaseTarget = (loc: Pick<UnitSimLocation, 'pathname' | 'search'>, civ: string | null, isSingleCiv: boolean) =>
  stripUnitRouteToBase(loc.pathname, loc.search, civ, isSingleCiv);

export function buildUnitSwitchTarget(input: Parameters<typeof buildUnitTargetTransition>[0]) {
  return buildUnitTargetTransition(input);
}

export function splitTechsForTargetAge(civ: string, ids: readonly number[], targetAge: number, techById: Record<number, Tech>): { kept: number[]; message: string } {
  const kept: number[] = [];
  const dropped: number[] = [];
  for (const id of ids) {
    const tech = techById[id];
    if (tech) (militaryTechAge(civ, id, tech.age) <= targetAge ? kept : dropped).push(id);
  }
  kept.sort((a, b) => a - b);
  dropped.sort((a, b) => a - b);
  const ageLabel = (AGE_SHORT_ZH as Record<number, string>)[targetAge] ?? String(targetAge);
  return {
    kept,
    message: dropped.length
      ? `已切至${ageLabel}时代，已移除不适用的科技：${dropped.map((id) => techById[id]?.zh).filter(Boolean).join('、')}。`
      : `已切至${ageLabel}时代`,
  };
}

export function computeTechToggleOutcome(
  civ: string,
  techId: number,
  currentSel: ReadonlySet<number>,
  baseAge: number,
  selectableTechs: readonly Tech[],
  techById: Record<number, Tech>,
): { nextAge: number; sortedNext: number[]; message: string } | null {
  const t = techById[techId];
  if (!t) return null;
  const wasSelected = currentSel.has(techId);
  const nextSel = toggleTech(techId, currentSel, selectableTechs, techById);
  const sortedNext = [...nextSel].sort((a, b) => a - b);
  const nextAge = wasSelected ? baseAge : Math.max(baseAge, militaryTechAge(civ, techId, t.age));
  const byAge = (a: Tech, b: Tech) => militaryTechAge(civ, a.id, a.age) - militaryTechAge(civ, b.id, b.age) || a.id - b.id;
  const pickTechs = (ids: number[]) => ids.map((id) => techById[id]).filter((x): x is Tech => Boolean(x)).sort(byAge);

  if (!wasSelected) {
    const raised = nextAge > baseAge;
    const added = pickTechs(sortedNext.filter((id) => id !== techId && !currentSel.has(id)));
    const ageLabel = (AGE_SHORT_ZH as Record<number, string>)[nextAge] ?? String(nextAge);
    const message =
      raised && added.length
        ? `已勾选「${t.zh}」，自动提升至${ageLabel}时代并补齐前置：${added.map((x) => x.zh).join('、')}`
        : raised
          ? `已勾选「${t.zh}」，自动提升至${ageLabel}时代`
          : added.length
            ? `已勾选「${t.zh}」，自动补齐前置：${added.map((x) => x.zh).join('、')}`
            : `已勾选「${t.zh}」`;
    return { nextAge, sortedNext, message };
  }
  const removed = pickTechs([...currentSel].filter((id) => id !== techId && !nextSel.has(id)));
  return { nextAge, sortedNext, message: removed.length ? `已取消「${t.zh}」，并级联取消：${removed.map((x) => x.zh).join('、')}` : `已取消「${t.zh}」` };
}
