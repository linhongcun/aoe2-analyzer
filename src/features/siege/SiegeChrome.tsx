/** 攻城拆建筑页壳辅助块：加载与重试、预算分包错误边界、单一错误汇总、数量无效暂停卡与页脚模型说明。 */
import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SIEGE_BUDGET_MAX, SIEGE_BUDGET_MIN, SIEGE_MAX_COUNT } from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolFooter } from '../../shared/ui/ToolShell';

export class BudgetChunkBoundary extends Component<
  { retryKey: number; onRetry: () => void; children: ReactNode },
  { hasError: boolean; seenRetryKey: number }
> {
  state = { hasError: false, seenRetryKey: 0 };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: { retryKey: number }, state: { hasError: boolean; seenRetryKey: number }) {
    if (props.retryKey !== state.seenRetryKey) {
      return { hasError: false, seenRetryKey: props.retryKey };
    }
    return null;
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="siege-panel sbg-section ds-panel siege-load-card" data-testid="sbg-load-error" role="alert">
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

export function SiegeLoadingShell({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  return (
    <section className="pane siege-page" data-testid="siege-page">
      <ToolPageHeader kicker="SIEGE CALCULATOR" title="攻城拆建筑" description="按轮次估算拆除用时，换建筑或训练预算再对照。" />
      {error ? (
        <section className="siege-panel ds-panel siege-load-card" data-testid="siege-load-error" role="alert">
          <h2>计算资料加载失败</h2>
          <p className="siege-note">已保留当前条件。重新加载后再计算和分享。</p>
          <button type="button" className="siege-action-btn" onClick={onRetry}>
            <Icon name="refresh-cw" />
            <span>重新加载</span>
          </button>
        </section>
      ) : (
        <section className="siege-panel ds-panel siege-load-card" data-testid="siege-loading" aria-busy="true">
          <p className="ds-row">
            <Icon name="clock" />
            <span>正在加载计算资料</span>
          </p>
        </section>
      )}
    </section>
  );
}

export function SiegeErrorSummary({ isCountInvalid, isBudgetInvalid }: { isCountInvalid: boolean; isBudgetInvalid: boolean }) {
  if (!isCountInvalid && !isBudgetInvalid) return null;
  return (
    <div className="siege-error-summary" role="alert" data-testid="siege-error-summary">
      <div className="ds-row">
        <Icon name="triangle-alert" />
        <strong>输入有误，请修正后重新计算或分享</strong>
      </div>
      <div className="siege-error-lines">
        {isCountInvalid && (
          <p>
            数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。
          </p>
        )}
        {isBudgetInvalid && (
          <p>
            预算须为 <span className="num nw">{SIEGE_BUDGET_MIN}–{SIEGE_BUDGET_MAX}</span> 的整数。可点快捷档恢复。
          </p>
        )}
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
        <span className="nw">
          （<span className="num">1</span> / <span className="num">4</span> / <span className="num">6</span>）
        </span>
        ，或在下方同预算榜载入合法方案恢复。
      </p>
      {actionsSlot}
    </section>
  );
}

export function SiegePageFooter({ u, b }: { u: Unit; b: Building }) {
  return (
    <ToolFooter
      related={{
        label: '相关入口',
        links: [
          { to: `/unit/${u.id}`, label: `查看${u.zh}详情` },
          { to: `/building/${b.id}`, label: `查看${b.zh}详情` },
          { to: '/garrison-healing', label: '驻军回血（默认条件）' },
        ],
      }}
    >
      <details className="siege-model-details" data-testid="siege-model-details">
        <summary>模型说明</summary>
        <p>
          固定数据版本：DE Update {__DATA_SOURCES__.patch.build}。按理想射击间隔与完整命中逐轮求解，首轮在 t = 0 发生，游戏秒 = (轮数 − 1) × 间隔，现实秒按标准 1.7 倍速换算。
        </p>
        <p>不含行军走位、打包或展开切换、攻击前摇、弹道飞行时间、村民维修与敌方反击。可驻军的防御建筑和港口均按未驻军计算，分享链接不含驻军信息。</p>
        <p>
          <Link className="ulink" to="/about-data">
            查看本站数据来源
          </Link>
        </p>
      </details>
    </ToolFooter>
  );
}
