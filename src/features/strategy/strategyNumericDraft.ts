/**
 * 战略模块二期数字输入字符串草稿 Hook（issue 2645 R1 P1-2 / R2 P1-1, P1-2, P1-3）。
 * 1. 编辑期间始终保留原始输入字符串（如 "3.0" 不回显成 "3"），仅在 onBlur 且值合法时规范化，
 *    避免逐键输入两位小数（3.05 / 0.01 / 18.05 / 15.05 / 9.03）吞掉小数点后的首个 0。
 * 2. 草稿与错误严格绑定当前路由作用域 scopeKey，确保后退/前进/Ctrl+K 跳转零残留。
 * 3. 通过原生 input 事件捕获真实用户输入（含全选后重输同值 8->8 / 3->3），立即按 custom 提交。
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { StrategyDraftContext } from './strategyDraftContext';

export interface UseStrategyNumericDraftOptions {
  readonly key: string;
  readonly param: string;
  readonly fieldId: string;
  readonly label: string;
  readonly value: number | null;
  readonly displayValue?: string | null;
  readonly min: number;
  readonly max: number;
  readonly integer?: boolean;
  readonly maxDecimals?: number;
  readonly onCommit: (next: number) => void;
}

export interface StrategyNumericDraftState {
  readonly text: string;
  readonly invalid: boolean;
  readonly onChange: (raw: string) => void;
  readonly onBlur: () => void;
  readonly clear: () => void;
}

export function useStrategyNumericDraft({
  key,
  param,
  fieldId,
  label,
  value,
  displayValue,
  min,
  max,
  integer = false,
  maxDecimals = 2,
  onCommit,
}: UseStrategyNumericDraftOptions): StrategyNumericDraftState {
  const { scopeKey, resetSeq, reportDraftError } = useContext(StrategyDraftContext);
  const [draft, setDraft] = useState<{ readonly scopeKey: string; readonly seq: number; readonly text: string } | null>(null);
  const activeDraft = draft && draft.scopeKey === scopeKey && draft.seq === resetSeq ? draft : null;

  const parseValid = useCallback(
    (raw: string): number | null => {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      const re = integer ? /^\d+$/u : new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`, 'u');
      if (!re.test(trimmed)) return null;
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < min || n > max) return null;
      if (integer && !Number.isSafeInteger(n)) return null;
      return n;
    },
    [integer, maxDecimals, min, max],
  );

  const handleRawInput = useCallback(
    (raw: string) => {
      setDraft({ scopeKey, seq: resetSeq, text: raw });
      const parsed = parseValid(raw);
      if (parsed !== null) {
        reportDraftError(key, null, scopeKey);
        onCommit(parsed);
        return;
      }
      const trimmed = raw.trim();
      const reason = !trimmed
        ? `${label}不能为空。`
        : integer
          ? `${label}须为 ${min}–${max} 的整数。`
          : `${label}须为 ${min}–${max} 的数字（最多 ${maxDecimals} 位小数）。`;
      reportDraftError(key, { param, fieldId, label, reason }, scopeKey);
    },
    [parseValid, reportDraftError, scopeKey, key, onCommit, resetSeq, label, integer, min, max, maxDecimals, param, fieldId],
  );

  const handleRawInputRef = useRef(handleRawInput);
  useEffect(() => {
    handleRawInputRef.current = handleRawInput;
  }, [handleRawInput]);

  // 切换作用域或卸载时清理本字段旧错误，避免前进/后退或 Ctrl+K 返回后残留幽灵错误。
  useEffect(() => {
    const sk = scopeKey;
    return () => {
      reportDraftError(key, null, sk);
    };
  }, [scopeKey, key, reportDraftError]);

  // 按唯一 fieldId 监听原生 input 事件：React 受控组件在全选重输同值（8->8 / 3->3）时会抑制 synthetic onChange，
  // 原生事件可无遗漏捕获真实用户编辑并触发 custom 来源写入。
  useEffect(() => {
    const el = document.getElementById(fieldId);
    if (!(el instanceof HTMLInputElement)) return;
    const listener = (ev: Event) => {
      const target = ev.target as HTMLInputElement | null;
      if (!target) return;
      handleRawInputRef.current(target.value);
    };
    el.addEventListener('input', listener);
    return () => el.removeEventListener('input', listener);
  }, [fieldId]);

  const onBlur = useCallback(() => {
    if (!activeDraft) return;
    if (parseValid(activeDraft.text) !== null) {
      setDraft(null);
      reportDraftError(key, null, scopeKey);
    }
  }, [activeDraft, parseValid, reportDraftError, key, scopeKey]);

  const clear = useCallback(() => {
    setDraft(null);
    reportDraftError(key, null, scopeKey);
  }, [reportDraftError, key, scopeKey]);

  const text = activeDraft
    ? activeDraft.text
    : displayValue !== undefined && displayValue !== null
      ? displayValue
      : value !== null
        ? String(value)
        : '';
  const invalid = activeDraft !== null && parseValid(activeDraft.text) === null;
  return { text, invalid, onChange: () => {}, onBlur, clear };
}
