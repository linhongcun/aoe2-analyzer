/** 全局搜索：文明/单位/科技/建筑/地图/加成/页面统一索引与打分（纯函数） */
import extraPy from '../../data/game/search-py.json';
import { PAGES } from '../shared/nav/pageRegistry';
import { norm, pyMatch } from './searchText';

export { norm, pyMatch };

export interface SearchItem {
  kind: 'civ' | 'unit' | 'tech' | 'building' | 'map' | 'bonus' | 'page';
  id: string;
  zh: string;
  en: string;
  href: string;
  sub: string;
  img?: string;
  /** 额外可匹配的名称（如合并进来的精锐版），按名称计分 */
  alt?: string[];
  /** 玩家俗称（src/data/aliases.ts），排在名称前缀之后、名称包含之前 */
  aliases?: string[];
  /** 至少两字母的英文大写首字母缩写，仅整码精确匹配计 abbr 档。 */
  abbr?: string;
  /** 目录重名地图需在窄屏也紧接中文显示英文以消歧。 */
  disambiguateEn?: boolean;
  /** 护甲类别等检索关键词，排在名称、别名和拼音之后。 */
  keywords?: string[];
  /** 结果右端的精确分类标签；缺省按 kind 显示 */
  badge?: string;
  /** 文明小字（#44 完全重名单位）：结果里同名单位同时出现时才显示 */
  civNote?: string;
  /** 同分时排在其他结果之后（开局：搜单位名时不压过单位） */
  late?: boolean;
  /** issue 123 全拼（无声调，ü 写 v），构建时由 scripts/pinyin_build.mjs 生成 */
  py?: string;
  /** issue 123 每个字的首字母 */
  pyi?: string;
  /** issue 123 合并进来的精锐版等的拼音（与 alt 对应） */
  altPy?: { py?: string; pyi?: string }[];
}

/** 补全加成、页面与地图在构建期生成的拼音字段，排序与其他类型一致。 */
export function withSearchPy(it: SearchItem): SearchItem {
  if (it.kind !== 'bonus' && it.kind !== 'page' && it.kind !== 'map') return it;
  const table = extraPy as Record<string, { py: string; pyi: string }>;
  const fields = it.kind === 'page' ? (PAGES.find((page) => page.label === it.zh)?.searchPy ?? table[it.zh]) : table[it.zh];
  return fields ? { ...it, ...fields } : it;
}

/** 分档：名称完全匹配 > 名称前缀 > 英文词前缀 > 别名完全匹配 > 名称包含 > 首字母缩写精确匹配 > 别名包含 > 拼音前缀 */
export const TIER = { exact: 100, prefix: 80, word: 75, alias: 70, sub: 40, abbr: 35, aliasSub: 30, py: 20 } as const;

export function score(it: SearchItem, raw: string): number {
  const q = norm(raw);
  if (!q) return 0;
  const main = score1(it.zh, it.en, q);
  const a = (it.alt ?? []).map((x) => score1(x, x, q) - 5);
  const al = (it.aliases ?? []).map((x) => {
    const n = norm(x);
    return n === q ? TIER.alias : n.includes(q) ? TIER.aliasSub : 0;
  });
  const abbrScore = it.abbr && it.abbr.length >= 2 && norm(it.abbr) === q ? TIER.abbr : 0;
  const keyword = it.keywords?.some((x) => norm(x).includes(q)) ? 10 : 0;
  return Math.max(main, ...a, ...al, abbrScore, pyMatch(it, q) || (it.altPy ?? []).some((x) => pyMatch(x, q)) ? TIER.py : 0, keyword, 0);
}
function score1(zh: string, en: string, q: string): number {
  const z = norm(zh),
    e = norm(en);
  if (z === q || e === q) return TIER.exact;
  if (z.startsWith(q) || e.startsWith(q)) return TIER.prefix;
  if (
    en
      .toLowerCase()
      .split(/[\s-]+/)
      .some((w) => w && w.startsWith(q))
  )
    return TIER.word;
  if (z.includes(q) || e.includes(q)) return TIER.sub;
  return 0;
}
const KIND_ORDER = { page: 0, civ: 2, unit: 3, building: 4, tech: 5, map: 6, bonus: 7 } as const;
/** issue 145 E：给只靠拼音命中的结果最多预留这么多位，并提前展示 */
export const PY_RESERVE = 5;
/** issue 2057：与主结果共存时，文明与团队加成最多内联展示条数 */
export const BONUS_INLINE_LIMIT = 8;
/** 全局搜索面板内原位分批展开的固定步长。 */
export const SEARCH_EXPAND_STEP = 30;

export type SearchGroupKey = 'pages' | 'entities' | 'bonuses';
export type SearchExpandableGroupKey = Exclude<SearchGroupKey, 'bonuses'>;
export type SearchExpandExtra = Partial<Record<SearchExpandableGroupKey, number>>;

export interface SearchGroup {
  key: SearchGroupKey;
  items: SearchItem[];
  shown: number;
  total: number;
}

export interface SearchBonusMore {
  href: string;
  total: number;
  shown: number;
  query: string;
  queryFiltered: boolean;
}

export interface GroupedSearchResult {
  groups: SearchGroup[];
  bonusMore: SearchBonusMore | null;
}

/**
 * issue 554：搜索词就是「冲车」时，攻城拆建筑页预填中型冲车。
 * 单位 id 与 `units.json` 里 Capped Ram 对齐，由单测锁住；不是默认攻城锤 1258。
 */
export const SIEGE_SEARCH_RAM_UNIT_ID = 422;

function withSiegeRamHref(it: SearchItem, q: string): SearchItem {
  if (it.kind === 'page' && it.id === 'siege' && q === '冲车') return { ...it, href: `/siege?unit=${SIEGE_SEARCH_RAM_UNIT_ID}` };
  return it;
}

interface RankedItem {
  s: number;
  it: SearchItem;
}

function selectWithPyReserve(ranked: RankedItem[], limit: number): RankedItem[] {
  if (limit <= 0 || !ranked.length) return [];
  const py = ranked.filter((x) => x.s === TIER.py);
  const text = ranked.filter((x) => x.s !== TIER.py);
  // 小 limit 也保留第一条中英文命中；最多让出 5 个位置给拼音。
  const keepPy = Math.min(py.length, PY_RESERVE, limit - (text.length ? 1 : 0));
  const head = text.slice(0, limit - keepPy);
  // 仅当结果拥挤时，避免新导航页挤掉实体的拼音名额；展示仍沿用原排序。
  const candidates = ranked.length > limit && py.length > PY_RESERVE ? [...py].sort((a, b) => Number(a.it.kind === 'page') - Number(b.it.kind === 'page')) : py;
  const selected = new Set(candidates.slice(0, limit - head.length));
  const selectedPy = py.filter((x) => selected.has(x));
  // 中英文精确/名称前缀命中（至少首条）优先，随后展示最多 5 条拼音，其余保持各自原顺序。
  const firstCount = Math.max(1, head.filter((x) => x.s >= TIER.prefix).length);
  return [...head.slice(0, firstCount), ...selectedPy.slice(0, PY_RESERVE), ...head.slice(firstCount), ...selectedPy.slice(PY_RESERVE)];
}

/** 与 BonusList.tsx 的 matchQuery 保持逐项同口径：中/英文加成句、文明中文名、文明英文名。 */
function bonusMatchesBonusListQuery(it: SearchItem, trimmed: string): boolean {
  const ql = trimmed.toLowerCase();
  if (!ql) return false;
  if (it.zh.includes(ql) || it.en.toLowerCase().includes(ql)) return true;
  const sep = it.sub.indexOf(' · ');
  const civZh = sep >= 0 ? it.sub.slice(0, sep) : '';
  if (civZh && civZh.includes(ql)) return true;
  const civEn = /^\/civ\/([^/]+)\/bonus\//.exec(it.href)?.[1] ?? '';
  return Boolean(civEn && civEn.toLowerCase().includes(ql));
}

function dedupeDashboardPages(rankedPrimary: RankedItem[]): RankedItem[] {
  const anchoredParents = new Set<string>();
  for (const x of rankedPrimary) {
    if (x.it.kind !== 'page' || !x.it.href.startsWith('/dashboards/')) continue;
    const hashAt = x.it.href.indexOf('#');
    if (hashAt > 0) anchoredParents.add(x.it.href.slice(0, hashAt));
  }
  if (anchoredParents.size === 0) return rankedPrimary;
  return rankedPrimary.filter((x) => {
    if (x.it.kind !== 'page' || !x.it.href.startsWith('/dashboards/')) return true;
    if (x.it.href.includes('#') || x.s >= TIER.exact) return true;
    return !anchoredParents.has(x.it.href);
  });
}

export function searchGrouped(
  items: SearchItem[],
  raw: string,
  limit = 30,
  bonusInlineLimit = BONUS_INLINE_LIMIT,
  expandExtra: SearchExpandExtra = {},
): GroupedSearchResult {
  const trimmed = raw.trim();
  const q = norm(raw);
  if (!q || limit <= 0) return { groups: [], bonusMore: null };
  const ranked: RankedItem[] = items
    .map((it) => [score(it, q), it] as const)
    .filter(([s]) => s > 0)
    .sort(
      (a, b) => b[0] - a[0] || Number(!!a[1].late) - Number(!!b[1].late) || KIND_ORDER[a[1].kind] - KIND_ORDER[b[1].kind] || a[1].zh.length - b[1].zh.length,
    )
    .map(([s, it]) => ({ s, it: withSiegeRamHref(it, q) }));

  const rankedPrimary = dedupeDashboardPages(ranked.filter((x) => x.it.kind !== 'bonus'));
  const rankedBonuses = ranked.filter((x) => x.it.kind === 'bonus');
  const totalPages = rankedPrimary.filter((x) => x.it.kind === 'page').length;
  const totalEntities = rankedPrimary.length - totalPages;
  const totalBonuses = rankedBonuses.length;

  const selectedPrimary = selectWithPyReserve(rankedPrimary, limit);
  const selectedPages = selectedPrimary.filter((x) => x.it.kind === 'page');
  const selectedEntities = selectedPrimary.filter((x) => x.it.kind !== 'page');
  const initialSelected = new Set(selectedPrimary);
  const extraCount = (key: SearchExpandableGroupKey) => {
    const value = expandExtra[key] ?? 0;
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  };
  const extraFor = (key: SearchExpandableGroupKey, matches: (x: RankedItem) => boolean) =>
    rankedPrimary.filter((x) => matches(x) && !initialSelected.has(x)).slice(0, extraCount(key));
  const extraPages = extraFor('pages', (x) => x.it.kind === 'page');
  const extraEntities = extraFor('entities', (x) => x.it.kind !== 'page');
  const shownPages = [...selectedPages, ...extraPages];
  const shownEntities = [...selectedEntities, ...extraEntities];

  const pagesGroup: SearchGroup | null = totalPages ? { key: 'pages', items: shownPages.map((x) => x.it), shown: shownPages.length, total: totalPages } : null;
  const entitiesGroup: SearchGroup | null = totalEntities
    ? { key: 'entities', items: shownEntities.map((x) => x.it), shown: shownEntities.length, total: totalEntities }
    : null;

  const pagesMax = selectedPages.reduce((m, x) => Math.max(m, x.s), 0);
  const entitiesMax = selectedEntities.reduce((m, x) => Math.max(m, x.s), 0);
  const groups: SearchGroup[] = [];
  if (pagesGroup && entitiesGroup) {
    if (pagesMax >= entitiesMax) groups.push(pagesGroup, entitiesGroup);
    else groups.push(entitiesGroup, pagesGroup);
  } else if (pagesGroup) {
    groups.push(pagesGroup);
  } else if (entitiesGroup) {
    groups.push(entitiesGroup);
  }

  const hasPrimary = selectedPrimary.length > 0;
  const safeBonusLimit = Math.max(0, bonusInlineLimit);
  const bonusCap = hasPrimary ? Math.min(Math.max(0, limit - selectedPrimary.length), safeBonusLimit) : limit;
  const shownBonuses = bonusCap > 0 ? selectWithPyReserve(rankedBonuses, bonusCap) : [];
  let bonusMore: SearchBonusMore | null = null;
  if (totalBonuses > 0) {
    groups.push({
      key: 'bonuses',
      items: shownBonuses.map((x) => x.it),
      shown: shownBonuses.length,
      total: totalBonuses,
    });
    if (totalBonuses > shownBonuses.length) {
      const queryFiltered = rankedBonuses.some((x) => bonusMatchesBonusListQuery(x.it, trimmed));
      bonusMore = {
        href: queryFiltered ? `/bonuses?q=${encodeURIComponent(trimmed)}` : '/bonuses',
        total: totalBonuses,
        shown: shownBonuses.length,
        query: trimmed,
        queryFiltered,
      };
    }
  }
  return { groups, bonusMore };
}

export function search(items: SearchItem[], raw: string, limit = 30): SearchItem[] {
  return searchGrouped(items, raw, limit).groups.flatMap((g) => g.items);
}
