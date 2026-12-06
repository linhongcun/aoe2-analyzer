/**
 * 沙盘四类触发入口共用的「送入单位 PK」按钮（issue 1959）。
 */
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { Icon } from '../../../shared/ui/Icon';

export interface SandboxDuelLaunchButtonProps {
  readonly testId: string;
  readonly variant?: 'slot' | 'secondary' | 'action';
  readonly disabled?: boolean;
  readonly sec?: number;
  readonly label?: string;
  readonly labelPrefix?: string;
  readonly labelSuffix?: string;
  readonly ariaDescribedBy?: string;
  readonly onOpen: (el: HTMLButtonElement) => void;
}

export function SandboxDuelLaunchButton({
  testId,
  variant = 'slot',
  disabled = false,
  sec,
  label,
  labelPrefix = '将',
  labelSuffix = '部队送入单位 PK',
  ariaDescribedBy,
  onOpen,
}: SandboxDuelLaunchButtonProps) {
  const cls = variant === 'secondary' ? 'sbx-link-btn sde-launch-secondary' : variant === 'action' ? 'sde-launch-action' : 'sde-launch-slot';
  return (
    <button type="button" className={cls} disabled={disabled} aria-describedby={ariaDescribedBy} data-testid={testId} onClick={(e) => onOpen(e.currentTarget)}>
      <Icon name="swords" />
      <span>
        {label ?? (
          <>
            {labelPrefix} <span className="num nw">{formatSandboxClock(sec ?? 0)}</span> {labelSuffix}
          </>
        )}
      </span>
    </button>
  );
}
