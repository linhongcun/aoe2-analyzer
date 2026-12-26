/**
 * 战略模块二期数字输入字符串草稿 Hook（issue 2645 R1 P1-2）。
 * 复用一期 StrategyDraftContext：保留空白、中间态与越界字符串，绝不把空串静默转成 0 或打断逐键输入；
 * 仅在合法数值时提交至父级状态/URL，草稿无效期间上报工作台停账并禁用复制与出站链接。
 */
import { useCallback, useContext, useState } from 'react';
import { StrategyDraftContext } from './strategyDraftContext';

export interface UseStrategyNumericDraftOptions {
  readonly key: string;
  readonly param: string;
  readonly fieldId: string;
  readonly label: string;
  readonly value: number | null;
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
  readonly clear: () => void;
}

export function useStrategyNumericDraft({
  key,
  param,
  fieldId,
  label,
  value,
  min,
  max,
  integer = false,
  maxDecimals = 2,
  onCommit,
}: UseStrategyNumericDraftOptions): StrategyNumericDraftState {
  const { resetSeq, reportDraftError } = useContext(StrategyDraftContext);
  const [draft, setDraft] = useState<{ readonly seq: number; readonly text: string } | null>(null);
  const activeDraft = draft && draft.seq === resetSeq ? draft : null;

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

  const onChange = useCallback(
    (raw: string) => {
      const parsed = parseValid(raw);
      if (parsed !== null) {
        setDraft(null);
        reportDraftError(key, null);
        onCommit(parsed);
        return;
      }
      setDraft({ seq: resetSeq, text: raw });
      const trimmed = raw.trim();
      const reason = !trimmed
        ? `${label}不能为空。`
        : integer
          ? `${label}须为 ${min}–${max} 的整数。`
          : `${label}须为 ${min}–${max} 的数字（最多 ${maxDecimals} 位小数）。`;
      reportDraftError(key, { param, fieldId, label, reason });
    },
    [parseValid, reportDraftError, key, onCommit, resetSeq, label, integer, min, max, maxDecimals, param, fieldId],
  );

  const clear = useCallback(() => {
    setDraft(null);
    reportDraftError(key, null);
  }, [reportDraftError, key]);

  const text = activeDraft ? activeDraft.text : value !== null ? String(value) : '';
  const invalid = activeDraft !== null;
  return { text, invalid, onChange, clear };
}
