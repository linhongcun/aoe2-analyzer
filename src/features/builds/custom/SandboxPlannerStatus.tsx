import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';

export function SandboxPlannerStatus({
  invalidHorizon,
  notices,
  solveError,
  isTrial,
  isBfTierRetry = false,
  requestedTier = 'typical',
  isSolving,
  statusMessage,
  onRetry,
  onEdit,
}: {
  readonly invalidHorizon: boolean;
  readonly notices: readonly string[];
  readonly solveError: string | null;
  readonly isTrial: boolean;
  readonly isBfTierRetry?: boolean;
  readonly requestedTier?: DistanceTier;
  readonly isSolving: boolean;
  readonly statusMessage: string | null;
  readonly onRetry: () => void;
  readonly onEdit: () => void;
}) {
  const tierName = BUILD_MAP_TIER_LABELS[requestedTier];
  return (
    <>
      {invalidHorizon && !solveError && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-horizon-alert">
          <Icon name="circle-alert" />
          <div>
            <strong>观察终点有误</strong>
            <p>请填写 12–30 分钟，帝王时代可至 35 分钟。仅可分享与当前配置一致的可行方案。</p>
          </div>
        </div>
      )}
      {notices.length > 0 && (
        <div className="cbo-banner is-link ds-row" role="status" data-testid="cbo-decode-notices">
          <Icon name="info" />
          <span>分享链接已自动容错修正：{notices.map((x) => x.replace(/[。；;]+$/u, '')).join('；')}。</span>
        </div>
      )}
      {solveError && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-solve-error">
          <Icon name="triangle-alert" />
          <div>
            <strong>{isBfTierRetry ? `${tierName}档试算失败` : isTrial ? '试算失败' : '方案生成失败'}</strong>
            <p className="note">{isBfTierRetry ? `${tierName}档试算失败，请重试或修改配置。` : solveError}</p>
            <div className="cbo-banner-actions ds-row-wrap">
              <button type="button" onClick={onRetry} disabled={isSolving}>
                {isBfTierRetry ? '重新试算' : '重试'}
              </button>
              <button type="button" id="cbo-solve-error-edit" onClick={onEdit}>
                {isBfTierRetry ? '修改配置' : '返回修改'}
              </button>
            </div>
          </div>
        </div>
      )}
      {statusMessage && (
        <p className="cbo-status-line ds-tone-link" role="status">
          {statusMessage}
        </p>
      )}
    </>
  );
}

export function SandboxEditReturnBar({
  isStale,
  isSolving,
  invalid,
  onReturn,
  onRegenerate,
}: {
  readonly isStale: boolean;
  readonly isSolving: boolean;
  readonly invalid: boolean;
  readonly onReturn: () => void;
  readonly onRegenerate: () => void;
}) {
  return (
    <div className={`sbx-edit-return-bar${isStale ? ' is-stale' : ''}`} data-testid="sbx-edit-return-bar">
      <div className="sbx-edit-return-copy">
        <Icon name={isStale ? 'clock' : 'check'} />
        <span>{isStale ? '条件已变更，旧结果已过期。刷新会还原链接中的方案。' : '配置已保留，未改动可直接返回原方案阅读位置。'}</span>
      </div>
      <div className="sbx-edit-return-actions">
        <button type="button" data-testid="sbx-return-plan-btn" onClick={onReturn}>
          {isStale ? '查看旧方案' : '返回方案'}
        </button>
        {isStale && (
          <button type="button" className="is-primary" data-testid="sbx-edit-regenerate-btn" disabled={invalid || isSolving} onClick={onRegenerate}>
            <Icon name="refresh-cw" /> {isSolving ? '正在实算…' : '重新生成方案'}
          </button>
        )}
      </div>
    </div>
  );
}
