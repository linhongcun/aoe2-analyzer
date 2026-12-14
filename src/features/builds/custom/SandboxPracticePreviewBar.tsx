import { useState, type ReactNode } from 'react';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { Icon } from '../../../shared/ui/Icon';

export function SandboxPracticePreviewBar({
  currentSec,
  activeStepLabel,
  player,
}: {
  readonly currentSec: number;
  readonly activeStepLabel: string | null;
  readonly player: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sbx-practice-previewbar" data-testid="sbx-practice-previewbar">
      <button
        type="button"
        className="sbx-practice-preview-toggle"
        aria-expanded={open}
        aria-controls="sbx-practice-preview-player"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="eye" />
        <span>方案预览</span>
        <span>预览时间 <span className="num nw">{formatSandboxClock(currentSec)}</span></span>
        {activeStepLabel ? <span className="sbx-practice-preview-step">预览任务{activeStepLabel}</span> : null}
        <span className="sbx-practice-preview-action">{open ? '收起预览' : '预览控制'}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      {open ? (
        <div id="sbx-practice-preview-player" className="sbx-practice-preview-player">
          {player}
        </div>
      ) : null}
    </div>
  );
}
