/** 帝王次级「按指定人数单批试算」草稿、提交、恢复、清除与焦点状态机（issue 2621）。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import { FORMATION_BATCH_MAX_TOTAL } from '../../../domain/formationBatchAlloc';
import type { FormationTrialPopQuery } from '../../../domain/formationBatchRoute';
import type { FormationsSearchParams } from '../../../domain/formationRoute';

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const DEFAULT_TRIAL_START = 30;

export interface UseFormationImperialTrialOptions {
  readonly search: string;
  readonly isImperial: boolean;
  readonly isDefaultExample: boolean;
  readonly activeCivEn: string;
  readonly activeRouteId: string | undefined;
  readonly canonicalPick: string;
  readonly trialPopQuery: FormationTrialPopQuery | undefined;
  readonly evaluation: FormationBatchEvaluation | null;
  readonly currentUpstreamParams: () => FormationsSearchParams;
  readonly currentSteadyAndQueueParams: () => Partial<FormationsSearchParams>;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly disabled?: boolean;
}

export function useFormationImperialTrial({
  search,
  isImperial,
  isDefaultExample,
  activeCivEn,
  activeRouteId,
  canonicalPick,
  trialPopQuery,
  evaluation,
  currentUpstreamParams,
  currentSteadyAndQueueParams,
  navigateRouteParams,
  disabled = false,
}: UseFormationImperialTrialOptions) {
  const [draftState, setDraftState] = useState<{ search: string; value: string } | null>(null);
  const [lastValidN, setLastValidN] = useState<number | null>(null);
  const pendingFocusRef = useRef<{ target: 'input'; expectedN: number } | { target: 'summary' } | null>(null);

  const validUrlN = trialPopQuery?.kind === 'valid' ? trialPopQuery.total : undefined;
  const trialOpen = Boolean(isImperial && trialPopQuery && trialPopQuery.kind !== 'absent');
  const minTotal = evaluation?.minTotal ?? 1;
  const unlockLocked = Boolean(isImperial && evaluation?.pricingStatus === 'unlock-required');
  const defaultStart = Math.min(FORMATION_BATCH_MAX_TOTAL, Math.max(DEFAULT_TRIAL_START, minTotal));

  if (isImperial && validUrlN !== undefined && validUrlN >= minTotal && validUrlN <= FORMATION_BATCH_MAX_TOTAL && lastValidN !== validUrlN) {
    setLastValidN(validUrlN);
  }

  useEffect(() => {
    const onPopState = () => setDraftState(null);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const req = pendingFocusRef.current;
    if (!req) return;
    if (req.target === 'input' && trialOpen && !unlockLocked && !disabled && validUrlN === req.expectedN) {
      const el = document.getElementById('fm-trial-input') as HTMLInputElement | null;
      if (el && !el.disabled) {
        pendingFocusRef.current = null;
        el.focus({ preventScroll: true });
      }
    } else if (req.target === 'summary' && !trialOpen) {
      const el = document.getElementById('fm-trial-summary');
      if (el) {
        pendingFocusRef.current = null;
        el.focus({ preventScroll: true });
      }
    }
  }, [disabled, trialOpen, unlockLocked, validUrlN]);

  const hasLocalDraft = Boolean(draftState && draftState.search === search);
  const shownDraft = hasLocalDraft && draftState
    ? draftState.value
    : trialPopQuery?.kind === 'valid'
      ? String(trialPopQuery.total)
      : trialPopQuery?.kind === 'invalid'
        ? trialPopQuery.raw
        : '';

  // issue 2621: 无本地草稿时以 URL 解析状态为准，拒绝 n=+30 / n=30%20 等空格包裹坏链；本地草稿同样按原串校验。
  const isInvalidUrlWithoutDraft = !hasLocalDraft && trialPopQuery?.kind === 'invalid';
  const parsedDraft = POSITIVE_INT_RE.test(shownDraft) ? Number(shownDraft) : NaN;
  const draftOutOfRange =
    trialOpen &&
    !unlockLocked &&
    (isInvalidUrlWithoutDraft ||
      ((hasLocalDraft || (validUrlN !== undefined && validUrlN < minTotal)) &&
        (!Number.isSafeInteger(parsedDraft) || parsedDraft < minTotal || parsedDraft > FORMATION_BATCH_MAX_TOTAL)));

  const restoreTarget =
    validUrlN !== undefined && validUrlN >= minTotal && validUrlN <= FORMATION_BATCH_MAX_TOTAL
      ? validUrlN
      : lastValidN !== null && lastValidN >= minTotal && lastValidN <= FORMATION_BATCH_MAX_TOTAL
        ? lastValidN
        : defaultStart;

  const draftError = draftOutOfRange
    ? { message: `请输入 ${minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数人口。`, restoreTotal: restoreTarget }
    : null;

  const buildTrialParams = useCallback(
    (nextN: number | undefined): FormationsSearchParams => {
      const base: FormationsSearchParams = isDefaultExample && activeCivEn && activeRouteId
        ? { civ: activeCivEn, age: 4, route: activeRouteId, ...(canonicalPick ? { pick: canonicalPick } : {}) }
        : currentUpstreamParams();
      const unlocks = evaluation?.activePaidUnlockIds ?? [];
      const ctechs = evaluation?.activeCostTechIds ?? [];
      return {
        ...base,
        ...(nextN !== undefined ? { n: nextN } : {}),
        ...(unlocks.length ? { unlock: [...unlocks].sort((a, b) => a - b).join('.') } : {}),
        ...(ctechs.length ? { ctech: [...ctechs].sort((a, b) => a - b).join('.') } : {}),
        ...currentSteadyAndQueueParams(),
      };
    },
    [activeCivEn, activeRouteId, canonicalPick, currentSteadyAndQueueParams, currentUpstreamParams, evaluation, isDefaultExample],
  );

  const commitN = useCallback(
    (nextN: number) => {
      setDraftState(null);
      navigateRouteParams(buildTrialParams(nextN), true, 'preserve');
    },
    [buildTrialParams, navigateRouteParams],
  );

  const openTrial = useCallback(() => {
    if (!isImperial || unlockLocked) return;
    pendingFocusRef.current = { target: 'input', expectedN: defaultStart };
    commitN(defaultStart);
  }, [commitN, defaultStart, isImperial, unlockLocked]);

  const closeAndClear = useCallback(() => {
    setDraftState(null);
    pendingFocusRef.current = { target: 'summary' };
    navigateRouteParams(buildTrialParams(undefined), true, 'preserve');
  }, [buildTrialParams, navigateRouteParams]);

  const handleToggle = useCallback(() => {
    if (trialOpen) closeAndClear();
    else openTrial();
  }, [closeAndClear, openTrial, trialOpen]);

  const handleInputChange = useCallback(
    (raw: string) => {
      if (unlockLocked) return;
      if (POSITIVE_INT_RE.test(raw)) {
        const parsed = Number(raw);
        if (Number.isSafeInteger(parsed) && parsed >= minTotal && parsed <= FORMATION_BATCH_MAX_TOTAL) {
          commitN(parsed);
          return;
        }
      }
      setDraftState({ search, value: raw });
    },
    [commitN, minTotal, search, unlockLocked],
  );

  const handleStep = useCallback(
    (delta: number) => {
      if (unlockLocked) return;
      const base = validUrlN !== undefined && validUrlN >= minTotal && validUrlN <= FORMATION_BATCH_MAX_TOTAL ? validUrlN : restoreTarget;
      const next = Math.max(minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, base + delta));
      commitN(next);
    },
    [commitN, minTotal, restoreTarget, unlockLocked, validUrlN],
  );

  const handleRestore = useCallback(() => {
    if (hasLocalDraft && validUrlN !== undefined && validUrlN >= minTotal && validUrlN <= FORMATION_BATCH_MAX_TOTAL) {
      pendingFocusRef.current = null;
      setDraftState(null);
      requestAnimationFrame(() => {
        const el = document.getElementById('fm-trial-input') as HTMLInputElement | null;
        if (el && !el.disabled) el.focus({ preventScroll: true });
      });
    } else {
      pendingFocusRef.current = { target: 'input', expectedN: restoreTarget };
      commitN(restoreTarget);
    }
  }, [commitN, hasLocalDraft, minTotal, restoreTarget, validUrlN]);

  const clearDraft = useCallback(() => setDraftState(null), []);

  return {
    trialOpen,
    unlockLocked,
    minTotal,
    maxTotal: FORMATION_BATCH_MAX_TOTAL,
    shownDraft,
    draftError,
    hasTrialDraftError: Boolean(draftError),
    restoreTarget,
    validUrlN,
    handleToggle,
    handleInputChange,
    handleStep,
    handlePreset: commitN,
    handleRestore,
    handleCloseAndClear: closeAndClear,
    clearDraft,
  };
}
