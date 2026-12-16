import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import { SandboxDuelLaunchButton } from './SandboxDuelLaunchButton';

export function sandboxExportBlocked(input: {
  readonly isDirty: boolean;
  readonly previewInvalid: boolean;
  readonly solverError: boolean;
  readonly resultStatus: CustomBuildPlanResult['status'];
  readonly isSolving: boolean;
}): boolean {
  return input.isDirty || input.previewInvalid || input.solverError || input.resultStatus !== 'feasible' || input.isSolving;
}

export function sandboxResultDuelDisabled(blocked: boolean, hasTimeline: boolean): boolean {
  return blocked || !hasTimeline;
}

export interface SandboxResultActionsProps {
  readonly isBfTrial: boolean;
  readonly blocked: boolean;
  readonly hasTimeline: boolean;
  readonly shareCopied: boolean;
  readonly shareDescribed: string | undefined;
  readonly shareStatus: string;
  readonly shareStatusProps: Record<string, unknown>;
  readonly shareManualLink: string | null;
  readonly onEdit: () => void;
  readonly onCopy: () => void;
  readonly onOpenDuelCurrent: (el: HTMLElement | null) => void;
}

export function SandboxResultActions({
  isBfTrial,
  blocked,
  hasTimeline,
  shareCopied,
  shareDescribed,
  shareStatus,
  shareStatusProps,
  shareManualLink,
  onEdit,
  onCopy,
  onOpenDuelCurrent,
}: SandboxResultActionsProps) {
  return (
    <section className={`sbx-result-actions${isBfTrial ? ' is-bf' : ''}`} role="group" aria-label="方案操作" data-testid="sbx-result-actions">
      <div className="sbx-result-actions-row">
        <button type="button" className="sbx-tail-edit" data-testid="sbx-tail-edit" onClick={onEdit}>
          <Icon name="filter" />
          <span>修改配置</span>
        </button>
        <button type="button" className="sbx-tail-copy" data-testid="sbx-tail-copy" disabled={blocked} aria-describedby={shareDescribed} onClick={onCopy}>
          <Icon name={shareCopied ? 'check' : 'copy'} />
          <span>{shareCopied ? '已复制' : isBfTrial ? '复制试算链接' : '复制链接'}</span>
        </button>
        {!isBfTrial && (
          <SandboxDuelLaunchButton
            testId="sbx-tail-duel"
            variant="action"
            label="送入单位 PK"
            disabled={sandboxResultDuelDisabled(blocked, hasTimeline)}
            ariaDescribedBy={shareDescribed}
            onOpen={onOpenDuelCurrent}
          />
        )}
      </div>
      {shareStatus && (
        <p {...shareStatusProps} className="cbo-share-status sbx-share-inline-status">
          {shareStatus}
        </p>
      )}
      {shareManualLink && (
        <textarea className="sbx-share-manual" aria-label="手动复制开局链接" readOnly value={shareManualLink} onFocus={(e) => e.currentTarget.select()} />
      )}
    </section>
  );
}
