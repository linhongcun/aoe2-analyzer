import { Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  DASHBOARD_RESERVED_LABELS,
  dashboardLocationIsCurrent,
  dashboardTabSearch,
  resolveDashboardQuery,
  updateDashboardViewSearch,
  type DashboardViewKey,
} from '../../domain/dashboardUrl';
import { sharePageUrl } from '../../domain/sharePage';
import { SECTION_GROUPS } from '../../shared/nav/pageRegistry';
import { ToolFooter } from '../../shared/ui/ToolShell';
import { Icon } from '../../shared/ui/Icon';
import { BreadcrumbsRow } from '../../shared/ui/layout';
import { useShareLink } from '../../shared/ui/useShareLink';
import { DATA_SOURCES } from '../../shared/utils/dataInfo';
import { DashboardSliceSkeleton, readDashboardFocusSection } from './components/DashboardPrimitives';
import { useDashboardCivReturn } from './components/useDashboardFocus';
import { DASHBOARD_VIEWS, type DashboardViewDef } from './dashboardRegistry';
import './dashboard-shell.css';

const RELATED_LINKS = [
  { to: '/duel', label: '进一步验算具体兵种对拼：单位 PK' },
  { to: '/civs', label: '查阅全 56 国科技树与加成：文明百科' },
];

function DashboardBreadcrumbs() {
  return (
    <BreadcrumbsRow>
      <nav className="crumbs" aria-label="面包屑">
        <Link to="/">
          <Icon name="home" /> 首页
        </Link>
        <Icon name="chevron-right" />
        <span>{SECTION_GROUPS.find((group) => group.key === 'reference')?.title ?? '资料与数据'}</span>
        <Icon name="chevron-right" />
        <span>1v1 数据看板</span>
      </nav>
    </BreadcrumbsRow>
  );
}

export default function DashboardPage({ views = DASHBOARD_VIEWS }: { views?: readonly DashboardViewDef[] }) {
  const location = useLocation();
  const navigate = useNavigate();
  const resolved = resolveDashboardQuery(location.search, views, location.hash);
  const activeView = views.find((view) => view.key === resolved.tab) ?? views[0]!;
  useDashboardCivReturn(activeView.key);
  const [fallbackState, setFallbackState] = useState<{ value: string | null; dismissed: string | null }>({ value: null, dismissed: null });
  // Same-mount render adjustment keeps the notice after replace; refresh remounts and clears it.
  if (resolved.fallbackTab && fallbackState.value !== resolved.fallbackTab) {
    setFallbackState({ value: resolved.fallbackTab, dismissed: null });
  }
  const clearFallbackNotice = () => setFallbackState((current) => ({ ...current, dismissed: current.value }));
  const closeFallbackNotice = () => {
    clearFallbackNotice();
    tabRefs.current[activeView.key]?.focus();
  };
  const activeFallback = fallbackState.value && fallbackState.value !== fallbackState.dismissed ? fallbackState.value : null;
  const tabRefs = useRef<Partial<Record<DashboardViewKey, HTMLButtonElement | null>>>({});
  const previousActiveTabKey = useRef(activeView.key);
  const share = useShareLink({ stateKey: resolved.search, successMessage: '已复制链接', failureMessage: '自动复制失败，请手动复制下方完整链接。' });
  const hasFocusSection = Boolean(readDashboardFocusSection(location.state));

  useEffect(() => {
    if (typeof window !== 'undefined' && !dashboardLocationIsCurrent(location, window.location.hash)) return;
    if (!resolved.needsReplace && location.pathname === '/dashboard') return;
    navigate({ pathname: '/dashboard', search: resolved.search, hash: '' }, { replace: true, state: undefined });
  }, [location, navigate, resolved.needsReplace, resolved.search]);

  useEffect(() => {
    if (previousActiveTabKey.current === activeView.key) return;
    previousActiveTabKey.current = activeView.key;
    if (hasFocusSection) return;
    tabRefs.current[activeView.key]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeView.key, hasFocusSection]);

  const activateView = (key: DashboardViewKey) => {
    if (key === activeView.key) return;
    clearFallbackNotice();
    navigate({ pathname: '/dashboard', search: dashboardTabSearch(key) });
  };
  const focusAndActivate = (index: number) => {
    const target = views[index];
    if (!target) return;
    activateView(target.key);
    tabRefs.current[target.key]?.focus();
  };
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % views.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + views.length) % views.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = views.length - 1;
    if (next < 0) return;
    event.preventDefault();
    focusAndActivate(next);
  };
  const updateViewParams = (params: Record<string, string | undefined>, options?: { replace?: boolean }) => {
    clearFallbackNotice();
    const search = updateDashboardViewSearch(activeView, resolved.search, params);
    navigate({ pathname: '/dashboard', search }, { replace: options?.replace === true });
  };
  const copyCurrent = () => void share.copy(() => sharePageUrl('/dashboard', resolved.search, document.baseURI));
  const ActiveComponent = activeView.component;
  const patch = DATA_SOURCES.patch?.build ?? 188329;

  return (
    <section id="dashboard" className="pane dash-page" aria-labelledby="dashboard-title">
      <DashboardBreadcrumbs />
      <header className="dash-head">
        <div className="dash-head-copy">
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" />
            1V1 STRATEGY DASHBOARD
          </p>
          <h1 id="dashboard-title">1v1 数据看板</h1>
          <p className="dash-head-desc">{activeView.headerDesc}</p>
        </div>
        <div className="dash-head-util ds-row">
          <button type="button" className="btn btn-secondary dash-copy-btn" onClick={copyCurrent}>
            <Icon name={share.copied ? 'check' : 'copy'} />
            {share.copied ? '已复制链接' : '复制当前链接'}
          </button>
          <span {...share.statusProps} className="dash-copy-status">
            {share.status}
          </span>
          {share.manualLink && (
            <label className="dash-copy-fallback ds-muted-xs">
              完整链接
              <textarea readOnly value={share.manualLink} onFocus={(event) => event.currentTarget.select()} />
            </label>
          )}
        </div>
      </header>

      <details className="dash-scope-bar ds-surface">
        <summary className="dash-scope-summary ds-row-between">
          <span className="dash-scope-brief ds-row">
            <Icon name="database" />
            <span>
              DE <span className="num nw">{patch}</span> · 仅 <span className="num nw">1v1</span> 单排（无团战/商路）· 供备战参考，不等于实战胜率
            </span>
          </span>
          <span className="dash-scope-toggle ds-inline-sm">
            <span className="dash-scope-more">口径说明</span>
            <span className="dash-scope-less">收起说明</span>
            <Icon name="chevron-down" className="ic dash-scope-caret" />
          </span>
        </summary>
        <div className="dash-scope-body ds-text2-sm">
          <p>{activeView.renderScopeDetail(patch)}</p>
        </div>
      </details>

      {activeFallback && (
        <div className="dash-fallback-banner" role="status" aria-live="polite">
          <Icon name="info" />
          <p>
            未找到「{activeFallback}」专题，已为你切回默认专题「{DASHBOARD_RESERVED_LABELS.windows}」。
          </p>
          <button type="button" aria-label="关闭提示" onClick={closeFallbackNotice}>
            <Icon name="x" />
          </button>
        </div>
      )}

      {views.length >= 2 && (
        <div className="dash-tabs ds-grid-2-sm" role="tablist" aria-label="1v1 数据看板专题视图">
          {views.map((view, index) => {
            const active = view.key === activeView.key;
            return (
              <button
                key={view.key}
                ref={(node) => {
                  tabRefs.current[view.key] = node;
                }}
                type="button"
                role="tab"
                id={`dash-tab-${view.key}`}
                aria-selected={active}
                aria-controls={`dash-panel-${view.key}`}
                tabIndex={active ? 0 : -1}
                title={view.shortDesc}
                onClick={() => activateView(view.key)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                {view.label}
              </button>
            );
          })}
        </div>
      )}

      <div
        className="dash-view-body"
        data-dashboard-view={activeView.key}
        {...(views.length >= 2 ? { role: 'tabpanel', id: `dash-panel-${activeView.key}`, 'aria-labelledby': `dash-tab-${activeView.key}` } : {})}
      >
        <Suspense fallback={<DashboardSliceSkeleton label={activeView.label} />}>
          <ActiveComponent search={resolved.search} onViewParamsChange={updateViewParams} />
        </Suspense>
      </div>

      <ToolFooter related={{ links: [...(activeView.relatedLinks ?? RELATED_LINKS)] }} />
    </section>
  );
}
