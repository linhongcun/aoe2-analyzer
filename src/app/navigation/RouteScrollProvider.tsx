/** 全站路由滚动生命周期 Provider，挂在 NavigationEntryProvider 内、Layout 外。 */
import type { ReactNode } from 'react';
import { RouteScrollContext, RouteScrollMainRegisterContext } from '../../shared/utils/routeScrollOwner';
import { useRouteScrollCoordinator } from './useRouteScrollCoordinator';

export function RouteScrollProvider({ children }: { children: ReactNode }) {
  const { contextValue, registerMainElement } = useRouteScrollCoordinator();
  return (
    <RouteScrollContext.Provider value={contextValue}>
      <RouteScrollMainRegisterContext.Provider value={registerMainElement}>
        {children}
      </RouteScrollMainRegisterContext.Provider>
    </RouteScrollContext.Provider>
  );
}
