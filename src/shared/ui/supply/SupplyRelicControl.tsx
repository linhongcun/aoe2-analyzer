/** 零重依赖共享圣物与无神论供给控件（issue 2621）；宿主负责 useRelicIncomeData 与验证。 */
import type { ReactNode } from 'react';
import '../../styles/supply-controls.css';

const RELIC_QUICK = [0, 1, 2, 3] as const;

export interface SupplyRelicControlProps {
  readonly variant: 'compact' | 'full';
  readonly relics: number;
  readonly atheism: boolean;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly error?: string | null;
  /** 宿主已渲染唯一 role="alert"（如帝王圣物阻断态）时设 true，防止双重告警。 */
  readonly suppressRelicAlert?: boolean;
  readonly fromProductionSource?: boolean;
  readonly onChangeRelics: (next: number) => void;
  readonly onChangeAtheism: (next: boolean) => void;
  readonly onRetryRelic?: () => void;
  /** full 变体插槽：步进器、无神论下拉、速率徽标与提示。 */
  readonly headerSlot?: ReactNode;
  readonly controlsSlot?: ReactNode;
  readonly footerSlot?: ReactNode;
}

export function SupplyRelicControl({
  variant,
  relics,
  atheism,
  disabled = false,
  loading = false,
  error = null,
  suppressRelicAlert = false,
  fromProductionSource = false,
  onChangeRelics,
  onChangeAtheism,
  onRetryRelic,
  headerSlot,
  controlsSlot,
  footerSlot,
}: SupplyRelicControlProps) {
  if (variant === 'full') {
    return (
      <section className="supply-section ds-grid" aria-labelledby="supply-relic-title">
        {headerSlot}
        {controlsSlot}
        {footerSlot}
      </section>
    );
  }

  const showAth = relics > 0 || atheism;
  return (
    <div className="fm-supply-group">
      <span className="fm-supply-label">圣物</span>
      <div className="sc-relic-row">
        <div className="sc-seg" role="group" aria-label="圣物数量">
          {RELIC_QUICK.map((n) => (
            <button
              key={n}
              type="button"
              data-testid={`fm-steady-relics-${n}`}
              aria-pressed={relics === n}
              disabled={disabled}
              onClick={() => onChangeRelics(n)}
            >
              <span className="num nw">{n}</span>
            </button>
          ))}
        </div>
        {relics > 3 && (
          <span className="sc-chip is-extra nw" data-testid="fm-steady-relics-extra">
            {fromProductionSource ? `${relics} 件（来自持续生产）` : `${relics} 件`}
          </span>
        )}
      </div>
      {loading && (
        <p className="sc-status" aria-busy="true">
          正在加载圣物收益…
        </p>
      )}
      {error && (
        <div
          className="sc-status is-error"
          role={suppressRelicAlert ? undefined : relics > 0 ? 'alert' : 'status'}
        >
          <span>
            {suppressRelicAlert
              ? '圣物收益加载失败 · 暂不计算余军和变阵。'
              : `圣物收益加载失败。${relics > 0 ? '暂不计算余军和变阵。' : '当前 0 件圣物仍可独立计算。'}`}
          </span>
          <div className="sc-status-actions">
            {onRetryRelic && (
              <button type="button" className="sc-inline-btn" onClick={onRetryRelic}>
                重试
              </button>
            )}
            {relics > 0 && (
              <button type="button" className="sc-inline-btn" onClick={() => onChangeRelics(0)}>
                改用 0 件圣物
              </button>
            )}
          </div>
        </div>
      )}
      {showAth && (
        <label className="sc-check">
          <input
            type="checkbox"
            data-testid="fm-steady-ath"
            checked={atheism}
            disabled={disabled}
            onChange={(e) => onChangeAtheism(e.target.checked)}
          />
          <span>无神论{relics === 0 ? '（当前没有圣物收益。）' : ''}</span>
        </label>
      )}
    </div>
  );
}
