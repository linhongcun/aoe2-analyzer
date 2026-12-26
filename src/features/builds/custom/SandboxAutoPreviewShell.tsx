/** 沙盘默认自动预演冷载骨架与失败恢复壳（零规划器依赖，issue 2620）。 */
import { Icon } from '../../../shared/ui/Icon';

export interface SandboxAutoPreviewShellProps {
  readonly mode: 'loading' | 'error';
  readonly onCancelToManual: () => void;
  readonly onRetry?: () => void;
}

export function SandboxAutoPreviewShell({ mode, onCancelToManual, onRetry }: SandboxAutoPreviewShellProps) {
  if (mode === 'error') {
    return (
      <section className="sbx-auto-preview-error" role="alert" data-testid="sbx-auto-preview-error" data-sandbox-replay-state="error">
        <div className="sbx-auto-preview-error-head">
          <Icon name="circle-alert" />
          <div>
            <strong>默认预演失败</strong>
            <p>未能生成默认方案。请重试，或手动选择条件。</p>
          </div>
        </div>
        <div className="sbx-auto-preview-actions">
          {onRetry && (
            <button type="button" className="sbx-auto-preview-btn is-primary" data-testid="sbx-auto-preview-retry-btn" onClick={onRetry}>
              <Icon name="refresh-cw" />
              <span>重试默认预演</span>
            </button>
          )}
          <button type="button" className="sbx-auto-preview-btn" data-testid="sbx-auto-preview-manual-btn" onClick={onCancelToManual}>
            改为手动配置
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="sbx-auto-preview-shell" data-testid="sbx-auto-preview-shell" data-sandbox-replay-state="solving">
      <div className="sbx-auto-preview-head">
        <div className="sbx-auto-preview-copy">
          <p className="sbx-auto-preview-status" role="status" aria-live="polite">
            正在预演默认方案…
          </p>
          <p className="sbx-auto-preview-sub">通用文明 · 通用陆图 · 标准开局城堡</p>
        </div>
        <button type="button" className="sbx-auto-preview-btn" data-testid="sbx-auto-preview-manual-btn" onClick={onCancelToManual}>
          改为手动配置
        </button>
      </div>
      <section className="sbx-auto-preview-busy" aria-busy="true" aria-label="默认方案预演骨架" aria-hidden="true">
        <div className="sbx-auto-preview-kpis">
          <div className="sbx-auto-preview-kpi" />
          <div className="sbx-auto-preview-kpi" />
          <div className="sbx-auto-preview-kpi" />
          <div className="sbx-auto-preview-kpi" />
        </div>
        <div className="sbx-auto-preview-chart" />
      </section>
    </div>
  );
}
