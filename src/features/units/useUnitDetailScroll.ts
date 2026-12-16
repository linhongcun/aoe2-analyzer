import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigationType } from 'react-router-dom';
import { hasUnitRankTechParam } from '../../domain/unitCivRankFilter';
import { useAnchorActivation, useSettledAnchorScroll } from '../../shared/ui/useSettledAnchorScroll';
import { CONVERSION_ANCHOR, MONK_ID } from './conversion';
import { computeUnitFormAnchorScrollDelta, type PendingUnitFormAnchor, type UnitFormAnchorRequest } from './unitFormAnchor';

const UNIT_NOTES_ANCHOR = 'unit-notes';
const UNIT_COUNTER_ANCHOR = 'unit-reverse-counters';
const FORM_ANCHOR_TIMEOUT_MS = 500;
const SAFE_AREA_PAD_PX = 12;

interface UnitDetailLocation {
  key: string;
  search: string;
  hash: string;
}

interface UnitDetailScrollOptions {
  unitId: number | undefined;
  workspace: boolean;
  hasSavedReverseReaderLocation: boolean;
  showCivRank: boolean;
  showPeers: boolean;
  treesReady: boolean;
  treesPending: boolean;
  treesError: boolean;
}

function bottomOf(selector: string): number {
  return document.querySelector<HTMLElement>(selector)?.getBoundingClientRect().bottom ?? 0;
}

function unitDetailSafeTop(): number {
  return Math.max(bottomOf('nav.detail-chapters'), bottomOf('header.topbar'), 0) + SAFE_AREA_PAD_PX;
}

function compareBoundaryTop(): number | null {
  const stage = document.querySelector<HTMLElement>('#unit-core .ud-peer-stage');
  if (!stage) return null;
  const radar = stage.querySelector<HTMLElement>('#unit-core-radar');
  if (radar?.querySelector('[data-t="unit-radar-svg"]')) {
    const rect = radar.getBoundingClientRect();
    return rect.top + Math.min(180, rect.height);
  }
  const firstCell = stage.querySelector<HTMLElement>('.ud-peer-cell');
  if (firstCell) return firstCell.getBoundingClientRect().bottom;
  if (radar) {
    const rect = radar.getBoundingClientRect();
    return rect.top + Math.min(180, rect.height);
  }
  const rect = stage.getBoundingClientRect();
  return rect.top + Math.min(180, rect.height);
}

function applyUnitFormAnchor(pending: PendingUnitFormAnchor): boolean {
  const switchEl = document.querySelector<HTMLElement>('[data-t="unit-form-archetype-switch"]');
  if (!switchEl) return false;
  const control = switchEl.querySelector<HTMLElement>(pending.focusSelector);
  const switchRect = switchEl.getBoundingClientRect();
  const controlRect = control?.getBoundingClientRect() ?? null;
  const delta = computeUnitFormAnchorScrollDelta({
    beforeTop: pending.beforeTop,
    afterSwitchTop: switchRect.top,
    safeTop: unitDetailSafeTop(),
    viewportHeight: window.innerHeight,
    activeControlTop: controlRect?.top ?? null,
    activeControlBottom: controlRect?.bottom ?? null,
    compareBoundary: compareBoundaryTop(),
  });
  if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);

  const topAfter = switchEl.getBoundingClientRect().top;
  const safeAfter = unitDetailSafeTop();
  if (topAfter < safeAfter - 0.5) window.scrollBy(0, topAfter - safeAfter);

  if (control && document.activeElement !== control) control.focus({ preventScroll: true });
  return true;
}

/**
 * issue 1567：单位详情页滚屏定位 Hook。
 * - 常规滚屏不订阅 location.key，杜绝 setCiv / UnitGarrison / useSimState 引起的滚屏劫持；
 * - 就地科技筛选同步按预期目标 search 精确拦截，不匹配或切路由即时清零，杜绝布尔 ref 泄漏；
 * - 冷开带 rankTech 链接在 trees 首次就绪时单次对齐 #unit-civ-rank，同页 hash 锚点按 key:hash 去重。
 */
export function useUnitDetailScroll(loc: UnitDetailLocation, opts: UnitDetailScrollOptions) {
  const { unitId, workspace, hasSavedReverseReaderLocation, showCivRank, showPeers, treesReady } = opts;
  const { key: locationKey, search, hash } = loc;
  const navigationType = useNavigationType();
  const tab = new URLSearchParams(search).get('tab');
  const hasRankTechParam = hasUnitRankTechParam(search);
  const explicitSectionNavigation = (hash === `#${UNIT_NOTES_ANCHOR}` || hash === `#${UNIT_COUNTER_ANCHOR}`) && navigationType !== 'POP';

  const pendingInPlaceSearchRef = useRef<string | null>(null);
  const prevRouteRef = useRef<{ unitId: number | undefined; workspace: boolean; tab: string | null; hash: string } | null>(null);
  const lastAnchorRef = useRef<string | null>(null);
  const lastNonHistoryKeyRef = useRef<string | null>(null);
  const pendingTreesAlignRef = useRef<{ unitId: number; locationKey: string; targetId: 'unit-civ-rank' } | null>(null);
  const pendingFormAnchorRef = useRef<PendingUnitFormAnchor | null>(null);
  const handledFormAnchorRef = useRef<{ unitId: number; locationKey: string } | null>(null);
  const scrollPositionsRef = useRef(new Map<string, number>());
  const currentLocationKeyRef = useRef(locationKey);
  const latestScrollYRef = useRef(0);
  const lastScrollEffectKeyRef = useRef(locationKey);

  const captureFormSwitch = useCallback((request: UnitFormAnchorRequest) => {
    const anchor =
      request.anchorEl?.closest<HTMLElement>('[data-t="unit-form-archetype-switch"]') ??
      document.querySelector<HTMLElement>('[data-t="unit-form-archetype-switch"]');
    if (!anchor) return;
    pendingFormAnchorRef.current = {
      targetUnitId: request.targetUnitId,
      focusSelector: request.focusSelector,
      beforeTop: anchor.getBoundingClientRect().top,
      capturedAt: performance.now(),
    };
  }, []);

  useEffect(() => {
    const saveScrollPosition = () => {
      const historyKey = (window.history.state as { key?: unknown } | null)?.key;
      const key = typeof historyKey === 'string' ? historyKey : currentLocationKeyRef.current;
      latestScrollYRef.current = window.scrollY;
      scrollPositionsRef.current.set(key, window.scrollY);
    };
    saveScrollPosition();
    window.addEventListener('scroll', saveScrollPosition, { passive: true });
    return () => window.removeEventListener('scroll', saveScrollPosition);
  }, []);

  useLayoutEffect(() => {
    currentLocationKeyRef.current = locationKey;
    const pending = pendingFormAnchorRef.current;
    if (!pending) return;
    if (unitId !== pending.targetUnitId) {
      if (performance.now() - pending.capturedAt > FORM_ANCHOR_TIMEOUT_MS) pendingFormAnchorRef.current = null;
      return;
    }
    pendingFormAnchorRef.current = null;
    if (performance.now() - pending.capturedAt > FORM_ANCHOR_TIMEOUT_MS) return;
    if (!applyUnitFormAnchor(pending)) return;
    handledFormAnchorRef.current = { unitId, locationKey };
  });

  const historyEnabled = tab === 'history' && !workspace && !hasSavedReverseReaderLocation;
  const {
    activation: historyActivation,
    activate: activateHistory,
    clear: clearHistoryActivation,
  } = useAnchorActivation({
    entityId: unitId,
    enabled: historyEnabled,
    locationKey,
  });
  const treesStable = treesReady || opts.treesError || (!opts.treesPending && !treesReady);
  useSettledAnchorScroll({
    targetId: 'unit-history',
    key: historyActivation?.key ?? `inactive:${unitId ?? 'pending'}:${locationKey}`,
    enabled: historyEnabled && historyActivation !== null,
    resourcesReady: treesStable,
  });

  const markRankQuerySync = useCallback(
    (nextSearch: string) => {
      pendingInPlaceSearchRef.current = nextSearch;
      pendingTreesAlignRef.current = null;
      if (tab === 'history') clearHistoryActivation();
    },
    [tab, clearHistoryActivation],
  );

  useEffect(() => {
    const locationChanged = lastScrollEffectKeyRef.current !== locationKey;
    lastScrollEffectKeyRef.current = locationKey;
    const prev = prevRouteRef.current;
    const sameRouteContext = prev !== null && prev.unitId === unitId && prev.workspace === workspace && prev.tab === tab && prev.hash === hash;
    prevRouteRef.current = { unitId, workspace, tab, hash };

    if (prev !== null && prev.unitId !== unitId) {
      lastAnchorRef.current = null;
      lastNonHistoryKeyRef.current = null;
      pendingTreesAlignRef.current = null;
    }

    const expectedSearch = pendingInPlaceSearchRef.current;
    if (expectedSearch !== null) {
      pendingInPlaceSearchRef.current = null;
      if (sameRouteContext && search === expectedSearch) {
        lastNonHistoryKeyRef.current =
          tab === 'history' ? null : `${unitId ?? ''}:${workspace}:${tab ?? ''}:${hash}:${showCivRank && hasRankTechParam ? 'rank' : ''}`;
        return;
      }
    }

    if (hasSavedReverseReaderLocation && !explicitSectionNavigation) {
      pendingTreesAlignRef.current = null;
      return;
    }

    const mountedPop = locationChanged && prev !== null && navigationType === 'POP';
    const restoreMountedPop = mountedPop && !workspace && tab === null && hash === '';
    const nonHistoryKey = `${unitId ?? ''}:${workspace}:${tab ?? ''}:${hash}:${showCivRank && hasRankTechParam ? 'rank' : ''}`;
    if (tab !== 'history' && !mountedPop && lastNonHistoryKeyRef.current === nonHistoryKey) return;
    lastNonHistoryKeyRef.current = tab === 'history' ? null : nonHistoryKey;

    const handledAnchor = handledFormAnchorRef.current;
    const handledFormAnchor = handledAnchor !== null && handledAnchor.unitId === unitId && handledAnchor.locationKey === locationKey;
    if (handledFormAnchor) handledFormAnchorRef.current = null;

    if (handledFormAnchor) {
      pendingTreesAlignRef.current = null;
      latestScrollYRef.current = window.scrollY;
      scrollPositionsRef.current.set(locationKey, window.scrollY);
    } else if (workspace) {
      pendingTreesAlignRef.current = null;
      document.getElementById('unit-sim')?.scrollIntoView({ block: 'start' });
    } else if (tab === 'rel') {
      pendingTreesAlignRef.current = null;
      document.getElementById('unit-related')?.scrollIntoView({ block: 'start' });
    } else if (tab === 'history') {
      pendingTreesAlignRef.current = null;
    } else if (hash === `#${UNIT_NOTES_ANCHOR}`) {
      pendingTreesAlignRef.current = null;
      const anchorKey = `${locationKey}:${hash}`;
      if (lastAnchorRef.current !== anchorKey) {
        lastAnchorRef.current = anchorKey;
        document.getElementById(UNIT_NOTES_ANCHOR)?.scrollIntoView({ block: 'start' });
      }
    } else if (hash === `#${UNIT_COUNTER_ANCHOR}`) {
      pendingTreesAlignRef.current = null;
      const anchorKey = `${locationKey}:${hash}`;
      if (lastAnchorRef.current !== anchorKey) {
        lastAnchorRef.current = anchorKey;
        document.getElementById(UNIT_COUNTER_ANCHOR)?.scrollIntoView({ block: 'start' });
      }
    } else if (unitId === MONK_ID && hash === '#' + CONVERSION_ANCHOR) {
      pendingTreesAlignRef.current = null;
      const anchorKey = `${locationKey}:${hash}`;
      if (lastAnchorRef.current !== anchorKey) {
        lastAnchorRef.current = anchorKey;
        document.getElementById(CONVERSION_ANCHOR)?.scrollIntoView({ block: 'start' });
      }
    } else if (showCivRank && hash === '#unit-civ-rank') {
      pendingTreesAlignRef.current = null;
      const anchorKey = `${locationKey}:${hash}`;
      if (lastAnchorRef.current !== anchorKey) {
        lastAnchorRef.current = anchorKey;
        document.getElementById('unit-civ-rank')?.scrollIntoView({ block: 'start' });
      }
    } else if (showCivRank && hasRankTechParam) {
      document.getElementById('unit-civ-rank')?.scrollIntoView({ block: 'start' });
      pendingTreesAlignRef.current = !treesReady && unitId !== undefined ? { unitId, locationKey, targetId: 'unit-civ-rank' } : null;
    } else if (showPeers && hash === '#unit-peers') {
      pendingTreesAlignRef.current = null;
      const anchorKey = `${locationKey}:${hash}`;
      if (lastAnchorRef.current !== anchorKey) {
        lastAnchorRef.current = anchorKey;
        document.getElementById('unit-peers')?.scrollIntoView({ block: 'start' });
      }
    } else {
      pendingTreesAlignRef.current = null;
      if (restoreMountedPop) {
        const rememberedY = scrollPositionsRef.current.get(locationKey);
        if (rememberedY !== undefined && Math.abs(window.scrollY - rememberedY) > 1) window.scrollTo(0, rememberedY);
      } else {
        window.scrollTo(0, 0);
      }
      latestScrollYRef.current = window.scrollY;
      scrollPositionsRef.current.set(locationKey, window.scrollY);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId, workspace, tab, hash, hasSavedReverseReaderLocation, showCivRank, showPeers, hasRankTechParam, navigationType]);

  useEffect(() => {
    const pending = pendingTreesAlignRef.current;
    if (!pending) return;
    const eligible =
      pending.unitId === unitId &&
      pending.locationKey === locationKey &&
      showCivRank &&
      hasRankTechParam &&
      !hasSavedReverseReaderLocation &&
      !workspace &&
      tab !== 'rel' &&
      tab !== 'history' &&
      !(unitId === MONK_ID && hash === '#' + CONVERSION_ANCHOR);
    if (!eligible) {
      pendingTreesAlignRef.current = null;
      return;
    }
    if (!treesReady) return;
    pendingTreesAlignRef.current = null;
    document.getElementById(pending.targetId)?.scrollIntoView({ block: 'start' });
  }, [treesReady, unitId, locationKey, showCivRank, hasRankTechParam, hasSavedReverseReaderLocation, workspace, tab, hash]);

  useEffect(() => {
    if (pendingInPlaceSearchRef.current !== null) {
      pendingInPlaceSearchRef.current = null;
    }
  }, [search, unitId, workspace, tab, hash]);

  return { markRankQuerySync, activateHistory, captureFormSwitch };
}
