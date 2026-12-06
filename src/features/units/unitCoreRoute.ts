/** 单位详情页实时画像与底部模拟器共用 URL 路径的路由构造、切文明校验与交互播报助手（issue 1941）。 */
import { civByEn } from '../../data';
import { militaryTechAge } from '../../domain/availabilityAge';
import { toggleTech } from '../../domain/prereq';
import { parseUnitPath, unitPath, type SimContext } from '../../domain/simulator';
import type { Tech, Unit } from '../../domain/types';
import { sanitizeUnitSelectionForCiv, unitCoreNaturalAge } from '../../domain/unitCorePreview';
import { closeUnitSimLocation, replaceUnitCiv, stripUnitRouteToBase } from '../../domain/unitDetailView';
import type { UnitSimLocation } from './unitSimReturnProvenance';

export interface CivSwitchNotice {
  readonly unitId: number;
  readonly civ: string;
  readonly text: string;
}

const AGE_SHORT: Record<number, string> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };

function cleanParams(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
}

/** 切文明事件流：已编码路径先钳制自然时代再按新文明科技树净化科技并生成同步播报，避免 useEffect setState。 */
export function buildCivSwitchTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>,
  simCtx: SimContext | null,
  u: Unit,
  owner: Unit,
  nextCiv: string,
  techById: Record<number, Tech>,
): { pathname: string; search: string; notice: CivSwitchNotice | null } {
  const rt = parseUnitPath(loc.pathname);
  const hasEncoded = Boolean(rt && (rt.age !== undefined || rt.ids.length > 0));
  if (rt && hasEncoded && nextCiv && u.civs.includes(nextCiv) && simCtx) {
    const currentAge = rt.age ?? unitCoreNaturalAge(nextCiv, owner);
    const { nextAge, keptIds, removedTechs } = sanitizeUnitSelectionForCiv(simCtx, u, owner, nextCiv, currentAge, rt.ids, techById);
    const params = cleanParams(loc.search);
    params.delete('civ');
    params.delete('relics');
    const q = params.toString();
    const nextCivZh = civByEn(nextCiv)?.zh ?? nextCiv;
    const notice =
      removedTechs.length > 0
        ? { unitId: u.id, civ: nextCiv, text: `已切换至${nextCivZh}，移出不适用科技：${removedTechs.map((t) => t.zh).join('、')}` }
        : null;
    return { pathname: unitPath(u.id, nextCiv, nextAge, keptIds), search: q ? `?${q}` : '', notice };
  }
  const fallback = replaceUnitCiv(loc.pathname, loc.search, nextCiv);
  return { ...fallback, notice: null };
}

/** 从底部模拟器返回概览：未改路径则精确恢复原来源，改过路径或直达则保留最新路径并清除 tab=sim 与 relics。 */
export function buildCloseSimTarget(current: UnitSimLocation, source: UnitSimLocation | null): UnitSimLocation {
  if (source && current.pathname === source.pathname) return source;
  return closeUnitSimLocation(current);
}

/** 将实时画像中的 (civ, age, techIds) 以升序 ID 静默同步到 URL 路径，清除冗余 ?civ= 与 relics。 */
export function buildCoreSyncTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>,
  unitId: number,
  civ: string,
  age: number,
  techIds: Iterable<number>,
): { pathname: string; search: string } {
  const sorted = [...new Set(techIds)].sort((a, b) => a - b);
  const params = cleanParams(loc.search);
  params.delete('civ');
  params.delete('relics');
  const q = params.toString();
  return { pathname: unitPath(unitId, civ, age, sorted), search: q ? `?${q}` : '' };
}

/** 从实时画像展开底部科技模拟器：统一升序 ID 并检测是否与当前地址完全一致，防止重复推历史。 */
export function buildOpenSimPresetTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>,
  unitId: number,
  civ: string,
  age: number,
  techIds: readonly number[],
): { same: boolean; pathname: string; search: string } {
  const sorted = [...new Set(techIds)].sort((a, b) => a - b);
  const params = cleanParams(loc.search);
  params.delete('civ');
  params.delete('relics');
  params.set('tab', 'sim');
  const search = `?${params.toString()}`;
  const pathname = unitPath(unitId, civ, age, sorted);
  const cur = parseUnitPath(loc.pathname);
  const same = cur?.id === unitId && cur.civ === civ && cur.age === age && loc.search === search && cur.ids.join(',') === sorted.join(',');
  return { same, pathname, search };
}

/** 从已编码实时路径切回未编码目录基础路径。 */
export function buildCoreBaseTarget(
  loc: Pick<UnitSimLocation, 'pathname' | 'search'>,
  civ: string | null,
  isSingleCiv: boolean,
): { pathname: string; search: string } {
  return stripUnitRouteToBase(loc.pathname, loc.search, civ, isSingleCiv);
}

/** 按目标时代拆分保留与移出的高时代科技，并产出无障碍播报文案。 */
export function splitTechsForTargetAge(
  civ: string,
  ids: readonly number[],
  targetAge: number,
  techById: Record<number, Tech>,
): { kept: number[]; message: string } {
  const kept: number[] = [];
  const dropped: number[] = [];
  for (const id of ids) {
    const tech = techById[id];
    if (!tech) continue;
    if (militaryTechAge(civ, id, tech.age) <= targetAge) kept.push(id);
    else dropped.push(id);
  }
  kept.sort((a, b) => a - b);
  dropped.sort((a, b) => a - b);
  const ageLabel = AGE_SHORT[targetAge] ?? String(targetAge);
  const message =
    dropped.length > 0
      ? `已切至${ageLabel}时代，自动移出高时代科技：${dropped.map((id) => techById[id]?.zh).filter(Boolean).join('、')}`
      : `已切至${ageLabel}时代`;
  return { kept, message };
}

/** 计算单科切换后的升序选集、联动目标时代与无障碍播报文案。 */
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
  const techAge = militaryTechAge(civ, techId, t.age);
  const nextAge = wasSelected ? baseAge : Math.max(baseAge, techAge);
  const byAge = (a: Tech, b: Tech) => militaryTechAge(civ, a.id, a.age) - militaryTechAge(civ, b.id, b.age) || a.id - b.id;

  if (!wasSelected) {
    const raised = nextAge > baseAge;
    const added = sortedNext
      .filter((id) => id !== techId && !currentSel.has(id))
      .map((id) => techById[id])
      .filter((x): x is Tech => Boolean(x))
      .sort(byAge);
    const ageLabel = AGE_SHORT[nextAge] ?? String(nextAge);
    const message =
      raised && added.length > 0
        ? `已勾选「${t.zh}」，自动提升至${ageLabel}时代并补齐前置：${added.map((x) => x.zh).join('、')}`
        : raised
          ? `已勾选「${t.zh}」，自动提升至${ageLabel}时代`
          : added.length > 0
            ? `已勾选「${t.zh}」，自动补齐前置：${added.map((x) => x.zh).join('、')}`
            : `已勾选「${t.zh}」`;
    return { nextAge, sortedNext, message };
  }

  const removed = [...currentSel]
    .filter((id) => id !== techId && !nextSel.has(id))
    .map((id) => techById[id])
    .filter((x): x is Tech => Boolean(x))
    .sort(byAge);
  const message = removed.length > 0 ? `已取消「${t.zh}」，并级联取消：${removed.map((x) => x.zh).join('、')}` : `已取消「${t.zh}」`;
  return { nextAge, sortedNext, message };
}
