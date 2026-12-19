import { useEffect, useRef, useState } from 'react';
import { formatProductionNumber as num } from '../../domain/formatTime';
import type { GatherRes } from '../../domain/realCost';
import { RES_ZH } from '../../domain/ratings';
import { Icon } from '../../shared/ui/Icon';
import type { RelicDataPhase, RelicReadinessState, RelicSurfaceState } from './productionSupplyCopy';
import { SUPPLY_PENDING_BADGE, SUPPLY_RELIC_RETRYING_LABEL, SUPPLY_RELIC_RETRY_LABEL, SUPPLY_RELIC_STATE_COPY } from './productionSupplyCopy';
import type { RelicIncomeLoadState } from '../../shared/hooks/useRelicIncomeData';
import type { RelicRetryOrigin } from './useRelicRetryFocus';

export interface RelicRetryHandlers {
  retryFrom: (origin: RelicRetryOrigin, element: HTMLElement | null) => void;
  noteRetryBlur: (origin: RelicRetryOrigin, element: HTMLElement | null) => void;
  noteRetryFocus: (origin: RelicRetryOrigin, element: HTMLElement | null) => void;
}

function isSurfaceState(state: RelicReadinessState): state is RelicSurfaceState {
  return state === 'pending' || state === 'loading' || state === 'retrying' || state === 'error';
}

export function RelicRetryButton({
  relic,
  origin,
  handlers,
  className,
  describedBy,
}: {
  relic: RelicIncomeLoadState;
  origin: RelicRetryOrigin;
  handlers: RelicRetryHandlers;
  className?: string;
  describedBy?: string;
}) {
  const busy = relic.loading;
  return (
    <button
      type="button"
      className={className ?? 'btn supply-relic-retry'}
      aria-disabled={busy || undefined}
      aria-describedby={describedBy}
      data-relic-retry={origin}
      onClick={(event) => {
        if (busy) {
          event.preventDefault();
          return;
        }
        handlers.retryFrom(origin, event.currentTarget);
      }}
      onBlur={(event) => handlers.noteRetryBlur(origin, event.currentTarget)}
      onFocus={(event) => handlers.noteRetryFocus(origin, event.currentTarget)}
    >
      <Icon name="refresh-cw" />
      {relic.status === 'retrying' ? SUPPLY_RELIC_RETRYING_LABEL : SUPPLY_RELIC_RETRY_LABEL}
    </button>
  );
}

/** 折叠按钮下方的圣物数据状态条；收起面板时仍保留状态与失败重试入口。 */
export function ProductionRelicPanelStatus({
  state,
  relic,
  handlers,
}: {
  state: RelicReadinessState;
  relic: RelicIncomeLoadState;
  handlers: RelicRetryHandlers;
}) {
  if (!isSurfaceState(state)) return null;
  const copy = SUPPLY_RELIC_STATE_COPY[state];
  const failed = state === 'error';
  const canRetry = failed || state === 'retrying';
  return (
    <div className={`supply-relic-status${failed ? ' is-error' : ''}`} id="production-supply-relic-status" data-testid="supply-relic-status">
      <span className="supply-relic-status-text">
        <Icon name={failed ? 'triangle-alert' : 'clock'} />
        <strong>{copy.strip}</strong>
      </span>
      {canRetry && (
        <RelicRetryButton
          relic={relic}
          origin="panel"
          handlers={handlers}
          className="btn supply-relic-retry is-panel"
          describedBy="production-supply-relic-status"
        />
      )}
    </div>
  );
}

export function ProductionRelicPendingCard({
  state,
  count,
  resources,
  relic,
  handlers,
}: {
  state: RelicSurfaceState;
  count: number;
  resources: readonly { key: GatherRes; spend: number }[];
  relic: RelicIncomeLoadState;
  handlers: RelicRetryHandlers;
}) {
  const copy = SUPPLY_RELIC_STATE_COPY[state];
  const failed = state === 'error';
  const canRetry = failed || state === 'retrying';
  const demand = resources.filter((resource) => resource.spend > 0);
  return (
    <>
      <section
        className={`supply-pending-card${failed ? ' is-error' : ''}`}
        aria-labelledby="supply-relic-pending-title"
        data-testid="supply-relic-pending"
        data-state={state}
      >
        <div className="supply-pending-main">
          <span className="supply-pending-icon">
            <Icon name={failed ? 'triangle-alert' : 'clock'} />
          </span>
          <div className="supply-pending-copy">
            <h3 id="supply-relic-pending-title">{copy.title}</h3>
            <p>{copy.body(count)}</p>
          </div>
        </div>
        {canRetry && (
          <RelicRetryButton
            relic={relic}
            origin="summary"
            handlers={handlers}
            className="btn supply-relic-retry is-summary"
            describedBy="supply-relic-pending-title"
          />
        )}
      </section>
      {demand.length > 0 && (
        <section className="supply-pending-demand" aria-labelledby="supply-pending-demand-title" data-testid="supply-pending-demand">
          <div className="supply-pending-demand-head">
            <h3 id="supply-pending-demand-title">生产毛需求</h3>
            <span>每游戏分钟</span>
          </div>
          <div className="supply-pending-demand-grid">
            {demand.map((resource) => (
              <div key={resource.key} className={`supply-pending-demand-item res-${resource.key.toLowerCase()}`}>
                <span>{RES_ZH[resource.key]}</span>
                <strong className="num nw">{num(resource.spend)}</strong>
              </div>
            ))}
          </div>
          <p>先合计每种资源的开销，再分别向上取整。每行建筑专用于该单位，不模拟同一建筑混排。</p>
        </section>
      )}
    </>
  );
}

/** 摘要有无障碍播报区域：初始为空，按状态变化更新一次，不直播复制反馈或原校验。 */
export function RelicLiveAnnouncement({ state, count, total }: { state: RelicReadinessState; count: number | null; total: number }) {
  const [message, setMessage] = useState('');
  const lastKeyRef = useRef('');
  let key = '';
  let next = '';
  if (count !== null && isSurfaceState(state)) {
    const copy = SUPPLY_RELIC_STATE_COPY[state];
    key = `${state}:${count}`;
    next = `${copy.title.replace(/…$/, '')}，${count} 件圣物尚未计入，暂不能分民。`;
    if (state === 'error') next += '可重新加载圣物数据。';
  } else if (count !== null && state === 'ready') {
    key = `ready:${count}:${total}`;
    next = `已计入 ${count} 件圣物，合计 ${num(total)} 人。`;
  }
  useEffect(() => {
    if (lastKeyRef.current === key) return;
    lastKeyRef.current = key;
    setMessage(next);
  }, [key, next]);
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="supply-relic-announcement">
      {message}
    </div>
  );
}

export { SUPPLY_PENDING_BADGE };
export type { RelicDataPhase };
