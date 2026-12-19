/** 攻城拆建筑页壳辅助块：预算分包错误边界、单一错误汇总与数量无效暂停卡。 */
import { Component, type ReactNode } from 'react';
import { SIEGE_BUDGET_MAX, SIEGE_BUDGET_MIN, SIEGE_MAX_COUNT } from '../../domain/siege';
import { Icon } from '../../shared/ui/Icon';

export class BudgetChunkBoundary extends Component<
  { retryKey: number; onRetry: () => void; children: ReactNode },
  { hasError: boolean; seenRetryKey: number }
> {
  state = { hasError: false, seenRetryKey: 0 };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: { retryKey: number }, state: { hasError: boolean; seenRetryKey: number }) {
    return props.retryKey !== state.seenRetryKey ? { hasError: false, seenRetryKey: props.retryKey } : null;
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="siege-panel sbg-section ds-card-lg siege-load-card" data-testid="sbg-load-error" role="alert">
          <h2>同预算换攻方加载失败</h2>
          <p className="siege-note">已保留当前条件。重新加载后再查看同预算方案，上方主计算不受影响。</p>
          <button type="button" className="siege-action-btn" onClick={this.props.onRetry}>
            <Icon name="refresh-cw" />
            <span>重新加载</span>
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}

export function SiegeErrorSummary({ isCountInvalid, isBudgetInvalid }: { isCountInvalid: boolean; isBudgetInvalid: boolean }) {
  if (!isCountInvalid && !isBudgetInvalid) return null;
  return (
    <div className="siege-error-summary" role="alert" data-testid="siege-error-summary">
      <div className="ds-row">
        <Icon name="triangle-alert" />
        <strong>输入有误，请修正后重新计算或分享</strong>
      </div>
      <div className="siege-error-lines ds-stack-xs">
        {isCountInvalid && <p>数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。</p>}
        {isBudgetInvalid && <p>预算须为 <span className="num nw">{SIEGE_BUDGET_MIN}–{SIEGE_BUDGET_MAX}</span> 的整数。可点快捷档恢复。</p>}
        <p className="siege-note">地址仅保留上次有效值，修正后再分享。</p>
      </div>
    </div>
  );
}

export function SiegeInvalidCard({ actionsSlot }: { actionsSlot: ReactNode }) {
  return (
    <section className="siege-invalid" data-testid="siege-invalid" aria-labelledby="siege-invalid-title">
      <h2 id="siege-invalid-title" className="calc-dock-target" tabIndex={-1}>
        <Icon name="triangle-alert" />
        <span>数量无效，主计算已暂停</span>
      </h2>
      <p>
        数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。可修改「数量」、点快捷数量
        <span className="nw">（<span className="num">1</span> / <span className="num">4</span> / <span className="num">6</span>）</span>
        ，或在下方同预算榜载入合法方案恢复。
      </p>
      {actionsSlot}
    </section>
  );
}
