/** 退役工具路由单入口懒载分发器（issue 2626）：保持主包 LOADERS 精简，按标准化路径隔离两类子块。 */
import { lazy, Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import { isRelicIncomeLegacyPath } from '../../domain/relicIncomeRedirect';
import { Loading } from '../../shared/ui/widgets';

const RelicIncomeRedirect = lazy(() => import('./RelicIncomeRedirect'));
const GarrisonHealingRedirect = lazy(() => import('./GarrisonHealingRedirect'));

export default function LegacyToolRedirect() {
  const { pathname } = useLocation();
  const isRelic = isRelicIncomeLegacyPath(pathname);
  return (
    <Suspense fallback={<Loading />}>
      {isRelic ? <RelicIncomeRedirect /> : <GarrisonHealingRedirect />}
    </Suspense>
  );
}
