import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { FormationEntityLink } from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { usePreviousHistoryEntry, type NavigationEntry } from '../../../shared/utils/navigationEntry';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';

export const formationEntityDomId = (routeId: string, entity: Pick<FormationEntityLink, 'kind' | 'id'>, scope = 'our') =>
  scope === 'our' ? `formation-${routeId}-${entity.kind}-${entity.id}` : `formation-${routeId}-${scope}-${entity.kind}-${entity.id}`;

/** v5 实体/科技树/测算返回快照：绑定完整 8 键 search、唯一明细抽屉展开态与目标焦点。 */
export interface FormationsEntityReturnSnapshot {
  readonly version: 5;
  readonly token: string;
  readonly sourceKey: string;
  readonly sourceIdx: number | null;
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly routeId: string;
  readonly search: string;
  readonly detailsOpen: boolean;
  readonly domId: string;
  readonly scrollY: number;
  readonly expectedPathname: string;
  readonly expectedHash: string;
  readonly isFunCollection?: boolean;
}

export interface NavigateReturnOptions {
  readonly civ: string;
  readonly routeId: string;
  readonly domId: string;
  readonly replaceSearch?: string;
}

interface HistoryEntry { key?: string; idx?: number | null; usr?: Record<string, unknown>; }

const documentToken =
  (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function' ? crypto.getRandomValues(new Uint32Array(3)).join('-') : String(Date.now())) + ':';
let nextToken = 0;
let arrivalOwner: { arrivalKey: string; token: string } | null = null;
let hookMount = 0;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function splitRouteTarget(to: string): { pathname: string; hash: string } {
  const hashIndex = to.indexOf('#');
  const beforeHash = hashIndex >= 0 ? to.slice(0, hashIndex) : to;
  const queryIndex = beforeHash.indexOf('?');
  return { pathname: queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash, hash: hashIndex >= 0 ? to.slice(hashIndex) : '' };
}

const normalizeSearchParam = (raw: string): string => (!raw || raw.startsWith('?') ? raw : `?${raw}`);

function readStoredSnapshot(
  entry: HistoryEntry | null,
  civ: string,
  age: 2 | 3 | 4,
  search: string,
  locationKey: string,
  explicitRouteId?: string,
): FormationsEntityReturnSnapshot | undefined {
  const v = entry?.usr?.formationsEntityReturn as Partial<FormationsEntityReturnSnapshot> | undefined;
  const entryIdx = typeof entry?.idx === 'number' && Number.isFinite(entry.idx) ? entry.idx : null;
  if (
    v?.version !== 5 || v.civ !== civ || v.age !== age || v.search !== search ||
    typeof v.token !== 'string' || !v.token.startsWith(documentToken) || v.sourceKey !== locationKey ||
    (v.sourceIdx !== null && typeof v.sourceIdx !== 'number') || v.sourceIdx !== entryIdx ||
    typeof v.routeId !== 'string' || typeof v.detailsOpen !== 'boolean' || typeof v.domId !== 'string' ||
    typeof v.scrollY !== 'number' || typeof v.expectedPathname !== 'string' || typeof v.expectedHash !== 'string' ||
    (explicitRouteId !== undefined && v.routeId !== explicitRouteId)
  ) return undefined;
  return v as FormationsEntityReturnSnapshot;
}

function matchReturnSnapshot(
  civ: string, age: 2 | 3 | 4, search: string, locationKey: string, explicitRouteId: string | undefined, previous: NavigationEntry | undefined, isFunCollection = false,
): FormationsEntityReturnSnapshot | undefined {
  if (typeof window === 'undefined' || (!civ && !isFunCollection)) return undefined;
  const snapshot = readStoredSnapshot(window.history.state as HistoryEntry | null, civ, age, search, locationKey, explicitRouteId);
  if (!snapshot) return undefined;
  const idxMatches = snapshot.sourceIdx === null ? true : previous?.idx === snapshot.sourceIdx + 1;
  return previous?.formationReturn === snapshot.token && idxMatches && previous.pathname === snapshot.expectedPathname ? snapshot : undefined;
}

function nudgeIntoSafeViewport(target: HTMLElement) {
  const safeTop = (document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0) + 16;
  const rect = target.getBoundingClientRect();
  if (rect.top < safeTop) window.scrollBy(0, rect.top - safeTop);
  else if (rect.bottom > window.innerHeight - 16) window.scrollBy(0, rect.bottom - window.innerHeight + 16);
}

interface UseFormationsReturnOptions {
  rootRef: RefObject<HTMLElement>;
  civ: string;
  age: 2 | 3 | 4;
  explicitRouteId?: string;
  activeRouteId: string | null;
  blocked: boolean;
  detailsOpen: boolean;
  onRestoreDetailsOpen: (open: boolean) => void;
  isFunCollection?: boolean;
}

export function useFormationsReturn({
  rootRef, civ, age, explicitRouteId, activeRouteId, blocked, detailsOpen, onRestoreDetailsOpen, isFunCollection = false,
}: UseFormationsReturnOptions) {
  const location = useLocation(), navigate = useNavigate(), navigationType = useNavigationType(), previous = usePreviousHistoryEntry();
  const { transitionSeq, isTransitionCancelled, subscribeTransitionCancel, completeOwnerScroll } = useRouteScrollContext();
  const arrivalKey = `${location.key}:${civ}:${age}:${explicitRouteId ?? ''}:${location.search}`;
  const currentArrivalKeyRef = useRef(arrivalKey);
  const detailsOpenRef = useRef(detailsOpen);
  useLayoutEffect(() => { detailsOpenRef.current = detailsOpen; }, [detailsOpen]);

  const matched = navigationType === 'POP' ? matchReturnSnapshot(civ, age, location.search, location.key, explicitRouteId, previous, isFunCollection) : undefined;
  const matchedToken = matched?.token ?? null;
  const matchedRouteId = matched?.routeId ?? null;
  const ownsRestore = Boolean(matched || (arrivalOwner?.arrivalKey === arrivalKey ? arrivalOwner.token : null));
  useClaimRouteScroll(ownsRestore, 'formations-return');
  const cancelPendingRestoreRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    currentArrivalKeyRef.current = arrivalKey;
    if (arrivalOwner && arrivalOwner.arrivalKey !== arrivalKey) arrivalOwner = null;
    if (matchedToken) arrivalOwner = { arrivalKey, token: matchedToken };
  }, [arrivalKey, matchedToken]);

  useEffect(() => {
    const mount = ++hookMount;
    return () => {
      queueMicrotask(() => {
        if (hookMount === mount && arrivalOwner?.arrivalKey === currentArrivalKeyRef.current) arrivalOwner = null;
      });
    };
  }, []);

  useEffect(() => {
    if (!matchedToken || blocked || (!matched?.isFunCollection && activeRouteId !== matchedRouteId)) return;
    if (isTransitionCancelled(transitionSeq)) {
      completeOwnerScroll('formations-return', transitionSeq);
      return;
    }
    const findInRoot = (id: string) => { const node = document.getElementById(id); return rootRef.current?.contains(node) ? node : null; };
    let focusFrame = 0, refocusFrame = 0, cancelled = false;

    const consumeSnapshot = (token: string) => {
      const current = window.history.state as HistoryEntry | null;
      if (readStoredSnapshot(current, civ, age, location.search, location.key, explicitRouteId)?.token !== token) return;
      const usr = { ...current?.usr };
      delete usr.formationsEntityReturn;
      window.history.replaceState({ ...current, usr }, '');
    };
    const onUserInterrupt = () => cancelAll(true);
    const onKeyInterrupt = (event: KeyboardEvent) => { if (SCROLL_KEYS.has(event.key)) cancelAll(true); };
    const cancelAll = (consume = false) => {
      if (cancelled) return;
      cancelled = true;
      if (focusFrame) cancelAnimationFrame(focusFrame);
      if (refocusFrame) cancelAnimationFrame(refocusFrame);
      window.removeEventListener('wheel', onUserInterrupt, { capture: true });
      window.removeEventListener('touchmove', onUserInterrupt, { capture: true });
      window.removeEventListener('pointerdown', onUserInterrupt, { capture: true });
      window.removeEventListener('keydown', onKeyInterrupt, { capture: true });
      unsubscribeCancel();
      if (cancelPendingRestoreRef.current === cancelAndConsume) cancelPendingRestoreRef.current = null;
      if (consume) consumeSnapshot(matchedToken);
      completeOwnerScroll('formations-return', transitionSeq);
    };
    const cancelAndConsume = () => cancelAll(true);
    const unsubscribeCancel = subscribeTransitionCancel(transitionSeq, cancelAndConsume);
    cancelPendingRestoreRef.current = cancelAndConsume;
    window.addEventListener('wheel', onUserInterrupt, { capture: true, passive: true });
    window.addEventListener('touchmove', onUserInterrupt, { capture: true, passive: true });
    window.addEventListener('pointerdown', onUserInterrupt, { capture: true });
    window.addEventListener('keydown', onKeyInterrupt, { capture: true });

    focusFrame = requestAnimationFrame(() => {
      focusFrame = 0;
      if (cancelled) return;
      const snap = readStoredSnapshot(window.history.state as HistoryEntry | null, civ, age, location.search, location.key, explicitRouteId);
      if (!snap || snap.token !== matchedToken) { cancelAll(false); return; }

      const needsDetailsToggle = snap.detailsOpen !== detailsOpenRef.current;
      if (needsDetailsToggle) onRestoreDetailsOpen(snap.detailsOpen);
      const completeRestore = (target: HTMLElement | null) => {
        window.scrollTo(0, snap.scrollY);
        const active = document.activeElement;
        const userFocusPreempted = active instanceof HTMLElement && active !== document.body && active !== target && Boolean(rootRef.current?.contains(active));
        if (target && !userFocusPreempted) {
          target.setAttribute('data-return-focus', '1');
          target.addEventListener('blur', () => target.removeAttribute('data-return-focus'), { once: true });
          target.focus({ preventScroll: true });
          if (target.getClientRects().length) nudgeIntoSafeViewport(target);
        }
        consumeSnapshot(snap.token);
        cancelAll(false);
      };

      const exactTarget = findInRoot(snap.domId);
      if (!needsDetailsToggle && exactTarget && exactTarget.getClientRects().length) { completeRestore(exactTarget); return; }

      const waitForTarget = (attempt: number) => {
        refocusFrame = 0;
        if (cancelled) return;
        const exact = findInRoot(snap.domId);
        if (exact && exact.getClientRects().length) { completeRestore(exact); return; }
        if (attempt < 8) { refocusFrame = requestAnimationFrame(() => waitForTarget(attempt + 1)); return; }
        completeRestore(findInRoot(snap.domId) ?? findInRoot(formationAnchor(snap.routeId)));
      };
      refocusFrame = requestAnimationFrame(() => waitForTarget(0));
    });
    return () => cancelAll(false);
  }, [activeRouteId, age, blocked, civ, completeOwnerScroll, explicitRouteId, isTransitionCancelled, location.key, location.search, matchedRouteId, matchedToken, onRestoreDetailsOpen, rootRef, subscribeTransitionCancel, transitionSeq]);

  const navigateWithReturnSnapshot = useCallback((to: string, opts: NavigateReturnOptions) => {
    cancelPendingRestoreRef.current?.();
    const normalizedReplaceSearch = opts.replaceSearch !== undefined ? normalizeSearchParam(opts.replaceSearch) : undefined;
    if (normalizedReplaceSearch !== undefined && normalizedReplaceSearch !== location.search) {
      navigate({ pathname: '/formations', search: normalizedReplaceSearch }, { replace: true, state: location.state });
    }
    const entry = window.history.state as HistoryEntry | null;
    const sourceKey = typeof entry?.key === 'string' ? entry.key : location.key;
    const sourceIdx = typeof entry?.idx === 'number' && Number.isFinite(entry.idx) ? entry.idx : null;
    const token = `${documentToken}${sourceKey}:${++nextToken}`;
    const target = splitRouteTarget(to);
    const snapshot: FormationsEntityReturnSnapshot = {
      version: 5, token, sourceKey, sourceIdx, civ: opts.civ, age, routeId: opts.routeId,
      search: normalizedReplaceSearch ?? location.search, detailsOpen: detailsOpenRef.current, domId: opts.domId,
      scrollY: window.scrollY, expectedPathname: target.pathname, expectedHash: target.hash,
    };
    window.history.replaceState({ ...entry, usr: { ...entry?.usr, formationsEntityReturn: snapshot } }, '');
    navigate(to, { state: { formationReturn: token } });
  }, [age, location.key, location.search, location.state, navigate]);

  const rememberTargetClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, targetCiv: string, routeId: string, entity: FormationEntityLink, to = entity.href, domId = formationEntityDomId(routeId, entity)) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigateWithReturnSnapshot(to, { civ: targetCiv, routeId, domId });
    },
    [navigateWithReturnSnapshot],
  );

  const rememberFunCardClick = useCallback((to: string, cardDomId: string, routeId: string) => {
    cancelPendingRestoreRef.current?.();
    const entry = window.history.state as HistoryEntry | null;
    const sourceKey = typeof entry?.key === 'string' ? entry.key : location.key;
    const sourceIdx = typeof entry?.idx === 'number' && Number.isFinite(entry.idx) ? entry.idx : null;
    const token = `${documentToken}${sourceKey}:${++nextToken}`;
    const target = splitRouteTarget(to);
    const snapshot: FormationsEntityReturnSnapshot = {
      version: 5, token, sourceKey, sourceIdx, civ, age, routeId,
      search: location.search, detailsOpen: false, domId: cardDomId,
      scrollY: window.scrollY, expectedPathname: target.pathname, expectedHash: target.hash, isFunCollection: true,
    };
    window.history.replaceState({ ...entry, usr: { ...entry?.usr, formationsEntityReturn: snapshot } }, '');
    navigate(to, { state: { formationReturn: token, focusFormationRoute: routeId } });
  }, [age, civ, location.key, location.search, navigate]);

  return { ownsRestore, rememberEntityClick: rememberTargetClick, navigateWithReturnSnapshot, rememberFunCardClick };
}
