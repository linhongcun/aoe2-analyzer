/** 旧 /garrison-healing、/garrison、/garrison-general 一步零二跳自定义重定向（issue 2626）。 */
import { Navigate, useLocation } from 'react-router-dom';
import {
  GARRISON_HEALING_FALLBACK_PATH,
  GARRISON_REDIRECT_BARE_NOTICE,
  GARRISON_REDIRECT_INVALID_NOTICE,
  resolveLegacyGarrisonHealingRedirect,
} from '../../domain/garrisonHealingRedirect';
import { useCoreTreesContext } from '../../shared/hooks/useCoreTreesContext';
import { Loading } from '../../shared/ui/widgets';

export default function GarrisonHealingRedirect() {
  const { search } = useLocation();
  if (!search || search === '?') {
    return (
      <Navigate
        to={GARRISON_HEALING_FALLBACK_PATH}
        replace
        state={{ buildingHealingMigrationNotice: GARRISON_REDIRECT_BARE_NOTICE }}
      />
    );
  }
  return <GarrisonHealingParamRedirect search={search} />;
}

function GarrisonHealingParamRedirect({ search }: { readonly search: string }) {
  const { context, error } = useCoreTreesContext();
  if (error) {
    return (
      <Navigate
        to={GARRISON_HEALING_FALLBACK_PATH}
        replace
        state={{ buildingHealingMigrationNotice: GARRISON_REDIRECT_INVALID_NOTICE }}
      />
    );
  }
  if (!context) return <section className="pane"><Loading /></section>;

  const target = resolveLegacyGarrisonHealingRedirect(search, context);
  return (
    <Navigate
      to={target.to}
      replace
      state={{ buildingHealingMigrationNotice: target.notice }}
    />
  );
}
