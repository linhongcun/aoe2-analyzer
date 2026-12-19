/** 单位 PK 单兵与混编共用的轻量表现原语与状态钩子（不触碰域逻辑）。 */
import { useCallback, useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { formatComputeMs } from '../logic/duelTime';
import type { DuelResolvedOutcome } from '../logic/sim2dAdapter';

/** 2D 回放跳转回调函数句柄，消除单兵/群战/混编三处重复 ref/callback 样板。 */
export function useReplaySeek() {
  const seekRef = useRef<((t: number) => void) | undefined>(undefined);
  const onSeekReady = useCallback((seek: ((t: number) => void) | undefined) => {
    seekRef.current = seek;
  }, []);
  const seekTime = useCallback((t: number) => seekRef.current?.(t), []);
  return { onSeekReady, seekTime };
}

/** 确定性对局恢复默认种子后的无障碍焦点回收（单兵舞台与混编交互共用）。 */
export function useDeterministicSeedFocus({
  pendingRef,
  expectedSig,
  outcome,
  readySig,
  blocked = false,
}: {
  pendingRef: MutableRefObject<string | null>;
  expectedSig: string;
  outcome: DuelResolvedOutcome | null | undefined;
  readySig: string;
  blocked?: boolean;
}) {
  useEffect(() => {
    const pending = pendingRef.current;
    if (pending === null) return;
    if (pending !== expectedSig || blocked) {
      pendingRef.current = null;
      return;
    }
    if (!outcome) return;
    if (outcome.engineKind !== 'sim2d' || !outcome.sim2d) {
      pendingRef.current = null;
      return;
    }
    if (outcome.isCustomSeed || outcome.configSig !== readySig) return;
    pendingRef.current = null;
    if (outcome.sim2d.summary.stochasticRolls !== 0) return;
    const detEl = document.querySelector<HTMLElement>('#duel [data-t="replay-deterministic"]');
    if (!detEl) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || active === document.documentElement || detEl.contains(active)) {
      detEl.focus({ preventScroll: true });
    }
  }, [pendingRef, expectedSig, outcome, readySig, blocked]);

  useEffect(
    () => () => {
      pendingRef.current = null;
    },
    [pendingRef],
  );
}

/** 双方互换按钮（单兵与混编共用圆章视觉与无障碍标签）。 */
export function SwapSidesButton({
  variant,
  id,
  disabled = false,
  onClick,
}: {
  variant: 'duel' | 'mix';
  id?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      id={id}
      className={`${variant}-swap`}
      aria-label="互换 A、B 双方"
      disabled={disabled}
      aria-disabled={disabled || undefined}
      onClick={onClick}
    >
      <Icon name="arrow-left-right" />
      <span className={`${variant}-swap-short`} aria-hidden="true">
        互换
      </span>
      <span className={`${variant}-swap-long`} aria-hidden="true">
        互换 A / B 双方
      </span>
    </button>
  );
}

/** 通用整数步进三件套（单兵参数条与混编行数量共用）。 */
export function NumericStepper({
  wrapClass,
  btnClass,
  inputId,
  inputClass,
  value,
  min,
  max,
  decLabel,
  incLabel,
  inputAriaLabel,
  invalid,
  describedBy,
  onChange,
}: {
  wrapClass: string;
  btnClass?: string;
  inputId: string;
  inputClass: string;
  value: string;
  min: number;
  max: number;
  decLabel: string;
  incLabel: string;
  inputAriaLabel?: string;
  invalid?: boolean;
  describedBy?: string;
  onChange: (next: string) => void;
}) {
  const step = (delta: -1 | 1) => {
    const cur = /^-?\d+$/.test(value) ? Number(value) : min;
    onChange(String(Math.min(max, Math.max(min, cur + delta))));
  };
  return (
    <span className={wrapClass}>
      <button type="button" tabIndex={-1} className={btnClass} aria-label={decLabel} onClick={() => step(-1)}>
        −
      </button>
      <input
        id={inputId}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className={inputClass}
        value={value}
        aria-label={inputAriaLabel}
        aria-invalid={invalid ? 'true' : undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" tabIndex={-1} className={btnClass} aria-label={incLabel} onClick={() => step(1)}>
        +
      </button>
    </span>
  );
}

/** 诊断用本机计算耗时提示行（单兵/群战/混编共用）。 */
export function DuelComputeMsNote({ computeMs }: { computeMs: number | undefined }) {
  if (computeMs === undefined || !Number.isFinite(computeMs)) return null;
  return (
    <p className="duel-compute-ms" data-t="duel-compute-ms">
      本机计算耗时（毫秒） <span className="num nw">{formatComputeMs(computeMs)}</span>；此项只用于诊断，不属于对局战报。
    </p>
  );
}

/** 结果下部双栏壳（左伤害/战损分析，右环境/分享/预算上下文）。 */
export function DuelResultLower({ analysis, context }: { analysis: ReactNode; context: ReactNode }) {
  return (
    <div className="duel-result-lower">
      <div className="duel-result-analysis">{analysis}</div>
      <div className="duel-result-context">{context}</div>
    </div>
  );
}
