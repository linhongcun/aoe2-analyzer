/**
 * 建筑详情的视图口径。
 * 只决定地址、名单和入口怎么呈现；不重算施工、驻军或科技效果。
 */
import { buildingMark } from './civBuildings';
import { DEFAULT_CONSTRUCTION, encodeConstruction } from './construction';
import type { AppliedLine } from './costDiscount';
import { collapse, type Families, type FamilyEntry } from './family';
import { hasGarrisonHealing } from './garrisonHealingData';
import { norm, pyMatch } from './search';
import { diffEntityCost, type CostDelta } from './simEffectiveCost';
import type { Cost, Unit } from './types';
import { UNIT_COST_RESOURCES, unitCost } from './unitCost';

export type BuildingAnchor = 'prod' | 'tech' | 'civs' | 'history';
export type BuildingSurface = 'overview' | 'sim' | 'garrison';

/** 只有名单里的文明算选中。缺失或无效都不回退到第一位。 */
export function buildingCiv(civ: string | null, owners: readonly string[]): string | null {
  return civ && owners.includes(civ) ? civ : null;
}

/**
 * 仅有文明参数时仍是概览。
 * 旧生产、研究、文明、历史地址回到概览对应段落。
 * 非宿主的驻军地址不进入驻军工作区。
 */
export function buildingSurface(tab: string | null, host: boolean): { surface: BuildingSurface; anchor: BuildingAnchor | null } {
  if (tab === 'sim') return { surface: 'sim', anchor: null };
  if (tab === 'garrison' && host) return { surface: 'garrison', anchor: null };
  if (tab === 'prod' || tab === 'tech' || tab === 'civs' || tab === 'history') return { surface: 'overview', anchor: tab };
  return { surface: 'overview', anchor: null };
}

/** 改 tab 或文明时保留其余查询，包括时代、科技和对照。null 表示删除该参数。 */
export function patchBuildingSearch(search: string, patch: Record<string, string | null>): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** 攻击、射程、最小射程、间隔有任一项不是 0，就保留整组。四项都是 0 才算没有攻击能力。 */
export function buildingHasAttack(stats: { atk: number; rng: number; minr: number; rof: number }): boolean {
  return stats.atk !== 0 || stats.rng !== 0 || stats.minr !== 0 || stats.rof !== 0;
}

/** 官方独特 / 区域只认建筑名单，不看拥有文明的数量。 */
export function buildingIdentityMark(id: number): '独特建筑' | '区域建筑' | null {
  const mark = buildingMark(id);
  if (mark === 'unique') return '独特建筑';
  if (mark === 'regional') return '区域建筑';
  return null;
}

/**
 * 已选文明时给出完整施工方案。时代是目录时代的预填。
 * 未选文明时不补默认文明，也不补名单第一位。
 */
export function buildingConstructionEntry(buildingId: number, age: number, civ: string | null): string | null {
  if (!civ) return null;
  return '/construction?' + encodeConstruction({ ...DEFAULT_CONSTRUCTION, buildingId, civ, age, techs: [] });
}

/**
 * 已选文明且建筑具备正驻军治疗速率时，给出直达驻军回血的交接入口。
 * 不加载 trees.json，未选文明时不补默认文明（issue 1760）。
 */
export function buildingHealingEntry(buildingId: number, civ: string | null): string | null {
  if (!civ || !hasGarrisonHealing(buildingId)) return null;
  return `/garrison-healing?${new URLSearchParams({ from: 'building', b: String(buildingId), civ })}`;
}

/** 先合并同名单里的精锐，再按英文名去掉重复。 */
export function productionEntries(list: readonly Unit[], families: Families): FamilyEntry[] {
  const seen = new Set<string>();
  const out: FamilyEntry[] = [];
  for (const row of collapse(list, families)) {
    if (seen.has(row.u.en)) continue;
    seen.add(row.u.en);
    out.push(row);
  }
  return out;
}

export type CatalogGroup = 'common' | 'unique' | 'regional';

export function catalogGroup(type: string): CatalogGroup {
  if (type === 'UniqueUnit' || type === 'UniqueTech') return 'unique';
  if (type === 'RegionalUnit' || type === 'RegionalTech') return 'regional';
  return 'common';
}

export type CatalogMembership = 'in' | 'out' | 'unknown';

/** 未选文明时不下三种判断。名单缺失，或同一行的名单互相矛盾，都是名单未知。 */
export function rowMembership(lists: readonly (readonly string[] | null | undefined)[], civ: string | null): CatalogMembership | null {
  if (!civ) return null;
  if (!lists.length) return 'unknown';
  let inside = false;
  let outside = false;
  for (const list of lists) {
    if (list == null) return 'unknown';
    if (list.includes(civ)) inside = true;
    else outside = true;
  }
  if (inside && outside) return 'unknown';
  if (inside) return 'in';
  if (outside) return 'out';
  return 'unknown';
}

/** 未指定文明时，独特分组条目数严格超过此阈值默认收起。 */
export const CATALOG_UNIQUE_COLLAPSE_THRESHOLD = 8;

export interface UnitRowAvailability {
  membership: CatalogMembership | null;
  noElite: boolean;
}

/**
 * 普通与精锐合并单位行的五态可用性判断（不含条件训练地点）。
 * 仅普通含、精锐不含时归入可用并标无精锐；仅精锐含普通不含或任一名单缺失判名单未知。
 */
export function unitRowAvailability(
  baseCivs: readonly string[] | null | undefined,
  elite: { civs?: readonly string[] | null } | undefined,
  civ: string | null,
): UnitRowAvailability {
  if (!civ) return { membership: null, noElite: false };
  if (baseCivs == null) return { membership: 'unknown', noElite: false };
  const baseIn = baseCivs.includes(civ);
  if (!elite) return { membership: baseIn ? 'in' : 'out', noElite: false };
  if (elite.civs == null) return { membership: 'unknown', noElite: false };
  const eliteIn = elite.civs.includes(civ);
  if (baseIn && eliteIn) return { membership: 'in', noElite: false };
  if (baseIn && !eliteIn) return { membership: 'in', noElite: true };
  if (!baseIn && !eliteIn) return { membership: 'out', noElite: false };
  return { membership: 'unknown', noElite: false };
}

/** 本页名单的中文名、英文名和拼音。空查询匹配全部。 */
export function catalogNameMatch(item: { zh: string; en: string; py?: string; pyi?: string }, raw: string): boolean {
  const query = norm(raw);
  if (!query) return true;
  if (norm(item.zh).includes(query) || norm(item.en).includes(query)) return true;
  return pyMatch(item, query);
}

export function catalogQueryMatch(items: readonly { zh: string; en: string; py?: string; pyi?: string }[], raw: string): boolean {
  return items.some((item) => catalogNameMatch(item, raw));
}

export type CatalogScope = 'civ' | 'all' | 'union';

export interface CatalogViewRow {
  membership: CatalogMembership | null;
  match: boolean;
}

export interface CatalogViewResult<T extends CatalogViewRow> {
  scope: CatalogScope;
  available: number | null;
  total: number;
  shown: T[];
  unknown: T[];
  otherMatches: number;
}

/**
 * 建筑生产与研究目录视图：
 * 未指定文明（union）与查看全部（all）列全部匹配行；
 * 默认已选文明态（civ）仅列确认可用匹配行，名单未知另列且不计入可用数，并统计默认态下别处匹配数。
 */
export function applyCatalogView<T extends CatalogViewRow>(rows: readonly T[], scope: CatalogScope): CatalogViewResult<T> {
  const total = rows.length;
  const available = scope === 'union' ? null : rows.filter((row) => row.membership === 'in').length;
  const matched = rows.filter((row) => row.match);
  if (scope !== 'civ') {
    return { scope, available, total, shown: matched, unknown: [], otherMatches: 0 };
  }
  const shown = matched.filter((row) => row.membership === 'in');
  const unknown = matched.filter((row) => row.membership === 'unknown');
  const otherMatches = matched.filter((row) => row.membership === 'out').length;
  return { scope, available, total, shown, unknown, otherMatches };
}

/** 建筑详情文明折后价取价时代：仅接受 1-4，钳位到不低于目录时代，缺省或非法值回落目录时代。 */
export function parseBuildingDiscountAge(catalogAge: number, rawAge: string | null): number {
  if (rawAge && /^[1-4]$/.test(rawAge)) return Math.max(catalogAge, Number(rawAge));
  return catalogAge;
}

export type BuildingDiscountView =
  | { kind: 'omit' }
  | { kind: 'unapplied'; selectedAge: number; ages: number[]; variesByAge: boolean }
  | {
      kind: 'price';
      selectedAge: number;
      ages: number[];
      variesByAge: boolean;
      base: Cost;
      cost: Cost;
      deltas: CostDelta[];
      applied: AppliedLine[];
      activeAtSelectedAge: boolean;
      firstDiscountAge: number;
    };

function discountSignature(cost: Cost, applied: readonly AppliedLine[]): string {
  const amounts = UNIT_COST_RESOURCES.map((res) => `${res}:${cost[res] ?? ''}`).join(',');
  const labels = applied.map((line) => `${line.idx ?? 'x'}:${line.pct}:${line.res?.join('/') ?? 'all'}`).join(';');
  return `${amounts}|${labels}`;
}

/**
 * 建筑详情顶部文明被动折后造价视图（issue 1297）。
 * 扫描 [b.age..4] 统一走 unitCost(b, civ, age, [])，兼顾不列颠城镇中心等高时代起效的跨时代折扣。
 */
export function buildingDiscountView(b: { id: number; age: number; cost: Cost }, civ: string | null, rawAge: string | null): BuildingDiscountView {
  if (!civ) return { kind: 'omit' };
  const startAge = Math.max(1, Math.min(4, b.age));
  const ages: number[] = [];
  for (let age = startAge; age <= 4; age++) ages.push(age);
  const probes = new Map(ages.map((age) => [age, unitCost(b, civ, age, [])]));
  const hasAnyDiscount = ages.some((age) => {
    const probe = probes.get(age)!;
    return probe.discount.applied.length > 0 || probe.discount.unsupported.length > 0;
  });
  if (!hasAnyDiscount) return { kind: 'omit' };

  const selectedAge = parseBuildingDiscountAge(startAge, rawAge);
  const signatures = new Set(ages.map((age) => discountSignature(probes.get(age)!.cost, probes.get(age)!.discount.applied)));
  const variesByAge = signatures.size > 1;
  const active = probes.get(selectedAge) ?? probes.get(startAge)!;

  if (active.discount.unsupported.length > 0) {
    return { kind: 'unapplied', selectedAge, ages, variesByAge };
  }

  const firstDiscountAge = ages.find((age) => probes.get(age)!.discount.applied.length > 0) ?? startAge;
  return {
    kind: 'price',
    selectedAge,
    ages,
    variesByAge,
    base: b.cost,
    cost: active.cost,
    deltas: diffEntityCost(b.cost, active.cost),
    applied: active.discount.applied,
    activeAtSelectedAge: active.discount.applied.length > 0,
    firstDiscountAge,
  };
}
