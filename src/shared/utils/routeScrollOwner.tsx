/** 全站路由滚动让权、转换级取消监听与完成通知共享契约层（零 features / app / core 依赖）。 */
import { createContext, useContext, useLayoutEffect } from 'react';
import type { RouteScrollNavigationIntent } from '../../domain/routeScroll';

export type RouteScrollOwnerId =
  | 'portal-return'
  | 'entity-catalog-return'
  | 'bonus-list-return'
  | 'civ-catalog-return'
  | 'civ-bonus-return'
  | 'civ-tool-return'
  | 'tree-node-return'
  | 'tree-summary-return'
  | 'dashboard-return'
  | 'formations-return'
  | 'formations-age-viewport'
  | 'formations-focus'
  | 'sim-return'
  | 'sim-audit-focus'
  | 'unit-form-switch'
  | 'unit-reverse-counters'
  | 'unit-rank-tech'
  | 'tech-affects-return'
  | 'bonus-dialog-recovery';

export interface RouteScrollReservation {
  readonly ownerId: RouteScrollOwnerId;
  readonly mode: 'next-forward' | 'return-pop';
  readonly targetPageKey?: string;
  readonly expectedSearch?: string;
  readonly sourceEntryId?: string | null;
  readonly sourcePageKey?: string;
  readonly expectedPreviousPath?: string;
  readonly ttlMs?: number;
}

export interface RouteScrollContextValue {
  readonly transitionSeq: number;
  readonly currentEntryId: string;
  readonly navigationIntent: RouteScrollNavigationIntent;
  readonly isTrueHistoryPop: boolean;
  readonly suppressAnchorOnHistoryPop: boolean;
  readonly isTransitionCancelled: (seq?: number) => boolean;
  readonly subscribeTransitionCancel: (seq: number, listener: () => void) => () => void;
  readonly reserveOwner: (reservation: RouteScrollReservation) => void;
  readonly claimOwner: (ownerId: RouteScrollOwnerId, seq?: number) => void;
  readonly releaseReservation: (ownerId: RouteScrollOwnerId) => void;
  readonly completeOwnerScroll: (ownerId: RouteScrollOwnerId, seq?: number) => void;
}

const NOOP = () => {};
const NOOP_UNSUB = () => NOOP;

const DEFAULT_ROUTE_SCROLL_CONTEXT: RouteScrollContextValue = {
  transitionSeq: 0,
  currentEntryId: 'default',
  navigationIntent: 'initial',
  isTrueHistoryPop: false,
  suppressAnchorOnHistoryPop: false,
  isTransitionCancelled: () => false,
  subscribeTransitionCancel: NOOP_UNSUB,
  reserveOwner: NOOP,
  claimOwner: NOOP,
  releaseReservation: NOOP,
  completeOwnerScroll: NOOP,
};

export const RouteScrollContext = createContext<RouteScrollContextValue>(DEFAULT_ROUTE_SCROLL_CONTEXT);

export const RouteScrollMainRegisterContext = createContext<(el: HTMLElement | null) => void>(NOOP);

/** 仅允许在组件/Hook 顶层无条件调用（严禁在事件回调或条件分支内调用）。 */
export function useRouteScrollContext(): RouteScrollContextValue {
  return useContext(RouteScrollContext);
}

/** 仅允许在组件/Hook 顶层无条件调用：active 为真时在 useLayoutEffect 同步认领本转换滚动权。 */
export function useClaimRouteScroll(active: boolean, ownerId: RouteScrollOwnerId): void {
  const { transitionSeq, claimOwner } = useRouteScrollContext();
  useLayoutEffect(() => {
    if (active) claimOwner(ownerId, transitionSeq);
  }, [active, claimOwner, ownerId, transitionSeq]);
}

/** 返回当前历史返回是否已有已存滚位因而须抑制显式章节重放。 */
export function useSuppressAnchorOnHistoryPop(): boolean {
  return useRouteScrollContext().suppressAnchorOnHistoryPop;
}
