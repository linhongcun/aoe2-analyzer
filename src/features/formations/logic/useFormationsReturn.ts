import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { FormationEntityLink } from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { usePreviousHistoryEntry, type NavigationEntry } from '../../../shared/utils/navigationEntry';

export const formationEntityDomId = (routeId: string, entity: Pick<FormationEntityLink, 'kind' | 'id'>) =>
  `formation-${routeId}-${entity.kind}-${entity.id}`;

/** 可扩展的实体返回快照结构，供后续期次复用扩展。 */
export interface FormationsEntityReturnSnapshot {
  readonly version: 1;
  readonly token: string;
  readonly sourceKey: string;
  readonly sourceIdx: number | null;
  readonly civ: string;
  readonly routeId: string;
  readonly entityKind: 'unit' | 'building' | 'tech';
  readonly entityId: number;
  readonly domId: string;
  readonly scrollY: number;
  readonly expectedPathname: string;
}

interface HistoryEntry {
  key?: string;
  idx?: number | null;
  usr?: Record<string, unknown>;
}

const documentToken =
  (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
    ? crypto.getRandomValues(new Uint32Array(3)).join('-')
    : String(Date.now())) + ':';
let nextToken = 0;
let arrivalOwner: { arrivalKey: string; token: string } | null = null;
let hookMount = 0;

function readStoredSnapshot(
  entry: HistoryEntry | null,
  civ: string,
  locationKey: string,
  explicitRouteId?: string,
): FormationsEntityReturnSnapshot | undefined {
  const value = entry?.usr?.formationsEntityReturn as Partial<FormationsEntityReturnSnapshot> | undefined;
  const entryIdx = typeof entry?.idx === 'number' ? entry.idx : null;
  if (
    value?.version !== 1 ||
    value.civ !== civ ||
    typeof value.token !== 'string' ||
    !value.token.startsWith(documentToken) ||
    value.sourceKey !== locationKey ||
    (value.sourceIdx !== null && typeof value.sourceIdx !== 'number') ||
    value.sourceIdx !== entryIdx ||
    typeof value.routeId !== 'string' ||
    (value.entityKind !== 'unit' && value.entityKind !== 'building' && value.entityKind !== 'tech') ||
    typeof value.entityId !== 'number' ||
    typeof value.domId !== 'string' ||
    typeof value.scrollY !== 'number' ||
    typeof value.expectedPathname !== 'string'
  ) {
    return undefined;
  }
  if (explicitRouteId !== undefined && value.routeId !== explicitRouteId) return undefined;
  return value as FormationsEntityReturnSnapshot;
}

function matchReturnSnapshot(
  civ: string,
  locationKey: string,
  explicitRouteId: string | undefined,
  previous: NavigationEntry | undefined,
): FormationsEntityReturnSnapshot | undefined {
  if (typeof window === 'undefined' || !civ) return undefined;
  const entry = window.history.state as HistoryEntry | null;
  const snapshot = readStoredSnapshot(entry, civ, locationKey, explicitRouteId);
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
  explicitRouteId?: string;
  activeRouteId: string | null;
  blocked: boolean;
}

export function useFormationsReturn({ rootRef, civ, explicitRouteId, activeRouteId, blocked }: UseFormationsReturnOptions) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const previous = usePreviousHistoryEntry();

  const arrivalKey = `${location.key}:${civ}:${explicitRouteId ?? ''}`;
  const currentArrivalKeyRef = useRef(arrivalKey);

  const matched =
    navigationType === 'POP' ? matchReturnSnapshot(civ, location.key, explicitRouteId, previous) : undefined;
  const frozenOwner = arrivalOwner?.arrivalKey === arrivalKey ? arrivalOwner.token : null;
  const ownsRestore = Boolean(matched || frozenOwner);

  useLayoutEffect(() => {
    currentArrivalKeyRef.current = arrivalKey;
    if (arrivalOwner && arrivalOwner.arrivalKey !== arrivalKey) {
      arrivalOwner = null;
    }
    if (matched) {
      arrivalOwner = { arrivalKey, token: matched.token };
    }
  }, [arrivalKey, matched]);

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
    if (!matched || blocked) return;
    if (activeRouteId !== matched.routeId) return;

    const findInRoot = (id: string) => {
      const node = document.getElementById(id);
      return rootRef.current?.contains(node) ? node : null;
    };

    let scrollFrame = 0;
    const focusFrame = requestAnimationFrame(() => {
      const latest = window.history.state as HistoryEntry | null;
      const latestSnapshot = readStoredSnapshot(latest, civ, location.key, explicitRouteId);
      if (!latestSnapshot || latestSnapshot.token !== matched.token) return;

      const entityEl = findInRoot(latestSnapshot.domId);
      const titleEl = findInRoot(formationAnchor(latestSnapshot.routeId));
      const focusEl = entityEl ?? titleEl;
      focusEl?.focus({ preventScroll: true });

      scrollFrame = requestAnimationFrame(() => {
        window.scrollTo(0, latestSnapshot.scrollY);
        if (focusEl) nudgeIntoSafeViewport(focusEl);
      });

      const usr = { ...latest?.usr };
      delete usr.formationsEntityReturn;
      window.history.replaceState({ ...latest, usr }, '');
    });

    return () => {
      cancelAnimationFrame(focusFrame);
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
    };
  }, [activeRouteId, blocked, civ, explicitRouteId, location.key, matched, rootRef]);

  const rememberEntityClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, targetCiv: string, routeId: string, entity: FormationEntityLink) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const entry = window.history.state as HistoryEntry | null;
      const sourceIdx = typeof entry?.idx === 'number' ? entry.idx : null;
      event.preventDefault();
      const token = `${documentToken}${location.key}:${++nextToken}`;
      const snapshot: FormationsEntityReturnSnapshot = {
        version: 1,
        token,
        sourceKey: location.key,
        sourceIdx,
        civ: targetCiv,
        routeId,
        entityKind: entity.kind,
        entityId: entity.id,
        domId: formationEntityDomId(routeId, entity),
        scrollY: window.scrollY,
        expectedPathname: `/${entity.kind}/${entity.id}`,
      };
      window.history.replaceState({ ...entry, usr: { ...entry?.usr, formationsEntityReturn: snapshot } }, '');
      navigate(entity.href, { state: { formationReturn: token } });
    },
    [location.key, navigate],
  );

  return { ownsRestore, rememberEntityClick };
}
