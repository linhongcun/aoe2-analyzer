import { useEffect, useMemo, useRef, useState } from 'react';
import { parsePath, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { Core } from '../../../data';
import { civByEn } from '../../../data';
import { TEAM_BONUSES, unitRelicBonus } from '../../../domain/effects';
import { collapse } from '../../../domain/family';
import { sharePageUrl } from '../../../domain/sharePage';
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
  resolveTierSwitchTarget,
  SIM_RESET_NOTICE,
  toggleWorkbenchTech,
  transitionToAge,
  transitionToCiv,
  transitionToUnit,
  writeLastSimMemory,
  type SimCatalogInput,
  type SimReadyState,
  type StorageLike,
} from '../../../domain/simWorkbench';
import { resolveAuditOpponent } from '../../../domain/simTechAudit';
import type { Trees } from '../../../domain/types';
import { buildUnitPortraitDps } from '../../../domain/unitPortrait';
import { CalcDock } from '../../../shared/ui/CalcDock';
import { Icon } from '../../../shared/ui/Icon';
import { ToolPageHeader } from '../../../shared/ui/ToolPageHeader';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { SimConfigCard } from './SimConfigCard';
import { SimLiveCard } from './SimLiveCard';
import { SimLiveSummaryBar } from './SimLiveSummaryBar';
import { SimResultColumn } from './SimResultColumn';
import { SimRelatedToolsCard } from './SimResultExtras';
import { SimTechAuditSection } from './SimTechAuditSection';
import { SimTechColumn } from './SimTechColumn';
import { SimUncalculableCard } from './SimUncalculableCard';
import { buildSimStepDiff, type SimComparableSnapshot, type SimStepAction } from './simWorkbenchDiff';
import { buildSelectedTechReceipt, buildSimTechGroups } from './simWorkbenchTechView';
import { buildSimulatorDuelHref, explainUrlAdjustments, formatActiveTransitionNotice } from './simWorkbenchUrlAudit';
import { useSimReturnFocus } from './useSimReturnFocus';
import './simWorkbench.css';
import './simWorkbenchResults.css';

interface NoticeBinding {
  search: string;
  text: string;
}

interface DiffBinding {
  targetSearch: string;
  locationKey: string;
  civ: string;
  unitId: number;
  action: SimStepAction;
  prevSnapshot: SimComparableSnapshot;
  prevPresetLabel: string;
}

interface PresetAnnounceBinding {
  targetSearch: string;
  locationKey: string;
  prevPresetLabel: string;
}

function deriveReadyPresetState(state: SimReadyState): SimPresetState {
  return resolveActiveSimPreset({
    age: state.age,
    minAge: state.minAge,
    sel: state.sel,
    selectablePool: state.selectableAll,
    targets: buildSimPresetTargets(state.avail, state.civ, state.minAge, (scope) => presetCostTechIds(state.costTechs, scope)),
  });
}

const pendingUrlNotices = new Map<string, string>();

function safeLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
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
            <button type="button" className="simw-primary-btn ds-center" onClick={retry}>
              重试加载
            </button>
          </div>
        </section>
      ) : (
        <div className="simw-loading-card ds-panel" role="status" aria-live="polite" data-t="simw-loading">
          正在加载单位和科技树…
        </div>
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
  const auditFocusedKeyRef = useRef<string | null>(null);

  const [memoryRev, setMemoryRev] = useState(0);
  const [noticeState, setNoticeState] = useState<NoticeBinding | null>(null);
  const [, setPendingRev] = useState(0);
  const [diffBinding, setDiffBinding] = useState<DiffBinding | null>(null);
  const [presetAnnounce, setPresetAnnounce] = useState<PresetAnnounceBinding | null>(null);

  const { highlightTargetId, setHighlightTargetId, recordInteracted, handleJumpResult, handleJumpTarget, handleReturnToSelection, handleBeforeDetailLink } =
    useSimReturnFocus({ locationKey: location.key, navigationType, resultHeadingRef });

  const ctx = useMemo(() => makeSimContext(core.techs, trees), [core.techs, trees]);
  const catalog = useMemo<SimCatalogInput>(
    () => ({ units: core.units, unitById: core.unitById, techById: core.techById, fam: core.fam }),
    [core.units, core.unitById, core.techById, core.fam],
  );
  const unitList = useMemo(() => collapse(core.units, core.fam).filter((entry) => entry.u.civs.length > 0), [core.units, core.fam]);

  const memory = useMemo(() => {
    void memoryRev;
    return readLastSimMemory(safeLocalStorage());
  }, [memoryRev]);

  const state = useMemo(() => resolveSimWorkbenchState(location.search, memory, catalog, ctx), [location.search, memory, catalog, ctx]);
  const parsedQuery = useMemo(() => parseSimWorkbenchQuery(location.search), [location.search]);
  const auditOpponent = useMemo(
    () => resolveAuditOpponent(ctx, core.unitById, core.techById, parsedQuery.oppRaw, { duplicate: parsedQuery.oppDuplicate }),
    [ctx, core.unitById, core.techById, parsedQuery.oppRaw, parsedQuery.oppDuplicate],
  );
  const locState = (location.state as { focusAudit?: boolean; auditEntryNotice?: string } | null) ?? null;
  const activeOppForEncode = auditOpponent.status === 'ready' ? auditOpponent.canonicalOpp : undefined;
  const canonicalSearch = state.mode === 'ready' ? encodeReadyStateQuery(state, activeOppForEncode) : null;
  const share = useShareLink({ stateKey: canonicalSearch ?? location.search });

  useEffect(() => {
    const clearDiffOnHistoryPop = () => {
      setDiffBinding(null);
      setPresetAnnounce(null);
    };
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
    if (state.mode !== 'ready' || !state.explicitUrl || !canonicalSearch || canonicalSearch === location.search) return;
    // 非法 opp 参数暂停自动 replace，避免静默丢弃用户输入。
    if (auditOpponent.status === 'error') return;
    const rawHash = window.location.hash;
    const parsed = parsePath(rawHash.startsWith('#') ? rawHash.slice(1) : rawHash);
    const livePath = parsed.pathname ? (parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`) : '';
    if (livePath !== '/simulator' || (parsed.search ?? '') !== location.search) return;

    const urlNotice = explainUrlAdjustments(location.search, state, catalog);
    if (urlNotice) pendingUrlNotices.set(canonicalSearch, urlNotice);
    navigate({ pathname: '/simulator', search: canonicalSearch }, { replace: true, state: location.state });
  }, [state, catalog, canonicalSearch, location.search, location.state, navigate, auditOpponent.status]);

  useEffect(() => {
    if (navigationType === 'POP' || state.mode !== 'ready') return;
    const shouldFocus = Boolean(locState?.focusAudit || (auditOpponent.status === 'ready' && auditFocusedKeyRef.current === null));
    if (!shouldFocus || auditFocusedKeyRef.current === location.key) return;
    const el = auditHeadingRef.current;
    if (!el) return;
    auditFocusedKeyRef.current = location.key;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  }, [navigationType, state.mode, locState?.focusAudit, auditOpponent.status, location.key]);

  const pendingUrlNotice = pendingUrlNotices.get(location.search) ?? null;
  const visibleNotice = (noticeState && noticeState.search === location.search ? noticeState.text : null) ?? pendingUrlNotice;

  const presetState = useMemo<SimPresetState | null>(() => {
    if (state.mode === 'untrainable') {
      return resolveActiveSimPreset({
        age: 4,
        minAge: state.resolved.unit.age,
        sel: new Set(),
        selectablePool: new Set(),
        targets: {},
        isUntrainable: true,
      });
    }
    if (state.mode !== 'ready') return null;
    return deriveReadyPresetState(state);
  }, [state]);

  const readyView = useMemo(() => {
    if (state.mode !== 'ready') return null;
    const unit = state.resolved.unit;
    const base = baseStats(unit);
    const cur = simulate(ctx, unit, state.civ, state.age, state.sel, new Set(), undefined, state.relics);
    const dps = buildUnitPortraitDps(unit, base, cur, undefined, false);
    const cmpStats = state.cmp ? simulate(ctx, unit, state.cmp, 4, allNumeric(simTechs(ctx, unit, state.cmp)), new Set()) : null;
    const cmpDps = cmpStats ? buildUnitPortraitDps(unit, base, cmpStats, undefined, false) : null;
    const cmpRelic = state.cmp && state.cmp !== state.civ ? unitRelicBonus(state.cmp, unit) : null;
    const effectiveCost = unit.formOrigin ? undefined : buildSimEffectiveCost(unit, 'unit', state.civ, state.age, state.sel, state.costTechs, cur.bt);
    const researchSummary = summarizeSimResearch(state.avail, state.sel, state.civ, state.age);
    const civNotes = civBonusNotes(unit, state.civ);
    const teamBonuses = TEAM_BONUSES.map(([civ, label, fn]) => ({ civ, label, ok: fn(unit) }));
    const groupsModel = buildSimTechGroups(state, catalog, ctx);
    const selectedReceipt = buildSelectedTechReceipt(state);
    const duelExport = buildSimulatorDuelHref(state, ctx);
    const snapshot: SimComparableSnapshot = { unit, civ: state.civ, age: state.age, sel: state.sel, base, cur, dps, effectiveCost, researchSummary };
    return {
      base,
      cur,
      dps,
      cmpStats,
      cmpDps,
      cmpRelic,
      effectiveCost,
      researchSummary,
      civNotes,
      teamBonuses,
      groupsModel,
      selectedReceipt,
      duelExport,
      snapshot,
    };
  }, [state, catalog, ctx]);

  const stepDiff = useMemo(() => {
    if (!diffBinding || state.mode !== 'ready' || !readyView) return null;
    if (navigationType === 'POP' && diffBinding.locationKey !== location.key) return null;
    if (diffBinding.targetSearch !== location.search) return null;
    if (diffBinding.civ !== state.civ || diffBinding.unitId !== state.resolved.unit.id) return null;
    return buildSimStepDiff(diffBinding.prevSnapshot, readyView.snapshot, diffBinding.action, core.techById);
  }, [navigationType, location.key, diffBinding, state, readyView, location.search, core.techById]);

  const diffAnnounce = useMemo(() => {
    if (stepDiff && presetState && diffBinding) {
      return diffBinding.prevPresetLabel !== presetState.label
        ? `当前配置，${presetState.label}。${stepDiff.announceText}`
        : stepDiff.announceText;
    }
    if (
      presetAnnounce &&
      presetState &&
      !visibleNotice &&
      !(navigationType === 'POP' && presetAnnounce.locationKey !== location.key) &&
      presetAnnounce.targetSearch === location.search &&
      presetAnnounce.prevPresetLabel !== presetState.label
    ) {
      return `当前配置，${presetState.label}。`;
    }
    return '';
  }, [stepDiff, presetState, diffBinding, presetAnnounce, visibleNotice, navigationType, location.key, location.search]);

  const commitReady = (
    next: SimReadyState,
    options: {
      persistMemory?: boolean;
      noticeMode: 'keep' | 'replace';
      nextNotice?: string | null;
      comparable?: { action: SimStepAction; prevSnapshot: SimComparableSnapshot; prevPresetLabel: string } | null;
      prevPresetLabel?: string | null;
    },
  ) => {
    const nextSearch = encodeReadyStateQuery(next, activeOppForEncode);
    pendingUrlNotices.delete(location.search);
    pendingUrlNotices.delete(nextSearch);
    if (options.persistMemory) {
      writeLastSimMemory(safeLocalStorage(), next.resolved.unit.id, next.civ);
      setMemoryRev((n) => n + 1);
    }
    if (options.noticeMode === 'replace') {
      setNoticeState(options.nextNotice ? { search: nextSearch, text: options.nextNotice } : null);
    } else {
      setNoticeState((cur) => (cur && cur.search === location.search ? { search: nextSearch, text: cur.text } : null));
    }
    setHighlightTargetId(null);
    setDiffBinding(
      options.comparable
        ? {
            targetSearch: nextSearch,
            locationKey: location.key,
            civ: next.civ,
            unitId: next.resolved.unit.id,
            action: options.comparable.action,
            prevSnapshot: options.comparable.prevSnapshot,
            prevPresetLabel: options.comparable.prevPresetLabel,
          }
        : null,
    );
    setPresetAnnounce(
      !options.comparable && options.prevPresetLabel
        ? { targetSearch: nextSearch, locationKey: location.key, prevPresetLabel: options.prevPresetLabel }
        : null,
    );
    if (nextSearch !== location.search) {
      navigate({ pathname: '/simulator', search: nextSearch }, { replace: true });
    }
  };

  const handleSelectUnit = (unitId: number) => {
    const res = transitionToUnit(state, unitId, catalog, ctx);
    if (!res) return;
    if (res.next.mode === 'ready') {
      commitReady(res.next, {
        persistMemory: true,
        noticeMode: 'replace',
        nextNotice: formatActiveTransitionNotice(state, res, core.techById),
        comparable: null,
        prevPresetLabel: presetState?.label ?? null,
      });
    } else {
      setDiffBinding(null);
      setPresetAnnounce(null);
      setNoticeState(null);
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
      commitReady(res.next, {
        persistMemory: true,
        noticeMode: 'replace',
        nextNotice: formatActiveTransitionNotice(state, res, core.techById),
        comparable: null,
        prevPresetLabel: presetState?.label ?? null,
      });
    }
  };

  const handleSelectAge = (nextAge: number) => {
    if (state.mode !== 'ready') return;
    const res = transitionToAge(state, nextAge, catalog, ctx);
    if (res.next.mode === 'ready') {
      commitReady(res.next, {
        noticeMode: 'replace',
        nextNotice: formatActiveTransitionNotice(state, res, core.techById),
        comparable: null,
        prevPresetLabel: presetState?.label ?? null,
      });
    }
  };

  const handleToggleTech = (techId: number, triggerEl?: HTMLElement | null) => {
    if (state.mode !== 'ready' || !readyView || !presetState) return;
    recordInteracted(triggerEl);
    commitReady(toggleWorkbenchTech(state, techId, catalog, ctx), {
      noticeMode: 'keep',
      comparable: { action: { kind: 'toggle', techId }, prevSnapshot: readyView.snapshot, prevPresetLabel: presetState.label },
    });
  };

  const handleApplyPreset = (scope: 'all' | 'clear' | number, triggerEl?: HTMLElement | null) => {
    if (state.mode !== 'ready' || !readyView || !presetState) return;
    recordInteracted(triggerEl);
    commitReady(applyWorkbenchPreset(state, scope, catalog, ctx), {
      noticeMode: 'keep',
      comparable: { action: { kind: 'preset', scope }, prevSnapshot: readyView.snapshot, prevPresetLabel: presetState.label },
    });
  };

  const handleSelectOpp = (oppParam: string) => {
    if (state.mode !== 'ready') return;
    const nextSearch = encodeReadyStateQuery(state, oppParam);
    auditFocusedKeyRef.current = location.key;
    if (nextSearch !== location.search) navigate({ pathname: '/simulator', search: nextSearch }, { replace: true });
  };

  const handleClearOpp = () => {
    if (state.mode !== 'ready') return;
    const nextSearch = encodeReadyStateQuery(state, undefined);
    auditFocusedKeyRef.current = location.key;
    if (nextSearch !== location.search) navigate({ pathname: '/simulator', search: nextSearch }, { replace: true });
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
    setDiffBinding(null);
    setPresetAnnounce(null);
    setHighlightTargetId(null);
    setNoticeState(withNotice ? { search: '', text: SIM_RESET_NOTICE } : null);
    if (location.search !== '') navigate({ pathname: '/simulator', search: '' }, { replace: true });
  };

  const configCard = (
    <SimConfigCard
      state={state}
      presetState={presetState}
      unitList={unitList}
      fam={core.fam}
      onSelectUnit={handleSelectUnit}
      onSwitchTier={handleSwitchTier}
      onSwitchForm={handleSwitchForm}
      onSelectCiv={handleSelectCiv}
      onSelectAge={handleSelectAge}
      onApplyPreset={handleApplyPreset}
      onSelectCmp={handleSelectCmp}
      onBeforeDetailLink={handleBeforeDetailLink}
    />
  );

  const noticeBanner = visibleNotice ? (
    <div className="simw-notice ds-alert" role="status" aria-live="polite" aria-atomic="true" data-t="simw-notice">
      <Icon name="info" className="ic simw-notice-ic" />
      <span className="simw-notice-text">{visibleNotice}</span>
      <button
        type="button"
        className="simw-notice-close ds-center"
        aria-label="关闭提示"
        onClick={() => {
          pendingUrlNotices.delete(location.search);
          setNoticeState(null);
          setPendingRev((n) => n + 1);
        }}
      >
        <Icon name="x" />
      </button>
    </div>
  ) : null;

  return (
    <section id="simwork" className="pane" data-testid="simulator-workbench">
      <ToolPageHeader
        className="simw-head"
        title="科技模拟器"
        description="勾选科技，立即查看属性变化与研究费用。"
        dock={
          <CalcDock
            note={share.status}
            actions={[
              {
                label: share.copied ? '已复制' : '复制链接',
                icon: 'copy',
                primary: true,
                disabled: state.mode !== 'ready',
                onClick: () => {
                  if (state.mode !== 'ready' || !canonicalSearch) return;
                  void share.copy(() => sharePageUrl('/simulator', canonicalSearch, document.baseURI));
                },
              },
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

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-t="simw-diff-status">
        {diffAnnounce}
      </div>

      {state.mode === 'ready' && readyView && presetState ? (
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
            auditSlot={
              <SimTechAuditSection
                ctx={ctx} state={state} unitList={unitList} unitById={core.unitById} techById={core.techById} buildingById={core.buildingById}
                opponent={auditOpponent} activeOppParam={activeOppForEncode ?? null}
                entryNotice={locState?.auditEntryNotice ?? null} headingRef={auditHeadingRef}
                onSelectOpp={handleSelectOpp} onClearOpp={handleClearOpp}
              />
            }
          />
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
