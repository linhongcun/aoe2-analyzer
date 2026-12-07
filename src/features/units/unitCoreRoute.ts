/** 单位详情页实时画像与底部模拟器共用 URL 路径的路由构造、切文明校验与交互播报助手（issue 1941）。 */
import { civByEn } from '../../data';
import { militaryTechAge } from '../../domain/availabilityAge';
import { toggleTech } from '../../domain/prereq';
import { AGE_SHORT_ZH } from '../../domain/ratings';
import { parseUnitPath, unitPath, type SimContext } from '../../domain/simulator';
import type { Tech, Unit } from '../../domain/types';
import { sanitizeUnitSelectionForCiv, unitCoreNaturalAge } from '../../domain/unitCorePreview';
import { closeUnitSimLocation, replaceUnitCiv, stripUnitRouteToBase } from '../../domain/unitDetailView';
import { asSearchParams } from '../../shared/utils/queryCodec';
import type { UnitSimLocation } from './unitSimReturnProvenance';

export interface CivSwitchNotice { readonly unitId: number; readonly civ: string; readonly text: string; }

function strippedParams(search: string): URLSearchParams {
  const params = asSearchParams(search);
  params.delete('civ');
  params.delete('relics');
  return params;
}

export function buildCivSwitchTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>, simCtx: SimContext | null, u: Unit, owner: Unit, nextCiv: string, techById: Record<number, Tech>,
): { pathname: string; search: string; notice: CivSwitchNotice | null } {
  const rt = parseUnitPath(loc.pathname);
  if (rt && (rt.age !== undefined || rt.ids.length > 0) && nextCiv && u.civs.includes(nextCiv) && simCtx) {
    const { nextAge, keptIds, removedTechs } = sanitizeUnitSelectionForCiv(simCtx, u, owner, nextCiv, rt.age ?? unitCoreNaturalAge(nextCiv, owner), rt.ids, techById);
    const q = strippedParams(loc.search).toString();
    const notice = removedTechs.length
      ? { unitId: u.id, civ: nextCiv, text: `已切换至${civByEn(nextCiv)?.zh ?? nextCiv}，移出不适用科技：${removedTechs.map((t) => t.zh).join('、')}` }
      : null;
    return { pathname: unitPath(u.id, nextCiv, nextAge, keptIds), search: q ? `?${q}` : '', notice };
  }
  return { ...replaceUnitCiv(loc.pathname, loc.search, nextCiv), notice: null };
}

export const buildCloseSimTarget = (current: UnitSimLocation, source: UnitSimLocation | null): UnitSimLocation =>
  source && current.pathname === source.pathname ? source : closeUnitSimLocation(current);

export function buildCoreSyncTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>, unitId: number, civ: string, age: number, techIds: Iterable<number>,
): { pathname: string; search: string } {
  const q = strippedParams(loc.search).toString();
  return { pathname: unitPath(unitId, civ, age, [...new Set(techIds)].sort((a, b) => a - b)), search: q ? `?${q}` : '' };
}

export function buildOpenSimPresetTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>, unitId: number, civ: string, age: number, techIds: readonly number[],
): { same: boolean; pathname: string; search: string } {
  const sorted = [...new Set(techIds)].sort((a, b) => a - b);
  const params = strippedParams(loc.search);
  params.set('tab', 'sim');
  const search = `?${params.toString()}`, pathname = unitPath(unitId, civ, age, sorted), cur = parseUnitPath(loc.pathname);
  return { same: cur?.id === unitId && cur.civ === civ && cur.age === age && loc.search === search && cur.ids.join(',') === sorted.join(','), pathname, search };
}

export const buildCoreBaseTarget = (loc: Pick<UnitSimLocation, 'pathname' | 'search'>, civ: string | null, isSingleCiv: boolean) =>
  stripUnitRouteToBase(loc.pathname, loc.search, civ, isSingleCiv);

export function splitTechsForTargetAge(civ: string, ids: readonly number[], targetAge: number, techById: Record<number, Tech>): { kept: number[]; message: string } {
  const kept: number[] = [], dropped: number[] = [];
  for (const id of ids) {
    const tech = techById[id];
    if (tech) (militaryTechAge(civ, id, tech.age) <= targetAge ? kept : dropped).push(id);
  }
  kept.sort((a, b) => a - b);
  dropped.sort((a, b) => a - b);
  const ageLabel = (AGE_SHORT_ZH as Record<number, string>)[targetAge] ?? String(targetAge);
  return {
    kept,
    message: dropped.length ? `已切至${ageLabel}时代，自动移出高时代科技：${dropped.map((id) => techById[id]?.zh).filter(Boolean).join('、')}` : `已切至${ageLabel}时代`,
  };
}

export function computeTechToggleOutcome(
  civ: string, techId: number, currentSel: ReadonlySet<number>, baseAge: number, selectableTechs: readonly Tech[], techById: Record<number, Tech>,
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
    const raised = nextAge > baseAge, added = pickTechs(sortedNext.filter((id) => id !== techId && !currentSel.has(id)));
    const ageLabel = (AGE_SHORT_ZH as Record<number, string>)[nextAge] ?? String(nextAge);
    const message =
      raised && added.length ? `已勾选「${t.zh}」，自动提升至${ageLabel}时代并补齐前置：${added.map((x) => x.zh).join('、')}`
      : raised ? `已勾选「${t.zh}」，自动提升至${ageLabel}时代`
      : added.length ? `已勾选「${t.zh}」，自动补齐前置：${added.map((x) => x.zh).join('、')}`
      : `已勾选「${t.zh}」`;
    return { nextAge, sortedNext, message };
  }
  const removed = pickTechs([...currentSel].filter((id) => id !== techId && !nextSel.has(id)));
  return { nextAge, sortedNext, message: removed.length ? `已取消「${t.zh}」，并级联取消：${removed.map((x) => x.zh).join('、')}` : `已取消「${t.zh}」` };
}
