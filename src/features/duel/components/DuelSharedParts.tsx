/** 单位 PK 单兵与混编共用的轻量表现原语与状态钩子（不触碰域逻辑）。 */
import { useCallback, useRef } from 'react';
import type { DuelCapPatch } from '../../../domain/duelCapCompare';
import { useEffect, type MutableRefObject, type ReactNode } from 'react';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { formatGameSeconds } from '../logic/duelTime';
import type { MixedSideEntityCounts } from '../logic/mixedBuildings';
import type { ReplaySeekHandler } from '../logic/replayReview';
import type { DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { BattleReplay } from './BattleReplay';
import { DuelReplayMissing } from './DuelReplayMissing';

export function useReplaySeek() {
  const seekRef = useRef<ReplaySeekHandler | undefined>(undefined);
  const onSeekReady = useCallback((seek: ReplaySeekHandler | undefined) => { seekRef.current = seek; }, []);
  const seekTime = useCallback<ReplaySeekHandler>((t, options) => seekRef.current?.(t, options), []);
  return { onSeekReady, seekTime };
}

export function useDeterministicSeedFocus({
  pendingRef, expectedSig, outcome, readySig, blocked = false,
}: {
  pendingRef: MutableRefObject<string | null>; expectedSig: string; outcome: DuelResolvedOutcome | null | undefined; readySig: string; blocked?: boolean;
}) {
  useEffect(() => {
    const pending = pendingRef.current;
    if (pending === null) return;
    if (pending !== expectedSig || blocked) { pendingRef.current = null; return; }
    if (!outcome) return;
    if (outcome.engineKind !== 'sim2d' || !outcome.sim2d) { pendingRef.current = null; return; }
    if (outcome.isCustomSeed || outcome.configSig !== readySig) return;
    pendingRef.current = null;
    if (outcome.sim2d.summary.stochasticRolls !== 0) return;
    const detEl = document.querySelector<HTMLElement>('#duel [data-t="replay-deterministic"]');
    if (!detEl) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || active === document.documentElement || detEl.contains(active)) detEl.focus({ preventScroll: true });
  }, [pendingRef, expectedSig, outcome, readySig, blocked]);
  useEffect(() => () => { pendingRef.current = null; }, [pendingRef]);
}

export function SwapSidesButton({ variant, id, disabled = false, onClick }: { variant: 'duel' | 'mix'; id?: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" id={id} className={`${variant}-swap`} aria-label="互换 A、B 双方" disabled={disabled} aria-disabled={disabled || undefined} onClick={onClick}>
      <Icon name="arrow-left-right" />
      <span className={`${variant}-swap-short`} aria-hidden="true">互换</span>
      <span className={`${variant}-swap-long`} aria-hidden="true">互换 A / B 双方</span>
    </button>
  );
}

export function NumericStepper({
  wrapClass, btnClass, inputId, inputClass, value, min, max, decLabel, incLabel, inputAriaLabel, invalid, disabled, describedBy, onChange,
}: {
  wrapClass: string; btnClass?: string; inputId: string; inputClass: string; value: string; min: number; max: number;
  decLabel: string; incLabel: string; inputAriaLabel?: string; invalid?: boolean; disabled?: boolean; describedBy?: string; onChange: (next: string) => void;
}) {
  const committedRef = useRef<string | null>(null);
  const parsed = /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : null;
  const decDisabled = disabled || (parsed !== null && parsed <= min);
  const incDisabled = disabled || (parsed !== null && parsed >= max);
  const step = (delta: -1 | 1) => {
    if (disabled || (delta < 0 && decDisabled) || (delta > 0 && incDisabled)) return;
    const base = parsed ?? min;
    const next = delta < 0 && base > max ? max : Math.min(max, Math.max(min, base + delta));
    onChange(String(next));
  };
  return (
    <span className={wrapClass}>
      <button type="button" tabIndex={-1} className={btnClass} aria-label={decLabel} disabled={decDisabled} onClick={() => step(-1)}>−</button>
      <input
        id={inputId} type="text" inputMode="numeric" autoComplete="off" className={inputClass} value={value}
        disabled={disabled} readOnly={disabled}
        aria-label={inputAriaLabel} aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}
        onFocus={() => { committedRef.current = value; }}
        onBlur={() => { committedRef.current = null; }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Escape' && committedRef.current !== null) {
            e.preventDefault();
            onChange(committedRef.current);
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            step(e.key === 'ArrowUp' ? 1 : -1);
          }
        }}
        onChange={(e) => { if (!disabled) onChange(e.target.value); }}
      />
      <button type="button" tabIndex={-1} className={btnClass} aria-label={incLabel} disabled={incDisabled} onClick={() => step(1)}>+</button>
    </span>
  );
}

export function DuelResultLower({
  analysis,
  between,
  context,
  contextTitle = '本局条件与分享',
}: {
  analysis: ReactNode;
  between?: ReactNode;
  context: ReactNode;
  contextTitle?: string;
}) {
  return (
    <>
      <div className="duel-result-analysis">{analysis}</div>
      {between}
      <section className="duel-result-context" aria-label={contextTitle}>
        <h3 className="duel-context-title">{contextTitle}</h3>
        {context}
      </section>
    </>
  );
}

/** 2D 关键时刻药丸（首次开火 / 近战接敌，供群战与混编共用）。 */
export function DuelKeyTimePills({ firstFireAt, meleeContactAt, extra }: { firstFireAt: number | null; meleeContactAt: number | null; extra?: ReactNode }) {
  return (
    <>
      {firstFireAt !== null && <span>首次开火 <span className="num nw">{formatGameSeconds(firstFireAt)}</span> 秒</span>}
      {meleeContactAt !== null && <span>近战接敌 <span className="num nw">{formatGameSeconds(meleeContactAt)}</span> 秒</span>}
      {extra}
    </>
  );
}

/** 统一回放舞台 / 缺失占位 / 超限与异常回落槽（单兵 1v1、群战、混编三方共用）。 */
export function DuelReplaySlot({
  outcome, unitById, envView, friendlyFireOnAllies, hasModeledSplash, hasConfiguredBuildings, budgetMode,
  showPendingOverlay, autoPlayNonce, onRetrySeed, onResetSeed, onRetrySim2d, batch, onSeekReady, onEditConfig, editLabel,
  capCompare, onApplyCapPatch, mixed, mixedEntityCounts,
}: {
  outcome: DuelResolvedOutcome;
  unitById: Record<number, Unit>;
  envView?: DuelBattleEnvView;
  friendlyFireOnAllies?: boolean;
  hasModeledSplash?: boolean;
  hasConfiguredBuildings?: boolean;
  budgetMode?: 'r' | 'w' | 't';
  showPendingOverlay?: boolean;
  autoPlayNonce?: number;
  onRetrySeed?: () => void;
  onResetSeed?: () => void;
  onRetrySim2d?: () => void;
  batch?: UseSim2dBatchController;
  onSeekReady?: (seek: ReplaySeekHandler | undefined) => void;
  onEditConfig?: () => void;
  editLabel?: string;
  capCompare?: DuelResolvedOutcome['capCompare'];
  onApplyCapPatch?: (patch: DuelCapPatch) => void;
  mixed?: boolean;
  mixedEntityCounts?: { a?: MixedSideEntityCounts; b?: MixedSideEntityCounts };
}) {
  if (outcome.sim2d) {
    return outcome.sim2d.viewModel ? (
      <BattleReplay
        vm={outcome.sim2d.viewModel} activeSig={outcome.configSig} unitById={unitById} seed={outcome.seed} isCustomSeed={outcome.isCustomSeed}
        friendlyFireOnAllies={friendlyFireOnAllies} hasModeledSplash={hasModeledSplash} budgetMode={budgetMode}
        showPendingOverlay={showPendingOverlay} autoPlayNonce={autoPlayNonce} onRetrySeed={onRetrySeed} onResetSeed={onResetSeed} batch={batch} onSeekReady={onSeekReady}
      />
    ) : (
      <DuelReplayMissing onRetry={onRetrySim2d} />
    );
  }
  return outcome.fallbackNotice ? (
    <BattleReplay
      fallback={outcome.fallbackNotice} envView={envView} hasConfiguredBuildings={hasConfiguredBuildings}
      onRetry={onRetrySim2d} onEditConfig={onEditConfig} editLabel={editLabel}
      capCompare={capCompare} capResetKey={capCompare ? outcome.configSig : undefined} onApplyCapPatch={onApplyCapPatch}
      mixed={mixed} mixedEntityCounts={mixedEntityCounts}
    />
  ) : null;
}
