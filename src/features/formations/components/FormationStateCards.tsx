import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { CivFormationRoute } from '../../../domain/civFormations';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';

const AGE_LABELS = { 2: '封建', 3: '城堡', 4: '帝王' } as const;
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

function StateCardShell({
  variant,
  role,
  testId,
  titleId,
  icon,
  title,
  lead,
  children,
}: {
  variant: 'empty' | 'alert' | 'loading';
  role: 'status' | 'alert';
  testId: string;
  titleId?: string;
  icon?: ReactNode;
  title?: ReactNode;
  lead: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className={`formation-state-card formation-${variant}-card ds-panel`} role={role} data-testid={testId} aria-labelledby={titleId}>
      {icon && <div className="formation-empty-icon" aria-hidden="true">{icon}</div>}
      {title ? (
        <div className="formation-state-copy ds-stack-sm">
          <h2 id={titleId}>{title}</h2>
          <p className="formation-state-lead">{lead}</p>
        </div>
      ) : (
        <p className="formation-state-lead">{lead}</p>
      )}
      {children}
    </section>
  );
}

const AgeQuickActions = ({ onSelectAge }: { onSelectAge: (age: 2 | 3 | 4) => void }) => (
  <div className="formation-state-actions ds-wrap" role="group" aria-label="切换时代">
    {([2, 3, 4] as const).map((age) => (
      <button key={age} type="button" className="formation-secondary-link formation-age-recovery" data-age={age} onClick={() => onSelectAge(age)}>
        {AGE_LABELS[age]}
      </button>
    ))}
  </div>
);

const PickerBox = ({ onPickCiv }: { onPickCiv: (civEn: string) => void }) => (
  <div className="formation-empty-picker">
    <CivPicker id="formations-civ-picker" label="我方文明" value="" emptyText="选择文明" compactTrigger onChange={onPickCiv} />
  </div>
);

function RecoveryRouteList({
  ariaLabel,
  routes,
  showAge,
  onSelectRoute,
}: {
  ariaLabel: string;
  routes: readonly CivFormationRoute[];
  showAge?: boolean;
  onSelectRoute: (routeId: string) => void;
}) {
  return (
    <div className="formation-recovery-list ds-stack-sm" role="group" aria-label={ariaLabel}>
      {routes.map((route) => (
        <button key={route.id} type="button" className="formation-recovery-btn" data-route-id={route.id} onClick={() => onSelectRoute(route.id)}>
          <span>
            {showAge ? `${AGE_LABELS[route.age]} · ` : ''}
            {route.title}
            {route.candidate ? <span className="fm-pill ds-pill fm-pill-candidate">候选路线</span> : null}
          </span>
          <Icon name="chevron-right" />
        </button>
      ))}
    </div>
  );
}

export const InvalidCivState = ({ onPickCiv }: { readonly onPickCiv: (civEn: string) => void }) => (
  <StateCardShell variant="alert" role="alert" testId="formations-invalid-civ" title="无法识别文明" lead="请重新选择我方文明，再查看配兵建议。">
    <PickerBox onPickCiv={onPickCiv} />
  </StateCardShell>
);

export const InvalidAgeState = ({ onSelectAge }: { onSelectAge: (age: 2 | 3 | 4) => void }) => (
  <StateCardShell variant="alert" role="alert" testId="formations-invalid-age" title="无法识别时代" lead="请选择封建、城堡或帝王时代，再查看配兵建议。">
    <div className="formation-state-actions ds-wrap">
      <button type="button" className="formation-retry" onClick={() => onSelectAge(4)}>从帝王时代看起</button>
    </div>
    <AgeQuickActions onSelectAge={onSelectAge} />
  </StateCardShell>
);

export const InvalidModeState = () => (
  <StateCardShell variant="alert" role="alert" testId="formations-invalid-mode" title="无法识别阵容版本" lead="请选择常规阵容，或前往趣味玩法合集。">
    <div className="formation-state-actions ds-wrap">
      <Link className="formation-retry" to="/formations" data-testid="fm-recover-standard">查看常规阵容</Link>
      <Link className="formation-secondary-link" to="/formations?mode=fun" data-testid="fm-recover-fun">
        <Icon name="sparkles" /><span>查看趣味玩法合集</span>
      </Link>
    </div>
  </StateCardShell>
);

export const LoadingFormationState = ({ civZh, ageLabel, routeHint, retrying }: { civZh: string; ageLabel: string; routeHint?: string; retrying: boolean }) => (
  <StateCardShell variant="loading" role="status" testId="formations-loading" lead={`正在加载阵容… ${civZh} · ${ageLabel}${routeHint ? ` · ${routeHint}` : ''}`}>
    {retrying && <div className="formation-state-actions ds-wrap"><button type="button" className="formation-retry" disabled>正在重试…</button></div>}
  </StateCardShell>
);

export const ErrorFormationState = ({
  civEn, civZh, ageLabel, routeHint, retrying, onRetry,
}: {
  civEn: string; civZh: string; ageLabel: string; routeHint?: string; retrying: boolean; onRetry: () => void;
}) => (
  <StateCardShell variant="alert" role="alert" testId="formations-error" title="配兵建议加载失败" lead={routeHint ? `已保留${civZh}、${ageLabel}和所选路线。` : `已保留${civZh}和${ageLabel}。`}>
    <div className="formation-state-actions ds-wrap">
      <button type="button" className="formation-retry" disabled={retrying} onClick={onRetry}>{retrying ? '正在重试…' : '重试'}</button>
      <Link className="formation-secondary-link" to={`/civ/${civEn}#techtree`}><Icon name="git-branch" /><span>查看科技树</span></Link>
    </div>
  </StateCardShell>
);

export const NoRoutesState = ({ civEn, civZh, age, onSelectAge }: { civEn: string; civZh: string; age: 2 | 3 | 4; onSelectAge: (age: 2 | 3 | 4) => void }) => (
  <StateCardShell variant="empty" role="status" testId="formations-no-routes" title={`${civZh} · ${AGE_FULL[age]}暂无正式推荐`} lead="当前时代的配兵依据尚未收录。可以切换时代，或先查看科技树。">
    <AgeQuickActions onSelectAge={onSelectAge} />
    <div className="formation-state-actions ds-wrap">
      <Link className="formation-secondary-link" to={`/civ/${civEn}#techtree`}><Icon name="git-branch" /><span>查看科技树</span></Link>
    </div>
  </StateCardShell>
);

export const CandidateOnlyState = ({
  civZh, age, candidates, onSelectRoute, onSelectAge,
}: {
  civZh: string; age: 2 | 3 | 4; candidates: readonly CivFormationRoute[]; onSelectRoute: (routeId: string) => void; onSelectAge: (age: 2 | 3 | 4) => void;
}) => (
  <StateCardShell variant="empty" role="status" testId="formations-candidate-only" title={`${civZh} · ${AGE_FULL[age]}暂无正式推荐`} lead="目前只有候选路线。你可以单独查看，也可以切换时代。">
    <RecoveryRouteList ariaLabel={`${civZh}候选路线`} routes={candidates} onSelectRoute={onSelectRoute} />
    <AgeQuickActions onSelectAge={onSelectAge} />
  </StateCardShell>
);

export const InvalidRouteState = ({
  civZh, routes, onSelectRoute, onSelectAge,
}: {
  civZh: string; routes: readonly CivFormationRoute[]; onSelectRoute: (routeId: string) => void; onSelectAge: (age: 2 | 3 | 4) => void;
}) => (
  <StateCardShell variant="alert" role="alert" testId="formations-invalid-route" title="未找到这条路线" lead={`链接中的路线已失效，或不属于${civZh}。请重新选择。`}>
    <RecoveryRouteList ariaLabel={`${civZh}可选路线`} routes={routes} showAge onSelectRoute={onSelectRoute} />
    <AgeQuickActions onSelectAge={onSelectAge} />
  </StateCardShell>
);

export const InvalidPickState = ({
  route, groupNames, onResetPick, onSelectGroup,
}: {
  route: CivFormationRoute; groupNames: readonly string[]; onResetPick: () => void; onSelectGroup: (index: number) => void;
}) => (
  <StateCardShell variant="alert" role="alert" testId="formations-invalid-pick" title="这个组合已失效" lead="链接中的兵种组合已失效，或不属于当前路线。请重新选择路线或组合。">
    <div className="formation-state-actions ds-wrap">
      <button type="button" className="formation-retry" onClick={onResetPick}>查看当前路线默认组合</button>
    </div>
    {groupNames.length > 0 && (
      <div className="formation-recovery-list ds-stack-sm" role="group" aria-label={`${route.title}合法组合`}>
        {groupNames.map((names, idx) => (
          <button key={names} type="button" className="formation-recovery-btn" data-group-index={idx} onClick={() => onSelectGroup(idx)}>
            <span>方案 <span className="num">{idx + 1}</span>：{names}</span>
            <Icon name="chevron-right" />
          </button>
        ))}
      </div>
    )}
  </StateCardShell>
);

export const InvalidBatchLinkBanner = ({ reason, defaultPop, resetLabel, onReset }: { readonly reason: string; readonly defaultPop: number; readonly resetLabel?: string; readonly onReset: () => void }) => (
  <section className="fm-conflict-banner ds-row-wrap-between" role="alert" data-testid="fm-invalid-batch-banner">
    <div className="fm-conflict-copy">
      <h2><Icon name="triangle-alert" /><span>链接参数不符</span></h2>
      <p>链接里的配兵条件与当前组合不符。请重设后再测算。（{reason}）</p>
    </div>
    <div className="fm-conflict-actions">
      <button type="button" className="fm-btn fm-btn-primary" data-testid="fm-reset-batch-link" onClick={onReset}>
        <Icon name="rotate-ccw" /><span>{resetLabel ?? `重设为 ${defaultPop} 人口`}</span>
      </button>
    </div>
  </section>
);
