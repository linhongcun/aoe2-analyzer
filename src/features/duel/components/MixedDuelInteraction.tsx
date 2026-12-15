/** 混编对战交互与结果视图：动作、编辑器、提交条、结果与退出确认（由 MixedDuel 数据/引擎快照驱动）。 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import { formatMixedUnitReplacedNote } from '../../../domain/duelBudget';
import { emptyMixedDuel, encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE, type MixedFightResult } from '../../../domain/mixedFight';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import type { Mode } from '../../../domain/duelState';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import type { UseSim2dBatchController, UseSim2dRunState } from '../hooks/useSim2dEngine';
import { patchMixedEnvInput, resolveMixedEnvFallbackKind, type DuelBattleEnvView } from '../logic/duelEnvView';
import type { DuelSummary } from '../logic/duelSummary';
import type { DuelStickyTone } from './DuelStickyResult';
import {
  markDuelInternalNavigation,
  recordMixedFirstRowsAsGroup,
  setMixedRowQtySource,
  swapDuelGroupMemory,
  swapMixedQtyMemory,
  type DuelModeMemory,
} from '../logic/duelModeMemory';
import type { MixedInvestment } from '../logic/duelInvestment';
import { swapMixedDuelInput } from '../logic/duelSwap';
import { collectModeledSplashNames, hasJurchenFriendlyFireReduction, mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import { buildExitSingleDuelParams, canRecoverSingleDuelSide, resolveMixedSide, type MixedFieldError, type MixedSideView } from '../logic/mixedDuel';
import { mixedObjectChangeHint, type MixedTechIssueAnalysis } from '../logic/mixedInvalidTechs';
import type { MixedSimMeta } from '../logic/mixedBuildingsSanitize';
import type { MixedTrainingTransfer } from '../logic/mixedTrainingTransfer';
import { MIXED_ENGINE_MODEL_LABEL, nextRandomSeed, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { BattleEnvBar } from './BattleEnvBar';
import { MixedDuelSummaryCard } from './DuelComparison';
import { DuelModeBar, type TopMode } from './DuelModeBar';
import { DuelPageHead } from './DuelPageHead';
import { DuelStickyResult } from './DuelStickyResult';
import { FriendlyFireToggle } from './FriendlyFireToggle';
import { MixedBanners, type MixedNotice } from './MixedBanners';
import { MixedExitConfirm } from './MixedExitConfirm';
import { MixedResult, MixedRules } from './MixedResult';
import { MixedSideEditor } from './MixedSideEditor';
import { MixedSubmitBar } from './MixedSubmitBar';
import type { MixedReceiptPhase } from './MixedTechReceipt';

const DATA_VERSION = mixedDataVersion(DATA_SOURCES);
export type MixedExitMode = Exclude<Mode, 't' | 'w'>;
type CoreData = NonNullable<CoreTreesResources['core']['data']>;
type MixedViewState = { a: MixedSideView | null; b: MixedSideView | null; error: string } | null;
type MixedBundle = { meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null;
type StateSetter<T> = Dispatch<SetStateAction<T>>;
type StickyState = { summary: DuelSummary; tone: DuelStickyTone; targetEl: HTMLElement | null; ariaLabel: string } | null;

interface MixedDuelInteractionProps {
  raw: string; input: MixedDuelInput; seed: number; modeMemory: DuelModeMemory; setParams: SetURLSearchParams;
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
  resultEl: HTMLElement | null; calcEl: HTMLDivElement | null;
  pendingModeFocusRef?: MutableRefObject<TopMode | null>;
  setComputeSig: StateSetter<string | null>; setAutoEligible: StateSetter<boolean>; setHasRun: StateSetter<boolean>;
  setPendingUserEditRaw: StateSetter<string | null>; setPendingSeedRaw: StateSetter<string | null>; setPendingUpgradeRaw: StateSetter<string | null>;
  setFocusTick: StateSetter<number>; setCalcEl: StateSetter<HTMLDivElement | null>; setNotice: StateSetter<MixedNotice | null>;
  setShareFallback: StateSetter<string>; setExitMode: StateSetter<MixedExitMode | null>;
  setTechObjectHints: StateSetter<Partial<Record<'a' | 'b', string>>>;
  shareRequestRef: MutableRefObject<number>; originFocusRef: MutableRefObject<HTMLElement | null>; pendingKeyboardExitRef: MutableRefObject<boolean>;
  shareFallbackRef: RefObject<HTMLTextAreaElement>; lastEditRef: MutableRefObject<{ side: 'a' | 'b'; id?: string } | null>;
  resultNodeRef: MutableRefObject<HTMLElement | null>; resultHeading: RefObject<HTMLHeadingElement>; configError: RefObject<HTMLElement>;
  pendingResultFocusRef: MutableRefObject<{ signature: string; scroll: boolean } | null>; upgradeFocusRef: MutableRefObject<string | null>;
  lastSelfWrittenRawRef: MutableRefObject<string | null>; bindResultEl: (el: HTMLElement | null) => void;
}

export function MixedDuelInteraction(props: MixedDuelInteractionProps) {
  const {
    raw, input, seed, modeMemory, setParams, core, ctx, view, techAnalysis, training, unitEntries, formatUnitLabel, investments,
    ready, legacy, dataMismatch, loadError, protocolErrors, fields, canCompute, shouldRun, stale, mixedHasModeledSplash, effectiveFf,
    envView, aEntityTotal, bEntityTotal, predictedOverCap, receiptPhase, runState, batch, matchedBundle, fallbackError, resolvedBundle,
    hasVisibleResult, stickyState, retryResources, replacedPositions, showBuildingsCleanedBanner, notice, shareFallback, exitMode, techObjectHints,
    pendingModeFocusRef, setComputeSig, setAutoEligible, setHasRun, setPendingUserEditRaw, setPendingSeedRaw, setPendingUpgradeRaw,
    setFocusTick, setCalcEl, setNotice, setShareFallback, setExitMode, setTechObjectHints, shareRequestRef, originFocusRef, pendingKeyboardExitRef, shareFallbackRef,
    lastEditRef, resultHeading, configError, pendingResultFocusRef, upgradeFocusRef, lastSelfWrittenRawRef, bindResultEl,
  } = props;

  const nonSeedRaw = useMemo(() => encodeMixedDuel({ ...input, seed: undefined }).toString(), [input]);
  const pendingDetFocusRef = useRef<string | null>(null);
  const resolvedStochasticRolls = resolvedBundle?.outcome.engineKind === 'sim2d' ? resolvedBundle.outcome.sim2d?.summary.stochasticRolls : undefined;
  const isReadyDeterministic = resolvedStochasticRolls === 0;

  useEffect(() => {
    const pending = pendingDetFocusRef.current;
    if (pending === null) return;
    if (pending !== nonSeedRaw || stale || fallbackError) {
      pendingDetFocusRef.current = null;
      return;
    }
    if (!resolvedBundle) return;
    const outcome = resolvedBundle.outcome;
    if (outcome.engineKind !== 'sim2d' || !outcome.sim2d) {
      pendingDetFocusRef.current = null;
      return;
    }
    if (outcome.isCustomSeed || outcome.configSig !== pending) return;
    pendingDetFocusRef.current = null;
    if (outcome.sim2d.summary.stochasticRolls !== 0) return;
    const detEl = document.querySelector<HTMLElement>('#duel [data-t="replay-deterministic"]');
    if (!detEl) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || active === document.documentElement || detEl.contains(active)) {
      detEl.focus({ preventScroll: true });
    }
  }, [resolvedBundle, nonSeedRaw, stale, fallbackError]);

  useEffect(
    () => () => {
      pendingDetFocusRef.current = null;
    },
    [],
  );

  const latestRawRef = useRef(raw);
  const noticeRafRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    latestRawRef.current = raw;
  }, [raw]);
  useLayoutEffect(
    () => () => {
      if (noticeRafRef.current !== null) cancelAnimationFrame(noticeRafRef.current);
    },
    [],
  );
  const cancelPendingNotice = () => {
    if (noticeRafRef.current !== null) {
      cancelAnimationFrame(noticeRafRef.current);
      noticeRafRef.current = null;
    }
  };
  const scheduleStatusNotice = (message: string, targetRaw: string) => {
    cancelPendingNotice();
    noticeRafRef.current = requestAnimationFrame(() => {
      noticeRafRef.current = null;
      if (latestRawRef.current === targetRaw) setNotice({ kind: 'status', text: message });
    });
  };

  const rememberEdit = (side?: 'a' | 'b') => {
    const active = document.activeElement as HTMLElement | null,
      sideHost = active?.closest('.mix-side');
    const detected = side ?? (sideHost ? (sideHost.classList.contains('side-b') ? 'b' : 'a') : undefined);
    if (!detected && !active?.closest('[data-testid="mixed-duel"]')) return;
    lastEditRef.current = { side: detected ?? lastEditRef.current?.side ?? 'a', ...(active?.id ? { id: active.id } : {}) };
  };
  const update = (next: MixedDuelInput, opts?: { preserveSeed?: boolean; editSide?: 'a' | 'b' }) => {
    cancelPendingNotice();
    rememberEdit(opts?.editSide);
    setNotice(null);
    let sanitizedNext: MixedDuelInput = opts?.preserveSeed ? next : { ...next, seed: undefined };
    if (sanitizedNext.friendlyFire === false && core && ctx) {
      try {
        const nextA = resolveMixedSide(ctx, core, sanitizedNext.a, 'a');
        const nextB = resolveMixedSide(ctx, core, sanitizedNext.b, 'b');
        if (!mixedDuelHasModeledSplash(nextA, nextB)) sanitizedNext = { ...sanitizedNext, friendlyFire: undefined };
      } catch {
        /* ignore */
      }
    }
    const nextParams = encodeMixedDuel(sanitizedNext),
      nextRaw = nextParams.toString();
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
    const nextParams = encodeMixedDuel({ ...input, seed: nextSeed }),
      nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
    setHasRun(true);
    setPendingSeedRaw(nextRaw);
    setComputeSig(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
  };
  const applyInstantToggle = (nextInput: MixedDuelInput) => {
    if (!shouldRun) return update(nextInput, { preserveSeed: true });
    const nextParams = encodeMixedDuel(nextInput),
      nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
    setHasRun(true);
    setPendingSeedRaw(nextRaw);
    setComputeSig(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
  };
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
    const nextParams = encodeMixedDuel({ ...input, rule: MIXED_RULE, data: DATA_VERSION }),
      signature = nextParams.toString();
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
  const hasAnyBuildings = Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0);
  const exit = (mode: MixedExitMode, viaKeyboard = false) => {
    const requireQty = mode === 'n';
    const invalidQtySide = requireQty
      ? (['a', 'b'] as const).find((side) => {
          const qty = input[side].rows[0]?.qty ?? '';
          return !/^[1-9]\d*$/.test(qty) || Number(qty) > 200;
        })
      : undefined;
    if (invalidQtySide) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExitRef.current = false;
      focusField(`mix-${invalidQtySide}-qty-0`);
      return setNotice({ kind: 'error', text: `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。` });
    }
    if (
      !input.a.rows[0] ||
      !input.b.rows[0] ||
      !ready ||
      !core ||
      !ctx ||
      protocolErrors.length ||
      dataMismatch ||
      !canRecoverSingleDuelSide(ctx, core, input.a, requireQty) ||
      !canRecoverSingleDuelSide(ctx, core, input.b, requireQty)
    ) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExitRef.current = false;
      return setNotice({ kind: 'error', text: '无法恢复单兵种：请先为双方配置有效的第一行与共享上下文，再切换模式。' });
    }
    if (pendingModeFocusRef) pendingModeFocusRef.current = viaKeyboard ? mode : null;
    pendingKeyboardExitRef.current = false;
    const hasInvalidQty = (['a', 'b'] as const).some((side) => {
      const qty = input[side].rows[0]?.qty ?? '';
      return !/^[1-9]\d*$/.test(qty) || Number(qty) > 200;
    });
    const invalidQtyText = hasInvalidQty ? `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。` : null;
    recordMixedFirstRowsAsGroup(modeMemory, input);
    const nextParams = buildExitSingleDuelParams(core, input, view, mode);
    markDuelInternalNavigation(modeMemory, nextParams);
    setParams(nextParams, invalidQtyText ? { state: { duelMixedQtyNotice: invalidQtyText } } : undefined);
  };
  const requestExit = (mode: MixedExitMode, trigger: HTMLElement, viaKeyboard = false) => {
    originFocusRef.current = trigger;
    if (!input.a.rows[0] || !input.b.rows[0]) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExitRef.current = false;
      const missingSide = !input.a.rows[0] ? 'a' : 'b';
      focusField(`mix-${missingSide}-add`);
      const label = missingSide.toUpperCase();
      return setNotice({
        kind: 'error',
        text: hasAnyBuildings ? `${label} 方缺少野战单位，请先添加兵种。驻军不能代替首行。` : '无法恢复单兵种：空军队没有可保留的第一行，请先添加单位。',
      });
    }
    if (input.a.rows.length > 1 || input.b.rows.length > 1 || hasAnyBuildings) {
      pendingKeyboardExitRef.current = viaKeyboard;
      setExitMode(mode);
    } else exit(mode, viaKeyboard);
  };
  const closeConfirm = () => {
    if (pendingModeFocusRef) pendingModeFocusRef.current = null;
    pendingKeyboardExitRef.current = false;
    setExitMode(null);
    requestAnimationFrame(() => originFocusRef.current?.focus());
  };
  const share = async (kind: 'config' | 'result' = 'config') => {
    if (!canCompute) return;
    const url = window.location.href,
      request = ++shareRequestRef.current;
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
      onChange={(value, message, opts) => {
        if (input[side].rows[0]?.qty !== value.rows[0]?.qty) setMixedRowQtySource(modeMemory, side, value.rows[0]?.qty ?? '');
        const objectHint = mixedObjectChangeHint(core!, input[side], value);
        if (objectHint) setTechObjectHints((current) => ({ ...current, [side]: objectHint }));
        const nextRaw = update({ ...input, [side]: value }, { editSide: side, preserveSeed: opts?.preserveSeed });
        if (message) scheduleStatusNotice(message, nextRaw ?? raw);
      }}
    />
  );

  return (
    <section id="duel" className="pane mixed-duel" data-testid="mixed-duel">
      <DuelPageHead
        title="混编对战"
        lead="每方最多 3 行野战兵、3 座建筑。编辑后请重新计算。"
        modeBar={
          <DuelModeBar
            active="mix"
            tabTargetId="mix-a-civ"
            onSelect={(nextMode, trigger, viaKeyboard) => {
              if (nextMode !== 'mix') requestExit(nextMode, trigger, viaKeyboard);
            }}
          />
        }
      />
      {replacedPositions.length > 0 && (
        <p className="note" role="status" data-t="duel-unit-replaced">
          {formatMixedUnitReplacedNote(replacedPositions)}
        </p>
      )}
      {showBuildingsCleanedBanner && (
        <p className="mix-info" role="status" data-t="duel-buildings-cleaned">
          链接中部分不适用于当前文明/时代、超容量或超限的防御建筑配置已自动清理。
        </p>
      )}
      <MixedRules />
      <MixedBanners
        legacy={legacy}
        dataMismatch={dataMismatch}
        dataVersion={DATA_VERSION}
        input={input}
        ready={ready}
        loadError={loadError}
        notice={notice}
        protocolErrors={protocolErrors}
        viewError={view?.error ?? ''}
        fields={fields}
        configErrorRef={configError}
        onUpgrade={upgrade}
        onResetBroken={() => update(emptyMixedDuel(DATA_VERSION))}
        onConfirmDataVersion={() => update({ ...input, data: DATA_VERSION })}
        onRetry={retryResources}
        onFocusField={focusField}
      />
      <DuelStickyResult
        summary={stickyState?.summary ?? null}
        targetEl={stickyState?.targetEl ?? null}
        headingRef={resultHeading}
        tone={stickyState?.tone}
        ariaLabel={stickyState?.ariaLabel}
        action={
          stickyState && stickyState.tone !== 'result'
            ? {
                label: stickyState.tone === 'stale' ? '重新计算' : '计算',
                icon: stickyState.tone === 'stale' ? 'rotate-ccw' : 'calculator',
                iconPosition: 'before',
                onClick: () => compute(true),
              }
            : undefined
        }
      />
      {core && view?.a && view.b && training && (
        <fieldset disabled={!ready || !!protocolErrors.length} className="mix-editor-fieldset">
          <legend className="sr-only">双方混编配置</legend>
          <div className="mix-sides">
            {investments && <MixedDuelSummaryCard side="a" input={input.a} view={view.a!} investment={investments.a} />}
            <button
              type="button"
              id="mix-swap"
              className="mix-swap"
              aria-label="互换 A、B 双方"
              onClick={() => {
                swapDuelGroupMemory(modeMemory);
                swapMixedQtyMemory(modeMemory);
                setTechObjectHints((current) => ({ a: current.b, b: current.a }));
                update(swapMixedDuelInput(input), { preserveSeed: true });
              }}
            >
              <Icon name="arrow-left-right" />
              <span className="mix-swap-short" aria-hidden="true">
                互换
              </span>
              <span className="mix-swap-long" aria-hidden="true">
                互换 A / B 双方
              </span>
            </button>
            {investments && <MixedDuelSummaryCard side="b" input={input.b} view={view.b!} investment={investments.b} />}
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
        canCompute={canCompute}
        legacy={legacy}
        running={shouldRun && !matchedBundle}
        shareFallback={shareFallback}
        calcRef={setCalcEl}
        shareFallbackRef={shareFallbackRef}
        onCompute={() => compute(false)}
        onShare={() => share('config')}
      />
      <div className="mix-result-anchor" aria-live="polite" aria-atomic="true">
        {!shouldRun && (
          <p className="mix-info" role="status">
            {legacy ? '按新规则计算后，结果会显示在这里。' : stale ? '配置已变化，请重新计算。' : '尚未计算；修改配置后旧结果立即失效，请重新计算。'}
          </p>
        )}
        {shouldRun && !matchedBundle && (
          <div className="posbox duel-sim2d-boot" data-t="duel-sim2d-boot" role="status">
            正在计算本次对局…
          </div>
        )}
        {fallbackError && (
          <div role="alert" className="mix-error">
            <h2 ref={resultHeading} tabIndex={-1}>
              结果未生成
            </h2>
            <p>{fallbackError.reason}</p>
          </div>
        )}
      </div>
      {resolvedBundle && (
        <MixedResult
          outcome={resolvedBundle.outcome}
          input={resolvedBundle.meta.input}
          a={resolvedBundle.meta.aView}
          b={resolvedBundle.meta.bView}
          envView={resolvedBundle.meta.envView}
          friendlyFireOnAllies={resolvedBundle.meta.friendlyFireOnAllies}
          onRestoreFriendlyFire={() => updateFriendlyFire(true)}
          showPendingOverlay={runState.showPendingOverlay}
          onRetrySeed={() => {
            if (!isReadyDeterministic) updateSeed(nextRandomSeed(seed));
          }}
          onResetSeed={() => {
            if (isReadyDeterministic && nonSeedRaw !== raw) pendingDetFocusRef.current = nonSeedRaw;
            updateSeed(undefined);
          }}
          onRetrySim2d={runState.retry}
          batch={batch}
          formatUnitLabel={formatUnitLabel}
          resultElRef={bindResultEl}
          headingRef={resultHeading}
          onEdit={(capSide) => {
            if (capSide) {
              const buildingButton =
                (input[capSide].buildings?.length ?? 0) > 0 ? document.querySelector<HTMLElement>(`[data-t="mix-${capSide}-bldg-slot-0"] .mix-bldg-summary-btn`) : null;
              if (buildingButton) {
                buildingButton.scrollIntoView({
                  block: 'center',
                  behavior: typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                });
                buildingButton.focus({ preventScroll: true });
                return;
              }
              if (document.getElementById(`mix-${capSide}-qty-0`)) {
                focusField(`mix-${capSide}-qty-0`);
                return;
              }
            }
            const edit = lastEditRef.current,
              target = edit?.id ? document.getElementById(edit.id) : null;
            if (target && edit?.id) focusField(edit.id);
            else if (edit?.id) focusField('duel-mode-mix');
            else focusField(`mix-${edit?.side ?? capSide ?? 'a'}-civ`);
          }}
          onShare={() => share('result')}
        />
      )}
      <p className="note mix-footer" data-t="mix-footer">
        固定数据 <span className="num nw">DE {DATA_SOURCES.patch?.build ?? '待确认'}</span> ·{' '}
        {hasVisibleResult ? (
          MIXED_ENGINE_MODEL_LABEL[resolvedBundle!.outcome.engineKind]
        ) : (
          <>
            单侧 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>以内运行 2D 逐单位仿真（超限回落快速解析）
          </>
        )}{' '}
        · 拐点、盈亏平衡可在单兵种模式查看。
      </p>
      {core && view?.a && view.b && <CivArtCredit civs={[input.a.civ, input.b.civ]} />}
      {exitMode && core && (
        <MixedExitConfirm
          input={input}
          view={view}
          core={core}
          invalidQtyText={
            (['a', 'b'] as const).some((side) => {
              const qty = input[side].rows[0]?.qty ?? '';
              return !/^[1-9]\d*$/.test(qty) || Number(qty) > 200;
            })
              ? `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。`
              : null
          }
          onCancel={closeConfirm}
          onConfirm={() => {
            const t = exitMode;
            setExitMode(null);
            exit(t, true);
          }}
        />
      )}
    </section>
  );
}