import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useNavigationType } from 'react-router-dom';
import { pkButtonId } from './CounterGroup';
import { CounterSummaryCards } from './CounterSummaryCards';
import { COUNTER_BONUS_HEADING_ID } from './CounterCombatBasis';
import { ReverseCounterDetails } from './ReverseCounterDetails';
import { civs, type Core } from '../../../data';
import {
  buildReverseCounterCatalogMeta,
  hasValidCombatPairs,
  reverseCounterUnitLabel,
  reverseCounters,
  type ReverseCounterFilter,
} from '../../../domain/reverseCounters';
import { summarizePositiveBonuses, summarizeReverseThreats } from '../../../domain/unitCounterSummary';
import type { Trees, Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import {
  sessionWarrantsDetailsOpen,
  useReverseCounterSession,
  writeReverseCounterSession,
  type ReverseCounterLocation,
  type ReverseCounterSession,
} from '../reverseCounterSession';
import { getPkUnavailableReason, selectPkSummaryMode } from './ReverseCounterPkSummary';
import * as restoreNoteHelpers from './reverseCounterRestoreNote';
import './reverse-counters.css';

interface Props {
  target: Unit;
  rawTarget: Unit;
  targetIssues: string[];
  core: Core;
  corePending: boolean;
  coreError: boolean;
  retryCore: () => void;
  trees: Trees | null;
  rawTrees: unknown;
  treesPending: boolean;
  treesError: boolean;
  retryTrees: () => void;
  targetCiv: string;
  location: ReverseCounterLocation;
}

type DetailsFocusTarget = 'bonus' | 'knight-case';

const civNames = civs.map((civ) => civ.en);
export function ReverseCounters({
  target,
  rawTarget,
  targetIssues,
  core,
  corePending,
  coreError,
  retryCore,
  trees,
  rawTrees,
  treesPending,
  treesError,
  retryTrees,
  targetCiv,
  location,
}: Props) {
  const detailOnly = !core.unitById[target.id];
  const navigationType = useNavigationType();
  const explicitSectionNavigation = (location.hash === '#unit-notes' || location.hash === '#unit-reverse-counters') && navigationType !== 'POP';
  const currentSession = useReverseCounterSession(target.id, targetCiv, location);
  const currentSessionIdentity = currentSession.identity;
  const {
    state: restoreNoteState,
    setState: setRestoreNoteState,
    note: restoreNote,
    sessionIdentityRef: currentSessionIdentityRef,
  } = restoreNoteHelpers.useRestoreNoteState(currentSessionIdentity);
  const stored = currentSession.record;
  const hasRestorableSession = sessionWarrantsDetailsOpen(stored);
  const restorable = hasRestorableSession ? stored : null;
  const { markRestored } = currentSession;
  const storedFilter = restorable?.filters;
  const initialFilters: ReverseCounterFilter = {
    civ: storedFilter?.civ && civNames.includes(storedFilter.civ) ? storedFilter.civ : '',
    age: storedFilter?.age ?? null,
  };
  const [filter, setFilter] = useState<ReverseCounterFilter>(initialFilters);
  const [collapsed, setCollapsed] = useState<string[]>(restorable?.collapsed ?? []);
  const [expandedRows, setExpandedRows] = useState<string[]>(restorable?.expandedRows ?? []);
  const [openPk, setOpenPk] = useState<{ category: string; id: number } | null>(detailOnly ? null : (restorable?.openPk ?? null));
  const [detailsOpen, setDetailsOpen] = useState(!!restorable);
  const [anomalyDismissed, setAnomalyDismissed] = useState(false);
  const [detailsFocusJump, setDetailsFocusJump] = useState<{ target: DetailsFocusTarget; seq: number } | null>(null);
  const [originButton, setOriginButton] = useState('');
  const [defaultGroupsReady, setDefaultGroupsReady] = useState(!!restorable);
  const [activeSessionIdentity, setActiveSessionIdentity] = useState(currentSession.identity);
  const sessionStateReady = activeSessionIdentity === currentSession.identity;
  if (!sessionStateReady) {
    const next = currentSession.record;
    const nextRestorable = sessionWarrantsDetailsOpen(next) ? next : null;
    restoreNoteHelpers.clearRestoreNote(currentSessionIdentity, setRestoreNoteState);
    setFilter({
      civ: nextRestorable?.filters.civ && civNames.includes(nextRestorable.filters.civ) ? nextRestorable.filters.civ : '',
      age: nextRestorable?.filters.age ?? null,
    });
    setCollapsed(nextRestorable?.collapsed ?? []);
    setExpandedRows(nextRestorable?.expandedRows ?? []);
    setOpenPk(detailOnly ? null : (nextRestorable?.openPk ?? null));
    setDetailsOpen(!!nextRestorable);
    setAnomalyDismissed(false);
    setDetailsFocusJump(null);
    setOriginButton('');
    setDefaultGroupsReady(!!nextRestorable);
    setActiveSessionIdentity(currentSession.identity);
  }
  const queryTrees = treesError || treesPending ? null : trees;
  const catalogMeta = useMemo(() => buildReverseCounterCatalogMeta(core.units, core.unitById), [core]);
  const targetLabel = useMemo(() => reverseCounterUnitLabel(core, target, catalogMeta), [core, target, catalogMeta]);
  const rawResult = useMemo(() => reverseCounters(rawTarget, core.units, core, civNames, queryTrees, filter), [rawTarget, core, queryTrees, filter]);
  const baseResult = useMemo(() => reverseCounters(rawTarget, core.units, core, civNames, null, { civ: '', age: null }), [rawTarget, core]);
  const positiveSummary = useMemo(() => summarizePositiveBonuses(target), [target]);
  const threatSummary = useMemo(() => summarizeReverseThreats(rawTarget, baseResult, core, catalogMeta), [rawTarget, baseResult, core, catalogMeta]);
  const knightSpearRow =
    target.id === 38
      ? baseResult.groups.find((group) => group.category === '骑兵')?.rows.find((row) => row.members.some((member) => member.id === 93))
      : undefined;
  const knightMonk = target.id === 38 ? core.unitById[125] : undefined;
  const result = useMemo(() => {
    const targetDataWarning = targetIssues.some((field) => ['atks', 'armc', 'arms'].includes(field));
    if ((targetDataWarning || corePending || coreError) && rawResult.state === 'ready') return { ...rawResult, state: 'partial' as const };
    return rawResult;
  }, [rawResult, targetIssues, corePending, coreError]);
  const targetDataWarning = targetIssues.some((field) => ['atks', 'armc', 'arms'].includes(field));
  const hasDataAnomaly = corePending || coreError || treesError || targetIssues.length > 0 || result.state !== 'ready';
  const anomalyAutoOpen = hasDataAnomaly && !anomalyDismissed;
  const effectiveDetailsOpen = detailsOpen || anomalyAutoOpen;
  const basePkRow = useMemo(() => {
    if (
      !sessionStateReady ||
      !openPk ||
      corePending ||
      coreError ||
      baseResult.state !== 'ready' ||
      targetIssues.length > 0 ||
      !hasValidCombatPairs(rawTarget)
    ) {
      return null;
    }
    const group = baseResult.groups.find((item) => item.category === openPk.category);
    const row = group?.rows.find((item) => item.damage > 0 && item.members.some((member) => member.id === openPk.id));
    const member = row?.members.find((item) => item.id === openPk.id);
    const currentUnit = core.unitById[openPk.id];
    return row && member && currentUnit && member === currentUnit && hasValidCombatPairs(currentUnit) ? { ...row, unit: currentUnit } : null;
  }, [sessionStateReady, openPk, corePending, coreError, targetIssues, rawTarget, baseResult, core]);
  const filteredPkRow = useMemo(() => {
    if (!sessionStateReady || !openPk || corePending || coreError || result.state !== 'ready') return null;
    const group = result.groups.find((item) => item.category === openPk.category);
    const row = group?.rows.find((item) => item.damage > 0 && item.members.some((member) => member.id === openPk.id));
    const member = row?.members.find((item) => item.id === openPk.id);
    const currentUnit = core.unitById[openPk.id];
    return row && member && currentUnit && member === currentUnit && hasValidCombatPairs(currentUnit) ? { ...row, unit: currentUnit } : null;
  }, [sessionStateReady, openPk, corePending, coreError, result, core]);
  const pkSummaryMode = selectPkSummaryMode(sessionStateReady && !!openPk, result.state, !!filteredPkRow, !!basePkRow);
  const pkAllowed = result.state === 'ready' && targetIssues.length === 0 && !corePending && !coreError;
  const pkUnavailableReason = getPkUnavailableReason(targetLabel, targetDataWarning, corePending, coreError, result.state);
  const treeAvailabilityUnresolved = result.state === 'availability-unknown';
  const resolvePkButtonId = useCallback(
    (category: string, id: number) => {
      const group = result.groups.find((item) => item.category === category);
      const row = group?.rows.find((item) => item.members.some((member) => member.id === id));
      return pkButtonId(category, row?.unit.id ?? id);
    },
    [result.groups],
  );

  if (sessionStateReady && !defaultGroupsReady && result.groups.some((group) => group.rows.length)) {
    const first = result.groups.find((group) => group.rows.length)?.category;
    setCollapsed(result.groups.filter((group) => group.category !== first).map((group) => group.category));
    setDefaultGroupsReady(true);
  }

  if (sessionStateReady && openPk && !corePending && !coreError && !filteredPkRow && !basePkRow) {
    setOpenPk(null);
    setOriginButton('');
    restoreNoteHelpers.replaceRestoreNote(currentSessionIdentity, setRestoreNoteState, '所选 PK 形态已不在当前正贡献目录中或无法核实，已关闭核对。');
  }

  const saveSession = useCallback(
    (anchor?: string, fallbackAnchor?: string, top?: number, focus?: string | null) => {
      const root = document.getElementById('unit-reverse-counters');
      const viewportRows = effectiveDetailsOpen ? [...document.querySelectorAll<HTMLElement>('[data-reverse-row]')] : [];
      const visible = viewportRows.find((row) => {
        const rect = row.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
      });
      const rootRect = root?.getBoundingClientRect();
      const rootVisible = !!rootRect && rootRect.bottom > 0 && rootRect.top < window.innerHeight;
      const anchorElement = effectiveDetailsOpen ? (anchor && document.getElementById(anchor)) || visible || (rootVisible ? root : null) : null;
      const fallbackElement = effectiveDetailsOpen
        ? (fallbackAnchor && document.getElementById(fallbackAnchor)) || anchorElement?.closest('[data-reverse-group]') || null
        : null;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement.id : '';
      const value: ReverseCounterSession = {
        version: 1,
        location: { pathname: location.pathname, search: location.search, hash: location.hash },
        filters: effectiveDetailsOpen ? filter : { civ: '', age: null },
        collapsed,
        expandedRows,
        openPk: effectiveDetailsOpen ? openPk : null,
        anchor: anchorElement?.id || null,
        fallbackAnchor: anchorElement ? fallbackElement?.id || root?.id || null : null,
        offset: top ?? anchorElement?.getBoundingClientRect().top ?? 0,
        focus: effectiveDetailsOpen ? (focus === undefined ? (anchorElement ? active || null : null) : focus) : null,
        detailsExpanded: effectiveDetailsOpen,
      };
      writeReverseCounterSession(currentSession.key, value);
    },
    [currentSession.key, location, filter, collapsed, expandedRows, openPk, effectiveDetailsOpen],
  );
  const waitingRestore = currentSession.restorePending && hasRestorableSession;

  useEffect(() => {
    const save = () => {
      if (!waitingRestore) saveSession();
    };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [saveSession, waitingRestore]);

  restoreNoteHelpers.useRestoreNoteEffect({
    currentSession: { ...currentSession, record: restorable },
    skipReaderLocationRestore: explicitSectionNavigation,
    sessionIdentityRef: currentSessionIdentityRef,
    sessionStateReady,
    treesPending,
    corePending,
    coreError,
    hasBasePkRow: !!basePkRow,
    state: restoreNoteState,
    setNoteState: setRestoreNoteState,
    setOriginButton,
    pkButtonId: resolvePkButtonId,
  });

  useEffect(() => {
    if (sessionStateReady && !waitingRestore) saveSession();
  }, [sessionStateReady, waitingRestore, saveSession]);

  useEffect(() => {
    if (!detailsFocusJump || !effectiveDetailsOpen) return;
    const jump = detailsFocusJump;
    const frame = requestAnimationFrame(() => {
      const targetId = jump.target === 'bonus' ? COUNTER_BONUS_HEADING_ID : 'ud-reverse-case-title';
      const element = document.getElementById(targetId);
      if (element) {
        const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        element.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
        element.focus({ preventScroll: true });
      }
      setDetailsFocusJump((current) => (current?.seq === jump.seq ? null : current));
    });
    return () => cancelAnimationFrame(frame);
  }, [detailsFocusJump, effectiveDetailsOpen]);

  const requestDetailsFocus = (focusTarget: DetailsFocusTarget) => {
    markRestored();
    setAnomalyDismissed(false);
    setDetailsOpen(true);
    setDetailsFocusJump((current) => ({ target: focusTarget, seq: (current?.seq ?? 0) + 1 }));
  };
  const toggleDetails = () => {
    markRestored();
    if (effectiveDetailsOpen) {
      setDetailsOpen(false);
      if (hasDataAnomaly) setAnomalyDismissed(true);
    } else {
      setAnomalyDismissed(false);
      setDetailsOpen(true);
    }
  };
  const toggleGroup = (category: string) => {
    markRestored();
    setCollapsed((current) => (current.includes(category) ? current.filter((item) => item !== category) : [...current, category]));
  };
  const expandRows = (category: string) => {
    markRestored();
    setExpandedRows((current) => (current.includes(category) ? current.filter((item) => item !== category) : [...current, category]));
  };
  const changeFilter = (next: ReverseCounterFilter) => {
    restoreNoteHelpers.clearRestoreNote(currentSessionIdentity, setRestoreNoteState);
    markRestored();
    setFilter(next);
    setOpenPk(null);
    setDefaultGroupsReady(false);
    setCollapsed([]);
  };
  const closePk = (focusId = originButton || (openPk ? resolvePkButtonId(openPk.category, openPk.id) : '')) => {
    restoreNoteHelpers.invalidateRestoreNote(restoreNoteState, currentSessionIdentity, setRestoreNoteState);
    markRestored();
    setOpenPk(null);
    requestAnimationFrame(() => {
      const focus =
        (focusId ? document.getElementById(focusId) : null) ??
        document.getElementById('unit-reverse-title') ??
        document.getElementById('unit-reverse-counters');
      focus?.focus();
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && openPk) {
      event.preventDefault();
      closePk();
    }
  };
  const openPkForRow = (category: string, id: number, buttonId: string) => {
    markRestored();
    setOpenPk({ category, id });
    setOriginButton(buttonId);
    requestAnimationFrame(() => document.getElementById(`reverse-counter-pk-title-${id}`)?.focus());
  };
  const captureNavigation = (event: MouseEvent<HTMLElement>) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link) return;
    markRestored();
    const row = link.closest<HTMLElement>('[data-reverse-row]');
    const group = link.closest<HTMLElement>('[data-reverse-group]');
    const rowOffset = row?.getBoundingClientRect().top;
    const focus = link.id || (document.activeElement instanceof HTMLElement ? document.activeElement.id || null : null);
    saveSession(row?.id ?? group?.id, group?.id, rowOffset, focus);
  };

  return (
    <section
      id="unit-reverse-counters"
      className="ud-section ud-reverse"
      aria-labelledby="unit-reverse-title"
      aria-busy={corePending || treesPending}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onClickCapture={captureNavigation}
    >
      <div className="ud-reverse-heading ds-row-wrap">
        <h2 id="unit-reverse-title" tabIndex={-1}>
          <Icon name="swords" /> 克制与被克制
        </h2>
        <span className="ud-reverse-source">基础目录 · 非胜率</span>
      </div>
      <CounterSummaryCards
        targetId={target.id}
        positive={positiveSummary}
        threats={threatSummary}
        core={core}
        detailsOpen={effectiveDetailsOpen}
        onJumpToBonusBasis={() => requestDetailsFocus('bonus')}
        onJumpToKnightCase={() => requestDetailsFocus('knight-case')}
      />
      <button
        type="button"
        className="ud-counter-details-toggle ds-subcard ds-row-between"
        data-t="counter-details-toggle"
        aria-expanded={effectiveDetailsOpen}
        aria-controls="unit-counter-details"
        onClick={toggleDetails}
      >
        <span>
          {effectiveDetailsOpen ? (
            '收起完整类别依据与筛选'
          ) : threatSummary.totalContributions > 0 ? (
            <>
              展开完整类别依据与筛选
              <span className="nw">
                （共 <span className="num nw">{threatSummary.totalContributions} 项</span>反向贡献）
              </span>
            </>
          ) : (
            '展开护甲类别与筛选依据'
          )}
        </span>
        <Icon name={effectiveDetailsOpen ? 'chevron-up' : 'chevron-down'} />
      </button>
      {effectiveDetailsOpen && (
        <div id="unit-counter-details" className="ud-counter-details">
          <ReverseCounterDetails
            target={target}
            rawTarget={rawTarget}
            targetIssues={targetIssues}
            targetDataWarning={targetDataWarning}
            targetLabel={targetLabel}
            targetCiv={targetCiv}
            result={result}
            catalogMeta={catalogMeta}
            filter={filter}
            core={core}
            corePending={corePending}
            coreError={coreError}
            retryCore={retryCore}
            trees={trees}
            rawTrees={rawTrees}
            treesPending={treesPending}
            treesError={treesError}
            retryTrees={retryTrees}
            restoreNote={restoreNote}
            collapsed={collapsed}
            expandedRows={expandedRows}
            openPk={openPk}
            basePkRow={basePkRow}
            pkSummaryMode={pkSummaryMode}
            pkAllowed={pkAllowed}
            pkUnavailableReason={pkUnavailableReason}
            treeAvailabilityUnresolved={treeAvailabilityUnresolved}
            knightSpearRow={knightSpearRow}
            knightMonk={knightMonk}
            civNames={civNames}
            onFilterChange={changeFilter}
            onToggleGroup={toggleGroup}
            onExpandRows={expandRows}
            onOpenPk={openPkForRow}
            onClosePk={closePk}
            resolvePkButtonId={resolvePkButtonId}
          />
        </div>
      )}
    </section>
  );
}
