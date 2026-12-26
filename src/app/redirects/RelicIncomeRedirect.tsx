/** 旧 /relic-income 一步零二跳自定义重定向（issue 2626）。 */
import { Navigate, useLocation } from 'react-router-dom';
import { resolveLegacyRelicIncomeRedirect } from '../../domain/relicIncomeRedirect';
import { productionTransferState } from '../../shared/utils/productionTransferState';

export default function RelicIncomeRedirect() {
  const { search } = useLocation();
  const target = resolveLegacyRelicIncomeRedirect(search);
  const state =
    target.kind === 'production'
      ? productionTransferState({ source: 'relic-redirect', message: target.notice })
      : { dashboardMigrationNotice: target.notice };
  return <Navigate to={target.to} replace state={state} />;
}
