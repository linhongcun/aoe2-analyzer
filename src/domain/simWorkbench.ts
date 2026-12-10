/**
 * Issue 1912：独立科技模拟器工作台（#/simulator）纯领域状态机。
 * 零 React / UI 依赖、零静态导入 src/data/core.ts（守住 CORE_ISOLATED 与 domain-upward）。
 */
import { civByEn, civs } from '../data';
import { EARLY_UNIT_AGES, militaryTechAge } from './availabilityAge';
import { catalogCivByRouteEn } from './civRoute';
import { resolveFallbackUnit } from './civUnitFallback';
import { unitRelicBonus, type CivRelicBonus } from './effects';
import { baseUnit, type Families } from './family';
import { prereqChain, toggleTech } from './prereq';
import { AGE_ZH } from './ratings';
import { readQueryRelics } from './relicParams';
import { applicableSimCostTechs, mergeSimCostTechs, presetCostTechIds, type SimCostTech } from './simEffectiveCost';
import { allNumeric, presetUpTo, simTechs, type SimContext, type SimTech } from './simulator';
import {
  clearLastSimMemory,
  encodeSimWorkbenchQuery,
  parseSimWorkbenchQuery,
  readLastSimMemory,
  SIM_LAST_STORAGE_KEY,
  SIM_LAST_STORAGE_VERSION,
  writeLastSimMemory,
  type ParsedSimWorkbenchQuery,
  type SimLastMemory,
  type StorageLike,
} from './simWorkbenchCodec';
import type { Tech, Unit } from './types';
import { resolveUnitOrForm, type ResolvedUnitOrForm } from './unitForm';

export {
  clearLastSimMemory,
  encodeSimWorkbenchQuery,
  parseSimWorkbenchQuery,
  readLastSimMemory,
  SIM_LAST_STORAGE_KEY,
  SIM_LAST_STORAGE_VERSION,
  writeLastSimMemory,
  type ParsedSimWorkbenchQuery,
  type SimLastMemory,
  type StorageLike,
};

export const DEFAULT_SIM_UNIT_ID = 38;
export const DEFAULT_SIM_CIV = 'Franks';
export const DEFAULT_SIM_AGE = 4;
export const SIM_RESET_NOTICE = '已重置为默认示例：骑士 · 法兰克 · 帝王时代。';

const UNKNOWN_CLASS_RE = /^类别\d+$/u;

export interface SimCatalogInput {
  units: readonly Unit[];
  unitById: Record<number, Unit>;
  techById: Record<number, Tech>;
  fam: Families;
}

export interface SimReadyState {
  mode: 'ready';
  resolved: ResolvedUnitOrForm;
  civ: string;
  age: number;
  minAge: number;
  sel: ReadonlySet<number>;
  avail: SimTech[];
  costTechs: SimCostTech[];
  selectableAll: ReadonlySet<number>;
  okTechIds: ReadonlySet<number>;
  cmp: string;
  relics: number;
  relicBonus: CivRelicBonus | null;
  explicitUrl: boolean;
}

export interface SimUntrainableState {
  mode: 'untrainable';
  resolved: ResolvedUnitOrForm;
  civ: string;
  suggestedCiv: string;
  explicitUrl: true;
}

export interface SimNotFoundState {
  mode: 'not-found';
  rawUnit: string;
  explicitUrl: true;
}

export interface SimInvalidDataState {
  mode: 'invalid-data';
  resolved: ResolvedUnitOrForm;
  explicitUrl: true;
}

export type SimWorkbenchState = SimReadyState | SimUntrainableState | SimNotFoundState | SimInvalidDataState;

export interface SimAdjustments {
  switchedCiv?: { fromEn: string; toEn: string; unitZh: string };
  switchedUnit?: { civEn: string; fromUnitZh: string; toUnitZh: string; exitedSubform?: boolean };
  removedTechIds: number[];
  adjustedAge?: number;
  clearedCmp?: boolean;
  clearedRelics?: boolean;
}

export interface SimTransitionResult {
  next: SimReadyState | SimInvalidDataState;
  adjustments: SimAdjustments;
  notice: string | null;
}

function isCombatPairListValid(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const item of value as unknown[]) {
    if (!Array.isArray(item) || item.length !== 2) return false;
    const [category, amount] = item;
    if (typeof category !== 'string' || !category || category.trim() !== category || UNKNOWN_CLASS_RE.test(category)) return false;
    if (seen.has(category)) return false;
    seen.add(category);
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return false;
  }
  return true;
}

/** 与 unitDetailSafety.ts 对 atks / armc / arms 的检查口径逐项等价，零跨 feature 导入。 */
export function hasInvalidUnitCombatData(unit: Unit): boolean {
  const raw = unit as unknown as Record<string, unknown>;
  return !isCombatPairListValid(raw.atks) || !isCombatPairListValid(raw.armc) || !isCombatPairListValid(raw.arms);
}

/** 坏记忆 / 缺 civ / 不可训练恢复按钮的文明回退：优先法兰克，否则目标首个可用文明。 */
export function fallbackCivForUnit(owner: Pick<Unit, 'civs'>): string {
  return owner.civs.includes(DEFAULT_SIM_CIV) ? DEFAULT_SIM_CIV : owner.civs[0]!;
}

/** 页内主动切单位 / 切档位的文明选择：保留当前文明，否则切至目标首个可用文明。 */
export function activeSwitchCivForUnit(owner: Pick<Unit, 'civs'>, currentCiv: string): { civ: string; switched: boolean } {
  if (owner.civs.includes(currentCiv)) return { civ: currentCiv, switched: false };
  return { civ: owner.civs[0]!, switched: true };
}

/** 与 useSimState / Simulator 同源的最低模拟时代（仅读 EARLY_UNIT_AGES，不混入展示时代投影）。 */
export function minUnitSimAge(unit: Unit, civ: string): number {
  const ownerId = unit.formOrigin?.ownerId ?? unit.id;
  return (Object.hasOwn(EARLY_UNIT_AGES, civ) ? EARLY_UNIT_AGES[civ]?.[ownerId] : undefined) ?? unit.age;
}

export function pruneTechsForTarget(ctx: SimContext, unit: Unit, civ: string, age: number, prevSel: Iterable<number>, techById: Record<number, Tech>) {
  const costTechs = unit.formOrigin ? [] : applicableSimCostTechs(ctx, unit, civ);
  const costTechIds = new Set(costTechs.map((item) => item.tech.id));
  const avail = mergeSimCostTechs(simTechs(ctx, unit, civ), costTechs);
  const selectableAll = new Set(avail.filter((x) => x.ef || costTechIds.has(x.t.id)).map((x) => x.t.id));
  const okTechIds = new Set(avail.filter((x) => selectableAll.has(x.t.id) && militaryTechAge(civ, x.t.id, x.t.age) <= age).map((x) => x.t.id));
  const prevList = [...new Set(prevSel)];
  const kept = new Set<number>();
  for (const id of prevList) {
    if (okTechIds.has(id)) kept.add(id);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...kept]) {
      const t = techById[id];
      if (!t || prereqChain(t, techById).some((p) => selectableAll.has(p.id) && !kept.has(p.id))) {
        kept.delete(id);
        changed = true;
      }
    }
  }
  const removedTechIds = prevList.filter((id) => !kept.has(id));
  return { kept, removedTechIds, avail, costTechs, selectableAll, okTechIds };
}

export function formatSimAdjustNotice(adj: SimAdjustments, techById: Record<number, Tech>): string | null {
  const parts: string[] = [];
  if (adj.switchedCiv) {
    const fromZh = civByEn(adj.switchedCiv.fromEn)?.zh ?? adj.switchedCiv.fromEn;
    const toZh = civByEn(adj.switchedCiv.toEn)?.zh ?? adj.switchedCiv.toEn;
    parts.push(`${fromZh}无法训练${adj.switchedCiv.unitZh}，已自动切换为${toZh}`);
  }
  if (adj.switchedUnit) {
    const civZh = civByEn(adj.switchedUnit.civEn)?.zh ?? adj.switchedUnit.civEn;
    const action = adj.switchedUnit.exitedSubform ? '已退出子形态并自动切换为' : '已自动切换为';
    parts.push(`${civZh}无法训练${adj.switchedUnit.fromUnitZh}，${action}${adj.switchedUnit.toUnitZh}（可在单位选择器改选其他兵种）`);
  }
  if (adj.removedTechIds.length > 0) {
    const names = adj.removedTechIds.map((id) => techById[id]?.zh ?? String(id));
    const listText = names.length > 3 ? `${names.slice(0, 3).join('、')} 等` : names.join('、');
    parts.push(`已取消 ${names.length} 项不适用的科技：${listText}`);
  }
  if (adj.adjustedAge !== undefined) {
    parts.push(`时代已调整为${AGE_ZH[adj.adjustedAge] ?? String(adj.adjustedAge)}`);
  }
  if (adj.clearedCmp) parts.push('对照文明已恢复为“不对比”');
  if (adj.clearedRelics) parts.push('圣物数已清零');
  return parts.length ? `${parts.join('；')}。` : null;
}

export function encodeReadyStateQuery(state: SimReadyState): string {
  return encodeSimWorkbenchQuery({
    unitId: state.resolved.unit.id,
    civ: state.civ,
    age: state.age,
    techIds: state.sel,
    cmp: state.cmp,
    relics: state.relics,
    hasRelicBonus: Boolean(state.relicBonus),
  });
}

function buildReadyState(
  resolved: ResolvedUnitOrForm,
  civ: string,
  age: number,
  selIds: Iterable<number>,
  cmp: string,
  relics: number,
  explicitUrl: boolean,
  catalog: SimCatalogInput,
  ctx: SimContext,
): { state: SimReadyState; removedTechIds: number[] } {
  const minAge = minUnitSimAge(resolved.unit, civ);
  const clampedAge = Math.max(minAge, Math.min(4, age));
  const pruned = pruneTechsForTarget(ctx, resolved.unit, civ, clampedAge, selIds, catalog.techById);
  const relicBonus = unitRelicBonus(civ, resolved.unit);
  const clampedRelics = relicBonus ? Math.max(0, Math.min(relicBonus.maxRelics, Math.floor(relics))) : 0;
  const safeCmp = cmp && resolved.owner.civs.includes(cmp) && cmp !== civ ? cmp : '';
  return {
    state: {
      mode: 'ready',
      resolved,
      civ,
      age: clampedAge,
      minAge,
      sel: pruned.kept,
      avail: pruned.avail,
      costTechs: pruned.costTechs,
      selectableAll: pruned.selectableAll,
      okTechIds: pruned.okTechIds,
      cmp: safeCmp,
      relics: clampedRelics,
      relicBonus,
      explicitUrl,
    },
    removedTechIds: pruned.removedTechIds,
  };
}

export function resolveSimWorkbenchState(search: string, memory: SimLastMemory | null, catalog: SimCatalogInput, ctx: SimContext): SimWorkbenchState {
  const parsed = parseSimWorkbenchQuery(search);
  const defaultResolved = resolveUnitOrForm(catalog.units, catalog.unitById, DEFAULT_SIM_UNIT_ID)!;

  if (!parsed.hasExplicitParams) {
    if (memory) {
      const memResolved = resolveUnitOrForm(catalog.units, catalog.unitById, memory.unitId);
      if (memResolved && memResolved.owner.civs.length > 0 && !hasInvalidUnitCombatData(memResolved.unit)) {
        const matchedMemCiv = catalogCivByRouteEn(civs, memory.civ);
        const civ = matchedMemCiv && memResolved.owner.civs.includes(matchedMemCiv.en) ? matchedMemCiv.en : fallbackCivForUnit(memResolved.owner);
        return buildReadyState(memResolved, civ, DEFAULT_SIM_AGE, [], '', 0, false, catalog, ctx).state;
      }
    }
    return buildReadyState(defaultResolved, DEFAULT_SIM_CIV, DEFAULT_SIM_AGE, [], '', 0, false, catalog, ctx).state;
  }

  let resolved: ResolvedUnitOrForm;
  if (parsed.hasUnitParam) {
    if (parsed.unitId === null) return { mode: 'not-found', rawUnit: parsed.rawUnit ?? '', explicitUrl: true };
    const found = resolveUnitOrForm(catalog.units, catalog.unitById, parsed.unitId);
    if (!found || found.owner.civs.length === 0) return { mode: 'not-found', rawUnit: parsed.rawUnit ?? String(parsed.unitId), explicitUrl: true };
    resolved = found;
  } else {
    resolved = defaultResolved;
  }

  if (hasInvalidUnitCombatData(resolved.unit)) return { mode: 'invalid-data', resolved, explicitUrl: true };

  let civ: string;
  if (parsed.hasCivParam && parsed.rawCiv) {
    const matched = catalogCivByRouteEn(civs, parsed.rawCiv);
    if (matched) {
      if (!resolved.owner.civs.includes(matched.en)) {
        return { mode: 'untrainable', resolved, civ: matched.en, suggestedCiv: fallbackCivForUnit(resolved.owner), explicitUrl: true };
      }
      civ = matched.en;
    } else {
      civ = fallbackCivForUnit(resolved.owner);
    }
  } else {
    civ = fallbackCivForUnit(resolved.owner);
  }

  const matchedCmp = parsed.cmp ? (catalogCivByRouteEn(civs, parsed.cmp)?.en ?? '') : '';
  const relicBonus = unitRelicBonus(civ, resolved.unit);
  const relics = relicBonus ? readQueryRelics(search, relicBonus.maxRelics).value : 0;
  return buildReadyState(resolved, civ, parsed.age ?? DEFAULT_SIM_AGE, parsed.techIds, matchedCmp, relics, true, catalog, ctx).state;
}

export function resolveTierSwitchTarget(current: ResolvedUnitOrForm, fam: Families, targetTier: 'base' | 'elite'): number | null {
  const base = baseUnit(current.owner, fam);
  const elite = fam.eliteOf[base.id];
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
  if (hasInvalidUnitCombatData(target.unit)) {
    return { next: { mode: 'invalid-data', resolved: target, explicitUrl: true }, adjustments: { removedTechIds: [] }, notice: null };
  }

  let nextCiv: string;
  let switchedCiv: SimAdjustments['switchedCiv'];
  if (prev.mode === 'not-found' || prev.mode === 'invalid-data') {
    nextCiv = fallbackCivForUnit(target.owner);
  } else {
    const sw = activeSwitchCivForUnit(target.owner, prev.civ);
    nextCiv = sw.civ;
    if (sw.switched) switchedCiv = { fromEn: prev.civ, toEn: sw.civ, unitZh: target.unit.zh };
  }

  const prevAge = prev.mode === 'ready' ? prev.age : DEFAULT_SIM_AGE;
  const prevSel = prev.mode === 'ready' ? prev.sel : [];
  const prevCmp = prev.mode === 'ready' ? prev.cmp : '';
  const prevRelics = prev.mode === 'ready' ? prev.relics : 0;

  const { state, removedTechIds } = buildReadyState(target, nextCiv, prevAge, prevSel, prevCmp, prevRelics, true, catalog, ctx);
  const adjustments: SimAdjustments = {
    switchedCiv,
    removedTechIds,
    adjustedAge: prev.mode === 'ready' && state.age !== prevAge ? state.age : undefined,
    clearedCmp: Boolean(prevCmp && !state.cmp) || undefined,
    clearedRelics: (!state.relicBonus && prevRelics > 0) || undefined,
  };
  return { next: state, adjustments, notice: formatSimAdjustNotice(adjustments, catalog.techById) };
}

export function transitionToCiv(
  prev: SimReadyState | SimUntrainableState,
  nextCiv: string,
  catalog: SimCatalogInput,
  ctx: SimContext,
): SimTransitionResult | null {
  if (!civByEn(nextCiv)) return null;
  if (!prev.resolved.owner.civs.includes(nextCiv)) {
    const pool = catalog.units.filter((u) => u.civs.length > 0 && !hasInvalidUnitCombatData(u));
    const fallback = resolveFallbackUnit(prev.resolved.owner, nextCiv, pool, catalog.unitById, { fam: catalog.fam });
    if (!fallback) return null;
    const targetResolved = resolveUnitOrForm(catalog.units, catalog.unitById, fallback.unit.id);
    if (!targetResolved) return null;
    const prevAge = prev.mode === 'ready' ? prev.age : DEFAULT_SIM_AGE;
    const prevSel = prev.mode === 'ready' ? prev.sel : [];
    const prevCmp = prev.mode === 'ready' ? prev.cmp : '';
    const prevRelics = prev.mode === 'ready' ? prev.relics : 0;
    const { state, removedTechIds } = buildReadyState(targetResolved, nextCiv, prevAge, prevSel, prevCmp, prevRelics, true, catalog, ctx);
    const adjustments: SimAdjustments = {
      switchedUnit: {
        civEn: nextCiv,
        fromUnitZh: prev.resolved.owner.zh,
        toUnitZh: targetResolved.unit.zh,
        exitedSubform: prev.resolved.isSubform || undefined,
      },
      removedTechIds,
      adjustedAge: prev.mode === 'ready' && state.age !== prevAge ? state.age : undefined,
      clearedCmp: Boolean(prevCmp && !state.cmp) || undefined,
      clearedRelics: (!state.relicBonus && prevRelics > 0) || undefined,
    };
    return { next: state, adjustments, notice: formatSimAdjustNotice(adjustments, catalog.techById) };
  }
  if (prev.mode === 'untrainable') {
    const { state } = buildReadyState(prev.resolved, nextCiv, DEFAULT_SIM_AGE, [], '', 0, true, catalog, ctx);
    return { next: state, adjustments: { removedTechIds: [] }, notice: null };
  }
  const { state, removedTechIds } = buildReadyState(prev.resolved, nextCiv, prev.age, prev.sel, prev.cmp, prev.relics, true, catalog, ctx);
  const adjustments: SimAdjustments = {
    removedTechIds,
    adjustedAge: state.age !== prev.age ? state.age : undefined,
    clearedCmp: Boolean(prev.cmp && !state.cmp) || undefined,
    clearedRelics: (!state.relicBonus && prev.relics > 0) || undefined,
  };
  return { next: state, adjustments, notice: formatSimAdjustNotice(adjustments, catalog.techById) };
}

export function transitionToAge(prev: SimReadyState, nextAgeRaw: number, catalog: SimCatalogInput, ctx: SimContext): SimTransitionResult {
  const { state, removedTechIds } = buildReadyState(prev.resolved, prev.civ, nextAgeRaw, prev.sel, prev.cmp, prev.relics, true, catalog, ctx);
  const adjustments: SimAdjustments = { removedTechIds };
  return { next: state, adjustments, notice: formatSimAdjustNotice(adjustments, catalog.techById) };
}

export function toggleWorkbenchTech(prev: SimReadyState, techId: number, catalog: SimCatalogInput, ctx: SimContext): SimReadyState {
  if (!prev.selectableAll.has(techId)) return prev;
  const tech = catalog.techById[techId];
  if (!tech) return prev;
  const nextAge = prev.sel.has(techId) ? prev.age : Math.max(prev.age, militaryTechAge(prev.civ, techId, tech.age));
  const selectableTechs = prev.avail.filter((x) => prev.selectableAll.has(x.t.id)).map((x) => x.t);
  const nextSel = toggleTech(techId, prev.sel, selectableTechs, catalog.techById);
  return buildReadyState(prev.resolved, prev.civ, nextAge, nextSel, prev.cmp, prev.relics, true, catalog, ctx).state;
}

export function applyWorkbenchPreset(prev: SimReadyState, scope: 'all' | 'clear' | number, catalog: SimCatalogInput, ctx: SimContext): SimReadyState {
  if (scope === 'clear') return buildReadyState(prev.resolved, prev.civ, prev.age, [], prev.cmp, prev.relics, true, catalog, ctx).state;
  const nextAge = scope === 'all' ? 4 : Math.max(prev.minAge, scope);
  const ids = scope === 'all' ? allNumeric(prev.avail) : presetUpTo(prev.avail, nextAge, prev.civ);
  presetCostTechIds(prev.costTechs, scope === 'all' ? 'all' : nextAge).forEach((id) => ids.add(id));
  return buildReadyState(prev.resolved, prev.civ, nextAge, ids, prev.cmp, prev.relics, true, catalog, ctx).state;
}
