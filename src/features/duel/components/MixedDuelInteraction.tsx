/** 混编对战交互与结果视图：动作、编辑器、提交条、结果与退出确认。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import { formatMixedUnitReplacedNote } from '../../../domain/duelBudget';
import { emptyMixedDuel, encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE, type MixedFightResult } from '../../../domain/mixedFight';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import type { DuelRadarController } from '../hooks/useDuelRadar';
import { useDuelPanelState } from '../hooks/useDuelPanelState';
import { useMixedDuelExit, type MixedExitMode } from '../hooks/useMixedDuelExit';
import { useMixedSteadyModal } from '../hooks/useMixedSteadyModal';
import type { UseSim2dBatchController, UseSim2dRunState } from '../hooks/useSim2dEngine';
import { patchMixedEnvInput, resolveMixedEnvFallbackKind, type DuelBattleEnvView } from '../logic/duelEnvView';
import type { MixedInvestment } from '../logic/duelInvestment';
import { setMixedRowQtySource, swapDuelGroupMemory, swapMixedQtyMemory, type DuelModeMemory } from '../logic/duelModeMemory';
import type { DuelSummary } from '../logic/duelSummary';
import { swapMixedDuelInput } from '../logic/duelSwap';
import { collectModeledSplashNames, hasJurchenFriendlyFireReduction, mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import { mixedSideCanKite } from '../logic/duelKiteView';
import { getMixedHeroTrainLimit } from '../logic/mixedHeroPolicy';
import type { MixedSimMeta } from '../logic/mixedBuildingsSanitize';
import { resolveMixedSide, type MixedFieldError, type MixedSideView } from '../logic/mixedDuel';
import { mixedObjectChangeHint, type MixedTechIssueAnalysis } from '../logic/mixedInvalidTechs';
import type { MixedSideTechCountView } from '../logic/mixedTechCounts';
import { buildMixedPresetInput, type MixedHighlightPreset, type MixedPresetUndoSnapshot } from '../logic/mixedPresets';
import { matchesMixedSteadyOrigin, type MixedSteadyOriginSession } from '../logic/mixedQuickLoadBridge';
import type { MixedTrainingTransfer } from '../logic/mixedTrainingTransfer';
import { MIXED_ENGINE_MODEL_LABEL, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { BattleEnvBar } from './BattleEnvBar';
import { DuelModeBar, type TopMode } from './DuelModeBar';
import { DuelPageHead } from './DuelPageHead';
import { useDeterministicSeedFocus } from './DuelSharedParts';
import { DuelStickyResult, type DuelStickyTone } from './DuelStickyResult';
import { FriendlyFireToggle } from './FriendlyFireToggle';
import { MixedBanners, type MixedNotice } from './MixedBanners';
import { MixedExitConfirm } from './MixedExitConfirm';
import { MixedPresetsBar } from './MixedPresetsBar';
import { MixedRules } from './MixedResult';
import { MixedResultSection } from './MixedResultSection';
import { MixedSideEditor } from './MixedSideEditor';
import { MixedSidesSection } from './MixedSidesSection';
import { MixedSteadyLoadModal } from './MixedSteadyLoadModal';
import { MixedSteadyOriginBanner } from './MixedSteadyOriginBanner';
import type { MixedReceiptPhase } from './MixedTechReceipt';
import { canonicalMixedSidesSig } from '../logic/mixedSteadyLoad';

const DATA_VERSION = mixedDataVersion(DATA_SOURCES);
type CoreData = NonNullable<CoreTreesResources['core']['data']>;
type MixedViewState = { a: MixedSideView | null; b: MixedSideView | null; error: string } | null;
type MixedBundle = { meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null;
type StateSetter<T> = Dispatch<SetStateAction<T>>;
type StickyState = { summary: DuelSummary; tone: DuelStickyTone; targetEl: HTMLElement | null; ariaLabel: string } | null;

interface MixedDuelInteractionProps {
  raw: string; input: MixedDuelInput; seed: number; bPending: boolean; modeMemory: DuelModeMemory; setParams: SetURLSearchParams;
  core: CoreData | null; ctx: SimContext | null; view: MixedViewState;
  techAnalysis: { a: MixedTechIssueAnalysis; b: MixedTechIssueAnalysis } | null;
  techCounts?: { a: MixedSideTechCountView; b: MixedSideTechCountView } | null;
  training: { a: MixedTrainingTransfer; b: MixedTrainingTransfer } | null;
  unitEntries: { u: Unit }[]; formatUnitLabel: (unit: Unit) => string;
  investments: { a: MixedInvestment; b: MixedInvestment } | null;
  ready: boolean; legacy: boolean; dataMismatch: boolean; loadError: boolean;
  protocolErrors: readonly string[]; fields: readonly MixedFieldError[];
  canCompute: boolean; shouldRun: boolean; stale: boolean; mixedHasModeledSplash: boolean; effectiveFf: boolean;
  envView: DuelBattleEnvView; aEntityTotal: number; bEntityTotal: number; predictedOverCap: boolean; receiptPhase: MixedReceiptPhase;
  runState: UseSim2dRunState<MixedSimMeta>; batch: UseSim2dBatchController;
  radar: DuelRadarController<MixedSimMeta>; onRequestRadarScan: () => void; autoPlayNonce: number;
  presetsOpen: boolean; setPresetsOpen: StateSetter<boolean>;
  presetError: string | null; setPresetError: StateSetter<string | null>;
  undoSnapshot: MixedPresetUndoSnapshot | null; setUndoSnapshot: StateSetter<MixedPresetUndoSnapshot | null>;
  matchedBundle: MixedBundle; fallbackError: Extract<MixedFightResult, { status: 'error' }> | null; resolvedBundle: MixedBundle;
  hasVisibleResult: boolean; stickyState: StickyState; retryResources: () => void;
  replacedPositions: readonly string[]; showBuildingsCleanedBanner: boolean;
  notice: MixedNotice | null; shareFallback: string; exitMode: MixedExitMode | null;
  techObjectHints: Partial<Record<'a' | 'b', string>>;
  pendingModeFocusRef?: MutableRefObject<TopMode | null>;
  setComputeSig: StateSetter<string | null>; setAutoEligible: StateSetter<boolean>; setHasRun: StateSetter<boolean>;
  setPendingUserEditRaw: StateSetter<string | null>; setPendingSeedRaw: StateSetter<string | null>; setPendingUpgradeRaw: StateSetter<string | null>;
  setFocusTick: StateSetter<number>; setCalcEl: StateSetter<HTMLDivElement | null>; setNotice: StateSetter<MixedNotice | null>;
  setShareFallback: StateSetter<string>; setExitMode: StateSetter<MixedExitMode | null>;
  setTechObjectHints: StateSetter<Partial<Record<'a' | 'b', string>>>;
  shareRequestRef: MutableRefObject<number>; originFocusRef: MutableRefObject<HTMLElement | null>; pendingKeyboardExitRef: MutableRefObject<boolean>;
  shareFallbackRef: RefObject<HTMLTextAreaElement>; lastEditRef: MutableRefObject<{ side: 'a' | 'b'; id?: string } | null>;
  resultHeading: RefObject<HTMLHeadingElement>; configError: RefObject<HTMLElement>;
  pendingResultFocusRef: MutableRefObject<{ signature: string; scroll: boolean } | null>; upgradeFocusRef: MutableRefObject<string | null>;
  lastSelfWrittenRawRef: MutableRefObject<string | null>;
  allowedSteadyRawRef: MutableRefObject<string | null>;
  hasRun: boolean;
  clearPreloadedSnap: () => void;
  bindResultEl: (el: HTMLElement | null) => void;
  onBldgDraftInvalidChange?: (side: 'a' | 'b', slotIndex: number, invalid: boolean) => void;
}

export function MixedDuelInteraction(props: MixedDuelInteractionProps) {
  const {
    raw, input, seed, bPending, modeMemory, setParams, core, ctx, view, techAnalysis, techCounts, training, unitEntries, formatUnitLabel, investments,
    ready, legacy, dataMismatch, loadError, protocolErrors, fields, canCompute, shouldRun, stale, mixedHasModeledSplash, effectiveFf,
    envView, aEntityTotal, bEntityTotal, predictedOverCap, receiptPhase, runState, batch, radar, onRequestRadarScan, autoPlayNonce,
    presetsOpen, setPresetsOpen, presetError, setPresetError, undoSnapshot, setUndoSnapshot,
    matchedBundle, fallbackError, resolvedBundle,
    hasVisibleResult, stickyState, retryResources, replacedPositions, showBuildingsCleanedBanner, notice, shareFallback, exitMode, techObjectHints,
    pendingModeFocusRef, setComputeSig, setAutoEligible, setHasRun, setPendingUserEditRaw, setPendingSeedRaw, setPendingUpgradeRaw,
    setFocusTick, setCalcEl, setNotice, setShareFallback, setExitMode, setTechObjectHints, shareRequestRef, originFocusRef, pendingKeyboardExitRef, shareFallbackRef,
    lastEditRef, resultHeading, configError, pendingResultFocusRef, upgradeFocusRef, lastSelfWrittenRawRef, allowedSteadyRawRef, hasRun, clearPreloadedSnap, bindResultEl, onBldgDraftInvalidChange,
  } = props;

  const nonSeedRaw = useMemo(() => encodeMixedDuel({ ...input, seed: undefined }, { omitB: bPending }).toString(), [input, bPending]);
  const pendingDetFocusRef = useRef<string | null>(null);
  const isReadyDeterministic = resolvedBundle?.outcome.engineKind === 'sim2d' && resolvedBundle.outcome.sim2d?.summary.stochasticRolls === 0;
  useDeterministicSeedFocus({ pendingRef: pendingDetFocusRef, expectedSig: nonSeedRaw, outcome: resolvedBundle?.outcome, readySig: nonSeedRaw, blocked: stale || Boolean(fallbackError) });

  const latestRawRef = useRef(raw);
  const noticeRafRef = useRef<number | null>(null);
  const pendingCollapseRef = useRef<string | null>(null);
  const [steadyOrigin, setSteadyOrigin] = useState<MixedSteadyOriginSession | null>(null);
  const forcedA = Boolean(view?.a?.errors.length || techAnalysis?.a.inapplicable.length || techAnalysis?.a.conditional.length);
  const forcedB = Boolean(bPending || view?.b?.errors.length || techAnalysis?.b.inapplicable.length || techAnalysis?.b.conditional.length);
  const panelState = useDuelPanelState({ a: forcedA, b: forcedB });
  const anyPanelOpen = panelState.open.a || panelState.open.b;
  const anyTechInvalid = Boolean(techCounts?.a.hasInvalid || techCounts?.b.hasInvalid);
  const controlsIds = (side: 'a' | 'b') => (panelState.linked ? 'mix-form-a mix-form-b' : `mix-form-${side}`);
  const clearSteadyOrigin = () => { allowedSteadyRawRef.current = null; setSteadyOrigin(null); };
  useLayoutEffect(() => {
    if (hasVisibleResult && pendingCollapseRef.current === raw) {
      pendingCollapseRef.current = null;
      panelState.collapseAll();
    }
  }, [hasVisibleResult, raw, panelState]);
  const canQuickLoad = Boolean(ready && !loadError && protocolErrors.length === 0 && !legacy && !dataMismatch);
  const canQuickPickB = Boolean(canQuickLoad && bPending && !view?.error && fields.length === 0 && Boolean(view?.a?.army));
  useLayoutEffect(() => { latestRawRef.current = raw; }, [raw]);
  useLayoutEffect(() => () => { if (noticeRafRef.current !== null) cancelAnimationFrame(noticeRafRef.current); }, []);
  useEffect(() => {
    if (!canQuickLoad && presetsOpen) setPresetsOpen(false);
  }, [canQuickLoad, presetsOpen, setPresetsOpen]);
  useEffect(() => {
    if (!steadyOrigin) return;
    const rawMismatch = allowedSteadyRawRef.current !== null && raw !== allowedSteadyRawRef.current;
    const sigMismatch = canonicalMixedSidesSig(input, DATA_VERSION) !== steadyOrigin.boundSideSig;
    if (rawMismatch || sigMismatch) clearSteadyOrigin();
  }, [input, raw, steadyOrigin]);
  const cancelPendingNotice = () => { if (noticeRafRef.current !== null) { cancelAnimationFrame(noticeRafRef.current); noticeRafRef.current = null; } };
  const scheduleStatusNotice = (message: string, targetRaw: string) => {
    cancelPendingNotice();
    noticeRafRef.current = requestAnimationFrame(() => {
      noticeRafRef.current = null;
      if (latestRawRef.current === targetRaw) setNotice({ kind: 'status', text: message });
    });
  };

  const [presetFocusSignal, setPresetFocusSignal] = useState<{ readonly kind: 'receipt' | 'toggle'; readonly nonce: number } | null>(null);
  const clearPresetState = () => { setUndoSnapshot(null); setPresetError(null); };
  const commitInstantParams = (nextParams: URLSearchParams, keepSteadyOrigin = false) => {
    const nextRaw = nextParams.toString();
    if (nextRaw === raw) {
      if (!keepSteadyOrigin) { setHasRun(true); setComputeSig(nextRaw); }
      return;
    }
    if (keepSteadyOrigin) allowedSteadyRawRef.current = nextRaw;
    setHasRun(true);
    setPendingSeedRaw(nextRaw);
    setComputeSig(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
  };
  const commitSteadyParams = (nextParams: URLSearchParams) => {
    const nextRaw = nextParams.toString();
    allowedSteadyRawRef.current = nextRaw;
    if (nextRaw === raw) {
      setHasRun(true);
      setAutoEligible(false);
      setComputeSig(raw);
      setFocusTick((t) => t + 1);
      return;
    }
    commitInstantParams(nextParams, true);
  };
  const {
    modalState: steadyModalState, steadyTriggerRef, bBannerTriggerRef, bCardTriggerRef, steadyOriginBannerRef,
    openModal: openSteadyModal, setModalMode: setSteadyModalMode, resetModal: resetSteadyModal,
    closeModal: closeSteadyModal, handleConfirmSteady, handleConfirmSingleB, handleToggleSteadyScale,
  } = useMixedSteadyModal({
    raw, input, core, ctx, viewA: view?.a, dataVersion: DATA_VERSION, canQuickLoad,
    steadyOrigin, setSteadyOrigin, allowedSteadyRawRef, pendingResultFocusRef,
    clearPreloadedSnap, clearRadar: () => radar.invalidate('clear'), clearPresetState,
    setPresetsOpen, setNotice, setShareFallback, commitInstantParams, commitSteadyParams,
  });
  const handleLoadPreset = (preset: MixedHighlightPreset) => {
    if (!canQuickLoad) return;
    if (!core || !ctx) {
      setPresetError('无法载入，已保留当前配置。');
      return;
    }
    const built = buildMixedPresetInput(ctx, core, DATA_VERSION, preset);
    if (!built.ok) {
      setPresetError('无法载入，已保留当前配置。');
      return;
    }
    const snap: MixedPresetUndoSnapshot = {
      presetId: preset.id, presetName: preset.name, fieldSummary: preset.fieldCountLabel,
      prevRaw: raw, prevInput: input, prevWasSubmitted: shouldRun, prevHadRun: hasRun,
      prevBPending: bPending, prevNotice: notice?.text ?? null, prevSteadyOrigin: steadyOrigin,
    };
    clearPreloadedSnap();
    radar.invalidate('clear');
    clearSteadyOrigin();
    resetSteadyModal();
    setPresetError(null);
    setPresetsOpen(false);
    setUndoSnapshot(snap);
    const nextParams = encodeMixedDuel(built.input);
    pendingCollapseRef.current = nextParams.toString();
    panelState.collapseAll();
    setPresetFocusSignal((s) => ({ kind: 'receipt', nonce: (s?.nonce ?? 0) + 1 }));
    commitInstantParams(nextParams);
  };
  const handleUndoPreset = () => {
    if (!canQuickLoad || !undoSnapshot) return;
    const snap = undoSnapshot;
    clearPreloadedSnap();
    radar.invalidate('clear');
    setUndoSnapshot(null);
    setPresetError(null);
    setNotice(snap.prevNotice ? { kind: 'status', text: snap.prevNotice } : null);
    const prevParams = encodeMixedDuel(snap.prevInput, { omitB: snap.prevBPending });
    const prevRaw = prevParams.toString();
    const canRestoreSteady = Boolean(snap.prevSteadyOrigin && matchesMixedSteadyOrigin(snap.prevSteadyOrigin, snap.prevInput, DATA_VERSION));
    if (canRestoreSteady && snap.prevSteadyOrigin) {
      allowedSteadyRawRef.current = prevRaw;
      setSteadyOrigin(snap.prevSteadyOrigin);
    }
    setPresetFocusSignal((s) => ({ kind: 'toggle', nonce: (s?.nonce ?? 0) + 1 }));
    lastSelfWrittenRawRef.current = prevRaw;
    if (!snap.prevWasSubmitted) {
      setPendingUserEditRaw(prevRaw);
      setAutoEligible(false);
      setComputeSig(null);
      setHasRun(snap.prevHadRun);
      setParams(prevParams, { replace: true });
    } else {
      commitInstantParams(prevParams, canRestoreSteady);
    }
  };
  const handleConfirmDataVersion = () => {
    if (!ready || loadError || protocolErrors.length > 0 || legacy || !dataMismatch) return;
    resetSteadyModal();
    clearSteadyOrigin();
    cancelPendingNotice();
    clearPresetState();
    setNotice(null);
    setShareFallback('');
    const nextParams = new URLSearchParams(raw);
    nextParams.set('data', DATA_VERSION);
    const nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
    setAutoEligible(false);
    setComputeSig(null);
    setPendingUserEditRaw(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
  };
  const rememberEdit = (side?: 'a' | 'b') => {
    const active = document.activeElement as HTMLElement | null;
    const sideHost = active?.closest('.mix-side');
    const detected = side ?? (sideHost ? (sideHost.classList.contains('side-b') ? 'b' : 'a') : undefined);
    if (!detected && !active?.closest('[data-testid="mixed-duel"]')) return;
    lastEditRef.current = { side: detected ?? lastEditRef.current?.side ?? 'a', ...(active?.id ? { id: active.id } : {}) };
  };
  const update = (next: MixedDuelInput, opts?: { preserveSeed?: boolean; editSide?: 'a' | 'b' }) => {
    if (opts?.editSide) panelState.pinOpen(opts.editSide);
    clearSteadyOrigin();
    cancelPendingNotice();
    rememberEdit(opts?.editSide);
    clearPresetState();
    setNotice(null);
    let sanitizedNext: MixedDuelInput = opts?.preserveSeed ? next : { ...next, seed: undefined };
    if (sanitizedNext.friendlyFire === false && core && ctx) {
      try {
        if (!mixedDuelHasModeledSplash(resolveMixedSide(ctx, core, sanitizedNext.a, 'a'), resolveMixedSide(ctx, core, sanitizedNext.b, 'b'))) {
          sanitizedNext = { ...sanitizedNext, friendlyFire: undefined };
        }
      } catch { /* ignore */ }
    }
    const nextParams = encodeMixedDuel(sanitizedNext, { omitB: bPending && opts?.editSide !== 'b' });
    const nextRaw = nextParams.toString();
    if (nextRaw === raw) return null;
    if (shouldRun) setHasRun(true);
    setAutoEligible(false);
    setComputeSig(null);
    setPendingUserEditRaw(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
    return nextRaw;
  };
  const updateSeed = (nextSeed: number | undefined) => {
    if (!canCompute) return;
    clearPresetState();
    commitInstantParams(encodeMixedDuel({ ...input, seed: nextSeed }), Boolean(steadyOrigin));
  };
  const applyInstantToggle = (nextInput: MixedDuelInput) => {
    clearPresetState();
    if (shouldRun) commitInstantParams(encodeMixedDuel(nextInput, { omitB: bPending }), Boolean(steadyOrigin));
    else update(nextInput, { preserveSeed: true });
  };
  const updateFriendlyFire = (nextOn: boolean) => applyInstantToggle(nextOn ? { ...input, friendlyFire: undefined } : { ...input, friendlyFire: false });
  const focusField = (id: string) => {
    const bldgMatch = /^mix-(a|b)-bldg-(\d+)-/.exec(id);
    if (bldgMatch) {
      const bSide = bldgMatch[1] as 'a' | 'b';
      const bIdx = Number(bldgMatch[2]);
      panelState.pinOpen(bSide);
      window.dispatchEvent(new CustomEvent('mix-expand-bldg', { detail: { side: bSide, index: bIdx } }));
      requestAnimationFrame(() => panelState.expandAndFocus(bSide, id));
      return;
    }
    const side = id.startsWith('mix-b-') ? 'b' : id.startsWith('mix-a-') ? 'a' : 'both';
    if (side === 'a' || side === 'b') { panelState.expandAndFocus(side, id); return; }
    const el = document.getElementById(id);
    if (!el) return;
    const details = el.closest('details');
    if (details) details.open = true;
    el.focus();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const compute = (scrollToResult = false) => {
    if (!canCompute) return;
    panelState.collapseAll();
    pendingCollapseRef.current = raw;
    setHasRun(true);
    setAutoEligible(false);
    setComputeSig(raw);
    pendingResultFocusRef.current = { signature: raw, scroll: scrollToResult };
    setFocusTick((t) => t + 1);
  };
  const upgrade = () => {
    if (!legacy || !ready) return;
    clearSteadyOrigin();
    const nextParams = encodeMixedDuel({ ...input, rule: MIXED_RULE, data: DATA_VERSION });
    const signature = nextParams.toString();
    setNotice(null);
    setAutoEligible(false);
    setPendingUserEditRaw(signature);
    if (view?.a?.army && view.b?.army) {
      setHasRun(true);
      setComputeSig(signature);
      setPendingUpgradeRaw(signature);
      pendingResultFocusRef.current = { signature, scroll: false };
      setFocusTick((t) => t + 1);
    } else {
      setPendingUpgradeRaw(null);
      setComputeSig(null);
      upgradeFocusRef.current = signature;
    }
    lastSelfWrittenRawRef.current = signature;
    setParams(nextParams, { replace: true });
  };

  const { exit, requestExit, closeConfirm, invalidQtyText } = useMixedDuelExit({
    input, view, core, ctx, ready, protocolErrorCount: protocolErrors.length, dataMismatch, modeMemory,
    pendingModeFocusRef, originFocusRef, pendingKeyboardExitRef, setExitMode, setNotice, setParams, focusField,
  });

  const share = async (kind: 'config' | 'result' = 'config') => {
    if (!canCompute) return;
    const url = window.location.href;
    const request = ++shareRequestRef.current;
    const current = () => request === shareRequestRef.current && window.location.href === url;
    try {
      await navigator.clipboard.writeText(url);
      if (current()) {
        setNotice({
          kind: 'status',
          text: kind === 'config' ? '已复制当前配置链接。打开后按该配置重新计算。' : '已复制结果分享链接。打开后按本次提交的配置重新计算并核对战果。',
        });
        setShareFallback('');
      }
    } catch {
      if (current()) {
        setNotice({ kind: 'error', text: '复制失败。请选择完整的当前配置链接，手动复制。' });
        setShareFallback(url);
      }
    }
  };

  const draftInvalidA = useCallback((slotIdx: number, invalid: boolean) => onBldgDraftInvalidChange?.('a', slotIdx, invalid), [onBldgDraftInvalidChange]);
  const draftInvalidB = useCallback((slotIdx: number, invalid: boolean) => onBldgDraftInvalidChange?.('b', slotIdx, invalid), [onBldgDraftInvalidChange]);
  const renderSide = (side: 'a' | 'b') => {
    const opp = side === 'a' ? 'b' : 'a';
    const oppKnown = !(side === 'a' && bPending);
    const oppUnits = oppKnown ? view?.[opp]?.rows.flatMap((r) => (r.unit ? [r.unit] : [])) : undefined;
    const oppHasBldgs = oppKnown ? (input[opp].buildings?.length ?? 0) > 0 : undefined;
    return (
      <MixedSideEditor
        side={side}
        input={input[side]}
        view={view![side]!}
        core={core!}
        ctx={ctx!}
        units={unitEntries}
        formatUnitLabel={formatUnitLabel}
        transfer={training![side]}
        focusField={focusField}
        receiptCtx={{
          phase: receiptPhase,
          predictedOverCap,
          outcome: resolvedBundle?.outcome ?? null,
          ...(oppUnits !== undefined ? { opponents: oppUnits } : {}),
          ...(oppHasBldgs !== undefined ? { opponentHasBuildings: oppHasBldgs } : {}),
        }}
        techAnalysis={techAnalysis?.[side]}
        techCountView={techCounts?.[side]}
        techObjectHint={techObjectHints[side] ?? null}
        modeMemory={modeMemory}
        pending={side === 'b' && bPending}
        onChange={(value, message, opts) => {
          if (input[side].rows[0]?.qty !== value.rows[0]?.qty) {
            const r0Id = Number(value.rows[0]?.uid);
            const r0Lim = Number.isInteger(r0Id) && r0Id > 0 ? getMixedHeroTrainLimit(core!.unitById[r0Id]) : null;
            setMixedRowQtySource(modeMemory, side, value.rows[0]?.qty ?? '', r0Lim);
          }
          const objectHint = mixedObjectChangeHint(core!, input[side], value);
          if (objectHint) setTechObjectHints((current) => ({ ...current, [side]: objectHint }));
          const nextRaw = update({ ...input, [side]: value }, { editSide: side, preserveSeed: opts?.preserveSeed });
          if (message) scheduleStatusNotice(message, nextRaw ?? raw);
        }}
        onBldgDraftInvalidChange={onBldgDraftInvalidChange ? (side === 'a' ? draftInvalidA : draftInvalidB) : undefined}
      />
    );
  };

  return (
    <section id="duel" className="pane mixed-duel" data-testid="mixed-duel">
      <DuelPageHead
        title="混编对战"
        lead="每方最多 3 行野战兵、3 座建筑。编辑后请重新计算。"
        modeBar={
          <DuelModeBar
            active="mix"
            onSelect={(nextMode, trigger, viaKeyboard) => {
            if (nextMode !== 'mix') {
              clearPresetState();
              requestExit(nextMode, trigger, viaKeyboard);
            }
          }}
          />
        }
      />
      {replacedPositions.length > 0 && <p className="note" role="status" data-t="duel-unit-replaced">{formatMixedUnitReplacedNote(replacedPositions)}</p>}
      {showBuildingsCleanedBanner && <p className="mix-info" role="status" data-t="duel-buildings-cleaned">链接中部分不适用于当前文明/时代、超容量或超限的防御建筑配置已自动清理。</p>}
      <MixedPresetsBar
        open={presetsOpen}
        disabled={!canQuickLoad}
        bPending={bPending}
        currentState={
          bPending
            ? { kind: 'b-pending', aCiv: input.a.civ }
            : hasVisibleResult && resolvedBundle
              ? { kind: 'result', aCiv: input.a.civ, bCiv: input.b.civ }
              : stale
                ? { kind: 'stale' }
                : { kind: 'none' }
        }
        onToggleOpen={(next) => {
          if (!canQuickLoad) return;
          if (next && steadyModalState) closeSteadyModal();
          setPresetsOpen(next);
        }}
        onLoadPreset={handleLoadPreset}
        undoSnapshot={undoSnapshot}
        receiptError={presetError}
        onUndo={handleUndoPreset}
        focusSignal={presetFocusSignal}
        rulesSlot={
          <MixedRules
            hasBuildings={Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0)}
            hasKite={Boolean((input.a.kite === true && view?.a && mixedSideCanKite(view.a)) || (input.b.kite === true && view?.b && mixedSideCanKite(view.b)))}
          />
        }
        steadyButtonSlot={
          <button ref={steadyTriggerRef} type="button" className="mix-quick-load-btn" data-testid="mix-steady-load-trigger" disabled={!canQuickLoad} onClick={() => openSteadyModal('pair', 'steady')}>
            <Icon name="scale" /><span>从帝王稳态载入双侧对决</span>
          </button>
        }
      />
      {steadyOrigin && <MixedSteadyOriginBanner bannerRef={steadyOriginBannerRef} origin={steadyOrigin} onToggleScale={handleToggleSteadyScale} />}
      <MixedBanners
        bPending={bPending} canQuickPickB={canQuickPickB} bBannerTriggerRef={bBannerTriggerRef}
        onOpenPickB={() => openSteadyModal('single-b', 'b-banner')}
        legacy={legacy} dataMismatch={dataMismatch} dataVersion={DATA_VERSION} input={input}
        ready={ready} loadError={loadError} notice={notice} protocolErrors={protocolErrors} viewError={view?.error ?? ''}
        fields={fields} configErrorRef={configError} onUpgrade={upgrade}
        onResetBroken={() => update(emptyMixedDuel(DATA_VERSION))} onConfirmDataVersion={handleConfirmDataVersion}
        onRetry={retryResources} onFocusField={focusField}
      />
      <DuelStickyResult
        summary={stickyState?.summary ?? null} targetEl={stickyState?.targetEl ?? null} headingRef={resultHeading}
        tone={stickyState?.tone} ariaLabel={stickyState?.ariaLabel}
        action={stickyState && stickyState.tone !== 'result' ? { label: stickyState.tone === 'stale' ? '重新计算' : '计算', icon: stickyState.tone === 'stale' ? 'rotate-ccw' : 'calculator', iconPosition: 'before', onClick: () => compute(true) } : undefined}
      />
      {core && view?.a && view.b && training && (
        <MixedSidesSection
          disabled={!ready || !!protocolErrors.length} input={input} viewA={view.a} viewB={view.b}
          investments={investments} techCounts={techCounts} bPending={bPending}
          canQuickPickB={canQuickPickB} bCardTriggerRef={bCardTriggerRef}
          onOpenPickB={() => openSteadyModal('single-b', 'b-card')}
          open={panelState.open} linked={panelState.linked} forcedA={forcedA} forcedB={forcedB}
          controlsIds={controlsIds} onToggle={panelState.toggle}
          onSwap={() => {
            if (bPending) return;
            clearSteadyOrigin(); swapDuelGroupMemory(modeMemory); swapMixedQtyMemory(modeMemory);
            setTechObjectHints((current) => ({ a: current.b, b: current.a }));
            update(swapMixedDuelInput(input), { preserveSeed: true });
          }}
          showSubmitBar={stale || bPending || !canCompute || anyPanelOpen || !hasVisibleResult}
          canCompute={canCompute} legacy={legacy} running={shouldRun && !matchedBundle} stale={stale}
          hasVisibleResult={hasVisibleResult} hasTechInvalid={anyTechInvalid} shareFallback={shareFallback}
          calcRef={setCalcEl} shareFallbackRef={shareFallbackRef} onCompute={() => compute(true)}
          onShare={() => share('config')} renderSide={renderSide}
        />
      )}
      {core && view?.a && view.b && !protocolErrors.length && !legacy && !dataMismatch && (
        <BattleEnvBar
          envView={envView}
          fallbackKind={resolveMixedEnvFallbackKind(canCompute, runState.eligibilityFallback, runState.workerError, aEntityTotal, bEntityTotal)}
          capLimit={runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE}
          onChangeElevation={(nextEl) => applyInstantToggle(patchMixedEnvInput(input, { elevation: nextEl }))}
          onChangeTerrain={(nextTf) => applyInstantToggle(patchMixedEnvInput(input, { terrain: nextTf }))}
          onChangeStaggered={(nextSf) => applyInstantToggle(patchMixedEnvInput(input, { staggered: nextSf }))}
        />
      )}
      {canCompute && mixedHasModeledSplash && view?.a && view.b && (
        <FriendlyFireToggle
          enabled={effectiveFf}
          splashUnitNames={collectModeledSplashNames([...view.a.rows.map((r) => r.resolved), ...view.b.rows.map((r) => r.resolved)])}
          hasJurchenReduction={hasJurchenFriendlyFireReduction([...view.a.rows.map((r) => r.resolved), ...view.b.rows.map((r) => r.resolved)])}
          isOverCap={predictedOverCap}
          capLimit={runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE}
          onChange={updateFriendlyFire}
        />
      )}
      <MixedResultSection
        bPending={bPending} shouldRun={shouldRun} legacy={legacy} stale={stale} matchedBundle={matchedBundle}
        fallbackError={fallbackError} resolvedBundle={resolvedBundle} runState={runState} batch={batch}
        radar={radar as unknown as DuelRadarController<unknown>} onRequestRadarScan={onRequestRadarScan} autoPlayNonce={autoPlayNonce}
        input={input} raw={raw} nonSeedRaw={nonSeedRaw} seed={seed} isReadyDeterministic={isReadyDeterministic}
        formatUnitLabel={formatUnitLabel} bindResultEl={bindResultEl} resultHeading={resultHeading}
        lastEditRef={lastEditRef} pendingDetFocusRef={pendingDetFocusRef} focusField={focusField}
        updateFriendlyFire={updateFriendlyFire} updateSeed={updateSeed} onShareResult={() => share('result')}
        onExpandForEdit={panelState.expandAndFocus}
      />
      <p className="note mix-footer" data-t="mix-footer">
        固定数据 <span className="num nw">DE {DATA_SOURCES.patch?.build ?? '待确认'}</span> ·{' '}
        {hasVisibleResult ? MIXED_ENGINE_MODEL_LABEL[resolvedBundle!.outcome.engineKind] : <>单侧 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>以内运行 2D 逐单位仿真（超限回落快速解析）</>}{' '}
        · 拐点、盈亏平衡可在单兵种模式查看。
      </p>
      {core && view?.a && view.b && <CivArtCredit civs={[input.a.civ, input.b.civ]} />}
      {core && ctx && steadyModalState && (
        <MixedSteadyLoadModal
          open
          mode={steadyModalState.mode}
          onChangeMode={setSteadyModalMode}
          openedRaw={steadyModalState.openedRaw}
          currentRaw={raw}
          core={core}
          ctx={ctx}
          trees={ctx.trees}
          initialA={input.a}
          initialB={input.b}
          viewA={view?.a}
          triggerRef={steadyTriggerRef}
          onClose={closeSteadyModal}
          onConfirmPair={handleConfirmSteady}
          onConfirmSingleB={handleConfirmSingleB}
        />
      )}
      {exitMode && core && (
        <MixedExitConfirm
          input={input} view={view} core={core} invalidQtyText={invalidQtyText} onCancel={closeConfirm}
          onConfirm={() => { clearSteadyOrigin(); const t = exitMode; setExitMode(null); exit(t, true); }}
        />
      )}
    </section>
  );
}
