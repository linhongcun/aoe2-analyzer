export type TeamView = 'fit' | 'bonuses' | 'plan';

export type TeamRoute =
  | { kind: 'view'; view: TeamView; domainSearch: string; legacy: boolean }
  | { kind: 'error'; message: string; clearHref: string };

const legacyViews = new Map<string, TeamView>([
  ['/team-bonuses', 'bonuses'],
  ['/team-plan', 'plan'],
]);

function queryParts(search: string): string[] {
  const query = search.startsWith('?') ? search.slice(1) : search;
  return query ? query.split('&') : [];
}

function queryKey(part: string): string | null {
  const key = part.split('=', 1)[0]!;
  try {
    return decodeURIComponent(key.replaceAll('+', ' '));
  } catch {
    return null;
  }
}

function withoutViewParameters(search: string): string {
  const remaining = queryParts(search).filter((part) => queryKey(part) !== 'view').join('&');
  return remaining ? '?' + remaining : '';
}

export function stripTeamViewSearch(search: string): string {
  return withoutViewParameters(search);
}

export function teamViewHref(view: TeamView, domainSearch = ''): string {
  const query = domainSearch.startsWith('?') ? domainSearch.slice(1) : domainSearch;
  const viewQuery = view === 'fit' ? '' : 'view=' + view;
  const params = [viewQuery, query].filter(Boolean).join('&');
  return '/team-fit' + (params ? '?' + params : '');
}

export function resolveTeamRoute(pathname: string, search: string): TeamRoute {
  const path = pathname.replace(/\/+$/, '') || '/';
  const legacyView = legacyViews.get(path);
  const legacy = Boolean(legacyView);
  const viewValues = new URLSearchParams(search).getAll('view');
  const domainSearch = withoutViewParameters(search);
  const clearHref = legacyView ? teamViewHref(legacyView, domainSearch) : '/team-fit' + domainSearch;

  if (viewValues.length > 1) return { kind: 'error', message: 'view 参数重复，请保留一个有效的子视图值。', clearHref };
  const requested = viewValues[0];
  if (requested !== undefined && requested !== 'fit' && requested !== 'bonuses' && requested !== 'plan')
    return { kind: 'error', message: 'view 参数无效，请使用 fit、bonuses 或 plan。', clearHref };
  if (legacyView && requested !== undefined && requested !== legacyView)
    return { kind: 'error', message: '旧地址路径与 view 子视图冲突，请清除冲突参数后继续。', clearHref };

  return {
    kind: 'view',
    view: legacyView ?? requested ?? 'fit',
    domainSearch,
    legacy,
  };
}
