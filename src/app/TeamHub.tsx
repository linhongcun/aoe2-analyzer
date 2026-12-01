import { lazy, Suspense } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { resolveTeamRoute, teamViewHref } from '../shared/utils/teamViewRoute';
import { ToolPageHeader } from '../shared/ui/ToolPageHeader';

const views = {
  fit: lazy(() => import('../features/teamFit/TeamFit')),
  bonuses: lazy(() => import('../features/teamBonuses/TeamBonuses')),
  plan: lazy(() => import('../features/teamPlan/TeamPlan')),
};

export default function TeamHub() {
  const location = useLocation();
  const navigate = useNavigate();
  const route = resolveTeamRoute(location.pathname, location.search);

  if (route.kind === 'error') {
    return (
      <section className="pane" data-testid="team-route-error">
        <ToolPageHeader title="团队链接参数错误" />
        <div role="alert">
          <p>{route.message}</p>
          <p>原始参数已保留；清除错误参数后可继续查看团队子视图。</p>
          <label>
            原始查询参数
            <textarea readOnly value={location.search} rows={3} onFocus={(event) => event.target.select()} />
          </label>
          <button className="btn" type="button" onClick={() => navigate(route.clearHref, { replace: true, state: location.state })}>
            清除错误参数
          </button>
        </div>
      </section>
    );
  }

  if (route.legacy) return <Navigate to={teamViewHref(route.view, route.domainSearch)} replace state={location.state} />;

  const View = views[route.view];
  return (
    <Suspense fallback={<p className="pane" role="status">正在加载团队子视图。</p>}>
      <View />
    </Suspense>
  );
}
