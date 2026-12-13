import { Link } from 'react-router-dom';
import type { CivFormationRoute } from '../../../domain/civFormations';
import { Icon } from '../../../shared/ui/Icon';

export function EmptyFormationState() {
  return (
    <section className="formation-state-card formation-empty-card ds-panel" data-testid="formations-empty" aria-labelledby="formations-empty-title">
      <div className="formation-state-copy">
        <h2 id="formations-empty-title">先选一个文明</h2>
        <p className="formation-state-lead">选择后可以查看这个文明的阵容路线、搭档和短板。</p>
      </div>
      <ul className="formation-guide-list">
        <li>
          <span className="formation-guide-icon" aria-hidden="true">
            <Icon name="users" />
          </span>
          <div className="formation-guide-body">
            <h3>看搭配</h3>
            <p>分清必配主力与可替换的搭档。</p>
          </div>
        </li>
        <li>
          <span className="formation-guide-icon" aria-hidden="true">
            <Icon name="swords" />
          </span>
          <div className="formation-guide-body">
            <h3>试对战</h3>
            <p>把默认组合带入单位 PK，换兵试算。</p>
          </div>
        </li>
        <li>
          <span className="formation-guide-icon" aria-hidden="true">
            <Icon name="factory" />
          </span>
          <div className="formation-guide-body">
            <h3>算补给</h3>
            <p>查看持续生产需要的建筑和资源。</p>
          </div>
        </li>
      </ul>
    </section>
  );
}

export function InvalidCivState() {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-invalid-civ">
      <div className="formation-state-copy">
        <h2>无法识别文明</h2>
        <p className="formation-state-lead">请重新选择我方文明，再查看配兵建议。</p>
      </div>
    </section>
  );
}

export function LoadingFormationState({ civZh, routeHint, retrying }: { civZh: string; routeHint?: string; retrying: boolean }) {
  return (
    <section className="formation-state-card formation-loading-card ds-panel" role="status" data-testid="formations-loading">
      <p className="formation-state-lead">
        正在加载配兵建议… {civZh}
        {routeHint ? ` · ${routeHint}` : ''}
      </p>
      {retrying && (
        <div className="formation-state-actions">
          <button type="button" className="formation-retry" disabled>
            正在重试…
          </button>
        </div>
      )}
    </section>
  );
}

export function ErrorFormationState({
  civEn,
  civZh,
  retrying,
  onRetry,
}: {
  civEn: string;
  civZh: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-error">
      <div className="formation-state-copy">
        <h2>配兵建议加载失败</h2>
        <p className="formation-state-lead">已保留{civZh}和当前路线，请重试。</p>
      </div>
      <div className="formation-state-actions">
        <button type="button" className="formation-retry" disabled={retrying} onClick={onRetry}>
          {retrying ? '正在重试…' : '重试'}
        </button>
        <Link className="formation-secondary-link" to={`/civ/${civEn}#techtree`}>
          <Icon name="git-branch" />
          <span>查看科技树</span>
        </Link>
      </div>
    </section>
  );
}

export function NoRoutesState({ civEn, civZh }: { civEn: string; civZh: string }) {
  return (
    <section className="formation-state-card formation-empty-card ds-panel" role="status" data-testid="formations-no-routes">
      <div className="formation-state-copy">
        <h2>{civZh}暂时没有配兵建议</h2>
        <p className="formation-state-lead">可以换一个文明，或查看这个文明的科技树。</p>
      </div>
      <div className="formation-state-actions">
        <Link className="formation-secondary-link" to={`/civ/${civEn}#techtree`}>
          <Icon name="git-branch" />
          <span>查看科技树</span>
        </Link>
      </div>
    </section>
  );
}

export function InvalidRouteState({
  civZh,
  routes,
  onSelectRoute,
}: {
  civZh: string;
  routes: readonly CivFormationRoute[];
  onSelectRoute: (routeId: string) => void;
}) {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-invalid-route">
      <div className="formation-state-copy">
        <h2>未找到这条路线</h2>
        <p className="formation-state-lead">链接中的路线已失效，或不属于{civZh}。请重新选择。</p>
      </div>
      <div className="formation-recovery-list" role="group" aria-label={`${civZh}可选路线`}>
        {routes.map((route) => (
          <button
            key={route.id}
            type="button"
            className="formation-recovery-btn"
            data-route-id={route.id}
            onClick={() => onSelectRoute(route.id)}
          >
            <span>
              {route.title}
              {route.candidate ? '（候选路线）' : ''}
            </span>
            <Icon name="chevron-right" />
          </button>
        ))}
      </div>
    </section>
  );
}
