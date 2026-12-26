/** 沙盘结果页底「持续生产」次级交接区（issue 2620）。 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft } from './customBuildCodec';
import { resolveSandboxProductionHandoff } from './sandboxProductionHandoff';

export interface SandboxProductionHandoffProps {
  readonly ctx: { readonly core: Core; readonly trees: Trees };
  readonly draft: CustomBuildDraft;
  readonly blocked: boolean;
  readonly isDirty: boolean;
  readonly isSolving: boolean;
  readonly isMapSwitching: boolean;
  readonly previewInvalid: boolean;
  readonly solverError: boolean;
  readonly resultStatus: CustomBuildPlanResult['status'];
}

export function SandboxProductionHandoff(props: SandboxProductionHandoffProps) {
  const { ctx, draft, blocked, isDirty, isSolving, isMapSwitching, previewInvalid, solverError, resultStatus } = props;
  const state = useMemo(
    () =>
      resolveSandboxProductionHandoff({
        ctx,
        draft,
        blocked,
        isDirty,
        isSolving,
        isMapSwitching,
        previewInvalid,
        solverError,
        resultStatus,
      }),
    [ctx, draft, blocked, isDirty, isSolving, isMapSwitching, previewInvalid, solverError, resultStatus],
  );

  return (
    <section className="sbx-prod-handoff" aria-labelledby="sbx-prod-handoff-title" data-testid="sbx-prod-handoff">
      <div className="sbx-prod-handoff-copy">
        <h4 id="sbx-prod-handoff-title">
          <Icon name="factory" />
          <span>持续生产</span>
        </h4>
        <p>带入文明、目标时代、产民和产兵队列，以及当前可用的已选经济科技。</p>
        <p className="sbx-prod-handoff-note">按可调固定走距估算，不沿用地图走距、林线退格、自然食物、市场、骚扰和一次性建筑。不计住房与农田补种维护木耗。</p>
        {state.kind === 'ready' && state.usedFallbackTc && (
          <p className="sbx-prod-handoff-hint" data-testid="sbx-prod-handoff-fallback">
            未选生产队列，将按 <span className="num nw">1 座</span>城镇中心产民。
          </p>
        )}
        {state.kind === 'disabled' && (
          <p id="sbx-prod-handoff-reason" className="sbx-prod-handoff-reason" data-testid="sbx-prod-handoff-reason">
            {state.messageZh}
          </p>
        )}
      </div>
      <div className="sbx-prod-handoff-cta">
        {state.kind === 'ready' ? (
          <Link to={state.href} className="sbx-compare-btn" data-testid="sbx-prod-handoff-link">
            <span>送入持续生产</span>
            <Icon name="arrow-right" />
          </Link>
        ) : (
          <button
            type="button"
            className="sbx-compare-btn"
            disabled
            aria-describedby="sbx-prod-handoff-reason"
            data-testid="sbx-prod-handoff-btn"
          >
            <span>送入持续生产</span>
          </button>
        )}
      </div>
    </section>
  );
}
