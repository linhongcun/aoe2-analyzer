export interface RouteSuggestion { path: string; label: string; en?: string; aliases?: readonly string[]; }

const normalize = (path: string) => path.replace(/^#/, '').split(/[?#]/)[0]!.replace(/^\/+|\/+$/g, '').toLowerCase();
const compact = (path: string) => path.replace(/[-/]/g, '');
const normalizeEn = (en: string) => en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const editLimit = (a: string, b: string) => (Math.min(a.length, b.length) <= 4 ? 1 : 2);

function levenshtein(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i), cur = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j]! < rowMin) rowMin = cur[j]!;
    }
    if (rowMin > limit) return limit + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j]!;
  }
  return prev[b.length]!;
}

const formsOf = (r: RouteSuggestion): string[] => [
  ...new Set([normalize(r.path), ...(r.en ? [normalizeEn(r.en)] : []), ...(r.aliases ?? []).map(normalize)].filter(Boolean)),
];

/** 只从已登记的入口中选择：前缀优先，其次包含 / 去连字符全等 / 别名，再次完整词，最后编辑距离。 */
export function suggestRoutes(pathname: string, routes: readonly RouteSuggestion[]): RouteSuggestion[] {
  const path = normalize(pathname);
  if (!path || routes.some((r) => normalize(r.path) === path)) return [];
  const allowEdit = path.length >= 3, words = path.split(/[-/]+/).filter((w) => w.length >= 3), seen = new Set<string>();
  const ca = compact(path);
  return routes
    .map((route) => {
      const candidate = normalize(route.path);
      if (!candidate || seen.has(candidate)) return { route, score: 0 };
      seen.add(candidate);
      let score = 0;
      for (const form of formsOf(route)) {
        const cb = compact(form);
        if (allowEdit && (form.startsWith(path) || path.startsWith(form))) score = Math.max(score, 3);
        else if (cb === ca && ca.length >= 3) score = Math.max(score, 3);
        else if (allowEdit && (form.includes(path) || path.includes(form))) score = Math.max(score, 2);
        else if (form.split(/[-/]+/).some((w) => words.includes(w))) score = Math.max(score, 1);
        else if (allowEdit && (levenshtein(path, form, editLimit(path, form)) <= editLimit(path, form) || (ca.length >= 3 && cb.length >= 3 && levenshtein(ca, cb, editLimit(ca, cb)) <= editLimit(ca, cb)))) {
          score = Math.max(score, 1);
        }
      }
      return { route, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ route }) => route);
}
