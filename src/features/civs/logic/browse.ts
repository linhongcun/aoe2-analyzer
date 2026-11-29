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

/** 列表只保留名称、类型、首发版本。位置评分不参与。 */
export interface BrowseFilters {
  q: string;
  ty: string;
  dlc: string;
}

export type CivBrowseView = 'list' | 'globe';

/** 仅精确单值 view=globe 进入地球视图；重复或任意其他值静默回退列表视图。 */
export function readBrowseView(params: URLSearchParams): CivBrowseView {
  const values = params.getAll('view');
  return values.length === 1 && values[0] === 'globe' ? 'globe' : 'list';
}

export function writeBrowseView(current: URLSearchParams, view: CivBrowseView): URLSearchParams {
  const next = new URLSearchParams(current);
  if (view === 'globe') next.set('view', 'globe');
  else next.delete('view');
  return next;
}

export interface BrowseResult {
  civs: Civ[];
  blocked: boolean;
  loading: boolean;
}

const SUGGESTED_ZH = ['骑士', '弩手', '长戟兵', '血统', '扳指'] as const;

export function activeDlc(dlc: string): string {
  if (dlc === '') return '';
  const index = Number(dlc);
  return Number.isInteger(index) && DLCS[index] ? String(index) : '';
}

export function normalizeBrowseFilters(filters: BrowseFilters): BrowseFilters {
  return {
    q: filters.q,
    ty: filters.ty in TYPE_ZH ? filters.ty : '',
    dlc: activeDlc(filters.dlc),
  };
}

/** 卡片上的独特单位只保留中文部分，英文对照在全角括号之后。 */
export function uniqueUnitLabel(uu: string): string {
  const zh = uu.split('（')[0]?.trim();
  return zh || uu.trim();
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
  const legacy: CivFilter = { ...normalized, pos: '' };
  const base = filterCivs([...list], legacy);
  if (!conditions.length) return { civs: base, blocked: false, loading: false };
  if (!ctx) return { civs: [], blocked: false, loading: true };
  if (resolveRequirements(conditions, ctx).some((item) => item.error)) return { civs: [], blocked: true, loading: false };
  return { civs: filterCivsByRequirements(base, conditions, ctx), blocked: false, loading: false };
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

/** 地址栏只保留生效条件。pos 从列表链接删除；空项删除；无关参数保留。 */
export function writeBrowseQuery(current: URLSearchParams, filters: BrowseFilters, conditions: readonly RequirementCondition[]): URLSearchParams {
  const next = new URLSearchParams(current);
  const normalized = normalizeBrowseFilters(filters);
  next.delete('pos');
  if (normalized.q.trim()) next.set('q', normalized.q);
  else next.delete('q');
  if (normalized.ty) next.set('ty', normalized.ty);
  else next.delete('ty');
  if (normalized.dlc) next.set('dlc', normalized.dlc);
  else next.delete('dlc');
  if (conditions.length) next.set('req', conditions.map((item) => item.token).join(',') || ',');
  else next.delete('req');
  return next;
}

const LIST_ORIGIN_PARAM = 'civList';
const LIST_ORIGIN_MAX_LENGTH = 4096;
const LIST_FILTER_KEYS = new Set(['q', 'ty', 'dlc', 'req', 'view']);

export function browseDetailPath(en: string, filters: BrowseFilters, conditions: readonly RequirementCondition[], view: CivBrowseView = 'list'): string {
  const path = `/civ/${en}`;
  const seed = view === 'globe' ? new URLSearchParams({ view: 'globe' }) : new URLSearchParams();
  const query = writeBrowseQuery(seed, { ...filters, q: filters.q.trim() }, conditions).toString();
  if (!query || query.length > LIST_ORIGIN_MAX_LENGTH) return path;
  return `${path}?${new URLSearchParams({ [LIST_ORIGIN_PARAM]: query })}`;
}

export type BrowseReturn = { kind: 'absent' | 'invalid' | 'pending' } | { kind: 'filtered' | 'globe' | 'globe-filtered'; to: string };

/** 只接收文明列表的筛选字段与精确地球视图标记，回程路径始终由应用生成。 */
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
  const viewRaw = params.get('view');
  if (viewRaw !== null && viewRaw !== 'globe') return { kind: 'invalid' };
  const { filters, conditions } = readCivRequirements(params, EMPTY_CIV_FILTERS);
  if (
    (params.has('q') && !filters.q.trim()) ||
    (filters.ty && !Object.hasOwn(TYPE_ZH, filters.ty)) ||
    (filters.dlc && activeDlc(filters.dlc) !== filters.dlc) ||
    conditions.some((condition) => !condition.ref)
  ) {
    return { kind: 'invalid' };
  }
  const filterCanonical = writeBrowseQuery(new URLSearchParams(), filters, conditions).toString();
  if (!filterCanonical && viewRaw !== 'globe') return { kind: 'invalid' };
  if (conditions.length) {
    if (!context) return { kind: pending ? 'pending' : 'invalid' };
    if (resolveRequirements(conditions, context).some((condition) => condition.error)) return { kind: 'invalid' };
  }
  if (viewRaw === 'globe') {
    return filterCanonical ? { kind: 'globe-filtered', to: `/civs?view=globe&${filterCanonical}` } : { kind: 'globe', to: '/civs?view=globe' };
  }
  return { kind: 'filtered', to: `/civs?${filterCanonical}` };
}

export const typeLabel = (ty: string) => (ty in TYPE_ZH ? TYPE_ZH[ty as CivType] : ty);

export function requirementKindLabel(kind: RequirementRef['kind']) {
  return kind === 'unit' ? '单位' : '科技';
}

export { requirementToken };
