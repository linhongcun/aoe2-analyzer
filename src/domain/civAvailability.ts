/** 详情页「可用文明」5 态分流与折叠切片的纯领域计算。 */
import type { Civ } from './types';

export const CIV_AVAILABILITY_COLLAPSE_LIMIT = 12;
export type CivAvailabilityEntityKind = 'unit' | 'building' | 'tech';
export type CivAvailabilityState = 'empty' | 'all' | 'unique' | 'majority' | 'minority';
export type CivAvailabilitySide = 'available' | 'unavailable';
export interface CivAvailabilityMeta {
  readonly defaultTitle: string;
  readonly verb: '训练' | '建造' | '研究';
}
export interface CivAvailabilityItem {
  readonly en: string;
  readonly civ: Civ | null;
}
export interface CivAvailabilityContextStatus {
  readonly civ: Civ;
  readonly available: boolean;
}
export interface CivAvailabilityModel {
  readonly state: CivAvailabilityState;
  readonly defaultSide: CivAvailabilitySide;
  readonly total: number;
  readonly available: readonly CivAvailabilityItem[];
  readonly unavailable: readonly CivAvailabilityItem[];
  readonly knownAvailableCount: number;
  readonly unknownCount: number;
  readonly contextStatus: CivAvailabilityContextStatus | null;
}
export interface CivAvailabilitySlice {
  readonly visible: readonly CivAvailabilityItem[];
  readonly hiddenCount: number;
  readonly collapsible: boolean;
}

export const CIV_AVAILABILITY_META: Readonly<Record<CivAvailabilityEntityKind, CivAvailabilityMeta>> = {
  unit: { defaultTitle: '可用文明', verb: '训练' },
  building: { defaultTitle: '可建造文明', verb: '建造' },
  tech: { defaultTitle: '可研究文明', verb: '研究' },
};

export function classifyCivAvailability(availableCount: number, knownAvailableCount: number, unavailableCount: number, total: number): CivAvailabilityState {
  if (availableCount === 0) return 'empty';
  if (total > 0 && unavailableCount === 0) return 'all';
  if (availableCount === 1) return 'unique';
  return total > 0 && knownAvailableCount > total / 2 ? 'majority' : 'minority';
}

export function resolveCivAvailability(civs: readonly string[], allCivs: readonly Civ[], contextCiv?: string): CivAvailabilityModel {
  const byEn = new Map(allCivs.map((c) => [c.en, c]));
  const seen = new Set<string>(),
    available: CivAvailabilityItem[] = [];
  let knownAvailableCount = 0,
    unknownCount = 0;

  for (const raw of civs) {
    if (!raw || seen.has(raw)) continue;
    seen.add(raw);
    const found = byEn.get(raw) ?? null;
    available.push({ en: raw, civ: found });
    if (found) knownAvailableCount += 1;
    else unknownCount += 1;
  }

  const unavailable: CivAvailabilityItem[] = allCivs.filter((c) => !seen.has(c.en)).map((c) => ({ en: c.en, civ: c }));
  const total = allCivs.length;
  const state = classifyCivAvailability(available.length, knownAvailableCount, unavailable.length, total);
  const resolvedCtx = contextCiv && available.length > 1 ? byEn.get(contextCiv) : undefined;

  return {
    state,
    defaultSide: state === 'majority' ? 'unavailable' : 'available',
    total,
    available,
    unavailable,
    knownAvailableCount,
    unknownCount,
    contextStatus: resolvedCtx ? { civ: resolvedCtx, available: seen.has(resolvedCtx.en) } : null,
  };
}

export function sliceCivAvailabilityList(
  items: readonly CivAvailabilityItem[],
  expanded: boolean,
  limit = CIV_AVAILABILITY_COLLAPSE_LIMIT,
): CivAvailabilitySlice {
  const collapsible = items.length > limit;
  return !collapsible || expanded
    ? { visible: items, hiddenCount: 0, collapsible }
    : { visible: items.slice(0, limit), hiddenCount: items.length - limit, collapsible: true };
}
