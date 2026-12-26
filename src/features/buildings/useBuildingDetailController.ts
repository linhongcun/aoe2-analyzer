/** 建筑详情顶层条件切换、施工/核对回焦与历史回程快照控制器（零静态导入 garrisonGeneral / garrisonHealing）。 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn, type Core } from '../../data';
import { buildBuildingConditionPatch, resolveBuildingCondition, type BuildingConditionResolved } from '../../domain/buildingConditionState';
import { buildingSurface, patchBuildingSearch, type BuildingAnchor } from '../../domain/buildingDetailView';
import type { BuildingPeakPortraitViewModel } from '../../domain/buildingPeakPortraitView';
import type { BuildingPeakAxisKey } from '../../domain/buildingPeakScale';
import { AGE_ZH } from '../../domain/ratings';
import type { Building, Trees } from '../../domain/types';
import type { CivPickerCloseReason } from '../../shared/ui/CivPicker';
import { useAnchorActivation, useSettledAnchorScroll } from '../../shared/ui/useSettledAnchorScroll';
import { useSuppressAnchorOnHistoryPop } from '../../shared/utils/routeScrollOwner';
import { clearBuildingCivGuide, focusBuildingElementAfterRender, openBuildingCivFrom, settleBuildingCivGuide } from './buildingCivGuide';
import type { BuildingRankVerifyRequest } from './components/BuildingCivRank';
import type { BuildingCivUnlockNotice, BuildingToolTarget } from './components/BuildingCostSidebarCard';
import type { BuildingHeroJumpTarget } from './components/BuildingHeroSummary';
import { POP_ANCHOR } from './components/BuildingPeakPortrait';
import { preferredScrollBehavior, runWorkspaceFocusIntent, type WorkspaceFocusIntent } from './workspaceFocus';

const ANCHOR: Record<BuildingAnchor, string> = { prod: 'building-prod', tech: 'building-tech', civs: 'building-civs', history: 'building-history' };

function focusSectionHeading(node: HTMLElement) {
  const heading = node.querySelector<HTMLElement>('h2, h3') ?? node;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

export function useBuildingDetailController(input: {
  readonly core: Core | null;
  readonly trees: Trees | null;
  readonly b: Building | undefined;
  readonly host: boolean;
  readonly tab: string | null;
  readonly civ: string | null;
  readonly unavailableCiv: { zh: string } | null;
  readonly singleOwnerEn: string | null;
  readonly singleOwnerZh: string | null;
  readonly condition: BuildingConditionResolved | null;
  readonly activateHistory: () => void;
  readonly healCivChangeRef: MutableRefObject<((nextCiv: string) => boolean) | null>;
}) {
  const { core, trees, b, host, tab, civ, unavailableCiv, singleOwnerEn, singleOwnerZh, condition, activateHistory, healCivChangeRef } = input;
  const loc = useLocation();
  const nav = useNavigate();
  const params = new URLSearchParams(loc.search);
  const view = buildingSurface(tab, host);
  const suppressAnchorOnHistoryPop = useSuppressAnchorOnHistoryPop();

  const [scrollRequest, setScrollRequest] = useState<{ target: string; seq: number; focusHeading?: boolean; smooth?: boolean } | null>(null);
  const lastScrolledSeq = useRef(0);
  const scrolledSurfaceRef = useRef<string | null>(null);
  const [workspaceFocusIntent, setWorkspaceFocusIntent] = useState<WorkspaceFocusIntent | null>(null);
  const workspaceFocusSeqRef = useRef(0);
  const consumedFocusSeqRef = useRef(0);
  const activeFocusCleanupRef = useRef<(() => void) | null>(null);
  const routeScrollTarget = typeof (loc.state as { scrollTo?: string } | null)?.scrollTo === 'string' ? (loc.state as { scrollTo: string }).scrollTo : null;
  const [unlockNotice, setUnlockNotice] = useState<BuildingCivUnlockNotice | null>(null);
  const [liveStatus, setLiveStatus] = useState('');
  const [focusUnlock, setFocusUnlock] = useState(false);
  const [holdersModal, setHoldersModal] = useState<{ buildingId: number; axis: BuildingPeakAxisKey } | null>(null);
  const holdersTriggerRef = useRef<HTMLElement | null>(null);
  const verifyTriggerRef = useRef<HTMLElement | null>(null);
  const [verifyRequest, setVerifyRequest] = useState<BuildingRankVerifyRequest | null>(null);
  const pendingFullOnCivRef = useRef(false);
  const lastCivPickRef = useRef<string | null | undefined>(undefined);
  const currentBuildingId = b?.id ?? null;
  const [scopeBuildingId, setScopeBuildingId] = useState<number | null>(currentBuildingId);
  const modalScopeKey = `${currentBuildingId ?? ''}|${loc.key}|${loc.search}`;
  const [scopeModalKey, setScopeModalKey] = useState(modalScopeKey);

  if (scopeBuildingId !== currentBuildingId) {
    setScopeBuildingId(currentBuildingId);
    setHoldersModal(null);
    setVerifyRequest(null);
    setFocusUnlock(false);
    setUnlockNotice(null);
    setWorkspaceFocusIntent(null);
  }
  if (scopeModalKey !== modalScopeKey) {
    setScopeModalKey(modalScopeKey);
    setHoldersModal(null);
  }

  useEffect(() => {
    holdersTriggerRef.current = null;
  }, [modalScopeKey]);

  const cancelWorkspaceFocus = useCallback(() => {
    activeFocusCleanupRef.current?.();
    activeFocusCleanupRef.current = null;
    setWorkspaceFocusIntent(null);
  }, []);

  useEffect(() => {
    pendingFullOnCivRef.current = false;
    return () => { clearBuildingCivGuide(); activeFocusCleanupRef.current?.(); activeFocusCleanupRef.current = null; };
  }, [currentBuildingId]);

  useEffect(() => {
    if (tab === 'garrison' && b && !host) nav({ pathname: loc.pathname, search: patchBuildingSearch(loc.search, { tab: 'ov' }) }, { replace: true });
  }, [tab, b, host, nav, loc.pathname, loc.search]);

  useEffect(() => {
    if (!scrollRequest || scrollRequest.seq === lastScrolledSeq.current) return;
    const node = document.getElementById(scrollRequest.target);
    if (!node) return;
    lastScrolledSeq.current = scrollRequest.seq;
    node.scrollIntoView({ block: 'start', behavior: scrollRequest.smooth ? preferredScrollBehavior() : 'auto' });
    if (scrollRequest.focusHeading) focusSectionHeading(node);
  }, [scrollRequest, loc.search, tab, b?.id]);

  useEffect(() => {
    if (!b || !workspaceFocusIntent || workspaceFocusIntent.buildingId !== b.id || workspaceFocusIntent.seq === consumedFocusSeqRef.current) return;
    if (view.surface !== workspaceFocusIntent.targetSurface || (tab === 'garrison' && !host)) return;
    consumedFocusSeqRef.current = workspaceFocusIntent.seq;
    scrolledSurfaceRef.current = view.surface === 'sim' || view.surface === 'garrison' ? `${b.id}:${view.surface}` : null;
    activeFocusCleanupRef.current?.();
    const cleanup = runWorkspaceFocusIntent(workspaceFocusIntent);
    activeFocusCleanupRef.current = cleanup;
    return () => { cleanup(); if (activeFocusCleanupRef.current === cleanup) activeFocusCleanupRef.current = null; };
  }, [b, host, tab, view.surface, workspaceFocusIntent]);

  const nonHistoryAnchorTarget =
    b && !(tab === 'garrison' && !host)
      ? view.surface === 'overview' && view.anchor && view.anchor !== 'history'
        ? ANCHOR[view.anchor]
        : view.surface === 'overview' && loc.hash === `#${POP_ANCHOR}`
          ? POP_ANCHOR
          : null
      : null;
  const { activation: anchorActivation } = useAnchorActivation({
    entityId: b?.id,
    targetId: nonHistoryAnchorTarget,
    enabled: Boolean(nonHistoryAnchorTarget),
  });
  useSettledAnchorScroll({
    targetId: nonHistoryAnchorTarget,
    key: anchorActivation?.key ?? '',
    enabled: Boolean(anchorActivation && nonHistoryAnchorTarget),
    resourcesReady: Boolean(b && core && (!civ || trees)),
  });

  useEffect(() => {
    if (!b || (tab === 'garrison' && !host)) return;
    const next = buildingSurface(tab, host);
    if (next.surface === 'sim' || next.surface === 'garrison') {
      if (suppressAnchorOnHistoryPop) return;
      const surfaceKey = `${b.id}:${next.surface}`;
      if (scrolledSurfaceRef.current === surfaceKey) return;
      scrolledSurfaceRef.current = surfaceKey;
      const targetId = focusUnlock && next.surface === 'sim' ? 'building-shape-unlock-panel' : (routeScrollTarget ?? (next.surface === 'sim' ? 'building-sim' : 'building-garrison'));
      document.getElementById(targetId)?.scrollIntoView({ block: 'start' });
      return;
    }
    scrolledSurfaceRef.current = null;
  }, [b, tab, host, routeScrollTarget, focusUnlock, suppressAnchorOnHistoryPop]);

  const scrollTo = useCallback((target: string, focusHeading = false, smooth = false) => {
    const node = document.getElementById(target);
    if (node) {
      node.scrollIntoView({ block: 'start', behavior: smooth ? preferredScrollBehavior() : 'auto' });
      if (focusHeading) focusSectionHeading(node);
    } else {
      setScrollRequest((prev) => ({ target, seq: (prev?.seq ?? 0) + 1, focusHeading, smooth }));
    }
  }, []);

  const go = (patch: Record<string, string | null>, replace = false) => {
    if (patch.civ !== undefined) setUnlockNotice(null);
    nav({ pathname: loc.pathname, search: patchBuildingSearch(loc.search, patch) }, replace ? { replace: true } : undefined);
  };

  const triggerWorkspace = (kind: WorkspaceFocusIntent['kind'], targetSurface: WorkspaceFocusIntent['targetSurface'], tabParam: string, unlock = false) => {
    if (!b || (targetSurface === 'garrison' && !host)) return;
    if (kind === 'unlock' || kind === 'return' || targetSurface !== 'sim') setFocusUnlock(unlock);
    workspaceFocusSeqRef.current += 1;
    setWorkspaceFocusIntent({ buildingId: b.id, seq: workspaceFocusSeqRef.current, kind, targetSurface });
    if (view.surface !== targetSurface) go({ tab: tabParam });
  };

  const openWorkspaceSurface = (target: 'sim' | 'garrison') => triggerWorkspace(target, target, target, false);
  const openUnlockPanel = () => triggerWorkspace('unlock', 'sim', 'sim', true);
  const returnToOverview = () => triggerWorkspace('return', 'overview', 'ov', false);

  const handleCivChange = (en: string) => {
    if (!core || !b || !condition) return;
    lastCivPickRef.current = en || null;
    if (!en) {
      pendingFullOnCivRef.current = false;
      go({
        ...buildBuildingConditionPatch({ civ: null }),
        gv: null,
        gtechs: null,
        army: null,
        garrison: null,
        hv: null,
        u: null,
        entry: null,
        htechs: null,
        current: null,
        target: null,
      });
      setLiveStatus('已恢复基础属性。');
      return;
    }
    const nextCivZh = civByEn(en)?.zh ?? en;
    if (view.surface === 'garrison' && healCivChangeRef.current?.(en)) {
      pendingFullOnCivRef.current = false;
      setUnlockNotice(null);
      setLiveStatus(`已选择${nextCivZh}。`);
      return;
    }
    const wantFull = pendingFullOnCivRef.current || condition.profile === 'full';
    pendingFullOnCivRef.current = false;
    if (wantFull) {
      go(buildBuildingConditionPatch({ civ: en, age: 4, profile: 'full' }));
      setLiveStatus(`已选择${nextCivZh}，切换为帝王满科技。`);
      return;
    }
    if (condition.profile === 'custom' && trees) {
      const normalized = resolveBuildingCondition({ core, trees, building: b, search: patchBuildingSearch(loc.search, { civ: en }), surface: view.surface });
      go(buildBuildingConditionPatch({ civ: en, age: normalized.age, profile: normalized.selectedTechIds.length > 0 ? 'custom' : 'base', techs: normalized.selectedTechIds }));
      setLiveStatus(
        normalized.removedTechs.length > 0
          ? `已选择${nextCivZh}，已移除不适用的科技。`
          : normalized.ageAdjustedTo !== null
            ? `已选择${nextCivZh}，已调整至${AGE_ZH[normalized.ageAdjustedTo] ?? ''}。`
            : `已选择${nextCivZh}。`,
      );
      return;
    }
    go({ civ: en, ...(params.get('profile') === 'full' ? { profile: null } : {}) });
    setLiveStatus(`已选择${nextCivZh}。`);
  };

  const handleCivClose = (reason: CivPickerCloseReason) => {
    if (reason !== 'select') pendingFullOnCivRef.current = false;
    const picked = lastCivPickRef.current;
    lastCivPickRef.current = undefined;
    settleBuildingCivGuide(reason, picked);
  };

  const handleSelectBase = () => {
    if (!civ || !condition) { setLiveStatus('当前已显示基础属性。'); return; }
    go(buildBuildingConditionPatch({ civ, age: condition.age, profile: 'base' }), true);
    setLiveStatus('已切换为基础属性。');
  };

  const handleSelectFull = (trigger: HTMLElement | null) => {
    if (!civ) {
      if (singleOwnerEn) {
        go(buildBuildingConditionPatch({ civ: singleOwnerEn, age: 4, profile: 'full' }));
        setLiveStatus(`已选${singleOwnerZh}，切换为帝王满科技。`);
        return;
      }
      pendingFullOnCivRef.current = true;
      openBuildingCivFrom('building-core', trigger);
      return;
    }
    go(buildBuildingConditionPatch({ civ, age: 4, profile: 'full' }), true);
    setLiveStatus(`已切换为${civByEn(civ)?.zh ?? civ}帝王满科技。`);
  };

  const handleSelectAge = (nextAge: number) => {
    if (!civ || !core || !b || !condition) return;
    if (condition.profile === 'full' || (condition.profile === 'custom' && trees)) {
      const probePatch = condition.profile === 'full' ? buildBuildingConditionPatch({ civ, age: nextAge, profile: 'custom', techs: condition.selectedTechIds }) : { age: String(nextAge) };
      const normalized = trees ? resolveBuildingCondition({ core, trees, building: b, search: patchBuildingSearch(loc.search, probePatch), surface: view.surface }) : null;
      const kept = normalized?.selectedTechIds ?? [];
      const finalAge = condition.profile === 'custom' && normalized ? normalized.age : nextAge;
      go(buildBuildingConditionPatch({ civ, age: finalAge, profile: kept.length > 0 ? 'custom' : 'base', techs: kept }), true);
      setLiveStatus(normalized && normalized.removedTechs.length > 0 ? `已切换至${AGE_ZH[finalAge]}，已移除不适用的科技。` : `已切换至${AGE_ZH[finalAge]}。`);
      return;
    }
    go({ age: String(nextAge) }, true);
    setLiveStatus(`已切换至${AGE_ZH[nextAge]}。`);
  };

  const handleRequestChangeCiv = (trigger: HTMLElement | null) => {
    if (singleOwnerEn) { go(buildBuildingConditionPatch({ civ: singleOwnerEn })); setLiveStatus(`已选${singleOwnerZh}。`); return; }
    openBuildingCivFrom('building-core', trigger);
  };

  const handleGuideSelect = (target: BuildingToolTarget, trigger: HTMLElement | null) => {
    if (!b) return;
    const targetAnchorId = target === 'construction' ? 'building-construction-entry' : 'building-healing-entry';
    const targetLabel = target === 'construction' ? '比较多人施工' : '算驻军回血';
    if (singleOwnerEn) {
      const ownerZh = singleOwnerZh ?? singleOwnerEn;
      setUnlockNotice({ scopeKey: `${b.id}:${singleOwnerEn}`, civName: ownerZh, targetLabel, fromUnavailable: Boolean(unavailableCiv) });
      setLiveStatus(`已选${ownerZh}。点「${targetLabel}」进入。`);
      nav({ pathname: loc.pathname, search: patchBuildingSearch(loc.search, { civ: singleOwnerEn }) });
      focusBuildingElementAfterRender(targetAnchorId);
      return;
    }
    openBuildingCivFrom(targetAnchorId, trigger);
  };

  const handleHeroJump = (target: BuildingHeroJumpTarget) => {
    if (target === 'building-history') {
      activateHistory();
      if (tab !== 'history') go({ tab: 'history' });
      scrollTo('building-history', true);
      return;
    }
    if (view.surface !== 'overview') go({ tab: 'ov' });
    scrollTo(target, true);
  };

  const requestVerify = (trigger: HTMLElement | null, payload: Omit<BuildingRankVerifyRequest, 'seq' | 'currentCiv'>) => {
    verifyTriggerRef.current = trigger;
    if (view.surface !== 'overview') go({ tab: 'ov' });
    setHoldersModal(null);
    setVerifyRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, currentCiv: civ, ...payload }));
  };

  const handleVerifyAxis = (portrait: BuildingPeakPortraitViewModel, axis: BuildingPeakAxisKey, trigger: HTMLElement | null) =>
    requestVerify(trigger, { mode: 'peak', age: 4, axis, targetCivs: portrait.cells.find((c) => c.key === axis)?.holders.map((h) => h.civ) ?? [], returnLabel: '返回画像' });

  const handleCompareCurrentAgeCost = (trigger: HTMLElement | null) =>
    condition && requestVerify(trigger, { mode: 'cost', age: condition.age, targetCivs: civ ? [civ] : [], returnLabel: '返回造价' });

  const handleReturnFromVerify = () => {
    const trigger = verifyTriggerRef.current;
    if (trigger?.isConnected) { trigger.scrollIntoView({ block: 'center' }); trigger.focus({ preventScroll: true }); }
    else scrollTo('building-core');
  };

  const openHoldersModal = useCallback((buildingId: number, axis: BuildingPeakAxisKey, trigger: HTMLElement | null) => {
    holdersTriggerRef.current = trigger;
    setHoldersModal({ buildingId, axis });
  }, []);
  const closeHoldersModal = useCallback(() => {
    const trigger = holdersTriggerRef.current;
    setHoldersModal(null);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, []);
  const pickCivFromHoldersModal = (nextCivEn: string) => {
    holdersTriggerRef.current = null;
    setHoldersModal(null);
    handleCivChange(nextCivEn);
  };
  const verifyFromHoldersModal = (portrait: BuildingPeakPortraitViewModel, axis: BuildingPeakAxisKey) => handleVerifyAxis(portrait, axis, holdersTriggerRef.current);

  return {
    unlockNotice, liveStatus, setLiveStatus, focusUnlock, setFocusUnlock, holdersModal, openHoldersModal, closeHoldersModal,
    pickCivFromHoldersModal, verifyFromHoldersModal, verifyRequest, scrollTo, go, openWorkspaceSurface, openUnlockPanel,
    returnToOverview, cancelWorkspaceFocus, handleCivChange, handleCivClose, handleSelectBase, handleSelectFull,
    handleSelectAge, handleRequestChangeCiv, handleGuideSelect, handleHeroJump, handleVerifyAxis, handleCompareCurrentAgeCost, handleReturnFromVerify,
  };
}
