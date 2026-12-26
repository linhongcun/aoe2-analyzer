/** 黑森林 1v1 试算面板懒加载与局部重试边界（绕过 React.lazy Rejected-Promise 缓存，issue 2629）。 */
import { createElement, lazy, Suspense, useState, type ComponentProps } from 'react';
import { LazyBoundary } from '../../../shared/ui/LazyBoundary';
import type { BlackForestTrialPanel } from './BlackForestTrialPanel';

export type BlackForestTrialPanelSlotProps = ComponentProps<typeof BlackForestTrialPanel>;

function createLazyPanel() {
  return lazy(() => import('./BlackForestTrialPanel').then((m) => ({ default: m.BlackForestTrialPanel })));
}

export function BlackForestTrialPanelSlot(props: BlackForestTrialPanelSlotProps) {
  const [retryState, setRetryState] = useState(() => ({ attempt: 0, Component: createLazyPanel() }));
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const handleRetry = () => setRetryState((prev) => ({ attempt: prev.attempt + 1, Component: createLazyPanel() }));
  if (failedAttempt === retryState.attempt) {
    return (
      <div className="sbx-bf-load-error" role="alert" data-testid="bf-panel-load-error">
        <span>黑森林 1v1 林道面板加载失败。</span>
        <button type="button" data-testid="bf-panel-retry-btn" onClick={handleRetry}>
          重新加载
        </button>
      </div>
    );
  }
  return (
    <LazyBoundary key={retryState.attempt} onError={() => setFailedAttempt(retryState.attempt)}>
      <Suspense fallback={<p className="note" role="status">正在加载黑森林 1v1 资料…</p>}>
        {createElement(retryState.Component, props)}
      </Suspense>
    </LazyBoundary>
  );
}
