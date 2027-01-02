import { DLCS } from '../../../domain/dlc';
import { TYPE_ZH } from '../../../domain/ratings';
import type { CivType } from '../../../domain/types';
import type { Civ, Tech, Unit } from '../../../domain/types';
import {
  EMPTY_CIV_FILTERS,
  filterCivsByRequirements,
  readCivRequirements,
  requirementToken,
  resolveRequirements,
  type RequirementCondition,
  type RequirementContext,
  type RequirementOption,
  type RequirementRef,
} from '../../../domain/civRequirements';
import { filterCivs, type CivFilter } from './filter';

export type BrowseSort = 'az' | 'type' | 'dlc';

export interface BrowseSortOption {
  readonly value: BrowseSort;
  readonly label: string;
  readonly title: string;
  readonly banner: string;
}

export const BROWSE_SORT_OPTIONS: readonly BrowseSortOption[] = [
  { value: 'az', label: 'A–Z', title: 'A–Z：按英文名排序', banner: '' },
  { value: 'type', label: '按定位', title: '按定位：按首个类型排序', banner: '按首个类型排序' },
  { value: 'dlc', label: '按资料片', title: '按资料片：按首发顺序，从早到晚', banner: '按首发资料片从早到晚' },
];

const TYPE_SORT_ORDER: readonly CivType[] = ['cav', 'arch', 'inf', 'naval', 'monk', 'siege', 'def', 'eco'];
const TYPE_SORT_RANK = new Map<string, number>(TYPE_SORT_ORDER.map((ty, index) => [ty, index]));

/** 列表只保留名称、类型、首发版本与排序。位置评分不参与。 */
export interface BrowseFilters {
  q: string;
  ty: string;
  dlc: string;
  sort?: BrowseSort;
}

export interface BrowseResult {
  civs: Civ[];
  blocked: boolean;
  loading: boolean;
}

const SUGGESTED_ZH = ['骑士', '弩手', '长戟兵', '血统', '扳指'] as const;

export function normalizeBrowseSort(sort: string | undefined): BrowseSort {
  return sort === 'type' || sort === 'dlc' ? sort : 'az';
}

export function readBrowseSort(params: URLSearchParams): BrowseSort {
  const values = params.getAll('sort');
  if (values.length !== 1) return 'az';
  return normalizeBrowseSort(values[0]);
}

export function hasNonCanonicalSortParam(params: URLSearchParams): boolean {
  if (!params.has('sort')) return false;
  const values = params.getAll('sort');
  return values.length !== 1 || (values[0] !== 'type' && values[0] !== 'dlc');
}

export function sortCivs(list: readonly Civ[], sort: BrowseSort): Civ[] {
  const items = [...list];
  if (sort === 'type') {
    return items.sort((a, b) => {
      const rankA = TYPE_SORT_RANK.get(a.ty[0] ?? '') ?? TYPE_SORT_ORDER.length;
      const rankB = TYPE_SORT_RANK.get(b.ty[0] ?? '') ?? TYPE_SORT_ORDER.length;
      return rankA - rankB || a.en.localeCompare(b.en, 'en');
    });
  }
  if (sort === 'dlc') {
    return items.sort((a, b) => {
      const dlcA = a.dlc === null ? Number.MAX_SAFE_INTEGER : a.dlc;
      const dlcB = b.dlc === null ? Number.MAX_SAFE_INTEGER : b.dlc;
      return dlcA - dlcB || a.en.localeCompare(b.en, 'en');
    });
  }
  return items.sort((a, b) => a.en.localeCompare(b.en, 'en'));
}

export function activeDlc(dlc: string): string {
  if (dlc === '') return '';
  const index = Number(dlc);
  return Number.isInteger(index) && DLCS[index] ? String(index) : '';
}

export function normalizeBrowseFilters(filters: BrowseFilters): BrowseFilters & { sort: BrowseSort } {
  return {
    q: filters.q,
    ty: Object.hasOwn(TYPE_ZH, filters.ty) ? filters.ty : '',
    dlc: activeDlc(filters.dlc),
    sort: normalizeBrowseSort(filters.sort),
  };
}

/** 卡片上的独特单位只保留中文部分，英文对照在全角括号之后。 */
export function uniqueUnitLabel(uu: string): string {
  const zh = uu.split('（')[0]?.trim();
  return zh || uu.trim();
}

export interface UniqueUnitEntry {
  readonly name: string;
  readonly space: string;
  readonly type: string;
  readonly sep: string;
  readonly raw: string;
  readonly plain: boolean;
}

/** 两级软换行的纯文本拆分；异常输入保持原文普通流，绝不改写可见文本。 */
export function splitUniqueUnitLabel(label: string): UniqueUnitEntry[] {
  const parts = label.split(/([、，])/u);
  const entries: UniqueUnitEntry[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    const body = parts[index] ?? '';
    const sep = parts[index + 1] ?? '';
    if (!body && !sep) continue;
    const raw = `${body}${sep}`;
    const match = body.match(/^(.+?)(\s*)(\([^)]+\))$/u);
    if (!match) {
      entries.push({ name: raw, space: '', type: '', sep: '', raw, plain: true });
      continue;
    }
    const [, name = '', space = '', type = ''] = match;
    entries.push({ name, space, type, sep, raw, plain: false });
  }
  return entries;
}

/**
 * 名称、类型、首发版本与必备单位/科技取交集。
 * 位置参数不读取。条件未加载完或含无效项时不放宽为全体。
 */
export function browseCivs(
  list: readonly Civ[],
  filters: BrowseFilters,
  conditions: readonly RequirementCondition[],
  ctx: RequirementContext | null,
): BrowseResult {
  const normalized = normalizeBrowseFilters(filters);
  const legacy: CivFilter = { q: normalized.q, ty: normalized.ty, dlc: normalized.dlc };
  const base = filterCivs([...list], legacy);
  if (!conditions.length) return { civs: sortCivs(base, normalized.sort), blocked: false, loading: false };
  if (!ctx) return { civs: [], blocked: false, loading: true };
  if (resolveRequirements(conditions, ctx).some((item) => item.error)) return { civs: [], blocked: true, loading: false };
  return { civs: sortCivs(filterCivsByRequirements(base, conditions, ctx), normalized.sort), blocked: false, loading: false };
}

function preferredExact(zh: string, entities: readonly (Unit | Tech)[], kind: RequirementRef['kind']): RequirementOption | null {
  const hits = entities.filter((entity) => entity.zh === zh);
  const first = hits[0];
  if (!first) return null;
  const entity = hits.reduce((best, item) => (item.civs.length > best.civs.length ? item : best), first);
  return { ref: { kind, id: entity.id }, entity };
}

/** 未输入候选词时给出的常用单位与科技；同名记录取可用文明更多的一条。 */
export function suggestedRequirements(ctx: Pick<RequirementContext, 'units' | 'techs'>): RequirementOption[] {
  return SUGGESTED_ZH.flatMap((zh) => {
    const unit = preferredExact(zh, ctx.units, 'unit');
    if (unit) return [unit];
    const tech = preferredExact(zh, ctx.techs, 'tech');
    return tech ? [tech] : [];
  });
}

/** 地址栏只保留生效条件与非默认排序。pos/view 从列表链接删除；空项删除；无关参数保留。 */
export function writeBrowseQuery(current: URLSearchParams, filters: BrowseFilters, conditions: readonly RequirementCondition[]): URLSearchParams {
  const next = new URLSearchParams(current);
  const normalized = normalizeBrowseFilters(filters);
  next.delete('pos');
  next.delete('view');
  if (normalized.q.trim()) next.set('q', normalized.q);
  else next.delete('q');
  if (normalized.ty) next.set('ty', normalized.ty);
  else next.delete('ty');
  if (normalized.dlc) next.set('dlc', normalized.dlc);
  else next.delete('dlc');
  if (conditions.length) next.set('req', conditions.map((item) => item.token).join(',') || ',');
  else next.delete('req');
  if (normalized.sort !== 'az') next.set('sort', normalized.sort);
  else next.delete('sort');
  return next;
}

const LIST_ORIGIN_PARAM = 'civList';
const LIST_ORIGIN_MAX_LENGTH = 4096;
const LIST_FILTER_KEYS = new Set(['q', 'ty', 'dlc', 'req', 'view', 'sort']);

export function browseDetailPath(en: string, filters: BrowseFilters, conditions: readonly RequirementCondition[]): string {
  const path = `/civ/${en}`;
  const query = writeBrowseQuery(new URLSearchParams(), { ...filters, q: filters.q.trim() }, conditions).toString();
  if (!query || query.length > LIST_ORIGIN_MAX_LENGTH) return path;
  return `${path}?${new URLSearchParams({ [LIST_ORIGIN_PARAM]: query })}`;
}

export type BrowseReturn = { kind: 'absent' | 'invalid' } | { kind: 'pending'; listQuery: string } | { kind: 'filtered'; to: string; listQuery: string };

/** 只接收文明列表的筛选字段、合法排序与历史精确视图标记，回程路径始终由应用生成。 */
export function readBrowseReturn(detailParams: URLSearchParams, context: Pick<RequirementContext, 'units' | 'techs'> | null, pending: boolean): BrowseReturn {
  const values = detailParams.getAll(LIST_ORIGIN_PARAM);
  if (!values.length) return { kind: 'absent' };
  const [query] = values;
  if (values.length !== 1 || !query || query.length > LIST_ORIGIN_MAX_LENGTH || query.includes('\uFFFD')) return { kind: 'invalid' };
  try {
    decodeURIComponent(query);
  } catch {
    return { kind: 'invalid' };
  }

  const params = new URLSearchParams(query);
  for (const [key, value] of params) {
    if (!LIST_FILTER_KEYS.has(key) || !value || (key !== 'req' && params.getAll(key).length !== 1)) return { kind: 'invalid' };
  }
  const viewValues = params.getAll('view');
  if (viewValues.length > 1 || (viewValues.length === 1 && viewValues[0] !== 'globe')) return { kind: 'invalid' };
  const legacyGlobe = viewValues.length === 1;
  if (legacyGlobe) params.delete('view');
  const sortValues = params.getAll('sort');
  if (sortValues.length > 1 || (sortValues.length === 1 && sortValues[0] !== 'type' && sortValues[0] !== 'dlc')) return { kind: 'invalid' };
  const sort: BrowseSort = sortValues[0] === 'type' || sortValues[0] === 'dlc' ? sortValues[0] : 'az';
  const { filters, conditions } = readCivRequirements(params, EMPTY_CIV_FILTERS);
  if (
    (params.has('q') && !filters.q.trim()) ||
    (filters.ty && !Object.hasOwn(TYPE_ZH, filters.ty)) ||
    (filters.dlc && activeDlc(filters.dlc) !== filters.dlc) ||
    conditions.some((condition) => !condition.ref)
  ) {
    return { kind: 'invalid' };
  }
  const filterCanonical = writeBrowseQuery(new URLSearchParams(), { ...filters, sort }, conditions).toString();
  if (!filterCanonical && !legacyGlobe) return { kind: 'invalid' };
  if (conditions.length) {
    if (!context) return pending ? { kind: 'pending', listQuery: filterCanonical } : { kind: 'invalid' };
    if (resolveRequirements(conditions, context).some((condition) => condition.error)) return { kind: 'invalid' };
  }
  if (!filterCanonical) return { kind: 'absent' };
  return { kind: 'filtered', to: `/civs?${filterCanonical}`, listQuery: filterCanonical };
}

export function formatRequirementError(condition: RequirementCondition): string {
  if (!condition.ref) return '条件格式无效，请移除后重新添加。';
  return condition.ref.kind === 'unit' ? '找不到该单位，请重新选择。' : '找不到该科技，请重新选择。';
}

export const typeLabel = (ty: string) => (Object.hasOwn(TYPE_ZH, ty) ? TYPE_ZH[ty as CivType] : ty);

const DESC_COVERED_TYPE_MAP: ReadonlyMap<string, CivType> = new Map([
  ['骑兵', 'cav'],
  ['弓手', 'arch'],
  ['弓兵', 'arch'],
  ['步弓手', 'arch'],
  ['步兵', 'inf'],
  ['海军', 'naval'],
  ['僧侣', 'monk'],
  ['攻城', 'siege'],
  ['攻城武器', 'siege'],
  ['防御', 'def'],
  ['经济', 'eco'],
]);

/**
 * 解析游戏原生中文定位已涵盖的可筛选文明类型。
 * 去掉首尾空白与末尾「文明」，按「和 / 与」拆分后查确定性词典；
 * 显式不折叠「象兵 / 大象 / 骆驼 / 骑射手 / 火药 / 反制单位」等专有或跨类词。
 */
export function coveredCivTypesFromDesc(desc: string): ReadonlySet<CivType> {
  const core = desc.trim().replace(/文明$/u, '').trim();
  const covered = new Set<CivType>();
  if (!core) return covered;
  for (const part of core.split(/[和与]/u)) {
    const mapped = DESC_COVERED_TYPE_MAP.get(part.trim());
    if (mapped) covered.add(mapped);
  }
  return covered;
}

/**
 * 计算默认网格卡的补充类型标签（完整类型减去定位已涵盖集合，保留原序）。
 * 取消旧两枚盲截断；返回空数组时视图层不渲染补充标签容器。
 */
export function supplementalCivTypes(civ: Pick<Civ, 'desc' | 'ty'>): CivType[] {
  const covered = coveredCivTypesFromDesc(civ.desc);
  return civ.ty.filter((type) => !covered.has(type));
}

export function requirementKindLabel(kind: RequirementRef['kind']) {
  return kind === 'unit' ? '单位' : '科技';
}

export { requirementToken };
