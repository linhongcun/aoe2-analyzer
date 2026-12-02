import { useEffect, useRef, type MouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { usePreviousHistoryEntry, type NavigationEntry } from '../../../shared/utils/navigationEntry';
import { makeCivBrowseRestoreState, readLiveCivBrowseOrigin } from '../logic/browseReturnSnapshot';

export const formationAnchor = (id: string) => `formation-${id}`;
export const isFormationHash = (hash: string) => hash === '#formations' || hash.startsWith('#formation-');
export const formationIdFromHash = (hash: string) => (hash.startsWith('#formation-') ? hash.slice('#formation-'.length) : null);

const documentToken = crypto.getRandomValues(new Uint32Array(3)).join('-') + ':';
let nextToken = 0;

function scrollToFormation(target: HTMLElement, center = false) {
  const chapters = target.closest('.civ-read')?.querySelector<HTMLElement>('.civ-chapters');
  const chapterBottom = chapters ? (parseFloat(getComputedStyle(chapters).top) || 0) + chapters.offsetHeight : 0;
  const headerBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const box = target.getBoundingClientRect();
  const offset = Math.max(chapterBottom + 16, headerBottom + 16, center ? (window.innerHeight - box.height) / 2 : 0);
  window.scrollBy(0, box.top - offset);
}

export interface FormationReading {
  civ: string;
  token: string;
  key: string;
  idx: number;
  routeId: string;
  entity?: string;
  scrollY?: number;
}

interface HistoryEntry {
  key?: string;
  idx?: number;
  usr?: Record<string, unknown>;
}

function readMemory(entry: HistoryEntry | null, civ: string): FormationReading | undefined {
  const value = entry?.usr?.formationReading as Partial<FormationReading> | undefined;
  if (
    value?.civ === civ &&
    typeof value.token === 'string' &&
    value.token.startsWith(documentToken) &&
    value.key === (entry?.key ?? 'default') &&
    typeof value.idx === 'number' &&
    value.idx === entry?.idx &&
    typeof value.routeId === 'string' &&
    (value.entity === undefined || typeof value.entity === 'string') &&
    (value.scrollY === undefined || typeof value.scrollY === 'number')
  )
    return value as FormationReading;
}

export function readFormationReturn(civ: string, previous: NavigationEntry | undefined) {
  if (typeof window === 'undefined') return undefined;
  const memory = readMemory(window.history.state, civ);
  return memory && previous?.formationReturn === memory.token && previous.idx === memory.idx + 1 ? memory : undefined;
}

interface UseFormationNavigationOptions {
  civ: string;
  routeIds: readonly string[];
  blocked: boolean;
  suppressRestore: boolean;
  activeRouteId: string | null;
  onRestoreRoute: (routeId: string | null) => void;
}

export function useFormationNavigation({ civ, routeIds, blocked, suppressRestore, activeRouteId, onRestoreRoute }: UseFormationNavigationOptions) {
  const root = useRef<HTMLElement>(null);
  const { key, pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const previous = usePreviousHistoryEntry();
  const completed = useRef<string>();
  const lastHandledHash = useRef<string>('');
  const lastVisit = useRef<string>('');
  const focusAnchor = navigationType !== 'POP' && (state as { focusFormation?: unknown } | null)?.focusFormation === true;
  const suppressTabSwitchScroll = navigationType === 'REPLACE' && (state as { formationTabSwitch?: unknown } | null)?.formationTabSwitch === true;

  useEffect(() => {
    const visitKey = `${key}:${hash}`;
    if (lastVisit.current !== visitKey) {
      lastVisit.current = visitKey;
      completed.current = undefined;
      lastHandledHash.current = '';
    }
    if (suppressRestore) return;
    const token = readFormationReturn(civ, previous)?.token;
    const find = (id: string) => {
      const node = document.getElementById(id);
      return root.current?.contains(node) ? node : null;
    };

    if (token) {
      if (blocked) return;
      const entry = window.history.state as HistoryEntry | null;
      const memory = readMemory(entry, civ);
      if (!memory || memory.token !== token) return;
      const routeId = routeIds.includes(memory.routeId) ? memory.routeId : null;
      if (routeId && activeRouteId !== routeId) {
        onRestoreRoute(routeId);
        return;
      }
      let restoreFrame = 0;
      const frame = requestAnimationFrame(() => {
        completed.current = key;
        lastHandledHash.current = `${key}:${hash}`;
        const latest = window.history.state as HistoryEntry | null;
        const latestMem = readMemory(latest, civ);
        if (!latestMem || latestMem.token !== token) return;
        const entity = latestMem.entity ? find(latestMem.entity) : null;
        const routeTitle = routeId ? find(formationAnchor(routeId)) : null;
        const focusEl = entity ?? routeTitle ?? find('formations-title');
        focusEl?.focus({ preventScroll: true });
        restoreFrame = requestAnimationFrame(() => {
          if (entity && typeof latestMem.scrollY === 'number') window.scrollTo(0, latestMem.scrollY);
          else if (focusEl) scrollToFormation(focusEl, Boolean(entity));
        });
        const usr = { ...latest?.usr };
        delete usr.formationReading;
        window.history.replaceState({ ...latest, usr }, '');
      });
      return () => {
        cancelAnimationFrame(frame);
        if (restoreFrame) cancelAnimationFrame(restoreFrame);
      };
    }

    if (!isFormationHash(hash)) return;
    if (suppressTabSwitchScroll) {
      completed.current = key;
      lastHandledHash.current = `${key}:${hash}`;
      return;
    }
    if (blocked) return;
    const hashKey = `${key}:${hash}`;
    if (completed.current === key && lastHandledHash.current === hashKey) return;

    const wantedId = formationIdFromHash(hash);
    const known = wantedId && routeIds.includes(wantedId) ? wantedId : null;
    if (known && activeRouteId !== known) {
      onRestoreRoute(known);
      return;
    }
    if (!known && activeRouteId && activeRouteId !== routeIds[0]) {
      onRestoreRoute(routeIds[0] ?? null);
      return;
    }

    const frame = requestAnimationFrame(() => {
      completed.current = key;
      lastHandledHash.current = hashKey;
      const title = find(hash === '#formations' || !known ? 'formations-title' : formationAnchor(known)) ?? find('formations-title');
      if (focusAnchor || hash !== '#formations') title?.focus({ preventScroll: true });
      if (title) scrollToFormation(title);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeRouteId, blocked, civ, focusAnchor, hash, key, onRestoreRoute, previous, routeIds, suppressRestore, suppressTabSwitchScroll]);

  function switchRouteHash(nextRouteId: string) {
    if (!hash.startsWith('#formation-')) return;
    const nextHash = `#${formationAnchor(nextRouteId)}`;
    if (hash === nextHash) return;
    const origin = readLiveCivBrowseOrigin(state, civ);
    const browse = origin && makeCivBrowseRestoreState({ ...origin, targetCiv: civ });
    navigate({ pathname, search, hash: nextHash }, { replace: true, state: { ...browse, formationTabSwitch: true } });
  }

  function remember(event: MouseEvent<HTMLAnchorElement>, routeId: string, to: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const entry = window.history.state as HistoryEntry | null;
    if (typeof entry?.idx !== 'number') return;
    event.preventDefault();
    const token = `${documentToken}${key}:${++nextToken}`;
    const memory: FormationReading = {
      civ,
      token,
      key,
      idx: entry.idx,
      routeId,
      entity: event.currentTarget.id,
      scrollY: window.scrollY,
    };
    window.history.replaceState({ ...entry, usr: { ...entry.usr, formationReading: memory } }, '');
    navigate(to, { state: { formationReturn: token } });
  }

  return { root, remember, switchRouteHash };
}
