/** 全局搜索：文明/单位/科技/建筑/加成/页面统一索引与打分（纯函数） */
import extraPy from '../../data/game/search-py.json';
import { PAGES } from '../shared/nav/pageRegistry';

export interface SearchItem {
  kind: 'civ' | 'unit' | 'tech' | 'building' | 'bonus' | 'page' | 'term' | 'build' | 'patch';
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
  /** 护甲类别等检索关键词，排在名称、别名和拼音之后。 */
  keywords?: string[];
  /** 结果右端的精确分类标签；缺省按 kind 显示 */
  badge?: string;
  /** 展示标题与匹配标题分离；不参与评分 */
  displayZh?: string;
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

/** 归一化：不分大小写、忽略所有空白（「Fast Castle」=「fastcastle」） */
export const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** issue 162 加成和页面共用构建时生成的拼音，排序与其他类型一致。 */
export function withSearchPy(it: SearchItem): SearchItem {
  if (!['bonus', 'page', 'term'].includes(it.kind) || it.id.startsWith('bo-')) return it;
  const table = extraPy as Record<string, { py: string; pyi: string }>;
  const lookup = (name: string) => PAGES.find((page) => page.label === name)?.searchPy ?? table[name];
  const fields = lookup(it.zh);
  const keyOf = (value: { py?: string; pyi?: string }) => `${value.py ?? ''}\n${value.pyi ?? ''}`;
  const seen = new Set([fields, ...(it.altPy ?? [])].filter((value) => value && (value.py || value.pyi)).map((value) => keyOf(value!)));
  const aliasPy = [...(it.altPy ?? [])];
  const aliasPinyinEnabled = it.id === 'patches';
  for (const alias of aliasPinyinEnabled ? (it.aliases ?? []) : []) {
    const value = lookup(alias);
    if (!value || (!value.py && !value.pyi)) continue;
    const key = keyOf(value);
    if (seen.has(key)) continue;
    seen.add(key);
    aliasPy.push({ py: value.py, pyi: value.pyi });
  }
  const additions = aliasPy.length > (it.altPy?.length ?? 0) ? { altPy: aliasPy } : {};
  return fields || Object.keys(additions).length ? { ...it, ...fields, ...additions } : it;
}

/** 分档：名称完全匹配 > 名称前缀 > 别名完全匹配 > 名称包含 > 别名包含 > 拼音前缀（issue 123） */
export const TIER = { exact: 100, prefix: 80, word: 75, alias: 70, sub: 40, aliasSub: 30, py: 20 } as const;

export function score(it: SearchItem, raw: string): number {
  const q = norm(raw);
  if (!q) return 0;
  const main = score1(it.zh, it.en, q);
  const a = (it.alt ?? []).map((x) => score1(x, x, q) - 5);
  const al = (it.aliases ?? []).map((x) => {
    const n = norm(x);
    return n === q ? TIER.alias : n.includes(q) ? TIER.aliasSub : 0;
  });
  const keyword = it.keywords?.some((x) => norm(x).includes(q)) ? 10 : 0;
  return Math.max(main, ...a, ...al, pyMatch(it, q) || (it.altPy ?? []).some((x) => pyMatch(x, q)) ? TIER.py : 0, keyword, 0);
}
/** issue 123 拼音只认前缀，ü 写 v 和写 u 都算 */
export const pyMatch = (it: { py?: string; pyi?: string }, q: string) => {
  if (!/^[a-z]+$/.test(q)) return false;
  const u = q.replace(/v/g, 'u');
  return [it.py, it.pyi].some((p) => !!p && p.replace(/v/g, 'u').startsWith(u));
};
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
// 开局（build）沿用原 page 的 KIND_ORDER 位次；具体开局同分时靠 late 排在实体结果之后。
const KIND_ORDER = { page: 0, build: 0, patch: 1, civ: 2, unit: 3, building: 4, tech: 5, bonus: 6, term: 7 } as const;
/** issue 145 E：给只靠拼音命中的结果最多预留这么多位，并提前展示 */
export const PY_RESERVE = 5;
/**
 * issue 554：搜索词就是「冲车」时，攻城拆建筑页预填中型冲车。
 * 单位 id 与 `units.json` 里 Capped Ram 对齐，由单测锁住；不是默认攻城锤 1258。
 */
export const SIEGE_SEARCH_RAM_UNIT_ID = 422;

function withSiegeRamHref(it: SearchItem, q: string): SearchItem {
  if (it.kind === 'page' && it.id === 'siege' && q === '冲车') return { ...it, href: `/siege?unit=${SIEGE_SEARCH_RAM_UNIT_ID}` };
  return it;
}
export function search(items: SearchItem[], raw: string, limit = 30): SearchItem[] {
  const q = norm(raw);
  if (!q || limit <= 0) return [];
  const ranked = items
    .map((it) => [score(it, q), it] as const)
    .filter(([s]) => s > 0)
    .sort(
      (a, b) => b[0] - a[0] || Number(!!a[1].late) - Number(!!b[1].late) || KIND_ORDER[a[1].kind] - KIND_ORDER[b[1].kind] || a[1].zh.length - b[1].zh.length,
    )
    .map(([s, it]) => ({ s, it }));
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
  return [...head.slice(0, firstCount), ...selectedPy.slice(0, PY_RESERVE), ...head.slice(firstCount), ...selectedPy.slice(PY_RESERVE)].map((x) =>
    withSiegeRamHref(x.it, q),
  );
}
