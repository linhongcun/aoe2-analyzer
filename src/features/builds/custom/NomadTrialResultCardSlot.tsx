/** 标准游牧 1v1 首民试算卡懒加载与局部重试边界（绕过 React.lazy Rejected-Promise 缓存，issue 2629）。 */
import { createElement, lazy, Suspense, useState, type ComponentProps } from 'react';
import { LazyBoundary } from '../../../shared/ui/LazyBoundary';
import type { NomadTrialResultCard } from './NomadTrialResultCard';

export type NomadTrialResultCardSlotProps = ComponentProps<typeof NomadTrialResultCard>;

function createLazyCard() {
  return lazy(() => import('./NomadTrialResultCard').then((m) => ({ default: m.NomadTrialResultCard })));
}

export function NomadTrialResultCardSlot(props: NomadTrialResultCardSlotProps) {
  const [retryState, setRetryState] = useState(() => ({ attempt: 0, Component: createLazyCard() }));
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const handleRetry = () => setRetryState((prev) => ({ attempt: prev.attempt + 1, Component: createLazyCard() }));
  if (failedAttempt === retryState.attempt) {
    return (
      <div className="sbx-bf-load-error" role="alert" data-testid="nomad-card-load-error">
        <span>游牧试算结果面板加载失败。</span>
        <button type="button" data-testid="nomad-card-retry-btn" onClick={handleRetry}>
          重新加载
        </button>
      </div>
    );
  }
  return (
    <LazyBoundary key={retryState.attempt} onError={() => setFailedAttempt(retryState.attempt)}>
      <Suspense fallback={<p className="note" role="status">正在加载游牧试算结果…</p>}>
        {createElement(retryState.Component, props)}
      </Suspense>
    </LazyBoundary>
  );
}
