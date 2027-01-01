import { useEffect, useMemo, useRef, useState } from 'react';
import { parsePath, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { Core } from '../../../data';
import { civByEn } from '../../../data';
import { TEAM_BONUSES, unitRelicBonus } from '../../../domain/effects';
import { collapse } from '../../../domain/family';
import { sharePageUrl } from '../../../domain/shareUrl';
import { buildSimEffectiveCost, presetCostTechIds } from '../../../domain/simEffectiveCost';
import { buildSimPresetTargets, resolveActiveSimPreset, type SimPresetState } from '../../../domain/simPresetState';
import { summarizeSimResearch } from '../../../domain/simResearchCost';
import { allNumeric, baseStats, civBonusNotes, makeSimContext, simTechs, simulate } from '../../../domain/simulator';
import {
  applyWorkbenchPreset,
  clearLastSimMemory,
  encodeReadyStateQuery,
  parseSimWorkbenchQuery,
  readLastSimMemory,
  resolveFormSwitchTarget,
  resolveSimWorkbenchState,
  resolveSimulatorLandingTab,
  resolveTierSwitchTarget,
  SIM_RESET_NOTICE,
  toggleWorkbenchTech,
  transitionToAge,
  transitionToCiv,
  transitionToUnit,
  writeLastSimMemory,
  type SimCatalogInput,
  type SimReadyState,
  type SimWorkbenchTab,
  type StorageLike,
} from '../../../domain/simWorkbench';
import { resolveAuditOpponent } from '../../../domain/simTechAudit';
import { computeSecondaryProjectileExtraCount } from '../../../domain/secondaryProjectileModel';
import type { Tech, Trees } from '../../../domain/types';
import { buildUnitPortraitDps } from '../../../domain/unitPortrait';
import { CalcDock } from '../../../shared/ui/CalcDock';
import { Icon } from '../../../shared/ui/Icon';
import { ToolPageHeader } from '../../../shared/ui/ToolPageHeader';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { SimAuditSelfSummary } from './SimAuditSelfSummary';
import { SimConfigCard } from './SimConfigCard';
import { SimLiveCard } from './SimLiveCard';
import { SimLiveSummaryBar } from './SimLiveSummaryBar';
import { SimResultColumn } from './SimResultColumn';
import { SimRelatedToolsCard } from './SimResultExtras';
import { SimTechAuditSection } from './SimTechAuditSection';
import { SimTechColumn } from './SimTechColumn';
import { SimUncalculableCard } from './SimUncalculableCard';
import { SimWorkbenchTabs } from './SimWorkbenchTabs';
import { buildSimStepDiff, type SimComparableSnapshot, type SimStepAction } from './simWorkbenchDiff';
import { buildSelectedTechReceipt, buildSimTechGroups } from './simWorkbenchTechView';
import { buildSimulatorDuelHref, explainUrlAdjustments, formatActiveTransitionNotice } from './simWorkbenchUrlAudit';
import { useSimAuditScroll } from './useSimAuditScroll';
import { useSimReturnFocus } from './useSimReturnFocus';
import './simWorkbench.css';
import './simWorkbenchResults.css';

interface NoticeBinding { search: string; text: string; }
interface DiffBinding {
  targetSearch: string; locationKey: string; civ: string; unitId: number;
  action: SimStepAction; prevSnapshot: SimComparableSnapshot; prevPresetLabel: string;
}
interface PresetAnnounceBinding { targetSearch: string; locationKey: string; prevPresetLabel: string; }
interface SimLocState { focusAudit?: boolean; auditEntryNotice?: string; [k: string]: unknown; }

function deriveReadyPresetState(state: SimReadyState): SimPresetState {
  return resolveActiveSimPreset({
    age: state.age,
    minAge: state.minAge,
    sel: state.sel,
    selectablePool: state.selectableAll,
    targets: buildSimPresetTargets(state.avail, state.civ, state.minAge, (scope) => presetCostTechIds(state.costTechs, scope)),
  });
}

function stripFocusAudit(rawState: unknown): SimLocState | null {
  if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) return null;
  const rest: SimLocState = { ...(rawState as SimLocState) };
  delete rest.focusAudit;
  return Object.keys(rest).length > 0 ? rest : null;
}

function stripAuditTransientState(rawState: unknown): SimLocState | null {
  if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) return null;
  const rest: SimLocState = { ...(rawState as SimLocState) };
  delete rest.focusAudit;
  delete rest.auditEntryNotice;
  return Object.keys(rest).length > 0 ? rest : null;
}

const pendingUrlNotices = new Map<string, string>();
function safeLocalStorage(): StorageLike | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}

export default function SimulatorWorkbench() {
  const { core, trees, retry } = useCoreTrees();
  if (core.data && trees.data) return <SimulatorWorkbenchReady core={core.data} trees={trees.data} />;
  const hasError = core.error || trees.error;
  return (
    <section id="simwork" className="pane" data-testid="simulator-workbench">
      <ToolPageHeader className="simw-head" title="科技模拟器" description="勾选科技，立即查看属性变化与研究费用。" />
      {hasError ? (
        <section className="simw-error-card is-bad ds-stack-md" role="alert" data-t="simw-load-error">
          <h2>资料加载失败</h2>
          <p>单位或科技树资料暂时无法载入，请重试。</p>
          <div className="simw-error-actions ds-row-wrap">
            <button type="button" className="simw-primary-btn ds-center" onClick={retry}>重试加载</button>
          </div>
        </section>
      ) : (
        <div className="simw-loading-card ds-panel" role="status" aria-live="polite" data-t="simw-loading">正在加载单位和科技树…</div>
      )}
    </section>
  );
}

function SimulatorWorkbenchReady({ core, trees }: { core: Core; trees: Trees }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const auditHeadingRef = useRef<HTMLHeadingElement>(null);
  const manualLinkInputRef = useRef<HTMLInputElement>(null);

  const [memoryRev, setMemoryRev] = useState(0);
  const [noticeState, setNoticeState] = useState<NoticeBinding | null>(null);
  const [, setPendingRev] = useState(0);
  const [diffBinding, setDiffBinding] = useState<DiffBinding | null>(null);
  const [presetAnnounce, setPresetAnnounce] = useState<PresetAnnounceBinding | null>(null);
  const [auditBaseN, setAuditBaseN] = useState(20);

  const { highlightTargetId, setHighlightTargetId, recordInteracted, handleJumpResult, handleJumpTarget, handleReturnToSelection, handleBeforeDetailLink } =
    useSimReturnFocus({ locationKey: location.key, navigationType, resultHeadingRef });

  const ctx = useMemo(() => makeSimContext(core.techs, trees), [core.techs, trees]);
  const catalog = useMemo<SimCatalogInput>(
    () => ({ units: core.units, unitById: core.unitById, techById: core.techById, fam: core.fam }),
    [core.units, core.unitById, core.techById, core.fam],
  );
  const unitList = useMemo(() => collapse(core.units, core.fam).filter((entry) => entry.u.civs.length > 0), [core.units, core.fam]);
  const memory = useMemo(() => { void memoryRev; return readLastSimMemory(safeLocalStorage()); }, [memoryRev]);

  const state = useMemo(() => resolveSimWorkbenchState(location.search, memory, catalog, ctx), [location.search, memory, catalog, ctx]);
  const parsedQuery = useMemo(() => parseSimWorkbenchQuery(location.search), [location.search]);
  const locState = (location.state as SimLocState | null) ?? null;
  const landing = useMemo(() => resolveSimulatorLandingTab(parsedQuery, locState), [parsedQuery, locState]);
  const activeTab: SimWorkbenchTab = landing.tab;

  const auditOpponent = useMemo(
    () => resolveAuditOpponent(ctx, core.unitById, core.techById, parsedQuery.oppRaw, { duplicate: parsedQuery.oppDuplicate }),
    [ctx, core.unitById, core.techById, parsedQuery.oppRaw, parsedQuery.oppDuplicate],
  );
  const activeOppValues = useMemo<readonly string[] | undefined>(
    () =>
      auditOpponent.status === 'ready'
        ? [auditOpponent.canonicalOpp]
        : auditOpponent.status === 'error'
          ? parsedQuery.oppValues
          : undefined,
    [auditOpponent, parsedQuery.oppValues],
  );
  const buildWorkbenchSearch = (nextState: SimReadyState, tab: SimWorkbenchTab): string =>
    encodeReadyStateQuery(nextState, undefined, tab === 'audit' ? 'audit' : activeOppValues?.length ? 'stats' : undefined, activeOppValues);
  const canonicalSearch = state.mode === 'ready' ? buildWorkbenchSearch(state, activeTab) : null;
  const share = useShareLink({ stateKey: canonicalSearch ?? location.search });

  useEffect(() => {
    const clearDiffOnHistoryPop = () => { setDiffBinding(null); setPresetAnnounce(null); };
    window.addEventListener('popstate', clearDiffOnHistoryPop);
    return () => window.removeEventListener('popstate', clearDiffOnHistoryPop);
  }, []);

  useEffect(() => {
    if (share.manualLink && manualLinkInputRef.current) {
      manualLinkInputRef.current.focus();
      manualLinkInputRef.current.select();
    }
  }, [share.manualLink]);

  useEffect(() => {
    if (state.mode !== 'ready') return;
    const rawHash = window.location.hash;
    const parsed = parsePath(rawHash.startsWith('#') ? rawHash.slice(1) : rawHash);
    const livePath = parsed.pathname ? (parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`) : '';
    if (livePath !== '/simulator' || (parsed.search ?? '') !== location.search) return;

    // 分支 A：非法/重复 opp 严禁改写查询串，仅剥离一次性 focusAudit state
    if (auditOpponent.status === 'error') {
      if (landing.consumedFocusAudit) {
        navigate({ pathname: '/simulator', search: location.search }, { replace: true, state: stripFocusAudit(location.state) });
      }
      return;
    }
    // 分支 B：合法态规范化（保留无 tab 的旧 opp 书签；无显式配置但 focusAudit 补写 ?tab=audit）
    let desiredSearch = location.search;
    if (state.explicitUrl) {
      desiredSearch = encodeReadyStateQuery(state, undefined, landing.canonicalTab, activeOppValues);
    } else if (landing.canonicalTab === 'audit') {
      desiredSearch = '?tab=audit';
    } else if (parsedQuery.hasTabParam) {
      desiredSearch = '';
    }
    if (desiredSearch !== location.search || landing.consumedFocusAudit) {
      if (state.explicitUrl && desiredSearch !== location.search) {
        const urlNotice = explainUrlAdjustments(location.search, state, catalog);
        if (urlNotice) pendingUrlNotices.set(desiredSearch, urlNotice);
      }
      navigate({ pathname: '/simulator', search: desiredSearch }, { replace: true, state: stripFocusAudit(location.state) });
    }
  }, [state, catalog, activeOppValues, landing, parsedQuery.hasTabParam, location.search, location.state, navigate, auditOpponent.status]);

  const { markAuditHandled } = useSimAuditScroll({ ready: state.mode === 'ready', landing, navigationType, headingRef: auditHeadingRef });

  const pendingUrlNotice = pendingUrlNotices.get(location.search) ?? null;
  const visibleNotice = (noticeState && noticeState.search === location.search ? noticeState.text : null) ?? pendingUrlNotice;

  const presetState = useMemo<SimPresetState | null>(() => {
    if (state.mode === 'untrainable') {
      return resolveActiveSimPreset({ age: 4, minAge: state.resolved.unit.age, sel: new Set(), selectablePool: new Set(), targets: {}, isUntrainable: true });
    }
    if (state.mode !== 'ready') return null;
    return deriveReadyPresetState(state);
  }, [state]);

  const readyView = useMemo(() => {
    if (state.mode !== 'ready') return null;
    const unit = state.resolved.unit;
    const base = baseStats(unit);
    const cur = simulate(ctx, unit, state.civ, state.age, state.sel, new Set(), undefined, state.relics);
    const toTechs = (ids: Iterable<number>) => [...ids].map((id) => core.techById[id]).filter((t): t is Tech => t !== undefined);
    const dps = buildUnitPortraitDps(unit, base, cur, undefined, false, computeSecondaryProjectileExtraCount(state.civ, state.age, unit, toTechs(state.sel)) > 0);
    const cmpSel = state.cmp ? allNumeric(simTechs(ctx, unit, state.cmp)) : null;
    const cmpStats = state.cmp && cmpSel ? simulate(ctx, unit, state.cmp, 4, cmpSel, new Set()) : null;
    const cmpDps = cmpStats && cmpSel ? buildUnitPortraitDps(unit, base, cmpStats, undefined, false, computeSecondaryProjectileExtraCount(state.cmp, 4, unit, toTechs(cmpSel)) > 0) : null;
    const cmpRelic = state.cmp && state.cmp !== state.civ ? unitRelicBonus(state.cmp, unit) : null;
    const effectiveCost = unit.formOrigin ? undefined : buildSimEffectiveCost(unit, 'unit', state.civ, state.age, state.sel, state.costTechs, cur.bt);
    const researchSummary = summarizeSimResearch(state.avail, state.sel, state.civ, state.age);
    const civNotes = civBonusNotes(unit, state.civ);
    const teamBonuses = TEAM_BONUSES.map(([civ, label, fn]) => ({ civ, label, ok: fn(unit) }));
    const groupsModel = buildSimTechGroups(state, catalog, ctx);
    const selectedReceipt = buildSelectedTechReceipt(state);
    const duelExport = buildSimulatorDuelHref(state, ctx, core.unitById, core.techById, auditOpponent);
    const snapshot: SimComparableSnapshot = { unit, civ: state.civ, age: state.age, sel: state.sel, base, cur, dps, effectiveCost, researchSummary };
    return { base, cur, dps, cmpStats, cmpDps, cmpRelic, effectiveCost, researchSummary, civNotes, teamBonuses, groupsModel, selectedReceipt, duelExport, snapshot };
  }, [state, catalog, ctx, core.unitById, core.techById, auditOpponent]);

  const stepDiff = useMemo(() => {
    if (!diffBinding || state.mode !== 'ready' || !readyView) return null;
    if (navigationType === 'POP' && diffBinding.locationKey !== location.key) return null;
    if (diffBinding.targetSearch !== location.search || diffBinding.civ !== state.civ || diffBinding.unitId !== state.resolved.unit.id) return null;
    return buildSimStepDiff(diffBinding.prevSnapshot, readyView.snapshot, diffBinding.action, core.techById);
  }, [navigationType, location.key, diffBinding, state, readyView, location.search, core.techById]);

  const diffAnnounce = useMemo(() => {
    if (stepDiff && presetState && diffBinding) {
      return diffBinding.prevPresetLabel !== presetState.label ? `当前配置，${presetState.label}。${stepDiff.announceText}` : stepDiff.announceText;
    }
    if (
      presetAnnounce && presetState && !visibleNotice &&
      !(navigationType === 'POP' && presetAnnounce.locationKey !== location.key) &&
      presetAnnounce.targetSearch === location.search && presetAnnounce.prevPresetLabel !== presetState.label
    ) {
      return `当前配置，${presetState.label}。`;
    }
    return '';
  }, [stepDiff, presetState, diffBinding, presetAnnounce, visibleNotice, navigationType, location.key, location.search]);

  const commitReady = (
    next: SimReadyState,
    options: {
      persistMemory?: boolean; noticeMode: 'keep' | 'replace'; nextNotice?: string | null;
      comparable?: { action: SimStepAction; prevSnapshot: SimComparableSnapshot; prevPresetLabel: string } | null;
      prevPresetLabel?: string | null;
    },
  ) => {
    const nextSearch = buildWorkbenchSearch(next, activeTab);
    pendingUrlNotices.delete(location.search);
    pendingUrlNotices.delete(nextSearch);
    if (options.persistMemory) { writeLastSimMemory(safeLocalStorage(), next.resolved.unit.id, next.civ); setMemoryRev((n) => n + 1); }
    setNoticeState(options.noticeMode === 'replace'
      ? (options.nextNotice ? { search: nextSearch, text: options.nextNotice } : null)
      : (cur) => (cur && cur.search === location.search ? { search: nextSearch, text: cur.text } : null));
    setHighlightTargetId(null);
    setDiffBinding(options.comparable ? { targetSearch: nextSearch, locationKey: location.key, civ: next.civ, unitId: next.resolved.unit.id, ...options.comparable } : null);
    setPresetAnnounce(!options.comparable && options.prevPresetLabel ? { targetSearch: nextSearch, locationKey: location.key, prevPresetLabel: options.prevPresetLabel } : null);
    if (nextSearch !== location.search) navigate({ pathname: '/simulator', search: nextSearch }, { replace: true, state: stripFocusAudit(location.state) });
  };

  const handleSelectTab = (nextTab: SimWorkbenchTab) => {
    if (state.mode !== 'ready') return;
    markAuditHandled();
    let nextSearch: string;
    if (!state.explicitUrl && !parsedQuery.hasOppParam) {
      nextSearch = nextTab === 'audit' ? '?tab=audit' : '';
    } else {
      const params = new URLSearchParams(location.search.startsWith('?') ? location.search.slice(1) : location.search);
      if (nextTab === 'audit') params.set('tab', 'audit');
      else if (params.has('opp')) params.set('tab', 'stats');
      else params.delete('tab');
      const qs = params.toString();
      nextSearch = qs ? `?${qs}` : '';
    }
    if (nextSearch !== location.search || landing.consumedFocusAudit) {
      navigate({ pathname: '/simulator', search: nextSearch }, { replace: true, state: stripFocusAudit(location.state) });
    }
  };

  const handleEditSelfFromAudit = () => {
    handleSelectTab('stats');
    requestAnimationFrame(() => document.getElementById('simw-tab-stats')?.focus());
  };

  const handleSelectUnit = (unitId: number) => {
    const res = transitionToUnit(state, unitId, catalog, ctx);
    if (!res) return;
    if (res.next.mode === 'ready') {
      commitReady(res.next, { persistMemory: true, noticeMode: 'replace', nextNotice: formatActiveTransitionNotice(state, res, core.techById), comparable: null, prevPresetLabel: presetState?.label ?? null });
    } else {
      setDiffBinding(null); setPresetAnnounce(null); setNoticeState(null);
      navigate({ pathname: '/simulator', search: `?u=${res.next.resolved.unit.id}` }, { replace: true });
    }
  };
  const handleSwitchTier = (tier: 'base' | 'elite') => {
    if (state.mode !== 'ready' && state.mode !== 'untrainable') return;
    const targetId = resolveTierSwitchTarget(state.resolved, core.fam, tier);
    if (targetId !== null) handleSelectUnit(targetId);
  };
  const handleSwitchForm = (form: 'main' | 'sub') => {
    if (state.mode !== 'ready' && state.mode !== 'untrainable') return;
    const targetId = resolveFormSwitchTarget(state.resolved, form);
    if (targetId !== null) handleSelectUnit(targetId);
  };
  const handleSelectCiv = (nextCiv: string) => {
    if (state.mode !== 'ready' && state.mode !== 'untrainable') return;
    const res = transitionToCiv(state, nextCiv, catalog, ctx);
    if (res && res.next.mode === 'ready') {
      commitReady(res.next, { persistMemory: true, noticeMode: 'replace', nextNotice: formatActiveTransitionNotice(state, res, core.techById), comparable: null, prevPresetLabel: presetState?.label ?? null });
    }
  };
  const handleSelectAge = (nextAge: number) => {
    if (state.mode !== 'ready') return;
    const res = transitionToAge(state, nextAge, catalog, ctx);
    if (res.next.mode === 'ready') {
      commitReady(res.next, { noticeMode: 'replace', nextNotice: formatActiveTransitionNotice(state, res, core.techById), comparable: null, prevPresetLabel: presetState?.label ?? null });
    }
  };
  const handleToggleTech = (techId: number, triggerEl?: HTMLElement | null) => {
    if (state.mode !== 'ready' || !readyView || !presetState) return;
    recordInteracted(triggerEl);
    commitReady(toggleWorkbenchTech(state, techId, catalog, ctx), { noticeMode: 'keep', comparable: { action: { kind: 'toggle', techId }, prevSnapshot: readyView.snapshot, prevPresetLabel: presetState.label } });
  };
  const handleApplyPreset = (scope: 'all' | 'clear' | number, triggerEl?: HTMLElement | null) => {
    if (state.mode !== 'ready' || !readyView || !presetState) return;
    recordInteracted(triggerEl);
    commitReady(applyWorkbenchPreset(state, scope, catalog, ctx), { noticeMode: 'keep', comparable: { action: { kind: 'preset', scope }, prevSnapshot: readyView.snapshot, prevPresetLabel: presetState.label } });
  };
  const handleSelectOpp = (oppParam: string) => {
    if (state.mode !== 'ready') return;
    const nextSearch = encodeReadyStateQuery(state, oppParam, 'audit');
    markAuditHandled();
    if (nextSearch !== location.search) {
      navigate({ pathname: '/simulator', search: nextSearch }, { replace: true, state: stripAuditTransientState(location.state) });
    }
  };
  const handleClearOpp = () => {
    if (state.mode !== 'ready') return;
    const nextSearch = state.explicitUrl ? encodeReadyStateQuery(state, undefined, 'audit') : '?tab=audit';
    markAuditHandled();
    navigate({ pathname: '/simulator', search: nextSearch }, { replace: true, state: null });
  };
  const handleSelectCmp = (nextCmp: string) => {
    if (state.mode !== 'ready') return;
    const safeCmp = nextCmp && state.resolved.owner.civs.includes(nextCmp) && nextCmp !== state.civ ? nextCmp : '';
    commitReady({ ...state, cmp: safeCmp, explicitUrl: true }, { noticeMode: 'keep', comparable: null });
  };
  const handleChangeRelics = (relics: number) => {
    if (state.mode !== 'ready' || !state.relicBonus) return;
    const clamped = Math.max(0, Math.min(state.relicBonus.maxRelics, Math.floor(relics)));
    commitReady({ ...state, relics: clamped, explicitUrl: true }, { noticeMode: 'keep', comparable: null });
  };
  const resetToDefault = (withNotice: boolean) => {
    clearLastSimMemory(safeLocalStorage());
    pendingUrlNotices.clear();
    setMemoryRev((n) => n + 1);
    share.reset();
    setAuditBaseN(20);
    setDiffBinding(null);
    setPresetAnnounce(null);
    setHighlightTargetId(null);
    setNoticeState(withNotice ? { search: '', text: SIM_RESET_NOTICE } : null);
    if (location.search !== '') navigate({ pathname: '/simulator', search: '' }, { replace: true, state: null });
  };

  const configCard = (
    <SimConfigCard
      state={state} presetState={presetState} unitList={unitList} fam={core.fam}
      onSelectUnit={handleSelectUnit} onSwitchTier={handleSwitchTier} onSwitchForm={handleSwitchForm}
      onSelectCiv={handleSelectCiv} onSelectAge={handleSelectAge} onApplyPreset={handleApplyPreset}
      onSelectCmp={handleSelectCmp} onBeforeDetailLink={handleBeforeDetailLink}
    />
  );

  const noticeBanner = visibleNotice ? (
    <div className="simw-notice ds-alert" role="status" aria-live="polite" aria-atomic="true" data-t="simw-notice">
      <Icon name="info" className="ic simw-notice-ic" />
      <span className="simw-notice-text">{visibleNotice}</span>
      <button type="button" className="simw-notice-close ds-center" aria-label="关闭提示" onClick={() => { pendingUrlNotices.delete(location.search); setNoticeState(null); setPendingRev((n) => n + 1); }}>
        <Icon name="x" />
      </button>
    </div>
  ) : null;

  return (
    <section id="simwork" className="pane" data-testid="simulator-workbench">
      <ToolPageHeader
        className="simw-head" title="科技模拟器" description="勾选科技，立即查看属性变化与研究费用。"
        dock={
          <CalcDock
            note={share.status}
            actions={[
              { label: share.copied ? '已复制' : '复制链接', icon: 'copy', primary: true, disabled: state.mode !== 'ready', onClick: () => { if (state.mode !== 'ready' || !canonicalSearch) return; void share.copy(() => sharePageUrl('/simulator', canonicalSearch, document.baseURI)); } },
              { label: '重置', icon: 'rotate-ccw', onClick: () => resetToDefault(true) },
            ]}
          />
        }
      />

      {share.manualLink && (
        <div className="share-link-manual simw-manual-share" data-t="simw-manual-share">
          <label htmlFor="simw-manual-link">手动复制链接</label>
          <input ref={manualLinkInputRef} id="simw-manual-link" type="text" readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-t="simw-diff-status">{diffAnnounce}</div>

      {state.mode === 'ready' && readyView && presetState ? (
        <>
          <SimWorkbenchTabs activeTab={activeTab} hasReadyOpponent={auditOpponent.status === 'ready'} onSelectTab={handleSelectTab} />
          <div id="simw-panel-stats" role="tabpanel" aria-labelledby="simw-tab-stats" hidden={activeTab !== 'stats'}>
            {activeTab === 'stats' ? (
              <>
                <div className="simw-body">
                  <div className="simw-left">
                    {configCard}
                    {noticeBanner}
                    <SimTechColumn
                      state={state} groupsModel={readyView.groupsModel} teamBonuses={readyView.teamBonuses}
                      onToggleTech={handleToggleTech} onChangeRelics={handleChangeRelics} onBeforeDetailLink={handleBeforeDetailLink}
                      summaryBar={
                        <SimLiveSummaryBar
                          unit={state.resolved.unit} civ={state.civ} age={state.age} base={readyView.base} cur={readyView.cur}
                          selectedCount={state.sel.size} summary={readyView.researchSummary} stepDiff={stepDiff}
                          onJumpResult={handleJumpResult} onJumpTarget={handleJumpTarget}
                        />
                      }
                    />
                  </div>
                  <SimLiveCard
                    unit={state.resolved.unit} civ={state.civ} age={state.age} base={readyView.base} cur={readyView.cur} dps={readyView.dps}
                    selectedCount={state.sel.size} summary={readyView.researchSummary} effectiveCost={readyView.effectiveCost}
                    stepDiff={stepDiff} onJumpResult={handleJumpResult} onJumpTarget={handleJumpTarget}
                  />
                </div>
                <SimResultColumn
                  state={state} presetState={presetState} base={readyView.base} cur={readyView.cur} dps={readyView.dps}
                  cmpStats={readyView.cmpStats} cmpDps={readyView.cmpDps} cmpRelic={readyView.cmpRelic}
                  effectiveCost={readyView.effectiveCost} researchSummary={readyView.researchSummary} selectedReceipt={readyView.selectedReceipt}
                  civNotes={readyView.civNotes} teamBonuses={readyView.teamBonuses} stepDiff={stepDiff}
                  highlightTargetId={highlightTargetId} resultHeadingRef={resultHeadingRef}
                  onJumpTarget={handleJumpTarget} onReturnToSelection={handleReturnToSelection} onBeforeDetailLink={handleBeforeDetailLink}
                />
              </>
            ) : null}
          </div>
          <div id="simw-panel-audit" role="tabpanel" aria-labelledby="simw-tab-audit" hidden={activeTab !== 'audit'}>
            {activeTab === 'audit' ? (
              <div className="simw-audit-pane">
                {noticeBanner}
                <SimAuditSelfSummary state={state} presetState={presetState} onEditSelf={handleEditSelfFromAudit} />
                <SimTechAuditSection
                  ctx={ctx} state={state} unitList={unitList} unitById={core.unitById} techById={core.techById} fam={core.fam} buildingById={core.buildingById}
                  opponent={auditOpponent} activeOppParam={parsedQuery.oppRaw ?? null}
                  entryNotice={locState?.auditEntryNotice ?? null} headingRef={auditHeadingRef}
                  nValue={auditBaseN} onChangeNValue={setAuditBaseN}
                  onSelectOpp={handleSelectOpp} onClearOpp={handleClearOpp}
                />
              </div>
            ) : null}
          </div>
          <SimRelatedToolsCard civ={state.civ} civZh={civByEn(state.civ)?.zh ?? state.civ} duelExport={readyView.duelExport} />
        </>
      ) : state.mode !== 'ready' ? (
        <>
          {configCard}
          {noticeBanner}
          <SimUncalculableCard state={state} onSwitchSuggestedCiv={handleSelectCiv} onRestoreDefault={() => resetToDefault(false)} />
        </>
      ) : null}
    </section>
  );
}
