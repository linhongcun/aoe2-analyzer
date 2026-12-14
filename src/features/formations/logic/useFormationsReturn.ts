import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { FormationEntityLink } from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { usePreviousHistoryEntry, type NavigationEntry } from '../../../shared/utils/navigationEntry';

export const formationEntityDomId = (routeId: string, entity: Pick<FormationEntityLink, 'kind' | 'id'>, scope = 'our') =>
  scope === 'our' ? `formation-${routeId}-${entity.kind}-${entity.id}` : `formation-${routeId}-${scope}-${entity.kind}-${entity.id}`;

/** v4 实体/科技树/测算返回快照：绑定完整 25 键 search、核费抽屉、费用依据与预览展开态与目标焦点。 */
export interface FormationsEntityReturnSnapshot {
  readonly version: 4;
  readonly token: string;
  readonly sourceKey: string;
  readonly sourceIdx: number | null;
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly routeId: string;
  readonly search: string;
  readonly costNotesOpen: boolean;
  readonly batchCostOpen: boolean;
  readonly previewAges?: readonly (2 | 3 | 4)[];
  readonly domId: string;
  readonly scrollY: number;
  readonly expectedPathname: string;
  readonly expectedHash: string;
}

export interface NavigateReturnOptions {
  readonly civ: string;
  readonly routeId: string;
  readonly domId: string;
  readonly replaceSearch?: string;
}

interface HistoryEntry {
  key?: string;
  idx?: number | null;
  usr?: Record<string, unknown>;
}

const documentToken =
  (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function' ? crypto.getRandomValues(new Uint32Array(3)).join('-') : String(Date.now())) +
  ':';
let nextToken = 0;
let arrivalOwner: { arrivalKey: string; token: string } | null = null;
let hookMount = 0;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function splitRouteTarget(to: string): { pathname: string; hash: string } {
  const hashIndex = to.indexOf('#');
  const beforeHash = hashIndex >= 0 ? to.slice(0, hashIndex) : to;
  const hash = hashIndex >= 0 ? to.slice(hashIndex) : '';
  const queryIndex = beforeHash.indexOf('?');
  return { pathname: queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash, hash };
}

function normalizeSearchParam(raw: string): string {
  if (!raw || raw.startsWith('?')) return raw;
  return `?${raw}`;
}

function readStoredSnapshot(
  entry: HistoryEntry | null,
  civ: string,
  age: 2 | 3 | 4,
  search: string,
  locationKey: string,
  explicitRouteId?: string,
): FormationsEntityReturnSnapshot | undefined {
  const value = entry?.usr?.formationsEntityReturn as Partial<FormationsEntityReturnSnapshot> | undefined;
  const entryIdx = typeof entry?.idx === 'number' && Number.isFinite(entry.idx) ? entry.idx : null;
  if (
    value?.version !== 4 ||
    value.civ !== civ ||
    value.age !== age ||
    value.search !== search ||
    typeof value.token !== 'string' ||
    !value.token.startsWith(documentToken) ||
    value.sourceKey !== locationKey ||
    (value.sourceIdx !== null && typeof value.sourceIdx !== 'number') ||
    value.sourceIdx !== entryIdx ||
    typeof value.routeId !== 'string' ||
    typeof value.costNotesOpen !== 'boolean' ||
    typeof value.batchCostOpen !== 'boolean' ||
    typeof value.domId !== 'string' ||
    typeof value.scrollY !== 'number' ||
    typeof value.expectedPathname !== 'string' ||
    typeof value.expectedHash !== 'string'
  ) {
    return undefined;
  }
  if (explicitRouteId !== undefined && value.routeId !== explicitRouteId) return undefined;
  return value as FormationsEntityReturnSnapshot;
}

function matchReturnSnapshot(
  civ: string,
  age: 2 | 3 | 4,
  search: string,
  locationKey: string,
  explicitRouteId: string | undefined,
  previous: NavigationEntry | undefined,
): FormationsEntityReturnSnapshot | undefined {
  if (typeof window === 'undefined' || !civ) return undefined;
  const entry = window.history.state as HistoryEntry | null;
  const snapshot = readStoredSnapshot(entry, civ, age, search, locationKey, explicitRouteId);
  if (!snapshot) return undefined;
  const idxMatches = snapshot.sourceIdx === null ? true : previous?.idx === snapshot.sourceIdx + 1;
  if (previous?.formationReturn === snapshot.token && idxMatches && previous.pathname === snapshot.expectedPathname) {
    return snapshot;
  }
  return undefined;
}

function nudgeIntoSafeViewport(target: HTMLElement) {
  const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const safeTop = topbarBottom + 16;
  const rect = target.getBoundingClientRect();
  if (rect.top < safeTop) {
    window.scrollBy(0, rect.top - safeTop);
  } else if (rect.bottom > window.innerHeight - 16) {
    window.scrollBy(0, rect.bottom - window.innerHeight + 16);
  }
}

interface UseFormationsReturnOptions {
  rootRef: RefObject<HTMLElement>;
  civ: string;
  age: 2 | 3 | 4;
  explicitRouteId?: string;
  activeRouteId: string | null;
  blocked: boolean;
  costNotesOpen: boolean;
  onRestoreCostNotes: (open: boolean) => void;
  batchCostOpen?: boolean;
  onRestoreBatchCost?: (open: boolean) => void;
  previewAges?: readonly (2 | 3 | 4)[];
  onRestorePreviewAges?: (ages: readonly (2 | 3 | 4)[]) => void;
}

export function useFormationsReturn({
  rootRef,
  civ,
  age,
  explicitRouteId,
  activeRouteId,
  blocked,
  costNotesOpen,
  onRestoreCostNotes,
  batchCostOpen = false,
  onRestoreBatchCost,
  previewAges = [],
  onRestorePreviewAges,
}: UseFormationsReturnOptions) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const previous = usePreviousHistoryEntry();

  const arrivalKey = `${location.key}:${civ}:${age}:${explicitRouteId ?? ''}:${location.search}`;
  const currentArrivalKeyRef = useRef(arrivalKey);
  const costNotesOpenRef = useRef(costNotesOpen);
  const batchCostOpenRef = useRef(batchCostOpen);
  const previewAgesRef = useRef<readonly (2 | 3 | 4)[]>(previewAges);
  useLayoutEffect(() => {
    costNotesOpenRef.current = costNotesOpen;
    batchCostOpenRef.current = batchCostOpen;
    previewAgesRef.current = previewAges;
  }, [batchCostOpen, costNotesOpen, previewAges]);

  const matched = navigationType === 'POP' ? matchReturnSnapshot(civ, age, location.search, location.key, explicitRouteId, previous) : undefined;
  const matchedToken = matched?.token ?? null;
  const matchedRouteId = matched?.routeId ?? null;
  const frozenOwner = arrivalOwner?.arrivalKey === arrivalKey ? arrivalOwner.token : null;
  const ownsRestore = Boolean(matched || frozenOwner);
  const cancelPendingRestoreRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    currentArrivalKeyRef.current = arrivalKey;
    if (arrivalOwner && arrivalOwner.arrivalKey !== arrivalKey) {
      arrivalOwner = null;
    }
    if (matchedToken) {
      arrivalOwner = { arrivalKey, token: matchedToken };
    }
  }, [arrivalKey, matchedToken]);

  useEffect(() => {
    const mount = ++hookMount;
    return () => {
      queueMicrotask(() => {
        if (hookMount !== mount) return;
        if (arrivalOwner && arrivalOwner.arrivalKey === currentArrivalKeyRef.current) {
          arrivalOwner = null;
        }
      });
    };
  }, []);

  useEffect(() => {
    if (!matchedToken || blocked) return;
    if (activeRouteId !== matchedRouteId) return;

    const findInRoot = (id: string) => {
      const node = document.getElementById(id);
      return rootRef.current?.contains(node) ? node : null;
    };

    let focusFrame = 0;
    let refocusFrame = 0;
    let cancelled = false;

    const consumeSnapshot = (token: string) => {
      const current = window.history.state as HistoryEntry | null;
      const currentSnapshot = readStoredSnapshot(current, civ, age, location.search, location.key, explicitRouteId);
      if (currentSnapshot?.token !== token) return;
      const usr = { ...current?.usr };
      delete usr.formationsEntityReturn;
      window.history.replaceState({ ...current, usr }, '');
    };

    const onUserInterrupt = () => cancelAll(true);
    const onKeyInterrupt = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) cancelAll(true);
    };

    const removeListeners = () => {
      window.removeEventListener('wheel', onUserInterrupt, { capture: true });
      window.removeEventListener('touchmove', onUserInterrupt, { capture: true });
      window.removeEventListener('pointerdown', onUserInterrupt, { capture: true });
      window.removeEventListener('keydown', onKeyInterrupt, { capture: true });
    };

    const cancelAll = (consume = false) => {
      if (cancelled) return;
      cancelled = true;
      if (focusFrame) cancelAnimationFrame(focusFrame);
      if (refocusFrame) cancelAnimationFrame(refocusFrame);
      removeListeners();
      if (cancelPendingRestoreRef.current === cancelAndConsume) cancelPendingRestoreRef.current = null;
      if (consume) consumeSnapshot(matchedToken);
    };

    const cancelAndConsume = () => cancelAll(true);
    cancelPendingRestoreRef.current = cancelAndConsume;
    window.addEventListener('wheel', onUserInterrupt, { capture: true, passive: true });
    window.addEventListener('touchmove', onUserInterrupt, { capture: true, passive: true });
    window.addEventListener('pointerdown', onUserInterrupt, { capture: true });
    window.addEventListener('keydown', onKeyInterrupt, { capture: true });

    focusFrame = requestAnimationFrame(() => {
      focusFrame = 0;
      if (cancelled) return;
      const latest = window.history.state as HistoryEntry | null;
      const latestSnapshot = readStoredSnapshot(latest, civ, age, location.search, location.key, explicitRouteId);
      if (!latestSnapshot || latestSnapshot.token !== matchedToken) {
        cancelAll(false);
        return;
      }

      const needsCostNotesToggle = latestSnapshot.costNotesOpen !== costNotesOpenRef.current;
      if (needsCostNotesToggle) onRestoreCostNotes(latestSnapshot.costNotesOpen);
      const needsBatchCostToggle = latestSnapshot.batchCostOpen !== batchCostOpenRef.current;
      if (needsBatchCostToggle && onRestoreBatchCost) onRestoreBatchCost(latestSnapshot.batchCostOpen);
      const savedPreview = latestSnapshot.previewAges ?? [];
      const curPreview = previewAgesRef.current;
      const needsPreviewRestore =
        savedPreview.length !== curPreview.length || savedPreview.some((a, idx) => curPreview[idx] !== a);
      if (needsPreviewRestore && onRestorePreviewAges) onRestorePreviewAges(savedPreview);

      const completeRestore = (target: HTMLElement | null) => {
        window.scrollTo(0, latestSnapshot.scrollY);
        if (target) {
          target.setAttribute('data-return-focus', '1');
          target.addEventListener(
            'blur',
            () => {
              target.removeAttribute('data-return-focus');
            },
            { once: true },
          );
          target.focus({ preventScroll: true });
          if (target.getClientRects().length) nudgeIntoSafeViewport(target);
        }
        consumeSnapshot(latestSnapshot.token);
        cancelAll(false);
      };

      const exactTarget = findInRoot(latestSnapshot.domId);
      if (!needsCostNotesToggle && !needsBatchCostToggle && !needsPreviewRestore && exactTarget && exactTarget.getClientRects().length) {
        completeRestore(exactTarget);
        return;
      }

      const resolveWithFallback = () => findInRoot(latestSnapshot.domId) ?? findInRoot(formationAnchor(latestSnapshot.routeId));
      const waitForTarget = (attempt: number) => {
        refocusFrame = 0;
        if (cancelled) return;
        const exact = findInRoot(latestSnapshot.domId);
        if (exact && exact.getClientRects().length) {
          completeRestore(exact);
          return;
        }
        if (attempt < 8) {
          refocusFrame = requestAnimationFrame(() => waitForTarget(attempt + 1));
          return;
        }
        completeRestore(resolveWithFallback());
      };

      refocusFrame = requestAnimationFrame(() => waitForTarget(0));
    });

    return () => cancelAll(false);
  }, [activeRouteId, age, blocked, civ, explicitRouteId, location.key, location.search, matchedRouteId, matchedToken, onRestoreBatchCost, onRestoreCostNotes, onRestorePreviewAges, rootRef]);

  const navigateWithReturnSnapshot = useCallback(
    (to: string, opts: NavigateReturnOptions) => {
      cancelPendingRestoreRef.current?.();
      const normalizedReplaceSearch = opts.replaceSearch !== undefined ? normalizeSearchParam(opts.replaceSearch) : undefined;
      if (normalizedReplaceSearch !== undefined && normalizedReplaceSearch !== location.search) {
        navigate({ pathname: '/formations', search: normalizedReplaceSearch }, { replace: true, state: location.state });
      }
      const entry = window.history.state as HistoryEntry | null;
      const sourceKey = typeof entry?.key === 'string' ? entry.key : location.key;
      const sourceIdx = typeof entry?.idx === 'number' && Number.isFinite(entry.idx) ? entry.idx : null;
      const search = normalizedReplaceSearch ?? location.search;
      const token = `${documentToken}${sourceKey}:${++nextToken}`;
      const target = splitRouteTarget(to);
      const snapshot: FormationsEntityReturnSnapshot = {
        version: 4,
        token,
        sourceKey,
        sourceIdx,
        civ: opts.civ,
        age,
        routeId: opts.routeId,
        search,
        costNotesOpen: costNotesOpenRef.current,
        batchCostOpen: batchCostOpenRef.current,
        previewAges: [...previewAgesRef.current],
        domId: opts.domId,
        scrollY: window.scrollY,
        expectedPathname: target.pathname,
        expectedHash: target.hash,
      };
      window.history.replaceState({ ...entry, usr: { ...entry?.usr, formationsEntityReturn: snapshot } }, '');
      navigate(to, { state: { formationReturn: token } });
    },
    [age, location.key, location.search, location.state, navigate],
  );

  const rememberTargetClick = useCallback(
    (
      event: MouseEvent<HTMLAnchorElement>,
      targetCiv: string,
      routeId: string,
      entity: FormationEntityLink,
      to = entity.href,
      domId = formationEntityDomId(routeId, entity),
    ) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigateWithReturnSnapshot(to, { civ: targetCiv, routeId, domId });
    },
    [navigateWithReturnSnapshot],
  );

  return { ownsRestore, rememberEntityClick: rememberTargetClick, navigateWithReturnSnapshot };
}
