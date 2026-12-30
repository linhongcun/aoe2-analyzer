/** 圣物自定义观察时长专用草稿 Hook（issue 2681：仅 Enter/blur 提交、Esc 取消、pointercancel 释放抑制）。 */
import { useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { parseRelicDurationString } from '../../domain/strategyArenaRelicsRoute';
import { StrategyDraftContext } from './strategyDraftContext';

export interface UseRelicDurationDraftOptions {
  readonly committedText: string;
  readonly isLegacyMin: boolean;
  readonly externalError: string | null;
  readonly onCommit: (canonicalText: string) => void;
}

export interface RelicDurationDraftState {
  readonly inputRef: React.RefObject<HTMLInputElement>;
  readonly text: string;
  readonly invalid: boolean;
  readonly onChange: (raw: string) => void;
  readonly onBlur: () => void;
  readonly onKeyDown: (e: ReactKeyboardEvent<HTMLInputElement>) => void;
  readonly resetDraft: () => void;
  readonly beginSuppressBlurCommit: () => void;
  readonly cancelSuppressBlurCommit: () => void;
}

export function useRelicDurationDraft({
  committedText,
  isLegacyMin,
  externalError,
  onCommit,
}: UseRelicDurationDraftOptions): RelicDurationDraftState {
  const { scopeKey, resetSeq, reportDraftError } = useContext(StrategyDraftContext);
  const location = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressNextBlurCommitRef = useRef(false);
  const scopeToken = `${scopeKey}:${resetSeq}:${location.key}`;

  const [draft, setDraft] = useState<{ readonly token: string; readonly text: string } | null>(null);
  const activeDraft = draft && draft.token === scopeToken ? draft : null;

  // 作用域 / resetSeq / location.key 切换时清理旧草稿错误与抑制标。
  useEffect(() => {
    const sk = scopeKey;
    suppressNextBlurCommitRef.current = false;
    return () => {
      reportDraftError('relic-dur-draft', null, sk);
    };
  }, [scopeToken, scopeKey, reportDraftError]);

  const beginSuppressBlurCommit = useCallback(() => {
    if (typeof document !== 'undefined' && document.activeElement === inputRef.current) {
      suppressNextBlurCommitRef.current = true;
    }
  }, []);

  const cancelSuppressBlurCommit = useCallback(() => {
    suppressNextBlurCommitRef.current = false;
  }, []);

  // 捕获指向 [data-relic-dur-suppress="true"]（如快选、升级、图上点）的 pointerdown，并在 pointercancel 释放抑制。
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-relic-dur-suppress="true"]') && document.activeElement === inputRef.current) {
        suppressNextBlurCommitRef.current = true;
      }
    };
    const onPointerCancel = () => {
      suppressNextBlurCommitRef.current = false;
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointercancel', onPointerCancel, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointercancel', onPointerCancel, true);
    };
  }, []);

  const reportValidation = useCallback(
    (raw: string) => {
      if (parseRelicDurationString(raw) !== null) {
        reportDraftError('relic-dur-draft', null, scopeKey);
        return true;
      }
      reportDraftError(
        'relic-dur-draft',
        {
          param: 'dur',
          fieldId: 'relic-minutes',
          label: '观察时长',
          reason: '请输入 0 至 1,000,000 分钟，最多保留 12 位小数。',
        },
        scopeKey,
      );
      return false;
    },
    [reportDraftError, scopeKey],
  );

  const onChange = useCallback(
    (raw: string) => {
      setDraft({ token: scopeToken, text: raw });
      reportValidation(raw);
    },
    [scopeToken, reportValidation],
  );

  const commitText = useCallback(
    (raw: string) => {
      const parsed = parseRelicDurationString(raw);
      if (!parsed) {
        reportValidation(raw);
        return;
      }
      reportDraftError('relic-dur-draft', null, scopeKey);
      setDraft(null);
      if (parsed.canonicalText !== committedText || isLegacyMin || externalError) {
        onCommit(parsed.canonicalText);
      }
    },
    [reportValidation, reportDraftError, scopeKey, committedText, isLegacyMin, externalError, onCommit],
  );

  const onBlur = useCallback(() => {
    if (suppressNextBlurCommitRef.current) {
      suppressNextBlurCommitRef.current = false;
      setDraft(null);
      reportDraftError('relic-dur-draft', null, scopeKey);
      return;
    }
    if (!activeDraft) return;
    commitText(activeDraft.text);
  }, [activeDraft, commitText, reportDraftError, scopeKey]);

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitText(activeDraft ? activeDraft.text : committedText);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDraft(null);
        reportDraftError('relic-dur-draft', null, scopeKey);
      }
    },
    [activeDraft, committedText, commitText, reportDraftError, scopeKey],
  );

  const resetDraft = useCallback(() => {
    suppressNextBlurCommitRef.current = false;
    setDraft(null);
    reportDraftError('relic-dur-draft', null, scopeKey);
  }, [reportDraftError, scopeKey]);

  const text = activeDraft ? activeDraft.text : committedText;
  const invalid = activeDraft !== null && parseRelicDurationString(activeDraft.text) === null;

  return {
    inputRef,
    text,
    invalid,
    onChange,
    onBlur,
    onKeyDown,
    resetDraft,
    beginSuppressBlurCommit,
    cancelSuppressBlurCommit,
  };
}
