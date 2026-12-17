import { Link } from 'react-router-dom';
import type { CivFormationRoute } from '../../../domain/civFormations';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';

const AGE_LABELS = { 2: '封建', 3: '城堡', 4: '帝王' } as const;
const AGE_FULL_LABELS = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

function AgeQuickActions({ onSelectAge }: { onSelectAge: (age: 2 | 3 | 4) => void }) {
  return (
    <div className="formation-state-actions" role="group" aria-label="切换时代">
      {([2, 3, 4] as const).map((age) => (
        <button key={age} type="button" className="formation-secondary-link formation-age-recovery" data-age={age} onClick={() => onSelectAge(age)}>
          {AGE_LABELS[age]}
        </button>
      ))}
    </div>
  );
}

export function EmptyFormationState({ onPickCiv }: { readonly onPickCiv: (civEn: string) => void }) {
  return (
    <section
      className="formation-state-card formation-empty-card ds-panel"
      role="status"
      data-testid="formations-empty"
      aria-labelledby="formations-empty-title"
    >
      <div className="formation-empty-icon" aria-hidden="true">
        <Icon name="shield" />
      </div>
      <div className="formation-state-copy">
        <h2 id="formations-empty-title">先选一个文明</h2>
        <p className="formation-state-lead">选择我方文明，查看帝王时代的推荐阵容和训练总费。</p>
      </div>
      <div className="formation-empty-picker">
        <CivPicker
          id="formations-civ-picker"
          label="我方文明"
          value=""
          emptyText="选择文明"
          compactTrigger
          onChange={onPickCiv}
        />
      </div>
    </section>
  );
}

export function InvalidCivState({ onPickCiv }: { readonly onPickCiv: (civEn: string) => void }) {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-invalid-civ">
      <div className="formation-state-copy">
        <h2>无法识别文明</h2>
        <p className="formation-state-lead">请重新选择我方文明，再查看配兵建议。</p>
      </div>
      <div className="formation-empty-picker">
        <CivPicker
          id="formations-civ-picker"
          label="我方文明"
          value=""
          emptyText="选择文明"
          compactTrigger
          onChange={onPickCiv}
        />
      </div>
    </section>
  );
}

export function InvalidAgeState({ onSelectAge }: { onSelectAge: (age: 2 | 3 | 4) => void }) {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-invalid-age">
      <div className="formation-state-copy">
        <h2>无法识别时代</h2>
        <p className="formation-state-lead">请选择封建、城堡或帝王时代，再查看配兵建议。</p>
      </div>
      <div className="formation-state-actions">
        <button type="button" className="formation-retry" onClick={() => onSelectAge(4)}>
          从帝王时代看起
        </button>
      </div>
      <AgeQuickActions onSelectAge={onSelectAge} />
    </section>
  );
}

export function LoadingFormationState({ civZh, ageLabel, routeHint, retrying }: { civZh: string; ageLabel: string; routeHint?: string; retrying: boolean }) {
  return (
    <section className="formation-state-card formation-loading-card ds-panel" role="status" data-testid="formations-loading">
      <p className="formation-state-lead">
        正在加载阵容… {civZh} · {ageLabel}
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
  ageLabel,
  routeHint,
  retrying,
  onRetry,
}: {
  civEn: string;
  civZh: string;
  ageLabel: string;
  routeHint?: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-error">
      <div className="formation-state-copy">
        <h2>配兵建议加载失败</h2>
        <p className="formation-state-lead">{routeHint ? `已保留${civZh}、${ageLabel}和所选路线。` : `已保留${civZh}和${ageLabel}。`}</p>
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

export function NoRoutesState({ civEn, civZh, age, onSelectAge }: { civEn: string; civZh: string; age: 2 | 3 | 4; onSelectAge: (age: 2 | 3 | 4) => void }) {
  return (
    <section className="formation-state-card formation-empty-card ds-panel" role="status" data-testid="formations-no-routes">
      <div className="formation-state-copy">
        <h2>
          {civZh} · {AGE_FULL_LABELS[age]}暂无正式推荐
        </h2>
        <p className="formation-state-lead">当前时代的配兵依据尚未收录。可以切换时代，或先查看科技树。</p>
      </div>
      <AgeQuickActions onSelectAge={onSelectAge} />
      <div className="formation-state-actions">
        <Link className="formation-secondary-link" to={`/civ/${civEn}#techtree`}>
          <Icon name="git-branch" />
          <span>查看科技树</span>
        </Link>
      </div>
    </section>
  );
}

export function CandidateOnlyState({
  civZh,
  age,
  candidates,
  onSelectRoute,
  onSelectAge,
}: {
  civZh: string;
  age: 2 | 3 | 4;
  candidates: readonly CivFormationRoute[];
  onSelectRoute: (routeId: string) => void;
  onSelectAge: (age: 2 | 3 | 4) => void;
}) {
  return (
    <section className="formation-state-card formation-empty-card ds-panel" role="status" data-testid="formations-candidate-only">
      <div className="formation-state-copy">
        <h2>
          {civZh} · {AGE_FULL_LABELS[age]}暂无正式推荐
        </h2>
        <p className="formation-state-lead">目前只有候选路线。你可以单独查看，也可以切换时代。</p>
      </div>
      <div className="formation-recovery-list" role="group" aria-label={`${civZh}候选路线`}>
        {candidates.map((route) => (
          <button key={route.id} type="button" className="formation-recovery-btn" data-route-id={route.id} onClick={() => onSelectRoute(route.id)}>
            <span>
              {route.title}
              <span className="fm-pill fm-pill-candidate">候选路线</span>
            </span>
            <Icon name="chevron-right" />
          </button>
        ))}
      </div>
      <AgeQuickActions onSelectAge={onSelectAge} />
    </section>
  );
}

export function InvalidRouteState({
  civZh,
  routes,
  onSelectRoute,
  onSelectAge,
}: {
  civZh: string;
  routes: readonly CivFormationRoute[];
  onSelectRoute: (routeId: string) => void;
  onSelectAge: (age: 2 | 3 | 4) => void;
}) {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-invalid-route">
      <div className="formation-state-copy">
        <h2>未找到这条路线</h2>
        <p className="formation-state-lead">链接中的路线已失效，或不属于{civZh}。请重新选择。</p>
      </div>
      <div className="formation-recovery-list" role="group" aria-label={`${civZh}可选路线`}>
        {routes.map((route) => (
          <button key={route.id} type="button" className="formation-recovery-btn" data-route-id={route.id} onClick={() => onSelectRoute(route.id)}>
            <span>
              {AGE_LABELS[route.age]} · {route.title}
              {route.candidate ? <span className="fm-pill fm-pill-candidate">候选路线</span> : null}
            </span>
            <Icon name="chevron-right" />
          </button>
        ))}
      </div>
      <AgeQuickActions onSelectAge={onSelectAge} />
    </section>
  );
}

export function InvalidPickState({
  route,
  groupNames,
  onResetPick,
  onSelectGroup,
}: {
  route: CivFormationRoute;
  groupNames: readonly string[];
  onResetPick: () => void;
  onSelectGroup: (index: number) => void;
}) {
  return (
    <section className="formation-state-card formation-alert-card ds-panel" role="alert" data-testid="formations-invalid-pick">
      <div className="formation-state-copy">
        <h2>这个组合已失效</h2>
        <p className="formation-state-lead">链接中的兵种组合已失效，或不属于当前路线。请重新选择路线或组合。</p>
      </div>
      <div className="formation-state-actions">
        <button type="button" className="formation-retry" onClick={onResetPick}>
          查看当前路线默认组合
        </button>
      </div>
      {groupNames.length > 0 && (
        <div className="formation-recovery-list" role="group" aria-label={`${route.title}合法组合`}>
          {groupNames.map((names, index) => (
            <button key={names} type="button" className="formation-recovery-btn" data-group-index={index} onClick={() => onSelectGroup(index)}>
              <span>
                方案 <span className="num">{index + 1}</span>：{names}
              </span>
              <Icon name="chevron-right" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function InvalidBatchLinkBanner({ reason, onReset }: { readonly reason: string; readonly onReset: () => void }) {
  return (
    <section className="fm-conflict-banner" role="alert" data-testid="fm-invalid-batch-banner">
      <div className="fm-conflict-copy">
        <h2>
          <Icon name="triangle-alert" />
          <span>链接参数不符</span>
        </h2>
        <p>链接里的配兵条件与当前组合不符。请重设后再测算。（{reason}）</p>
      </div>
      <div className="fm-conflict-actions">
        <button type="button" className="fm-btn fm-btn-primary" data-testid="fm-reset-batch-link" onClick={onReset}>
          <Icon name="rotate-ccw" />
          <span>重设为 30 名</span>
        </button>
      </div>
    </section>
  );
}
