/** 轻量地图检索元数据：供地图目录与全局搜索共用，不依赖 JSON 载荷或 feature 模块。 */
import type { SearchItem } from './search';

export type MapGroupKey = 'open' | 'closed' | 'hybrid' | 'water' | 'nomad' | 'other';

export const MAP_GROUP_LABELS: Readonly<Record<MapGroupKey, string>> = {
  open: '开放陆图',
  closed: '封闭陆图',
  hybrid: '水陆混合',
  water: '海图',
  nomad: '游牧开局',
  other: '其他',
};

export const MAP_GROUP_ORDER: readonly MapGroupKey[] = ['open', 'closed', 'hybrid', 'water', 'nomad', 'other'];

const VALID_GROUPS = new Set<string>(MAP_GROUP_ORDER);

export const isMapGroupKey = (value: string): value is MapGroupKey => VALID_GROUPS.has(value);

/** 提取英文名中的大写字母拼接为首字母缩写，与地图目录检索同源。 */
export function extractMapInitials(en: string): string {
  return en.match(/[A-Z]/g)?.join('') ?? '';
}

export interface MapSearchSourceItem {
  readonly id: string;
  readonly name: string;
  readonly en: string;
  readonly group: string;
  readonly preview: { readonly image: string };
}

/** 将完整地图目录转为全局搜索条目；重名判重基于完整目录而非当前命中子集。 */
export function mapCatalogToSearchItems(maps: readonly MapSearchSourceItem[]): SearchItem[] {
  const zhCounts = new Map<string, number>();
  for (const m of maps) zhCounts.set(m.name, (zhCounts.get(m.name) ?? 0) + 1);
  return maps.map((m) => {
    const rawAbbr = extractMapInitials(m.en);
    const dupZh = (zhCounts.get(m.name) ?? 0) > 1;
    const hasInlineEn = m.name.includes(`（${m.en}）`) || m.name.includes(`(${m.en})`);
    return {
      kind: 'map',
      id: m.id,
      zh: m.name,
      en: m.en,
      href: `/maps?map=${m.id}`,
      sub: MAP_GROUP_LABELS[m.group as MapGroupKey] ?? MAP_GROUP_LABELS.other,
      img: m.preview.image.replace(/^img\//, ''),
      abbr: rawAbbr.length >= 2 ? rawAbbr : undefined,
      disambiguateEn: dupZh && !hasInlineEn ? true : undefined,
    };
  });
}
