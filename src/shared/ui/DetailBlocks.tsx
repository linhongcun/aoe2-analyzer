import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { formatHp } from '../../domain/hpFormat';
import { DATA_SOURCES } from '../utils/dataInfo';
import { Icon } from './Icon';
import { StatIcon } from './art';

export interface DetailStat {
  key: string;
  label: string;
  value: ReactNode;
  icon?: string;
  accent?: boolean;
  change?: number;
  lowerIsBetter?: boolean;
  note?: ReactNode;
  /** 评分只作辅助图形；数值始终以文字呈现。 */
  score?: number;
}

export function StatTiles({ stats, label = '关键属性' }: { stats: DetailStat[]; label?: string }) {
  if (!stats.length) return null;
  return (
    <section className="detail-stats-region" aria-label={label}>
      <dl className="detail-stats">
        {stats.map((s) => (
          <div key={s.key} className={`detail-stat${s.accent ? ' is-key' : ''}`} data-stat={s.key}>
            <dt>
              {s.icon && <StatIcon k={s.icon} t={s.label} />}
              {s.label}
            </dt>
            <dd>
              <span className="detail-stat-value" data-t="stat-value">
                {s.value}
              </span>
              {s.change != null && s.change !== 0 && (
                <span
                  className={`detail-stat-change ${(s.lowerIsBetter ? s.change < 0 : s.change > 0) ? 'g' : 'r'}`}
                  data-t="stat-delta"
                  aria-label={`相对普通版变化 ${s.change > 0 ? '+' : ''}${s.key === 'hp' ? formatHp(s.change) : s.change}`}
                >
                  {s.change > 0 ? '+' : ''}
                  {s.key === 'hp' ? formatHp(s.change) : Math.round(s.change * 100) / 100}
                </span>
              )}
            </dd>
            {s.score != null && (
              <dd className="detail-score-track" aria-hidden="true" style={{ display: 'block', marginTop: 12 }}>
                <span style={{ width: `${Math.max(0, Math.min(10, s.score)) * 10}%` }} />
              </dd>
            )}
            {s.note && (
              <dd className="detail-stat-note" style={{ display: 'block' }}>
                {s.note}
              </dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}

export function DetailSection({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`detail-section ${className}`} aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function DetailSource({ note = '基础数值，未含文明加成与科技' }: { note?: string | null }) {
  return (
    <p className="detail-source note">
      来源：aoe2techtree{DATA_SOURCES.patch ? ` · DE ${DATA_SOURCES.patch.build}` : ''}
      {note ? ` · ${note}` : ''} · <Link to="/about-data">数据说明</Link>
    </p>
  );
}

export function CopyPageLink({
  variant = 'default',
  label = '复制链接',
  copiedLabel = '链接已复制',
  fallbackMessage,
  fallbackInputLabel = '请复制页面链接',
  className,
  syncLabelWithVisibleText = false,
  searchOverride,
  disabled = false,
  resetKey,
}: {
  variant?: 'default' | 'icon';
  label?: string;
  copiedLabel?: string;
  fallbackMessage?: string;
  fallbackInputLabel?: string;
  className?: string;
  syncLabelWithVisibleText?: boolean;
  searchOverride?: string;
  disabled?: boolean;
  resetKey?: string;
} = {}) {
  const loc = useLocation();
  const effectiveSearch = searchOverride !== undefined ? searchOverride : loc.search;
  const activeKey = resetKey ?? `${loc.pathname}|${effectiveSearch}`;
  const [state, setState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [observedKey, setObservedKey] = useState(activeKey);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const fallbackInputRef = useRef<HTMLInputElement>(null);
  if (observedKey !== activeKey) {
    setObservedKey(activeKey);
    if (state !== 'idle') setState('idle');
    if (fallbackUrl !== '') setFallbackUrl('');
  }
  const isIcon = variant === 'icon';
  useEffect(() => {
    clearTimeout(timer.current);
  }, [activeKey]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (state !== 'fallback' || isIcon) return;
    const input = fallbackInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [state, fallbackUrl, isIcon]);
  const copy = async () => {
    if (disabled) return;
    clearTimeout(timer.current);
    let url = window.location.href;
    try {
      const { sharePageUrl } = await import('../../domain/sharePage');
      const searchPart = effectiveSearch ? (effectiveSearch.startsWith('?') ? effectiveSearch : `?${effectiveSearch}`) : '';
      url = sharePageUrl(loc.pathname, searchPart, document.baseURI);
      await navigator.clipboard.writeText(url);
      setState('copied');
      timer.current = setTimeout(() => setState('idle'), 2000);
    } catch {
      setFallbackUrl(url);
      setState('fallback');
    }
  };
  return (
    <div className={`${isIcon ? 'detail-copy is-icon-only' : 'detail-copy'}${className ? ` ${className}` : ''}`}>
      <button
        type="button"
        className={isIcon ? (state === 'copied' ? 'detail-copy-button is-icon-only is-copied' : 'detail-copy-button is-icon-only') : 'detail-copy-button'}
        aria-label={!isIcon && syncLabelWithVisibleText && state === 'copied' ? copiedLabel : label}
        title={isIcon ? label : undefined}
        disabled={disabled}
        onClick={copy}
      >
        <Icon name={state === 'copied' ? 'check' : 'copy'} />
        {isIcon ? (
          <span className="detail-copy-sr" role="status">
            {state === 'copied' ? copiedLabel : ''}
          </span>
        ) : (
          <span role="status">{state === 'copied' ? copiedLabel : label}</span>
        )}
      </button>
      {isIcon && state === 'idle' && (
        <span className="detail-copy-tip" aria-hidden="true">
          复制链接
        </span>
      )}
      {isIcon && state === 'copied' && (
        <span className="detail-copy-toast" aria-hidden="true">
          <Icon name="check" />
          <span>{copiedLabel}</span>
        </span>
      )}
      {state === 'fallback' && (
        <div className="detail-copy-fallback" role="status">
          {fallbackMessage && <p className="detail-copy-fallback-note">{fallbackMessage}</p>}
          <label>
            {fallbackInputLabel}
            <input ref={fallbackInputRef} readOnly value={fallbackUrl} onFocus={(e) => e.currentTarget.select()} onClick={(e) => e.currentTarget.select()} />
          </label>
        </div>
      )}
    </div>
  );
}
