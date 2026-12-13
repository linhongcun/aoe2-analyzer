import { catalogCivByRouteEn } from './civRoute';

export type LegacyFormationRedirect = {
  readonly to: string;
  readonly focusRouteId?: string;
};

export type FormationsRouteQuery =
  | { readonly kind: 'default' }
  | { readonly kind: 'explicit'; readonly routeId: string }
  | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' };

export type FormationsQueryState =
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'invalid-civ';
      readonly reason: 'blank' | 'unknown' | 'missing-with-route' | 'duplicate';
      readonly rawCiv?: string;
    }
  | {
      readonly kind: 'civ';
      readonly civ: string;
      readonly needsCanonicalize: boolean;
      readonly canonicalSearch: string;
      readonly route: FormationsRouteQuery;
    };

export interface FormationsSearchParams {
  readonly civ?: string;
  readonly route?: string;
}

export const formationAnchor = (id: string) => `formation-${id}`;

export function isFormationAnchorHash(hash: string): boolean {
  return hash === '#formations' || hash.startsWith('#formation-');
}

export function parseFormationAnchorId(hash: string): string | null {
  if (!hash.startsWith('#formation-')) return null;
  const raw = hash.slice('#formation-'.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function buildFormationsSearch(params: FormationsSearchParams): string {
  const query = new URLSearchParams();
  if (params.civ !== undefined) query.set('civ', params.civ);
  if (params.route !== undefined) query.set('route', params.route);
  const encoded = query.toString();
  return encoded ? `?${encoded}` : '';
}

export function buildFormationsShareUrl(baseUri: string, params: FormationsSearchParams): string {
  const base = new URL('./', baseUri).toString();
  return `${base}#/formations${buildFormationsSearch(params)}`;
}

/**
 * 将文明详情页上的历史阵容锚点或 tab=formations 单向映射为独立工具路由。
 * 优先级：具体路线锚点 #formation-<id> > 章节锚点 #formations > 无具体非阵容锚点时的 ?tab=formations。
 */
export function resolveLegacyCivFormationRedirect(civEn: string, search: string, hash: string): LegacyFormationRedirect | null {
  if (hash.startsWith('#formation-')) {
    const routeId = parseFormationAnchorId(hash) ?? '';
    const to = `/formations${buildFormationsSearch({ civ: civEn, route: routeId })}`;
    return routeId ? { to, focusRouteId: routeId } : { to };
  }
  if (hash === '#formations') {
    return { to: `/formations${buildFormationsSearch({ civ: civEn })}` };
  }
  const tab = new URLSearchParams(search).get('tab');
  if (tab === 'formations' && (!hash || hash === '#')) {
    return { to: `/formations${buildFormationsSearch({ civ: civEn })}` };
  }
  return null;
}

export function parseFormationsQuery(search: string, civCatalog: readonly { en: string }[]): FormationsQueryState {
  const params = new URLSearchParams(search);
  const rawCivs = params.getAll('civ');
  const rawRoutes = params.getAll('route');

  if (rawCivs.length === 0) {
    if (rawRoutes.length === 0) return { kind: 'empty' };
    return { kind: 'invalid-civ', reason: 'missing-with-route' };
  }
  if (rawCivs.length > 1) {
    return { kind: 'invalid-civ', reason: 'duplicate', rawCiv: rawCivs[0] };
  }
  const rawCiv = rawCivs[0]!;
  if (rawCiv.trim() === '') {
    return { kind: 'invalid-civ', reason: 'blank', rawCiv };
  }
  const matched = catalogCivByRouteEn(civCatalog, rawCiv);
  if (!matched) {
    return { kind: 'invalid-civ', reason: 'unknown', rawCiv };
  }

  let route: FormationsRouteQuery;
  if (rawRoutes.length === 0) {
    route = { kind: 'default' };
  } else if (rawRoutes.length > 1) {
    route = { kind: 'invalid', reason: 'duplicate' };
  } else {
    const rawRoute = rawRoutes[0]!;
    route = rawRoute.trim() === '' ? { kind: 'invalid', reason: 'blank' } : { kind: 'explicit', routeId: rawRoute };
  }

  const needsCanonicalize = rawCiv !== matched.en;
  const canonical = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    canonical.append(key, key === 'civ' ? matched.en : value);
  }
  const canonicalSearch = `?${canonical.toString()}`;

  return {
    kind: 'civ',
    civ: matched.en,
    needsCanonicalize,
    canonicalSearch,
    route,
  };
}
