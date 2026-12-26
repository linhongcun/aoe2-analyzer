/** 纯领域路由滚动决策与历史条目标识规则（零 React / DOM / core 依赖）。 */
import { DASHBOARD_SLUGS } from '../shared/nav/pageRegistry';
import { clamp } from './shared/formatNumbers';
import { normalizeFullRoute } from './portalNavigation';
import { parseUnitPath } from './simRoute';
import { parseSimTabHint, resolveSimulatorLandingTab } from './simLandingTab';
import { readTreeSummaryMemory } from './treeSummaryNavigation';
import { hasUnitRankTechParam } from './unitRankQueryParam';

export type InitialDocumentNavKind = 'navigate' | 'reload' | 'back_forward';

export type RouteScrollNavigationIntent =
  | 'initial'
  | 'reload'
  | 'forward'
  | 'direct-nav'
  | 'history-pop'
  | 'same-page-replace';

export interface RoutePageIdentity {
  readonly pageKey: string;
  readonly isRedirect: boolean;
}

export interface ExplicitScrollTarget {
  readonly kind: 'hash' | 'tab' | 'rank-tech' | 'state-focus' | 'redirect-tree-civ';
  readonly value: string;
}

export interface RouteScrollRecord {
  readonly entryId: string;
  readonly pageKey: string;
  readonly scrollY: number;
  readonly updatedAt: number;
}

export type RouteScrollDecision =
  | {
      readonly kind: 'noop';
      readonly reason: 'initial-load' | 'same-page' | 'redirect-pending';
      readonly intent: RouteScrollNavigationIntent;
      readonly suppressAnchorOnPop: false;
    }
  | {
      readonly kind: 'yield-owner';
      readonly ownerId: string;
      readonly intent: RouteScrollNavigationIntent;
      readonly suppressAnchorOnPop: boolean;
    }
  | {
      readonly kind: 'await-owner-claim';
      readonly ownerId: string;
      readonly fallbackSavedY: number | null;
      readonly intent: RouteScrollNavigationIntent;
      readonly suppressAnchorOnPop: boolean;
    }
  | {
      readonly kind: 'yield-explicit';
      readonly target: ExplicitScrollTarget;
      readonly intent: RouteScrollNavigationIntent;
      readonly suppressAnchorOnPop: false;
    }
  | {
      readonly kind: 'reset-top';
      readonly reason: 'forward-push' | 'direct-nav' | 'reload' | 'cross-page-redirect';
      readonly intent: RouteScrollNavigationIntent;
      readonly suppressAnchorOnPop: false;
    }
  | {
      readonly kind: 'restore-history';
      readonly savedY: number;
      readonly entryId: string;
      readonly intent: 'history-pop';
      readonly suppressAnchorOnPop: true;
    };

export interface ClassifyRouteScrollInput {
  readonly hasPreviousInDoc: boolean;
  readonly initialDocNavKind: InitialDocumentNavKind | null;
  readonly navigationType: 'POP' | 'PUSH' | 'REPLACE';
  readonly isTrueHistoryPop: boolean;
  readonly isDirectNav: boolean;
  readonly samePageKey: boolean;
  readonly isRedirect: boolean;
  readonly inheritedIntent: RouteScrollNavigationIntent | null;
  readonly savedY: number | null;
  readonly entryId: string;
  readonly claimedOwnerId: string | null;
  readonly reservedOwnerId: string | null;
  readonly explicitTarget: ExplicitScrollTarget | null;
}

const REDIRECT_EXACT_PATHS = new Set([
  '/compare',
  '/tree',
  '/dlc',
  '/builds',
  '/list',
  '/relic-income',
  '/garrison-healing',
  '/garrison',
  '/garrison-general',
  '/dashboard',
  '/insights',
  '/highlights',
  '/strategy-dashboard',
]);

const CATALOG_PATHS: Readonly<Record<string, string>> = {
  '/civs': 'catalog:civs',
  '/units': 'catalog:units',
  '/buildings': 'catalog:buildings',
  '/techs': 'catalog:techs',
  '/bonuses': 'catalog:bonuses',
};

const TOOL_PATHS: Readonly<Record<string, string>> = {
  '/sandbox': 'tool:sandbox',
  '/simulator': 'tool:simulator',
  '/duel': 'tool:duel',
  '/siege': 'tool:siege',
  '/production': 'tool:production',
  '/construction': 'tool:construction',
  '/eco-payoff': 'tool:eco-payoff',
  '/market': 'tool:market',
};
const DASHBOARD_SLUG_SET = new Set<string>(DASHBOARD_SLUGS);

const TECH_TABS = new Set(['research', 'cost', 'population', 'affects', 'notes', 'links', 'civs', 'history']);
const BUILDING_TABS = new Set(['sim', 'garrison', 'prod', 'tech', 'civs', 'history']);
const UNIT_TABS = new Set(['rel', 'history']);
const CIV_TABS = new Set(['ov', 'data', 'tech', 'techtree', 'history']);

function normalizePathname(raw: string): string {
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  const stripped = withSlash.length > 1 ? withSlash.replace(/\/+$/u, '') : withSlash;
  return stripped || '/';
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function searchParamsOf(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
}

/** 计算路由的逻辑视图身份，区分跨页跳转与同页参数更新。 */
export function routePageIdentity(pathname: string, search = ''): RoutePageIdentity {
  const norm = normalizePathname(pathname);
  const lowerNorm = norm.toLowerCase();
  if (REDIRECT_EXACT_PATHS.has(lowerNorm) || /^\/tree\/[^/]+$/u.test(norm)) {
    return { pageKey: `redirect:${lowerNorm}`, isRedirect: true };
  }
  if (norm === '/') return { pageKey: 'home', isRedirect: false };
  if (norm === '/about-data') return { pageKey: 'about-data', isRedirect: false };

  const catalog = CATALOG_PATHS[norm];
  if (catalog) return { pageKey: catalog, isRedirect: false };

  if (norm === '/maps') {
    const mapParam = searchParamsOf(search).get('map')?.trim();
    if (mapParam) return { pageKey: `detail:map:${safeDecode(mapParam).toLowerCase()}`, isRedirect: false };
    return { pageKey: 'catalog:maps', isRedirect: false };
  }

  const bonusMatch = /^\/civ\/([^/]+)\/bonus\/([^/]+)$/u.exec(norm);
  if (bonusMatch) {
    return {
      pageKey: `detail:bonus:${safeDecode(bonusMatch[1]!).toLowerCase()}:${safeDecode(bonusMatch[2]!).toLowerCase()}`,
      isRedirect: false,
    };
  }

  const civMatch = /^\/civ\/([^/]+)$/u.exec(norm);
  if (civMatch) {
    return { pageKey: `detail:civ:${safeDecode(civMatch[1]!).toLowerCase()}`, isRedirect: false };
  }

  if (norm === '/unit' || norm.startsWith('/unit/')) {
    const parsed = parseUnitPath(norm);
    return { pageKey: parsed ? `detail:unit:${parsed.id}` : `detail:unit:raw:${norm}`, isRedirect: false };
  }

  const techMatch = /^\/tech\/([^/]+)$/u.exec(norm);
  if (techMatch) {
    return { pageKey: `detail:tech:${safeDecode(techMatch[1]!)}`, isRedirect: false };
  }

  const buildingMatch = /^\/building\/([^/]+)$/u.exec(norm);
  if (buildingMatch) {
    return { pageKey: `detail:building:${safeDecode(buildingMatch[1]!)}`, isRedirect: false };
  }

  if (norm === '/formations') {
    const civParam = searchParamsOf(search).get('civ')?.trim().toLowerCase() ?? '';
    return { pageKey: `tool:formations:${civParam || 'empty'}`, isRedirect: false };
  }

  if (norm.startsWith('/dashboards/')) {
    const slug = norm.slice('/dashboards/'.length);
    if (DASHBOARD_SLUG_SET.has(slug)) return { pageKey: `tool:dashboards/${slug}`, isRedirect: false };
  }

  const tool = TOOL_PATHS[norm];
  if (tool) return { pageKey: tool, isRedirect: false };

  return { pageKey: `not-found:${norm}`, isRedirect: false };
}

/** 识别全站既有显式章节 / 锚点 / 聚焦目标。 */
export function detectExplicitScrollTarget(
  pathname: string,
  search = '',
  hash = '',
  state: unknown = null,
  navigationType: 'POP' | 'PUSH' | 'REPLACE' = 'PUSH',
): ExplicitScrollTarget | null {
  const norm = normalizePathname(pathname);
  const rawHash = hash.startsWith('#') ? hash.slice(1) : hash;
  if (rawHash.trim()) {
    return { kind: 'hash', value: safeDecode(rawHash) };
  }

  const treeCivMatch = /^\/tree\/([^/]+)$/u.exec(norm);
  if (treeCivMatch) {
    return { kind: 'redirect-tree-civ', value: safeDecode(treeCivMatch[1]!) };
  }

  const params = searchParamsOf(search);
  const rawTab = params.get('tab')?.trim().toLowerCase() ?? '';
  if (rawTab) {
    if (/^\/tech\/[^/]+$/u.test(norm) && TECH_TABS.has(rawTab)) return { kind: 'tab', value: rawTab };
    if (/^\/building\/[^/]+$/u.test(norm) && BUILDING_TABS.has(rawTab)) return { kind: 'tab', value: rawTab };
    if ((norm === '/unit' || norm.startsWith('/unit/')) && UNIT_TABS.has(rawTab)) return { kind: 'tab', value: rawTab };
    if (/^\/civ\/[^/]+$/u.test(norm) && CIV_TABS.has(rawTab)) return { kind: 'tab', value: rawTab };
  }

  if ((norm === '/unit' || norm.startsWith('/unit/')) && hasUnitRankTechParam(search)) {
    return { kind: 'rank-tech', value: params.get('rankTech') ?? '' };
  }

  if (navigationType !== 'POP' && norm === '/simulator') {
    const landing = resolveSimulatorLandingTab(parseSimTabHint(search), state);
    if (landing.targetsAuditFocus && (landing.source === 'focus-audit' || navigationType === 'PUSH')) {
      return { kind: 'state-focus', value: 'sim-tech-audit' };
    }
  }

  if (navigationType !== 'POP' && state && typeof state === 'object' && !Array.isArray(state)) {
    const record = state as Record<string, unknown>;
    if (norm === '/formations') {
      if (typeof record.focusFormationRoute === 'string' && record.focusFormationRoute.trim()) {
        return { kind: 'state-focus', value: record.focusFormationRoute };
      }
      if (record.formationBackfillReceipt && typeof record.formationBackfillReceipt === 'object') {
        return { kind: 'state-focus', value: 'formationBackfillReceipt' };
      }
    }
    if (norm === '/dashboards/gold-and-cost' && record.focusSection === 'dash-econ-a2') {
      return { kind: 'state-focus', value: 'dash-econ-a2' };
    }
    if (/^\/building\/[^/]+$/u.test(norm) && typeof record.scrollTo === 'string' && record.scrollTo.trim()) {
      return { kind: 'state-focus', value: record.scrollTo };
    }
  }

  return null;
}

/** 从完整 HashRouter 路径字符串判断是否带有显式章节 / 锚点 / 参数定位目标。 */
export function hasExplicitScrollTarget(
  fullUrl: string,
  state: unknown = null,
  navigationType: 'POP' | 'PUSH' | 'REPLACE' = 'PUSH',
): boolean {
  const normalized = normalizeFullRoute(fullUrl);
  const hashAt = normalized.indexOf('#');
  const hash = hashAt >= 0 ? normalized.slice(hashAt + 1) : '';
  const beforeHash = hashAt >= 0 ? normalized.slice(0, hashAt) : normalized;
  const queryAt = beforeHash.indexOf('?');
  const search = queryAt >= 0 ? beforeHash.slice(queryAt + 1) : '';
  const pathname = queryAt >= 0 ? beforeHash.slice(0, queryAt) : beforeHash;
  return detectExplicitScrollTarget(pathname || '/', search, hash, state, navigationType) !== null;
}

/** 仅当 location/history state 中存在非空待聚焦 treeSummary.focus 时返回 true。 */
export function hasPendingTreeSummaryFocus(state: unknown, civEn: string): boolean {
  if (!civEn) return false;
  return Boolean(readTreeSummaryMemory(state, civEn)?.focus);
}

export function normalizeInitialDocumentNavKind(raw: string | undefined): InitialDocumentNavKind {
  if (raw === 'reload') return 'reload';
  if (raw === 'back_forward') return 'back_forward';
  return 'navigate';
}

export function clampRestoredScrollY(savedY: number, maxScrollY: number): number {
  if (!Number.isFinite(savedY)) return 0;
  return clamp(Math.round(savedY), 0, Math.max(0, Math.round(Number.isFinite(maxScrollY) ? maxScrollY : 0)));
}

export function upsertScrollRecordLru(
  records: readonly RouteScrollRecord[],
  next: RouteScrollRecord,
  maxSize = 64,
): RouteScrollRecord[] {
  const filtered = records.filter((item) => item.entryId !== next.entryId);
  filtered.push(next);
  if (filtered.length > maxSize) return filtered.slice(filtered.length - maxSize);
  return filtered;
}

function ownerOrFallback(
  intent: RouteScrollNavigationIntent,
  claimedOwnerId: string | null,
  reservedOwnerId: string | null,
  fallbackSavedY: number | null,
  suppressAnchorOnPop: boolean,
  explicitTarget: ExplicitScrollTarget | null,
  resetReason: 'forward-push' | 'direct-nav' | 'reload' | 'cross-page-redirect' | null,
): RouteScrollDecision {
  if (claimedOwnerId) {
    return { kind: 'yield-owner', ownerId: claimedOwnerId, intent, suppressAnchorOnPop };
  }
  if (reservedOwnerId) {
    return { kind: 'await-owner-claim', ownerId: reservedOwnerId, fallbackSavedY, intent, suppressAnchorOnPop };
  }
  if (explicitTarget) {
    return { kind: 'yield-explicit', target: explicitTarget, intent, suppressAnchorOnPop: false };
  }
  if (resetReason) {
    return { kind: 'reset-top', reason: resetReason, intent, suppressAnchorOnPop: false };
  }
  return { kind: 'noop', reason: 'initial-load', intent, suppressAnchorOnPop: false };
}

/** 统一路由级滚动转换状态机。 */
export function classifyRouteScrollTransition(input: ClassifyRouteScrollInput): RouteScrollDecision {
  const {
    hasPreviousInDoc,
    initialDocNavKind,
    navigationType,
    isTrueHistoryPop,
    isDirectNav,
    samePageKey,
    isRedirect,
    inheritedIntent,
    savedY,
    entryId,
    claimedOwnerId,
    reservedOwnerId,
    explicitTarget,
  } = input;

  if (isRedirect) {
    const pendingIntent: RouteScrollNavigationIntent = isTrueHistoryPop
      ? 'history-pop'
      : isDirectNav
        ? 'direct-nav'
        : !hasPreviousInDoc && initialDocNavKind === 'reload'
          ? 'reload'
          : !hasPreviousInDoc
            ? 'initial'
            : inheritedIntent ?? 'forward';
    return { kind: 'noop', reason: 'redirect-pending', intent: pendingIntent, suppressAnchorOnPop: false };
  }

  if (!hasPreviousInDoc) {
    if (initialDocNavKind === 'reload') {
      return ownerOrFallback('reload', claimedOwnerId, reservedOwnerId, null, false, explicitTarget, 'reload');
    }
    if (initialDocNavKind === 'back_forward') {
      if (savedY !== null) {
        if (claimedOwnerId) {
          return { kind: 'yield-owner', ownerId: claimedOwnerId, intent: 'history-pop', suppressAnchorOnPop: true };
        }
        if (reservedOwnerId) {
          return { kind: 'await-owner-claim', ownerId: reservedOwnerId, fallbackSavedY: savedY, intent: 'history-pop', suppressAnchorOnPop: true };
        }
        return { kind: 'restore-history', savedY, entryId, intent: 'history-pop', suppressAnchorOnPop: true };
      }
      return ownerOrFallback('history-pop', claimedOwnerId, reservedOwnerId, null, false, explicitTarget, null);
    }
    return ownerOrFallback('initial', claimedOwnerId, reservedOwnerId, null, false, explicitTarget, null);
  }

  if (samePageKey && !inheritedIntent) {
    if (navigationType === 'REPLACE' || (isDirectNav && !explicitTarget)) {
      if (claimedOwnerId) {
        return { kind: 'yield-owner', ownerId: claimedOwnerId, intent: 'same-page-replace', suppressAnchorOnPop: false };
      }
      if (reservedOwnerId) {
        return { kind: 'await-owner-claim', ownerId: reservedOwnerId, fallbackSavedY: null, intent: 'same-page-replace', suppressAnchorOnPop: false };
      }
      return { kind: 'noop', reason: 'same-page', intent: 'same-page-replace', suppressAnchorOnPop: false };
    }
    if (navigationType === 'PUSH' && !isDirectNav) {
      if (claimedOwnerId) {
        return { kind: 'yield-owner', ownerId: claimedOwnerId, intent: 'forward', suppressAnchorOnPop: false };
      }
      if (reservedOwnerId) {
        return { kind: 'await-owner-claim', ownerId: reservedOwnerId, fallbackSavedY: null, intent: 'forward', suppressAnchorOnPop: false };
      }
      if (explicitTarget) {
        return { kind: 'yield-explicit', target: explicitTarget, intent: 'forward', suppressAnchorOnPop: false };
      }
      return { kind: 'noop', reason: 'same-page', intent: 'same-page-replace', suppressAnchorOnPop: false };
    }
  }

  if (isTrueHistoryPop || inheritedIntent === 'history-pop') {
    const suppress = savedY !== null;
    if (claimedOwnerId) {
      return { kind: 'yield-owner', ownerId: claimedOwnerId, intent: 'history-pop', suppressAnchorOnPop: suppress };
    }
    if (reservedOwnerId) {
      return { kind: 'await-owner-claim', ownerId: reservedOwnerId, fallbackSavedY: savedY, intent: 'history-pop', suppressAnchorOnPop: suppress };
    }
    if (savedY !== null) {
      return { kind: 'restore-history', savedY, entryId, intent: 'history-pop', suppressAnchorOnPop: true };
    }
    return ownerOrFallback('history-pop', null, null, null, false, explicitTarget, null);
  }

  if (isDirectNav || inheritedIntent === 'direct-nav') {
    return ownerOrFallback('direct-nav', claimedOwnerId, reservedOwnerId, null, false, explicitTarget, 'direct-nav');
  }

  if (inheritedIntent === 'reload') {
    return ownerOrFallback('reload', claimedOwnerId, reservedOwnerId, null, false, explicitTarget, 'reload');
  }

  const resetReason = inheritedIntent ? 'cross-page-redirect' : 'forward-push';
  return ownerOrFallback('forward', claimedOwnerId, reservedOwnerId, null, false, explicitTarget, resetReason);
}
