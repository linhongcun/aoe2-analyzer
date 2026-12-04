/** 详情页「可用文明」5 态分流与折叠切片的纯领域计算（Issue 1822）。 */
import type { Civ } from './types';

export const CIV_AVAILABILITY_COLLAPSE_LIMIT = 12;

export type CivAvailabilityEntityKind = 'unit' | 'building' | 'tech';

export type CivAvailabilityState = 'empty' | 'all' | 'unique' | 'majority' | 'minority';

export type CivAvailabilitySide = 'available' | 'unavailable';

export interface CivAvailabilityMeta {
  readonly defaultTitle: string;
  readonly verb: '训练' | '建造' | '研究';
}

export const CIV_AVAILABILITY_META: Readonly<Record<CivAvailabilityEntityKind, CivAvailabilityMeta>> = {
  unit: { defaultTitle: '可用文明', verb: '训练' },
  building: { defaultTitle: '可建造文明', verb: '建造' },
  tech: { defaultTitle: '可研究文明', verb: '研究' },
};

export interface CivAvailabilityItem {
  readonly en: string;
  /** 命中总目录时为完整 Civ；未知文明字符串时为 null（只读回退芯片，不造非法链接）。 */
  readonly civ: Civ | null;
}

export interface CivAvailabilityContextStatus {
  readonly civ: Civ;
  readonly available: boolean;
}

export interface CivAvailabilityModel {
  readonly state: CivAvailabilityState;
  readonly defaultSide: CivAvailabilitySide;
  /** 动态总文明数 = allCivs.length。 */
  readonly total: number;
  /** 去重后的可用文明条目（含未知文明只读项），保留输入顺序。 */
  readonly available: readonly CivAvailabilityItem[];
  /** allCivs 中不在可用集合的文明，严格保持 allCivs 顺序。 */
  readonly unavailable: readonly CivAvailabilityItem[];
  /** 已在 allCivs 命中的可用文明数（total - unavailable.length）。 */
  readonly knownAvailableCount: number;
  /** 未知文明字符串数量（真实全量数据中为 0）。 */
  readonly unknownCount: number;
  /** 仅当 contextCiv 在 allCivs 中有效且 available.length > 1 时非空；empty/unique 恒为 null。 */
  readonly contextStatus: CivAvailabilityContextStatus | null;
}

export interface CivAvailabilitySlice {
  readonly visible: readonly CivAvailabilityItem[];
  readonly hiddenCount: number;
  readonly collapsible: boolean;
}

/** 5 态判定顺序是本契约的一部分：empty 先于 all，all 先于 unique。 */
export function classifyCivAvailability(availableCount: number, knownAvailableCount: number, unavailableCount: number, total: number): CivAvailabilityState {
  if (availableCount === 0) return 'empty';
  if (total > 0 && unavailableCount === 0) return 'all';
  if (availableCount === 1) return 'unique';
  if (total > 0 && knownAvailableCount > total / 2) return 'majority';
  return 'minority';
}

/** 归一化实体文明列表：去重、保留输入顺序、未知文明只读回退；不可用集合始终按总目录顺序生成。 */
export function resolveCivAvailability(civs: readonly string[], allCivs: readonly Civ[], contextCiv?: string): CivAvailabilityModel {
  const byEn = new Map<string, Civ>();
  for (const c of allCivs) byEn.set(c.en, c);

  const seen = new Set<string>();
  const available: CivAvailabilityItem[] = [];
  let knownAvailableCount = 0;
  let unknownCount = 0;

  for (const raw of civs) {
    if (!raw || seen.has(raw)) continue;
    seen.add(raw);
    const found = byEn.get(raw) ?? null;
    available.push({ en: raw, civ: found });
    if (found) knownAvailableCount += 1;
    else unknownCount += 1;
  }

  const unavailable: CivAvailabilityItem[] = [];
  for (const c of allCivs) {
    if (!seen.has(c.en)) unavailable.push({ en: c.en, civ: c });
  }

  const total = allCivs.length;
  const state = classifyCivAvailability(available.length, knownAvailableCount, unavailable.length, total);
  const defaultSide: CivAvailabilitySide = state === 'majority' ? 'unavailable' : 'available';

  let contextStatus: CivAvailabilityContextStatus | null = null;
  if (contextCiv && available.length > 1) {
    const resolved = byEn.get(contextCiv);
    if (resolved) contextStatus = { civ: resolved, available: seen.has(resolved.en) };
  }

  return {
    state,
    defaultSide,
    total,
    available,
    unavailable,
    knownAvailableCount,
    unknownCount,
    contextStatus,
  };
}

/** 超过统一上限才折叠；展开后 hiddenCount 归零但 collapsible 仍保留真实折叠能力。 */
export function sliceCivAvailabilityList(
  items: readonly CivAvailabilityItem[],
  expanded: boolean,
  limit = CIV_AVAILABILITY_COLLAPSE_LIMIT,
): CivAvailabilitySlice {
  const collapsible = items.length > limit;
  if (!collapsible || expanded) return { visible: items, hiddenCount: 0, collapsible };
  return { visible: items.slice(0, limit), hiddenCount: items.length - limit, collapsible: true };
}
