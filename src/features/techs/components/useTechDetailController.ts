import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civs, coreCache, loadCore, loadTrees, treesCache } from '../../../data';
import { civStatus } from '../../../domain/civStatus';
import { buildTechCostChangeView, buildTechPopulationChangeView } from '../../../domain/techDetailCost';
import { applyTechCivFilter, listedGroupCount, techEffectEntries } from '../../../domain/techDetailView';
import { useAnchorActivation, useSettledAnchorScroll } from '../../../shared/ui/useSettledAnchorScroll';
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

function loadResearchEngine(): Promise<ResearchEngineMod> {
  if (researchModCache) return Promise.resolve(researchModCache);
  return import('../logic/techResearchEngine').then((mod) => {
    researchModCache = mod;
    return mod;
  });
}

function loadInlineSimEngine(): Promise<InlineSimEngineMod> {
  if (simModCache) return Promise.resolve(simModCache);
  return import('../logic/techInlineSimEngine').then((mod) => {
    simModCache = mod;
    return mod;
  });
}

export function useTechDetailController(idParam: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();

  const coreRes = useLazyResource(coreCache, loadCore, true);
  const core = coreRes.data;
  const numericId = /^[1-9]\d*$/.test(idParam) ? Number(idParam) : NaN;
  const tech = core && Number.isSafeInteger(numericId) ? core.techById[numericId] : undefined;

  const treesRes = useLazyResource(treesCache, loadTrees, Boolean(tech));
  const trees = treesRes.data;

  const researchRes = useLazyResource(researchModCache, loadResearchEngine, Boolean(tech));
  const researchMod = researchRes.data;

  const rawEntries = useMemo(() => (tech && core ? techEffectEntries(tech, core.units, core.buildings) : []), [tech, core]);
  const costChanges = useMemo(
    () => (tech && core ? buildTechCostChangeView(tech, rawEntries.length > 0, core, trees) : null),
    [tech, rawEntries.length, core, trees],
  );
  const popChanges = useMemo(
    () => (tech && core ? buildTechPopulationChangeView(tech, rawEntries.length > 0, core, trees) : null),
    [tech, rawEntries.length, core, trees],
  );
  const ageTech: 101 | 102 | 103 | null = tech && (tech.id === 101 || tech.id === 102 || tech.id === 103) ? tech.id : null;
  const hasNotes = Boolean(tech && (tech.desc.trim() || tech.id === 93 || ageTech !== null || tech.id === 884));

  const validTabs = useMemo(
    () =>
      tech
        ? availableTechTabs(tech, {
            hasCostChanges: Boolean(costChanges),
            hasPopChanges: Boolean(popChanges),
            hasAffects: rawEntries.length > 0,
            hasNotes,
          })
        : new Set<TechTabSlug>(),
    [tech, costChanges, popChanges, rawEntries.length, hasNotes],
  );

  const parsed = useMemo(() => parseTechDetailQuery(location.search, core, validTabs), [location.search, core, validTabs]);

  const selectedCiv = parsed.hasConditionError ? '' : parsed.civ;
  const selectedAge = parsed.hasConditionError ? null : parsed.age;
  const selectedTarget = parsed.target;

  const shouldLoadSim = Boolean(tech && selectedTarget && selectedCiv && !parsed.hasConditionError);
  const simRes = useLazyResource(simModCache, loadInlineSimEngine, shouldLoadSim);
  const simMod = simRes.data;

  const qualification = useMemo(() => {
    if (!tech || !core || !trees || !researchMod || !selectedCiv) return null;
    return researchMod.evaluateTechQualification(tech, selectedCiv, trees, core);
  }, [tech, core, trees, researchMod, selectedCiv]);

  const conflictCivs = useMemo(() => {
    if (!tech || !researchMod) return [];
    return researchMod.detectTechQualificationConflicts(tech, trees);
  }, [tech, researchMod, trees]);

  const relations = useMemo(() => {
    if (!tech || !core || !researchMod) return null;
    return researchMod.buildTechRelations(tech, core, selectedCiv, qualification, trees);
  }, [tech, core, researchMod, selectedCiv, qualification, trees]);

  const civFilteredEntries = useMemo(() => {
    if (!tech || !core) return rawEntries;
    if (!selectedCiv) return rawEntries;
    if (!trees || qualification?.status !== 'available') return [];
    const status = civStatus(trees, selectedCiv);
    const filtered = applyTechCivFilter(
      selectedCiv,
      tech.civs,
      civs.map((c) => c.en),
      rawEntries,
      status,
    );
    return filtered.kind === 'narrowed' || filtered.kind === 'all' ? filtered.entries : [];
  }, [tech, core, rawEntries, selectedCiv, trees, qualification?.status]);

  const allGroupCount = useMemo(
    () => (core && rawEntries.length > 0 ? listedGroupCount(rawEntries, core.units, core.unitById, core.fam) : 0),
    [core, rawEntries],
  );
  const scopeGroupCount = useMemo(
    () => (core && selectedCiv && qualification?.status === 'available' ? listedGroupCount(civFilteredEntries, core.units, core.unitById, core.fam) : null),
    [core, selectedCiv, qualification?.status, civFilteredEntries],
  );

  const [activeRuleState, setActiveRuleState] = useState<{ techId: number | null; target: string; ruleId: string } | null>(null);
  const activeRuleId =
    tech && selectedTarget && activeRuleState && activeRuleState.techId === tech.id && activeRuleState.target === selectedTarget.raw
      ? activeRuleState.ruleId
      : null;

  const matchedTargetEntry = useMemo(() => {
    const pool = selectedCiv ? civFilteredEntries : rawEntries;
    return resolveTargetEntry(pool, selectedTarget, activeRuleId);
  }, [selectedTarget, selectedCiv, civFilteredEntries, rawEntries, activeRuleId]);

  const simResult = useMemo(() => {
    if (!tech || !core || !selectedTarget || !matchedTargetEntry) return null;
    if (!selectedCiv) {
      const obj = selectedTarget.kind === 'u' ? core.unitById[selectedTarget.id] : core.buildingById[selectedTarget.id];
      return { kind: 'needs-civ' as const, targetName: obj?.zh ?? selectedTarget.raw };
    }
    if (!trees || !simMod || !qualification || qualification.status !== 'available') return null;
    return simMod.evaluateTechInlineSim({
      tech,
      entry: matchedTargetEntry,
      targetKind: selectedTarget.kind,
      targetId: selectedTarget.id,
      civEn: selectedCiv,
      selectedAge,
      techEarliestAge: qualification.earliestAge,
      core,
      trees,
    });
  }, [tech, core, selectedTarget, matchedTargetEntry, selectedCiv, trees, simMod, qualification, selectedAge]);

  const highlightedAge = simResult && simResult.kind === 'ready' ? simResult.simAge : null;

  const priceSchedule = useMemo(() => {
    if (!tech || !researchMod || !qualification) return null;
    return researchMod.buildTechPriceSchedule(tech, qualification, selectedAge, highlightedAge);
  }, [tech, researchMod, qualification, selectedAge, highlightedAge]);

  const [excludedNoticeState, setExcludedNoticeState] = useState<{ techId: number | null; text: string }>({ techId: null, text: '' });
  const excludedNotice = tech && excludedNoticeState.techId === tech.id ? excludedNoticeState.text : '';
  const setExcludedNotice = useCallback((text: string) => setExcludedNoticeState({ techId: tech?.id ?? null, text }), [tech?.id]);
  const [returnExpandState, setReturnExpandState] = useState<{ key: string; all: boolean; lineKey: string | null }>({
    key: '',
    all: false,
    lineKey: null,
  });

  const patchQuery = useCallback(
    (patch: TechQueryPatch) => {
      if (!tech) return;
      const nextSearch = buildTechDetailSearch(location.search, patch);
      navigate({ pathname: `/tech/${tech.id}`, search: nextSearch }, { replace: true, state: location.state });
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
          const st = civStatus(trees, nextCiv);
          const nextFilter = applyTechCivFilter(
            nextCiv,
            tech.civs,
            civs.map((c) => c.en),
            rawEntries,
            st,
          );
          const nextPool = nextFilter.kind === 'narrowed' ? nextFilter.entries : [];
          stillInList = nextPool.some((entry) =>
            selectedTarget.kind === 'u' ? entry.units.some((u) => u.id === selectedTarget.id) : entry.buildings.some((b) => b.id === selectedTarget.id),
          );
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
      if (token && ruleId && tech) {
        setActiveRuleState({ techId: tech.id, target: token, ruleId });
      } else {
        setActiveRuleState(null);
      }
      patchQuery({ target: token });
    },
    [patchQuery, setExcludedNotice, tech],
  );

  const handleRemoveErrorParam = useCallback(
    (key: string, idx: number, container: HTMLElement | null) => {
      patchQuery({ removeKey: key });
      window.requestAnimationFrame(() => {
        const btns = container?.querySelectorAll<HTMLButtonElement>('[data-t="remove-param-btn"]');
        if (btns && btns.length > 0) {
          btns[Math.min(idx, btns.length - 1)]?.focus();
        } else {
          document.querySelector<HTMLElement>('#tech h1')?.focus?.({ preventScroll: true });
        }
      });
    },
    [patchQuery],
  );

  useEffect(() => {
    if (!tech || navigationType !== 'POP') return;
    const anchor = consumeTechDetailReturn(location.key, tech.id);
    if (!anchor) return;
    let innerFrame = 0;
    const frame = window.requestAnimationFrame(() => {
      setReturnExpandState({ key: location.key, all: anchor.expandedAll, lineKey: anchor.expandedLineKey ?? null });
      innerFrame = window.requestAnimationFrame(() => {
        const trigger = document.querySelector<HTMLElement>(anchor.triggerSelector);
        if (trigger && trigger.isConnected) {
          const rect = trigger.getBoundingClientRect();
          const stickyOffset = 140;
          const desiredTop = Math.max(stickyOffset, Math.min(window.innerHeight - 80, anchor.topOffset));
          const delta = rect.top - desiredTop;
          if (Math.abs(delta) > 2) {
            window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'auto' });
          }
          trigger.focus({ preventScroll: true });
        } else {
          const heading = document.querySelector<HTMLElement>('#affects h2');
          heading?.scrollIntoView({ block: 'start' });
          heading?.focus({ preventScroll: true });
          setExcludedNotice('原对象已不在名单中，已返回作用对象。');
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (innerFrame) window.cancelAnimationFrame(innerFrame);
    };
  }, [tech, navigationType, location.key, setExcludedNotice]);

  const handleCaptureLeave = useCallback(
    (opts: { rowKey: string; triggerSelector: string; expandedAll: boolean; expandedLineKey?: string; event: MouseEvent<HTMLAnchorElement> }) => {
      if (!tech) return;
      captureTechDetailReturn(location.key, {
        techId: tech.id,
        rowKey: opts.rowKey,
        triggerSelector: opts.triggerSelector,
        topOffset: opts.event.currentTarget.getBoundingClientRect().top,
        expandedAll: opts.expandedAll,
        expandedLineKey: opts.expandedLineKey,
        scrollY: window.scrollY,
      });
    },
    [tech, location.key],
  );

  const activeTabSectionId = parsed.tab ? TECH_TAB_TO_SECTION_ID[parsed.tab] : null;
  const { activation, activate } = useAnchorActivation({
    entityId: tech?.id,
    enabled: Boolean(tech && activeTabSectionId),
    locationKey: location.key,
  });
  useSettledAnchorScroll({
    targetId: activeTabSectionId,
    key: activation?.key ?? '',
    enabled: Boolean(activation && activeTabSectionId),
    resourcesReady: Boolean(core && (!selectedCiv || trees)),
  });

  const prevTechIdRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!tech) return;
    if (prevTechIdRef.current !== tech.id) {
      prevTechIdRef.current = tech.id;
      if (!activeTabSectionId && navigationType !== 'POP') {
        window.scrollTo(0, 0);
      }
    }
  }, [tech, activeTabSectionId, navigationType]);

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

  const handleRetryResearch = useCallback(() => {
    if (treesRes.error) treesRes.retry();
    if (researchRes.error) researchRes.retry();
  }, [treesRes, researchRes]);

  const scrollToElement = useCallback((idAttr: string, focusSelector?: string) => {
    const el = document.getElementById(idAttr);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    if (focusSelector) {
      window.requestAnimationFrame(() => {
        el.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
      });
    }
  }, []);

  const handleToolCta = useCallback(() => {
    if (rawEntries.length === 0) {
      jumpToChapter('notes');
      return;
    }
    if (qualification?.status !== 'available' || priceSchedule?.kind === 'too-early') {
      scrollToElement('affects', 'h2');
      return;
    }
    if (selectedTarget) {
      const panel = document.querySelector<HTMLElement>('[data-t="inline-sim-panel"]');
      if (panel) {
        panel.scrollIntoView({ block: 'center' });
        panel.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
        return;
      }
    }
    scrollToElement('affects', '.td-aff-search-input');
  }, [rawEntries.length, jumpToChapter, qualification?.status, priceSchedule?.kind, selectedTarget, scrollToElement]);

  return {
    location,
    coreRes,
    core,
    tech,
    treesRes,
    trees,
    researchRes,
    researchMod,
    simRes,
    simMod,
    shouldLoadSim,
    rawEntries,
    civFilteredEntries,
    costChanges,
    popChanges,
    ageTech,
    hasNotes,
    parsed,
    selectedCiv,
    selectedAge,
    selectedTarget,
    activeRuleId,
    qualification,
    conflictCivs,
    relations,
    allGroupCount,
    scopeGroupCount,
    simResult,
    priceSchedule,
    excludedNotice,
    returnExpandState,
    cleanShareSearch: buildCleanTechShareSearch(parsed),
    affectsHref: buildTechDetailSearch(location.search, { tab: 'affects' }),
    handleCivChange,
    handleAgeChange,
    handleGroupChange,
    handleQuerySubmit,
    handleClearFilters,
    handleSelectTarget,
    handleRemoveErrorParam,
    handleCaptureLeave,
    jumpToChapter,
    handleRetryResearch,
    scrollToElement,
    handleToolCta,
  };
}
