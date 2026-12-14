import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { FormationEntityLink } from '../../../domain/civFormations';
import { formationAnchor } from '../../../domain/formationRoute';
import { usePreviousHistoryEntry, type NavigationEntry } from '../../../shared/utils/navigationEntry';

export const formationEntityDomId = (routeId: string, entity: Pick<FormationEntityLink, 'kind' | 'id'>) => `formation-${routeId}-${entity.kind}-${entity.id}`;

/** v2 实体/科技树返回快照：精确绑定文明、时代、路线、互斥组和费用展开态。 */
export interface FormationsEntityReturnSnapshot {
  readonly version: 2;
  readonly token: string;
  readonly sourceKey: string;
  readonly sourceIdx: number | null;
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly routeId: string;
  readonly pick: string;
  readonly costNotesOpen: boolean;
  readonly entityKind: 'unit' | 'building' | 'tech';
  readonly entityId: number;
  readonly domId: string;
  readonly scrollY: number;
  readonly expectedPathname: string;
  readonly expectedHash: string;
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

function splitRouteTarget(to: string): { pathname: string; hash: string } {
  const hashIndex = to.indexOf('#');
  const beforeHash = hashIndex >= 0 ? to.slice(0, hashIndex) : to;
  const hash = hashIndex >= 0 ? to.slice(hashIndex) : '';
  const queryIndex = beforeHash.indexOf('?');
  return { pathname: queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash, hash };
}

function readStoredSnapshot(
  entry: HistoryEntry | null,
  civ: string,
  age: 2 | 3 | 4,
  pick: string,
  locationKey: string,
  explicitRouteId?: string,
): FormationsEntityReturnSnapshot | undefined {
  const value = entry?.usr?.formationsEntityReturn as Partial<FormationsEntityReturnSnapshot> | undefined;
  const entryIdx = typeof entry?.idx === 'number' ? entry.idx : null;
  if (
    value?.version !== 2 ||
    value.civ !== civ ||
    value.age !== age ||
    value.pick !== pick ||
    typeof value.token !== 'string' ||
    !value.token.startsWith(documentToken) ||
    value.sourceKey !== locationKey ||
    (value.sourceIdx !== null && typeof value.sourceIdx !== 'number') ||
    value.sourceIdx !== entryIdx ||
    typeof value.routeId !== 'string' ||
    typeof value.costNotesOpen !== 'boolean' ||
    (value.entityKind !== 'unit' && value.entityKind !== 'building' && value.entityKind !== 'tech') ||
    typeof value.entityId !== 'number' ||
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
  pick: string,
  locationKey: string,
  explicitRouteId: string | undefined,
  previous: NavigationEntry | undefined,
): FormationsEntityReturnSnapshot | undefined {
  if (typeof window === 'undefined' || !civ) return undefined;
  const entry = window.history.state as HistoryEntry | null;
  const snapshot = readStoredSnapshot(entry, civ, age, pick, locationKey, explicitRouteId);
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
  pick: string;
  explicitRouteId?: string;
  activeRouteId: string | null;
  blocked: boolean;
  costNotesOpen: boolean;
  onRestoreCostNotes: (open: boolean) => void;
}

export function useFormationsReturn({
  rootRef,
  civ,
  age,
  pick,
  explicitRouteId,
  activeRouteId,
  blocked,
  costNotesOpen,
  onRestoreCostNotes,
}: UseFormationsReturnOptions) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const previous = usePreviousHistoryEntry();

  const arrivalKey = `${location.key}:${civ}:${age}:${explicitRouteId ?? ''}:${pick}`;
  const currentArrivalKeyRef = useRef(arrivalKey);
  const costNotesOpenRef = useRef(costNotesOpen);
  useLayoutEffect(() => {
    costNotesOpenRef.current = costNotesOpen;
  }, [costNotesOpen]);

  const matched = navigationType === 'POP' ? matchReturnSnapshot(civ, age, pick, location.key, explicitRouteId, previous) : undefined;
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
    let refocusFrame = 0;
    const focusFrame = requestAnimationFrame(() => {
      const latest = window.history.state as HistoryEntry | null;
      const latestSnapshot = readStoredSnapshot(latest, civ, age, pick, location.key, explicitRouteId);
      if (!latestSnapshot || latestSnapshot.token !== matched.token) return;

      onRestoreCostNotes(latestSnapshot.costNotesOpen);
      const resolveFocusEl = () => findInRoot(latestSnapshot.domId) ?? findInRoot(formationAnchor(latestSnapshot.routeId));
      const initialFocusEl = resolveFocusEl();
      const initialVisible = Boolean(initialFocusEl?.getClientRects().length);
      const waitForVisibleTarget = latestSnapshot.costNotesOpen || !initialVisible;
      initialFocusEl?.focus({ preventScroll: true });

      const consumeSnapshot = () => {
        const current = window.history.state as HistoryEntry | null;
        const currentSnapshot = readStoredSnapshot(current, civ, age, pick, location.key, explicitRouteId);
        if (currentSnapshot?.token !== latestSnapshot.token) return;
        const usr = { ...current?.usr };
        delete usr.formationsEntityReturn;
        window.history.replaceState({ ...current, usr }, '');
      };

      const refocusAfterCommit = (attempt: number) => {
        const target = resolveFocusEl();
        target?.focus({ preventScroll: true });
        const visible = Boolean(target?.getClientRects().length);
        if (target && visible) nudgeIntoSafeViewport(target);
        if (waitForVisibleTarget && !visible && attempt < 8) {
          refocusFrame = requestAnimationFrame(() => refocusAfterCommit(attempt + 1));
          return;
        }
        consumeSnapshot();
      };

      scrollFrame = requestAnimationFrame(() => {
        window.scrollTo(0, latestSnapshot.scrollY);
        refocusAfterCommit(0);
      });
    });

    return () => {
      cancelAnimationFrame(focusFrame);
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      if (refocusFrame) cancelAnimationFrame(refocusFrame);
    };
  }, [activeRouteId, age, blocked, civ, explicitRouteId, location.key, matched, onRestoreCostNotes, pick, rootRef]);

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
      const entry = window.history.state as HistoryEntry | null;
      const sourceIdx = typeof entry?.idx === 'number' ? entry.idx : null;
      event.preventDefault();
      const token = `${documentToken}${location.key}:${++nextToken}`;
      const target = splitRouteTarget(to);
      const snapshot: FormationsEntityReturnSnapshot = {
        version: 2,
        token,
        sourceKey: location.key,
        sourceIdx,
        civ: targetCiv,
        age,
        routeId,
        pick,
        costNotesOpen: costNotesOpenRef.current,
        entityKind: entity.kind,
        entityId: entity.id,
        domId,
        scrollY: window.scrollY,
        expectedPathname: target.pathname,
        expectedHash: target.hash,
      };
      window.history.replaceState({ ...entry, usr: { ...entry?.usr, formationsEntityReturn: snapshot } }, '');
      navigate(to, { state: { formationReturn: token } });
    },
    [age, location.key, navigate, pick],
  );

  return { ownsRestore, rememberEntityClick: rememberTargetClick };
}
