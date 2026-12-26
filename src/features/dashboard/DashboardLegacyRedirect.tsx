/** Single-hop lossless redirect component for legacy dashboard URLs (issue 2643). */
import { Navigate, useLocation } from 'react-router-dom';
import { resolveLegacyDashboardRedirect } from '../../domain/dashboardLegacyRedirect';

export default function DashboardLegacyRedirect() {
  const location = useLocation();
  const target = resolveLegacyDashboardRedirect(location.search, location.hash, location.state);
  const baseState =
    typeof location.state === 'object' && location.state !== null && !Array.isArray(location.state)
      ? (location.state as Record<string, unknown>)
      : {};
  const nextState: Record<string, unknown> = { ...baseState };
  if (target.invalidNotice) {
    nextState.dashboardInvalidNotice = true;
    if (target.invalidKeys.length > 0) nextState.dashboardInvalidKeys = [...target.invalidKeys];
    else delete nextState.dashboardInvalidKeys;
  }
  if (target.focusSection) {
    nextState.focusSection = target.focusSection;
  } else {
    delete nextState.focusSection;
  }
  return (
    <Navigate
      to={{ pathname: target.pathname, search: target.search, hash: target.hash }}
      state={Object.keys(nextState).length > 0 ? nextState : undefined}
      replace
    />
  );
}
