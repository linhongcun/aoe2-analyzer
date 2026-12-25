import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useNavigationType } from 'react-router-dom';
import { civs, type Core } from '../../../data';
import { buildReverseCounterCatalogMeta, hasValidCombatPairs, reverseCounterUnitLabel, reverseCounters, type ReverseCounterFilter, type ReverseCounterResult } from '../../../domain/reverseCounters';
import type { Trees, Unit } from '../../../domain/types';
import { summarizePositiveBonuses, summarizeReverseThreats } from '../../../domain/unitCounterSummary';
import { Icon } from '../../../shared/ui/Icon';
import { useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import {
  sessionWarrantsDetailsOpen,
  useReverseCounterSession,
  writeReverseCounterScroll,
  writeReverseCounterSession,
  type ReverseCounterLocation,
  type ReverseCounterSession,
} from '../reverseCounterSession';
import { COUNTER_BONUS_HEADING_ID } from './CounterCombatBasis';
import { pkButtonId } from './CounterGroup';
import { CounterSummaryCards } from './CounterSummaryCards';
import { ReverseCounterDetails } from './ReverseCounterDetails';
import { getPkUnavailableReason, selectPkSummaryMode } from './ReverseCounterPkSummary';
import * as restoreNoteHelpers from './reverseCounterRestoreNote';
import './unit-counters-rank.css';

interface Props {
  target: Unit; rawTarget: Unit; targetIssues: string[];
  core: Core; corePending: boolean; coreError: boolean; retryCore: () => void;
  trees: Trees | null; rawTrees: unknown; treesPending: boolean; treesError: boolean; retryTrees: () => void;
  targetCiv: string; location: ReverseCounterLocation;
}

type DetailsFocusTarget = 'bonus' | 'knight-case';
const civNames = civs.map((civ) => civ.en);
const filterFromRecord = (rec: ReverseCounterSession | null): ReverseCounterFilter => ({
  civ: rec?.filters.civ && civNames.includes(rec.filters.civ) ? rec.filters.civ : '',
  age: rec?.filters.age ?? null,
});

function findPkRow(res: ReverseCounterResult, openPk: { category: string; id: number } | null, core: Core, ready: boolean) {
  if (!ready || !openPk || res.state !== 'ready') return null;
  const row = res.groups.find((g) => g.category === openPk.category)?.rows.find((item) => item.damage > 0 && item.members.some((m) => m.id === openPk.id));
  const member = row?.members.find((m) => m.id === openPk.id);
  const currentUnit = core.unitById[openPk.id];
  return row && member && currentUnit && member === currentUnit && hasValidCombatPairs(currentUnit) ? { ...row, unit: currentUnit } : null;
}

export function ReverseCounters({
  target, rawTarget, targetIssues, core, corePending, coreError, retryCore,
  trees, rawTrees, treesPending, treesError, retryTrees, targetCiv, location,
}: Props) {
  const detailOnly = !core.unitById[target.id];
  const navigationType = useNavigationType();
  const {
    transitionSeq,
    currentEntryId,
    isTrueHistoryPop,
    isTransitionCancelled,
    subscribeTransitionCancel,
    completeOwnerScroll,
  } = useRouteScrollContext();
  const explicitSectionNavigation = (location.hash === '#unit-notes' || location.hash === '#unit-reverse-counters') && navigationType !== 'POP';
  const currentSession = useReverseCounterSession(target.id, targetCiv, location, currentEntryId, isTrueHistoryPop);
  const { identity: currentSessionIdentity, record: stored, markRestored } = currentSession;
  const { state: restoreNoteState, setState: setRestoreNoteState, note: restoreNote, sessionIdentityRef: currentSessionIdentityRef } =
    restoreNoteHelpers.useRestoreNoteState(currentSessionIdentity);
  const hasRestorableSession = sessionWarrantsDetailsOpen(stored);
  const restorable = hasRestorableSession ? stored : null;

  const [filter, setFilter] = useState<ReverseCounterFilter>(() => filterFromRecord(restorable));
  const [collapsed, setCollapsed] = useState<string[]>(restorable?.collapsed ?? []);
  const [expandedRows, setExpandedRows] = useState<string[]>(restorable?.expandedRows ?? []);
  const [openPk, setOpenPk] = useState<{ category: string; id: number } | null>(detailOnly ? null : (restorable?.openPk ?? null));
  const [detailsOpen, setDetailsOpen] = useState(!!restorable);
  const [anomalyDismissed, setAnomalyDismissed] = useState(false);
  const [detailsFocusJump, setDetailsFocusJump] = useState<{ target: DetailsFocusTarget; seq: number } | null>(null);
  const [originButton, setOriginButton] = useState('');
  const [defaultGroupsReady, setDefaultGroupsReady] = useState(!!restorable);
  const [activeSessionIdentity, setActiveSessionIdentity] = useState(currentSessionIdentity);
  const sessionStateReady = activeSessionIdentity === currentSessionIdentity;
  if (!sessionStateReady) {
    const nextRestorable = sessionWarrantsDetailsOpen(stored) ? stored : null;
    restoreNoteHelpers.clearRestoreNote(currentSessionIdentity, setRestoreNoteState);
    setFilter(filterFromRecord(nextRestorable));
    setCollapsed(nextRestorable?.collapsed ?? []);
    setExpandedRows(nextRestorable?.expandedRows ?? []);
    setOpenPk(detailOnly ? null : (nextRestorable?.openPk ?? null));
    setDetailsOpen(!!nextRestorable);
    setAnomalyDismissed(false);
    setDetailsFocusJump(null);
    setOriginButton('');
    setDefaultGroupsReady(!!nextRestorable);
    setActiveSessionIdentity(currentSessionIdentity);
  }

  const queryTrees = treesError || treesPending ? null : trees;
  const catalogMeta = useMemo(() => buildReverseCounterCatalogMeta(core.units, core.unitById), [core]);
  const targetLabel = useMemo(() => reverseCounterUnitLabel(core, target, catalogMeta), [core, target, catalogMeta]);
  const rawResult = useMemo(() => reverseCounters(rawTarget, core.units, core, civNames, queryTrees, filter), [rawTarget, core, queryTrees, filter]);
  const baseResult = useMemo(() => reverseCounters(rawTarget, core.units, core, civNames, null, { civ: '', age: null }), [rawTarget, core]);
  const positiveSummary = useMemo(() => summarizePositiveBonuses(target), [target]);
  const threatSummary = useMemo(() => summarizeReverseThreats(rawTarget, baseResult, core, catalogMeta), [rawTarget, baseResult, core, catalogMeta]);
  const knightSpearRow = target.id === 38 ? baseResult.groups.find((g) => g.category === '骑兵')?.rows.find((row) => row.members.some((m) => m.id === 93)) : undefined;
  const knightMonk = target.id === 38 ? core.unitById[125] : undefined;
  const targetDataWarning = targetIssues.some((field) => ['atks', 'armc', 'arms'].includes(field));
  const result = useMemo(
    () => ((targetDataWarning || corePending || coreError) && rawResult.state === 'ready' ? { ...rawResult, state: 'partial' as const } : rawResult),
    [rawResult, targetDataWarning, corePending, coreError],
  );
  const hasDataAnomaly = corePending || coreError || treesError || targetIssues.length > 0 || result.state !== 'ready';
  const effectiveDetailsOpen = detailsOpen || (hasDataAnomaly && !anomalyDismissed);
  const basePkRow = useMemo(
    () => findPkRow(baseResult, openPk, core, sessionStateReady && !corePending && !coreError && targetIssues.length === 0 && hasValidCombatPairs(rawTarget)),
    [sessionStateReady, openPk, corePending, coreError, targetIssues, rawTarget, baseResult, core],
  );
  const filteredPkRow = useMemo(() => findPkRow(result, openPk, core, sessionStateReady && !corePending && !coreError), [sessionStateReady, openPk, corePending, coreError, result, core]);
  const pkSummaryMode = selectPkSummaryMode(sessionStateReady && !!openPk, result.state, !!filteredPkRow, !!basePkRow);
  const pkAllowed = result.state === 'ready' && targetIssues.length === 0 && !corePending && !coreError;
  const pkUnavailableReason = getPkUnavailableReason(targetLabel, targetDataWarning, corePending, coreError, result.state);
  const resolvePkButtonId = useCallback(
    (category: string, id: number) => pkButtonId(category, result.groups.find((item) => item.category === category)?.rows.find((item) => item.members.some((m) => m.id === id))?.unit.id ?? id),
    [result.groups],
  );

  if (sessionStateReady && !defaultGroupsReady && result.groups.some((g) => g.rows.length)) {
    const first = result.groups.find((g) => g.rows.length)?.category;
    setCollapsed(result.groups.filter((g) => g.category !== first).map((g) => g.category));
    setDefaultGroupsReady(true);
  }
  if (sessionStateReady && openPk && !corePending && !coreError && !filteredPkRow && !basePkRow) {
    setOpenPk(null);
    setOriginButton('');
    restoreNoteHelpers.replaceRestoreNote(currentSessionIdentity, setRestoreNoteState, '所选 PK 形态已不在当前正贡献目录中或无法核实，已关闭核对。');
  }

  const saveSession = useCallback(
    (persistScrollAnchor: boolean, anchor?: string, fallbackAnchor?: string, top?: number, focus?: string | null) => {
      // 可复用 UI 筛选/展开态按 URL 写入，绝不写入或覆盖条目专属阅读坐标
      writeReverseCounterSession(currentSession.key, {
        version: 1,
        location: { pathname: location.pathname, search: location.search, hash: location.hash },
        filters: effectiveDetailsOpen ? filter : { civ: '', age: null },
        collapsed, expandedRows, openPk: effectiveDetailsOpen ? openPk : null,
        anchor: null, fallbackAnchor: null, offset: 0, focus: null,
        detailsExpanded: effectiveDetailsOpen,
      });
      if (!persistScrollAnchor) return;
      const root = document.getElementById('unit-reverse-counters');
      const visible = effectiveDetailsOpen
        ? [...document.querySelectorAll<HTMLElement>('[data-reverse-row]')].find((row) => {
            const rect = row.getBoundingClientRect();
            return rect.bottom > 0 && rect.top < window.innerHeight;
          })
        : undefined;
      const rootRect = root?.getBoundingClientRect();
      const rootVisible = !!rootRect && rootRect.bottom > 0 && rootRect.top < window.innerHeight;
      const anchorEl = effectiveDetailsOpen ? (anchor && document.getElementById(anchor)) || visible || (rootVisible ? root : null) : null;
      const fallbackEl = effectiveDetailsOpen ? (fallbackAnchor && document.getElementById(fallbackAnchor)) || anchorEl?.closest('[data-reverse-group]') || null : null;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement.id : '';
      writeReverseCounterScroll(currentEntryId, {
        version: 1,
        targetId: target.id,
        location: { pathname: location.pathname, search: location.search, hash: location.hash },
        anchor: anchorEl?.id || null,
        fallbackAnchor: anchorEl ? fallbackEl?.id || root?.id || null : null,
        offset: top ?? anchorEl?.getBoundingClientRect().top ?? 0,
        focus: effectiveDetailsOpen ? (focus === undefined ? (anchorEl ? active || null : null) : focus) : null,
      });
    },
    [currentEntryId, currentSession.key, location, target.id, filter, collapsed, expandedRows, openPk, effectiveDetailsOpen],
  );
  const waitingRestore = currentSession.restorePending && hasRestorableSession;

  useEffect(() => {
    const save = () => { if (!waitingRestore) saveSession(true); };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [saveSession, waitingRestore]);

  restoreNoteHelpers.useRestoreNoteEffect({
    currentSession: { ...currentSession, record: restorable }, skipReaderLocationRestore: explicitSectionNavigation,
    sessionIdentityRef: currentSessionIdentityRef, sessionStateReady, treesPending, corePending, coreError,
    hasBasePkRow: !!basePkRow, state: restoreNoteState, setNoteState: setRestoreNoteState, setOriginButton, pkButtonId: resolvePkButtonId,
    transitionSeq, isTransitionCancelled, subscribeTransitionCancel, completeOwnerScroll,
  });

  useEffect(() => { if (sessionStateReady && !waitingRestore) saveSession(false); }, [sessionStateReady, waitingRestore, saveSession]);

  useEffect(() => {
    if (!detailsFocusJump || !effectiveDetailsOpen) return;
    const jump = detailsFocusJump;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(jump.target === 'bonus' ? COUNTER_BONUS_HEADING_ID : 'ud-reverse-case-title');
      if (element) {
        const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        element.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
        element.focus({ preventScroll: true });
      }
      setDetailsFocusJump((cur) => (cur?.seq === jump.seq ? null : cur));
    });
    return () => cancelAnimationFrame(frame);
  }, [detailsFocusJump, effectiveDetailsOpen]);

  const requestDetailsFocus = (focusTarget: DetailsFocusTarget) => {
    markRestored(); setAnomalyDismissed(false); setDetailsOpen(true);
    setDetailsFocusJump((cur) => ({ target: focusTarget, seq: (cur?.seq ?? 0) + 1 }));
  };
  const toggleDetails = () => { markRestored(); setDetailsOpen(!effectiveDetailsOpen); setAnomalyDismissed(effectiveDetailsOpen ? hasDataAnomaly : false); };
  const toggleListItem = (setter: React.Dispatch<React.SetStateAction<string[]>>, category: string) => {
    markRestored(); setter((cur) => (cur.includes(category) ? cur.filter((item) => item !== category) : [...cur, category]));
  };
  const changeFilter = (next: ReverseCounterFilter) => {
    restoreNoteHelpers.clearRestoreNote(currentSessionIdentity, setRestoreNoteState);
    markRestored(); setFilter(next); setOpenPk(null); setDefaultGroupsReady(false); setCollapsed([]);
  };
  const closePk = (focusId = originButton || (openPk ? resolvePkButtonId(openPk.category, openPk.id) : '')) => {
    restoreNoteHelpers.invalidateRestoreNote(restoreNoteState, currentSessionIdentity, setRestoreNoteState);
    markRestored(); setOpenPk(null);
    requestAnimationFrame(() => {
      ((focusId ? document.getElementById(focusId) : null) ?? document.getElementById('unit-reverse-title') ?? document.getElementById('unit-reverse-counters'))?.focus();
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => { if (event.key === 'Escape' && openPk) { event.preventDefault(); closePk(); } };
  const openPkForRow = (category: string, id: number, buttonId: string) => {
    markRestored(); setOpenPk({ category, id }); setOriginButton(buttonId);
    requestAnimationFrame(() => document.getElementById(`reverse-counter-pk-title-${id}`)?.focus());
  };
  const captureNavigation = (event: MouseEvent<HTMLElement>) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link) return;
    markRestored();
    const row = link.closest<HTMLElement>('[data-reverse-row]');
    const group = link.closest<HTMLElement>('[data-reverse-group]');
    const focus = link.id || (document.activeElement instanceof HTMLElement ? document.activeElement.id || null : null);
    saveSession(true, row?.id ?? group?.id, group?.id, row?.getBoundingClientRect().top, focus);
  };

  return (
    <section id="unit-reverse-counters" className="ud-section ud-reverse" aria-labelledby="unit-reverse-title" aria-busy={corePending || treesPending} tabIndex={-1} onKeyDown={onKeyDown} onClickCapture={captureNavigation}>
      <div className="ud-reverse-heading ds-row-wrap">
        <h2 id="unit-reverse-title" tabIndex={-1}><Icon name="swords" /> 克制与被克制</h2>
        <span className="ud-reverse-source">基础目录 · 非胜率</span>
      </div>
      <CounterSummaryCards
        targetId={target.id} positive={positiveSummary} threats={threatSummary} core={core} detailsOpen={effectiveDetailsOpen}
        onJumpToBonusBasis={() => requestDetailsFocus('bonus')} onJumpToKnightCase={() => requestDetailsFocus('knight-case')}
      />
      <button type="button" className="ud-counter-details-toggle ds-subcard ds-row-between" data-t="counter-details-toggle" aria-expanded={effectiveDetailsOpen} aria-controls="unit-counter-details" onClick={toggleDetails}>
        <span>
          {effectiveDetailsOpen ? '收起完整类别依据与筛选' : threatSummary.totalContributions > 0 ? (
            <>展开完整类别依据与筛选<span className="nw">（共 <span className="num nw">{threatSummary.totalContributions} 项</span>反向贡献）</span></>
          ) : '展开护甲类别与筛选依据'}
        </span>
        <Icon name={effectiveDetailsOpen ? 'chevron-up' : 'chevron-down'} />
      </button>
      {effectiveDetailsOpen && (
        <div id="unit-counter-details" className="ud-counter-details">
          <ReverseCounterDetails
            target={target} rawTarget={rawTarget} targetIssues={targetIssues} targetDataWarning={targetDataWarning} targetLabel={targetLabel} targetCiv={targetCiv}
            result={result} catalogMeta={catalogMeta} filter={filter} core={core} corePending={corePending} coreError={coreError} retryCore={retryCore}
            trees={trees} rawTrees={rawTrees} treesPending={treesPending} treesError={treesError} retryTrees={retryTrees} restoreNote={restoreNote}
            collapsed={collapsed} expandedRows={expandedRows} openPk={openPk} basePkRow={basePkRow} pkSummaryMode={pkSummaryMode}
            pkAllowed={pkAllowed} pkUnavailableReason={pkUnavailableReason} treeAvailabilityUnresolved={result.state === 'availability-unknown'}
            knightSpearRow={knightSpearRow} knightMonk={knightMonk} civNames={civNames} onFilterChange={changeFilter}
            onToggleGroup={(cat) => toggleListItem(setCollapsed, cat)} onExpandRows={(cat) => toggleListItem(setExpandedRows, cat)}
            onOpenPk={openPkForRow} onClosePk={closePk} resolvePkButtonId={resolvePkButtonId}
          />
        </div>
      )}
    </section>
  );
}
