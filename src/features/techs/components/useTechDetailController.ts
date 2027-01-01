import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civs, coreCache, loadCore, loadTrees, treesCache } from '../../../data';
import { civStatus } from '../../../domain/civStatus';
import { buildTechCostChangeView, buildTechPopulationChangeView } from '../../../domain/techDetailCost';
import { applyTechCivFilter, listedGroupCount, techEffectEntries } from '../../../domain/techDetailView';
import { useAnchorActivation, useSettledAnchorScroll } from '../../../shared/ui/useSettledAnchorScroll';
import { useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import { useLazyResource } from '../../../shared/utils/useCoreTrees';
import {
  availableTechTabs,
  buildCleanTechShareSearch,
  buildTechDetailSearch,
  captureTechDetailReturn,
  consumeTechDetailReturn,
  parseTechDetailQuery,
  TECH_TAB_TO_SECTION_ID,
  type TechGroupSlug,
  type TechQueryPatch,
  type TechTabSlug,
} from '../logic/techDetailQuery';
import { resolveTargetEntry } from '../logic/techDetailSummary';

type ResearchEngineMod = typeof import('../logic/techResearchEngine');
type InlineSimEngineMod = typeof import('../logic/techInlineSimEngine');
let researchModCache: ResearchEngineMod | null = null;
let simModCache: InlineSimEngineMod | null = null;
const loadResearchEngine = (): Promise<ResearchEngineMod> =>
  researchModCache ? Promise.resolve(researchModCache) : import('../logic/techResearchEngine').then((m) => (researchModCache = m));
const loadInlineSimEngine = (): Promise<InlineSimEngineMod> =>
  simModCache ? Promise.resolve(simModCache) : import('../logic/techInlineSimEngine').then((m) => (simModCache = m));

export function useTechDetailController(idParam: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const {
    transitionSeq,
    currentEntryId,
    isTrueHistoryPop,
    isTransitionCancelled,
    subscribeTransitionCancel,
    reserveOwner,
    claimOwner,
    releaseReservation,
    completeOwnerScroll,
  } = useRouteScrollContext();

  const coreRes = useLazyResource(coreCache, loadCore, true);
  const core = coreRes.data;
  const numericId = /^[1-9]\d*$/.test(idParam) ? Number(idParam) : NaN;
  const tech = core && Number.isSafeInteger(numericId) ? core.techById[numericId] : undefined;

  const treesRes = useLazyResource(treesCache, loadTrees, Boolean(tech));
  const trees = treesRes.data;
  const researchRes = useLazyResource(researchModCache, loadResearchEngine, Boolean(tech));
  const researchMod = researchRes.data;

  const rawEntries = useMemo(() => (tech && core ? techEffectEntries(tech, core.units, core.buildings) : []), [tech, core]);
  const costChanges = useMemo(() => (tech && core ? buildTechCostChangeView(tech, rawEntries.length > 0, core, trees) : null), [tech, rawEntries.length, core, trees]);
  const popChanges = useMemo(() => (tech && core ? buildTechPopulationChangeView(tech, rawEntries.length > 0, core, trees) : null), [tech, rawEntries.length, core, trees]);
  const ageTech: 101 | 102 | 103 | null = tech && (tech.id === 101 || tech.id === 102 || tech.id === 103) ? tech.id : null;
  const hasNotes = Boolean(tech && (tech.desc.trim() || tech.id === 93 || ageTech !== null || tech.id === 884));

  const validTabs = useMemo(
    () => (tech ? availableTechTabs(tech, { hasCostChanges: Boolean(costChanges), hasPopChanges: Boolean(popChanges), hasAffects: rawEntries.length > 0, hasNotes }) : new Set<TechTabSlug>()),
    [tech, costChanges, popChanges, rawEntries.length, hasNotes],
  );
  const parsed = useMemo(() => parseTechDetailQuery(location.search, core, validTabs), [location.search, core, validTabs]);
  const selectedCiv = parsed.hasConditionError ? '' : parsed.civ;
  const selectedAge = parsed.hasConditionError ? null : parsed.age;
  const selectedTarget = parsed.target;

  const shouldLoadSim = Boolean(tech && selectedTarget && selectedCiv && !parsed.hasConditionError);
  const simRes = useLazyResource(simModCache, loadInlineSimEngine, shouldLoadSim);
  const simMod = simRes.data;

  const qualification = useMemo(() => (tech && core && trees && researchMod && selectedCiv ? researchMod.evaluateTechQualification(tech, selectedCiv, trees, core) : null), [tech, core, trees, researchMod, selectedCiv]);
  const conflictEntries = useMemo(() => (tech && researchMod ? researchMod.detectTechQualificationConflicts(tech, trees) : []), [tech, researchMod, trees]);
  const relations = useMemo(() => (tech && core && researchMod ? researchMod.buildTechRelations(tech, core, selectedCiv, qualification, trees) : null), [tech, core, researchMod, selectedCiv, qualification, trees]);

  const civFilteredEntries = useMemo(() => {
    if (!tech || !core || !selectedCiv) return rawEntries;
    if (!trees || qualification?.status !== 'available') return [];
    const filtered = applyTechCivFilter(selectedCiv, tech.civs, civs.map((c) => c.en), rawEntries, civStatus(trees, selectedCiv));
    return filtered.kind === 'narrowed' || filtered.kind === 'all' ? filtered.entries : [];
  }, [tech, core, rawEntries, selectedCiv, trees, qualification?.status]);

  const allGroupCount = useMemo(() => (core && rawEntries.length > 0 ? listedGroupCount(rawEntries, core.units, core.unitById, core.fam) : 0), [core, rawEntries]);
  const scopeGroupCount = useMemo(
    () => (core && selectedCiv && qualification?.status === 'available' ? listedGroupCount(civFilteredEntries, core.units, core.unitById, core.fam) : null),
    [core, selectedCiv, qualification?.status, civFilteredEntries],
  );

  const [activeRuleState, setActiveRuleState] = useState<{ techId: number | null; target: string; ruleId: string } | null>(null);
  const activeRuleId = tech && selectedTarget && activeRuleState && activeRuleState.techId === tech.id && activeRuleState.target === selectedTarget.raw ? activeRuleState.ruleId : null;
  const matchedTargetEntry = useMemo(() => resolveTargetEntry(selectedCiv ? civFilteredEntries : rawEntries, selectedTarget, activeRuleId), [selectedTarget, selectedCiv, civFilteredEntries, rawEntries, activeRuleId]);

  const simResult = useMemo(() => {
    if (!tech || !core || !selectedTarget || !matchedTargetEntry) return null;
    if (!selectedCiv) {
      const obj = selectedTarget.kind === 'u' ? core.unitById[selectedTarget.id] : core.buildingById[selectedTarget.id];
      return { kind: 'needs-civ' as const, targetName: obj?.zh ?? selectedTarget.raw };
    }
    if (!trees || !simMod || !qualification || qualification.status !== 'available') return null;
    return simMod.evaluateTechInlineSim({ tech, entry: matchedTargetEntry, targetKind: selectedTarget.kind, targetId: selectedTarget.id, civEn: selectedCiv, selectedAge, techEarliestAge: qualification.earliestAge, core, trees });
  }, [tech, core, selectedTarget, matchedTargetEntry, selectedCiv, trees, simMod, qualification, selectedAge]);

  const highlightedAge = simResult && simResult.kind === 'ready' ? simResult.simAge : null;
  const priceSchedule = useMemo(() => (tech && researchMod && qualification ? researchMod.buildTechPriceSchedule(tech, qualification, selectedAge, highlightedAge) : null), [tech, researchMod, qualification, selectedAge, highlightedAge]);

  const [excludedNoticeState, setExcludedNoticeState] = useState<{ techId: number | null; text: string }>({ techId: null, text: '' });
  const excludedNotice = tech && excludedNoticeState.techId === tech.id ? excludedNoticeState.text : '';
  const setExcludedNotice = useCallback((text: string) => setExcludedNoticeState({ techId: tech?.id ?? null, text }), [tech?.id]);
  const [returnExpandState, setReturnExpandState] = useState<{ key: string; all: boolean; lineKey: string | null }>({ key: '', all: false, lineKey: null });

  const patchQuery = useCallback(
    (patch: TechQueryPatch) => {
      if (!tech) return;
      navigate({ pathname: `/tech/${tech.id}`, search: buildTechDetailSearch(location.search, patch) }, { replace: true, state: location.state });
    },
    [tech, location.search, location.state, navigate],
  );

  const handleCivChange = useCallback(
    (nextCiv: string) => {
      setExcludedNotice('');
      if (!tech || !core) return;
      if (selectedTarget && nextCiv && trees) {
        const qual = researchMod?.evaluateTechQualification(tech, nextCiv, trees, core);
        let stillInList = false;
        if (qual?.status === 'available') {
          const nextFilter = applyTechCivFilter(nextCiv, tech.civs, civs.map((c) => c.en), rawEntries, civStatus(trees, nextCiv));
          const nextPool = nextFilter.kind === 'narrowed' ? nextFilter.entries : [];
          stillInList = nextPool.some((entry) => (selectedTarget.kind === 'u' ? entry.units.some((u) => u.id === selectedTarget.id) : entry.buildings.some((b) => b.id === selectedTarget.id)));
        }
        if (!stillInList) {
          const obj = selectedTarget.kind === 'u' ? core.unitById[selectedTarget.id] : core.buildingById[selectedTarget.id];
          setExcludedNotice(`${obj?.zh ?? selectedTarget.raw}已不在当前名单，已清除选择。`);
          patchQuery({ civ: nextCiv || null, target: null });
          return;
        }
      }
      patchQuery({ civ: nextCiv || null });
    },
    [tech, core, selectedTarget, trees, researchMod, rawEntries, patchQuery, setExcludedNotice],
  );

  const handleAgeChange = useCallback((nextAge: number | null) => patchQuery({ age: nextAge }), [patchQuery]);
  const handleGroupChange = useCallback((nextGroup: TechGroupSlug | null) => patchQuery({ group: nextGroup }), [patchQuery]);
  const handleQuerySubmit = useCallback((nextQ: string) => patchQuery({ q: nextQ || null }), [patchQuery]);
  const handleClearFilters = useCallback(() => patchQuery({ q: null, group: null }), [patchQuery]);
  const handleSelectTarget = useCallback(
    (token: string | null, ruleId?: string | null) => {
      setExcludedNotice('');
      setActiveRuleState(token && ruleId && tech ? { techId: tech.id, target: token, ruleId } : null);
      patchQuery({ target: token });
    },
    [patchQuery, setExcludedNotice, tech],
  );
  const handleRemoveErrorParam = useCallback(
    (key: string, idx: number, container: HTMLElement | null) => {
      patchQuery({ removeKey: key });
      window.requestAnimationFrame(() => {
        const btns = container?.querySelectorAll<HTMLButtonElement>('[data-t="remove-param-btn"]');
        if (btns && btns.length > 0) btns[Math.min(idx, btns.length - 1)]?.focus();
        else document.querySelector<HTMLElement>('#tech h1')?.focus?.({ preventScroll: true });
      });
    },
    [patchQuery],
  );

  useEffect(() => {
    if (!tech || !isTrueHistoryPop) return;
    if (isTransitionCancelled(transitionSeq)) {
      consumeTechDetailReturn(currentEntryId, tech.id);
      completeOwnerScroll('tech-affects-return', transitionSeq);
      return;
    }
    const anchor = consumeTechDetailReturn(currentEntryId, tech.id);
    if (!anchor) {
      releaseReservation('tech-affects-return');
      return;
    }
    claimOwner('tech-affects-return', transitionSeq);
    let cancelled = false;
    let innerFrame = 0;
    let frame = 0;
    const unsubscribe = subscribeTransitionCancel(transitionSeq, () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame(frame);
      if (innerFrame) window.cancelAnimationFrame(innerFrame);
      frame = 0;
      innerFrame = 0;
      completeOwnerScroll('tech-affects-return', transitionSeq);
    });
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      setReturnExpandState({ key: currentEntryId, all: anchor.expandedAll, lineKey: anchor.expandedLineKey ?? null });
      let attempts = 0;
      const locateAndFocus = () => {
        innerFrame = 0;
        if (cancelled || isTransitionCancelled(transitionSeq)) return;
        const trigger = document.querySelector<HTMLElement>(anchor.triggerSelector);
        if (trigger?.isConnected) {
          const desiredTop = Math.max(140, Math.min(window.innerHeight - 80, anchor.topOffset));
          const delta = trigger.getBoundingClientRect().top - desiredTop;
          if (Math.abs(delta) > 2) window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'auto' });
          trigger.focus({ preventScroll: true });
          completeOwnerScroll('tech-affects-return', transitionSeq);
          return;
        }
        if ((anchor.expandedAll || anchor.expandedLineKey) && attempts < 4) {
          attempts += 1;
          innerFrame = window.requestAnimationFrame(locateAndFocus);
          return;
        }
        const heading = document.querySelector<HTMLElement>('#affects h2');
        heading?.scrollIntoView({ block: 'start' });
        heading?.focus({ preventScroll: true });
        setExcludedNotice('原对象已不在名单中，已返回作用对象。');
        completeOwnerScroll('tech-affects-return', transitionSeq);
      };
      innerFrame = window.requestAnimationFrame(locateAndFocus);
    });
    return () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame(frame);
      if (innerFrame) window.cancelAnimationFrame(innerFrame);
      unsubscribe();
    };
  }, [tech, isTrueHistoryPop, currentEntryId, transitionSeq, isTransitionCancelled, subscribeTransitionCancel, claimOwner, releaseReservation, completeOwnerScroll, setExcludedNotice]);

  const handleCaptureLeave = useCallback(
    (opts: { rowKey: string; triggerSelector: string; expandedAll: boolean; expandedLineKey?: string; event: MouseEvent<HTMLAnchorElement> }) => {
      if (!tech) return;
      reserveOwner({
        ownerId: 'tech-affects-return',
        mode: 'return-pop',
        sourceEntryId: currentEntryId,
        sourcePageKey: `detail:tech:${tech.id}`,
      });
      captureTechDetailReturn(currentEntryId, {
        techId: tech.id,
        rowKey: opts.rowKey,
        triggerSelector: opts.triggerSelector,
        topOffset: opts.event.currentTarget.getBoundingClientRect().top,
        expandedAll: opts.expandedAll,
        expandedLineKey: opts.expandedLineKey,
        scrollY: window.scrollY,
      });
    },
    [tech, currentEntryId, reserveOwner],
  );

  const activeTabSectionId = parsed.tab ? TECH_TAB_TO_SECTION_ID[parsed.tab] : null;
  const { activation, activate } = useAnchorActivation({
    entityId: tech?.id,
    targetId: activeTabSectionId,
    enabled: Boolean(tech && activeTabSectionId),
  });
  useSettledAnchorScroll({
    targetId: activeTabSectionId,
    key: activation?.key ?? '',
    enabled: Boolean(activation && activeTabSectionId),
    resourcesReady: Boolean(core && (!selectedCiv || trees)),
  });

  const prevTechIdRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!tech || prevTechIdRef.current === tech.id) return;
    prevTechIdRef.current = tech.id;
  }, [tech, navigationType]);

  const jumpToChapter = useCallback(
    (tabSlug: TechTabSlug) => {
      const sectionId = TECH_TAB_TO_SECTION_ID[tabSlug];
      patchQuery({ tab: tabSlug });
      activate();
      window.requestAnimationFrame(() => {
        const el = document.getElementById(sectionId);
        if (!el) return;
        el.scrollIntoView({ block: 'start' });
        el.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
      });
    },
    [patchQuery, activate],
  );

  const handleRetryResearch = useCallback(() => { if (treesRes.error) treesRes.retry(); if (researchRes.error) researchRes.retry(); }, [treesRes, researchRes]);
  const scrollToElement = useCallback((idAttr: string, focusSelector?: string) => {
    const el = document.getElementById(idAttr);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    if (focusSelector) window.requestAnimationFrame(() => el.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true }));
  }, []);

  const handleToolCta = useCallback(() => {
    if (rawEntries.length === 0) { jumpToChapter('notes'); return; }
    if (qualification?.status !== 'available' || priceSchedule?.kind === 'too-early') { scrollToElement('affects', 'h2'); return; }
    if (selectedTarget) {
      const panel = document.querySelector<HTMLElement>('[data-t="inline-sim-panel"]');
      if (panel) { panel.scrollIntoView({ block: 'center' }); panel.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true }); return; }
    }
    scrollToElement('affects', '.td-aff-search-input');
  }, [rawEntries.length, jumpToChapter, qualification?.status, priceSchedule?.kind, selectedTarget, scrollToElement]);

  return {
    location, currentEntryId, coreRes, core, tech, treesRes, trees, researchRes, researchMod, simRes, simMod, shouldLoadSim,
    rawEntries, civFilteredEntries, costChanges, popChanges, ageTech, hasNotes, parsed, selectedCiv, selectedAge,
    selectedTarget, activeRuleId, qualification, conflictEntries, relations, allGroupCount, scopeGroupCount,
    simResult, priceSchedule, excludedNotice, returnExpandState,
    cleanShareSearch: buildCleanTechShareSearch(parsed),
    affectsHref: buildTechDetailSearch(location.search, { tab: 'affects' }),
    handleCivChange, handleAgeChange, handleGroupChange, handleQuerySubmit, handleClearFilters, handleSelectTarget,
    handleRemoveErrorParam, handleCaptureLeave, jumpToChapter, handleRetryResearch, scrollToElement, handleToolCta,
  };
}
