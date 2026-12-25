/** 混编模式结果状态锚点与战果区渲染（bPending 下隐藏未计算旧提示）。 */
import type { MutableRefObject, RefObject } from 'react';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { MixedFightResult } from '../../../domain/mixedFight';
import type { Unit } from '../../../domain/types';
import type { DuelRadarController } from '../hooks/useDuelRadar';
import type { UseSim2dBatchController, UseSim2dRunState } from '../hooks/useSim2dEngine';
import type { MixedSimMeta } from '../logic/mixedBuildingsSanitize';
import { nextRandomSeed, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { MixedResult } from './MixedResult';

type MixedBundle = { meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null;

export function MixedResultSection({
  bPending,
  shouldRun,
  legacy,
  stale,
  matchedBundle,
  fallbackError,
  resolvedBundle,
  runState,
  batch,
  radar,
  onRequestRadarScan,
  autoPlayNonce,
  input,
  raw,
  nonSeedRaw,
  seed,
  isReadyDeterministic,
  formatUnitLabel,
  bindResultEl,
  resultHeading,
  lastEditRef,
  pendingDetFocusRef,
  focusField,
  updateFriendlyFire,
  updateSeed,
  onShareResult,
}: {
  bPending: boolean;
  shouldRun: boolean;
  legacy: boolean;
  stale: boolean;
  matchedBundle: MixedBundle;
  fallbackError: Extract<MixedFightResult, { status: 'error' }> | null;
  resolvedBundle: MixedBundle;
  runState: UseSim2dRunState<MixedSimMeta>;
  batch: UseSim2dBatchController;
  radar?: DuelRadarController<unknown>;
  onRequestRadarScan?: () => void;
  autoPlayNonce?: number;
  input: MixedDuelInput;
  raw: string;
  nonSeedRaw: string;
  seed: number;
  isReadyDeterministic: boolean;
  formatUnitLabel: (unit: Unit) => string;
  bindResultEl: (el: HTMLElement | null) => void;
  resultHeading: RefObject<HTMLHeadingElement>;
  lastEditRef: MutableRefObject<{ side: 'a' | 'b'; id?: string } | null>;
  pendingDetFocusRef: MutableRefObject<string | null>;
  focusField: (id: string) => void;
  updateFriendlyFire: (nextOn: boolean) => void;
  updateSeed: (nextSeed: number | undefined) => void;
  onShareResult: () => void;
}) {
  return (
    <>
      <div className="mix-result-anchor" aria-live="polite" aria-atomic="true">
        {!shouldRun && !bPending && (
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
          autoPlayNonce={autoPlayNonce}
          onRetrySeed={() => {
            if (!isReadyDeterministic) updateSeed(nextRandomSeed(seed));
          }}
          onResetSeed={() => {
            if (isReadyDeterministic && nonSeedRaw !== raw) pendingDetFocusRef.current = nonSeedRaw;
            updateSeed(undefined);
          }}
          onRetrySim2d={runState.retry}
          batch={batch}
          radar={radar}
          onRequestRadarScan={onRequestRadarScan}
          formatUnitLabel={formatUnitLabel}
          resultElRef={bindResultEl}
          headingRef={resultHeading}
          onEdit={(capSide) => {
            if (capSide) {
              const buildingButton =
                (input[capSide].buildings?.length ?? 0) > 0
                  ? document.querySelector<HTMLElement>(`[data-t="mix-${capSide}-bldg-slot-0"] .mix-bldg-summary-btn`)
                  : null;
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
            const edit = lastEditRef.current;
            const target = edit?.id ? document.getElementById(edit.id) : null;
            if (target && edit?.id) focusField(edit.id);
            else if (edit?.id) focusField('duel-mode-mix');
            else focusField(`mix-${edit?.side ?? capSide ?? 'a'}-civ`);
          }}
          onShare={onShareResult}
        />
      )}
    </>
  );
}
