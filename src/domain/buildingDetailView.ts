/**
 * 建筑详情的视图口径。
 * 只决定地址、名单和入口怎么呈现；不重算施工、驻军或科技效果。
 */
import { buildingMark } from './civBuildings';
import { DEFAULT_CONSTRUCTION, encodeConstruction } from './construction';
import type { AppliedLine } from './costDiscount';
import { collapse, type Families, type FamilyEntry } from './family';
import { hasGarrisonHealing } from './garrisonHealingData';
import { norm, pyMatch } from './searchText';
import { asSearchParams } from '../shared/utils/queryCodec';
import { uniqueBy } from './shared/rankViewHelpers';
import { diffEntityCost, type CostDelta } from './simEffectiveCost';
import type { Cost, Unit } from './types';
import { UNIT_COST_RESOURCES, unitCost } from './unitCost';

export type BuildingAnchor = 'prod' | 'tech' | 'civs' | 'history';
export type BuildingSurface = 'overview' | 'sim' | 'garrison';
export type CatalogGroup = 'common' | 'unique' | 'regional';
export type CatalogMembership = 'in' | 'out' | 'unknown';
export type CatalogScope = 'civ' | 'all' | 'union';

export interface UnitRowAvailability {
  membership: CatalogMembership | null;
  noElite: boolean;
}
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

/** 未指定文明时，独特分组条目数严格超过此阈值默认收起。 */
export const CATALOG_UNIQUE_COLLAPSE_THRESHOLD = 8;

/** 只有名单里的文明算选中。缺失或无效都不回退到第一位。 */
export const buildingCiv = (civ: string | null, owners: readonly string[]): string | null => (civ && owners.includes(civ) ? civ : null);

/** 仅有文明参数时仍是概览；旧锚点回概览对应段落；非宿主的驻军地址不进入驻军工作区。 */
export function buildingSurface(tab: string | null, host: boolean): { surface: BuildingSurface; anchor: BuildingAnchor | null } {
  if (tab === 'sim' || (tab === 'garrison' && host)) return { surface: tab, anchor: null };
  if (tab === 'prod' || tab === 'tech' || tab === 'civs' || tab === 'history') return { surface: 'overview', anchor: tab };
  return { surface: 'overview', anchor: null };
}

/** 改 tab 或文明时保留其余查询，包括时代、科技和对照。null 表示删除该参数。 */
export function patchBuildingSearch(search: string, patch: Record<string, string | null>): string {
  const params = asSearchParams(search);
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** 攻击、射程、最小射程、间隔有任一项不是 0，就保留整组。四项都是 0 才算没有攻击能力。 */
export const buildingHasAttack = (stats: { atk: number; rng: number; minr: number; rof: number }): boolean =>
  stats.atk !== 0 || stats.rng !== 0 || stats.minr !== 0 || stats.rof !== 0;

/** 官方独特 / 区域只认建筑名单，不看拥有文明的数量。 */
export function buildingIdentityMark(id: number): '独特建筑' | '区域建筑' | null {
  const mark = buildingMark(id);
  return mark === 'unique' ? '独特建筑' : mark === 'regional' ? '区域建筑' : null;
}

/** 已选文明时给出完整施工方案；未选文明时不补默认文明。 */
export const buildingConstructionEntry = (buildingId: number, age: number, civ: string | null): string | null =>
  civ ? '/construction?' + encodeConstruction({ ...DEFAULT_CONSTRUCTION, buildingId, civ, age, techs: [] }) : null;

/** 已选文明且建筑具备正驻军治疗速率时，给出直达建筑详情驻军回血视角的入口（issue 2626）。 */
export const buildingHealingEntry = (buildingId: number, civ: string | null): string | null =>
  civ && hasGarrisonHealing(buildingId) ? `/building/${buildingId}?tab=garrison&gmode=heal&civ=${encodeURIComponent(civ)}` : null;

/** 先合并同名单里的精锐，再按英文名去掉重复。 */
export const productionEntries = (list: readonly Unit[], families: Families): FamilyEntry[] => uniqueBy(collapse(list, families), (row) => row.u.en);

export const catalogGroup = (type: string): CatalogGroup =>
  type === 'UniqueUnit' || type === 'UniqueTech' ? 'unique' : type === 'RegionalUnit' || type === 'RegionalTech' ? 'regional' : 'common';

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
  return inside && outside ? 'unknown' : inside ? 'in' : outside ? 'out' : 'unknown';
}

/** 普通与精锐合并单位行的五态可用性判断（不含条件训练地点）。 */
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
  if (baseIn) return { membership: 'in', noElite: !eliteIn };
  return { membership: eliteIn ? 'unknown' : 'out', noElite: false };
}

/** 本页名单的中文名、英文名和拼音。空查询匹配全部。 */
export function catalogNameMatch(item: { zh: string; en: string; py?: string; pyi?: string }, raw: string): boolean {
  const query = norm(raw);
  return !query || norm(item.zh).includes(query) || norm(item.en).includes(query) || pyMatch(item, query);
}

export const catalogQueryMatch = (items: readonly { zh: string; en: string; py?: string; pyi?: string }[], raw: string): boolean =>
  items.some((item) => catalogNameMatch(item, raw));

/** 建筑生产与研究目录视图：按 scope 切分展示行、名单未知行与别处匹配计数。 */
export function applyCatalogView<T extends CatalogViewRow>(rows: readonly T[], scope: CatalogScope): CatalogViewResult<T> {
  const total = rows.length;
  const available = scope === 'union' ? null : rows.filter((row) => row.membership === 'in').length;
  const matched = rows.filter((row) => row.match);
  if (scope !== 'civ') return { scope, available, total, shown: matched, unknown: [], otherMatches: 0 };
  return {
    scope,
    available,
    total,
    shown: matched.filter((row) => row.membership === 'in'),
    unknown: matched.filter((row) => row.membership === 'unknown'),
    otherMatches: matched.filter((row) => row.membership === 'out').length,
  };
}

/** 建筑详情文明折后价取价时代：仅接受 1-4，钳位到不低于目录时代，缺省或非法值回落目录时代。 */
export const parseBuildingDiscountAge = (catalogAge: number, rawAge: string | null): number =>
  rawAge && /^[1-4]$/.test(rawAge) ? Math.max(catalogAge, Number(rawAge)) : catalogAge;

const discountSignature = (cost: Cost, applied: readonly AppliedLine[]): string =>
  `${UNIT_COST_RESOURCES.map((r) => `${r}:${cost[r] ?? ''}`).join(',')}|${applied.map((l) => `${l.idx ?? 'x'}:${l.pct}:${l.res?.join('/') ?? 'all'}`).join(';')}`;

/** 建筑详情顶部文明被动折后造价视图：扫描 [b.age..4] 统一走 unitCost(b, civ, age, [])。 */
export function buildingDiscountView(b: { id: number; age: number; cost: Cost }, civ: string | null, rawAge: string | null): BuildingDiscountView {
  if (!civ) return { kind: 'omit' };
  const startAge = Math.max(1, Math.min(4, b.age));
  const ages: number[] = [];
  for (let age = startAge; age <= 4; age++) ages.push(age);
  const probes = new Map(ages.map((age) => [age, unitCost(b, civ, age, [])]));
  if (
    !ages.some((age) => {
      const p = probes.get(age)!.discount;
      return p.applied.length > 0 || p.unsupported.length > 0;
    })
  ) {
    return { kind: 'omit' };
  }
  const selectedAge = parseBuildingDiscountAge(startAge, rawAge);
  const variesByAge = new Set(ages.map((age) => discountSignature(probes.get(age)!.cost, probes.get(age)!.discount.applied))).size > 1;
  const active = probes.get(selectedAge) ?? probes.get(startAge)!;
  if (active.discount.unsupported.length > 0) return { kind: 'unapplied', selectedAge, ages, variesByAge };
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
