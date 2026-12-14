/**
 * 自由推演两段式纵深观察终点控件（issue 1955 / issue 2014）。
 * 支持「常规稳态 / 16:00 / 20:00 / 25:00 / 自定义（12–30 分，帝王至 35 分）」，保留非法草稿并联动页顶唯一 alert。
 */
import { useEffect, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import type { CustomTargetAge } from './customBuildCodec';
import { HORIZON_MIN_MIN, HORIZON_PRESETS_MIN, horizonMaxMinForAge, validateHorizonDraftInput } from './sandboxHorizonCodec';

const isPresetMin = (v: number | null): v is (typeof HORIZON_PRESETS_MIN)[number] => v !== null && (HORIZON_PRESETS_MIN as readonly number[]).includes(v);

export function SandboxHorizonControl({
  value,
  targetAge,
  onChange,
  onInvalidChange,
  guardIntent,
  idPrefix = 'sbx-horizon',
  compact = false,
}: {
  value: number | null;
  targetAge: CustomTargetAge;
  onChange: (next: number | null) => void;
  onInvalidChange?: (invalid: boolean) => void;
  guardIntent?: (apply: () => void) => void;
  idPrefix?: string;
  compact?: boolean;
}) {
  const maxMin = horizonMaxMinForAge(targetAge);
  const [customMode, setCustomMode] = useState<boolean>(() => value !== null && !isPresetMin(value));
  const [draftText, setDraftText] = useState<string>(() => (value !== null ? String(value) : '20'));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [prevValue, setPrevValue] = useState<number | null>(value);
  const [prevAge, setPrevAge] = useState<CustomTargetAge>(targetAge);

  // 外部值切换（如预设载入、交换 A/B 或降时代下夹）时同步显示草稿
  if (prevValue !== value) {
    setPrevValue(value);
    if (errorMsg === null) {
      if (value !== null) {
        setDraftText(String(value));
        if (!isPresetMin(value)) setCustomMode(true);
      } else {
        setCustomMode(false);
      }
    }
  }

  // 目标时代切换（如帝王 35 -> 城堡 30）时若当前存在非法草稿，按新上限重验
  if (prevAge !== targetAge) {
    setPrevAge(targetAge);
    if (errorMsg !== null) {
      const check = validateHorizonDraftInput(draftText, targetAge);
      setErrorMsg(check.ok ? null : check.messageZh);
    }
  }

  useEffect(() => {
    onInvalidChange?.(errorMsg !== null);
  }, [errorMsg, onInvalidChange]);

  const runGuarded = (apply: () => void) => {
    if (guardIntent) guardIntent(apply);
    else apply();
  };

  const clearError = () => {
    if (errorMsg !== null) setErrorMsg(null);
  };

  const selectPreset = (next: number | null) => {
    const apply = () => {
      clearError();
      setCustomMode(false);
      if (next !== null) setDraftText(String(next));
      if (next !== value) onChange(next);
    };
    if (errorMsg !== null || next !== value) runGuarded(apply);
    else apply();
  };

  const enterCustom = () => {
    if (errorMsg !== null) {
      setCustomMode(true);
      return;
    }
    const seed = value ?? 20;
    const clamped = Math.max(HORIZON_MIN_MIN, Math.min(maxMin, seed));
    const apply = () => {
      setCustomMode(true);
      setDraftText(String(clamped));
      if (value === null) onChange(clamped);
    };
    if (value === null) runGuarded(apply);
    else apply();
  };

  const handleInputChange = (raw: string) => {
    const check = validateHorizonDraftInput(raw, targetAge);
    const apply = () => {
      setDraftText(raw);
      if (check.ok) {
        if (errorMsg !== null) {
          setErrorMsg(null);
          onInvalidChange?.(false);
        }
        if (check.value !== value) onChange(check.value);
      } else {
        setErrorMsg(check.messageZh);
        onInvalidChange?.(true);
      }
    };
    if (check.ok && errorMsg === null && check.value === value) apply();
    else runGuarded(apply);
  };

  const stepCustom = (delta: number) => {
    const base = /^\d+$/.test(draftText.trim()) ? Number(draftText.trim()) : (value ?? 20);
    const next = Math.max(HORIZON_MIN_MIN, Math.min(maxMin, base + delta));
    const apply = () => {
      setDraftText(String(next));
      clearError();
      if (next !== value) onChange(next);
    };
    if (errorMsg !== null || next !== value) runGuarded(apply);
    else apply();
  };

  const activeMode: 'steady' | '16' | '20' | '25' | 'custom' = customMode
    ? 'custom'
    : value === null
      ? 'steady'
      : isPresetMin(value)
        ? (String(value) as '16' | '20' | '25')
        : 'custom';

  const errId = `${idPrefix}-err`;
  const inputId = `${idPrefix}-input`;
  const labelId = `${idPrefix}-label`;
  const curNum = /^\d+$/.test(draftText.trim()) ? Number(draftText.trim()) : (value ?? 20);

  return (
    <div className={`ds-grid-sm sbx-horizon-ctrl${compact ? ' is-compact' : ''}`} data-testid={`${idPrefix}-ctrl`}>
      <div className="sbx-horizon-head ds-row-wrap-between">
        <span id={labelId} className="sbx-horizon-label ds-row-sm">
          <Icon name="clock" />
          <span>推演观察终点</span>
        </span>
      </div>

      <div className="sbx-horizon-seg ds-wrap" role="radiogroup" aria-labelledby={labelId} onKeyDown={radioKeyboard}>
        <button
          type="button"
          role="radio"
          className={`sbx-horizon-opt${activeMode === 'steady' ? ' is-on' : ''}`}
          aria-checked={activeMode === 'steady'}
          tabIndex={activeMode === 'steady' ? 0 : -1}
          data-horizon-opt="steady"
          onClick={() => selectPreset(null)}
        >
          常规稳态
        </button>
        {HORIZON_PRESETS_MIN.map((min) => {
          const key = String(min) as '16' | '20' | '25';
          const checked = activeMode === key;
          return (
            <button
              key={min}
              type="button"
              role="radio"
              className={`sbx-horizon-opt num nw${checked ? ' is-on' : ''}`}
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              data-horizon-opt={key}
              onClick={() => selectPreset(min)}
            >
              {min}:00
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          className={`sbx-horizon-opt${activeMode === 'custom' ? ' is-on' : ''}`}
          aria-checked={activeMode === 'custom'}
          tabIndex={activeMode === 'custom' ? 0 : -1}
          data-horizon-opt="custom"
          onClick={enterCustom}
        >
          自定义
        </button>
      </div>

      {activeMode === 'custom' && (
        <div className="sbx-horizon-custom ds-row-wrap">
          <div className="sbx-horizon-stepper ds-row-sm">
            <button
              type="button"
              className="sbx-horizon-step-btn ds-surface ds-center"
              aria-label="减少观察终点分钟"
              disabled={errorMsg === null && curNum <= HORIZON_MIN_MIN}
              onClick={() => stepCustom(-1)}
            >
              <Icon name="minus" />
            </button>
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              className={`ds-surface sbx-horizon-input num${errorMsg ? ' is-invalid' : ''}`}
              aria-label="自定义观察终点分钟"
              aria-invalid={errorMsg ? true : undefined}
              aria-describedby={errorMsg ? errId : undefined}
              value={draftText}
              onChange={(e) => handleInputChange(e.target.value)}
            />
            <span className="sbx-horizon-unit nw">分钟</span>
            <button
              type="button"
              className="sbx-horizon-step-btn ds-surface ds-center"
              aria-label="增加观察终点分钟"
              disabled={errorMsg === null && curNum >= maxMin}
              onClick={() => stepCustom(1)}
            >
              <Icon name="plus" />
            </button>
          </div>
          <span className="note sbx-horizon-range">
            范围 <span className="num nw">12–{maxMin} 分钟</span>
            {targetAge < 4 ? '（帝王目标可至 35 分钟）' : ''}
          </span>
        </div>
      )}

      {errorMsg && (
        <p id={errId} className="sbx-horizon-err ds-field-label" data-testid={`${idPrefix}-err`}>
          {errorMsg}
        </p>
      )}

      {!errorMsg && (
        <p className="note sbx-horizon-hint">
          {value === null
            ? '常规稳态：到达目标时代后验证连续 3 批产线即结束。'
            : `两段式纵深：锁定前期求解流程后延展至 ${value}:00，多 TC 新增村民真实入池、自动补田与并发双房。`}
        </p>
      )}
    </div>
  );
}
