/** 单位详情的视图与造价口径：只决定看哪一块、地址怎么留、折后价能不能出示；不重算折扣或战斗。 */
import type { CostDiscount } from './costDiscount';
import { parseUnitPath } from './simRoute';
import type { Cost } from './types';

const TYPE_ZH: Record<string, string> = { UniqueUnit: '独特单位', RegionalUnit: '区域单位', Unit: '通用单位', UnitUpgrade: '升级单位' };
const paramsOf = (search: string) => new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
const fmtSearch = (params: URLSearchParams) => {
  const q = params.toString();
  return q ? `?${q}` : '';
};

export const unitTypeLabel = (type: string | null | undefined): string | null => (type ? (TYPE_ZH[type] ?? null) : null);

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 外部/历史 `/unit/:id[/:civ[/:age[/:techs]]]?tab=sim` 原始分段无损重定向至 `/simulator?...`（issue 2619）。 */
export function buildLegacyUnitSimRedirect(pathname: string, search: string): string | null {
  const params = paramsOf(search);
  if (params.get('tab') !== 'sim') return null;
  const clean = pathname.replace(/^\/+/, '');
  const segs = clean.split('/');
  if (segs[0] !== 'unit' || !segs[1] || !/^\d+$/.test(segs[1])) return null;
  const out = new URLSearchParams();
  out.set('u', segs[1]);
  const pathCiv = segs[2] !== undefined && segs[2] !== '' ? segs[2] : null;
  const queryCiv = params.get('civ');
  const civ = pathCiv ?? (queryCiv !== null && queryCiv !== '' ? queryCiv : null);
  if (civ !== null) out.set('civ', civ);
  const pathAge = segs[3] !== undefined && segs[3] !== '' ? segs[3] : null;
  const queryAge = params.get('age');
  const age = pathAge ?? (queryAge !== null && queryAge !== '' ? queryAge : null);
  if (age !== null) out.set('age', age);
  if (segs.length >= 5) {
    out.set('techs', safeDecodeSegment(segs[4] ?? ''));
  } else if (params.has('techs')) {
    out.set('techs', params.get('techs') ?? '');
  } else {
    out.set('techs', '');
  }
  const relics = params.get('relics');
  if (relics !== null && relics !== '') out.set('relics', relics);
  return `/simulator?${out.toString().replace(/%2C/gi, ',')}`;
}

export function stripUnitRouteToBase(pathname: string, search: string, civ: string | null, isSingleCiv: boolean): { pathname: string; search: string } {
  const route = parseUnitPath(pathname);
  if (!route) return { pathname, search };
  const params = paramsOf(search);
  params.delete('relics');
  params.delete('preset');
  if (isSingleCiv || !civ) params.delete('civ');
  else params.set('civ', civ);
  return { pathname: `/unit/${route.id}`, search: fmtSearch(params) };
}

export function withUnitTab(search: string, tab: string): string {
  const params = paramsOf(search);
  params.set('tab', tab);
  return fmtSearch(params);
}

export function replaceUnitCiv(pathname: string, search: string, civ: string): { pathname: string; search: string } {
  const route = parseUnitPath(pathname);
  if (!route) return { pathname, search };
  const params = paramsOf(search);
  const prevCiv = route.civ || params.get('civ') || '';
  params.delete('preset');
  if (!civ) {
    params.delete('civ');
    params.delete('relics');
    return { pathname: `/unit/${route.id}`, search: fmtSearch(params) };
  }
  if (prevCiv !== civ) params.delete('relics');
  if (route.civ) {
    params.delete('civ');
    return { pathname: `/unit/${route.id}/${civ}${pathname.replace(/^\/?unit\/\d+\/[^/]*/, '')}`, search: fmtSearch(params) };
  }
  params.set('civ', civ);
  return { pathname: `/unit/${route.id}`, search: fmtSearch(params) };
}

export type DiscountView = { kind: 'omit' } | { kind: 'unapplied' } | { kind: 'price'; cost: Cost; applied: CostDiscount['applied'] };

export function discountView(civ: string | undefined, canTrain: boolean, quote: Pick<CostDiscount, 'cost' | 'applied' | 'unsupported'> | null): DiscountView {
  if (!civ || !canTrain || !quote) return { kind: 'omit' };
  if (quote.unsupported.length > 0) return { kind: 'unapplied' };
  return quote.applied.length ? { kind: 'price', cost: quote.cost, applied: quote.applied } : { kind: 'omit' };
}

export interface UpgradeNote {
  kind: 'fork' | 'missing';
  id: number;
  zh: string;
}

type LineUnit = { id: number; from_: number | null; type: string; zh: string };

export function upgradeNotes(line: readonly LineUnit[], units: readonly LineUnit[], avail?: (id: number) => boolean): UpgradeNote[] {
  const inLine = new Set(line.map((u) => u.id));
  const seen = new Set<number>();
  const notes: UpgradeNote[] = [];
  for (const step of line) {
    for (const child of units) {
      if (child.from_ !== step.id || inLine.has(child.id) || seen.has(child.id)) continue;
      if (avail && !avail(child.id)) {
        seen.add(child.id);
        notes.push({ kind: 'missing', id: child.id, zh: child.zh });
      } else if (!avail && child.type === 'UniqueUnit') {
        seen.add(child.id);
        notes.push({ kind: 'fork', id: child.id, zh: child.zh });
      }
    }
  }
  return notes;
}
