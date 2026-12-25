/** 混编对战交互与结果视图：动作、编辑器、提交条、结果与退出确认。 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import { formatMixedUnitReplacedNote } from '../../../domain/duelBudget';
import { emptyMixedDuel, encodeMixedDuel, mixedDataVersion, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE, type MixedFightResult } from '../../../domain/mixedFight';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { useMixedDuelExit, type MixedExitMode } from '../hooks/useMixedDuelExit';
import type { UseSim2dBatchController, UseSim2dRunState } from '../hooks/useSim2dEngine';
import { patchMixedEnvInput, resolveMixedEnvFallbackKind, type DuelBattleEnvView } from '../logic/duelEnvView';
import type { MixedInvestment } from '../logic/duelInvestment';
import { setMixedRowQtySource, swapDuelGroupMemory, swapMixedQtyMemory, type DuelModeMemory } from '../logic/duelModeMemory';
import type { DuelSummary } from '../logic/duelSummary';
import { swapMixedDuelInput } from '../logic/duelSwap';
import { collectModeledSplashNames, hasJurchenFriendlyFireReduction, mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import { mixedSideCanKite } from '../logic/duelKiteView';
import type { MixedSimMeta } from '../logic/mixedBuildingsSanitize';
import { resolveMixedSide, type MixedFieldError, type MixedSideView } from '../logic/mixedDuel';
import { mixedObjectChangeHint, type MixedTechIssueAnalysis } from '../logic/mixedInvalidTechs';
import type { MixedTrainingTransfer } from '../logic/mixedTrainingTransfer';
import { MIXED_ENGINE_MODEL_LABEL, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { BattleEnvBar } from './BattleEnvBar';
import { MixedDuelSummaryCard } from './DuelComparison';
import { DuelModeBar, type TopMode } from './DuelModeBar';
import { DuelPageHead } from './DuelPageHead';
import { SwapSidesButton, useDeterministicSeedFocus } from './DuelSharedParts';
import { DuelStickyResult, type DuelStickyTone } from './DuelStickyResult';
import { FriendlyFireToggle } from './FriendlyFireToggle';
import { MixedBanners, type MixedNotice } from './MixedBanners';
import { MixedExitConfirm } from './MixedExitConfirm';
import { MixedRules } from './MixedResult';
import { MixedResultSection } from './MixedResultSection';
import { MixedSideEditor } from './MixedSideEditor';
import { MixedSteadyLoadModal } from './MixedSteadyLoadModal';
import { MixedSubmitBar } from './MixedSubmitBar';
import type { MixedReceiptPhase } from './MixedTechReceipt';
import { canonicalMixedSidesSig, type MixedSteadyPreviewResult } from '../logic/mixedSteadyLoad';

const DATA_VERSION = mixedDataVersion(DATA_SOURCES);

interface MixedSteadyOriginSession {
  readonly sessionId: number;
  readonly mode: 'co-scaled-2d' | 'unscaled-analytic' | 'unscaled-2d';
  readonly boundSideSig: string;
  readonly paceMinutes: 4.5 | 3 | 2;
  readonly closeFarmReseed: boolean;
  readonly aCivZh: string;
  readonly bCivZh: string;
  readonly aTitle: string;
  readonly bTitle: string;
  readonly aTechCount: number;
  readonly bTechCount: number;
  readonly aTrebExcluded: boolean;
  readonly bTrebExcluded: boolean;
  readonly scaled: boolean;
  readonly scaleFactor: number;
  readonly aOrigTotal: number;
  readonly bOrigTotal: number;
  readonly aScaledTotal: number;
  readonly bScaledTotal: number;
  readonly origRatio: string;
  readonly scaledRatio: string;
  readonly coScaledSides: { readonly a: MixedSideInput; readonly b: MixedSideInput };
  readonly unscaledSides: { readonly a: MixedSideInput; readonly b: MixedSideInput };
}
type CoreData = NonNullable<CoreTreesResources['core']['data']>;
type MixedViewState = { a: MixedSideView | null; b: MixedSideView | null; error: string } | null;
type MixedBundle = { meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null;
type StateSetter<T> = Dispatch<SetStateAction<T>>;
type StickyState = { summary: DuelSummary; tone: DuelStickyTone; targetEl: HTMLElement | null; ariaLabel: string } | null;

interface MixedDuelInteractionProps {
  raw: string; input: MixedDuelInput; seed: number; bPending: boolean; modeMemory: DuelModeMemory; setParams: SetURLSearchParams;
  core: CoreData | null; ctx: SimContext | null; view: MixedViewState;
  techAnalysis: { a: MixedTechIssueAnalysis; b: MixedTechIssueAnalysis } | null;
  training: { a: MixedTrainingTransfer; b: MixedTrainingTransfer } | null;
  unitEntries: { u: Unit }[]; formatUnitLabel: (unit: Unit) => string;
  investments: { a: MixedInvestment; b: MixedInvestment } | null;
  ready: boolean; legacy: boolean; dataMismatch: boolean; loadError: boolean;
  protocolErrors: readonly string[]; fields: readonly MixedFieldError[];
  canCompute: boolean; shouldRun: boolean; stale: boolean; mixedHasModeledSplash: boolean; effectiveFf: boolean;
  envView: DuelBattleEnvView; aEntityTotal: number; bEntityTotal: number; predictedOverCap: boolean; receiptPhase: MixedReceiptPhase;
  runState: UseSim2dRunState<MixedSimMeta>; batch: UseSim2dBatchController;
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
  lastSelfWrittenRawRef: MutableRefObject<string | null>; bindResultEl: (el: HTMLElement | null) => void;
}

export function MixedDuelInteraction(props: MixedDuelInteractionProps) {
  const {
    raw, input, seed, bPending, modeMemory, setParams, core, ctx, view, techAnalysis, training, unitEntries, formatUnitLabel, investments,
    ready, legacy, dataMismatch, loadError, protocolErrors, fields, canCompute, shouldRun, stale, mixedHasModeledSplash, effectiveFf,
    envView, aEntityTotal, bEntityTotal, predictedOverCap, receiptPhase, runState, batch, matchedBundle, fallbackError, resolvedBundle,
    hasVisibleResult, stickyState, retryResources, replacedPositions, showBuildingsCleanedBanner, notice, shareFallback, exitMode, techObjectHints,
    pendingModeFocusRef, setComputeSig, setAutoEligible, setHasRun, setPendingUserEditRaw, setPendingSeedRaw, setPendingUpgradeRaw,
    setFocusTick, setCalcEl, setNotice, setShareFallback, setExitMode, setTechObjectHints, shareRequestRef, originFocusRef, pendingKeyboardExitRef, shareFallbackRef,
    lastEditRef, resultHeading, configError, pendingResultFocusRef, upgradeFocusRef, lastSelfWrittenRawRef, bindResultEl,
  } = props;

  const nonSeedRaw = useMemo(() => encodeMixedDuel({ ...input, seed: undefined }, { omitB: bPending }).toString(), [input, bPending]);
  const pendingDetFocusRef = useRef<string | null>(null);
  const isReadyDeterministic = resolvedBundle?.outcome.engineKind === 'sim2d' && resolvedBundle.outcome.sim2d?.summary.stochasticRolls === 0;
  useDeterministicSeedFocus({ pendingRef: pendingDetFocusRef, expectedSig: nonSeedRaw, outcome: resolvedBundle?.outcome, readySig: nonSeedRaw, blocked: stale || Boolean(fallbackError) });

  const latestRawRef = useRef(raw);
  const noticeRafRef = useRef<number | null>(null);
  const steadyTriggerRef = useRef<HTMLButtonElement>(null);
  const steadyOriginBannerRef = useRef<HTMLElement>(null);
  const allowedSteadyRawRef = useRef<string | null>(null);
  const steadySessionSeqRef = useRef(0);
  const [steadyModalOpen, setSteadyModalOpen] = useState(false);
  const [steadyOrigin, setSteadyOrigin] = useState<MixedSteadyOriginSession | null>(null);
  const clearSteadyOrigin = () => { allowedSteadyRawRef.current = null; setSteadyOrigin(null); };
  useLayoutEffect(() => { latestRawRef.current = raw; }, [raw]);
  useLayoutEffect(() => () => { if (noticeRafRef.current !== null) cancelAnimationFrame(noticeRafRef.current); }, []);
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

  const commitInstantParams = (nextParams: URLSearchParams, keepSteadyOrigin = false) => {
    const nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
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
  const rememberEdit = (side?: 'a' | 'b') => {
    const active = document.activeElement as HTMLElement | null;
    const sideHost = active?.closest('.mix-side');
    const detected = side ?? (sideHost ? (sideHost.classList.contains('side-b') ? 'b' : 'a') : undefined);
    if (!detected && !active?.closest('[data-testid="mixed-duel"]')) return;
    lastEditRef.current = { side: detected ?? lastEditRef.current?.side ?? 'a', ...(active?.id ? { id: active.id } : {}) };
  };
  const update = (next: MixedDuelInput, opts?: { preserveSeed?: boolean; editSide?: 'a' | 'b' }) => {
    clearSteadyOrigin();
    cancelPendingNotice();
    rememberEdit(opts?.editSide);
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
  const updateSeed = (nextSeed: number | undefined) => { if (canCompute) commitInstantParams(encodeMixedDuel({ ...input, seed: nextSeed }), Boolean(steadyOrigin)); };
  const applyInstantToggle = (nextInput: MixedDuelInput) => (shouldRun ? commitInstantParams(encodeMixedDuel(nextInput, { omitB: bPending }), Boolean(steadyOrigin)) : update(nextInput, { preserveSeed: true }));
  const updateFriendlyFire = (nextOn: boolean) => applyInstantToggle(nextOn ? { ...input, friendlyFire: undefined } : { ...input, friendlyFire: false });
  const focusField = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const details = el.closest('details');
    if (details) details.open = true;
    el.focus();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const compute = (scrollToResult = false) => {
    if (!canCompute) return;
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

  const renderSide = (side: 'a' | 'b') => (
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
      receiptCtx={{ phase: receiptPhase, predictedOverCap, outcome: resolvedBundle?.outcome ?? null }}
      techAnalysis={techAnalysis?.[side]}
      techObjectHint={techObjectHints[side] ?? null}
      modeMemory={modeMemory}
      pending={side === 'b' && bPending}
      onChange={(value, message, opts) => {
        if (input[side].rows[0]?.qty !== value.rows[0]?.qty) setMixedRowQtySource(modeMemory, side, value.rows[0]?.qty ?? '');
        const objectHint = mixedObjectChangeHint(core!, input[side], value);
        if (objectHint) setTechObjectHints((current) => ({ ...current, [side]: objectHint }));
        const nextRaw = update({ ...input, [side]: value }, { editSide: side, preserveSeed: opts?.preserveSeed });
        if (message) scheduleStatusNotice(message, nextRaw ?? raw);
      }}
    />
  );

  const handleConfirmSteady = (preview: Extract<MixedSteadyPreviewResult, { ok: true }>) => {
    const targetSides = preview.scaled ? preview.coScaledSides : preview.unscaledSides;
    const nextInput: MixedDuelInput = { rule: MIXED_RULE, data: DATA_VERSION, a: targetSides.a, b: targetSides.b };
    const nextParams = encodeMixedDuel(nextInput);
    const nextSig = canonicalMixedSidesSig(nextInput, DATA_VERSION);
    setNotice(null);
    setSteadyModalOpen(false);
    setSteadyOrigin({
      sessionId: ++steadySessionSeqRef.current,
      mode: preview.scaled ? 'co-scaled-2d' : 'unscaled-2d',
      boundSideSig: nextSig,
      paceMinutes: preview.paceMinutes,
      closeFarmReseed: preview.closeFarmReseed,
      aCivZh: preview.a.civZh,
      bCivZh: preview.b.civZh,
      aTitle: preview.a.option.label,
      bTitle: preview.b.option.label,
      aTechCount: preview.a.techCount,
      bTechCount: preview.b.techCount,
      aTrebExcluded: preview.a.trebExcluded,
      bTrebExcluded: preview.b.trebExcluded,
      scaled: preview.scaled,
      scaleFactor: preview.scaleFactor,
      aOrigTotal: preview.aOrigTotal,
      bOrigTotal: preview.bOrigTotal,
      aScaledTotal: preview.aScaledTotal,
      bScaledTotal: preview.bScaledTotal,
      origRatio: preview.origRatio,
      scaledRatio: preview.scaledRatio,
      coScaledSides: preview.coScaledSides,
      unscaledSides: preview.unscaledSides,
    });
    commitSteadyParams(nextParams);
    requestAnimationFrame(() => steadyOriginBannerRef.current?.focus({ preventScroll: true }));
  };
  const handleToggleSteadyScale = () => {
    if (!steadyOrigin || !steadyOrigin.scaled) return;
    const nextMode = steadyOrigin.mode === 'co-scaled-2d' ? 'unscaled-analytic' : 'co-scaled-2d';
    const targetSides = nextMode === 'unscaled-analytic' ? steadyOrigin.unscaledSides : steadyOrigin.coScaledSides;
    const nextInput: MixedDuelInput = { ...input, rule: MIXED_RULE, data: DATA_VERSION, a: targetSides.a, b: targetSides.b };
    const nextSig = canonicalMixedSidesSig(nextInput, DATA_VERSION);
    setSteadyOrigin({ ...steadyOrigin, mode: nextMode, boundSideSig: nextSig });
    commitSteadyParams(encodeMixedDuel(nextInput));
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-testid="mix-steady-toggle-scale"]')?.focus({ preventScroll: true }));
  };

  return (
    <section id="duel" className="pane mixed-duel" data-testid="mixed-duel">
      <DuelPageHead
        title="混编对战"
        lead="每方最多 3 行野战兵、3 座建筑。编辑后请重新计算。"
        modeBar={
          <DuelModeBar
            active="mix"
            onSelect={(nextMode, trigger, viaKeyboard) => { if (nextMode !== 'mix') requestExit(nextMode, trigger, viaKeyboard); }}
          />
        }
      />
      {replacedPositions.length > 0 && <p className="note" role="status" data-t="duel-unit-replaced">{formatMixedUnitReplacedNote(replacedPositions)}</p>}
      {showBuildingsCleanedBanner && <p className="mix-info" role="status" data-t="duel-buildings-cleaned">链接中部分不适用于当前文明/时代、超容量或超限的防御建筑配置已自动清理。</p>}
      <MixedRules
        hasBuildings={Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0)}
        hasKite={Boolean((input.a.kite === true && view?.a && mixedSideCanKite(view.a)) || (input.b.kite === true && view?.b && mixedSideCanKite(view.b)))}
      />
      {/* issue 2584 & issue 2586 协同：位于 MixedRules 下方、fieldset.mix-editor-fieldset 上方 */}
      <div className="mix-quick-load-bar" data-testid="mix-quick-load-bar" role="region" aria-label="快捷载入">
        <button
          ref={steadyTriggerRef}
          type="button"
          className="mix-quick-load-btn"
          data-testid="mix-steady-load-trigger"
          disabled={!ready || loadError || protocolErrors.length > 0 || legacy || dataMismatch}
          onClick={() => setSteadyModalOpen(true)}
        >
          <Icon name="scale" />
          <span>从 200 人口稳态载入双侧对决</span>
        </button>
      </div>
      {steadyOrigin && (
        <section
          ref={steadyOriginBannerRef}
          className="mix-steady-origin-banner"
          tabIndex={-1}
          role="region"
          aria-label="200 人口稳态对决来源"
          data-testid="mix-steady-origin-banner"
        >
          <div className="mix-steady-origin-copy">
            <p className="mix-steady-origin-title">
              <strong>
                {steadyOrigin.mode === 'unscaled-analytic'
                  ? '已切至原规模快速解析'
                  : steadyOrigin.scaled
                    ? '等比共缩编 · 2D 逐单位仿真'
                    : '原规模 2D · 未缩编'}
              </strong>
              <span className="num nw"> · {steadyOrigin.paceMinutes === 4.5 ? '稳健 4.5 分' : steadyOrigin.paceMinutes === 2 ? '激战 2.0 分' : '常规 3.0 分'}</span>
              {steadyOrigin.closeFarmReseed && <span> · 已计入补种闭环</span>}
            </p>
            <p className="mix-steady-origin-detail">
              <span>{steadyOrigin.aCivZh}「{steadyOrigin.aTitle}」</span>
              <span aria-hidden="true"> vs </span>
              <span>{steadyOrigin.bCivZh}「{steadyOrigin.bTitle}」</span>
            </p>
            <p className="mix-steady-origin-metrics">
              {steadyOrigin.mode === 'unscaled-analytic' ? (
                <span className="num nw">{steadyOrigin.aOrigTotal} 对 {steadyOrigin.bOrigTotal}</span>
              ) : steadyOrigin.scaled ? (
                <>
                  <span className="num nw">{steadyOrigin.aOrigTotal}<Icon name="arrow-right" className="ic mix-steady-arrow" />{steadyOrigin.aScaledTotal} 对 {steadyOrigin.bOrigTotal}<Icon name="arrow-right" className="ic mix-steady-arrow" />{steadyOrigin.bScaledTotal}</span>
                  <span className="num nw">统一缩放 ×{steadyOrigin.scaleFactor.toFixed(4).replace(/\.?0+$/, '')}</span>
                  <span className="num nw">原兵力比 {steadyOrigin.origRatio}∶1</span>
                  <span className="num nw">取整后 {steadyOrigin.scaledRatio}∶1</span>
                </>
              ) : (
                <span className="num nw">{steadyOrigin.aOrigTotal} 对 {steadyOrigin.bOrigTotal}（未缩编）</span>
              )}
            </p>
            <p className="mix-steady-origin-meta">
              帝王满战斗科技（A 方 <span className="num nw">{steadyOrigin.aTechCount} 项</span>、B 方 <span className="num nw">{steadyOrigin.bTechCount} 项</span>）
              {steadyOrigin.aTrebExcluded && ' · A 方已忽略巨型投石机'}
              {steadyOrigin.bTrebExcluded && ' · B 方已忽略巨型投石机'}
            </p>
          </div>
          {steadyOrigin.scaled && (
            <button
              type="button"
              className="mix-steady-toggle-btn"
              data-testid="mix-steady-toggle-scale"
              onClick={handleToggleSteadyScale}
            >
              {steadyOrigin.mode === 'co-scaled-2d' ? '改用原规模快速解析（不缩编）' : '切回等比缩编 2D'}
            </button>
          )}
        </section>
      )}
      <MixedBanners
        bPending={bPending} legacy={legacy} dataMismatch={dataMismatch} dataVersion={DATA_VERSION} input={input}
        ready={ready} loadError={loadError} notice={notice} protocolErrors={protocolErrors} viewError={view?.error ?? ''}
        fields={fields} configErrorRef={configError} onUpgrade={upgrade}
        onResetBroken={() => update(emptyMixedDuel(DATA_VERSION))} onConfirmDataVersion={() => update({ ...input, data: DATA_VERSION })}
        onRetry={retryResources} onFocusField={focusField}
      />
      <DuelStickyResult
        summary={stickyState?.summary ?? null}
        targetEl={stickyState?.targetEl ?? null}
        headingRef={resultHeading}
        tone={stickyState?.tone}
        ariaLabel={stickyState?.ariaLabel}
        action={
          stickyState && stickyState.tone !== 'result'
            ? { label: stickyState.tone === 'stale' ? '重新计算' : '计算', icon: stickyState.tone === 'stale' ? 'rotate-ccw' : 'calculator', iconPosition: 'before', onClick: () => compute(true) }
            : undefined
        }
      />
      {core && view?.a && view.b && training && (
        <fieldset disabled={!ready || !!protocolErrors.length} className="mix-editor-fieldset">
          <legend className="sr-only">双方混编配置</legend>
          <div className="mix-sides">
            {investments && <MixedDuelSummaryCard side="a" input={input.a} view={view.a!} investment={investments.a} />}
            <SwapSidesButton
              variant="mix"
              id="mix-swap"
              disabled={bPending}
              onClick={() => {
                if (bPending) return;
                clearSteadyOrigin();
                swapDuelGroupMemory(modeMemory);
                swapMixedQtyMemory(modeMemory);
                setTechObjectHints((current) => ({ a: current.b, b: current.a }));
                update(swapMixedDuelInput(input), { preserveSeed: true });
              }}
            />
            {investments && <MixedDuelSummaryCard side="b" input={input.b} view={view.b!} investment={investments.b} pending={bPending} />}
            <div className="mix-form-slot mix-form-a">{renderSide('a')}</div>
            <div className="mix-form-slot mix-form-b">{renderSide('b')}</div>
          </div>
        </fieldset>
      )}
      {core && view?.a && view.b && !protocolErrors.length && !legacy && !dataMismatch && (
        <BattleEnvBar
          envView={envView}
          fallbackKind={resolveMixedEnvFallbackKind(canCompute, runState.eligibilityFallback, runState.workerError, aEntityTotal, bEntityTotal)}
          capLimit={runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE}
          onChangeElevation={(nextEl) => applyInstantToggle(patchMixedEnvInput(input, { elevation: nextEl }))}
          onChangeTerrainFormation={(nextTf) => applyInstantToggle(patchMixedEnvInput(input, { terrainFormation: nextTf }))}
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
      <MixedSubmitBar
        bPending={bPending} canCompute={canCompute} legacy={legacy} running={shouldRun && !matchedBundle}
        shareFallback={shareFallback} calcRef={setCalcEl} shareFallbackRef={shareFallbackRef}
        onCompute={() => compute(false)} onShare={() => share('config')}
      />
      <MixedResultSection
        bPending={bPending} shouldRun={shouldRun} legacy={legacy} stale={stale} matchedBundle={matchedBundle}
        fallbackError={fallbackError} resolvedBundle={resolvedBundle} runState={runState} batch={batch}
        input={input} raw={raw} nonSeedRaw={nonSeedRaw} seed={seed} isReadyDeterministic={isReadyDeterministic}
        formatUnitLabel={formatUnitLabel} bindResultEl={bindResultEl} resultHeading={resultHeading}
        lastEditRef={lastEditRef} pendingDetFocusRef={pendingDetFocusRef} focusField={focusField}
        updateFriendlyFire={updateFriendlyFire} updateSeed={updateSeed} onShareResult={() => share('result')}
      />
      <p className="note mix-footer" data-t="mix-footer">
        固定数据 <span className="num nw">DE {DATA_SOURCES.patch?.build ?? '待确认'}</span> ·{' '}
        {hasVisibleResult ? MIXED_ENGINE_MODEL_LABEL[resolvedBundle!.outcome.engineKind] : <>单侧 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>以内运行 2D 逐单位仿真（超限回落快速解析）</>}{' '}
        · 拐点、盈亏平衡可在单兵种模式查看。
      </p>
      {core && view?.a && view.b && <CivArtCredit civs={[input.a.civ, input.b.civ]} />}
      {core && ctx && steadyModalOpen && (
        <MixedSteadyLoadModal
          open={steadyModalOpen}
          core={core}
          ctx={ctx}
          trees={ctx.trees}
          initialA={input.a}
          initialB={input.b}
          triggerRef={steadyTriggerRef}
          onClose={() => {
            const capturedSession = ++steadySessionSeqRef.current;
            setSteadyModalOpen(false);
            // issue 2584: 由常驻父级回焦触发按钮并校验会话，避免弹窗卸载拦截 rAF
            requestAnimationFrame(() => {
              if (steadySessionSeqRef.current === capturedSession && steadyTriggerRef.current?.isConnected) {
                steadyTriggerRef.current.focus({ preventScroll: true });
              }
            });
          }}
          onConfirm={handleConfirmSteady}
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
