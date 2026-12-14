import { Icon } from '../../../shared/ui/Icon';

/** 可信终局缺轨迹：保留摘要与战损，但绝不渲染静止伪回放。 */
export function DuelReplayMissing({ onRetry }: { readonly onRetry?: () => void }) {
  return (
    <section className="battle-replay br-fallback ds-card" aria-label="2D 战场回放" data-t="battle-replay">
      <div className="br-head ds-row-wrap-between">
        <div className="br-head-left ds-row-wrap">
          <h3 className="duel-replay-title">2D 战场回放</h3>
          <span className="br-phase is-warn ds-pill" data-t="replay-phase">
            <Icon name="triangle-alert" />
            回放不可用
          </span>
        </div>
      </div>
      <div className="br-fallback-box is-worker-error ds-subcard ds-text2-sm" role="status" data-t="replay-missing-track">
        <strong>本局回放不可用</strong>
        <p>已取得终局数据，未取得可播放的轨迹。上方终局摘要、双方战损与对应分享图仍按本局结果显示。</p>
        {onRetry && (
          <div className="br-fallback-actions">
            <button type="button" className="br-sub-btn ds-surface" data-t="replay-missing-retry" onClick={onRetry}>
              <Icon name="refresh-cw" />
              <span>重新推演</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
