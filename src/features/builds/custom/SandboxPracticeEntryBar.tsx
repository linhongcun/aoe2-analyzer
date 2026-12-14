import type { SandboxPracticeSessionState } from '../../../domain/sandboxPracticeContract';
import { Icon } from '../../../shared/ui/Icon';

export function SandboxPracticeEntryBar({
  state,
  onStart,
  onModifyGoal,
  onRegenerate,
}: {
  readonly state: SandboxPracticeSessionState;
  readonly onStart: (trigger: HTMLElement | null) => void;
  readonly onModifyGoal: () => void;
  readonly onRegenerate: () => void;
}) {
  if (state.panelOpen) return null;
  if (state.eligibility.kind === 'no_confirmable_steps') {
    return (
      <section className="sbx-practice-entry is-blocked" data-testid="sbx-practice-entry" aria-label="计时跟练不可用">
        <div>
          <p>这份方案没有可确认的步骤。请修改目标后重新生成。</p>
        </div>
        <button type="button" onClick={onModifyGoal}>
          修改目标
        </button>
      </section>
    );
  }
  if (state.eligibility.kind === 'steps_unverifiable') {
    return (
      <section className="sbx-practice-entry is-blocked" data-testid="sbx-practice-entry" aria-label="计时跟练不可用">
        <div>
          <p>步骤顺序无法核对，请重新生成方案。</p>
        </div>
        <button type="button" onClick={onRegenerate}>
          重新生成方案
        </button>
      </section>
    );
  }
  if (state.eligibility.kind !== 'eligible') return null;
  return (
    <section className="sbx-practice-entry" data-testid="sbx-practice-entry" aria-label="可选计时跟练">
      <div>
        <Icon name="clock" />
        <p>手动计时，不连接游戏。进度仅保留在本页，刷新或离开即清空。</p>
      </div>
      <button type="button" className="is-primary" data-testid="sbx-practice-start" onClick={(event) => onStart(event.currentTarget)}>
        <Icon name="play" /> 开始跟练
      </button>
    </section>
  );
}
