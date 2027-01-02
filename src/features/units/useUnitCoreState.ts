/** 单位详情页「实时战力画像」、同类雷达参照与右栏「交互配置」共享的状态控制器。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { civByEn } from '../../data';
import { applicableSimCostTechs, mergeSimCostTechs } from '../../domain/simEffectiveCost';
import { baseStats, isNumericSimTech, makeSimContext, simTechs, unitHashLocation } from '../../domain/simulator';
import type { Civ, StatSet, Tech, Trees, Unit, UnitForm } from '../../domain/types';
import {
  buildUnitCorePreview,
  resolveUnitCoreFullTechIds,
  unitCoreAvailableAges,
  unitCoreNaturalAge,
  type UnitCoreMode,
  type UnitCorePreviewResult,
} from '../../domain/unitCorePreview';
import { resolveUnitCoreRouteState, type ResolvedUnitCoreRoute } from '../../domain/unitCoreTransition';
import type { PeerComparisonResult } from '../../domain/unitPeers';
import { buildPeerRadarReference, type PeerRadarReferenceModel } from '../../domain/unitPeerRadar';
import { buildPeerPortraitViewModel, type PeerPortraitViewModel } from '../../domain/unitPeerRadarView';
import { buildSelectableTechGroups, buildUnitPortraitDps, type UnitCoreSelectableGroup, type UnitPortraitDpsView } from '../../domain/unitPortrait';
import {
  buildCoreSyncTarget,
  computeTechToggleOutcome,
  decideUnitCoreModeSelect,
  isBareFirstPickEligible,
  isPendingFirstPickValid,
  matchesExplicitEmpty,
  reconcilePendingCustomEmpty,
  splitTechsForTargetAge,
  type CivSwitchNotice,
  type ExplicitEmptyCustomEntry,
  type PendingCustomEmptyEntry,
  type PendingFirstPick,
} from './unitCoreRoute';

const EMPTY_TECHS: Tech[] = [];
const EMPTY_TECH_MAP: Record<number, Tech> = {};
const EMPTY_IDS: readonly number[] = [];

const MAX_EXPLICIT_EMPTY_ENTRIES = 32;
const EXPLICIT_EMPTY_CUSTOM_BY_LOC = new Map<string, ExplicitEmptyCustomEntry>();

function saveExplicitEmptyEntry(locKey: string, entry: ExplicitEmptyCustomEntry): void {
  if (!locKey) return;
  EXPLICIT_EMPTY_CUSTOM_BY_LOC.delete(locKey);
  EXPLICIT_EMPTY_CUSTOM_BY_LOC.set(locKey, entry);
  if (EXPLICIT_EMPTY_CUSTOM_BY_LOC.size > MAX_EXPLICIT_EMPTY_ENTRIES) {
    const oldest = EXPLICIT_EMPTY_CUSTOM_BY_LOC.keys().next().value;
    if (oldest !== undefined) EXPLICIT_EMPTY_CUSTOM_BY_LOC.delete(oldest);
  }
}

function clearExplicitEmptyForUnit(unitId: number, locKey?: string): void {
  if (locKey) EXPLICIT_EMPTY_CUSTOM_BY_LOC.delete(locKey);
  for (const [k, v] of EXPLICIT_EMPTY_CUSTOM_BY_LOC.entries()) {
    if (v.unitId === unitId) EXPLICIT_EMPTY_CUSTOM_BY_LOC.delete(k);
  }
}

export interface UseUnitCoreStateInput {
  readonly pathname: string;
  readonly search: string;
  readonly locKey?: string;
  readonly skipCanonicalReplace?: boolean;
  readonly u: Unit | undefined;
  readonly owner: Unit | undefined;
  readonly alternate: UnitForm | null;
  readonly invalidCombatProjection: boolean;
  readonly peerComparison: PeerComparisonResult | null;
  readonly techs: Tech[] | undefined;
  readonly techById: Record<number, Tech> | undefined;
  readonly resources: { trees: Trees | null; treesPending: boolean; treesError: boolean };
  readonly civSwitchNotice: CivSwitchNotice | null;
  readonly onClearCivSwitchNotice: () => void;
  readonly syncCoreRoute: (civ: string, age: number, techIds: readonly number[], preset?: 'full') => void;
  readonly resetCoreToBase: (civ: string | null, isSingleCiv: boolean) => void;
  readonly replaceCanonicalRoute: (
    target: { readonly pathname: string; readonly search: string },
    removedNotice: CivSwitchNotice | null,
  ) => void;
  readonly onNeedPickCiv?: () => void;
}

export interface UnitCoreStateResult {
  readonly isSingleCiv: boolean;
  readonly cannotTrain: boolean;
  readonly invalidCiv: Civ | null;
  readonly effectiveCiv: string | null;
  readonly lockedCiv: Civ | null;
  readonly treesReady: boolean;
  readonly hasEncodedRoute: boolean;
  readonly waitingTrees: boolean;
  readonly natAge: number;
  readonly fullTechIds: readonly number[];
  readonly effectiveMode: UnitCoreMode;
  readonly activeAge: number;
  readonly activeSelIds: readonly number[];
  readonly isExplicitEmptyCustom: boolean;
  readonly preview: UnitCorePreviewResult | null;
  readonly baseStatSet: StatSet | null;
  readonly summaryDps: UnitPortraitDpsView | null;
  readonly peerReference: PeerRadarReferenceModel | null;
  readonly portraitView: PeerPortraitViewModel | null;
  readonly configGroups: readonly UnitCoreSelectableGroup[];
  readonly configAvailableAges: readonly number[];
  readonly totalSelectable: number;
  readonly selectedCount: number;
  readonly statusMessage: string | null;
  readonly guided: boolean;
  readonly needTrees: boolean;
  readonly canReset: boolean;
  readonly showLiveSummary: boolean;
  readonly canAutoFullOnFirstPick: boolean;
  readonly pendingFirstPickCiv: string | null;
  readonly selectMode: (target: Exclude<UnitCoreMode, 'custom'>) => void;
  readonly handleAgeChange: (targetAge: number) => void;
  readonly handleToggleTech: (techId: number) => void;
  readonly handleReset: () => void;
  readonly tryHandleFirstCivPick: (nextCiv: string) => boolean;
  readonly disarmFirstPick: () => void;
  readonly clearLocalStatus: () => void;
  readonly clearExplicitEmpty: () => void;
}

const FALLBACK_ROUTE: ResolvedUnitCoreRoute = {
  effectiveCiv: null,
  cannotTrain: false,
  invalidCivEn: null,
  hasUnknownCivInput: false,
  mode: 'base',
  activeAge: 1,
  activeSelIds: [],
  hasEncodedRoute: false,
  needsCanonicalReplace: false,
  canonicalTarget: null,
  removedTechNames: [],
  waitingTrees: false,
};

export function useUnitCoreState({
  pathname,
  search,
  locKey = '',
  skipCanonicalReplace = false,
  u,
  owner,
  alternate,
  invalidCombatProjection,
  peerComparison,
  techs,
  techById,
  resources,
  civSwitchNotice,
  onClearCivSwitchNotice,
  syncCoreRoute,
  resetCoreToBase,
  replaceCanonicalRoute,
  onNeedPickCiv,
}: UseUnitCoreStateInput): UnitCoreStateResult {
  const [guidedUnitId, setGuidedUnitId] = useState<number | null>(null);
  const [localStatus, setLocalStatus] = useState<{ unitId: number; civ: string; text: string } | null>(null);
  const [visit, setVisit] = useState<{ unitId: number; disarmed: boolean; pending: PendingFirstPick | null } | null>(null);
  const [emptyCustomRev, setEmptyCustomRev] = useState(0);
  const [pendingCustomEmpty, setPendingCustomEmpty] = useState<PendingCustomEmptyEntry | null>(null);
  const committedPendingRef = useRef<string | null>(null);

  const unitId = u?.id ?? -1;
  const safeTechs = techs ?? EMPTY_TECHS;
  const safeTechById = techById ?? EMPTY_TECH_MAP;
  const { trees, treesPending, treesError } = resources;
  const simCtx = useMemo(() => (trees ? makeSimContext(safeTechs, trees) : null), [safeTechs, trees]);
  const treesReady = Boolean(trees) && !treesPending && !treesError;
  const isSingleCiv = Boolean(alternate) || (owner?.civs.length ?? 0) === 1;

  const routeState = useMemo<ResolvedUnitCoreRoute>(() => {
    if (!u || !owner) return FALLBACK_ROUTE;
    return resolveUnitCoreRouteState({
      pathname,
      search,
      unit: u,
      owner,
      isSubform: Boolean(alternate),
      simCtx,
      treesReady,
      techById: safeTechById,
    });
  }, [pathname, search, u, owner, alternate, simCtx, treesReady, safeTechById]);

  const cannotTrain = routeState.cannotTrain;
  const invalidCiv = routeState.invalidCivEn ? (civByEn(routeState.invalidCivEn) ?? null) : null;
  const effectiveCiv = invalidCombatProjection ? null : routeState.effectiveCiv;
  const isBareEligible = isBareFirstPickEligible({
    hasUnit: Boolean(u && owner),
    hasPeerTable: Boolean(peerComparison),
    isSingleCiv,
    invalidCombatProjection,
    effectiveCiv: routeState.effectiveCiv,
    cannotTrain: routeState.cannotTrain,
    hasUnknownCivInput: routeState.hasUnknownCivInput,
    hasEncodedRoute: routeState.hasEncodedRoute,
    needsCanonicalReplace: routeState.needsCanonicalReplace,
    search,
  });
  const activeVisit = visit && visit.unitId === unitId ? visit : null;
  const activePending = isPendingFirstPickValid(activeVisit?.pending ?? null, { unitId, pathname, search, locKey })
    ? activeVisit!.pending
    : null;
  const pendingFirstPickCiv = activePending && owner?.civs.includes(activePending.civ) ? activePending.civ : null;
  const canAutoFullOnFirstPick = unitId >= 0 && isBareEligible && !activeVisit?.disarmed && !pendingFirstPickCiv;

  if (unitId >= 0) {
    if (!activeVisit) {
      setVisit({ unitId, disarmed: !isBareEligible, pending: null });
    } else if (activeVisit.pending && !activePending) {
      setVisit({ unitId, disarmed: true, pending: null });
    } else if (!isBareEligible && !activeVisit.disarmed && !activeVisit.pending) {
      setVisit({ unitId, disarmed: true, pending: null });
    }
  }

  const lockedCiv =
    civByEn(pendingFirstPickCiv ?? effectiveCiv ?? (isSingleCiv && !cannotTrain ? (owner?.civs[0] ?? '') : '')) ?? null;
  const hasEncodedRoute = routeState.hasEncodedRoute;
  const waitingTrees = routeState.waitingTrees || Boolean(pendingFirstPickCiv);
  const natAge = owner ? (effectiveCiv ? unitCoreNaturalAge(effectiveCiv, owner) : Math.max(1, Math.min(4, owner.age))) : 1;

  useEffect(() => {
    if (!activePending || !pendingFirstPickCiv || !treesReady || !simCtx || !u || !owner) return;
    if (typeof window !== 'undefined') {
      const live = unitHashLocation(window.location.hash);
      if (live.pathname !== activePending.pathname || live.search !== activePending.search) return;
    }
    const token = `${activePending.unitId}|${activePending.civ}|${activePending.pathname}|${activePending.search}|${activePending.locKey}`;
    if (committedPendingRef.current === token) return;
    committedPendingRef.current = token;
    const nextFullIds = resolveUnitCoreFullTechIds(simCtx, u, owner, pendingFirstPickCiv);
    syncCoreRoute(pendingFirstPickCiv, 4, nextFullIds, nextFullIds.length === 0 ? 'full' : undefined);
  }, [activePending, pendingFirstPickCiv, treesReady, simCtx, u, owner, syncCoreRoute]);

  const fullTechIds = useMemo(
    () => (simCtx && u && owner && effectiveCiv ? resolveUnitCoreFullTechIds(simCtx, u, owner, effectiveCiv) : []),
    [simCtx, u, owner, effectiveCiv],
  );

  const pool = useMemo(() => {
    if (!simCtx || !u || !effectiveCiv) return null;
    const avail = simTechs(simCtx, u, effectiveCiv);
    const costTechs = u.formOrigin ? [] : applicableSimCostTechs(simCtx, u, effectiveCiv);
    const costIds = new Set(costTechs.map((item) => item.tech.id));
    const merged = mergeSimCostTechs(avail, costTechs);
    const selectableTechs = merged.filter((row) => isNumericSimTech(row) || costIds.has(row.t.id)).map((row) => row.t);
    return { avail, costTechs, selectableTechs, selectableIdSet: new Set(selectableTechs.map((t) => t.id)) };
  }, [simCtx, u, effectiveCiv]);

  // 单写互斥守卫与实时哈希一致守卫：?tab=sim 重定向待执行时跳过规范化，且不覆写已切走的路由
  const removedNamesKey = routeState.removedTechNames.join('、');
  const canonicalPath = routeState.canonicalTarget?.pathname ?? '';
  const canonicalSearch = routeState.canonicalTarget?.search ?? '';
  useEffect(() => {
    if (skipCanonicalReplace) return;
    if (!routeState.needsCanonicalReplace || !canonicalPath) return;
    if (typeof window !== 'undefined') {
      const live = unitHashLocation(window.location.hash);
      if (live.pathname !== pathname || live.search !== search) return;
    }
    const removedNotice =
      removedNamesKey && u && routeState.effectiveCiv
        ? { unitId: u.id, civ: routeState.effectiveCiv, text: `已移除不适用的科技：${removedNamesKey}。` }
        : null;
    replaceCanonicalRoute({ pathname: canonicalPath, search: canonicalSearch }, removedNotice);
  }, [
    skipCanonicalReplace,
    routeState.needsCanonicalReplace,
    routeState.effectiveCiv,
    canonicalPath,
    canonicalSearch,
    pathname,
    search,
    removedNamesKey,
    u,
    replaceCanonicalRoute,
  ]);

  const effectiveMode: UnitCoreMode = invalidCombatProjection ? 'base' : routeState.mode;
  const activeAge = invalidCombatProjection ? natAge : routeState.activeAge;
  const activeSelIds = invalidCombatProjection ? EMPTY_IDS : routeState.activeSelIds;

  const currentEmptyCandidate: ExplicitEmptyCustomEntry | null =
    effectiveCiv && effectiveMode === 'civ-bonus' && activeSelIds.length === 0
      ? { unitId, civ: effectiveCiv, age: activeAge, pathname, search }
      : null;

  // issue 2619：待绑定自选空集仅跟随本次切换落地并绑定单个 locKey；切文明或离开后立即失效
  const emptyRec = reconcilePendingCustomEmpty(pendingCustomEmpty, currentEmptyCandidate, { pathname, search, locKey });
  if (emptyRec.action !== 'none') setPendingCustomEmpty(emptyRec.next);
  const activePendingEmpty =
    emptyRec.action !== 'clear' &&
    emptyRec.next &&
    currentEmptyCandidate &&
    matchesExplicitEmpty(emptyRec.next, currentEmptyCandidate)
      ? emptyRec.next
      : null;

  useEffect(() => {
    if (!activePendingEmpty || activePendingEmpty.boundLocKey !== locKey) return;
    saveExplicitEmptyEntry(locKey, {
      unitId: activePendingEmpty.unitId,
      civ: activePendingEmpty.civ,
      age: activePendingEmpty.age,
      pathname: activePendingEmpty.pathname,
      search: activePendingEmpty.search,
    });
  }, [activePendingEmpty, locKey]);

  const isExplicitEmptyCustom = useMemo(() => {
    void emptyCustomRev;
    if (!effectiveCiv || effectiveMode !== 'civ-bonus' || activeSelIds.length !== 0) return false;
    const current: ExplicitEmptyCustomEntry = { unitId, civ: effectiveCiv, age: activeAge, pathname, search };
    return matchesExplicitEmpty(EXPLICIT_EMPTY_CUSTOM_BY_LOC.get(locKey), current) || Boolean(activePendingEmpty);
  }, [emptyCustomRev, activePendingEmpty, effectiveCiv, effectiveMode, activeSelIds.length, unitId, activeAge, pathname, search, locKey]);

  const previewReady = Boolean(u && owner && effectiveCiv && simCtx) && treesReady && !cannotTrain && !invalidCombatProjection;
  const preview = useMemo<UnitCorePreviewResult | null>(() => {
    if (!previewReady || !u || !owner || !effectiveCiv || !simCtx || effectiveMode === 'base') return null;
    return buildUnitCorePreview({
      ctx: simCtx,
      unit: u,
      owner,
      civ: effectiveCiv,
      mode: effectiveMode,
      requestedAge: activeAge,
      selectedTechIds: activeSelIds,
    });
  }, [previewReady, u, owner, effectiveCiv, simCtx, effectiveMode, activeAge, activeSelIds]);

  const baseStatSet = useMemo(() => (u ? baseStats(u) : null), [u]);
  const summaryDps = useMemo(
    () => (u && baseStatSet ? (preview ? preview.dps : buildUnitPortraitDps(u, baseStatSet, baseStatSet, undefined, false)) : null),
    [preview, u, baseStatSet],
  );

  // 同类参照严格隔离：仅依赖同类表与科技树，切文明、时代、科技或 PK 对手零重算
  const peerReference = useMemo<PeerRadarReferenceModel | null>(
    () => (peerComparison && simCtx && treesReady ? buildPeerRadarReference(peerComparison, simCtx) : null),
    [peerComparison, simCtx, treesReady],
  );

  const selectedCount = preview ? preview.selectedTechIds.length : activeSelIds.length;
  const referenceState: 'ready' | 'loading' | 'error' | 'no-table' = !peerComparison
    ? 'no-table'
    : treesError
      ? 'error'
      : !treesReady
        ? 'loading'
        : 'ready';

  const portraitView = useMemo<PeerPortraitViewModel | null>(() => {
    if (!u || !baseStatSet) return null;
    return buildPeerPortraitViewModel({
      unit: u,
      baseStats: baseStatSet,
      preview,
      mode: effectiveMode,
      civZh: cannotTrain ? null : (lockedCiv?.zh ?? null),
      activeAge,
      selectedTechCount: selectedCount,
      reference: peerReference,
      referenceState,
      cannotTrain,
      canAutoFullOnFirstPick,
    });
  }, [u, baseStatSet, preview, effectiveMode, cannotTrain, lockedCiv?.zh, activeAge, selectedCount, peerReference, referenceState, canAutoFullOnFirstPick]);

  const configGroups = useMemo(() => {
    if (preview) return preview.selectableGroups;
    if (!pool || !effectiveCiv || !treesReady || cannotTrain || invalidCombatProjection) return [];
    return buildSelectableTechGroups(pool.avail, pool.costTechs, effectiveCiv, activeAge, new Set<number>());
  }, [preview, pool, effectiveCiv, treesReady, cannotTrain, invalidCombatProjection, activeAge]);
  const configAvailableAges = effectiveCiv ? unitCoreAvailableAges(natAge) : [];
  const totalSelectable = pool?.selectableTechs.length ?? 0;

  const activeCivNotice =
    !cannotTrain && effectiveCiv && civSwitchNotice && civSwitchNotice.unitId === unitId && civSwitchNotice.civ === effectiveCiv ? civSwitchNotice.text : null;
  const activeLocalStatus =
    !cannotTrain && effectiveCiv && localStatus && localStatus.unitId === unitId && localStatus.civ === effectiveCiv ? localStatus.text : null;
  const statusMessage = cannotTrain || !effectiveCiv ? null : (activeCivNotice ?? activeLocalStatus);

  const clearLocalStatus = () => setLocalStatus(null);
  const disarmFirstPick = () => {
    committedPendingRef.current = null;
    if (unitId >= 0) setVisit({ unitId, disarmed: true, pending: null });
  };
  const tryHandleFirstCivPick = (nextCiv: string): boolean => {
    if (!u || !owner || unitId < 0) return false;
    if (!nextCiv || !owner.civs.includes(nextCiv)) {
      disarmFirstPick();
      return false;
    }
    if (!canAutoFullOnFirstPick && !activePending) return false;
    if (!treesReady || !simCtx) {
      committedPendingRef.current = null;
      setGuidedUnitId(null);
      clearNotices();
      setVisit({ unitId, disarmed: true, pending: { unitId, civ: nextCiv, pathname, search, locKey } });
      return true;
    }
    const nextFullIds = resolveUnitCoreFullTechIds(simCtx, u, owner, nextCiv);
    committedPendingRef.current = null;
    setGuidedUnitId(null);
    clearNotices();
    setVisit({ unitId, disarmed: true, pending: null });
    syncCoreRoute(nextCiv, 4, nextFullIds, nextFullIds.length === 0 ? 'full' : undefined);
    return true;
  };
  const clearNotices = () => {
    onClearCivSwitchNotice();
    setLocalStatus(null);
  };
  const announce = (text: string) => {
    onClearCivSwitchNotice();
    if (!u || cannotTrain || !effectiveCiv) {
      setLocalStatus(null);
      return;
    }
    setLocalStatus({ unitId: u.id, civ: effectiveCiv, text });
  };

  const clearExplicitEmpty = () => {
    setPendingCustomEmpty(null);
    if (unitId >= 0) clearExplicitEmptyForUnit(unitId, locKey);
    setEmptyCustomRev((n) => n + 1);
  };
  const selectMode = (target: Exclude<UnitCoreMode, 'custom'>) => {
    if (!u || !owner) return;
    const action = decideUnitCoreModeSelect({
      target,
      effectiveCiv,
      pendingFirstPickCiv,
      isSingleCiv,
      ownerSingleCiv: owner.civs[0] ?? null,
      cannotTrain,
      invalidCombatProjection,
      treesReady: treesReady && Boolean(simCtx),
    });
    if (action.kind === 'noop') return;
    clearExplicitEmpty();
    clearNotices();
    if (action.kind === 'base') {
      disarmFirstPick();
      setGuidedUnitId(null);
      resetCoreToBase(action.civ, isSingleCiv);
      return;
    }
    if (action.kind === 'need-civ') {
      disarmFirstPick();
      setGuidedUnitId(u.id);
      onNeedPickCiv?.();
      return;
    }
    setGuidedUnitId(null);
    if (action.kind === 'civ-bonus') {
      disarmFirstPick();
      const targetNatAge = unitCoreNaturalAge(action.civ, owner);
      syncCoreRoute(action.civ, hasEncodedRoute ? activeAge : targetNatAge, []);
      return;
    }
    if (action.kind === 'full-pending') {
      committedPendingRef.current = null;
      setVisit({ unitId, disarmed: true, pending: { unitId, civ: action.civ, pathname, search, locKey } });
      return;
    }
    disarmFirstPick();
    syncCoreRoute(action.civ, 4, fullTechIds, fullTechIds.length === 0 ? 'full' : undefined);
  };

  const handleAgeChange = (targetAge: number) => {
    if (!u || !owner || !effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady) return;
    clearExplicitEmpty();
    disarmFirstPick();
    const clamped = Math.max(natAge, Math.min(4, Math.floor(targetAge)));
    const sourceIds = effectiveMode === 'base' ? [] : activeSelIds;
    const { kept, message } = splitTechsForTargetAge(effectiveCiv, sourceIds, clamped, safeTechById);
    syncCoreRoute(effectiveCiv, clamped, kept);
    announce(message);
  };

  const handleToggleTech = (techId: number) => {
    if (!u || !effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady || !pool) return;
    disarmFirstPick();
    const currentSel = new Set<number>(effectiveMode === 'base' ? [] : activeSelIds);
    const outcome = computeTechToggleOutcome(effectiveCiv, techId, currentSel, activeAge, pool.selectableTechs, safeTechById);
    if (!outcome) return;
    if (outcome.sortedNext.length === 0) {
      const target = buildCoreSyncTarget({ pathname, search }, u.id, effectiveCiv, outcome.nextAge, []);
      setPendingCustomEmpty({
        unitId: u.id,
        civ: effectiveCiv,
        age: outcome.nextAge,
        pathname: target.pathname,
        search: target.search,
        boundLocKey: null,
        originPathname: pathname,
        originSearch: search,
        originLocKey: locKey,
      });
      setEmptyCustomRev((n) => n + 1);
    } else {
      clearExplicitEmpty();
    }
    syncCoreRoute(effectiveCiv, outcome.nextAge, outcome.sortedNext);
    announce(outcome.message);
  };

  const handleReset = () => {
    if (!u || !owner || !effectiveCiv || cannotTrain || invalidCombatProjection || !treesReady) return;
    clearExplicitEmpty();
    disarmFirstPick();
    syncCoreRoute(effectiveCiv, natAge, []);
    announce('已重置到最早可用时代，未选科技。');
  };

  const guided = guidedUnitId === unitId && !effectiveCiv && !cannotTrain && !invalidCombatProjection;
  const needTrees = (effectiveMode !== 'base' || hasEncodedRoute || Boolean(peerComparison)) && !cannotTrain && !invalidCombatProjection;
  // R2 P2：显式自选空集下即使 activeAge === natAge 也允许重置恢复正常 civ-bonus
  const canReset = Boolean(
    effectiveCiv &&
    !cannotTrain &&
    !invalidCombatProjection &&
    treesReady &&
    (effectiveMode === 'custom' ||
      effectiveMode === 'full-tech' ||
      isExplicitEmptyCustom ||
      (effectiveMode === 'civ-bonus' && activeAge !== natAge) ||
      Boolean(activeCivNotice)),
  );
  const showLiveSummary = Boolean(effectiveCiv && !cannotTrain && !invalidCombatProjection);

  return {
    isSingleCiv,
    cannotTrain,
    invalidCiv,
    effectiveCiv,
    lockedCiv,
    treesReady,
    hasEncodedRoute,
    waitingTrees,
    natAge,
    fullTechIds,
    effectiveMode,
    activeAge,
    activeSelIds,
    isExplicitEmptyCustom,
    preview,
    baseStatSet,
    summaryDps,
    peerReference,
    portraitView,
    configGroups,
    configAvailableAges,
    totalSelectable,
    selectedCount,
    statusMessage,
    guided,
    needTrees,
    canReset,
    showLiveSummary,
    canAutoFullOnFirstPick,
    pendingFirstPickCiv,
    selectMode,
    handleAgeChange,
    handleToggleTech,
    handleReset,
    tryHandleFirstCivPick,
    disarmFirstPick,
    clearLocalStatus,
    clearExplicitEmpty,
  };
}
