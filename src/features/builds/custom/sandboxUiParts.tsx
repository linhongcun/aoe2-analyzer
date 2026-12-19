/** 沙盘自定义界面复用展示原语：四资源元数据、来源返回条、统一提示卡与过期横幅。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Res } from '../../../domain/buildSim';
import { Icon, type IconName } from '../../../shared/ui/Icon';

export const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
export const RES_ZH: Record<Res, string> = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' };
export const RES_SHORT: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };
export const RES_META: readonly { readonly key: Res; readonly zh: string; readonly short: string }[] = RES4.map((key) => ({
  key,
  zh: RES_ZH[key],
  short: RES_SHORT[key],
}));

export const fmtInt = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');
export const fmtSignedInt = (n: number) => {
  if (!Number.isFinite(n)) return '—';
  const r = Math.round(n);
  return r > 0 ? `+${r.toLocaleString('en-US')}` : r.toLocaleString('en-US');
};
export const fmtDemand = (n: number) => {
  if (Math.abs(n) < 0.004) return '0';
  const text = n.toFixed(2).replace(/0+$/u, '').replace(/\.$/u, '');
  return text === '-0' ? '0' : text;
};

export function SandboxOriginBanner({
  banner,
  href,
  testId,
  linkTestId,
  role,
}: {
  readonly banner: string | null;
  readonly href: string | null;
  readonly testId: string;
  readonly linkTestId?: string;
  readonly role?: 'status';
}) {
  if (!banner) return null;
  return (
    <div className="sbx-origin-bar" role={role} data-testid={testId}>
      <Icon name="git-branch" />
      <span>{banner}</span>
      {href && (
        <Link className="bo-map-model-link nw" data-testid={linkTestId} to={href}>
          返回原资料
          <Icon name="arrow-right" />
        </Link>
      )}
    </div>
  );
}

export function SandboxNoticeBox({
  tone,
  icon,
  role,
  testId,
  title,
  body,
  actions,
}: {
  readonly tone: 'bad' | 'warn' | 'info';
  readonly icon: IconName;
  readonly role?: 'alert' | 'status';
  readonly testId?: string;
  readonly title: ReactNode;
  readonly body: ReactNode;
  readonly actions?: ReactNode;
}) {
  return (
    <div className={`cbo-start-notice is-${tone}`} role={role} data-testid={testId}>
      <Icon name={icon} />
      <div className="cbo-start-notice-body">
        <strong>{title}</strong>
        <p>{body}</p>
        {actions && <div className="cbo-start-notice-actions">{actions}</div>}
      </div>
    </div>
  );
}

export function SandboxStaleBanner({
  title,
  body,
  bodyId,
  buttonLabel,
  disabled,
  ariaDescribedBy,
  onRegenerate,
}: {
  readonly title: string;
  readonly body: string;
  readonly bodyId: string;
  readonly buttonLabel: string;
  readonly disabled: boolean;
  readonly ariaDescribedBy?: string;
  readonly onRegenerate?: () => void;
}) {
  return (
    <div className="cbo-stale-banner" role="status" data-testid="cbo-stale-banner">
      <Icon name="clock" />
      <div className="cbo-stale-banner-content">
        <strong>{title}</strong>
        <p id={bodyId}>{body}</p>
      </div>
      <button
        type="button"
        className="cbo-stale-regenerate"
        data-testid="cbo-stale-regenerate"
        disabled={disabled}
        aria-describedby={ariaDescribedBy}
        onClick={onRegenerate}
      >
        <Icon name="refresh-cw" /> {buttonLabel}
      </button>
    </div>
  );
}
