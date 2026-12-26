/** 独立科技模拟器工作台（#/simulator）纯领域状态机（零 React / CORE_ISOLATED）。 */
import { civByEn, civs } from '../data';
import { EARLY_UNIT_AGES, militaryTechAge } from './availabilityAge';
import { catalogCivByRouteEn } from './civRoute';
import { resolveFallbackUnit } from './civUnitFallback';
import { unitRelicBonus, type CivRelicBonus } from './effects';
import { applicableUnmodeledTechIds } from './duelUnmodeled';
import { baseUnit, type Families } from './family';
import { prereqChain, toggleTech } from './prereq';
import { AGE_ZH } from './ratings';
import { readQueryRelics } from './relicParams';
import { civZhOf, clamp } from './shared/formatNumbers';
import { applicableSimCostTechs, mergeSimCostTechs, presetCostTechIds, type SimCostTech } from './simEffectiveCost';
import { allNumeric, presetUpTo, simTechs, type SimContext, type SimTech } from './simulator';
import { encodeSimWorkbenchQuery, parseSimWorkbenchQuery, type SimLastMemory, type SimWorkbenchTab } from './simWorkbenchCodec';
import type { Tech, Unit } from './types';
import { resolveUnitOrForm, type ResolvedUnitOrForm } from './unitForm';

export * from './simWorkbenchCodec';

export const DEFAULT_SIM_UNIT_ID = 38;
export const DEFAULT_SIM_CIV = 'Franks';
export const DEFAULT_SIM_AGE = 4;
export const SIM_RESET_NOTICE = '已重置为默认示例：骑士 · 法兰克 · 帝王时代。';

const UNKNOWN_CLASS_RE = /^类别\d+$/u;

export interface SimCatalogInput {
  units: readonly Unit[]; unitById: Record<number, Unit>; techById: Record<number, Tech>; fam: Families;
}
export interface SimReadyState {
  mode: 'ready'; resolved: ResolvedUnitOrForm; civ: string; age: number; minAge: number;
  sel: ReadonlySet<number>; avail: SimTech[]; costTechs: SimCostTech[];
  selectableAll: ReadonlySet<number>; okTechIds: ReadonlySet<number>;
  cmp: string; relics: number; relicBonus: CivRelicBonus | null; explicitUrl: boolean;
}
export interface SimUntrainableState { mode: 'untrainable'; resolved: ResolvedUnitOrForm; civ: string; suggestedCiv: string; explicitUrl: true; }
export interface SimNotFoundState { mode: 'not-found'; rawUnit: string; explicitUrl: true; }
export interface SimInvalidDataState { mode: 'invalid-data'; resolved: ResolvedUnitOrForm; explicitUrl: true; }
export type SimWorkbenchState = SimReadyState | SimUntrainableState | SimNotFoundState | SimInvalidDataState;

export interface SimAdjustments {
  switchedCiv?: { fromEn: string; toEn: string; unitZh: string };
  switchedUnit?: { civEn: string; fromUnitZh: string; toUnitZh: string; exitedSubform?: boolean };
  removedTechIds: number[]; adjustedAge?: number; clearedCmp?: boolean; clearedRelics?: boolean;
}
export interface SimTransitionResult { next: SimReadyState | SimInvalidDataState; adjustments: SimAdjustments; notice: string | null; }

function isCombatPairListValid(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const item of value as unknown[]) {
    if (!Array.isArray(item) || item.length !== 2) return false;
    const [cat, amt] = item;
    if (typeof cat !== 'string' || !cat || cat.trim() !== cat || UNKNOWN_CLASS_RE.test(cat) || seen.has(cat)) return false;
    seen.add(cat);
    if (typeof amt !== 'number' || !Number.isFinite(amt)) return false;
  }
  return true;
}

export function hasInvalidUnitCombatData(unit: Unit): boolean {
  const raw = unit as unknown as Record<string, unknown>;
  return !isCombatPairListValid(raw.atks) || !isCombatPairListValid(raw.armc) || !isCombatPairListValid(raw.arms);
}

export const fallbackCivForUnit = (owner: Pick<Unit, 'civs'>): string =>
  owner.civs.includes(DEFAULT_SIM_CIV) ? DEFAULT_SIM_CIV : owner.civs[0]!;

export const activeSwitchCivForUnit = (owner: Pick<Unit, 'civs'>, currentCiv: string): { civ: string; switched: boolean } =>
  owner.civs.includes(currentCiv) ? { civ: currentCiv, switched: false } : { civ: owner.civs[0]!, switched: true };

export function minUnitSimAge(unit: Unit, civ: string): number {
  const ownerId = unit.formOrigin?.ownerId ?? unit.id;
  return (Object.hasOwn(EARLY_UNIT_AGES, civ) ? EARLY_UNIT_AGES[civ]?.[ownerId] : undefined) ?? unit.age;
}

export function pruneTechsForTarget(ctx: SimContext, unit: Unit, civ: string, age: number, prevSel: Iterable<number>, techById: Record<number, Tech>) {
  const costTechs = unit.formOrigin ? [] : applicableSimCostTechs(ctx, unit, civ);
  const costTechIds = new Set(costTechs.map((item) => item.tech.id));
  const avail = mergeSimCostTechs(simTechs(ctx, unit, civ), costTechs);
  const unmodeledIds = applicableUnmodeledTechIds(avail, unit.id, unit.combatAbility ?? 0, unit.chargeType ?? 0, unit.cls);
  const prereqOfOtherIds = new Set<number>();
  for (const item of avail) {
    for (const pre of prereqChain(item.t, techById)) prereqOfOtherIds.add(pre.id);
  }
  // 允许作为其他可用科技前置的适用未建模科技（如虹吸管之于燃烧弹）真实可选与 URL 往返，不改变数值预设集合
  const selectableAll = new Set(
    avail.filter((x) => x.ef || costTechIds.has(x.t.id) || (unmodeledIds.has(x.t.id) && prereqOfOtherIds.has(x.t.id))).map((x) => x.t.id),
  );
  const okTechIds = new Set(avail.filter((x) => selectableAll.has(x.t.id) && militaryTechAge(civ, x.t.id, x.t.age) <= age).map((x) => x.t.id));
  const prevList = [...new Set(prevSel)];
  const kept = new Set<number>(prevList.filter((id) => okTechIds.has(id)));
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...kept]) {
      const t = techById[id];
      if (!t || prereqChain(t, techById).some((p) => selectableAll.has(p.id) && !kept.has(p.id))) { kept.delete(id); changed = true; }
    }
  }
  return { kept, removedTechIds: prevList.filter((id) => !kept.has(id)), avail, costTechs, selectableAll, okTechIds };
}

export function formatSimAdjustNotice(adj: SimAdjustments, techById: Record<number, Tech>): string | null {
  const parts: string[] = [];
  if (adj.switchedCiv) parts.push(`${civZhOf(adj.switchedCiv.fromEn)}无法训练${adj.switchedCiv.unitZh}，已自动切换为${civZhOf(adj.switchedCiv.toEn)}`);
  if (adj.switchedUnit) {
    const action = adj.switchedUnit.exitedSubform ? '已退出子形态并自动切换为' : '已自动切换为';
    parts.push(`${civZhOf(adj.switchedUnit.civEn)}无法训练${adj.switchedUnit.fromUnitZh}，${action}${adj.switchedUnit.toUnitZh}（可在单位选择器改选其他兵种）`);
  }
  if (adj.removedTechIds.length > 0) {
    const names = adj.removedTechIds.map((id) => techById[id]?.zh ?? String(id));
    parts.push(`已取消 ${names.length} 项不适用的科技：${names.length > 3 ? `${names.slice(0, 3).join('、')} 等` : names.join('、')}`);
  }
  if (adj.adjustedAge !== undefined) parts.push(`时代已调整为${AGE_ZH[adj.adjustedAge] ?? String(adj.adjustedAge)}`);
  if (adj.clearedCmp) parts.push('对照文明已恢复为“不对比”');
  if (adj.clearedRelics) parts.push('圣物数已清零');
  return parts.length ? `${parts.join('；')}。` : null;
}

export const encodeReadyStateQuery = (state: SimReadyState, opp?: string, tab?: SimWorkbenchTab, oppValues?: readonly string[]): string =>
  encodeSimWorkbenchQuery({
    unitId: state.resolved.unit.id, civ: state.civ, age: state.age, techIds: state.sel,
    cmp: state.cmp, relics: state.relics, hasRelicBonus: Boolean(state.relicBonus), opp, oppValues, tab,
  });

function buildReadyState(
  resolved: ResolvedUnitOrForm, civ: string, age: number, selIds: Iterable<number>, cmp: string,
  relics: number, explicitUrl: boolean, catalog: SimCatalogInput, ctx: SimContext,
): { state: SimReadyState; removedTechIds: number[] } {
  const minAge = minUnitSimAge(resolved.unit, civ);
  const clampedAge = clamp(age, minAge, 4);
  const pruned = pruneTechsForTarget(ctx, resolved.unit, civ, clampedAge, selIds, catalog.techById);
  const relicBonus = unitRelicBonus(civ, resolved.unit);
  return {
    state: {
      mode: 'ready', resolved, civ, age: clampedAge, minAge, sel: pruned.kept, avail: pruned.avail,
      costTechs: pruned.costTechs, selectableAll: pruned.selectableAll, okTechIds: pruned.okTechIds,
      cmp: cmp && resolved.owner.civs.includes(cmp) && cmp !== civ ? cmp : '',
      relics: relicBonus ? clamp(Math.floor(relics), 0, relicBonus.maxRelics) : 0,
      relicBonus, explicitUrl,
    },
    removedTechIds: pruned.removedTechIds,
  };
}

function finishTransition(
  prev: SimWorkbenchState, target: ResolvedUnitOrForm, nextCiv: string,
  extra: Pick<SimAdjustments, 'switchedCiv' | 'switchedUnit'>, catalog: SimCatalogInput, ctx: SimContext,
): SimTransitionResult {
  const isReady = prev.mode === 'ready';
  const prevAge = isReady ? prev.age : DEFAULT_SIM_AGE;
  const prevCmp = isReady ? prev.cmp : '';
  const prevRelics = isReady ? prev.relics : 0;
  const { state, removedTechIds } = buildReadyState(target, nextCiv, prevAge, isReady ? prev.sel : [], prevCmp, prevRelics, true, catalog, ctx);
  const adjustments: SimAdjustments = {
    ...extra, removedTechIds,
    adjustedAge: isReady && state.age !== prevAge ? state.age : undefined,
    clearedCmp: Boolean(prevCmp && !state.cmp) || undefined,
    clearedRelics: (!state.relicBonus && prevRelics > 0) || undefined,
  };
  return { next: state, adjustments, notice: formatSimAdjustNotice(adjustments, catalog.techById) };
}

export function resolveSimWorkbenchState(search: string, memory: SimLastMemory | null, catalog: SimCatalogInput, ctx: SimContext): SimWorkbenchState {
  const parsed = parseSimWorkbenchQuery(search);
  const defaultResolved = resolveUnitOrForm(catalog.units, catalog.unitById, DEFAULT_SIM_UNIT_ID)!;

  if (!parsed.hasExplicitParams) {
    const memResolved = memory ? resolveUnitOrForm(catalog.units, catalog.unitById, memory.unitId) : null;
    if (memory && memResolved && memResolved.owner.civs.length > 0 && !hasInvalidUnitCombatData(memResolved.unit)) {
      const matched = catalogCivByRouteEn(civs, memory.civ);
      const civ = matched && memResolved.owner.civs.includes(matched.en) ? matched.en : fallbackCivForUnit(memResolved.owner);
      return buildReadyState(memResolved, civ, DEFAULT_SIM_AGE, [], '', 0, false, catalog, ctx).state;
    }
    return buildReadyState(defaultResolved, DEFAULT_SIM_CIV, DEFAULT_SIM_AGE, [], '', 0, false, catalog, ctx).state;
  }

  let resolved = defaultResolved;
  if (parsed.hasUnitParam) {
    if (parsed.unitId === null) return { mode: 'not-found', rawUnit: parsed.rawUnit ?? '', explicitUrl: true };
    const found = resolveUnitOrForm(catalog.units, catalog.unitById, parsed.unitId);
    if (!found || found.owner.civs.length === 0) return { mode: 'not-found', rawUnit: parsed.rawUnit ?? String(parsed.unitId), explicitUrl: true };
    resolved = found;
  }
  if (hasInvalidUnitCombatData(resolved.unit)) return { mode: 'invalid-data', resolved, explicitUrl: true };

  const matchedCiv = parsed.hasCivParam && parsed.rawCiv ? catalogCivByRouteEn(civs, parsed.rawCiv) : undefined;
  if (matchedCiv && !resolved.owner.civs.includes(matchedCiv.en)) {
    return { mode: 'untrainable', resolved, civ: matchedCiv.en, suggestedCiv: fallbackCivForUnit(resolved.owner), explicitUrl: true };
  }
  const civ = matchedCiv ? matchedCiv.en : fallbackCivForUnit(resolved.owner);
  const matchedCmp = parsed.cmp ? (catalogCivByRouteEn(civs, parsed.cmp)?.en ?? '') : '';
  const relicBonus = unitRelicBonus(civ, resolved.unit);
  const relics = relicBonus ? readQueryRelics(search, relicBonus.maxRelics).value : 0;
  return buildReadyState(resolved, civ, parsed.age ?? DEFAULT_SIM_AGE, parsed.techIds, matchedCmp, relics, true, catalog, ctx).state;
}

export function resolveTierSwitchTarget(current: ResolvedUnitOrForm, fam: Families, targetTier: 'base' | 'elite'): number | null {
  const base = baseUnit(current.owner, fam), elite = fam.eliteOf[base.id];
  if (!elite) return null;
  const targetOwner = targetTier === 'elite' ? elite : base;
  if (targetOwner.id === current.owner.id) return null;
  return current.isSubform && targetOwner.form ? targetOwner.form.id : targetOwner.id;
}

export function resolveFormSwitchTarget(current: ResolvedUnitOrForm, target: 'main' | 'sub'): number | null {
  if (!current.owner.form) return null;
  const targetId = target === 'sub' ? current.owner.form.id : current.owner.id;
  return targetId === current.unit.id ? null : targetId;
}

export function transitionToUnit(prev: SimWorkbenchState, targetUnitId: number, catalog: SimCatalogInput, ctx: SimContext): SimTransitionResult | null {
  const target = resolveUnitOrForm(catalog.units, catalog.unitById, targetUnitId);
  if (!target || target.owner.civs.length === 0) return null;
  if (hasInvalidUnitCombatData(target.unit)) return { next: { mode: 'invalid-data', resolved: target, explicitUrl: true }, adjustments: { removedTechIds: [] }, notice: null };
  let nextCiv: string, switchedCiv: SimAdjustments['switchedCiv'];
  if (prev.mode === 'not-found' || prev.mode === 'invalid-data') nextCiv = fallbackCivForUnit(target.owner);
  else {
    const sw = activeSwitchCivForUnit(target.owner, prev.civ);
    nextCiv = sw.civ;
    if (sw.switched) switchedCiv = { fromEn: prev.civ, toEn: sw.civ, unitZh: target.unit.zh };
  }
  return finishTransition(prev, target, nextCiv, { switchedCiv }, catalog, ctx);
}

export function transitionToCiv(prev: SimReadyState | SimUntrainableState, nextCiv: string, catalog: SimCatalogInput, ctx: SimContext): SimTransitionResult | null {
  if (!civByEn(nextCiv)) return null;
  if (!prev.resolved.owner.civs.includes(nextCiv)) {
    const pool = catalog.units.filter((u) => u.civs.length > 0 && !hasInvalidUnitCombatData(u));
    const fallback = resolveFallbackUnit(prev.resolved.owner, nextCiv, pool, catalog.unitById, { fam: catalog.fam });
    const target = fallback ? resolveUnitOrForm(catalog.units, catalog.unitById, fallback.unit.id) : null;
    if (!target) return null;
    return finishTransition(prev, target, nextCiv, {
      switchedUnit: { civEn: nextCiv, fromUnitZh: prev.resolved.owner.zh, toUnitZh: target.unit.zh, exitedSubform: prev.resolved.isSubform || undefined },
    }, catalog, ctx);
  }
  if (prev.mode === 'untrainable') {
    const { state } = buildReadyState(prev.resolved, nextCiv, DEFAULT_SIM_AGE, [], '', 0, true, catalog, ctx);
    return { next: state, adjustments: { removedTechIds: [] }, notice: null };
  }
  return finishTransition(prev, prev.resolved, nextCiv, {}, catalog, ctx);
}

export function transitionToAge(prev: SimReadyState, nextAgeRaw: number, catalog: SimCatalogInput, ctx: SimContext): SimTransitionResult {
  const { state, removedTechIds } = buildReadyState(prev.resolved, prev.civ, nextAgeRaw, prev.sel, prev.cmp, prev.relics, true, catalog, ctx);
  const adjustments: SimAdjustments = { removedTechIds };
  return { next: state, adjustments, notice: formatSimAdjustNotice(adjustments, catalog.techById) };
}

export function toggleWorkbenchTech(prev: SimReadyState, techId: number, catalog: SimCatalogInput, ctx: SimContext): SimReadyState {
  const tech = prev.selectableAll.has(techId) ? catalog.techById[techId] : undefined;
  if (!tech) return prev;
  const nextAge = prev.sel.has(techId) ? prev.age : Math.max(prev.age, militaryTechAge(prev.civ, techId, tech.age));
  const nextSel = toggleTech(techId, prev.sel, prev.avail.filter((x) => prev.selectableAll.has(x.t.id)).map((x) => x.t), catalog.techById);
  return buildReadyState(prev.resolved, prev.civ, nextAge, nextSel, prev.cmp, prev.relics, true, catalog, ctx).state;
}

export function applyWorkbenchPreset(prev: SimReadyState, scope: 'all' | 'clear' | number, catalog: SimCatalogInput, ctx: SimContext): SimReadyState {
  if (scope === 'clear') return buildReadyState(prev.resolved, prev.civ, prev.age, [], prev.cmp, prev.relics, true, catalog, ctx).state;
  const nextAge = scope === 'all' ? 4 : Math.max(prev.minAge, scope);
  const ids = scope === 'all' ? allNumeric(prev.avail) : presetUpTo(prev.avail, nextAge, prev.civ);
  presetCostTechIds(prev.costTechs, scope === 'all' ? 'all' : nextAge).forEach((id) => ids.add(id));
  return buildReadyState(prev.resolved, prev.civ, nextAge, ids, prev.cmp, prev.relics, true, catalog, ctx).state;
}
