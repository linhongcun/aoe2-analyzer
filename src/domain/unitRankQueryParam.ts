/** 单位详情排名查询参数的轻量纯检测（零依赖，避免入口静态引入排名渲染链）。 */
export const splitRawUnitRankSearch = (search: string): string[] => {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  return raw ? raw.split('&') : [];
};

export function isUnitRankQueryKey(segment: string, key: 'rankTech' | 'rankAge'): boolean {
  const eq = segment.indexOf('=');
  const rawKey = eq === -1 ? segment : segment.slice(0, eq);
  if (rawKey === key) return true;
  try {
    return decodeURIComponent(rawKey.replace(/\+/g, ' ')) === key;
  } catch {
    return false;
  }
}

export const hasUnitRankTechParam = (search: string): boolean =>
  splitRawUnitRankSearch(search).some((seg) => isUnitRankQueryKey(seg, 'rankTech'));
