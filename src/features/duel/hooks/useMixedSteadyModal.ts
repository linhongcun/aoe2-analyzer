/** 混编「双侧稳态 / 只配 B 方对手」弹窗会话、三触发源回焦、冻结 openedRaw 与原子提交 hook（issue 2615）。 */
import { useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { Core } from '../../../data/core';
import { encodeMixedDuel, serializeMixedSideJson, type MixedDuelInput, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE } from '../../../domain/mixedFight';
import type { SimContext } from '../../../domain/simulator';
import { mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import { resolveMixedSide, type MixedSideView } from '../logic/mixedDuel';
import type { MixedSteadyOriginSession } from '../logic/mixedQuickLoadBridge';
import {
  buildSteadyOriginSession,
  canonicalMixedSidesSig,
  type MixedSingleBPreviewResult,
  type MixedSteadyModalMode,
  type MixedSteadyPreviewResult,
} from '../logic/mixedSteadyLoad';

export type MixedSteadyTriggerSource = 'steady' | 'b-banner' | 'b-card';
export interface MixedSteadyModalState {
  readonly mode: MixedSteadyModalMode;
  readonly source: MixedSteadyTriggerSource;
  readonly openedRaw: string;
}

export function useMixedSteadyModal({
  raw,
  input,
  core,
  ctx,
  viewA,
  dataVersion,
  canQuickLoad,
  steadyOrigin,
  setSteadyOrigin,
  allowedSteadyRawRef,
  pendingResultFocusRef,
  clearPreloadedSnap,
  clearRadar,
  clearPresetState,
  setPresetsOpen,
  setNotice,
  setShareFallback,
  commitInstantParams,
  commitSteadyParams,
}: {
  readonly raw: string;
  readonly input: MixedDuelInput;
  readonly core: Core | null;
  readonly ctx: SimContext | null;
  readonly viewA: MixedSideView | null | undefined;
  readonly dataVersion: string;
  readonly canQuickLoad: boolean;
  readonly steadyOrigin: MixedSteadyOriginSession | null;
  readonly setSteadyOrigin: Dispatch<SetStateAction<MixedSteadyOriginSession | null>>;
  readonly allowedSteadyRawRef: MutableRefObject<string | null>;
  readonly pendingResultFocusRef: MutableRefObject<{ signature: string; scroll: boolean } | null>;
  readonly clearPreloadedSnap: () => void;
  readonly clearRadar: () => void;
  readonly clearPresetState: () => void;
  readonly setPresetsOpen: Dispatch<SetStateAction<boolean>>;
  readonly setNotice: Dispatch<SetStateAction<{ kind: 'status' | 'error'; text: string } | null>>;
  readonly setShareFallback: Dispatch<SetStateAction<string>>;
  readonly commitInstantParams: (nextParams: URLSearchParams, keepSteadyOrigin?: boolean) => void;
  readonly commitSteadyParams: (nextParams: URLSearchParams) => void;
}) {
  const steadyTriggerRef = useRef<HTMLButtonElement>(null);
  const bBannerTriggerRef = useRef<HTMLButtonElement>(null);
  const bCardTriggerRef = useRef<HTMLButtonElement>(null);
  const steadyOriginBannerRef = useRef<HTMLElement>(null);
  const steadySessionSeqRef = useRef(0);
  const [modalState, setModalState] = useState<MixedSteadyModalState | null>(null);
  // issue 2615: 版本失配或不可用时立刻清空旧会话，避免确认版本后旧弹窗自动重开
  if (!canQuickLoad && modalState !== null) {
    setModalState(null);
  }
  const activeModalState = canQuickLoad ? modalState : null;

  const openModal = (mode: MixedSteadyModalMode, source: MixedSteadyTriggerSource) => {
    if (!canQuickLoad) return;
    setPresetsOpen(false);
    setModalState({ mode, source, openedRaw: raw });
  };

  const setModalMode = (mode: MixedSteadyModalMode) => {
    if (!canQuickLoad) return;
    setModalState((cur) => (cur ? { ...cur, mode } : cur));
  };

  const resetModal = () => {
    setModalState(null);
  };

  const closeModal = () => {
    const source = modalState?.source ?? 'steady';
    const capturedSession = ++steadySessionSeqRef.current;
    setModalState(null);
    requestAnimationFrame(() => {
      if (steadySessionSeqRef.current !== capturedSession) return;
      const target =
        source === 'b-banner'
          ? bBannerTriggerRef.current
          : source === 'b-card'
            ? bCardTriggerRef.current
            : steadyTriggerRef.current;
      const fallback = steadyTriggerRef.current;
      const el = target?.isConnected ? target : fallback?.isConnected ? fallback : null;
      el?.focus({ preventScroll: true });
    });
  };

  const handleConfirmSteady = (preview: Extract<MixedSteadyPreviewResult, { ok: true }>) => {
    if (!canQuickLoad) return;
    const targetSides = preview.scaled ? preview.coScaledSides : preview.unscaledSides;
    const nextInput: MixedDuelInput = { rule: MIXED_RULE, data: dataVersion, a: targetSides.a, b: targetSides.b };
    const nextParams = encodeMixedDuel(nextInput);
    const nextSig = canonicalMixedSidesSig(nextInput, dataVersion);
    clearPreloadedSnap();
    clearRadar();
    clearPresetState();
    setPresetsOpen(false);
    setNotice(null);
    setShareFallback('');
    setModalState(null);
    setSteadyOrigin(buildSteadyOriginSession(preview, ++steadySessionSeqRef.current, nextSig));
    commitSteadyParams(nextParams);
    requestAnimationFrame(() => steadyOriginBannerRef.current?.focus({ preventScroll: true }));
  };

  const handleConfirmSingleB = (preview: Extract<MixedSingleBPreviewResult, { ok: true }>): boolean => {
    if (!canQuickLoad || !core || !ctx || !viewA || viewA.errors.length > 0 || !viewA.army) return false;
    if (!modalState || modalState.mode !== 'single-b' || raw !== modalState.openedRaw) return false;
    if (preview.overHardCap || preview.staticFallbackBlocked) return false;
    const nextBView = resolveMixedSide(ctx, core, preview.bSide as MixedSideInput, 'b');
    if (nextBView.errors.length > 0 || !nextBView.army) return false;

    const nextParams = new URLSearchParams(modalState.openedRaw);
    nextParams.set('mb', serializeMixedSideJson(preview.bSide));
    if (nextParams.has('ff') && !mixedDuelHasModeledSplash(viewA, nextBView)) {
      nextParams.delete('ff');
    }
    const nextRaw = nextParams.toString();
    clearPreloadedSnap();
    clearRadar();
    clearPresetState();
    allowedSteadyRawRef.current = null;
    setSteadyOrigin(null);
    setPresetsOpen(false);
    setNotice(null);
    setShareFallback('');
    setModalState(null);
    pendingResultFocusRef.current = { signature: nextRaw, scroll: false };
    commitInstantParams(nextParams, false);
    return true;
  };

  const handleToggleSteadyScale = () => {
    if (!steadyOrigin || !steadyOrigin.scaled) return;
    const nextMode = steadyOrigin.mode === 'co-scaled-2d' ? 'unscaled-analytic' : 'co-scaled-2d';
    const targetSides = nextMode === 'unscaled-analytic' ? steadyOrigin.unscaledSides : steadyOrigin.coScaledSides;
    clearPreloadedSnap();
    clearRadar();
    clearPresetState();
    const nextInput: MixedDuelInput = { ...input, rule: MIXED_RULE, data: dataVersion, a: targetSides.a, b: targetSides.b };
    const nextSig = canonicalMixedSidesSig(nextInput, dataVersion);
    setSteadyOrigin({ ...steadyOrigin, mode: nextMode, boundSideSig: nextSig });
    commitSteadyParams(encodeMixedDuel(nextInput));
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-testid="mix-steady-toggle-scale"]')?.focus({ preventScroll: true }));
  };

  return {
    modalState: activeModalState,
    steadyTriggerRef,
    bBannerTriggerRef,
    bCardTriggerRef,
    steadyOriginBannerRef,
    openModal,
    setModalMode,
    resetModal,
    closeModal,
    handleConfirmSteady,
    handleConfirmSingleB,
    handleToggleSteadyScale,
  };
}
